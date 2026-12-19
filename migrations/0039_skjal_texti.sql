-- Texti skjals (HTML) svo fundargerðir og önnur Word-skjöl opnist á vefnum án niðurhals.
-- Eldri skjölum var breytt úr .doc/.docx í hreinsað HTML; nýjum .docx er breytt við upphleðslu í vefumsjón.
ALTER TABLE documents ADD COLUMN content TEXT NOT NULL DEFAULT '';
