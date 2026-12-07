// Leiðréttingar á keppandasíðum (vefumsjón › Keppendur):
// - sameina: nafnamynd (name_key) vísar á annan keppanda; línur í result_entries fá lykil hans
// - fela: keppandasíðan og tenglar á hana birtast ekki á vefnum (nafnið stendur áfram í úrslitunum)
// - félag og birtingarnafn: sýnt á keppandasíðunni í stað þess sem lesið var úr úrslitunum
import { all, one, run } from './lib';
import { nameKey } from './result-entries';

export type AthleteOverride = {
  name_key: string;
  merge_into: string | null;
  hidden: number;
  club_id: number | null;
  display_name: string;
  note: string;
  updated_at: string;
  updated_by: string;
};

/** Lyklar faldra keppenda, til að nota í SQL: `e.name_key NOT IN ${HIDDEN_KEYS}` */
export const HIDDEN_KEYS = '(SELECT name_key FROM athlete_overrides WHERE hidden = 1)';

export async function getOverride(db: D1Database, key: string) {
  return one<AthleteOverride>(db, 'SELECT * FROM athlete_overrides WHERE name_key = ?', key);
}

/** Faldir keppendur (lyklar) */
export async function hiddenKeys(db: D1Database): Promise<Set<string>> {
  return new Set((await all<{ name_key: string }>(db, 'SELECT name_key FROM athlete_overrides WHERE hidden = 1')).map((r) => r.name_key));
}

/** Sameinaðar nafnamyndir: lykill → lykill keppandans sem hann er sameinaður við */
export async function mergeMap(db: D1Database): Promise<Map<string, string>> {
  return new Map((await all<{ name_key: string; merge_into: string }>(db, 'SELECT name_key, merge_into FROM athlete_overrides WHERE merge_into IS NOT NULL AND merge_into <> \'\'')).map((r) => [r.name_key, r.merge_into]));
}

/** Nafnamyndir sem sameinaðar hafa verið við þennan keppanda */
export async function mergedFrom(db: D1Database, key: string): Promise<string[]> {
  return (await all<{ name_key: string }>(db, 'SELECT name_key FROM athlete_overrides WHERE merge_into = ? ORDER BY name_key', key)).map((r) => r.name_key);
}

async function upsert(db: D1Database, key: string, fields: Partial<AthleteOverride>, by: string) {
  const cols = Object.keys(fields);
  await run(db,
    `INSERT INTO athlete_overrides (name_key, ${cols.join(', ')}, updated_at, updated_by) VALUES (?, ${cols.map(() => '?').join(', ')}, datetime('now'), ?)
     ON CONFLICT(name_key) DO UPDATE SET ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    key, ...cols.map((c) => (fields as Record<string, unknown>)[c]), by);
}

/** Sameinar keppandann `from` við `into`. Skilar villuboðum eða '' ef allt gekk. */
export async function mergeAthlete(db: D1Database, from: string, into: string, by: string): Promise<string> {
  if (!from || !into) return 'Veldu keppanda til að sameina við.';
  if (from === into) return 'Ekki er hægt að sameina keppanda við sjálfan sig.';
  // Ef `into` er sjálfur sameinaður öðrum er farið alla leið
  const merges = await mergeMap(db);
  let target = into;
  for (let i = 0; i < 10 && merges.has(target); i++) target = merges.get(target)!;
  if (target === from) return 'Þessi keppandi er þegar sameinaður við þann sem er valinn.';
  await upsert(db, from, { merge_into: target }, by);
  // Nafnamyndir sem áður vísuðu á `from` vísa nú á nýja keppandann
  await run(db, "UPDATE athlete_overrides SET merge_into = ?, updated_at = datetime('now'), updated_by = ? WHERE merge_into = ?", target, by, from);
  await run(db, 'UPDATE result_entries SET name_key = ? WHERE name_key = ?', target, from);
  return '';
}

/** Tekur sameiningu til baka: línur sem bera nafnamyndina `from` fá aftur eigin lykil */
export async function unmergeAthlete(db: D1Database, from: string, by: string) {
  const o = await getOverride(db, from);
  if (!o?.merge_into) return;
  const target = o.merge_into;
  await upsert(db, from, { merge_into: null }, by);
  const names = await all<{ name: string }>(db, "SELECT DISTINCT name FROM result_entries WHERE name_key = ? AND kind = 'person'", target);
  for (const { name } of names) {
    if (nameKey(name) === from) await run(db, "UPDATE result_entries SET name_key = ? WHERE name_key = ? AND name = ? AND kind = 'person'", from, target, name);
  }
  await cleanup(db, from);
}

export async function setHidden(db: D1Database, key: string, hidden: boolean, by: string) {
  await upsert(db, key, { hidden: hidden ? 1 : 0 }, by);
  await cleanup(db, key);
}

export async function setDetails(db: D1Database, key: string, d: { club_id: number | null; display_name: string; note: string }, by: string) {
  await upsert(db, key, { club_id: d.club_id, display_name: d.display_name.slice(0, 120), note: d.note.slice(0, 1000) }, by);
  await cleanup(db, key);
}

/** Lína án neinna leiðréttinga er fjarlægð */
async function cleanup(db: D1Database, key: string) {
  await run(db, "DELETE FROM athlete_overrides WHERE name_key = ? AND (merge_into IS NULL OR merge_into = '') AND hidden = 0 AND club_id IS NULL AND display_name = '' AND note = ''", key);
}
