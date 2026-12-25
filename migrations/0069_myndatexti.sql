-- Myndatexti á skrár. Heiti skráar (filename) sést aðeins í vefumsjón; myndatexti birtist undir myndinni á vefnum.
ALTER TABLE media ADD COLUMN caption TEXT NOT NULL DEFAULT '';
