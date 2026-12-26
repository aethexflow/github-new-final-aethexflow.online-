(()=>{'use strict';
const role=document.documentElement.dataset.panel;
if(!['owner','team'].includes(role))return;
const root=document.querySelector('#afx-private-connectors');if(!root)return;
const STORE='afx-connection-profile-'+role+'-v1';
const catalog=[
  ['Development','visual-studio','Visual Studio','Windows IDE — solution/project path','app'],
  ['Development','vs-code','VS Code','Editor command/path or optional local bridge','app'],
  ['Development','python','Python','Python executable and optional service health URL','app'],
  ['Development','node','Node.js / npm','Node executable and optional bridge endpoint','app'],
  ['Development','android-studio','Android Studio','Android IDE + SDK location','app'],
  ['Development','adb','Android Debug Bridge','ADB executable / device agent endpoint','app'],
  ['Development','git','Git','Git executable / integration endpoint','app'],
  ['Media','ffmpeg','FFmpeg','FFmpeg executable or transcoding service','app'],
  ['Media','whisper','Speech to Text','Whisper CLI / STT bridge (optional)','app'],
  ['Media','piper','Text to Speech','Piper runtime / TTS bridge (optional)','app'],
  ['Media','media-studio','Media Studio Processor','Internal or external media processing endpoint','api'],
  ['Automation','windows-agent','Windows Agent','Approved local device service; no remote execution by default','api'],
  ['Automation','android-agent','Android Agent','Android companion bridge URL','api'],
  ['Automation','terminal','Terminal / Build Runner','Local command execution bridge; configure manually','api'],
  ['Automation','bot-runtime','Bot Runtime','Automation runner health endpoint','api'],
  ['Platform','github','GitHub Integration','Backend integration endpoint; do not paste a token here','api'],
  ['Platform','cloudflare','Cloudflare Worker','Worker status endpoint (no secrets)','api'],
  ['Platform','tunnel','Cloudflare Tunnel','Tunnel connector health endpoint','api'],
  ['Platform','webhook','Automation Webhook','Read-only health endpoint; not a webhook receiver','api']
];
function el(tag,cls,txt){const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e}
function read(){try{const v=JSON.parse(localStorage.getItem(STORE)||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return {}}}
let profile=read();
const cards=new Map();
function tell(s,error=false){const m=document.querySelector('#afx-conn-message');m.textContent=s;m.dataset.error=String(error)}
function setStatus(id,text,state){const node=cards.get(id)?.status;if(node){node.textContent=text;node.dataset.state=state||'pending'}}
function saveOne(id){const node=cards.get(id);const path=node.path.value.trim(),endpoint=node.endpoint.value.trim(),action=node.action.value.trim();if(path.length>2048||endpoint.length>2048||action.length>2048){tell('Values must be under 2,048 characters.',true);return}
 for(const raw of [endpoint,action]){if(raw){let u;try{u=new URL(raw)}catch{tell('Endpoint must be an absolute HTTP(S) URL.',true);return}if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.hash){tell('Use HTTP(S) URLs without embedded credentials or fragments.',true);return}}}
 profile[id]={path,endpoint,action};localStorage.setItem(STORE,JSON.stringify(profile));setStatus(id,(path||endpoint||action)?'Saved on this device — not verified':'Not configured','pending');tell('Saved locally. No remote connection was opened.')}
async function probe(id){const node=cards.get(id);const url=node.endpoint.value.trim();if(!url){setStatus(id,'Endpoint not set; executable paths require a local agent','pending');return}
 let u;try{u=new URL(url);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.hash)throw Error('Invalid URL')}catch{setStatus(id,'Invalid HTTP(S) endpoint','error');return}
 setStatus(id,'Checking HTTP GET …','pending');const ctl=new AbortController();const timeout=setTimeout(()=>ctl.abort(),6500);
 try{const r=await fetch(u.href,{method:'GET',credentials:'omit',mode:'cors',redirect:'error',cache:'no-store',signal:ctl.signal,headers:{'Accept':'application/json'}});setStatus(id,r.ok?'Reachable: HTTP '+r.status+' (service identity not verified)':'HTTP '+r.status+' — not healthy',r.ok?'reachable':'error')}
 catch(e){setStatus(id,'Not reachable / CORS blocked: '+(e.name==='AbortError'?'timeout':e.name),'error')}
 finally{clearTimeout(timeout)}}
const toolbar=el('div','afx-conn-toolbar');const exp=el('button','afx-conn-button','Export Profile');exp.type='button';toolbar.append(exp);
const imp=el('button','afx-conn-button','Import Profile');imp.type='button';toolbar.append(imp);
const clear=el('button','afx-conn-button','Clear Saved Profile');clear.type='button';toolbar.append(clear);
const msg=el('p','afx-conn-message','');msg.id='afx-conn-message';root.append(toolbar,msg);
const groupNames=[...new Set(catalog.map(x=>x[0]))];
for(const group of groupNames){root.append(el('h2','afx-conn-group',group));const grid=el('div','afx-conn-grid');root.append(grid);
 for(const [_,id,title,help] of catalog.filter(x=>x[0]===group)){
  const card=el('section','afx-conn-card');const h=el('h2','',title);const p=el('p','',help);card.append(h,p);
  const pathLabel=el('label','',id==='cloudflare'||id==='github'?'Local executable / config reference (optional)':'Executable path / workspace reference');const path=el('input');path.type='text';path.autocomplete='off';path.spellcheck=false;path.placeholder='Attach path yourself';path.value=profile[id]?.path||'';pathLabel.append(path);
  const urlLabel=el('label','','HTTP(S) health endpoint (optional)');const endpoint=el('input');endpoint.type='url';endpoint.autocomplete='off';endpoint.spellcheck=false;endpoint.placeholder='https://.../health';endpoint.value=profile[id]?.endpoint||'';urlLabel.append(endpoint);
  const actionLabel=el('label','','Tool action endpoint (optional) — receives JSON on explicit Run');const action=el('input');action.type='url';action.autocomplete='off';action.spellcheck=false;action.placeholder='https://.../run';action.value=profile[id]?.action||'';actionLabel.append(action);
  const status=el('span','afx-conn-status',(path.value||endpoint.value||action.value)?'Saved on this device — not verified':'Not configured');status.dataset.state='pending';status.setAttribute('role','status');
  const actions=el('div','afx-conn-meta');const save=el('button','afx-conn-button','Save');save.type='button';const test=el('button','afx-conn-button','Test Connection');test.type='button';save.onclick=()=>saveOne(id);test.onclick=()=>probe(id);actions.append(save,test);card.append(pathLabel,urlLabel,actionLabel,status,actions);grid.append(card);cards.set(id,{path,endpoint,action,status});
 }
}
root.append(el('h2','afx-conn-group','Cloudflare Worker bindings (server verified)'));
const cloud=el('pre','afx-conn-server','Not checked');root.append(cloud);
const reload=el('button','afx-conn-button','Check Worker Bindings');reload.type='button';root.append(reload);
async function checkBindings(){cloud.textContent='Checking authorized Worker bindings…';try{const r=await fetch('/api/desk/staff/connections/status',{method:'GET',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();if(!d.ok||d.role!==role)throw Error('Role verification failed');cloud.textContent='D1: '+d.bindings.D1+'\nR2: '+d.bindings.R2+'\nChecked: '+d.checkedAt+'\nRole: '+d.role;}catch(e){cloud.textContent='Worker checks unavailable: '+e.message}}
reload.onclick=checkBindings;checkBindings();
exp.onclick=()=>{const blob=new Blob([JSON.stringify({format:'aethex-connection-profile',version:1,role,connections:profile},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='aethex-'+role+'-connections.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
imp.onclick=()=>{const inp=document.createElement('input');inp.type='file';inp.accept='.json,application/json';inp.onchange=async()=>{const file=inp.files?.[0];if(!file||file.size>100000){tell('Select a JSON profile smaller than 100 KB.',true);return}try{const data=JSON.parse(await file.text());if(data.format!=='aethex-connection-profile'||data.version!==1||data.role!==role||typeof data.connections!=='object'||Array.isArray(data.connections)||data.connections===null)throw Error('Profile mismatch');const next={};for(const [_,id] of catalog){const c=data.connections[id];if(!c)continue;const path=String(c.path||''),endpoint=String(c.endpoint||''),action=String(c.action||'');if(path.length>2048||endpoint.length>2048||action.length>2048)throw Error('Oversized field');for(const raw of [endpoint,action]){if(raw){const u=new URL(raw);if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.hash)throw Error('Invalid endpoint')}}next[id]={path,endpoint,action}}profile=next;localStorage.setItem(STORE,JSON.stringify(profile));for(const [_,id] of catalog){const n=cards.get(id);n.path.value=profile[id]?.path||'';n.endpoint.value=profile[id]?.endpoint||'';n.action.value=profile[id]?.action||'';setStatus(id,profile[id]?'Imported — not verified':'Not configured','pending')}tell('Profile imported. Endpoints not contacted.')}catch(e){tell('Import rejected: '+e.message,true)}};inp.click()};
clear.onclick=()=>{if(!confirm('Clear this role’s connection profile from this browser?'))return;profile={};localStorage.removeItem(STORE);for(const n of cards.values()){n.path.value='';n.endpoint.value='';n.action.value='';n.status.textContent='Not configured';n.status.dataset.state='pending'}tell('Local profile cleared')};
})();