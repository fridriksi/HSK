// Mótakerfi HSK: hrein rökfræði án gagnagrunns (röðun, stigakeppni, CSV). Sniðið fylgir úrslitum úr Roster Athletics,
// sem HSK notar, svo útflutningur og stigatöflur verði eins og PDF-skjölin sem mótin hafa skilað.

export type EventKind = 'hlaup' | 'stokk' | 'kast' | 'har' | 'bod';
export type Gender = 'kk' | 'kvk' | 'blandad';
export type EntryStatus = '' | 'DNS' | 'DNF' | 'NM' | 'DQ';

export type MeetEvent = {
  id: number; meet_id: number; code: string; name: string; name_en: string; kind: EventKind; spec: string;
  gender: Gender; category: string; round: string; qualify: string; day: string; time: string;
  attempts: number; wind: number; scoring: number; heights: string; heat_info: string; sort: number; status: string;
};
export type MeetAthlete = {
  id: number; meet_id: number; name: string; birth_year: number | null; country: string; club_id: number | null;
  club_name: string; team: string; bib: string; gender: Gender; guest: number; person_id?: number | null;
};
export type MeetEntry = {
  id: number; event_id: number; athlete_id: number | null; relay_name: string; heat: number; lane: number | null; ord: number;
  result: string; status: EntryStatus; wind: string; reaction: string; flag: string; attempts: string; heights: string;
  /** Sæti sett handvirkt (t.d. eftir umstökk eða úr innlesnum úrslitum); gengur framar útreiknaðri röð */
  place_override?: number | null;
};
export type Attempt = { r: string; w?: string };
export type HeatInfo = Record<string, { wind?: string; time?: string }>;

export const KIND_LABEL: Record<EventKind, string> = { hlaup: 'Hlaup', stokk: 'Lengdarstökk', kast: 'Kast', har: 'Hástökk / stöng', bod: 'Boðhlaup' };
export const GENDER_LABEL: Record<Gender, string> = { kk: 'Karlar', kvk: 'Konur', blandad: 'Blandað' };
export const STATUS_LABEL: Record<Exclude<EntryStatus, ''>, string> = { DNS: 'Mætti ekki (DNS)', DNF: 'Lauk ekki (DNF)', NM: 'Ekkert gilt (NM)', DQ: 'Dæmdur úr leik (DQ)' };

/** Greinaskrá: íslenskt heiti, enskt heiti eins og í Roster, tegund, og hvort vindur er mældur utanhúss */
export const CATALOGUE: { name: string; en: string; kind: EventKind; wind?: boolean; spec?: Partial<Record<Gender, string>> }[] = [
  { name: '60m', en: '60m', kind: 'hlaup', wind: true },
  { name: '80m', en: '80m', kind: 'hlaup', wind: true },
  { name: '100m', en: '100m', kind: 'hlaup', wind: true },
  { name: '150m', en: '150m', kind: 'hlaup', wind: true },
  { name: '200m', en: '200m', kind: 'hlaup', wind: true },
  { name: '300m', en: '300m', kind: 'hlaup' },
  { name: '400m', en: '400m', kind: 'hlaup' },
  { name: '600m', en: '600m', kind: 'hlaup' },
  { name: '800m', en: '800m', kind: 'hlaup' },
  { name: '1500m', en: '1500m', kind: 'hlaup' },
  { name: '3000m', en: '3000m', kind: 'hlaup' },
  { name: '5000m', en: '5000m', kind: 'hlaup' },
  { name: '60m grind', en: '60m Hurdles', kind: 'hlaup', spec: { kk: '106.7cm / 9.14m', kvk: '83.8cm / 8.5m' } },
  { name: '80m grind', en: '80m Hurdles', kind: 'hlaup', wind: true },
  { name: '100m grind', en: '100m Hurdles', kind: 'hlaup', wind: true, spec: { kvk: '83.8cm / 8.5m' } },
  { name: '110m grind', en: '110m Hurdles', kind: 'hlaup', wind: true, spec: { kk: '106.7cm / 9.14m' } },
  { name: '400m grind', en: '400m Hurdles', kind: 'hlaup', spec: { kk: '91.4cm', kvk: '76.2cm' } },
  { name: 'Hástökk', en: 'High Jump', kind: 'har' },
  { name: 'Stangarstökk', en: 'Pole Vault', kind: 'har' },
  { name: 'Langstökk', en: 'Long Jump', kind: 'stokk', wind: true },
  { name: 'Svæðislangstökk', en: 'Long Jump (Zone)', kind: 'stokk' },
  { name: 'Þrístökk', en: 'Triple Jump', kind: 'stokk', wind: true },
  { name: 'Langstökk án atrennu', en: 'Standing Long Jump', kind: 'stokk' },
  { name: 'Þrístökk án atrennu', en: 'Standing Triple Jump', kind: 'stokk' },
  { name: 'Hástökk án atrennu', en: 'Standing High Jump', kind: 'har' },
  { name: 'Kúluvarp', en: 'Shot Put', kind: 'kast', spec: { kk: '7.26kg', kvk: '4kg' } },
  { name: 'Kringlukast', en: 'Discus Throw', kind: 'kast', spec: { kk: '2kg', kvk: '1kg' } },
  { name: 'Sleggjukast', en: 'Hammer Throw', kind: 'kast', spec: { kk: '7.26kg', kvk: '4kg' } },
  { name: 'Spjótkast', en: 'Javelin Throw', kind: 'kast', spec: { kk: '800g', kvk: '600g' } },
  { name: 'Skutlukast', en: 'Turbo Javelin', kind: 'kast' },
  { name: 'Lóðkast', en: 'Weight Throw', kind: 'kast' },
  { name: '4x100m boðhlaup', en: '4x100m', kind: 'bod' },
  { name: '4x200m boðhlaup', en: '4x200m', kind: 'bod' },
  { name: '4x400m boðhlaup', en: '4x400m', kind: 'bod' },
];

