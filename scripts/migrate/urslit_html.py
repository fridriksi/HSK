#!/usr/bin/env python3
"""Breytir úrslitaskjölum (Word, Excel, PDF) í hreint HTML sem birtist beint á síðu mótsins.

Notkun:
  1. Sækja viðhengin í möppu, nefnd <id>.<ending> (id = results.id).
  2. Breyta Word og Excel í HTML með LibreOffice:
       soffice --headless --convert-to html --outdir <html> <skjol>/*.doc <skjol>/*.docx <skjol>/*.xls <skjol>/*.xlsx
     og Word líka sem texta (heldur dálkastoppum) í systurmöppu <html>/../txt:
       soffice --headless --convert-to "txt:Text (encoded):UTF8" --outdir <txt> <skjol>/*.doc <skjol>/*.docx
  3. python3 urslit_html.py <skjol> <html> <ut.json>
     Skrifar {id: {"html": ..., "kind": ..., "tables": n, "chars": n}} í ut.json.

PDF-skjöl: töflur með línum eru lesnar sem töflur (pdfplumber); annars er textinn birtur í réttum
dálkum í <pre> (pdftotext -layout), svo hann er áfram leitanlegur og læsilegur.
"""
import json
import os
import re
import subprocess
import sys

from bs4 import BeautifulSoup, Comment, NavigableString

KEEP = {'p', 'br', 'b', 'strong', 'i', 'em', 'u', 'sub', 'sup', 'h2', 'h3', 'h4', 'ul', 'ol', 'li',
        'table', 'thead', 'tbody', 'tr', 'td', 'th', 'pre', 'a'}
DROP = {'style', 'script', 'img', 'meta', 'title', 'head', 'colgroup', 'col', 'sdfield', 'svg', 'object', 'map', 'hr'}
RENAME = {'h1': 'h2', 'h5': 'h4', 'h6': 'h4', 'strong': 'strong', 'center': 'div'}
DEFAULT_SHEET = re.compile(r'^(sheet|blað|tafla|worksheet|töflublað)\s*\d*$', re.I)


def norm_text(s: str) -> str:
    return re.sub(r'[ \t\r\f\v ]+', ' ', s)


def empty(el) -> bool:
    return not el.get_text().replace(' ', ' ').strip()


