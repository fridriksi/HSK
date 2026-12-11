// Keppendur, met og greinar aðildarfélags, lesið úr úrslitum og metaskrá.
// Keppandi telst til félags ef hann keppti fyrir það í úrslitum eða félagið er leiðrétt félag hans í vefumsjón.
// Keppandi sem hefur annað leiðrétt félag, er falinn eða sameinaður öðrum telst ekki með.
import { type Env, all, one } from './lib';
import { athleteParts } from './result-entries';
import { catalogueRows } from './record-rows';
import type { RecordResult } from './record-catalogue';

const MEMBER_KEYS = `SELECT name_key FROM result_entries WHERE kind = 'person' AND club_id = ?
  UNION SELECT name_key FROM athlete_overrides WHERE club_id = ?`;
const VALID = `(o.name_key IS NULL OR ((o.club_id IS NULL OR o.club_id = ?) AND coalesce(o.hidden, 0) = 0 AND coalesce(o.merge_into, '') = ''))`;

export type ClubAthlete = { name: string; key: string; meets: number; gold: number; sports: string; first: string; last: string };

/** Keppendur félags, flest mót fyrst */
export async function clubAthletes(db: D1Database, clubId: number, limit = 1000): Promise<ClubAthlete[]> {
  return all<ClubAthlete>(db,
    `SELECT coalesce(nullif(max(o.display_name), ''), max(e.name)) AS name, e.name_key AS key, count(DISTINCT e.result_id) AS meets,
       sum(e.place = 1) AS gold, group_concat(DISTINCT r.sport) AS sports, min(r.date) AS first, max(r.date) AS last
     FROM result_entries e JOIN results r ON r.id = e.result_id AND r.status = 'published'
     LEFT JOIN athlete_overrides o ON o.name_key = e.name_key
     WHERE e.kind = 'person' AND e.name_key IN (${MEMBER_KEYS}) AND ${VALID}
     GROUP BY e.name_key ORDER BY meets DESC, name COLLATE NOCASE LIMIT ?`, clubId, clubId, clubId, limit);
}

/** Fjöldi keppenda félags */
export async function clubAthleteCount(db: D1Database, clubId: number): Promise<number> {
  return (await one<{ n: number }>(db,
    `SELECT count(DISTINCT e.name_key) AS n FROM result_entries e JOIN results r ON r.id = e.result_id AND r.status = 'published'
     LEFT JOIN athlete_overrides o ON o.name_key = e.name_key
     WHERE e.kind = 'person' AND e.name_key IN (${MEMBER_KEYS}) AND ${VALID}`, clubId, clubId, clubId))?.n ?? 0;
}

/** HSK met sem keppendur félagsins eiga, nýjustu fyrst */
export async function clubRecords(env: Env, clubId: number): Promise<RecordResult[]> {
  const keys = new Set((await all<{ k: string }>(env.DB,
    `SELECT DISTINCT m.name_key AS k FROM (${MEMBER_KEYS}) m LEFT JOIN athlete_overrides o ON o.name_key = m.name_key WHERE ${VALID}`,
    clubId, clubId, clubId)).map((r) => r.k));
  // Keppendur sem hafa verið sameinaðir inn í keppanda félagsins eiga líka metin sín undir hans nafni
  for (const m of await all<{ name_key: string; merge_into: string }>(env.DB,
    "SELECT name_key, merge_into FROM athlete_overrides WHERE merge_into IS NOT NULL AND merge_into <> ''")) {
    if (keys.has(m.merge_into)) keys.add(m.name_key);
  }
  if (!keys.size) return [];
  return (await catalogueRows(env))
    .filter((r) => r.athlete && athleteParts(r.athlete).some((p) => typeof p !== 'string' && keys.has(p.key)))
    .sort((a, b) => b.dateKey - a.dateKey);
}

/** Íþróttagreinar sem félagið hefur keppt í samkvæmt úrslitum, algengustu fyrst */
export async function clubResultSports(db: D1Database, clubId: number): Promise<{ sport: string; n: number }[]> {
  return all<{ sport: string; n: number }>(db,
    `SELECT r.sport, count(*) AS n FROM result_entries e JOIN results r ON r.id = e.result_id AND r.status = 'published'
     WHERE (e.club_id = ? OR e.opp_club_id = ?) AND r.sport <> '' GROUP BY r.sport ORDER BY n DESC`, clubId, clubId);
}

/** Íþróttagreinar allra félaga úr úrslitum (fyrir félagalistann), algengustu fyrst */
export async function allClubResultSports(db: D1Database): Promise<Map<number, string[]>> {
  const rows = await all<{ club_id: number; sport: string; n: number }>(db,
    `SELECT e.club_id, r.sport, count(*) AS n FROM result_entries e JOIN results r ON r.id = e.result_id AND r.status = 'published'
     WHERE e.club_id IS NOT NULL AND r.sport <> '' GROUP BY e.club_id, r.sport ORDER BY e.club_id, n DESC`);
  const out = new Map<number, string[]>();
  for (const r of rows) out.set(r.club_id, [...(out.get(r.club_id) ?? []), r.sport]);
  return out;
}

/** Verðlaunasæti úr fleiri mótum: í mesta lagi `perMeet` úr hverju móti, `limit` alls */
export function spreadPodium<T extends { result_id: number }>(rows: T[], limit = 8, perMeet = 2): T[] {
  const used = new Map<number, number>();
  const out: T[] = [];
  for (const r of rows) {
    const n = used.get(r.result_id) ?? 0;
    if (n >= perMeet) continue;
    used.set(r.result_id, n + 1);
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}
