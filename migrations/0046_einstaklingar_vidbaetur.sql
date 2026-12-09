-- Einstaklingaskrá, viðbætur:
-- 1) Gildistími stjórnar: dagsetning aðalfundar (eða þings) þar sem stjórn félags eða nefnd var kjörin.
--    Hún verður upphafs- og lokadagur hlutverka þegar stjórnin er uppfærð eftir fundinn.
ALTER TABLE clubs ADD COLUMN board_date TEXT;
ALTER TABLE committees ADD COLUMN board_date TEXT;
-- Hvenær hlutverk breyttist síðast í vefumsjón (til að vita hvort breyting sé dregin til baka sama dag)
ALTER TABLE person_roles ADD COLUMN changed_at TEXT;
-- 3) Sameining tvítekinna einstaklinga: annar ritháttur nafns vísar á sama einstakling
CREATE TABLE IF NOT EXISTS person_aliases (
  name TEXT PRIMARY KEY,                    -- nafn í lágstöfum, eins og það kemur fyrir í stjórn eða nefnd
  person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE
);
-- Pör sem starfsfólk hefur merkt sem ólíka einstaklinga (birtast ekki aftur sem mögulegar tvítekningar)
CREATE TABLE IF NOT EXISTS person_not_dupes (
  a INTEGER NOT NULL, b INTEGER NOT NULL, PRIMARY KEY (a, b)
);
-- 4) Heiðursviðurkenningar (gullmerki, heiðursfélagi o.fl.)
CREATE TABLE IF NOT EXISTS person_honors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  year INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS person_honors_person ON person_honors(person_id);
