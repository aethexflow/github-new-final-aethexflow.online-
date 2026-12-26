const err=(error:string,status:number)=>Response.json({ok:false,error},{status,headers:{"cache-control":"no-store"}});
export async function media(request:Request,env:any){
 if(request.method!=="POST")return err("POST required",405);
 const u=new URL(request.url);
 if(request.headers.get("Origin")!==u.origin||request.headers.get("X-AFX-Media-Consent")!=="yes")return err("Explicit same-origin cloud processing consent required",403);
 if(env.AF_MEDIA_ENABLED!=="true"||!env.BLOCK_MEDIA)return err("Cloud Media is not enabled by the operator.",503);
 const op=u.searchParams.get("operation");
 if(!["trim","mp3","mp4","timeline"].includes(op||""))return err("Unsupported operation",400);
 const size=Number(request.headers.get("content-length")||0);
 if(!Number.isSafeInteger(size)||size<1||size>20*1024*1024)return err("Upload must be 1 byte to 20 MB",413);
 if(request.headers.get("content-type")!=="application/octet-stream")return err("Binary media required",415);
 const start=Number(u.searchParams.get("start")||0),duration=Number(u.searchParams.get("duration")||120);
 if(!Number.isFinite(start)||start<0||start>86400||!Number.isFinite(duration)||duration<.1||duration>120)return err("Invalid media time range",400);
 const target=new URL("https://media.internal/process");
 target.searchParams.set("operation",op!);target.searchParams.set("start",String(start));target.searchParams.set("duration",String(duration));
 try{
  if(!request.body)return err('No media uploaded',400);
  const reader=request.body.getReader();const bytes=new Uint8Array(size);let offset=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;if(offset+value.length>size){void reader.cancel();return err('Invalid media size',413);}bytes.set(value,offset);offset+=value.length;}}finally{reader.releaseLock();}
  if(offset!==size)return err('Invalid media size',400);
  const r=await env.BLOCK_MEDIA.fetch(new Request(target,{method:"POST",headers:{"Content-Type":"application/octet-stream","Content-Length":String(bytes.byteLength),"X-AFX-Internal":"media-v1"},body:bytes,signal:request.signal}));
  return new Response(r.body,{status:r.status,headers:{"Content-Type":r.headers.get("Content-Type")||"application/octet-stream","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
 }catch{return err("Cloud Media service unavailable",503);}
}
