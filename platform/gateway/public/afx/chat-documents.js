(()=>{'use strict';
const extensions=new Set('cmd bat conf scss txt md markdown csv tsv json jsonl xml html htm css js mjs ts tsx jsx py rb php java c cpp h hpp cs go rs sh bash ps1 sql yaml yml ini toml log srt vtt svg r lua swift kt dart diff patch'.split(' '));
const packaged=new Set(['docx','xlsx','pptx','odt','ods','odp','epub','zip']);
const defaultBudget=240000;
const ext=f=>f.name.toLowerCase().split('.').pop();
function supports(f){return !!f&&(extensions.has(ext(f))||ext(f)==='pdf'||packaged.has(ext(f))||/^text\//.test(f.type)||/^(README|LICENSE|Dockerfile|Makefile|\.gitignore)(\..*)?$/i.test(f.name));}
async function extractPackage(file,signal,query,cap){
 const {unzip}=await import('/afx/files.js?v=271aaa');const entries=await unzip(file,{inspection:ext(file)==='zip'});const kind=ext(file);let text='',truncated=false,readBytes=0;const ordered=[...entries.keys()].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
 const stop=()=>{if(signal?.aborted)throw new DOMException('Aborted','AbortError');};
 function append(s){if(text.length+s.length>cap){truncated=true;text+=s.slice(0,Math.max(0,cap-text.length));}else text+=s;}
 async function read(name){stop();const r=entries.get(name);if(!r)return null;if(r.size>Math.max(4*1024*1024,cap*4)||readBytes+r.size>Math.max(16*1024*1024,cap*16)){truncated=true;return null;}readBytes+=r.size;return new TextDecoder('utf-8',{fatal:true}).decode(await r.read());}
 async function xml(name){const raw=await read(name);if(raw===null)return null;if(/<!DOCTYPE|<!ENTITY/i.test(raw))throw Error('Document contains unsupported XML declarations.');const d=new DOMParser().parseFromString(raw,'application/xml');if(d.getElementsByTagName('parsererror').length)throw Error('Invalid document XML: '+name);return d;}
 const nodes=(root,tag)=>Array.from(root.getElementsByTagNameNS('*',tag));
 const vals=(root,tag)=>nodes(root,tag).map(n=>n.textContent||'');
 if(kind==='docx'){
  if(!entries.has('word/document.xml'))throw Error('Missing Word document body.');
  for(const name of ordered.filter(n=>/^word\/(document|header\d+|footer\d+|footnotes|endnotes)\.xml$/.test(n))){if(text.length>=cap){truncated=true;break;}const d=await xml(name);if(d)append('['+name+']\n'+nodes(d,'p').map(p=>vals(p,'t').join('')).join('\n')+'\n');}
 }else if(kind==='pptx'){
  const slides=ordered.filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n));if(!slides.length)throw Error('No PowerPoint slides found.');
  for(const name of slides){if(text.length>=cap){truncated=true;break;}const d=await xml(name);if(d)append('['+name+']\n'+vals(d,'t').join('\n')+'\n');}
 }else if(kind==='xlsx'){
  const shared=await xml('xl/sharedStrings.xml');const strings=shared?nodes(shared,'si').map(n=>vals(n,'t').join('')):[];
  const sheets=ordered.filter(n=>/^xl\/worksheets\/sheet\d+\.xml$/.test(n));if(!sheets.length)throw Error('No Excel worksheets found.');
  for(const name of sheets){if(text.length>=cap){truncated=true;break;}const d=await xml(name);if(!d)continue;append('['+name+']\n');for(const row of nodes(d,'row')){const cells=nodes(row,'c').map(c=>{const type=c.getAttribute('t'),v=vals(c,'v')[0]||'',formula=vals(c,'f')[0];const value=type==='s'?(strings[Number(v)]??'[unavailable shared value]'):type==='inlineStr'?vals(c,'t').join(''):v;return (c.getAttribute('r')||'')+': '+value+(formula?' [formula: '+formula+']':'');});append(cells.join('\t')+'\n');if(text.length>=cap){truncated=true;break;}}}
 }else if(['odt','ods','odp'].includes(kind)){
  const d=await xml('content.xml');if(!d)throw Error('Missing OpenDocument content.');for(const p of Array.from(d.getElementsByTagNameNS('urn:oasis:names:tc:opendocument:xmlns:text:1.0','p'))){append((p.textContent||'')+'\n');if(text.length>=cap){truncated=true;break;}}
 }else if(kind==='epub'){
  for(const name of ordered.filter(n=>/\.(xhtml|html|htm)$/i.test(n))){if(text.length>=cap){truncated=true;break;}const d=await xml(name);if(!d)continue;for(const tag of ['script','style','iframe','object','embed','link','img','video','audio','source'])nodes(d,tag).forEach(n=>n.remove());append('['+name+']\n'+(nodes(d,'body')[0]?.textContent||'')+'\n');}
 }else{
  const blocked=n=>/(^|\/)(\.git|node_modules|\.env[^/]*|\.dev\.vars[^/]*|credentials[^/]*|secrets?[^/]*)(\/|$)|\.(pem|key|p12|pfx)$/i.test(n);
  const candidates=ordered.filter(n=>!blocked(n)&&!n.endsWith('/')&&(extensions.has(n.toLowerCase().split('.').pop())||/^(README|Dockerfile|Makefile)(\..*)?$/i.test(n.split('/').pop())));
  const words=[...new Set(String(query||'').toLowerCase().match(/[a-z0-9_.-]{3,}/g)||[])].filter(w=>!['the','and','for','this','that','with','what','inspect','file','files','contents','explain','attached','please'].includes(w));
  const priority=n=>words.reduce((k,w)=>k+(n.toLowerCase().includes(w)?20:0),0)+(/(^|\/)(readme[^/]*|package\.json|wrangler\.toml|schema\.sql|requirements\.txt|pyproject\.toml|main\.[^/]+|index\.[^/]+|app\.[^/]+)$/i.test(n)?8:0);
  candidates.sort((a,b)=>priority(b)-priority(a)||a.localeCompare(b));
  const inventory=ordered.filter(n=>!blocked(n)).map(n=>n+' ('+entries.get(n).size+' bytes)').join('\n');
  append('Archive inventory: '+ordered.length+' entries; '+candidates.length+' eligible source/text files. Credentials and vendored dependency paths excluded.\n'+inventory.slice(0,Math.floor(cap*.2))+'\n');if(inventory.length>Math.floor(cap*.2))truncated=true;
  let count=0;const chunks=[];let totalChars=0;
  for(const name of candidates){let raw;try{raw=await read(name);}catch(e){if(signal?.aborted)throw e;truncated=true;continue;}if(raw===null||raw.includes('\0')){truncated=true;continue;}count++;totalChars+=raw.length;
    for(let offset=0;offset<raw.length;offset+=8000){const part=raw.slice(offset,offset+8000),lower=part.toLowerCase();const score=priority(name)+words.reduce((n,w)=>n+(lower.includes(w)?14:0),0)+(offset===0?3:0);chunks.push({name,offset,part,score});}
  }
  chunks.sort((a,b)=>b.score-a.score||a.offset-b.offset||a.name.localeCompare(b.name));let included=0;
  for(const chunk of chunks){const label='\n['+chunk.name+' · character '+chunk.offset+']\n';if(text.length+label.length+chunk.part.length>cap)continue;append(label+chunk.part+'\n');included+=chunk.part.length;}
  if(included<totalChars||count<candidates.length)truncated=true;
  if(!count||!included)throw Error('ZIP inventory found, but no source content fits the configured model context. Use a focused query or the local Files workspace.');

 }
 if(!text.trim())throw Error('No supported text found in this package.');return {text,truncated};
}
async function extract(file,signal,query,budget=defaultBudget){const cap=Math.max(1,budget);if(!supports(file))throw Error('Unsupported document. Use PDF, Office, OpenDocument, EPUB, ZIP, text or source code.');if(signal?.aborted)throw new DOMException('Aborted','AbortError');const raw=await file.arrayBuffer();const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),n=>n.toString(16).padStart(2,'0')).join('');let text='',pages,method='browser-text',truncated=false;
 if(ext(file)==='pdf'){method='browser-pdf-text';const pdf=await import('/afx/vendor/pdfjs/pdf.mjs');pdf.GlobalWorkerOptions.workerSrc='/afx/vendor/pdfjs/pdf.worker.mjs';const task=pdf.getDocument({data:raw,isEvalSupported:false,enableXfa:false,cMapUrl:'/afx/vendor/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'/afx/vendor/pdfjs/standard_fonts/',wasmUrl:'/afx/vendor/pdfjs/wasm/'});const abort=()=>{void task.destroy().catch(()=>{});};signal?.addEventListener('abort',abort,{once:true});try{const doc=await task.promise;pages=doc.numPages;for(let i=1;i<=pages;i++){if(signal?.aborted)throw new DOMException('Aborted','AbortError');const page=await doc.getPage(i);const c=await page.getTextContent();text+='\n[Page '+i+']\n'+c.items.map(x=>x.str||'').join(' ');page.cleanup();if(text.length>cap){truncated=true;break;}}}finally{signal?.removeEventListener('abort',abort);await task.destroy();}}
 else if(packaged.has(ext(file))){method='browser-package-text';const result=await extractPackage(file,signal,query,cap);text=result.text;truncated=result.truncated;}
 else{text=new TextDecoder('utf-8',{fatal:true}).decode(raw);if(text.includes('\0'))throw Error('Binary or unsupported text encoding.');}
 if(!text.trim()||!text.replace(/\[Page \d+\]/g,'').trim())throw Error('No extractable text. Scanned PDFs require OCR outside this tool.');if(text.length>cap){truncated=true;const words=String(query||'').toLowerCase().match(/[a-z0-9_.-]{3,}/g)||[];const chunks=[];for(let offset=0;offset<text.length;offset+=8000){const part=text.slice(offset,offset+8000),lower=part.toLowerCase();chunks.push({offset,part,score:words.reduce((n,w)=>n+(lower.includes(w)?1:0),0)});}chunks.sort((a,b)=>b.score-a.score||a.offset-b.offset);let used=0;const chosen=[];for(const c of chunks){if(used+c.part.length+80>cap)continue;used+=c.part.length+80;chosen.push(c);}if(chosen.length){text=chosen.sort((a,b)=>a.offset-b.offset).map(c=>'[Source character '+c.offset+']\n'+c.part).join('\n');}}return {name:file.name.slice(0,180),mime:file.type||'application/octet-stream',size_bytes:file.size,...(pages?{pages}:{}),sha256,extracted_text:text.slice(0,cap),truncated,extraction_method:method};}
 async function review(attachment,signal){if(signal?.aborted)throw new DOMException('Aborted','AbortError');return new Promise((resolve,reject)=>{const d=document.createElement('dialog'),h=document.createElement('h2'),p=document.createElement('p'),ta=document.createElement('textarea'),yes=document.createElement('button'),no=document.createElement('button');h.textContent='Review document context';p.textContent='Only the editable extracted text below will be sent to the AI, with file metadata. '+(attachment.truncated?'The extraction was truncated. ':'')+'Remove anything private.';ta.value=attachment.extracted_text;ta.rows=12;ta.setAttribute('aria-label','Text to send to AI');yes.textContent='Send reviewed text';yes.type='button';no.textContent='Cancel';no.type='button';d.className='afx-document-review';d.append(h,p,ta,yes,no);let done=false;function finish(ok){if(done)return;done=true;signal?.removeEventListener('abort',cancel);d.close();d.remove();if(ok&&ta.value.trim())resolve({...attachment,extracted_text:ta.value});else reject(Error('Attachment transmission cancelled'));}const cancel=()=>finish(false);yes.onclick=()=>finish(true);no.onclick=cancel;d.addEventListener('cancel',e=>{e.preventDefault();cancel();});signal?.addEventListener('abort',cancel,{once:true});document.body.append(d);d.showModal();});}
 window.AFXChatDocuments={supports,extract,review};})();
