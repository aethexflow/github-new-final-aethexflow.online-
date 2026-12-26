import {detail,validateAuditLicense} from './modules/audit-detail.ts';
import {scoreAudit} from './modules/legacy-audit.mjs';
import {buildForecast} from './modules/audit-forecast.mjs';
// Public YouTube channel audit using official Data API v3. No channel credentials collected.
const reply=(data:any,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
function channelFilter(input:string):Record<string,string>|null{
 let value=input.trim();
 if(/^https?:\/\//i.test(value)){try{const u=new URL(value);if(!['youtube.com','www.youtube.com','m.youtube.com'].includes(u.hostname.toLowerCase()))return null;const p=u.pathname.split('/').filter(Boolean);if(p[0]==='channel')value=p[1]||'';else if(p[0]?.startsWith('@'))value=decodeURIComponent(p[0]);else if(p[0]==='user'&&p[1])return {forUsername:p[1]};else return null;}catch{return null;}}
 if(/^UC[A-Za-z0-9_-]{22}$/.test(value))return {id:value};
 if(/^@[^\s/?#@]{1,100}$/u.test(value))return {forHandle:value};
 return null;
}
export async function youtubeAudit(request:Request,env:any){
 if(request.method!=='POST')return reply({ok:false,error:'Method not allowed'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({ok:false,error:'Same-origin request required'},403);
 const body:any=await request.json().catch(()=>null);
 const filter=typeof body?.channel==='string'&&body.channel.length<=400?channelFilter(body.channel):null;
 if(!filter)return reply({ok:false,error:'Enter a YouTube @handle, channel URL or UC channel ID.'},400);
 const paid=body?.detail===true;
 if(paid){const denied=await validateAuditLicense(env,body.licenseKey);if(denied)return reply({ok:false,error:denied.error},denied.status);}
 if(!env.YOUTUBE_API_KEY)return reply({ok:false,error:'YouTube Data API is not configured. Use the local CSV audit below or ask the owner to enable live channel auditing.'},503);
 const cacheKey='youtube-audit:v3:'+JSON.stringify(filter);
 const cached=await env.BLOCK_CACHE.get(cacheKey,'json').catch(()=>null);if(cached)return reply(paid?{...cached,detail:detail(cached.videos)}:cached);
 async function api(resource:string,params:Record<string,string>){
  const u=new URL('https://www.googleapis.com/youtube/v3/'+resource);for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);const r=await fetch(u,{headers:{'X-Goog-Api-Key':env.YOUTUBE_API_KEY},signal:AbortSignal.timeout(15000),redirect:'manual'});if(!r.ok)throw Error(r.status===403?'YouTube API quota, permissions or key configuration rejected the request.':'YouTube API request failed ('+r.status+').');return r.json();
 }
 try{
  const data:any=await api('channels',{part:'snippet,statistics,contentDetails',...filter});
  const c=data.items?.[0];if(!c)return reply({ok:false,error:'Channel not found.'},404);
  const uploads=c.contentDetails?.relatedPlaylists?.uploads;
  const items:any=uploads?await api('playlistItems',{part:'contentDetails',playlistId:uploads,maxResults:'50'}):{items:[]};
  const ids=(items.items||[]).map((x:any)=>x.contentDetails?.videoId).filter((x:any)=>typeof x==='string'&&/^[A-Za-z0-9_-]{11}$/.test(x));
  const details:any=ids.length?await api('videos',{part:'snippet,statistics,contentDetails',id:ids.join(',')}):{items:[]};
  const videos=(details.items||[]).map((v:any)=>({id:v.id,title:v.snippet?.title||'',publishedAt:v.snippet?.publishedAt||'',views:v.statistics?.viewCount??null,likes:v.statistics?.likeCount??null,comments:v.statistics?.commentCount??null,duration:v.contentDetails?.duration||'',descriptionPresent:!!v.snippet?.description?.trim(),caption:v.contentDetails?.caption==='true',thumbnail:v.snippet?.thumbnails?.medium?.url||v.snippet?.thumbnails?.default?.url||null,categoryId:v.snippet?.categoryId??null,titleLength:(v.snippet?.title||'').length,descriptionLength:(v.snippet?.description||'').length}));
  const audit=scoreAudit(c,details.items||[]);const forecast=buildForecast(details.items||[]);
  const result={ok:true,audit,forecast,source:'YouTube Data API',retrievedAt:new Date().toISOString(),channel:{id:c.id,title:c.snippet?.title||'',handle:c.snippet?.customUrl||'',subscribers:c.statistics?.hiddenSubscriberCount?null:c.statistics?.subscriberCount??null,views:c.statistics?.viewCount??null,videoCount:c.statistics?.videoCount??null,description:c.snippet?.description||''},videos};
  await env.BLOCK_CACHE.put(cacheKey,JSON.stringify(result),{expirationTtl:900}).catch(()=>{});return reply(paid?{...result,detail:detail(videos)}:result);
 }catch(e){const msg=e instanceof Error?e.message:'';return reply({ok:false,error:msg.startsWith('YouTube API')?msg:'YouTube audit unavailable. Retry later or import a CSV.'},502);}
}
