import {providers} from './providers.ts';
// Stateless MCP Streamable HTTP JSON responses; read-only capability discovery.
export async function mcp(req:Request,env:any,auth?:any){
 if(req.method!=='POST')return new Response(null,{status:405,headers:{Allow:'POST'}});
 const x:any=await req.json().catch(()=>null);
 const result=(value:any)=>Response.json({jsonrpc:'2.0',id:x?.id??null,result:value});
 const err=(code:number,message:string)=>Response.json({jsonrpc:'2.0',id:x?.id??null,error:{code,message}});
 if(!x||x.jsonrpc!=='2.0'||typeof x.method!=='string')return err(-32600,'Invalid Request');
 if(x.method==='notifications/initialized'&&x.id===undefined)return new Response(null,{status:202});
 if(x.method==='initialize')return result({protocolVersion:['2025-03-26','2025-06-18','2025-11-25'].includes(x.params?.protocolVersion)?x.params.protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'aethexflow',version:'1.0.0'}});
 if(x.method==='ping')return result({});
 if(x.method==='tools/list')return result({tools:[{name:'list_models',description:'List configured AI models without exposing credentials',inputSchema:{type:'object',properties:{},additionalProperties:false}},{name:'list_blocks',description:'List enabled platform blocks',inputSchema:{type:'object',properties:{},additionalProperties:false}},...(auth?.kind==='browser'?[{name:'queue_desktop_task',description:'Queue explicitly user-confirmed goal on an enrolled device; local approval still required',inputSchema:{type:'object',properties:{goal:{type:'string'},deviceId:{type:'string'},confirmed:{type:'boolean'}},required:['goal','deviceId','confirmed'],additionalProperties:false}},{name:'get_task_status',description:'Read own task status',inputSchema:{type:'object',properties:{taskId:{type:'string'}},required:['taskId'],additionalProperties:false}}]:[])]});
 if(x.method==='tools/call'){
  let data:any;if(x.params?.name==='list_models')data=providers(env).map(({id,provider,model})=>({id,provider,model}));else if(x.params?.name==='list_blocks')data=(await env.DB.prepare('SELECT id,name,version FROM blocks WHERE enabled=1').all()).results;else if(auth?.kind==='browser'&&x.params?.name==='get_task_status'){
   data=await env.DB.prepare('SELECT status,result_json FROM aethi_tasks WHERE id=? AND user_id=?').bind(String(x.params.arguments?.taskId||''),auth.user.user_id).first();if(!data)return err(-32602,'Task not found');
  }else if(auth?.kind==='browser'&&x.params?.name==='queue_desktop_task'){
   const args=x.params.arguments;if(args?.confirmed!==true||typeof args.goal!=='string'||!args.goal.trim()||typeof args.deviceId!=='string')return err(-32602,'Explicit confirmation, goal and target device required');
   const device=await env.DB.prepare('SELECT d.id FROM account_devices d JOIN device_keys k ON k.device_id=d.id WHERE d.id=? AND d.user_id=? AND d.revoked_at IS NULL AND d.expires_at>?').bind(args.deviceId,auth.user.user_id,Date.now()).first();if(!device)return err(-32602,'Verified target device required');
   const id='task_'+crypto.randomUUID();await env.DB.batch([env.DB.prepare("INSERT INTO aethi_tasks(id,user_id,task_type,payload_json,status) VALUES(?,?,'desktop-automation',?,'queued')").bind(id,auth.user.user_id,JSON.stringify({goal:args.goal})),env.DB.prepare('INSERT INTO task_device_bindings(task_id,device_id) VALUES(?,?)').bind(id,args.deviceId)]);data={taskId:id,status:'queued'};
  }else return err(-32602,'Unknown tool');
  return result({content:[{type:'text',text:JSON.stringify(data)}]});
 }
 return err(-32601,'Method not found');
}
