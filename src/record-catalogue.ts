import { RECORDS_PATH, type RecordSheet } from './record-books';

export type CatalogueBook = { id: string; category: string; year?: number | null; sheets: RecordSheet[] };
export type RecordResult = {
  key: string;
  event: string;
  result: string;
  athlete: string;
  date: string;
  dateKey: number;
  place: string;
  categories: string[];
  groups: string[];
  book: string;
  sheet: number;
  teammates?: string;
  /** Auðkenni mets sem skráð var í vefumsjón (record_entries) */
  entry?: number;
  /** Slóð á heimild sem er ekki metaskrá (t.d. síðan Saga héraðsmeta) */
  source?: string;
  /** Lína úr metasögunni: telst aðeins gildandi met ef metaskrárnar hafa ekkert met í greininni */
  historic?: boolean;
};

export const CATALOGUE_PAGE_SIZE = 50;
// Met skráð beint í vefumsjón eiga enga metaskrá að baki (book er tómt)
export const catalogueSource = ({ book, sheet, source }: RecordResult) => source || (book ? `${RECORDS_PATH}/skra/${encodeURIComponent(book)}?blad=${sheet}` : '');
export const formatRecordCount = (count: number) => String(count).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

const ICELANDIC = new Intl.Collator('is', { numeric: true, sensitivity: 'base' });
const clean = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ');
const lower = (value: string) => clean(value).toLocaleLowerCase('is');

export function catalogueSearch(value: string) {
  return lower(value).normalize('NFD').replace(/\p{M}/gu, '');
}

export function eventLabel(value: string) {
  return clean(value).replace(/\b(\d{1,2})\.(\d{3})\s*(?=[mk]m?\b)/gi, '$1$2 ')
    .replace(/\b(\d+)\s*[×x]\s*(\d+)/gi, '$1×$2').replace(/(\d)\s*(km|m)\b/gi, '$1 $2')
    .replace(/(\d)\s*(kg|gr)\b/gi, '$1 $2').replace(/\s*\*+$/, '');
}

export function eventKey(event: string) {
  return lower(event).replace(/\b(\d+)(?:\.(\d+))?(?=\s*kg\b)/g, (_, a, b) => a + (b ? ',' + b : ''))
    .replace(/\bgrindahl\.(?=\s|$)/g, 'grindahlaup')
    .replace(/\b(\d+×\d+ m) (?:hlaup|boðhlaup)\b/g, '$1 boðhlaup')
    .replace(/[\s.]/g, '');
}

function resultKey(value: string) {
  const compact = lower(value).replace(/[\s*]+/g, '').replace(/;/g, ':').replace(/\.$/, '').replace(/(\d)(?:mín|min|klst|stig)$/, '$1');
  const parts = compact.split(':');
  if (parts.length > 1 && parts.length <= 3 && parts.every((part, i) => i === parts.length - 1 ? /^\d+(?:[.,]\d+)?$/.test(part) : /^\d+$/.test(part))) {
    const seconds = parts.reduce((n, part) => n * 60 + Number(part.replace(',', '.')), 0);
    return String(Math.round(seconds * 10000) / 10000);
  }
  const number = /^([+-]?\d+(?:[.,]\d+)?)(s|sek\.?|m)?$/.exec(compact);
  return number ? String(Number(number[1].replace(',', '.'))) : compact;
}

export function dateInfo(value: string) {
  const day = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})\.?$/.exec(value);
  const iso = /^(\d{4})-(\d\d)-(\d\d)$/.exec(value);
  const latestYear = new Date().getUTCFullYear() + 1;
  const yearOnly = /^(?:18|19|20)\d\d$/.test(value) && Number(value) <= latestYear;
  if (!day && !iso) return { date: value, dateKey: yearOnly ? Number(value) * 10000 : 0 };
  const year = iso ? Number(iso[1]) : Number(day![3]) + (day![3].length === 2 ? (Number(day![3]) > 40 ? 1900 : 2000) : 0);
  const month = Number(iso ? iso[2] : day![2]);
  const rawDay = Number(iso ? iso[3] : day![1]);
  const check = new Date(Date.UTC(year, month - 1, rawDay));
  if (year < 1850 || year > latestYear || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== rawDay) return { date: value, dateKey: 0 };
  const pad = (n: number) => String(n).padStart(2, '0');
  return { date: `${pad(rawDay)}.${pad(month)}.${year}`, dateKey: year * 10000 + month * 100 + rawDay };
}

