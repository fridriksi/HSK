-- Pör nafnamynda sem merkt hafa verið „Ekki tvískráning“ (vefumsjón › Keppendur › Mögulegar tvískráningar). key_a < key_b.
CREATE TABLE IF NOT EXISTS athlete_not_dupes (
  key_a TEXT NOT NULL, key_b TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (key_a, key_b)
);
