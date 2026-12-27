/* AethexFlow local utilities: adapted from the supplied workspace concepts.
 * All processing uses browser APIs. No uploads, third-party scripts or persistence.
 */
const textEncoder=new TextEncoder(),textDecoder=new TextDecoder('utf-8',{fatal:true});
export function parseCSV(text){
  const input=String(text).replace(/^\uFEFF/,'');
  const rows=[];let row=[],cell='',quoted=false,closed=false;
  const field=()=>{row.push(cell);cell='';closed=false;};
  const line=()=>{field();rows.push(row);row=[];};
  for(let i=0;i<input.length;i++){
    const c=input[i];
    if(quoted){if(c==='"'){if(input[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
    if(c==='"'){if(cell||closed)throw Error('Unexpected quote at character '+(i+1));quoted=true;continue;}
    if(c===','){field();continue;}
    if(c==='\r'||c==='\n'){if(c==='\r'&&input[i+1]==='\n')i++;line();continue;}
    if(closed)throw Error('Unexpected text after quoted field at character '+(i+1));
    cell+=c;
  }
  if(quoted)throw Error('Unclosed quoted CSV field.');
  if(row.length||cell||closed||(!rows.length&&input))line();
  return rows;
}
export function csvToJson(text){
  const rows=parseCSV(text);if(!rows.length)throw Error('Provide CSV with a header row.');
  const headers=rows.shift();
  if(headers.some(h=>!h.trim())||new Set(headers).size!==headers.length)throw Error('CSV headers must be nonempty and unique.');
  const records=rows.map((r,i)=>{
    if(r.length!==headers.length)throw Error('Row '+(i+2)+' has '+r.length+' fields; expected '+headers.length+'.');
    const item=Object.create(null);headers.forEach((h,n)=>item[h]=r[n]);return item;
  });
  return JSON.stringify(records,null,2);
}
function csvCell(value,safe){
  let s=value==null?'':typeof value==='object'?JSON.stringify(value):String(value);
  // Optional spreadsheet protection also applies to column names.
  if(safe&&typeof value!=='number'&&/^(?:[\t\r\n]|\s*[=+\-@])/.test(s))s="'"+s;
  return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;
}
export function jsonToCSV(text,spreadsheetSafe=true){
  const value=JSON.parse(text),rows=Array.isArray(value)?value:[value];
  if(!rows.length||rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('Use a JSON object or a nonempty array of objects.');
  const headers=[...new Set(rows.flatMap(r=>Object.keys(r)))];
  if(!headers.length||headers.some(h=>!h.trim()))throw Error('JSON records need nonempty field names.');
  return [headers.map(h=>csvCell(h,spreadsheetSafe)).join(','),...rows.map(r=>headers.map(h=>csvCell(Object.hasOwn(r,h)?r[h]:null,spreadsheetSafe)).join(','))].join('\r\n');
}
const base64=bytes=>{let b='';for(let i=0;i<bytes.length;i+=8192)b+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(b);};
function bytes(value){if(typeof value!=='string')throw Error('Invalid ciphertext envelope.');const s=atob(value);return Uint8Array.from(s,c=>c.charCodeAt(0));}
const KDF_ROUNDS=600000,FORMAT='AFX-LOCAL-TEXT-1';
function cryptoAPI(){if(!globalThis.crypto?.subtle)throw Error('WebCrypto requires a supported secure browser context.');return globalThis.crypto;}
async function key(passphrase,salt,usage){
  if(!passphrase)throw Error('Enter a passphrase.');
  const c=cryptoAPI(),material=await c.subtle.importKey('raw',textEncoder.encode(passphrase),'PBKDF2',false,['deriveKey']);
  return c.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:KDF_ROUNDS},material,{name:'AES-GCM',length:256},false,[usage]);
}
export async function encryptText(text,passphrase){
  const c=cryptoAPI(),salt=c.getRandomValues(new Uint8Array(16)),iv=c.getRandomValues(new Uint8Array(12)),k=await key(passphrase,salt,'encrypt');
  const ciphertext=new Uint8Array(await c.subtle.encrypt({name:'AES-GCM',iv,additionalData:textEncoder.encode(FORMAT)},k,textEncoder.encode(text)));
  return JSON.stringify({format:FORMAT,kdf:'PBKDF2-SHA256',iterations:KDF_ROUNDS,cipher:'AES-256-GCM',salt:base64(salt),iv:base64(iv),ciphertext:base64(ciphertext)},null,2);
}
export async function decryptText(envelope,passphrase){
  const data=JSON.parse(envelope);
  if(data?.format!==FORMAT||data.kdf!=='PBKDF2-SHA256'||data.iterations!==KDF_ROUNDS||data.cipher!=='AES-256-GCM')throw Error('Unsupported AethexFlow encrypted text format.');
  const salt=bytes(data.salt),iv=bytes(data.iv),ciphertext=bytes(data.ciphertext);
  if(salt.length!==16||iv.length!==12||ciphertext.length<16)throw Error('Invalid ciphertext envelope.');
  try{const c=cryptoAPI(),k=await key(passphrase,salt,'decrypt');return textDecoder.decode(await c.subtle.decrypt({name:'AES-GCM',iv,additionalData:textEncoder.encode(FORMAT)},k,ciphertext));}
  catch{throw Error('Decryption failed. Check the passphrase and encrypted text.');}
}
/* Remove only contiguous pixels close to the chosen background color.
 * Four-neighbor flood-fill avoids deleting matching but disconnected foreground.
 */
export function removeBackground(rgba,width,height,x,y,tolerance,includeEdges=false){
  const n=width*height;
  if(!Number.isSafeInteger(n)||n<=0||rgba.length!==n*4||!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=width||y>=height||!Number.isFinite(tolerance)||tolerance<0||tolerance>255)throw Error('Invalid image or settings.');
  const output=new Uint8ClampedArray(rgba),visited=new Uint8Array(n),queue=new Uint32Array(n),seed=y*width+x;
  const r=rgba[seed*4],g=rgba[seed*4+1],b=rgba[seed*4+2],limit=3*tolerance*tolerance;
  let read=0,write=0,removed=0;
  function push(i){
    if(visited[i])return;visited[i]=1;const o=i*4;
    const distance=(rgba[o]-r)**2+(rgba[o+1]-g)**2+(rgba[o+2]-b)**2;
    if(rgba[o+3]===0||distance<=limit)queue[write++]=i;
  }
  push(seed);
  if(includeEdges){for(let px=0;px<width;px++){push(px);push((height-1)*width+px);}for(let py=0;py<height;py++){push(py*width);push(py*width+width-1);}}
  while(read<write){const i=queue[read++],o=i*4,px=i%width,py=Math.floor(i/width);if(output[o+3]){output[o+3]=0;removed++;}if(px>0)push(i-1);if(px<width-1)push(i+1);if(py>0)push(i-width);if(py<height-1)push(i+width);}
  return {pixels:output,removed};
}

const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const btn=(label,fn)=>{const b=el('button',label,'btn btn-secondary');b.type='button';b.onclick=fn;return b;};
const area=(label,readonly=false)=>{const a=el('textarea');a.setAttribute('aria-label',label);a.placeholder=label;a.rows=5;a.readOnly=readonly;return a;};
const status=()=>{const p=el('p','','st-muted');p.setAttribute('role','status');return p;};
const actions=(...children)=>{const a=el('div',null,'afx-glass-actions');a.append(...children);return a;};
const card=(title,desc)=>{const a=el('section',null,'card afx-extra-tool');a.append(el('h3',title),el('p',desc,'st-muted'));return a;};
function save(data,name,type){const blob=data instanceof Blob?data:new Blob([data],{type});const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
function copy(text,p){navigator.clipboard?.writeText(text).then(()=>p.textContent='Copied.').catch(()=>p.textContent='Clipboard unavailable. Select and copy the result.')??(p.textContent='Clipboard unavailable. Select and copy the result.');}
function dataTool(host){
  const c=card('CSV ↔ JSON converter','Convert tabular data locally, including quoted commas, Unicode and multiline cells.');
  const input=area('Paste CSV or JSON'),output=area('Converted data',true),msg=status(),check=el('input');check.type='checkbox';check.checked=true;
  const label=el('label');label.append(check,document.createTextNode(' Spreadsheet-safe CSV (prefix potentially executable formula cells with an apostrophe)'));
  const f=el('input');f.type='file';f.accept='.csv,.json,.txt,text/csv,application/json,text/plain';f.setAttribute('aria-label','Open CSV or JSON file');let name='data',type='application/json',ext='json',active=true,seq=0;
  function clear(){output.value='';msg.textContent='';}input.oninput=()=>{seq++;clear();};check.onchange=clear;
  f.onchange=async()=>{const file=f.files?.[0];if(!file)return;const id=++seq;clear();try{const text=await file.text();if(!active||id!==seq)return;input.value=text;name=file.name.replace(/\.[^.]+$/,'')||'data';msg.textContent='Loaded '+file.name;}catch(e){if(active&&id===seq)msg.textContent=e.message;}};
  function convert(to){clear();try{output.value=to==='csv'?jsonToCSV(input.value,check.checked):csvToJson(input.value);ext=to;type=to==='csv'?'text/csv;charset=utf-8':'application/json';msg.textContent='Converted locally.';}catch(e){msg.textContent=e.message;}}
  c.append(f,input,label,actions(btn('JSON → CSV',()=>convert('csv')),btn('CSV → JSON',()=>convert('json'))),output,actions(btn('Copy output',()=>{if(output.value)copy(output.value,msg);}),btn('Download',()=>{if(output.value)save(output.value,name+'.'+ext,type);else msg.textContent='Convert data first.';})),msg);
  host.append(c);return()=>{active=false;seq++;input.value=output.value='';};
}
function encryptionTool(host){
  const c=card('Local text vault','Encrypt or decrypt text on this device using AES-256-GCM. Keep your passphrase safe; it is never saved or sent.');
  const input=area('Text or AethexFlow encrypted envelope'),output=area('Result',true),pass=el('input'),msg=status(),mode=el('select');
  pass.type='password';pass.autocomplete='off';pass.placeholder='Enter a unique passphrase';pass.setAttribute('aria-label','Passphrase');mode.append(new Option('Encrypt text','encrypt'),new Option('Decrypt text','decrypt'));mode.setAttribute('aria-label','Vault operation');
  let active=true,seq=0,isBusy=false;
  const run=btn('Run locally',async()=>{if(isBusy)return;output.value='';const operation=mode.value,secret=pass.value,data=input.value;if(!secret||!data){msg.textContent='Enter text and passphrase.';return;}
    if(operation==='encrypt'&&secret.length<12){msg.textContent='Use a passphrase of at least 12 characters.';return;}
    const id=++seq;isBusy=true;run.disabled=true;msg.textContent='Deriving key and processing locally…';
    try{const result=operation==='encrypt'?await encryptText(data,secret):await decryptText(data,secret);if(active&&id===seq){output.value=result;msg.textContent=operation==='encrypt'?'Encrypted. Save the envelope separately from your passphrase.':'Decrypted locally.';}}
    catch(e){if(active&&id===seq)msg.textContent=e.message;}finally{isBusy=false;run.disabled=false;}
  });
  function clear(){seq++;output.value='';msg.textContent='';}input.oninput=clear;pass.oninput=clear;mode.onchange=clear;
  c.append(mode,input,pass,actions(run,btn('Clear',()=>{clear();input.value=pass.value=output.value='';})),output,actions(btn('Copy result',()=>{if(output.value)copy(output.value,msg);}),btn('Download result',()=>{if(output.value)save(output.value,mode.value==='encrypt'?'aethexflow-encrypted.json':'aethexflow-decrypted.txt',mode.value==='encrypt'?'application/json':'text/plain;charset=utf-8');else msg.textContent='Process text first.';})),msg);
  host.append(c);return()=>{active=false;seq++;input.value=pass.value=output.value='';};
}
function imageTool(host){
  const c=card('Solid-background remover','Choose a background color by clicking the image. Removes matching connected pixels, not AI subject segmentation.');
  const file=el('input');file.type='file';file.accept='image/png,image/jpeg,image/webp,image/bmp,image/gif';file.setAttribute('aria-label','Choose image');
  const sample=el('canvas'),result=el('canvas');sample.hidden=result.hidden=true;sample.className=result.className='afx-extra-canvas';sample.setAttribute('aria-label','Original image. Click a background pixel to sample.');result.setAttribute('aria-label','Transparent PNG preview');
  const slider=el('input');slider.type='range';slider.min='0';slider.max='110';slider.value='32';slider.setAttribute('aria-label','Color tolerance');const v=el('span','32'),label=el('label');label.append(document.createTextNode('Tolerance '),v,slider);
  const edges=el('input');edges.type='checkbox';edges.checked=true;const edgeLabel=el('label');edgeLabel.append(edges,document.createTextNode(' Also remove matching pixels connected to the image edges'));
  const msg=status();let source=null,x=0,y=0,name='image',active=true,seq=0,generated=false;
  const update=()=>{generated=false;result.hidden=true;download.disabled=true;if(!source)return;try{
    const edited=removeBackground(source.data,source.width,source.height,x,y,Number(slider.value),edges.checked);
    result.width=source.width;result.height=source.height;const ctx=result.getContext('2d');if(!ctx)throw Error('Canvas unavailable.');ctx.putImageData(new ImageData(edited.pixels,source.width,source.height),0,0);generated=true;download.disabled=false;result.hidden=false;
    msg.textContent='Removed '+edited.removed.toLocaleString()+' pixels. PNG preview — click a different background point or adjust tolerance.';
  }catch(e){msg.textContent=e.message;}};
  const download=btn('Download transparent PNG',()=>{if(!generated)return;const id=seq;result.toBlob(blob=>{if(active&&id===seq&&blob)save(blob,name+'-transparent.png','image/png');else if(active&&id===seq)msg.textContent='PNG export failed.';},'image/png');});download.disabled=true;
  file.onchange=async()=>{const f=file.files?.[0];if(!f)return;const id=++seq;source=null;generated=false;download.disabled=true;sample.hidden=result.hidden=true;msg.textContent='Decoding image locally…';let image;
    try{image=await createImageBitmap(f);if(!active||id!==seq)return;sample.width=image.width;sample.height=image.height;const ctx=sample.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Canvas unavailable.');ctx.drawImage(image,0,0);source=ctx.getImageData(0,0,image.width,image.height);name=f.name.replace(/\.[^.]+$/,'')||'image';x=y=0;sample.hidden=false;update();}
    catch(e){if(active&&id===seq)msg.textContent='Cannot open image: '+e.message;}finally{image?.close();}
  };
  sample.onclick=e=>{if(!source)return;const rect=sample.getBoundingClientRect();x=Math.min(source.width-1,Math.max(0,Math.floor((e.clientX-rect.left)*source.width/rect.width)));y=Math.min(source.height-1,Math.max(0,Math.floor((e.clientY-rect.top)*source.height/rect.height)));update();};
  slider.oninput=()=>{v.textContent=slider.value;};slider.onchange=update;edges.onchange=update;
  c.append(file,label,edgeLabel,actions(btn('Reprocess from top-left',()=>{x=y=0;update();}),download),sample,result,msg);host.append(c);
  return()=>{active=false;seq++;source=null;sample.width=sample.height=result.width=result.height=0;};
}
export function mount(host){const clean=[dataTool(host),encryptionTool(host),imageTool(host)];return()=>clean.forEach(fn=>fn());}
