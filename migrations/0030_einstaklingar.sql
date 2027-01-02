-- Einstaklingaskrá HSK (vefumsjón › Keppendur): einn einstaklingur með kennitölu sem mót, héraðsþing og
-- keppandasíður (og þar með HSK met) tengjast. Kennitalan er dulkóðuð (kt_enc) og fingrafar hennar (kt_hash)
-- er notað til að finna sama einstakling; lykillinn er utan gagnagrunnsins. Aðeins stjórnendur HSK sjá kennitölur.
CREATE TABLE IF NOT EXISTS persons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  name_key TEXT,                              -- keppandi í Keppendur (nafnalykill)
  kt_hash TEXT UNIQUE,
  kt_enc TEXT,
  birth_date TEXT,                            -- YYYY-MM-DD, reiknað úr kennitölu eða slegið inn (erlendir)
  no_kt INTEGER NOT NULL DEFAULT 0,           -- án íslenskrar kennitölu (erlendur)
  gender TEXT NOT NULL DEFAULT '',
  club_id INTEGER REFERENCES clubs(id) ON DELETE SET NULL,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS persons_name_key ON persons(name_key);
CREATE INDEX IF NOT EXISTS persons_name ON persons(lower(name));

-- Hver skráði, breytti eða skoðaði kennitölu
CREATE TABLE IF NOT EXISTS person_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  who TEXT NOT NULL,
  action TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS person_log_p ON person_log(person_id, at);

ALTER TABLE meet_athletes ADD COLUMN person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL;
ALTER TABLE assembly_delegates ADD COLUMN person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL;