/** Auðkenni mets: sama met úr mörgum skrám (eða úr metasögunni) sameinast í eina línu */
export function recordKey(setting: string, event: string, result: string, athlete: string, recorded: { date: string; dateKey: number }, place: string) {
  const date = recorded.dateKey || lower(recorded.date);
  return JSON.stringify([setting, eventKey(event), resultKey(result), lower(athlete).replace(/[.*]/g, ''), date, date ? '' : lower(place)]);
}

/** Aldursflokkur á einu formi: „Karlar 40-44“ og „Karlar 40–44 ára“ verða bæði „Karlar 40–44 ára“.
 *  Notað á eldri metaskrár, ný met í vefumsjón og samanburð við gild met. */
export function groupLabel(value: string) {
  const g = clean(value).replace(/\s*·\s*\d+ met\s*$/i, '').replace(/^\d+ met$/i, '').replace(/\b(\d+)\s*[-–]\s*(\d+)/g, '$1–$2').replace(/(\d)ára\b/g, '$1 ára')
    .replace(/^(Karlaflokkur|Kvennaflokkur)$/i, (v) => /^karl/i.test(v) ? 'Karlar' : 'Konur');
  return /^(Karlar|Konur|Piltar|Stúlkur|Drengir|Telpur|Bæði kyn)\s+\d+(–\d+)?$/i.test(g) ? g + ' ára' : g;
}

const PLACEHOLDER = /^(?:enginn|engin|ekkert|vantar|óþekkt)\b/i;

function extractBook(book: CatalogueBook) {
  const rows: RecordResult[] = [];
  for (const [sheetIndex, sheet] of book.sheets.entries()) {
    const swimming = book.id === 'garpasund-2019' || /\blaug\b/i.test(sheet.name);
    const course = book.id === 'blaskogaskokk';
    const indoor = /innanh/i.test(book.category + ' ' + sheet.name + ' ' + sheet.notes.flat().slice(0, 2).join(' '));
    const pool = swimming ? /\b(25|50)\s*m/i.exec(sheet.name)?.[1] ?? '' : '';
    const setting = swimming ? `sund-${pool}` : course ? 'blaskogaskokk' : `${book.category === 'Fatlaðir' ? 'flokkun-' : ''}${indoor ? 'innanhuss' : 'utanhuss'}`;
    for (const table of sheet.sections) {
      const heads = table.headers.map((x) => lower(x).replace(/\./g, ''));
      const find = (...keys: string[]) => heads.findIndex((header) => keys.includes(header));
      const athleteCol = find('nafn', 'nöfn', 'nafn keppanda', 'keppandi', 'lið');
      const resultCol = find('árangur', 'tími', 'met', 'vegalengd', 'stig');
      if (resultCol < 0) continue;
      const eventCol = find('grein', 'keppnisgrein');
      const placeCol = find('staður', 'staðsetning', 'leið');
      const dateCol = find('met sett', 'dagsetning', 'dags', 'dagur');
      const groupCol = find('aldur', 'flokkur', 'aldursflokkur');
      let previousEvent = '';
      let previous: RecordResult | undefined;
      const get = (row: string[], col: number) => clean(row[col] ?? '');
      for (const row of table.rows) {
        const event = eventLabel(swimming || course ? table.title : get(row, eventCol < 0 ? 0 : eventCol));
        if (event && !event.startsWith('(')) previousEvent = event;
        const result = get(row, resultCol);
        const athleteText = get(row, athleteCol);
        const athlete = PLACEHOLDER.test(athleteText) ? '' : athleteText;
        if (!result || !/\d/.test(result)) {
          if (!event && previous && athlete && /(?:,|\/|\bog\b)/i.test(athlete) && /(?:boðhlaup|\d+×\d+)/i.test(previous.event) && /\p{L}{2}/u.test(athlete)) previous.teammates ??= athlete;
          if (event) previous = undefined;
          continue;
        }
        const discipline = event || previousEvent;
        if (!discipline || discipline.startsWith('(')) continue;
        const displayedEvent = swimming && pool ? `${discipline} · ${pool} m laug` : course ? `Bláskógaskokk · ${discipline}` : discipline;
        const place = get(row, placeCol);
        const recordedDate = dateInfo(get(row, dateCol));
        const group = groupLabel(swimming ? `${/konur/i.test(sheet.name) ? 'Konur' : 'Karlar'} ${get(row, groupCol)}`.trim() : course ? '' : table.title);
        const extraGroup = groupLabel(swimming ? '' : get(row, groupCol));
        let fallbackGroup = '';
        if (!group && /\d/.test(sheet.name) && /ára|^\d+\s*-\s*\d+$/.test(sheet.name)) fallbackGroup = groupLabel(sheet.name);
        const groups = [...new Set([group || fallbackGroup, extraGroup].filter(Boolean))];
        const key = recordKey(setting, discipline, result, athlete, recordedDate, place);
        previous = { key, event: displayedEvent, result, athlete, place, ...recordedDate, categories: [book.category], groups, book: book.id, sheet: sheetIndex };
        rows.push(previous);
      }
    }
  }
  return rows;
}

