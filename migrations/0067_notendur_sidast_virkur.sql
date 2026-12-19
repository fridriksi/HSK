-- „Síðast inni“ á notendasíðu: innskráning gildir í 30 daga, svo síðasta innskráning segir lítið.
-- last_seen_at er uppfært (mest á 5 mínútna fresti) þegar innskráður notandi opnar síðu.
ALTER TABLE users ADD COLUMN last_seen_at TEXT;
UPDATE users SET last_seen_at = last_login_at;
