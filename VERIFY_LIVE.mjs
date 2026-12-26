import fs from 'node:fs';
const expectedVersion=JSON.parse(fs.readFileSync(new URL('./platform/package.json',import.meta.url),'utf8')).version;
const siteOnly=process.argv.includes('--site-only');
const [site='https://aethexflow.online',admin='https://admin.aethexflow.online']=process.argv.slice(2).filter(x=>x!=='--site-only');
const url=(base,p)=>new URL(p,base).href;
const status=[];
async function json(label,base,p,valid){try{const r=await fetch(url(base,p),{cache:'no-store',signal:AbortSignal.timeout(15000),redirect:'error'});const d=await r.json();const ok=r.ok&&valid(d);status.push(ok);console.log(label,ok?'PASS':'FAIL',r.status,JSON.stringify(d));}catch(e){status.push(false);console.log(label,'FAIL',e.message);}}
await json('Gateway',site,'/api/health',d=>d.ok===true&&d.version===expectedVersion&&d.d1===true&&d.kv===true&&d.r2===true);
await json('Configured AI',site,'/api/health',d=>d.ai===true);
await json('Owner Worker',admin,'/owner/health',d=>d.ok===true&&d.service==='aethexflow-owner-admin');
if(!siteOnly)try{const r=await fetch(url(site,'/api/bridge/download'),{method:'HEAD',cache:'no-store',signal:AbortSignal.timeout(15000),redirect:'error'});const ok=r.ok&&Number(r.headers.get('content-length'))>0;status.push(ok);console.log('Aethi download',ok?'PASS':'FAIL',r.status,'bytes',r.headers.get('content-length'));}catch(e){status.push(false);console.log('Aethi download FAIL',e.message);}
console.log('These are endpoint checks, not proof of AI inference or Windows device execution. Complete the account, pair and actual file task checks in START_HERE.md.');
if(status.some(x=>!x))process.exitCode=1;
