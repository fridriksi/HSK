// Les úrslit móta (HTML-töflur og texta úr úrslitaskjölum) í línur: sæti, nafn, félag og árangur.
// Notað þegar úrslit eru vistuð í vefumsjón og við keyrslu á öll eldri úrslit (scripts/urslit-linur.mjs).

export interface ResultEntry {
  heading: string;      // grein / flokkur sem línan tilheyrir
  place: number | null;
  name: string;         // keppandi eða lið
  partner: string;      // með hverjum (pör, boðhlaup)
  club: string;         // félag eins og það er ritað í úrslitunum
  clubId: number | null;
  perf: string;         // árangur, tími, stig, vinningar …
  born: number | null;
  kind: 'person' | 'team' | 'match';
  opponentId?: number | null;  // leikir: mótherji (name = „Lið A – Lið B“, club = lið A)
}

export interface ClubRef { id: number; name: string }

const UP = 'A-ZÁÐÉÍÓÚÝÞÆÖØÅÄÜ';
const LO = 'a-záðéíóúýþæöøåäüçñ';
const WORD = new RegExp(`^[${UP}][${LO}${UP}'’\\-]*\\.?$`);
const INITIAL = new RegExp(`^[${UP}]\\.?$`);
const PATRONYM = /(son|dóttir|dottir|sen)$/i;
const PATRONYM_ABBR = /^[A-ZÁÐÉÍÓÚÝÞÆÖ][a-záðéíóúýþæö]{3,}(d|s)\.$/; // „Gunnarsd.“, „Indriðas.“
// Orð sem eru aldrei hluti af nafni keppanda
const STOP = new Set(('grsk grunnskóli grunnskólinn skóli skólinn seed time high long jump throw shot put hurdles relay íþrf íþróttafélag íþrótta golfklúbbur golfkl knattspyrnufélag körfuknattleiksfélag hestamannafélagið sunddeild deild hsk héraðsmót héraðsmóti úrslit umf umfs umfl íþr ungmennafélag ungmennafélagið íþróttafélag íþróttafélagið karlar konur karla kvenna ' +
  'drengir drengja stúlkur stúlkna piltar pilta telpur telpna sveinar sveina meyjar meyja strákar stelpur riðill flokkur flokki lota samtals stig mót ' +
  'sæti völlur leikir leikur lið félag nafn röð keppandi alls heild tími árangur vindur grein greinar undanrásir úrslitahlaup boðhlaup ' +
  'men women senior final group heat round place club result team rank ár aldur kl dagur tímaseðill fæðingarár skóli bekkur ' +
  'meistaramót aldursflokkamót vormót haustmót unglingamót grunnskólamót héraðsleikar hlaup stökk kast kúluvarp spjótkast kringlukast ' +
  'langstökk hástökk þrístökk stangarstökk sleggjukast ára og eldri yngri opinn opinn flokkur').split(' '));

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', apos: "'" };
export function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return ENT[e.toLowerCase()] ?? m;
  });
}
const text = (h: string) => decode(h.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/[\s ]+/g, ' ').trim();

