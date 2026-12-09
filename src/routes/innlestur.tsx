// Innlestur úr Excel eða CSV í Einstaklingaskrá og HSK met.
// Vafrinn les skrána og parar dálka við reiti (src/table-import-client.ts); hingað koma aðeins pöruð gildi sem JSON.
// Skref 1 (skoda): farið yfir hverja línu og sýnd forskoðun. Skref 2 (vista): farið yfir aftur og vistað. Ekkert er vistað fyrr.
import { type Context, type Hono } from 'hono';
import type { Child } from 'hono/jsx';
import { type AppEnv, all } from '../lib';
import { Icon } from '../views/icons';
import { asset } from '../static';
import { birthDate, encryptKt, ktEnabled, ktHash, parseKt } from '../kennitala';
import { nameKey } from '../result-entries';
import { RECORD_CATEGORIES } from '../content-types';
import { AGE_GROUPS, canonicalEvent, eventGroup, groupLabel } from '../record-catalogue';
import { archivedRecords } from '../record-catalogue-data';

type PageFn = (c: Context<AppEnv>, title: string, active: string, body: Child, opts?: { error?: string; status?: number }) => Promise<Response>;
type Guard = (c: Context<AppEnv>) => Response | null;
type ImportField = { key: string; label: string; syn: string[]; req?: boolean; help: string };
type Row = Record<string, string>;
type Status = 'nytt' | 'uppfaert' | 'obreytt' | 'villa';
type Line = { n: number; status: Status; title: string; detail: string };

const MAX_ROWS = 2000;
const STATUS: Record<Status, [string, string]> = {
  nytt: ['Nýtt', 'published'], uppfaert: ['Uppfært', 'pending'], obreytt: ['Óbreytt', ''], villa: ['Villa', 'rejected'],
};
const low = (s: string) => s.toLocaleLowerCase('is').replace(/\s+/g, ' ').trim();
const cut = (s: string | undefined, n: number) => (s ?? '').trim().slice(0, n);

const PERSON_FIELDS: ImportField[] = [
  { key: 'name', label: 'Nafn', req: true, syn: ['nafn', 'fullt nafn', 'name', 'einstaklingur', 'nafn einstaklings'], help: 'Fullt nafn.' },
  { key: 'kt', label: 'Kennitala', syn: ['kennitala', 'kt', 'kt.', 'ssn'], help: 'Valfrjáls. Með kennitölu finnst rétti einstaklingurinn örugglega.' },
  { key: 'email', label: 'Netfang', syn: ['netfang', 'tölvupóstur', 'email', 'e-mail', 'póstfang'], help: 'Valfrjálst.' },
  { key: 'phone', label: 'Sími', syn: ['sími', 'simi', 'símanúmer', 'gsm', 'farsími', 'phone'], help: 'Valfrjáls.' },
  { key: 'address', label: 'Heimilisfang', syn: ['heimilisfang', 'heimili', 'address'], help: 'Valfrjálst.' },
  { key: 'club', label: 'Félag', syn: ['félag', 'felag', 'aðildarfélag', 'íþróttafélag', 'club'], help: 'Valfrjálst. Heiti aðildarfélags eins og í skránni, t.d. Umf. Selfoss.' },
  { key: 'note', label: 'Athugasemd', syn: ['athugasemd', 'athugasemdir', 'skýring', 'note'], help: 'Valfrjáls. Bætist við athugasemdir sem fyrir eru.' },
];

