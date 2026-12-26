import {existsSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url)), platform=path.join(root,'platform');
const manifest=JSON.parse(readFileSync(path.join(platform,'package.json'),'utf8'));
const installed=Object.entries({...manifest.dependencies,...manifest.devDependencies}).every(([name,version])=>{
 try{return JSON.parse(readFileSync(path.join(platform,'node_modules',name,'package.json'),'utf8')).version===version;}catch{return false;}
});
function run(command,args,cwd=platform){
 const result=spawnSync(command,args,{cwd,stdio:'inherit',env:process.env});
 if(result.error)throw result.error;
 if(result.status!==0)throw Error('Dependency preparation failed (exit '+result.status+')');
}
if(!installed){
 const cli=process.env.npm_execpath;
 const args=[existsSync(path.join(platform,'package-lock.json'))?'ci':'install','--no-audit','--no-fund'];
 if(cli&&existsSync(cli))run(process.execPath,[cli,...args]);
 else if(process.platform==='win32')run('cmd.exe',['/d','/c','npm',...args]);
 else run('npm',args);
}
run(process.execPath,[path.join(platform,'scripts/prepare-pdf.mjs')]);
