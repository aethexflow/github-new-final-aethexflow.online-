// Cloudflare-first, environment-configured model registry. No direct third-party inference.
const csv=(value:any)=>[...new Set(String(value||'').split(',').map(x=>x.trim()).filter(Boolean))];
export function supportsVision(env:any,p:any):boolean {
 return csv(env.AF_VISION_MODELS).some(x=>x===p.id||x===p.model);
}
export function chatPolicy(env:any){
 const integer=(v:any,def:number)=>Number.isSafeInteger(Number(v))&&Number(v)>0?Number(v):def;
 return {contextChars:integer(env.AF_CHAT_CONTEXT_CHARS,240000),bodyBytes:integer(env.AF_CHAT_BODY_BYTES,16*1024*1024),imageBytes:integer(env.AF_IMAGE_BYTES,2*1024*1024)};
}
export function providers(env:any){
 const list:any[]=[];
 const add=(provider:string,models:any)=>{for(const model of csv(models))list.push({id:provider+':'+model,provider,model});};
 if(env.WORKERS_AI){add('workers-ai',[env.AF_BRAIN_MODEL,env.AF_ROUTER_MODEL,env.AF_FALLBACK_MODEL,env.AETHI_WORKERS_AI_MODELS||env.AETHI_WORKERS_AI_MODEL].filter(Boolean).join(','));if(env.AF_AI_GATEWAY_ID)add('cloudflare-gateway',env.AF_GATEWAY_MODELS);}
 // Explicit service binding only; used by the existing local Model Hub runtime as well.
 if(env.COMPATIBLE_AI)add('compatible',env.AF_COMPATIBLE_MODELS);
 return list;
}
async function call(env:any,p:any,messages:any[],signal:AbortSignal,stream:boolean){
 if(signal.aborted)throw Error('Request cancelled');
 const max=Number(env.AF_AI_MAX_OUTPUT_TOKENS||0);if(!Number.isSafeInteger(max)||max<0)throw Error('Invalid output-token configuration');
 const body={messages,stream,...(max?{max_tokens:max}:{})};
 if(p.provider==='workers-ai'||p.provider==='cloudflare-gateway'){
  if(!env.WORKERS_AI)throw Error('Cloudflare AI binding unavailable');
  if(p.provider==='cloudflare-gateway'&&!env.AF_AI_GATEWAY_ID)throw Error('AI Gateway not configured');
  return await env.WORKERS_AI.run(p.model,body, p.provider==='cloudflare-gateway'?{gateway:{id:env.AF_AI_GATEWAY_ID}}:undefined);
 }
 if(p.provider!=='compatible'||!env.COMPATIBLE_AI)throw Error('Unconfigured model service');
 const res=await env.COMPATIBLE_AI.fetch(new Request('https://compatible.internal/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json',...(env.AF_COMPATIBLE_API_KEY?{authorization:'Bearer '+env.AF_COMPATIBLE_API_KEY}:{})},body:JSON.stringify({...body,model:p.model}),signal,redirect:'manual'}));
 if(!res.ok)throw Error('Provider returned HTTP '+res.status);if(stream){if(!res.body||!res.headers.get('content-type')?.includes('text/event-stream'))throw Error('Model did not return event stream');return res.body;}return res.json();
}
export async function generate(env:any,p:any,messages:any[],signal:AbortSignal){
 const data=await call(env,p,messages,signal,false);const reply=data?.response??data?.choices?.[0]?.message?.content;
 if(typeof reply!=='string'||!reply.trim())throw Error('Provider did not return text');
 const u=data.usage;return {reply,provider:p.provider,model:p.model,usage:u?{inputTokens:u.prompt_tokens??u.input_tokens??null,outputTokens:u.completion_tokens??u.output_tokens??null,totalTokens:u.total_tokens??null}:null};
}
export async function streamGenerate(env:any,p:any,messages:any[],signal:AbortSignal,receipt?:any):Promise<Response>{
 const source=await call(env,p,messages,signal,true);if(!(source instanceof ReadableStream))throw Error('Model did not return event stream');
 const reader=source.getReader(),encoder=new TextEncoder(),decoder=new TextDecoder();const cancel=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
 const out=new ReadableStream<Uint8Array>({async start(controller){let buffer='',finished=false,sawText=false;
 const emit=(x:any)=>controller.enqueue(encoder.encode('data: '+JSON.stringify(x)+'\n\n'));
 const parse=(line:string)=>{if(!line.startsWith('data:'))return;const raw=line.slice(5).trim();if(raw==='[DONE]'){finished=true;return;}const d=JSON.parse(raw);if(d.error||d.type==='error')throw Error('Provider stream error');const text=d.response??d.choices?.[0]?.delta?.content;if(typeof text==='string'&&text){sawText=true;emit({type:'delta',text});}if(d.choices?.[0]?.finish_reason||d.done===true)finished=true;};
 try{if(receipt)emit({type:'attachments',receipt});while(true){if(signal.aborted)throw Error('Cancelled');const {done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});const lines=buffer.split('\n');buffer=lines.pop()||'';for(const line of lines)parse(line.trim());}buffer+=decoder.decode();if(buffer.trim())parse(buffer.trim());if(signal.aborted||!finished||!sawText)throw Error('Incomplete provider stream');emit({type:'done',provider:p.provider,model:p.model,attachmentReceipt:receipt});}catch{try{emit({type:'error',error:'Provider stream interrupted or incomplete'});}catch{}}finally{signal.removeEventListener('abort',cancel);try{await reader.cancel();}catch{}try{controller.close();}catch{}}},cancel});
 return new Response(out,{headers:{'content-type':'text/event-stream; charset=utf-8','cache-control':'no-store'}});
}
