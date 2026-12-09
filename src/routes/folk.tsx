// Einstaklingaskrá, viðbætur: staða stjórna (áminning um aðalfund), tvítekningar og sameining,
// heiðursviðurkenningar og stórafmæli. Aðeins starfsfólk HSK (sama og Einstaklingaskrá).
import type { Context, Hono } from 'hono';
import type { Child } from 'hono/jsx';
import { type AppEnv, all, one, run } from '../lib';
import { dmy as dmyKt } from '../kennitala';
import { catalogueRows } from '../record-rows';
import { athleteParts } from '../result-entries';
import { linkNames, lowName, sagaItems, type SagaItem } from '../saga-index';

type PageFn = (c: Context<AppEnv>, title: string, active: string, body: Child, opts?: { error?: string; status?: number }) => Promise<Response>;
type Guard = (c: Context<AppEnv>) => Response | null;

const low = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const fold = (s: string) => low(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ð/g, 'd').replace(/þ/g, 'th').replace(/æ/g, 'ae').replace(/ö/g, 'o').replace(/[.,]/g, '');
const digits = (s: string) => s.replace(/\D/g, '');
const who = (c: Context<AppEnv>) => c.get('user')!.name || c.get('user')!.email;

/** Flipar efst á síðum Einstaklingaskrár */
export function PeopleTabs({ on }: { on: string }) {
  const tabs: [string, string][] = [['', 'Einstaklingar'], ['stjornir', 'Staða stjórna'], ['tvitekningar', 'Tvítekningar'], ['samkeyrsla', 'Saga og met'], ['afmaeli', 'Afmæli og viðurkenningar']];
  return <nav class="subtabs">{tabs.map(([k, l]) => <a href={`/stjorn/einstaklingar${k ? '/' + k : ''}`} class={on === k ? 'on' : undefined} aria-current={on === k ? 'page' : undefined}>{l}</a>)}</nav>;
}

// ---------- Staða stjórna ----------
// Stjórn telst uppfærð ef aðalfundur („Stjórn kjörin“) var á síðustu 13 mánuðum
const STALE_DAYS = 395;
export type BoardState = { id: number; name: string; board_date: string | null; members: number; changed: string | null; state: 'ok' | 'gamalt' | 'vantar' };

export async function boardStates(db: D1Database, table: 'clubs' | 'committees'): Promise<BoardState[]> {
  const col = table === 'clubs' ? 'club_id' : 'committee_id';
  const rows = await all<Omit<BoardState, 'state'>>(db,
    `SELECT t.id, t.name, t.board_date,
       (SELECT count(*) FROM person_roles r WHERE r.${col} = t.id AND r.current = 1) AS members,
       (SELECT max(coalesce(r.changed_at, r.started_at)) FROM person_roles r WHERE r.${col} = t.id AND r.source <> 'skjal') AS changed
     FROM ${table} t ORDER BY ${table === 'clubs' ? 't.name' : 't.sort, t.name'}`);
  const now = Date.now();
  return rows.map((r) => ({ ...r, state: !r.board_date ? 'vantar' : (now - Date.parse(r.board_date + 'T12:00:00Z')) / 86400000 > STALE_DAYS ? 'gamalt' : 'ok' }));
}

/** Fjöldi félaga sem hafa ekki uppfært stjórn eftir aðalfund síðustu 13 mánuði (fyrir yfirlitið) */
export async function staleBoards(db: D1Database): Promise<number> {
  return (await boardStates(db, 'clubs')).filter((r) => r.state !== 'ok').length;
}

/** Fyrir félagsaðgang: þarf félagið að uppfæra stjórnina? */
export async function clubBoardDue(db: D1Database, clubId: number): Promise<BoardState['state'] | null> {
  const r = (await boardStates(db, 'clubs')).find((x) => x.id === clubId);
  return r && r.state !== 'ok' ? r.state : null;
}

const STATE_PILL: Record<BoardState['state'], [string, string]> = { ok: ['published', 'Uppfærð'], gamalt: ['pending', 'Komin á tíma'], vantar: ['', 'Dagsetning vantar'] };

// ---------- Stórafmæli ----------
export type Birthday = { id: number; name: string; birth_date: string; next: string; age: number; days: number; club: string | null; roles: number };

