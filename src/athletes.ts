// Leiðréttingar á keppandasíðum (vefumsjón › Keppendur):
// - sameina: nafnamynd (name_key) vísar á annan keppanda; línur í result_entries fá lykil hans
// - fela: keppandasíðan og tenglar á hana birtast ekki á vefnum (nafnið stendur áfram í úrslitunum)
// - félag og birtingarnafn: sýnt á keppandasíðunni í stað þess sem lesið var úr úrslitunum
import { all, one, run } from './lib';
import { nameKey } from './result-entries';
import { keepKey } from './athlete-dupes';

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

/** Sameinar keppandann `from` við `into`. Ef annað nafnið er stytt mynd hins heldur fulla nafnið sér (og slóðin með).
 *  Skilar { error } eða { keep } = lykillinn sem heldur sér. */
export async function mergeAthlete(db: D1Database, from: string, into: string, by: string): Promise<{ error: string; keep: string }> {
  if (!from || !into) return { error: 'Veldu keppanda til að sameina við.', keep: '' };
  if (from === into) return { error: 'Ekki er hægt að sameina keppanda við sjálfan sig.', keep: '' };
  // Ef `into` er sjálfur sameinaður öðrum er farið alla leið
  const merges = await mergeMap(db);
  let target = into;
  for (let i = 0; i < 10 && merges.has(target); i++) target = merges.get(target)!;
  if (target === from) return { error: 'Þessi keppandi er þegar sameinaður við þann sem er valinn.', keep: '' };
  const keep = keepKey(from, target);
  const lose = keep === target ? from : target;
  // Einstaklingaskrá: ólíkar kennitölur þýða ólíka einstaklinga
  const pk = await one<{ id: number; kt_hash: string | null }>(db, 'SELECT id, kt_hash FROM persons WHERE name_key = ?', keep);
  const pl = await one<{ id: number; kt_hash: string | null }>(db, 'SELECT id, kt_hash FROM persons WHERE name_key = ?', lose);
  if (pk?.kt_hash && pl?.kt_hash && pk.kt_hash !== pl.kt_hash) return { error: 'Keppendurnir eru með ólíkar kennitölur og eru því ekki sami einstaklingur.', keep: '' };
  if (pl && !pk) await run(db, "UPDATE persons SET name_key = ?, updated_at = datetime('now') WHERE id = ?", keep, pl.id);
  else if (pl && pk) {
    // Sami einstaklingur skráður tvisvar: skráningar færast á þann sem heldur sér
    await run(db, 'UPDATE meet_athletes SET person_id = ? WHERE person_id = ?', pk.id, pl.id);
    await run(db, 'UPDATE assembly_delegates SET person_id = ? WHERE person_id = ?', pk.id, pl.id);
    if (!pk.kt_hash && pl.kt_hash) await run(db, "UPDATE persons SET kt_hash = (SELECT kt_hash FROM persons WHERE id = ?), kt_enc = (SELECT kt_enc FROM persons WHERE id = ?), birth_date = (SELECT birth_date FROM persons WHERE id = ?) WHERE id = ?", pl.id, pl.id, pl.id, pk.id);
    await run(db, 'DELETE FROM persons WHERE id = ?', pl.id);
  }
  await upsert(db, lose, { merge_into: keep }, by);
  // Fulla nafnið var áður sameinað við stytta nafnið? Það vísar þá ekki lengur neitt
  await run(db, "UPDATE athlete_overrides SET merge_into = NULL WHERE name_key = ?", keep);
  // Nafnamyndir sem áður vísuðu á þann sem víkur vísa nú á þann sem heldur sér
  await run(db, "UPDATE athlete_overrides SET merge_into = ?, updated_at = datetime('now'), updated_by = ? WHERE merge_into = ?", keep, by, lose);
  await run(db, 'UPDATE result_entries SET name_key = ? WHERE name_key = ?', keep, lose);
  // Leiðréttingar (falinn, félag, nafn, athugasemd) fylgja keppandanum ef sá sem heldur sér hefur engar
  const lo = await getOverride(db, lose);
  const ko = await getOverride(db, keep);
  if (lo && (lo.hidden || lo.club_id || lo.display_name || lo.note)) {
    await upsert(db, keep, {
      hidden: ko?.hidden || lo.hidden, club_id: ko?.club_id ?? lo.club_id,
      display_name: ko?.display_name || lo.display_name, note: [ko?.note, lo.note].filter(Boolean).join('\n'),
    }, by);
    await upsert(db, lose, { hidden: 0, club_id: null, display_name: '', note: '' }, by);
  }
  await cleanup(db, keep);
  return { error: '', keep };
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
