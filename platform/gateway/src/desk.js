/** AethexFlow edge gateway. No deployment routes or secrets in source. */
const MAX_JSON_BYTES = 32_768;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ACCESS_TTL_MS = 10 * 60 * 1000;
let cachedJwks = null;
let cachedJwksFor = '';
let cachedJwksUntil = 0;
const ALLOWED_MIME = new Set([
  'audio/wav', 'audio/mpeg', 'audio/mp4', 'audio/ogg', 'video/mp4',
  'video/webm', 'image/png', 'image/jpeg', 'image/webp', 'text/plain',
  'text/vtt', 'application/json'
]);

export function secure(response, request, { privateResponse = false } = {}) {
  const h = new Headers(response.headers);
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('X-Frame-Options', 'DENY');
  h.set('Permissions-Policy', 'camera=(), geolocation=(), payment=()');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  const privatePath = /^\/(owner|team)(?:\/|$)/.test(new URL(request.url).pathname);
  h.set('Content-Security-Policy', [
    "default-src 'self'", "base-uri 'none'", "object-src 'none'",
    "script-src 'self'", "style-src 'self'", "img-src 'self' data: blob:",
    privatePath ? "connect-src 'self' https: http://127.0.0.1:* http://localhost:*" : "connect-src 'self'", "media-src 'self' blob:", "font-src 'self'",
    "form-action 'self'", "frame-ancestors 'none'"
  ].join('; '));
  if (new URL(request.url).protocol === 'https:') {
    h.set('Strict-Transport-Security', 'max-age=31536000');
  }
  if (privateResponse) h.set('Cache-Control', 'private, no-store');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: h });
}
const json = (data, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store' }
});
const error = (code, status = 400) => json({ ok: false, error: code }, status);
const splitEmails = value => new Set(String(value || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean));
const safeText = (v, max = 128) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

function decodeBase64Url(input) {
  const clean = input.replace(/-/g, '+').replace(/_/g, '/');
  const bytes = atob(clean.padEnd(Math.ceil(clean.length / 4) * 4, '='));
  return Uint8Array.from(bytes, x => x.charCodeAt(0));
}
function decodeJsonJwt(str) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(str)));
}
function getJwt(request) {
  const header = request.headers.get('cf-access-jwt-assertion');
  if (header) return header.trim();
  const cookie = request.headers.get('cookie') || '';
  const m = cookie.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}
async function getJwks(host) {
  if (cachedJwksFor === host && cachedJwks && Date.now() < cachedJwksUntil) return cachedJwks;
  const r = await fetch(`https://${host}/cdn-cgi/access/certs`, { redirect: 'error' });
  if (!r.ok) throw new Error('access_cert_fetch_failed');
  const data = await r.json();
  if (!Array.isArray(data.keys)) throw new Error('invalid_access_jwks');
  cachedJwks = data.keys;
  cachedJwksFor = host;
  cachedJwksUntil = Date.now() + ACCESS_TTL_MS;
  return data.keys;
}
/** Fail closed if Access has not been configured or token cannot be verified. */
export async function authenticate(request, env) {
  const host = String(env.ACCESS_TEAM_DOMAIN || '').toLowerCase();
  const aud = String(env.ACCESS_AUD || '');
  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(host) || !aud) return null;
  const jwt = getJwt(request);
  if (!jwt || jwt.length > 12_000) return null;
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = decodeJsonJwt(parts[0]);
    const claims = decodeJsonJwt(parts[1]);
    if (header.alg !== 'RS256' || !safeText(header.kid, 256)) return null;
    const now = Math.floor(Date.now() / 1000);
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== `https://${host}` || !audience.includes(aud) ||
        !Number.isFinite(claims.exp) || claims.exp <= now ||
        (claims.nbf != null && (!Number.isFinite(claims.nbf) || claims.nbf > now)) ||
        !safeText(claims.email, 320) || !safeText(claims.sub, 256)) return null;
    let keys = await getJwks(host);
    let jwk = keys.find(k => k.kid === header.kid && k.kty === 'RSA');
    if (!jwk) { // key rotation
      cachedJwksUntil = 0;
      keys = await getJwks(host);
      jwk = keys.find(k => k.kid === header.kid && k.kty === 'RSA');
    }
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key,
      decodeBase64Url(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
    if (!valid) return null;
    const email = claims.email.trim().toLowerCase();
    const owners = splitEmails(env.OWNER_EMAILS);
    const team = splitEmails(env.TEAM_EMAILS);
    const role = owners.has(email) ? 'owner' : team.has(email) ? 'team' : null;
    return role ? { email, role, sub: claims.sub } : null;
  } catch { return null; }
}

