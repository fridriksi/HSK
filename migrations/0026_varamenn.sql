-- Varamaður sem mætti í stað aðalfulltrúa á héraðsþingi (id aðalfulltrúans)
ALTER TABLE assembly_delegates ADD COLUMN replaces_id INTEGER;
