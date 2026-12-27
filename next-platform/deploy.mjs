import {writeFile,mkdir,cp,readFile,rm,mkdtemp} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import os from 'node:os';
import {configuredDomains,workerOrigin,assertDomainsUnassigned,sitemapTemplate,robotsTemplate,ownerLinks} from './domain-config.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),dir=path.join(root,'next-platform'),gen=path.join(dir,'.generated');
if(existsSync(path.join(root,'.env')))process.loadEnvFile(path.join(root,'.env'));
const check=process.argv.includes('--check'),env=process.env;
const names={frontend:env.NEXT_FRONTEND_WORKER||'aethexflow-next-frontend',admin:env.NEXT_ADMIN_WORKER||'aethexflow-next-admin'};
const required=['NEXT_D1_ID','NEXT_D1_NAME','NEXT_KV_ID','NEXT_R2_BUCKET','OWNER_PASSWORD','NEXT_RATE_SECRET','NEXT_ADMIN_KEY'];
if(!check){
 const missing=required.filter(key=>!env[key]);if(missing.length)throw Error('Missing isolated deployment settings: '+missing.join(', '));
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(env.NEXT_D1_ID)||!/^[a-f0-9]{32}$/i.test(env.NEXT_KV_ID)||!/^[-a-z0-9]+$/.test(env.NEXT_R2_BUCKET)||!/^[-_a-zA-Z0-9]+$/.test(env.NEXT_D1_NAME))throw Error('Invalid isolated D1/KV/R2 resource identifiers.');
}
if(names.frontend===names.admin||Object.values(names).some(n=>!/^aethexflow-next-[a-z0-9-]+$/.test(n)))throw Error('Use distinct aethexflow-next-* Worker names');
const old=new Set(['aethexflow_admin_db','bd4785f5-ad95-4753-96bb-d1eb2b5e2bf7','0728f5f81a1c426eb2401fe160d10411','aethexflow-assets']);
if(['NEXT_D1_ID','NEXT_D1_NAME','NEXT_KV_ID','NEXT_R2_BUCKET'].some(k=>old.has(String(env[k]||"").toLowerCase())))throw Error('Legacy resources are forbidden');
if(!check&&(env.NEXT_RATE_SECRET.length<32||env.NEXT_ADMIN_KEY.length<32||env.OWNER_PASSWORD.length<8))throw Error('Configure strong internal secrets and owner password of at least 8 characters');
if(!check&&env.WRANGLER_CI_OVERRIDE_NAME)throw Error('Use the isolated GitHub manual deploy or npm run deploy locally; do not deploy this multi-worker project through a connected legacy Worker Build');
const {requested,custom:domains}=configuredDomains(env);
const wrangler=path.join(root,'platform/node_modules/wrangler/bin/wrangler.js');
if(!existsSync(wrangler))throw Error('Install pinned dependencies first: npm --prefix platform install');
const mediaDeploy=env.NEXT_DEPLOY_MEDIA==='true';
const mediaName=env.NEXT_MEDIA_SERVICE||(mediaDeploy?'aethexflow-next-media':'');
if(mediaName&&(!/^aethexflow-next-[a-z0-9-]+$/.test(mediaName)||Object.values(names).includes(mediaName)))throw Error('Use a distinct isolated media service name');
const commandEnv={...env,WRANGLER_SEND_METRICS:'false'};delete commandEnv.WRANGLER_CI_OVERRIDE_NAME;
function run(...args){const r=spawnSync(process.execPath,[wrangler,...args],{cwd:dir,stdio:'inherit',env:commandEnv});if(r.error)throw r.error;if(r.status!==0)throw Error('Wrangler failed: '+args[0]);}

