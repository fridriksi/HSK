-- Fjöldapóstur: hver keyrsla tekur lotu frá áður en hún sendir, svo tímasett keyrsla og „Senda“ sendi ekki sömu póstana tvisvar.
ALTER TABLE campaign_recipients ADD COLUMN claim TEXT;
ALTER TABLE campaign_recipients ADD COLUMN claimed_at TEXT;
CREATE INDEX campaign_recipients_claim ON campaign_recipients (campaign_id, status, claim);
-- Hver viðtakandi aðeins einu sinni í hverri útsendingu, líka ef „Senda“ og tímasett keyrsla raða henni samtímis
DELETE FROM campaign_recipients WHERE email <> '' AND id NOT IN (SELECT min(id) FROM campaign_recipients WHERE email <> '' GROUP BY campaign_id, lower(email));
-- (viðtakendur án netfangs eru margir og skráðir sem „sleppt“, svo þeir eru undanskildir)
CREATE UNIQUE INDEX campaign_recipients_once ON campaign_recipients (campaign_id, email COLLATE NOCASE) WHERE email <> '';
