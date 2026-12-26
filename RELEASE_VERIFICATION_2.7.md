# AethexFlow 2.7.0 / Aethi 1.8.0 — release evidence

## Actual checks completed for this source
- Platform source and module checks, additive/idempotent D1 schema and original SQL import (local SQLite).
- Attachment checks: actual large ZIP extraction/source context selection and image input handling; test model response fixture.
- Account/device connection: separate authenticated accounts, HMAC-signed device calls, replay and cross-account rejection, actual Python executor, local compatible-model adapter with test endpoint.
- Workflow: invalid primary response -> configured fallback, model fixture receives extracted source and image, canonical + separately encrypted per-account D1 recipe records, distinct account visibility, edited recipe, actual Python device handling five file operations (generated source, text and ZIP outputs).
- Consolidated: owner-only recipe policy, 56 original recipes and 39 source records, consent and Cloudflare multipart image-generation/reference request with a fixture response and image format verification, frontend JS syntax checks.
- Python source compilation, registration of nine optional trusted extension actions, repaired builder smoke and repair checks.
- Real FFmpeg operation: generated local source, trimmed/merged two ranges, mixed audio and rendered title, actual 1.750s verified MP4 and JPEG preview. Reproducible via tool-packs/video-editor/verify.py.
- Exact original SQL and owner-supplied legacy executable verified by SHA-256 in archive. Original code/evidence isn't automatically assumed to be an executable tool.

## Verification still required on the intended environment
- Live Cloudflare account authentication, Wrangler install and live/dry-run deployment, routes, D1 migration on the chosen remote database, actual Workers AI inference for the owner's supplied model IDs, optional external generation providers and native image-model calls.
- Windows build and launch of Aethi 1.8.0, native audio/UI automation and real Windows desktop screenshots/interaction. Source includes build self-test and refuses to publish the preserved old binary in place of the newly built release.
- Complete interactive browser GUI session: Chromium executable unavailable in this environment; source syntax and endpoint tests are not browser confirmation.
- Existing production resources, secrets, plan/release signing policy and licensing service: confirm separately; this package has not been deployed.
- The older user-uploaded EXE (1.6.0) remains exact, as an owner-only reference. It lacks a required Vosk native library in its archived build; use the updated build scripts, do not publish this archived binary as 1.8.
- Optional image generation and photo editing require explicit compatible Workers AI image model configuration; cloud video generation requires the existing optional provider configuration. The verified local video renderer does not need these cloud providers.
- The full earlier RAR is preserved as an owner-only historical reference; its contents were not extracted or tested here.

## Source decisions
See docs/source-review/MERGE_REPORT.md. Generated workflow code is stored exactly; execution is performed by Aethi using its registered capabilities, approved workspace and user consent. No success status is emitted until operation results are reported; arbitrary unknown tasks are not represented as completed.

Open START_HERE.md for launchers and live acceptance.
