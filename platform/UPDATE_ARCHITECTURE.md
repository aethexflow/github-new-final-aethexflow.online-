# AethexFlow update contracts

- Stable public API: /api/v1/chat (legacy /api/chat stays supported), /api/v1/aethi/tasks, /api/v1/runtime/config. The browser and Aethi use the same authenticated workspace.
- D1/KV: existing block registry, staged changes and promotion/rollback. Owner presentation editor stages and publishes JSON into KV without rebuilding. Public browser reads it on open/focus.
- R2: signed Aethi runtime archives at aethi/releases/<sha256>.zip and current.json. Owner publishes with release_owner.py; launcher verifies Ed25519, digest, schema and expected filenames before executing. Runtime version and workflow data are independent. Initial trusted launcher must be built once with the owner's public key. Compatible Python module updates then need no user reinstall or EXE rebuild. New native libraries, launcher changes and Worker logic changes still need their respective component builds/deployments; no full project rebuild required.
- No release signing key generated, no signed production release published, no live deployment or Windows verification performed in this commit. Source ZIP is not a Windows installer.
