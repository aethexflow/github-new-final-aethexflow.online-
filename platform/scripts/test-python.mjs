import {spawnSync} from 'node:child_process';
// Select a working existing interpreter, not merely the first executable on PATH.
// Explicit selection is respected and failures are actionable.
export function testPython(){
 const candidates=process.env.AETHI_TEST_PYTHON?[[process.env.AETHI_TEST_PYTHON]]:process.platform==='win32'?[['py','-3'],['python'],['python3']]:[['python3'],['python'],['/usr/bin/python3']];
 for(const [command,...args] of candidates){
  const check=spawnSync(command,[...args,'-c','import sys,requests,cryptography; assert sys.version_info >= (3,10)'],{stdio:'ignore',timeout:10000});
  if(check.status===0)return {command,args};
 }
 throw Error('No Python 3.10+ with requests and cryptography. Install aethi-desktop/requirements.txt into your chosen interpreter and set AETHI_TEST_PYTHON to its path.');
}
