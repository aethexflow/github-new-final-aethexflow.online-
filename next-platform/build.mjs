import {spawnSync} from 'node:child_process';
for(const f of ['worker.mjs','deploy.mjs','public/app.mjs','public/packets.mjs','public/zip.mjs']){const r=spawnSync(process.execPath,['--check',f],{stdio:'inherit'});if(r.status!==0)process.exit(r.status||1)}
const r=spawnSync(process.execPath,['--test','test.mjs'],{stdio:'inherit'});process.exit(r.status??1);