def clean_soup(soup: BeautifulSoup, spreadsheet: bool) -> str:
    body = soup.body or soup
    for c in body.find_all(string=lambda t: isinstance(t, Comment)):
        c.extract()
    for t in body.find_all(list(DROP)):
        t.decompose()
    if spreadsheet:
        # Yfirlit LibreOffice yfir blöð („Overview“ og listi af tenglum) er óþarft
        for h in body.find_all('h1'):
            if h.get_text(strip=True).lower() in ('overview', 'yfirlit'):
                # Yfirlitið er <p><center><h1>Overview</h1> + tenglar á blöðin</center></p>
                box = h.find_parent('p') or h.find_parent('center') or h.parent
                if box is not None and box is not body:
                    box.decompose()
                else:
                    for a in body.find_all('a', href=re.compile(r'^#table\d+')):
                        a.decompose()
                    h.decompose()
        heads = [h for h in body.find_all('h1')]
        for h in heads:
            name = h.find('em').get_text(strip=True) if h.find('em') else re.sub(r'^.*?:\s*', '', h.get_text(strip=True))
            if len(heads) == 1 or DEFAULT_SHEET.match(name):
                h.decompose()
            else:
                h.clear(); h.append(name); h.name = 'h3'
    for t in body.find_all(True):
        name = RENAME.get(t.name, t.name)
        t.name = name
        if name == 'a' and not t.get('href', '').startswith(('http://', 'https://', 'mailto:')):
            t.unwrap(); continue
        if name not in KEEP:
            t.unwrap(); continue
        keep = {}
        if name in ('td', 'th'):
            for k in ('colspan', 'rowspan'):
                v = t.get(k)
                if v and str(v).isdigit() and int(v) > 1:
                    keep[k] = str(v)
        if name == 'a':
            keep['href'] = t['href']
        t.attrs = keep
    for s in body.find_all(string=True):
        if isinstance(s, NavigableString) and s.parent and s.parent.name != 'pre':
            s.replace_with(norm_text(str(s)))
    # Töflur: fjarlægja auðar línur og auða dálka; tóm tafla hverfur
    for table in body.find_all('table'):
        for tr in table.find_all('tr'):
            if empty(tr):
                tr.decompose()
        rows = table.find_all('tr')
        if not rows:
            table.decompose(); continue
        if not any(c.get('colspan') or c.get('rowspan') for c in table.find_all(['td', 'th'])):
            width = max(len(r.find_all(['td', 'th'])) for r in rows)
            cols = [i for i in range(width) if all(i >= len(r.find_all(['td', 'th'])) or empty(r.find_all(['td', 'th'])[i]) for r in rows)]
            for r in rows:
                cells = r.find_all(['td', 'th'])
                for i in sorted(cols, reverse=True):
                    if i < len(cells):
                        cells[i].decompose()
        # Málsgreinar inni í hólfum verða að línum
        for cell in table.find_all(['td', 'th']):
            ps = cell.find_all('p')
            for i, p in enumerate(ps):
                if i < len(ps) - 1:
                    p.insert_after(soup.new_tag('br'))
                p.unwrap()
    for t in body.find_all(['p', 'h2', 'h3', 'h4', 'li']):
        if empty(t) and not t.find('br'):
            t.decompose()
    for ul in body.find_all(['ul', 'ol']):
        if empty(ul):
            ul.decompose()
    html = ''.join(str(c) for c in body.contents)
    html = re.sub(r'<(td|th)([^>]*)>\s*(<br/?>\s*)+</\1>', r'<\1\2></\1>', html)
    html = re.sub(r'>\s+<', '><', html)
    html = re.sub(r'(<br/?>\s*){3,}', '<br/><br/>', html)
    html = re.sub(r'\n\s*\n+', '\n', html).strip()
    return html


ALIGNED = re.compile(r'\S {3,}\S')


def from_text(txt: str) -> str:
    """Word-skjal þar sem dálkar eru stilltir með dálkastoppum eða bilum: dálkastopp verða töflur,
    bilastilltar línur fara í <pre> svo dálkarnir haldist, annar texti í málsgreinar."""
    lines = txt.replace('\ufeff', '').replace('\r', '').replace('\u00a0', ' ').split('\n')
    blocks = []  # (tegund, línur)
    for line in lines:
        kind = 'tab' if '\t' in line.strip(' ') and line.strip() else ('pre' if ALIGNED.search(line) else ('blank' if not line.strip() else 'p'))
        if blocks and blocks[-1][0] == kind and kind in ('tab', 'pre'):
            blocks[-1][1].append(line)
        else:
            blocks.append((kind, [line]))
    # Fyrirsagnarlína með dálkastoppum, aðskilin frá töflunni með auðri línu, verður fyrsta lína töflunnar
    merged = []
    for b in blocks:
        if b[0] == 'tab' and len(merged) >= 2 and merged[-1][0] == 'blank' and merged[-2][0] == 'tab' and len(merged[-2][1]) == 1:
            merged.pop()
            merged[-1] = ('tab', merged[-1][1] + b[1])
        else:
            merged.append(b)
    blocks = merged
    out = []
    for i, (kind, ls) in enumerate(blocks):
        if kind == 'blank':
            continue
        if kind == 'tab' and len(ls) >= 2:
            rows = [[c.strip() for c in re.split(r'\t+', l.strip('\t '))] for l in ls]
            # Fyrirsögn með færri dálkum en gögnin (t.d. vantar dálk fyrir sæti) hliðrast til hægri
            width = max(len(r) for r in rows[1:]) if len(rows) > 1 else len(rows[0])
            if len(rows[0]) < width:
                rows[0] = [''] * (width - len(rows[0])) + rows[0]
            # Fyrirsögn með fleiri dálkum (t.d. „Röð“ og „Nafn“ en gögnin „1. Nafn“ í einum dálki): sameina fremstu
            elif len(rows[0]) > width and all(len(r) == width for r in rows[1:]):
                k = len(rows[0]) - width + 1
                rows[0] = [' / '.join(rows[0][:k])] + rows[0][k:]
            out.append('<table>' + ''.join('<tr>' + ''.join(f'<td>{esc(c)}</td>' for c in r) + '</tr>' for r in rows) + '</table>')
        elif kind == 'pre' and len(ls) >= 2:
            out.append('<pre>' + esc('\n'.join(l.rstrip() for l in ls)) + '</pre>')
        else:
            for l in ls:
                l = re.sub(r'\s+', ' ', l).strip()
                if not l:
                    continue
                nxt = next((b for b in blocks[i + 1:] if b[0] != 'blank'), None)
                if len(l) < 90 and nxt and nxt[0] in ('tab', 'pre') and len(nxt[1]) >= 2:
                    out.append(f'<p><strong>{esc(l)}</strong></p>')
                else:
                    out.append(f'<p>{esc(l)}</p>')
    return ''.join(out)


