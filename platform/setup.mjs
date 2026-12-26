// Forward to the single isolated deploy pipeline; no legacy Worker target.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),args=['run',process.argv.includes('--check')?'build':'deploy'];
const r=process.platform==='win32'?spawnSync('cmd.exe',['/d','/c','npm',...args],{cwd:root,stdio:'inherit'}):spawnSync('npm',args,{cwd:root,stdio:'inherit'});
if(r.error)throw r.error;process.exit(r.status??1);
