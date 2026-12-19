// Einingapróf án vafra (sbr. mál #13 á GitHub):
//  - sameining einstaklinga og keppenda: allar migrations keyra í minnisgrunni (node:sqlite) með D1-líki og ekkert tapast;
//  - rofar í Master loka öllum slóðum hlutans (einstaklingaskrá, CSV, ársreikningar);
//  - innskráning með Google og Microsoft les íslensk nöfn rétt úr id_token.
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { mergeAthlete } from '../src/athletes';
import { mergePersons } from '../src/persons';
import { featureForPath } from '../src/features';
import { garbledName, jwtPayload } from '../src/auth';

function d1(sqlite: DatabaseSync): D1Database {
  const conv = (v: unknown) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v);
  const stmt = (sql: string, params: unknown[] = []) => ({
    bind: (...p: unknown[]) => stmt(sql, p.map(conv)),
    first: async <T>() => (sqlite.prepare(sql).get(...(params as never[])) as T) ?? null,
    all: async <T>() => ({ results: sqlite.prepare(sql).all(...(params as never[])) as T[], success: true, meta: {} }),
    run: async () => { const r = sqlite.prepare(sql).run(...(params as never[])); return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
  });
  return {
    prepare: (sql: string) => stmt(sql),
    batch: async (list: ReturnType<typeof stmt>[]) => {
      sqlite.exec('BEGIN');
      try { const out = []; for (const s of list) out.push(await s.run()); sqlite.exec('COMMIT'); return out; } catch (e) { sqlite.exec('ROLLBACK'); throw e; }
    },
    exec: async (sql: string) => { sqlite.exec(sql); return { count: 0, duration: 0 }; },
  } as unknown as D1Database;
}

let failed = 0;
const ok = (cond: unknown, msg: string) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failed++; };

function freshDb() {
  const sqlite = new DatabaseSync(':memory:');
  for (const f of readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort()) sqlite.exec(readFileSync('migrations/' + f, 'utf8'));
  sqlite.exec('PRAGMA foreign_keys = ON');
  return { sqlite, db: d1(sqlite) };
}

/** Tveir einstaklingar, hvor með sína nafnamynd í úrslitum, og öll gögn sem geta fylgt einstaklingi */
function seed(sqlite: DatabaseSync) {
  const ins = (sql: string, ...p: (string | number | null)[]) => Number(sqlite.prepare(sql).run(...p).lastInsertRowid);
  const keep = ins("INSERT INTO persons (name, name_key, created_by) VALUES ('Jón Jónsson', 'jon jonsson', 'próf')");
  const lose = ins("INSERT INTO persons (name, name_key, created_by) VALUES ('Jón Jónss.', 'jon jonss', 'próf')");
  ins("INSERT INTO person_roles (person_id, org, role, source) VALUES (?, 'Stjórn HSK', 'Formaður', 'handskráð')", lose);
  ins("INSERT INTO person_honors (person_id, title) VALUES (?, 'Starfsmerki HSK')", lose);
  ins("INSERT INTO person_aliases (name, person_id) VALUES ('jón j.', ?)", lose);
  ins("INSERT INTO person_log (person_id, who, action) VALUES (?, 'próf', 'stofnaði')", lose);
  ins("INSERT INTO person_name_rejects (name, person_id) VALUES ('jón jónsson yngri', ?)", lose);
  const contact = ins("INSERT INTO contacts (email, name, person_id) VALUES ('jon@example.is', 'Jón', ?)", lose);
  const user = ins("INSERT INTO users (email, name, role, person_id) VALUES ('jon.notandi@example.is', 'Jón', 'editor', ?)", lose);
  return { keep, lose, contact, user };
}

const count = (s: DatabaseSync, sql: string, ...p: (string | number)[]) => Number((s.prepare(sql).get(...p) as { n: number }).n);

