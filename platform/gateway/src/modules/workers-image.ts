// Owner-configured multipart Workers AI image model (e.g. FLUX.2).
// A real completed image is returned directly to the signed-in browser; no public R2 object.
export function imageProvider(env:any):string|null{
 const model=String(env.AF_WORKERS_IMAGE_MODEL||'').trim();
 return env.WORKERS_AI&&/^@cf\/[\w.-]+\/[\w.-]+$/.test(model)?model:null;
}
function decodeImage(value:unknown,max:number):{bytes:Uint8Array,mime:string}{
 if(typeof value!=='string'||!value||value.length>max||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))throw Error('Invalid image bytes');
 const binary=atob(value),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
 const str=(a:number,b:number)=>String.fromCharCode(...bytes.slice(a,b));
 const mime=bytes.length>24&&bytes[0]===137&&str(1,4)==='PNG'&&str(12,16)==='IHDR'?'image/png':bytes.length>4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'image/jpeg':bytes.length>16&&str(0,4)==='RIFF'&&str(8,12)==='WEBP'?'image/webp':null;
 if(!mime)throw Error('Unsupported image response');
 return {bytes,mime};
}
export async function workersImage(env:any,model:string,body:any){
 if(typeof body.prompt!=='string'||!body.prompt.trim()||body.prompt.length>10000)throw Error('Enter a valid prompt');
 const form=new FormData();form.append('prompt',body.prompt.trim());form.append('width','1024');form.append('height','1024');
 if(body.reference!==undefined){
  const image=decodeImage(body.reference,180000);
  form.append('input_image_0',new Blob([image.bytes],{type:image.mime}),'reference.jpg');
 }
 const serialized=new Response(form);
 const result=await env.WORKERS_AI.run(model,{multipart:{body:serialized.body,contentType:serialized.headers.get('content-type')}});
 // FLUX-style binding returns an object with the image base64 field.
 const image=result?.image??result?.result?.image;
 const checked=decodeImage(image,12*1024*1024);
 return {ok:true,kind:'image',status:'succeeded',immediate:true,provider:'workers-ai',model,outputs:['data:'+checked.mime+';base64,'+image]};
}
