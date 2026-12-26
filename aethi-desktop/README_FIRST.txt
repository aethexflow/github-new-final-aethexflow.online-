AETHI WEBSITE EDITION 1.8.0
==========================
This is the same Windows executor with its existing local automation, model
adapter, permission prompts and signed outbound Gateway. No public listener or
tunnel is necessary. No AI keys are sent to the website.

1. Build on a Windows PC: double-click BUILD.cmd. Existing Python + local wheels
   can be reused. The result is dist\Aethi.exe. You can also run Aethi.py if
   Python, Tk, requests and cryptography are installed.
2. On the deployed AethexFlow site, sign in and open Account > Connected devices
   > Pair Aethi. Copy the one-use grant. In Aethi click Pair grant and paste it.
   Alternatively use Pair account. Local credentials are protected by Windows DPAPI.
3. If no model has been configured, use Local AI / API or Discover AI servers.
   Select the existing running OpenAI-compatible local model endpoint (e.g.
   llama-server / Ollama). Installed GGUF models alone need a running runtime.
4. Connect. Refresh the site's device list. Open Chat, choose My Aethi - Local AI
   and Send a message. Approve the displayed messages in Aethi. The website
   will show the queued/running/completed status and the actual local model reply.
5. For automation use Run on Aethi, choose a workspace or desktop target when
   needed, then approve the exact local operations. Stop/disconnect before
   changing desktop settings. Use account device revocation for lost devices.

Website already contains this integration; no APPLY_SITE patch is required.
If publishing the new EXE, upload it to the existing R2 bucket at
aethi/releases/Aethi.exe. Do not publish owner source, keys or model data.
The Linux integration check does not produce a Windows executable.

AETHI 1.8.0 DYNAMIC WORKFLOWS
For central AethexFlow AI workflows a local GGUF model is optional. Choose a
project folder / desktop target as needed, Connect, then use AethexFlow Agent
or Run on Aethi on the website. Review plan in chat and approve device actions.
Install tool pack adds trusted local executable adapters; see tool-packs README.

AETHI 1.8: My recipes, account-scoped console, optional selected-window preview,
cooperative stop and v2 multi-tool manifests. Install optional tool packs from
the extracted package using Install tool pack; choose trusted local Python.

AAA capacity update: open Runtime capacity from Aethi to edit the local
runtime-policy.json. Zero means no arbitrary application cap (except poll
interval). Save and restart. See ../AAA_RELEASE_NOTES.md for defaults,
transport boundaries and deployment instructions.
