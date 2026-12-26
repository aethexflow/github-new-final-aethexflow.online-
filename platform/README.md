# AethexFlow 2.7.1 — clean integrated distribution

Unified Workers-based source integration. See `MERGE_STATUS.md` for tested scope and remaining limitations. Four independently deployable Workers: gateway, owner-admin, automation, video-plan. Aethi is the local executor; AethexFlow is the central AI brain.

## Deployment prerequisites

Node.js 22+, Python 3 for the local quality gate, npm, a Cloudflare account with existing D1/KV/R2 resources, and an appropriately scoped Cloudflare API token. Never commit provider keys or Cloudflare tokens. Keep the repository private if the code is intended to remain proprietary. Review upstream licensing obligations before publishing.

1. `npm install` and `npm run check`.
2. Set the GitHub Actions repository variables: `CLOUDFLARE_ACCOUNT_ID`, `AF_D1_ID`, `AF_D1_NAME`, `AF_KV_ID`, `AF_R2_BUCKET`. Set model lists for configured providers and optional `AF_AI_MAX_OUTPUT_TOKENS`, and `ALLOWED_TARGET_ORIGINS` for explicitly approved automation targets. Model lists are comma-separated.
3. Set repository or production environment secrets: `CLOUDFLARE_API_TOKEN`, `ADMIN_API_KEY`, `AF_RATE_SECRET` (last two random 32+ character strings); optional `AF_CHAT_HISTORY_SECRET`, `YOUTUBE_API_KEY`, `REPLICATE_API_TOKEN` when the corresponding service is enabled. Public AI and block execution are disabled by default; set `AF_PUBLIC_CHAT=true` or `AF_PUBLIC_BLOCKS=true` only after reviewing abuse controls and provider costs.
4. In Actions, run **AethexFlow quality gate and manual deploy** with `deploy=true` on main. It checks source and npm audit, dry-runs all four Worker bundles, initializes D1 without replacing existing block rows, deploys blocks before gateway/admin, and configures Worker secrets. Resource IDs are injected at runtime; generated config is removed afterward.
5. Confirm the actual gateway `/api/health`, admin `/owner/health`, provider responses and workspace authorization on the deployed Workers. Existing apex/live routes are intentionally unchanged; switch them to the verified gateway only after checking existing route conflicts. Cloudflare production access and route migration are not validated by this package.

## Cloudflare connected builds and initial block deployment

Each connected Worker must deploy only itself. Cloudflare Workers Builds sets WRANGLER_CI_OVERRIDE_NAME; deploying multiple configs inside a single connected build can overwrite the connected Worker and leave service targets missing (10143).

One-time bootstrap from the repository root on a trusted machine, outside Workers Builds:

    npm install
    npx wrangler login
    npm run deploy:blocks

This deploys the existing source of both internal block Workers, not placeholders. Use the correct Cloudflare account (set CLOUDFLARE_ACCOUNT_ID if necessary). If using an API token instead of OAuth, it must have permission to create the block Workers. No admin or chat secrets are needed for this blocks-only command.

Then retry the gateway's connected build with root directory /, build command npm install, deploy command npm run deploy. The gateway build migrates the shared D1 schema and deploys only aethexflow-gateway. The executable is published separately; this build never uploads Aethi source. Its build credentials must also have D1/R2 write permissions and its existing build secrets must be present.

For independent connected builds of other Workers, use the same repository and root directory with the corresponding command:

| Worker | Deploy command |
|---|---|
| aethexflow-gateway | npm run deploy |
| aethexflow-block-automation | npm run deploy:automation |
| aethexflow-block-video-plan | npm run deploy:video-plan |
| aethexflow-owner-admin | npm run deploy:admin |

Set watch paths for each component to avoid unnecessary rebuilds. The owner-admin requires its private access controls and ADMIN_API_KEY. Keep both block Workers internal (workers_dev and preview_urls false). For a full manual release outside Workers Builds, use npm run deploy:all, or the existing manual GitHub Actions deployment. Add -- --check to a script to dry-run the selected target. The setup.cmd/setup.sh launchers accept --all for a full deployment. Do not expose or commit credentials.

This change isolates deployment targets; it does not create Workers in the Cloudflare account or verify their live deployment.

## MCP

POST `/mcp` with authenticated `X-User-Id` and `X-User-Token` workspace credentials. Supports initialize, ping, tools/list, and read-only list_models/list_blocks calls. This is a limited JSON-RPC implementation; not a complete externally certified MCP server.

## License

No new license is assigned by this archive. Retain required notices from source donors. If importing into a repository containing Apache-2.0 LICENSE, understand that publishing your own covered source under that license permits downstream reuse and commercial redistribution. The deployment does not depend on the license choice.

The owner-provided KV namespace ID is the default when AF_KV_ID is not configured. An explicit environment value overrides it.

## Aethi distribution
The website serves only the owner-published Windows executable at R2 key `aethi/releases/Aethi.exe`. Upload the compiled, verified executable separately using the R2 dashboard. The legacy source ZIP and ZIP updater endpoints are disabled; the installer endpoint returns 503 until a binary is published. Desktop source is not part of the website main branch. Keep private desktop and commercial licensing development separate from the website; the historical backup branch and Git history are not changed by website updates. Existing source-based updater clients need a compatible binary updater before automatic updates resume. Never publish raw source through R2.

## Website UI

The public shell is in `gateway/public/index.html`, with one stylesheet at `gateway/public/afx/workspace.css`, existing browser behavior at `gateway/public/afx/workspace.js`, and the public-shell cache at `gateway/public/afx-sw.js`. The UI keeps the existing API contracts and D1/R2 presentation registry. Changing approved public presentation JSON does not require redeploying code. Website source changes require a gateway deployment. Licensing Worker, DLL, bots and Windows packaging are out of scope for this repository. This UI update has not been manually validated against production.