export function mergeCatalogue(rows: RecordResult[]): RecordResult[] {
  const byKey = new Map<string, RecordResult>();
  for (const row of rows) {
    const previous = byKey.get(row.key);
    if (!previous) {
      byKey.set(row.key, { ...row, categories: [...row.categories], groups: [...row.groups] });
      continue;
    }
    for (const category of row.categories) if (!previous.categories.includes(category)) previous.categories.push(category);
    for (const group of row.groups) if (!previous.groups.includes(group)) previous.groups.push(group);
    previous.place ||= row.place;
    previous.teammates ||= row.teammates;
  }
  return [...byKey.values()].sort((a, b) => compareRecords(a, b, 'date', 'desc'));
}

export function buildCatalogue(books: CatalogueBook[]) {
  const rows = [...books].sort((a, b) => (b.year ?? 0) - (a.year ?? 0)).flatMap(extractBook);
  return { input: rows.length, rows: mergeCatalogue(rows) };
}

export type RecordSort = 'event' | 'result' | 'athlete' | 'category' | 'date' | 'place';
export type RecordOrder = 'asc' | 'desc';

export function compareRecords(a: RecordResult, b: RecordResult, field: RecordSort, order: RecordOrder) {
  const direction = order === 'asc' ? 1 : -1;
  let delta = 0;
  if (field === 'date') {
    if (!a.dateKey || !b.dateKey) return (a.dateKey ? -1 : b.dateKey ? 1 : 0) || ICELANDIC.compare(a.event, b.event);
    delta = a.dateKey - b.dateKey;
  } else {
    const x = field === 'category' ? a.categories.join(' · ') : a[field];
    const y = field === 'category' ? b.categories.join(' · ') : b[field];
    if (!x || !y) return (x ? -1 : y ? 1 : 0) || ICELANDIC.compare(a.event, b.event);
    if (field === 'result') {
      const nx = Number(resultKey(x)), ny = Number(resultKey(y));
      delta = Number.isFinite(nx) && Number.isFinite(ny) ? nx - ny : ICELANDIC.compare(x, y);
    } else delta = ICELANDIC.compare(x, y);
  }
  return delta * direction || ICELANDIC.compare(a.event, b.event) || ICELANDIC.compare(a.athlete, b.athlete);
}

/**
 * Samræmt snið á árangri: tímar „m:ss,hh“ (og „h:mm:ss“ í lengstu hlaupum), stökk og köst „x,xx“.
 * Í metaskránum er oft semíkomma eða punktur í stað tvípunkts („2;08,21“, „2.08,21“), komma í stað tvípunkts
 * í götuhlaupum („38,20“) og semíkomma í stað kommu í stökkum („4;50“). Stig í þrautum („5.432“) haldast óbreytt.
 */
