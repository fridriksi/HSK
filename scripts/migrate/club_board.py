# Stjórn aðildarfélags lesin úr lýsingartexta gamla vefsins
# (blokkir á borð við "<strong>Formaður:</strong><br>Nafn<br>Heimilisfang<br>S. 555 1234<br>Netfang: x@y.is")
import html
import json
import re

ROLES = ['Framkvæmdastjóri', 'Formaður', 'Varaformaður', 'Ritari', 'Gjaldkeri', 'Meðstjórnandi', 'Varastjórn']
FIX = {'Fornaður': 'Formaður', 'Íþróttaformenn': 'Íþróttaformaður'}
EMAIL = r'[\w.+-]+@[\w.-]+\.\w+'


def text_lines(block):
    t = re.sub(r'<br\s*/?>', '\n', block, flags=re.I)
    t = re.sub(r'</?(p|div)[^>]*>', '\n', t, flags=re.I)
    t = re.sub(r'<[^>]+>', '', t)
    t = html.unescape(t).replace('\xa0', ' ')
    return [re.sub(r'\s+', ' ', l).strip() for l in t.split('\n') if l.strip()]


def split_role(block, lines):
    sm = re.match(r'\s*<p[^>]*>\s*<strong>(.*?)</strong>', block, flags=re.S | re.I)
    if sm:
        role = html.unescape(re.sub('<[^>]+>', '', sm.group(1))).strip().rstrip(':').strip()
        if role and len(role) <= 30:
            first = lines[0]
            rest_first = first[len(role):].lstrip(' :') if first.startswith(role) else ''
            return role, ([rest_first] if rest_first else []) + lines[1:]
    m = re.match(r'^([A-ZÁÐÉÍÓÚÝÞÆÖ][^:]{1,30}):\s*(.*)$', lines[0])
    if m and not re.match(r'^(Netfang|Netang|S|Sími)$', m.group(1)):
        return m.group(1).strip(), ([m.group(2)] if m.group(2) else []) + lines[1:]
    return None, lines


def person(role, rest):
    mem = {'role': FIX.get(role, role), 'name': '', 'address': '', 'phone': '', 'email': ''}
    for l in rest:
        if re.match(r'^(S\.|S:|S$|S |Sími|Gsm|GSM|Tel)', l):
            mem['phone'] = re.sub(r'^(S\.|S:|S|Sími:?|Gsm:?|GSM:?|Tel:?)\s*', '', l).strip(' :')
        elif re.match(r'^(Netfang|Netang|Tölvupóstur|Email|E-mail)', l, re.I):
            e = re.search(EMAIL, l.replace(' ', ''))
            mem['email'] = e.group(0) if e else ''
        elif re.search(EMAIL, l) and not mem['email']:
            mem['email'] = re.search(EMAIL, l).group(0)
        elif not mem['name']:
            mem['name'] = l
        elif not mem['address']:
            mem['address'] = l
        else:
            mem['address'] += ', ' + l
    return mem




def extract_board(desc):
    """Skilar (stjórn sem JSON-texti, lýsing án stjórnarblokka)."""
    blocks = re.findall(r'<p\b[^>]*>.*?</p>', desc or '', flags=re.S | re.I)
    members, keep, pending = [], desc or '', None
    for b in blocks:
        lines = text_lines(b)
        if not lines:
            continue
        role, rest = split_role(b, lines)
        if role and not rest:
            pending = role
            keep = keep.replace(b, '', 1)
            continue
        if not role:
            if not pending:
                continue
            role = pending
        else:
            pending = None
        m = person(role, rest)
        if not m['name']:
            continue
        m['address'] = re.sub(r'S\.?$', '', re.sub(r'\s+,', ',', m['address'])).strip(' ,')
        members.append(m)
        keep = keep.replace(b, '', 1)
    keep = re.sub(r'(\s*<br\s*/?>\s*)+$', '', keep.strip()).strip()
    keep = re.sub(r'\n\s*\n+', '\n', keep)
    rank = lambda r: ROLES.index(r) if r in ROLES else len(ROLES)
    members = [m for _, m in sorted(enumerate(members), key=lambda x: (rank(x[1]['role']), x[0]))]
    return json.dumps(members, ensure_ascii=False), keep
