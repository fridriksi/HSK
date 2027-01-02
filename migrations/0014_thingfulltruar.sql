-- Héraðsþing: fulltrúar (kjörbréf) félaga og sérráða, og mæting á þinginu (7. gr. laga HSK)
CREATE TABLE IF NOT EXISTS assembly_delegates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  assembly_id INTEGER NOT NULL REFERENCES assemblies(id) ON DELETE CASCADE,
  club_id INTEGER REFERENCES clubs(id) ON DELETE CASCADE,
  committee_id INTEGER REFERENCES committees(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  alternate INTEGER NOT NULL DEFAULT 0,      -- varafulltrúi
  attended INTEGER NOT NULL DEFAULT 0,       -- mætti á þingið
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS assembly_delegates_a ON assembly_delegates(assembly_id);
-- Sérráð sem eiga rétt á fulltrúa á þinginu (JSON-listi af committees.id); NULL = sjálfgefið (ráð HSK)
ALTER TABLE assemblies ADD COLUMN serrad TEXT;
