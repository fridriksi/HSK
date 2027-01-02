-- Forskoðun: efni úr ritli (óvistað) geymt stutta stund svo opinbera síðan geti sýnt það áður en það er birt.
-- Aðeins sá sem bjó forskoðunina til getur opnað hana; línum eldri en sólarhrings er eytt.
CREATE TABLE IF NOT EXISTS previews (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  tbl TEXT NOT NULL,
  row_id INTEGER,
  data TEXT NOT NULL,
  edit_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
