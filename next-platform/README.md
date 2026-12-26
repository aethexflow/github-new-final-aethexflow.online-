# AethexFlow Next — independent workspace
This directory is a separate deployment, not an upgrade of the existing gateway. It uses two new Worker names, a new D1 database and a new R2 bucket. No old Worker code/config/routes are modified. Do not point existing connected Workers at this directory.

## Setup once
Create a new D1 database and private R2 bucket in the Cloudflare account. Set `NEXT_D1_ID`, `NEXT_D1_NAME` and `NEXT_R2_BUCKET` in the deployment environment. The script explicitly refuses the old production database and bucket. Supply Cloudflare authentication using Wrangler's normal login or environment credentials. Use Node 22+.

From this directory:
```sh
npm install
npm run build
npm run deploy
```

Set an `ADMIN_TOKEN` secret (high-entropy private owner token) on **aethexflow-next-admin** in the Cloudflare dashboard. Do not use a public variable. For a compatible external provider, set secret `COMPATIBLE_ENDPOINTS` on both new Workers, e.g. a JSON object {"my_api":{"url":"https://your-provider.example/v1/chat/completions","key":"YOUR_SECRET"}}. Endpoint aliases and model IDs are selected in the owner UI; no model or provider credential is embedded. Workers AI uses the account binding directly. The admin can provision distinct user tokens and disable them.

## Runtime operation
- Sign in to the new admin Worker with the owner token. Add a real model ID, enable it, configure instructions, and chat. Settings are immediately read from D1. The public frontend accepts administrator-created user access tokens.
- Create a module, set the section, upload a package to the private R2 bucket, then activate the desired release. The frontend dynamically renders that section and provides the active package download. Activating another release rolls back the package; unpublish removes the download. Existing clients need their own package installer/update integration.
- Multi-file local upload and ZIP entry list. Check the entries to include in a JSON text packet; unselected/binary entries send metadata only. An explicit Send transfers the packet to the selected AI. If the response is a valid write packet, apply it locally, validating original hashes and JSON syntax before any writes. Select an entry, then download the edited original file or ZIP with preserved paths and unchanged entry bytes. The browser ZIP engine is reused from the existing repo; classic ZIP constraints still apply. ZIP64 and unsupported formats require a native adapter. ZIP exports regenerate archive headers; they do not preserve every ZIP metadata attribute.
- Conversation history remains in browser storage under a hash of the access token; export as JSON. Browser speech recognition and synthesis depend on browser support and may use the browser vendor's service. The Stop button aborts the client request; provider-side cancellation depends on its capabilities.
- The only model invocation modes supplied are Workers AI and owner-configured OpenAI-compatible endpoints. New provider adapters, Aethi device pairing/job protocol, native execution, web research, multimodal input/generation, and rich structured report/document/image outputs are not yet connected in this new workspace. The existing implementations remain untouched. This is not a claim of full ChatGPT parity.
- Module registration/uploads and model/instruction/user changes are data-only and require no Worker redeployment. A new executable capability or UI runtime implementation still requires a code deployment.

## Verified locally
`npm run build` checks JavaScript syntax and runs a single real ZIP packet round trip: update a Python file, preserve unrelated binary bytes and path, and reject stale edits. A second test exercises owner authentication, a configured provider fixture, user isolation, module upload, activation and rollback against in-memory SQLite and R2 fixtures. Cloudflare deployment, inference, browser UI, and an actual desktop runtime have not been verified.
