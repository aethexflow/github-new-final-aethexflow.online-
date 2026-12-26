import {openFile,packet,applyEdits,exportFile,getText,digest} from './file-packets.mjs';
const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n};
const button=(text,fn)=>{const b=node('button',text);b.type='button';b.onclick=fn;return b};
function save(blob,name){const url=URL.createObjectURL(blob),a=node('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
const schema='aethexflow.file-packet.v1';
function parseReply(text){
 for(const chunk of [text.trim(),...Array.from(text.matchAll(/\x60\x60\x60(?:json)?\s*([\s\S]*?)\x60\x60\x60/gi),x=>x[1])]){
  try{const p=JSON.parse(chunk);if(p.schema===schema&&p.direction==='write')return p}catch{}
 }return null;
}
export function mount(form,prompt,onStatus){
 let docs=[],selected=new Set(),ready=null;
 const trigger=button('Structured file packets',async()=>{
  const d=node('dialog'),h=node('h2','Inspect, edit and rebuild files'),pick=node('input'),entries=node('div'),status=node('p');pick.type='file';pick.multiple=true;
  d.append(h,node('p','Choose files, then select only the entries you want to share. Originals remain local. ZIP and Office packages retain unedited entries.'),pick,entries,status);
  async function draw(){entries.replaceChildren();for(const f of docs){const group=node('details');group.open=true;group.append(node('summary',f.name));for(const [path,r] of f.entries){if(path.endsWith('/'))continue;const line=node('label'),check=node('input');check.type='checkbox';const key=f.id+'\0'+path;check.checked=selected.has(key);check.onchange=()=>check.checked?selected.add(key):selected.delete(key);line.append(check,document.createTextNode(path+' · '+r.size+' bytes'));line.style.display='block';group.append(line);}entries.append(group);}}
  pick.onchange=async()=>{try{for(const f of pick.files)docs.push(await openFile(f));await draw();}catch(e){status.textContent=e.message;}};
  d.append(button('Clear packets',()=>{docs=[];selected.clear();ready=null;draw();}),button('Review & attach JSON',async()=>{
   try{if(!docs.length)throw Error('Choose files first');const data=await packet(docs,selected),raw=JSON.stringify(data);const review=node('textarea');review.rows=14;review.value=raw;review.style.width='100%';review.readOnly=true;entries.replaceChildren(node('p','Review exactly what will be shared, including entry names and selected text.'),review);status.replaceChildren(button('Attach reviewed packet',()=>{ready={data,raw};d.close();onStatus('Structured packet attached. Ask AI to edit selected entries.');}));}catch(e){status.textContent=e.message;}
  }),button('Export local originals/edits',async()=>{try{for(const f of docs)save(await exportFile(f),f.name);}catch(e){status.textContent=e.message;}}),button('Close',()=>d.close()));
  d.addEventListener('close',()=>d.remove());document.body.append(d);await draw();d.showModal();
 });
 form.append(trigger);
 return {
 async attachment(){if(!ready)return null;return {name:'aethexflow-file-packet.json',mime:'application/json',size_bytes:new TextEncoder().encode(ready.raw).length,sha256:await digest(new TextEncoder().encode(ready.raw)),extraction_method:'structured-local-file-packet',truncated:false,extracted_text:ready.raw};},
 instruction(){return ready?'\n\nFor file modifications return a JSON code block with schema "aethexflow.file-packet.v1", direction "write", edits array of {document:document.id,path,baseSha256:entry.sha256,content:complete new text}. Only edit selected text with a matching hash. For new standalone text files use creates array of {name,content}. Do not invent original bytes.':'';},
 attachReply(container,text){const p=parseReply(text);if(!p)return;container.append(button('Review & export file changes',async()=>{try{const edits=p.edits||[],creates=p.creates||[];if(!Array.isArray(edits)||!Array.isArray(creates)||(!edits.length&&!creates.length))throw Error('Invalid write packet');for(const c of creates)if(typeof c.content!=='string'||typeof c.name!=='string'||!c.name||/[\\/:\x00-\x1f]/.test(c.name)||c.name==='.'||c.name==='..')throw Error('Unsafe output filename');if(!confirm('Apply '+edits.length+' text edit(s) and create '+creates.length+' file(s)? Downloads preserve original filenames and format.'))return;if(edits.length){await applyEdits(docs,{...p,edits});for(const f of docs.filter(f=>edits.some(e=>e.document===f.id)))save(await exportFile(f),f.name);ready=null;}for(const c of creates)save(new Blob([c.content]),c.name);onStatus('Verified write packet exported locally.');}catch(e){onStatus(e.message);}}));}
 };
}
window.AFXPacketUI={mount};
