"""
Sækir nýjustu fréttir af gamla hsk.is eftir að vefurinn var fluttur og bætir þeim við nýja vefinn.
Eldra efni er ekki snert: aðeins fréttir með legacy_id sem ekki er til fyrir eru settar inn.

  python3 scripts/migrate/nyjast.py <síðasta legacy_id> [fjöldi númera til að skoða]

Býr til:
  .migration/nyjast.sql        – INSERT fyrir nýjar fréttir og tilvísanir frá gömlum slóðum
  .migration/nyjast-media.tsv  – myndir og skjöl sem þarf að sækja (gömul slóð → lykill í R2)
"""
import os
import re
import sys
from datetime import date

sys.path.insert(0, os.path.dirname(__file__))
import build  # noqa: E402
import classify  # noqa: E402
import crawl  # noqa: E402

OUT = '.migration'


def main():
    last = int(sys.argv[1])
    span = int(sys.argv[2]) if len(sys.argv) > 2 else 40
    sql: list[str] = []
    found: list[str] = []
    for fid in range(last + 1, last + span + 1):
        # Fyrri keyrsla geymdi tómar síður fyrir númer sem voru ekki til þá; sækja aftur
        p = crawl.cache_path(f'frett/{fid}')
        if os.path.exists(p):
            os.remove(p)
        crawl.get(f'frett/{fid}', f'lang=1&brid=0&page=frettirnar&frett_id={fid}')
        it = build.news_item(build.read(f'frett/{fid}') or '')
        if not it or not it['dates'] or not it['h3']:
            continue
        d = build.parse_is_date(it['dates'])
        # Fréttir annarra vefja á sama kerfi hafa gamlar dagsetningar; nýjar HSK-fréttir eru frá síðustu mánuðum
        if not d or (date.today() - date.fromisoformat(d)).days > 120 or not classify.looks_like_hsk(it['h3'], ''):
            continue
        img, body = build.lead_image(it['section'])
        title = it['h3'][:300]
        slug = build.slugify(title)
        sql.append(
            f"INSERT INTO news (slug,title,body,image,kind,status,published_at,legacy_id) "
            f"SELECT CASE WHEN EXISTS (SELECT 1 FROM news WHERE slug={build.q(slug)}) THEN {build.q(slug + '-' + str(fid))} ELSE {build.q(slug)} END,"
            f"{build.q(title)},{build.q(build.clean(body))},{build.q(img)},'frett','published',{build.q(d + ' 12:00:00')},{fid} "
            f"WHERE NOT EXISTS (SELECT 1 FROM news WHERE legacy_id={fid});")
        sql.append(
            f"INSERT OR REPLACE INTO redirects (old_key,new_path) SELECT 'frettirnar:{fid}', '/frett/' || slug FROM news WHERE legacy_id={fid};")
        found.append(f'{fid}\t{d}\t{title}')
    # Greinar og aðsendar greinar: NYJAST_GREINAR=<síðasta númer greinar>
    if os.environ.get('NYJAST_GREINAR'):
        adsgr = crawl.fetch(f'{crawl.BASE}default.cfm?lang=1&brid=0&page=adsgr&startrow=1&rowcount=5000') or b''
        adsend = set(re.findall(r'frett_id=(\d+)&brid=0&lang=1&page=greinarnar', adsgr.decode('iso-8859-1', 'replace')))
        start = int(os.environ['NYJAST_GREINAR'])
        for gid in range(start + 1, start + 11):
            p = crawl.cache_path(f'grein/{gid}')
            if os.path.exists(p):
                os.remove(p)
            crawl.get(f'grein/{gid}', f'lang=1&brid=0&page=greinarnar&frett_id={gid}')
            it = build.news_item(build.read(f'grein/{gid}') or '')
            if not it or not it['h3']:
                continue
            d = build.parse_is_date(it['dates']) or date.today().isoformat()
            img, body = build.lead_image(it['section'])
            am = re.search(r'(?s)<h4[^>]*>(.*?)</h4>', it['block'])
            author = build.text(am.group(1))[:120] if am else ''
            title = it['h3'][:300]
            slug = build.slugify(title)
            kind = 'adsend' if str(gid) in adsend else 'grein'
            q = build.q
            sql.append(
                f"INSERT INTO news (slug,title,body,image,kind,author,status,published_at) "
                f"SELECT CASE WHEN EXISTS (SELECT 1 FROM news WHERE slug={q(slug)}) THEN {q(slug + '-g' + str(gid))} ELSE {q(slug)} END,"
                f"{q(title)},{q(build.clean(body))},{q(img)},{q(kind)},{q(author)},'published',{q(d + ' 12:00:00')} "
                f"WHERE NOT EXISTS (SELECT 1 FROM redirects WHERE old_key='greinarnar:{gid}');")
            sql.append(
                f"INSERT OR IGNORE INTO redirects (old_key,new_path) SELECT 'greinarnar:{gid}', '/frett/' || slug FROM news WHERE title={q(title)} AND kind={q(kind)} ORDER BY id DESC LIMIT 1;")
            found.append(f'{kind} {gid}\t{d}\t{title}')

    # Viðburðir og mót: NYJAST_VIDBURDIR=<síðasta legacy_id viðburða>, NYJAST_MOT=<síðasta legacy_id móta>
    for sub, kind, page, env in (('vidburdur', 'vidburdur', 'vidburdir', 'NYJAST_VIDBURDIR'), ('mot', 'mot', 'motaskra', 'NYJAST_MOT')):
        if not os.environ.get(env):
            continue
        start = int(os.environ[env])
        for eid in range(start + 1, start + span + 1):
            p = crawl.cache_path(f'{sub}/{eid}')
            if os.path.exists(p):
                os.remove(p)
            crawl.get(f'{sub}/{eid}', f'lang=1&brid=0&page={page}&id={eid}')
            it = build.news_item(build.read(f'{sub}/{eid}') or '')
            ds = re.findall(r'\d{1,2}\.\d{1,2}\.\d{4}', it['dates']) if it and it['dates'] else []
            title = it['h2'] if it else ''
            if not title or not ds or not build.parse_is_date(ds[0]):
                continue
            s, e = build.parse_is_date(ds[0]), build.parse_is_date(ds[-1])
            desc = build.clean(it['h3_html'] + it['section'])
            if abs((date.today() - date.fromisoformat(s)).days) > 400 or not classify.looks_like_hsk(title, build.text(desc)):
                continue
            link = build.first_link(it['section'])
            if link and not link.startswith('/media/'):
                link = ''
            tm = re.search(r'kl\.?\s*(\d{1,2})[:.](\d{2})', build.text(desc))
            starts = f'{s} {int(tm.group(1)):02d}:{tm.group(2)}:00' if tm and s == e else s
            sport = build.guess_sport(title) if kind == 'mot' else ''
            q = build.q
            sql.append(
                f"INSERT INTO events (kind,title,starts_at,ends_at,description,sport,attachment,status,legacy_id) "
                f"SELECT {q(kind)},{q(title)},{q(starts)},{q(e if e != s else None)},{q(desc)},{q(sport)},{q(link)},'published',{eid} "
                f"WHERE NOT EXISTS (SELECT 1 FROM events WHERE kind={q(kind)} AND legacy_id={eid});")
            sql.append(
                f"INSERT OR REPLACE INTO redirects (old_key,new_path) SELECT '{page}:{eid}', '/vidburdur/' || id FROM events WHERE kind={q(kind)} AND legacy_id={eid};")
            found.append(f'{kind} {eid}\t{starts}\t{title}')

    with open(os.path.join(OUT, 'nyjast.sql'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(sql) + '\n')
    with open(os.path.join(OUT, 'nyjast-media.tsv'), 'w', encoding='utf-8') as f:
        for url, key in sorted(build.media.items(), key=lambda x: x[1]):
            f.write(f'{url}\t{key}\n')
    print(f'Nýjar fréttir: {len(found)}')
    print('\n'.join(found))
    print(f'Myndir og skjöl: {len(build.media)}')


if __name__ == '__main__':
    main()
