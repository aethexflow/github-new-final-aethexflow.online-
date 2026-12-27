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

 const cssFiles=['workspace.css','studio.css','unified.css','premium.css','workspace-polish.css','milky-glass.css'];
 const styles=cssFiles.map(name=>readFileSync(new URL('../gateway/public/afx/'+name,import.meta.url),'utf8')).join('\n');
 const homeCode=readFileSync(new URL('../gateway/public/afx/premium.js',import.meta.url),'utf8');
 const actualIndex=readFileSync(new URL('../gateway/public/index.html',import.meta.url),'utf8');
 assert.match(actualIndex,/<html[^>]*data-afx-skin="milky-glass"[^>]*class="st-preview-hidden"/);
 const visualPage=join(dir,'glass.html');
 writeFileSync(visualPage,'<!doctype html><html data-afx-skin="milky-glass" data-theme="dark" data-active-block="home" class="st-preview-hidden"><head><meta charset="utf-8"><style>'+styles+'</style></head><body><div class="shell"><aside class="sidebar"></aside><main class="main"><div id="hubStatus">Aethi: Sign in to manage devices</div><div id="test-home"></div></main><aside class="st-preview-rail">Preview</aside></div><p id="verdict">PENDING</p><script>'+homeCode+'</script><script>'+
  "window.AFXModuleRegistry=[{id:'home',name:'Overview'},{id:'chat',name:'Chat'},{id:'aethi-hub',name:'Aethi'}];window.AFX={presentation:()=>({}),openFiles(){}};document.documentElement.style.setProperty('--accent','#e40044');"+
  "AFXPremium.mountHome(document.getElementById('test-home'),{account:null,blocks:[],schemaReady:true,navigate(){}});"+
  "const root=document.documentElement,heading=document.querySelector('.afx-hero2 h1'),field=document.querySelector('.afx-ask input'),submit=document.querySelector('.afx-ask button'),rail=document.querySelector('.st-preview-rail');"+
  "const inputOK=field&&submit&&field.getBoundingClientRect().height>=36&&submit.getBoundingClientRect().height>=36;"+
  "const dark=getComputedStyle(root).getPropertyValue('--accent').trim()==='#8bd8ff'&&getComputedStyle(heading).color==='rgb(241, 247, 255)'&&getComputedStyle(rail).display==='none';"+
  "root.dataset.theme='light';const light=getComputedStyle(root).getPropertyValue('--accent').trim()==='#1769aa'&&getComputedStyle(heading).color==='rgb(20, 40, 65)';"+
  "const chatFixture=document.createElement('div');chatFixture.innerHTML=\"<div class=\\\"card\\\"><h2>Chat</h2><div class=\\\"pill-row\\\"></div><div class=\\\"afx-thread-bar\\\"><button id=\\\"chatNewThread\\\" type=\\\"button\\\">New</button><select id=\\\"chatThread\\\"></select><button id=\\\"chatRenameThread\\\"></button><button id=\\\"chatDeleteThread\\\"></button></div><div class=\\\"afx-archive-bar\\\"></div><div id=\\\"chatLegacy\\\"></div><div id=\\\"chatLog\\\"></div><form id=\\\"chatForm\\\"><div class=\\\"field\\\"><label>AI</label><select id=\\\"chatModel\\\"></select></div><div class=\\\"field\\\"><label>Message</label><textarea id=\\\"chatPrompt\\\"></textarea></div><div class=\\\"field\\\"><input id=\\\"chatAttachment\\\" type=\\\"file\\\"></div><button type=\\\"submit\\\">Send</button><button type=\\\"button\\\" id=\\\"chatRunLocal\\\">Aethi</button><button type=\\\"button\\\" id=\\\"chatStop\\\">Stop</button><button type=\\\"button\\\" id=\\\"chatClear\\\"></button><button type=\\\"button\\\" id=\\\"chatExport\\\"></button><button type=\\\"button\\\" id=\\\"chatWorkflows\\\"></button><label><input id=\\\"autoLocal\\\" type=\\\"checkbox\\\"></label></form></div>\";document.body.append(chatFixture);AFXPremium.enhanceChat(chatFixture,()=>{});AFXPremium.enhanceChat(chatFixture,()=>{});const composer=chatFixture.querySelector('#chatForm');const chatOK=composer.dataset.afxReady==='1'&&chatFixture.querySelectorAll('.afx-primary-composer-actions').length===1&&['chatAttachment','chatModel','chatRunLocal','chatStop','chatWorkflows','chatExport','chatClear','autoLocal'].every(id=>composer.querySelector('#'+id))&&!!composer.querySelector('button[type=submit]')&&!!chatFixture.querySelector('.afx-chat-heading #chatNewThread');document.getElementById('verdict').textContent=dark&&light&&inputOK&&chatOK?'PASS':'FAIL '+JSON.stringify({dark,light,inputOK,chatOK});</script></body></html>");
 const visual=spawnSync(process.env.AETHI_TEST_CHROMIUM||'chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-first-run','--window-size=1440,900','--user-data-dir='+join(dir,'glass-profile'),'--virtual-time-budget=3000','--dump-dom','file://'+visualPage],{encoding:'utf8',timeout:20000,maxBuffer:4*1024*1024});
 assert.equal(visual.status,0,visual.stderr);assert.match(visual.stdout,/<p id="verdict">PASS<\/p>/);console.log('PASS: Chromium renders Milky Glass in dark and light, rejects legacy accent override, displays working composer controls, and hides the Overview preview.');
}finally{rmSync(dir,{recursive:true,force:true});}
