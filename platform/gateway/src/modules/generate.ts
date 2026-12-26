import {imageProvider,workersImage} from './workers-image.ts';
const reply=(data:any,status=200)=>Response.json(data,{status,headers:{'cache-control':'private, no-store'}});
const fail=(error:string,status=400)=>reply({ok:false,error},status);
export async function generateMedia(req:Request,env:any,user:string,send=fetch){
 const url=new URL(req.url);
 const models:any={image:env.AF_IMAGE_MODEL,video:env.AF_VIDEO_MODEL};
 const cloudImage=imageProvider(env);const available=Object.keys(models).filter(k=>env.REPLICATE_API_TOKEN&&/^[\w.-]+\/[\w.-]+$/.test(models[k]||''));
 if(cloudImage&&!available.includes('image'))available.push('image');
 if(req.method==='GET'&&!url.searchParams.has('id'))return reply({ok:true,available,referenceEditing:!!cloudImage});
 if(req.method==='POST'&&cloudImage){
  if(req.headers.get('Origin')!==url.origin||req.headers.get('X-AFX-Media-Consent')!=='yes')return fail('Consent required',403);
  let body:any;try{body=await req.clone().json();}catch{return fail('Invalid request');}
  if(body?.kind==='image'){try{return reply(await workersImage(env,cloudImage,body));}catch{return fail('Configured Workers AI image model could not generate a valid image. Check model and reference image.',502);}}
 }
 if(!env.REPLICATE_API_TOKEN)return fail('Generation is offline',503);
 const headers={'Authorization':'Bearer '+env.REPLICATE_API_TOKEN,'Content-Type':'application/json'};
 const base='https://api.replicate.com/v1/';
 try{
 await env.DB.prepare('CREATE TABLE IF NOT EXISTS af_generations(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,kind TEXT NOT NULL,created INTEGER NOT NULL)').run();
 let result:Response,kind:string;
 const id=url.searchParams.get('id');
 if(req.method==='POST'){
  if(req.headers.get('Origin')!==url.origin||req.headers.get('X-AFX-Media-Consent')!=='yes')return fail('Consent required',403);
  const body:any=await req.json().catch(()=>null);kind=body?.kind;
  if(!available.includes(kind))return fail('No provider configured for this format',503);
  if(typeof body.prompt!=='string'||!body.prompt.trim())return fail('A prompt is required');
  result=await send(base+'models/'+models[kind]+'/predictions',{method:'POST',headers,redirect:'error',body:JSON.stringify({input:{prompt:body.prompt}})});
 }else if(req.method==='GET'&&id&&/^[\w-]+$/.test(id)){
  const row=await env.DB.prepare('SELECT kind FROM af_generations WHERE id=? AND user_id=?').bind(id,user).first();
  if(!row)return fail('Job unavailable',404);
  kind=row.kind;
  result=await send(base+'predictions/'+id,{headers,redirect:'error'});
 }else return fail('Invalid request');
 if(!result.ok)return fail('Media provider returned HTTP '+result.status,result.status===429?429:502);
 const job:any=await result.json();
 if(!/^[\w-]+$/.test(job.id||'')||id&&id!==job.id)return fail('Invalid provider receipt',502);
 if(req.method==='POST')await env.DB.prepare('INSERT INTO af_generations VALUES(?,?,?,?)').bind(job.id,user,kind,Date.now()).run();
 const outputs=[job.output].flat().filter(x=>typeof x==='string'&&/^https:\/\/([a-z0-9-]+\.)*replicate\.delivery\//i.test(x));
 if(job.status==='succeeded'&&!outputs.length)return fail('No supported media URL returned',502);
 return reply({ok:true,id:job.id,kind,status:job.status,outputs});
 }catch{return fail('Generation service unavailable',503)}
}
