// Einstaklingaskrá HSK: kennitölur tengja sama einstakling á mótum, héraðsþingum og keppandasíðum.
// Formenn félaga skrá kennitölur en sjá þær ekki eftir vistun (aðeins fæðingardag); aðeins stjórnendur HSK sjá þær.
import { type Env, type User, all, one, run } from './lib';
import { nameKey } from './result-entries';
import { birthDate, decryptKt, encryptKt, ktEnabled, ktHash, parseKt } from './kennitala';

export type Person = {
  id: number; name: string; name_key: string | null; kt_hash: string | null; kt_enc: string | null; birth_date: string | null;
  no_kt: number; gender: string; club_id: number | null; created_by: string; created_at: string; updated_at: string;
};

/** Aðeins stjórnendur HSK (ekki takmörkuð hlutverk og ekki „Sýn“ sem annað hlutverk) sjá kennitölur */
export const canSeeKt = (u: User | null | undefined) => !!u && u.role === 'admin' && !u.areas;

export async function personLog(db: D1Database, personId: number, who: string, action: string) {
  await run(db, 'INSERT INTO person_log (person_id, who, action) VALUES (?, ?, ?)', personId, who, action);
}

/** Nafnalykill keppanda fyrir nýjan einstakling: sami lykill og í úrslitum nema annar einstaklingur (önnur kennitala) eigi hann */
async function freeNameKey(db: D1Database, name: string, birth: string | null): Promise<string> {
  const key = nameKey(name);
  const taken = await one<{ id: number }>(db, 'SELECT id FROM persons WHERE name_key = ?', key);
  if (!taken) return key;
  const alt = `${key}-${birth?.slice(0, 4) ?? 'x'}`;
  for (let i = 0; ; i++) {
    const k = i ? `${alt}-${i + 1}` : alt;
    if (!(await one(db, 'SELECT id FROM persons WHERE name_key = ?', k))) return k;
  }
}

export type PersonInput = {
  name: string; kt?: string; personId?: number | null; noKt?: boolean; birthDate?: string;
  clubId: number | null; gender?: string;
};

/**
 * Finnur eða stofnar einstakling. Kennitala er skylda; án hennar er leitað eftir nafni í einstaklingaskránni
 * (fyrst í félaginu) og tengt ef nákvæmlega einn finnst. Erlendir (án kennitölu) eru skráðir með fæðingardegi.
 * clubScope: formaður getur aðeins valið einstaklinga í sínu félagi (eða án félags).
 */