export function formatResult(event: string, result: string): string {
  const r = result.trim();
  if (!r || /þraut|stig/i.test(event) || /[a-zþæöáéíóúýð]{2,}/i.test(r.replace(/m$/i, ''))) return r;
  if (/stökk|kast|varp/i.test(event)) {
    // Stökk og köst: metrar með kommu
    const m = /^(\d{1,2})\s*[;:.,]\s*(\d{1,2})\s*m?$/i.exec(r);
    return m ? `${m[1]},${m[2]}` : r;
  }
  // Grein sem þekkist ekki: semíkomma milli talna í tíma („3;28,28“) verður tvípunktur
  if (!/hlaup|grind|ganga|göngu|sund|skrið|bringu|bak|flug|fjór|skokk|maraþon|laugaveg|míl|hindrun|km/i.test(event)) {
    return /^\d{1,2};\d{2}(,\d{1,2})?$/.test(r) ? r.replace(';', ':') : r;
  }
  // Langhlaup þar sem fremsta talan er klukkustundir: „1;25,14“ = 1:25:14
  const hours = /maraþon|laugaveg|100 km|10 míl/i.test(event);
  let t = r.replace(/\s+/g, '').replace(/[;:][,.]/, ':');
  const hms = /^(\d{1,2})[;:.](\d{2})[,.:;](\d{2})$/.exec(t);
  if (hours && hms && Number(hms[1]) < (/100 km/i.test(event) ? 24 : 10)) return `${Number(hms[1])}:${hms[2]}:${hms[3]}`;
  // Götuhlaup og skokk skráð „38,20“: mínútur og sekúndur
  const ms = /^(\d{1,2}),(\d{2})$/.exec(t);
  if (ms && /götu|km|skokk|míl|maraþon|laugaveg/i.test(event) && !/[;:]/.test(t)) return `${ms[1]}:${ms[2]}`;
  // Mínútur;sekúndur,hundraðshlutar: fyrsta skiltákn verður tvípunktur, það næsta komma
  const m = /^(\d{1,3})[;:.](\d{2})(?:[,.;](\d{1,2}))?$/.exec(t);
  if (m && (/[;.]/.test(t.slice(0, m[1].length + 1)) || m[3] !== undefined)) return `${m[1]}:${m[2]}${m[3] !== undefined ? ',' + m[3] : ''}`;
  t = t.replace(/;/g, ':');
  return t;
}

/** Lægri tala er betri í hlaupum, göngu, sundi og boðhlaupum; annars (stökk, köst, stig) er hærri betri */
export function lowerIsBetter(event: string, result = '') {
  if (/þraut|þr\.|stig/i.test(event)) return false;
  return /boðhl|hlaup|grind|ganga|göngu|sund|skrið|bringu|bak|flug|fjór|skokk|maraþon|laugaveg|míl|hindrun/i.test(event) || /\d[:;]\d/.test(result);
}

/**
 * Gildandi met: í hverri grein, flokki og aldursflokki er nýjasta metið (eftir dagsetningu) það sem gildir.
 * Ef fleiri met eru sett sama dag (t.d. tvö köst á sama móti) gildir það besta. Ef engin dagsetning er til í hópnum gilda öll metin þar.
 * Metaskrárnar ráða: lína úr metasögunni gildir aðeins þar sem engin metaskrá hefur met í greininni.
 */
export function currentRecords<T extends Pick<RecordResult, 'event' | 'result' | 'categories' | 'groups' | 'dateKey' | 'historic'>>(rows: T[]): Set<T> {
  const combos = (row: T) => row.categories.flatMap((cat) => (row.groups.length ? row.groups : ['']).map((g) => `${lower(row.event)}|${cat}|${lower(g)}`));
  const fromBooks = new Set<string>();
  for (const row of rows) if (!row.historic) for (const k of combos(row)) fromBooks.add(k);
  const counts = (row: T, k: string) => !row.historic || !fromBooks.has(k);
  const latest = new Map<string, number>();
  for (const row of rows) for (const k of combos(row)) if (counts(row, k)) latest.set(k, Math.max(latest.get(k) ?? 0, row.dateKey || 0));
  // Besti árangur meðal meta á nýjustu dagsetningunni (aðeins þar sem dagsetning er þekkt)
  const value = (row: T) => { const n = Number(resultKey(row.result)); return Number.isFinite(n) ? n : NaN; };
  const best = new Map<string, number>();
  for (const row of rows) for (const k of combos(row)) {
    if (!counts(row, k) || !row.dateKey || row.dateKey !== latest.get(k)) continue;
    const v = value(row); if (Number.isNaN(v)) continue;
    const low = lowerIsBetter(row.event, row.result);
    const prev = best.get(k);
    if (prev === undefined || (low ? v < prev : v > prev)) best.set(k, v);
  }
  return new Set(rows.filter((row) => combos(row).some((k) => {
    if (!counts(row, k) || (row.dateKey || 0) !== latest.get(k)) return false;
    const b = best.get(k);
    return b === undefined || Number.isNaN(value(row)) || value(row) === b;
  })));
}

/**
 * Eitt heiti á hverja grein í HSK metum. Metaskrárnar rita sömu grein á marga vegu
 * („5 km götuhl.“ / „5 km götuhlaup“, „(76,2cm)“ / „(hæð 76,2 cm)“, „rétt þyngd“ með eða án kommu …).
 * Hér er aðeins samræmdur ritháttur og styttingar; greinar sem eru í raun ólíkar (t.d. „rétt þyngd“,
 * „beggja handa“, „sitjandi“, eldra spjót) haldast aðskildar. Óljós tilvik eru í Yfirferð gagna.
 */
