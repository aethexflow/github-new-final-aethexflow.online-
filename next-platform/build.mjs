import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));process.chdir(root);
function run(...args){const r=spawnSync(process.execPath,args,{stdio:'inherit'});if(r.status!==0)process.exit(r.status||1);}
for(const f of ['next-platform/control.ts','next-platform/deploy.mjs','platform/gateway/public/afx/file-packets.mjs','platform/gateway/public/afx/packet-ui.mjs','platform/gateway/public/afx/chat-format.js','platform/gateway/public/afx/workspace.js'])run('--check',f);
const tmp=mkdtempSync(path.join(os.tmpdir(),'afx-syntax-'));try{for(const f of ['platform/gateway/public/index.html','platform/owner-admin/public/index.html']){const html=readFileSync(f,'utf8');for(const [i,m] of [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].entries()){if(!m[1].trim())continue;const name=path.join(tmp,i+'.mjs');writeFileSync(name,m[1]);run('--check',name);}}}finally{rmSync(tmp,{recursive:true,force:true});}
run('--experimental-strip-types','--test','next-platform/integration.test.mjs','next-platform/domain-config.test.mjs');

for(const script of ['check.mjs','check-attachments.mjs','check-consolidated.mjs','check-release-clean.mjs']){const r=spawnSync(process.execPath,['--experimental-strip-types','scripts/'+script],{cwd:path.join(root,'platform'),stdio:'inherit'});if(r.status!==0)process.exit(r.status||1);}