/** Stórafmæli (30, 40, 50 … ára, og 5 ára bil frá fimmtugu) á næstu `days` dögum */
export async function upcomingBirthdays(db: D1Database, days = 60): Promise<Birthday[]> {
  const rows = await all<{ id: number; name: string; birth_date: string; club: string | null; roles: number }>(db,
    `SELECT p.id, p.name, p.birth_date, cl.name AS club, (SELECT count(*) FROM person_roles r WHERE r.person_id = p.id) AS roles
     FROM persons p LEFT JOIN clubs cl ON cl.id = p.club_id WHERE p.birth_date IS NOT NULL AND p.birth_date <> ''`);
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const out: Birthday[] = [];
  for (const r of rows) {
    const [y, m, d] = r.birth_date.split('-').map(Number);
    if (!y || !m || !d) continue;
    let next = new Date(Date.UTC(today.getUTCFullYear(), m - 1, d));
    if (next < today) next = new Date(Date.UTC(today.getUTCFullYear() + 1, m - 1, d));
    const until = Math.round((next.getTime() - today.getTime()) / 86400000);
    const age = next.getUTCFullYear() - y;
    const big = age >= 30 && (age % 10 === 0 || (age >= 50 && age % 5 === 0));
    if (until <= days && big) out.push({ ...r, next: next.toISOString().slice(0, 10), age, days: until });
  }
  return out.sort((a, b) => a.days - b.days || a.name.localeCompare(b.name, 'is'));
}

export const HONOR_SUGGESTIONS = ['Gullmerki HSK', 'Silfurmerki HSK', 'Starfsmerki HSK', 'Heiðursfélagi HSK', 'Gullmerki UMFÍ', 'Starfsmerki UMFÍ', 'Heiðursfélagi UMFÍ', 'Gullmerki ÍSÍ', 'Heiðurskross ÍSÍ', 'Íþróttamaður HSK'];

// ---------- Tvítekningar ----------
type Cand = { id: number; name: string; email: string; phone: string; kt_hash: string | null; name_key: string | null; birth_date: string | null; club: string | null; roles: number; meets: number };
type Pair = { a: Cand; b: Cand; why: string[] };

async function duplicatePairs(db: D1Database): Promise<Pair[]> {
  const people = await all<Cand>(db,
    `SELECT p.id, p.name, p.email, p.phone, p.kt_hash, p.name_key, p.birth_date, cl.name AS club,
       (SELECT count(*) FROM person_roles r WHERE r.person_id = p.id) AS roles, (SELECT count(*) FROM meet_athletes a WHERE a.person_id = p.id) AS meets
     FROM persons p LEFT JOIN clubs cl ON cl.id = p.club_id`);
  const skip = new Set((await all<{ a: number; b: number }>(db, 'SELECT a, b FROM person_not_dupes')).map((x) => `${x.a}|${x.b}`));
  const byId = new Map(people.map((p) => [p.id, p]));
  const pairs = new Map<string, Pair>();
  const group = (reason: string, key: (p: Cand) => string, fits: (a: Cand, b: Cand) => boolean = () => true) => {
    const map = new Map<string, number[]>();
    for (const p of people) { const k = key(p); if (k) map.set(k, [...(map.get(k) ?? []), p.id]); }
    for (const ids of map.values()) {
      if (ids.length < 2 || ids.length > 4) continue; // stærri hópar eru sameiginleg netföng eða símar félaga, ekki tvítekningar
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
        const [x, y] = ids[i] < ids[j] ? [ids[i], ids[j]] : [ids[j], ids[i]];
        const a = byId.get(x)!, b = byId.get(y)!;
        if (skip.has(`${x}|${y}`) || !fits(a, b)) continue;
        if (a.kt_hash && b.kt_hash) continue; // báðir með kennitölu: ólíkir einstaklingar
        if (a.birth_date && b.birth_date && a.birth_date !== b.birth_date) continue;
        const pr = pairs.get(`${x}|${y}`) ?? pairs.set(`${x}|${y}`, { a, b, why: [] }).get(`${x}|${y}`)!;
        if (!pr.why.includes(reason)) pr.why.push(reason);
      }
    }
  };
  group('Sama nafn', (p) => low(p.name));
  group('Líkt nafn', (p) => fold(p.name));
  // „Þorsteinn T. Ragnarsson“ og „Þorsteinn Theodór Ragnarsson“, eða millinafn aðeins í öðru: millinöfnin verða að passa saman
  const middle = (p: Cand) => fold(p.name).split(' ').slice(1, -1);
  const middlesFit = (a: Cand, b: Cand) => {
    const x = middle(a), y = middle(b);
    if (!x.length || !y.length) return true;
    return x.length === y.length && x.every((w, i) => w[0] === y[i][0] && (w.length === 1 || y[i].length === 1 || w === y[i]));
  };
  group('Sama fornafn og eftirnafn', (p) => { const w = fold(p.name).split(' '); return w.length >= 2 ? `${w[0]} ${w[w.length - 1]}` : ''; }, middlesFit);
  group('Sama netfang', (p) => p.email.toLowerCase());
  group('Sami sími', (p) => digits(p.phone).length >= 7 ? digits(p.phone).slice(-7) : '');
  // Fyrri tveir hóparnir skarast: „Líkt nafn“ bætir engu við ef nafnið er eins
  for (const p of pairs.values()) if (p.why.includes('Sama nafn')) p.why = p.why.filter((w) => w !== 'Líkt nafn');
  // Hálfnöfn eins og „Sama fornafn og eftirnafn“ ein og sér eru veik vísbending: sýnd síðast
  const weight = (p: Pair) => p.why.length + (p.why.includes('Sama nafn') ? 2 : 0) + (p.why.includes('Sama netfang') ? 1 : 0);
  // Sameiginlegt netfang eða sími (oft netfang félags) telst aðeins vísbending ef fornafn eða eftirnafn er líka eins
  const nameHint = (p: Pair) => p.why.some((w) => w.includes('nafn') && w !== 'Sama netfang');
  const sharePart = (p: Pair) => { const x = fold(p.a.name).split(' '), y = fold(p.b.name).split(' '); return x[0] === y[0] || x[x.length - 1] === y[y.length - 1]; };
  return [...pairs.values()].filter((p) => nameHint(p) || sharePart(p))
    .sort((x, y) => weight(y) - weight(x) || x.a.name.localeCompare(y.a.name, 'is'));
}