// ---------- Árangur ----------

/** Les árangur: tími í sekúndum (hlaup) eða metrar. „1:04.50“, „12,86“ og „6.64“ ganga. Ógilt → null */
export function parseMark(kind: EventKind, text: string): number | null {
  const t = (text || '').trim().replace(/,/g, '.').replace(/\s*(PB|SB|Q|q)$/i, '');
  if (!t) return null;
  if (kind === 'hlaup' || kind === 'bod') {
    const m = t.match(/^(?:(\d+):)?(?:(\d{1,2}):)?(\d{1,2}(?:\.\d{1,3})?)$/);
    if (!m) return null;
    const parts = [m[1], m[2], m[3]].filter((x) => x !== undefined).map(Number);
    let s = 0;
    for (const p of parts) s = s * 60 + p;
    return s > 0 ? Math.round(s * 1000) / 1000 : null;
  }
  const m = t.match(/^\d{1,3}(?:\.\d{1,2})?$/);
  return m ? Number(t) : null;
}

/** Sýnir árangur eins og Roster: hlaup með tveimur aukastöfum (m:ss.hh), metrar með tveimur aukastöfum */
export function formatMark(kind: EventKind, v: number | null): string {
  if (v == null) return '';
  if (kind === 'hlaup' || kind === 'bod') {
    const h = Math.floor(v / 3600), m = Math.floor((v % 3600) / 60), s = v - h * 3600 - m * 60;
    const ss = s.toFixed(2);
    if (h) return `${h}:${String(m).padStart(2, '0')}:${ss.padStart(5, '0')}`;
    if (m) return `${m}:${ss.padStart(5, '0')}`;
    return ss;
  }
  return v.toFixed(2);
}

/** Vindur eins og Roster: „+1.3“, „-0.4“, „+0.0“ */
export function formatWind(w: string): string {
  const t = (w || '').trim().replace(',', '.');
  if (!t) return '';
  if (/^nwi$/i.test(t)) return 'NWI';
  const n = Number(t);
  if (!Number.isFinite(n)) return t;
  return (n < 0 ? '-' : '+') + Math.abs(n).toFixed(1);
}

export function parseJson<T>(s: string | null | undefined, fallback: T): T {
  try { const v = JSON.parse(s || ''); return v ?? fallback; } catch { return fallback; }
}

/** Tilraunir í lengdarstökki eða kasti: gildar tilraunir í lækkandi röð (til að gera upp jafntefli) */
export function attemptSeries(e: Pick<MeetEntry, 'attempts'>): number[] {
  return parseJson<Attempt[]>(e.attempts, [])
    .map((a) => parseMark('kast', a?.r ?? ''))
    .filter((x): x is number => x != null)
    .sort((a, b) => b - a);
}

