import {categoryName,parseISODuration} from './legacy-audit.mjs';
// Restored editorial signals from R8.6 paid-audit.mjs; missing metrics stay missing.
const mean=(a:number[])=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
const n=(x:any)=>x===null||x===undefined||x===""||!Number.isFinite(Number(x))||Number(x)<0?null:Number(x);
const round=(x:number|null)=>x===null?null:Math.round(x*100)/100;
export function detail(videos:any[]){
 const titles=videos.map(v=>v.titleLength),descriptions=videos.map(v=>v.descriptionLength);
 const dates=videos.map(v=>Date.parse(v.publishedAt)).filter(Number.isFinite).sort((a,b)=>b-a);
 const gaps=dates.slice(1).map((x,i)=>(dates[i]-x)/86400000);
 const comparable=videos.filter(v=>n(v.views)!==null&&n(v.likes)!==null&&n(v.comments)!==null);
 const views=comparable.reduce((a,v)=>a+Number(v.views),0),interactions=comparable.reduce((a,v)=>a+Number(v.likes)+Number(v.comments),0);
 const titlePct=videos.length?100*titles.filter(x=>x>=40&&x<=60).length/videos.length:null;
 const thin=descriptions.filter(x=>x<250).length;
 const categories=new Map<string,{id:string,count:number,views:number}>();
 for(const v of videos){const id=String(v.categoryId??"unknown");const group=categories.get(id)||{id,count:0,views:0};group.count++;group.views+=n(v.views)??0;categories.set(id,group);}
 const total=[...categories.values()].reduce((a,v)=>a+v.views,0);
 const ranked=[...categories.values()].sort((a,b)=>b.views-a.views).map(v=>({...v,name:categoryName(Number(v.id)),viewShare:total?round(v.views/total*100):null}));
 const items=videos.map(v=>{const engagement=(n(v.views)??0)>0&&n(v.likes)!==null&&n(v.comments)!==null?round((Number(v.likes)+Number(v.comments))/Number(v.views)*100):null;
 const titleScore=v.titleLength>=40&&v.titleLength<=60?100:v.titleLength>=30&&v.titleLength<=70?70:45;
 const descScore=v.descriptionLength>=250?100:v.descriptionLength>=120?70:40;
 return {id:v.id,titleLength:v.titleLength,descriptionLength:v.descriptionLength,shortDuration:parseISODuration(v.duration)>0&&parseISODuration(v.duration)<=180,engagementRate:engagement,diagnosticScore:engagement===null?null:Math.round(titleScore*.4+descScore*.2+Math.min(100,engagement*20)*.4)};
 });
 const priorities:string[]=[];
 if(titlePct!==null&&titlePct<70)priorities.push("Review title clarity and topic-first packaging. The 40–60 character range is an editorial heuristic, not a YouTube ranking rule.");
 if(thin)priorities.push("Review "+thin+" descriptions below 250 characters; add useful context where appropriate.");
 const cadence=round(mean(gaps));if(cadence!==null&&cadence>10)priorities.push("Consider a sustainable publishing cadence; current mean gap is "+cadence+" days.");
 if(views>0&&interactions/views*100<2)priorities.push("Review viewer interaction and calls to action; compare similar formats rather than treating a single engagement threshold as universal.");
 priorities.push("Compare top-performing topics against median views before repeating formats.");
 const counts=videos.map(v=>n(v.views)).filter((x):x is number=>x!==null).sort((a,b)=>a-b);const medianViews=counts.length?(counts[Math.floor((counts.length-1)/2)]+counts[Math.floor(counts.length/2)])/2:null;
 const shortDurationCount=items.filter(v=>v.shortDuration).length;
 return {medianViews,shortDurationCount,videosAnalyzed:videos.length,engagementRatePct:views?round(interactions/views*100):null,engagementSample:comparable.length,avgTitleLength:round(mean(titles)),titleLengthScorePct:round(titlePct),avgDescriptionLength:round(mean(descriptions)),videosWithThinDescriptions:thin,avgDaysBetweenUploads:cadence,categoryMix:ranked,videoDiagnostics:items,priorities,methodology:"Public sampled metrics only. Editorial scoring is heuristic; private retention, impressions, revenue and CTR are unavailable. Missing interaction counts are excluded. Short duration is a duration-based signal, not confirmation of Shorts classification."};
}
export async function validateAuditLicense(env:any,key:unknown){
 if(!env.AF_AUDIT_PRODUCT_ID||!env.AF_AUDIT_VARIANT_ID)return {status:503,error:"Detailed audit licensing is not configured by the operator."};
 if(typeof key!=="string"||!key.trim()||key.length>200)return {status:402,error:"A valid detailed audit license is required."};
 try{
 const r=await fetch("https://api.lemonsqueezy.com/v1/licenses/validate",{method:"POST",headers:{"Accept":"application/json","Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({license_key:key.trim()}),redirect:"error",signal:AbortSignal.timeout(8000)});
 const d:any=await r.json();
 if(!r.ok||!d.valid||!["active","inactive"].includes(String(d.license_key?.status).toLowerCase())||String(d.meta?.product_id)!==String(env.AF_AUDIT_PRODUCT_ID)||String(d.meta?.variant_id)!==String(env.AF_AUDIT_VARIANT_ID))return {status:402,error:"This license is not valid for the configured audit product."};
 return null;
 }catch{return {status:502,error:"License validation unavailable."};}
}
