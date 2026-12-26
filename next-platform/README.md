# AethexFlow isolated edition
This branch reuses `platform/gateway/public`, the existing signed desktop protocol, gateway modules, owner catalog and R2/D1 release mechanisms. The main production branch is unchanged.
 
1. Create **new** private D1, KV and R2 resources. Set NEXT_D1_ID, NEXT_D1_NAME, NEXT_KV_ID, NEXT_R2_BUCKET. Set distinct NEXT_PUBLIC_DOMAIN and NEXT_OWNER_DOMAIN, or use separate Workers.dev hostnames.
2. Store OWNER_PASSWORD (owner-selected temporary password), NEXT_ADMIN_KEY (random 32+ characters) and NEXT_RATE_SECRET (independent random 32+ characters) in the isolated deployment environment, never Git. Scope Cloudflare credentials to the new resources. Optional NEXT_COMPATIBLE_SERVICE / NEXT_MEDIA_SERVICE are separately deployed bindings. Set AETHI_RELEASE_PUBLIC_KEY on Workers for signed releases, using the existing owner public key.
3. npm --prefix platform install; npm run build; npm run deploy. Or run the isolated GitHub workflow. Owner settings are loaded from D1 each request; changing model IDs, instructions or token limits needs no frontend redeploy. UI or executable code changes still need deployment/build.
4. Sign in to owner hostname, configure models and registration. Public chat and downloads require account authentication. Owner uses the same existing chat UI via a separate private asset bundle and reserved account, not the public sessions.
5. Pair via website Account → Pair device, paste complete one-use packet into Aethi. Bundled research tools can be installed with explicit permission. Existing local extension manifest can be installed separately. Signed releases require the owner key and a published R2 artifact.
6. Browser file packets support selected text and ZIP/package XML edits, preserving unedited entries and original filenames. Binary native format editing (e.g. scanned PDF/OCR or arbitrary media transformations) is not a generic text operation; the existing local tools are the correct route.
 
Build/check are separate from deployment; no live deployment or Windows binary claim is implied by source changes.