const RECORD_FIELDS: ImportField[] = [
  { key: 'event', label: 'Grein', req: true, syn: ['grein', 'keppnisgrein', 'event'], help: 'T.d. 100 m hlaup eða Langstökk. Heitið er samræmt við metaskrána.' },
  { key: 'result', label: 'Árangur', req: true, syn: ['árangur', 'arangur', 'tími', 'met', 'result'], help: 'Eins og í metaskrá, t.d. 7,41 eða 2:05,30.' },
  { key: 'athlete', label: 'Nafn', req: true, syn: ['nafn', 'keppandi', 'methafi', 'íþróttamaður', 'name'], help: 'Nafn methafa, eða sveitar í boðhlaupi.' },
  { key: 'category', label: 'Flokkur', syn: ['flokkur', 'metaskrá', 'tegund', 'category'], help: `T.d. ${Object.values(RECORD_CATEGORIES).filter((v) => v !== 'Reglur og skýringar').join(', ')}. Annars gildir flokkurinn sem er valinn fyrir alla skrána.` },
  { key: 'age_group', label: 'Aldursflokkur', syn: ['aldursflokkur', 'aldur', 'flokkur aldurs', 'age group'], help: 'Valfrjáls, t.d. Karlar, Stúlkur 15 ára eða Konur 35–39.' },
  { key: 'date', label: 'Met sett', req: true, syn: ['dagsetning', 'dags', 'dags.', 'met sett', 'dagur', 'date'], help: 'T.d. 14.6.2026 eða 2026-06-14.' },
  { key: 'place', label: 'Staður', syn: ['staður', 'stadur', 'keppnisstaður', 'mót', 'place'], help: 'Valfrjáls.' },
  { key: 'club', label: 'Félag', syn: ['félag', 'felag', 'club'], help: 'Valfrjálst.' },
  { key: 'note', label: 'Athugasemd', syn: ['athugasemd', 'athugasemdir', 'vindur', 'skýring', 'note'], help: 'Valfrjáls, t.d. meðvindur eða liðsmenn í boðhlaupi.' },
];

const SAMPLES: Record<string, string[][]> = {
  einstaklingar: [PERSON_FIELDS.map((f) => f.label), ['Jón Jónsson', '', 'jon@daemi.is', '888 1234', 'Austurvegi 1, 800 Selfoss', 'Umf. Selfoss', '']],
  'ny-met': [RECORD_FIELDS.map((f) => f.label), ['100 m hlaup', '10,95', 'Jón Jónsson', 'Utanhúss', 'Karlar', '14.6.2026', 'Selfossvöllur', 'Umf. Selfoss', '']],
};

