-- Verkefnasjóður: úthlutanir (sbr. 9. gr. reglugerðar). Umsókn tilheyrir úthlutun; stjórn ákveður upphæð hverrar umsóknar.
CREATE TABLE IF NOT EXISTS grant_rounds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year INTEGER NOT NULL,
  kind TEXT NOT NULL,                 -- fyrri (1. maí) | seinni (1. nóv) | landsmot (undirbúningur Landsmótsliðs) | serstok (framúrskarandi árangur)
  title TEXT NOT NULL,
  deadline TEXT,                      -- umsóknir þurfa að berast fyrir þennan dag (YYYY-MM-DD)
  award_date TEXT,                    -- úthlutunardagur
  budget INTEGER NOT NULL DEFAULT 0,  -- upphæð til úthlutunar (kr.)
  prev_income INTEGER,                -- heildartekjur sjóðsins síðastliðið ár (hámark landsmótsúthlutunar = 1/3)
  status TEXT NOT NULL DEFAULT 'opin',-- opin | lokud | uthlutad
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS grant_rounds_year ON grant_rounds(year, kind);
ALTER TABLE applications ADD COLUMN round_id INTEGER REFERENCES grant_rounds(id) ON DELETE SET NULL;
ALTER TABLE applications ADD COLUMN source TEXT NOT NULL DEFAULT 'umsokn';  -- umsokn | an_umsoknar
CREATE INDEX IF NOT EXISTS applications_round ON applications(round_id);