/** Hæðaröð í hástökki og stöng: { "1.80": "o", "1.85": "xo", "1.90": "xxx" } */
export function heightStats(bars: string[], e: Pick<MeetEntry, 'heights'>) {
  const h = parseJson<Record<string, string>>(e.heights, {});
  let best: number | null = null, failsAtBest = 0, totalFails = 0, failsSoFar = 0;
  for (const bar of bars) {
    const s = (h[bar] || '').toLowerCase();
    const x = (s.match(/x/g) || []).length;
    failsSoFar += x;
    if (s.includes('o')) { best = Number(bar); failsAtBest = x; totalFails = failsSoFar; }
  }
  return { best, failsAtBest, totalFails };
}

/** Bestu hæðir í röð (hækkandi), úr stillingu greinar eða því sem skráð hefur verið */
export function eventBars(ev: Pick<MeetEvent, 'heights'>, entries: Pick<MeetEntry, 'heights'>[]): string[] {
  const set = new Set<string>(parseJson<string[]>(ev.heights, []).map((b) => Number(String(b).replace(',', '.')).toFixed(2)));
  for (const e of entries) for (const k of Object.keys(parseJson<Record<string, string>>(e.heights, {}))) set.add(Number(k).toFixed(2));
  return [...set].filter((b) => b !== 'NaN').sort((a, b) => Number(a) - Number(b));
}

// ---------- Röðun ----------

export type Ranked<E> = E & { mark: number | null; place: number | null; heatPlace: number | null; key: number[] };

/** Samanburðarlykill: lægra er betra. null = enginn gildur árangur */
function rankKey(ev: MeetEvent, e: MeetEntry, bars: string[]): { mark: number | null; key: number[] } {
  if (e.status) return { mark: null, key: [] };
  const k = baseKey(ev, e, bars);
  if (k.mark != null && e.place_override != null && e.place_override > 0) return { mark: k.mark, key: [e.place_override - 1e6] };
  return k;
}
function baseKey(ev: MeetEvent, e: MeetEntry, bars: string[]): { mark: number | null; key: number[] } {
  if (ev.kind === 'hlaup' || ev.kind === 'bod') {
    const m = parseMark(ev.kind, e.result);
    return { mark: m, key: m == null ? [] : [m] };
  }
  if (ev.kind === 'har') {
    const s = heightStats(bars, e);
    const m = s.best ?? parseMark('har', e.result);
    if (m == null) return { mark: null, key: [] };
    return { mark: m, key: s.best != null ? [-m, s.failsAtBest, s.totalFails] : [-m] };
  }
  const series = attemptSeries(e);
  const direct = parseMark(ev.kind, e.result);
  const best = series[0] ?? direct;
  if (best == null) return { mark: null, key: [] };
  const all = series.length ? series : [best];
  return { mark: best, key: [-best, ...all.slice(1).map((x) => -x)] };
}

function cmpKey(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? Infinity, y = b[i] ?? Infinity;
    if (x !== y) return x - y;
  }
  return 0;
}

/** Raðar öllum í grein. Hlaup: riðlar sameinaðir eftir tíma; heatPlace er sæti innan riðils eins og í Roster. */
export function rankEvent<E extends MeetEntry>(ev: MeetEvent, entries: E[]): Ranked<E>[] {
  const bars = ev.kind === 'har' ? eventBars(ev, entries) : [];
  const rows = entries.map((e) => ({ ...e, ...rankKey(ev, e, bars), place: null as number | null, heatPlace: null as number | null }));
  const valid = rows.filter((r) => r.mark != null).sort((a, b) => cmpKey(a.key, b.key));
  valid.forEach((r, i) => { r.place = i > 0 && cmpKey(valid[i - 1].key, r.key) === 0 ? valid[i - 1].place : i + 1; });
  const heats = new Map<number, typeof valid>();
  for (const r of valid) heats.set(r.heat || 1, [...(heats.get(r.heat || 1) ?? []), r]);
  for (const list of heats.values()) list.forEach((r, i) => { r.heatPlace = i > 0 && cmpKey(list[i - 1].key, r.key) === 0 ? list[i - 1].heatPlace : i + 1; });
  const rest = rows.filter((r) => r.mark == null).sort((a, b) => (a.heat - b.heat) || ((a.lane ?? 99) - (b.lane ?? 99)) || (a.ord - b.ord));
  return [...valid, ...rest];
}

