// Mótakerfi: aðgangur að gagnagrunni (D1). Rökfræðin sjálf er í meet.ts.
import { all, one, run } from './lib';
import {
  type Gender, type MeetAthlete, type MeetData, type MeetEntry, type MeetEvent, type ScoringRules, categoryAges, parsePoints,
} from './meet';

export type Meet = {
  id: number; slug: string; name: string; location: string; start_date: string; end_date: string; indoor: number; status: string;
  reg_deadline: string; published: number; scoring: number; points: string; relay_factor: number; max_events: number | null;
  guests_allowed: number; attempts: number; notes: string; updated_at: string; kind: string; event_id?: number | null;
};
export type Official = { id: number; meet_id: number; name: string; token: string; event_ids: string; valid_until: string };
export type DbEntry = MeetEntry & { relay_club_id: number | null; updated_at: string; updated_by: string };

export const MEET_STATUS: Record<string, string> = { drog: 'Í undirbúningi', skraning: 'Skráning opin', i_gangi: 'Í gangi', lokid: 'Lokið' };
export const EVENT_STATUS: Record<string, string> = { opin: 'Ekki hafin', i_gangi: 'Í gangi', lokid: 'Lokið' };

/** Sniðmát fyrir algeng HSK-mót, úr boðsbréfum 2025–2026 */
export const MEET_KINDS: Record<string, { label: string; scoring: number; attempts: number; maxEvents: number | null; guests: number; categories: string }> = {
  heradsmot: { label: 'Héraðsmót', scoring: 1, attempts: 6, maxEvents: 6, guests: 0, categories: 'Fullorðnir' },
  aldursflokkamot: { label: 'Aldursflokkamót (11–14 ára)', scoring: 1, attempts: 4, maxEvents: null, guests: 0, categories: '11 ára, 12 ára, 13 ára, 14 ára' },
  unglingamot: { label: 'Unglingamót (15–22 ára)', scoring: 1, attempts: 6, maxEvents: null, guests: 0, categories: '15 ára, 16-17 ára, 18-19 ára, 20-22 ára' },
  heradsleikar: { label: 'Héraðsleikar (10 ára og yngri)', scoring: 0, attempts: 3, maxEvents: null, guests: 0, categories: '8 ára og yngri, 9 ára, 10 ára' },
  vormot: { label: 'Vormót (opið)', scoring: 0, attempts: 6, maxEvents: null, guests: 1, categories: 'Fullorðnir' },
  fatladra: { label: 'Héraðsmót fatlaðra', scoring: 0, attempts: 6, maxEvents: null, guests: 1, categories: 'F20, F34, F55, F57' },
  annad: { label: 'Annað mót', scoring: 0, attempts: 6, maxEvents: null, guests: 1, categories: 'Fullorðnir' },
};

/*
 * Reglugerð um héraðsmót HSK í frjálsíþróttum (samþykkt 2010, síðast breytt á aðalfundi frjálsíþróttaráðs 2018).
 * 2. og 3. gr.: greinar og flokkar hvers móts. 4. gr.: mest 6 greinar auk boðhlaups á héraðsmóti fullorðinna.
 * 5. gr.: ekki keppt upp fyrir sig í aldri á unglinga-, aldursflokkamóti og héraðsleikum (nema í 4x100 m boðhlaupi
 * á aldursflokka- og unglingamóti); 13 ára og eldri mega keppa á héraðsmóti. 6. gr.: gestir aðeins í 5000 m hlaupi
 * karla á héraðsmóti utanhúss, önnur gestaþátttaka með samþykki stjórnar ráðsins. 8. gr.: 6–5–4–3–2–1 stig, félög
 * jöfn að stigum raðast eftir fjölda sigurvegara. 9. gr.: stigahæsta kona og karl aðeins á héraðsmóti utanhúss.
 */