export function canonicalEvent(value: string): string {
  let e = clean(value);
  const whole: Record<string, string> = {
    '100 m': '100 m hlaup', '200 m': '200 m hlaup', '400 m': '400 m hlaup', '60 m': '60 m hlaup', '800 m': '800 m hlaup',
    '1 míla': 'Míluhlaup', 'Tveggja mílna hlaup': '2 mílna hlaup', 'Tugþraut, karla': 'Tugþraut (karlaáhöld)',
    'Beggja handa kastþraut (kúla, kr. sp)': 'Beggja handa kastþraut',
  };
  if (whole[e]) return whole[e];
  e = e
    // Styttingar
    .replace(/\bgötuhl\.(?=\s|$)/g, 'götuhlaup')
    .replace(/\bhindrunarhl?\.(?=\s|$)/g, 'hindrunarhlaup')
    .replace(/\b(?:grindahl\.?|gr\.hl\.)(?=\s|\(|$)/g, 'grindahlaup')
    .replace(/^Spjókast\b/, 'Spjótkast')
    .replace(/^Fimmtarþr\.?(?=\s)/, 'Fimmtarþraut')
    .replace(/^(\d+) m\. /, '$1 m ')
    .replace(/^(Kúluvarp|Kringlukast|Spjótkast|Sleggjukast|Lóðkast)\.\s*/, '$1 ')
    // Boðhlaup beggja kynja = blönduð sveit
    .replace(/^(\d+×\d+) boðhl\., bæði kyn$/, '$1 m boðhlaup, blönduð sveit')
    // Þyngdir: „4 kg“ / „4k“ → „(4 kg)“, „( 1 kg)“ → „(1 kg)“, „600 gr.“ → „600 gr“, „(7,26)“ → „(7,26 kg)“
    .replace(/^(Kúluvarp) (\d+(?:,\d+)?)\s*kg?\b/, '$1 ($2 kg)')
    .replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')
    .replace(/(\d) gr\.(?=[),\s]|$)/g, '$1 gr')
    .replace(/^(Lóðkast|Sleggjukast|Kúluvarp) \((\d+(?:,\d+)?)\)/, '$1 ($2 kg)')
    // „rétt þyngd“ á einu formi: „(3 kg)rétt þyngd“, „(3 kg) (rétt þyngd)“, „rétt þ.“, „rétt þyng frá 1.1.2012“ → „(3 kg), rétt þyngd“
    .replace(/\)\s*,?\s*\(?rétt þ(?:yngd?)?\.?\)?(?:\s*(?:frá\s*)?1\.1\.2012)?$/, '), rétt þyngd')
    // Grindahæð: „(hæð 76,2cm)“, „(76,2cm)“, „(106,7)“, „(hæð 1,00 m)“, „(hæð 99,1 m)“ → „(76,2 cm)“ o.s.frv.
    .replace(/(grindahlaup|hindrunarhlaup) ?\((?:hæð )?(\d+(?:,\d+)?)\s*(cm|m)?\)/, (_, g, n, unit) => {
      const cm = unit === 'm' && Number(n.replace(',', '.')) < 2 ? String(Math.round(Number(n.replace(',', '.')) * 100)) : n;
      return `${g} (${cm} cm)`;
    })
    // Kastþraut: sömu fimm köst skráð á ýmsa vegu; þyngdir á einu formi
    .replace(/^Kastþraut,? ?\(?(?:Sl|sl)[\s.,]*(?:kr|Kú|kú|Kr)[^)]*\)?$/, 'Kastþraut')
    .replace(/^Kastþraut,? (?:kv\.?\s*(?:þyngdir|áhöld)|kvennaáhöld|kvennaþyngdir)\s*(?:\([^)]*\))?$/, 'Kastþraut, kvennaþyngdir')
    .replace(/^Kastþraut,? (?:ka\.?\s*áhöld|karlaáh\.?|karlaþyngdir)\s*(?:\([^)]*\))?$/, 'Kastþraut, karlaþyngdir')
    .replace(/^Kastþraut, öldunaþyngdir$/, 'Kastþraut, öldungaþyngdir')
    // Þrautir: áhöld í sviga
    .replace(/^(Sexþraut|Sjöþraut|Fimmtarþraut|Tugþraut), (meyjaáhöld|sveinaáhöld)$/, '$1 ($2)')
    .replace(/^Sjöþraut, (\d+) kg kúla$/, 'Sjöþraut ($1 kg kúla)')
    .replace(/^Fimmtarþraut \((?:4 kg kúla og 84 ?cm ?grind|84 ?cm ?gr og 4 kg kúla)\)$/, 'Fimmtarþraut (4 kg kúla, 84 cm grind)')
    .replace(/^Fimmtarþraut, \(3 kg kúla og 76,2 ?grind\)$/, 'Fimmtarþraut (3 kg kúla, 76,2 cm grind)')
    .replace(/^Fimmtarþraut \(76 cm grind\)$/, 'Fimmtarþraut (76,2 cm grind)')
    .replace(/(\(\d+(?:,\d+)?) gr\), beggja handa$/, '$1 gr), beggja handa');
  return e;
}