/** Sameinar `drop` inn í `keep`: hlutverk, mót, þing, tengiliðir, viðurkenningar og saga flytjast; nafn `drop` verður annar ritháttur */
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
    ...['person_roles', 'meet_athletes', 'assembly_delegates', 'contacts', 'person_log', 'person_honors', 'person_aliases'].map((t) => db.prepare(`UPDATE ${t} SET person_id = ? WHERE person_id = ?`).bind(keepId, dropId)),
    db.prepare('DELETE FROM person_not_dupes WHERE a = ? OR b = ?').bind(dropId, dropId),
    db.prepare('DELETE FROM persons WHERE id = ?').bind(dropId),
    // Sama hlutverk tvisvar eftir sameiningu: elsta línan heldur sér
    db.prepare(`DELETE FROM person_roles WHERE person_id = ?1 AND id NOT IN (SELECT min(id) FROM person_roles WHERE person_id = ?1
      GROUP BY coalesce(committee_id, 0), coalesce(club_id, 0), source, lower(role), current, coalesce(year, 0), coalesce(ended_at, ''))`).bind(keepId),
    db.prepare('INSERT INTO person_log (person_id, who, action) VALUES (?, ?, ?)').bind(keepId, by, `sameinaði við ${drop.name} (nr. ${dropId})`),
  ];
  if (low(drop.name) !== low(keep.name)) stmts.push(db.prepare('INSERT OR REPLACE INTO person_aliases (name, person_id) VALUES (?, ?)').bind(low(drop.name), keepId));
  await db.batch(stmts);
  return null;
}

const richness = (p: Cand) => (p.kt_hash ? 4 : 0) + (p.name_key ? 2 : 0) + p.roles + (p.email ? 1 : 0) + p.meets;

/** Öll nöfn í sögutöflum og HSK metum, með því sem þau tengjast */
async function sourceNames(env: AppEnv['Bindings']) {
  const saga = await sagaItems(env.DB);
  const recs = new Map<string, { name: string; n: number; events: Set<string> }>();
  for (const r of await catalogueRows(env)) {
    if (!r.athlete) continue;
    for (const x of athleteParts(r.athlete)) if (typeof x !== 'string') {
      const k = lowName(x.name);
      const e = recs.get(k) ?? recs.set(k, { name: x.name, n: 0, events: new Set() }).get(k)!;
      e.n++; e.events.add(r.event);
    }
  }
  const bySaga = new Map<string, { name: string; items: SagaItem[]; born: number | null }>();
  for (const it of saga) {
    const k = lowName(it.name);
    const e = bySaga.get(k) ?? bySaga.set(k, { name: it.name, items: [], born: it.born ?? null }).get(k)!;
    e.items.push(it);
  }
  return { bySaga, recs };
}

