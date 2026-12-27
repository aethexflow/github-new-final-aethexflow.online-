import {createHash} from 'node:crypto';
// Shared website catalog. Owner-authorized free releases only. No license or payment changes.
const DDL="CREATE TABLE IF NOT EXISTS software_catalog_v1 (\n sku TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL,\n platform TEXT NOT NULL, version TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')),\n package_key TEXT, package_name TEXT, package_size INTEGER, package_etag TEXT, package_sha256 TEXT,\n revision INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL\n)";
const reply=(data:any,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const fail=(error:string,status=400)=>reply({ok:false,error},status);
const validSKU=(s:any)=>typeof s==='string'&&/^[a-z0-9][a-z0-9-]{1,59}$/.test(s);
const filenameOK=(s:any)=>typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}\.(exe|msi|zip)$/i.test(s);
const categories=['Business','Video & audio','Documents','Development','Utilities','Other'];
const clean=(v:any,max:number)=>typeof v==='string'&&v.trim()&&v.trim().length<=max?v.trim():null;
const MAX=25*1024*1024;
const isPackage=(r:any)=>typeof r.package_key==='string'&&r.package_key.startsWith('software/public/'+r.sku+'/')&&filenameOK(r.package_name)&&Number.isSafeInteger(r.package_size)&&r.package_size>0&&typeof r.package_etag==='string'&&/^[a-f0-9]{64}$/.test(r.package_sha256||'');
const rowFor=(env:any,sku:string)=>env.DB.prepare('SELECT * FROM software_catalog_v1 WHERE sku=?').bind(sku).first();
async function readLimited(request:Request,max:number){
 const size=Number(request.headers.get('content-length')||0);if(size>max)throw new Error('File too large');
 const reader=request.body?.getReader();if(!reader)throw new Error('Missing request body');
 const chunks:Uint8Array[]=[];let sizeRead=0;
 try{while(true){const next=await reader.read();if(next.done)break;sizeRead+=next.value.byteLength;if(sizeRead>max){void reader.cancel();throw new Error('File too large');}chunks.push(next.value);}}finally{reader.releaseLock();}
 const all=new Uint8Array(sizeRead);let at=0;for(const c of chunks){all.set(c,at);at+=c.length;}return all;
}
function fileSignature(name:string,b:Uint8Array){const ext=name.toLowerCase().split('.').pop();return ext==='exe'?b[0]===77&&b[1]===90:ext==='msi'?[0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1].every((v,i)=>b[i]===v):b[0]===80&&b[1]===75&&((b[2]===3&&b[3]===4)||(b[2]===5&&b[3]===6));}
export async function ownerCatalog(request:Request,env:any,path:string){
 if(!path.startsWith('/owner/catalog'))return null;
 if(!['GET','POST'].includes(request.method))return fail('Method not allowed',405);
 if(request.method==='POST'&&request.headers.get('Origin')!==new URL(request.url).origin)return fail('Same-origin request required',403);
 try{
  await env.DB.prepare(DDL).run();
  if(path==='/owner/catalog'&&request.method==='GET'){
   const {results}=await env.DB.prepare('SELECT * FROM software_catalog_v1 ORDER BY updated_at DESC LIMIT 500').all();return reply({ok:true,products:results});
  }
  if(request.method!=='POST')return fail('Not found',404);
  if(path==='/owner/catalog/upload'){
   const u=new URL(request.url),sku=u.searchParams.get('sku'),name=u.searchParams.get('filename'),rev=Number(u.searchParams.get('revision'));
   if(!validSKU(sku)||!filenameOK(name)||!Number.isSafeInteger(rev)||rev<1)return fail('Invalid package name, SKU or revision');
   const r=await rowFor(env,sku!);if(!r||r.status!=='draft'||r.revision!==rev)return fail('Reload the draft before uploading',409);
   let bytes:Uint8Array;try{bytes=await readLimited(request,MAX);}catch{return fail('Choose a non-empty package up to 25 MiB',413);}
   if(!fileSignature(name!,bytes))return fail('File header does not match EXE, MSI or ZIP format');
   const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
   const key='software/public/'+sku+'/'+crypto.randomUUID()+'/'+name;
   const obj=await env.ASSETS_BUCKET.put(key,bytes,{httpMetadata:{contentType:'application/octet-stream'}});
   if(!obj)return fail('Package storage failed',503);
   const changed=await env.DB.prepare("UPDATE software_catalog_v1 SET package_key=?,package_name=?,package_size=?,package_etag=?,package_sha256=?,revision=revision+1,updated_at=? WHERE sku=? AND revision=? AND status='draft' RETURNING sku").bind(key,name,bytes.byteLength,obj.etag,sha,Date.now(),sku,rev).first();
   if(!changed){await env.ASSETS_BUCKET.delete(key).catch(()=>{});return fail('Draft changed; reload and upload again',409);}
   return reply({ok:true,product:await rowFor(env,sku!)});
  }
  let body:any;try{body=JSON.parse(new TextDecoder().decode(await readLimited(request,32768)));}catch{return fail('Invalid or oversized request');}
  if(!body||!validSKU(body.sku))return fail('SKU must contain 2–60 lowercase letters, numbers or hyphens');
  const sku=body.sku,r=await rowFor(env,sku),now=Date.now();
  if(path==='/owner/catalog/attach-r2'){
   if(!r||r.status!=='draft'||body.revision!==r.revision)return fail('Reload the draft before attaching a package',409);
   const key=body.key;
   if(typeof key!=='string'||!key.startsWith('software/public/'+sku+'/')||key.length>1024||key.split('/').some((part:string)=>!part||part==='.'||part==='..'))return fail('Expected an object under software/public/'+sku+'/');
   const name=key.split('/').at(-1);
   if(!filenameOK(name))return fail('Object must be an EXE, MSI or distribution ZIP');
   const object=await env.ASSETS_BUCKET.get(key);
   if(!object||!object.body||!Number.isSafeInteger(object.size)||object.size<1)return fail('R2 package unavailable',404);
   const reader=object.body.getReader(), hash=createHash('sha256'), header=new Uint8Array(8);
   let count=0, headSize=0;
   try{while(true){
    const {done,value}=await reader.read();if(done)break;
    count+=value.byteLength;
    if(count>object.size){void reader.cancel();return fail('Package changed while reading',409);}
    if(headSize<8){const next=value.subarray(0,8-headSize);header.set(next,headSize);headSize+=next.length;}
    hash.update(value);
   }}finally{reader.releaseLock();}
   if(count!==object.size||!fileSignature(name,header))return fail('Stored package size or file signature is invalid',422);
   const meta=await env.ASSETS_BUCKET.head(key);
   if(!meta||meta.etag!==object.etag||meta.size!==count)return fail('Package changed while reading',409);
   const sha=hash.digest('hex');
   const changed=await env.DB.prepare("UPDATE software_catalog_v1 SET package_key=?,package_name=?,package_size=?,package_etag=?,package_sha256=?,revision=revision+1,updated_at=? WHERE sku=? AND revision=? AND status='draft' RETURNING sku").bind(key,name,count,object.etag,sha,now,sku,body.revision).first();
   if(!changed)return fail('Draft changed; reload and attach again',409);
   return reply({ok:true,product:await rowFor(env,sku)});
  }
  if(path==='/owner/catalog/save'){
   const title=clean(body.title,100),description=clean(body.description,2000),platform=clean(body.platform,60),version=clean(body.version,40);
   if(!title||!description||!platform||!version||!categories.includes(body.category))return fail('Complete the product title, description, platform, version and category');
   if(!r){
    const created=await env.DB.prepare("INSERT OR IGNORE INTO software_catalog_v1(sku,title,description,category,platform,version,updated_at) VALUES(?,?,?,?,?,?,?) RETURNING sku").bind(sku,title,description,body.category,platform,version,now).first();
    if(!created)return fail('SKU already exists; reload it',409);
   }else{
    if(r.status!=='draft'||body.revision!==r.revision)return fail('Unpublish and reload the product before editing',409);
    // A version change invalidates the old package reference; upload the matching release.
    const changed=await env.DB.prepare("UPDATE software_catalog_v1 SET title=?,description=?,category=?,platform=?,version=?,package_key=CASE WHEN version=? THEN package_key ELSE NULL END,package_name=CASE WHEN version=? THEN package_name ELSE NULL END,package_size=CASE WHEN version=? THEN package_size ELSE NULL END,package_etag=CASE WHEN version=? THEN package_etag ELSE NULL END,package_sha256=CASE WHEN version=? THEN package_sha256 ELSE NULL END,revision=revision+1,updated_at=? WHERE sku=? AND revision=? AND status='draft' RETURNING sku").bind(title,description,body.category,platform,version,version,version,version,version,version,now,sku,body.revision).first();
    if(!changed)return fail('Draft changed; reload it',409);
   }
   return reply({ok:true,product:await rowFor(env,sku)});
  }
  if(!r||r.revision!==body.revision)return fail('Product changed; reload it',409);
  if(path==='/owner/catalog/publish'){
   if(r.status!=='draft'||!isPackage(r))return fail('Save a draft and upload its release package first',409);
   const meta=await env.ASSETS_BUCKET.head(r.package_key);
   if(!meta||meta.etag!==r.package_etag||meta.size!==r.package_size)return fail('Stored package missing or changed; upload it again',409);
   // Isolated owner workspace requires a current-version QA record in the same atomic publication update.
   const qaGuard=env.AFX_OWNER_MODE==='true'?` AND EXISTS (SELECT 1 FROM afx_product_pipeline_v1 q WHERE q.id='catalog:'||software_catalog_v1.sku AND q.stage='release-ready' AND q.source_version=software_catalog_v1.version AND q.source_revision=software_catalog_v1.revision AND trim(q.evidence)<>'' AND trim(q.blocker)='' AND json_extract(q.qa_json,'$.functional')=1 AND json_extract(q.qa_json,'$.customerUX')=1 AND json_extract(q.qa_json,'$.security')=1 AND json_extract(q.qa_json,'$.distribution')=1)`:'';
   const changed=await env.DB.prepare("UPDATE software_catalog_v1 SET status='published',revision=revision+1,updated_at=? WHERE sku=? AND status='draft' AND revision=?"+qaGuard+" RETURNING sku").bind(now,sku,r.revision).first();
   if(!changed)return fail('Draft changed; reload it',409);
   return reply({ok:true,product:await rowFor(env,sku)});
  }
  if(path==='/owner/catalog/unpublish'){
   const changed=await env.DB.prepare("UPDATE software_catalog_v1 SET status='draft',revision=revision+1,updated_at=? WHERE sku=? AND status='published' AND revision=? RETURNING sku").bind(now,sku,r.revision).first();
   if(!changed)return fail('Product changed; reload it',409);
   return reply({ok:true,product:await rowFor(env,sku)});
  }
  return fail('Not found',404);
 }catch{return fail('Software catalog unavailable',503);}
}
export async function publicCatalog(request:Request,env:any,path:string){
 if(path!=='/api/catalog'&&!path.startsWith('/api/catalog/'))return null;
 if(!['GET','HEAD'].includes(request.method))return fail('Method not allowed',405);
 try{
  if(path==='/api/catalog'&&request.method==='GET'){
   const {results}=await env.DB.prepare("SELECT * FROM software_catalog_v1 WHERE status='published' ORDER BY updated_at DESC LIMIT 500").all();
   return reply({ok:true,products:results.filter(isPackage).map((r:any)=>({sku:r.sku,title:r.title,description:r.description,category:r.category,platform:r.platform,version:r.version,size:r.package_size,sha256:r.package_sha256,download:'/api/v1/catalog/'+r.sku+'/download'}))});
  }
  const m=path.match(/^\/api\/catalog\/([a-z0-9][a-z0-9-]{1,59})\/download$/);if(!m)return fail('Not found',404);
  const r=await rowFor(env,m[1]);if(!r||r.status!=='published'||!isPackage(r))return fail('Release not available',404);
  const obj=request.method==='HEAD'?await env.ASSETS_BUCKET.head(r.package_key):await env.ASSETS_BUCKET.get(r.package_key);
  if(!obj||obj.etag!==r.package_etag||obj.size!==r.package_size){if(obj?.body)void obj.body.cancel();return fail('Published package missing or changed',503);}
  return new Response(request.method==='HEAD'?null:obj.body,{headers:{'content-type':'application/octet-stream','content-disposition':'attachment; filename="'+r.package_name+'"','content-length':String(obj.size),'x-content-type-options':'nosniff','cache-control':'no-store','x-content-sha256':r.package_sha256}});
 }catch{return fail('Software catalog unavailable',503);}
}
