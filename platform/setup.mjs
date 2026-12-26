import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.dirname(fileURLToPath(import.meta.url));
const dirs={gateway:'gateway',admin:'owner-admin',automation:'blocks/block-automation',video:'blocks/block-video-plan',media:'blocks/block-media'};
const names={gateway:'aethexflow-gateway',admin:'aethexflow-owner-admin',automation:'aethexflow-block-automation',video:'aethexflow-block-video-plan',media:'aethexflow-block-media'};
const targets={'--gateway':['gateway'],'--admin':['admin'],'--automation':['automation'],'--video-plan':['video'],'--media':['media'],'--blocks':['automation','video'],'--all':['automation','video','gateway','admin']};
const args=process.argv.slice(2);
const selected=args.filter(a=>a in targets);
if(selected.length>1||args.some(a=>!['--check','--recipes'].includes(a)&&!(a in targets)))throw Error('Choose one deployment target: --gateway, --admin, --automation, --video-plan, --media, --blocks, or --all. Optional: --check, --recipes (gateway/all only).');
const check=args.includes('--check');
const recipes=args.includes('--recipes');
const components=[...targets[selected[0]||'--gateway']];
if(selected[0]==='--all'&&process.env.AF_MEDIA_ENABLED==='true')components.unshift('media');
const ciName=process.env.WRANGLER_CI_OVERRIDE_NAME;
if(ciName&&(components.length!==1||names[components[0]]!==ciName)){
  throw Error('Workers Builds is connected to '+ciName+'. Deploy only that Worker in this build; use deploy:blocks or deploy:all from an independent authenticated environment.');
}
const configDefaults=fs.readFileSync(path.join(root,'gateway','wrangler.toml'),'utf8');
const value=key=>configDefaults.match(new RegExp('^'+key+' = "([^"]+)"','m'))?.[1];
const env={...process.env,AF_KV_ID:process.env.AF_KV_ID||value('id'),AF_D1_ID:process.env.AF_D1_ID||value('database_id'),AF_D1_NAME:process.env.AF_D1_NAME||value('database_name'),AF_R2_BUCKET:process.env.AF_R2_BUCKET||value('bucket_name')};
const gateway=components.includes('gateway'),admin=components.includes('admin');
const recipeFile=path.resolve(root,'..','AethexFlow_D1_Recipes.sql');
if(recipes&&!gateway)throw Error('--recipes requires --gateway or --all');
if(recipes&&!fs.existsSync(recipeFile))throw Error('D1 recipe file is missing: '+recipeFile);
if(gateway||admin){
  const required=['AF_D1_ID','AF_KV_ID','AF_D1_NAME','AF_R2_BUCKET'];
  const missing=required.filter(k=>!env[k]);
  if(missing.length)throw Error('Missing required configuration: '+missing.join(', '));
  if(!/^[a-f0-9]{32}$/i.test(env.AF_KV_ID)||!/^[a-f0-9-]{36}$/i.test(env.AF_D1_ID)||!/^[-a-z0-9_]+$/i.test(env.AF_D1_NAME)||!/^[-a-z0-9]+$/.test(env.AF_R2_BUCKET))throw Error('Invalid Cloudflare resource identifiers');
  if(!check&&['ADMIN_API_KEY','AF_RATE_SECRET'].some(k=>env[k]&&env[k].length<32))throw Error('Explicit replacement secrets must be at least 32 characters');
}
if(env.AETHI_RELEASE_PUBLIC_KEY&&!/^[a-f0-9]{64}$/.test(env.AETHI_RELEASE_PUBLIC_KEY))throw Error('AETHI_RELEASE_PUBLIC_KEY must be the existing lowercase Ed25519 public key');
if(env.AF_CHAT_TTL_HOURS&&(!Number.isSafeInteger(Number(env.AF_CHAT_TTL_HOURS))||Number(env.AF_CHAT_TTL_HOURS)<1))throw Error('AF_CHAT_TTL_HOURS must be a positive integer');
if(env.CLOUDFLARE_ACCOUNT_ID&&!/^[a-f0-9]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID))throw Error('Invalid Cloudflare account ID');
if(gateway){const pdf=spawnSync(process.execPath,[path.join(root,'scripts','prepare-pdf.mjs')],{cwd:root,stdio:'inherit'});if(pdf.status!==0)throw Error('PDF asset preparation failed; run npm install first');}
const wrangler=path.join(root,'node_modules','wrangler','bin','wrangler.js');
if(!fs.existsSync(wrangler))throw Error('Install dependencies with npm install first');
function run(args,input){
  const r=spawnSync(process.execPath,[wrangler,...args],{cwd:root,env,stdio:[input===undefined?'inherit':'pipe','inherit','inherit'],input});
  if(r.error||r.status!==0)throw Error('Wrangler failed: '+args.slice(0,2).join(' '));
}
// Generate sitemap with an absolute script path, independent of Wrangler's working directory.
if(gateway){
  const sitemap=spawnSync(process.execPath,[path.join(root,'gateway','generate-sitemap.mjs')],{cwd:root,env,stdio:'inherit'});
  if(sitemap.error||sitemap.status!==0)throw Error('Sitemap generation failed');
}
const generated=new Map();
try{
  for(const component of components){
    const dir=dirs[component];
    let config=fs.readFileSync(path.join(root,dir,'wrangler.toml'),'utf8');
    if(config.match(/^name = "([^"]+)"$/m)?.[1]!==names[component])throw Error('Unexpected Worker name in '+dir);
    if(component==='gateway'||component==='admin'){
      config=config.replace(/^id = "[^"]+"$/m,'id = "'+env.AF_KV_ID+'"').replace(/database_id = "[^"]+"/,'database_id = "'+env.AF_D1_ID+'"').replace(/database_name = "[^"]+"/,'database_name = "'+env.AF_D1_NAME+'"').replace(/bucket_name = "[^"]+"/,'bucket_name = "'+env.AF_R2_BUCKET+'"');
    }
    const vars=component==='gateway'?['ACCESS_TEAM_DOMAIN','ACCESS_AUD','OWNER_EMAILS','TEAM_EMAILS','AETHI_RELEASE_PUBLIC_KEY','AF_BRAIN_MODEL','AF_ROUTER_MODEL','AF_FALLBACK_MODEL','AETHI_WORKERS_AI_MODELS','AF_VISION_MODELS','AF_AI_GATEWAY_ID','AF_GATEWAY_MODELS','AF_CHAT_TTL_HOURS','AF_CHAT_CONTEXT_CHARS','AF_CHAT_BODY_BYTES','AF_IMAGE_BYTES','AF_TTS_MODEL_EN','AF_TTS_MODEL_ES','AF_STT_MODEL','AF_AI_MAX_OUTPUT_TOKENS','AF_PUBLIC_CHAT','AF_WORKERS_IMAGE_MODEL','AF_IMAGE_MODEL','AF_VIDEO_MODEL','AF_VOICE_ENABLED','AF_MEDIA_ENABLED','AF_AUDIT_PRODUCT_ID','AF_AUDIT_VARIANT_ID','AF_PUBLIC_BLOCKS','AF_CHAT_PER_MINUTE','AF_API_PER_MINUTE','AF_GLOBAL_CHAT_PER_MINUTE']:component==='automation'?['ALLOWED_TARGET_ORIGINS','AF_BRAIN_MODEL']:component==='video'?['AF_BRAIN_MODEL']:[];
    for(const k of vars){
      if(env[k]===undefined||env[k]==='')continue;
      const line=k+' = '+JSON.stringify(env[k]),re=new RegExp('^'+k+' = .*$','m');
      if(re.test(config))config=config.replace(re,()=>line);
      else if(config.includes('[vars]'))config=config.replace('[vars]','[vars]\n'+line);
      else config+='\n[vars]\n'+line+'\n';
    }
    if(component==='gateway'&&env.AF_DESK_VAULT_BUCKET){
      if(!/^[a-z0-9][a-z0-9-]{1,62}$/.test(env.AF_DESK_VAULT_BUCKET)||env.AF_DESK_VAULT_BUCKET===env.AF_R2_BUCKET)throw Error('Desk vault must be a separately private R2 bucket');
      config+='\n[[r2_buckets]]\nbinding = "VAULT"\nbucket_name = "'+env.AF_DESK_VAULT_BUCKET+'"\n';
    }
    if(component==='gateway'&&env.AF_MEDIA_ENABLED==='true')config+='\n[[services]]\nbinding = "BLOCK_MEDIA"\nservice = "aethexflow-block-media"\n';
    const f=path.join(dir,'wrangler.generated.toml');
    fs.writeFileSync(path.join(root,f),config);
    generated.set(component,f);
  }
  for(const [component,f] of generated){
    console.log('Bundling '+names[component]);
    run(['deploy','--dry-run','--config',f]);
  }
  if(check)console.log('Dry-run completed; no remote changes.');
  else{
    for(const [component,f] of generated){
      console.log('Deploying '+names[component]);
      if(component==='gateway'){
        // First deploy the actual block Workers under their own names.
        // Cloudflare validates service binding targets when uploading the gateway.
        run(['d1','execute',env.AF_D1_NAME,'--remote','--file','gateway/schema.sql','--config',f,'--yes']);
        run(['d1','execute',env.AF_D1_NAME,'--remote','--file','gateway/migrations/desk.sql','--config',f,'--yes']);
        if(recipes){
          console.log('Importing the original D1 recipe catalog');
          run(['d1','execute',env.AF_D1_NAME,'--remote','--file',recipeFile,'--config',f,'--yes']);
          run(['d1','execute',env.AF_D1_NAME,'--remote','--command','SELECT COUNT(*) AS recipes FROM aethi_recipes; SELECT COUNT(*) AS sources FROM aethi_recipe_sources;','--config',f,'--yes']);
        }
        // Aethi executables are published separately by the owner; never upload source here.
      }
      run(['deploy','--config',f]);
      if((component==='gateway'||component==='admin')&&env.ADMIN_API_KEY)run(['secret','put','ADMIN_API_KEY','--config',f],env.ADMIN_API_KEY+'\n');
      if(component==='gateway')for(const k of ['AF_RATE_SECRET','YOUTUBE_API_KEY','AF_CHAT_HISTORY_SECRET','REPLICATE_API_TOKEN'])if(env[k])run(['secret','put',k,'--config',f],env[k]+'\n');
    }
    console.log('Selected Worker deployment commands succeeded. Existing routes were not intentionally changed.');
  }
}finally{
  for(const f of generated.values())fs.rmSync(path.join(root,f),{force:true});
}
