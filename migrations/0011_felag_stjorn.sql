-- Stjórn aðildarfélags: listi af { role, name, address, phone, email } sem JSON
ALTER TABLE clubs ADD COLUMN board TEXT NOT NULL DEFAULT '[]';
