-- Fólk í stjórn, nefndum og ráðum HSK: listi af { role, name, address, phone, email } sem JSON
ALTER TABLE committees ADD COLUMN board TEXT NOT NULL DEFAULT '[]';
