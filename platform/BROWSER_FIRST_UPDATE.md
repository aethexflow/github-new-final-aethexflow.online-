# Browser-first GUI update (source candidate)

This incremental release preserves the existing gateway, provider integrations, admin panel, Cloudflare bindings and local Aethi source. It adds the browser-cached public shell, workspace styling, preview, configurable presentation and approved device task dispatch. Fixes device signature verification's hardware-proof naming collision.

## Before production deployment

The update has not been built or functionally validated. The branch is isolated from main. Existing CI may run automatically on push.

The normal gateway deployment applies gateway/schema.sql, which includes the additive presentation tables. If deploying manually without setup.mjs, apply the standalone migration first:

    npx wrangler d1 execute DB --remote --config gateway/wrangler.toml --file gateway/migrations/browser-presentation.sql

Deploy only the gateway using its existing targeted command:

    npm run deploy

Publish configuration after deployment (optional; use --bucket if the bound R2 bucket differs):

    python owner/publish_ui.py publish
    python owner/publish_ui.py status
    python owner/publish_ui.py rollback

Edit owner/presentation.json for approved layout, branding, order, visibility and labels. Publication changes only R2/D1; existing KV configuration is preserved. Never store credentials or private user data in public presentation JSON.

## Limitations

Existing enrolled devices can use the outbound task queue; live connectivity, new pairing, local attachment extraction, indexing, 48-hour archive transfer, archive retrieval and remote cancellation still require the separate client/API compatibility work. Loopback-only actions intentionally report unavailable. Browser public shell is cached, not private chat or API responses. AI and authenticated operations still require network. No measured cost or performance improvement.

Rollback by reverting the update commit and redeploying the gateway. Retain additive D1 tables. If necessary unregister afx-sw.js and remove only Cache Storage entries beginning afx-public-shell-; do not clear user history.
