# AethexFlow AAA workspace · 2.7.1 / Aethi 1.8.0

## Start
Extract this complete project. On Windows run `START_BUILDER.cmd` for the existing guided full build/deploy or website-only option. Rebuild and publish Aethi for the native changes; an old installed EXE will not receive source changes automatically. The original clean-fixed ZIP, D1 data, existing Worker bindings/routes, license DLLs, tool packs and prior functionality are preserved. No live deployment or Windows EXE has been performed in the audit environment.

## Web workspace
- Responsive original AethexFlow visual design, a coherent light/dark surface palette, brand hierarchy, modal surfaces, active navigation and workspace cards.
- Fast CSS entrance/hover/panel transitions, reduced-motion support, visible focus and real status feedback. No animation framework, remote font or new third-party assets.
- Original high-resolution brand PNGs remain intact. Delivery-size WebP variants total 9,430 bytes versus 1,997,913 original bytes (99.5% smaller). This is a source asset measurement, not an end-to-end speed benchmark.
- Navigation and search avoid unnecessary DOM work; chat and workspace search coalesce renders, workflow status redraws only for actual state changes, preserving open parameter panels.
- The splash and card copy no longer use redundant badge/filler text. Home chat input opens the real composer; existing tool routes, account, files and preview are preserved.
- Updated public service-worker cache and asset URLs; old cached revisions are evicted when the new service worker activates.
- Local browser file memory budget under Settings is device-adjusted by default, user adjustable in MiB, with 0 meaning no arbitrary budget. Browser classic ZIP format bounds, CRC, path validation and actual browser memory still apply; use Aethi for ZIP64/large archives.

## Aethi capacity
Open **Runtime capacity** on the Aethi desktop to create/open `%LOCALAPPDATA%\AethexFlow\Aethi\runtime-policy.json`. Save and restart after edits. Each setting can also be supplied by `AETHI_<UPPERCASE_SETTING_NAME>`. A zero value means no arbitrary application cap (except polling must remain positive). The explicit settings and defaults are in `aethi-desktop/runtime_policy.py`. For invalid JSON, restore or correct the file before restarting.

| Previously hardcoded | This build |
|---|---|
| 128 MiB file, 256 MiB archive, 5,000 archive entries | configurable, no arbitrary default; streaming I/O and real disk checks |
| 12 core / 128 workflow actions | no local fixed count; gateway uses serialized packet budget and checked progress indices |
| 1,024 default / 2,048 max output tokens | native model's own default or explicit positive output-token budget |
| 24 native messages, 48 KiB native request, 24 KiB native reply | no count cap; configurable native request/response memory budgets (8/16 MiB defaults) |
| 90 s native read timeout / 120 s response deadline | configurable 600 s default, 0 allows no artificial timeout |
| 10-minute FFmpeg conversion cap, 480/720/1080-only | no fixed local deadline by default; positive even output height incl. 4K |
| 64 KiB JSON format, 1 MiB output | configurable 64 MiB input memory budget, streamed formatting |
| 200 listed files, 100 search results, 2,000 model results, 200 displayed | configurable search/model scan count and duration; uncapped defaults |
| 30 seconds desktop wait, 300 ASCII typing characters | configurable local policies with uncapped defaults |
| 15 s idle queue polling | configurable 5 s default, exponential retry on errors |
| one-hour browser wait even for a running task | wait for actual terminal state or user cancellation; unclaimed queued tasks still expire under the signed API |

Native desktop uses a clearer control grid, dark controls, a capacity settings entry and real completed-step progress (not simulated). Long local model answers exceeding the signed response packet are displayed on Aethi with an explicit website notice, never silently truncated or misrepresented. Cloud local-chat relay remains constrained by its serialized 46 KiB conversation envelope and signed gateway request body; native AI capacity is independent. Existing local model server selection remains provider-neutral; no new bundled GGUF inference engine. Native API uses the configured OpenAI-compatible local runtime. Approval, authenticated device keys, protected paths, explicit target scope, actual provider/model context, browser RAM, protocol bytes and physical disk capacity are preserved.

## Verification
The original integration suite verifies signed account/device pairing, real local file/workflow operations, transport, release manifest, D1 and R2 behavior using local fixtures. Added `aethi-desktop/test_runtime_capacity.py` verifies a 130 MiB copy (byte/hash check), 260 MiB ZIP extraction, >1 MiB JSON, >200 directory entries, 140-step validation, 2160p validation and a native 40-message request with explicit 8,192 tokens and model-default token selection against a local HTTP fixture. No actual inference, deployed Cloudflare endpoints or native Windows GUI/EXE execution is claimed. Browser visual rendering is not verified because this audit environment has no browser executable; JS/import contracts are checked.