type Line = { cats: string[]; kk: string[]; kvk: string[] };
export type RegVariant = { key: string; label: string; indoor: boolean; days: number; lines: Line[] };
const L = (x: string) => x.split(' - ').map((s) => s.trim());
const both = (cats: string[], ev: string): Line => ({ cats, kk: L(ev), kvk: L(ev) });
const AN = 'Langstökk án atrennu - Hástökk - Þrístökk án atrennu - Hástökk án atrennu - Kúluvarp - Stangarstökk';
const AN4 = 'Langstökk án atrennu - Hástökk - Þrístökk án atrennu - Kúluvarp';
const AUKIN6 = 'Langstökk - Hástökk - Kúluvarp - 60m - 60m grind - 800m';
const FIELD_UTI = 'Hástökk - Langstökk - Þrístökk - Stangarstökk - Spjótkast - Kringlukast - Kúluvarp - Sleggjukast';
export const REGLUGERD: Record<string, RegVariant[]> = {
  heradsmot: [
    { key: 'inni-2', label: 'Innanhúss, aukin aðstaða, tveir dagar', indoor: true, days: 2,
      lines: [both(['Fullorðnir'], 'Langstökk - Hástökk - Þrístökk - Kúluvarp - Stangarstökk - 60m - 60m grind - 200m - 800m - 4x200m boðhlaup')] },
    { key: 'inni-1', label: 'Innanhúss, aukin aðstaða, einn dagur', indoor: true, days: 1, lines: [both(['Fullorðnir'], AUKIN6)] },
    { key: 'inni-an', label: 'Innanhúss, án atrennu', indoor: true, days: 1, lines: [both(['Fullorðnir'], AN)] },
    { key: 'uti', label: 'Utanhúss, tveir dagar', indoor: false, days: 2, lines: [{ cats: ['Fullorðnir'],
      kvk: L(`100m - 100m grind - 200m - 400m - 800m - 1500m - 4x100m boðhlaup - ${FIELD_UTI}`),
      kk: L(`100m - 110m grind - 200m - 400m - 800m - 1500m - 5000m - 4x100m boðhlaup - ${FIELD_UTI}`) }] },
  ],
  unglingamot: [
    { key: 'inni-aukin', label: 'Innanhúss, aukin aðstaða', indoor: true, days: 1, lines: [both(['15 ára', '16-17 ára', '18-22 ára'], AUKIN6)] },
    { key: 'inni-an', label: 'Innanhúss, án atrennu', indoor: true, days: 1, lines: [both(['18-22 ára'], AN), both(['15 ára', '16-17 ára'], AN4)] },
    { key: 'uti', label: 'Utanhúss', indoor: false, days: 1, lines: [
      { cats: ['20-22 ára'], kvk: L('100m - 100m grind - 800m - Hástökk - Langstökk - Spjótkast - Kúluvarp - 4x100m boðhlaup'),
        kk: L('100m - 110m grind - 800m - Hástökk - Langstökk - Spjótkast - Kúluvarp - 4x100m boðhlaup') },
      both(['16-17 ára', '18-19 ára'], '100m - 100m grind - 800m - Hástökk - Langstökk - Spjótkast - Kúluvarp - 4x100m boðhlaup'),
      both(['15 ára'], '100m - 100m grind - 600m - Hástökk - Langstökk - Spjótkast - Kúluvarp - 4x100m boðhlaup'),
    ] },
  ],
  aldursflokkamot: [
    { key: 'inni-aukin', label: 'Innanhúss, aukin aðstaða', indoor: true, days: 1, lines: [
      both(['12 ára', '13 ára', '14 ára'], 'Langstökk - Hástökk - Kúluvarp - 60m - 60m grind - 600m'),
      both(['11 ára'], 'Langstökk - Hástökk - Kúluvarp - 60m - 600m')] },
    { key: 'inni-an', label: 'Innanhúss, án atrennu', indoor: true, days: 1, lines: [
      both(['13 ára', '14 ára'], AN4), both(['11 ára', '12 ára'], 'Langstökk án atrennu - Hástökk - Kúluvarp')] },
    { key: 'uti', label: 'Utanhúss', indoor: false, days: 1, lines: [
      both(['14 ára'], '100m - 600m - 4x100m boðhlaup - Langstökk - Hástökk - Kúluvarp - Spjótkast - 80m grind'),
      both(['13 ára'], '100m - 600m - Langstökk - Hástökk - Kúluvarp - Spjótkast - 80m grind'),
      both(['12 ára'], '60m - 60m grind - 600m - Langstökk - Hástökk - Kúluvarp - Spjótkast'),
      both(['11 ára'], '60m - 600m - Langstökk - Hástökk - Kúluvarp - Spjótkast')] },
  ],
};

/** Greinar samkvæmt reglugerð: [grein, kyn, flokkur] í röð reglugerðarinnar */
export function regEvents(v: RegVariant): { name: string; gender: Gender; category: string }[] {
  const out: { name: string; gender: Gender; category: string }[] = [];
  for (const line of v.lines) for (const cat of line.cats) for (const g of ['kvk', 'kk'] as const) for (const name of line[g]) out.push({ name, gender: g, category: cat });
  return out;
}

const REG = 'reglugerð um héraðsmót HSK í frjálsíþróttum';
/**
 * Má keppandinn skrá sig í greinina? Skilar ástæðu ef ekki, samkvæmt 4.–6. gr. reglugerðarinnar.
 * nonRelayCount: fjöldi greina (utan boðhlaups) sem keppandinn er þegar skráður í á mótinu.
 */
