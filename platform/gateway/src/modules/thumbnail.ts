export async function youtubeThumbnail(request:Request){
 const u=new URL(request.url),id=u.searchParams.get("id")||"";
 if(request.method!=="GET"||! /^[A-Za-z0-9_-]{11}$/.test(id))return new Response("Invalid video ID",{status:400});
 try{
  const r=await fetch("https://i.ytimg.com/vi/"+id+"/mqdefault.jpg",{redirect:"error",signal:AbortSignal.timeout(8000)});
  if(!r.ok||!r.headers.get("content-type")?.startsWith("image/jpeg"))return new Response("Thumbnail unavailable",{status:404});
  const reader=r.body?.getReader();if(!reader)return new Response("Thumbnail unavailable",{status:404});
  const chunks:Uint8Array[]=[];let total=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>300000){void reader.cancel();return new Response("Thumbnail too large",{status:502});}chunks.push(value);}}finally{reader.releaseLock();}
  return new Response(new Blob(chunks,{type:"image/jpeg"}),{headers:{"Content-Type":"image/jpeg","Cache-Control":"private,max-age=900","X-Content-Type-Options":"nosniff"}});
 }catch{return new Response("Thumbnail unavailable",{status:502});}
}
