import { scryptSync, timingSafeEqual } from 'node:crypto';
import { ensureChatTable } from './chat-history.ts';
export const OWNER_UID='afx_owner_private_v1';
const scopeOK=(env:any,uid:string)=>(env.AFX_OWNER_MODE==='true')===(uid===OWNER_UID);
const COOKIE='__Host-afx_session';
const DAYS=30;
const bytes=(s:string)=>Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16));
const hex=(a:ArrayBuffer|Uint8Array)=>Array.from(a instanceof Uint8Array?a:new Uint8Array(a),b=>b.toString(16).padStart(2,'0')).join('');
const validHex=(v:any,n:number)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
async function proof(r:Request,env:any,device:string,key:string){
 const ts=r.headers.get('X-Aethi-Time')||'',nonce=r.headers.get('X-Aethi-Nonce')||'',sig=r.headers.get('X-Aethi-Signature')||'';
 if(!/^\d{13}$/.test(ts)||Math.abs(Date.now()-Number(ts))>60000||!validHex(nonce,32)||!validHex(sig,128)||!validHex(key,64))return false;
 const u=new URL(r.url),digest=hex(await crypto.subtle.digest('SHA-256',await r.clone().arrayBuffer()));
 const msg=[r.method,u.pathname+u.search,device,ts,nonce,digest].join('\n');
 try{
  const pub=await crypto.subtle.importKey('raw',bytes(key),{name:'Ed25519'},false,['verify']);
  if(!await crypto.subtle.verify('Ed25519',pub,bytes(sig),new TextEncoder().encode(msg)))return false;
  await env.DB.prepare('DELETE FROM device_nonces WHERE expires_at<?').bind(Date.now()).run();
  const result=await env.DB.prepare('INSERT OR IGNORE INTO device_nonces(device_id,nonce,expires_at) VALUES(?,?,?) RETURNING nonce').bind(device,nonce,Date.now()+120000).first();
  return !!result;
 }catch{return false;}
}
const allowedLocal=new Set(['/api/agent/run','/api/files/inspect','/api/media/start','/api/screen/inspect','/api/agent/stop','/api/agent/proactive','/api/local/status','/api/dependencies/install','/api/history/workflows']);
async function ticketMAC(env:any,token:string){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.AF_RATE_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('aethi-local-v1:'+token)));
}

