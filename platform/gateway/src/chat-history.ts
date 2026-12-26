// Temporary account/workspace chat archive. No attachments, raw prompts in logs or plaintext storage.
const HOUR=3600000;
export function chatRetentionHours(env:any){
 const value=Number(env.AF_CHAT_TTL_HOURS??24);
 return Number.isSafeInteger(value)&&value>0&&value<=Number.MAX_SAFE_INTEGER/HOUR/2?value:24;
}
const enc=new TextEncoder(),dec=new TextDecoder();
const b64=(b:Uint8Array)=>{let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s);};
const un64=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const response=(body:any,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
const fail=(error:string,status=400)=>response({ok:false,error},status);
const validId=(s:any)=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
export async function ensureChatTable(env:any){
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS chat_history_v1 (\n  user_id TEXT NOT NULL, message_id TEXT NOT NULL, created_at INTEGER NOT NULL,\n  expires_at INTEGER NOT NULL, pinned INTEGER NOT NULL DEFAULT 0,\n  iv TEXT NOT NULL, ciphertext TEXT NOT NULL,\n  PRIMARY KEY(user_id,message_id)\n)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS chat_history_user_time ON chat_history_v1(user_id,created_at,message_id)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS chat_history_expiry ON chat_history_v1(expires_at)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS chat_threads_v2 (user_id TEXT NOT NULL, thread_id TEXT NOT NULL, updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, title_iv TEXT NOT NULL, title_cipher TEXT NOT NULL, PRIMARY KEY(user_id,thread_id))"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS chat_threads_v2_expiry ON chat_threads_v2(expires_at)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS chat_message_threads_v2 (user_id TEXT NOT NULL, message_id TEXT NOT NULL, thread_id TEXT NOT NULL, PRIMARY KEY(user_id,message_id))"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS chat_message_threads_v2_lookup ON chat_message_threads_v2(user_id,thread_id,message_id)")
  ]);
}
export async function purgeChatHistory(env:any){
 await ensureChatTable(env);const now=Date.now();await env.DB.batch([
 env.DB.prepare('DELETE FROM chat_history_v1 WHERE expires_at<=?').bind(now),
 env.DB.prepare('DELETE FROM chat_threads_v2 WHERE expires_at<=?').bind(now),
 env.DB.prepare('DELETE FROM chat_message_threads_v2 WHERE NOT EXISTS(SELECT 1 FROM chat_history_v1 h WHERE h.user_id=chat_message_threads_v2.user_id AND h.message_id=chat_message_threads_v2.message_id)')
 ]);
}
async function historyKey(env:any,uid:string){
  const secret=env.AF_CHAT_HISTORY_SECRET||env.AF_RATE_SECRET;
  if(typeof secret!=='string'||secret.length<32)throw Error('Encryption not configured');
  const material=await crypto.subtle.importKey('raw',enc.encode(secret),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode('aethexflow-chat-history-v1'),info:enc.encode(uid)},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
const aad=(uid:string,id:string,created:number,expires:number)=>enc.encode(JSON.stringify([uid,id,created,expires]));
const threadAAD=(uid:string,id:string)=>enc.encode(JSON.stringify(['thread-title-v2',uid,id]));
const validThread=(id:any)=>id==='inbox'||validId(id);
async function titleCipher(key:CryptoKey,uid:string,id:string,title:string){
 const iv=crypto.getRandomValues(new Uint8Array(12));const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:threadAAD(uid,id)},key,enc.encode(title));return [b64(iv),b64(new Uint8Array(ciphertext))];
}
async function decodeTitle(key:CryptoKey,uid:string,row:any){
 return dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(row.title_iv),additionalData:threadAAD(uid,row.thread_id)},key,un64(row.title_cipher)));
}
const threadPredicate="COALESCE((SELECT t.thread_id FROM chat_message_threads_v2 t WHERE t.user_id=chat_history_v1.user_id AND t.message_id=chat_history_v1.message_id),'inbox')=?";

