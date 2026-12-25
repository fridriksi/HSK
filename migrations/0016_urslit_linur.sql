-- Úrslit móta lesin í línur (keppandi, félag, sæti, árangur) svo hægt sé að sjá öll úrslit keppanda og félags
CREATE TABLE IF NOT EXISTS result_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  result_id INTEGER NOT NULL REFERENCES results(id) ON DELETE CASCADE,
  sort INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT 'person',      -- person | team | match
  heading TEXT NOT NULL DEFAULT '',         -- grein eða flokkur
  place INTEGER,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL DEFAULT '',
  partner TEXT NOT NULL DEFAULT '',
  club TEXT NOT NULL DEFAULT '',
  club_id INTEGER,
  opp_club_id INTEGER,
  perf TEXT NOT NULL DEFAULT '',
  born INTEGER
);
CREATE INDEX IF NOT EXISTS result_entries_result ON result_entries(result_id, sort);
CREATE INDEX IF NOT EXISTS result_entries_name ON result_entries(name_key);
CREATE INDEX IF NOT EXISTS result_entries_club ON result_entries(club_id);
CREATE INDEX IF NOT EXISTS result_entries_opp ON result_entries(opp_club_id);
