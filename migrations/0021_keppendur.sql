-- Leiðréttingar á keppandasíðum: sameina nafnamyndir, fela keppanda, velja félag og birtingarnafn
CREATE TABLE IF NOT EXISTS athlete_overrides (
  name_key TEXT PRIMARY KEY,
  merge_into TEXT,
  hidden INTEGER NOT NULL DEFAULT 0,
  club_id INTEGER REFERENCES clubs(id) ON DELETE SET NULL,
  display_name TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS athlete_overrides_merge ON athlete_overrides(merge_into);