/** Samræmir greinaheiti og sameinar línur sem urðu eins við það (sama met skráð undir tveimur heitum). */
// Sundmet (greinar merktar „· 25 m laug“ eða „· 50 m laug“) eru í eigin flokki, aðskilin frá öðrum metum
export const SWIM_CATEGORY = 'Sund';
export const isSwimEvent = (event: string) => /·\s*(25|50) m laug$/u.test(event);
// Föst röð flokka í fellilista metaskrárinnar
export const CATEGORY_ORDER = ['Utanhúss', 'Innanhúss', 'Öldungar utanhúss', 'Öldungar innanhúss', 'Fatlaðir', SWIM_CATEGORY, 'Önnur met'];

export function canonicalCatalogue(rows: RecordResult[]): RecordResult[] {
  let changed = false;
  const out = rows.map((r) => {
    const event = canonicalEvent(r.event);
    if (isSwimEvent(event) && !(r.categories.length === 1 && r.categories[0] === SWIM_CATEGORY)) {
      r = { ...r, categories: [SWIM_CATEGORY] };
      changed = true;
    }
    if (event === r.event) return r;
    changed = true;
    let key = r.key;
    try { const k = JSON.parse(r.key); if (Array.isArray(k) && k.length === 6) { k[1] = eventKey(event); key = JSON.stringify(k); } } catch { /* óbreytt */ }
    return { ...r, event, key };
  });
  return changed ? mergeCatalogue(out) : out;
}

/** Aldursflokkar í fellilista við skráningu meta, í föstum flokkum. Gildi utan listans fara undir „Annað …“. */
export const AGE_GROUPS: { group: string; items: string[] }[] = (() => {
  const yngri = ['11', '12', '13', '14', '15', '16–17', '18–19', '20–22'];
  const oldungar = Array.from({ length: 13 }, (_, i) => `${30 + i * 5}–${34 + i * 5}`);
  return [
    { group: 'Fullorðnir', items: ['Karlar', 'Konur', 'Bæði kyn'] },
    { group: 'Piltar', items: yngri.map((a) => `Piltar ${a} ára`) },
    { group: 'Stúlkur', items: yngri.map((a) => `Stúlkur ${a} ára`) },
    { group: 'Bæði kyn, ungmenni', items: ['16–17', '18–19', '20–22'].map((a) => `Bæði kyn ${a} ára`) },
    { group: 'Öldungar, karlar', items: ['Karlar 25–29 ára', ...oldungar.map((a) => `Karlar ${a} ára`)] },
    { group: 'Öldungar, konur', items: oldungar.map((a) => `Konur ${a} ára`) },
    { group: 'Fötlunarflokkar', items: ['F20', 'F34', 'F36'] },
  ];
})();

/** Flokkur greinar í fellilista við skráningu meta */
export function eventGroup(event: string): string {
  const e = event.toLowerCase();
  if (isSwimEvent(event)) return 'Sund';
  if (/boðhlaup/.test(e)) return 'Boðhlaup';
  if (/grindahlaup|hindrunarhlaup/.test(e)) return 'Grinda- og hindrunarhlaup';
  if (/götuhlaup|maraþon|laugaveg|skokk/.test(e)) return 'Götu- og víðavangshlaup';
  if (/hlaup$/.test(e)) return 'Hlaup á braut';
  if (/stökk/.test(e)) return 'Stökk';
  if (/þraut/.test(e)) return 'Þrautir';
  if (/kast|varp/.test(e)) return 'Köst';
  return 'Aðrar greinar';
}
export const EVENT_GROUP_ORDER = ['Hlaup á braut', 'Grinda- og hindrunarhlaup', 'Boðhlaup', 'Götu- og víðavangshlaup', 'Stökk', 'Köst', 'Þrautir', 'Sund', 'Aðrar greinar'];
