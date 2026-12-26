# AethexFlow Premium 2.0 — source implementation

**Release status: NOT certified for production.** No build, test, browser screenshot verification, live API request, GitHub push or deployment was performed. This archive contains implementation work, not a verified release.

## Changes
- Premium presentation layer: `gateway/public/afx/premium.css` and `premium.js`, separate from the runtime. Existing account, navigation, chat streaming, history, preview and legacy creator APIs remain connected. Discover has searchable module cards and an editable chat starting point.
- Voice: added microphone recording (up to 20 seconds, 150 KB cap), language-specific speaker choices, and short in-memory conversation context. This uses real Workers AI TTS/STT and LLM calls when configured; it is **turn-based**, not full-duplex live speech. English/Spanish cloud speech output; existing local voice cloning preserved.
- Cloud media: private `blocks/block-media` Worker plus a Cloudflare Container with Python and FFmpeg. Single-file MP4 conversion, bounded trim and MP3 extraction; no shell commands, no arbitrary file/URL access, non-root process, no internet, temporary files and bounded concurrency. The existing local multitrack editor and standalone web Dubbing Player are separate and preserved. Cloud Media is not a professional multitrack cloud editor.
- AI Tool Runner: real allowlisted channel audit, text summarization and translation server actions; the audit fetches actual API data before model interpretation. Accessible directly and from chat. This is explicit selection, not autonomous general-purpose execution.
- Detailed Channel Auditor: restored title/description/cadence, engagement, category mix and per-video diagnostic scoring; Lemon Squeezy validation against operator-configured product/variant; actual YouTube thumbnails in report PDF where available. The existing free audit and CSV import are retained. Licensed feature is not automatically enabled.
- New endpoints are authenticated and rate-limited; the media upload is bounded. Configuration and media service deployment are opt-in. Prior source/recovery files retained privately.

## Operator configuration (do not publish recovery source)
Use existing gateway D1/KV/R2 bindings and secrets. Set `AF_VOICE_ENABLED=true` only after approving inference costs and model availability. Set `YOUTUBE_API_KEY` and `AF_AUDIT_PRODUCT_ID`, `AF_AUDIT_VARIANT_ID` to the correct existing license product and variant. No guessed IDs or secrets are included.

Cloud Media requires a paid Cloudflare Containers-enabled account, Docker and a Wrangler version supporting Durable Object container configuration. Deploy the media service separately with `npm run deploy:media` before deploying the gateway with `AF_MEDIA_ENABLED=true` via the existing setup script. The setup script adds the service binding only when explicitly enabled. The normal gateway configuration remains disabled by default. `deploy:all` includes media only when that flag is true. The existing deployment scripts perform checks/dry-runs; do not invoke them until the owner authorizes validation. The private media Worker must not have a public route.

Documentation used for implementation: https://developers.cloudflare.com/containers/get-started/ and https://developers.cloudflare.com/workers-ai/models/aura-2-en/ . No live model response or container build was verified.

## Remaining release blockers
- Full-duplex realtime voice, broader multilingual cloud TTS/cloning, server-side multitrack editing, and a general-purpose autonomous agent are not fully implemented.
- Original standalone Windows/Android dubbing application source/binaries have not been established. Web Dubbing Player is not a replacement for a native product.
- Old Netlify automation scheduler, OAuth/connector and private RAG/knowledge functions are preserved under recovery, not all migrated. Full legacy paid audit compatibility (all plan entitlements, old category labels, original report presentation) requires owner configuration and integration.
- Module discovery artwork is explicitly identified as illustrations, not genuine UI screenshots. Real live audit video thumbnails and existing published product images are used where available. Actual module screenshots still need to be captured from a functioning browser environment.
- All modified code needs owner-authorized integration and security review; responsive visuals and production deployment are unverified. The previous integration notes and inventory remain historical; do not interpret them as proof of current functionality.

## File changes
See `PREMIUM_2_CHANGED_FILES.txt` for exact added/updated files. The original unified archive remains unchanged.
