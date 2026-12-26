# AethexFlow 2.4.2 — Cloudflare-first attachment update

Based on the existing 2.4 platform and agent runtime. No database migration is required for this attachment update. Existing Workers, D1, KV, R2 and local clients are preserved.

- Model selection comes from Worker environment variables and the configured AI/service binding. Removed direct third-party chat adapters and their deployment secret wiring. The original model IDs remain in `MODEL_CONFIGURATION.txt` as configuration references only.
- Real local Python/source text extraction, ZIP central directory and CRC validation, local source/content ranking, multi-attachment and image payloads. Browser attachment selection supports adding, removing, drag-and-drop and paste. Follow-up requests reuse the attached files while the chat view remains open.
- AI requests contain selected source text, not merely names; images are real data-URL parts. The selected model is routed to an explicitly configured vision-capable model when necessary. Attachment receipts show what was provided at the gateway boundary.
- Removed small ZIP file size cutoff in chat inspection, mandatory per-file review, direct vendor routing and fixed output token cap for general chat. Browser memory, ZIP integrity, model context, account security and configured request limits remain. Nested archives, encrypted ZIPs, ZIP64, arbitrary binary formats and raw file transfer to the remote Aethi executor are not implemented in this update. PDF support requires the existing PDF.js runtime assets (prepared by npm install).
- Original files stay on-device; extracted text and image previews are transmitted on Send. Credential-like archive paths and vendored dependencies are excluded by default; source code can itself contain sensitive information, so review what you attach. No provider privacy or cost guarantee is inferred from Cloudflare hosting.

## Verification
Run `npm run check`, `node --experimental-strip-types scripts/check-agent.mjs`, and `node --experimental-strip-types scripts/check-attachments.mjs`. Source extraction and gateway model-boundary tests use genuine Python/ZIP data and image bytes, but the AI binding returns a fixture response. This is not a live inference certification. Chromium navigation was blocked by the execution environment (ERR_BLOCKED_BY_ADMINISTRATOR), so visual/browser-interaction verification remains pending.

GitHub edge commit: fb6c03c9859d8dfb1ab4944aa683afa41ae983d0. Full website source transfer via git was blocked by DNS in this environment; use the included push launcher with the existing authenticated Git installation. The public site has not been deployed or live tested in this environment.
