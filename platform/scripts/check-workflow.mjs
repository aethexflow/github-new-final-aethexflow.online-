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
let modelCalls=[];
const env={AF_PUBLIC_CHAT:'true',AF_BRAIN_MODEL:'fixture',AF_FALLBACK_MODEL:'fixture-fallback',AF_VISION_MODELS:'fixture,fixture-fallback',WORKERS_AI:{run:async(model,input)=>{modelCalls.push({model,input});if(model==='fixture')return {response:'invalid plan'};return ({response:JSON.stringify({steps:[{action:'make_folder',path:'project'},{action:'write_text',path:'project/notes.txt',text:'Aethi dynamic workflow'},{action:'write_text',path:'project/main.py',text:'def main():\n    print("AethexFlow generated source")\n\nif __name__ == "__main__":\n    main()\n'},{action:'tool_text_stats',source:'project/notes.txt',destination:'project/stats.json'},{action:'zip_folder',source:'project',destination:'project.zip'}]})})}},AF_RATE_SECRET:'t'.repeat(32),DB:{prepare:stmt,batch:async items=>{db.exec('BEGIN');try{const result=[];for(const item of items)result.push(await item.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}}};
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
 const a=await signup('workflow-alpha'),b=await signup('workflow-bravo');
 const g=await grant(a);
 const child=spawn(testInterpreter.command,[...testInterpreter.args,fileURLToPath(new URL('../../aethi-desktop/test_workflow.py',import.meta.url)),base,g],{stdio:['ignore','pipe','pipe']});
 let output='',error='';child.stderr.on('data',x=>error+=x);
 const ready=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{child.kill();reject(Error('Desktop failed to enroll: '+error));},15000);child.stdout.on('data',x=>{output+=x;const m=output.match(/READY (dev_[a-f0-9]{32})/);if(m){clearTimeout(timer);resolve(m[1]);}});child.once('exit',code=>{clearTimeout(timer);reject(Error('Desktop exited '+code+' '+error));});});
 const done=once(child,'exit');
 const devices=await call('/aethi/workflows/devices',{cookie:a});assert.equal(devices.data.devices[0].id,ready);assert.ok(devices.data.devices[0].tools.some(x=>x.action==='tool_text_stats'));
 assert.equal((await call('/aethi/workflows/devices',{cookie:b})).data.devices.length,0);
 const planBody={goal:'Create project text, stats report and zip',deviceId:ready,consent:true,provider:'auto',attachments:[{name:'source.py',extracted_text:'print("original attachment input")',truncated:false,extraction_method:'local',sha256:'a'.repeat(64)}],vision_images:['data:image/png;base64,iVBORw0KGgo='],vision_consent:true};
 assert.equal((await call('/aethi/workflows/plan',{cookie:b,body:planBody})).status,403);
 const plan=await call('/aethi/workflows/plan',{cookie:a,body:planBody});assert.equal(plan.status,201,JSON.stringify(plan.data));const id=plan.data.workflow.id;assert.equal(plan.data.workflow.steps.length,5);assert.equal(plan.data.workflow.model,'workers-ai:fixture-fallback');assert.equal(plan.data.attachmentReceipt.documents[0].name,'source.py');assert.equal(plan.data.attachmentReceipt.images,1);assert.deepEqual(modelCalls.map(x=>x.model),['fixture','fixture-fallback']);assert.ok(modelCalls[1].input.messages.at(-1).content[0].text.includes('original attachment input'));assert.equal(modelCalls[1].input.messages.at(-1).content[1].image_url.url,planBody.vision_images[0]);
 const rid=plan.data.workflow.recipeId,tid=plan.data.workflow.templateId;
 const globalRecipe=db.prepare('SELECT * FROM aethi_recipe_templates WHERE id=?').get(tid),profile=db.prepare('SELECT * FROM aethi_profile_recipes WHERE id=?').get(rid);
 assert.ok(globalRecipe.source_cipher&&profile.payload_cipher&&globalRecipe.source_cipher!==profile.payload_cipher);
 assert.ok(!JSON.stringify(globalRecipe).includes(planBody.goal)&&!JSON.stringify(profile).includes(planBody.goal));
 const enc=new TextEncoder();const keyMaterial=await crypto.subtle.importKey('raw',enc.encode(env.AF_RATE_SECRET),'HKDF',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode('aethexflow-profile-recipes-v1'),info:enc.encode(profile.user_id)},keyMaterial,{name:'AES-GCM',length:256},false,['decrypt']);
 for(const [id,iv,cipher] of [[tid,globalRecipe.source_iv,globalRecipe.source_cipher],[rid,profile.payload_iv,profile.payload_cipher]]){
  const payload=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(iv,'base64'),additionalData:enc.encode(JSON.stringify([profile.user_id,id,tid]))},key,Buffer.from(cipher,'base64'))));
  assert.equal(payload.goal,planBody.goal);assert.deepEqual(payload.steps,plan.data.workflow.steps);
 }

 const mine=(await call('/aethi/workflows/recipes',{cookie:a})).data.recipes;assert.equal(mine[0].id,rid);assert.equal(mine[0].goal,planBody.goal);assert.deepEqual(mine[0].steps,plan.data.workflow.steps);
 assert.equal((await call('/aethi/workflows/recipes',{cookie:b})).data.recipes.length,0);
 assert.equal((await call('/aethi/workflows/recipes/reuse',{cookie:b,body:{id:rid,deviceId:ready}})).status,404);
 assert.equal((await call('/aethi/workflows/status?id='+id,{cookie:b})).status,404);
 assert.equal((await call('/aethi/workflows/dispatch',{cookie:a,body:{id,confirmed:false}})).status,400);
 assert.equal((await call('/aethi/workflows/dispatch',{cookie:b,body:{id,confirmed:true}})).status,404);
 const dispatched=await call('/aethi/workflows/dispatch',{cookie:a,body:{id,confirmed:true}});assert.equal(dispatched.status,200,JSON.stringify(dispatched.data));
 const again=await call('/aethi/workflows/dispatch',{cookie:a,body:{id,confirmed:true}});assert.equal(again.data.taskId,dispatched.data.taskId);
 const [code]=await Promise.race([done,new Promise((_,reject)=>{const t=setTimeout(()=>{child.kill();reject(Error('Desktop timeout'));},25000);t.unref();})]);assert.equal(code,0,error+' '+output);assert.match(output,/WORKFLOW_OUTPUT_VERIFIED/);
 const result=await call('/aethi/workflows/status?id='+id,{cookie:a});assert.equal(result.data.workflow.status,'completed',JSON.stringify(result.data));assert.equal(result.data.workflow.result.steps.length,5);
 const events=result.data.workflow.events;assert.equal(events.filter(x=>x.phase==='step_started').length,5);assert.equal(events.filter(x=>x.phase==='step_completed'||x.phase==='step_dispatched').length,5);assert.ok(events.some(x=>x.phase==='awaiting_approval'));assert.ok(events.some(x=>x.phase==='awaiting_verification'));assert.equal(result.data.workflow.result.preview.mime,'text/plain');assert.equal(JSON.parse(result.data.workflow.result.preview.data).words,3);
 assert.match(result.data.workflow.result.console,/Processing tool_text_stats/);
 assert.equal(db.prepare('SELECT verified_runs FROM aethi_recipe_templates WHERE id=?').get(tid).verified_runs,1);
 const reuse=await call('/aethi/workflows/recipes/reuse',{cookie:a,body:{id:rid,deviceId:ready}});assert.equal(reuse.status,201,JSON.stringify(reuse.data));assert.deepEqual(reuse.data.workflow.steps,plan.data.workflow.steps);assert.equal(reuse.data.workflow.status,'draft');
 const edited=structuredClone(plan.data.workflow.steps);edited[1].text='Different user content';
 const amended=await call('/aethi/workflows/recipes/reuse',{cookie:a,body:{id:rid,deviceId:ready,steps:edited}});assert.equal(amended.status,201,JSON.stringify(amended.data));assert.notEqual(amended.data.workflow.recipeId,rid);assert.notEqual(amended.data.workflow.templateId,tid);
 assert.equal(db.prepare('SELECT count(*) AS n FROM aethi_recipe_templates').get().n,2);
 assert.equal((await call('/aethi/workflows/recipes',{cookie:a})).data.recipes.length,2);
 assert.equal(db.prepare('select count(*) n from aethi_tasks where task_type=?').get('workflow-v1').n,1);
 // Real explicit editor draft -> signed desktop -> FFmpeg -> verified MP4 receipt.
 const videoUser=await signup('workflow-video'),vg=await grant(videoUser);
 const vchild=spawn(testInterpreter.command,[...testInterpreter.args,fileURLToPath(new URL('../../aethi-desktop/test_workflow.py',import.meta.url)),base,vg,'video'],{stdio:['ignore','pipe','pipe']});
 let vout='',verr='';vchild.stderr.on('data',x=>verr+=x);const vdone=once(vchild,'exit');
 const vid=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{vchild.kill();reject(Error('Video device enrollment timeout '+verr));},15000);vchild.stdout.on('data',x=>{vout+=x;const m=vout.match(/READY (dev_[a-f0-9]{32})/);if(m){clearTimeout(timer);resolve(m[1]);}});vchild.once('exit',c=>{clearTimeout(timer);reject(Error('Video device exit '+c+' '+verr));});});
 try{
  const doc={name:'Editor QA',ratio:'16:9',height:180,fps:24,clips:[{source:'source.mp4',in:0,out:.75},{source:'source.mp4',in:.75,out:1.5}],audio:[],titles:[{start:0,end:1.5,text:'Aethi editor',size:5,position:'bottom'}]};
  const body={goal:'Render local editor project',deviceId:vid,consent:true,steps:[{action:'tool_render_video',project:JSON.stringify(doc),destination:'render.mp4'}]};
  assert.equal((await call('/aethi/workflows/draft',{cookie:a,body})).status,403);
  assert.equal((await call('/aethi/workflows/draft',{cookie:videoUser,body:{...body,steps:[{action:'tool_missing'}]}})).status,422);
  const count=modelCalls.length,draft=await call('/aethi/workflows/draft',{cookie:videoUser,body});
  assert.equal(draft.status,201,JSON.stringify(draft.data));assert.equal(modelCalls.length,count);assert.deepEqual(draft.data.workflow.steps,body.steps);
  const wid=draft.data.workflow.id;
  assert.equal((await call('/aethi/workflows/dispatch',{cookie:videoUser,body:{id:wid,confirmed:true}})).status,200);
  const [vcode]=await Promise.race([vdone,new Promise((_,reject)=>{const t=setTimeout(()=>{vchild.kill();reject(Error('Video task timeout'));},30000);t.unref();})]);assert.equal(vcode,0,verr+' '+vout);assert.match(vout,/WORKFLOW_OUTPUT_VERIFIED/);
  const rendered=await call('/aethi/workflows/status?id='+wid,{cookie:videoUser});assert.equal(rendered.data.workflow.status,'completed',JSON.stringify(rendered.data));assert.equal(rendered.data.workflow.model,'explicit-local');
  console.log('PASS: explicit signed editor workflow, no model call, cross-account denial, real FFmpeg MP4 and preview on Python desktop.');
 }finally{if(vchild.exitCode===null)vchild.kill();}
 console.log('PASS: account-scoped capability registry, AI fixture → validated D1 draft → approve once → signed Python device → five actual source/file/tool steps → verified text report and ZIP → signed step events → consented output preview. Separate encrypted canonical and profile recipes, profile reuse, live console, and cross-account isolation verified.');
}finally{server.close();db.close();}