// ---------- Stigakeppni ----------

export type ScoringRules = { points: number[]; relayFactor: number; maxEvents: number | null; guestsScore: boolean };
export const DEFAULT_POINTS = [6, 5, 4, 3, 2, 1];

export function parsePoints(s: string | null | undefined): number[] {
  const p = String(s ?? '').split(/[,;\s–-]+/).map((x) => Number(x.replace(',', '.'))).filter((x) => Number.isFinite(x) && x >= 0);
  return p.length ? p : DEFAULT_POINTS;
}

/** wins: fjöldi sigurvegara (efsta sæti meðal þeirra sem fá stig) á félag – ræður röð félaga sem eru jöfn að stigum (8. gr. reglugerðar) */
export type EventPoints = { athlete: Map<number, number>; club: Map<number, number>; wins: Map<number, number> };

/**
 * Stig í einni grein. Aðeins keppendur aðildarfélaga HSK (ekki gestir) fá stig og stig gesta færast niður.
 * Jöfn sæti deila stigunum sem sætin hefðu gefið, t.d. þrjár jafnar í 6. sæti fá (1+0+0)/3.
 */
export function eventPoints<E extends MeetEntry>(ev: MeetEvent, ranked: Ranked<E>[], athletes: Map<number, MeetAthlete>, rules: ScoringRules, relayClub?: (e: E) => number | null): EventPoints {
  const out: EventPoints = { athlete: new Map(), club: new Map(), wins: new Map() };
  if (!ev.scoring) return out;
  const clubOf = (e: E): number | null => {
    if (ev.kind === 'bod') return relayClub ? relayClub(e) : null;
    const a = e.athlete_id != null ? athletes.get(e.athlete_id) : undefined;
    if (!a || a.club_id == null || (a.guest && !rules.guestsScore)) return null;
    return a.club_id;
  };
  const elig = ranked.filter((r) => r.mark != null && clubOf(r) != null);
  const factor = ev.kind === 'bod' ? rules.relayFactor : 1;
  let i = 0;
  while (i < elig.length) {
    let j = i;
    while (j + 1 < elig.length && cmpKey(elig[j + 1].key, elig[i].key) === 0) j++;
    let sum = 0;
    for (let p = i; p <= j; p++) sum += rules.points[p] ?? 0;
    const share = (sum / (j - i + 1)) * factor;
    for (let p = i; p <= j; p++) {
      const r = elig[p], club = clubOf(r)!;
      if (i === 0) out.wins.set(club, (out.wins.get(club) ?? 0) + 1);
      if (share) {
        out.club.set(club, (out.club.get(club) ?? 0) + share);
        if (r.athlete_id != null) out.athlete.set(r.athlete_id, (out.athlete.get(r.athlete_id) ?? 0) + share);
      }
    }
    i = j + 1;
  }
  return out;
}

/** Er þetta undankeppni sömu greinar (sama heiti, forskrift, kyn og flokkur)? */
export const isQualificationOf = (q: MeetEvent, ev: MeetEvent) =>
  q.id !== ev.id && /undan|qual/i.test(q.round) && !/undan|qual/i.test(ev.round) && q.name === ev.name && q.spec === ev.spec && q.gender === ev.gender && q.category === ev.category;

/**
 * Röð í úrslitum ásamt þeim sem komust ekki áfram úr undankeppni: þeir raðast á eftir keppendum úrslitanna
 * eftir árangri í undankeppninni, eins og Roster gerir í stigakeppninni.
 */
export function withQualification<E extends MeetEntry>(ev: MeetEvent, entries: E[], events: MeetEvent[], entriesByEvent: Map<number, E[]>): Ranked<E>[] {
  const ranked = rankEvent(ev, entries);
  const q = events.find((x) => isQualificationOf(x, ev));
  if (!q) return ranked;
  const inFinal = new Set(entries.map((e) => e.athlete_id).filter((x) => x != null));
  const rest = rankEvent(q, (entriesByEvent.get(q.id) ?? []).filter((e) => e.athlete_id == null || !inFinal.has(e.athlete_id)))
    .filter((r) => r.mark != null)
    .map((r) => ({ ...r, key: [1e6, ...r.key] }));
  return [...ranked.filter((r) => r.mark != null), ...rest, ...ranked.filter((r) => r.mark == null)];
}

