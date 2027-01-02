-- Mótakerfi HSK (viðbót): innanfélagsmót í frjálsíþróttum. Sést aðeins eiganda viðbótarinnar þar til opnað er
-- (stillingar motakerfi_opid og motakerfi_vefur). Sniðið fylgir Roster Athletics sem HSK notar.
CREATE TABLE IF NOT EXISTS meets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  indoor INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'drog',          -- drog | skraning | i_gangi | lokid
  reg_deadline TEXT NOT NULL DEFAULT '',        -- YYYY-MM-DD: félög skrá keppendur til og með þessum degi
  published INTEGER NOT NULL DEFAULT 0,         -- sýnt á vefnum (lifandi úrslit)
  scoring INTEGER NOT NULL DEFAULT 1,           -- stigakeppni félaga
  points TEXT NOT NULL DEFAULT '6,5,4,3,2,1',
  relay_factor REAL NOT NULL DEFAULT 1,
  max_events INTEGER,                           -- hámark greina sem keppandi safnar stigum í (boðhlaup ekki talin)
  guests_allowed INTEGER NOT NULL DEFAULT 1,
  attempts INTEGER NOT NULL DEFAULT 6,          -- sjálfgefinn fjöldi tilrauna í tæknigreinum
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS meet_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meet_id INTEGER NOT NULL REFERENCES meets(id) ON DELETE CASCADE,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  name_en TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'hlaup',            -- hlaup | stokk | kast | har | bod
  spec TEXT NOT NULL DEFAULT '',
  gender TEXT NOT NULL DEFAULT 'kk',             -- kk | kvk | blandad
  category TEXT NOT NULL DEFAULT 'Fullorðnir',
  round TEXT NOT NULL DEFAULT 'Úrslit',
  qualify TEXT NOT NULL DEFAULT '',
  day TEXT NOT NULL DEFAULT '',
  time TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 6,
  wind INTEGER NOT NULL DEFAULT 0,
  scoring INTEGER NOT NULL DEFAULT 1,
  heights TEXT NOT NULL DEFAULT '[]',
  heat_info TEXT NOT NULL DEFAULT '{}',
  sort INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'opin',           -- opin | i_gangi | lokid
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS meet_events_meet ON meet_events(meet_id, day, time, sort);

CREATE TABLE IF NOT EXISTS meet_athletes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meet_id INTEGER NOT NULL REFERENCES meets(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  birth_year INTEGER,
  country TEXT NOT NULL DEFAULT 'ISL',
  club_id INTEGER REFERENCES clubs(id) ON DELETE SET NULL,
  club_name TEXT NOT NULL DEFAULT '',            -- félag gests (utan HSK)
  team TEXT NOT NULL DEFAULT '',                 -- lið, t.d. „Ungmennafélag Selfoss 11 ára“
  bib TEXT NOT NULL DEFAULT '',
  gender TEXT NOT NULL DEFAULT 'kk',
  guest INTEGER NOT NULL DEFAULT 0,
  registered_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS meet_athletes_meet ON meet_athletes(meet_id, club_id);

CREATE TABLE IF NOT EXISTS meet_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES meet_events(id) ON DELETE CASCADE,
  athlete_id INTEGER REFERENCES meet_athletes(id) ON DELETE CASCADE,
  relay_name TEXT NOT NULL DEFAULT '',
  relay_club_id INTEGER REFERENCES clubs(id) ON DELETE SET NULL,
  heat INTEGER NOT NULL DEFAULT 1,
  lane INTEGER,
  ord INTEGER NOT NULL DEFAULT 0,
  result TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',               -- '' | DNS | DNF | NM | DQ
  wind TEXT NOT NULL DEFAULT '',
  reaction TEXT NOT NULL DEFAULT '',
  flag TEXT NOT NULL DEFAULT '',                 -- PB | SB
  attempts TEXT NOT NULL DEFAULT '[]',
  heights TEXT NOT NULL DEFAULT '{}',
  place_override INTEGER,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS meet_entries_event ON meet_entries(event_id, heat, lane, ord);
CREATE INDEX IF NOT EXISTS meet_entries_athlete ON meet_entries(athlete_id);

-- Greinastjórar: tímabundinn aðgangur með tengli (eða QR-kóða) að skráningu árangurs í tilteknum greinum
CREATE TABLE IF NOT EXISTS meet_officials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meet_id INTEGER NOT NULL REFERENCES meets(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  event_ids TEXT NOT NULL DEFAULT '[]',          -- tómt = allar greinar mótsins
  valid_until TEXT NOT NULL,                     -- YYYY-MM-DD
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Breytingaskrá: hver skráði eða breytti árangri og hvenær
CREATE TABLE IF NOT EXISTS meet_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meet_id INTEGER NOT NULL REFERENCES meets(id) ON DELETE CASCADE,
  event_id INTEGER,
  who TEXT NOT NULL,
  action TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS meet_log_meet ON meet_log(meet_id, at);
