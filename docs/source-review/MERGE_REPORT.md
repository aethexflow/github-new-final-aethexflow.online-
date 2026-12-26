# Consolidation record — 2026-12-16

Reviewed available conversation requirements, recent Library metadata (100 entries), project memory/source catalogs, the relevant ZIP source manifests and the uploaded executable. This is a targeted consolidation, not a claim that every old chat and archive was exhaustively tested.

| Source | Decision |
|---|---|
| AethexFlow_Complete_Deploy_2.6.0.zip | Active foundation: gateway, site, D1, account/profile recipes, dynamic task console, desktop, media and admin. |
| AethexFlow_New_Comp.zip, AethexFlow-Modular-RC1.zip, AethexFlow_2_4_2_Cloudflare_Multimodal.zip, AethexFlow_2_3_Implementation (1).zip, AethexFlow_Cloudflare_Review(1).zip, Aethi_Website_Release(1).zip, aethexflow-modular-workers.zip | Compared with the active newer tree; retained newer equivalent active modules rather than replacing them with stale implementations. |
| FINAL-Repo-for-modular-blocks-aethexflw-site-main(1).zip, AethexFlow-online-2026.zip | Earlier GUI modules and legacy site/owner source preserved separately under owner-tools/legacy-gui. |
| web.rar | Exact historical archive preserved in owner-tools; not extracted or tested; not deployed. |
| AethexFlow_Smart_Builder_Deploy_v2.1_Repair.zip | Reused repaired browser login, Cloudflare preflight, wheel caching, interpreter discovery and builder, pointing to the consolidated tree; integrated new local build self-test. |
| AethexFlow_Licensed_Branded_EXE_Builder_v1.0.zip | Kept original licensing/branding builder as separate owner tool; no replacement of licensing Worker. |
| AethexFlow_All_Round_Video_Editor.zip | Preserved original editor GUI; reuse its exact render/FFmpeg code in the active local video tool adapter. |
| AethexFlow_Store_Studio_v1.0 (2).zip, AethexFlow_Aethi_Natural_Language_Editor(1).zip | Exact separate original product archives preserved, not force-merged into the running site. |
| AethexFlow_Private_Source_Library.zip and earlier source-catalog work | Original source evidence already represented by unchanged D1 SQL (56 recipe rows, 39 source records); historical full archive is not redundantly copied. |
| AethexFlow_D1_Recipes.sql | Preserved byte-for-byte, imported by deployment. |
| Aethi.exe uploaded in this conversation | Preserved byte-for-byte under owner-only reference, older 1.6.0 binary; upgraded source is 1.8.0. |
| AVAILABLE_COMPONENTS.md, SOURCE_OF_TRUTH.md, AethexFlow_PROJECT_MEMORY(2).md | Archived original source review notes alongside this report. |

New integration: attachments -> AI workflow, configurable planner policy in D1, canonical and user copy preservation, live console/preview, reference-image generation/editing, real FFmpeg tool, model configuration from owner, repaired build/deploy paths. Existing code remains the active foundation. Historical records are not asserted to be new runtime capabilities just because their source was preserved.

The full release ZIP is for the owner only. Keep original products, D1 SQL, owner tooling and configuration private. Do not upload this whole ZIP to a static hosting service; Wrangler deploys designated public assets and server code only. External local resources (GGUF, Python, FFmpeg, compatible OCR and browsers) are reused when installed; their absence from the ZIP is not itself a failed dependency.
