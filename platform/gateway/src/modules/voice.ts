import {generate,providers} from '../providers.ts';
const reply=(data:any,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});

const SPEAKERS:Record<string,string[]>={en:['luna','orion','athena','asteria','apollo','thalia'],es:['aquila','celeste','diana','javier','sirio']};
async function speech(env:any,text:string,language:string,speaker?:string){
 const result:any=await env.WORKERS_AI.run(env['AF_TTS_MODEL_'+language.toUpperCase()],{text,encoding:'mp3',...(speaker&&SPEAKERS[language]?.includes(speaker)?{speaker}:{})});
 if(result instanceof Response){if(!result.ok)throw Error('Speech generation failed');return await result.arrayBuffer();}
 if(result instanceof ReadableStream)return await new Response(result).arrayBuffer();
 if(result instanceof ArrayBuffer||ArrayBuffer.isView(result))return result;
 if(typeof result?.audio==='string')return Uint8Array.from(atob(result.audio),c=>c.charCodeAt(0));
 throw Error('Unsupported audio response');
}
export async function voice(request:Request,env:any,path:string){
 if(request.method!=='POST')return reply({ok:false,error:'POST required'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({ok:false,error:'Same-origin browser required'},403);
 if(env.AF_VOICE_ENABLED!=='true'||!env.WORKERS_AI)return reply({ok:false,error:'Cloud voice is not enabled by the operator.'},503);
 const body:any=await request.json().catch(()=>null);if(!body||body.consent!==true)return reply({ok:false,error:'Explicit cloud audio processing consent required.'},400);
 const language=body.language||'en';if(!['en','es'].includes(language))return reply({ok:false,error:'Cloud speech output supports English and Spanish.'},400);
 if(body.speaker!==undefined&&!SPEAKERS[language]?.includes(body.speaker))return reply({ok:false,error:'Invalid speaker.'},400);
 try{
  let text=typeof body.text==='string'?body.text.trim():'';
  if(path!=='/api/voice/tts'){
   if(typeof body.audio!=='string'||(Number(env.AF_CHAT_BODY_BYTES)>0&&body.audio.length>Number(env.AF_CHAT_BODY_BYTES))||!/^[-A-Za-z0-9+/]+={0,2}$/.test(body.audio))return reply({ok:false,error:'Choose valid encoded audio within the owner-configured request budget.'},400);
   const data:any=await env.WORKERS_AI.run(env.AF_STT_MODEL,{audio:body.audio,task:'transcribe'});
   text=String(data?.text||'').trim();if(!text)return reply({ok:false,error:'No speech recognized.'},422);
   if(path==='/api/voice/stt')return reply({ok:true,text});
   const model=providers(env).find(p=>p.provider==='workers-ai'&&p.model===env.AF_BRAIN_MODEL)||providers(env)[0];if(!model)return reply({ok:false,error:'AI provider is unavailable.'},503);
   const history=Array.isArray(body.history)?body.history.filter((x:any)=>x&&['user','assistant'].includes(x.role)&&typeof x.content==='string').map((x:any)=>({role:x.role,content:x.content})):[];
   const result=await generate(env,model,[{role:'system',content:'Respond briefly in '+(language==='es'?'Spanish':'English')+'. This is a spoken conversation. Do not claim external actions.'},...history,{role:'user',content:text}],request.signal);
   const answer=result.reply;const audio=await speech(env,answer,language,body.speaker);const bytes=new Uint8Array(audio instanceof ArrayBuffer?audio:audio.buffer.slice(audio.byteOffset,audio.byteOffset+audio.byteLength));let encoded='';for(let i=0;i<bytes.length;i+=8192)encoded+=String.fromCharCode(...bytes.subarray(i,i+8192));return reply({ok:true,text,answer,audio:btoa(encoded),mime:'audio/mpeg'});
  }
  if(!text||(Number(env.AF_CHAT_CONTEXT_CHARS)>0&&text.length>Number(env.AF_CHAT_CONTEXT_CHARS)))return reply({ok:false,error:'Enter text within the configured context budget.'},400);
  const audio=await speech(env,text,language,body.speaker);return new Response(audio,{headers:{'content-type':'audio/mpeg','cache-control':'no-store','x-content-type-options':'nosniff'}});
 }catch{return reply({ok:false,error:'Voice inference unavailable. Check model configuration and quota.'},502);}
}
