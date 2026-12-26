# AethexFlow Unified — integration candidate 1.1.0

**Status: source integration candidate, not a verified production release.** No tests, builds, deployments, migrations or live API calls were run in this work. Do not deploy directly to production without the owner authorizing validation.

## Architecture
- `gateway/`: canonical Cloudflare gateway, authentication, provider adapters, history, D1/KV/R2 integrations, APIs and public UI.
- `gateway/src/modules/`: independent voice and recovered audit logic.
- `gateway/public/afx/modules.js`: local page registry; `unified.js`/`unified.css`: independently editable UI. Existing D1 block registry still governs cloud blocks.
- `blocks/`: existing independently deployable automation/video planning workers.
- `owner-admin/`, `owner/`: existing staged presentation release and catalog operations.
- `recovery/`: private source preservation, **never publish as static assets**. Separate R8.6 Netlify app and December web/hub apps have incompatible execution/auth contracts; not claimed live.
- `MODULE_STATUS.csv`: module-by-module integration and gaps. `SOURCE_INVENTORY.csv`: original archive member inventory. Original archives remain authoritative for omitted generated dependencies/caches and previous versions of modified files.

## New routes
`/home`, `/dubbing-player`, `/voice-cloud`, existing `/youtube-audit` and `/chat`. Voice APIs `/api/v1/voice/tts`, `/api/v1/voice/stt`, `/api/v1/voice/converse` use same-origin browser account authentication, existing rate protection plus voice caps, explicit consent and Workers AI. Voice disabled by default: set `AF_VOICE_ENABLED=true` in deployment environment after model/quota verification. Audio input limited to 150 KB (base64 in existing 256 KiB request cap). English/Spanish speech output, not continuous live streaming, no cloud cloning. Audio not deliberately persisted by new adapter; cloud provider processing still applies.

YouTube live audit requires existing `YOUTUBE_API_KEY`, browser account and rate configuration. Restored public scoring heuristics and illustrative forecast are not official YouTube analytics. Real API thumbnails on screen; new local raster PDF download supports Unicode rendering, not selectable text or embedded thumbnails. Original print report and local CSV/JSON retained. Paid audit billing and detailed legacy report remain preserved but not routed.

## Required before release
Review the existing binding IDs and secret configuration; do not commit credentials. Install dependencies and prepare PDF.js assets via existing package scripts. Once owner authorizes verification, run the existing quality gate, verify Worker bundling and authenticated API flows on a staging environment, inspect mobile/desktop UI, check voice model response formats and quotas, and verify the production rollback/deploy workflow. No deployment has been performed.

## Known gaps
Not fully migrated: Netlify-specific paid audit, OAuth/connectors/automation scheduler and legacy memory/RAG; old UI is preserved but only logo and selected logic integrated. Native Windows/Android standalone dubbing executable source is not established. Cloud FFmpeg container, true live bidirectional voice, independently executing autonomous agents and full AI tool calling still require implementation and verification. Existing browser editing and recovered local FFmpeg CLI are available source only. Actual module screenshot thumbnails have not been created; no fake screenshots used.

## Updates
Gateway source, each block Worker, owner admin, and local page modules are separate. Use existing release/presentation hash and rollback mechanism for approved UI configuration. For code updates use versioned Worker deployments; do not dynamically load arbitrary remote scripts. Recovery is not an active deployment target.
