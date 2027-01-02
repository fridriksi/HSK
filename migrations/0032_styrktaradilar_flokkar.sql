-- Styrktaraðilum skipt í tvo flokka (ósk HSK, des. 2026):
-- Styrktaraðilar: Hótel Örk, Arion banki, Sláturfélag Suðurlands. Samstarfsaðilar: ÍSÍ, UMFÍ, Lottó, 1X2.
UPDATE sponsors SET tier = 'styrktaradili' WHERE tier = 'adalstyrktaradili' OR name IN ('Hótel Örk', 'Arion banki');
UPDATE sponsors SET tier = 'samstarfsadili' WHERE name IN ('ÍSÍ', 'UMFÍ', 'Lottó', '1X2');
INSERT INTO sponsors (name, tier, logo, url, sort)
  SELECT 'Sláturfélag Suðurlands', 'styrktaradili', '', 'https://www.ss.is', 70
  WHERE NOT EXISTS (SELECT 1 FROM sponsors WHERE name LIKE 'Sláturfélag%');
UPDATE sponsors SET sort = 1 WHERE name = 'Hótel Örk';
UPDATE sponsors SET sort = 2 WHERE name = 'Arion banki';
UPDATE sponsors SET sort = 3 WHERE name = 'Sláturfélag Suðurlands';
UPDATE sponsors SET sort = 4 WHERE name = 'ÍSÍ';
UPDATE sponsors SET sort = 5 WHERE name = 'UMFÍ';
UPDATE sponsors SET sort = 6 WHERE name = 'Lottó';
UPDATE sponsors SET sort = 7 WHERE name = '1X2';
