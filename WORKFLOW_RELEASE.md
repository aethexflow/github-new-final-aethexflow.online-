# AethexFlow.online dynamic workflow engine — 2.5.0
Aethi device executor 1.6.0. Upgrade of the previously saved AethexFlow Connect
2.4.3 source, not a replacement website or licensing rewrite.

## Normal workflow
1. Deploy the existing gateway with its D1 schema (use the existing Cloudflare
   configuration and the included gateway check/deploy scripts).
2. Build Aethi on a Windows computer via aethi-desktop/BUILD.cmd, or run its
   source with the installed Python and dependencies. Pair the existing account.
3. Choose a project folder or selected desktop window on Aethi; Connect.
4. On aethexflow.online open Chat. AethexFlow Auto detects concrete device tasks;
   AethexFlow Agent always creates an explicit device workflow. The Run on
   Aethi button also opens this workflow planner. My Aethi Local AI remains
   a separate local inference option.
5. The selected device's capabilities are fetched from D1. A configured AI
   generates a concrete data-only plan. D1 saves a draft. The chat console
   shows every step and its actual parameters for review.
6. Approve & send. The selected device verifies and claims the task, asks for
   local authorization, executes the steps in order, and emits signed status
   events. The website shows queued, running, approval, per-step status,
   verified completion or failure. Workflows lets you reopen prior runs.
7. The executor may ask permission to share a text/image output preview; files
   stay on the device otherwise. Full-size video and arbitrary binary files
   are not uploaded by this workflow protocol. Existing browser preview remains.

## Central dynamic layer
The additive schema creates aethi_capabilities, aethi_workflows,
aethi_workflow_events and aethi_workflow_policy. Select your configured provider
or set aethi_workflow_policy.planner_provider and .instructions using existing
D1 administration. No provider ID is hard-coded. Provider credentials stay in
existing owner Worker configuration. Existing auth, device signing, task queue,
licensing, cloud AI chat and browser tools are unchanged in architecture.
The workflow record and progress are account/device scoped. Dispatch is
idempotent: a draft can enqueue only one task. Existing hourly cleanup deletes
workflow/transit records older than seven days and expires stale queued jobs.
Do not expose D1 credentials in frontend code.

## Extend without rebuilding Aethi
Aethi advertises available built-in capabilities, limited by its current
workspace, selected window and trusted FFmpeg configuration. Register local
executable adapters through Install tool pack. A tool manifest describes its
action, fields and description; executable path and SHA-256 are retained
locally per account, not sent to the website. AI sees only the tool schema.
Aethi sends JSON argument data to the locally approved executable on stdin,
without launching a shell or accepting model-supplied executable paths. It
verifies reported output paths and asks for outcome confirmation. A tool
executable runs with the OS user's privileges, NOT in a sandbox: install only
trusted programs, and never turn an unrestricted command runner into a tool.
Use Manage tool packs to unregister the tool. Reconnect to publish changes.
See tool-packs/README.md and the working text-stats implementation.

The planner can combine up to 128 sequential validated steps within a
48 KB plan. Installed capabilities, not a hardcoded list of user goals,
determine which tasks are possible. Unsupported operations request clarification
or fail without execution. This implementation does not perform arbitrary
remote code execution, unrestricted computer control, or automatic installation
of tools from D1. New capability adapters can be added locally without modifying
the main executor. For a larger job, use separate reviewed workflows.

## Known verification boundaries
Existing platform check, existing two-account connection check, and a real
end-to-end Worker/SQLite D1 adapter + Python signed client workflow passed.
The model response is a deterministic test fixture, while actual filesystem
operations and a locally registered executable create and validate real
outputs; no production AI or live D1 call is claimed. Actual Windows DPAPI,
EXE compilation, GUI run, browser rendering and live Cloudflare deployment
are not verified here. The optional Chromium UI check is supplied; the
local Chromium wrapper could not launch because its executable is absent.
The package contains Windows build scripts, not a freshly compiled Aethi.exe.

Current GitHub access did not expose the previous AethexFlow repository;
do not deploy this source over an unknown newer version without merging.
Use source control and the existing Cloudflare deployment account.
