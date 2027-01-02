-- Fjöldi tilrauna á póstlotu sem þjónustan hafnaði: eftir þrjár er viðtakandinn merktur „mistókst“ og biðröðin heldur áfram
ALTER TABLE campaign_recipients ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
