import gateway from '../platform/gateway/src/index.ts';
import owner from '../platform/owner-admin/src/index.ts';
import automation from '../platform/blocks/block-automation/src/index.ts';
import video from '../platform/blocks/block-video-plan/src/index.ts';
import {accountIdentity, cookieToken, OWNER_UID} from '../platform/gateway/src/accounts.ts';
import {timingSafeEqual,createHash} from 'node:crypto';
import {verifyReleaseEnvelope} from '../platform/gateway/src/release-feed.ts';
import {productWorkspace,checkCatalogReadiness} from './owner-product-pipeline.ts';
const json=(data:any,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const hash=async(s:string)=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))).toString('hex');
const rand=()=>Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');
const same=(a:string,b:string)=>a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export const defaults:any={
 AF_PUBLIC_CHAT:'true',AF_PUBLIC_BLOCKS:'true',AF_SIGNUP_ENABLED:'false',AF_DOWNLOAD_REQUIRE_GRANT:'true',
 AF_AI_MAX_OUTPUT_TOKENS:'0',AF_CHAT_CONTEXT_CHARS:'0',AF_CHAT_BODY_BYTES:'0',AF_IMAGE_BYTES:'0',AF_API_PER_MINUTE:'0',AF_CHAT_PER_MINUTE:'0',AF_GLOBAL_CHAT_PER_MINUTE:'0',
 AF_GENERATE_PER_MINUTE:'0',AF_MEDIA_PER_MINUTE:'0',AF_TOOLS_PER_MINUTE:'0',AF_VOICE_PER_MINUTE:'0',AF_CHAT_TTL_HOURS:'24',
 AETHI_WORKERS_AI_MODELS:'',AF_BRAIN_MODEL:'',AF_ROUTER_MODEL:'',AF_FALLBACK_MODEL:'',AF_VISION_MODELS:'',AF_AI_GATEWAY_ID:'',AF_GATEWAY_MODELS:'',AF_COMPATIBLE_MODELS:'',AF_OWNER_CHAT_INSTRUCTIONS:'',AETHI_RELEASE_PUBLIC_KEY:'',
 AF_VOICE_ENABLED:'false',AF_STT_MODEL:'',AF_TTS_MODEL_EN:'',AF_TTS_MODEL_ES:'',AF_TTS_MODEL_UR:'',AF_IMAGE_MODEL:'',AF_VIDEO_MODEL:'',AF_WORKERS_IMAGE_MODEL:'',AF_MEDIA_ENABLED:'false'
};
const bools=new Set(['AF_PUBLIC_CHAT','AF_PUBLIC_BLOCKS','AF_SIGNUP_ENABLED','AF_VOICE_ENABLED','AF_MEDIA_ENABLED','AF_DOWNLOAD_REQUIRE_GRANT']);
const nums=new Set(Object.keys(defaults).filter(k=>/(_BYTES|_CHARS|_TOKENS|_MINUTE|_HOURS)$/.test(k)));
export function validateSettings(input:any){
 if(!input||Array.isArray(input)||typeof input!=='object')throw Error('Expected settings object');
 const values:any={};
 for(const [k,v] of Object.entries(input)){
  if(!Object.hasOwn(defaults,k)||typeof v!=='string')throw Error('Unknown or invalid setting: '+k);
  if(bools.has(k)&&!['true','false'].includes(v))throw Error(k+' must be true or false');
  if(nums.has(k)&&(!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v))||(k==='AF_CHAT_TTL_HOURS'&&Number(v)<1)))throw Error(k+' must be a valid integer');
  if(k==='AETHI_RELEASE_PUBLIC_KEY'&&v&&!/^[a-f0-9]{64}$/.test(v))throw Error('Release public key must be 64 hex characters');
  values[k]=v;
 }return values;
}
async function settings(env:any){
 const row=await env.DB.prepare('SELECT settings_json FROM afx_next_policy WHERE id=1').first();
 const base:any={...defaults};for(const k of Object.keys(defaults))if(typeof env[k]==='string')base[k]=env[k];
 return {...base,...(row?validateSettings(JSON.parse(row.settings_json)): {})};
}
function loginPage(error=''){
 return new Response('<!doctype html><html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>AethexFlow owner</title><style>*{box-sizing:border-box}body{font:16px system-ui;background:radial-gradient(ellipse at 20% 25%,#1b4163 0,transparent 55%),radial-gradient(ellipse at 88% 75%,#233050 0,transparent 45%),#080f20;color:#f2f7ff;display:grid;place-items:center;min-height:95vh;margin:0;padding:24px}form{width:min(100%,420px);padding:32px;background:#162844c9;border:1px solid #88a9d34d;border-radius:26px;box-shadow:0 25px 80px #04091080;backdrop-filter:blur(24px)}h1{margin:8px 0 22px;font-size:30px;letter-spacing:-.04em}input,button{box-sizing:border-box;width:100%;padding:13px;margin:8px 0;border-radius:12px;font:inherit}input{background:#08142688;border:1px solid #87add355;color:white}button{background:#8bd8ff;color:#0c2943;border:0;font-weight:750;cursor:pointer}small{color:#8bd8ff}p[role=alert]{color:#f9b8b8}</style><form method=post action="/owner-auth/login"><small>AethexFlow · Owner workspace</small><h1>Assalam o Alaikum</h1><label>Password<input type=password name=password required autocomplete=current-password></label><button>Sign in</button><p role=alert>'+error+'</p></form></html>',{status:error?401:200,headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none';style-src 'unsafe-inline';form-action 'self';frame-ancestors 'none'"}});
}
async function ownerLogin(r:Request,e:any){
 if(r.method==='GET')return loginPage();
 if(r.method!=='POST'||r.headers.get('Origin')!==new URL(r.url).origin)return json({ok:false,error:'Forbidden'},403);
 if(!e.OWNER_PASSWORD||!e.AF_RATE_SECRET||e.AF_RATE_SECRET.length<32)return json({ok:false,error:'Owner authentication not configured'},503);
 const ip=r.headers.get('CF-Connecting-IP');if(!ip)return json({ok:false,error:'Trusted client address required'},403);
 const minute=Math.floor(Date.now()/60000),bucket='owner:'+await hash(e.AF_RATE_SECRET+':'+ip);
 const hit=await e.DB.prepare('INSERT INTO api_rate_windows(bucket,window,hits) VALUES(?,?,1) ON CONFLICT(bucket,window) DO UPDATE SET hits=hits+1 WHERE hits<5 RETURNING hits').bind(bucket,minute).first();
 if(!hit)return json({ok:false,error:'Try again in a minute'},429);
 const form=await r.formData().catch(()=>null),password=form?.get('password');
 if(typeof password!=='string'||!same(await hash(password),await hash(e.OWNER_PASSWORD)))return loginPage('Invalid password');
 const token=rand(),now=Date.now();
 await e.DB.batch([
 e.DB.prepare("INSERT OR IGNORE INTO user_configs(user_id,token_hash,theme,environment,enabled_blocks_json,preferences_json) VALUES(?,?,'light','hybrid','[\"chat\",\"automation\",\"video-plan\",\"video-dub\",\"aethi-hub\"]','{}')").bind(OWNER_UID,await hash(rand())),
 e.DB.prepare('INSERT OR IGNORE INTO accounts(user_id,username,password_hash,salt,recovery_hash,created_at) VALUES(?,?,?,?,?,?)').bind(OWNER_UID,'afx-owner-reserved',rand(),rand(),rand(),now),
 e.DB.prepare('INSERT INTO account_sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)').bind(await hash(token),OWNER_UID,now+86400000,now)
 ]);
 return new Response(null,{status:303,headers:{location:'/owner-workspace/','set-cookie':'__Host-afx_session='+token+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=86400','cache-control':'no-store'}});
}
const bind=(block:any,env:any)=>({fetch:(input:any,init:any)=>block.fetch(new Request(input,init),env)});
const protectedDownload=(p:string)=>p.startsWith('/downloads/')||p==='/api/bridge/download'||p.startsWith('/api/aethi/releases/artifacts/')||/^\/api\/catalog\/[^/]+\/download$/.test(p)||/^\/api\/software\/[^/]+\/download$/.test(p);
export default {
 async fetch(r:Request,base:any){
  try{
   const u=new URL(r.url);if(/%(?:2f|5c|2e|25)/i.test(u.pathname))return json({ok:false,error:'Invalid path'},400);const p=decodeURIComponent(u.pathname).replace(/^\/api\/v1\//,'/api/'),isOwner=base.ROLE==='admin';
   if(!isOwner&&(p.startsWith('/owner')||p.startsWith('/owner-panel')||p.startsWith('/owner-workspace')))return json({ok:false,error:'Not found'},404);
   if(isOwner&&p==='/owner-auth/login')return await ownerLogin(r,base);
   if(p==='/desk/chat'||p==='/commands')return Response.redirect(u.origin+'/chat',302);
   if(p.startsWith('/api/desk/')||p.startsWith('/api/admin/')||p.startsWith('/api/team/')||p.startsWith('/api/private/')||p.startsWith('/api/staff/'))return json({ok:false,error:'Use the current workspace API'},404);
   if(!isOwner&&(p==='/sitemap.xml'||p==='/robots.txt')&&['GET','HEAD'].includes(r.method)){
    const asset=await base.ASSETS.fetch(new Request(u,{method:'GET'}));
    if(!asset.ok)return asset;
    const body=(await asset.text()).replaceAll('{{PUBLIC_ORIGIN}}',u.origin);
    const h=new Headers(asset.headers);for(const k of ['content-length','content-encoding','etag'])h.delete(k);h.set('cache-control','public, max-age=300');
    return new Response(r.method==='HEAD'?null:body,{status:asset.status,headers:h});
   }
   const cfg=await settings(base),e:any={...base,...cfg,AFX_OWNER_MODE:isOwner?'true':'false',SITE_URL:isOwner?base.NEXT_PUBLIC_URL: u.origin};
   e.BLOCK_AUTOMATION=bind(automation,e);e.BLOCK_VIDEO_PLAN=bind(video,e);
   // Never trust an incoming owner header on either hostname.
   const headers=new Headers(r.headers);headers.delete('X-Admin-Key');r=new Request(r,{headers});
   const signed=r.headers.has('X-Aethi-Device');
   const enrollment=p==='/api/aethi/enroll'&&r.method==='POST';
   const browser= cookieToken(r)?await accountIdentity(r,e):null;
   // The presence of a device header is not authentication. Verify signature, scope, expiry and nonce.
   const device=!browser&&signed?await accountIdentity(r,e):null;
   if(isOwner&&!browser&&!enrollment&&!device){
    if(p.startsWith('/api/')||p.startsWith('/owner/'))return json({ok:false,error:'Owner sign in required'},401);
    return Response.redirect(u.origin+'/owner-auth/login',303);
   }
   // Device requests cannot access the owner panel or owner-only APIs.
   if(isOwner&&(p.startsWith('/owner/')||p.startsWith('/owner-panel')||p.startsWith('/owner-workspace')||!p.startsWith('/api/')&&p!=='/mcp')&&!browser)return json({ok:false,error:'Owner browser session required'},403);
   if(isOwner&&['/api/account/signup','/api/account/login','/api/account/recover','/api/account/delete','/api/account/recovery-rotate'].includes(p))return json({ok:false,error:'Use owner password login'},403);
   if(isOwner&&p==='/owner-auth/logout'){
    if(!browser||r.method!=='POST'||r.headers.get('Origin')!==u.origin)return json({ok:false,error:'Forbidden'},403);
    await e.DB.prepare('DELETE FROM account_sessions WHERE token_hash=? AND user_id=?').bind(await hash(cookieToken(r)),OWNER_UID).run();
    return new Response(null,{status:303,headers:{location:'/owner-auth/login','set-cookie':'__Host-afx_session=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0','cache-control':'no-store'}});
   }
   if(isOwner&&p==='/'&&browser&&['GET','HEAD'].includes(r.method))return Response.redirect(u.origin+'/owner-workspace/',303);
   if(isOwner&&(p==='/owner-workspace'||p.startsWith('/owner-workspace/'))){
    if(!browser)return json({ok:false,error:'Owner browser session required'},403);
    if(!['GET','HEAD'].includes(r.method))return json({ok:false,error:'Method not allowed'},405);
    if(p==='/owner-workspace')return Response.redirect(u.origin+'/owner-workspace/',303);
    const allowed=new Map([['/owner-workspace/','/owner-workspace/index.html'],['/owner-workspace/index.html','/owner-workspace/index.html'],['/owner-workspace/workspace.css','/owner-workspace/workspace.css'],['/owner-workspace/workspace.js','/owner-workspace/workspace.js']]);
    const assetPath=allowed.get(p);if(!assetPath)return json({ok:false,error:'Not found'},404);
    const asset=await e.ASSETS.fetch(new Request(new URL(assetPath,u),{method:r.method}));
    const type=asset.headers.get('content-type')||'';if(!asset.ok||!(assetPath.endsWith('.css')?type.includes('text/css'):assetPath.endsWith('.js')?/(javascript|ecmascript)/i.test(type):type.includes('text/html')))return json({ok:false,error:'Owner workspace asset unavailable'},404);
    const h=new Headers(asset.headers);h.set('cache-control','private, no-store');h.set('x-frame-options','DENY');h.set('x-content-type-options','nosniff');h.set('referrer-policy','no-referrer');h.set('x-robots-tag','noindex, nofollow');h.set('content-security-policy',"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    return new Response(r.method==='HEAD'?null:asset.body,{status:asset.status,headers:h});
   }
   if(isOwner&&p.startsWith('/owner/workspace/')){
    if(!browser)return json({ok:false,error:'Owner browser session required'},403);
    const response=await productWorkspace(r,e,p);if(response)return response;
   }
   if(isOwner&&p==='/owner/catalog/publish'&&r.method==='POST'){
    if(!browser||r.headers.get('Origin')!==u.origin)return json({ok:false,error:'Forbidden'},403);
    const reason=await checkCatalogReadiness(e,await r.clone().json().catch(()=>null));if(reason)return json({ok:false,error:reason},409);
   }
   if(isOwner&&p==='/owner/settings'){
    if(r.method==='GET')return json({ok:true,settings:cfg});
    if(r.method!=='POST'||r.headers.get('Origin')!==u.origin)return json({ok:false,error:'Forbidden'},403);
    const body=await r.json().catch(()=>null);let next;
    try{next=validateSettings(body);}catch(err:any){return json({ok:false,error:err.message},400);}
    await e.DB.prepare('INSERT INTO afx_next_policy(id,settings_json) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET settings_json=excluded.settings_json').bind(JSON.stringify({...cfg,...next})).run();
    return json({ok:true,settings:{...cfg,...next}});
   }
   if(isOwner&&p==='/owner/download-permissions'){
    if(r.method==='GET'){const rows=await e.DB.prepare('SELECT a.user_id,a.username,CASE WHEN g.user_id IS NULL THEN 0 ELSE 1 END AS allowed FROM accounts a LEFT JOIN afx_download_grants g ON g.user_id=a.user_id WHERE a.user_id<>? ORDER BY a.username').bind(OWNER_UID).all();return json({ok:true,accounts:rows.results});}
    if(r.method!=='POST'||r.headers.get('Origin')!==u.origin)return json({ok:false,error:'Forbidden'},403);
    const b:any=await r.json().catch(()=>null);if(typeof b?.userId!=='string'||typeof b?.allowed!=='boolean'||b.userId===OWNER_UID||!await e.DB.prepare('SELECT user_id FROM accounts WHERE user_id=?').bind(b.userId).first())return json({ok:false,error:'Invalid account'},400);
    if(b.allowed)await e.DB.prepare('INSERT OR IGNORE INTO afx_download_grants(user_id) VALUES(?)').bind(b.userId).run();else await e.DB.prepare('DELETE FROM afx_download_grants WHERE user_id=?').bind(b.userId).run();
    return json({ok:true});
   }
   if(isOwner&&p==='/owner/releases/stage'){
    if(r.method!=='POST'||r.headers.get('Origin')!==u.origin)return json({ok:false,error:'Forbidden'},403);
    const id=u.searchParams.get('id')||'',expected=u.searchParams.get('sha256')||'';
    if(!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)||!(/^[a-f0-9]{64}$/).test(expected)||!r.body)return json({ok:false,error:'Invalid artifact upload'},400);
    const key='aethi/releases/artifacts/'+id+'/'+expected;
    // The hash-addressed staging key cannot overwrite another version of a released asset.
    const tmp='aethi/releases/staging/'+crypto.randomUUID();
    await e.ASSETS_BUCKET.put(tmp,r.body);
    const object=await e.ASSETS_BUCKET.get(tmp);if(!object)return json({ok:false,error:'Staging failed'},503);
    const reader=object.body.getReader(),hasher=createHash('sha256');try{while(true){const x=await reader.read();if(x.done)break;hasher.update(x.value);}}finally{reader.releaseLock();}
    if(hasher.digest('hex')!==expected){await e.ASSETS_BUCKET.delete(tmp);return json({ok:false,error:'Artifact hash mismatch'},400);}
    const verified=await e.ASSETS_BUCKET.get(tmp);await e.ASSETS_BUCKET.put(key,verified.body,{httpMetadata:{contentType:'application/octet-stream'}});await e.ASSETS_BUCKET.delete(tmp);
    return json({ok:true,id,sha256:expected,size:object.size});
   }
   if(isOwner&&p==='/owner/releases/publish'){
    if(r.method!=='POST'||r.headers.get('Origin')!==u.origin)return json({ok:false,error:'Forbidden'},403);
    let release;try{release=await verifyReleaseEnvelope(e,await r.json());}catch{return json({ok:false,error:'Invalid signature or manifest; configure the pinned public key'},400);}
    const active=await e.ASSETS_BUCKET.get('aethi/releases/current.json');
    if(active){try{const current=await verifyReleaseEnvelope(e,JSON.parse(await active.text()));if(release.manifest.sequence<=current.manifest.sequence)return json({ok:false,error:'Release sequence must increase'},409);}catch{return json({ok:false,error:'Current release could not be verified'},409);}}
    for(const a of release.manifest.assets){const item=await e.ASSETS_BUCKET.get('aethi/releases/artifacts/'+a.id+'/'+a.sha256);if(!item||item.size!==a.size)return json({ok:false,error:'Missing or incorrect artifact: '+a.id},409);const reader=item.body.getReader(),hasher=createHash('sha256');try{while(true){const x=await reader.read();if(x.done)break;hasher.update(x.value);}}finally{reader.releaseLock();}if(hasher.digest('hex')!==a.sha256)return json({ok:false,error:'Artifact integrity mismatch: '+a.id},409);}
    await e.ASSETS_BUCKET.put('aethi/releases/current.json',JSON.stringify(release.envelope),{httpMetadata:{contentType:'application/json'}});
    return json({ok:true,version:release.manifest.version,sequence:release.manifest.sequence});
   }
   if(isOwner&&p==='/owner/modules'){
    if(r.method==='GET'){const rows=await e.DB.prepare('SELECT id,name,version,enabled,sort_order FROM blocks ORDER BY sort_order').all();return json({ok:true,modules:rows.results});}
    if(r.method!=='POST'||r.headers.get('Origin')!==u.origin)return json({ok:false,error:'Forbidden'},403);
    const b:any=await r.json().catch(()=>null);if(typeof b?.id!=='string'||typeof b?.enabled!=='boolean'||!Number.isSafeInteger(b?.sortOrder))return json({ok:false,error:'Invalid module settings'},400);
    const changed=await e.DB.prepare('UPDATE blocks SET enabled=?,sort_order=? WHERE id=?').bind(b.enabled?1:0,b.sortOrder,b.id).run();
    await e.BLOCK_CACHE.delete('ui:blocks:v1.0');return changed.meta.changes?json({ok:true}):json({ok:false,error:'Unknown module'},404);
   }
   if(isOwner&&p==='/owner/aethi/releases')return json({ok:false,error:'Use the signed release publisher'},410);
   if(isOwner&&p.startsWith('/owner/')){
    if(!e.ADMIN_API_KEY)return json({ok:false,error:'Admin service not configured'},503);
    if(!['GET','HEAD'].includes(r.method)&&r.headers.get('Origin')!==u.origin)return json({ok:false,error:'Forbidden'},403);
    headers.set('X-Admin-Key',e.ADMIN_API_KEY);return owner.fetch(new Request(r,{headers}),e);
   }
   if(isOwner&&p.startsWith('/owner-panel')){const asset=await e.ASSETS.fetch(new Request(new URL('/owner-panel/index.html',u),r));const h=new Headers(asset.headers);h.set('cache-control','no-store');h.set('x-frame-options','DENY');return new Response(asset.body,{status:asset.status,headers:h});}
   if(p==='/api/health')return json({ok:!!await e.DB.prepare('SELECT 1 AS ok').first()});
   if(protectedDownload(p)){
    const identity=browser||device;
    if(!identity)return json({ok:false,error:'Sign in and pair before downloading'},401);
    if(!isOwner&&cfg.AF_DOWNLOAD_REQUIRE_GRANT==='true'&&!await e.DB.prepare('SELECT user_id FROM afx_download_grants WHERE user_id=?').bind(identity.userId).first())return json({ok:false,error:'Owner download permission required'},403);
   }
   if(!isOwner&&p==='/api/account/signup'&&cfg.AF_SIGNUP_ENABLED!=='true')return json({ok:false,error:'Account registration is disabled by owner'},403);
   if(!isOwner&&!browser&&!device&&p.startsWith('/api/')&&!['/api/ui/schema','/api/models','/api/runtime/config','/api/account/me','/api/account/login','/api/account/signup','/api/account/recover','/api/aethi/enroll'].includes(p)&&!p.startsWith('/api/catalog')&&!p.startsWith('/api/software')&&!p.startsWith('/api/ui/')&&p!=='/api/aethi/releases/current')return json({ok:false,error:'Sign in required'},401);
   // An owner session on the public hostname is never accepted, including through guest credentials.
   const response=await gateway.fetch(r,e);
   // Isolated public documents and the service worker must revalidate across releases.
   if(!isOwner){
    const documentResponse=(response.headers.get('content-type')||'').toLowerCase().includes('text/html');
    if(['GET','HEAD'].includes(r.method)&&(documentResponse||p==='/afx-sw.js')){
     const h=new Headers(response.headers);h.set('cache-control','no-store, max-age=0');if(typeof base.UI_RELEASE==='string')h.set('x-afx-ui-release',base.UI_RELEASE);return new Response(response.body,{status:response.status,headers:h});
    }
    return response;
   }
   const h=new Headers(response.headers);h.set('cache-control','no-store');h.set('x-frame-options','DENY');return new Response(response.body,{status:response.status,headers:h});
  }catch(err){console.error('AethexFlow request failed',err instanceof Error?err.name:'Error');return json({ok:false,error:'Service unavailable'},503);}
 },
 async scheduled(event:any,env:any,ctx:any){const job=(gateway as any).scheduled;if(job)await job(event,{...env,...await settings(env)},ctx);}
};
