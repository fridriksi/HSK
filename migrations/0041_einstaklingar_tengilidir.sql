-- Einstaklingaskrá sem tengiliðaskrá: netfang, sími og heimilisfang, og hlutverk í stjórnum, nefndum og ráðum.
-- Hlutverkin eru reiknuð úr stjórn HSK, nefndum og ráðum (committees.board), stjórnum aðildarfélaga (clubs.board)
-- og eldri nefndaskipan úr Excel-skjölum héraðsþinga (board_history). Tengiliðir í Samskiptum vísa á einstaklinginn.
ALTER TABLE persons ADD COLUMN email TEXT NOT NULL DEFAULT '';
ALTER TABLE persons ADD COLUMN phone TEXT NOT NULL DEFAULT '';
ALTER TABLE persons ADD COLUMN address TEXT NOT NULL DEFAULT '';
ALTER TABLE persons ADD COLUMN note TEXT NOT NULL DEFAULT '';
-- 1 = netfangi, síma eða heimilisfangi breytt í einstaklingaskrá; þá yfirskrifa stjórnir og nefndir það ekki
ALTER TABLE persons ADD COLUMN contact_manual INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS person_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  committee_id INTEGER REFERENCES committees(id) ON DELETE CASCADE,
  club_id INTEGER REFERENCES clubs(id) ON DELETE CASCADE,
  org TEXT NOT NULL,                       -- heiti stjórnar, nefndar eða félags eins og það birtist
  role TEXT NOT NULL DEFAULT '',
  year INTEGER,                            -- ár eldri nefndaskipanar (NULL = núverandi)
  current INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL                     -- nefnd | felag | skjal
);
CREATE INDEX IF NOT EXISTS person_roles_person ON person_roles(person_id);
CREATE INDEX IF NOT EXISTS person_roles_committee ON person_roles(committee_id, current);
CREATE INDEX IF NOT EXISTS person_roles_club ON person_roles(club_id, current);

-- Eldri nefndaskipan úr Excel-skjölum héraðsþinga (gögnin eru flutt inn sér, ekki í kóðasafninu)
CREATE TABLE IF NOT EXISTS board_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year INTEGER NOT NULL,
  org TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  club TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  source_file TEXT NOT NULL DEFAULT ''
);

ALTER TABLE contacts ADD COLUMN person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS contacts_person ON contacts(person_id);
