-- Bæjarfélag og netkerfi dagsgestsins (frá Cloudflare), aðeins birt sem samtölur. Engar IP-tölur.
ALTER TABLE stats_visitors ADD COLUMN city TEXT NOT NULL DEFAULT '';
ALTER TABLE stats_visitors ADD COLUMN network TEXT NOT NULL DEFAULT '';
