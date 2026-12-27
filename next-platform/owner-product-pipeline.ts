// Owner-only D1 product readiness ledger. Never execute customer files or infer QA from registration.
import {providers} from '../platform/gateway/src/providers.ts';
import {OWNER_UID} from '../platform/gateway/src/accounts.ts';
const reply=(body:any,status=200)=>Response.json(body,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
const fail=(error:string,status=400)=>reply({ok:false,error},status);
const stages=['backlog','development','testing','blocked','release-ready'] as const;
const checks=['functional','customerUX','security','distribution'] as const;
const blankQA=()=>Object.fromEntries(checks.map(k=>[k,false]));
const known=(v:any)=>typeof v==='string'&&/^[a-z0-9][a-z0-9_-]{0,127}$/.test(v);
const safeRoute=(v:any)=>typeof v==='string'&&/^\/(?!\/)[a-zA-Z0-9_/?=&.-]*$/.test(v)?v:null;
const string=(v:any)=>typeof v==='string'?v.trim():'';
const validQA=(v:any)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===checks.length&&checks.every(k=>typeof v[k]==='boolean');
const complete=(v:any)=>validQA(v)&&checks.every(k=>v[k]===true);
const packageReady=(r:any)=>typeof r.package_key==='string'&&r.package_key.startsWith('software/public/'+r.sku+'/')&&typeof r.package_name==='string'&&/\.(exe|msi|zip)$/i.test(r.package_name)&&Number.isSafeInteger(r.package_size)&&r.package_size>0&&typeof r.package_etag==='string'&&/^[a-f0-9]{64}$/.test(r.package_sha256||'');
const formatCatalog=(r:any)=>({id:'catalog:'+r.sku,source:'catalog',title:r.title,category:r.category,version:r.version,route:'/owner-panel/#productCatalog',sku:r.sku,sourceRevision:r.revision,sourceState:r.status,packageReady:packageReady(r)});
async function staticData(env:any,origin:string,path:string,kind:'modules'|'tools'){
 const r=await env.ASSETS.fetch(new Request(new URL(path,origin)));if(!r.ok)throw Error('asset unavailable');
 const raw=await r.text();
 const parsed=kind==='modules'?JSON.parse(raw.match(/^\s*window\.AFXModuleRegistry\s*=\s*Object\.freeze\(([\s\S]*?)\);\s*$/)?.[1]||'null'):JSON.parse(raw);
 if(!Array.isArray(parsed))throw Error('invalid registry');
 return parsed;
}
async function inventory(env:any,origin:string){
 const [blocks,catalog,saved,modules,tools]=await Promise.all([
  env.DB.prepare('SELECT id,name,version,category,enabled FROM blocks ORDER BY sort_order,id').all(),
  env.DB.prepare('SELECT sku,title,category,version,status,package_key,package_name,package_size,package_etag,package_sha256,revision FROM software_catalog_v1 ORDER BY updated_at DESC').all(),
  env.DB.prepare('SELECT * FROM afx_product_pipeline_v1 ORDER BY updated_at DESC').all(),
  staticData(env,origin,'/afx/modules.js','modules').catch(()=>null),
  staticData(env,origin,'/catalog.json','tools').catch(()=>null)
 ]);
 const sources=new Map<string,any>();
 for(const r of modules||[])if(known(r.id)&&r.id!=='home')sources.set('module:'+r.id,{id:'module:'+r.id,source:'module',title:r.name,category:r.mode||'Workspace',version:string(r.version),route:'/'+r.id,sourceState:'registered',sourceRevision:null});
 for(const r of blocks.results||[])if(known(r.id)&&r.id!=='home')sources.set('module:'+r.id,{id:'module:'+r.id,source:'module',title:r.name,category:r.category,version:string(r.version),route:'/'+r.id,sourceState:r.enabled===1?'enabled':'disabled',sourceRevision:null});
 for(const r of tools||[])if(known(r.id))sources.set('tool:'+r.id,{id:'tool:'+r.id,source:'tool',title:r.title,category:r.category,version:'registry:'+string(r.availability),route:safeRoute(r.href),sourceState:r.enabled===false?'disabled':string(r.availability)||'registered',sourceRevision:null});
 for(const r of catalog.results||[])sources.set('catalog:'+r.sku,formatCatalog(r));
 const rows=new Map((saved.results||[]).map((r:any)=>[r.id,r]));
 const items=[...sources.keys(),...Array.from(rows.keys()).filter(id=>!sources.has(id))].map((id:any)=>{
  const row:any=rows.get(id),src=sources.get(id);
  const manual=id.startsWith('manual:');const base=src||{id,source:manual?'manual':'missing',title:row?.title||id,category:manual?'Project':'Missing registry entry',version:row?.source_version||'',route:null,sourceState:manual?'tracked':'unavailable',sourceRevision:null};
  let qa=blankQA();try{const parsed=JSON.parse(row?.qa_json||'{}');if(validQA(parsed))qa=parsed;}catch{}
  const current=!!row&&(manual||!!src&&row.source_version===base.version&&(row.source_revision===base.sourceRevision||(base.source==='catalog'&&base.sourceState==='published'&&row.source_revision!==null&&base.sourceRevision===row.source_revision+1)));
  const ready=current&&row?.stage==='release-ready'&&complete(qa)&&!!string(row.evidence)&&!string(row.blocker)&&(base.source!=='catalog'||base.packageReady===true);
  const stage=base.source==='catalog'&&base.sourceState==='published'?'published':row?.stage==='release-ready'&&!ready?'testing':row?.stage||'backlog';
  return {...base,title:base.title||id,qa,reviewCurrent:current,releaseReady:!!ready,stage,storedStage:row?.stage||'backlog',reference:row?.reference||'',evidence:row?.evidence||'',blocker:row?.blocker||'',nextAction:row?.next_action||'',revision:row?.revision||0,updatedAt:row?.updated_at||null};
 });
 return {items,warnings:[...(!modules?['Browser module registry unavailable']:[]),...(!tools?['Local tool catalog unavailable']:[])]};
}
export async function checkCatalogReadiness(env:any,body:any):Promise<string|null>{
 if(!known(body?.sku)||!Number.isSafeInteger(body?.revision))return 'Reload the catalog release';
 const [product,review]=await Promise.all([
  env.DB.prepare('SELECT * FROM software_catalog_v1 WHERE sku=?').bind(body.sku).first(),
  env.DB.prepare('SELECT * FROM afx_product_pipeline_v1 WHERE id=?').bind('catalog:'+body.sku).first()
 ]);
 if(!product||product.status!=='draft'||product.revision!==body.revision||!packageReady(product))return 'Save the draft and attach its matching R2 package first';
 let qa:any;try{qa=JSON.parse(review?.qa_json||'{}');}catch{}
 if(!review||review.stage!=='release-ready'||review.source_version!==product.version||review.source_revision!==product.revision||!complete(qa)||!string(review.evidence)||string(review.blocker))return 'Complete current-version QA and save Release ready in Owner Product Pipeline before publishing';
 return null;
}
export async function productWorkspace(request:Request,env:any,path:string):Promise<Response|null>{
 if(!path.startsWith('/owner/workspace/'))return null;
 // Caller is the isolated control worker, which has verified the owner browser session.
 if(env.AFX_OWNER_MODE!=='true')return fail('Not found',404);
 const origin=new URL(request.url).origin;
 if(path==='/owner/workspace/summary'&&request.method==='GET'){
  const probe=async(fn:()=>Promise<any>)=>{try{await fn();return 'reachable';}catch{return 'unavailable';}};
  const [list,metrics,kv,r2]=await Promise.all([
   inventory(env,origin),
   env.DB.prepare(`SELECT
   (SELECT count(*) FROM accounts WHERE user_id<>?) as customers,
   (SELECT count(*) FROM account_devices WHERE revoked_at IS NULL AND expires_at>?) as devices,
   (SELECT count(*) FROM account_devices d JOIN aethi_device_presence p ON p.device_id=d.id WHERE d.revoked_at IS NULL AND d.expires_at>? AND p.last_seen>?) as recentlyOnline,
   (SELECT count(*) FROM aethi_tasks WHERE status IN ('queued','running')) as activeTasks`).bind(OWNER_UID,Date.now(),Date.now(),Date.now()-90000).first(),
   probe(()=>env.BLOCK_CACHE.get('runtime:presentation:active')),
   probe(()=>env.ASSETS_BUCKET.head('aethi/releases/current.json'))
  ]);
  let customerUrl:null|string=null;try{const u=new URL(env.NEXT_PUBLIC_URL);if(u.protocol==='https:')customerUrl=new URL('/software',u).href;}catch{}
  return reply({ok:true,checkedAt:Date.now(),bindings:{D1:'reachable',KV:kv,R2:r2},models:providers(env).length,metrics,customerUrl,...list});
 }
 if(path!=='/owner/workspace/products/save'||request.method!=='POST')return fail('Not found',404);
 if(request.headers.get('Origin')!==origin)return fail('Same-origin request required',403);
 const body:any=await request.json().catch(()=>null);
 if(!body||typeof body!=='object'||!stages.includes(body.stage)||!validQA(body.qa)||!Number.isSafeInteger(body.revision)||body.revision<0)return fail('Invalid product review');
 const id=string(body.id)||'manual:'+crypto.randomUUID().replace(/-/g,'');
 if(!/^(?:module|tool|catalog|manual):[a-z0-9][a-z0-9_-]{0,127}$/.test(id))return fail('Invalid product identifier');
 const data=await inventory(env,origin);
 const item=data.items.find((r:any)=>r.id===id);
 if(!item&&!id.startsWith('manual:'))return fail('Product is no longer registered',404);
 if(!item&&body.revision!==0||item&&item.revision!==body.revision)return fail('Product review changed; reload the pipeline',409);
 const manual=id.startsWith('manual:');
 const title=manual?string(body.title):item.title;
 const version=manual?string(body.version):item.version;
 const sourceRevision=manual?null:item.sourceRevision;
 if(!title)return fail('A product name is required');
 if(!manual&&(body.version!==item.version||body.sourceRevision!==item.sourceRevision))return fail('Source version changed; review the current release',409);
 const evidence=string(body.evidence),blocker=string(body.blocker),nextAction=string(body.nextAction),reference=string(body.reference);
 if(body.stage==='blocked'&&!blocker)return fail('Record the blocker before marking blocked');
 if(body.stage==='release-ready'&&(!complete(body.qa)||!evidence||blocker||item?.source==='missing'||(item?.source==='catalog'&&!item.packageReady)))return fail('Release ready requires all four QA checks, current evidence, no blocker and a matching package for catalog items',409);
 const values=[title,reference,body.stage,JSON.stringify(body.qa),evidence,blocker,nextAction,version,sourceRevision,Date.now()];
 let changed;
 if(body.revision===0)changed=await env.DB.prepare('INSERT OR IGNORE INTO afx_product_pipeline_v1(id,title,reference,stage,qa_json,evidence,blocker,next_action,source_version,source_revision,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) RETURNING revision').bind(id,...values).first();
 else changed=await env.DB.prepare('UPDATE afx_product_pipeline_v1 SET title=?,reference=?,stage=?,qa_json=?,evidence=?,blocker=?,next_action=?,source_version=?,source_revision=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=? RETURNING revision').bind(...values,id,body.revision).first();
 if(!changed)return fail('Product review changed; reload the pipeline',409);
 return reply({ok:true,id,revision:changed.revision},body.revision===0?201:200);
}