export type TeamTable = {
  events: MeetEvent[];
  rows: { club_id: number; total: number; wins: number; perEvent: number[]; perCategory: Record<string, number> }[];
  athletes: { athlete_id: number; gender: Gender; total: number }[];
};

/**
 * Heildarstigakeppni mótsins. Ef hámark greina á keppanda er sett telja stig hans aðeins í fyrstu greinunum
 * í tímaröð mótsins (boðhlaup ekki talin með), eins og í boðsbréfi Héraðsmóts.
 */
export function teamScores<E extends MeetEntry>(events: MeetEvent[], entriesByEvent: Map<number, E[]>, athletes: Map<number, MeetAthlete>, rules: ScoringRules, clubIds: number[], relayClub?: (e: E) => number | null): TeamTable {
  const scored = events.filter((e) => e.scoring).sort(scheduleOrder);
  const counted = new Map<number, number>();
  const per = new Map<number, number[]>();
  const perCat = new Map<number, Record<string, number>>();
  const ath = new Map<number, number>();
  const wins = new Map<number, number>();
  for (const id of clubIds) { per.set(id, scored.map(() => 0)); perCat.set(id, {}); }
  scored.forEach((ev, idx) => {
    const ranked = withQualification(ev, entriesByEvent.get(ev.id) ?? [], events, entriesByEvent);
    let usable = ranked;
    if (rules.maxEvents && ev.kind !== 'bod') {
      usable = ranked.filter((r) => r.athlete_id == null || (counted.get(r.athlete_id) ?? 0) < rules.maxEvents!);
      for (const r of ranked) if (r.athlete_id != null && r.mark != null) counted.set(r.athlete_id, (counted.get(r.athlete_id) ?? 0) + 1);
    }
    const pts = eventPoints(ev, usable as Ranked<E>[], athletes, rules, relayClub);
    for (const [club, p] of pts.club) {
      if (!per.has(club)) { per.set(club, scored.map(() => 0)); perCat.set(club, {}); }
      per.get(club)![idx] += p;
      const cat = perCat.get(club)!;
      cat[ev.category] = (cat[ev.category] ?? 0) + p;
    }
    for (const [a, p] of pts.athlete) ath.set(a, (ath.get(a) ?? 0) + p);
    for (const [club, w] of pts.wins) wins.set(club, (wins.get(club) ?? 0) + w);
  });
  const rows = [...per.entries()].map(([club_id, perEvent]) => ({ club_id, perEvent, total: round2(perEvent.reduce((s, x) => s + x, 0)), wins: wins.get(club_id) ?? 0, perCategory: perCat.get(club_id)! }))
    .sort((a, b) => b.total - a.total || b.wins - a.wins);
  const athletesOut = [...ath.entries()].map(([athlete_id, total]) => ({ athlete_id, gender: athletes.get(athlete_id)?.gender ?? 'kk', total: round2(total) }))
    .sort((a, b) => b.total - a.total);
  return { events: scored, rows, athletes: athletesOut };
}

export const round2 = (n: number) => Math.round(n * 100) / 100;
/** Stig eins og í Roster: 105.67, 246.5, 0 */
export const fmtPoints = (n: number) => String(round2(n));

export function scheduleOrder(a: MeetEvent, b: MeetEvent): number {
  return (a.day || '').localeCompare(b.day || '') || (a.time || '').localeCompare(b.time || '') || (a.sort - b.sort) || (a.id - b.id);
}

// ---------- Heiti eins og í Roster ----------

const GENDER_EN: Record<Gender, [string, string]> = { kk: ['Men', 'Boys'], kvk: ['Women', 'Girls'], blandad: ['Mixed', 'Mixed'] };