function isPrivatePath(path) {
  return /^\/(owner|team)(\/|$)/.test(path);
}
function needsRole(path) {
  if (path.startsWith('/owner/') || path === '/owner' || path.startsWith('/api/admin/')) return 'owner';
  if (path.startsWith('/team/') || path === '/team' || path.startsWith('/api/team/') || path.startsWith('/api/private/') || path.startsWith('/api/staff/')) return 'team';
  return null;
}
function isWrite(method) { return !['GET', 'HEAD', 'OPTIONS'].includes(method); }
function sameOriginWrite(request) {
  if (!isWrite(request.method)) return true;
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return false;
  const fetchSite = request.headers.get('sec-fetch-site');
  return !fetchSite || ['same-origin', 'none'].includes(fetchSite);
}
async function readJson(request) {
  const ct = request.headers.get('content-type') || '';
  if (!/^application\/json(?:\s*;|\s*$)/i.test(ct)) throw new RangeError('json_content_type_required');
  const declared = Number(request.headers.get('content-length') || '0');
  if (declared > MAX_JSON_BYTES) throw new RangeError('json_too_large');
  const reader = request.body?.getReader();
  if (!reader) throw new RangeError('empty_body');
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_JSON_BYTES) throw new RangeError('json_too_large');
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const all = new Uint8Array(size);
  let pos = 0;
  for (const part of chunks) { all.set(part, pos); pos += part.length; }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(all)); }
  catch { throw new RangeError('malformed_json'); }
}
async function readFile(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new RangeError('empty_body');
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_FILE_BYTES) throw new RangeError('file_too_large');
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (!size) throw new RangeError('empty_file');
  const output = new Uint8Array(size);
  let pos = 0;
  for (const chunk of chunks) { output.set(chunk, pos); pos += chunk.length; }
  return output;
}
async function writeAudit(env, actor, action, resource) {
  if (!env.DB) return;
  try {
    await env.DB.prepare('INSERT INTO audit_events (id,actor,action,resource) VALUES (?,?,?,?)')
      .bind(crypto.randomUUID(), actor, action, resource).run();
  } catch (e) { console.error('audit_write_failed', String(e)); }
}

