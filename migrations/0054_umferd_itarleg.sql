-- Ítarlegri umferð: tæki, vafri, stýrikerfi og land hvers gests (dagsgestur, ekki rakinn milli daga),
-- flettingar eftir klukkustund, inngangssíður eftir uppruna, síður sem fundust ekki, leit, niðurhal skjala
-- og smellir úr fréttabréfum. Engar IP-tölur eða vafrakökur.
ALTER TABLE stats_visitors ADD COLUMN device TEXT NOT NULL DEFAULT '';
ALTER TABLE stats_visitors ADD COLUMN browser TEXT NOT NULL DEFAULT '';
ALTER TABLE stats_visitors ADD COLUMN os TEXT NOT NULL DEFAULT '';
ALTER TABLE stats_visitors ADD COLUMN country TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS stats_hours (day TEXT NOT NULL, hour INTEGER NOT NULL, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, hour));
CREATE TABLE IF NOT EXISTS stats_entries (day TEXT NOT NULL, source TEXT NOT NULL, path TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, source, path));
CREATE TABLE IF NOT EXISTS stats_notfound (day TEXT NOT NULL, path TEXT NOT NULL, referer TEXT NOT NULL DEFAULT '', hits INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, path, referer));
CREATE TABLE IF NOT EXISTS stats_searches (day TEXT NOT NULL, term TEXT NOT NULL, results INTEGER NOT NULL DEFAULT 0, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, term));
CREATE TABLE IF NOT EXISTS stats_downloads (day TEXT NOT NULL, path TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, path));
CREATE TABLE IF NOT EXISTS stats_campaigns (day TEXT NOT NULL, campaign_id INTEGER NOT NULL, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, campaign_id));
