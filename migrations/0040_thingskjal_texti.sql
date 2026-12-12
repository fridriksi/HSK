-- Texti þingskjala (Word og Excel) svo þau opnist í glugga á vefnum
ALTER TABLE assembly_docs ADD COLUMN content TEXT NOT NULL DEFAULT '';
