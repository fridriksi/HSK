# Stjórn aðildarfélags eða nefndar lesin úr lýsingartexta gamla vefsins
# (blokkir á borð við "<strong>Formaður:</strong><br>Nafn<br>Heimilisfang<br>S. 555 1234<br>Netfang: x@y.is")
import html
import json
import re

ROLES = ['Framkvæmdastjóri', 'Formaður', 'Varaformaður', 'Ritari', 'Gjaldkeri', 'Meðstjórnandi', 'Varastjórn']
COMMITTEE_ROLES = ['Formaður', 'Varaformaður', 'Ritari', 'Gjaldkeri', 'Meðstjórnandi', 'Nefndarmaður', 'Varastjórn', 'Varamaður', 'Skoðunarmaður']
# Innsláttarvillur og fleirtölur á gamla vefnum
FIX = {
    'Fornaður': 'Formaður', 'Íþróttaformenn': 'Íþróttaformaður',
    'Aðrir nefndarmenn': 'Nefndarmaður', 'Nefndarmenn': 'Nefndarmaður', 'Meðstjórnendur': 'Meðstjórnandi',
    'Varamenn': 'Varamaður', 'Skoðunarmenn reikninga HSK': 'Skoðunarmaður', 'Skoðunarmenn reikninga': 'Skoðunarmaður',
    'Ritari og varaformaður': 'Ritari og varaformaður',
}
PLURAL = {'Aðrir nefndarmenn', 'Nefndarmenn', 'Meðstjórnendur', 'Varamenn', 'Skoðunarmenn reikninga HSK', 'Skoðunarmenn reikninga', 'Íþróttaformenn', 'Varastjórn'}
EMAIL = r'[\w.+-]+@[\w.-]+\.\w+'


def text_lines(block):
    t = re.sub(r'<br\s*/?>', '\n', block, flags=re.I)
    t = re.sub(r'</?(p|div)[^>]*>', '\n', t, flags=re.I)
    t = re.sub(r'<[^>]+>', '', t)
    t = html.unescape(t).replace('\xa0', ' ')
    return [re.sub(r'\s+', ' ', l).strip() for l in t.split('\n') if l.strip()]


def split_role(block, lines):
    sm = re.match(r'\s*(?:<p[^>]*>)?\s*<strong>(.*?)</strong>', block, flags=re.S | re.I)
    if sm:
        role = html.unescape(re.sub('<[^>]+>', '', sm.group(1))).strip().rstrip(':').strip()
        if role and len(role) <= 40:
            first = lines[0]
            rest_first = first[len(role):].lstrip(' :') if first.startswith(role) else ''
            return role, ([rest_first] if rest_first else []) + lines[1:]
    m = re.match(r'^([A-ZÁÐÉÍÓÚÝÞÆÖ][^:]{1,40}):\s*(.*)$', lines[0])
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
    mem['address'] = re.sub(r'S\.?$', '', re.sub(r'\s+,', ',', mem['address'])).strip(' ,')
    return mem


def extract_board(desc, roles=ROLES, default=None):
    """Skilar (stjórn sem JSON-texti, lýsing án stjórnarblokka).

    Blokk án stöðuheitis (t.d. annar nefndarmaður á eftir „Aðrir nefndarmenn:“) fær stöðu næstu blokkar á undan.
    Blokkir sem nefna andlát eru látnar óhreyfðar í textanum.
    """
    desc = desc or ''
    paras = re.findall(r'<p\b[^>]*>.*?</p>', desc, flags=re.S | re.I)
    members, keep, pending = [], desc, None
    for p in paras:
        # Fleiri en einn í sömu málsgrein, aðskildir með auðri línu
        parts = [x for x in re.split(r'<br\s*/?>\s*(?:\n\s*)?<br\s*/?>', p, flags=re.I) if text_lines(x)]
        used = False
        for b in parts:
            lines = text_lines(b)
            if re.search(r'\blést\b', ' '.join(lines)):
                pending = None
                used = False
                break
            role, rest = split_role(b, lines)
            if role and not rest:
                pending = role
                used = True
                continue
            explicit = bool(role)
            if not role:
                if pending:
                    role = pending
                elif default and len(rest) >= 2:
                    role = default
                else:
                    continue
            m = person(role, rest)
            if not m['name']:
                continue
            members.append(m)
            # Fleirtöluheiti („Aðrir nefndarmenn“, „Varamenn“) gilda líka fyrir næstu nöfn á eftir, eintöluheiti ekki
            if explicit:
                pending = role if role in PLURAL else None
            used = True
        else:
            if used:
                keep = keep.replace(p, '', 1)
    keep = re.sub(r'(\s*<br\s*/?>\s*)+$', '', keep.strip()).strip()
    keep = re.sub(r'\n\s*\n+', '\n', keep)
    rank = lambda r: roles.index(r) if r in roles else len(roles)
    members = [m for _, m in sorted(enumerate(members), key=lambda x: (rank(x[1]['role']), x[0]))]
    return json.dumps(members, ensure_ascii=False), keep
