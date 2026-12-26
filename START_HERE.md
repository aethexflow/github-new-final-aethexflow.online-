# AethexFlow 2.7.1 + Aethi 1.8.0 — Cloudflare deployment

**Clean maintenance release:** read `CLEAN_RELEASE_REPORT.md` for the updated configuration and local test results. Existing historical verification notes describe earlier versions only.

**Recommended:** Run `START_BUILDER.cmd` to open the integrated release utility. Choose website-only or full website + Aethi release. See `START_RELEASE_BUILDER.txt`. Manual and advanced launchers below remain available.

This is the complete deployable source tree for the existing AethexFlow site and the dynamic local executor. It contains the gateway, owner dashboard, block Workers, Aethi Windows build source, original D1 recipes, optional media Worker and tool pack. It is not a static Pages upload: deploy it with Wrangler from a terminal connected to your Cloudflare account. The existing separate commercial licensing Worker is intentionally not redeployed or replaced by this package.

## Quick start

- Windows: open `SMART_BUILDER.cmd` (repaired Smart Builder). Select this project, confirm your existing Cloudflare account, check/deploy and build Aethi. Use `LOGIN_CLOUDFLARE.cmd` for browser-based device login.
- Alternative: use the manual launchers in sections 1–3. The separately branded/licensed EXE builder is available via `LICENSED_BUILDER.cmd`; this does not replace your licensing service.
- Read `RELEASE_VERIFICATION_2.7.md` for actual test results and remaining environment-specific checks. Only deploy the active platform, not the owner-only archive.
- Model defaults match the three IDs provided by the owner. They remain configurable. For optional native Workers AI image generation/editing, set `AF_WORKERS_IMAGE_MODEL` to a model supported by the account (for example `@cf/black-forest-labs/flux-2-klein-4b`). Existing Replicate image/video generation remains optional and requires its own working provider credentials/model settings. The local render tool is independent of cloud generation.

## 1. Deploy the existing platform

1. Extract the entire folder. Keep the source and D1 recipe file private. Use Node.js 22+ and internet access for npm dependencies. For Windows Aethi builds, use a compatible 64-bit Windows Python with Tk and the existing local resources.
2. Review `platform/gateway/wrangler.toml` and `platform/owner-admin/wrangler.toml`. They contain the recovered existing configuration:
   - D1: `aethexflow_admin_db` (`bd4785f5-ad95-4753-96bb-d1eb2b5e2bf7`)
   - KV: `0728f5f81a1c426eb2401fe160d10411`
   - R2: `aethexflow-assets`

   Confirm these belong to your Cloudflare account and chosen production/staging database. Take a D1 backup in the dashboard and record your current Worker deployment versions before changing production. Do not overwrite an unknown newer deployment. Override resources using the environment variables `AF_D1_NAME`, `AF_D1_ID`, `AF_KV_ID`, `AF_R2_BUCKET`, and optionally `CLOUDFLARE_ACCOUNT_ID` if the existing resources differ. In Windows CMD use `set AF_D1_ID=...`; in Bash use `export AF_D1_ID=...`.
3. From the extracted directory, authenticate Wrangler if necessary:

   ```sh
   cd platform
   npm install
   npx wrangler login
   cd ..
   ```

   If using an already configured Cloudflare API token, use that instead of login. Do not paste tokens into the source or commit them. Confirm your account in `wrangler whoami`.
4. Optional non-mutating bundle check: Windows `DEPLOY_CHECK.cmd` or `bash DEPLOY_ALL.sh --check`.
5. Windows: run **`DEPLOY_ALL.cmd`**. Linux/macOS: run **`bash DEPLOY_ALL.sh`**. Confirm the actual account when prompted. The launcher installs dependencies, runs source/attachment checks, dry-runs the four Worker bundles, deploys the block Workers first, applies the additive D1 schema and imports the 56 original recipe records, then deploys the gateway and admin. It stops at the first failed command. It does not delete existing rows or rotate secrets. The D1 import is repeat-safe; row counts printed by Wrangler may be higher if you already imported more recipes.

   Equivalent terminal commands from `platform/`:

   ```sh
   npm install
   npm run check
   npm run deploy:all -- --recipes
   ```

   If only updating an existing gateway after the two block Workers are already deployed: `npm run deploy -- --gateway --recipes`.

