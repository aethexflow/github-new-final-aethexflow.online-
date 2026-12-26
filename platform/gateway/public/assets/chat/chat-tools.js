(()=>{'use strict';
const role=document.documentElement.dataset.panel;
if(!['owner','team'].includes(role))return;
const aside=document.querySelector('.chat-aside');if(!aside)return;
const list=[['visual-studio','Visual Studio'],['vs-code','VS Code'],['python','Python'],['node','Node.js'],['android-studio','Android Studio'],['adb','ADB'],['git','Git'],['ffmpeg','FFmpeg'],['whisper','Speech to Text'],['piper','Text to Speech'],['media-studio','Media Studio Processor'],['windows-agent','Windows Agent'],['android-agent','Android Agent'],['terminal','Terminal / Build Runner'],['bot-runtime','Bot Runtime'],['github','GitHub'],['cloudflare','Cloudflare Worker'],['tunnel','Cloudflare Tunnel'],['webhook','Webhook']];
const key='afx-connection-profile-'+role+'-v1';
function el(t,cls,txt){const x=document.createElement(t);if(cls)x.className=cls;if(txt!==undefined)x.textContent=txt;return x}
const container=el('section','afx-chat-tools');container.append(el('h3','','Tool Connections'));
const select=el('select');select.setAttribute('aria-label','Select integration');const empty=el('option','','Select a connected tool');empty.value='';select.append(empty);
let profile={};try{profile=JSON.parse(localStorage.getItem(key)||'{}')||{}}catch{}
for(const [id,name] of list){const opt=el('option','',name+(profile[id]?.action?' · Action URL saved':''));opt.value=id;select.append(opt)}
const run=el('button','simple','Run via attached tool');run.type='button';
const settings=el('a','simple','Manage connections');settings.href='/'+role+'/connections';
const info=el('p','subtle','No tool is executed unless you select it and click Run. Action URLs are saved on this device and remain unverified until used.');
const status=el('p','subtle','');status.setAttribute('role','status');
container.append(select,run,settings,info,status);aside.append(container);
async function execute(){const id=select.value,action=profile[id]?.action,prompt=document.getElementById('chat-input')?.value.trim();
 if(!id){status.textContent='Select a tool';return}if(!action){status.textContent='No action endpoint configured. Set it in Connection Settings.';return}
 if(!prompt){status.textContent='Write the tool instruction in the chat composer first.';return}if(prompt.length>4000){status.textContent='Instructions limited to 4,000 characters';return}
 let url;try{url=new URL(action);if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.hash)throw Error()}catch{status.textContent='Action URL invalid';return}
 if(!confirm('Send this instruction to the configured '+list.find(x=>x[0]===id)[1]+' endpoint ('+url.origin+')?'))return;
 status.textContent='Sending to configured tool…';run.disabled=true;const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),20000);
 try{const res=await fetch(url.href,{method:'POST',mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json','Accept':'application/json, text/plain'},signal:ctl.signal,body:JSON.stringify({schema:'aethex-tool.v1',tool:id,role,instruction:prompt})});
  const raw=(await res.text()).slice(0,24000);let message=raw;try{const obj=JSON.parse(raw);message=String(obj.output??obj.message??obj.error??JSON.stringify(obj))}catch{}
  const msgs=document.getElementById('chat-messages');if(msgs){const m=el('div','msg assistant',message.slice(0,20000));msgs.append(m);msgs.scrollTop=msgs.scrollHeight}
  status.textContent=res.ok?'Tool endpoint responded HTTP '+res.status+' (result shown above)':'Tool error HTTP '+res.status;
 }catch(e){status.textContent='Request failed: '+(e.name==='AbortError'?'timeout':e.name)+' (see agent/CORS settings)'}finally{clearTimeout(timeout);run.disabled=false}}
run.addEventListener('click',execute);

})();