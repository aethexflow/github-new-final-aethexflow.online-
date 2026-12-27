/* Standalone local-first workspace pages; never upload local files. */
(()=>{'use strict';
let dispose=()=>{};
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const btn=(text,fn,cls='st-button')=>{const n=el('button',text,cls);n.type='button';n.onclick=fn;return n;};
const add=(p,...nodes)=>{p.append(...nodes);return p;};
const panel=(title,desc)=>add(el('section',undefined,'st-panel'),el('h2',title),...(desc?[el('p',desc,'st-muted')]:[]));
const input=(type,label)=>{const n=el('input');n.type=type;n.setAttribute('aria-label',label);return n;};
const status=(text)=>{const n=el('p',text,'st-status');n.setAttribute('role','status');return n;};
const heading=(root,title,desc)=>root.append(add(el('header',undefined,'st-heading'),el('div','AETHEXFLOW / WORKSPACE','st-kicker'),el('h1',title),el('p',desc,'st-muted')));
const download=(name,text,type='text/plain')=>{const u=URL.createObjectURL(new Blob([text],{type}));const a=el('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1500);};
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const metric=(label,value)=>add(el('div',undefined,'afx-page-metric'),el('small',label),el('strong',String(value)));
function pdfAudit(root){
 heading(root,'PDF audit','Inspect a PDF locally: readability, page sizes, metadata, annotations and document structure. Nothing is uploaded.');
 const controls=panel('Select PDF','Choose a PDF up to 100 MB. Password-protected documents can be opened with their password.');
 const file=input('file','PDF document');file.accept='.pdf,application/pdf';
 const pass=input('password','Optional PDF password');pass.placeholder='PDF password (if required)';pass.autocomplete='off';
 const msg=status('Select a document to begin.'),out=panel('Audit results');
 const progress=el('progress');progress.hidden=true;progress.max=1;progress.value=0;
 const exportButton=btn('Export audit JSON',()=>{if(report)download('pdf-audit.json',JSON.stringify(report,null,2),'application/json');});
 const textButton=btn('Export extracted text',()=>{if(report)download('pdf-extracted-text.txt',texts.map((t,i)=>'--- Page '+(i+1)+' ---\n'+t).join('\n\n'));});
 const stop=btn('Cancel',()=>{epoch++;void task?.destroy().catch(()=>{});task=null;run.disabled=false;stop.disabled=true;progress.hidden=true;msg.textContent='Audit cancelled.';});
 let task=null,epoch=0,report=null,texts=[],active=true;exportButton.disabled=textButton.disabled=stop.disabled=true;
 const result=el('div');
 const run=btn('Audit PDF',async()=>{
  if(!file.files[0]){msg.textContent='Select a PDF first.';return;}
  const selected=file.files[0];if(selected.size>100*1024*1024){msg.textContent='Choose a PDF below 100 MB.';return;}
  const current=++epoch;run.disabled=true;stop.disabled=false;exportButton.disabled=textButton.disabled=true;report=null;texts=[];result.replaceChildren();progress.hidden=false;progress.value=0;msg.textContent='Loading local PDF engine…';
  let doc=null;try{
   const pdf=await import('/afx/vendor/pdfjs/pdf.mjs');
   if(!active||epoch!==current)return;
   pdf.GlobalWorkerOptions.workerSrc='/afx/vendor/pdfjs/pdf.worker.mjs';
   const data=new Uint8Array(await selected.arrayBuffer());if(!active||epoch!==current)return;
   const sha256=hex(await crypto.subtle.digest('SHA-256',data));
   task=pdf.getDocument({data,password:pass.value||undefined,isEvalSupported:false,enableXfa:false,cMapUrl:'/afx/vendor/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'/afx/vendor/pdfjs/standard_fonts/',wasmUrl:'/afx/vendor/pdfjs/wasm/',useWasm:true});pass.value='';
   doc=await task.promise;if(!active||epoch!==current)return;
   const meta=await doc.getMetadata().catch(()=>null),permissions=await doc.getPermissions().catch(()=>null),formFields=await doc.getFieldObjects().catch(()=>null),embedded=await doc.getAttachments().catch(()=>null);
   const js=typeof doc.getJSActions==='function'?await doc.getJSActions().catch(()=>null):null;
   const pages=[],findings=[];let textPages=0,annotations=0,links=0;progress.max=doc.numPages;
   for(let n=1;n<=doc.numPages;n++){
    if(!active||epoch!==current)return;msg.textContent='Inspecting page '+n+' of '+doc.numPages;
    const page=await doc.getPage(n);const view=page.getViewport({scale:1});
    let text='',ann=[],warnings=[];
    try{const t=await page.getTextContent();text=t.items.map(item=>typeof item.str==='string'?item.str+(item.hasEOL?'\n':' '):'').join('').trim();}catch{warnings.push('Text extraction failed');}
    try{ann=await page.getAnnotations({intent:'display'});}catch{warnings.push('Annotation inspection failed');}
    const linkCount=ann.filter(a=>a.subtype==='Link').length;
    if(text)textPages++;annotations+=ann.length;links+=linkCount;texts.push(text);
    pages.push({page:n,widthPoints:Math.round(view.width*100)/100,heightPoints:Math.round(view.height*100)/100,rotation:page.rotate,textCharacters:text.length,annotationCount:ann.length,linkCount,warnings});
    page.cleanup();progress.value=n;
   }
   if(!active||epoch!==current)return;
   const noText=pages.filter(p=>p.textCharacters===0).map(p=>p.page);
   if(noText.length)findings.push(noText.length+' page(s) have no extracted text. They may be scanned, blank or use unsupported encodings; OCR may be needed.');
   if(new Set(pages.map(p=>p.widthPoints+'x'+p.heightPoints)).size>1)findings.push('Multiple page sizes detected. Review print layout.');
   if(js&&Object.keys(js).length)findings.push('Document-level JavaScript actions detected; not executed by this audit.');
   if(embedded&&Object.keys(embedded).length)findings.push('Embedded files detected. Their contents were not opened.');
   if(pages.some(p=>p.warnings.length))findings.push('Some page inspections failed. Review the per-page warnings.');
   const info={};for(const k of ['Title','Author','Subject','Creator','Producer','CreationDate','ModDate','PDFFormatVersion','IsAcroFormPresent','IsXFAPresent','IsCollectionPresent','IsSignaturesPresent'])if(meta?.info?.[k]!==undefined)info[k]=meta.info[k];
   report={filename:selected.name,sizeBytes:selected.size,sha256,pages:doc.numPages,textPages,annotations,links,metadata:info,permissions,formFieldCount:formFields?Object.keys(formFields).length:0,embeddedFileCount:embedded?Object.keys(embedded).length:0,documentJavaScriptDetected:!!(js&&Object.keys(js).length),findings,pageDetails:pages,limitations:'Structural inspection only. Not malware detection, OCR, signature validation, PDF/A certification or a legal accessibility audit.'};
   const grid=el('div',undefined,'afx-page-metrics');grid.append(metric('Pages',report.pages),metric('File size',(selected.size/1048576).toFixed(2)+' MB'),metric('Pages with text',textPages),metric('Links',links));result.append(grid,el('h3','Findings'));
   if(findings.length){const ul=el('ul');for(const finding of findings)ul.append(el('li',finding));result.append(ul);}else result.append(el('p','No issues detected by the checks performed.','st-muted'));
   result.append(el('h3','Document details'),el('pre',JSON.stringify({metadata:info,sha256,permissions,formFields:report.formFieldCount,embeddedFiles:report.embeddedFileCount},null,2),'afx-page-output'));
   const scroll=el('div',undefined,'afx-page-scroll'),table=el('table',undefined,'yt-audit-table'),thead=el('thead'),tr=el('tr'),tbody=el('tbody');for(const title of ['Page','Size (pt)','Rotation','Text chars','Annotations','Warnings'])tr.append(el('th',title));thead.append(tr);table.append(thead,tbody);for(const p of pages){const row=el('tr');for(const value of [p.page,p.widthPoints+' × '+p.heightPoints,p.rotation,p.textCharacters,p.annotationCount,p.warnings.join('; ')||'—'])row.append(el('td',String(value)));tbody.append(row);}scroll.append(table);result.append(el('h3','Page-by-page checks'),scroll,el('p',report.limitations,'st-muted'));
   msg.textContent='Audit completed locally.';exportButton.disabled=textButton.disabled=false;
  }catch(e){if(active&&epoch===current)msg.textContent=e?.name==='PasswordException'?'PDF password required or incorrect. Enter the password and retry.':'PDF audit failed: '+(e?.message||'Unable to read document');}
  finally{if(epoch===current){if(task)await task.destroy().catch(()=>{});task=null;run.disabled=false;stop.disabled=true;progress.hidden=true;pass.value='';}}
 },'btn');
 controls.append(file,pass,add(el('div',undefined,'afx-page-actions'),run,stop),progress,msg);out.append(add(el('div',undefined,'afx-page-actions'),exportButton,textButton),result);root.append(controls,out);
 return()=>{active=false;epoch++;pass.value='';texts=[];report=null;void task?.destroy().catch(()=>{});};
}
function tools(root,c){
 heading(root,'Tools','Practical utilities that work in your browser. Use existing studios for larger workflows.');
 const grid=el('div',undefined,'afx-page-grid');root.append(grid);
 const cards=[['PDF audit','Inspect document structure and extract text locally.','pdf-audit'],['YouTube audit','Review public metrics or import Studio analytics.','youtube-audit'],['File automation','Clean CSV, shift subtitles, convert images and plan file names.','automation'],['Video editor','Edit and export local video clips.','video-plan'],['Local Voice Studio','Device speech and authorized cloning.','video-dub'],['Dubbing Player','Synchronized audio and subtitle playback.','dubbing-player'],['Cloud Voice','Cloud speech and transcription.','voice-cloud']];
 for(const [title,desc,id] of cards){const available=window.AFXModuleRegistry.some(b=>b.id===id)||c.blocks.some(b=>b.id===id);const box=panel(title,desc),open=btn(available?'Open tool':'Unavailable',()=>c.navigate(id));open.disabled=!available;box.append(open);grid.append(box);}
 const files=panel('File Studio','Open, preview, edit and export local files and ZIP projects.');files.append(btn('Open File Studio',()=>window.AFX.openFiles()));grid.append(files);
 const text=panel('Text & JSON','Count words and characters, format or validate JSON.'),area=el('textarea');area.placeholder='Paste text or JSON';area.setAttribute('aria-label','Text or JSON');const note=status('Ready.');
 const format=btn('Format JSON',()=>{try{area.value=JSON.stringify(JSON.parse(area.value),null,2);note.textContent='Valid JSON.';}catch(e){note.textContent='Invalid JSON: '+e.message;}});
 const count=()=>{const v=area.value;note.textContent=v.length+' characters · '+(v.trim()?v.trim().split(/\s+/u).length:0)+' words · '+(v?v.split('\n').length:0)+' lines';};area.oninput=count;
 text.append(area,add(el('div',undefined,'afx-page-actions'),format,btn('Count',count),btn('Save text',()=>download('text.txt',area.value))),note);
 const hash=panel('File integrity','Calculate SHA-256 for a local file; compare checksums without uploading.'),file=input('file','File to hash'),hashOut=status('Select a file.');
 let active=true;file.onchange=async()=>{const f=file.files[0];if(!f)return;if(f.size>100*1024*1024){hashOut.textContent='Choose a file below 100 MB.';return;}hashOut.textContent='Calculating…';try{const value=hex(await crypto.subtle.digest('SHA-256',await f.arrayBuffer()));if(active&&file.files[0]===f)hashOut.textContent=value;}catch(e){if(active)hashOut.textContent=e.message;}};hash.append(file,hashOut,btn('Copy checksum',async()=>{if(/^[a-f0-9]{64}$/.test(hashOut.textContent)){try{await navigator.clipboard.writeText(hashOut.textContent);}catch{hashOut.textContent+=' (copy unavailable)';}}}));grid.append(text,hash);
 const extra=el('div',undefined,'afx-extra-utilities');const info=status('Loading local utilities…');extra.append(info);root.append(extra);let clean=()=>{};
 import('/afx/local-utilities.mjs?v=1').then(m=>{if(!active)return;extra.replaceChildren();clean=m.mount(extra);}).catch(e=>{if(active)info.textContent='Local utilities could not load: '+e.message;});
 return()=>{active=false;area.value='';clean();};
}
function bots(root,c){
 heading(root,'Bots','Run existing automation workflows. Local utilities are separate from online tasks and desktop software.');
 const top=panel('Browser bots','CSV cleanup, subtitle offset, batch image converter and file naming planner are available through File automation.');
 const open=btn('Open local automation',()=>c.navigate('automation'),'btn');open.disabled=!(window.AFXModuleRegistry.some(b=>b.id==='automation')||c.blocks.some(b=>b.id==='automation'));top.append(open);root.append(top);
 const online=panel('Online bots','Website health, text digest, approved webhook relay and data cleanup.');
 root.append(online);
 if(!c.blocks.some(b=>b.id==='automation')||c.publicDisabled){online.append(el('p','Online automation is not enabled for this workspace. Local tools remain available.','st-muted'));return()=>{};}
 const host=el('div');online.append(host);window.AFXStudio.mount(host,'automation',c);return()=>window.AFXStudio.cleanup();
}
function software(root){
 heading(root,'Software library','Browse published desktop releases. Download only when you need the software.');
 const search=input('search','Search products');search.placeholder='Search by name, category or platform';
 const category=el('select');category.setAttribute('aria-label','Product category');category.append(new Option('All categories',''));
 const msg=status('Loading published releases…'),grid=el('div',undefined,'afx-page-grid');
 let data=[],alive=true;const controller=new AbortController();
 function draw(){grid.replaceChildren();const q=search.value.trim().toLowerCase();const filtered=data.filter(p=>(!category.value||p.category===category.value)&&[p.title,p.description,p.platform,p.category,p.sku].join(' ').toLowerCase().includes(q));
  for(const p of filtered){const card=panel(p.title,p.description);card.append(el('p',p.category+' · '+p.platform+' · v'+p.version,'st-muted'),el('p',(p.size/1048576).toFixed(2)+' MiB · Free release','st-muted'));
   const a=el('a','Download package','btn');a.href='/api/v1/catalog/'+encodeURIComponent(p.sku)+'/download';a.setAttribute('download','');
   const details=el('details');details.append(el('summary','File integrity'),el('p',p.sha256,'afx-package-hash'));const copy=btn('Copy SHA-256',async()=>{try{await navigator.clipboard.writeText(p.sha256);copy.textContent='Copied';}catch{copy.textContent='Copy unavailable';}});details.append(copy);card.append(a,details);grid.append(card);}
  msg.textContent=filtered.length?filtered.length+' published release'+(filtered.length===1?'':'s'):data.length?'No matching releases.':'No software releases have been published yet.';
 }
 async function load(){msg.textContent='Loading published releases…';try{const r=await fetch('/api/v1/catalog',{cache:'no-store',signal:controller.signal});const d=await r.json();if(!r.ok||!d.ok||!Array.isArray(d.products))throw Error(d.error||'Catalog unavailable');if(!alive)return;data=d.products;const old=category.value;category.replaceChildren(new Option('All categories',''),...[...new Set(data.map(p=>p.category))].sort().map(x=>new Option(x,x)));category.value=old;draw();}catch(e){if(alive){grid.replaceChildren();msg.textContent='Unable to load published releases. '+e.message;}}}
 search.oninput=draw;category.onchange=draw;root.append(add(el('div',undefined,'afx-catalog-controls'),search,category,btn('Refresh',load)),msg,grid);void load();return()=>{alive=false;controller.abort();};
}
window.AFXPages={cleanup(){dispose();dispose=()=>{};},mount(host,id,c){if(!['pdf-audit','tools','bots','youtube-audit','software'].includes(id))return false;host.replaceChildren();const root=el('div',undefined,'st-workspace afx-tool-page');host.append(root);if(id==='pdf-audit')dispose=pdfAudit(root);else if(id==='tools')dispose=tools(root,c);else if(id==='bots')dispose=bots(root,c);else if(id==='software')dispose=software(root);else{window.AFXYouTube.mount(root,c.authHeaders);dispose=()=>{};}return true;}};
})();