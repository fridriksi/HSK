-- Samkeyrsla sögu, viðurkenninga og HSK meta við Einstaklingaskrá: nafn í sögutöflu eða metaskrá sem starfsfólk
-- hefur merkt „Ekki sami“ fyrir tiltekinn einstakling (staðfest tenging fer í person_aliases)
CREATE TABLE IF NOT EXISTS person_name_rejects (
  name TEXT NOT NULL,
  person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  PRIMARY KEY (name, person_id)
);