## 2. Review Cloudflare configuration and routes

Gateway Worker: `aethexflow-gateway`. Internal service Workers: `aethexflow-block-automation` and `aethexflow-block-video-plan`. Owner Worker: `aethexflow-owner-admin`.

Preserve existing Worker variables and secrets. In particular, **do not regenerate `AF_RATE_SECRET` or `AF_CHAT_HISTORY_SECRET` on an existing deployment**; account/device and archive cryptographic state depends on them. Retain the existing owner `ADMIN_API_KEY`. Only for a fresh installation, configure strong independently generated secrets through the Cloudflare dashboard or Wrangler's interactive `secret put` command. The gateway needs `AF_RATE_SECRET` (32+ characters) and the existing `ADMIN_API_KEY`; the owner Worker needs `ADMIN_API_KEY`. Keep private keys out of JS, D1 recipes, R2 public files and GitHub.

For normal users to access AI after signing in, set `AF_PUBLIC_CHAT=true` in the gateway variables. Select the actual configured Workers AI model IDs using `AF_BRAIN_MODEL`, `AF_ROUTER_MODEL`, `AF_FALLBACK_MODEL`, `AETHI_WORKERS_AI_MODELS`, and, if desired, `AF_VISION_MODELS`. Existing provider/gateway settings remain environment-managed; no model is enforced by the installer. Only enable public features when the owner accepts the usage costs. See `platform/MODEL_CONFIGURATION.txt` for supported variables. The optional container media service is included in source, but is not deployed by default: enable `AF_MEDIA_ENABLED=true` in the deploy environment only when the account's container service and costs have been reviewed. The upstream optional media container has not been verified in this environment.

In Workers & Pages, open each Worker and inspect **Settings → Domains & Routes**. Connect the existing `aethexflow.online` and, if used, `live.aethexflow.online` to the gateway; `admin.aethexflow.online` to owner-admin. Do not create conflicting DNS or overwrite existing mappings blindly. If these domains already point to these Workers, leave them in place. Keep the owner UI protected by its existing access controls. Do not change `license.aethexflow.online` or its Worker. The launcher intentionally does not set custom domain routes.

## 3. Build and publish Aethi

On Windows, run `BUILD_AETHI.cmd` (or run `BUILD_AETHI.cmd --python "C:\Path\To\python.exe"` to select a working 64-bit Python). Existing wheels in `aethi-desktop/LOCAL_RESOURCES` can be reused. Existing FFmpeg, models, browser, OCR and compatible AI runtimes on the device are external/reusable; do not duplicate them in the ZIP. The executable is built to `aethi-desktop/dist/Aethi.exe`. Launch and verify it on Windows first. This ZIP contains updated source and build automation. The owner-supplied older 1.6.0 EXE is preserved for reference in `owner-tools/user-build-evidence/`, not used as the latest release.

Run `PUBLISH_AETHI.cmd` only after the real EXE is built, or `node publish-aethi.mjs` from the extracted folder. It checks the PE signature, prints the destination and SHA-256, then requests your confirmation before replacing `aethi/releases/Aethi.exe` in the configured R2 bucket. It never uploads source. The public download is `/api/bridge/download`.

For an existing signed update channel, set the gateway variable `AETHI_RELEASE_PUBLIC_KEY` to your existing trusted Ed25519 public key (not the PEM). use your existing Ed25519 release key (never generate a replacement without a reviewed key rotation):

- Before build, `python RELEASE.py init <private-key-path>` in `aethi-desktop` pins the existing public key.
- After build, `python RELEASE.py manifest <private-key-path> dist/Aethi.exe <next-sequence> 1.8.0` creates `release_upload/`. Replace the angle-bracket arguments with your genuine existing private-key location and next strictly increasing sequence. The helper prompts securely for the key passphrase.
- Upload the generated files under `release_upload/artifacts/` to the matching `aethi/releases/artifacts/` R2 keys first; upload `Aethi.exe`, then `current.json` last. Retain the same signing key. The standalone PUBLISH launcher updates only the download, not the signed manifest. If signed updates are not configured, publishing the EXE directly is sufficient for downloading.

## 4. Live end-to-end acceptance (owner)

