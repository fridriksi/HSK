-- Hlutverk (eins og í Hostly): safn aðgangssvæða í vefumsjón sem notendum er gefið. Breyting á hlutverki gildir strax
-- fyrir alla sem hafa það. Notandi með hlutverk er ritstjóri sem sér aðeins svæði hlutverksins.
-- Tímabundinn aðgangur: expires_at (YYYY-MM-DD); eftir þann dag getur notandinn ekki skráð sig inn.
CREATE TABLE IF NOT EXISTS access_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  areas TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
ALTER TABLE users ADD COLUMN access_role_id INTEGER REFERENCES access_roles(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN expires_at TEXT;
INSERT INTO access_roles (name, areas) VALUES
  ('Ljósmyndari', '["myndasofn"]'),
  ('Fréttaritari', '["frettir","myndasofn"]'),
  ('Mótahaldari', '["vidburdir","urslit","met","keppendur","myndasofn"]');
