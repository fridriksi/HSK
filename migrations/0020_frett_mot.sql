-- Frétt getur tengst móti eða viðburði (valið úr fellilista í fréttaritli)
ALTER TABLE news ADD COLUMN event_id INTEGER REFERENCES events(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS news_event ON news(event_id);
