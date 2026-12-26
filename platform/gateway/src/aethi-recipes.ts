// Central registry holds the exact original generated recipe, sealed to its author.
// Public-safe metadata is a parameterized shape; private profile is independently sealed.
const enc=new TextEncoder(),dec=new TextDecoder();
const b64=(arr:Uint8Array)=>{let s='';for(let n=0;n<arr.length;n+=8192)s+=String.fromCharCode(...arr.subarray(n,n+8192));return btoa(s);};
const un64=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
export const recipeIdPattern=/^pr_[a-f0-9]{32}$/;
async function recipeKey(env:any,uid:string){
 const s=env.AF_CHAT_HISTORY_SECRET||env.AF_RATE_SECRET;
 if(typeof s!=='string'||s.length<32)throw Error('Recipe encryption not configured');
 const k=await crypto.subtle.importKey('raw',enc.encode(s),'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode('aethexflow-profile-recipes-v1'),info:enc.encode(uid)},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
function aad(uid:string,id:string,template:string){return enc.encode(JSON.stringify([uid,id,template]));}
async function seal(env:any,uid:string,id:string,template:string,payload:any){const iv=crypto.getRandomValues(new Uint8Array(12));const key=await recipeKey(env,uid);const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(uid,id,template)},key,enc.encode(JSON.stringify(payload)));return {iv:b64(iv),cipher:b64(new Uint8Array(cipher))};}
async function unseal(env:any,uid:string,row:any){const key=await recipeKey(env,uid);return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(row.payload_iv),additionalData:aad(uid,row.id,row.template_id)},key,un64(row.payload_cipher))));}
export async function recipeStatements(env:any,uid:string,wid:string,goal:string,steps:any[],model:string,now:number){
 const id='pr_'+crypto.randomUUID().replace(/-/g,'');
 const template={schema:1,steps:steps.map(s=>({action:s.action,parameters:Object.keys(s).filter(k=>k!=='action').sort()}))};
 const wire=JSON.stringify(template),tid='rt_'+crypto.randomUUID().replace(/-/g,'');
 const {iv,cipher}=await seal(env,uid,id,tid,{goal,steps});const original=await seal(env,uid,tid,tid,{goal,steps});const db=env.DB;
 return {id,templateId:tid,statements:[db.prepare('INSERT INTO aethi_recipe_templates(id,template_json,created_at,source_user_id,source_iv,source_cipher) VALUES(?,?,?,?,?,?)').bind(tid,wire,now,uid,original.iv,original.cipher),db.prepare('INSERT INTO aethi_profile_recipes(id,user_id,template_id,model,payload_iv,payload_cipher,created_at,last_used_at) VALUES(?,?,?,?,?,?,?,?)').bind(id,uid,tid,model,iv,cipher,now,now),db.prepare('INSERT INTO aethi_recipe_runs(workflow_id,user_id,profile_recipe_id,template_id) VALUES(?,?,?,?)').bind(wid,uid,id,tid)]};
}
export async function listProfileRecipes(env:any,uid:string,recipeId?:string){
 const db=env.DB;const stmt=recipeId?db.prepare('SELECT * FROM aethi_profile_recipes WHERE user_id=? AND id=?').bind(uid,recipeId):db.prepare('SELECT * FROM aethi_profile_recipes WHERE user_id=? ORDER BY last_used_at DESC LIMIT 50').bind(uid);
 const rows=await stmt.all();const results=[];for(const row of rows.results){
  try{const payload=await unseal(env,uid,row);results.push({id:row.id,templateId:row.template_id,goal:payload.goal,steps:payload.steps,model:row.model,createdAt:row.created_at,lastUsedAt:row.last_used_at,lastResult:row.last_result,verifiedAt:row.verified_at});}
  catch{results.push({id:row.id,templateId:row.template_id,unavailable:true,error:'Private recipe cannot be decrypted; verify the existing encryption key.'});}
 }return results;
}
export async function recordRecipeOutcome(env:any,uid:string,taskId:string,status:string){
 const db=env.DB;const row=await db.prepare('SELECT r.workflow_id,r.profile_recipe_id,r.template_id FROM aethi_recipe_runs r JOIN aethi_workflows w ON w.id=r.workflow_id AND w.user_id=r.user_id WHERE w.task_id=? AND r.user_id=?').bind(taskId,uid).first();if(!row)return;
 const when=Date.now();
 if(status==='completed'){
  // One increment per actual workflow completion, including idempotent completion retries.
  await db.batch([db.prepare('UPDATE aethi_recipe_templates SET verified_runs=verified_runs+1 WHERE id=? AND EXISTS(SELECT 1 FROM aethi_recipe_runs WHERE workflow_id=? AND user_id=? AND verified_at IS NULL)').bind(row.template_id,row.workflow_id,uid),db.prepare('UPDATE aethi_recipe_runs SET verified_at=? WHERE workflow_id=? AND user_id=? AND verified_at IS NULL').bind(when,row.workflow_id,uid),db.prepare("UPDATE aethi_profile_recipes SET last_result='completed',verified_at=? WHERE id=? AND user_id=?").bind(when,row.profile_recipe_id,uid)]);
 }else await db.prepare("UPDATE aethi_profile_recipes SET last_result='failed' WHERE id=? AND user_id=?").bind(row.profile_recipe_id,uid).run();
}