/** Flokkur á ensku eins og Roster: „11 ára“ → „11 years“, „Fullorðnir“ → „Senior“ */
export function categoryEn(cat: string): string {
  const c = (cat || '').trim();
  if (!c || /^(fullorðnir|senior|opinn flokkur)$/i.test(c)) return 'Senior';
  const age = c.match(/^(\d{1,2})\s*ára$/i);
  if (age) return `${age[1]} years`;
  const range = c.match(/^(\d{1,2})\s*[-–]\s*(\d{1,2})\s*ára$/i);
  if (range) return `${range[1]}-${range[2]} years`;
  return c;
}
const youth = (cat: string) => /^\d{1,2}(\s*[-–]\s*\d{1,2})?\s*ára$/i.test(cat.trim()) || /^U(\d+)$/i.test(cat.trim()) && Number(cat.trim().slice(1)) <= 16;

export const genderEn = (ev: Pick<MeetEvent, 'gender' | 'category'>) => GENDER_EN[ev.gender][youth(ev.category) ? 1 : 0];
export const roundEn = (r: string) => /undan|qual/i.test(r) ? 'Qualification' : /riðl|heat/i.test(r) ? 'Heats' : 'Final';
export const roundIs = (r: string) => /undan|qual/i.test(r) ? 'Undankeppni' : /riðl|heat/i.test(r) ? 'Riðlar' : 'Úrslit';

/** „60m Hurdles (83.8cm / 8.5m) · Women · Senior · Final“ */
export function eventTitleEn(ev: MeetEvent): string {
  const parts = [ev.name_en + (ev.spec ? ` (${ev.spec})` : ''), genderEn(ev), categoryEn(ev.category), roundEn(ev.round)];
  if (ev.qualify) parts.push(ev.qualify);
  return parts.join(' · ');
}
/** „60m grind kvk (83.8cm / 8.5m) · Fullorðnir“ */
export function eventTitleIs(ev: MeetEvent): string {
  const g = ev.gender === 'kk' ? 'kk' : ev.gender === 'kvk' ? 'kvk' : '';
  const cat = !ev.category || /^senior$/i.test(ev.category) ? 'Fullorðnir' : ev.category;
  return `${ev.name}${g ? ' ' + g : ''}${ev.spec ? ` (${ev.spec})` : ''} · ${cat}${/undan|qual/i.test(ev.round) ? ' · Undankeppni' : ''}`;
}
export const groupLabel = (heat: number, of: number) => of > 1 ? `Group ${String.fromCharCode(64 + heat)} (of ${of})` : '';
export const groupLabelIs = (heat: number, of: number) => of > 1 ? `Riðill ${String.fromCharCode(64 + heat)} (af ${of})` : '';

/** Dagsetning eins og í Roster-skjölunum: „03/21/2026, 01:30 PM“ */
export function rosterDate(day: string, time: string): string {
  if (!day) return '';
  const [y, m, d] = day.split('-');
  let out = `${m}/${d}/${y}`;
  const t = (time || '').match(/^(\d{1,2}):(\d{2})/);
  if (t) {
    const h = Number(t[1]);
    out += `, ${String(((h + 11) % 12) + 1).padStart(2, '0')}:${t[2]} ${h < 12 ? 'AM' : 'PM'}`;
  }
  return out;
}

/** Stutt félagsheiti eins og í stigatöflu Roster: „Ungmennafélag Selfoss“ → „Umf. Selfoss“ */
export function shortClub(name: string): string {
  return (name || '')
    .replace(/^Ungmennafélagið\s+/i, 'Umf. ').replace(/^Ungmennafélag\s+/i, 'Umf. ')
    .replace(/^Íþróttafélagið\s+/i, 'Íþrf. ').replace(/^Íþróttafélag\s+/i, 'Íþrf. ')
    .replace(/^Íþrótta- og ungmennafélagið\s+/i, 'Íuf. ').trim();
}

/** „Aron Logi Þrastarson (2012) ISL“ */
export function athleteLabel(a: Pick<MeetAthlete, 'name' | 'birth_year' | 'country'>): string {
  return `${a.name}${a.birth_year ? ` (${a.birth_year})` : ''}${a.country ? ' ' + a.country : ''}`;
}

// ---------- CSV ----------

