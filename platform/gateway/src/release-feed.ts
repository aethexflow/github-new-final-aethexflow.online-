// Owner-published, signed binary/recipe distribution. No public bucket listing or source archive.
const prefix='aethi/releases/';
const artifactPath=/^\/api\/v1\/aethi\/releases\/artifacts\/([a-z0-9_-]{1,128})$/;
const hex=(v:unknown,n:number):v is string=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const bytes=(s:string)=>Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16));
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
export async function verifyReleaseEnvelope(env:any,envelope:any){
 const key=String(env.AETHI_RELEASE_PUBLIC_KEY||'').trim();
 if(!hex(key,64)||!env.ASSETS_BUCKET)throw Error('Release verification key not configured');
 if(!envelope||Object.keys(envelope).length!==2||!hex(envelope.signature,128)||typeof envelope.payload!=='string')throw Error('Invalid release envelope');
 const payload=Uint8Array.from(atob(envelope.payload),c=>c.charCodeAt(0));
 const publicKey=await crypto.subtle.importKey('raw',bytes(key),{name:'Ed25519'},false,['verify']);
 if(!await crypto.subtle.verify('Ed25519',publicKey,bytes(envelope.signature),payload))throw Error('Invalid owner release signature');
 const manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(payload));
 if(manifest.schema!==1||!Number.isSafeInteger(manifest.sequence)||manifest.sequence<1||!/^\d+\.\d+\.\d+$/.test(manifest.version)||!Array.isArray(manifest.assets)||!manifest.assets.length||manifest.assets.length>100)throw Error('Invalid release manifest');
 const ids=new Set(), paths=new Set();
 for(const a of manifest.assets){
  if(!a||Object.keys(a).length!==5||!(/^[a-z0-9][a-z0-9_-]{0,63}$/.test(a.id))||ids.has(a.id)||paths.has(a.path)||!['binary','recipe'].includes(a.kind)||!hex(a.sha256,64)||!Number.isSafeInteger(a.size)||a.size<1||a.size>256*1024*1024||(!artifactPath.test(a.path)&&!(a.kind==='binary'&&a.path==='/api/bridge/download')))throw Error('Invalid release asset');
  ids.add(a.id);paths.add(a.path);
 }
 return {envelope,manifest};
}
async function verifiedRelease(env:any){
 if(!hex(String(env.AETHI_RELEASE_PUBLIC_KEY||'').trim(),64)||!env.ASSETS_BUCKET)return null;
 const object=await env.ASSETS_BUCKET.get(prefix+'current.json');if(!object)return null;
 if(object.size>256*1024)throw Error('Release manifest too large');
 return verifyReleaseEnvelope(env,JSON.parse(await object.text()));
}

export async function releaseFeed(request:Request,env:any,path:string):Promise<Response|null>{
 const current=path==='/api/aethi/releases/current',bridge=path==='/api/bridge/download';
 const artifact=path.match(/^\/api\/aethi\/releases\/artifacts\/([a-z0-9_-]{1,128})$/);
 if(!current&&!artifact&&!bridge)return null;
 if(!['GET','HEAD'].includes(request.method))return json({ok:false,error:'Method not allowed'},405);
 try{
  const release=await verifiedRelease(env);
  if(current){
   if(request.method==='HEAD')return new Response(null,{status:200,headers:{'cache-control':'no-store'}});
   return json({ok:true,apiVersion:1,release:release?.envelope||null});
  }
  if(!release)return bridge?null:json({ok:false,error:'No signed owner release'},404);
  const asset=release.manifest.assets.find((a:any)=>a.path===(bridge?'/api/bridge/download':'/api/v1/aethi/releases/artifacts/'+artifact![1]));
  if(!asset)return bridge?null:json({ok:false,error:'Artifact not published'},404);
  const key=prefix+'artifacts/'+asset.id+'/'+asset.sha256;
  const obj=request.method==='HEAD'?await env.ASSETS_BUCKET.head(key):await env.ASSETS_BUCKET.get(key);
  if(!obj||obj.size!==asset.size){if(obj?.body)void obj.body.cancel();return json({ok:false,error:'Published artifact unavailable'},503);}
  return new Response(request.method==='HEAD'?null:obj.body,{headers:{'content-type':asset.kind==='recipe'?'application/json':'application/octet-stream','content-disposition':'attachment; filename="'+asset.id+(asset.kind==='recipe'?'.json':'.exe')+'"','content-length':String(obj.size),'x-content-sha256':asset.sha256,'cache-control':'no-store','x-content-type-options':'nosniff'}});
 }catch{return json({ok:false,error:'Owner release could not be verified'},503);}
}