def from_office(path: str, spreadsheet: bool) -> str:
    raw = open(path, 'rb').read()
    for enc in ('utf-8', 'cp1252'):
        try:
            text = raw.decode(enc); break
        except UnicodeDecodeError:
            continue
    return clean_soup(BeautifulSoup(text, 'html.parser'), spreadsheet)


def esc(s: str) -> str:
    return s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


VOCAB: set[str] = set()


def build_vocab(files: str, htmldir: str):
    """Orð sem koma fyrir í skjölunum (til að þekkja öfugan, snúinn texta í PDF-töflum)."""
    from collections import Counter
    words = Counter()
    for fn in os.listdir(files):
        path = os.path.join(files, fn)
        if fn.lower().endswith('.pdf'):
            txt = subprocess.run(['pdftotext', path, '-'], capture_output=True, text=True).stdout
        else:
            h = os.path.join(htmldir, os.path.splitext(fn)[0] + '.html')
            txt = open(h, 'rb').read().decode('utf-8', 'ignore') if os.path.exists(h) else ''
            txt = re.sub(r'<[^>]+>', ' ', txt)
        words.update(w.lower() for w in re.findall(r'[A-Za-zÁÐÉÍÓÚÝÞÆÖáðéíóúýþæö]{3,}', txt))
    VOCAB.update(w for w, n in words.items() if n >= 3)


def unflip(cell: str) -> str:
    """Snúinn texti í PDF kemur öfugur út („ra m a H“ → „Hamar“). Snúið við ef það gefur þekkt orð."""
    c = cell.strip()
    if not c or not re.search(r'[A-Za-zÁÐÉÍÓÚÝÞÆÖáðéíóúýþæö]{2}', c.replace(' ', '')):
        return cell
    whole = re.sub(r'\s+', '', c)
    if whole.lower() not in VOCAB and whole[::-1].lower() in VOCAB:
        return whole[::-1]
    # Fleiri orð í sama hólfi („nom íD gitS“ → „Stig Dímon“): skipta viðsnúnum texta í þekkt orð
    if ' ' in c and len(whole) <= 40 and segment(whole) is None:
        parts = segment(whole[::-1])
        if parts:
            return ' '.join(parts)
    return cell


def segment(s: str):
    """Skiptir texta án bila í þekkt orð (a.m.k. 3 stafir hvert), eða None."""
    low = s.lower()
    best = [None] * (len(s) + 1)
    best[0] = []
    for i in range(len(s)):
        if best[i] is None:
            continue
        for j in range(i + 3, len(s) + 1):
            if low[i:j] in VOCAB and best[j] is None:
                best[j] = best[i] + [s[i:j]]
    return best[len(s)] if len(best[len(s)] or []) > 1 else None


