-- Athugasemdir frá HSK við prófun vefsins (koma í stað Sheets-skjalsins). Skjáskot eru í R2 undir private/athugasemdir/.
CREATE TABLE athugasemdir (
  id INTEGER PRIMARY KEY,
  body TEXT NOT NULL,
  page TEXT NOT NULL DEFAULT '',          -- slóð síðunnar sem athugasemdin á við (valfrjálst)
  files TEXT NOT NULL DEFAULT '[]',       -- [{ key, name, type }]
  status TEXT NOT NULL DEFAULT 'opin',    -- opin | lagad | ekki
  reply TEXT NOT NULL DEFAULT '',         -- svar: hvað var gert
  user_id INTEGER,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX athugasemdir_status ON athugasemdir (status, created_at);
