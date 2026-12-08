// Mótakerfi: aðgangur að gagnagrunni (D1). Rökfræðin sjálf er í meet.ts.
import { all, one, run } from './lib';
import {
  type MeetAthlete, type MeetData, type MeetEntry, type MeetEvent, type ScoringRules, parsePoints,
} from './meet';

export type Meet = {
  id: number; slug: string; name: string; location: string; start_date: string; end_date: string; indoor: number; status: string;
  reg_deadline: string; published: number; scoring: number; points: string; relay_factor: number; max_events: number | null;
  guests_allowed: number; attempts: number; notes: string; updated_at: string;
};
export type Official = { id: number; meet_id: number; name: string; token: string; event_ids: string; valid_until: string };
export type DbEntry = MeetEntry & { relay_club_id: number | null; updated_at: string; updated_by: string };

export const MEET_STATUS: Record<string, string> = { drog: 'Í undirbúningi', skraning: 'Skráning opin', i_gangi: 'Í gangi', lokid: 'Lokið' };
export const EVENT_STATUS: Record<string, string> = { opin: 'Ekki hafin', i_gangi: 'Í gangi', lokid: 'Lokið' };

/** Sniðmát fyrir algeng HSK-mót, úr boðsbréfum 2025–2026 */
export const MEET_KINDS: Record<string, { label: string; scoring: number; attempts: number; maxEvents: number | null; guests: number; categories: string }> = {
  heradsmot: { label: 'Héraðsmót', scoring: 1, attempts: 6, maxEvents: 6, guests: 1, categories: 'Fullorðnir' },
  aldursflokkamot: { label: 'Aldursflokkamót (11–14 ára)', scoring: 1, attempts: 4, maxEvents: null, guests: 0, categories: '11 ára, 12 ára, 13 ára, 14 ára' },
  unglingamot: { label: 'Unglingamót (15–22 ára)', scoring: 1, attempts: 6, maxEvents: null, guests: 0, categories: '15 ára, 16-17 ára, 18-19 ára, 20-22 ára' },
  heradsleikar: { label: 'Héraðsleikar (10 ára og yngri)', scoring: 0, attempts: 3, maxEvents: null, guests: 0, categories: '8 ára og yngri, 9 ára, 10 ára' },
  vormot: { label: 'Vormót (opið)', scoring: 0, attempts: 6, maxEvents: null, guests: 1, categories: 'Fullorðnir' },
  fatladra: { label: 'Héraðsmót fatlaðra', scoring: 0, attempts: 6, maxEvents: null, guests: 1, categories: 'F20, F34, F55, F57' },
  annad: { label: 'Annað mót', scoring: 0, attempts: 6, maxEvents: null, guests: 1, categories: 'Fullorðnir' },
};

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
