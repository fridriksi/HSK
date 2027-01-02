-- Leiðréttingar á myndasöfnum af gamla vefnum (villur sem eru líka á hsk.is).
-- Keyra eftir flutning efnis: npx wrangler d1 execute DB --remote --file scripts/migrate/album_leidrettingar.sql
-- Albúm eru auðkennd með legacy_id (númer albúms á gamla vefnum).

-- Héraðsmót í badminton 2015 (553): fjórar myndir úr Sveitakeppni HSK í bridge 2015 (551)
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 553) AND src LIKE '%WP_20150321_%';
-- Unglingamót HSK í frjálsum 2019 (687): sundmynd frá Landsmóti 50+ 2019 (686)
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 687) AND src LIKE '%/W687-W686-%';
-- Landsmót 50+ 2019 (685) er aukaalbúm um sama mót og 686, með einni mynd sem er líka í 686
UPDATE redirects SET new_path = (SELECT '/album/' || slug FROM albums WHERE legacy_id = 686) WHERE old_key = 'myndir:685';
INSERT OR REPLACE INTO redirects (old_key, new_path) SELECT 'path:album/' || a.slug, '/album/' || b.slug FROM albums a, albums b WHERE a.legacy_id = 685 AND b.legacy_id = 686;
UPDATE news SET album_id = (SELECT id FROM albums WHERE legacy_id = 686) WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 685);
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 685);
DELETE FROM albums WHERE legacy_id = 685;

-- Sama mynd tvisvar í sama albúmi: aukaeintakið fjarlægt (myndirnar eru bæti fyrir bæti eins)
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 491) AND src = '/media/old/myndir/midsize/W491-W491-IMG_5113.JPG';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 493) AND src = '/media/old/myndir/midsize/W493-W493-verdlaunalid_2012.jpg';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 516) AND src = '/media/old/myndir/midsize/W516-W516-Piltar_100m_flug.JPG';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 543) AND src = '/media/old/myndir/midsize/W543-IMG_7845.JPG';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 545) AND src = '/media/old/myndir/midsize/W545-hskfimleikar_2015_8.jpg';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 545) AND src = '/media/old/myndir/midsize/W545-hskfimleikar_2015_9.jpg';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 561) AND src = '/media/old/myndir/midsize/W561-W561-IMG_8069.JPG';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 628) AND src = '/media/old/myndir/midsize/W628-20170625_110627_-_Copy.jpg';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 628) AND src = '/media/old/myndir/midsize/W628-20170625_111643.jpg';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 643) AND src = '/media/old/myndir/midsize/W643-20180317_105940_1_.jpg';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 646) AND src = '/media/old/myndir/midsize/W646-sund_aldursflm_2018_9.jpg';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 659) AND src = '/media/old/myndir/midsize/W659-20181108_204709.jpg';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 667) AND src = '/media/old/myndir/midsize/W667-W667-hemir_ottar_anny_2018.jpg';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 678) AND src = '/media/old/myndir/midsize/W678-U13kk_1_.jpg';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 685) AND src = '/media/old/myndir/midsize/W685-50plus_0361.JPG' AND id > (SELECT min(id) FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 685) AND src = '/media/old/myndir/midsize/W685-50plus_0361.JPG');
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 686) AND src = '/media/old/myndir/midsize/W686-1E1A6227.jpg' AND id > (SELECT min(id) FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 686) AND src = '/media/old/myndir/midsize/W686-1E1A6227.jpg');
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 686) AND src = '/media/old/myndir/midsize/W686-1E1A6240.jpg' AND id > (SELECT min(id) FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 686) AND src = '/media/old/myndir/midsize/W686-1E1A6240.jpg');
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 687) AND src = '/media/old/myndir/midsize/W687-W687-W687-W687-W687-IMG_5355.jpg';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 697) AND src = '/media/old/myndir/midsize/W697-1E1A4249.jpg' AND id > (SELECT min(id) FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 697) AND src = '/media/old/myndir/midsize/W697-1E1A4249.jpg');
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 697) AND src = '/media/old/myndir/midsize/W697-1E1A4341.jpg' AND id > (SELECT min(id) FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 697) AND src = '/media/old/myndir/midsize/W697-1E1A4341.jpg');
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 697) AND src = '/media/old/myndir/midsize/W697-IMG_5887_1.jpg' AND id > (SELECT min(id) FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 697) AND src = '/media/old/myndir/midsize/W697-IMG_5887_1.jpg');
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 697) AND src = '/media/old/myndir/midsize/W697-IMG_5920.jpg' AND id > (SELECT min(id) FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 697) AND src = '/media/old/myndir/midsize/W697-IMG_5920.jpg');
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 697) AND src = '/media/old/myndir/midsize/W697-IMG_5937.jpg' AND id > (SELECT min(id) FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 697) AND src = '/media/old/myndir/midsize/W697-IMG_5937.jpg');
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 706) AND src = '/media/old/myndir/midsize/W706-W706-IMG_0245.JPG';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 710) AND src = '/media/old/myndir/midsize/W710-W710-golfm_fatladra_keppendur_2021.jpg';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 712) AND src = '/media/old/myndir/midsize/W712-W712-IMG_0498.JPG';
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 714) AND src = '/media/old/myndir/midsize/W714-IMG-2911.jpg' AND id > (SELECT min(id) FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 714) AND src = '/media/old/myndir/midsize/W714-IMG-2911.jpg');
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 714) AND src = '/media/old/myndir/midsize/W714-IMG-2922.jpg' AND id > (SELECT min(id) FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 714) AND src = '/media/old/myndir/midsize/W714-IMG-2922.jpg');
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 714) AND src = '/media/old/myndir/midsize/W714-IMG-2929.jpg' AND id > (SELECT min(id) FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 714) AND src = '/media/old/myndir/midsize/W714-IMG-2929.jpg');
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 714) AND src = '/media/old/myndir/midsize/W714-IMG-2934.jpg' AND id > (SELECT min(id) FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 714) AND src = '/media/old/myndir/midsize/W714-IMG-2934.jpg');
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 714) AND src = '/media/old/myndir/midsize/W714-IMG-2941.jpg' AND id > (SELECT min(id) FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 714) AND src = '/media/old/myndir/midsize/W714-IMG-2941.jpg');
DELETE FROM photos WHERE album_id = (SELECT id FROM albums WHERE legacy_id = 714) AND src = '/media/old/myndir/midsize/W714-W714-W714-W714-IMG-2918.jpg';
