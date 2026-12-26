# AethexFlow — Available source inventory

**Scope:** 668 retrieved Library code/archive/configuration/documentation files plus 5 additional conversation package candidates. The original Library listing contained 786 entries; this is a source-focused audit, not a byte-for-byte backup of every Library item. The 673 inputs resolve to 586 distinct top-level records and 116 additional nested archive records. These are **source/version records**, not a count of distinct products.

**Evidence standard:** The table identifies code present in readable files, not working, deployed, compiled, licensed, or production-ready features. No project code was executed. Source IDs point to the exact version in `PROJECT_CATALOG.csv`; use `MEMBER_INVENTORY.csv` for every archive member and `CODE_INDEX.csv` for extracted symbols and literal routes. Search the catalog for other versions and standalone utilities.

| Existing component family | Available source evidence (examples; full catalog included) |
|---|---|
| Modular public website | S0007 (2.3): `gateway/src/index.ts`, `gateway/public/index.html`, `gateway/wrangler.toml`, `gateway/schema.sql`; S0047 and S0161: final site repository exports. S0005/S0006: additional modular worker/site implementations. |
| AI chat, provider routing and history | S0007: `gateway/src/providers.ts` (`generate`, `streamGenerate`), `chat-history.ts`, `gateway/public/afx/chat-format.js`, `chat-documents.js`. S0386: AI core/provider reference category. |
| Accounts, device linkage, tasks and security | S0007: `accounts.ts`, `security.ts`, `aethi_tasks` schema; S0521: `control-worker/pairing.js`, `remote.js`, SQL schemas, Windows agent; S0509: Site Brain worker and auth bridge. |
| Owner admin, staging and publishing | S0007: `owner-admin/src/index.ts`, owner admin UI, `owner/publish_ui.py`, runtime and UI release contracts; `block_mods`, `runtime_scripts`, `block_deployments` schema. |
| Modular automation and video-plan workers | S0007/S0005/S0006/S0281: automation and video-plan worker entries and Wrangler configurations. S0007 also contains block-media worker, Python render service, timeline renderer and Dockerfile. |
| Website tools, catalog and release distribution | S0007: `modules/tools.ts`, `software-catalog.ts`, `tool-pages.js`, `workspace.js`, `files.js`, `generate-sitemap.mjs`, browser extension source. |
| Website voice, media and audit | S0007: `modules/voice.ts`, `modules/media.ts`, `youtube-audit.ts`, `modules/audit-detail.ts`, `modules/audit-forecast.mjs`, `voice-session.js`, timeline and PDF-report frontend. |
| Private control worker and earlier unified platform | S0520: `workers/control/index.ts`, control Wrangler config, direct-task migration; S0526: Unified 4.6.0 source and command worker; S0469: Workers Deploy 2.7.4; S0447: control/web and web worker sources. These are separate candidates, not a single merged deployment. |
| Local Agent Hub / Model Hub | S0013: `desktop/agent-tools.cjs`, `desktop/source-audit.cjs`, ModelHub source, desktop runtime, MCP integrations, Pyodide/RAG/research workers. Earlier P0/P1, workspace and model hub versions also indexed. |
| Aethi local execution | S0067: Aethi AllRound 1.6.0; S0033: GGUF brain update; S0044: website release; S0314–S0317 and S0265: local-agent family; S0535: Personal Desktop 4.2.0; S0541/S0542: website-device/desktop tray. |
| Local inference and provider bridge | S0390: offline GGUF desktop engine category; S0410: local GGUF/Cloudflare tunnel source; S0013: engine manifests, ModelHub and integration code. Installed runtimes and model weights are excluded from this source vault, not classified as missing. |
| RPA and other third-party source | S0051: RPAForge 0.7.0, core runner, activity registry, daemon/queue, cron/schedules, supervisor, validator, studio UI. S0431: nanobot source. These are reference projects; preserve their notices and licenses. |
| Desktop automation, task engine, browser bridge | N00070: task engine/automation category; S0392: browser bridge and AutoDub player category; S0266: offline task engine. |
| Natural-language media editor | S0008: `aethi_device.py`, `assets/chat-editor.js`, `assets/chat-ui.js`, project/job API, timeline UI and workflow engine. |
| Creator Studio / automated video products | Creator Studio source families, video-creator studio versions, YOPA variants and historical video-factory source (N00095/S0411). Full individual version names in catalog. |
| Licensing worker / SDK | S0238: D1 stable schema, worker, owner UI, C# DLL source and Python client. S0234: HWID-fixed DLL rebuild source. S0061: v4.1.2 bundle worker with `/v1/verify`, activation, bundle and owner routes. S0060: KV variant. S0246: frozen earlier Worker. All are separate candidates, not confirmed active services. Existing compiled DLL records are indexed, not duplicated. |
| Android and desktop remote-control | S0499: integrated Android source; S0507: AnyDesk-style source; S0511–S0514 Android versions; S0516–S0519 command-control versions; S0521 control worker and Windows agent. |
| Code-building and release tools | S0059: Android/Windows builder; S0450: AI Update Control; S0485: Bot Branding & Packaging Studio; S0069: Code Studio; S0011: Factory Desktop v2.1; S0473/S0474: Bot Factory PC/environment; S0062: Local Code Repair. |
| Business utilities | WhatsApp and Shopify source, order/invoice/finance and commission utilities, support tickets, catalog builder, statement tools, render frame checker, silence finder and software update comparer. S0244 contains multiple named software projects. S0341 contains nested business-bot and advanced-bot packages. Individual records in catalog. |
| Recovered web capabilities | N00092: channel audit suite; N00093: website/SEO/domain audits; N00094: creator/native tools; N00095: video factory/rendering; S0389: knowledge/documents/private workspace; S0391: audio/voice/image studio; S0393: monetization/accounts/business; S0394: admin/owner/security operations. |
| Independent source tools | Independent app/utility versions, including BundleShelf, CardWitness, BibClock, ScoreSheet, ScopeLevel, FreeDayDesk, StatementDesk, VaultPull, ReleaseDiff, ScanCollate, YearbookRoll, and additional standalone scripts. Search the full catalog. |
| Historical source recovery | S0409 contains 16 categorized nested packages. S0341 contains 10 nested bot categories/packages. S0411 contains recovered R8.6, Video Factory and earlier local engine source. Nested archive relationships are preserved in `NESTED_ARCHIVES.csv`. |

## Source preservation totals

- 673 input files; 87 exact-byte top-level aliases.
- 702 manifests: 586 distinct top-level records and 116 unique nested archives.
- 30,271 retained file occurrences; 9,877 unique file payloads. Every retained occurrence resolves to its stored SHA-256 object.
- 641,880,746 retained occurrence bytes; 197,164,488 unique payload bytes (444,716,258 fewer duplicate payload bytes in the vault; metadata and compression not included).
- 160,293 inspected archive member records. Installed dependencies/caches, compiled runtimes/data, packaged dependencies, credential-file names and other binary content were indexed but not copied into the source vault. Six duplicate member paths were skipped; no claim that these six contain identical bytes. Originals remain untouched.
- One historical Netlify archive is damaged; a nested Windows Player archive could not be read fully. See `READ_ERRORS.csv`. Five unique Python files produced parse errors during static indexing; code remains retained. Static parse results are not production tests.

The catalog grouping is a heuristic for navigation, not a determination that similarly named archives are the same product. Do not overwrite or delete original archives based on this audit alone.
