-- Skráningarform á síðum (síða með efnislistann „form“): reitir og stillingar formsins, og skráningar sem berast.
CREATE TABLE IF NOT EXISTS page_forms (
  page_id INTEGER PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
  fields TEXT NOT NULL DEFAULT '[]',          -- JSON: [{ name, label, type, required, help, half, options }]
  intro TEXT NOT NULL DEFAULT '',             -- texti fyrir ofan formið
  button TEXT NOT NULL DEFAULT '',            -- texti á hnappi
  thanks TEXT NOT NULL DEFAULT '',            -- skilaboð eftir skráningu
  closed_text TEXT NOT NULL DEFAULT '',       -- skilaboð þegar lokað er
  is_open INTEGER NOT NULL DEFAULT 1,
  closes_at TEXT,                             -- YYYY-MM-DD: síðasti dagur skráningar
  max_entries INTEGER,                        -- hámarksfjöldi skráninga (tómt = ótakmarkað)
  notify_email TEXT NOT NULL DEFAULT '',      -- netfang sem fær tilkynningu um hverja skráningu (tómt = stjórnendur)
  confirm_email INTEGER NOT NULL DEFAULT 1,   -- senda staðfestingu á netfang þess sem skráir
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS form_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id INTEGER NOT NULL,
  data TEXT NOT NULL,                         -- JSON: { reitur: gildi }
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS form_entries_page ON form_entries(page_id, created_at);