await rm(gen,{recursive:true,force:true});await mkdir(gen,{recursive:true});
const publicDir=path.join(root,'platform/gateway/public');
const uiRelease=(await readFile(path.join(publicDir,'index.html'),'utf8')).match(/<meta name="afx-ui-release" content="([a-z0-9-]+)"/i)?.[1];
if(!uiRelease)throw Error('Missing public UI release marker');
await cp(publicDir,path.join(gen,'frontend-public'),{recursive:true});
await cp(publicDir,path.join(gen,'admin-public'),{recursive:true});
await mkdir(path.join(gen,'admin-public/owner-panel'),{recursive:true});
await cp(path.join(root,'platform/owner-admin/public/index.html'),path.join(gen,'admin-public/owner-panel/index.html'));
// Owner template assets never enter frontend-public.
await cp(path.join(root,'platform/owner-admin/public/owner-workspace'),path.join(gen,'admin-public/owner-workspace'),{recursive:true});
const ownerHTML=path.join(gen,'admin-public/index.html');
await writeFile(ownerHTML,(await readFile(ownerHTML,'utf8')).replace('<head>','<head><meta name="afx-owner" content="1"><meta name="robots" content="noindex,nofollow">').replace('<body>','<body><a href="/owner-panel/" style="position:fixed;right:12px;bottom:12px;z-index:99999;background:#b21d40;color:white;padding:10px;border-radius:8px">Owner settings</a>'));
await writeFile(path.join(gen,'admin-public/robots.txt'),'User-agent: *\nDisallow: /\n');
await rm(path.join(gen,'admin-public/afx-sw.js'),{force:true});
for(const [file,template] of [['sitemap.xml',sitemapTemplate],['robots.txt',robotsTemplate]]){
 const p=path.join(gen,'frontend-public',file);await writeFile(p,template(await readFile(p,'utf8')));
}
for(const role of ['frontend','admin']){
 const vars={ROLE:role,UI_RELEASE:uiRelease,APP_VERSION:'2.8.0',NEXT_PUBLIC_URL:domains.frontend?'https://'+domains.frontend:''};
 const c={name:names[role],main:'../control.ts',compatibility_date:'2026-11-01',compatibility_flags:['nodejs_compat'],keep_vars:true,workers_dev:!domains[role],preview_urls:false,...(domains[role]?{routes:[{pattern:domains[role],custom_domain:true}]}:{}),assets:{directory:'./'+role+'-public',binding:'ASSETS',run_worker_first:true,not_found_handling:'single-page-application'},vars,d1_databases:[{binding:'DB',database_id:env.NEXT_D1_ID||'00000000-0000-4000-8000-000000000001',database_name:env.NEXT_D1_NAME||'aethexflow-next-check'}],kv_namespaces:[{binding:'BLOCK_CACHE',id:env.NEXT_KV_ID||'00000000000000000000000000000001'}],r2_buckets:[{binding:'ASSETS_BUCKET',bucket_name:env.NEXT_R2_BUCKET||'aethexflow-next-check'}],ai:{binding:'WORKERS_AI'},...(role==='frontend'?{triggers:{crons:['17 * * * *']}}:{})};
 if(env.NEXT_COMPATIBLE_SERVICE){if(!env.NEXT_COMPATIBLE_SERVICE.startsWith('aethexflow-next-'))throw Error('Use a separate compatible model service');c.services=[{binding:'COMPATIBLE_AI',service:env.NEXT_COMPATIBLE_SERVICE}];}
 if(mediaName)(c.services ||= []).push({binding:'BLOCK_MEDIA',service:mediaName});
 await writeFile(path.join(gen,role+'.json'),JSON.stringify(c,null,2));
}
const cfg=role=>path.join(gen,role+'.json');
if(mediaDeploy){
 const source=path.join(root,'platform/blocks/block-media');
 const media={name:mediaName,main:path.relative(gen,path.join(source,'src/index.ts')).replaceAll(path.sep,'/'),compatibility_date:'2026-12-11',workers_dev:false,preview_urls:false,containers:[{class_name:'MediaContainer',scheduling_policy:'durable_object',images:{base:{dockerfile:path.relative(gen,path.join(source,'Dockerfile')).replaceAll(path.sep,'/')}}}],durable_objects:{bindings:[{name:'MEDIA',class_name:'MediaContainer'}]},exports:{MediaContainer:{type:'durable-object',storage:'sqlite'}}};
 await writeFile(cfg('media'),JSON.stringify(media,null,2));
}

