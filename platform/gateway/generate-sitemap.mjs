// Regenerate the public sitemap whenever the gateway is built.
// Only independently published HTML documents with an explicit self-canonical
// URL are included; workspace tabs, APIs and SPA fallback URLs are not pages.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./public/', import.meta.url));
const origin = 'https://aethexflow.online';
const urls = new Set();
const escapeXml = value => value.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);

function attributes(tag) {
  return Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
    .map(match => [match[1].toLowerCase(), match[2] ?? match[3]]));
}

function walk(directory, prefix = '') {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const relative = prefix + entry.name;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!entry.name.startsWith('.')) walk(path, relative + '/');
      continue;
    }
    if (!entry.isFile() || !relative.endsWith('.html') ||
        /^(?:api|admin|mcp)(?:\/|\.html$)/i.test(relative) ||
        /(?:^|\/)404\.html$/i.test(relative)) continue;
    const html = readFileSync(path, 'utf8');
    const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i)?.[1] ?? '';
    const meta = [...head.matchAll(/<meta\b[^>]*>/gi)].map(m => attributes(m[0]));
    if (meta.some(m => /^(robots|googlebot|bingbot)$/i.test(m.name ?? '') &&
        /(?:^|[\s,])(?:noindex|none)(?:$|[\s,])/i.test(m.content ?? ''))) continue;
    const links = [...head.matchAll(/<link\b[^>]*>/gi)].map(m => attributes(m[0]));
    const canonical = links.filter(l => (l.rel ?? '').toLowerCase().split(/\s+/).includes('canonical'));
    if (canonical.length === 0) continue;
    if (canonical.length !== 1 || !canonical[0].href) throw Error('Invalid canonical: ' + relative);
    const encoded = relative.split('/').map(encodeURIComponent).join('/');
    const expected = encoded === 'index.html' ? '/' :
      encoded.endsWith('/index.html') ? '/' + encoded.slice(0, -10) :
      '/' + encoded.slice(0, -5);
    const url = new URL(canonical[0].href);
    if (url.origin !== origin || url.username || url.password || url.search || url.hash ||
        url.pathname !== expected) throw Error('Canonical must match published page: ' + relative);
    urls.add(url.href);
  }
}
walk(root);
if (!urls.has(origin + '/')) throw Error('Public homepage canonical is missing');
if (urls.size > 50000) throw Error('Sitemap exceeds 50,000 URLs');
const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  [...urls].sort().map(url => '  <url><loc>' + escapeXml(url) + '</loc></url>\n').join('') +
  '</urlset>\n';
if (Buffer.byteLength(xml) > 52428800) throw Error('Sitemap exceeds 50 MB');
const output = join(root, 'sitemap.xml');
if (process.argv.includes('--check')) {
  if (readFileSync(output, 'utf8') !== xml) throw Error('Sitemap stale; run node gateway/generate-sitemap.mjs');
} else {
  writeFileSync(output, xml, 'utf8');
}
