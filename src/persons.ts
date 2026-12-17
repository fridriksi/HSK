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
  name: string; kt?: string; personId?: number | null; personKey?: string; noKt?: boolean; birthDate?: string;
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
  // Keppandi úr úrslitum valinn í leitinni: einstaklingur tengdur keppandasíðunni (kennitala bætist við síðar ef hún er ekki slegin inn)
  if (p.personKey && /^[a-z0-9-]{2,120}$/.test(p.personKey)) {
    const known = await one<Person>(db, 'SELECT * FROM persons WHERE name_key = ?', p.personKey);
    if (known && !(p.kt && p.kt.trim())) return { person: await fill(db, known, p) };
    if (!known && await one(db, "SELECT 1 FROM result_entries WHERE name_key = ? AND kind = 'person' LIMIT 1", p.personKey)) {
      const res = p.kt && p.kt.trim() ? await resolvePerson(env, { ...p, personKey: undefined }, who, clubScope) : null;
      if (res?.error) return res;
      if (res?.person) {
        if (!res.person.name_key || res.person.name_key === nameKey(res.person.name)) {
          await run(db, "UPDATE persons SET name_key = ?, updated_at = datetime('now') WHERE id = ?", p.personKey, res.person.id);
          res.person.name_key = p.personKey;
        }
        return res;
      }
      const r = await run(db, 'INSERT INTO persons (name, name_key, gender, club_id, created_by) VALUES (?, ?, ?, ?, ?)', name, p.personKey, p.gender ?? '', p.clubId, who);
      const id = Number(r.meta.last_row_id);
      await personLog(db, id, who, 'tengdi við keppanda úr úrslitum');
      return { person: (await one<Person>(db, 'SELECT * FROM persons WHERE id = ?', id))! };
    }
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

export type SearchHit = {
  kind: 'person' | 'keppandi'; similar: boolean; id: number | null; key: string | null; name: string;
  birth_date: string | null; club: string | null; has_kt: number; gender: string; last: string | null; born: number | null;
};

/**
 * Leit í einstaklingaskrá (nafn, fæðingardagur, félag) og meðal keppenda í úrslitum sem eru ekki enn í skránni.
 * Líkt nafn (sama föðurnafn og byrjun fornafns, eða sama fornafn og byrjun föðurnafns) er líka sýnt svo réttur einstaklingur sé valinn.
 * Formaður sér aðeins einstaklinga síns félags og keppendur sem hafa keppt fyrir það.
 */
/** SQL-útgáfa af fold(): lágstafir og íslenskir stafir án kommu (SQLite lower() nær aðeins yfir ASCII) */
const FOLD_PAIRS: [string, string][] = [['á', 'a'], ['Á', 'a'], ['é', 'e'], ['É', 'e'], ['í', 'i'], ['Í', 'i'], ['ó', 'o'], ['Ó', 'o'], ['ú', 'u'], ['Ú', 'u'],
  ['ý', 'y'], ['Ý', 'y'], ['ð', 'd'], ['Ð', 'd'], ['þ', 'th'], ['Þ', 'th'], ['æ', 'ae'], ['Æ', 'ae'], ['ö', 'o'], ['Ö', 'o']];
export const foldSql = (col: string) => FOLD_PAIRS.reduce((x, [a, b]) => `replace(${x}, '${a}', '${b}')`, `lower(${col})`);

export async function searchPersons(db: D1Database, q: string, clubScope: number | null, limit = 12): Promise<SearchHit[]> {
  const words = nameKey(q).split('-').filter(Boolean).slice(0, 4);
  if (!words.length || q.trim().length < 2) return [];
  const pkey = "coalesce(p.name_key, '')";
  const exact = words.map(() => `(${pkey} LIKE ? OR ${foldSql('p.name')} LIKE ?)`).join(' AND ');
  const exactArgs = words.flatMap((w) => [`%${w}%`, `%${w}%`]);
  // Líkt nafn: aðeins ef bæði fornafn og föðurnafn eru slegin inn
  const first = words[0], last = words.length > 1 ? words[words.length - 1] : '';
  const simKey = (col: string) => `((${col} LIKE ? AND (${col} LIKE ? OR ${col} LIKE ?)) OR (${col} LIKE ? AND (${col} LIKE ? OR ${col} LIKE ?)))`;
  const simArgs = last ? [`${first.slice(0, 3)}%`, `%-${last}`, `%-${last}-%`, `${first}-%`, `%-${last.slice(0, 5)}%`, `%-${last.slice(0, 5)}%`] : [];
  const scope = clubScope != null ? 'AND (p.club_id = ? OR p.club_id IS NULL)' : '';
  const scopeArgs = clubScope != null ? [clubScope] : [];
  type Row = { id: number; key: string | null; name: string; birth_date: string | null; club: string | null; has_kt: number; gender: string; ex: number };
  const persons = await all<Row>(db,
    `SELECT p.id, p.name_key AS key, p.name, p.birth_date, c.name AS club, (p.kt_hash IS NOT NULL) AS has_kt, p.gender, (${exact}) AS ex
     FROM persons p LEFT JOIN clubs c ON c.id = p.club_id
     WHERE ((${exact})${last ? ` OR ${simKey(pkey)}` : ''}) ${scope} ORDER BY ex DESC, p.name LIMIT ?`,
    ...exactArgs, ...exactArgs, ...simArgs, ...scopeArgs, limit);
  const out: SearchHit[] = persons.map((r) => ({ kind: 'person', similar: !r.ex, id: r.id, key: r.key, name: r.name, birth_date: r.birth_date, club: r.club, has_kt: r.has_kt, gender: r.gender, last: null, born: null }));
  if (out.length >= limit) return out;
  // Keppendur úr úrslitum sem eru ekki enn í einstaklingaskránni (sameinaðar og faldar nafnamyndir ekki með)
  const ekey = 'e.name_key';
  const exactE = words.map(() => `${ekey} LIKE ?`).join(' AND ');
  const exactEArgs = words.map((w) => `%${w}%`);
  type KRow = { key: string; name: string; club: string | null; last: string | null; born: number | null; ex: number };
  const kepp = await all<KRow>(db,
    `SELECT e.name_key AS key, max(e.name) AS name, group_concat(DISTINCT cl.name) AS club, max(r.date) AS last, max(e.born) AS born, (${exactE}) AS ex
     FROM result_entries e JOIN results r ON r.id = e.result_id LEFT JOIN clubs cl ON cl.id = e.club_id
     WHERE e.kind = 'person' AND ((${exactE})${last ? ` OR ${simKey(ekey)}` : ''})
       AND e.name_key NOT IN (SELECT name_key FROM persons WHERE name_key IS NOT NULL)
       AND e.name_key NOT IN (SELECT name_key FROM athlete_overrides WHERE merge_into IS NOT NULL OR hidden = 1)
     GROUP BY e.name_key ${clubScope != null ? 'HAVING sum(e.club_id = ?) > 0' : ''} ORDER BY ex DESC, count(*) DESC LIMIT ?`,
    ...exactEArgs, ...exactEArgs, ...simArgs, ...scopeArgs, limit - out.length);
  for (const k of kepp) out.push({ kind: 'keppandi', similar: !k.ex, id: null, key: k.key, name: k.name, birth_date: null, club: k.club?.split(',')[0] ?? null, has_kt: 0, gender: '', last: k.last, born: k.born });
  // Nákvæm samsvörun fyrst, líkt nafn á eftir
  return out.sort((a, b) => Number(a.similar) - Number(b.similar));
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

/** Sami einstaklingur eftir nafni: nafnalykill eða nafn (óháð há- og lágstöfum) */
const SAME_NAME = '(name_key = ? OR lower(name) = lower(?))';

/** Stofnar einstakling án kennitölu, tengdan keppandasíðu með sama nafni ef hún er til og laus */
export async function createNamedPerson(db: D1Database, name: string, clubId: number | null, who: string, note: string): Promise<number> {
  const key = nameKey(name);
  const free = !(await one(db, 'SELECT id FROM persons WHERE name_key = ?', key));
  const r = await run(db, 'INSERT INTO persons (name, name_key, club_id, created_by) VALUES (?, ?, ?, ?)', name, free ? key : await freeNameKey(db, name, null), clubId, who);
  const id = Number(r.meta.last_row_id);
  await personLog(db, id, who, note);
  return id;
}

/**
 * Tengir eldri þingfulltrúa við einstaklingaskrána eftir nafni, í einni keyrslu.
 * Einn með sama nafn í félaginu: tengt. Enginn með nafnið neins staðar: nýr einstaklingur (án kennitölu).
 * Annars (fleiri en einn, eða aðeins í öðru félagi) er tengingin óviss og bíður yfirferðar starfsmanna.
 */
export async function linkDelegatesByName(db: D1Database, who: string): Promise<{ linked: number; created: number; uncertain: number }> {
  const rows = await all<{ id: number; name: string; club_id: number | null }>(db,
    "SELECT id, trim(name) AS name, club_id FROM assembly_delegates WHERE person_id IS NULL AND trim(name) <> '' ORDER BY id");
  let linked = 0, created = 0, uncertain = 0;
  for (const d of rows) {
    const key = nameKey(d.name);
    const inClub = d.club_id != null ? await all<{ id: number }>(db, `SELECT id FROM persons WHERE ${SAME_NAME} AND club_id = ?`, key, d.name, d.club_id) : [];
    let pid: number | null = inClub.length === 1 ? inClub[0].id : null;
    if (!pid && inClub.length === 0) {
      const anywhere = await all<{ id: number; club_id: number | null }>(db, `SELECT id, club_id FROM persons WHERE ${SAME_NAME}`, key, d.name);
      if (anywhere.length === 0) { pid = await createNamedPerson(db, d.name, d.club_id, who, 'stofnaður úr eldri þingfulltrúaskráningu'); created++; }
      else if (anywhere.length === 1 && (d.club_id == null || anywhere[0].club_id == null)) pid = anywhere[0].id;
    }
    if (pid) { await run(db, 'UPDATE assembly_delegates SET person_id = ? WHERE id = ?', pid, d.id); linked++; }
    else uncertain++;
  }
  return { linked, created, uncertain };
}

export type UncertainLink = {
  name: string; club_id: number | null; club: string | null; ids: string; things: string; n: number;
  candidates: { id: number; name: string; club: string | null; birth_date: string | null; has_kt: number; things: number }[];
};

/** Þingfulltrúar sem eru ekki tengdir einstaklingaskránni, með einstaklingum sem gætu átt við (sama eða líkt nafn) */
export async function uncertainLinks(db: D1Database): Promise<UncertainLink[]> {
  const groups = await all<Omit<UncertainLink, 'candidates'>>(db,
    `SELECT trim(d.name) AS name, d.club_id, cl.name AS club, group_concat(d.id) AS ids, group_concat(DISTINCT a.title) AS things, count(*) AS n
     FROM assembly_delegates d JOIN assemblies a ON a.id = d.assembly_id LEFT JOIN clubs cl ON cl.id = d.club_id
     WHERE d.person_id IS NULL AND trim(d.name) <> '' GROUP BY lower(trim(d.name)), d.club_id ORDER BY trim(d.name) LIMIT 300`);
  const out: UncertainLink[] = [];
  for (const g of groups) {
    const words = nameKey(g.name).split('-').filter(Boolean);
    const first = words[0] ?? '', last = words.length > 1 ? words[words.length - 1] : '';
    const candidates = await all<UncertainLink['candidates'][number]>(db,
      `SELECT p.id, p.name, cl.name AS club, p.birth_date, (p.kt_hash IS NOT NULL) AS has_kt, (SELECT count(*) FROM assembly_delegates x WHERE x.person_id = p.id) AS things
       FROM persons p LEFT JOIN clubs cl ON cl.id = p.club_id
       WHERE p.name_key = ? OR lower(p.name) = lower(?) ${last ? "OR (p.name_key LIKE ? AND (p.name_key LIKE ? OR p.name_key LIKE ?))" : ''}
       ORDER BY (p.club_id IS ?) DESC, p.name LIMIT 8`,
      nameKey(g.name), g.name, ...(last ? [`${first.slice(0, 3)}%`, `%-${last}`, `%-${last}-%`] : []), g.club_id);
    out.push({ ...g, candidates });
  }
  return out;
}

const lowKey = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Sameinar `drop` inn í `keep`: hlutverk, mót, þing, tengiliðir, notandi, viðurkenningar og saga flytjast; nafn `drop` verður annar ritháttur.
 *  Eina sameiningarleiðin fyrir einstaklinga: bæði einstaklingaskrá og sameining keppenda nota hana. */
export async function mergePersons(db: D1Database, keepId: number, dropId: number, by: string): Promise<string | null> {
  type Full = { id: number; name: string; email: string; phone: string; address: string; note: string; club_id: number | null; birth_date: string | null; gender: string; name_key: string | null; kt_hash: string | null; kt_enc: string | null; no_kt: number; contact_manual: number };
  if (keepId === dropId) return 'Veldu tvo ólíka einstaklinga.';
  const keep = await one<Full>(db, 'SELECT * FROM persons WHERE id = ?', keepId);
  const drop = await one<Full>(db, 'SELECT * FROM persons WHERE id = ?', dropId);
  if (!keep || !drop) return 'Einstaklingur fannst ekki.';
  if (keep.kt_hash && drop.kt_hash && keep.kt_hash !== drop.kt_hash) return 'Ólíkar kennitölur: þetta eru ekki sami einstaklingur.';
  if (keep.name_key && drop.name_key && keep.name_key !== drop.name_key) return 'Báðir eru tengdir ólíkum keppendum. Sameinaðu keppendurna fyrst undir Keppendur.';
  const pick = <K extends keyof Full>(k: K) => (keep[k] !== null && keep[k] !== '' ? keep[k] : drop[k]);
  const note = [keep.note, drop.note].filter(Boolean).join('\n');
  const stmts = [
    db.prepare('UPDATE persons SET kt_hash = NULL, name_key = NULL WHERE id = ?').bind(dropId),
    db.prepare(`UPDATE persons SET email = ?, phone = ?, address = ?, note = ?, club_id = ?, birth_date = ?, gender = ?, name_key = ?, kt_hash = ?, kt_enc = ?, no_kt = ?,
      contact_manual = ?, updated_at = datetime('now') WHERE id = ?`).bind(pick('email'), pick('phone'), pick('address'), note, pick('club_id'), pick('birth_date'), pick('gender'),
      pick('name_key'), pick('kt_hash'), keep.kt_hash ? keep.kt_enc : drop.kt_enc, keep.kt_hash ? keep.no_kt : drop.kt_hash ? 0 : Math.max(keep.no_kt, drop.no_kt), Math.max(keep.contact_manual, drop.contact_manual), keepId),
    ...['person_roles', 'meet_athletes', 'assembly_delegates', 'contacts', 'users', 'person_log', 'person_honors', 'person_aliases'].map((t) => db.prepare(`UPDATE ${t} SET person_id = ? WHERE person_id = ?`).bind(keepId, dropId)),
    // Höfnuð nöfn: sama nafn hjá báðum má ekki tvítaka lykilinn (name, person_id)
    db.prepare('UPDATE OR IGNORE person_name_rejects SET person_id = ? WHERE person_id = ?').bind(keepId, dropId),
    db.prepare('DELETE FROM person_not_dupes WHERE a = ? OR b = ?').bind(dropId, dropId),
    db.prepare('DELETE FROM persons WHERE id = ?').bind(dropId),
    // Sama hlutverk tvisvar eftir sameiningu: elsta línan heldur sér
    db.prepare(`DELETE FROM person_roles WHERE person_id = ?1 AND id NOT IN (SELECT min(id) FROM person_roles WHERE person_id = ?1
      GROUP BY coalesce(committee_id, 0), coalesce(club_id, 0), source, lower(role), current, coalesce(year, 0), coalesce(ended_at, ''))`).bind(keepId),
    db.prepare('INSERT INTO person_log (person_id, who, action) VALUES (?, ?, ?)').bind(keepId, by, `sameinaði við ${drop.name} (nr. ${dropId})`),
  ];
  if (lowKey(drop.name) !== lowKey(keep.name)) stmts.push(db.prepare('INSERT OR REPLACE INTO person_aliases (name, person_id) VALUES (?, ?)').bind(lowKey(drop.name), keepId));
  await db.batch(stmts);
  return null;
}
