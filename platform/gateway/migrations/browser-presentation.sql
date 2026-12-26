-- Additive only: the existing block registry and accounts remain unchanged.
CREATE TABLE IF NOT EXISTS afx_ui_releases (
  hash TEXT PRIMARY KEY CHECK(length(hash)=64), created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS afx_ui_active (
  slot TEXT PRIMARY KEY CHECK(slot='public'), hash TEXT REFERENCES afx_ui_releases(hash),
  previous_hash TEXT REFERENCES afx_ui_releases(hash), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT OR IGNORE INTO afx_ui_active(slot,hash) VALUES('public',NULL);
