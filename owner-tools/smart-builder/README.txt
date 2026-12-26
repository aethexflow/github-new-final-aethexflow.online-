AETHEXFLOW SMART BUILDER 2.1 — DEPLOY + BUILD REPAIR
============================================

1. Extract this complete ZIP. Double-click Run_Builder.cmd on Windows.
   Existing Python 3.10+ with Tkinter is reused. Node.js 22+ with npm is required for Cloudflare deployment.
2. The actual AethexFlow 2.7.0 deployment project is already selected. The three configured Workers AI models are editable in the app; no API key for those models is stored here.
3. Select Default browser, Chrome, Edge, Brave, Firefox or Choose browser EXE. Click Cloudflare login. The independent Wrangler device authorization prints the link and a short-lived code in the execution console; the chosen browser opens automatically. Enter the code and approve. If automatic opening fails, use Open login link or Copy login link and paste into any browser (even another device). No localhost callback or new browser download is needed. If login expires, start it again. Your password stays in the browser. The login action only installs Wrangler when not already available, not the PDF/site dependencies. Check that the authenticated account and recovered D1/KV/R2 identifiers are correct. The optional Account ID, D1 name/ID, KV ID and R2 bucket fields allow explicit resource selection. Leave blank to use the project .env or existing environment settings. Existing resources are reused, not automatically created. Deploy checks your signed-in account and D1 & R2 access before writing.
4. Check / dry-run optionally bundles actual Workers without remote changes. Deploy website + D1 runs the real deployment program; it initializes the additive schema, imports the exact 56 recipes, and deploys the two isolated Workers (and optional private media Worker) in the correct order. Review the confirmation before applying it to production. Use dedicated new Cloudflare resources and keep the original gateway/licensing Worker untouched. Configure missing secrets/model settings using the included START_HERE.md. Domain routes are not changed automatically.
5. Build Aethi.exe reuses the persistent wheelhouse, compatible Python virtual environment and existing local wheels from aethi-desktop/LOCAL_RESOURCES. The build discovers compatible installed Python x64 interpreters (including registered Python versions) and falls back only if dependencies fail. Use Browse Python to prefer a specific executable. It reuses shared installed packages, the existing wheelhouse and persistent pip cache. This creates a real Windows EXE only on Windows. The new Aethi.exe must pass PE verification AND a frozen executable self-test (Tk, crypto, desktop/voice imports) before replacing the previous EXE. Launch it normally to verify full device pairing/workflows before choosing Publish Aethi to R2. Publish requires a separate confirmation and updates the public R2 binary, not a signed auto-update manifest. For signed releases use the existing private key and the included RELEASE.py steps.
6. Verify live site checks the health endpoints, configured AI and actual executable download. Test an actual chat, device pairing, D1 workflow and local output separately. The console displays real command output; an error stops that action.

Existing Python EXE Builder remains available: browse a .py or a conventional ZIP with a unique main.py, or select the entry file. Choose PyInstaller or Nuitka. Cached dependency names are informational; pip verifies actual version and platform compatibility. The builder tries installed and cached packages first, downloads only when compatible packages are missing, and refuses to report an EXE as successful without validating the PE header. No forced Python 3.12 selection. Existing cache remains at %LOCALAPPDATA%\AethexFlow\BuilderCache; npm has a persistent cache in the same directory. Old ZIP staging is not deleted during inspection.

Bundled project:
packages/AethexFlow-Deploy/START_HERE.md
packages/AethexFlow-Deploy/DEPLOY_ALL.cmd
packages/AethexFlow-Deploy/aethi-desktop/
packages/AethexFlow-Deploy/AethexFlow_D1_Recipes.sql

Local command-construction, extraction, import and integration checks are provided. No live deployment, Windows GUI run or Windows executable build has been performed in the delivery environment. A network connection and valid Cloudflare authorization are needed for a live deployment. The package itself does not include an EXE or private credentials. Optional media container remains opt-in as described in the platform deployment guide.

REPAIR NOTES
- LOGIN_CLOUDFLARE.cmd, DEPLOY_ALL.cmd, DEPLOY_CHECK.cmd, BUILD_AETHI.cmd and PUBLISH_AETHI.cmd now call the same Builder engine.
- Save log exports the current console without the OAuth login section. If Aethi fails on launch, check %LOCALAPPDATA%\AethexFlow\Aethi\startup-error.log.
- Deployment source checks do not require a working desktop Python or a Chromium test installation. Optional desktop workflow/UI integration tests can be run separately using AETHI_TEST_PYTHON and AETHI_TEST_CHROMIUM.
- Do not delete existing signed release keys, D1 database or license administration.
