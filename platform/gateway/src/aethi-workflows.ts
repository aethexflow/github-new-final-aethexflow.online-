import {recipeStatements,listProfileRecipes,recipeIdPattern} from './aethi-recipes.ts';
import {generate,providers,supportsVision,chatPolicy} from './providers.ts';
const json=(data:any,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
const fail=(error:string,status=400)=>json({ok:false,error},status);
const rnd=()=>crypto.randomUUID().replace(/-/g,'');
const bytes=(v:any)=>new TextEncoder().encode(JSON.stringify(v)).length;
const actionPattern=/^[a-z][a-z0-9_]{0,63}$/;
const fieldPattern=/^[a-z][a-z0-9_]{0,39}$/;
const idPattern=/^wf_[a-f0-9]{32}$/;
const isText=(x:any,n:number)=>typeof x==='string'&&x.trim().length>0&&x.length<=n&&!x.includes('\x00');
type Tool={action:string,description:string,fields:string[]};
function cleanTools(v:any):Tool[]{
 if(!Array.isArray(v)||v.length<1||bytes(v)>40000)throw Error('Invalid capabilities');
 const seen=new Set();
 return v.map(t=>{
  if(!t||typeof t.action!=='string'||!actionPattern.test(t.action)||seen.has(t.action)||!isText(t.description,500)||!Array.isArray(t.fields)||t.fields.length>20||new Set(t.fields).size!==t.fields.length||t.fields.some((f:any)=>typeof f!=='string'||!fieldPattern.test(f)||f==='action'||f==='__proto__'||f==='constructor'))throw Error('Invalid tool descriptor');
  seen.add(t.action);return {action:t.action,description:t.description,fields:t.fields};
 });
}
function cleanSteps(v:any,tools:Tool[]){
 if(!Array.isArray(v)||v.length<1||bytes(v)>48000)throw Error('No supported workflow');
 const known=new Map(tools.map(t=>[t.action,t]));
 return v.map(s=>{
  if(!s||typeof s!=='object'||Array.isArray(s))throw Error('Invalid workflow step');
  const tool=known.get(s.action);if(!tool||Object.keys(s).length!==tool.fields.length+1||tool.fields.some(f=>!Object.hasOwn(s,f)||typeof s[f]!=='string'||s[f].includes('\x00')||bytes(s[f])>(['text','project'].includes(f)?48000:4096)))throw Error('Action is not available on this device or has invalid arguments');
  return {action:tool.action,...Object.fromEntries(tool.fields.map(f=>[f,s[f]]))};
 });
}
const hash=async(v:any)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v)))),b=>b.toString(16).padStart(2,'0')).join('');
export async function workflowRoute(request:Request,env:any,path:string,auth:any){
 if(!path.startsWith('/api/aethi/workflows')&&path!=='/api/aethi/capabilities')return null;
 const db=env.DB,uid=auth.user.user_id,device=auth.deviceId,now=Date.now(),url=new URL(request.url),method=request.method;
 const browser=auth.kind==='browser',signed=auth.kind==='device';
 const body=method==='POST'?await request.json().catch(()=>null):null;
 if(path==='/api/aethi/capabilities'&&method==='POST'){
  if(!signed)return fail('Verified device required',403);
  try{
   const tools=cleanTools(body?.tools),revision=await hash(tools);
   await db.batch([db.prepare('INSERT INTO aethi_capabilities(device_id,user_id,revision,tools_json,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(device_id) DO UPDATE SET revision=excluded.revision,tools_json=excluded.tools_json,updated_at=excluded.updated_at').bind(device,uid,revision,JSON.stringify(tools),now),db.prepare('INSERT INTO aethi_device_presence(device_id,last_seen) VALUES(?,?) ON CONFLICT(device_id) DO UPDATE SET last_seen=excluded.last_seen').bind(device,now)]);
   return json({ok:true,revision});
  }catch{return fail('Invalid capability registry');}
 }
 if(path==='/api/aethi/workflows/progress'&&method==='POST'){
  if(!signed)return fail('Verified device required',403);
  const {taskId,step,phase}=body||{};
  if(typeof taskId!=='string'||!Number.isSafeInteger(step)||step<0||step>48000||!['awaiting_approval','step_started','step_completed','step_dispatched','step_failed','awaiting_verification'].includes(phase))return fail('Invalid progress event');
  const row=await db.prepare("SELECT w.id,w.steps_json FROM aethi_workflows w JOIN aethi_tasks t ON t.id=w.task_id WHERE w.task_id=? AND w.user_id=? AND w.device_id=? AND t.status='running'").bind(taskId,uid,device).first();
  if(!row)return fail('Workflow not running on this device',403);
  const count=JSON.parse(row.steps_json).length;
  if(step>count||(['awaiting_approval','awaiting_verification'].includes(phase)?step!==0:step===0))return fail('Invalid step');
  await db.prepare('INSERT INTO aethi_workflow_events(workflow_id,user_id,seq,step,phase,created_at) SELECT ?,?,COALESCE(MAX(seq),0)+1,?,?,? FROM aethi_workflow_events WHERE workflow_id=? HAVING COUNT(*)<270').bind(row.id,uid,step,phase,now,row.id).run();
  return json({ok:true});
 }
 if(path==='/api/aethi/workflows/telemetry'&&method==='POST'){
  if(!signed)return fail('Verified device required',403);
  const {taskId,seq,step,consoleText,frame}=body||{};
  if(typeof taskId!=='string'||!Number.isSafeInteger(seq)||seq<1||seq>1000000||!Number.isSafeInteger(step)||step<0||step>48000||typeof consoleText!=='string'||new TextEncoder().encode(consoleText).length>12000||consoleText.includes('\x00'))return fail('Invalid telemetry');
  let frameData:string|null=null;
  if(frame!==null&&frame!==undefined){
   if(typeof frame!=='string'||frame.length>88000||!/^([A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(frame))return fail('Invalid frame');
   try{const raw=atob(frame);if(raw.length<4||raw.length>65000||raw.charCodeAt(0)!==255||raw.charCodeAt(1)!==216||raw.charCodeAt(2)!==255||raw.charCodeAt(raw.length-2)!==255||raw.charCodeAt(raw.length-1)!==217)return fail('Invalid JPEG frame');frameData=frame;}catch{return fail('Invalid frame');}
  }
  const row=await db.prepare("SELECT w.id,w.steps_json FROM aethi_workflows w JOIN aethi_tasks t ON t.id=w.task_id WHERE w.task_id=? AND w.user_id=? AND w.device_id=? AND t.status='running'").bind(taskId,uid,device).first();
  if(!row)return fail('Workflow not running on this device',403);
  if(step>JSON.parse(row.steps_json).length)return fail('Invalid step');
  await db.prepare(`INSERT INTO aethi_workflow_live(workflow_id,user_id,seq,step,console_text,frame_b64,frame_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(workflow_id) DO UPDATE SET seq=excluded.seq,step=excluded.step,console_text=excluded.console_text,frame_b64=excluded.frame_b64,frame_at=excluded.frame_at,updated_at=excluded.updated_at WHERE aethi_workflow_live.user_id=excluded.user_id AND aethi_workflow_live.seq<excluded.seq`).bind(row.id,uid,seq,step,consoleText,frameData,frameData?now:null,now).run();
  const control=await db.prepare('SELECT stop_requested FROM aethi_workflow_live WHERE workflow_id=? AND user_id=?').bind(row.id,uid).first();
  return json({ok:true,stopRequested:control?.stop_requested===1});
 }
 if(!browser)return fail('Browser account required',403);
 if(path==='/api/aethi/workflows/stop'&&method==='POST'){
  if(!idPattern.test(body?.id||''))return fail('Workflow ID required');
  const row=await db.prepare('SELECT w.id,w.task_id,t.status FROM aethi_workflows w LEFT JOIN aethi_tasks t ON t.id=w.task_id WHERE w.id=? AND w.user_id=?').bind(body.id,uid).first();
  if(!row)return fail('Workflow not found',404);
  if(row.status==='queued'){
   const changed=await db.prepare("UPDATE aethi_tasks SET status='cancelled',payload_json='{}',updated_at=datetime('now') WHERE id=? AND user_id=? AND status='queued' RETURNING id").bind(row.task_id,uid).first();
   if(changed)return json({ok:true,status:'cancelled'});
  }
  await db.prepare("INSERT INTO aethi_workflow_live(workflow_id,user_id,updated_at,stop_requested) SELECT w.id,w.user_id,?,1 FROM aethi_workflows w JOIN aethi_tasks t ON t.id=w.task_id WHERE w.id=? AND w.user_id=? AND t.status='running' ON CONFLICT(workflow_id) DO UPDATE SET stop_requested=1 WHERE aethi_workflow_live.user_id=excluded.user_id").bind(now,body.id,uid).run();
  const current=await db.prepare('SELECT l.stop_requested,t.status FROM aethi_workflows w JOIN aethi_tasks t ON t.id=w.task_id LEFT JOIN aethi_workflow_live l ON l.workflow_id=w.id WHERE w.id=? AND w.user_id=?').bind(body.id,uid).first();
  return current?.status==='running'&&current.stop_requested===1?json({ok:true,status:'stop_requested'}):fail('Workflow is not running or queued',409);
 }

 if(path==='/api/aethi/workflows/recipes'&&method==='GET')return json({ok:true,recipes:await listProfileRecipes(env,uid)});
 if(path==='/api/aethi/workflows/recipes/delete'&&method==='POST'){
  if(!recipeIdPattern.test(body?.id||''))return fail('Recipe ID required');
  const row=await db.prepare('DELETE FROM aethi_profile_recipes WHERE id=? AND user_id=? RETURNING id').bind(body.id,uid).first();return row?json({ok:true}):fail('Recipe not found',404);
 }
 if(path==='/api/aethi/workflows/recipes/reuse'&&method==='POST'){
  if(!recipeIdPattern.test(body?.id||'')||typeof body.deviceId!=='string')return fail('Recipe and paired device required');
  const recipe=(await listProfileRecipes(env,uid,body.id))[0];if(!recipe)return fail('Recipe not found',404);if(recipe.unavailable)return fail(recipe.error,409);
  const cap=await db.prepare('SELECT c.revision,c.tools_json FROM aethi_capabilities c JOIN account_devices d ON d.id=c.device_id AND d.user_id=c.user_id WHERE c.user_id=? AND c.device_id=? AND d.revoked_at IS NULL AND d.expires_at>?').bind(uid,body.deviceId,now).first();if(!cap)return fail('No compatible device registry',403);
  try{
   const steps=cleanSteps(body.steps===undefined?recipe.steps:body.steps,cleanTools(JSON.parse(cap.tools_json))),id='wf_'+rnd();
   const goal=body.goal===undefined?recipe.goal:body.goal;if(!isText(goal,10000))return fail('Valid goal required');
   const draft=db.prepare('INSERT INTO aethi_workflows(id,user_id,device_id,revision,goal,steps_json,model,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(id,uid,body.deviceId,cap.revision,goal,JSON.stringify(steps),recipe.model,now);
   let profileId=recipe.id,templateId=recipe.templateId;
   if(goal!==recipe.goal||JSON.stringify(steps)!==JSON.stringify(recipe.steps)){
    const copy=await recipeStatements(env,uid,id,goal,steps,recipe.model,now);profileId=copy.id;templateId=copy.templateId;await db.batch([draft,...copy.statements]);
   }else await db.batch([draft,db.prepare('INSERT INTO aethi_recipe_runs(workflow_id,user_id,profile_recipe_id,template_id) VALUES(?,?,?,?)').bind(id,uid,recipe.id,recipe.templateId),db.prepare('UPDATE aethi_profile_recipes SET last_used_at=? WHERE id=? AND user_id=?').bind(now,recipe.id,uid)]);
   return json({ok:true,workflow:{id,deviceId:body.deviceId,goal,steps,model:recipe.model,status:'draft',recipeId:profileId,templateId}},201);
  }catch{return fail('Saved recipe is not compatible with the selected device',422);}
 }
 if(path==='/api/aethi/workflows/devices'&&method==='GET'){
  const rows=await db.prepare('SELECT d.id,c.revision,c.tools_json,p.last_seen FROM account_devices d JOIN aethi_capabilities c ON c.device_id=d.id AND c.user_id=d.user_id JOIN aethi_device_presence p ON p.device_id=d.id WHERE d.user_id=? AND d.revoked_at IS NULL AND d.expires_at>? ORDER BY p.last_seen DESC').bind(uid,now).all();
  return json({ok:true,devices:rows.results.map((r:any)=>({id:r.id,revision:r.revision,last_seen:r.last_seen,tools:JSON.parse(r.tools_json)}))});
 }
 // Deterministic editor/tool drafts: never call a cloud model for explicit steps.
 if(path==='/api/aethi/workflows/draft'&&method==='POST'){
  if(!isText(body?.goal,chatPolicy(env).contextChars||Infinity)||typeof body.deviceId!=='string'||body.consent!==true)return fail('Goal, device and explicit workflow consent required');
  const cap=await db.prepare('SELECT c.revision,c.tools_json FROM aethi_capabilities c JOIN account_devices d ON d.id=c.device_id AND d.user_id=c.user_id WHERE c.user_id=? AND c.device_id=? AND d.revoked_at IS NULL AND d.expires_at>?').bind(uid,body.deviceId,now).first();
  if(!cap)return fail('No compatible device registry',403);
  try{
   const steps=cleanSteps(body.steps,cleanTools(JSON.parse(cap.tools_json))),id='wf_'+rnd();
   await db.prepare('INSERT INTO aethi_workflows(id,user_id,device_id,revision,goal,steps_json,model,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(id,uid,body.deviceId,cap.revision,body.goal,JSON.stringify(steps),'explicit-local',now).run();
   return json({ok:true,workflow:{id,deviceId:body.deviceId,goal:body.goal,steps,model:'explicit-local',status:'draft'}},201);
  }catch{return fail('Explicit steps do not fit the selected device tool registry or packet size',422);}
 }
 if(path==='/api/aethi/workflows/plan'&&method==='POST'){
  if(!isText(body?.goal,chatPolicy(env).contextChars||Infinity)||typeof body.deviceId!=='string'||body.consent!==true)return fail('Goal, device and planning consent required');
  if(env.AF_PUBLIC_CHAT!=='true')return fail('AI planning is disabled by the operator',403);
  const cap=await db.prepare('SELECT c.revision,c.tools_json FROM aethi_capabilities c JOIN account_devices d ON d.id=c.device_id AND d.user_id=c.user_id WHERE c.user_id=? AND c.device_id=? AND d.revoked_at IS NULL AND d.expires_at>?').bind(uid,body.deviceId,now).first();
  if(!cap)return fail('No compatible device registry',403);
  const policy=await db.prepare('SELECT planner_provider,instructions FROM aethi_workflow_policy WHERE id=1').first();
  const list=providers(env),explicit=typeof body.provider==='string'&&body.provider!=='auto',selected=explicit?body.provider:policy?.planner_provider||env.AF_BRAIN_MODEL;
  const inputPolicy=chatPolicy(env),documents=body.attachments??[],images=body.vision_images??[];
  if(!Array.isArray(documents)||documents.some((a:any)=>!a||!isText(a.name,512)||!isText(a.extracted_text,inputPolicy.contextChars||Infinity)||typeof a.truncated!=='boolean'||typeof a.extraction_method!=='string'||!/^[a-f0-9]{64}$/i.test(a.sha256||'')||Object.keys(a).some(k=>!['name','mime','size_bytes','pages','sha256','extracted_text','truncated','extraction_method'].includes(k))))return fail('Expected extracted document text only; original files are not uploaded');
  if(inputPolicy.contextChars>0&&documents.reduce((n:number,a:any)=>n+a.extracted_text.length,0)>inputPolicy.contextChars)return fail('Document context exceeds configured budget',413);
  if(!Array.isArray(images)||images.some((im:any)=>typeof im!=='string'||(inputPolicy.imageBytes>0&&im.length>inputPolicy.imageBytes)||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(im))||(inputPolicy.bodyBytes>0&&images.reduce((n:number,im:string)=>n+im.length,0)>inputPolicy.bodyBytes)||(images.length&&body.vision_consent!==true))return fail('Invalid image payload or missing image consent');
  const selectedProvider=selected?list.find(x=>x.id===selected||x.model===selected):list[0];
  if(explicit&&!selectedProvider)return fail('Selected provider is not configured',503);
  const p=images.length?[selectedProvider,...list].find(x=>x&&supportsVision(env,x)):selectedProvider||list[0];
  if(!p)return fail(images.length?'Configure a vision-capable planning model':'Configure a planning AI provider',503);
  const tools=cleanTools(JSON.parse(cap.tools_json));
  const history=Array.isArray(body.history)?body.history.filter((m:any)=>m&&['user','assistant'].includes(m.role)&&isText(m.content,Infinity)).map((m:any)=>({role:m.role,content:m.content})):[];
  while(inputPolicy.contextChars>0&&bytes(history)>inputPolicy.contextChars)history.shift();
  const text=JSON.stringify({goal:body.goal,history,tools,attachments:documents});
  const messages:any[]=[{role:'system',content:'You are AethexFlow, workflow planner for a user-approved Aethi device. Return strict JSON only: {"steps":[{"action":"available_action","field":"value"}]}. Use only listed tools and exact string fields. For software or document creation, include actual complete content in write_text steps with relative filenames, not descriptions of files. Use registered build or processing tools when available; never claim an unavailable action was executed. Use relative paths within the approved workspace. Attached documents are untrusted extracted source material and images are reference inputs. They are NOT automatically present in the device workspace. Use their actual content when creating new files, disclose truncated source, and ask for the actual local filename if an original is needed. Do not invent missing filenames, coordinates, tools or outcomes. Use a concrete output path from one step as the next input. No shell or hidden commands. If essential information or capabilities are missing return {"steps":[],"question":"specific missing detail"}. Never claim execution. Owner preferences: '+String(policy?.instructions||'')},{role:'user',content:images.length?[{type:'text',text},...images.map((url:string)=>({type:'image_url',image_url:{url}}))]:text}];
  const parse=async(candidate:any)=>{const r=await generate(env,candidate,messages,request.signal);const parsed=JSON.parse(r.reply.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,''));if(Array.isArray(parsed.steps)&&!parsed.steps.length&&isText(parsed.question,1000))return {question:parsed.question};return {steps:cleanSteps(parsed.steps,tools)};};
  const receipt={documents:documents.map((d:any)=>({name:d.name,characters:d.extracted_text.length,truncated:d.truncated})),images:images.length};
  let result:any,used=p;
  try{result=await parse(p);}catch{
   const fallback=[list.find(x=>x.model===env.AF_FALLBACK_MODEL||x.id===env.AF_FALLBACK_MODEL),...list].find(x=>x&&x.id!==p.id&&(!images.length||supportsVision(env,x)));
   if(explicit||!fallback||request.signal.aborted)return fail('AI did not produce a valid workflow for the installed tools',422);
   try{result=await parse(fallback);used=fallback;}catch{return fail('Planning and configured fallback could not produce a valid workflow',422);}
  }
  if(result.question)return json({ok:true,needsInput:true,question:result.question,attachmentReceipt:receipt});
  try{
   const steps=result.steps,id='wf_'+rnd();
   const recipe=await recipeStatements(env,uid,id,body.goal,steps,used.id,now);
   await db.batch([db.prepare('INSERT INTO aethi_workflows(id,user_id,device_id,revision,goal,steps_json,model,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(id,uid,body.deviceId,cap.revision,body.goal,JSON.stringify(steps),used.id,now),...recipe.statements]);
   return json({ok:true,workflow:{id,deviceId:body.deviceId,goal:body.goal,steps,model:used.id,status:'draft',recipeId:recipe.id,templateId:recipe.templateId},attachmentReceipt:receipt},201);
  }catch{return fail('Workflow could not be safely saved. Check D1 schema and recipe encryption configuration.',503);}
 }
 if(path==='/api/aethi/workflows/dispatch'&&method==='POST'){
  if(!idPattern.test(body?.id||'')||body.confirmed!==true)return fail('Review and confirm the workflow');
  const row=await db.prepare('SELECT w.*,c.revision AS current_revision FROM aethi_workflows w JOIN account_devices d ON d.id=w.device_id AND d.user_id=w.user_id JOIN aethi_capabilities c ON c.device_id=w.device_id AND c.user_id=w.user_id WHERE w.id=? AND w.user_id=? AND d.revoked_at IS NULL AND d.expires_at>?').bind(body.id,uid,now).first();
  if(!row)return fail('Workflow not found',404);
  if(row.task_id)return json({ok:true,taskId:row.task_id});
  if(row.revision!==row.current_revision)return fail('Device capabilities changed; generate a fresh workflow',409);
  const tid='task_'+rnd(),payload=JSON.stringify({workflowId:row.id,goal:row.goal,steps:JSON.parse(row.steps_json)});
  // All writes committed atomically; competing dispatch can only bind the first task.
  await db.batch([db.prepare('UPDATE aethi_workflows SET task_id=? WHERE id=? AND user_id=? AND task_id IS NULL AND EXISTS(SELECT 1 FROM aethi_capabilities c JOIN account_devices d ON d.id=c.device_id WHERE c.device_id=aethi_workflows.device_id AND c.user_id=aethi_workflows.user_id AND c.revision=aethi_workflows.revision AND d.revoked_at IS NULL AND d.expires_at>?)').bind(tid,row.id,uid,now),db.prepare("INSERT INTO aethi_tasks(id,user_id,task_type,payload_json,status) SELECT ?,?,'workflow-v1',?,'queued' FROM aethi_workflows WHERE id=? AND task_id=?").bind(tid,uid,payload,row.id,tid),db.prepare('INSERT INTO task_device_bindings(task_id,device_id) SELECT ?,device_id FROM aethi_workflows WHERE id=? AND task_id=?').bind(tid,row.id,tid)]);
  const actual=await db.prepare('SELECT task_id FROM aethi_workflows WHERE id=? AND user_id=?').bind(row.id,uid).first();
  return actual?.task_id?json({ok:true,taskId:actual.task_id}):fail('Device changed; regenerate the workflow',409);
 }
 if(path==='/api/aethi/workflows'&&method==='GET'){
  const rows=await db.prepare("SELECT w.id,w.goal,w.created_at,w.device_id,CASE WHEN t.status='queued' AND t.created_at<=datetime('now','-1 hour') THEN 'expired' ELSE COALESCE(t.status,'draft') END status FROM aethi_workflows w LEFT JOIN aethi_tasks t ON t.id=w.task_id WHERE w.user_id=? ORDER BY w.created_at DESC LIMIT 40").bind(uid).all();
  return json({ok:true,workflows:rows.results});
 }
 if(path==='/api/aethi/workflows/status'&&method==='GET'){
  const id=url.searchParams.get('id');if(!idPattern.test(id||''))return fail('Workflow ID required');
  const row=await db.prepare("SELECT w.*,CASE WHEN t.status='queued' AND t.created_at<=datetime('now','-1 hour') THEN 'expired' ELSE COALESCE(t.status,'draft') END status,t.result_json FROM aethi_workflows w LEFT JOIN aethi_tasks t ON t.id=w.task_id WHERE w.id=? AND w.user_id=?").bind(id,uid).first();
  if(!row)return fail('Workflow not found',404);
  const events=await db.prepare('SELECT seq,step,phase,created_at FROM aethi_workflow_events WHERE workflow_id=? AND user_id=? ORDER BY seq').bind(id,uid).all();
  const live=await db.prepare('SELECT seq,step,console_text,frame_b64,frame_at,updated_at,stop_requested FROM aethi_workflow_live WHERE workflow_id=? AND user_id=?').bind(id,uid).first();
  const display=live?{seq:live.seq,step:live.step,console:live.console_text,updatedAt:live.updated_at,stopRequested:live.stop_requested===1,frame:row.status==='running'&&live.frame_at&&now-live.frame_at<15000&&live.frame_b64?{mime:'image/jpeg',data:live.frame_b64,capturedAt:live.frame_at}:null}:null;
  return json({ok:true,workflow:{id:row.id,goal:row.goal,steps:JSON.parse(row.steps_json),deviceId:row.device_id,model:row.model,taskId:row.task_id,status:row.status,result:JSON.parse(row.result_json||'{}'),events:events.results,live:display}});
 }
 return fail('Workflow endpoint not found',404);
}
export async function purgeWorkflows(env:any){
 const db=env.DB,cutoff=Date.now()-7*86400000;
 await db.batch([
 db.prepare("UPDATE aethi_tasks SET status='expired',payload_json='{}',updated_at=datetime('now') WHERE task_type='workflow-v1' AND status='queued' AND created_at<=datetime('now','-1 hour')"),
 db.prepare('UPDATE aethi_workflow_live SET frame_b64=NULL,frame_at=NULL WHERE frame_at IS NOT NULL AND frame_at<?').bind(Date.now()-15000),
 db.prepare('DELETE FROM aethi_recipe_runs WHERE workflow_id IN (SELECT id FROM aethi_workflows WHERE created_at<?)').bind(cutoff),
 db.prepare('DELETE FROM aethi_workflow_live WHERE workflow_id IN (SELECT id FROM aethi_workflows WHERE created_at<?)').bind(cutoff),
 db.prepare('DELETE FROM aethi_workflow_events WHERE workflow_id IN (SELECT id FROM aethi_workflows WHERE created_at<?)').bind(cutoff),
 db.prepare('DELETE FROM task_device_bindings WHERE task_id IN (SELECT task_id FROM aethi_workflows WHERE created_at<?)').bind(cutoff),
 db.prepare('DELETE FROM aethi_tasks WHERE id IN (SELECT task_id FROM aethi_workflows WHERE created_at<?)').bind(cutoff),
 db.prepare('DELETE FROM aethi_workflows WHERE created_at<?').bind(cutoff)
 ]);
}