function isCatalogItem(item) {
  return item && typeof item === 'object' && !Array.isArray(item) &&
    /^[a-z0-9-]{2,64}$/.test(item.id || '') &&
    ['tool', 'bot'].includes(item.kind) &&
    safeText(item.title, 100) && safeText(item.description, 400) &&
    safeText(item.category, 50) &&
    /^\/thumbs\/[a-z0-9-]+\.svg$/.test(item.thumbnail || '') &&
    /^\/(chat|tools|bots|dubbing|media-studio|settings)(?:[/?#][a-z0-9=&?#_-]*)?$/.test(item.href || '') &&
    ['ready', 'manual', 'integration'].includes(item.availability) &&
    (item.enabled === true || item.enabled === false);
}
async function readCatalog(request, env) {
  let overrides=[];
  if (env.DB) {
    const rows = await env.DB.prepare('SELECT id,kind,title,description,category,thumbnail,href,availability,enabled FROM catalog ORDER BY kind,title').all();
    overrides=rows.results;
  }
  const u = new URL('/catalog.json', request.url);
  const resp = await env.ASSETS.fetch(new Request(u));
  if (!resp.ok) throw new Error('missing_catalog_asset');
  const items=new Map((await resp.json()).map(x=>[x.id,x]));
  for(const r of overrides) r.enabled ? items.set(r.id,{...r,enabled:true}) : items.delete(r.id);
  return [...items.values()];
}
async function handleApi(request, env, identity, path) {
  if (path === '/api/health' && request.method === 'GET') {
    return json({ ok: true, service: 'aethexflow-worker', version: '1.0.0', mode: 'serverless',
      engine: 'not_configured', model: false, whisper: false, authenticated: false,
      bindings: { d1: !!env.DB, r2: !!env.VAULT },
      authorization: !!(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD) });
  }
  if (path === '/api/chats' && request.method === 'GET') {
    return json({ ok: true, messages: [], persistence: 'not_configured' });
  }
  if (path === '/api/chat' && request.method === 'POST') {
    const body = await readJson(request);
    if (!safeText(body?.message, 4000)) return error('invalid_message', 422);
    const cmd = String(body.message).trim().toLowerCase();
    const intents = [
      [/\b(dub|dubbing|subtitle|caption)\b/i, ['/dubbing', 'Dubbing & subtitles']],
      [/\b(media|video|studio|clip)\b/i, ['/media-studio', 'Media Studio']],
      [/\b(bots?|rental|rent)\b/i, ['/bots', 'Bot Rental']],
      [/\b(tools?|utility|utilities)\b/i, ['/tools', 'Tools Library']],
      [/\b(settings?|connections?|visual studio|python|android studio)\b/i, ['/settings', 'Settings']],
      [/\b(home|search)\b/i, ['/', 'Super Search']]
    ];
    const match = intents.find(([pattern]) => pattern.test(cmd));
    const answer = match
      ? `Open ${match[1][1]}: ${match[1][0]}. This is a navigation suggestion; no external tool has been run.`
      : 'The chat interface is available. No language-model response service is connected. Use Tools, Bot Rental, Dubbing, Media Studio, or attach your approved agent from private connection settings.';
    return json({ ok: true, answer, mode: 'deterministic-command-router', inference: false });
  }
  if (path === '/api/staff/connections/status' && request.method === 'GET') {
    const checks = { D1: 'not_bound', R2: 'not_bound' };
    if (env.DB) {
      try { await env.DB.prepare('SELECT 1 AS verified').first(); checks.D1 = 'read_ok'; }
      catch { checks.D1 = 'read_failed'; }
    }
    if (env.VAULT) {
      try { await env.VAULT.list({limit:1}); checks.R2 = 'list_ok'; }
      catch { checks.R2 = 'list_failed'; }
    }
    return json({ ok: true, role: identity.role, bindings: checks, checkedAt: new Date().toISOString() });
  }
  if (path === '/api/catalog' && request.method === 'GET') {
    return json({ ok: true, items: await readCatalog(request, env) });
  }
  if (path === '/api/team/me' && request.method === 'GET') {
    return json({ ok: true, identity });
  }
  if (path === '/api/admin/catalog' && request.method === 'PUT') {
    if (!env.DB) return error('d1_binding_required', 503);
    const item = await readJson(request);
    if (!isCatalogItem(item)) return error('invalid_catalog_item', 422);
    await env.DB.prepare(`INSERT INTO catalog (id,kind,title,description,category,thumbnail,href,availability,enabled)
      VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,title=excluded.title,
      description=excluded.description,category=excluded.category,thumbnail=excluded.thumbnail,
      href=excluded.href,availability=excluded.availability,enabled=excluded.enabled,updated_at=datetime('now')`)
      .bind(item.id,item.kind,item.title,item.description,item.category,item.thumbnail,item.href,item.availability,item.enabled ? 1 : 0).run();
    await writeAudit(env, identity.email, 'catalog.upsert', item.id);
    return json({ ok: true, id: item.id });
  }
  if (path === '/api/team/jobs' && request.method === 'GET') {
    if (!env.DB) return error('d1_binding_required', 503);
    const rows = await env.DB.prepare(`SELECT id,type,status,input_json,output_json,created_by,claimed_by,created_at,updated_at
      FROM jobs ORDER BY created_at DESC LIMIT 50`).all();
    return json({ ok: true, items: rows.results });
  }
  if (path === '/api/admin/jobs' && request.method === 'POST') {
    if (!env.DB) return error('d1_binding_required', 503);
    const body = await readJson(request);
    if (!safeText(body?.type, 64) || !/^[a-z0-9._-]+$/.test(body.type) ||
        !body.input || typeof body.input !== 'object' || Array.isArray(body.input)) return error('invalid_job', 422);
    const id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO jobs (id,type,status,input_json,created_by) VALUES (?,?,?,?,?)')
      .bind(id,body.type,'queued',JSON.stringify(body.input),identity.email).run();
    await writeAudit(env, identity.email, 'jobs.create', id);
    return json({ ok: true, id, status: 'queued' }, 201);
  }
  const claim = path.match(/^\/api\/team\/jobs\/([0-9a-f-]{36})\/claim$/);
  if (claim && request.method === 'POST') {
    if (!env.DB) return error('d1_binding_required', 503);
    const r = await env.DB.prepare(`UPDATE jobs SET status='running',claimed_by=?,updated_at=datetime('now') WHERE id=? AND status='queued'`)
      .bind(identity.email, claim[1]).run();
    if (!r.meta?.changes) return error('job_not_available', 409);
    await writeAudit(env, identity.email, 'jobs.claim', claim[1]);
    return json({ ok: true, id: claim[1], status: 'running' });
  }
  const finish = path.match(/^\/api\/team\/jobs\/([0-9a-f-]{36})\/(complete|fail)$/);
  if (finish && request.method === 'POST') {
    if (!env.DB) return error('d1_binding_required', 503);
    const body = await readJson(request);
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return error('invalid_output', 422);
    const status = finish[2] === 'complete' ? 'done' : 'failed';
    const r = await env.DB.prepare(`UPDATE jobs SET status=?,output_json=?,updated_at=datetime('now') WHERE id=? AND status='running' AND claimed_by=?`)
      .bind(status,JSON.stringify(body),finish[1],identity.email).run();
    if (!r.meta?.changes) return error('job_not_claimed_by_you', 409);
    await writeAudit(env, identity.email, 'jobs.'+status, finish[1]);
    return json({ ok: true, id: finish[1], status });
  }
  if (path === '/api/private/files' && request.method === 'PUT') {
    if (!env.VAULT || !env.DB) return error('d1_and_r2_required', 503);
    const url = new URL(request.url);
    const filename = url.searchParams.get('filename');
    if (!safeText(filename, 120) || /[\\/\x00-\x1f]/.test(filename)) return error('invalid_filename', 422);
    const ct = String(request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_MIME.has(ct)) return error('unsupported_mime_type', 415);
    const declared = request.headers.get('content-length');
    if (!declared || !/^\d+$/.test(declared) || +declared > MAX_FILE_BYTES || +declared < 1) return error('content_length_required_or_too_large', 413);
    const file = await readFile(request);
    const id = crypto.randomUUID();
    const key = `private/${id}`;
    await env.VAULT.put(key, file, { httpMetadata: { contentType: ct } });
    try {
      await env.DB.prepare('INSERT INTO private_files (id,owner,object_key,filename,mime_type,byte_length) VALUES (?,?,?,?,?,?)')
        .bind(id,identity.email,key,filename,ct,file.byteLength).run();
    } catch (e) {
      await env.VAULT.delete(key);
      throw e;
    }
    await writeAudit(env, identity.email, 'files.create', id);
    return json({ ok: true, id, filename, bytes: file.byteLength }, 201);
  }
  const file = path.match(/^\/api\/private\/files\/([0-9a-f-]{36})$/);
  if (file && request.method === 'GET') {
    if (!env.DB || !env.VAULT) return error('d1_and_r2_required', 503);
    const record = await env.DB.prepare('SELECT owner,object_key,filename,mime_type FROM private_files WHERE id=?').bind(file[1]).first();
    if (!record) return error('not_found', 404);
    if (identity.role !== 'owner' && record.owner !== identity.email) return error('forbidden', 403);
    const blob = await env.VAULT.get(record.object_key);
    if (!blob) return error('not_found', 404);
    const hdr = { 'Content-Type': record.mime_type, 'Content-Disposition': `attachment; filename="${record.filename.replace(/["\\]/g, '_')}"`, 'Cache-Control': 'private, no-store' };
    return new Response(blob.body, { headers: hdr });
  }
  return error('not_found', 404);
}

export async function dispatch(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/desk\//,"/api/");
  // Encoded routing segments are rejected before asset lookup, preventing alias ambiguity.
  if (/%/.test(path)) return error('encoded_path_not_supported', 400);
  const method = request.method;
  if (!['GET', 'HEAD', 'POST', 'PUT'].includes(method)) return error('method_not_allowed', 405);
  if (!sameOriginWrite(request)) return error('cross_origin_request_blocked', 403);
  const required = needsRole(path);
  let identity = null;
  if (required) {
    identity = await authenticate(request, env);
    if (!identity) return error('access_denied_or_unconfigured', 403);
    if (required === 'owner' && identity.role !== 'owner') return error('owner_required', 403);
  }
  if (path.startsWith('/api/')) {
    if (method === 'HEAD') return error('method_not_allowed', 405);
    return handleApi(request, env, identity, path);
  }
  // If a reserved private directory or API path is not served, never accidentally fall back publicly.
  if (!env.ASSETS) return error('assets_binding_missing', 503);
  if (isPrivatePath(path) && !identity) return error('access_denied', 403);
  const publicRoutes = {
    '/commands':'/chat.html','/desk':'/index.html','/': '/index.html', '/chat': '/chat.html', '/tools': '/tools.html',
    '/bots': '/bots.html', '/bot-rental': '/bots.html', '/dubbing': '/dubbing.html',
    '/media-studio': '/media-studio.html', '/settings': '/settings.html',
    '/privacy': '/privacy.html', '/terms': '/terms.html', '/404': '/404.html'
  };
  const privateRoutes = {
    '/owner': '/owner/index.html', '/owner/': '/owner/index.html',
    '/owner/chat': '/owner/chat/index.html', '/owner/chat/': '/owner/chat/index.html',
    '/owner/control': '/owner/control/index.html', '/owner/control/': '/owner/control/index.html',
    '/owner/connections': '/owner/connections/index.html', '/owner/connections/': '/owner/connections/index.html',
    '/team': '/team/index.html', '/team/': '/team/index.html',
    '/team/chat': '/team/chat/index.html', '/team/chat/': '/team/chat/index.html',
    '/team/control': '/team/control/index.html', '/team/control/': '/team/control/index.html',
    '/team/connections': '/team/connections/index.html', '/team/connections/': '/team/connections/index.html'
  };
  const mapped = publicRoutes[path] || privateRoutes[path];
  if (mapped) {
    const mappedUrl = new URL(mapped, request.url);
    return env.ASSETS.fetch(new Request(mappedUrl, request));
  }
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env) {
    try {
      const result = await dispatch(request, env);
      return secure(result, request, { privateResponse: request.url.includes('/api/') || isPrivatePath(new URL(request.url).pathname) });
    } catch (e) {
      if (e instanceof RangeError) return secure(error(e.message, 400), request, { privateResponse: true });
      console.error('request_failed', e?.name || 'UnknownError');
      return secure(error('internal_error', 500), request, { privateResponse: true });
    }
  }
};
