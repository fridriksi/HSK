-- Saga hlutverka í Einstaklingaskrá: þegar stjórn eða nefnd er vistuð án einstaklings sem var í henni
-- verður hlutverk hans óvirkt (current = 0, ended_at) í stað þess að hverfa. Nýtt hlutverk fær started_at.
ALTER TABLE person_roles ADD COLUMN started_at TEXT;
ALTER TABLE person_roles ADD COLUMN ended_at TEXT;
ALTER TABLE person_roles ADD COLUMN ended_by TEXT NOT NULL DEFAULT '';
