import {writeFile,mkdir,cp,readFile,rm,mkdtemp} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import os from 'node:os';
const root=fileURLToPath(new URL('../',import.meta.url)),dir=path.join(root,'next-platform'),gen=path.join(dir,'.generated');
const check=process.argv.includes('--check'),env=process.env;
const names={frontend:env.NEXT_FRONTEND_WORKER||'aethexflow-next-frontend',admin:env.NEXT_ADMIN_WORKER||'aethexflow-next-admin'};
const required=['NEXT_D1_ID','NEXT_D1_NAME','NEXT_KV_ID','NEXT_R2_BUCKET','OWNER_PASSWORD','NEXT_RATE_SECRET','NEXT_ADMIN_KEY'];
if(!check)for(const key of required)if(!env[key])throw Error('Missing isolated deployment setting: '+key);
if(names.frontend===names.admin||Object.values(names).some(n=>!/^aethexflow-next-[a-z0-9-]+$/.test(n)))throw Error('Use distinct aethexflow-next-* Worker names');
const old=new Set(['aethexflow_admin_db','bd4785f5-ad95-4753-96bb-d1eb2b5e2bf7','0728f5f81a1c426eb2401fe160d10411','aethexflow-assets']);
if(['NEXT_D1_ID','NEXT_D1_NAME','NEXT_KV_ID','NEXT_R2_BUCKET'].some(k=>old.has(env[k])))throw Error('Legacy resources are forbidden');
if(!check&&(env.NEXT_RATE_SECRET.length<32||env.NEXT_ADMIN_KEY.length<32||env.OWNER_PASSWORD.length<8))throw Error('Configure strong internal secrets and owner password of at least 8 characters');
if(env.WRANGLER_CI_OVERRIDE_NAME)throw Error('Use manual isolated deployment, not a connected legacy Worker Build');
const domains={frontend:env.NEXT_PUBLIC_DOMAIN,admin:env.NEXT_OWNER_DOMAIN};
if(Boolean(domains.frontend)!==Boolean(domains.admin)||domains.frontend===domains.admin&&domains.frontend)throw Error('Supply two distinct custom domains or omit both');
for(const d of Object.values(domains))if(d&&(!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(d)||['aethexflow.online','www.aethexflow.online','admin.aethexflow.online','live.aethexflow.online','license.aethexflow.online'].includes(d.toLowerCase())))throw Error('Use new, unused domain names');
const wrangler=path.join(root,'platform/node_modules/wrangler/bin/wrangler.js');
if(!existsSync(wrangler))throw Error('Install pinned dependencies first: npm --prefix platform install');
function run(...args){const r=spawnSync(process.execPath,[wrangler,...args],{cwd:dir,stdio:'inherit',env:{...env,WRANGLER_SEND_METRICS:'false'}});if(r.status!==0)throw Error('Wrangler failed: '+args[0]);}
await rm(gen,{recursive:true,force:true});await mkdir(gen,{recursive:true});
const publicDir=path.join(root,'platform/gateway/public');
await cp(publicDir,path.join(gen,'frontend-public'),{recursive:true});
await cp(publicDir,path.join(gen,'admin-public'),{recursive:true});
await mkdir(path.join(gen,'admin-public/owner-panel'),{recursive:true});
await cp(path.join(root,'platform/owner-admin/public/index.html'),path.join(gen,'admin-public/owner-panel/index.html'));
const ownerHTML=path.join(gen,'admin-public/index.html');
await writeFile(ownerHTML,(await readFile(ownerHTML,'utf8')).replace('<head>','<head><meta name="afx-owner" content="1"><meta name="robots" content="noindex,nofollow">').replace('<body>','<body><a href="/owner-panel/" style="position:fixed;right:12px;bottom:12px;z-index:99999;background:#b21d40;color:white;padding:10px;border-radius:8px">Owner settings</a>'));
await writeFile(path.join(gen,'admin-public/robots.txt'),'User-agent: *\nDisallow: /\n');
await rm(path.join(gen,'admin-public/afx-sw.js'),{force:true});
if(domains.frontend)for(const file of ['index.html','sitemap.xml','robots.txt']){const p=path.join(gen,'frontend-public',file);await writeFile(p,(await readFile(p,'utf8')).replaceAll('https://aethexflow.online','https://'+domains.frontend));}
for(const role of ['frontend','admin']){
 const vars={ROLE:role,APP_VERSION:'2.8.0',...(domains.frontend?{NEXT_PUBLIC_URL:'https://'+domains.frontend}:{})};
 const c={name:names[role],main:'../control.ts',compatibility_date:'2026-11-01',compatibility_flags:['nodejs_compat'],keep_vars:true,workers_dev:!domains[role],preview_urls:false,...(domains[role]?{routes:[{pattern:domains[role],custom_domain:true}]}:{}),assets:{directory:'./'+role+'-public',binding:'ASSETS',run_worker_first:true,not_found_handling:'single-page-application'},vars,d1_databases:[{binding:'DB',database_id:env.NEXT_D1_ID||'00000000-0000-4000-8000-000000000001',database_name:env.NEXT_D1_NAME||'aethexflow-next-check'}],kv_namespaces:[{binding:'BLOCK_CACHE',id:env.NEXT_KV_ID||'00000000000000000000000000000001'}],r2_buckets:[{binding:'ASSETS_BUCKET',bucket_name:env.NEXT_R2_BUCKET||'aethexflow-next-check'}],ai:{binding:'WORKERS_AI'},...(role==='frontend'?{triggers:{crons:['17 * * * *']}}:{})};
 if(env.NEXT_COMPATIBLE_SERVICE){if(!env.NEXT_COMPATIBLE_SERVICE.startsWith('aethexflow-next-'))throw Error('Use a separate compatible model service');c.services=[{binding:'COMPATIBLE_AI',service:env.NEXT_COMPATIBLE_SERVICE}];}
 if(env.NEXT_MEDIA_SERVICE){if(!env.NEXT_MEDIA_SERVICE.startsWith('aethexflow-next-'))throw Error('Use a separate media service');(c.services ||= []).push({binding:'BLOCK_MEDIA',service:env.NEXT_MEDIA_SERVICE});}
 await writeFile(path.join(gen,role+'.json'),JSON.stringify(c,null,2));
}
const cfg=role=>path.join(gen,role+'.json');
if(check){for(const role of ['frontend','admin'])run('deploy','--dry-run','--outdir',path.join(gen,role+'-bundle'),'--config',cfg(role));process.exit(0);}
run('d1','execute',env.NEXT_D1_NAME,'--remote','--file',path.join(root,'platform/gateway/schema.sql'),'--config',cfg('admin'));
for(const f of ['desk.sql','browser-presentation.sql'])run('d1','execute',env.NEXT_D1_NAME,'--remote','--file',path.join(root,'platform/gateway/migrations',f),'--config',cfg('admin'));
const tmp=await mkdtemp(path.join(os.tmpdir(),'afx-next-secrets-'));
try{
 for(const role of ['admin','frontend']){
  run('deploy','--config',cfg(role));
  const secrets={AF_RATE_SECRET:env.NEXT_RATE_SECRET,AF_CHAT_HISTORY_SECRET:env.NEXT_RATE_SECRET,...(role==='admin'?{OWNER_PASSWORD:env.OWNER_PASSWORD,ADMIN_API_KEY:env.NEXT_ADMIN_KEY}:{}),...(env.NEXT_COMPATIBLE_API_KEY?{AF_COMPATIBLE_API_KEY:env.NEXT_COMPATIBLE_API_KEY}:{})};
  const f=path.join(tmp,role+'.json');await writeFile(f,JSON.stringify(secrets),{mode:0o600});run('secret','bulk',f,'--config',cfg(role));
 }
}finally{await rm(tmp,{recursive:true,force:true});}
console.log('Isolated Worker deployment commands completed. Verify the live endpoints and configure models in the owner panel.');
