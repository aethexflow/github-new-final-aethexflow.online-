import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import '../gateway/public/afx/video-editor.js';
const core=globalThis.AFXVideoEditor.core;
const p=core.schema(),a={id:'a',name:'source.mp4',path:'source.mp4',kind:'video',duration:5};
p.assets.push(a);p.clips.push(core.fresh(a));core.split(p,0,2);assert.equal(core.total(p),5);
assert.equal(core.nativeProject(p).clips.length,2);assert.throws(()=>core.path('../bad.mp4'));
p.titles=core.parseSrt('1\n00:00:00,000 --> 00:00:02,000\nHello');assert.equal(core.nativeProject(p).titles[0].end,2);
const dir=mkdtempSync(join(tmpdir(),'afx-video-ui-'));
try{
 const js=readFileSync(new URL('../gateway/public/afx/video-editor.js',import.meta.url),'utf8');
 const html=`<!doctype html><html><body><main id="root"></main><p id="verdict">PENDING</p><script>${js}</script><script>
 const out=document.getElementById('verdict'), root=document.getElementById('root');
 const wait=ms=>new Promise(r=>setTimeout(r,ms)), btn=s=>[...root.querySelectorAll('button')].find(b=>b.textContent===s);
 async function upload(input,file){const dt=new DataTransfer();dt.items.add(file);input.files=dt.files;input.dispatchEvent(new Event('change'));}
 async function test(){
  let sent=null;window.AFXWorkflows={runExplicit:async x=>{sent=x.steps[0];return {workflow:{status:'completed'}};}};
  AFXVideoEditor.mount(root,{authHeaders:()=>({})});
  const c=document.createElement('canvas');c.width=16;c.height=16;c.getContext('2d').fillRect(0,0,16,16);
  const png=await new Promise(r=>c.toBlob(r,'image/png'));
  await upload(root.querySelector('input[accept="video/*,audio/*,image/*"]'),new File([png],'photo.png',{type:'image/png'}));
  for(let i=0;i<40&&!root.querySelector('.vs-clip');i++)await wait(50);
  if(root.querySelectorAll('.vs-clip').length!==1)throw Error('Media import failed: '+root.textContent);
  const seek=root.querySelector('[aria-label="Timeline playhead"]');seek.value=2;seek.dispatchEvent(new Event('input'));btn('Split at playhead').click();
  if(root.querySelectorAll('.vs-clip').length!==2)throw Error('Split failed');
  btn('Undo').click();if(root.querySelectorAll('.vs-clip').length!==1)throw Error('Undo failed');
  btn('Redo').click();if(root.querySelectorAll('.vs-clip').length!==2)throw Error('Redo failed');
  await upload(root.querySelector('input[accept=".srt"]'),new File(['1\\n00:00:00,000 --> 00:00:01,000\\nQA title'],'test.srt'));
  for(let i=0;i<30&&!root.textContent.includes('QA title');i++)await wait(50);
  btn('Render MP4 on Aethi').click();await wait(100);
  const doc=JSON.parse(sent.project);
  if(doc.clips.length!==2||doc.titles[0].text!=='QA title'||sent.destination!=='output.mp4'||!root.textContent.includes('Verified MP4'))throw Error('Native handoff failed');
  out.textContent='PASS';
 }test().catch(e=>out.textContent='FAIL '+e.stack);
 </script></body></html>`;
 const page=join(dir,'test.html');writeFileSync(page,html);
 const r=spawnSync(process.env.AETHI_TEST_CHROMIUM||'chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-first-run','--user-data-dir='+join(dir,'profile'),'--virtual-time-budget=10000','--dump-dom','file://'+page],{encoding:'utf8',timeout:25000,maxBuffer:4*1024*1024});
 assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/<p id="verdict">PASS<\/p>/);console.log('PASS: Chromium real PNG import, split, undo/redo, subtitle import, deterministic native handoff fixture.');
}finally{rmSync(dir,{recursive:true,force:true});}
