import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import readline from 'node:readline/promises';
const root=path.dirname(fileURLToPath(import.meta.url));
const platform=path.join(root,'platform');
if(fs.existsSync(path.join(root,'.env')))process.loadEnvFile(path.join(root,'.env'));
const bucket=process.env.NEXT_R2_BUCKET;
if(!bucket||!/^[-a-z0-9]+$/.test(bucket)||bucket==='aethexflow-assets')throw Error('Set a new private NEXT_R2_BUCKET; legacy buckets are forbidden.');
const args=process.argv.slice(2);
if(args.length>1)throw Error('Usage: node publish-aethi.mjs [built Aethi.exe path]');
const exe=args.length?path.resolve(args[0]):path.join(root,'aethi-desktop','dist','Aethi.exe');
if(!fs.existsSync(exe)||!fs.statSync(exe).isFile())throw Error('Build Aethi first. Missing executable: '+exe);
const bytes=fs.readFileSync(exe);
if(bytes.length<1024||bytes[0]!==0x4d||bytes[1]!==0x5a)throw Error('Not a valid Windows PE executable.');
const offset=bytes.readUInt32LE(0x3c);
if(offset+4>bytes.length||bytes.readUInt32LE(offset)!==0x00004550)throw Error('Invalid PE header.');
const wrangler=path.join(platform,'node_modules','wrangler','bin','wrangler.js');
if(!fs.existsSync(wrangler))throw Error('Run npm install inside platform first.');
const sha=createHash('sha256').update(bytes).digest('hex');
const source=fs.readFileSync(path.join(root,'aethi-desktop','Aethi.py'),'utf8');
const expected=source.match(/^VERSION\s*=\s*['"]([\d.]+)['"]/m)?.[1];
if(!expected)throw Error('Unable to identify the packaged Aethi source version.');
if(sha==='7dc64f35f9a09e19ad7bff4010415ecbc20dacadee081e48373e9b80760650a4')throw Error('Archived Aethi 1.6.0 is not a current release.');
function validReport(report){return report?.ok===true&&report?.frozen===true&&report?.version===expected;}
if(process.platform==='win32'){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'aethi-publish-'));
  try{
    const reportFile=path.join(tmp,'runtime.json');
    const run=spawnSync(exe,['--build-self-test',reportFile],{cwd:path.dirname(exe),timeout:120000,windowsHide:true,stdio:'ignore'});
    const report=fs.existsSync(reportFile)?JSON.parse(fs.readFileSync(reportFile,'utf8')):null;
    if(run.error||run.status!==0||!validReport(report))throw Error('Aethi runtime check failed or is not frozen version '+expected+'. Build with START_BUILDER.cmd.');
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}else{
  // A Windows build can be published from a different OS with its generated receipt.
  const receiptFile=exe.replace(/\.exe$/i,'.release.json');
  if(receiptFile===exe||!fs.existsSync(receiptFile))throw Error('Non-Windows publishing requires the Aethi.release.json receipt from a verified Windows Smart Builder build.');
  const report=JSON.parse(fs.readFileSync(receiptFile,'utf8'));
  if(!validReport(report)||report.sha256!==sha||report.size!==bytes.length)throw Error('Windows build receipt does not match this executable and version.');
}
if(createHash('sha256').update(fs.readFileSync(exe)).digest('hex')!==sha)throw Error('EXE changed during validation.');
console.log('EXE:',exe,'\nSize:',bytes.length,'bytes\nSHA256:',sha,'\nTarget:',bucket+'/aethi/releases/Aethi.exe');
const rl=readline.createInterface({input:process.stdin,output:process.stdout});
const answer=await rl.question('This uploads the bootstrap installer only to the isolated private R2 bucket. Type PUBLISH to proceed: ');rl.close();
if(answer!=='PUBLISH'){console.log('Cancelled.');process.exit(0);}
if(createHash('sha256').update(fs.readFileSync(exe)).digest('hex')!==sha)throw Error('EXE changed after approval.');
const result=spawnSync(process.execPath,[wrangler,'r2','object','put',bucket+'/aethi/releases/Aethi.exe','--remote','--file',exe,'--content-type','application/octet-stream'],{cwd:platform,stdio:'inherit',env:process.env});
if(result.error||result.status!==0)throw Error('R2 upload failed.');
const verifyDir=fs.mkdtempSync(path.join(os.tmpdir(),'afx-r2-readback-'));
try{
 const dest=path.join(verifyDir,'Aethi.exe');
 const get=spawnSync(process.execPath,[wrangler,'r2','object','get',bucket+'/aethi/releases/Aethi.exe','--remote','--file',dest],{cwd:platform,stdio:'inherit',env:process.env});
 if(get.error||get.status!==0||!fs.existsSync(dest)||fs.statSync(dest).size!==bytes.length||createHash('sha256').update(fs.readFileSync(dest)).digest('hex')!==sha)throw Error('R2 read-back verification failed.');
}finally{fs.rmSync(verifyDir,{recursive:true,force:true});}
console.log('Private R2 installer upload and SHA-256 read-back verified. Confirm the frontend while signed in with download permission. Publish signed updates from the owner panel.');