const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** CSV með semíkommu og BOM svo Excel á íslensku opni skrána rétt með íslenskum stöfum */
export function toCsv(rows: unknown[][]): string {
  return '﻿' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

export type MeetData = {
  meet: { name: string; location: string };
  events: MeetEvent[];
  entries: MeetEntry[];
  athletes: MeetAthlete[];
  clubs: { id: number; name: string }[];
};

function groupEntries(d: MeetData) {
  const by = new Map<number, MeetEntry[]>();
  for (const e of d.entries) by.set(e.event_id, [...(by.get(e.event_id) ?? []), e]);
  return by;
}

/** Úrslit: sömu dálkar og tafla í Roster (Place, Lane, Athlete, Team, Bib, React., Result) og lýsing greinar á undan */
export function resultsCsv(d: MeetData): string {
  const ath = new Map(d.athletes.map((a) => [a.id, a]));
  const clubName = new Map(d.clubs.map((c) => [c.id, c.name]));
  const by = groupEntries(d);
  const rows: unknown[][] = [['Code', 'Event', 'Gender', 'Category', 'Round', 'Group', 'Date', 'Wind', 'Place', 'Lane', 'Athlete', 'Team', 'Bib', 'React.', 'Result', 'Name', 'YOB', 'Country', 'Overall place']];
  for (const ev of [...d.events].sort(scheduleOrder)) {
    const ranked = rankEvent(ev, by.get(ev.id) ?? []);
    const heats = Math.max(1, ...ranked.map((r) => r.heat || 1));
    const info = parseJson<HeatInfo>(ev.heat_info, {});
    const ordered = [...ranked].sort((a, b) => (a.heat - b.heat) || ((a.heatPlace ?? 999) - (b.heatPlace ?? 999)) || ((a.lane ?? 99) - (b.lane ?? 99)));
    for (const r of ordered) {
      const a = r.athlete_id != null ? ath.get(r.athlete_id) : undefined;
      const team = a ? (a.team || (a.club_id != null ? clubName.get(a.club_id) ?? '' : a.club_name)) : r.relay_name;
      const hi = info[String(r.heat || 1)] ?? {};
      const res = r.status || (r.mark != null ? formatMark(ev.kind, r.mark) : r.result) + (r.flag ? ' ' + r.flag : '');
      rows.push([
        ev.code, eventTitleEn(ev), genderEn(ev), categoryEn(ev.category), roundEn(ev.round), groupLabel(r.heat || 1, heats),
        rosterDate(ev.day, hi.time || ev.time), ev.kind === 'stokk' ? r.wind : formatWind(hi.wind ?? r.wind ?? ''),
        r.heatPlace ?? '', r.lane ?? '', a ? athleteLabel(a) : r.relay_name, team, a?.bib ?? '', r.reaction, res,
        a?.name ?? r.relay_name, a?.birth_year ?? '', a?.country ?? '', r.place ?? '',
      ]);
    }
  }
  return toCsv(rows);
}

/** Tilraunir: „6.64 / +1.0“, „x / NWI“, „-“ í lengdarstökkum og köstum; „1.85 / xo“ í hástökki og stöng */
export function attemptsCsv(d: MeetData): string {
  const ath = new Map(d.athletes.map((a) => [a.id, a]));
  const clubName = new Map(d.clubs.map((c) => [c.id, c.name]));
  const by = groupEntries(d);
  const fieldEvents = [...d.events].filter((e) => e.kind === 'stokk' || e.kind === 'kast' || e.kind === 'har').sort(scheduleOrder);
  let maxCols = 6;
  const body: unknown[][] = [];
  for (const ev of fieldEvents) {
    const entries = by.get(ev.id) ?? [];
    const ranked = rankEvent(ev, entries);
    const bars = ev.kind === 'har' ? eventBars(ev, entries) : [];
    for (const r of ranked) {
      const a = r.athlete_id != null ? ath.get(r.athlete_id) : undefined;
      if (!a) continue;
      let cells: string[];
      if (ev.kind === 'har') {
        const h = parseJson<Record<string, string>>(r.heights, {});
        cells = bars.filter((b) => h[b]).map((b) => `${b} / ${h[b]}`);
      } else {
        cells = parseJson<Attempt[]>(r.attempts, []).map((t) => {
          const v = (t?.r ?? '').trim();
          if (!v) return '';
          if (v === '-') return '-';
          const mark = v.toLowerCase() === 'x' ? 'x' : formatMark('kast', parseMark('kast', v)) || v;
          return ev.wind ? `${mark} / ${mark === 'x' && !t.w ? 'NWI' : formatWind(t.w ?? '') || 'NWI'}` : mark;
        });
        while (cells.length && !cells[cells.length - 1]) cells.pop();
      }
      maxCols = Math.max(maxCols, cells.length);
      body.push([ev.code, 'Attempts · ' + eventTitleEn(ev), r.place ?? '', athleteLabel(a), a.team || (a.club_id != null ? clubName.get(a.club_id) ?? '' : a.club_name), ...cells]);
    }
  }
  const head = ['Code', 'Event', 'Place', 'Athlete', 'Team', ...Array.from({ length: maxCols }, (_, i) => `Attempt ${i + 1}`)];
  return toCsv([head, ...body]);
}

/** Heildarstigakeppni: Place, Team, Total og einn dálkur á hverja grein, eins og „Team results“ í Roster */
export function teamCsv(d: MeetData, rules: ScoringRules, relayClub?: (e: MeetEntry) => number | null): string {
  const t = teamScores(d.events, groupEntries(d), new Map(d.athletes.map((a) => [a.id, a])), rules, d.clubs.map((c) => c.id), relayClub);
  const name = new Map(d.clubs.map((c) => [c.id, c.name]));
  const cats = [...new Set(t.events.map((e) => e.category))];
  const head = ['Place', 'Team', 'Total', ...t.events.map((e) => e.code), ...(cats.length > 1 ? cats.map((c) => `Samtals ${c}`) : [])];
  const rows: unknown[][] = [head];
  let place = 0, prev: number | null = null;
  t.rows.forEach((r, i) => {
    if (r.total !== prev) place = i + 1;
    prev = r.total;
    rows.push([r.total > 0 ? place : '', shortClub(name.get(r.club_id) ?? ''), fmtPoints(r.total), ...r.perEvent.map(fmtPoints), ...(cats.length > 1 ? cats.map((c) => fmtPoints(r.perCategory[c] ?? 0)) : [])]);
  });
  return toCsv(rows);
}

/** Kóði greinar ef enginn er gefinn: „60m KK“, „Hástökk KVK 11 ára“ */
// Greinarkóði í sniði Roster: 60W, HJWU18, WLJ_12 (aldursflokkar 11–14 ára), 4x200X.
export function defaultCode(name: string, gender: Gender, category: string): string {
  const en = CATALOGUE.find((c) => c.name === name)?.en ?? name;
  const special: Record<string, string> = { 'Turbo Javelin': 'TBJ', 'Long Jump (Zone)': 'LJZ', 'Weight Throw': 'WT' };
  const m = en.match(/^(\d+(?:x\d+)?)m?( Hurdles)?/);
  const abbr = special[en] ?? (m ? m[1] + (m[2] ? 'H' : '') : en.replace(/\(.*?\)/g, '').split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase()).join(''));
  const g = gender === 'kk' ? 'M' : gender === 'kvk' ? 'W' : 'X';
  const age = category.match(/^(\d+)\s*ára/);
  if (age) return `${g}${abbr}_${age[1]}`;
  const u = category.match(/^U\s?(\d+)/i);
  if (u) return `${abbr}${g}U${u[1]}`;
  return /^(senior|fullorðnir|)$/i.test(category.trim()) ? `${abbr}${g}` : `${abbr}${g}_${category.replace(/\s+/g, '')}`;
}

/**
 * Aldursbil flokks eftir aldri á keppnisárinu: „12 ára“ → [12, 12], „16-17 ára“ → [16, 17],
 * „10 ára og yngri“ → [0, 10], „U18“ → [0, 17]. Fullorðnir: null (reglan fer eftir tegund móts).
 */
export function categoryAges(category: string): [number, number] | null {
  const c = category.trim();
  let m = c.match(/^(\d+)\s*ára og yngri/i);
  if (m) return [0, Number(m[1])];
  m = c.match(/^(\d+)\s*[-–]\s*(\d+)\s*ára/i);
  if (m) return [Number(m[1]), Number(m[2])];
  m = c.match(/^(\d+)\s*ára/i);
  if (m) return [Number(m[1]), Number(m[1])];
  m = c.match(/^U\s?(\d+)$/i);
  if (m) return [0, Number(m[1]) - 1];
  return null;
}
