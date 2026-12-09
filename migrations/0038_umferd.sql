-- Umferð um vefinn: talning án vafrakaka og án IP-talna.
-- Gestur = SHA-256 af (dagssalti, IP, vafra); saltið er nýtt á hverjum degi og eytt daginn eftir,
-- svo ekki er hægt að rekja gesti milli daga eða finna IP-tölu út frá hakkinu.
CREATE TABLE IF NOT EXISTS stats_pages (day TEXT NOT NULL, path TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, path));
CREATE TABLE IF NOT EXISTS stats_sources (day TEXT NOT NULL, source TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, source));
CREATE TABLE IF NOT EXISTS stats_visitors (day TEXT NOT NULL, hash TEXT NOT NULL, mobile INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, hash));
CREATE TABLE IF NOT EXISTS stats_salt (day TEXT PRIMARY KEY, salt TEXT NOT NULL);
