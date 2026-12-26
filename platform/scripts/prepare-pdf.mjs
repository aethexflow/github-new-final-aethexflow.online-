import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=path.join(root,'node_modules','pdfjs-dist');
const target=path.join(root,'gateway','public','afx','vendor','pdfjs');
fs.mkdirSync(target,{recursive:true});
for(const name of ['pdf.mjs','pdf.worker.mjs']){
 const file=path.join(source,'build',name);if(!fs.existsSync(file))throw Error('PDF runtime asset missing: '+name);
}
for(const name of fs.readdirSync(path.join(source,'build'))){if(name.endsWith('.mjs'))fs.copyFileSync(path.join(source,'build',name),path.join(target,name));}
for(const name of ['cmaps','standard_fonts','wasm','iccs','image_decoders'])if(fs.existsSync(path.join(source,name)))fs.cpSync(path.join(source,name),path.join(target,name),{recursive:true});
if(fs.existsSync(path.join(source,'LICENSE')))fs.copyFileSync(path.join(source,'LICENSE'),path.join(target,'LICENSE.txt'));
console.log('Prepared same-origin PDF runtime assets.');
