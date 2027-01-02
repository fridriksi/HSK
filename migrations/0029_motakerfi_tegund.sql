-- Tegund móts (héraðsmót, aldursflokkamót …) ræður reglum úr reglugerð um héraðsmót HSK í frjálsíþróttum:
-- aldursflokkar (5. gr.), hámark greina (4. gr.), gestir (6. gr.) og sérverðlaun (9. gr.).
ALTER TABLE meets ADD COLUMN kind TEXT NOT NULL DEFAULT 'annad';
