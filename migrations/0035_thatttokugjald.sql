-- Þátttökugjald móts í krónum (0 = ekkert gjald skráð)
ALTER TABLE events ADD COLUMN fee INTEGER NOT NULL DEFAULT 0;
