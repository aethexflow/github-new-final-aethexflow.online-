import test from 'node:test';
import assert from 'node:assert/strict';
import {configuredDomains,normalizeDomain,workerOrigin,assertDomainsUnassigned,sitemapTemplate,robotsTemplate,ownerLinks} from './domain-config.mjs';

test('public and owner domains are independently optional and accept hostnames or HTTPS URLs',()=>{
 assert.deepEqual(configuredDomains({NEXT_PUBLIC_DOMAIN:' HTTPS://PUBLIC.EXAMPLE.COM/ '}).custom,{frontend:'public.example.com',admin:''});
 assert.deepEqual(configuredDomains({NEXT_OWNER_DOMAIN:'owner.example.org'}).custom,{frontend:'',admin:'owner.example.org'});
 assert.deepEqual(configuredDomains({NEXT_PUBLIC_DOMAIN:'https://worker.account.workers.dev'}).custom,{frontend:'',admin:''});
 assert.throws(()=>configuredDomains({NEXT_PUBLIC_DOMAIN:'https://a.example',NEXT_OWNER_DOMAIN:'A.EXAMPLE'}),/different/);
 for(const value of ['http://a.example','https://x:y@a.example','https://a.example/path','https://a.example:444','https://a.example/?q=1','https://127.0.0.1'])assert.throws(()=>normalizeDomain(value));
});
test('deployment uses the actual named Worker URL',()=>{
 assert.equal(workerOrigin('https://other.account.workers.dev\n  https://front.account.workers.dev','front'),'https://front.account.workers.dev');
 assert.throws(()=>workerOrigin('https://other.account.workers.dev','front'));
});
test('no hardcoded hostname denylist, but other Workers cannot be overwritten',()=>{
 const names={frontend:'new-front',admin:'new-admin'};
 const domains={frontend:'aethexflow.online',admin:'admin.example.org'};
 assert.doesNotThrow(()=>assertDomainsUnassigned(domains,names,[{hostname:'aethexflow.online',service:'new-front'}]));
 assert.throws(()=>assertDomainsUnassigned(domains,names,[{hostname:'aethexflow.online',service:'legacy'}]),/another Worker/);
});
test('generated sitemap and owner links follow the configured public hostname',()=>{
 assert.equal(sitemapTemplate('<loc>https://old.example/software</loc>'),'<loc>{{PUBLIC_ORIGIN}}/software</loc>');
 assert.equal(robotsTemplate('User-agent: *\nSitemap: https://old.example/sitemap.xml'),'User-agent: *\nSitemap: {{PUBLIC_ORIGIN}}/sitemap.xml');
 assert.equal(ownerLinks('<a href="/software" data-public-path="/software">Catalog</a>','https://front.account.workers.dev'),'<a href="https://front.account.workers.dev/software" data-public-path="/software">Catalog</a>');
});