function csv(rows: string[][]) {
  return '﻿' + rows.map((r) => r.map((x) => (/[";\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x)).join(';')).join('\r\n');
}

/** Dagsetning úr d.m.yyyy, dd.mm.yy, yyyy-mm-dd eða d/m/yyyy */
export function parseDate(s: string): string | null {
  s = s.trim();
  let y: number, m: number, d: number;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (r) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/.exec(s))) {
    [d, m, y] = [+r[1], +r[2], +r[3]];
    if (y < 100) y += y > new Date().getFullYear() % 100 ? 1900 : 2000;
  } else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || y < 1900) return null;
  return dt.toISOString().slice(0, 10);
}

function readRows(raw: string): Row[] | string {
  let rows: unknown;
  try { rows = JSON.parse(raw); } catch { return 'Gögnin bárust ekki rétt. Byrjaðu aftur.'; }
  if (!Array.isArray(rows) || !rows.length) return 'Engar línur bárust. Byrjaðu aftur.';
  if (rows.length > MAX_ROWS) return `Hámarkið er ${MAX_ROWS} línur í einu.`;
  return rows.map((r) => Object.fromEntries(Object.entries(r && typeof r === 'object' ? r : {}).map(([k, v]) => [k, String(v ?? '').trim()])));
}

async function batched(db: D1Database, stmts: D1PreparedStatement[]) {
  for (let i = 0; i < stmts.length; i += 80) await db.batch(stmts.slice(i, i + 80));
}

// ---------- Einstaklingar ----------

type PersonRow = { id: number; name: string; name_key: string | null; kt_hash: string | null; email: string; phone: string; address: string; note: string; club_id: number | null };
type Club = { id: number; name: string };

const ABBR: [RegExp, string][] = [[/^umf\.?\s*/, 'ungmennafélag '], [/^íþf\.?\s*|^íf\.?\s*/, 'íþróttafélag '], [/^gk\.?\s*|^gkl\.?\s*/, 'golfklúbbur '], [/^hmf\.?\s*|^hestamf\.?\s*/, 'hestamannafélag ']];
/** Félagsheiti án greinis og skammstafana: „Umf. Selfoss“ og „Ungmennafélagið Selfoss“ verða „ungmennafélag selfoss“ */
function plainClub(s: string) {
  let v = low(s);
  for (const [re, to] of ABBR) v = v.replace(re, to);
  return v.replace(/^(\S+?)(ið|inn|in)\s/, (m, w) => (/(félag|klúbbur)$/.test(w) ? `${w} ` : m)).replace(/[.,]/g, '').trim();
}

function findClub(clubs: Club[], name: string): Club | null | 'many' {
  const n = plainClub(name);
  const plain = plainClub;
  const exact = clubs.filter((c) => plain(c.name) === n);
  if (exact.length === 1) return exact[0];
  const part = clubs.filter((c) => plain(c.name).includes(n) || n.includes(plain(c.name)));
  return part.length === 1 ? part[0] : part.length ? 'many' : null;
}

type PersonPlan = Line & { apply?: (who: string) => Promise<D1PreparedStatement[]> };

async function planPersons(c: Context<AppEnv>, rows: Row[]): Promise<PersonPlan[]> {
  const env = c.env, db = env.DB;
  const people = await all<PersonRow>(db, 'SELECT id, name, name_key, kt_hash, email, phone, address, note, club_id FROM persons');
  const clubs = await all<Club>(db, 'SELECT id, name FROM clubs ORDER BY name');
  const clubName = new Map(clubs.map((cl) => [cl.id, cl.name]));
  const byKt = new Map(people.filter((p) => p.kt_hash).map((p) => [p.kt_hash!, p]));
  const group = (key: (p: PersonRow) => string) => {
    const m = new Map<string, PersonRow[]>();
    for (const p of people) { const k = key(p); if (k) m.set(k, [...(m.get(k) ?? []), p]); }
    return m;
  };
  const byEmail = group((p) => low(p.email));
  const byName = group((p) => low(p.name));
  const keys = new Set(people.map((p) => p.name_key).filter(Boolean) as string[]);
  const seen = new Set<string>();
  const out: PersonPlan[] = [];
  for (const [i, r] of rows.entries()) {
    const n = i + 1;
    const name = cut(r.name, 120).replace(/\s+/g, ' ');
    const fail = (detail: string): PersonPlan => ({ n, status: 'villa', title: name || '(nafn vantar)', detail });
    if (!name) { out.push(fail('Nafn vantar.')); continue; }
    const email = cut(r.email, 200).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { out.push(fail(`Netfangið „${email}“ er ekki gilt.`)); continue; }
    let kt: string | null = null, hash: string | null = null;
    if (r.kt) {
      kt = parseKt(r.kt);
      if (!kt) { out.push(fail(`Kennitalan „${r.kt}“ er ekki gild.`)); continue; }
      if (!ktEnabled(env.KT_KEY)) { out.push(fail('Ekki er hægt að vista kennitölur: dulkóðunarlykil (KT_KEY) vantar á vefinn. Slepptu dálkinum Kennitala.')); continue; }
      hash = await ktHash(env.KT_KEY, kt);
    }
    let clubId: number | null = null;
    if (r.club) {
      const cl = findClub(clubs, r.club);
      if (!cl) { out.push(fail(`Félagið „${r.club}“ fannst ekki í Aðildarfélögum.`)); continue; }
      if (cl === 'many') { out.push(fail(`Fleiri en eitt félag passar við „${r.club}“. Skrifaðu fullt heiti.`)); continue; }
      clubId = cl.id;
    }
    const dupKey = hash ?? (email ? `@${email}` : `#${low(name)}`);
    if (seen.has(dupKey)) { out.push(fail('Sami einstaklingur er í fleiri en einni línu skrárinnar.')); continue; }
    seen.add(dupKey);

    // Samsvörun: kennitala, svo netfang, svo nákvæmt nafn. Einstaklingur með aðra kennitölu er alltaf annar maður.
    let match: PersonRow | undefined;
    if (hash) match = byKt.get(hash);
    if (!match && email) {
      const hits = (byEmail.get(email) ?? []).filter((p) => !hash || !p.kt_hash);
      if (hits.length > 1) { out.push(fail(`${hits.length} einstaklingar eru skráðir með netfangið ${email}. Bættu við kennitölu.`)); continue; }
      match = hits[0];
    }
    if (!match) {
      const hits = (byName.get(low(name)) ?? []).filter((p) => !hash || !p.kt_hash);
      if (hits.length > 1) { out.push(fail(`${hits.length} einstaklingar heita ${name}. Bættu við kennitölu eða netfangi svo réttur finnist.`)); continue; }
      match = hits[0];
    }

    if (match) {
      if (seen.has(`id${match.id}`)) { out.push(fail(`${match.name} er þegar í annarri línu skrárinnar.`)); continue; }
      seen.add(`id${match.id}`);
    }
    const phone = cut(r.phone, 40), address = cut(r.address, 200), note = cut(r.note, 1000);
    if (!match) {
      let key = nameKey(name);
      if (keys.has(key)) {
        const alt = `${key}-${(kt && birthDate(kt)?.slice(0, 4)) || 'x'}`;
        for (let j = 0; ; j++) { const k = j ? `${alt}-${j + 1}` : alt; if (!keys.has(k)) { key = k; break; } }
      }
      keys.add(key);
      const facts = [kt ? 'kennitala' : '', email, phone, clubId ? clubName.get(clubId) : ''].filter(Boolean).join(' · ');
      out.push({
        n, status: 'nytt', title: name, detail: facts || 'Aðeins nafn',
        apply: async (who) => [
          db.prepare(`INSERT INTO persons (name, name_key, kt_hash, kt_enc, birth_date, club_id, email, phone, address, note, contact_manual, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`).bind(name, key, hash, kt ? await encryptKt(env.KT_KEY!, kt) : null, kt ? birthDate(kt) : null,
            clubId, email, phone, address, note, who),
          db.prepare('INSERT INTO person_log (person_id, who, action) VALUES (last_insert_rowid(), ?, ?)').bind(who, 'skráður með innlestri úr skrá'),
        ],
      });
      continue;
    }
    // Uppfærsla: gildi úr skránni koma í stað þess sem fyrir er, en tómur reitur eyðir engu
    const p = match;
    const set: Record<string, unknown> = {};
    const changed: string[] = [];
    if (email && email !== low(p.email)) { set.email = email; changed.push(`netfang ${email}`); }
    if (phone && phone !== p.phone) { set.phone = phone; changed.push(`sími ${phone}`); }
    if (address && address !== p.address) { set.address = address; changed.push('heimilisfang'); }
    if (clubId && clubId !== p.club_id) { set.club_id = clubId; changed.push(`félag ${clubName.get(clubId)}`); }
    if (note && !p.note.includes(note)) { set.note = p.note ? `${p.note}\n${note}` : note; changed.push('athugasemd'); }
    if (hash && !p.kt_hash) { set.kt_hash = hash; set.kt_enc = await encryptKt(env.KT_KEY!, kt!); set.birth_date = birthDate(kt!); set.no_kt = 0; changed.push('kennitala'); }
    if (!changed.length) { out.push({ n, status: 'obreytt', title: p.name, detail: 'Allt eins og í skránni' }); continue; }
    const how = hash && p.kt_hash ? 'kennitölu' : email && low(p.email) === email ? 'netfangi' : 'nafni';
    out.push({
      n, status: 'uppfaert', title: p.name, detail: `Fannst eftir ${how}: ${changed.join(', ')}`,
      apply: async (who) => [
        db.prepare(`UPDATE persons SET ${Object.keys(set).map((k) => `${k} = ?`).join(', ')}, contact_manual = 1, updated_at = datetime('now') WHERE id = ?`).bind(...Object.values(set), p.id),
        db.prepare('INSERT INTO person_log (person_id, who, action) VALUES (?, ?, ?)').bind(p.id, who, `uppfærður með innlestri úr skrá: ${changed.map((x) => x.split(' ')[0]).join(', ')}`),
      ],
    });
  }
  return out;
}

// ---------- HSK met ----------

const KNOWN_GROUPS = new Set(AGE_GROUPS.flatMap((g) => g.items.map(low)));

function categoryKey(s: string): string | null {
  const v = low(s);
  if (!v) return null;
  for (const [k, l] of Object.entries(RECORD_CATEGORIES)) if (k !== 'reglur' && (low(l) === v || k === v)) return k;
  if (/öldung/.test(v)) return /inn/.test(v) ? 'oldungar_inni' : 'oldungar_uti';
  if (/innan|inni/.test(v)) return 'innanhuss';
  if (/utan|úti/.test(v)) return 'utanhuss';
  if (/fatl/.test(v)) return 'fatladir';
  if (/sund/.test(v)) return 'sund';
  return null;
}

type RecordPlan = Line & { values?: unknown[] };

async function planRecords(c: Context<AppEnv>, rows: Row[], fallback: string): Promise<RecordPlan[]> {
  const db = c.env.DB;
  const existing = await all<{ event: string; result: string; athlete: string }>(db, 'SELECT event, result, athlete FROM record_entries');
  const sig = (e: string, r: string, a: string) => `${low(canonicalEvent(e))}|${low(r).replace(/\s/g, '')}|${low(a)}`;
  const have = new Set([...existing, ...archivedRecords].map((x) => sig(x.event, x.result, x.athlete)));
  const known = new Set([...archivedRecords.map((x) => x.event), ...existing.map((x) => x.event)].map((e) => low(canonicalEvent(e))));
  const out: RecordPlan[] = [];
  for (const [i, r] of rows.entries()) {
    const n = i + 1;
    const event = cut(canonicalEvent(r.event ?? ''), 120), result = cut(r.result, 40), athlete = cut(r.athlete, 200);
    const title = [event, result, athlete].filter(Boolean).join(' · ') || '(tóm lína)';
    const fail = (detail: string): RecordPlan => ({ n, status: 'villa', title, detail });
    const missing = [!event && 'grein', !result && 'árangur', !athlete && 'nafn'].filter(Boolean);
    if (missing.length) { out.push(fail(`Það vantar ${missing.join(', ')}.`)); continue; }
    const date = parseDate(r.date ?? '');
    if (!date) { out.push(fail(r.date ? `Dagsetningin „${r.date}“ skilst ekki. Notaðu t.d. 14.6.2026.` : 'Dagsetning vantar.')); continue; }
    const category = r.category ? categoryKey(r.category) : fallback;
    if (!category) { out.push(fail(`Flokkurinn „${r.category}“ er ekki til. Notaðu t.d. Utanhúss eða Innanhúss.`)); continue; }
    const s = sig(event, result, athlete);
    if (have.has(s)) { out.push({ n, status: 'obreytt', title, detail: 'Metið er þegar skráð og verður ekki skráð aftur.' }); continue; }
    have.add(s);
    const age = cut(groupLabel(r.age_group ?? ''), 60);
    const notes = [
      !known.has(low(event)) && eventGroup(event) === 'Aðrar greinar' ? 'Ný grein, ekki í metaskránni' : '',
      age && !KNOWN_GROUPS.has(low(age)) ? `Aldursflokkurinn „${age}“ er ekki á listanum` : '',
    ].filter(Boolean);
    out.push({
      n, status: 'nytt', title,
      detail: [RECORD_CATEGORIES[category], age, date.split('-').reverse().join('.'), r.place, ...notes].filter(Boolean).join(' · '),
      values: [event, result, athlete, cut(r.club, 120), category, age, date, cut(r.place, 120), cut(r.note, 1000)],
    });
  }
  return out;
}

// ---------- Síður ----------

type Kind = 'einstaklingar' | 'ny-met';
const KINDS: Record<Kind, { title: string; back: string; backLabel: string; active: string; fields: ImportField[]; noun: [string, string] }> = {
  einstaklingar: { title: 'Lesa inn einstaklinga', back: '/stjorn/einstaklingar', backLabel: 'Einstaklingaskrá', active: 'einstaklingar', fields: PERSON_FIELDS, noun: ['einstakling', 'einstaklinga'] },
  'ny-met': { title: 'Lesa inn HSK met', back: '/stjorn/ny-met', backLabel: 'HSK met', active: 'ny-met', fields: RECORD_FIELDS, noun: ['met', 'met'] },
};

function Intro({ kind }: { kind: Kind }) {
  const k = KINDS[kind];
  return (
    <>
      <p class="lead">{kind === 'einstaklingar'
        ? 'Skráðu marga einstaklinga í einu úr Excel- eða CSV-skrá. Þeir sem eru þegar í skránni (sama kennitala, netfang eða nafn) eru uppfærðir en ekki tvískráðir.'
        : 'Skráðu mörg met í einu úr Excel- eða CSV-skrá. Met sem eru þegar skráð eru ekki skráð aftur.'}</p>
      <ol>
        <li>Veldu skrá (.xlsx eða .csv). Fyrsta línan á að vera fyrirsagnir dálka.</li>
        <li>Veldu hvaða reit hver dálkur á að fara í. Algeng heiti eru pöruð sjálfkrafa.</li>
        <li>Skoðaðu forskoðunina. Ekkert er vistað fyrr en þú smellir á „Lesa inn“.</li>
      </ol>
      <details class="panel">
        <summary>Reitir sem hægt er að lesa inn</summary>
        <table class="tbl" data-no-sort>
          <thead><tr><th>Reitur</th><th>Skýring</th></tr></thead>
          <tbody>{k.fields.map((f) => <tr><td class="t-title">{f.label}{f.req && <span class="muted"> (skylda)</span>}</td><td>{f.help}</td></tr>)}</tbody>
        </table>
      </details>
    </>
  );
}

function UploadForm({ kind }: { kind: Kind }) {
  const k = KINDS[kind];
  const fields = k.fields.map(({ key, label, syn, req }) => ({ key, label, syn, req: req && !(kind === 'ny-met' && key === 'category') }));
  return (
    <section class="panel">
      <h2>Velja skrá</h2>
      <form method="post" action={`${k.back}/innlestur`} class="form-grid" data-table-import data-fields={JSON.stringify(fields)}>
        <input type="hidden" name="skref" value="skoda" />
        <input type="hidden" name="gogn" value="" />
        <div class="field"><label for="imp-file">Skrá</label><input id="imp-file" type="file" accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required />
          <small class="help">Excel (.xlsx) eða CSV, mest 5 MB og {MAX_ROWS} línur. <a href={`${k.back}/innlestur/snidmat.csv`}>Sækja sniðmát (CSV)</a></small></div>
        {kind === 'ny-met' && (
          <div class="field"><label for="imp-cat">Flokkur</label><select id="imp-cat" name="sjalfgefid_category">
            {Object.entries(RECORD_CATEGORIES).filter(([key]) => key !== 'reglur').map(([key, l]) => <option value={key}>{l}</option>)}</select>
            <small class="help">Gildir um línur sem hafa engan dálk eða tóman reit fyrir flokk.</small></div>
        )}
        <p class="muted wide" data-import-status role="status" hidden></p>
        <div class="wide" data-import-map hidden></div>
        <div class="form-actions wide"><button class="btn" data-import-submit hidden>Skoða innlestur</button><a class="btn ghost" href={k.back}>Hætta við</a></div>
      </form>
      <script type="module" src={asset('/js/table-import.js')}></script>
    </section>
  );
}

function Preview({ kind, lines, raw, extra }: { kind: Kind; lines: Line[]; raw: string; extra?: Record<string, string> }) {
  const k = KINDS[kind];
  const count = (s: Status) => lines.filter((l) => l.status === s).length;
  const ok = count('nytt') + count('uppfaert');
  const sum = (['nytt', 'uppfaert', 'obreytt', 'villa'] as Status[]).filter((s) => count(s)).map((s) => `${STATUS[s][0]}: ${count(s)}`).join(' · ');
  const order: Status[] = ['villa', 'nytt', 'uppfaert', 'obreytt'];
  const sorted = [...lines].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.n - b.n);
  return (
    <>
      <p class="lead">{lines.length} línur lesnar. {sum}.</p>
      {count('villa') > 0 && <div class="flash err" role="alert">{count('villa')} {count('villa') === 1 ? 'lína hefur villu og verður sleppt' : 'línur hafa villur og verður sleppt'}. Lagaðu skrána og lestu hana inn aftur, eða lestu inn hinar línurnar núna.</div>}
      <div class="tbl-scroll">
        <table class="tbl import-tbl" data-no-sort>
          <thead><tr><th>Lína</th><th>Staða</th><th>{kind === 'einstaklingar' ? 'Nafn' : 'Met'}</th><th>Nánar</th></tr></thead>
          <tbody>{sorted.slice(0, 500).map((l) => (
            <tr><td>{l.n}</td><td><span class={`pill ${STATUS[l.status][1]}`}>{STATUS[l.status][0]}</span></td><td class="t-title">{l.title}</td><td>{l.detail}</td></tr>
          ))}</tbody>
        </table>
      </div>
      {sorted.length > 500 && <p class="muted">Fyrstu 500 línur sýndar.</p>}
      <form method="post" action={`${k.back}/innlestur`} class="form-actions">
        <input type="hidden" name="skref" value="vista" />
        <input type="hidden" name="gogn" value={raw} />
        {Object.entries(extra ?? {}).map(([name, value]) => <input type="hidden" name={name} value={value} />)}
        {ok > 0 && <button class="btn"><Icon name="upload" />Lesa inn {ok} {ok === 1 ? k.noun[0] : k.noun[1]}</button>}
        <a class="btn ghost" href={`${k.back}/innlestur`}>{ok > 0 ? 'Hætta við' : 'Velja aðra skrá'}</a>
      </form>
    </>
  );
}