// 1. Sameining undir Keppendur: báðar nafnamyndir eiga færslu í einstaklingaskrá
{
  const { sqlite, db } = freshDb();
  const s = seed(sqlite);
  const r = await mergeAthlete(db, 'jon jonss', 'jon jonsson', 'próf');
  ok(!r.error, `Keppendur sameinaðir (${r.error || 'engin villa'})`);
  const keepId = (sqlite.prepare("SELECT id FROM persons WHERE name_key = ?").get(r.keep) as { id: number } | undefined)?.id;
  ok(keepId === s.keep, 'Einstaklingurinn sem heldur sér ber nafnalykilinn');
  ok(count(sqlite, 'SELECT count(*) n FROM persons') === 1, 'Aðeins einn einstaklingur eftir');
  ok(count(sqlite, 'SELECT count(*) n FROM person_roles WHERE person_id = ?', s.keep) === 1, 'Hlutverk í stjórn fylgir');
  ok(count(sqlite, 'SELECT count(*) n FROM person_honors WHERE person_id = ?', s.keep) === 1, 'Viðurkenning fylgir');
  ok(count(sqlite, "SELECT count(*) n FROM person_aliases WHERE person_id = ? AND name = 'jón j.'", s.keep) === 1, 'Annar ritháttur fylgir');
  ok(count(sqlite, "SELECT count(*) n FROM person_log WHERE person_id = ? AND action = 'stofnaði'", s.keep) === 1, 'Skráningarsaga fylgir');
  ok(count(sqlite, "SELECT count(*) n FROM person_log WHERE person_id = ? AND action LIKE 'sameinaði%'", s.keep) === 1, 'Sameiningin er skráð í sögu');
  ok(count(sqlite, 'SELECT count(*) n FROM person_name_rejects WHERE person_id = ?', s.keep) === 1, 'Höfnuð nöfn fylgja');
  ok(count(sqlite, 'SELECT count(*) n FROM contacts WHERE id = ? AND person_id = ?', s.contact, s.keep) === 1, 'Tengiliður í Samskiptum fylgir');
  ok(count(sqlite, 'SELECT count(*) n FROM users WHERE id = ? AND person_id = ?', s.user, s.keep) === 1, 'Notandareikningur fylgir');
}

// 2. Ólíkar kennitölur: ekkert sameinað og ekkert tapast
{
  const { sqlite, db } = freshDb();
  const s = seed(sqlite);
  sqlite.prepare("UPDATE persons SET kt_hash = 'a' WHERE id = ?").run(s.keep);
  sqlite.prepare("UPDATE persons SET kt_hash = 'b' WHERE id = ?").run(s.lose);
  const r = await mergeAthlete(db, 'jon jonss', 'jon jonsson', 'próf');
  ok(!!r.error, 'Ólíkar kennitölur stöðva sameiningu');
  ok(count(sqlite, 'SELECT count(*) n FROM persons') === 2 && count(sqlite, "SELECT count(*) n FROM persons WHERE name_key = 'jon jonss'") === 1, 'Báðir einstaklingar óbreyttir');
}

// 3. Sameining í einstaklingaskrá flytur notanda
{
  const { sqlite, db } = freshDb();
  const s = seed(sqlite);
  sqlite.prepare('UPDATE persons SET name_key = NULL WHERE id = ?').run(s.lose);
  const err = await mergePersons(db, s.keep, s.lose, 'próf');
  ok(!err, `Einstaklingar sameinaðir (${err || 'engin villa'})`);
  ok(count(sqlite, 'SELECT count(*) n FROM users WHERE id = ? AND person_id = ?', s.user, s.keep) === 1, 'Notandi tengist þeim sem heldur sér');
}

// 4. Rofar: hver slóð tilheyrir réttum hluta
{
  const f = (p: string) => featureForPath(p)?.key;
  ok(f('/einstaklingar') === 'einstaklingar' && f('/einstaklingar/12') === 'einstaklingar' && f('/einstaklingar.csv') === 'einstaklingar', 'Einstaklingaskrá og CSV-útflutningur lokast með rofanum');
  ok(f('/einstaklingar.json') === undefined, 'Nafnaleit (/einstaklingar.json) er utan rofans, því úrslit, met og mót nota hana');
  ok(f('/keppendur') === 'keppendur' && f('/keppendur-tviskraning') === 'keppendur', 'Keppendur lokast með sínum rofa');
  ok(f('/skjal/arsreikningar/3/2025/reikningur.pdf') === 'skil', 'Niðurhal ársreikninga lokast með rofanum fyrir Skil');
}

// 5. Íslensk nöfn úr id_token (Google og Microsoft)
{
  const b64url = (o: unknown) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const name = 'Jón Ólafur Þórðarson';
  const token = `x.${b64url({ email: 'jon@example.is', name })}.y`;
  ok(jwtPayload(token).name === name, 'id_token: „Jón Ólafur Þórðarson“ helst óskemmt');
  ok(garbledName(name) === 'JÃ³n Ã\u0093lafur Ã\u009eÃ³rÃ°arson', 'Skemmda nafnið þekkist, svo það lagast við næstu innskráningu');
}

console.log(failed ? `${failed} próf mistókust` : 'Öll einingapróf stóðust');
if (failed) process.exit(1);