if(check){const roles=process.argv.includes('--media-only')?(mediaDeploy?['media']:[]):[...(mediaDeploy?['media']:[]),'frontend','admin'];if(!roles.length)throw Error('Enable NEXT_DEPLOY_MEDIA for media verification');for(const role of roles)run('deploy','--dry-run','--outdir',path.join(gen,role+'-bundle'),'--config',cfg(role));process.exit(0);}
// Read-only: an exposed R2 origin would bypass Worker download permissions.
// Never change a bucket domain automatically. Report missing read permission honestly.
async function verifyR2Privacy(){
 if(!env.CLOUDFLARE_ACCOUNT_ID||!env.CLOUDFLARE_API_TOKEN){console.warn('R2 direct-access privacy not verified: account ID or API token unavailable');return false;}
 const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID)+'/r2/buckets/'+encodeURIComponent(env.NEXT_R2_BUCKET)+'/domains';
 const get=async path=>{const res=await fetch(root+path,{headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN},signal:AbortSignal.timeout(15000)});if(!res.ok){console.warn('R2 privacy inspection unavailable (HTTP '+res.status+'); verify this bucket in Cloudflare');return null;}const body=await res.json();return body.success?body.result:null;};
 const [managed,custom]=await Promise.all([get('/managed'),get('/custom')]);
 if(managed?.enabled===true||custom?.domains?.some(x=>x.enabled===true))throw Error('The isolated R2 bucket has direct public access. Disable public managed/custom domains before deploying the private Worker.');
 if(managed?.enabled===false&&Array.isArray(custom?.domains)&&custom.domains.every(x=>x.enabled===false)){console.log('Verified isolated R2 direct public access disabled');return true;}
 console.warn('R2 direct public access not fully verified; Worker downloads still require authorization.');
 return false;
}
const r2PrivateVerified=await verifyR2Privacy();
// Do not take over an existing legacy Worker mapping implicitly.
if(Object.values(domains).some(Boolean)&&env.CLOUDFLARE_API_TOKEN&&env.CLOUDFLARE_ACCOUNT_ID){
 const existing=[];
 for(let page=1;;page++){
  const r=await fetch('https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID)+'/workers/domains?page='+page+'&per_page=100',{headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN},signal:AbortSignal.timeout(15000)});
  const data=await r.json();
  if(!r.ok||!data.success||!Array.isArray(data.result))throw Error('Cannot safely check existing Cloudflare custom-domain mappings (HTTP '+r.status+')');
  existing.push(...data.result);
  if(data.result.length<100||(data.result_info?.total_pages!=null&&page>=data.result_info.total_pages)||(data.result_info?.total_count!=null&&existing.length>=data.result_info.total_count))break;
 }
 assertDomainsUnassigned(domains,names,existing);
}
function deployOrigin(role){
 if(domains[role]){run('deploy','--config',cfg(role));return 'https://'+domains[role];}
 const r=spawnSync(process.execPath,[wrangler,'deploy','--config',cfg(role)],{cwd:dir,stdio:['inherit','pipe','pipe'],encoding:'utf8',env:commandEnv});
 process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');
 if(r.error)throw r.error;if(r.status!==0)throw Error('Wrangler deploy failed: '+role);
 const origin=workerOrigin((r.stdout||'')+'\n'+(r.stderr||''),names[role]);
 if(requested[role]&&new URL(origin).hostname!==requested[role])console.warn('Using the actual Cloudflare Worker URL for '+role+': '+origin);
 return origin;
}
const info=spawnSync(process.execPath,[wrangler,'d1','info',env.NEXT_D1_NAME,'--json','--config',cfg('admin')],{cwd:dir,encoding:'utf8',env:commandEnv});
if(info.error||info.status!==0)throw Error('Cannot verify target D1 database before deployment.');
let database;try{database=JSON.parse(info.stdout);}catch{throw Error('Invalid D1 info response; no deployment performed.');}
const containsId=o=>o&&typeof o==='object'&&Object.entries(o).some(([k,v])=>(['uuid','id','database_id'].includes(k)&&v===env.NEXT_D1_ID)||containsId(v));
if(!containsId(database))throw Error('D1 name and UUID mismatch; no deployment performed.');
run('r2','bucket','info',env.NEXT_R2_BUCKET,'--config',cfg('admin'));
run('d1','execute',env.NEXT_D1_NAME,'--remote','--file',path.join(root,'platform/gateway/schema.sql'),'--config',cfg('admin'));
for(const f of ['desk.sql','browser-presentation.sql'])run('d1','execute',env.NEXT_D1_NAME,'--remote','--file',path.join(root,'platform/gateway/migrations',f),'--config',cfg('admin'));
run('d1','execute',env.NEXT_D1_NAME,'--remote','--file',path.join(root,'AethexFlow_D1_Recipes.sql'),'--config',cfg('admin'));
if(mediaDeploy)run('deploy','--config',cfg('media'));
const tmp=await mkdtemp(path.join(os.tmpdir(),'afx-next-secrets-'));
const origins={};
try{
 for(const role of ['frontend','admin']){
  if(role==='admin'){
   const c=JSON.parse(await readFile(cfg(role),'utf8'));c.vars.NEXT_PUBLIC_URL=origins.frontend;await writeFile(cfg(role),JSON.stringify(c,null,2));
   const panel=path.join(gen,'admin-public/owner-panel/index.html');await writeFile(panel,ownerLinks(await readFile(panel,'utf8'),origins.frontend));
  }
  origins[role]=deployOrigin(role);
  const secrets={AF_RATE_SECRET:env.NEXT_RATE_SECRET,AF_CHAT_HISTORY_SECRET:env.NEXT_RATE_SECRET,...(role==='admin'?{OWNER_PASSWORD:env.OWNER_PASSWORD,ADMIN_API_KEY:env.NEXT_ADMIN_KEY}:{}),...(env.NEXT_COMPATIBLE_API_KEY?{AF_COMPATIBLE_API_KEY:env.NEXT_COMPATIBLE_API_KEY}:{})};
  const f=path.join(tmp,role+'.json');await writeFile(f,JSON.stringify(secrets),{mode:0o600});run('secret','bulk',f,'--config',cfg(role));
 }
}finally{await rm(tmp,{recursive:true,force:true});}
console.log('Isolated Worker deployment commands completed.');
async function smoke(origin,route,validate,label){
 for(let attempt=1;attempt<=3;attempt++){
  try{
   const r=await fetch(origin+route,{redirect:'manual',signal:AbortSignal.timeout(15000)});
   if(await validate(r)){console.log('Live verified: '+label+' '+origin+route);return;}
   console.warn('Live check '+label+' returned HTTP '+r.status);
  }catch{console.warn('Live check '+label+' could not connect');}
  if(attempt<3)await new Promise(resolve=>setTimeout(resolve,5000));
 }
 throw Error('Deployment commands completed, but live verification failed: '+label);
}
await smoke(origins.frontend,'/?ui='+encodeURIComponent(uiRelease),async r=>r.ok&&r.headers.get('x-afx-ui-release')===uiRelease&&(await r.text()).includes('name="afx-ui-release" content="'+uiRelease+'"'),'current Milky Glass UI');
await smoke(origins.frontend,'/afx/milky-glass.css?v=4',async r=>r.ok&&(r.headers.get('content-type')||'').includes('text/css')&&(await r.text()).includes('--glass-bg:'),'Milky Glass stylesheet');
await smoke(origins.frontend,'/api/v1/health',async r=>r.ok&&(await r.json()).ok===true,'public DB health');
await smoke(origins.frontend,'/owner-panel/',r=>r.status===404,'public owner route blocked');
await smoke(origins.admin,'/owner-panel/',r=>r.status===303&&new URL(r.headers.get('location')||'/',origins.admin).href===origins.admin+'/owner-auth/login','owner password gate');
await smoke(origins.admin,'/owner-workspace/',r=>r.status===303&&new URL(r.headers.get('location')||'/',origins.admin).href===origins.admin+'/owner-auth/login','owner workspace password gate');
await smoke(origins.admin,'/owner-workspace/workspace.css',r=>r.status===303,'owner stylesheet protected');
await smoke(origins.admin,'/owner-workspace/workspace.js',r=>r.status===303,'owner product script protected');
await smoke(origins.admin,'/owner/workspace/summary',r=>r.status===401,'owner product ledger protected');
await smoke(origins.frontend,'/owner/workspace/summary',r=>r.status===404,'owner product ledger excluded from frontend');
await smoke(origins.frontend,'/owner-workspace/',r=>r.status===404,'owner workspace excluded from public host');
await smoke(origins.admin,'/api/models',r=>r.status===401,'anonymous owner API blocked');
await smoke(origins.admin,'/owner-auth/login',async r=>r.ok&&(await r.text()).includes('name=password'),'owner login page');
console.log('Public: '+origins.frontend+'\nOwner: '+origins.admin);
const publicRelease={origin:origins.frontend,uiRelease,commit:env.GITHUB_SHA||null,verified:true,r2PrivateVerified};
await writeFile(path.join(gen,'public-release.json'),JSON.stringify(publicRelease,null,2)+'\n');
if(env.GITHUB_STEP_SUMMARY)await writeFile(env.GITHUB_STEP_SUMMARY,'### Verified AethexFlow frontend\n\n- Public URL: '+origins.frontend+'\n- UI release: '+uiRelease+'\n- Public HTML and stylesheet smoke checks: passed\n',{flag:'a'});

