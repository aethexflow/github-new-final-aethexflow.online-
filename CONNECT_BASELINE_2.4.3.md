# AethexFlow 2.4.3 + Aethi Website Edition 1.5.1 — Connect integration

Source baseline: user's AethexFlow-Modular-RC1.zip (platform 2.4.2), plus the
included companions/Aethi_Website_Release(1).zip (Aethi 1.5.0). Existing UI,
local tools, chat history, modules, Cloudflare bindings and local executor remain.
Licensing Worker, Creator Studio, Android and unrelated products are unchanged
and not duplicated in this package. The earlier full archive stays untouched.

## Run and deploy
- `platform/`: existing complete website/Worker source tree. On a Node 22+
  machine with the existing Cloudflare configuration, use npm install,
  npm run check, then npm run deploy -- --gateway --check for the existing
  dry-run. After verifying the target account, use npm run deploy -- --gateway.
  Preserve existing D1/KV/R2 bindings, service bindings and Worker secrets.
  Do not replace a newer live repo with this archive; merge just the changed
  files below if the live repository differs from the baseline.
- `aethi-desktop/BUILD.cmd`: existing Windows EXE builder. Run the resulting
  EXE and follow aethi-desktop/README_FIRST.txt. Existing v1.5.0 compatible
  clients can already process the local-chat wire envelope if installed.
- Real use: Account > Pair Aethi > paste grant in Aethi > configure existing
  local AI runtime > Connect > Chat > My Aethi - Local AI > Send > approve
  on desktop. Each account has its own devices; select a target if several are
  connected. No public port and no cloud AI inference call for this mode.

## Changes
- Website: account pairing grant UI with copy/expiration, active-device filtering,
  built-in local model route even if cloud model loading fails, preserved chat/preview,
  actual signed queue polling with cancel attempt for queued requests, local model
  attribution, compatibility with local document/ZIP text extraction.
- Worker: validates a typed local-chat request, serializes the existing desktop
  protocol, stores actual local-chat classification in D1 while maintaining
  compatibility with earlier signed clients. Device list requires a registered
  signing key. Local chat relay records expire after seven days; expired queued
  local chat payloads are removed on the existing hourly cron. No new database
  migrations, new services or mandatory AI keys.
- Desktop: signed outbound HTTPS adapter reused, new-account setup can configure
  a local AI before connecting, 15s idle / 5s post-work polling.
- Source changes: platform/gateway/src/index.ts, accounts.ts;
  platform/gateway/public/index.html, afx/workspace.js, afx-sw.js;
  platform/gateway/wrangler.toml, platform/package.json;
  aethi-desktop/Aethi.py, README_FIRST.txt. Added integration checks.
  The obsolete APPLY_SITE.py script is superseded by actual integrated source.

## Verification boundary
The source checks and real Worker function + SQLite-backed D1 adapter integration
test passed. The real Python Gateway signed HTTP calls and real HubAdapter HTTP
request to a deterministic OpenAI-compatible test fixture completed; cross-account
access and replay were rejected. Windows DPAPI and hardware ID are substituted
only within the Linux test. The actual GGUF runtime, Windows GUI/EXE build,
production Cloudflare and live browser user flow were not exercised here.
Use `npm run check:connect` from platform with a Python executable providing
Tk, requests and cryptography; set AETHI_TEST_PYTHON if necessary.

## Important privacy and operating scope
The browser frontend and local document extraction run client-side. Aethi
performs local inference via the user's existing model server and local
automation. Account auth, task transit, and synced chat are not offline:
the selected message/context and returned answer pass over HTTPS through the
existing cloud relay and are stored in task records for up to seven days
plus the hourly cleanup interval. Raw attachments and local API keys are not
uploaded by local AI mode; extracted document text is sent with approval.
Local mode supports text/document excerpts, not direct image inference.
Replies return after inference completes; task status is live via polling,
not token-by-token streaming. The website cloud mode and existing preview remain.
