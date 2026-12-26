(()=>{'use strict';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const button=(s,fn)=>{const b=el('button',s);b.type='button';b.onclick=fn;return b;};
const delay=(ms,signal)=>new Promise((resolve,reject)=>{if(signal?.aborted)return reject(Error('Stopped waiting'));const abort=()=>{clearTimeout(t);reject(Error('Stopped waiting'));};const t=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);signal?.addEventListener('abort',abort,{once:true});});
const terminal=new Set(['completed','failed','cancelled','expired']);
const labels={awaiting_approval:'Awaiting on-device approval',step_started:'Running',step_completed:'Completed',step_dispatched:'Dispatched · verification pending',step_failed:'Failed',awaiting_verification:'Awaiting outcome verification'};
function client(headers){
 return async(path,body,signal)=>{const r=await fetch('/api/v1/aethi/workflows'+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',headers:headers(),cache:'no-store',signal,...(body===undefined?{}:{body:JSON.stringify(body)})});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'Workflow request failed');return d;};
}
function preview(host,result){
 const p=result?.preview;if(!p||typeof p.name!=='string'||typeof p.data!=='string')return;
 const box=el('details',undefined,'afx-wf-preview');box.append(el('summary','Approved output preview · '+p.name));
 if(p.mime==='text/plain'){box.append(el('pre',p.data));box.append(button('Open in preview workspace',()=>window.AFX?.openFiles(p.data)));}
 else if(['image/png','image/jpeg','image/webp'].includes(p.mime)&&/^[A-Za-z0-9+/=]+$/.test(p.data)){const img=el('img');img.alt=p.name;img.src='data:'+p.mime+';base64,'+p.data;box.append(img);}
 else return;
 box.open=true;host.append(box);
}
function render(host,w,api){
 host.replaceChildren();
 const head=el('div',undefined,'afx-wf-head');head.append(el('strong','AethexFlow workflow'),el('span',w.status.replaceAll('_',' '),'afx-wf-state'));host.append(head,el('p',w.goal,'afx-wf-goal'),el('small','Device '+w.deviceId.slice(-8)+' · '+w.id));
 const events=w.events||[],latest=new Map();for(const e of events)if(e.step)latest.set(e.step,e.phase);
 const list=el('ol',undefined,'afx-wf-steps');
 w.steps.forEach((s,i)=>{const li=el('li'),phase=latest.get(i+1),row=el('div',undefined,'afx-wf-head');row.append(el('strong',s.action.replaceAll('_',' ')),el('span',labels[phase]||'Pending','afx-wf-stepstate'));li.append(row);
 const args=Object.entries(s).filter(([k])=>k!=='action');const details=el('details');details.append(el('summary','Parameters'),el('pre',JSON.stringify(Object.fromEntries(args),null,2)));li.append(details);
 const receipt=w.result?.steps?.[i];if(receipt)li.append(el('pre',JSON.stringify(receipt,null,2),'afx-wf-receipt'));list.append(li);});
 host.append(list);
 const last=events.at(-1);if(last)host.append(el('p','Device event: '+(labels[last.phase]||last.phase),'afx-wf-event'));
 if(w.result?.summary)host.append(el('p',w.result.summary));
 const live=w.live,consoleText=w.result?.console||live?.console;
 if(consoleText){const d=el('details',undefined,'afx-wf-live');d.open=true;d.append(el('summary','Device console'),el('pre',consoleText));host.append(d);}
 if(w.status==='running'){const d=el('section',undefined,'afx-wf-live');d.append(el('strong','Live device preview'));if(live?.frame?.mime==='image/jpeg'&&/^[A-Za-z0-9+/=]+$/.test(live.frame.data)){const im=el('img');im.alt='Approved device window';im.src='data:image/jpeg;base64,'+live.frame.data;d.append(im,el('small','Captured '+new Date(live.frame.capturedAt).toLocaleTimeString()));}else d.append(el('p','No current device-approved window preview.'));host.append(d);}
 if(api&&['queued','running'].includes(w.status)){const b=button(live?.stopRequested?'Stop requested':'Stop task',async()=>{b.disabled=true;try{await api('/stop',{id:w.id});b.textContent='Stop requested';}catch(e){b.disabled=false;host.append(el('p',e.message));}});b.disabled=!!live?.stopRequested;host.append(b);}
 preview(host,w.result);
}
function choose(devices,signal){
 if(devices.length===1)return Promise.resolve(devices[0]);
 return new Promise((resolve,reject)=>{const dlg=el('dialog'),sel=el('select');dlg.append(el('h3','Select your Aethi'),sel);for(const d of devices){const o=el('option','Aethi · '+d.id.slice(-8)+' · '+d.tools.length+' tools · '+(Date.now()-d.last_seen<90000?'Online':'Last known capabilities'));o.value=d.id;sel.append(o);}const close=()=>{signal?.removeEventListener('abort',cancel);dlg.remove();},cancel=()=>{close();reject(Error('Device selection cancelled'));};dlg.append(button('Select',()=>{const d=devices.find(x=>x.id===sel.value);close();resolve(d);}),button('Cancel',cancel));dlg.addEventListener('cancel',e=>{e.preventDefault();cancel();});document.body.append(dlg);dlg.showModal();signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();});
}
function review(host,signal){
 return new Promise((resolve,reject)=>{const row=el('div',undefined,'afx-wf-actions');const finish=ok=>{signal?.removeEventListener('abort',abort);row.remove();ok?resolve():reject(Error('Workflow not dispatched'));};const abort=()=>finish(false);row.append(button('Approve & send to Aethi',()=>finish(true)),button('Cancel',()=>finish(false)));host.append(row);signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();});
}
async function wait(api,host,id,signal,status){
 let last='';
 while(host.isConnected&&!signal?.aborted){const d=await api('/status?id='+encodeURIComponent(id),undefined,signal),w=d.workflow;const snapshot=JSON.stringify(w);if(snapshot!==last){const open=[...host.querySelectorAll('details')].map(x=>x.open);render(host,w,api);[...host.querySelectorAll('details')].forEach((x,i)=>{if(i<open.length)x.open=open[i];});last=snapshot;}status?.('Aethi · '+w.status);if(terminal.has(w.status))return w;await delay(2000,signal);}
 throw Error('Stopped waiting; reopen from Workflows to check the actual state.');
}
async function run({host,goal,history,attachment={},provider,headers,signal,status}){
 const api=client(headers),shell=el('article',undefined,'afx-workflow-console');shell.setAttribute('aria-live','polite');host.append(shell);shell.append(el('p','Getting available device capabilities…'));
 const {devices}=await api('/devices',undefined,signal),active=devices;
 if(!active.length){shell.replaceChildren(el('p','No registered workflow-capable Aethi. Pair and connect the updated Aethi at least once to publish its tools.'));throw Error('No registered workflow-capable Aethi');}
 const device=await choose(active,signal);
 if(Date.now()-device.last_seen>=90000) shell.append(el('p','Device offline. You can save the recipe now; dispatched tasks expire after one hour if unclaimed.'));
 if(!confirm('Send your task, recent chat and '+(attachment.attachments?.length||0)+' extracted documents / '+(attachment.vision_images?.length||0)+' reference images to AethexFlow AI for planning? Original browser files are not copied to Aethi. No local execution until you approve.'))throw Error('Planning declined');
 shell.replaceChildren(el('p','AethexFlow is planning with '+device.tools.length+' available tools…'));status?.('Planning workflow…');
 const plan=await api('/plan',{goal,history,deviceId:device.id,provider,consent:true,...attachment},signal);
 if(plan.needsInput){shell.replaceChildren(el('p',plan.question));return {needsInput:true,question:plan.question,console:shell};}
 const w=plan.workflow;render(shell,w,api);const receipt=plan.attachmentReceipt;if(receipt&&(receipt.documents.length||receipt.images))shell.append(el('p','Planning input: '+receipt.documents.map(d=>d.name+' · '+d.characters+' chars'+(d.truncated?' (selected context)':'')).concat(receipt.images?[receipt.images+' reference image(s)']:[]).join(' | ')));status?.('Review workflow');
 await review(shell,signal);
 const dispatched=await api('/dispatch',{id:w.id,confirmed:true},signal);
 try{const final=await wait(api,shell,w.id,signal,status);return {workflow:final,console:shell};}
 finally{if(signal?.aborted)void fetch('/api/v1/aethi/tasks/cancel',{method:'POST',credentials:'same-origin',headers:headers(),body:JSON.stringify({taskId:dispatched.taskId})}).catch(()=>{});}
}
async function runExplicit({host,goal,steps,headers,signal,status}){
 const api=client(headers),shell=el('article',undefined,'afx-workflow-console');host.replaceChildren(shell);shell.setAttribute('aria-live','polite');
 shell.append(el('p','Finding a paired Aethi with the required local tools…'));
 const {devices}=await api('/devices',undefined,signal);
 const eligible=devices.filter(d=>steps.every(s=>d.tools.some(t=>t.action===s.action&&t.fields.every(f=>typeof s[f]==='string'))));
 if(!eligible.length){shell.replaceChildren(el('p','No compatible device. Install the required local tool pack in Aethi, choose its project folder, and reconnect.'));throw Error('No compatible registered Aethi');}
 const device=await choose(eligible,signal);
 if(signal?.aborted)throw Error('Cancelled');
 if(!confirm('Send the exact local workflow parameters to your paired Aethi? Media and other original files remain on your device. Review the operations before dispatch.'))throw Error('Draft cancelled');
 const d=await api('/draft',{goal,steps,deviceId:device.id,consent:true},signal),w=d.workflow;
 render(shell,w,api);status?.('Review local workflow');await review(shell,signal);
 const dispatched=await api('/dispatch',{id:w.id,confirmed:true},signal);
 try{return {workflow:await wait(api,shell,w.id,signal,status),console:shell};}
 finally{if(signal?.aborted){void api('/stop',{id:w.id}).catch(()=>{});}}
}
async function history({headers,host}){
 const api=client(headers),panel=el('article',undefined,'afx-workflow-console');host.append(panel);panel.append(el('p','Loading workflows…'));try{const d=await api('');panel.replaceChildren(el('strong','Your workflows'),button('My saved recipes',()=>{void recipes({headers,host:panel});}));if(!d.workflows.length)panel.append(el('p','No workflows saved.'));for(const w of d.workflows){const b=button(w.goal+' · '+w.status,async()=>{b.disabled=true;try{const detail=await api('/status?id='+encodeURIComponent(w.id));render(panel,detail.workflow,api);if(detail.workflow.status==='draft'){panel.append(button('Approve & send to Aethi',async()=>{if(!confirm('Send this saved workflow to Aethi?'))return;try{await api('/dispatch',{id:w.id,confirmed:true});await wait(api,panel,w.id,undefined);}catch(e){panel.append(el('p',e.message));}}));}else if(!terminal.has(detail.workflow.status))await wait(api,panel,w.id,undefined);}catch(e){panel.append(el('p',e.message));}finally{b.disabled=false;}});panel.append(b);}}catch(e){panel.replaceChildren(el('p',e.message));}
}
async function recipes({headers,host}){
 const api=client(headers);host.replaceChildren(el('p','Loading your recipes…'));
 try{const data=await api('/recipes');host.replaceChildren(el('strong','My recipes'));
 if(!data.recipes.length)host.append(el('p','No recipes yet. Tasks generated by AI will appear here.'));
 for(const r of data.recipes){const item=el('section',undefined,'afx-wf-recipe');item.append(el('strong',r.goal||'Unavailable recipe'),el('p',r.unavailable?r.error:(r.verifiedAt?'Previously verified on Aethi':'Saved · not yet verified')+' · '+(r.lastResult||'planned')));
 if(!r.unavailable){const d=el('details'),editor=el('textarea');editor.value=JSON.stringify(r.steps,null,2);editor.rows=10;editor.setAttribute('aria-label','Recipe steps and parameters');d.append(el('summary','View / edit recipe code & steps'),editor);item.append(d);item.append(button('Run on Aethi',async()=>{try{const {devices}=await api('/devices');const active=devices;if(!active.length)throw Error('Connect your Aethi first.');const dev=await choose(active);const {workflow:w}=await api('/recipes/reuse',{id:r.id,deviceId:dev.id,steps:JSON.parse(editor.value)});const console=el('article',undefined,'afx-workflow-console');item.append(console);render(console,w,api);await review(console);await api('/dispatch',{id:w.id,confirmed:true});await wait(api,console,w.id);}catch(e){item.append(el('p',e.message));}}));}
 item.append(button('Remove from my profile',async()=>{if(!confirm('Remove your saved copy?'))return;try{await api('/recipes/delete',{id:r.id});item.remove();}catch(e){item.append(el('p',e.message));}}));host.append(item);}
 }catch(e){host.replaceChildren(el('p',e.message));}
}
window.AFXWorkflows={run,runExplicit,history,recipes};
})();
