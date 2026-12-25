-- Skrár bundnar við félag: félagsaðgangur sér og eyðir skrám síns félags (ekki bara eigin skrám)
ALTER TABLE media ADD COLUMN club_id INTEGER REFERENCES clubs(id) ON DELETE SET NULL;
UPDATE media SET club_id = (SELECT u.club_id FROM users u WHERE u.id = media.uploaded_by AND u.role = 'club') WHERE uploaded_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS media_club ON media(club_id);
