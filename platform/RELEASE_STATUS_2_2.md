# AethexFlow 2.2 source checkpoint — HOLD

Not production-ready. No build, tests, package installation, remote push, or deployment performed. Based on Premium 2.1 source; previous archives are unchanged. This archive deliberately contains the active source only; historical reference code remains in the original Premium 2.1 ZIP under recovery/. No force push or live changes.

## Source changes
- Chat attachments: bounded local text extraction for DOCX, XLSX, PPTX, ODT, ODS, ODP, XML-based EPUB, and ZIP using existing local archive implementation. Limits remain 8 MiB compressed input, 12,000 characters of context, 4 MiB per selected entry, 12 MiB total selected entry bytes; archive parser rejects unsupported/unsafe archives and verifies CRC on selected entries. Text only, no layout rendering, formula execution, OCR, encrypted Office documents, legacy binary Office formats, or macro execution. Spreadsheet sheets/slides use archive entry ordering; spreadsheet cached values/formulas are labeled. Archive filenames and selected extracted text are still visible in the existing explicit review dialog; secret-looking paths are skipped for extraction, not guaranteed redacted. User should remove sensitive data before sending.
- Attachment picker and service-worker cache versions updated; local File Workspace reuses the same ZIP reader.
- Default owner presentation JSON updated with sober teal accent, distinct Video Editor, Dubbing Player, Local Voice Studio, Voice Studio and Channel Auditor labels. Existing active owner release is not overwritten. Existing R2/D1 presentation publish/rollback is retained.
- Manual release workflow now forwards owner-configured voice/media enable flags, brain/router/fallback model variables and paid audit IDs. Cloud features remain disabled by default; no charges authorized.
- Active release package excludes the large legacy recovery tree. The original archive retains it. Do not discard the original or overwrite existing remote branch until the complete release is established.

## Release blockers still open
- Full autonomous browser/AI tool execution, simultaneous full-duplex voice, professional multilayer cloud editing, complete paid auditor and legacy runtime migration, actual verified module screenshots, and signed native Windows/Android packages are not established as complete.
- Dependency availability, build, security, runtime behavior and actual UI rendering have not been verified. No production secrets or account-level service activations have been supplied for this work.
- GitHub connector can read repository metadata and operate on individual Git objects; local Git cannot resolve github.com in this environment. No full-source remote upload was performed. Do not delete the existing repository contents in anticipation of a push.
