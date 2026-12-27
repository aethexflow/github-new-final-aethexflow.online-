-- AethexFlow v1.0.0 Modular Cloudflare Blocks + GTA-5 Style Mods & Scripts Overlay Schema
-- Apply through the isolated deployment command only.

CREATE TABLE IF NOT EXISTS blocks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'automation',
  binding_name TEXT,
  entry_route TEXT DEFAULT '/execute',
  enabled INTEGER DEFAULT 1,
  sort_order INTEGER DEFAULT 10,
  ui_schema_json TEXT NOT NULL,
  config_json TEXT DEFAULT '{}',
  updated_at TEXT DEFAULT (datetime('now'))
);

-- GTA-5 Style mods/ Overlay Table: preview UI/config changes safely without touching production `blocks`
CREATE TABLE IF NOT EXISTS block_mods (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'automation',
  binding_name TEXT,
  entry_route TEXT DEFAULT '/execute',
  enabled INTEGER DEFAULT 1,
  sort_order INTEGER DEFAULT 10,
  ui_schema_json TEXT NOT NULL,
  config_json TEXT DEFAULT '{}',
  status TEXT DEFAULT 'preview', -- preview | promoted | discarded
  change_summary TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

-- GTA-5 Style scripts/ Pluggable Hook Table: hot-toggleable runtime scripts without redeploy
CREATE TABLE IF NOT EXISTS runtime_scripts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  hook_event TEXT NOT NULL DEFAULT 'on_bot_run', -- on_chat | on_bot_run | on_video_plan
  action_type TEXT NOT NULL DEFAULT 'transform', -- transform | notify_webhook | guard_block
  script_config_json TEXT NOT NULL DEFAULT '{}',
  status TEXT DEFAULT 'preview', -- preview | active | disabled
  version TEXT DEFAULT '1.0.0',
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS block_deployments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  block_id TEXT NOT NULL,
  version TEXT NOT NULL,
  snapshot_json TEXT,
  changelog TEXT,
  deployed_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_configs (
  user_id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  theme TEXT DEFAULT 'light',
  environment TEXT DEFAULT 'hybrid',
  enabled_blocks_json TEXT DEFAULT '["chat","automation","video-plan","video-dub","aethi-hub"]',
  preferences_json TEXT DEFAULT '{}',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bot_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  block_id TEXT NOT NULL,
  bot_type TEXT NOT NULL,
  status TEXT NOT NULL,
  input_json TEXT,
  output_json TEXT,
  duration_ms INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS aethi_tasks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  task_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT DEFAULT 'queued',
  result_json TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor TEXT,
  action TEXT,
  meta_json TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bot_runs_user ON bot_runs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_aethi_tasks_user_status ON aethi_tasks(user_id, status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_blocks_enabled ON blocks(enabled, sort_order ASC);
CREATE INDEX IF NOT EXISTS idx_block_mods_status ON block_mods(status, sort_order ASC);
CREATE INDEX IF NOT EXISTS idx_runtime_scripts_status ON runtime_scripts(status, hook_event);

INSERT OR IGNORE INTO blocks (id, name, version, category, binding_name, entry_route, enabled, sort_order, ui_schema_json, config_json)
VALUES
(
  'chat',
  'Ask Aethi',
  '1.0.0',
  'ai',
  'BUILTIN_CHAT',
  '/api/chat',
  1,
  1,
  '{"tabLabel":"Ask Aethi","badge":"Edge + Local","description":"Privacy-first AI copilot routed through Aethi persona.","fields":[{"name":"prompt","label":"Message","type":"textarea","placeholder":"Ask Aethi to plan a workflow, summarize data, or queue a local PC task...","required":true},{"name":"mode","label":"Execution Mode","type":"select","options":["auto","edge","local-aethi"],"default":"auto"}],"submitLabel":"Send to Aethi"}',
  '{}'
),
(
  'automation',
  'Automation Bots',
  '1.0.0',
  'automation',
  'BLOCK_AUTOMATION',
  '/execute',
  1,
  2,
  '{"tabLabel":"Automation Bots","badge":"4 Live Bots","description":"Run HTTP Web Monitor, AI Content Digest, Webhook Relay, or Batch Data Normalizer via Service Binding.","fields":[{"name":"botType","label":"Bot Module","type":"select","options":["http-monitor","ai-digest","webhook-relay","data-normalizer"],"default":"http-monitor"},{"name":"target","label":"Target URL or Endpoint","type":"text","placeholder":"/api/health"},{"name":"payload","label":"Payload / Raw Data (JSON or CSV)","type":"textarea","placeholder":"{\"sample\":\"data\"}"}],"submitLabel":"Run Bot"}',
  '{"timeoutMs":8000}'
),
(
  'video-plan',
  'Video Studio Planner',
  '1.0.0',
  'media',
  'BLOCK_VIDEO_PLAN',
  '/execute',
  1,
  3,
  '{"tabLabel":"Video Planner","badge":"FFmpeg Ready","description":"Generate numeric scene timelines (in_sec, len_sec, audio) and dispatch render jobs to Local Aethi.","fields":[{"name":"topic","label":"Video Topic / Script Brief","type":"text","placeholder":"30s product launch reel for AethexFlow"},{"name":"aspect","label":"Aspect Ratio","type":"select","options":["9:16","16:9","1:1"],"default":"9:16"},{"name":"durationSec","label":"Total Duration (sec)","type":"number","default":30}],"submitLabel":"Generate Timeline"}',
  '{"defaultFps":30}'
),
(
  'video-dub',
  'Video Dubbing Player',
  '1.0.0',
  'media',
  'LOCAL_MEDIA_BRIDGE',
  '/api/media/start',
  1,
  4,
  '{"tabLabel":"Dubbing Player","badge":"Local FFmpeg","description":"Synchronized video + dubbed audio + WebVTT/SRT preview bridged to local Aethi Hub /api/media/start.","fields":[{"name":"videoPath","label":"Local Video File Path","type":"text","placeholder":"C:\\\\Videos\\\\input.mp4"},{"name":"audioPath","label":"Dubbed Audio Path (WAV/MP3)","type":"text","placeholder":"C:\\\\Videos\\\\dub_ur.wav"},{"name":"subtitlePath","label":"Subtitle File (.srt / .vtt)","type":"text","placeholder":"C:\\\\Videos\\\\captions.srt"}],"submitLabel":"Start Local FFmpeg Dub"}',
  '{"hubPort":7051}'
),
(
  'aethi-hub',
  'Local Aethi Hub',
  '1.0.0',
  'system',
  'BUILTIN_AETHI',
  '/api/aethi/pair',
  1,
  5,
  '{"tabLabel":"Aethi Hub","badge":"On-Device","description":"Pair your Windows Aethi Hub using a 6-digit KV code, download the bridge, or queue local tasks.","fields":[{"name":"pairCode","label":"6-Digit Pairing Code","type":"text","placeholder":"482910"}],"submitLabel":"Pair Local Hub"}',
  '{"ttlSeconds":600}'
);

CREATE TABLE IF NOT EXISTS api_rate_windows (
  bucket TEXT NOT NULL,
  window INTEGER NOT NULL,
  hits INTEGER NOT NULL,
  PRIMARY KEY(bucket, window)
);
CREATE INDEX IF NOT EXISTS idx_rate_window ON api_rate_windows(window);

-- Additive account and device schema. Existing guest workspaces are retained.
CREATE TABLE IF NOT EXISTS accounts (
 user_id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
 salt TEXT NOT NULL, recovery_hash TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS account_sessions (
 token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_account_sessions_user ON account_sessions(user_id);
CREATE TABLE IF NOT EXISTS account_devices (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, hardware_hash TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_account_devices_user ON account_devices(user_id);
CREATE TABLE IF NOT EXISTS device_grants (
 token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_device_grants_user ON device_grants(user_id);

CREATE TABLE IF NOT EXISTS device_keys(device_id TEXT PRIMARY KEY,public_key TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS device_nonces(device_id TEXT NOT NULL,nonce TEXT NOT NULL,expires_at INTEGER NOT NULL,PRIMARY KEY(device_id,nonce));
CREATE INDEX IF NOT EXISTS idx_device_nonces_expiry ON device_nonces(expires_at);
CREATE TABLE IF NOT EXISTS local_tickets(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,device_id TEXT NOT NULL,session_hash TEXT NOT NULL,action TEXT NOT NULL,payload_hash TEXT NOT NULL,cipher_key TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_local_tickets_expiry ON local_tickets(expires_at);

CREATE TABLE IF NOT EXISTS task_device_bindings(task_id TEXT PRIMARY KEY,device_id TEXT NOT NULL);

-- Additive only: the existing block registry and accounts remain unchanged.
CREATE TABLE IF NOT EXISTS afx_ui_releases (
  hash TEXT PRIMARY KEY CHECK(length(hash)=64), created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS afx_ui_active (
  slot TEXT PRIMARY KEY CHECK(slot='public'), hash TEXT REFERENCES afx_ui_releases(hash),
  previous_hash TEXT REFERENCES afx_ui_releases(hash), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT OR IGNORE INTO afx_ui_active(slot,hash) VALUES('public',NULL);


CREATE TABLE IF NOT EXISTS chat_history_v1 (
  user_id TEXT NOT NULL, message_id TEXT NOT NULL, created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL, pinned INTEGER NOT NULL DEFAULT 0,
  iv TEXT NOT NULL, ciphertext TEXT NOT NULL,
  PRIMARY KEY(user_id,message_id)
);
CREATE INDEX IF NOT EXISTS chat_history_user_time ON chat_history_v1(user_id,created_at,message_id);
CREATE INDEX IF NOT EXISTS chat_history_expiry ON chat_history_v1(expires_at);

CREATE TABLE IF NOT EXISTS chat_threads_v2 (user_id TEXT NOT NULL, thread_id TEXT NOT NULL, updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, title_iv TEXT NOT NULL, title_cipher TEXT NOT NULL, PRIMARY KEY(user_id,thread_id));
CREATE INDEX IF NOT EXISTS chat_threads_v2_expiry ON chat_threads_v2(expires_at);
CREATE TABLE IF NOT EXISTS chat_message_threads_v2 (user_id TEXT NOT NULL, message_id TEXT NOT NULL, thread_id TEXT NOT NULL, PRIMARY KEY(user_id,message_id));
CREATE INDEX IF NOT EXISTS chat_message_threads_v2_lookup ON chat_message_threads_v2(user_id,thread_id,message_id);

CREATE TABLE IF NOT EXISTS software_catalog_v1 (
 sku TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL,
 platform TEXT NOT NULL, version TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')),
 package_key TEXT, package_name TEXT, package_size INTEGER, package_etag TEXT, package_sha256 TEXT,
 revision INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL
);

-- Additive agent presence; no changes to existing accounts or task records.
CREATE TABLE IF NOT EXISTS aethi_device_presence (device_id TEXT PRIMARY KEY,last_seen INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_aethi_tasks_user_time ON aethi_tasks(user_id,created_at,id);

-- Additive dynamic executor registry and account-scoped workflows.
CREATE TABLE IF NOT EXISTS aethi_capabilities (
 device_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, revision TEXT NOT NULL,
 tools_json TEXT NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS aethi_caps_user ON aethi_capabilities(user_id);
CREATE TABLE IF NOT EXISTS aethi_workflow_policy (
 id INTEGER PRIMARY KEY CHECK(id=1), planner_provider TEXT NOT NULL DEFAULT '',
 instructions TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO aethi_workflow_policy(id) VALUES(1);
CREATE TABLE IF NOT EXISTS aethi_workflows (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
 revision TEXT NOT NULL, goal TEXT NOT NULL, steps_json TEXT NOT NULL,
 model TEXT NOT NULL, task_id TEXT UNIQUE, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS aethi_workflows_user ON aethi_workflows(user_id,created_at);
CREATE TABLE IF NOT EXISTS aethi_workflow_events (
 workflow_id TEXT NOT NULL, user_id TEXT NOT NULL, seq INTEGER NOT NULL,
 step INTEGER NOT NULL, phase TEXT NOT NULL, created_at INTEGER NOT NULL,
 PRIMARY KEY(workflow_id,seq)
);

-- Additive signed, account-scoped live workflow display and cooperative stop.
CREATE TABLE IF NOT EXISTS aethi_workflow_live (
 workflow_id TEXT PRIMARY KEY,user_id TEXT NOT NULL,seq INTEGER NOT NULL DEFAULT 0,
 step INTEGER NOT NULL DEFAULT 0,console_text TEXT NOT NULL DEFAULT '',
 frame_b64 TEXT,frame_at INTEGER,updated_at INTEGER NOT NULL,
 stop_requested INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_aethi_live_user ON aethi_workflow_live(user_id,updated_at);

-- Central recipe registry + independently encrypted per-account profile copies.
CREATE TABLE IF NOT EXISTS aethi_recipe_templates (
 id TEXT PRIMARY KEY,schema_version INTEGER NOT NULL DEFAULT 1,template_json TEXT NOT NULL,
 created_at INTEGER NOT NULL,verified_runs INTEGER NOT NULL DEFAULT 0,
 source_user_id TEXT NOT NULL,source_iv TEXT NOT NULL,source_cipher TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_aethi_recipe_source ON aethi_recipe_templates(source_user_id);
CREATE TABLE IF NOT EXISTS aethi_profile_recipes (
 id TEXT PRIMARY KEY,user_id TEXT NOT NULL,template_id TEXT NOT NULL,model TEXT NOT NULL,
 payload_iv TEXT NOT NULL,payload_cipher TEXT NOT NULL,created_at INTEGER NOT NULL,
 last_used_at INTEGER NOT NULL,last_result TEXT NOT NULL DEFAULT 'planned',verified_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_aethi_profile_recipes_user ON aethi_profile_recipes(user_id,last_used_at DESC);
CREATE TABLE IF NOT EXISTS aethi_recipe_runs (
 workflow_id TEXT PRIMARY KEY,user_id TEXT NOT NULL,profile_recipe_id TEXT NOT NULL,
 template_id TEXT NOT NULL,verified_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_aethi_recipe_runs_user ON aethi_recipe_runs(user_id,profile_recipe_id);

-- Isolated next deployment: owner-controlled runtime values.
CREATE TABLE IF NOT EXISTS afx_next_policy (id INTEGER PRIMARY KEY CHECK(id=1),settings_json TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS afx_download_grants (user_id TEXT PRIMARY KEY REFERENCES accounts(user_id) ON DELETE CASCADE);

-- Owner-only product readiness ledger; catalog delivery remains in software_catalog_v1.
CREATE TABLE IF NOT EXISTS afx_product_pipeline_v1 (
 id TEXT PRIMARY KEY,
 title TEXT NOT NULL, reference TEXT NOT NULL DEFAULT '',
 stage TEXT NOT NULL DEFAULT 'backlog' CHECK(stage IN ('backlog','development','testing','blocked','release-ready')),
 qa_json TEXT NOT NULL DEFAULT '{}', evidence TEXT NOT NULL DEFAULT '',
 blocker TEXT NOT NULL DEFAULT '', next_action TEXT NOT NULL DEFAULT '',
 source_version TEXT NOT NULL DEFAULT '', source_revision INTEGER,
 revision INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_afx_product_pipeline_stage ON afx_product_pipeline_v1(stage,updated_at);
