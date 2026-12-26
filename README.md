# AethexFlow · AAA Workspace 2.7.1

AethexFlow's modular Cloudflare platform and Aethi 1.8.0 local Windows executor. See [AAA release notes](AAA_RELEASE_NOTES.md), [start guide](START_HERE.md), and [platform guide](platform/README.md).

## Build and test

Use Node.js 22 or newer (CI uses Node 24) and Python 3.12 for desktop/integration checks.

```sh
npm install
npm run build
npm run build:all
python -m pip install -r aethi-desktop/requirements.txt
npm test
```

Root commands delegate to `platform/`. `build` and `build:all` run **Wrangler dry-run bundles**, not deployment. The existing [gateway](platform/gateway/wrangler.toml), [automation](platform/blocks/block-automation/wrangler.toml), [video plan](platform/blocks/block-video-plan/wrangler.toml), and [owner-admin](platform/owner-admin/wrangler.toml) configs remain the authoritative binding manifests. The optional media Worker can be enabled with `AF_MEDIA_ENABLED=true` when its Container resources are available.

## GitHub Actions

The repository-level [workflow](.github/workflows/release.yml) runs the platform integration suite, Aethi capacity regression, browser workflow smoke test, and Wrangler dry-run on push and PR. Deploy and Windows EXE build are manual (`Actions → AethexFlow CI / Wrangler build / deploy → Run workflow`, main branch). The Windows job produces a verified frozen-runtime artifact; it does not publish to R2 automatically.

To deploy configure a **production** environment in repository Settings:

| Type | Name |
|---|---|
| Secret | `CLOUDFLARE_API_TOKEN` (account-scoped token with required Worker/D1/R2/KV access) |
| Variable | `CLOUDFLARE_ACCOUNT_ID` |
| Optional variables | `AF_D1_ID`, `AF_D1_NAME`, `AF_KV_ID`, `AF_R2_BUCKET` (existing bindings are defaults) |
| Optional secrets | `ADMIN_API_KEY`, `AF_RATE_SECRET`, `AF_CHAT_HISTORY_SECRET`, `YOUTUBE_API_KEY`, `REPLICATE_API_TOKEN` (leave existing Worker secrets in place unless intentionally replacing them) |
| Owner/AI variables | `AETHI_RELEASE_PUBLIC_KEY`, `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `OWNER_EMAILS`, `TEAM_EMAILS`, `AF_DESK_VAULT_BUCKET`, and desired provider/model configuration |

Do not commit credentials or private release signing keys. The workflow deploys dependency Workers first, applies idempotent D1 schema and Desk migration, then gateway and owner admin. The canonical recipe import is opt-in. Existing custom domain routes are not changed by the workflow. Configure the Cloudflare routes/dashboard separately if necessary. For the optional media Container, configure account support before enabling it.

### Cloudflare Workers Builds integration (gateway)

For the existing `aethexflow-gateway` connected Worker, point the build to the repository's **platform/gateway** root (where `wrangler.toml` lives):
- Build command: `npm --prefix .. install && npm --prefix .. run build`
- Deploy command: `npm --prefix .. run deploy -- --gateway`

Provision the two modular service Workers once through the GitHub manual full deploy or through `npm run deploy:blocks` with a valid Cloudflare login. The gateway's named service bindings are required. Avoid two concurrent production deployers: if using GitHub manual releases, leave automatic Cloudflare Workers Builds deployment disabled or intentionally use only one method.

For local Windows build/deploy use `START_BUILDER.cmd`. Aethi's local runtime capacity is user-configurable; endpoint authentication and explicit workspace scope remain enforced.

### Push this prepared project

`PUSH_TO_GITHUB.cmd` can initialize and push the source to the owner's explicitly selected repository using the user's existing GitHub credential manager. It refuses a different remote or divergent branch and never force-pushes. It is a fallback if the connected integration lacks access.

## Local video and research tools
See [Unified integration and video studio](docs/UNIFIED_INTEGRATION.md) and [Research & Media wheel pack](tool-packs/research-media/README.md). Install these tool packs on Aethi, not Cloudflare. GitHub Actions verifies the actual native MP4 pipeline and tests the isolated wheel environment.
