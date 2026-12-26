import { ownerCatalog } from '../../gateway/src/software-catalog.ts';
import { cleanUI } from '../../gateway/src/ui-release.ts';
import { presentation } from './runtime-contract.ts';
export interface Env {
  DB: D1Database;
  BLOCK_CACHE: KVNamespace;
  ASSETS_BUCKET: R2Bucket;
  ASSETS: Fetcher;
  WORKERS_AI: Ai;
  ADMIN_API_KEY?: string;
  SITE_URL?: string;
}

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function isAuthorized(request: Request, env: Env): boolean {
  const key = request.headers.get('X-Admin-Key') || '';
  return Boolean(env.ADMIN_API_KEY && key === env.ADMIN_API_KEY);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'Content-Type, X-Admin-Key',
        },
      });
    }

    if (path === '/owner/health' && request.method === 'GET') {
      return json({ ok: true, service: 'aethexflow-owner-admin', version: '1.0.0' });
    }

    // All /owner/* API routes require ADMIN_API_KEY
    if (path.startsWith('/owner/')) {
      if (!isAuthorized(request, env)) {
        return json({ ok: false, error: 'Unauthorized: valid X-Admin-Key required' }, 401);
      }

      const catalog=await ownerCatalog(request,env,path);if(catalog)return catalog;
      // D1 control layer: owner can tune planning without a desktop update.
      if(path==='/owner/recipes'&&request.method==='GET'){
        const policy=await env.DB.prepare('SELECT planner_provider,instructions FROM aethi_workflow_policy WHERE id=1').first();
        const generated=await env.DB.prepare('SELECT COUNT(*) AS count,COALESCE(SUM(verified_runs),0) AS verified FROM aethi_recipe_templates').first();
        const profiles=await env.DB.prepare('SELECT COUNT(*) AS count FROM aethi_profile_recipes').first();
        const recent=await env.DB.prepare('SELECT id,template_json,created_at,verified_runs FROM aethi_recipe_templates ORDER BY created_at DESC LIMIT 40').all();
        // The preserved source catalog is optional until the owner imports the exact SQL.
        let preserved:any=null;try{preserved=await env.DB.prepare('SELECT (SELECT COUNT(*) FROM aethi_recipes) AS recipes,(SELECT COUNT(*) FROM aethi_recipe_sources) AS sources').first();}catch{}
        return json({ok:true,policy,generated,profiles,preserved,templates:recent.results.map((r:any)=>({id:r.id,template:JSON.parse(r.template_json),createdAt:r.created_at,verifiedRuns:r.verified_runs}))});
      }
      if(path==='/owner/recipes/policy'&&request.method==='POST'){
        if(request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)return json({ok:false,error:'Origin mismatch'},403);
        const raw=await request.text();if(new TextEncoder().encode(raw).length>24000)return json({ok:false,error:'Policy too large'},413);
        let body:any;try{body=JSON.parse(raw);}catch{return json({ok:false,error:'Invalid policy'},400);}
        if(typeof body?.planner_provider!=='string'||body.planner_provider.length>200||!/^[a-zA-Z0-9_@:.\/-]*$/.test(body.planner_provider)||typeof body.instructions!=='string'||body.instructions.length>4000||body.instructions.includes('\x00')||body.confirmed!==true)return json({ok:false,error:'Valid provider, instructions and confirmation required'},400);
        await env.DB.prepare('INSERT INTO aethi_workflow_policy(id,planner_provider,instructions) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET planner_provider=excluded.planner_provider,instructions=excluded.instructions').bind(body.planner_provider,body.instructions).run();
        return json({ok:true,policy:{planner_provider:body.planner_provider,instructions:body.instructions}});
      }


      // The public UI and CLI use one R2/D1 release registry. No executable code is published here.
      if(path==='/owner/presentation/thumbnail'&&request.method==='POST'){
        const type=request.headers.get('content-type')||'';if(!['image/png','image/jpeg','image/webp'].includes(type))return json({ok:false,error:'PNG, JPEG or WebP only'},415);
        const reader=request.body?.getReader();if(!reader)return json({ok:false,error:'Missing image'},400);let size=0;const chunks:Uint8Array[]=[];
        try{while(true){const c=await reader.read();if(c.done)break;size+=c.value.length;if(size>2*1024*1024){void reader.cancel();return json({ok:false,error:'2 MB maximum'},413);}chunks.push(c.value);}}finally{reader.releaseLock();}
        const bytes=new Uint8Array(size);let pos=0;for(const c of chunks){bytes.set(c,pos);pos+=c.length;}
        const ascii=(a:number,b:number)=>String.fromCharCode(...bytes.slice(a,b));const valid=type==='image/png'?size>24&&bytes[0]===137&&ascii(1,4)==='PNG'&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10:type==='image/jpeg'?size>4&&bytes[0]===255&&bytes[1]===216&&bytes[size-2]===255&&bytes[size-1]===217:size>12&&ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP';
        if(!valid)return json({ok:false,error:'Invalid image signature'},400);const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');await env.ASSETS_BUCKET.put('ui/thumbnails/'+hash,bytes,{httpMetadata:{contentType:type}});return json({ok:true,hash});
      }
      if(path==='/owner/presentation'&&request.method==='GET'){
        const row=await env.DB.prepare("SELECT hash,previous_hash FROM afx_ui_active WHERE slot='public'").first<{hash:string|null;previous_hash:string|null}>();let active:any=null;
        if(row?.hash){const obj=await env.ASSETS_BUCKET.get('ui/presentation/'+row.hash+'.json');if(!obj)return json({ok:false,error:'Active presentation missing'},503);active={release:row.hash,presentation:cleanUI(await obj.json())};}
        else{const old:any=await env.BLOCK_CACHE.get('runtime:presentation:active','json');if(old?.presentation)active={release:'legacy',presentation:cleanUI(old.presentation)};}
        const draft=await env.BLOCK_CACHE.get('runtime:presentation:draft-v2','json');return json({ok:true,active,draft,defaults:presentation(null),previous:row?.previous_hash||null});
      }
      if(path==='/owner/presentation/stage'&&request.method==='POST'){
        const raw=await request.text();if(raw.length>32768)return json({ok:false,error:'32 KiB maximum'},413);let config:any;try{config=cleanUI(JSON.parse(raw));}catch{return json({ok:false,error:'Invalid presentation fields'},400);}
        for(const hash of Object.values(config.thumbnails||{})){if(!await env.ASSETS_BUCKET.head('ui/thumbnails/'+hash))return json({ok:false,error:'Upload thumbnail before staging'},400);}
        const draft={release:crypto.randomUUID(),presentation:config};await env.BLOCK_CACHE.put('runtime:presentation:draft-v2',JSON.stringify(draft),{expirationTtl:86400});return json({ok:true,draft});
      }
      if(path==='/owner/presentation/publish'&&request.method==='POST'){
        const body:any=await request.json().catch(()=>null);const draft:any=await env.BLOCK_CACHE.get('runtime:presentation:draft-v2','json');if(!draft||draft.release!==body?.release)return json({ok:false,error:'Stage and confirm current draft first'},409);
        const raw=JSON.stringify(cleanUI(draft.presentation));const bytes=new TextEncoder().encode(raw);if(bytes.length>32768)return json({ok:false,error:'32 KiB maximum'},413);const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');await env.ASSETS_BUCKET.put('ui/presentation/'+hash+'.json',bytes,{httpMetadata:{contentType:'application/json'}});
        await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO afx_ui_releases(hash) VALUES(?)').bind(hash),env.DB.prepare("UPDATE afx_ui_active SET previous_hash=hash,hash=?,updated_at=datetime('now') WHERE slot='public' AND (hash IS NULL OR hash<>?)").bind(hash,hash)]);await env.BLOCK_CACHE.delete('runtime:presentation:draft-v2');return json({ok:true,release:hash});
      }
      if(path==='/owner/presentation/rollback'&&request.method==='POST'){
        const r=await env.DB.prepare("UPDATE afx_ui_active SET hash=previous_hash,previous_hash=hash,updated_at=datetime('now') WHERE slot='public' AND hash IS NOT NULL").run();return r.meta.changes?json({ok:true}):json({ok:false,error:'No active release to restore'},404);
      }
      // Owner publishes pre-signed bundles, never signs code on the public service.
      if(path==='/owner/aethi/releases' && request.method==='POST'){
        const limit=3*1024*1024;
        if(Number(request.headers.get('content-length')||0)>limit)return json({ok:false,error:'Release too large'},413);
        const reader=request.body?.getReader();if(!reader)return json({ok:false,error:'Missing release'},400);
        const chunks:Uint8Array[]=[];let size=0;
        try{while(true){const c=await reader.read();if(c.done)break;size+=c.value.length;if(size>limit){void reader.cancel();return json({ok:false,error:'Release too large'},413);}chunks.push(c.value);}}finally{reader.releaseLock();}
        const raw=new Uint8Array(size);let off=0;for(const chunk of chunks){raw.set(chunk,off);off+=chunk.length;}
        let body:any;try{body=JSON.parse(new TextDecoder().decode(raw));}catch{return json({ok:false,error:'Invalid release JSON'},400);}
        const m=body?.manifest;
        if(!m||m.apiVersion!==1||!Number.isSafeInteger(m.sequence)||m.sequence<1||m.launcher!==1||typeof m.version!=='string'||!/^\d+\.\d+\.\d+$/.test(m.version)||!(/^[a-f0-9]{64}$/).test(m.sha256)||typeof body.signature!=='string'||typeof body.bundle!=='string')return json({ok:false,error:'Invalid signed release envelope'},400);
        let bundle:Uint8Array;try{bundle=Uint8Array.from(atob(body.bundle),c=>c.charCodeAt(0));}catch{return json({ok:false,error:'Invalid base64 bundle'},400);}
        const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bundle)),x=>x.toString(16).padStart(2,'0')).join('');
        if(hash!==m.sha256||bundle.length!==m.size)return json({ok:false,error:'Bundle digest or size mismatch'},400);
        const current=await env.ASSETS_BUCKET.get('aethi/releases/current.json');
        const old:any=current?await current.json():null;
        if(old?.release?.manifest?.sequence>=m.sequence)return json({ok:false,error:'Release sequence must increase'},409);
        await env.ASSETS_BUCKET.put('aethi/releases/'+hash+'.zip',bundle);
        await env.ASSETS_BUCKET.put('aethi/releases/current.json',JSON.stringify({ok:true,apiVersion:1,release:{manifest:m,signature:body.signature}}));
        return json({ok:true,version:m.version,sequence:m.sequence,sha256:hash});
      }

      // 1. Inspect Vanilla vs Mods Overlay vs Scripts Folder
      if (path === '/owner/state' && request.method === 'GET') {
        const vanilla = await env.DB.prepare('SELECT id, name, version, enabled, ui_schema_json FROM blocks ORDER BY sort_order ASC').all();
        const mods = await env.DB.prepare("SELECT id, name, version, status, change_summary, updated_at FROM block_mods WHERE status = 'preview' ORDER BY updated_at DESC").all();
        const scripts = await env.DB.prepare('SELECT id, name, hook_event, action_type, status, version, script_config_json, updated_at FROM runtime_scripts ORDER BY updated_at DESC').all();
        const deployments = await env.DB.prepare('SELECT id, block_id, version, changelog, deployed_at FROM block_deployments ORDER BY id DESC LIMIT 15').all();

        return json({
          ok: true,
          previewUrl: `${env.SITE_URL || new URL(request.url).origin}/?preview=mods`,
          vanillaBlocks: vanilla.results || [],
          modsOverlay: mods.results || [],
          scriptsFolder: scripts.results || [],
          recentDeployments: deployments.results || [],
        });
      }

      // 1b. Isolated Preview Schema inside Owner Interface (never exposed on public site)
      if (path === '/owner/preview-schema' && request.method === 'GET') {
        const baseRows = await env.DB.prepare('SELECT * FROM blocks ORDER BY sort_order ASC').all();
        const modRows = await env.DB.prepare("SELECT * FROM block_mods WHERE status = 'preview' ORDER BY sort_order ASC").all();
        const scriptRows = await env.DB.prepare("SELECT * FROM runtime_scripts WHERE status IN ('preview','active')").all();
        const merged = new Map<string, any>();
        for (const r of (baseRows.results || []) as any[]) {
          merged.set(r.id, { ...r, uiSchema: JSON.parse(r.ui_schema_json || '{}'), source: 'vanilla' });
        }
        for (const m of (modRows.results || []) as any[]) {
          merged.set(m.id, { ...m, uiSchema: JSON.parse(m.ui_schema_json || '{}'), source: 'mods/' });
        }
        return json({ ok: true, previewBlocks: Array.from(merged.values()), activeAndPreviewScripts: scriptRows.results || [] });
      }

      // 2. Owner Chat -> Stages changes ONLY into mods/ (block_mods) or scripts/ (runtime_scripts) as 'preview'
      if (path === '/owner/chat' && request.method === 'POST') {
        const body: any = await request.json().catch(() => ({}));
        const instruction = String(body.instruction || '').trim();
        if (!instruction) return json({ ok: false, error: 'Instruction is required' }, 400);

        const lower = instruction.toLowerCase();
        const target = lower.includes('script') || lower.includes('hook') ? 'scripts' : 'mods';

        if (target === 'scripts') {
          const scriptId = `scr_${Date.now().toString(36)}`;
          const hookEvent = lower.includes('chat') ? 'on_chat' : lower.includes('video') ? 'on_video_plan' : 'on_bot_run';
          const actionType = lower.includes('block') || lower.includes('guard') ? 'guard_block' : 'transform';

          await env.DB.prepare(
            `INSERT OR REPLACE INTO runtime_scripts (id, name, hook_event, action_type, script_config_json, status, version, updated_at)
             VALUES (?, ?, ?, ?, ?, 'preview', '1.0.0', datetime('now'))`
          )
            .bind(
              scriptId,
              instruction.slice(0, 60),
              hookEvent,
              actionType,
              JSON.stringify({ note: instruction, createdFromChat: true })
            )
            .run();

          return json({
            ok: true,
            stagedIn: 'scripts/',
            status: 'preview',
            scriptId,
            hookEvent,
            previewUrl: `${env.SITE_URL || new URL(request.url).origin}/?preview=mods`,
            message: 'Script staged in scripts/ (preview mode). Production is untouched.',
          });
        }

        // Stage UI/Block change into mods/ (block_mods)
        let blockId = 'video-plan';
        if (lower.includes('auto') || lower.includes('bot')) blockId = 'automation';
        else if (lower.includes('dub')) blockId = 'video-dub';
        else if (lower.includes('chat') || lower.includes('aethi')) blockId = 'chat';

        const baseRow: any = await env.DB.prepare('SELECT * FROM blocks WHERE id = ?').bind(blockId).first();
        if (!baseRow) return json({ ok: false, error: `Base block ${blockId} not found` }, 404);

        const schema = JSON.parse(baseRow.ui_schema_json || '{}');
        if (lower.includes('badge')) {
          schema.badge = 'Updated Mod';
        } else {
          schema.description = `${schema.description || ''} [Mod Preview: ${instruction.slice(0, 80)}]`.trim();
        }
        const nextVersion = `${baseRow.version}-mod`;

        await env.DB.prepare(
          `INSERT OR REPLACE INTO block_mods (id, name, version, category, binding_name, entry_route, enabled, sort_order, ui_schema_json, config_json, status, change_summary, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'preview', ?, datetime('now'))`
        )
          .bind(
            baseRow.id,
            baseRow.name,
            nextVersion,
            baseRow.category,
            baseRow.binding_name,
            baseRow.entry_route,
            baseRow.enabled,
            baseRow.sort_order,
            JSON.stringify(schema),
            baseRow.config_json,
            instruction
          )
          .run();

        return json({
          ok: true,
          stagedIn: 'mods/',
          status: 'preview',
          blockId: baseRow.id,
          previewUrl: `${env.SITE_URL || new URL(request.url).origin}/?preview=mods`,
          message: `Change staged in mods/ for "${baseRow.id}". Vanilla production is untouched.`,
        });
      }

      // 3. Promote mods/ -> Live Production (with snapshot for 1-click rollback)
      if (path === '/owner/mods/promote' && request.method === 'POST') {
        const { results: mods } = await env.DB.prepare("SELECT * FROM block_mods WHERE status = 'preview'").all();
        if (!mods || mods.length === 0) {
          return json({ ok: false, error: 'No preview mods pending promotion' }, 400);
        }

        for (const mod of mods as any[]) {
          const existingBase = await env.DB.prepare('SELECT * FROM blocks WHERE id = ?').bind(mod.id).first();
          if (existingBase) {
            await env.DB.prepare(
              'INSERT INTO block_deployments (block_id, version, snapshot_json, changelog) VALUES (?, ?, ?, ?)'
            )
              .bind(mod.id, (existingBase as any).version, JSON.stringify(existingBase), mod.change_summary || 'Promoted from mods/')
              .run();
          }

          await env.DB.prepare(
            `INSERT OR REPLACE INTO blocks (id, name, version, category, binding_name, entry_route, enabled, sort_order, ui_schema_json, config_json, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          )
            .bind(
              mod.id,
              mod.name,
              mod.version.replace(/-mod$/, ''),
              mod.category,
              mod.binding_name,
              mod.entry_route,
              mod.enabled,
              mod.sort_order,
              mod.ui_schema_json,
              mod.config_json
            )
            .run();

          await env.DB.prepare("UPDATE block_mods SET status = 'promoted', updated_at = datetime('now') WHERE id = ?").bind(mod.id).run();
        }

        await env.BLOCK_CACHE.delete('ui:blocks:v1.0');
        return json({ ok: true, promotedCount: mods.length, kvPurged: true });
      }

      // 4. Discard mods/ (Vanilla stays 100% untouched)
      if (path === '/owner/mods/discard' && request.method === 'POST') {
        await env.DB.prepare("UPDATE block_mods SET status = 'discarded', updated_at = datetime('now') WHERE status = 'preview'").run();
        return json({ ok: true, discarded: true });
      }

      // 5. Toggle Script in scripts/ (preview | active | disabled)
      if (path === '/owner/scripts/toggle' && request.method === 'POST') {
        const body: any = await request.json().catch(() => ({}));
        const id = String(body.id || '').trim();
        const status = String(body.status || 'active');
        if (!id || !['preview', 'active', 'disabled'].includes(status)) {
          return json({ ok: false, error: 'Valid script id and status (preview|active|disabled) required' }, 400);
        }
        await env.DB.prepare("UPDATE runtime_scripts SET status = ?, updated_at = datetime('now') WHERE id = ?").bind(status, id).run();
        return json({ ok: true, id, status });
      }

      // 6. 1-Click Rollback from block_deployments snapshot
      if (path === '/owner/rollback' && request.method === 'POST') {
        const body: any = await request.json().catch(() => ({}));
        const deploymentId = Number(body.deploymentId);
        if (!deploymentId) return json({ ok: false, error: 'deploymentId required' }, 400);

        const dep: any = await env.DB.prepare('SELECT * FROM block_deployments WHERE id = ?').bind(deploymentId).first();
        if (!dep || !dep.snapshot_json) return json({ ok: false, error: 'Snapshot not found' }, 404);

        const snap = JSON.parse(dep.snapshot_json);
        await env.DB.prepare(
          `INSERT OR REPLACE INTO blocks (id, name, version, category, binding_name, entry_route, enabled, sort_order, ui_schema_json, config_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
        )
          .bind(
            snap.id,
            snap.name,
            snap.version,
            snap.category,
            snap.binding_name,
            snap.entry_route,
            snap.enabled,
            snap.sort_order,
            snap.ui_schema_json,
            snap.config_json
          )
          .run();

        await env.BLOCK_CACHE.delete('ui:blocks:v1.0');
        return json({ ok: true, rolledBackBlock: snap.id, restoredVersion: snap.version });
      }
    }

    if (env.ASSETS) return env.ASSETS.fetch(request);
    return json({ ok: false, error: 'Not found' }, 404);
  },
};