export function entryProblem(m: Meet, ev: Pick<MeetEvent, 'name' | 'kind' | 'gender' | 'category'>, a: Pick<MeetAthlete, 'name' | 'birth_year' | 'club_id'>, nonRelayCount: number): string | null {
  const year = Number(m.start_date.slice(0, 4));
  const relay = ev.kind === 'bod';
  if (a.birth_year && ['heradsmot', 'unglingamot', 'aldursflokkamot', 'heradsleikar'].includes(m.kind)) {
    const age = year - a.birth_year;
    const range = categoryAges(ev.category);
    const relayOk = relay && /4x100/.test(ev.name) && (m.kind === 'unglingamot' || m.kind === 'aldursflokkamot');
    if (range && !relayOk && (age < range[0] || age > range[1])) {
      return `${a.name} (f. ${a.birth_year}) er ${age} ára á árinu og má ekki keppa í flokknum ${ev.category} (5. gr. ${REG}).`;
    }
    if (!range && m.kind === 'heradsmot' && age < 13) return `${a.name} (f. ${a.birth_year}) er ${age} ára á árinu; á héraðsmóti mega 13 ára og eldri keppa í karla- og kvennaflokki (5. gr. ${REG}).`;
  }
  if (!relay && m.max_events && nonRelayCount >= m.max_events) return `${a.name} er þegar skráð(ur) í ${nonRelayCount} greinar; heimilt er að keppa í ${m.max_events} greinum auk boðhlaups (4. gr. ${REG}).`;
  if (a.club_id == null && m.scoring && !m.guests_allowed) {
    const jonshlaup = m.kind === 'heradsmot' && !m.indoor && ev.name === '5000m' && ev.gender === 'kk';
    if (!jonshlaup) return `${a.name} er utan HSK. Gestir eru aðeins heimilir í 5000 m hlaupi karla á héraðsmóti utanhúss, en stjórn frjálsíþróttaráðs getur leyft aðra gestaþátttöku: þá er hakað við „Gestir leyfðir“ í stillingum mótsins (6. gr. ${REG}).`;
  }
  return null;
}

/** 9. gr.: stigahæsta kona og karl eru verðlaunuð á héraðsmóti utanhúss */
export const awardsTopAthletes = (m: Meet) => m.kind === 'heradsmot' && !m.indoor;

export const rulesOf = (m: Meet): ScoringRules => ({
  points: parsePoints(m.points), relayFactor: m.relay_factor || 1, maxEvents: m.max_events || null, guestsScore: false,
});

export async function getMeet(db: D1Database, id: number) {
  return one<Meet>(db, 'SELECT * FROM meets WHERE id = ?', id);
}

/** Allt mótið í einu: greinar, keppendur, línur og félög */
export async function meetData(db: D1Database, m: Meet): Promise<Omit<MeetData, 'entries' | 'meet'> & { meet: Meet; entries: DbEntry[] }> {
  const [events, athletes, entries, clubs] = await Promise.all([
    all<MeetEvent>(db, 'SELECT * FROM meet_events WHERE meet_id = ? ORDER BY day, time, sort, id', m.id),
    all<MeetAthlete>(db, 'SELECT * FROM meet_athletes WHERE meet_id = ? ORDER BY name', m.id),
    all<DbEntry>(db, 'SELECT e.* FROM meet_entries e JOIN meet_events v ON v.id = e.event_id WHERE v.meet_id = ? ORDER BY e.heat, e.lane, e.ord, e.id', m.id),
    all<{ id: number; name: string }>(db, 'SELECT id, name FROM clubs ORDER BY name'),
  ]);
  return { meet: m, events, athletes, entries, clubs };
}

export const relayClub = (e: MeetEntry) => (e as DbEntry).relay_club_id ?? null;

export async function logMeet(db: D1Database, meetId: number, eventId: number | null, who: string, action: string, data: unknown = '') {
  await run(db, 'INSERT INTO meet_log (meet_id, event_id, who, action, data) VALUES (?, ?, ?, ?, ?)', meetId, eventId, who, action, typeof data === 'string' ? data : JSON.stringify(data));
}

/** Slembi-auðkenni fyrir tengil greinastjóra */
export function randomToken(): string {
  const b = new Uint8Array(18);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function officialByToken(db: D1Database, token: string, today: string) {
  const o = await one<Official>(db, 'SELECT * FROM meet_officials WHERE token = ?', token);
  if (!o || o.valid_until < today) return null;
  return o;
}
export const officialEvents = (o: Official): number[] => { try { return (JSON.parse(o.event_ids) as number[]).map(Number); } catch { return []; } };
