-- Titill notenda (t.d. formaður, gjaldkeri), birtur í notendalista vefumsjónar
ALTER TABLE users ADD COLUMN job_title TEXT NOT NULL DEFAULT '';