export async function chatHistory(request:Request,env:any,uid:string){
  if(request.headers.get('X-Chat-Workspace')!==uid)return fail('Workspace changed; reload chat',409);
  if(request.method==='POST'&&request.headers.get('Origin')!==new URL(request.url).origin)return fail('Same-origin request required',403);
  if(!['GET','POST'].includes(request.method))return fail('Method not allowed',405);
  try{
    await ensureChatTable(env);
    const now=Date.now(),TTL=chatRetentionHours(env)*HOUR;
    await env.DB.batch([env.DB.prepare('DELETE FROM chat_history_v1 WHERE user_id=? AND expires_at<=?').bind(uid,now),env.DB.prepare('DELETE FROM chat_message_threads_v2 WHERE user_id=? AND NOT EXISTS(SELECT 1 FROM chat_history_v1 h WHERE h.user_id=chat_message_threads_v2.user_id AND h.message_id=chat_message_threads_v2.message_id)').bind(uid)]);
    const url=new URL(request.url),thread=url.searchParams.get('thread')||'inbox';
    if(!validThread(thread))return fail('Invalid conversation');
    const key=await historyKey(env,uid);
    if(request.method==='GET'&&url.searchParams.get('view')==='threads'){
      const {results}=await env.DB.prepare('SELECT * FROM chat_threads_v2 WHERE user_id=? AND expires_at>? ORDER BY updated_at DESC LIMIT 200').bind(uid,now).all();
      const threads=[{id:'inbox',title:'Previous chats',updatedAt:0}];
      for(const row of results){const item={id:row.thread_id,title:await decodeTitle(key,uid,row),updatedAt:row.updated_at};if(row.thread_id==='inbox')threads[0]=item;else threads.push(item);}
      return response({ok:true,threads,retentionHours:chatRetentionHours(env)});
    }
    if(request.method==='GET'){
      if(thread!=='inbox'&&!await env.DB.prepare('SELECT 1 FROM chat_threads_v2 WHERE user_id=? AND thread_id=? AND expires_at>?').bind(uid,thread,now).first())return fail('Conversation expired or deleted',404);
      const after=url.searchParams.get('after'),id=url.searchParams.get('id')||'';
      const start=after===null?0:Number(after);
      if(!Number.isSafeInteger(start)||start<0||(after!==null&&!validId(id)))return fail('Invalid history cursor');
      const {results}=await env.DB.prepare('SELECT * FROM chat_history_v1 WHERE user_id=? AND expires_at>? AND '+threadPredicate+' AND (created_at>? OR (created_at=? AND message_id>?)) ORDER BY created_at,message_id LIMIT 40').bind(uid,now,thread,start,start,id).all();
      const messages=[];
      for(const row of results){
        const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(row.iv),additionalData:aad(uid,row.message_id,row.created_at,row.expires_at)},key,un64(row.ciphertext));
        messages.push({...JSON.parse(dec.decode(plain)),id:row.message_id,time:row.created_at,pinned:!!row.pinned});
      }
      const last=results.at(-1);
      return response({ok:true,messages,retentionHours:chatRetentionHours(env),next:results.length===40?{after:last.created_at,id:last.message_id}:null});
    }
    const body:any=await request.json().catch(()=>null);
    if(!body||typeof body!=='object')return fail('Invalid request');
    if(body.action==='create'||body.action==='rename'){
      if(typeof body.title!=='string'||!body.title.trim()||body.title.length>100)return fail('Conversation title must be 1–100 characters');
      const id=body.action==='create'?crypto.randomUUID():thread;
      const [iv,cipher]=await titleCipher(key,uid,id,body.title.trim());
      if(body.action==='create'){
        await env.DB.prepare('DELETE FROM chat_threads_v2 WHERE user_id=? AND expires_at<=?').bind(uid,now).run();
        const row=await env.DB.prepare('INSERT INTO chat_threads_v2(user_id,thread_id,updated_at,expires_at,title_iv,title_cipher) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM chat_threads_v2 WHERE user_id=? AND expires_at>?)<199 RETURNING thread_id').bind(uid,id,now,now+TTL,iv,cipher,uid,now).first();
        if(!row)return fail('Conversation archive is full; delete a conversation first',409);
      }else if(id==='inbox'){
        await env.DB.prepare('INSERT INTO chat_threads_v2(user_id,thread_id,updated_at,expires_at,title_iv,title_cipher) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,thread_id) DO UPDATE SET title_iv=excluded.title_iv,title_cipher=excluded.title_cipher,expires_at=MAX(expires_at,excluded.expires_at)').bind(uid,id,now,now+TTL,iv,cipher).run();
      }else{
        const row=await env.DB.prepare('UPDATE chat_threads_v2 SET title_iv=?,title_cipher=? WHERE user_id=? AND thread_id=? AND expires_at>? RETURNING thread_id').bind(iv,cipher,uid,id,now).first();if(!row)return fail('Conversation expired or deleted',404);
      }
      return response({ok:true,id,title:body.title.trim()});
    }
    if(body.action==='clear'||body.action==='delete'){
      await env.DB.batch([
        env.DB.prepare('DELETE FROM chat_history_v1 WHERE user_id=? AND '+threadPredicate).bind(uid,thread),
        env.DB.prepare('DELETE FROM chat_message_threads_v2 WHERE user_id=? AND thread_id=?').bind(uid,thread),
        ...(body.action==='delete'?[env.DB.prepare('DELETE FROM chat_threads_v2 WHERE user_id=? AND thread_id=?').bind(uid,thread)]:[])
      ]);
      return response({ok:true});
    }
    if(thread!=='inbox'&&!await env.DB.prepare('SELECT 1 FROM chat_threads_v2 WHERE user_id=? AND thread_id=? AND expires_at>?').bind(uid,thread,now).first())return fail('Conversation expired or deleted',404);
    if(!validId(body.id))return fail('Invalid message ID');
    if(body.action==='pin'){
      const row=await env.DB.prepare('UPDATE chat_history_v1 SET pinned=? WHERE user_id=? AND message_id=? AND expires_at>? AND '+threadPredicate+' RETURNING message_id').bind(body.pinned===true?1:0,uid,body.id,now,thread).first();if(!row)return fail('Message expired or deleted',404);
      return response({ok:true});
    }
    if(body.action!=='append'||!['user','assistant'].includes(body.role)||typeof body.content!=='string'||(body.model!==undefined&&typeof body.model!=='string'))return fail('Invalid message');
    const created=Math.min(now,Number(body.time));
    if(!Number.isSafeInteger(created)||created<=now-TTL)return fail('Message expired',410);
    const expires=created+TTL;
    const plain=enc.encode(JSON.stringify({role:body.role,content:body.content,...(body.model?{model:body.model}:{})}));
    if(plain.length>220000)return fail('Message too large for archive',413);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(uid,body.id,created,expires)},key,plain);
    const args=[uid,body.id,created,expires,body.pinned===true?1:0,b64(iv),b64(new Uint8Array(cipher))];
    if(thread==='inbox'){
      await env.DB.batch([
        env.DB.prepare('INSERT OR IGNORE INTO chat_history_v1(user_id,message_id,created_at,expires_at,pinned,iv,ciphertext) VALUES(?,?,?,?,?,?,?)').bind(...args),
        env.DB.prepare('UPDATE chat_threads_v2 SET updated_at=?,expires_at=MAX(expires_at,?) WHERE user_id=? AND thread_id=?').bind(now,expires,uid,thread)
      ]);
    }else{
      const results=await env.DB.batch([
        env.DB.prepare('INSERT OR IGNORE INTO chat_message_threads_v2(user_id,message_id,thread_id) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM chat_threads_v2 WHERE user_id=? AND thread_id=? AND expires_at>?) AND NOT EXISTS(SELECT 1 FROM chat_history_v1 WHERE user_id=? AND message_id=?)').bind(uid,body.id,thread,uid,thread,now,uid,body.id),
        env.DB.prepare('INSERT OR IGNORE INTO chat_history_v1(user_id,message_id,created_at,expires_at,pinned,iv,ciphertext) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM chat_message_threads_v2 WHERE user_id=? AND message_id=? AND thread_id=?) AND EXISTS(SELECT 1 FROM chat_threads_v2 WHERE user_id=? AND thread_id=? AND expires_at>?)').bind(...args,uid,body.id,thread,uid,thread,now),
        env.DB.prepare('UPDATE chat_threads_v2 SET updated_at=?,expires_at=MAX(expires_at,?) WHERE user_id=? AND thread_id=? AND expires_at>?').bind(now,expires,uid,thread,now)
      ]);
      if(!results[2].meta.changes)return fail('Conversation expired or deleted',404);
    }
    const stored=await env.DB.prepare('SELECT message_id FROM chat_history_v1 WHERE user_id=? AND message_id=? AND '+threadPredicate).bind(uid,body.id,thread).first();
    return stored?response({ok:true}):fail('Message belongs to another conversation',409);
  }catch{return fail('Encrypted chat archive unavailable',503);}
}
