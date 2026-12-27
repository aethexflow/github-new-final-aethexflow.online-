'use strict';
const $=id=>document.getElementById(id), fields=['functional','customerUX','security','distribution'];
const names={backlog:'Backlog',development:'Development',testing:'Testing',blocked:'Blocked','release-ready':'Release ready',published:'Published'};
let data=null,current=null,busy=false,editing=false;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
function status(id,message,error=false){$(id).textContent=message;$(id).dataset.error=String(error);}
async function api(path,body){
 const response=await fetch(path,{credentials:'same-origin',cache:'no-store',...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
 if(response.status===401){location.assign('/owner-auth/login');throw Error('Owner session expired.');}
 const result=await response.json().catch(()=>null);
 if(!response.ok||!result?.ok)throw Error(result?.error||'Request failed ('+response.status+')');
 return result;
}
function lock(value){busy=value;$('refresh').disabled=value;$('addProject').disabled=value;$('saveReview').disabled=value;$('publishProduct').disabled=value||editing;}
function metric(title,value,sub){const m=el('div',undefined,'metric');m.append(el('small',title),el('strong',String(value)),el('span',sub));return m;}
function render(){
 if(!data)return;
 const items=data.items,m=data.metrics,b=data.bindings;
 $('metrics').replaceChildren(metric('Registered & tracked',items.length,items.filter(x=>x.source==='module'||x.source==='tool').length+' modules & tools'),metric('Needs action',items.filter(x=>x.stage==='blocked'||x.stage==='testing').length,items.filter(x=>x.stage==='blocked').length+' blocked'),metric('Release-ready',items.filter(x=>x.releaseReady&&x.stage!=='published').length,items.filter(x=>x.stage==='published').length+' published'),metric('Platform',Object.values(b).every(x=>x==='reachable')?'Connected':'Check bindings','D1 '+b.D1+' · KV '+b.KV+' · R2 '+b.R2),metric('Customers',m.customers,'Registered accounts'),metric('Aethi devices',m.devices,m.recentlyOnline+' recently online'),metric('Local tasks',m.activeTasks,'Queued or running'),metric('AI models',data.models,'Configured models'));
 $('pipelineWarnings').hidden=!data.warnings.length;$('pipelineWarnings').textContent=data.warnings.join(' · ');
 const link=$('customerCatalog');link.hidden=!data.customerUrl;if(data.customerUrl)link.href=data.customerUrl;
 let q=$('search').value.trim().toLowerCase(),stage=$('stageFilter').value,source=$('sourceFilter').value;
 const shown=items.filter(x=>(!stage||x.stage===stage)&&(!source||x.source===source)&&(!q||[x.title,x.category,x.blocker,x.nextAction,x.reference,x.id].some(v=>String(v||'').toLowerCase().includes(q))));
 $('resultCount').textContent=shown.length+' of '+items.length+' products';
 const cards=shown.map(x=>{
  const card=el('article',undefined,'product-card'),head=el('div',undefined,'product-head'),badge=el('span',names[x.stage]||x.stage,'stage');badge.dataset.stage=x.stage;head.append(el('h3',x.title),badge);card.append(head,el('p',[x.category,x.source,x.version||'Version not specified'].filter(Boolean).join(' · '),'muted'));
  const qa=x.reviewCurrent?fields.filter(k=>x.qa[k]).length:0;
  card.append(el('p',x.reviewCurrent?qa+'/4 QA checks'+(x.evidence?' · Evidence recorded':''):'Current version not reviewed'));
  if(x.source==='catalog')card.append(el('p',x.packageReady?'Package metadata ready · R2 checked at publish':'Package required','muted'));
  if(x.blocker)card.append(el('p','Blocker: '+x.blocker,'warning'));
  if(x.nextAction)card.append(el('p','Next: '+x.nextAction));
  const button=el('button',x.revision?'Review product':'Start review');button.type='button';button.addEventListener('click',()=>openReview(x));card.append(button);return card;
 });
 $('productList').replaceChildren(...cards);if(!cards.length)$('productList').append(el('p','No matching products.'));
}
async function load(){
 lock(true);status('status','Reading private backend…');
 try{data=await api('/owner/workspace/summary');render();status('status','Updated '+new Date(data.checkedAt).toLocaleString());}
 catch(error){status('status',error.message,true);}
 finally{lock(false);}
}
function openReview(item){
 if(busy)return;if(editing&&!confirm('Discard unsaved review changes?'))return;
 current=item||{id:'',source:'manual',title:'',version:'',storedStage:'backlog',qa:{},reviewCurrent:false,reference:'',evidence:'',blocker:'',nextAction:'',revision:0,sourceRevision:null};
 editing=false;$('reviewForm').hidden=false;$('reviewTitle').textContent=item?'Review '+item.title:'Track a new project';
 const manual=current.source==='manual';$('productName').readOnly=!manual;$('productVersion').readOnly=!manual;$('productName').value=current.title;$('productVersion').value=current.version;
 $('productStage').value=current.reviewCurrent?current.storedStage:(current.stage==='blocked'?'blocked':'backlog');
 $('productReference').value=current.reference;for(const k of fields)$(k).checked=current.reviewCurrent&&!!current.qa[k];
 $('evidence').value=current.reviewCurrent?current.evidence:'';$('blocker').value=current.blocker;$('nextAction').value=current.nextAction;
 $('reviewNotice').textContent=current.source==='catalog'?(current.stage==='published'?'Published in the customer catalog. QA is separate.':current.packageReady?'Package metadata present. Publish verifies the R2 object.':'Prepare the draft and attach a release package in Owner settings.'):(current.revision&&!current.reviewCurrent?'Source version changed or registration is missing. Re-check the current product.':'QA checks are your recorded verification, not automated test results.');
 const link=$('openSource');link.hidden=!current.route;if(current.route){link.href=current.route;link.textContent=current.source==='catalog'?'Manage catalog draft':'Open tool';}
 $('publishProduct').hidden=!(current.source==='catalog'&&current.stage!=='published'&&current.releaseReady);$('publishProduct').disabled=false;
 status('reviewStatus','');$('reviewForm').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});$('productName').focus({preventScroll:true});
}
function closeReview(){if(busy||editing&&!confirm('Discard unsaved review changes?'))return;current=null;editing=false;$('reviewForm').hidden=true;}
$('reviewForm').addEventListener('input',()=>{editing=true;$('publishProduct').disabled=true;});
$('reviewForm').addEventListener('submit',async event=>{
 event.preventDefault();if(busy||!current)return;lock(true);status('reviewStatus','Saving review…');
 try{
 const result=await api('/owner/workspace/products/save',{id:current.id,title:$('productName').value,version:$('productVersion').value,sourceRevision:current.sourceRevision,revision:current.revision,stage:$('productStage').value,reference:$('productReference').value,qa:Object.fromEntries(fields.map(k=>[k,$(k).checked])),evidence:$('evidence').value,blocker:$('blocker').value,nextAction:$('nextAction').value});
 editing=false;await load();const saved=data?.items.find(x=>x.id===result.id);if(saved&&saved.revision===result.revision){openReview(saved);status('reviewStatus','Saved to D1.');}else{status('reviewStatus','Saved. Refresh to reload the latest review.');current=null;$('saveReview').disabled=true;}
 }catch(error){status('reviewStatus',error.message,true);}finally{lock(false);}
});
$('publishProduct').addEventListener('click',async()=>{
 if(busy||editing||current?.source!=='catalog'||!current.releaseReady||current.stage==='published')return;
 if(!confirm('Publish this verified package to the customer software catalog?'))return;
 const id=current.id;lock(true);status('reviewStatus','Checking package and publishing…');
 try{await api('/owner/catalog/publish',{sku:current.sku,revision:current.sourceRevision});await load();const published=data?.items.find(x=>x.id===id);if(published?.stage==='published'){openReview(published);status('reviewStatus','Published in the customer catalog.');}else status('reviewStatus','Publication accepted. Refresh to verify the catalog.');}
 catch(error){status('reviewStatus',error.message,true);}finally{lock(false);}
});
$('refresh').addEventListener('click',()=>{if(editing&&!confirm('Discard unsaved review changes and refresh?'))return;editing=false;current=null;$('reviewForm').hidden=true;load();});$('addProject').addEventListener('click',()=>openReview(null));$('closeReview').addEventListener('click',closeReview);$('search').addEventListener('input',render);$('stageFilter').addEventListener('change',render);$('sourceFilter').addEventListener('change',render);load();
