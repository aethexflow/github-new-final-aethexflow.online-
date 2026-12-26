# AethexFlow 2.7.1 integrated deployment

## Source preserved
- Base: owner-provided AethexFlow_Ultimate_Deploy_2.7.1.zip.
- Reused the actual Release Builder 1.0 source from 16 December. Its builder_core.py,
  deploy_core.py, project_io.py and runtime_discovery.py match the existing repaired
  Smart Builder engine byte-for-byte before integration.
- The four existing Workers, Aethi 1.8.0 source, exact D1 recipe corpus, tool packs,
  archived products and original binary evidence remain in their existing places.
- The integrated release launcher defaults to the extracted package. It supports
  website-only or full release, optional compatible existing Aethi EXE, installed
  browser selection, failed-stage reporting and account/D1 UUID confirmation.
- Updated declared platform and gateway release to 2.7.1, made the live checker
  use the packaged version, added the existing Desk migration to deployment, and
  guarded standalone Aethi uploads against stale version / invalid runtime evidence.
  No new product scope or source module rewrite.

## Locally confirmed
- Source suite, Worker imports, source and ZIP attachment extraction, account and
  signed device pairing, actual Python gateway workflow, actual file/ZIP output.
- Image/model interface uses provider fixtures; this is not live inference.
- D1 schema plus Desk migration and 56 recipe / 39 source records imported twice
  safely in local SQLite.
- Repaired Smart Builder OAuth URL handling, selected browser callback, project
  detection, cached archive extraction, and dry-run/deploy command construction
  verified by offline fixtures. No remote requests during these fixture tests.
- Release Builder orchestration checks include cancellation, failed checks,
  wrong D1 UUID, existing trusted EXE reuse, rebuild path, full release ordering,
  website-only mode and the public hash-verification stage (fixture).
- The original 1.6.0 EXE is owner-only reference evidence, never automatically
  chosen by the integrated launcher as a current release.

## Not verified
Cloudflare remote account login, Wrangler real bundle/deployment, current domain
routes, actual Workers AI inference/quota, Windows native EXE compilation/launch,
native Tk UI on Windows and the deployed public download. This workspace cannot
access the npm registry (403). The separate private/team Desk paths still need
their own Cloudflare Access configuration. Runtime/local resource availability
must be confirmed on the owner's machine. Nothing has been deployed remotely.