export function registerFolk(app: Hono<AppEnv>, page: PageFn, staffOnly: Guard) {
  app.get('/einstaklingar/samkeyrsla', async (c) => {
    const deny = staffOnly(c); if (deny) return deny;
    const db = c.env.DB;
    const { bySaga, recs } = await sourceNames(c.env);
    // Sögunöfn fyrst (viðurkenningar o.fl.), svo nöfn methafa
    const names = [...[...bySaga.values()].map((e) => ({ name: e.name, born: e.born })), ...[...recs.values()].filter((r) => !bySaga.has(lowName(r.name))).map((r) => ({ name: r.name, born: null }))];
    const { links, suggestions, persons } = await linkNames(db, names);
    const byId = new Map(persons.map((p) => [p.id, p]));
    const where = (k: string) => {
      const s = bySaga.get(k), r = recs.get(k);
      const parts: string[] = [];
      if (s) parts.push(s.items.map((i) => `${i.title}${i.year ? ` ${i.year}` : ''}`).join(', '));
      if (r) parts.push(`HSK met: ${r.n} (${[...r.events].slice(0, 3).join(', ')}${r.events.size > 3 ? ' …' : ''})`);
      return parts.join(' · ');
    };
    const sugg = [...suggestions.entries()].sort((a, b) => Number(!bySaga.has(a[0])) - Number(!bySaga.has(b[0])) || a[0].localeCompare(b[0], 'is'));
    const auto = [...links.entries()].filter(([, l]) => l.auto).sort((a, b) => a[0].localeCompare(b[0], 'is'));
    const confirmed = [...links.values()].filter((l) => !l.auto).length;
    const display = (k: string) => bySaga.get(k)?.name ?? recs.get(k)?.name ?? k;
    const btns = (k: string, pid: number, link: boolean) => <>
      {link && <form method="post" action="/stjorn/einstaklingar/samkeyrsla/tengja" class="inline"><input type="hidden" name="name" value={k} /><input type="hidden" name="person" value={String(pid)} /><button class="btn small">Tengja</button></form>}{' '}
      <form method="post" action="/stjorn/einstaklingar/samkeyrsla/hafna" class="inline"><input type="hidden" name="name" value={k} /><input type="hidden" name="person" value={String(pid)} /><button class="btn small ghost">Ekki sami</button></form>
    </>;
    return page(c, 'Saga og met', 'einstaklingar', <>
      <h1>Saga og met</h1>
      <PeopleTabs on="samkeyrsla" />
      <p class="lead">Nöfn úr sögu HSK (íþróttamenn, sleifar- og skjaldarhafar, matmenn, Berþóra og heiðursviðurkenningar) og úr HSK metum, pöruð við Einstaklingaskrá.
        Sama nafn tengist sjálfkrafa. Líkt nafn, t.d. „Lárus Ingi Friðfinnsson“ og „Lárus Ingi Friðfinns Bjarnason“, þarf að staðfesta með <strong>Tengja</strong>. Tengt efni birtist á spjaldi einstaklingsins og í ferli hans.</p>
      <p class="muted">{sugg.length} tillögur bíða · {auto.length} tengd sjálfkrafa eftir sama nafni · {confirmed} staðfest</p>
      <h2>Tillögur</h2>
      {sugg.length ? <table class="tbl dup-tbl" data-no-sort>
        <thead><tr><th>Nafn í sögu eða metum</th><th>Hvar</th><th>Einstaklingur í skránni</th></tr></thead>
        <tbody>{sugg.map(([k, cands]) => <tr>
          <td><strong>{display(k)}</strong>{bySaga.get(k)?.born && <small class="muted block">f. {bySaga.get(k)!.born}</small>}</td>
          <td>{where(k)}</td>
          <td>{cands.map((p) => <div class="match-row"><span><a href={`/stjorn/einstaklingar/${p.id}`}>{p.name}</a>{p.birth_date && <small class="muted"> · f. {dmyKt(p.birth_date)}</small>}</span><span class="nowrap">{btns(k, p.id, true)}</span></div>)}</td>
        </tr>)}</tbody>
      </table> : <p class="muted">Engar tillögur bíða.</p>}
      <details class="acc">
        <summary>Tengt sjálfkrafa eftir sama nafni ({auto.length})</summary>
        <div class="acc-body">
          <p class="help">Ef nafnið á við annan einstakling með sama nafni, smelltu á <strong>Ekki sami</strong>.</p>
          <table class="tbl" data-no-sort>
            <thead><tr><th>Nafn</th><th>Hvar</th><th>Einstaklingur</th><th></th></tr></thead>
            <tbody>{auto.map(([k, l]) => <tr><td>{display(k)}</td><td>{where(k)}</td><td><a href={`/stjorn/einstaklingar/${l.personId}`}>{byId.get(l.personId)?.name}</a></td><td class="nowrap">{btns(k, l.personId, false)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </>);
  });

  app.post('/einstaklingar/samkeyrsla/:act{tengja|hafna}', async (c) => {
    const deny = staffOnly(c); if (deny) return deny;
    const f = await c.req.formData();
    const name = lowName(String(f.get('name') ?? '')).slice(0, 200);
    const pid = Number(f.get('person'));
    const person = pid ? await one<{ id: number; name: string }>(c.env.DB, 'SELECT id, name FROM persons WHERE id = ?', pid) : null;
    if (!name || !person) return c.redirect('/stjorn/einstaklingar/samkeyrsla');
    if (c.req.param('act') === 'tengja') {
      await run(c.env.DB, 'INSERT OR REPLACE INTO person_aliases (name, person_id) VALUES (?, ?)', name, pid);
      await run(c.env.DB, 'DELETE FROM person_name_rejects WHERE name = ? AND person_id = ?', name, pid);
      await run(c.env.DB, 'INSERT INTO person_log (person_id, who, action) VALUES (?, ?, ?)', pid, who(c), `tengdi nafnið „${name}“ úr sögu eða metum`);
    } else {
      await run(c.env.DB, 'INSERT OR IGNORE INTO person_name_rejects (name, person_id) VALUES (?, ?)', name, pid);
      await run(c.env.DB, 'DELETE FROM person_aliases WHERE name = ? AND person_id = ?', name, pid);
    }
    return c.redirect('/stjorn/einstaklingar/samkeyrsla');
  });

  app.get('/einstaklingar/stjornir', async (c) => {
    const deny = staffOnly(c); if (deny) return deny;
    const [clubs, committees] = await Promise.all([boardStates(c.env.DB, 'clubs'), boardStates(c.env.DB, 'committees')]);
    const due = clubs.filter((r) => r.state !== 'ok').length;
    const table = (rows: BoardState[], href: string, dateLabel: string) => (
      <table class="tbl">
        <thead><tr><th>Heiti</th><th>{dateLabel}</th><th>Í stjórn</th><th>Síðast breytt</th><th>Staða</th></tr></thead>
        <tbody>{rows.map((r) => <tr>
          <td><a href={`${href}/${r.id}`}>{r.name}</a></td>
          <td data-sort={r.board_date ?? ''}>{r.board_date ? dmyKt(r.board_date) : '—'}</td>
          <td>{r.members}</td>
          <td data-sort={r.changed ?? ''}>{r.changed ? dmyKt(r.changed.slice(0, 10)) : '—'}</td>
          <td><span class={`pill ${STATE_PILL[r.state][0]}`}>{STATE_PILL[r.state][1]}</span></td>
        </tr>)}</tbody>
      </table>
    );
    return page(c, 'Staða stjórna', 'einstaklingar', <>
      <h1>Staða stjórna</h1>
      <PeopleTabs on="stjornir" />
      <p class="lead">Hvenær stjórnir aðildarfélaga voru síðast kjörnar. Félög skrá dagsetningu aðalfundar í reitinn <strong>Stjórn kjörin</strong> þegar þau uppfæra stjórnina.
        Hún verður upphafsdagur nýrra og lokadagur fyrri stjórnarmanna í Einstaklingaskrá. Stjórn sem var kjörin fyrir meira en 13 mánuðum er komin á tíma.</p>
      <p class="muted">{due ? `${due} af ${clubs.length} félögum þurfa að uppfæra stjórnina eða skrá dagsetningu aðalfundar.` : 'Öll félög hafa uppfært stjórnina síðustu 13 mánuði.'}</p>
      <h2>Aðildarfélög</h2>
      {table(clubs, '/stjorn/felog', 'Stjórn kjörin')}
      <h2>Stjórn, nefndir og ráð HSK</h2>
      {table(committees, '/stjorn/nefndir', 'Skipuð')}
    </>);
  });

  app.get('/einstaklingar/tvitekningar', async (c) => {
    const deny = staffOnly(c); if (deny) return deny;
    const pairs = await duplicatePairs(c.env.DB);
    const err = c.req.query('villa');
    const cell = (p: Cand, keep: boolean, n: number) => (
      <td>
        <label class="check"><input type="radio" name="keep" value={String(p.id)} form={`dup-${n}`} checked={keep} /> <a href={`/stjorn/einstaklingar/${p.id}`}>{p.name}</a></label>
        <small class="muted block">{[p.club ?? '', p.email, p.phone, p.birth_date ? `f. ${dmyKt(p.birth_date)}` : '', p.kt_hash ? 'kennitala' : '',
          p.roles ? `${p.roles} hlutverk` : '', p.meets ? `${p.meets} mót` : ''].filter(Boolean).join(' · ')}</small>
      </td>
    );
    return page(c, 'Tvítekningar', 'einstaklingar', <>
      <h1>Tvítekningar</h1>
      <PeopleTabs on="tvitekningar" />
      {err && <div class="flash err" role="alert">{err}</div>}
      <p class="lead">Einstaklingar sem gætu verið skráðir tvisvar, t.d. sem keppandi og nefndarmaður eða með tveimur rithætti nafns. Veldu hvorn á að halda og smelltu á <strong>Sameina</strong>:
        hlutverk, mót, héraðsþing, tengiliðir og viðurkenningar flytjast yfir og nafnið sem hverfur verður annar ritháttur, svo stjórnir og nefndir tengjast áfram réttum einstaklingi.</p>
      <p class="muted">{pairs.length ? `${pairs.length} möguleg pör` : 'Engar mögulegar tvítekningar fundust.'}</p>
      {pairs.length > 0 && <table class="tbl dup-tbl" data-no-sort>
        <thead><tr><th>Einstaklingur</th><th>Einstaklingur</th><th>Ástæða</th><th>Aðgerðir</th></tr></thead>
        <tbody>{pairs.slice(0, 150).map((p, n) => {
          const keepA = richness(p.a) >= richness(p.b);
          return <tr>
            {cell(p.a, keepA, n)}{cell(p.b, !keepA, n)}
            <td>{p.why.join(', ')}</td>
            <td class="nowrap">
              <form method="post" action="/stjorn/einstaklingar/sameina" id={`dup-${n}`} class="inline" data-confirm={`Sameina ${p.a.name} og ${p.b.name}? Þetta er ekki hægt að afturkalla.`}>
                <input type="hidden" name="a" value={String(p.a.id)} /><input type="hidden" name="b" value={String(p.b.id)} />
                <button class="btn small">Sameina</button>
              </form>{' '}
              <form method="post" action="/stjorn/einstaklingar/ekki-sami" class="inline">
                <input type="hidden" name="a" value={String(p.a.id)} /><input type="hidden" name="b" value={String(p.b.id)} />
                <button class="btn small ghost">Ekki sami</button>
              </form>
            </td>
          </tr>;
        })}</tbody>
      </table>}
    </>);
  });

  app.post('/einstaklingar/sameina', async (c) => {
    const deny = staffOnly(c); if (deny) return deny;
    const f = await c.req.formData();
    const a = Number(f.get('a')), b = Number(f.get('b')), keep = Number(f.get('keep')) || a;
    if (![a, b].includes(keep)) return c.redirect('/stjorn/einstaklingar/tvitekningar');
    const err = await mergePersons(c.env.DB, keep, keep === a ? b : a, who(c));
    if (err) return c.redirect('/stjorn/einstaklingar/tvitekningar?villa=' + encodeURIComponent(err));
    return c.redirect(`/stjorn/einstaklingar/${keep}?m=sameinad`);
  });

  app.post('/einstaklingar/ekki-sami', async (c) => {
    const deny = staffOnly(c); if (deny) return deny;
    const f = await c.req.formData();
    const [a, b] = [Number(f.get('a')), Number(f.get('b'))].sort((x, y) => x - y);
    if (a && b) await run(c.env.DB, 'INSERT OR IGNORE INTO person_not_dupes (a, b) VALUES (?, ?)', a, b);
    return c.redirect('/stjorn/einstaklingar/tvitekningar');
  });

  app.get('/einstaklingar/afmaeli', async (c) => {
    const deny = staffOnly(c); if (deny) return deny;
    const db = c.env.DB;
    const soon = await upcomingBirthdays(db, 90);
    const honors = await all<{ id: number; person_id: number; name: string; title: string; year: number | null; note: string; club: string | null }>(db,
      `SELECT h.id, h.person_id, p.name, h.title, h.year, h.note, cl.name AS club FROM person_honors h JOIN persons p ON p.id = h.person_id
       LEFT JOIN clubs cl ON cl.id = p.club_id ORDER BY h.year DESC, h.title, p.name`);
    const known = (await one<{ n: number }>(db, "SELECT count(*) AS n FROM persons WHERE birth_date IS NOT NULL AND birth_date <> ''"))?.n ?? 0;
    return page(c, 'Afmæli og viðurkenningar', 'einstaklingar', <>
      <h1>Afmæli og viðurkenningar</h1>
      <PeopleTabs on="afmaeli" />
      <h2>Stórafmæli næstu 90 daga</h2>
      <p class="help">30, 40 og 50 ára, og á fimm ára fresti eftir fimmtugt. Byggt á fæðingardegi {known} einstaklinga (reiknaður úr kennitölu á spjaldi einstaklings).</p>
      {soon.length ? <table class="tbl">
        <thead><tr><th>Nafn</th><th>Afmælisdagur</th><th>Verður</th><th>Félag</th></tr></thead>
        <tbody>{soon.map((b) => <tr><td><a href={`/stjorn/einstaklingar/${b.id}`}>{b.name}</a></td><td data-sort={b.next}>{dmyKt(b.next)}{b.days === 0 ? ' (í dag)' : b.days === 1 ? ' (á morgun)' : ` (eftir ${b.days} daga)`}</td>
          <td data-sort={String(b.age)}>{b.age} ára</td><td>{b.club ?? ''}</td></tr>)}</tbody>
      </table> : <p class="muted">Engin stórafmæli næstu 90 daga.</p>}
      <h2>Heiðursviðurkenningar</h2>
      <p class="help">Viðurkenningar eru skráðar á spjaldi hvers einstaklings.</p>
      {honors.length ? <table class="tbl">
        <thead><tr><th>Nafn</th><th>Viðurkenning</th><th>Ár</th><th>Félag</th><th>Athugasemd</th></tr></thead>
        <tbody>{honors.map((h) => <tr><td><a href={`/stjorn/einstaklingar/${h.person_id}`}>{h.name}</a></td><td>{h.title}</td><td>{h.year ?? '—'}</td><td>{h.club ?? ''}</td><td>{h.note}</td></tr>)}</tbody>
      </table> : <p class="muted">Engar viðurkenningar skráðar enn.</p>}
    </>);
  });

  app.post('/einstaklingar/:id{[0-9]+}/vidurkenning', async (c) => {
    const deny = staffOnly(c); if (deny) return deny;
    const id = Number(c.req.param('id'));
    const f = await c.req.formData();
    const title = String(f.get('title') ?? '').trim().slice(0, 120);
    const year = Number(f.get('year')) || null;
    if (title && await one(c.env.DB, 'SELECT 1 FROM persons WHERE id = ?', id)) {
      await run(c.env.DB, 'INSERT INTO person_honors (person_id, title, year, note, created_by) VALUES (?, ?, ?, ?, ?)',
        id, title, year && year > 1900 && year < 2200 ? year : null, String(f.get('note') ?? '').trim().slice(0, 500), who(c));
      await run(c.env.DB, 'INSERT INTO person_log (person_id, who, action) VALUES (?, ?, ?)', id, who(c), `skráði viðurkenningu: ${title}`);
    }
    return c.redirect(`/stjorn/einstaklingar/${id}?m=vistad#vidurkenningar`);
  });

  app.post('/einstaklingar/:id{[0-9]+}/vidurkenning/:hid{[0-9]+}/eyda', async (c) => {
    const deny = staffOnly(c); if (deny) return deny;
    const id = Number(c.req.param('id'));
    await run(c.env.DB, 'DELETE FROM person_honors WHERE id = ? AND person_id = ?', Number(c.req.param('hid')), id);
    return c.redirect(`/stjorn/einstaklingar/${id}#vidurkenningar`);
  });
}
