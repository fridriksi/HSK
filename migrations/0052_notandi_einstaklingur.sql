-- Notandi tengdur einstaklingi í einstaklingaskrá: stjórnir, nefndir og ráð HSK sjást á notandanum
ALTER TABLE users ADD COLUMN person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL;
