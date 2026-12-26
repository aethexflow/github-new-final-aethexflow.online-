import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url)), dir=path.join(root,'aethi-desktop');
const venv=path.join(dir,'.venv'), vpython=path.join(venv,process.platform==='win32'?'Scripts/python.exe':'bin/python');
const options={cwd:root,stdio:'inherit'};
function run(cmd,args,env=process.env){const r=spawnSync(cmd,args,{...options,env});if(r.error)throw r.error;if(r.status!==0)process.exit(r.status||1);}
const valid=(cmd,args=[])=>spawnSync(cmd,[...args,'-c','import sys; assert sys.version_info >= (3,10)'],{stdio:'ignore'}).status===0;
const explicit=process.env.AETHI_TEST_PYTHON;
let python=explicit;
if(explicit&&!valid(explicit))throw Error('AETHI_TEST_PYTHON is not a valid Python 3.10+ interpreter.');
if(!python){
 if(!existsSync(vpython)){
  const candidates=process.platform==='win32'?[['py','-3'],['python']]:[['python3'],['python']];
  const selected=candidates.find(([c,...a])=>valid(c,a));if(!selected)throw Error('Install Python 3.10+ first.');
  run(selected[0],[...selected.slice(1),'-m','venv',venv]);
 }
 python=vpython;
}
if(spawnSync(python,['-c','import requests, cryptography'],{stdio:'ignore'}).status!==0){
 if(explicit)throw Error('Install aethi-desktop/requirements.txt in the explicitly selected Python environment.');
 run(python,['-m','pip','install','-r',path.join(dir,'requirements.txt')]);
}
const env={...process.env,AETHI_TEST_PYTHON:python};
run(python,['-m','unittest','discover','-s',dir,'-p','test_*.py'],env);
for(const f of ['check-aethi-connect.mjs','check-workflow.mjs'])run(process.execPath,['--experimental-strip-types',path.join(root,'platform/scripts',f)],env);
