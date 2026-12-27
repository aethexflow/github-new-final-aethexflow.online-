/* AethexFlow local file workspace. Never uploads or executes imported content. */
const enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
const TEXT_LIMIT=2*1024*1024, COUNT=65534;
const fileBudget=()=>{
 let value;try{value=localStorage.getItem('afx.browser.fileBudgetMiB');}catch{}
 if(value!==null&&value!==undefined&&/^\d+$/.test(value)&&Number.isSafeInteger(Number(value)))return Number(value)===0?Infinity:Number(value)*1024*1024;
 return Math.max(256,Math.floor((typeof navigator!=='undefined'&&navigator.deviceMemory||4)*128))*1024*1024;
};
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const btn=(text,fn)=>{const b=el('button',text);b.type='button';b.onclick=fn;return b;};
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const u16=(v,o)=>v.getUint16(o,true),u32=(v,o)=>v.getUint32(o,true);
const p16=(v,o,n)=>v.setUint16(o,n,true),p32=(v,o,n)=>v.setUint32(o,n,true);
const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i&1)?0xedb88320^(i>>>1):i>>>1;return i>>>0;});
function crc(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function safeName(s){if(typeof s!=='string'||!s||s.length>1024||/[\x00-\x1f\\:]/.test(s)||s.startsWith('/')||s.split('/').some((p,i,a)=>p==='.'||p==='..'||(!p&&i!==a.length-1)))throw Error('Unsafe archive path: '+s);return s;}
function zipRecord(file){return {size:file.size,blob:file,async read(){return new Uint8Array(await file.arrayBuffer());}};}
export async function unzip(file,{inspection=false}={}){
 const maxEntries=COUNT, maxExpanded=inspection?8*1024*1024*1024:fileBudget();
 if(!inspection&&file.size>fileBudget())throw Error('Archive exceeds the browser editing/export workspace memory budget. Chat inspection can read larger ZIPs.');
 const tail=new Uint8Array(await file.slice(Math.max(0,file.size-65557)).arrayBuffer()), tv=view(tail);let e=-1;
 for(let i=tail.length-22;i>=0;i--)if(u32(tv,i)===0x06054b50&&i+22+u16(tv,i+20)===tail.length){e=i;break;}
 if(e<0)throw Error('ZIP directory missing or invalid.');
 const count=u16(tv,e+10),length=u32(tv,e+12),start=u32(tv,e+16);
 if(u16(tv,e+4)||u16(tv,e+6)||u16(tv,e+8)!==count||count===65535||count>maxEntries||length>16*1024*1024||start+length>file.size-tail.length+e)throw Error('Unsupported multi-disk, ZIP64 or oversized ZIP.');
 const bytes=new Uint8Array(await file.slice(start,start+length).arrayBuffer()),v=view(bytes),out=new Map();let pos=0,total=0;
 for(let i=0;i<count;i++){
  if(pos+46>bytes.length||u32(v,pos)!==0x02014b50)throw Error('Invalid ZIP directory entry.');
  const flags=u16(v,pos+8),method=u16(v,pos+10),checksum=u32(v,pos+16),packed=u32(v,pos+20),size=u32(v,pos+24),nl=u16(v,pos+28),xl=u16(v,pos+30),cl=u16(v,pos+32),offset=u32(v,pos+42),attrs=u32(v,pos+38);
  if(pos+46+nl+xl+cl>bytes.length||flags&0x2041||![0,8].includes(method)||u16(v,pos+34)||[packed,size,offset].includes(0xffffffff)||offset+30>start||((attrs>>>16)&0xf000)===0xa000)throw Error('Encrypted, linked or unsupported ZIP entry.');
  const name=safeName(dec.decode(bytes.subarray(pos+46,pos+46+nl)));pos+=46+nl+xl+cl;
  if(out.has(name))throw Error('Duplicate ZIP path: '+name);total+=size;if(total>maxExpanded||(!inspection&&size>fileBudget())||(name.endsWith('/')&&size!==0))throw Error('Expanded ZIP exceeds safe browser limits.');
  out.set(name,{size,async read(){
    const h=view(new Uint8Array(await file.slice(offset,offset+30).arrayBuffer()));
    if(u32(h,0)!==0x04034b50||u16(h,8)!==method||(u16(h,6)&0x2041))throw Error('Invalid ZIP local header.');
    const from=offset+30+u16(h,26)+u16(h,28);if(from+packed>start)throw Error('ZIP entry exceeds archive bounds.');
    const raw=file.slice(from,from+packed);let result;
    if(method===0){if(packed!==size)throw Error('Invalid stored entry size.');result=new Uint8Array(await raw.arrayBuffer());}
    else {if(typeof DecompressionStream!=='function')throw Error('This browser does not support ZIP decompression.');let reader;
      try{reader=raw.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();}catch{throw Error('Raw ZIP decompression is unsupported in this browser.');}
      const chunks=[];let n=0;try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>size){await reader.cancel();throw Error('ZIP expansion exceeds declared size.');}chunks.push(value);}}finally{reader.releaseLock();}result=new Uint8Array(n);let at=0;for(const chunk of chunks){result.set(chunk,at);at+=chunk.length;}
    }
    if(result.length!==size||crc(result)!==checksum)throw Error('ZIP integrity check failed: '+name);return result;
  }});
 }
 return out;
}
export async function pack(entries){
 if(entries.size>COUNT)throw Error('Too many entries for browser ZIP export.');
 let total=0,offset=0;const parts=[],central=[];
 for(const [name,record] of entries){
  const nb=enc.encode(safeName(name));total+=record.size;if(total>fileBudget())throw Error('Browser file memory budget exceeded. Increase it in Settings or use Aethi.');if(record.size>=0xffffffff||offset+30+nb.length+record.size>=0xffffffff)throw Error('ZIP64 is required. Use Aethi for this archive.');
  const data=await record.read();if(data.length!==record.size)throw Error('Unexpected file size.');const sum=crc(data);
  const h=new Uint8Array(30+nb.length),hv=view(h);p32(hv,0,0x04034b50);p16(hv,4,20);p16(hv,6,0x800);p16(hv,12,0x21);p32(hv,14,sum);p32(hv,18,data.length);p32(hv,22,data.length);p16(hv,26,nb.length);h.set(nb,30);
  const c=new Uint8Array(46+nb.length),cv=view(c);p32(cv,0,0x02014b50);p16(cv,4,20);p16(cv,6,20);p16(cv,8,0x800);p16(cv,14,0x21);p32(cv,16,sum);p32(cv,20,data.length);p32(cv,24,data.length);p16(cv,28,nb.length);if(name.endsWith('/'))p32(cv,38,16);p32(cv,42,offset);c.set(nb,46);central.push(c);parts.push(h,data);offset+=h.length+data.length;
 }
 if(offset+central.reduce((n,c)=>n+c.length,0)+22>=0xffffffff)throw Error('ZIP64 is required. Use Aethi for this archive.');
 const end=new Uint8Array(22),ev=view(end);p32(ev,0,0x06054b50);p16(ev,8,entries.size);p16(ev,10,entries.size);p32(ev,12,central.reduce((n,b)=>n+b.length,0));p32(ev,16,offset);return new Blob([...parts,...central,end],{type:'application/zip'});
}
function download(blob,name){const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=name.split('/').pop()||'output';a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);}
const types={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',bmp:'image/bmp',mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime',mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',m4a:'audio/mp4',flac:'audio/flac'};
const ext=n=>n.split('.').pop().toLowerCase();
const isText=n=>/^(txt|md|log|json|jsonl|xml|yaml|yml|csv|tsv|py|js|jsx|ts|tsx|html|htm|css|scss|svg|sql|cmd|bat|sh|ps1|ini|toml|conf|c|h|cpp|cs|java|rs|go|rb|php|srt|vtt|gitignore|env|dockerfile|makefile)$/.test(ext(n))||/^(README|LICENSE|Dockerfile|Makefile)(\..*)?$/i.test(n.split('/').pop());
export function mount(box,{initialText,initialName='response.md',sendContext,sendImage}={}){
 const entries=new Map();let current='',url=null,disposed=false,busy=false,seq=0,editor=null,baseline='';
 const status=el('p','Files stay in this browser until you explicitly send selected context.','afx-notice'),list=el('div',undefined,'afx-file-list'),preview=el('div',undefined,'afx-file-preview'),search=el('input');search.type='search';search.placeholder='Find a file by name';search.setAttribute('aria-label','Find a file');
 const tools=el('div',undefined,'afx-file-actions'),pick=el('input');pick.type='file';pick.multiple=true;pick.setAttribute('aria-label','Choose files or ZIP archives');
 const folder=el('input');folder.type='file';folder.multiple=true;folder.setAttribute('webkitdirectory','');folder.setAttribute('aria-label','Choose a folder');folder.hidden=true;
 const path=el('input');path.placeholder='New file name, e.g. notes.txt';path.setAttribute('aria-label','New file name');
 function revoke(){if(url){URL.revokeObjectURL(url);url=null;}}
 const notify=s=>{if(!disposed)status.textContent=s;};
 function dirty(){return editor&&editor.value!==baseline;}
 function allowDiscard(){return !dirty()||confirm('Discard unsaved editor changes?');}
 function add(name,record,target=entries){safeName(name);if(target.has(name))throw Error('File already exists: '+name);if(target.size>=COUNT)throw Error('File limit reached.');target.set(name,record);}
 function textRecord(s){const blob=new Blob([s],{type:'text/plain;charset=utf-8'});return zipRecord(blob);}
 function drawList(){list.replaceChildren();const q=search.value.toLowerCase();for(const [name,rec] of entries){if(!name.toLowerCase().includes(q))continue;const b=btn(name+(name.endsWith('/')?'':' · '+Math.ceil(rec.size/1024)+' KB'),()=>open(name));b.className='afx-file-row';if(name===current)b.setAttribute('aria-current','true');list.append(b);}if(!list.children.length)list.append(el('p','No matching files.','afx-notice'));}
 async function open(name){if(disposed||busy||!allowDiscard())return;const rec=entries.get(name);if(!rec)return;const id=++seq;current=name;editor=null;baseline='';revoke();drawList();preview.replaceChildren(el('h3',name));if(name.endsWith('/'))return;
 const actions=el('div',undefined,'afx-file-actions');preview.append(actions);actions.append(btn('Download file',async()=>{try{if(dirty()){notify('Save editor changes before downloading.');return;}const latest=entries.get(name);if(!latest)return;download(latest.blob||new Blob([await latest.read()]),name);}catch(e){notify(e.message);}}),btn('Remove',()=>{if(confirm('Remove this file from the workspace?')){seq++;entries.delete(name);current='';editor=null;revoke();preview.replaceChildren();drawList();}}));
 try{
  if(isText(name)&&rec.size<=TEXT_LIMIT){const text=dec.decode(await rec.read());if(disposed||id!==seq)return;const ed=el('textarea');editor=ed;baseline=text;ed.value=text;ed.spellcheck=false;ed.setAttribute('aria-label','Edit '+name);ed.className='afx-source-editor';preview.append(ed);
   actions.append(btn('Save changes',()=>{entries.set(name,textRecord(ed.value));baseline=ed.value;notify('Saved to this local workspace.');drawList();}),btn('Save to device…',async()=>{if(dirty()){entries.set(name,textRecord(ed.value));baseline=ed.value;drawList();}try{const latest=entries.get(name);if(!latest)return;const data=latest.blob||new Blob([await latest.read()]);if(typeof window.showSaveFilePicker==='function'){const handle=await window.showSaveFilePicker({suggestedName:name.split('/').pop()});const writer=await handle.createWritable();try{await writer.write(data);await writer.close();}catch(e){await writer.abort().catch(()=>{});throw e;}notify('Saved to selected device file.');}else{download(data,name);notify('Updated file downloaded.');}}catch(e){if(e.name!=='AbortError')notify(e.message);}}),btn('Copy text',async()=>{try{await navigator.clipboard.writeText(ed.value);notify('Copied.');}catch(e){notify(e.message);}}),btn('Save as new file',()=>{try{const entered=prompt('File name or relative path',name);if(entered===null)return;const dest=safeName(entered.trim());if(dest.endsWith('/'))throw Error('Enter a file name.');add(dest,textRecord(ed.value));drawList();notify('Created '+dest+' in the workspace.');}catch(e){notify(e.message);}}));
   if(ext(name)==='json')actions.append(btn('Format JSON',()=>{try{ed.value=JSON.stringify(JSON.parse(ed.value),null,2);notify('Valid JSON. Save changes to keep formatting.');}catch(e){notify('Invalid JSON: '+e.message);}}));
   if(sendContext)actions.append(btn('Use selected text in chat',()=>{const t=ed.value.substring(ed.selectionStart,ed.selectionEnd)||ed.value;if(!t.trim()){notify('Select or enter text first.');return;}if(enc.encode(t).length>30000){notify('Select a smaller relevant section (up to 30 KB).');return;}sendContext(name,t);}));
  }else if(types[ext(name)]){const type=types[ext(name)];const blob=rec.blob?rec.blob.slice(0,rec.size,type):new Blob([await rec.read()],{type});if(disposed||id!==seq)return;url=URL.createObjectURL(blob);const tag=type.split('/')[0]==='image'?'img':type.split('/')[0];const media=el(tag);media.src=url;if(tag==='img'){media.alt=name;media.onload=()=>{if(id===seq)notify(media.naturalWidth+' × '+media.naturalHeight+' pixels.');};actions.append(btn('Resize image / save JPG',async()=>{try{await media.decode();const n=Number(prompt('Maximum width or height in pixels','1280'));if(!Number.isInteger(n)||n<1||n>4096)return;const s=Math.min(1,n/Math.max(media.naturalWidth,media.naturalHeight)),c=el('canvas');c.width=Math.max(1,Math.round(media.naturalWidth*s));c.height=Math.max(1,Math.round(media.naturalHeight*s));const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(media,0,0,c.width,c.height);const b=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.85));if(!b)throw Error('Image conversion failed.');download(b,name.replace(/\.[^.]+$/,'')+'.jpg');}catch(e){notify(e.message);}}));if(sendImage)actions.append(btn('Use image in AI chat',()=>sendImage(new File([blob],name.split('/').pop(),{type}))));
   }else{media.controls=true;media.preload='metadata';if(tag==='video')actions.append(btn('Save current frame',()=>{if(!media.videoWidth||media.readyState<2){notify('Wait for a video frame.');return;}const c=el('canvas');c.width=media.videoWidth;c.height=media.videoHeight;c.getContext('2d').drawImage(media,0,0);c.toBlob(b=>{if(b)download(b,'frame.png');},'image/png');}));}media.onerror=()=>notify('This browser cannot preview this format or codec. Download is still available.');preview.append(media);
  }else preview.append(el('p','This format can be stored and downloaded unchanged. In-browser editing or preview is not available.','afx-notice'));
 }catch(e){if(id===seq)notify(e.message);}
 }
 async function importFiles(files){if(disposed||busy)return;busy=true;try{const next=new Map(entries);for(const f of files){if(ext(f.name)==='zip'&&!f.webkitRelativePath){const z=await unzip(f);for(const [n,rec] of z)add(n,rec,next);}else add(f.webkitRelativePath||f.name,zipRecord(f),next);}let size=0;for(const rec of next.values()){size+=rec.size;if(size>fileBudget())throw Error('Workspace exceeds 128 MiB. Use smaller files or Aethi.');}if(disposed)return;entries.clear();for(const [n,rec] of next)entries.set(n,rec);drawList();notify(entries.size+' local entries. Select a file to open.');}catch(e){notify(e.message);}finally{busy=false;pick.value='';folder.value='';}}
 pick.onchange=()=>importFiles([...pick.files]);folder.onchange=()=>importFiles([...folder.files]);search.oninput=drawList;
 const exportZip=btn('Download project ZIP',async()=>{if(busy||disposed)return;if(dirty()){notify('Save editor changes before exporting.');return;}if(!entries.size){notify('Add files first.');return;}busy=true;exportZip.disabled=true;try{const zip=await pack(entries);if(!disposed)download(zip,'AethexFlow-project.zip');notify('Project ZIP prepared.');}catch(e){notify(e.message);}finally{busy=false;exportZip.disabled=false;}});
 tools.append(btn('Choose folder',()=>folder.click()),exportZip);
 if(navigator.mediaDevices?.getDisplayMedia)tools.append(btn('Capture screen',async()=>{if(busy)return;let stream;try{stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});const v=el('video');v.muted=true;v.srcObject=stream;await v.play();if(disposed)return;if(!v.videoWidth)throw Error('No screen frame available.');const c=el('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));if(!blob)throw Error('Capture failed.');await importFiles([new File([blob],'screen-'+Date.now()+'.png',{type:'image/png'})]);}catch(e){notify(e.message);}finally{stream?.getTracks().forEach(t=>t.stop());}}));
 const create=el('div',undefined,'afx-file-actions');create.append(path,btn('Create empty file',()=>{if(busy)return;try{const name=safeName(path.value.trim());if(name.endsWith('/'))throw Error('Enter a file name.');add(name,textRecord(''));path.value='';drawList();open(name);}catch(e){notify(e.message);}}));
 box.append(status,pick,folder,tools,create,search,list,preview);box.addEventListener('dragover',e=>e.preventDefault());box.addEventListener('drop',e=>{e.preventDefault();importFiles([...e.dataTransfer.files]);});
 if(typeof initialText==='string'){try{add(safeName(initialName),textRecord(initialText));const langExt={python:'py',py:'py',javascript:'js',js:'js',typescript:'ts',ts:'ts',json:'json',html:'html',css:'css',xml:'xml',yaml:'yaml',yml:'yml',sql:'sql',bash:'sh',sh:'sh',powershell:'ps1',bat:'bat',cmd:'cmd',text:'txt',markdown:'md',csv:'csv'};let n=0;for(const m of initialText.matchAll(/^\s*```([\w+-]*)[^\S\n]*\r?\n([\s\S]*?)^\s*```[^\S\n]*$/gm)){if(++n>50)break;add('code-'+n+'.'+(langExt[m[1].toLowerCase()]||'txt'),textRecord(m[2]));}}catch(e){notify(e.message);}}drawList();if(entries.size)open(entries.keys().next().value);
 return ()=>{disposed=true;seq++;revoke();entries.clear();};
}
