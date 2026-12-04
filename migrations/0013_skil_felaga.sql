-- Árleg skil aðildarfélaga (6. gr. laga HSK): ein færsla á félag og ár
CREATE TABLE IF NOT EXISTS club_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  agm_date TEXT,                              -- aðalfundur haldinn
  accounts_file TEXT NOT NULL DEFAULT '',     -- ársreikningur (slóð á skrá)
  report_done_at TEXT,                        -- starfsskýrslu skilað til ÍSÍ og UMFÍ
  members_total INTEGER,                      -- félagsmenn alls (ræður fulltrúafjölda á héraðsþingi)
  members_18 INTEGER,                         -- félagsmenn 18 ára og eldri (ræður skatti)
  tax_paid_at TEXT,                           -- skattur greiddur (skrifstofa merkir)
  locked INTEGER NOT NULL DEFAULT 0,          -- skrifstofa hefur staðfest tölurnar
  note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (club_id, year)
);
CREATE INDEX IF NOT EXISTS club_reports_year ON club_reports(year);
-- Skattur á félaga 18 ára og eldri, samkvæmt samþykkt héraðsþings 2026 (tillaga nr. 12)
INSERT OR IGNORE INTO settings (key, value) VALUES ('skattur_2026', '175');
