-- Gleymt lykilorð: gamla lykilorðið gildir þar til nýtt er vistað. Eftir innskráningu með tengli má velja nýtt
-- lykilorð án þess gamla til þessa tíma (í stað þess að eyða lykilorðinu strax þegar tengillinn er opnaður).
ALTER TABLE users ADD COLUMN pw_reset_until TEXT;
