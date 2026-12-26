// Domain names are configuration, not a list compiled into the application.
export function normalizeDomain(value, label='domain'){
 const raw=String(value||'').trim();
 if(!raw)return '';
 let u;
 try{u=new URL(raw.includes('://')?raw:'https://'+raw);}catch{throw Error('Invalid '+label+': provide a hostname or HTTPS origin');}
 const host=u.hostname.toLowerCase().replace(/\.$/,'');
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.pathname!=='/'||u.search||u.hash||!host.includes('.')||host.length>253||!host.split('.').every(s=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))||/^\d+(?:\.\d+){3}$/.test(host))throw Error('Invalid '+label+': provide a hostname or HTTPS origin');
 return host;
}
export function configuredDomains(env){
 const requested={frontend:normalizeDomain(env.NEXT_PUBLIC_DOMAIN,'NEXT_PUBLIC_DOMAIN'),admin:normalizeDomain(env.NEXT_OWNER_DOMAIN,'NEXT_OWNER_DOMAIN')};
 if(requested.frontend&&requested.frontend===requested.admin)throw Error('Public and owner hosts must be different');
 // A workers.dev hostname is a request to use Cloudflare routing, not a zone custom domain.
 const custom=Object.fromEntries(Object.entries(requested).map(([k,v])=>[k,v.endsWith('.workers.dev')?'':v]));
 return {requested,custom};
}
export function workerOrigin(output, workerName){
 for(const match of output.matchAll(/https:\/\/[a-z0-9.-]+/gi)){
  const u=new URL(match[0]),parts=u.hostname.split('.');
  if(parts.length===4&&parts[0]===workerName&&parts[1]&&parts[2]==='workers'&&parts[3]==='dev')return u.origin;
 }
 throw Error('Wrangler did not report the Cloudflare Worker URL for '+workerName);
}
export function assertDomainsUnassigned(domains,names,existing){
 for(const [role,host] of Object.entries(domains)){
  if(!host)continue;
  const collision=existing.find(x=>String(x.hostname||'').toLowerCase()===host&&x.service!==names[role]);
  if(collision)throw Error('Configured '+role+' hostname already belongs to another Worker. Release that mapping explicitly before assigning it.');
 }
}
export function sitemapTemplate(xml){
 return xml.replace(/<loc>https?:\/\/[^/<]+([^<]*)<\/loc>/gi,(_m,p)=>'<loc>{{PUBLIC_ORIGIN}}'+(p||'/')+'</loc>');
}
export function robotsTemplate(robots){
 return robots.replace(/^Sitemap:.*$/mi,'Sitemap: {{PUBLIC_ORIGIN}}/sitemap.xml');
}
export function ownerLinks(html,publicOrigin){
 return html.replace(/href="[^"]*" data-public-path="(\/[^"]*)"/g,(_m,p)=>'href="'+(publicOrigin||'')+p+'" data-public-path="'+p+'"');
}