export function registerInnlestur(app: Hono<AppEnv>, page: PageFn, staffOnly: Guard) {
  const head = (kind: Kind) => <p class="crumbs"><a href={KINDS[kind].back}>{KINDS[kind].backLabel}</a></p>;

  for (const kind of Object.keys(KINDS) as Kind[]) {
    const k = KINDS[kind];
    const path = k.back.replace('/stjorn', '') + '/innlestur';

    app.get(path, (c) => staffOnly(c) ?? page(c, k.title, k.active, <>{head(kind)}<h1>{k.title}</h1><Intro kind={kind} /><UploadForm kind={kind} /></>));

    app.get(`${path}/snidmat.csv`, (c) => staffOnly(c) ?? c.body(csv(SAMPLES[kind]), 200, {
      'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="snidmat-${kind}.csv"`, 'cache-control': 'no-store',
    }));

    app.post(path, async (c) => {
      const deny = staffOnly(c); if (deny) return deny;
      const f = await c.req.formData();
      const raw = String(f.get('gogn') ?? '');
      const rows = readRows(raw);
      const again = (msg: string) => page(c, k.title, k.active, <>{head(kind)}<h1>{k.title}</h1><div class="flash err" role="alert">{msg}</div><UploadForm kind={kind} /></>, { status: 400 });
      if (typeof rows === 'string') return again(rows);
      const u = c.get('user')!;
      const who = u.name || u.email;
      const save = f.get('skref') === 'vista';

      if (kind === 'einstaklingar') {
        const plan = await planPersons(c, rows);
        if (!save) return page(c, 'Forskoðun innlestrar', k.active, <>{head(kind)}<h1>Forskoðun innlestrar</h1><Preview kind={kind} lines={plan} raw={raw} /></>);
        const todo = plan.filter((p) => p.apply);
        const stmts: D1PreparedStatement[] = [];
        for (const p of todo) stmts.push(...await p.apply!(who));
        await batched(c.env.DB, stmts);
        const n = (s: Status) => plan.filter((p) => p.status === s).length;
        const m = `Innlestri lokið: nýir ${n('nytt')}, uppfærðir ${n('uppfaert')}, óbreyttir ${n('obreytt')}${n('villa') ? `. ${n('villa')} ${n('villa') === 1 ? 'línu' : 'línum'} sleppt vegna villu` : ''}.`;
        return c.redirect(`${k.back}?m=${encodeURIComponent(m)}`);
      }

      const fallback = String(f.get('sjalfgefid_category') ?? 'utanhuss');
      const cat = fallback in RECORD_CATEGORIES && fallback !== 'reglur' ? fallback : 'utanhuss';
      const plan = await planRecords(c, rows, cat);
      if (!save) return page(c, 'Forskoðun innlestrar', k.active, <>{head(kind)}<h1>Forskoðun innlestrar</h1><Preview kind={kind} lines={plan} raw={raw} extra={{ sjalfgefid_category: cat }} /></>);
      const todo = plan.filter((p) => p.values);
      await batched(c.env.DB, todo.map((p) => c.env.DB.prepare(
        'INSERT INTO record_entries (event, result, athlete, club, category, age_group, date, place, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(...p.values!)));
      const skipped = plan.length - todo.length;
      const m = `Innlestri lokið: ${todo.length} met skráð${skipped ? `. ${skipped} ${skipped === 1 ? 'línu' : 'línum'} sleppt (þegar skráð eða villa)` : ''}.`;
      return c.redirect(`${k.back}?m=${encodeURIComponent(m)}`);
    });
  }
}
