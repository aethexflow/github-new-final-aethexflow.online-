import {unzip,pack} from './files.js';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
export const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
const textCandidate=name=>!/(^|\/)(\.git|node_modules|\.env[^/]*|credentials[^/]*|secrets?[^/]*)(\/|$)|\.(pem|key|p12|pfx)$/i.test(name)&&(/\.(txt|md|json|jsonl|csv|tsv|xml|yaml|yml|py|js|mjs|ts|tsx|jsx|html|css|sql|toml|ini|conf|cmd|bat|sh|ps1|c|h|cpp|cs|java|rs|go|rb|php|log|srt|vtt|svg|rels|xhtml)$/i.test(name)||/^(README|LICENSE|Dockerfile|Makefile|\.gitignore)$/i.test(name.split('/').pop()));
export const record=blob=>({size:blob.size,blob,async read(){return new Uint8Array(await blob.arrayBuffer())}});
export async function openFile(file){
 const zip=/\.(zip|docx|xlsx|pptx|odt|ods|odp|epub)$/i.test(file.name);
 return {id:crypto.randomUUID(),name:file.name,zip,entries:zip?await unzip(file,{inspection:true}):new Map([[file.name,record(file)]])};
}
export async function getText(name,entry){
 if(!textCandidate(name)||name.endsWith('/'))return null;
 try{return dec.decode(await entry.read())}catch{return null}
}
export async function packet(files,selected){
 const docs=[];
 for(const f of files){const entries=[];for(const [path,entry] of f.entries){const meta={path,bytes:entry.size,kind:path.endsWith('/')?'directory':'binary'};if(selected.has(f.id+'\0'+path)&&!path.endsWith('/')){const bytes=await entry.read();meta.sha256=await digest(bytes);const text=await getText(path,entry);if(text!==null){meta.kind='text';meta.content=text;}}entries.push(meta)}docs.push({id:f.id,name:f.name,format:f.name.split('.').pop().toLowerCase(),entries});}
 return {schema:'aethexflow.file-packet.v1',direction:'read',documents:docs};
}
export async function applyEdits(files,p){
 if(p?.schema!=='aethexflow.file-packet.v1'||p.direction!=='write'||!Array.isArray(p.edits)||!p.edits.length)throw Error('Invalid write packet');
 const staged=[],seen=new Set();
 for(const e of p.edits){const f=files.find(x=>x.id===e.document),entry=f?.entries.get(e.path),key=e.document+'\0'+e.path;if(!entry||seen.has(key)||typeof e.content!=='string'||typeof e.baseSha256!=='string'||await getText(e.path,entry)===null)throw Error('Invalid or duplicate edit: '+e.path);if(await digest(await entry.read())!==e.baseSha256)throw Error('File changed since packet was created: '+e.path);if(/\.json$/i.test(e.path))JSON.parse(e.content);if(/\.(xml|rels|xhtml)$/i.test(e.path)&&typeof DOMParser!=='undefined'&&new DOMParser().parseFromString(e.content,'application/xml').querySelector('parsererror'))throw Error('Invalid XML: '+e.path);seen.add(key);staged.push([f,e.path,record(new Blob([enc.encode(e.content)]))]);}
 for(const [f,path,r] of staged)f.entries.set(path,r);return staged.length;
}
export async function exportFile(f){return f.zip?pack(f.entries):new Blob([await f.entries.values().next().value.read()]);}
