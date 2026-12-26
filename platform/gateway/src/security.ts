import {chatPolicy} from './providers.ts';
export async function guard(request:Request,env:any,path:string):Promise<Response|null>{
 const fail=(error:string,status:number)=>Response.json({ok:false,error},{status,headers:{'cache-control':'no-store'}});
 if(!env.AF_RATE_SECRET||env.AF_RATE_SECRET.length<32)return fail('API protection is not configured',503);
 const ip=request.headers.get('CF-Connecting-IP');if(!ip)return fail('Trusted Cloudflare client address required',403);
 if(request.method==='POST'){
  const maxBody=path==='/api/media/process'?20*1024*1024:(path==='/api/chat'||path==='/api/aethi/workflows/plan')?chatPolicy(env).bodyBytes:262144;const size=Number(request.headers.get('content-length')||0);if(size>maxBody)return fail('Request too large',413);
  if(request.body&&path!=='/api/media/process'){const reader=request.clone().body!.getReader();let total=0;try{while(true){const chunk=await reader.read();if(chunk.done)break;total+=chunk.value.length;if(total>maxBody){void reader.cancel();return fail('Request too large',413);}}}finally{reader.releaseLock();}}
 }
 const window=Math.floor(Date.now()/60000);
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.AF_RATE_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const digest=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(ip));
 const hash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
 async function take(bucket:string,limit:number){if(!Number.isSafeInteger(limit)||limit<1)throw Error('Invalid rate configuration');const row=await env.DB.prepare('INSERT INTO api_rate_windows(bucket,window,hits) VALUES(?,?,1) ON CONFLICT(bucket,window) DO UPDATE SET hits=hits+1 WHERE hits < ? RETURNING hits').bind(bucket,window,limit).first();return !!row;}
 try{
 if(!await take('api:'+hash,Number(env.AF_API_PER_MINUTE||240)))return fail('API rate limit exceeded',429);
 if(path.startsWith('/api/account/')&&path!=='/api/account/local-ticket'&&request.method==='POST'&&!await take('account:'+hash,12))return fail('Account request rate limit exceeded',429);
 if(path==='/api/aethi/enroll'&&!await take('enroll:'+hash,8))return fail('Device enrollment rate limit exceeded',429);
 if(path==='/api/generate'&&request.method==='POST'&&(!await take('generate:'+hash,4)||!await take('generate:global',30)))return fail('Generation rate limit exceeded',429);
 if(path==='/api/media/process'&&(!await take('media:'+hash,2)||!await take('media:global',8)))return fail('Media rate limit exceeded',429);
 if(path==='/api/tools/run'&&(!await take('tools:'+hash,6)||!await take('tools:global',60)))return fail('Tool rate limit exceeded',429);
 if(path.startsWith('/api/voice/')&&(!await take('voice:'+hash,6)||!await take('voice:global',60)))return fail('Voice rate limit exceeded',429);
 if(path==='/api/chat'||path==='/api/aethi/workflows/plan'){
  if(env.AF_PUBLIC_CHAT!=='true'&&(!env.ADMIN_API_KEY||request.headers.get('X-Admin-Key')!==env.ADMIN_API_KEY))return fail('Public AI access is disabled by operator',403);
  if(!await take('chat:'+hash,Number(env.AF_CHAT_PER_MINUTE||60))||!await take('chat:global',Number(env.AF_GLOBAL_CHAT_PER_MINUTE||300)))return fail('Chat rate limit exceeded',429);
 }
 if(path.includes('/execute')&&env.AF_PUBLIC_BLOCKS!=='true'&&(!env.ADMIN_API_KEY||request.headers.get('X-Admin-Key')!==env.ADMIN_API_KEY))return fail('Public block execution is disabled by operator',403);
 if(Math.random()<0.01)await env.DB.prepare('DELETE FROM api_rate_windows WHERE window < ?').bind(window-60).run();
 }catch{return fail('API protection unavailable',503);}
 return null;
}
