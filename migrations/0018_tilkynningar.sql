-- Niðurstöður úthlutunar eru birtar og sendar umsækjendum í einu lagi af síðu úthlutunarinnar
ALTER TABLE applications ADD COLUMN decision_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE applications ADD COLUMN notified_at TEXT;
UPDATE applications SET notified_at = COALESCE(decided_at, datetime('now')) WHERE decision != '';
