import desk from './desk.js';
import pages from './desk-pages.js';
const deskPaths=new Set(['chat','tools','bots','bot-rental','media-studio','settings','dubbing']);
export function deskRoute(request,env){
 const url=new URL(request.url);
 const path=url.pathname;
 if(path.startsWith('/api/desk/'))url.pathname='/api/'+path.slice(10);
 else if(path==='/commands')return Response.redirect(new URL('/desk/chat',url),302);
 else if(path==='/desk'||path==='/desk/')url.pathname='/desk';
 else if(path.startsWith('/desk/')){
   const page=path.slice(6).replace(/\/$/,'');
   if(!deskPaths.has(page))return new Response('Desk page not found',{status:404});
   url.pathname='/'+page;
 }
 else if(!/^\/(bot-rental|media-studio|settings|dubbing|terms|privacy|404)\/?$/.test(path)&&!/^\/(owner|team)(\/|$)/.test(path))return null;
 else if(!/^\/(owner|team)(\/|$)/.test(path))url.pathname=path.replace(/\/$/,'');
 const ASSETS={fetch(req){
   const key=new URL(req.url).pathname;
   if(Object.hasOwn(pages,key)){
     // Legacy Desk stays independently reachable without taking over primary workspace routes.
     const html=pages[key].replace(/href="\/(chat|tools|bots|bot-rental|media-studio|settings|dubbing)(?=[?#"])/g,'href="/desk/$1');
     return new Response(html,{headers:{'content-type':'text/html;charset=utf-8'}});
   }
   if(key==='/catalog.json')return env.ASSETS.fetch(req);
   return new Response('Not found',{status:404});
 }};
 return desk.fetch(new Request(url,request),{...env,ASSETS});
}