- Run `node VERIFY_LIVE.mjs`. Optional positional arguments are the actual gateway and owner-admin HTTPS base URLs. It checks the gateway version, bindings, configured AI presence, owner Worker health and published executable download. A passing health endpoint alone is not proof of real AI or desktop execution.
- Open the site, sign in with an ordinary account, confirm cloud chat returns a real model answer, attach a source ZIP and verify its content is recognized.
- Open Account → Connected devices → Pair Aethi. Paste the one-use grant in Aethi, choose a test workspace and connect. Open Run on Aethi, request a text file in the selected workspace, approve the displayed workflow and confirm the real file and signed completion/preview. Repeat on a second separate account to confirm isolation.
- Open D1 Console and run `SELECT COUNT(*) FROM aethi_recipes;` and `SELECT COUNT(*) FROM aethi_recipe_sources;`. A clean catalog is 56 recipes and 39 exact source/evidence objects. Existing rows may raise those counts. These are source-linked recipes, not automatically registered executable tools; the D1 policy and device-advertised capabilities drive actual work. Do not run arbitrary source downloaded from D1.

## Files

- `platform/` — gateway, owner UI and independently deployable Workers. Only `gateway/public/` and `owner-admin/public/` are served as static assets.
- `aethi-desktop/` — Windows executor and build scripts.
- `tool-packs/` — text statistics, multi-tool utilities, owner builder and the original editor FFmpeg render extension.
- `AethexFlow_D1_Recipes.sql` — exact preserved source catalog, imported by the deployment launcher.
- `WORKFLOW_RELEASE.md` / `WORKFLOW_VERIFICATION.txt` — original functional scope and evidence.
- `DEPLOYMENT_VERIFICATION.txt` — historical verification from the prior baseline. See `RELEASE_VERIFICATION_2.7.md` for this release.

Cloudflare official command references: https://developers.cloudflare.com/d1/cli-commands/ ; https://developers.cloudflare.com/workers/configuration/routing/custom-domains/ ; https://developers.cloudflare.com/workers/wrangler/commands/r2/ .

## Dynamic recipe registry (2.7.0)

When site AI plans a task, the Worker atomically saves the exact generated goal,
code/file contents and operations in aethi_recipe_templates (central canonical
registry) and a separately encrypted aethi_profile_recipes copy for that
authenticated account. Original canonical payloads are sealed to their author;
registry metadata contains tool names/parameter slots, not private values.
Other users cannot retrieve the original code or parameters automatically.
The historical aethi_recipes and aethi_recipe_sources catalog remains intact.

Open Account → My recipes to view, amend, reuse or remove a personal copy.
An edited recipe is saved as a new canonical recipe and profile copy; the
original is preserved. A saved recipe can be planned even when a previously
registered device is temporarily offline. Dispatch requires review, binds
the task to one account/device and expires unclaimed queued work after one hour.
Aethi claims the task over HTTPS with its existing signed device identity,
asks for local approval, executes real operations, and reports step outcomes.
Verified runs update the central registry. Ordinary workflow history is retained
for seven days; saved recipes persist until removed. Deleting the account also
deletes its registry originals and user copies. The existing recipe-encryption
secret (AF_CHAT_HISTORY_SECRET when set, otherwise AF_RATE_SECRET) must remain
stable to read previously saved recipes.

Task console and selected foreground-window snapshots require separate local
consent. A screenshot is shown only while the workflow is running and recent.
Stop is cooperative; external effects already performed cannot be undone.
Local files are not automatically uploaded.
Generated code is written to approved workspace files; it is not silently
executed as shell code. Additional operations require trusted registered tool
packs. The bundled optional multi-tool pack supports text/CSV analysis, and the
optional owner-builder pack uses the existing genuine Smart Builder, original
licensing DLL, branded EXE builder and Cloudflare deployment functions. Install
the corresponding tool.json and select an existing local Python interpreter.
The video editor pack adds the original FFmpeg timeline render engine as a real Aethi tool. See `tool-packs/video-editor/README.md`. Only install owner build/deployment tools on an authorized owner device.
They use the local account and existing credentials, not credentials in recipes.

For validation, generate a small complete source file, observe both D1 rows,
reuse the recipe with a fresh output filename, approve local execution, and
inspect the actual file and website console. Do not interpret draft creation
or a build receipt as verified live deployment. See CONNECTED_VERIFICATION.txt.
