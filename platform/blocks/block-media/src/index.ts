import { DurableObject } from "cloudflare:workers";
interface Env { MEDIA: DurableObjectNamespace<MediaContainer> }
const err=(error:string,status:number)=>Response.json({ok:false,error},{status,headers:{"cache-control":"no-store"}});
export class MediaContainer extends DurableObject<Env> {
  private starting?: Promise<void>;
  private active=false;
  async fetch(req:Request):Promise<Response>{
    if(this.active)return err("Media processor busy; try again later.",429);
    this.active=true;
    try{
      this.starting??=this.ready().finally(()=>{this.starting=undefined;});
      await this.starting;
      const url=new URL(req.url);url.protocol="http:";url.host="container";
      const fwd=new Request(url,req);fwd.headers.delete("host");
      return await this.ctx.container!.getTcpPort(8080).fetch(fwd);
    }catch{return err("Cloud media processor unavailable.",503);}
    finally{this.active=false;}
  }
  private async ready(){
    const c=this.ctx.container!;
    if(!c.running)c.start({image:c.images.base,instance:"standard-2",enableInternet:false});
    await c.setInactivityTimeout(120000);
    for(let i=0;i<100;i++){
      try{const r=await c.getTcpPort(8080).fetch("http://container/health",{signal:AbortSignal.timeout(1000)});await r.body?.cancel();if(r.ok)return;}catch{}
      await scheduler.wait(200);
    }
    throw Error("Container not ready");
  }
}
export default {async fetch(req:Request,env:Env){
  if(req.method!=="POST"||new URL(req.url).pathname!=="/process")return err("Not found",404);
  if(req.headers.get("X-AFX-Internal")!=="media-v1")return err("Internal service only",403);
  const slot=crypto.getRandomValues(new Uint32Array(1))[0]%2;
  return env.MEDIA.getByName("media-pool-"+slot).fetch(req);
}};