const rnd=(n=32)=>Array.from(crypto.getRandomValues(new Uint8Array(n)),b=>b.toString(16).padStart(2,'0')).join('');
const hash=async(v:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,'0')).join('');
const reply=(data:any,status=200,cookie?:string)=>Response.json(data,{status,headers:{'cache-control':'no-store',...(cookie?{'set-cookie':cookie}:{})}});
const fail=(error:string,status=400)=>reply({ok:false,error},status);
const cookie=(token:string,age=DAYS*86400)=>COOKIE+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age;
const origin=(r:Request)=>r.headers.get('Origin')===new URL(r.url).origin;
export function cookieToken(r:Request){return (r.headers.get('Cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'';}
function passwordHash(password:string,salt:string){return scryptSync(password,salt,32,{N:32768,r:8,p:3,maxmem:48*1024*1024});}
function passwordOK(password:string,stored:string,salt:string){try{const bytes=Buffer.from(stored,'hex');return bytes.length===32&&timingSafeEqual(passwordHash(password,salt),bytes);}catch{return false;}}
const validPass=(p:any)=>typeof p==='string'&&p.length>=12&&p.length<=256;
const validName=(n:any)=>typeof n==='string'&&/^[a-z0-9][a-z0-9_.-]{2,39}$/.test(n);
type AccountIdentity={userId:string,kind:'browser'|'device',deviceId?:string};
// Request-local memoization only: a signed request consumes its nonce exactly once,
// even when both the isolated control Worker and the gateway authorize it.
const identities=new WeakMap<Request,{environment:any,result:Promise<AccountIdentity|null>}>();
export function accountIdentity(r:Request,env:any):Promise<AccountIdentity|null>{
 const entry=identities.get(r);if(entry?.environment===env)return entry.result;
 const result=verifyAccountIdentity(r,env);identities.set(r,{environment:env,result});return result;
}
async function verifyAccountIdentity(r:Request,env:any):Promise<AccountIdentity|null>{
  const token=cookieToken(r);
  if(token){
    if(!/^[a-f0-9]{64}$/.test(token)||(!['GET','HEAD'].includes(r.method)&&!origin(r)))return null;
    const row=await env.DB.prepare('SELECT user_id FROM account_sessions WHERE token_hash=? AND expires_at>?').bind(await hash(token),Date.now()).first();
    return row&&scopeOK(env,row.user_id)?{userId:row.user_id,kind:'browser'}:null;
  }
  const device=r.headers.get('X-Aethi-Device')||'',hardwareProof=r.headers.get('X-Aethi-Hardware')||'',secret=r.headers.get('X-User-Token')||'';
  if(!device||!/^dev_[a-f0-9]{32}$/.test(device)||!/^afxdev_[a-f0-9]{64}$/.test(secret)||!/^[a-f0-9]{64}$/.test(hardwareProof))return null;
  const row=await env.DB.prepare('SELECT d.user_id,k.public_key FROM account_devices d JOIN device_keys k ON k.device_id=d.id WHERE d.id=? AND d.hardware_hash=? AND d.token_hash=? AND d.revoked_at IS NULL AND d.expires_at>?').bind(device,hardwareProof,await hash(secret),Date.now()).first();
  return row&&scopeOK(env,row.user_id)&&row.user_id===r.headers.get('X-User-Id')&&await proof(r,env,device,row.public_key)?{userId:row.user_id,kind:'device',deviceId:device}:null;
}
async function newSession(env:any,userId:string){
  const token=rnd();await env.DB.prepare('DELETE FROM account_sessions WHERE user_id=? AND expires_at<?').bind(userId,Date.now()).run();await env.DB.prepare('INSERT INTO account_sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)').bind(await hash(token),userId,Date.now()+DAYS*86400000,Date.now()).run();return token;
}
export async function accountRoutes(r:Request,env:any,path:string):Promise<Response|null>{
  if(!path.startsWith('/api/account/')&&!['/api/aethi/enroll','/api/aethi/local-redeem'].includes(path))return null;
  const db=env.DB,now=Date.now();
  if(path==='/api/account/me'&&r.method==='GET'){
    const ident=await accountIdentity(r,env);if(!ident||ident.kind!=='browser')return reply({ok:true,account:null},200,cookieToken(r)?cookie('',0):undefined);
    const row=await db.prepare('SELECT username FROM accounts WHERE user_id=?').bind(ident.userId).first();
    return reply({ok:true,account:row?{username:row.username,userId:ident.userId}:null});
  }
  if(path==='/api/aethi/enroll'&&r.method==='POST'){
    const b:any=await r.json().catch(()=>null);
    if(!b||!/^[a-f0-9]{64}$/.test(b.grant||'')||!/^[a-f0-9]{64}$/.test(b.hardwareHash||'')||!validHex(b.publicKey,64))return fail('Invalid device enrollment');
    // Atomic one-use grant. An attacker cannot use a raw hardware identifier as a credential.
    const grant=await db.prepare('DELETE FROM device_grants WHERE token_hash=? AND expires_at>? AND (user_id = ?) = ? RETURNING user_id').bind(await hash(b.grant),now,OWNER_UID,env.AFX_OWNER_MODE==='true'?1:0).first();
    if(!grant)return fail('Pairing expired or already used',403);
    const token='afxdev_'+rnd(),id='dev_'+rnd(16);
    await db.batch([db.prepare('UPDATE account_devices SET revoked_at=? WHERE user_id=? AND hardware_hash=? AND revoked_at IS NULL').bind(now,grant.user_id,b.hardwareHash),db.prepare('INSERT INTO account_devices(id,user_id,hardware_hash,token_hash,created_at,expires_at) VALUES(?,?,?,?,?,?)').bind(id,grant.user_id,b.hardwareHash,await hash(token),now,now+DAYS*86400000),db.prepare('INSERT INTO device_keys(device_id,public_key) VALUES(?,?)').bind(id,b.publicKey)]);
    return reply({ok:true,userId:grant.user_id,userToken:token,deviceId:id});
  }
  if(path==='/api/aethi/local-redeem'&&r.method==='POST'){
    const ident=await accountIdentity(r,env);if(!ident||ident.kind!=='device')return fail('Verified device required',403);
    const b:any=await r.json().catch(()=>null),parts=typeof b?.ticket==='string'?b.ticket.split('.'):[];
    if(parts.length!==2||!validHex(parts[0],64)||!validHex(parts[1],64)||!allowedLocal.has(b?.action))return fail('Invalid ticket',403);
    const expected=await ticketMAC(env,parts[0]);if(!timingSafeEqual(bytes(expected),bytes(parts[1])))return fail('Invalid ticket signature',403);
    const row=await db.prepare('DELETE FROM local_tickets WHERE token_hash=? AND device_id=? AND user_id=? AND action=? AND expires_at>? AND EXISTS(SELECT 1 FROM account_sessions s WHERE s.token_hash=local_tickets.session_hash AND s.expires_at>?) RETURNING cipher_key,payload_hash').bind(await hash(parts[0]),ident.deviceId,ident.userId,b.action,now,now).first();
    return row?reply({ok:true,key:row.cipher_key,digest:row.payload_hash}):fail('Ticket expired, revoked or already consumed',403);
  }
  if(r.method==='POST'&&!origin(r))return fail('Same-origin request required',403);
  if(path==='/api/account/signup'||path==='/api/account/login'){
    if(r.method!=='POST')return fail('Method not allowed',405);
    const b:any=await r.json().catch(()=>null),name=typeof b?.username==='string'?b.username.trim().toLowerCase():'';
    if(name==='afx-owner-reserved'||!validName(name)||!validPass(b?.password))return fail('Username: 3–40 letters/numbers or ._-; password: 12–256 characters.');
    // Separate login-attempt bucket per pseudonymous account name; generic invalid-login message.
    const bucket='auth:'+await hash(name),window=Math.floor(now/60000);
    const hits=await db.prepare('INSERT INTO api_rate_windows(bucket,window,hits) VALUES(?,?,1) ON CONFLICT(bucket,window) DO UPDATE SET hits=hits+1 WHERE hits<5 RETURNING hits').bind(bucket,window).first();
    if(!hits)return fail('Too many attempts. Try again later.',429);
    if(path.endsWith('/signup')){
      let userId='ws_'+rnd(16),existing=false;
      const guestId=r.headers.get('X-User-Id')||'',guestToken=r.headers.get('X-User-Token')||'';
      if(guestId&&guestToken){
        const guest=await db.prepare('SELECT u.user_id FROM user_configs u LEFT JOIN accounts a ON a.user_id=u.user_id WHERE u.user_id=? AND u.token_hash=? AND a.user_id IS NULL').bind(guestId,await hash(guestToken)).first();
        if(guest){userId=guest.user_id;existing=true;}
      }
      const salt=rnd(16),digest=passwordHash(b.password,salt).toString('hex'),recovery=rnd(24),recoveryHash=await hash(recovery);
      try{
        const writes:any[]=[];
        if(existing)writes.push(db.prepare('UPDATE user_configs SET token_hash=? WHERE user_id=?').bind(await hash(rnd()),userId));
        else writes.push(db.prepare("INSERT INTO user_configs(user_id,token_hash,theme,environment,enabled_blocks_json,preferences_json) VALUES(?,?,'light','hybrid','[\"chat\",\"automation\",\"video-plan\",\"video-dub\",\"aethi-hub\"]','{}')").bind(userId,await hash(rnd())));
        writes.push(db.prepare('INSERT INTO accounts(user_id,username,password_hash,salt,recovery_hash,created_at) VALUES(?,?,?,?,?,?)').bind(userId,name,digest,salt,recoveryHash,now));
        await db.batch(writes);
      }catch{return fail('Unable to register this username',409);}
      return reply({ok:true,username:name,userId,recoveryCode:recovery},201,cookie(await newSession(env,userId)));
    }
    const row=await db.prepare('SELECT user_id,password_hash,salt FROM accounts WHERE username=?').bind(name).first();
    const good=passwordOK(b.password,row?.password_hash||'00'.repeat(32),row?.salt||'00'.repeat(16));
    if(!row||!good)return fail('Invalid username or password',401);
    return reply({ok:true,username:name,userId:row.user_id},200,cookie(await newSession(env,row.user_id)));
  }
  if(path==='/api/account/recover'&&r.method==='POST'){
    const b:any=await r.json().catch(()=>null),name=typeof b?.username==='string'?b.username.trim().toLowerCase():'';
    if(name==='afx-owner-reserved'||!validName(name)||!validPass(b?.password)||!/^[a-f0-9]{48}$/.test(b?.recoveryCode||''))return fail('Invalid recovery request');
    const salt=rnd(16),recovery=rnd(24),recoveryHash=await hash(recovery);
    const updated=await db.prepare('UPDATE accounts SET password_hash=?,salt=?,recovery_hash=? WHERE username=? AND recovery_hash=? RETURNING user_id').bind(passwordHash(b.password,salt).toString('hex'),salt,recoveryHash,name,await hash(b.recoveryCode)).first();
    if(!updated)return fail('Invalid recovery credentials',401);
    await db.batch([db.prepare('DELETE FROM account_sessions WHERE user_id=?').bind(updated.user_id),db.prepare('UPDATE account_devices SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').bind(now,updated.user_id),db.prepare('DELETE FROM device_grants WHERE user_id=?').bind(updated.user_id)]);
    return reply({ok:true,username:name,userId:updated.user_id,recoveryCode:recovery},200,cookie(await newSession(env,updated.user_id)));
  }
  const id=await accountIdentity(r,env);
  if(!id||id.kind!=='browser')return fail('Sign in to your AethexFlow account first',401);
  const uid=id.userId;
  if(path==='/api/account/recovery-rotate'&&r.method==='POST'){
    const b:any=await r.json().catch(()=>null);
    const bucket='recovery-rotate:'+uid,window=Math.floor(now/60000);
    const limit=await db.prepare('INSERT INTO api_rate_windows(bucket,window,hits) VALUES(?,?,1) ON CONFLICT(bucket,window) DO UPDATE SET hits=hits+1 WHERE hits<5 RETURNING hits').bind(bucket,window).first();
    if(!limit)return fail('Too many attempts. Try again later.',429);
    const row=await db.prepare('SELECT password_hash,salt FROM accounts WHERE user_id=?').bind(uid).first();
    if(!validPass(b?.password)||!row||!passwordOK(b.password,row.password_hash,row.salt))return fail('Password confirmation failed',403);
    const recovery=rnd(24);
    const changed=await db.prepare('UPDATE accounts SET recovery_hash=? WHERE user_id=? AND password_hash=? AND salt=? RETURNING user_id').bind(await hash(recovery),uid,row.password_hash,row.salt).first();
    if(!changed)return fail('Account changed. Sign in again.',409);
    return reply({ok:true,recoveryCode:recovery});
  }
  if(path==='/api/account/local-ticket'&&r.method==='POST'){
    const b:any=await r.json().catch(()=>null);
    if(!allowedLocal.has(b?.action)||!validHex(b?.digest,64)||typeof b?.deviceId!=='string')return fail('Invalid local operation');
    const device=await db.prepare('SELECT d.id FROM account_devices d JOIN device_keys k ON k.device_id=d.id WHERE d.id=? AND d.user_id=? AND d.revoked_at IS NULL AND d.expires_at>?').bind(b.deviceId,uid,now).first();
    if(!device)return fail('Pair a verified device with this account',403);
    const token=rnd(),key=rnd();
    await db.batch([db.prepare('DELETE FROM local_tickets WHERE expires_at<?').bind(now),db.prepare('INSERT INTO local_tickets(token_hash,user_id,device_id,session_hash,action,payload_hash,cipher_key,expires_at) VALUES(?,?,?,?,?,?,?,?)').bind(await hash(token),uid,b.deviceId,await hash(cookieToken(r)),b.action,b.digest,key,now+120000)]);
    return reply({ok:true,ticket:token+'.'+await ticketMAC(env,token),key});
  }
  if(path==='/api/account/devices'&&r.method==='GET'){
    const rows=await db.prepare('SELECT d.id,d.created_at,d.expires_at,p.last_seen FROM account_devices d JOIN device_keys k ON k.device_id=d.id LEFT JOIN aethi_device_presence p ON p.device_id=d.id WHERE d.user_id=? AND d.revoked_at IS NULL AND d.expires_at>? ORDER BY d.created_at DESC').bind(uid,now).all();
    return reply({ok:true,devices:rows.results||[]});
  }
  if(path==='/api/account/device-grant'&&r.method==='POST'){
    const grant=rnd();await db.batch([db.prepare('DELETE FROM device_grants WHERE user_id=? OR expires_at<?').bind(uid,now),db.prepare('INSERT INTO device_grants(token_hash,user_id,expires_at) VALUES(?,?,?)').bind(await hash(grant),uid,now+120000)]);
    return reply({ok:true,grant,userId:uid});
  }
  if(path==='/api/account/device-revoke'&&r.method==='POST'){
    const b:any=await r.json().catch(()=>null);
    await db.prepare('UPDATE account_devices SET revoked_at=? WHERE id=? AND user_id=?').bind(now,String(b?.deviceId||''),uid).run();
    return reply({ok:true});
  }
  if(path==='/api/account/logout'&&r.method==='POST'){
    await db.prepare('DELETE FROM account_sessions WHERE token_hash=?').bind(await hash(cookieToken(r))).run();
    return reply({ok:true},200,cookie('',0));
  }
  if(path==='/api/account/logout-all'&&r.method==='POST'){
    await db.batch([db.prepare('DELETE FROM account_sessions WHERE user_id=?').bind(uid),db.prepare('UPDATE account_devices SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').bind(now,uid),db.prepare('DELETE FROM device_grants WHERE user_id=?').bind(uid)]);
    return reply({ok:true},200,cookie('',0));
  }
  if(path==='/api/account/delete'&&r.method==='POST'){
    const b:any=await r.json().catch(()=>null);
    const row=await db.prepare('SELECT password_hash,salt FROM accounts WHERE user_id=?').bind(uid).first();
    if(!validPass(b?.password)||!row||!passwordOK(b.password,row.password_hash,row.salt))return fail('Password confirmation failed',403);
    await db.batch([db.prepare('DELETE FROM device_nonces WHERE device_id IN (SELECT id FROM account_devices WHERE user_id=?)').bind(uid),db.prepare('DELETE FROM device_keys WHERE device_id IN (SELECT id FROM account_devices WHERE user_id=?)').bind(uid)]);
    await ensureChatTable(env);
    await db.prepare('CREATE TABLE IF NOT EXISTS af_generations(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,kind TEXT NOT NULL,created INTEGER NOT NULL)').run();
    await db.prepare('DELETE FROM aethi_recipe_templates WHERE source_user_id=?').bind(uid).run();
    await db.batch(['aethi_recipe_runs','aethi_profile_recipes','aethi_workflow_live','aethi_workflow_events','aethi_workflows','aethi_capabilities','af_generations','chat_message_threads_v2','chat_threads_v2','chat_history_v1','local_tickets','account_sessions','account_devices','device_grants','aethi_tasks','bot_runs','accounts','user_configs'].map(table=>db.prepare('DELETE FROM '+table+' WHERE user_id=?').bind(uid)));
    return reply({ok:true},200,cookie('',0));
  }
  return fail('Account endpoint not found',404);
}
