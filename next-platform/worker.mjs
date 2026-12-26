const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
const json=(obj,status=200)=>new Response(JSON.stringify(obj),{status,headers});
const fail=(msg,status=400)=>{throw Object.assign(new Error(msg),{status})};
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const id=(s)=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(s);
const requireId=(s)=>{if(!id(s))fail('Invalid identifier');return s};
const str=(s,name)=>{if(typeof s!=='string'||!s.trim())fail(name+' is required');return s.trim()};
const all=async(db,q,...p)=>(await db.prepare(q).bind(...p).all()).results;
const first=async(db,q,...p)=>db.prepare(q).bind(...p).first();
const run=async(db,q,...p)=>db.prepare(q).bind(...p).run();
const requestJson=async r=>{try{return await r.json()}catch{fail('Invalid JSON')}};
function secureEqual(a,b){if(!a||!b||a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}
async function authorize(req,env,admin=false){
 const token=req.headers.get('X-AFX-Token')||'';
 if(env.ADMIN_TOKEN&&secureEqual(await hash(token),await hash(env.ADMIN_TOKEN)))return {role:'owner'};
 if(admin||!token)fail('Authentication required',401);
 const user=await first(env.DB,'SELECT id,name FROM users WHERE token_hash=? AND enabled=1',await hash(token));if(!user)fail('Authentication required',401);return user;
}
function getModel(raw){
 if(!raw||!id(raw.id)||!['workers-ai','compatible'].includes(raw.provider)||typeof raw.model!=='string'||!raw.model.trim())fail('Invalid model configuration');
 if(raw.provider==='compatible'&&!id(raw.endpoint))fail('Endpoint alias required');
 const max=raw.maxTokens;if(max!==undefined&&max!==null&&(!Number.isSafeInteger(max)||max<1))fail('maxTokens must be a positive integer or omitted');
 return {id:raw.id,label:str(raw.label||raw.id,'Label'),provider:raw.provider,model:raw.model,endpoint:raw.provider==='compatible'?raw.endpoint:null,enabled:raw.enabled!==false,maxTokens:max??null};
}
async function chat(request,env){
 const body=await requestJson(request), row=await first(env.DB,'SELECT config FROM models WHERE id=?',requireId(body.model));if(!row)fail('Model not found',404);
 const model=JSON.parse(row.config);if(!model.enabled)fail('Model disabled',403);
 if(!Array.isArray(body.messages)||!body.messages.length||!body.messages.every(m=>m&&['user','assistant'].includes(m.role)&&typeof m.content==='string'))fail('Invalid conversation');
 const instruction=await first(env.DB,"SELECT value FROM settings WHERE id='instructions'");
 const messages=[...(instruction?.value?[{role:'system',content:instruction.value}]:[]),...body.messages.map(({role,content})=>({role,content}))];
 const payload={messages,...(model.maxTokens?{max_tokens:model.maxTokens}:{})};
 let result;
 if(model.provider==='workers-ai'){if(!env.WORKERS_AI)fail('Workers AI binding not configured',503);result=await env.WORKERS_AI.run(model.model,payload);}
 else{
  let endpoints;try{endpoints=JSON.parse(env.COMPATIBLE_ENDPOINTS||'{}')}catch{fail('Compatible endpoint configuration is invalid',503)}
  const p=endpoints[model.endpoint];if(!p?.url)fail('Endpoint alias is not configured',503);
  let target;try{target=new URL(p.url)}catch{fail('Endpoint URL is invalid',503)}if(target.protocol!=='https:'||target.username||target.password)fail('Use an HTTPS provider endpoint',503);
  const res=await fetch(target,{method:'POST',headers:{'content-type':'application/json',...(p.key?{authorization:'Bearer '+p.key}:{})},body:JSON.stringify({...payload,model:model.model}),signal:request.signal,redirect:'error'});
  if(!res.ok)fail('AI provider returned HTTP '+res.status,502);result=await res.json();
 }
 const answer=result?.response??result?.choices?.[0]?.message?.content;if(typeof answer!=='string'||!answer.trim())fail('AI provider returned no text',502);
 return json({ok:true,answer,model:model.id,usage:result.usage??null});
}
const publicModules=async env=>all(env.DB,'SELECT m.id,m.label,m.slot,m.description,r.id AS release,r.version,r.filename,r.bytes FROM modules m JOIN releases r ON r.id=m.active_release AND r.module_id=m.id ORDER BY m.slot,m.label');
async function route(req,env){
 const u=new URL(req.url), p=u.pathname, method=req.method, admin=env.ROLE==='admin';
 if(req.headers.has('Origin')&&req.headers.get('Origin')!==u.origin)fail('Origin mismatch',403);
 if(p==='/api/health')return json({ok:true,service:admin?'aethexflow-next-admin':'aethexflow-next-frontend'});
 if(!p.startsWith('/api/'))return env.ASSETS.fetch(req);
 if(p==='/api/modules'&&method==='GET')return json({ok:true,modules:await publicModules(env)});
 if(p.startsWith('/api/download/')&&method==='GET'){
  const key=requireId(p.split('/').pop()),r=await first(env.DB,'SELECT r.* FROM releases r JOIN modules m ON r.id=m.active_release AND m.id=r.module_id WHERE m.id=?',key);if(!r)fail('No active release',404);const o=await env.ASSETS_BUCKET.get(r.object_key);if(!o)fail('Release object missing',503);
  return new Response(o.body,{headers:{'content-type':'application/octet-stream','content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(r.filename),'cache-control':'no-store','x-content-type-options':'nosniff'}});
 }
 if(p.startsWith('/api/admin/')){
  if(!admin)fail('Not found',404);await authorize(req,env,true);
  if(p==='/api/admin/state'&&method==='GET')return json({ok:true,models:(await all(env.DB,'SELECT config FROM models ORDER BY id')).map(x=>JSON.parse(x.config)),modules:await all(env.DB,'SELECT * FROM modules ORDER BY id'),releases:await all(env.DB,'SELECT id,module_id,version,filename,bytes,created_at FROM releases ORDER BY created_at DESC'),users:await all(env.DB,'SELECT id,name,enabled FROM users ORDER BY name'),instructions:(await first(env.DB,"SELECT value FROM settings WHERE id='instructions'"))?.value||''});
  if(p==='/api/admin/model'&&method==='POST'){const m=getModel(await requestJson(req));await run(env.DB,'INSERT INTO models(id,config) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET config=excluded.config',m.id,JSON.stringify(m));return json({ok:true});}
  if(p==='/api/admin/instructions'&&method==='POST'){const b=await requestJson(req);if(typeof b.value!=='string')fail('Expected instructions');await run(env.DB,"INSERT INTO settings(id,value) VALUES('instructions',?) ON CONFLICT(id) DO UPDATE SET value=excluded.value",b.value);return json({ok:true});}
  if(p==='/api/admin/user'&&method==='POST'){const b=await requestJson(req);if(b.id){await run(env.DB,'UPDATE users SET enabled=? WHERE id=?',b.enabled?1:0,requireId(b.id));return json({ok:true});}const uid=crypto.randomUUID(),token=crypto.randomUUID()+'.'+crypto.randomUUID();await run(env.DB,'INSERT INTO users(id,name,token_hash) VALUES(?,?,?)',uid,str(b.name,'Name'),await hash(token));return json({ok:true,id:uid,token});}
  if(p==='/api/admin/module'&&method==='POST'){const b=await requestJson(req);await run(env.DB,'INSERT INTO modules(id,label,slot,description) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET label=excluded.label,slot=excluded.slot,description=excluded.description',requireId(b.id),str(b.label,'Label'),str(b.slot,'Section'),typeof b.description==='string'?b.description:'');return json({ok:true});}
  if(p==='/api/admin/upload'&&method==='PUT'){
   const mid=requireId(u.searchParams.get('module')),version=str(u.searchParams.get('version'),'Version'),filename=str(u.searchParams.get('filename'),'Filename');if(/[\r\n/\\]/.test(filename))fail('Invalid file name');if(!req.body)fail('No upload body');
   if(!await first(env.DB,'SELECT id FROM modules WHERE id=?',mid))fail('Create module first',404);
   if(await first(env.DB,'SELECT id FROM releases WHERE module_id=? AND version=?',mid,version))fail('Version already exists',409);
   const rid=crypto.randomUUID(),key='releases/'+mid+'/'+rid;let obj;try{obj=await env.ASSETS_BUCKET.put(key,req.body);if(!obj)fail('Upload failed',502);await run(env.DB,'INSERT INTO releases(id,module_id,version,filename,object_key,bytes,etag) VALUES(?,?,?,?,?,?,?)',rid,mid,version,filename,key,obj.size,obj.etag);}catch(e){await env.ASSETS_BUCKET.delete(key).catch(()=>{});throw e;}return json({ok:true,release:rid});
  }
  if(p==='/api/admin/activate'&&method==='POST'){const b=await requestJson(req),mid=requireId(b.module);if(b.release!==null&&!await first(env.DB,'SELECT id FROM releases WHERE module_id=? AND id=?',mid,requireId(b.release)))fail('Unknown release',404);await run(env.DB,'UPDATE modules SET active_release=? WHERE id=?',b.release,mid);return json({ok:true});}
  fail('Unknown admin operation',404);
 }
 await authorize(req,env,admin);
 if(p==='/api/models'&&method==='GET')return json({ok:true,models:(await all(env.DB,'SELECT config FROM models')).map(x=>JSON.parse(x.config)).filter(m=>m.enabled).map(({id,label,provider,model})=>({id,label,provider,model}))});
 if(p==='/api/chat'&&method==='POST')return chat(req,env);
 fail('Not found',404);
}
export default {async fetch(req,env){try{return await route(req,env)}catch(e){return json({ok:false,error:e.status?e.message:'Operation failed'},e.status||500)}}};
