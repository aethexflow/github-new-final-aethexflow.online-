import test from 'node:test';import assert from 'node:assert/strict';
import {openFile,packet,applyEdits,exportFile} from './public/packets.mjs';import {pack,unzip} from './public/zip.mjs';
test('ZIP packet round trip preserves unrelated binary entry and path',async()=>{
 const data=new Uint8Array([0,1,254,255]);const rec=b=>({size:b.length,read:async()=>b});const zip=await pack(new Map([['src/a.py',rec(new TextEncoder().encode('x=1\n'))],['asset.bin',rec(data)]]));
 const f=await openFile(new File([zip],'project.zip'));const p=await packet([f],new Set([f.id+'\0src/a.py']));const e=p.documents[0].entries[0];assert.equal(e.content,'x=1\n');assert.equal(await applyEdits([f],{schema:p.schema,direction:'write',edits:[{document:f.id,path:e.path,baseSha256:e.sha256,content:'x=2\n'}]}),1);
 const out=await unzip(await exportFile(f));assert.equal(new TextDecoder().decode(await out.get('src/a.py').read()),'x=2\n');assert.deepEqual(await out.get('asset.bin').read(),data);await assert.rejects(()=>applyEdits([f],{schema:p.schema,direction:'write',edits:[{document:f.id,path:e.path,baseSha256:e.sha256,content:'x=3'}]}),/changed/);
});
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from './worker.mjs';
test('owner-managed AI and release registry, access isolation and rollback',async()=>{
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
 const db={prepare(sql){const q=sqlite.prepare(sql);return {bind(...args){return {async first(){return q.get(...args)||null},async all(){return {results:q.all(...args)}},async run(){return q.run(...args)}}}}}};
 const objects=new Map(),env={ROLE:'admin',ADMIN_TOKEN:'private-owner-token',DB:db,WORKERS_AI:{async run(model,body){assert.equal(model,'configured/test');assert.equal(body.messages[0].content,'Owner instruction');return {response:'Provider response'}}},ASSETS_BUCKET:{async put(key,body){const arr=new Uint8Array(await new Response(body).arrayBuffer());objects.set(key,arr);return {size:arr.length,etag:'fixture'}},async get(key){return objects.has(key)?{body:objects.get(key)}:null},async delete(key){objects.delete(key)}}};
 async function request(path,method='GET',body,token='private-owner-token',role='admin'){return worker.fetch(new Request('https://test.invalid/api/'+path,{method,headers:{'X-AFX-Token':token},...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)} )}),{...env,ROLE:role})}
 assert.equal((await request('admin/state','GET',undefined,'wrong')).status,401);
 assert.equal((await request('admin/model','POST',{id:'main',label:'Main',provider:'workers-ai',model:'configured/test'})).status,200);
 await request('admin/instructions','POST',{value:'Owner instruction'});
 const u=await (await request('admin/user','POST',{name:'Tester'})).json();
 assert.equal((await request('admin/state','GET',undefined,u.token,'frontend')).status,404);
 const chat=await (await request('chat','POST',{model:'main',messages:[{role:'user',content:'Hello'}]},u.token,'frontend')).json();assert.equal(chat.answer,'Provider response');
 await request('admin/module','POST',{id:'tool',label:'Tool',slot:'Video'});
 const a=await (await request('admin/upload?module=tool&version=1&filename=x.txt','PUT','version 1')).json();
 const b=await (await request('admin/upload?module=tool&version=2&filename=x.txt','PUT','version 2')).json();
 assert.equal((await request('download/tool','GET',undefined,'','frontend')).status,404);
 await request('admin/activate','POST',{module:'tool',release:b.release});
 assert.equal(await (await request('download/tool','GET',undefined,'','frontend')).text(),'version 2');
 await request('admin/activate','POST',{module:'tool',release:a.release});
 assert.equal(await (await request('download/tool','GET',undefined,'','frontend')).text(),'version 1');
 sqlite.close();
});