export async function resolvePerson(env: Env, p: PersonInput, who: string, clubScope: number | null = null): Promise<{ person?: Person; error?: string }> {
  const db = env.DB;
  const name = p.name.trim();
  if (p.personId) {
    const found = await one<Person>(db, 'SELECT * FROM persons WHERE id = ?', p.personId);
    if (found && (clubScope == null || found.club_id == null || found.club_id === clubScope)) return { person: await fill(db, found, p) };
  }
  if (p.kt && p.kt.trim()) {
    const kt = parseKt(p.kt);
    if (!kt) return { error: `Kennitala ${name ? `${name} ` : ''}er ekki gild (${p.kt.trim()}).` };
    if (!ktEnabled(env.KT_KEY)) return { error: 'Ekki er hægt að vista kennitölur: dulkóðunarlykil (KT_KEY) vantar á vefinn.' };
    const hash = await ktHash(env.KT_KEY, kt);
    const found = await one<Person>(db, 'SELECT * FROM persons WHERE kt_hash = ?', hash);
    if (found) {
      if (found.name.toLowerCase() !== name.toLowerCase()) await personLog(db, found.id, who, `skráð undir nafninu „${name}“`);
      return { person: await fill(db, found, p) };
    }
    // Einstaklingur án kennitölu með sama nafn og fæðingardag (t.d. tengdur eftir nafni áður) fær kennitöluna
    const bd = birthDate(kt);
    const same = await all<Person>(db, 'SELECT * FROM persons WHERE kt_hash IS NULL AND no_kt = 0 AND lower(name) = lower(?) AND (birth_date IS NULL OR birth_date = ?)', name, bd);
    if (same.length === 1) {
      await run(db, `UPDATE persons SET kt_hash = ?, kt_enc = ?, birth_date = ?, updated_at = datetime('now') WHERE id = ?`, hash, await encryptKt(env.KT_KEY, kt), bd, same[0].id);
      await personLog(db, same[0].id, who, 'skráði kennitölu');
      return { person: await fill(db, { ...same[0], kt_hash: hash, birth_date: bd }, p) };
    }
    const r = await run(db, `INSERT INTO persons (name, name_key, kt_hash, kt_enc, birth_date, gender, club_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      name, await freeNameKey(db, name, bd), hash, await encryptKt(env.KT_KEY, kt), bd, p.gender ?? '', p.clubId, who);
    const id = Number(r.meta.last_row_id);
    await personLog(db, id, who, 'skráði kennitölu');
    return { person: (await one<Person>(db, 'SELECT * FROM persons WHERE id = ?', id))! };
  }
  if (p.noKt) {
    const bd = /^\d{4}-\d{2}-\d{2}$/.test(p.birthDate ?? '') ? p.birthDate! : null;
    if (!bd) return { error: `Fæðingardag vantar fyrir ${name} (án íslenskrar kennitölu).` };
    const found = await one<Person>(db, 'SELECT * FROM persons WHERE no_kt = 1 AND lower(name) = lower(?) AND birth_date = ?', name, bd);
    if (found) return { person: await fill(db, found, p) };
    const r = await run(db, `INSERT INTO persons (name, name_key, birth_date, no_kt, gender, club_id, created_by) VALUES (?, ?, ?, 1, ?, ?, ?)`,
      name, await freeNameKey(db, name, bd), bd, p.gender ?? '', p.clubId, who);
    return { person: (await one<Person>(db, 'SELECT * FROM persons WHERE id = ?', Number(r.meta.last_row_id)))! };
  }
  // Engin kennitala: leita að einstaklingnum í gagnagrunninum
  const scope = clubScope ?? p.clubId;
  const inClub = scope != null ? await all<Person>(db, 'SELECT * FROM persons WHERE lower(name) = lower(?) AND club_id = ?', name, scope) : [];
  const anywhere = clubScope == null && inClub.length === 0 ? await all<Person>(db, 'SELECT * FROM persons WHERE lower(name) = lower(?)', name) : [];
  const hits = inClub.length ? inClub : anywhere;
  if (hits.length === 1) return { person: await fill(db, hits[0], p) };
  return { error: hits.length > 1
    ? `Fleiri en einn heitir ${name}. Sláðu inn kennitölu eða veldu rétta einstaklinginn úr leitinni.`
    : `Kennitölu vantar fyrir ${name}. ${name} fannst ekki í einstaklingaskrá HSK.` };
}

/** Fyllir í félag og kyn ef það vantar á einstaklinginn */
async function fill(db: D1Database, person: Person, p: PersonInput): Promise<Person> {
  const club = person.club_id ?? p.clubId ?? null;
  const gender = person.gender || p.gender || '';
  if (club !== person.club_id || gender !== person.gender) {
    await run(db, `UPDATE persons SET club_id = ?, gender = ?, updated_at = datetime('now') WHERE id = ?`, club, gender, person.id);
  }
  return { ...person, club_id: club, gender };
}

/** Kennitala einstaklings í lesanlegu formi. Skráir uppflettinguna. Aðeins fyrir stjórnendur (canSeeKt). */
export async function revealKt(env: Env, person: Person, who: string): Promise<string | null> {
  if (!person.kt_enc || !ktEnabled(env.KT_KEY)) return null;
  const kt = await decryptKt(env.KT_KEY, person.kt_enc);
  if (kt) await personLog(env.DB, person.id, who, 'skoðaði kennitölu');
  return kt;
}

/** Leit í einstaklingaskrá (nafn, fæðingarár, félag). Formaður sér aðeins einstaklinga síns félags. */
export async function searchPersons(db: D1Database, q: string, clubScope: number | null, limit = 12) {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 4);
  if (!words.length || q.trim().length < 2) return [];
  const cond = words.map(() => 'lower(p.name) LIKE ?').join(' AND ');
  return all<{ id: number; name: string; birth_date: string | null; club: string | null; has_kt: number; gender: string }>(db,
    `SELECT p.id, p.name, p.birth_date, c.name AS club, (p.kt_hash IS NOT NULL) AS has_kt, p.gender FROM persons p LEFT JOIN clubs c ON c.id = p.club_id
     WHERE ${cond} ${clubScope != null ? 'AND (p.club_id = ? OR p.club_id IS NULL)' : ''} ORDER BY p.name LIMIT ?`,
    ...words.map((w) => `%${w}%`), ...(clubScope != null ? [clubScope] : []), limit);
}

/** Setur eða breytir kennitölu einstaklings (stjórnandi á keppandasíðu) */
export async function setPersonKt(env: Env, person: Person, input: string, who: string): Promise<string | null> {
  const kt = parseKt(input);
  if (!kt) return 'Kennitalan er ekki gild.';
  if (!ktEnabled(env.KT_KEY)) return 'Ekki er hægt að vista kennitölur: dulkóðunarlykil (KT_KEY) vantar á vefinn.';
  const hash = await ktHash(env.KT_KEY, kt);
  const other = await one<{ id: number; name: string }>(env.DB, 'SELECT id, name FROM persons WHERE kt_hash = ? AND id <> ?', hash, person.id);
  if (other) return `Þessi kennitala er þegar skráð á ${other.name}.`;
  await run(env.DB, `UPDATE persons SET kt_hash = ?, kt_enc = ?, birth_date = ?, no_kt = 0, updated_at = datetime('now') WHERE id = ?`,
    hash, await encryptKt(env.KT_KEY, kt), birthDate(kt), person.id);
  await personLog(env.DB, person.id, who, person.kt_hash ? 'breytti kennitölu' : 'skráði kennitölu');
  return null;
}
