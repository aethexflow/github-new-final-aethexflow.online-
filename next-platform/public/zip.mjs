/* AethexFlow local file workspace. Never uploads or executes imported content. */
const enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
const COUNT=65534;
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
 const maxEntries=COUNT, maxExpanded=fileBudget();
 if(!inspection&&file.size>fileBudget())throw Error('Archive exceeds the browser editing/export workspace memory budget. Chat inspection can read larger ZIPs.');
 const tail=new Uint8Array(await file.slice(Math.max(0,file.size-65557)).arrayBuffer()), tv=view(tail);let e=-1;
 for(let i=tail.length-22;i>=0;i--)if(u32(tv,i)===0x06054b50&&i+22+u16(tv,i+20)===tail.length){e=i;break;}
 if(e<0)throw Error('ZIP directory missing or invalid.');
 const count=u16(tv,e+10),length=u32(tv,e+12),start=u32(tv,e+16);
 if(u16(tv,e+4)||u16(tv,e+6)||u16(tv,e+8)!==count||count===65535||count>maxEntries||start+length>file.size-tail.length+e)throw Error('Unsupported multi-disk, ZIP64 or oversized ZIP.');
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

