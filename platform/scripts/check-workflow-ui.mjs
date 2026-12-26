import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const dir=mkdtempSync(join(tmpdir(),'afx-ui-'));
try{
 const js=readFileSync(new URL('../gateway/public/afx/workflows.js',import.meta.url),'utf8');
 const html=`<!doctype html><html><body><div id="log"></div><p id="verdict">PENDING</p><script>${js}</script><script>
 const device='dev_'+'a'.repeat(32), id='wf_'+'b'.repeat(32);
 const w={id,deviceId:device,goal:'Make a test file',status:'draft',steps:[{action:'write_text',path:'test.txt',text:'actual preview'}],events:[]};
 let dispatched=false;window.confirm=()=>true;
 window.fetch=async(url,opts)=>({ok:true,json:async()=>url.endsWith('/devices')?{ok:true,devices:[{id:device,last_seen:Date.now(),tools:[{}]}]}:url.endsWith('/plan')?{ok:true,workflow:w}:url.endsWith('/dispatch')?(dispatched=true,{ok:true,taskId:'t'}):{ok:true,workflow:{...w,status:'completed',events:[{step:1,phase:'step_completed'}],result:{summary:'Done',steps:[{action:'write_text'}],preview:{name:'test.txt',mime:'text/plain',data:'actual preview'}}}}});
 const log=document.getElementById('log');
 AFXWorkflows.run({host:log,goal:w.goal,history:[],provider:'auto',headers:()=>({}),signal:new AbortController().signal}).then(r=>{document.getElementById('verdict').textContent=dispatched&&r.workflow.status==='completed'&&log.textContent.includes('actual preview')&&log.textContent.includes('Completed')?'PASS':'FAIL';}).catch(e=>{document.getElementById('verdict').textContent='FAIL '+e.message;});
 new MutationObserver(()=>{const b=[...log.querySelectorAll('button')].find(x=>x.textContent==='Approve & send to Aethi');if(b)b.click();}).observe(log,{subtree:true,childList:true});
 </script></body></html>`;
 const page=join(dir,'test.html');writeFileSync(page,html);
 const r=spawnSync(process.env.AETHI_TEST_CHROMIUM||'chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-first-run','--user-data-dir='+join(dir,'profile'),'--virtual-time-budget=5000','--dump-dom','file://'+page],{encoding:'utf8',timeout:20000,maxBuffer:4*1024*1024});
 assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/<p id="verdict">PASS<\/p>/);console.log('PASS: actual Chromium renders workflow plan, clicks approval, updates completed step and preview from a fixture response.');
}finally{rmSync(dir,{recursive:true,force:true});}
