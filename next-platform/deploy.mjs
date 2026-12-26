import {writeFile,mkdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const required=['NEXT_D1_ID','NEXT_D1_NAME','NEXT_R2_BUCKET'];for(const k of required)if(!process.env[k])throw Error('Set '+k+' (new resources, not legacy)');
if(process.env.NEXT_D1_NAME==='aethexflow_admin_db'||process.env.NEXT_D1_ID==='bd4785f5-ad95-4753-96bb-d1eb2b5e2bf7'||process.env.NEXT_R2_BUCKET==='aethexflow-assets')throw Error('Legacy resources are forbidden for the new platform');
if(process.env.WRANGLER_CI_OVERRIDE_NAME)throw Error('Run outside connected Worker Builds; use a dedicated manual release');
function run(...args){const r=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js',...args],{stdio:'inherit'});if(r.status!==0)throw Error('Wrangler failed: '+args.join(' '))}
await mkdir('.generated',{recursive:true});
for(const [role,name] of [['admin','aethexflow-next-admin'],['frontend','aethexflow-next-frontend']]){
 const c={name,main:'../worker.mjs',compatibility_date:'2026-11-01',keep_vars:true,assets:{directory:'../public',binding:'ASSETS',run_worker_first:true,not_found_handling:'single-page-application'},vars:{ROLE:role},d1_databases:[{binding:'DB',database_id:process.env.NEXT_D1_ID,database_name:process.env.NEXT_D1_NAME}],r2_buckets:[{binding:'ASSETS_BUCKET',bucket_name:process.env.NEXT_R2_BUCKET}],ai:{binding:'WORKERS_AI'}};
 await writeFile('.generated/'+role+'.json',JSON.stringify(c,null,2));
}
run('d1','execute',process.env.NEXT_D1_NAME,'--remote','--file','schema.sql','--config','.generated/admin.json');
for(const role of ['admin','frontend'])run('deploy','--config','.generated/'+role+'.json');