def from_pdf(path: str) -> tuple[str, str]:
    import pdfplumber
    parts = []
    ruled = 0
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            tables = page.find_tables({'vertical_strategy': 'lines', 'horizontal_strategy': 'lines'})
            words = page.extract_words()
            covered = sum(1 for w in words if any(t.bbox[0] - 1 <= w['x0'] and w['x1'] <= t.bbox[2] + 1 and t.bbox[1] - 1 <= w['top'] and w['bottom'] <= t.bbox[3] + 1 for t in tables))
            upright = all(ch.get('upright', True) for ch in page.chars)
            if tables and words and covered / len(words) > 0.8 and upright:
                ruled += 1
                for t in tables:
                    rows = [[unflip((c or '').replace('\n', ' ').strip()) for c in r] for r in t.extract()]
                    rows = [r for r in rows if any(r)]
                    if not rows:
                        continue
                    keep = [i for i in range(max(len(r) for r in rows)) if any(i < len(r) and r[i] for r in rows)]
                    parts.append('<table>' + ''.join('<tr>' + ''.join(f'<td>{esc(r[i]) if i < len(r) else ""}</td>' for i in keep) + '</tr>' for r in rows) + '</table>')
            else:
                txt = subprocess.run(['pdftotext', '-layout', '-f', str(page.page_number), '-l', str(page.page_number), path, '-'], capture_output=True, text=True).stdout
                txt = '\n'.join(l.rstrip() for l in txt.splitlines())
                txt = re.sub(r'\n{3,}', '\n\n', txt).strip('\n')
                if txt.strip():
                    parts.append(f'<pre>{esc(txt)}</pre>')
    kind = 'pdf-toflur' if ruled and ruled == len(parts) else ('pdf-blandad' if ruled else 'pdf-texti')
    return '\n'.join(parts), kind


def main(files: str, htmldir: str, out: str):
    build_vocab(files, htmldir)
    result = {}
    for fn in sorted(os.listdir(files)):
        rid, ext = os.path.splitext(fn)
        ext = ext.lower().lstrip('.')
        path = os.path.join(files, fn)
        try:
            if ext == 'pdf':
                html, kind = from_pdf(path)
            else:
                h = os.path.join(htmldir, rid + '.html')
                if not os.path.exists(h):
                    result[rid] = {'html': '', 'kind': 'villa: ekki umbreytt', 'tables': 0, 'chars': 0}; continue
                spreadsheet = ext in ('xls', 'xlsx', 'ods')
                html, kind = from_office(h, spreadsheet), ('excel' if spreadsheet else 'word')
                # Word-skjal án taflna en með dálkastoppum eða bilastilltum dálkum: lesið úr textaútgáfu
                t = os.path.join(htmldir, '..', 'txt', rid + '.txt')
                if not spreadsheet and '<table' not in html and os.path.exists(t):
                    txt = open(t, encoding='utf-8', errors='ignore').read()
                    tl = sum(1 for l in txt.splitlines() if '\t' in l.strip(' ') and l.strip())
                    sl = sum(1 for l in txt.splitlines() if ALIGNED.search(l))
                    if tl >= 4 or sl >= 4:
                        html, kind = from_text(txt), 'word-dalkar'
        except Exception as e:  # skjal sem ekki tekst að lesa er látið eiga sig
            result[rid] = {'html': '', 'kind': f'villa: {e!r}'[:120], 'tables': 0, 'chars': 0}; continue
        text = BeautifulSoup(html, 'html.parser').get_text().strip()
        if len(text) < 30:  # Skjal án texta (t.d. aðeins myndir af töflum): skjalið sjálft er áfram til niðurhals
            html = ''
        result[rid] = {'html': html, 'kind': kind, 'tables': html.count('<table'), 'chars': len(text)}
    json.dump(result, open(out, 'w'), ensure_ascii=False)


if __name__ == '__main__':
    main(*sys.argv[1:4])
