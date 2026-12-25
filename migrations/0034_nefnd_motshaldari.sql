-- Nefnd eða ráð HSK sem heldur mót eða stendur að frétt (í stað aðildarfélags)
ALTER TABLE events ADD COLUMN committee_id INTEGER REFERENCES committees(id) ON DELETE SET NULL;
ALTER TABLE news ADD COLUMN committee_id INTEGER REFERENCES committees(id) ON DELETE SET NULL;
