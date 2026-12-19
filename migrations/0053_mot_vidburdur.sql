-- Mót í mótakerfi tengt boðuðu móti í Mót og viðburðir (eins og úrslit)
ALTER TABLE meets ADD COLUMN event_id INTEGER REFERENCES events(id) ON DELETE SET NULL;
