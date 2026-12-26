// Public presentation only. Never put secrets or executable code in this registry.
const allowedKeys = ['density','navigation','greeting','tagline','accent','darkAccent','sidebarWidth','showGreeting','showPreview','labels','order','hidden','captions','thumbnails','downloadLabel'];
const safeText=(v:unknown,n:number)=>typeof v==='string'&&v.trim().length>0&&v.length<=n?v.trim():undefined;
const color=(v:unknown)=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)?v:undefined;
const blockId=(v:unknown)=>typeof v==='string'&&/^[a-z0-9-]{1,64}$/.test(v);
export function cleanUI(input:any){
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid presentation');
  if(Object.keys(input).some(k=>!allowedKeys.includes(k)))throw Error('Unsupported presentation field');
  const o:any={};
  for(const [k,n] of [['greeting',90],['tagline',160],['downloadLabel',40]] as const){const v=safeText(input[k],n);if(v)o[k]=v;}
  for(const k of ['accent','darkAccent']){const v=color(input[k]);if(v)o[k]=v;}
  if(['compact','comfortable'].includes(input.density))o.density=input.density;
  if(['sidebar','compact'].includes(input.navigation))o.navigation=input.navigation;
  if(Number.isInteger(input.sidebarWidth)&&input.sidebarWidth>=200&&input.sidebarWidth<=340)o.sidebarWidth=input.sidebarWidth;
  for(const k of ['showGreeting','showPreview'])if(typeof input[k]==='boolean')o[k]=input[k];
  for(const k of ['order','hidden'])if(Array.isArray(input[k]))o[k]=[...new Set(input[k].filter(blockId))].slice(0,100);
  for(const k of ['labels','captions'])if(input[k]&&typeof input[k]==='object'&&!Array.isArray(input[k])){
    const values:Record<string,string>=Object.create(null);for(const [id,v] of Object.entries(input[k]).slice(0,100)){const t=safeText(v,k==='labels'?40:120);if(blockId(id)&&t)values[id]=t;}o[k]=values;
  }
  if(input.thumbnails&&typeof input.thumbnails==='object'&&!Array.isArray(input.thumbnails)){
    o.thumbnails=Object.create(null);for(const [id,v] of Object.entries(input.thumbnails).slice(0,100)){if(blockId(id)&&typeof v==='string'&&/^[a-f0-9]{64}$/.test(v))o.thumbnails[id]=v;}
  }
  return o;
}
const reply=(value:unknown,status=200,headers:Record<string,string>={})=>Response.json(value,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff',...headers}});
export async function uiRelease(request:Request,env:{DB:D1Database;ASSETS_BUCKET:R2Bucket},path:string):Promise<Response|null>{
  if(request.method!=='GET')return null;
  const image=path.match(/^\/api\/ui\/thumbnail\/([a-f0-9]{64})$/);
  if(image){const obj=await env.ASSETS_BUCKET.get('ui/thumbnails/'+image[1]);if(!obj||obj.size>2*1024*1024)return reply({ok:false,error:'Thumbnail not found'},404);const type=obj.httpMetadata?.contentType||'';if(!['image/png','image/jpeg','image/webp'].includes(type))return reply({ok:false,error:'Invalid thumbnail'},404);return new Response(obj.body,{headers:{'content-type':type,'cache-control':'public,max-age=31536000,immutable','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'"}});}
  if(path==='/api/ui/presentation-release'){
    try{const row=await env.DB.prepare("SELECT hash FROM afx_ui_active WHERE slot='public'").first<{hash:string}>();return reply({ok:true,hash:row?.hash||null});}
    catch{return reply({ok:false,error:'Presentation registry unavailable'},503);}
  }
  const match=path.match(/^\/api\/ui\/presentation-release\/([a-f0-9]{64})$/);
  if(!match)return null;
  try{
    const obj=await env.ASSETS_BUCKET.get('ui/presentation/'+match[1]+'.json');
    if(!obj||obj.size>32768)return reply({ok:false,error:'Presentation not found'},404);
    const raw=await obj.arrayBuffer();const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),x=>x.toString(16).padStart(2,'0')).join('');
    if(hash!==match[1])return reply({ok:false,error:'Presentation integrity mismatch'},502);
    return reply({ok:true,hash,config:cleanUI(JSON.parse(new TextDecoder().decode(raw)))},200,{'cache-control':'public, max-age=31536000, immutable'});
  }catch{return reply({ok:false,error:'Invalid presentation release'},502);}
}
