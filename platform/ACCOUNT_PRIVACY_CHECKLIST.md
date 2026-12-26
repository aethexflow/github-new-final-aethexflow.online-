# AethexFlow account, device and privacy checklist

## Source included in this update
- First-party username/password signup/login, salted scrypt hashes, HTTP-only Secure SameSite cookies, guest-to-account migration, one-time recovery code rotation, logout, logout-all, account deletion, device list and revocation.
- Windows installation identity: locally account-scoped MachineGuid hash + one-time grant + separate expiring device secret. Hardware hash alone never authorizes an action. No browser fingerprint used.
- Browser feature detection stays local; Aethi optional for browser chat and consent-based browser vision. Original attached files remain local when using Aethi inspection; extracted context and explicitly authorized image previews may reach the selected provider.
- Existing owner panel remains separate, API version contract and signed update channel preserved.
- Queue receives an explicitly dispatched task goal, not entire chat history; task payload is removed on completion. Existing D1 bot runs and task results need retention review; do not represent cloud as zero-data storage.

## Remaining release requirements
- Actual Windows and Cloudflare integration verification, resource IDs and secrets verified against account, initial signed EXE build and publish.
- Email verification and email-based reset not included; recovery code is used instead. MFA/passkeys, account-wide local-data removal across devices, persistent protected device credentials, and secure hardware attestation (TPM if required) remain separate work.
- Workflow DB, local chat history, file inspection, vision, provider routing, per-user data isolation, permission revocation, signed updates, cancellation, rate limits and error reporting must be validated end-to-end. Browser storage is not encrypted application storage; users sharing an OS/browser profile need separate profiles for local privacy.
- Review request body limits, deletion of expired sessions/grants and queued task retention, provider data retention policies and Cloudflare logging settings. No claim of end-to-end encryption or zero provider retention.

Follow-up: hardware identifier prefers SMBIOS UUID, then MachineGuid. Both are locally hashed with the account scope. Foreground browser automation uses the authenticated local bridge with context; explicitly queued background tasks remain supported. Browser capability detection is visible in account settings, not transmitted. Device binding is not TPM attestation.