/** Lykill fyrir nafn (slóð keppandasíðu) */
export function nameKey(name: string): string {
  return fold(name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
export function fold(s: string): string {
  return s.toLowerCase().replace(/þ/g, 'th').replace(/æ/g, 'ae').replace(/ð/g, 'd').replace(/ö/g, 'o').replace(/ø/g, 'o')
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Kennitölur eiga ekki erindi í birt úrslit */
export function stripKennitolur(html: string): string {
  return html.replace(/\s*kt\.?:?\s*\d{6}-?\d{4}\b|(?<![\d,.])\b[0-3]\d[01]\d\d\d-\d{4}\b/gi, '');
}

// ---------- Félög ----------
const CLUB_PREFIX = /^(ungmennafélag(ið)?|íþróttafélag(ið)?|golfklúbbur(inn)?|knattspyrnufélag(ið)?|körfuknattleiksfélag|hestamannafélag(ið)?|skotíþróttafélag(ið)?|judofélag|júdófélag|umf\.?|íþr\.?\s*f\.?|íf\.?|ks\.?|gk\.?)\s+/i;
const ALIAS: Record<string, string> = {
  umfs: 'ungmennafelag-selfoss', self: 'ungmennafelag-selfoss', umfl: 'ungmennafelag-laugdaela', umfb: 'ungmennafelag-biskupstungna',
  umfh: 'ungmennafelag-hrunamanna', gos: 'golfklubbur-selfoss', gf: 'golfklubburinn-fludir', ghr: 'golfklubbur-hellu', ghg: 'golfklubbur-hveragerdis',
  'gþ': 'golfklubbur-thorlakshafnar', gkb: 'golfklubbur-kidjabergs', 'gö': 'golfklubbur-ondverdarness', hrunakonur: 'ungmennafelag-hrunamanna',
  hrunamenn: 'ungmennafelag-hrunamanna', laugdælir: 'ungmennafelag-laugdaela', gnúpverjar: 'ungmennafelag-gnupverja', tungnamenn: 'ungmennafelag-biskupstungna',
  'biskupstungur': 'ungmennafelag-biskupstungna', 'skeiðamenn': 'ungmennafelag-skeidamanna', 'stokkseyri': 'ungmennafelag-stokkseyrar',
  'eyrarbakki': 'ungmennafelag-eyrarbakka', 'þorlákshöfn': 'ungmennafelagid-thor', 'hvolsvöllur': 'ithrottafelagid-dimon',
};

export function clubMatcher(clubs: (ClubRef & { slug?: string })[], sport = '') {
  const golf = /golf/i.test(sport);
  const keyed = clubs.map((c) => {
    const rest = c.name.replace(CLUB_PREFIX, '');
    return { ...c, key: fold(rest).replace(/[^a-z]/g, ''), kind: /^golf/i.test(c.name) ? 'golf' : /^(ungmenna|íþrótta)/i.test(c.name) ? 'umf' : 'annad' };
  });
  // Í golfi ganga golfklúbbar fyrir, annars ungmenna- og íþróttafélög
  const order = (k: string) => (golf ? (k === 'golf' ? 0 : k === 'umf' ? 1 : 2) : (k === 'umf' ? 0 : k === 'golf' ? 2 : 1));
  keyed.sort((a, b) => order(a.kind) - order(b.kind));
  const bySlug = new Map(clubs.filter((c) => c.slug).map((c) => [c.slug!, c]));
  return (raw: string): ClubRef | null => {
    let s = raw.trim().replace(/\s+\d+$/, '').replace(/[.,]$/, '');
    if (!s || s.length > 40) return null;
    const alias = ALIAS[s.toLowerCase()];
    if (alias && bySlug.has(alias)) return bySlug.get(alias)!;
    s = s.replace(CLUB_PREFIX, '');
    const t = fold(s).replace(/[^a-z]/g, '');
    if (t.length < 3 || /^(hsk|isl|pb|sb|dns|dnf|dq|nm)$/.test(t)) return null;
    for (const c of keyed) {
      if (c.key === t) return c;
    }
    for (const c of keyed) {
      const stem = c.key.slice(0, Math.max(4, c.key.length - 3));
      if ((c.key.startsWith(t) && t.length >= 4) || (t.startsWith(stem) && t.length <= c.key.length + 3)) return c;
    }
    return null;
  };
}

// ---------- Félagsdálkur ----------
// Orð sem lenda í félagsdálki en eru ekki félag: einingar, dálkaheiti og athugasemdir
const NOT_CLUB = /^(m[ií]n|sek|sec|s|kennitala|kt|inn|út|nafn|félag|tími|stig|gestur|guest)$/i;
const PERSON = /^\p{Lu}[\p{Ll}-]+(\s+(\p{Lu}[\p{Ll}-]*\.?))*\s+\p{Lu}[\p{Ll}-]+(s?son|s?dóttir)$/u;
// Tvö orð eða fleiri, hvert með stórum upphafsstaf og lágstöfum (ekki „POL Hekla“ eða „Grunnsk. Hellu“)
const NAME_LIKE = /^\p{Lu}\p{Ll}+(\s+\p{Lu}\p{Ll}*)+$/u;

/** Hreinsar félagstexta: tómt ef hann er nafn keppanda, mannsnafn, eining eða athugasemd; „FH Gestur“ → „FH“ */
export function cleanClub(text: string, names: string[] = []): string {
  let t = text.replace(/\s*\*+$/, '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  if (/[:;][)(dpD]|afmæli/i.test(t)) return '';
  t = t.replace(/\s+gestur$/i, '').trim();
  if (NOT_CLUB.test(t.replace(/[\s.]+/g, ''))) return '';
  const f = fold(t);
  if (NAME_LIKE.test(t) && names.some((n) => fold(n) === f)) return '';
  if (PERSON.test(t)) return '';
  return t;
}

// ---------- Nöfn ----------
function cleanName(s: string): { name: string; born: number | null } {
  let born: number | null = null;
  s = s.replace(/\((\d{4})\)/, (_, y) => { born = Number(y); return ' '; });
  s = s.replace(/\b(ISL|ISLAND|ÍSL)\b/g, ' ').replace(/…/g, ' ').replace(/\.{2,}/g, ' ').replace(/\s+/g, ' ').trim();
  if (s === s.toUpperCase() && /[A-ZÁÐÉÍÓÚÝÞÆÖ]{3}/.test(s)) s = s.toLowerCase().replace(/(^|[\s-])(\S)/g, (_, a, b: string) => a + b.toUpperCase());
  return { name: s, born };
}

/** „Börn Mikael Karelsson“ → „Mikael Karelsson“; „Tristan Gylfi Ólafsson Garpi“ → nafn + félag „Garpi“ */
function trimName(s: string, club?: (s: string) => ClubRef | null): { name: string; tail: string } {
  let words = s.split(' ').filter(Boolean);
  while (words.length > 2 && STOP.has(words[0].toLowerCase().replace(/[.:]$/, ''))) words = words.slice(1);
  let last = -1;
  words.forEach((w, i) => { if (i > 0 && (PATRONYM.test(w.replace(/[.,]$/, '')) || PATRONYM_ABBR.test(w))) last = i; });
  // Erlent nafn með félagi aftast: „Gerda Cernova Dímon“
  if (last < 0 && club && words.length >= 3 && club(words[words.length - 1]))
    return { name: words.slice(0, -1).join(' '), tail: words[words.length - 1] };
  const tailText = words.slice(last + 1).join(' ');
  // Það sem stendur aftan við föðurnafn er félag ef það er þekkt félag, skammstöfun eða í hástöfum (annars ættarnafn, t.d. Waagfjörð)
  const looksClub = (t: string) => (club && !!club(t)) || /\.$/.test(t) || t.length <= 5 || t === t.toUpperCase() || /sk[óo]l[ia]$/i.test(t);
  if (last > 0 && last < words.length - 1 && words.length - 1 - last <= 3 && !/^(og|&|-|–|\/)$/.test(words[last + 1]) && looksClub(tailText))
    return { name: words.slice(0, last + 1).join(' '), tail: tailText };
  return { name: words.join(' '), tail: '' };
}

function isPerson(s: string, loose: boolean): boolean {
  const words = s.split(' ').filter(Boolean);
  if (words.length < 2 || words.length > 6) return false;
  if (!words.every((w) => WORD.test(w) || INITIAL.test(w))) return false;
  if (words.some((w) => STOP.has(w.toLowerCase().replace(/\.$/, '')))) return false;
  const last = words[words.length - 1];
  if (last.length < 3 || (last.endsWith('.') && !PATRONYM_ABBR.test(last))) return false;
  if (!WORD.test(words[0]) || words[0].length < 2) return false;
  return loose || PATRONYM.test(last) || PATRONYM_ABBR.test(last);
}

/** Skiptir „A og B“, „A - B“, „A / B“ í nöfn ef allir hlutar eru nöfn */
function splitNames(s: string, loose: boolean): string[] {
  for (const sep of [/\s+og\s+/, /\s+[-–]\s+/, /\s*\/\s*/, /\s*&\s*/, /\s*,\s+/]) {
    const parts = s.split(sep).map((p) => p.trim()).filter(Boolean);
    if (parts.length > 1 && parts.every((p) => isPerson(p, loose))) return parts;
  }
  return isPerson(s, loose) ? [s] : [];
}

// ---------- Dálkar ----------
type Col = 'place' | 'name' | 'club' | 'perf' | 'born';
const HEAD: [RegExp, Col, number][] = [
  [/^(röð|sæti|rank|place|staða|nr\.?|röð \/ nafn)$/, 'place', 0],
  [/(^|\/ )(nafn|nöfn|keppandi|keppendur|athlete|name|kylfingur|leikmaður|nafn keppenda)$/, 'name', 0],
  [/^(félag|lið|klúbbur|club|club\/school|skóli|félag\/lið|team|sveit)$/, 'club', 0],
  [/^(árangur|result|úrslit|loka ?tími|lokatími)$/, 'perf', 1],
  [/^(alls|samtals|heild|heildarstig|total)$/, 'perf', 2],
  [/^(tími|time|vinn\.?|vinningar|högg|mps|%|score)$/, 'perf', 3],
  [/^(stig|points|vp)$/, 'perf', 4],
  [/^(f\.? ?ár|fæðingarár|fæð\.? ?ár)$/, 'born', 0],
];
type Map = Partial<Record<Col, number>> & { perfRank?: number };

function headerMap(cells: string[]): Map | null {
  const m: Map = {};
  let hits = 0;
  cells.forEach((c, i) => {
    const t = c.toLowerCase().replace(/\s+/g, ' ').trim();
    for (const [re, col, rank] of HEAD) {
      if (!re.test(t)) continue;
      if (col === 'perf') {
        if (m.perf === undefined || rank < (m.perfRank ?? 9)) { m.perf = i; m.perfRank = rank; }
      } else if (m[col] === undefined) m[col] = i;
      if (col === 'name' && /röð/.test(t)) m.place = i;
      hits++;
      break;
    }
  });
  // „Karlar 16 ára og eldri | Félag | 1 2 3 | Vinn.“: fyrsti dálkur er flokkur og nöfnin standa undir honum
  if (m.name === undefined && hits >= 2 && cells[0] && !HEAD.some(([re]) => re.test(cells[0].toLowerCase()))) m.name = 0;
  // Stigakeppni liða: „Place | Team | Total“ – liðið er í nafnadálknum
  if (m.name === undefined && m.club !== undefined && m.place !== undefined) m.name = m.club;
  return hits >= 2 && m.name !== undefined ? m : null;
}

// ---------- Línur úr HTML ----------
interface Line { cells: string[]; offsets?: number[]; heading?: string; pre?: boolean; raw?: string }

function lines(html: string): Line[] {
  const out: Line[] = [];
  // Í númeruðum lista (<ol>) kemur sætið úr röðinni („Sæti – Nafn“ → „1. Sæti – Nafn“)
  html = html.replace(/<ol([^>]*)>([\s\S]*?)<\/ol>/gi, (_, attrs: string, inner: string) => {
    let n = Number(attrs.match(/start="?(\d+)/)?.[1] ?? 1);
    return `<ol${attrs}>${inner.replace(/<li([^>]*)>((?:\s*<[^>]+>)*)(\s*\d{1,3}\.)?/gi, (m, a: string, tags: string, num?: string) => {
      const k = n++;
      return num ? m : `<li${a}>${tags}${k}. `;
    })}</ol>`;
  });
  const re = /<table[^>]*>([\s\S]*?)<\/table>|<pre[^>]*>([\s\S]*?)<\/pre>|<(h[2-4])[^>]*>([\s\S]*?)<\/\3>|<(p|li)[^>]*>([\s\S]*?)<\/\5>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[1] !== undefined) {
      for (const tr of m[1].match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) ?? []) {
        const cells = (tr.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) ?? []).map(text);
        out.push({ cells });
      }
      out.push({ cells: [], heading: '' }); // tafla endar
    } else if (m[2] !== undefined) {
      for (const raw of decode(m[2].replace(/<[^>]+>/g, '')).split('\n')) {
        const cells: string[] = []; const offsets: number[] = [];
        const cre = /\S+(?: \S+)*/g; let c: RegExpExecArray | null;
        while ((c = cre.exec(raw.replace(/\t/g, '    ')))) { cells.push(c[0]); offsets.push(c.index); }
        out.push({ cells, offsets, pre: true, raw });
      }
      out.push({ cells: [], heading: '' });
    } else {
      const t = text(m[4] ?? m[6] ?? '');
      if (t) out.push({ cells: [t], heading: m[3] || /^<strong>|^<b>/i.test((m[6] ?? '').trim()) ? t : undefined });
    }
  }
  return out;
}

const NUMERIC = /\d/;
// Aldursflokkur sem fyrirsögn: „U13 Tátur“, „17 Drengir“, „20-40 Karlar“, „40+ konur“
const AGE_HEAD = /^\d{1,2}\s*(ára\s+)?(karl|kon|hnokk|tátu|svein|meyj|dreng|telp|pilt|stúlk|strák|stelp|snáð|snót|öldung)|^(U-?\d{1,2}\b|\d{1,2}\s*[-–]\s*\d{1,2}\s*(ára|kk|kvk|karl|kon)|\d{1,2}\s*\+)|^(karl|kon|hnokk|tátu|svein|meyj|dreng|telp|pilt|stúlk|snáð|snót|öldung|unglinga|senior|junior)\w*\s+(U-?\d|\d{1,2}\s*(\+|[-–]|ára|og))/i;
const EVENT = /hlaup|stökk|kast|varp|metra|\d\s?m\b|grein|flokk|ára|bekk|\bkg\b|riðill|sund|boðsund|skrið|bringu|bak|flug|fjór/i;
const PERF_RE = /^(?:[<>]?\d[\d.,:'"´]*\s*(?:stig|vinn\.?|vinningar|högg|sek\.?|m|cm|kg|%|pb|sb|nm|hm|ím|\+?-?\d[,.]\d)?(?:\s*\(af \d+\))?|dns|dnf|dq|nm|ógilt)$/i;
const PLACE_PREFIX = /^(\d{1,3})\.\s*(?:sæti\s+)?/i;

/** Les úrslit í línur. */
export function extractEntries(html: string, sport: string, clubs: (ClubRef & { slug?: string })[]): ResultEntry[] {
  const start = html.indexOf('<div class="urslit">');
  const body = start >= 0 ? html.slice(start) : html;
  const club = clubMatcher(clubs, sport);
  const out: ResultEntry[] = [];
  let heading = '';
  let map: Map | null = null;
  let offs: number[] | undefined;
  const all = lines(body);
  for (const ln of all) {
    if (ln.heading !== undefined) {
      if (ln.heading && goodHeading(ln.heading) && !club(ln.heading)) heading = ln.heading.slice(0, 120);
      if (!ln.cells.length) { map = null; offs = undefined; }
      continue;
    }
    let cells = ln.cells.map((c) => c.trim());
    // Málsgrein eins og „1.sæti – Ívar Ylur Birgisson - Dímon“ er klofin í reiti
    if (!ln.pre && !map && cells.length === 1 && /^\d{1,3}\.\s*(sæti)?/i.test(cells[0]) && cells[0].length < 160) {
      const m0 = cells[0].match(/^(\d{1,3})\.\s*(?:sæti\s*)?[-–:]?\s*(.*)$/i)!;
      cells = [m0[1], ...m0[2].split(/\s+[-–]\s+|,\s+|\s*\t\s*|\s{2,}/).map((x) => x.trim()).filter(Boolean)];
    }
    const filled = cells.filter(Boolean);
    if (!filled.length) continue;
    const hm = headerMap(cells);
    if (hm) {
      map = hm; offs = ln.offsets;
      if (hm.name === 0 && cells[0] && !/nafn|name|athlete|keppandi|kylfingur|röð/i.test(cells[0])) heading = cells[0].slice(0, 120);
      continue;
    }
    // Í texta með föstum dálkum er hver reitur settur undir þá fyrirsögn sem hann stendur undir
    let row = cells;
    if (map && ln.pre && offs && ln.offsets) {
      const placed: string[] = new Array(offs.length).fill('');
      ln.offsets.forEach((o, i) => {
        let k = 0;
        for (let j = 0; j < offs!.length; j++) if (offs![j] <= o + 2) k = j;
        placed[k] = placed[k] ? `${placed[k]} ${cells[i]}` : cells[i];
      });
      row = placed;
    }
    const match = matchLine(row, club);
    if (match) { out.push({ heading, ...match }); continue; }
    const got = map ? fromMapped(row, map) : fromLoose(row, club);
    if (!got) {
      // Lína með einum reit og engu nafni er fyrirsögn (grein eða flokkur)
      if (filled.length === 1 && filled[0].length < 90 && (!NUMERIC.test(filled[0].replace(/\d+\s*(m|km|ára|kg|g)\b/g, '').replace(/\b(19|20)\d\d\b/, '')) || EVENT.test(filled[0]) || (filled[0].length <= 40 && !/\d{4}/.test(filled[0]) && AGE_HEAD.test(filled[0])))) {
        if (goodHeading(filled[0]) && !club(filled[0].replace(/\s+[A-Z0-9]$/, ''))) heading = filled[0].replace(/\s*[-–]\s*\d{1,2}\.\d{1,2}\.\d{2,4}$/, '');
      }
      else if (ln.pre && filled.length <= 3 && filled[0].length < 120 && /·|riðill|flokk|ára|karla|kvenna|drengja|stúlkna|pilta|telpna|sveina|meyja|m\b/i.test(filled[0]) && !/\d{1,2}[.,]\d{2}\b/.test(filled.slice(1).join(' ')) && goodHeading(filled[0])) heading = filled[0];
      continue;
    }
    if (/^(attempts|tilraunir|series)\b/i.test(heading)) continue; // tilraunir eru endurtekning á úrslitum greinarinnar
    const { name: rawName, place, clubText, perf, born } = got;
    if (got.team) {
      let tn = rawName.replace(/^[-–]?\d+\.\s*/, '').trim();
      let tp = perf;
      const tail = tn.match(/\s+(\d+(?:[.,]\d+)?\s*(?:stig|vinn\.?|vinningar?)?)$/i);
      if (tail && /stig|vinn|[.,]/.test(tail[1])) { tn = tn.slice(0, tail.index).trim(); tp = tp || tail[1]; }
      const t = club(tn.replace(/\s+\d+$/, ''));
      if (t && place !== null && place >= 1) out.push({ heading, place, name: tn, partner: '', club: tn, clubId: t.id, perf: tp, born: null, kind: 'team' });
      continue;
    }
    const loose = !!(map && map.name !== undefined) || born !== null || /\(\d{4}\)/.test(rawName);
    const cleaned = cleanName(rawName);
    const trimmed = trimName(cleaned.name, club);
    cleaned.name = trimmed.name;
    const clubText2 = clubText || trimmed.tail;
    const clubOk0 = clubText2 && /[A-Za-zÁÐÉÍÓÚÝÞÆÖáðéíóúýþæö]{2}/.test(clubText2) && !/\d.*\d/.test(clubText2) && clubText2 !== perf ? clubText2 : '';
    const clubOk = clubOk0 ? cleanClub(clubOk0, [cleaned.name, rawName]) : '';
    const c = clubOk ? club(clubOk) : null;
    // Sæti og þekkt félag með nafninu: þá má nafnið vera án föðurnafns (t.d. erlend nöfn)
    const people = splitNames(cleaned.name, loose || (place !== null && place >= 1 && !!c));
    let perf2 = perf, born2 = born ?? cleaned.born;
    if (/^(19|20)\d\d$/.test(perf2) && born2 === null) { born2 = Number(perf2); perf2 = ''; }
    if ((place === null || place < 1) && !perf2) continue;
    if (people.length) {
      people.forEach((p) => out.push({
        heading, place, name: p, partner: people.filter((q) => q !== p).join(', '), club: clubOk, clubId: c?.id ?? null,
        perf: perf2, born: born2, kind: 'person',
      }));
    } else if (place !== null && place >= 1) {
      // Lið eða félag í sæti („1. Hrunamenn – 14 stig“)
      const team = club(cleaned.name);
      if (team && cleaned.name.length <= 40) out.push({ heading, place, name: cleaned.name, partner: '', club: cleaned.name, clubId: team.id, perf, born: null, kind: 'team' });
    }
  }
  return out;
}

const SCORE = /^(\d{1,3})\s*[-–:]\s*(\d{1,3})$/;
const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;
/** Leikur: „Ægir – Hamar | 16:00 | 2:1“ eða „Hrunamenn | - | Laugdælir | … | 65 - 95“ */
function matchLine(cells: string[], club: (s: string) => ClubRef | null): Omit<ResultEntry, 'heading'> | null {
  const c = cells.map((x) => x.trim()).filter(Boolean);
  const team = (t: string) => club(t.replace(/^\d+\.?\s+/, '').replace(/\s+\d+$/, '').trim());
  let a = '', b = '', score = '', rest: string[] = [];
  for (let i = 0; i < c.length; i++) {
    const m = c[i].match(/^(?:\d+\.?\s+)?(.+?)\s+[-–]\s+(.+?)(?:\s+(\d{1,3}\s*[-–:]\s*\d{1,3}))?$/);
    if (m) {
      const tail = m[2].match(/^(.*?)\s+(\d{1,3}\s*[-–:]\s*\d{1,3})$/);
      const bb = tail ? tail[1] : m[2];
      if (team(m[1]) && team(bb)) { a = m[1]; b = bb; score = m[3] ?? tail?.[2] ?? ''; rest = c.slice(i + 1); break; }
    }
    if (/^[-–]$/.test(c[i + 1] ?? '') && c[i + 2] && team(c[i]) && team(c[i + 2])) { a = c[i]; b = c[i + 2]; rest = c.slice(i + 3); break; }
  }
  if (!a) return null;
  if (!score) {
    const sc = rest.filter((x) => SCORE.test(x) && !TIME.test(x.replace(/\s/g, '')));
    score = sc[sc.length - 1] ?? '';
  }
  if (!score) return null;
  const A = team(a), B = team(b);
  if (!A || !B) return null;
  a = a.replace(/^\d+\.?\s+/, '').trim();
  return { place: null, name: `${a} – ${b}`, partner: b, club: a, clubId: A.id, opponentId: B.id, perf: score.replace(/\s+/g, ''), born: null, kind: 'match' };
}

function goodHeading(h: string): boolean {
  if (HEAD.some(([re]) => re.test(h.toLowerCase().trim())) || /^(veldu kyn|kl\.? leikir|lokatími|sæti)\b/i.test(h)) return false;
  if (/^(úrslit|heildarúrslit|staður|haldi|haldin|www\.|kl\.?\s*\d)/i.test(h) || /tournament planner|www\.|http/i.test(h)) return false;
  if (/^\d{1,3}\.\s*[A-ZÁÐÉÍÓÚÝÞÆÖ]/.test(h) && /\d\s*(stig|vinn)|(son|dóttir)\b/.test(h)) return false;
  const words = h.toLowerCase().split(/\s+/);
  if (words.filter((w) => HEAD.some(([re]) => re.test(w))).length >= 3) return false;
  return !/\b\S+(son|dóttir)\b.*\b\S+(son|dóttir)\b/.test(h);
}

interface Got { name: string; place: number | null; clubText: string; perf: string; born: number | null; team?: boolean }

function fromMapped(cells: string[], m0: Map): Got | null {
  let m = m0;
  let name = (m.name !== undefined ? cells[m.name] : '') ?? '';
  // Dálkar hliðrast stundum um einn (sameinaðir reitir í fyrirsögn): leita að nafninu í næstu reitum
  if (m.name !== undefined && !isPerson(cleanName(name.replace(PLACE_PREFIX, '')).name, true)) {
    for (const d of [1, -1, 2]) {
      const cand = cells[m.name + d] ?? '';
      if (cand && isPerson(cleanName(cand.replace(PLACE_PREFIX, '')).name, true)) {
        // félag og fæðingarár: upphaflegi dálkurinn ef hann er fylltur, annars hliðraði dálkurinn
        const pick = (k: number | undefined, ok: (v: string) => boolean) => {
          if (k === undefined || k <= m0.name!) return k;
          const a = (cells[k] ?? '').trim(), b = (cells[k + d] ?? '').trim();
          return ok(a) ? k : ok(b) ? k + d : k;
        };
        const clubLike = (v: string) => !!v && /\p{L}{2}/u.test(v) && !/\d/.test(v);
        const yearLike = (v: string) => /^(19|20)?\d\d$/.test(v);
        const perfLike = (v: string) => !!v && PERF_RE.test(v);
        m = { ...m0, name: m0.name! + d, club: pick(m0.club, clubLike), born: pick(m0.born, yearLike), perf: pick(m0.perf, perfLike) };
        name = cand;
        break;
      }
    }
  }
  let place: number | null = null;
  const pm = name.match(PLACE_PREFIX);
  if (pm) { place = Number(pm[1]); name = name.slice(pm[0].length); }
  if (m.place !== undefined && m.place !== m.name) {
    const p = (cells[m.place] ?? '').match(/^(\d{1,3})\.?$/);
    if (p) place = Number(p[1]);
  }
  name = name.trim();
  if (!name) return null;
  const clubText = m.club !== undefined ? (cells[m.club] ?? '').trim() : '';
  const perf = m.perf !== undefined ? (cells[m.perf] ?? '').trim() : '';
  const by = m.born !== undefined ? (cells[m.born] ?? '').match(/^(19|20)?(\d\d)$/) : null;
  const born = by ? Number(by[1] ? by[0] : (Number(by[2]) > 30 ? '19' : '20') + by[2]) : null;
  return { name, place, clubText, perf: perf.slice(0, 40), born };
}

function fromLoose(cells: string[], club: (s: string) => ClubRef | null): Got | null {
  const c = cells.filter(Boolean);
  let place: number | null = null;
  let i = 0;
  const p0 = c[0]?.match(/^(\d{1,3})\.?$/);
  if (p0) { place = Number(p0[1]); i = 1; }
  // nafn: fyrsti reitur sem líkist nafni (má byrja á „1. “)
  for (let j = i; j < Math.min(c.length, i + 3); j++) {
    let cand = c[j];
    let pl: number | null = null;
    const pm = cand.match(PLACE_PREFIX) ?? cand.match(/^(\d{1,3})\.(?=[A-ZÁÐÉÍÓÚÝÞÆÖ])/);
    if (pm) { pl = Number(pm[1]); cand = cand.slice(pm[0].length); }
    // „Nafn Félag“ í sama reit: reynum að kljúfa félagið af
    const cleaned = trimName(cleanName(cand.replace(/\s*kt:?\s*$/i, '')).name, club).name;
    if ((place !== null || pl !== null) && cand && club(cand.replace(/\s+\d+$/, ''))) {
      const perfs = c.slice(j + 1).filter((r) => PERF_RE.test(r));
      return { name: cand.trim(), place: place ?? pl, clubText: cand.trim(), perf: (perfs[perfs.length - 1] ?? '').slice(0, 40), born: null, team: true };
    }
    if (!cleaned || NUMERIC.test(cleaned)) continue;
    if (!splitNames(cleaned, false).length && !(place !== null || pl !== null) ) continue;
    if (!splitNames(cleaned, true).length) continue;
    const rest = c.slice(j + 1);
    const clubText = rest.find((r) => !NUMERIC.test(r) && r.length <= 40 && !/^(x|=|-|–)$/i.test(r) && !/^kt/i.test(r)) ?? '';
    const perfs = rest.filter((r) => PERF_RE.test(r) && !/^\d{6}-?\d{4}$/.test(r));
    let perf = perfs.length ? perfs[perfs.length - 1] : '';
    if (/^\d{1,2}\.?$/.test(perf) && pl === null && place === null) { place = Number(perf.replace('.', '')); perf = ''; }
    return { name: cand, place: place ?? pl, clubText, perf: perf.slice(0, 40), born: null };
  }
  return null;
}

// ---------- Vistun ----------
/** Les úrslit eins móts upp á nýtt og vistar línurnar. Skilar fjölda lína. */
export async function refreshEntries(db: D1Database, resultId: number): Promise<number> {
  const r = await db.prepare('SELECT id, sport, body FROM results WHERE id = ?').bind(resultId).first<{ id: number; sport: string; body: string }>();
  const del = db.prepare('DELETE FROM result_entries WHERE result_id = ?').bind(resultId);
  if (!r) { await del.run(); return 0; }
  const clubs = (await db.prepare('SELECT id, slug, name FROM clubs').all<ClubRef & { slug: string }>()).results;
  const entries = extractEntries(r.body, r.sport, clubs);
  // Nafnamyndir sem hafa verið sameinaðar öðrum keppanda (vefumsjón › Keppendur) fá lykil hans
  const merges = new Map((await db.prepare("SELECT name_key, merge_into FROM athlete_overrides WHERE merge_into IS NOT NULL AND merge_into <> ''").all<{ name_key: string; merge_into: string }>()).results.map((m) => [m.name_key, m.merge_into]));
  await db.batch([del, ...entryInserts(db, resultId, entries, merges)]);
  return entries.length;
}

export function entryInserts(db: D1Database, resultId: number, entries: ResultEntry[], merges: ReadonlyMap<string, string> = new globalThis.Map()) {
  const key = (name: string) => { const k = nameKey(name); return merges.get(k) ?? k; };
  const sql = 'INSERT INTO result_entries (result_id, sort, kind, heading, place, name, name_key, partner, club, club_id, opp_club_id, perf, born) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
  return entries.map((e, i) => db.prepare(sql).bind(resultId, i, e.kind, e.heading, e.place, e.name, e.kind === 'person' ? key(e.name) : '',
    e.partner, e.club, e.clubId, e.opponentId ?? null, e.perf, e.born));
}

/** Tengir nöfn keppenda í úrslitatöflu við keppandasíðu (aðeins í texta, ekki inni í merkjum) */
export function linkNames(html: string, names: string[], href: (name: string) => string): string {
  const uniq = [...new Set(names)].filter((n) => n.length >= 5).sort((a, b) => b.length - a.length);
  if (!uniq.length) return html;
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?<![${LO}${UP}])(${uniq.map(esc).join('|')})(?![${LO}${UP}])`, 'g');
  let inLink = false;
  return html.split(/(<[^>]+>)/).map((part) => {
    if (part.startsWith('<')) { if (/^<a[\s>]/i.test(part)) inLink = true; else if (/^<\/a>/i.test(part)) inLink = false; return part; }
    return inLink ? part : part.replace(re, (m) => `<a class="athlete-link" href="${href(m)}">${m}</a>`);
  }).join('');
}

// ---------- Texti með föstum dálkum (úr mótaforritum) → töflur ----------
const HEAD_WORDS = /^(place|lane|athlete|club\/school|team|bib|react\.?|result|wind|attempts|total|rank|stig|sæti|árangur|vindur|k\.?nr\.?|nafn|f\.?ár|félag|riðill|röð|keppnisnr\.?|aldur|ára|lið|lokatími|tími|skóli|p\.?b\.?|a\.?b\.?|braut)$/i;
const LABEL: Record<string, string> = {
  place: 'Sæti', rank: 'Sæti', lane: 'Braut', athlete: 'Keppandi', 'club/school': 'Félag', team: 'Félag', result: 'Árangur', total: 'Samtals',
  wind: 'Vindur', attempts: 'Tilraunir', 'react.': 'Viðbragð', bib: 'Nr.',
};

function isHeaderLine(l: string): boolean {
  const words = l.trim().split(/\s+/);
  const known = words.filter((w) => HEAD_WORDS.test(w)).length;
  return words.length >= 2 && known >= 2 && (known >= words.length * 0.5 || words.some((w) => /^(nafn|place|athlete|keppandi)$/i.test(w)));
}

/** Dálkar fundnir þar sem bil er í öllum línum á sama stað */
function columns(rows: string[]): [number, number][] {
  const max = Math.max(...rows.map((r) => r.length));
  const filled: boolean[] = new Array(max).fill(false);
  for (const r of rows) for (let i = 0; i < r.length; i++) if (r[i] !== ' ') filled[i] = true;
  const cols: [number, number][] = [];
  let s = -1;
  for (let i = 0; i <= max; i++) {
    if (i < max && filled[i]) { if (s < 0) s = i; } else if (s >= 0) { cols.push([s, i]); s = -1; }
  }
  return cols;
}

function tableFromBlock(header: string, data: string[]): string | null {
  if (!data.length) return null;
  let cols = columns(data);
  if (data.length < 3) {
    // Of fáar línur til að treysta sameiginlegum bilum: dálkar eftir tveimur eða fleiri bilum
    const spans: [number, number][] = [];
    const re = /\S+(?: \S+)*/g; let m: RegExpExecArray | null;
    while ((m = re.exec(data[0]))) spans.push([m.index, m.index + m[0].length]);
    cols = spans;
  }
  // Fyrirsagnarorð raðast á dálkana; dálkur án fyrirsagnar sameinast þeim á undan (t.d. nafn sem klofnaði)
  const hw: { s: number; e: number; t: string }[] = [];
  { const re = /\S+/g; let m: RegExpExecArray | null; while ((m = re.exec(header))) {
    const prev = hw[hw.length - 1];
    // „1. umf“, „næst best“: orð með einu bili á milli eru ein fyrirsögn nema bæði séu þekkt dálkaheiti
    if (prev && m.index - prev.e === 1 && !(HEAD_WORDS.test(prev.t.split(' ').pop()!) && HEAD_WORDS.test(m[0]))) { prev.e = m.index + m[0].length; prev.t += ' ' + m[0]; }
    else hw.push({ s: m.index, e: m.index + m[0].length, t: m[0] });
  } }
  const labels: string[][] = cols.map(() => []);
  for (const w of hw) {
    let best = -1, bestD = Infinity;
    cols.forEach(([s, e], i) => {
      const d = w.e <= s ? s - w.e : w.s >= e ? w.s - e + 1 : 0;
      if (d < bestD) { bestD = d; best = i; }
    });
    // Fyrirsögn yfir dálki sem er tómur í öllum línum (t.d. Bib, React.) fellur niður
    if (best >= 0 && (bestD <= 3 || !HEAD_WORDS.test(w.t))) labels[best].push(w.t);
  }
  const merged: { s: number; e: number; label: string[]; extra?: string }[] = [];
  cols.forEach(([s, e], i) => {
    if (!labels[i].length && merged.length) { merged[merged.length - 1].e = e; return; }
    merged.push({ s, e, label: labels[i] });
  });
  // Dálkur með fleiri en einu fyrirsagnarorði sem eru bæði þekkt orð (t.d. „K.nr. Nafn“): halda því sem lýsir nafni
  const cut = (line: string) => merged.map((c, i) => line.slice(c.s, i + 1 < merged.length ? merged[i + 1].s : undefined).trim());
  let body = data.map(cut).map((r) => r.map((c) => c.replace(/\s*#(NUM|VALUE|DIV\/0|REF|N\/A)!?/gi, '').trim()));
  // Dálkur með tveimur þekktum fyrirsögnum („Sæti Árangur“) er klofinn ef gögnin klofna eins
  for (let i = merged.length - 1; i >= 0; i--) {
    const known = merged[i].label.filter((w) => HEAD_WORDS.test(w));
    if (known.length < 2) continue;
    // Nafn og félag runnu saman (félag skrifað fast aftan við nafnið): dálkurinn er nafnadálkur, félagið er klofið frá síðar
    const nameLabel = known.find((w) => /^(nafn|athlete|keppandi|name)$/i.test(w));
    if (nameLabel) {
      const other = known.filter((w) => w !== nameLabel && !/^(club\/school|team|félag|lið|bib)$/i.test(w));
      merged[i] = { ...merged[i], label: [nameLabel], extra: other[other.length - 1] };
      continue;
    }
    const cells = body.map((r) => r[i]).filter(Boolean);
    const fits = (c: string) => { const t = c.split(/\s+/); return t.length === known.length && t.slice(0, -1).every((x) => /^\d{1,3}\.?$/.test(x)); };
    if (cells.length && cells.filter(fits).length >= cells.length * 0.8) {
      body = body.map((r) => { const parts = r[i] ? r[i].split(/\s+/) : []; const fill = parts.length === known.length ? parts : [...new Array(known.length - 1).fill(''), r[i]]; return [...r.slice(0, i), ...fill, ...r.slice(i + 1)]; });
      merged.splice(i, 1, ...known.map((w) => ({ s: merged[i].s, e: merged[i].e, label: [w] })));
    } else {
      // annars gildir sú fyrirsögn sem stendur næst gögnunum (hinar eru yfir tómum dálkum)
      const nm = known[known.length - 1];
      merged[i] = { ...merged[i], label: [nm] };
    }
  }
  let head = merged.map((c) => {
    const known = c.label.filter((w) => HEAD_WORDS.test(w));
    const t = (known.length > 1 && known.some((w) => /^nafn$/i.test(w)) ? 'Nafn' : c.label.join(' '));
    return LABEL[t.toLowerCase()] ?? t;
  });
  // Nafn keppanda: „Jón Jónsson (2012) ISL FH“ → nafn, fæðingarár og félag
  const ni = head.findIndex((h) => /^(keppandi|nafn)$/i.test(h));
  const ci = head.findIndex((h) => /^félag$/i.test(h));
  if (ni >= 0) {
    const years: string[] = [];
    // Félag sem stóð aftan við nafnið en enginn félagsdálkur er til: nýr dálkur.
    // Tölur aftan við nafnið (t.d. tilraunir sem runnu saman við nafnadálkinn) fara í sérdálk.
    const clubs: string[] = [], extras: string[] = [];
    const extraLabel = merged[ni]?.extra;
    body = body.map((r) => {
      const m = r[ni].match(/^(.*?)\s*\((?:(\d{4})\)|\d{0,3}…)\s*(?:ISL|ÍSL|IS…|I…)?\s*(.*)$/);
      if (!m) { years.push(''); clubs.push(''); extras.push(''); return r; }
      const out = [...r];
      out[ni] = m[1].replace(/…$/, '').trim();
      years.push(m[2] ?? '');
      let trail = m[3].replace(/^…\s*/, '').trim();
      let num = '';
      const dm = trail.match(/^(\D*?)\s*(\d.*)$/);
      if (extraLabel && trail) { num = trail; trail = ''; }
      else if (dm) { num = dm[2]; trail = dm[1].trim(); }
      extras.push(num);
      if (trail && ci >= 0 && !out[ci]) out[ci] = trail;
      clubs.push(ci < 0 ? trail : '');
      return out;
    });
    if (extras.some(Boolean)) {
      head = [...head.slice(0, ni + 1), LABEL[(extraLabel ?? 'result').toLowerCase()] ?? extraLabel ?? 'Árangur', ...head.slice(ni + 1)];
      body = body.map((r, i) => [...r.slice(0, ni + 1), extras[i], ...r.slice(ni + 1)]);
    }
    if (years.some(Boolean) && !head.some((h) => /^f\.?ár$/i.test(h))) {
      head = [...head.slice(0, ni + 1), 'F.ár', ...head.slice(ni + 1)];
      body = body.map((r, i) => [...r.slice(0, ni + 1), years[i], ...r.slice(ni + 1)]);
    }
    if (clubs.some(Boolean)) {
      const at = head.findIndex((h) => /^f\.?ár$/i.test(h)) >= 0 ? head.findIndex((h) => /^f\.?ár$/i.test(h)) + 1 : ni + 1;
      head = [...head.slice(0, at), 'Félag', ...head.slice(at)];
      body = body.map((r, i) => [...r.slice(0, at), clubs[i], ...r.slice(at)]);
    }
  }
  // Tómir dálkar hverfa
  const keep = head.map((_, i) => body.some((r) => r[i]));
  head = head.filter((_, i) => keep[i]);
  body = body.map((r) => r.filter((_, i) => keep[i]));
  if (head.length < 2) return null;
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return '<table>' + [head, ...body].map((r) => '<tr>' + r.map((c) => `<td>${esc(c)}</td>`).join('') + '</tr>').join('') + '</table>';
}

function headingLine(l: string): string {
  if (/^\s*(bls\s*:|blaðsíða)/i.test(l)) return '';
  const t = l.trim().replace(/\d\d\/\d\d\/\d{4},?\s*\d\d?:\d\d\s*[AP]M\s*·?\s*/g, '').replace(/Wind:\s*/g, 'Vindur ').replace(/\s{2,}/g, ' · ').trim().replace(/·\s*$/, '').trim();
  return t;
}

/** Breytir <pre>-blokkum með dálkafyrirsögnum í töflur. Blokkir án fyrirsagna haldast óbreyttar. */
export function preToTables(html: string): string {
  // Blaðsíðuskil í skjalinu skiptu stundum einni töflu í tvær <pre>-blokkir
  html = html.replace(/<\/pre>\s*<pre>/g, '\n');
  return html.replace(/<pre>([\s\S]*?)<\/pre>/g, (whole, inner: string) => {
    const lines = decode(inner.replace(/<[^>]+>/g, '')).replace(/\t/g, '    ').split('\n').map((l) => l.replace(/\s+$/, ''));
    if (!lines.some(isHeaderLine)) return whole;
    const out: string[] = [];
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let i = 0;
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim()) { i++; continue; }
      if (isHeaderLine(l)) {
        const data: string[] = [];
        let j = i + 1;
        while (j < lines.length && !lines[j].trim()) j++; // autt bil á milli fyrirsagnar og gagna
        while (j < lines.length && lines[j].trim() && !isHeaderLine(lines[j])) data.push(lines[j++]);
        // Tilraunalínur („1,35/-;1,40/o;…“) fylgja keppandanum á undan í sérdálki
        const series: string[] = [];
        const rowsOnly: string[] = [];
        for (const d of data) {
          if (/^\s*[\d,.]+\/[a-z-]*;/i.test(d) && rowsOnly.length) series[rowsOnly.length - 1] = d.trim().replace(/;$/, '').replace(/;/g, ' ');
          else rowsOnly.push(d);
        }
        let t = tableFromBlock(l, rowsOnly);
        if (t && series.length) {
          let k = 0;
          t = t.replace(/<tr>(.*?)<\/tr>/g, (m0, inner: string) => `<tr>${inner}<td>${k++ === 0 ? 'Tilraunir' : esc(series[k - 2] ?? '')}</td></tr>`);
        }
        if (t) out.push(t);
        else out.push('<pre>' + esc([l, ...data].join('\n')) + '</pre>');
        i = j;
        continue;
      }
      const h = headingLine(l);
      if (h) out.push(h.length < 140 ? `<p><strong>${esc(h)}</strong></p>` : `<p>${esc(h)}</p>`);
      i++;
    }
    return out.join('');
  });
}

/** Skiptir reit um keppanda (t.d. „Jón Jónsson og Anna Sigurðardóttir (2001)“) í texta og nöfn sem má tengja við keppendasíðu */
export function athleteParts(text: string): Array<string | { name: string; key: string }> {
  const out: Array<string | { name: string; key: string }> = [];
  for (const [i, seg] of text.split(/(\s*(?:,|\/|&|\s+og\s+)\s*)/).entries()) {
    if (i % 2) { out.push(seg); continue; }
    const m = seg.match(/^(.*?)(\s*\(.*)?$/)!;
    const name = m[1].trim();
    if (/^[A-ZÁÐÉÍÓÚÝÞÆÖØ]\p{Ll}[\p{L}'’.-]*(?:\s+[A-ZÁÐÉÍÓÚÝÞÆÖØ][\p{Ll}.][\p{L}'’.-]*)+$/u.test(name) && !/^(sveit|boðsveit|lið|a-sveit|b-sveit)\b/i.test(name)) {
      if (m[1].length > name.length && m[1].startsWith(' ')) out.push(' ');
      out.push({ name, key: nameKey(name) }, m[2] ?? '');
    } else out.push(seg);
  }
  return out.filter((p) => p !== '');
}
