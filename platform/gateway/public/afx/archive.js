window.AFArchive=(()=>{
 let db,active,dialog;
 const titles=new Map(),node=(type,text)=>{const e=document.createElement(type);e.textContent=text;return e};
 function open(){
  if(!db)db=new Promise((resolve,reject)=>{
   const r=indexedDB.open('AethexFlow-Device-Archive',1);
   r.onupgradeneeded=()=>{r.result.createObjectStore('messages',{keyPath:['user','thread','id']});r.result.createObjectStore('keys')};
   r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  });
  return db;
 }
 async function run(store,fn,mode='readonly'){
  const database=await open();
  return new Promise((resolve,reject)=>{
   const t=database.transaction(store,mode),r=fn(t.objectStore(store));
   t.oncomplete=()=>resolve(r?.result);t.onabort=()=>reject(t.error);
  });
 }
 async function key(user){
  const existing=await run('keys',s=>s.get(user));if(existing)return existing;
  const k=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  try{await run('keys',s=>s.add(k,user),'readwrite');return k}catch{return run('keys',s=>s.get(user))}
 }
 const range=(u,t)=>IDBKeyRange.bound(t?[u,t]:[u],t?[u,t,[]]:[u,[]]);
 const params=(user,thread,id,iv)=>({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(JSON.stringify([user,thread,id]))});
 async function copy(user,thread,items){
  if(!items.length)return true;
  if(!user||user==='afx.chat.none')return false;
  try{
   const k=await key(user);
   const rows=await Promise.all(items.map(async x=>{
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const plain=JSON.stringify({title:titles.get(user+'|'+thread),role:x.role,content:x.content,time:x.time,pinned:x.pinned,model:x.model});
    return {user,thread,id:x.id,iv,data:await crypto.subtle.encrypt(params(user,thread,x.id,iv),k,new TextEncoder().encode(plain))};
   }));
   await run('messages',s=>rows.forEach(r=>s.put(r)),'readwrite');return true;
  }catch{return false}
 }
 const erase=(u,t)=>run('messages',s=>s.delete(range(u,t)),'readwrite');
 function button(text,fn){const b=node('button',text);b.type='button';b.onclick=fn;return b}
 async function view(u){
  dialog?.remove();const d=dialog=document.createElement('dialog');d.id='afSaved';
  const search=node('input','');search.placeholder='Search saved messages';
  const list=node('div','Loading…');
  d.append(button('Close',()=>d.close()),node('h2','On this device'),node('p','Opened and sent conversations stay here after cloud expiry. Clearing site data removes these copies.'),search,list);
  document.body.append(d);d.showModal();
  try{
   const k=await key(u),rows=await run('messages',s=>s.getAll(range(u)));
   const messages=await Promise.all(rows.map(async r=>({...JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(params(u,r.thread,r.id,r.iv),k,r.data))),thread:r.thread})));
   if(active!==u||!d.isConnected)return;
   messages.sort((a,b)=>a.time-b.time);
   const draw=()=>{
    list.replaceChildren();
    for(const thread of new Set(messages.map(m=>m.thread).reverse())){
     const group=messages.filter(m=>m.thread===thread),title=group.at(-1).title||group[0].content.slice(0,50);
     const hits=group.filter(m=>(title+' '+m.content).toLowerCase().includes(search.value.toLowerCase()));if(!hits.length)continue;
     const detail=document.createElement('details');detail.append(node('summary',title+' · '+new Date(group.at(-1).time).toLocaleDateString()));
     for(const m of hits)detail.append(node('strong',m.role),node('p',m.content));
     detail.append(button('Export JSON',()=>{const a=node('a','');a.href=URL.createObjectURL(new Blob([JSON.stringify(group,null,2)],{type:'application/json'}));a.download='Aethi-'+thread+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)}),button('Remove device copy',async()=>{if(confirm('Remove this browser copy? Opening a cloud chat will save it again.')){await erase(u,thread);detail.remove()}}));
     list.append(detail);
    }
    if(!list.childNodes.length)list.textContent='No saved messages found.';
   };search.oninput=draw;draw();
  }catch{list.textContent='Unable to read this browser’s archive.'}
 }
 function reset(){active=null;dialog?.remove();titles.clear();document.getElementById('afHistory')?.replaceChildren()}
 function sidebar(u,threads,select,create){
  if(!select.isConnected||u==='afx.chat.none')return;
  active=u;const host=document.getElementById('afHistory');
  host.replaceChildren(node('strong','History'),button('+ New conversation',()=>create.click()),button('On this device',()=>view(u)));
  for(const t of threads){
   titles.set(u+'|'+t.id,t.title);
   const b=button(t.title,()=>{if(!select.disabled){select.value=t.id;select.dispatchEvent(new Event('change'))}});
   if(select.value===t.id)b.setAttribute('aria-current','true');host.append(b);
  }
 }
 return {copy,sidebar,erase,reset};
})();
