import {testPython} from './test-python.mjs';
const testInterpreter=testPython();
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomBytes,createHash,generateKeyPairSync,sign} from 'node:crypto';
import {once} from 'node:events';
import worker from '../gateway/src/index.ts';
const db=new DatabaseSync(':memory:');
db.exec(fs.readFileSync(new URL('../gateway/schema.sql',import.meta.url),'utf8'));
function stmt(sql,args=[]){return {bind(...v){return stmt(sql,v)},first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>({success:true,meta:db.prepare(sql).run(...args)})};}
const env={AF_RATE_SECRET:'t'.repeat(32),DB:{prepare:stmt,batch:async items=>{db.exec('BEGIN');try{const result=[];for(const item of items)result.push(await item.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}}};
const server=createServer(async(req,res)=>{try{const buf=[];for await(const c of req)buf.push(c);const body=Buffer.concat(buf),headers=new Headers(req.headers);headers.set('CF-Connecting-IP','192.0.2.10');const r=await worker.fetch(new Request('http://'+req.headers.host+req.url,{method:req.method,headers,...(body.length?{body}: {})}),env);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){console.error(e);res.writeHead(500);res.end(String(e));}});
server.listen(0,'127.0.0.1');await once(server,'listening');
const base='http://127.0.0.1:'+server.address().port;
const api='/api/v1';
async function call(path,{body,cookie,headers={},method=body===undefined?'GET':'POST'}={}){const r=await fetch(base+api+path,{method,headers:{'Content-Type':'application/json',Origin:base,...(cookie?{Cookie:cookie}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
function sha(x){return createHash('sha256').update(x).digest('hex');}
const hex=n=>randomBytes(n).toString('hex');
async function signup(username){const r=await call('/account/signup',{body:{username,password:'test-password-123456'}});assert.equal(r.status,201,JSON.stringify(r.data));assert.ok(r.cookie);return r.cookie;}
async function grant(cookie){const r=await call('/account/device-grant',{cookie,body:{}});assert.equal(r.status,200);return r.data.grant;}
async function enroll(cookie){const g=await grant(cookie),{privateKey,publicKey}=generateKeyPairSync('ed25519'),hw=hex(32),pub=publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('hex');const body={grant:g,hardwareHash:hw,publicKey:pub};const r=await call('/aethi/enroll',{body});assert.equal(r.status,200,JSON.stringify(r.data));assert.equal((await call('/aethi/enroll',{body})).status,403);const c=r.data;return {id:c.deviceId,uid:c.userId,headers(path,body,method=body===undefined?'GET':'POST'){const t=String(Date.now()),nonce=hex(16);const msg=[method,api+path,c.deviceId,t,nonce,sha(body===undefined?'':JSON.stringify(body))].join('\n');return {'X-User-Id':c.userId,'X-User-Token':c.userToken,'X-Aethi-Device':c.deviceId,'X-Aethi-Hardware':hw,'X-Aethi-Time':t,'X-Aethi-Nonce':nonce,'X-Aethi-Signature':sign(null,Buffer.from(msg),privateKey).toString('hex')};}};}
async function dev(d,path,body){return call(path,{body,headers:d.headers(path,body)});}
try{
 const a=await signup('connect-alpha'),b=await signup('connect-bravo');
 const da=await enroll(a),dbb=await enroll(b);
 const aList=await call('/account/devices',{cookie:a});
 assert.deepEqual(aList.data.devices.map(x=>x.id),[da.id]);
 assert.deepEqual((await call('/account/devices',{cookie:b})).data.devices.map(x=>x.id),[dbb.id]);
 const messages=[{role:'user',content:'Explain this locally.'}];
 const task={taskType:'local-chat',confirmed:true,deviceId:da.id,payload:{messages}};
 assert.equal((await call('/aethi/tasks',{cookie:b,body:task})).status,403);
 assert.equal((await call('/aethi/tasks',{cookie:a,body:{...task,confirmed:false}})).status,400);
 assert.equal((await call('/aethi/tasks',{cookie:a,body:{...task,payload:{messages:[{role:'system',content:'bad'}]}}})).status,400);
 const q=await call('/aethi/tasks',{cookie:a,body:task});assert.equal(q.status,201,JSON.stringify(q.data));const id=q.data.taskId;
 assert.equal((await dev(dbb,'/aethi/tasks')).data.tasks.length,0);
 const listed=await dev(da,'/aethi/tasks');assert.equal(listed.data.tasks.length,1);assert.equal(JSON.parse(listed.data.tasks[0].payload_json).goal,'/aethi-local-ai '+JSON.stringify(messages));
 assert.equal((await dev(dbb,'/aethi/tasks/claim',{taskId:id})).data.claimed,false);
 assert.equal((await dev(da,'/aethi/tasks/claim',{taskId:id})).data.claimed,true);
 assert.equal((await dev(da,'/aethi/tasks/claim',{taskId:id})).data.claimed,false);
 const completion={taskId:id,status:'completed',result:{ok:true,summary:'test result'}};
 assert.equal((await dev(dbb,'/aethi/tasks/complete',completion)).status,409);
 assert.equal((await dev(da,'/aethi/tasks/complete',completion)).status,200);
 assert.equal((await call('/aethi/task-status?id='+id,{cookie:b})).status,404);
 assert.equal((await call('/aethi/task-status?id='+id,{cookie:a})).data.result.summary,'test result');
 const path='/aethi/device-status',headers=da.headers(path);assert.equal((await call(path,{headers})).status,200);assert.equal((await call(path,{headers})).status,401);
 await call('/account/device-revoke',{cookie:b,body:{deviceId:dbb.id}});assert.equal((await dev(dbb,'/aethi/tasks')).status,401);
 console.log('PASS: two actual account sessions, one-use grants, signed device authentication/replay rejection, owner-scoped queue, claim and results, revocation.');
 // Cross-language round trip: actual desktop Gateway + process_local_chat,
 // real loopback HTTP server used as a deterministic OpenAI-compatible test double.
 const desktopGrant=await grant(a);
 const child=spawn(testInterpreter.command,[...testInterpreter.args,fileURLToPath(new URL('../../aethi-desktop/test_connect.py',import.meta.url)),base,desktopGrant],{stdio:['ignore','pipe','pipe']});
 let output='',error='';child.stderr.on('data',x=>error+=x);
 const ready=await new Promise((resolve,reject)=>{let pending='';const timer=setTimeout(()=>{child.kill();reject(Error('Desktop failed to enroll: '+error));},15000);child.stdout.on('data',x=>{output+=x;pending+=x;const m=pending.match(/READY (dev_[a-f0-9]{32})/);if(m){clearTimeout(timer);resolve(m[1]);}});child.once('exit',code=>{clearTimeout(timer);reject(Error('Desktop exited '+code+' '+error));});});
 const done=once(child,'exit');
 const queued=await call('/aethi/tasks',{cookie:a,body:{taskType:'local-chat',confirmed:true,deviceId:ready,payload:{messages:[{role:'user',content:'integration-check'}]}}});
 assert.equal(queued.status,201,JSON.stringify(queued.data));
 const [code]=await Promise.race([done,new Promise((_,reject)=>{const t=setTimeout(()=>{child.kill();reject(Error('Desktop timeout'));},20000);t.unref();})]);assert.equal(code,0,error+' '+output);
 const result=await call('/aethi/task-status?id='+queued.data.taskId,{cookie:a});assert.equal(result.data.status,'completed');assert.equal(result.data.result.summary,'Local model received: integration-check');
 console.log('PASS: actual Python Gateway enrollment → signed polling → claim → HubAdapter HTTP inference request → signed completion → original browser account result.');
}finally{server.close();db.close();}
