// Mótakerfi HSK í vefumsjón: mót, greinar, keppendur, skráning árangurs, greinastjórar, stigakeppni og CSV.
// Viðbót sem sést aðeins eiganda þar til opnað er fyrir hana á Master-síðunni (sjá motAccess í lib.ts og features.ts).
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import { type AppEnv, type User, all, one, run, getSetting, motAccess, motOwner, today, slugify, dateLong } from '../lib';
import {
  CATALOGUE, GENDER_LABEL, KIND_LABEL, type EventKind, type Gender, type MeetAthlete, type MeetEvent, attemptsCsv, defaultCode,
  eventTitleIs, resultsCsv, teamCsv, teamScores, athleteLabel, scheduleOrder, rankEvent,
} from '../meet';
import { parseRoster, rosterToMeet } from '../meet-roster';
import {
  type DbEntry, type Meet, type Official, EVENT_STATUS, MEET_KINDS, MEET_STATUS, getMeet, logMeet, meetData, officialByToken, officialEvents,
  randomToken, relayClub, rulesOf, REGLUGERD, regEvents, entryProblem, awardsTopAthletes,
} from '../mot-data';
import { EntryForm, addToEvent, saveEventForm } from '../views/mot-entry';
import { resolvePerson } from '../persons';
import { EventResults, TeamTableView } from '../views/mot-results';
import { asset } from '../static';
import { Icon } from '../views/icons';

type PageFn = (c: Context<AppEnv>, title: string, active: string, body: Child, opts?: { error?: string; status?: number }) => Promise<Response>;

const isStaff = (u: User) => u.role === 'admin' || u.role === 'editor';
const canManage = (c: Context<AppEnv>) => { const u = c.get('user')!; return isStaff(u) || !!u.areas?.includes('mot'); };
const regOpen = (m: Meet) => m.status === 'skraning' && (!m.reg_deadline || today() <= m.reg_deadline);
const outdoor = (m: Meet) => !m.indoor;
const dmy = (d: string | null | undefined) => d ? d.split('-').reverse().join('.') : '';
const meetDates = (m: Meet) => m.end_date && m.end_date !== m.start_date ? `${dmy(m.start_date)}–${dmy(m.end_date)}` : dmy(m.start_date);
const num = (v: unknown) => { const n = Number(String(v ?? '').trim()); return Number.isFinite(n) && String(v ?? '').trim() !== '' ? n : null; };
const str = (f: FormData, k: string, max = 200) => String(f.get(k) ?? '').trim().slice(0, max);

export const motScript = () => raw(`<script src="${asset('/js/mot.js')}" defer></script>`);

function csvResponse(c: Context<AppEnv>, name: string, body: string) {
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename="${name}"`);
  c.header('Cache-Control', 'no-store');
  return c.body(body);
}

const Tabs = ({ m, on }: { m: Meet; on: string }) => (
  <nav class="subtabs">
    {[['', 'Yfirlit og greinar'], ['/keppendur', 'Keppendur'], ['/urslit', 'Úrslit og stig'], ['/greinastjorar', 'Greinastjórar'], ['/stillingar', 'Stillingar']].map(([p, l]) =>
      <a href={`/stjorn/mot/${m.id}${p}`} class={on === p ? 'on' : ''} aria-current={on === p ? 'page' : undefined}>{l}</a>)}
  </nav>
);

/** Skráir keppanda í greinar en sleppir þeim sem brjóta gegn reglugerð (4.–6. gr.); skilar ástæðunum */
async function addChecked(db: D1Database, m: Meet, athleteId: number, a: { name: string; birth_year: number | null; club_id: number | null }, eventIds: number[]) {
  const events = new Map((await all<MeetEvent>(db, 'SELECT * FROM meet_events WHERE meet_id = ?', m.id)).map((e) => [e.id, e]));
  const mine = await all<{ event_id: number }>(db, 'SELECT event_id FROM meet_entries WHERE athlete_id = ?', athleteId);
  const already = new Set(mine.map((r) => r.event_id));
  let count = mine.filter((r) => events.get(r.event_id)?.kind !== 'bod').length;
  const problems: string[] = [];
  for (const eid of eventIds) {
    const ev = events.get(eid);
    if (!ev || already.has(eid)) continue;
    const p = entryProblem(m, ev, a, count);
    if (p) { problems.push(`${eventTitleIs(ev)}: ${p}`); continue; }
    await addToEvent(db, eid, athleteId);
    already.add(eid);
    if (ev.kind !== 'bod') count++;
  }
  return problems;
}

/** Skráningar sem reglugerðin leyfir ekki og var því sleppt */
const Athugid = ({ q }: { q?: string }) => q ? (
  <div class="flash err mot-athugid"><p>Eftirfarandi var ekki skráð:</p><ul>{q.split('\n').map((x) => <li>{x}</li>)}</ul></div>
) : null;

export function registerMot(app: Hono<AppEnv>, page: PageFn) {
  const guard: MiddlewareHandler<AppEnv> = async (c, next) => (await motAccess(c.env, c.get('user') ?? null, !!c.get('realUser'))) ? next() : c.notFound();
  app.use('/mot', guard);
  app.use('/mot/*', guard);

  const userName = (c: Context<AppEnv>) => { const u = c.get('realUser') ?? c.get('user')!; return u.name || u.email; };
  async function loadMeet(c: Context<AppEnv>) {
    const m = await getMeet(c.env.DB, Number(c.req.param('id')));
    if (!m) return null;
    const u = c.get('user')!;
    // Félagsaðgangur sér aðeins mót sem eru opin fyrir skráningu eða í gangi
    if (!canManage(c) && !(u.role === 'club' && m.status !== 'drog')) return null;
    return m;
  }

  // ---------- Listi og nýtt mót ----------
  app.get('/mot', async (c) => {
    const db = c.env.DB;
    const u = c.get('user')!;
    const owner = motOwner(c.env, c.get('realUser') ?? u);
    const manage = canManage(c);
    const meets = await all<Meet & { n_events: number; n_athletes: number }>(db, `SELECT m.*, (SELECT count(*) FROM meet_events WHERE meet_id = m.id) AS n_events,
      (SELECT count(*) FROM meet_athletes WHERE meet_id = m.id) AS n_athletes FROM meets m ${manage ? '' : "WHERE m.status <> 'drog'"} ORDER BY m.start_date DESC, m.id DESC`);
    const [opid, vefur] = await Promise.all([getSetting(db, 'motakerfi_opid', '0'), getSetting(db, 'motakerfi_vefur', '0')]);
    // Boðuð mót í Mót og viðburðir sem eru ekki enn í mótakerfinu (frjálsíþróttir fyrst)
    type Ev = { id: number; title: string; starts_at: string; ends_at: string | null; location: string; sport: string; reg_deadline: string | null };
    const evs = manage ? await all<Ev>(db, `SELECT id, title, starts_at, ends_at, location, sport, reg_deadline FROM events
      WHERE kind = 'mot' AND status = 'published' AND starts_at >= date('now', '-60 days') AND id NOT IN (SELECT event_id FROM meets WHERE event_id IS NOT NULL)
      ORDER BY sport <> 'Frjálsíþróttir', starts_at`) : [];
    const evOpt = (e: Ev) => <option value={String(e.id)} data-title={e.title} data-location={e.location} data-start={e.starts_at.slice(0, 10)}
      data-end={(e.ends_at ?? '').slice(0, 10)} data-deadline={(e.reg_deadline ?? '').slice(0, 10)}>{e.title} ({dmy(e.starts_at.slice(0, 10))})</option>;
    const frj = evs.filter((e) => e.sport === 'Frjálsíþróttir'), adrir = evs.filter((e) => e.sport !== 'Frjálsíþróttir');
    return page(c, 'Mótakerfi', 'mot', (
      <>
        <h1>Mótakerfi</h1>
        <p class="lead">Innanfélagsmót HSK í frjálsíþróttum: skráning keppenda, árangur á mótsdegi, lifandi úrslit, stigakeppni félaga og CSV-útflutningur í sama sniði og Roster.</p>
        {owner && (
          <div class="owner-box">
            <p><strong>{opid === '1' ? 'Mótakerfið er opið starfsfólki HSK og aðildarfélögum.' : 'Aðeins þú sérð mótakerfið.'}</strong> {vefur === '1' ? 'Mótasíðurnar eru sýnilegar á vefnum.' : 'Mótasíðurnar eru faldar á vefnum.'} Sýnileika er stýrt á <a href="/stjorn/master">Master-síðunni</a>.</p>
          </div>
        )}
        {manage && (
          <details class="panel" open={meets.length === 0}>
            <summary><strong>Stofna nýtt mót</strong></summary>
            <form method="post" action="/stjorn/mot" class="form-grid mot-create" data-meet-new>
              <div class="field wide"><label for="m-event">Boðað mót</label>
                <select id="m-event" name="event_id">
                  <option value="">Nýtt mót, ekki í Mót og viðburðir</option>
                  {frj.length > 0 && <optgroup label="Frjálsíþróttir">{frj.map(evOpt)}</optgroup>}
                  {adrir.length > 0 && <optgroup label="Aðrar greinar">{adrir.map(evOpt)}</optgroup>}
                </select>
                <small class="help">Veldu mót sem er þegar boðað í <a href="/stjorn/vidburdir">Mót og viðburðir</a>. Heiti, staður og dagar fyllast út og mótin tengjast.</small></div>
              <div class="field"><label for="m-name">Heiti mótsins</label><input id="m-name" name="name" required placeholder="T.d. Héraðsmót HSK innanhúss" /></div>
              <div class="field"><label for="m-kind">Tegund móts</label><select id="m-kind" name="kind">{Object.entries(MEET_KINDS).map(([k, v]) => <option value={k}>{v.label}</option>)}</select>
                <small class="help">Tegundin stillir stigakeppni, fjölda tilrauna og aldursflokka eftir boðsbréfum HSK. Öllu má breyta síðar.</small></div>
              <div class="field"><label for="m-loc">Staður</label><input id="m-loc" name="location" placeholder="T.d. Selfosshöllin" /></div>
              <div class="field"><label for="m-start">Fyrsti dagur</label><input id="m-start" type="date" name="start_date" required /></div>
              <div class="field"><label for="m-end">Síðasti dagur</label><input id="m-end" type="date" name="end_date" /></div>
              <div class="field"><span class="field-label">Aðstæður</span><label class="check"><input type="checkbox" name="indoor" value="1" /> Innanhúss (enginn vindur mældur)</label></div>
              <div class="form-actions wide"><button class="btn">Stofna mót</button></div>
            </form>
          </details>
        )}
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>Mót</th><th>Dagar</th><th>Staður</th><th>Staða</th><th class="num">Greinar</th><th class="num">Keppendur</th></tr></thead>
          <tbody>{meets.length ? meets.map((m) => (
            <tr><td><a href={`/stjorn/mot/${m.id}${manage ? '' : '/keppendur'}`}><strong>{m.name}</strong></a></td><td class="nowrap">{meetDates(m)}</td><td>{m.location}</td>
              <td>{MEET_STATUS[m.status]}{m.status === 'skraning' && m.reg_deadline ? <span class="muted small"> til {dmy(m.reg_deadline)}</span> : null}</td>
              <td class="num">{m.n_events}</td><td class="num">{m.n_athletes}</td></tr>
          )) : <tr><td colspan={6} class="muted">{manage ? 'Ekkert mót hefur verið stofnað.' : 'Ekkert mót er opið fyrir skráningu.'}</td></tr>}</tbody>
        </table></div>
      </>
    ));
  });

  app.post('/mot', async (c) => {
    if (!canManage(c)) return c.text('Þú hefur ekki aðgang að þessu.', 403);
    const f = await c.req.formData();
    const name = str(f, 'name');
    const start = str(f, 'start_date', 10);
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return c.redirect('/stjorn/mot');
    const kindKey = MEET_KINDS[str(f, 'kind')] ? str(f, 'kind') : 'annad';
    const kind = MEET_KINDS[kindKey];
    const indoor = f.get('indoor') === '1';
    const base = slugify(`${name} ${start.slice(0, 4)}`) || 'mot';
    let slug = base;
    for (let i = 2; await one(c.env.DB, 'SELECT id FROM meets WHERE slug = ?', slug); i++) slug = `${base}-${i}`;
    const end = str(f, 'end_date', 10);
    const cats = kindKey === 'unglingamot' && indoor ? '15 ára, 16-17 ára, 18-22 ára' : kind.categories;
    const r = await run(c.env.DB, `INSERT INTO meets (slug, name, location, start_date, end_date, indoor, scoring, attempts, max_events, guests_allowed, notes, kind, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, slug, name, str(f, 'location'), start, /^\d{4}-\d{2}-\d{2}$/.test(end) ? end : start, indoor ? 1 : 0,
      kind.scoring, kind.attempts, kind.maxEvents, kind.guests, `Flokkar: ${cats}`, kindKey, c.get('user')!.id);
    const id = Number(r.meta.last_row_id);
    // Tengt boðuðu móti: skráningarfrestur fylgir
    const evId = Number(f.get('event_id')) || 0;
    const ev = evId ? await one<{ id: number; reg_deadline: string | null }>(c.env.DB, "SELECT id, reg_deadline FROM events WHERE id = ? AND kind = 'mot'", evId) : null;
    if (ev) await run(c.env.DB, 'UPDATE meets SET event_id = ?, reg_deadline = coalesce(reg_deadline, ?) WHERE id = ?', ev.id, ev.reg_deadline ? ev.reg_deadline.slice(0, 10) : null, id);
    await logMeet(c.env.DB, id, null, userName(c), 'stofnaði mót', name);
    return c.redirect(`/stjorn/mot/${id}?m=vistad`);
  });

  // ---------- Yfirlit og greinar ----------
  app.get('/mot/:id{[0-9]+}', async (c) => {
    const m = await loadMeet(c);
    if (!m) return c.notFound();
    if (!canManage(c)) return c.redirect(`/stjorn/mot/${m.id}/keppendur`);
    const d = await meetData(c.env.DB, m);
    const count = new Map<number, number>();
    const done = new Map<number, number>();
    for (const e of d.entries) { count.set(e.event_id, (count.get(e.event_id) ?? 0) + 1); if (e.result || e.status) done.set(e.event_id, (done.get(e.event_id) ?? 0) + 1); }
    const days = [...new Set(d.events.map((e) => e.day))].sort();
    const cats = (m.notes.match(/^Flokkar: (.*)$/m)?.[1] ?? 'Fullorðnir');
    const linked = m.event_id ? await one<{ id: number; title: string }>(c.env.DB, 'SELECT id, title FROM events WHERE id = ?', m.event_id) : null;
    return page(c, m.name, 'mot', (
      <>
        <p><a class="back" href="/stjorn/mot"><Icon name="chevronLeft" />Öll mót</a></p>
        <div class="title-row"><h1>{m.name}</h1><span class="muted">{meetDates(m)} · {m.location} · {MEET_STATUS[m.status]}</span></div>
        <Tabs m={m} on="" />
        {linked && <p class="muted small">Tengt boðuðu móti í Mót og viðburðir: <a href={`/stjorn/vidburdir/${linked.id}`}>{linked.title}</a></p>}
        <div class="kpi-row">
          <div class="kpi"><span>Greinar</span><strong>{d.events.length}</strong><small>{d.events.filter((e) => e.status === 'lokid').length} lokið</small></div>
          <div class="kpi"><span>Keppendur</span><strong>{d.athletes.length}</strong><small>{d.athletes.filter((a) => a.guest || a.club_id == null).length} gestir</small></div>
          <div class="kpi"><span>Skráningar í greinar</span><strong>{d.entries.length}</strong><small>{d.entries.filter((e) => e.result || e.status).length} með árangri</small></div>
          <div class="kpi"><span>Á vefnum</span><strong>{m.published ? 'Já' : 'Nei'}</strong><small>{m.published ? <a href={`/mot/beint/${m.slug}`} target="_blank">Skoða á vefnum</a> : 'Birta í stillingum'}</small></div>
        </div>
        <p class="toolbar">
          <a class="btn ghost" href={`/stjorn/mot/${m.id}/csv/urslit`}>Sækja úrslit (CSV)</a>
          <a class="btn ghost" href={`/stjorn/mot/${m.id}/csv/tilraunir`}>Sækja tilraunir (CSV)</a>
          {m.scoring ? <a class="btn ghost" href={`/stjorn/mot/${m.id}/csv/stig`}>Sækja stigakeppni (CSV)</a> : null}
          <a class="btn ghost" href={`/stjorn/mot/${m.id}/raslistar`} target="_blank">Ráslistar til útprentunar</a>
        </p>
        {days.length === 0 && <p class="flash">Engar greinar enn. Bættu við greinum hér fyrir neðan.</p>}
        {days.map((day) => (
          <section class="panel">
            <h2>{day ? dateLong(day) : 'Dagur ekki valinn'}</h2>
            <div class="table-wrap"><table class="tbl">
              <thead><tr><th>Kl.</th><th>Kóði</th><th>Grein</th><th>Tegund</th><th class="num">Keppendur</th><th>Staða</th><th></th></tr></thead>
              <tbody>{d.events.filter((e) => e.day === day).sort(scheduleOrder).map((e) => (
                <tr><td class="nowrap">{e.time}</td><td class="small">{e.code}</td><td><a href={`/stjorn/mot/${m.id}/grein/${e.id}`}><strong>{eventTitleIs(e)}</strong></a>{!e.scoring && m.scoring ? <span class="muted small"> · ekki í stigakeppni</span> : null}</td>
                  <td class="small">{KIND_LABEL[e.kind]}</td><td class="num">{done.get(e.id) ?? 0}/{count.get(e.id) ?? 0}</td><td class={'mot-st-' + e.status}>{EVENT_STATUS[e.status]}</td>
                  <td><a class="btn ghost small" href={`/stjorn/mot/${m.id}/grein/${e.id}`}>Skrá árangur</a></td></tr>
              ))}</tbody>
            </table></div>
          </section>
        ))}
        {(REGLUGERD[m.kind] ?? []).some((v) => v.indoor === !!m.indoor) && (
          <form method="post" action={`/stjorn/mot/${m.id}/reglugerd`} class="panel mot-reg">
            <h2>Greinar samkvæmt reglugerð</h2>
            <p class="help">Setur inn greinar og flokka {MEET_KINDS[m.kind]?.label.replace(/ \(.*\)$/, '').toLowerCase()}s eins og þeim er lýst í 2. og 3. gr. reglugerðar um héraðsmót HSK í frjálsíþróttum. Greinar sem eru þegar til bætast ekki við aftur. Tíma og dag hverrar greinar má síðan stilla.</p>
            <div class="mot-row">
              <label>Útgáfa<select name="variant">{REGLUGERD[m.kind].filter((v) => v.indoor === !!m.indoor).map((v) => <option value={v.key}>{v.label} ({regEvents(v).length} greinar)</option>)}</select></label>
              <button class="btn">Setja inn greinar</button>
            </div>
          </form>
        )}
        <details class="panel" open={d.events.length === 0}>
          <summary><strong>Bæta við greinum</strong></summary>
          <form method="post" action={`/stjorn/mot/${m.id}/greinar`} class="mot-add-events">
            <fieldset><legend>Greinar</legend>
              <div class="mot-cat">{CATALOGUE.map((g) => <label class="check"><input type="checkbox" name="g" value={g.name} /> {g.name}</label>)}</div>
            </fieldset>
            <fieldset><legend>Kyn</legend>
              <label class="check"><input type="checkbox" name="gender" value="kk" checked /> Karlar / piltar</label>
              <label class="check"><input type="checkbox" name="gender" value="kvk" checked /> Konur / stúlkur</label>
              <label class="check"><input type="checkbox" name="gender" value="blandad" /> Blandað</label>
            </fieldset>
            <label>Flokkar (aðskildir með kommu)<input name="categories" value={cats} /></label>
            <div class="mot-row">
              <label>Dagur<input type="date" name="day" value={m.start_date} min={m.start_date} max={m.end_date || m.start_date} /></label>
              <label>Klukkan<input type="time" name="time" /></label>
              <label>Tilraunir í tæknigreinum<input type="number" name="attempts" value={m.attempts} min={1} max={6} /></label>
            </div>
            <p class="help">Ein grein verður til fyrir hverja samsetningu af grein, kyni og flokki, t.d. „Langstökk kvk 12 ára“. Kóði greinar (eins og „60M“ í Roster) og þyngd áhalda fyllast sjálfkrafa en má breyta í hverri grein.</p>
            <button class="btn">Bæta við greinum</button>
          </form>
        </details>
        <details class="panel">
          <summary><strong>Lesa inn úrslit úr Roster</strong></summary>
          <form method="post" action={`/stjorn/mot/${m.id}/roster`}>
            <p class="help">Opnaðu úrslitin í Roster (PDF vistað úr vafra), afritaðu allan textann og límdu hér. Greinar, keppendur og árangur bætast við mótið. Þannig má líka lesa inn eldri mót og bera stigakeppnina saman.</p>
            <div class="field"><label for="roster-text">Texti úr Roster</label><textarea id="roster-text" name="text" rows={8} placeholder="60M 60m · Men · Senior · Final · Group A (of 4) 03/21/2026, 01:30 PM&#10;Place Lane Athlete Team Bib React. Result&#10;1 3"></textarea></div>
            <div class="form-actions"><button class="btn ghost">Lesa inn</button></div>
          </form>
        </details>
      </>
    ));
  });

  app.post('/mot/:id{[0-9]+}/greinar', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    const f = await c.req.formData();
    const names = f.getAll('g').map(String);
    const genders = f.getAll('gender').map(String).filter((g): g is Gender => g === 'kk' || g === 'kvk' || g === 'blandad');
    const cats = str(f, 'categories', 500).split(',').map((s) => s.trim()).filter(Boolean);
    const day = str(f, 'day', 10), time = str(f, 'time', 5);
    const attempts = Math.min(6, Math.max(1, Number(f.get('attempts')) || m.attempts));
    const list: { name: string; gender: Gender; category: string }[] = [];
    for (const n of names) for (const cat of cats.length ? cats : ['Fullorðnir']) for (const gender of genders) list.push({ name: n, gender, category: cat });
    const n = await insertEvents(c, m, list, day, time, attempts);
    await logMeet(c.env.DB, m.id, null, userName(c), 'bætti við greinum', `${n} greinar`);
    return c.redirect(`/stjorn/mot/${m.id}?m=vistad`);
  });

  /** Greinar samkvæmt 2. og 3. gr. reglugerðar um héraðsmót HSK í frjálsíþróttum */
  app.post('/mot/:id{[0-9]+}/reglugerd', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    const f = await c.req.formData();
    const v = (REGLUGERD[m.kind] ?? []).find((x) => x.key === str(f, 'variant'));
    if (!v) return c.redirect(`/stjorn/mot/${m.id}`);
    const existing = new Set((await all<{ k: string }>(c.env.DB, `SELECT name || '|' || gender || '|' || category AS k FROM meet_events WHERE meet_id = ?`, m.id)).map((r) => r.k));
    const list = regEvents(v).filter((e) => !existing.has(`${e.name}|${e.gender}|${e.category}`));
    const n = await insertEvents(c, m, list, m.start_date, '', m.attempts);
    await logMeet(c.env.DB, m.id, null, userName(c), 'bætti við greinum samkvæmt reglugerð', `${v.label}: ${n} greinar`);
    return c.redirect(`/stjorn/mot/${m.id}?m=vistad`);
  });

  async function insertEvents(c: Context<AppEnv>, m: Meet, list: { name: string; gender: Gender; category: string }[], day: string, time: string, attempts: number) {
    const maxSort = (await one<{ s: number }>(c.env.DB, 'SELECT coalesce(max(sort), 0) AS s FROM meet_events WHERE meet_id = ?', m.id))?.s ?? 0;
    const stmts: D1PreparedStatement[] = [];
    let sort = maxSort;
    for (const e of list) {
      const g = CATALOGUE.find((x) => x.name === e.name);
      if (!g) continue;
      const senior = /^(fullorðnir|senior)$/i.test(e.category);
      stmts.push(c.env.DB.prepare(`INSERT INTO meet_events (meet_id, code, name, name_en, kind, spec, gender, category, day, time, attempts, wind, scoring, sort)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(m.id, defaultCode(g.name, e.gender, e.category), g.name, g.en, g.kind, senior ? g.spec?.[e.gender] ?? '' : '',
        e.gender, e.category, day, time, g.kind === 'stokk' || g.kind === 'kast' ? attempts : 0, g.wind && !m.indoor ? 1 : 0, m.scoring, ++sort));
    }
    if (stmts.length) await c.env.DB.batch(stmts);
    return stmts.length;
  }

  // ---------- Ein grein: stillingar og skráning árangurs ----------
  app.get('/mot/:id{[0-9]+}/grein/:eid{[0-9]+}', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    const ev = await one<MeetEvent>(c.env.DB, 'SELECT * FROM meet_events WHERE id = ? AND meet_id = ?', Number(c.req.param('eid')), m.id);
    if (!ev) return c.notFound();
    const d = await meetData(c.env.DB, m);
    const entries = d.entries.filter((e) => e.event_id === ev.id);
    const inEvent = new Set(entries.map((e) => e.athlete_id));
    const addable = d.athletes.filter((a) => !inEvent.has(a.id) && (ev.gender === 'blandad' || a.gender === ev.gender));
    const clubs = new Map(d.clubs.map((x) => [x.id, x.name]));
    return page(c, eventTitleIs(ev), 'mot', (
      <>
        <p><a class="back" href={`/stjorn/mot/${m.id}`}><Icon name="chevronLeft" />{m.name}</a></p>
        {c.req.query('vistad') != null && <div class="flash ok" role="status">Vistað. {c.req.query('vistad')} línur breyttust.</div>}
        <Athugid q={c.req.query('athugid')} />
        <EntryForm ev={ev} entries={entries} athletes={new Map(d.athletes.map((a) => [a.id, a]))} clubs={clubs} action={`/stjorn/mot/${m.id}/grein/${ev.id}`} outdoor={outdoor(m)} addable={ev.kind === 'bod' ? undefined : addable} />
        {(ev.kind === 'hlaup' || ev.kind === 'bod') && entries.length > 0 && (
          <form method="post" action={`/stjorn/mot/${m.id}/grein/${ev.id}/ridlar`} class="panel mot-inline">
            <h2>Raða í riðla og brautir</h2>
            <label>Brautir í riðli <input type="number" name="lanes" value={m.indoor ? 6 : 8} min={1} max={10} /></label>
            <label class="check"><input type="checkbox" name="random" value="1" checked /> Slembiröðun</label>
            <button class="btn ghost">Raða</button>
            <p class="help">Skiptir keppendum jafnt í riðla og gefur brautir frá miðju. Núverandi riðlar og brautir yfirskrifast.</p>
          </form>
        )}
        {ev.kind === 'bod' && (
          <form method="post" action={`/stjorn/mot/${m.id}/grein/${ev.id}/sveit`} class="panel mot-inline">
            <h2>Bæta við sveit</h2>
            <label>Heiti sveitar<input name="relay_name" required placeholder="Umf. Selfoss A" /></label>
            <label>Félag<select name="club_id"><option value="">— Gestir utan HSK —</option>{d.clubs.map((x) => <option value={x.id}>{x.name}</option>)}</select></label>
            <button class="btn ghost">Bæta við</button>
          </form>
        )}
        <details class="panel">
          <summary><strong>Stillingar greinar</strong></summary>
          <form method="post" action={`/stjorn/mot/${m.id}/grein/${ev.id}/stillingar`} class="mot-ev-settings">
            <label>Kóði<input name="code" value={ev.code} /></label>
            <label>Heiti<input name="name" value={ev.name} required /></label>
            <label>Heiti á ensku (Roster)<input name="name_en" value={ev.name_en} /></label>
            <label>Áhald / forskrift<input name="spec" value={ev.spec} placeholder="4kg eða 83.8cm / 8.5m" /></label>
            <label>Kyn<select name="gender">{(Object.keys(GENDER_LABEL) as Gender[]).map((g) => <option value={g} selected={ev.gender === g}>{GENDER_LABEL[g]}</option>)}</select></label>
            <label>Flokkur<input name="category" value={ev.category} /></label>
            <label>Umferð<select name="round">{['Úrslit', 'Undankeppni'].map((r) => <option selected={ev.round === r}>{r}</option>)}</select></label>
            <label>Lágmark í úrslit<input name="qualify" value={ev.qualify} placeholder="Q: 2.40" /></label>
            <label>Dagur<input type="date" name="day" value={ev.day} /></label>
            <label>Klukkan<input type="time" name="time" value={ev.time} /></label>
            <label>Tegund<select name="kind">{(Object.keys(KIND_LABEL) as EventKind[]).map((k) => <option value={k} selected={ev.kind === k}>{KIND_LABEL[k]}</option>)}</select></label>
            <label>Tilraunir<input type="number" name="attempts" value={ev.attempts} min={0} max={6} /></label>
            <label class="check"><input type="checkbox" name="wind" value="1" checked={!!ev.wind} /> Vindur mældur</label>
            <label class="check"><input type="checkbox" name="scoring" value="1" checked={!!ev.scoring} /> Telur í stigakeppni</label>
            <button class="btn">Vista stillingar</button>
          </form>
          <form method="post" action={`/stjorn/mot/${m.id}/grein/${ev.id}/eyda`} data-confirm="Eyða greininni og öllum árangri í henni?">
            <button class="btn ghost danger">Eyða grein</button>
          </form>
        </details>
        {entries.length > 0 && <p class="small muted">Keppandi tekinn úr grein: veldu stöðu „Mætti ekki“ eða fjarlægðu hann á síðunni Keppendur.</p>}
        {motScript()}
      </>
    ));
  });

  app.post('/mot/:id{[0-9]+}/grein/:eid{[0-9]+}', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    return saveEvent(c, m, Number(c.req.param('eid')), userName(c), `/stjorn/mot/${m.id}/grein/${c.req.param('eid')}`);
  });

  app.post('/mot/:id{[0-9]+}/grein/:eid{[0-9]+}/stillingar', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    const f = await c.req.formData();
    const kind = (Object.keys(KIND_LABEL) as EventKind[]).includes(str(f, 'kind') as EventKind) ? str(f, 'kind') : 'hlaup';
    const gender = ['kk', 'kvk', 'blandad'].includes(str(f, 'gender')) ? str(f, 'gender') : 'kk';
    await run(c.env.DB, `UPDATE meet_events SET code = ?, name = ?, name_en = ?, spec = ?, gender = ?, category = ?, round = ?, qualify = ?, day = ?, time = ?, kind = ?,
      attempts = ?, wind = ?, scoring = ?, updated_at = datetime('now') WHERE id = ? AND meet_id = ?`,
      str(f, 'code', 40), str(f, 'name', 80) || 'Grein', str(f, 'name_en', 80), str(f, 'spec', 40), gender, str(f, 'category', 40), str(f, 'round', 20) || 'Úrslit',
      str(f, 'qualify', 20), str(f, 'day', 10), str(f, 'time', 5), kind, Math.min(6, Math.max(0, Number(f.get('attempts')) || 0)), f.get('wind') === '1' ? 1 : 0,
      f.get('scoring') === '1' ? 1 : 0, Number(c.req.param('eid')), m.id);
    return c.redirect(`/stjorn/mot/${m.id}/grein/${c.req.param('eid')}?m=vistad`);
  });

  app.post('/mot/:id{[0-9]+}/grein/:eid{[0-9]+}/eyda', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    await run(c.env.DB, 'DELETE FROM meet_events WHERE id = ? AND meet_id = ?', Number(c.req.param('eid')), m.id);
    await logMeet(c.env.DB, m.id, Number(c.req.param('eid')), userName(c), 'eyddi grein');
    return c.redirect(`/stjorn/mot/${m.id}?m=eytt`);
  });

  app.post('/mot/:id{[0-9]+}/grein/:eid{[0-9]+}/ridlar', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    const f = await c.req.formData();
    const lanes = Math.min(10, Math.max(1, Number(f.get('lanes')) || 6));
    const entries = await all<DbEntry>(c.env.DB, 'SELECT * FROM meet_entries WHERE event_id = ? ORDER BY ord, id', Number(c.req.param('eid')));
    const list = [...entries];
    if (f.get('random') === '1') for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    const heats = Math.max(1, Math.ceil(list.length / lanes));
    const per = Math.ceil(list.length / heats);
    // Brautir frá miðju: 4, 5, 3, 6, 2, 7 …
    const order = (n: number) => { const mid = Math.ceil(lanes / 2); const out: number[] = []; for (let k = 0; out.length < n; k++) { const a = mid + (k % 2 ? Math.ceil(k / 2) : -Math.floor(k / 2)); if (a >= 1 && a <= lanes) out.push(a); if (k > 40) break; } return out; };
    const stmts = list.map((e, i) => { const h = Math.floor(i / per) + 1; const pos = i % per; return c.env.DB.prepare('UPDATE meet_entries SET heat = ?, lane = ? WHERE id = ?').bind(h, order(per)[pos] ?? pos + 1, e.id); });
    if (stmts.length) await c.env.DB.batch(stmts);
    return c.redirect(`/stjorn/mot/${m.id}/grein/${c.req.param('eid')}?m=vistad`);
  });

  app.post('/mot/:id{[0-9]+}/grein/:eid{[0-9]+}/sveit', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    const f = await c.req.formData();
    const name = str(f, 'relay_name', 80);
    if (name) await run(c.env.DB, 'INSERT INTO meet_entries (event_id, relay_name, relay_club_id, ord) VALUES (?, ?, ?, (SELECT coalesce(max(ord), 0) + 1 FROM meet_entries WHERE event_id = ?))',
      Number(c.req.param('eid')), name, num(f.get('club_id')), Number(c.req.param('eid')));
    return c.redirect(`/stjorn/mot/${m.id}/grein/${c.req.param('eid')}`);
  });

  // ---------- Keppendur og skráning félaga ----------
  app.get('/mot/:id{[0-9]+}/keppendur', async (c) => {
    const m = await loadMeet(c);
    if (!m) return c.notFound();
    const u = c.get('user')!;
    const manage = canManage(c);
    const d = await meetData(c.env.DB, m);
    const clubFilter = manage ? num(c.req.query('felag')) : u.club_id;
    const athletes = d.athletes.filter((a) => clubFilter == null || a.club_id === clubFilter);
    const evById = new Map(d.events.map((e) => [e.id, e]));
    const evOf = (a: MeetAthlete) => d.entries.filter((e) => e.athlete_id === a.id).map((e) => evById.get(e.event_id)).filter(Boolean) as MeetEvent[];
    const canAdd = manage || regOpen(m);
    const clubName = new Map(d.clubs.map((x) => [x.id, x.name]));
    const genders = ['kk', 'kvk'] as const;
    const people = new Map((await all<{ id: number; birth_date: string | null; has_kt: number; no_kt: number }>(c.env.DB,
      `SELECT p.id, p.birth_date, (p.kt_hash IS NOT NULL) AS has_kt, p.no_kt FROM persons p WHERE p.id IN (SELECT person_id FROM meet_athletes WHERE meet_id = ?)`, m.id)).map((p) => [p.id, p]));
    const personInfo = (a: MeetAthlete) => {
      const p = a.person_id != null ? people.get(a.person_id) : undefined;
      if (!p) return a.birth_year ? `f. ${a.birth_year} · kennitölu vantar` : 'Kennitölu vantar';
      return `f. ${dmy(p.birth_date) || a.birth_year || '?'}${p.has_kt ? ' · kennitala skráð' : p.no_kt ? ' · án íslenskrar kennitölu' : ' · kennitölu vantar'}`;
    };
    return page(c, `${m.name}: keppendur`, 'mot', (
      <>
        <p><a class="back" href="/stjorn/mot"><Icon name="chevronLeft" />Öll mót</a></p>
        <div class="title-row"><h1>{m.name}</h1><span class="muted">{meetDates(m)} · {m.location}</span></div>
        {manage && <Tabs m={m} on="/keppendur" />}
        <Athugid q={c.req.query('athugid')} />
        {!manage && (regOpen(m)
          ? <div class="flash ok" role="status">Skráning er opin{m.reg_deadline ? ` til og með ${dateLong(m.reg_deadline)}` : ''}. Þú skráir keppendur {clubName.get(u.club_id ?? 0) ?? 'þíns félags'}.</div>
          : <p class="flash">Skráning er lokuð. Hafðu samband við mótsstjóra ef breyta þarf skráningu.</p>)}
        {manage && (
          <form method="get" class="toolbar filter-bar">
            <div class="fb-field"><label for="mk-felag">Félag</label><select id="mk-felag" name="felag" data-autosubmit><option value="">Öll félög</option>{d.clubs.map((x) => <option value={x.id} selected={clubFilter === x.id}>{x.name}</option>)}</select></div>
            <span class="muted">{athletes.length} keppendur</span>
          </form>
        )}
        {canAdd && (
          <details class="panel" open={athletes.length === 0}>
            <summary><strong>Skrá keppanda</strong></summary>
            <form method="post" action={`/stjorn/mot/${m.id}/keppendur`} class="mot-athlete-form">
              <div class="mot-row">
                <label class="mot-pname">Nafn<input name="name" required autocomplete="off" data-psearch /></label>
                <label>Kennitala<input name="kt" inputmode="numeric" autocomplete="off" placeholder="000000-0000" size={12} data-kt /></label>
                <label>Kyn<select name="gender"><option value="kk">Karl / piltur</option><option value="kvk">Kona / stúlka</option></select></label>
              </div>
              <input type="hidden" name="person_id" value="" data-person-id /><input type="hidden" name="person_key" value="" data-person-key />
              <div class="mot-psuggest" data-psuggest hidden></div>
              <p class="help" data-ppicked hidden></p>
              <div class="mot-row">
                <label class="check"><input type="checkbox" name="no_kt" value="1" data-nokt /> Án íslenskrar kennitölu (erlendur keppandi)</label>
                <label data-bd hidden>Fæðingardagur<input type="date" name="birth_date" /></label>
              </div>
              <p class="help">Kennitala er skylda svo aldursflokkur sé réttur (5. gr. reglugerðar). Ef hún er ekki við höndina má leita að keppandanum í einstaklingaskrá HSK með því að slá inn nafnið. Kennitalan er dulkóðuð og aðeins stjórnendur HSK sjá hana; aðrir sjá fæðingardag.</p>
              {manage ? (
                <div class="mot-row">
                  <label>Félag<select name="club_id"><option value="">— Gestur utan HSK —</option>{d.clubs.map((x) => <option value={x.id} selected={clubFilter === x.id}>{x.name}</option>)}</select></label>
                  <label>Félag gests<input name="club_name" placeholder="T.d. FH" /></label>
                  <label>Lið<input name="team" placeholder="T.d. Ungmennafélag Selfoss 11 ára" /></label>
                  <label>Keppnisnúmer<input name="bib" size={5} /></label>
                </div>
              ) : <input type="hidden" name="club_id" value={String(u.club_id ?? '')} />}
              {genders.map((g) => (
                <fieldset class="mot-evpick" data-gender={g} hidden={g !== 'kk'}>
                  <legend>Greinar</legend>
                  {d.events.filter((e) => (e.gender === g || e.gender === 'blandad') && e.kind !== 'bod' && !/undan/i.test(e.round)).sort(scheduleOrder).map((e) =>
                    <label class="check"><input type="checkbox" name={`ev_${g}`} value={e.id} /> {eventTitleIs(e)}</label>)}
                </fieldset>
              ))}
              <button class="btn">Skrá keppanda</button>
            </form>
            {raw(`<script>(()=>{const f=document.querySelector('.mot-athlete-form');if(!f)return;const s=f.querySelector('[name=gender]');const t=()=>f.querySelectorAll('.mot-evpick').forEach(x=>{x.hidden=x.dataset.gender!==s.value});s.addEventListener('change',t);t();})();</script>`)}
            <script src={asset('/js/einstaklingar.js')} defer></script>
          </details>
        )}
        {canAdd && (
          <details class="panel">
            <summary><strong>Lesa inn keppendur úr CSV</strong></summary>
            <form method="post" action={`/stjorn/mot/${m.id}/keppendur/csv`} enctype="multipart/form-data">
              <p class="help">Dálkar: <code>Nafn;Kennitala;Kyn;Greinar</code>{manage ? <>; og má bæta við <code>Félag</code></> : null}. Kyn er <code>kk</code> eða <code>kvk</code>. Greinar eru kóðar greina aðskildir með kommu, t.d. <code>60m KK 12 ára, Langstökk KK 12 ára</code>. Fyrsta línan má vera fyrirsagnir.</p>
              <input type="file" name="file" accept=".csv,.txt,text/csv" required />
              <button class="btn ghost">Lesa inn</button>
            </form>
          </details>
        )}
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>Keppandi</th><th>Félag</th><th>Greinar</th>{canAdd && <th></th>}</tr></thead>
          <tbody>{athletes.length ? athletes.map((a) => (
            <tr><td><strong>{a.name}</strong>{a.bib ? <span class="muted small"> #{a.bib}</span> : null}
              <br /><span class="muted small">{personInfo(a)}</span></td>
              <td class="small">{a.club_id != null ? clubName.get(a.club_id) : <>{a.club_name || 'Gestur'} <span class="muted">(gestur)</span></>}{a.team ? <><br /><span class="muted">{a.team}</span></> : null}</td>
              <td class="small">{evOf(a).map((e) => e.code || eventTitleIs(e)).join(', ')}</td>
              {canAdd && <td><form method="post" action={`/stjorn/mot/${m.id}/keppendur/${a.id}/eyda`} data-confirm="Fjarlægja keppandann og allan árangur hans á mótinu?"><button class="btn ghost small">Fjarlægja</button></form></td>}</tr>
          )) : <tr><td colspan={4} class="muted">Engir keppendur skráðir.</td></tr>}</tbody>
        </table></div>
      </>
    ));
  });

  async function addAthlete(c: Context<AppEnv>, m: Meet, a: { name: string; kt?: string; person_id?: number | null; person_key?: string; no_kt?: boolean; birth_date?: string; gender: Gender; club_id: number | null; club_name: string; team: string; bib: string }, eventIds: number[]) {
    const db = c.env.DB;
    const u = c.get('user')!;
    const r = await resolvePerson(c.env, { name: a.name, kt: a.kt, personId: a.person_id, personKey: a.person_key, noKt: a.no_kt, birthDate: a.birth_date, clubId: a.club_id, gender: a.gender },
      u.name || u.email, canManage(c) ? null : u.club_id);
    if (!r.person) return { id: null, problems: [r.error ?? 'Ekki tókst að skrá keppandann.'] };
    const p = r.person;
    // Aldur ræður greinum og flokkum: án kennitölu (eða fæðingardags) er ekki hægt að skrá á mót
    if (!p.birth_date) return { id: null, problems: [`Kennitölu vantar fyrir ${p.name}. Hún þarf að fylgja skráningu á mót svo aldurinn sé réttur.`] };
    const year = p.birth_date ? Number(p.birth_date.slice(0, 4)) : null;
    const existing = await one<{ id: number }>(db, 'SELECT id FROM meet_athletes WHERE meet_id = ? AND (person_id = ? OR (person_id IS NULL AND lower(name) = lower(?)))', m.id, p.id, p.name);
    const id = existing?.id ?? Number((await run(db, `INSERT INTO meet_athletes (meet_id, name, birth_year, gender, club_id, club_name, team, bib, guest, registered_by, person_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      m.id, p.name, year, a.gender, a.club_id, a.club_name, a.team, a.bib, a.club_id == null ? 1 : 0, u.id, p.id)).meta.last_row_id);
    if (existing) await run(db, 'UPDATE meet_athletes SET person_id = ?, birth_year = coalesce(?, birth_year) WHERE id = ?', p.id, year, id);
    const problems = await addChecked(db, m, id, { name: p.name, birth_year: year, club_id: a.club_id }, eventIds);
    return { id, problems };
  }

  const warn = (problems: string[]) => problems.length ? `athugid=${encodeURIComponent(problems.slice(0, 8).join('\n'))}` : '';

  app.post('/mot/:id{[0-9]+}/keppendur', async (c) => {
    const m = await loadMeet(c);
    if (!m) return c.notFound();
    const manage = canManage(c);
    if (!manage && !regOpen(m)) return c.text('Skráning er lokuð.', 403);
    const u = c.get('user')!;
    const f = await c.req.formData();
    const name = str(f, 'name', 120);
    if (!name) return c.redirect(`/stjorn/mot/${m.id}/keppendur`);
    const gender: Gender = str(f, 'gender') === 'kvk' ? 'kvk' : 'kk';
    const club = manage ? num(f.get('club_id')) : u.club_id;
    const { problems } = await addAthlete(c, m, { name, kt: str(f, 'kt', 20), person_id: num(f.get('person_id')), person_key: str(f, 'person_key', 120), no_kt: f.get('no_kt') === '1', birth_date: str(f, 'birth_date', 10),
      gender, club_id: club, club_name: club == null ? str(f, 'club_name', 80) : '', team: manage ? str(f, 'team', 80) : '', bib: manage ? str(f, 'bib', 10) : '' },
      f.getAll(`ev_${gender}`).map(Number));
    await logMeet(c.env.DB, m.id, null, userName(c), 'skráði keppanda', name);
    const q = [manage && club != null ? `felag=${club}` : '', warn(problems)].filter(Boolean).join('&');
    return c.redirect(`/stjorn/mot/${m.id}/keppendur${q ? `?${q}` : ''}#skra`);
  });

  app.post('/mot/:id{[0-9]+}/keppendur/csv', async (c) => {
    const m = await loadMeet(c);
    if (!m) return c.notFound();
    const manage = canManage(c);
    if (!manage && !regOpen(m)) return c.text('Skráning er lokuð.', 403);
    const file = (await c.req.formData()).get('file');
    if (!(file instanceof File)) return c.redirect(`/stjorn/mot/${m.id}/keppendur`);
    const text = (await file.text()).replace(/^﻿/, '');
    const d = await meetData(c.env.DB, m);
    const sep = (text.split('\n')[0].match(/;/g)?.length ?? 0) >= (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
    const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
    let n = 0;
    const problems: string[] = [];
    for (const line of text.split(/\r?\n/)) {
      const cols = line.split(sep).map((x) => x.trim().replace(/^"|"$/g, ''));
      if (!cols[0] || /^nafn$/i.test(cols[0])) continue;
      const gender: Gender = /^(kvk|k|kona|stúlka|w|f)$/i.test(cols[2] ?? '') ? 'kvk' : 'kk';
      const codes = (cols[3] ?? '').split(sep === ';' ? ',' : '|').map(norm).filter(Boolean);
      const evIds = d.events.filter((e) => codes.includes(norm(e.code)) || codes.includes(norm(eventTitleIs(e)))).map((e) => e.id);
      let club = manage ? null : c.get('user')!.club_id;
      if (manage && cols[4]) club = d.clubs.find((x) => norm(x.name) === norm(cols[4]))?.id ?? null;
      const r = await addAthlete(c, m, { name: cols[0].slice(0, 120), kt: /^\d{4}$/.test(cols[1] ?? '') ? '' : cols[1], gender, club_id: club, club_name: club == null ? (cols[4] ?? '') : '', team: '', bib: '' }, evIds);
      problems.push(...r.problems);
      n++;
    }
    await logMeet(c.env.DB, m.id, null, userName(c), 'las inn keppendur úr CSV', `${n} keppendur`);
    return c.redirect(`/stjorn/mot/${m.id}/keppendur?m=vistad${problems.length ? `&${warn(problems)}` : ''}`);
  });

  app.post('/mot/:id{[0-9]+}/keppendur/:aid{[0-9]+}/eyda', async (c) => {
    const m = await loadMeet(c);
    if (!m) return c.notFound();
    const manage = canManage(c);
    if (!manage && !regOpen(m)) return c.text('Skráning er lokuð.', 403);
    const a = await one<MeetAthlete>(c.env.DB, 'SELECT * FROM meet_athletes WHERE id = ? AND meet_id = ?', Number(c.req.param('aid')), m.id);
    if (!a || (!manage && (c.get('user')!.club_id == null || a.club_id !== c.get('user')!.club_id))) return c.notFound();
    await run(c.env.DB, 'DELETE FROM meet_athletes WHERE id = ?', a.id);
    await logMeet(c.env.DB, m.id, null, userName(c), 'fjarlægði keppanda', a.name);
    return c.redirect(`/stjorn/mot/${m.id}/keppendur`);
  });

  // ---------- Úrslit og stigakeppni ----------
  app.get('/mot/:id{[0-9]+}/urslit', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    const d = await meetData(c.env.DB, m);
    const clubs = new Map(d.clubs.map((x) => [x.id, x.name]));
    const athletes = new Map(d.athletes.map((a) => [a.id, a]));
    const by = new Map<number, DbEntry[]>();
    for (const e of d.entries) by.set(e.event_id, [...(by.get(e.event_id) ?? []), e]);
    const t = m.scoring ? teamScores(d.events, by, athletes, rulesOf(m), d.clubs.map((x) => x.id), relayClub) : null;
    const log = await all<{ who: string; action: string; data: string; at: string }>(c.env.DB, 'SELECT who, action, data, at FROM meet_log WHERE meet_id = ? ORDER BY id DESC LIMIT 40', m.id);
    return page(c, `${m.name}: úrslit`, 'mot', (
      <>
        <p><a class="back" href="/stjorn/mot"><Icon name="chevronLeft" />Öll mót</a></p>
        <div class="title-row"><h1>{m.name}</h1><span class="muted">{meetDates(m)} · {m.location}</span></div>
        <Tabs m={m} on="/urslit" />
        {t && <section class="panel"><h2>Heildarstigakeppni</h2><p class="help">Stig: {rulesOf(m).points.join('–')}{m.relay_factor !== 1 ? `, boðhlaup ×${m.relay_factor}` : ''}{m.max_events ? `, stig í mest ${m.max_events} greinum á keppanda` : ''}. Jöfn sæti deila stigum; gestir fá ekki stig.</p><TeamTableView t={t} clubs={clubs} athletes={athletes} /></section>}
        <section class="panel"><h2>Úrslit greina</h2>
          {[...d.events].sort(scheduleOrder).map((ev) => <EventResults ev={ev} entries={by.get(ev.id) ?? []} athletes={athletes} clubs={clubs} outdoor={outdoor(m)} />)}
        </section>
        <section class="panel"><h2>Breytingaskrá</h2>
          <ul class="small mot-log">{log.map((l) => <li><span class="muted">{l.at.slice(5, 16).replace('T', ' ')}</span> {l.who} {l.action}{l.data ? `: ${l.data.slice(0, 120)}` : ''}</li>)}</ul>
        </section>
      </>
    ));
  });

  app.get('/mot/:id{[0-9]+}/csv/:kind{urslit|tilraunir|stig}', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    const d = await meetData(c.env.DB, m);
    const kind = c.req.param('kind');
    const body = kind === 'urslit' ? resultsCsv(d) : kind === 'tilraunir' ? attemptsCsv(d) : teamCsv(d, rulesOf(m), relayClub);
    return csvResponse(c, `${m.slug}-${kind}.csv`, body);
  });

  app.get('/mot/:id{[0-9]+}/raslistar', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    const d = await meetData(c.env.DB, m);
    const athletes = new Map(d.athletes.map((a) => [a.id, a]));
    const clubs = new Map(d.clubs.map((x) => [x.id, x.name]));
    const body = [...d.events].sort(scheduleOrder).map((ev) => {
      const list = rankEvent(ev, d.entries.filter((e) => e.event_id === ev.id)).sort((a, b) => (a.heat - b.heat) || ((a.lane ?? 99) - (b.lane ?? 99)) || (a.ord - b.ord));
      const rows = list.map((e) => { const a = e.athlete_id != null ? athletes.get(e.athlete_id) : undefined; return `<tr><td>${e.heat}</td><td>${e.lane ?? ''}</td><td>${esc(a ? athleteLabel(a) : e.relay_name)}</td><td>${esc(a ? (a.club_id != null ? clubs.get(a.club_id) ?? '' : a.club_name) : '')}</td>${ev.kind === 'stokk' || ev.kind === 'kast' ? Array.from({ length: ev.attempts }, () => '<td class="b"></td>').join('') : '<td class="b"></td>'}</tr>`; }).join('');
      return `<section><h2>${esc(eventTitleIs(ev))}</h2><p>${esc(dmy(ev.day))} ${esc(ev.time)} · ${esc(ev.code)}</p><table><thead><tr><th>Riðill</th><th>Braut</th><th>Keppandi</th><th>Félag</th>${ev.kind === 'stokk' || ev.kind === 'kast' ? Array.from({ length: ev.attempts }, (_, i) => `<th>${i + 1}</th>`).join('') : '<th>Árangur</th>'}</tr></thead><tbody>${rows}</tbody></table></section>`;
    }).join('');
    c.header('Cache-Control', 'no-store');
    return c.html(`<!doctype html><html lang="is"><head><meta charset="utf-8"><title>Ráslistar – ${esc(m.name)}</title><style>body{font:13px/1.4 system-ui,sans-serif;margin:16px}h1{font-size:20px}h2{font-size:15px;margin:0}section{break-inside:avoid;margin:0 0 18px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:3px 6px;text-align:left}td.b{min-width:52px}p{margin:2px 0 6px;color:#555}</style></head><body><h1>${esc(m.name)} · ${esc(meetDates(m))} · ${esc(m.location)}</h1>${body}<script>window.print()</script></body></html>`);
  });

  // ---------- Greinastjórar ----------
  app.get('/mot/:id{[0-9]+}/greinastjorar', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    const d = await meetData(c.env.DB, m);
    const officials = await all<Official>(c.env.DB, 'SELECT * FROM meet_officials WHERE meet_id = ? ORDER BY id', m.id);
    const origin = new URL(c.req.url).origin;
    const evName = new Map(d.events.map((e) => [e.id, e.code || eventTitleIs(e)]));
    return page(c, `${m.name}: greinastjórar`, 'mot', (
      <>
        <p><a class="back" href="/stjorn/mot"><Icon name="chevronLeft" />Öll mót</a></p>
        <div class="title-row"><h1>{m.name}</h1><span class="muted">{meetDates(m)} · {m.location}</span></div>
        <Tabs m={m} on="/greinastjorar" />
        <p class="lead">Greinastjóri fær tengil (eða QR-kóða) sem opnar skráningu árangurs í sínum greinum í síma. Ekkert lykilorð þarf og tengillinn hættir að virka eftir gildisdaginn.</p>
        <form method="post" action={`/stjorn/mot/${m.id}/greinastjorar`} class="panel mot-off-form">
          <h2>Nýr greinastjóri</h2>
          <div class="mot-row">
            <label>Nafn<input name="name" required placeholder="T.d. foreldri eða dómari" /></label>
            <label>Gildir til og með<input type="date" name="valid_until" value={m.end_date || m.start_date} required /></label>
          </div>
          <fieldset><legend>Greinar (engin valin = allar greinar mótsins)</legend>
            <div class="mot-cat">{[...d.events].sort(scheduleOrder).map((e) => <label class="check"><input type="checkbox" name="ev" value={e.id} /> {e.code || eventTitleIs(e)}</label>)}</div>
          </fieldset>
          <button class="btn">Búa til tengil</button>
        </form>
        <div class="mot-officials">{officials.map((o) => {
          const url = `${origin}/motaskraning/${o.token}`;
          const evs = officialEvents(o);
          return (
            <section class={'panel mot-official' + (o.valid_until < today() ? ' expired' : '')}>
              <div class="mot-qr" data-qr={url}></div>
              <div>
                <h3>{o.name}</h3>
                <p class="small">{evs.length ? evs.map((id) => evName.get(id) ?? '').filter(Boolean).join(', ') : 'Allar greinar'}</p>
                <p class="small">{o.valid_until < today() ? <strong>Útrunninn</strong> : <>Gildir til og með {dateLong(o.valid_until)}</>}</p>
                <p class="mot-link"><input readonly value={url} onclick="this.select()" aria-label="Tengill" /></p>
                <form method="post" action={`/stjorn/mot/${m.id}/greinastjorar/${o.id}/eyda`}><button class="btn ghost small">Loka tenglinum</button></form>
              </div>
            </section>
          );
        })}</div>
        {raw(`<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js"></script><script>(()=>{if(typeof qrcode!=='function')return;document.querySelectorAll('[data-qr]').forEach(el=>{const q=qrcode(0,'M');q.addData(el.dataset.qr);q.make();el.innerHTML=q.createSvgTag({cellSize:4,margin:2,scalable:true});});})();</script>`)}
      </>
    ));
  });

  app.post('/mot/:id{[0-9]+}/greinastjorar', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    const f = await c.req.formData();
    const until = str(f, 'valid_until', 10);
    await run(c.env.DB, 'INSERT INTO meet_officials (meet_id, name, token, event_ids, valid_until) VALUES (?, ?, ?, ?, ?)', m.id, str(f, 'name', 80) || 'Greinastjóri', randomToken(),
      JSON.stringify(f.getAll('ev').map(Number).filter(Boolean)), /^\d{4}-\d{2}-\d{2}$/.test(until) ? until : m.end_date || m.start_date);
    await logMeet(c.env.DB, m.id, null, userName(c), 'bjó til tengil fyrir greinastjóra', str(f, 'name', 80));
    return c.redirect(`/stjorn/mot/${m.id}/greinastjorar`);
  });

  app.post('/mot/:id{[0-9]+}/greinastjorar/:oid{[0-9]+}/eyda', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    await run(c.env.DB, 'DELETE FROM meet_officials WHERE id = ? AND meet_id = ?', Number(c.req.param('oid')), m.id);
    return c.redirect(`/stjorn/mot/${m.id}/greinastjorar`);
  });

  // ---------- Stillingar ----------
  app.get('/mot/:id{[0-9]+}/stillingar', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    return page(c, `${m.name}: stillingar`, 'mot', (
      <>
        <p><a class="back" href="/stjorn/mot"><Icon name="chevronLeft" />Öll mót</a></p>
        <div class="title-row"><h1>{m.name}</h1></div>
        <Tabs m={m} on="/stillingar" />
        <form method="post" action={`/stjorn/mot/${m.id}/stillingar`} class="panel mot-settings">
          <label>Heiti<input name="name" value={m.name} required /></label>
          <label>Staður<input name="location" value={m.location} /></label>
          <div class="mot-row">
            <label>Fyrsti dagur<input type="date" name="start_date" value={m.start_date} /></label>
            <label>Síðasti dagur<input type="date" name="end_date" value={m.end_date} /></label>
            <label>Skráningarfrestur félaga<input type="date" name="reg_deadline" value={m.reg_deadline} /></label>
          </div>
          <label>Tegund móts<select name="kind">{Object.entries(MEET_KINDS).map(([k, v]) => <option value={k} selected={m.kind === k}>{v.label}</option>)}</select></label>
          <p class="help">Tegundin ræður reglum úr reglugerð um héraðsmót HSK í frjálsíþróttum: aldursflokkum (5. gr.), gestum (6. gr.) og sérverðlaunum (9. gr.).</p>
          <label>Staða<select name="status">{Object.entries(MEET_STATUS).map(([k, v]) => <option value={k} selected={m.status === k}>{v}</option>)}</select></label>
          <p class="help">„Skráning opin“: formenn aðildarfélaga sjá mótið í vefumsjón og skrá keppendur síns félags fram að fresti.</p>
          <label class="check"><input type="checkbox" name="indoor" value="1" checked={!!m.indoor} /> Innanhúss</label>
          <label class="check"><input type="checkbox" name="published" value="1" checked={!!m.published} /> Birta mótið og lifandi úrslit á vefnum</label>
          <h2>Stigakeppni félaga</h2>
          <label class="check"><input type="checkbox" name="scoring" value="1" checked={!!m.scoring} /> Stigakeppni milli aðildarfélaga</label>
          <div class="mot-row">
            <label>Stig fyrir sæti<input name="points" value={m.points} /></label>
            <label>Margfaldari í boðhlaupi<input name="relay_factor" value={String(m.relay_factor)} inputmode="decimal" size={4} /></label>
            <label>Hámark greina á keppanda<input name="max_events" value={m.max_events ?? ''} inputmode="numeric" size={4} placeholder="ekkert" /></label>
          </div>
          <p class="help">Sjálfgefið 6–5–4–3–2–1 eins og í Roster og Þór. Jöfn sæti deila stigunum. Keppendur utan HSK (gestir) fá ekki stig og stig færast niður. Hámark greina: á héraðsmóti fullorðinna er heimilt að keppa í 6 greinum auk boðhlaups (4. gr.); skráning í fleiri greinar er stöðvuð.</p>
          <label class="check"><input type="checkbox" name="guests_allowed" value="1" checked={!!m.guests_allowed} /> Gestir utan HSK leyfðir í öllum greinum</label>
          <p class="help">Samkvæmt 6. gr. eru gestir aðeins heimilir í 5000 m hlaupi karla á héraðsmóti utanhúss (Jónshlaupi). Önnur gestaþátttaka er háð samþykki stjórnar frjálsíþróttaráðs HSK. Gestir fá aldrei stig.</p>
          <label>Sjálfgefinn fjöldi tilrauna<input type="number" name="attempts" value={m.attempts} min={1} max={6} /></label>
          <label>Athugasemdir<textarea name="notes" rows={3}>{m.notes}</textarea></label>
          <button class="btn">Vista</button>
        </form>
        <form method="post" action={`/stjorn/mot/${m.id}/eyda`} class="panel" onsubmit="return prompt('Skrifaðu EYÐA til að eyða mótinu og öllum gögnum þess')==='EYÐA'">
          <h2>Eyða móti</h2>
          <button class="btn ghost danger">Eyða mótinu</button>
        </form>
      </>
    ));
  });

  app.post('/mot/:id{[0-9]+}/stillingar', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    const f = await c.req.formData();
    const date = (k: string) => { const v = str(f, k, 10); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; };
    const status = Object.keys(MEET_STATUS).includes(str(f, 'status')) ? str(f, 'status') : m.status;
    await run(c.env.DB, `UPDATE meets SET name = ?, location = ?, start_date = ?, end_date = ?, reg_deadline = ?, status = ?, indoor = ?, published = ?, scoring = ?, points = ?,
      relay_factor = ?, max_events = ?, attempts = ?, notes = ?, kind = ?, guests_allowed = ?, updated_at = datetime('now') WHERE id = ?`,
      str(f, 'name') || m.name, str(f, 'location'), date('start_date') || m.start_date, date('end_date') || date('start_date') || m.end_date, date('reg_deadline'), status,
      f.get('indoor') === '1' ? 1 : 0, f.get('published') === '1' ? 1 : 0, f.get('scoring') === '1' ? 1 : 0, str(f, 'points', 60) || '6,5,4,3,2,1',
      Number(String(f.get('relay_factor') ?? '1').replace(',', '.')) || 1, num(f.get('max_events')), Math.min(6, Math.max(1, Number(f.get('attempts')) || 6)), str(f, 'notes', 2000),
      MEET_KINDS[str(f, 'kind')] ? str(f, 'kind') : m.kind, f.get('guests_allowed') === '1' ? 1 : 0, m.id);
    await logMeet(c.env.DB, m.id, null, userName(c), 'breytti stillingum');
    return c.redirect(`/stjorn/mot/${m.id}/stillingar?m=vistad`);
  });

  app.post('/mot/:id{[0-9]+}/eyda', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    await run(c.env.DB, 'DELETE FROM meets WHERE id = ?', m.id);
    return c.redirect('/stjorn/mot?m=eytt');
  });

  // ---------- Innlestur úr Roster ----------
  app.post('/mot/:id{[0-9]+}/roster', async (c) => {
    const m = await loadMeet(c);
    if (!m || !canManage(c)) return c.notFound();
    const text = String((await c.req.formData()).get('text') ?? '');
    const clubs = await all<{ id: number; name: string }>(c.env.DB, 'SELECT id, name FROM clubs');
    const parsed = parseRoster(text);
    if (!parsed.events.length) return c.redirect(`/stjorn/mot/${m.id}?villa=roster`);
    const r = rosterToMeet(parsed, clubs);
    const db = c.env.DB;
    const maxSort = (await one<{ s: number }>(db, 'SELECT coalesce(max(sort), 0) AS s FROM meet_events WHERE meet_id = ?', m.id))?.s ?? 0;
    const evIds = new Map<string, number>();
    for (const [i, e] of r.events.entries()) {
      const res = await run(db, `INSERT INTO meet_events (meet_id, code, name, name_en, kind, spec, gender, category, round, qualify, day, time, attempts, wind, scoring, heat_info, sort, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'lokid')`, m.id, e.code, e.name, e.name_en, e.kind, e.spec, e.gender, e.category, e.round, e.qualify, e.day, e.time,
        e.kind === 'stokk' || e.kind === 'kast' ? m.attempts : 0, !m.indoor && CATALOGUE.find((x) => x.en === e.name_en)?.wind ? 1 : 0, /undan/i.test(e.round) ? 0 : m.scoring, JSON.stringify(e.heatInfo), maxSort + i + 1);
      evIds.set(e.key, Number(res.meta.last_row_id));
    }
    const aIds = new Map<string, number>();
    for (const a of r.athletes) {
      const ex = await one<{ id: number }>(db, 'SELECT id FROM meet_athletes WHERE meet_id = ? AND name = ? AND coalesce(birth_year, 0) = coalesce(?, 0)', m.id, a.name, a.birth_year);
      aIds.set(a.key, ex?.id ?? Number((await run(db, 'INSERT INTO meet_athletes (meet_id, name, birth_year, country, club_id, club_name, team, gender, guest) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        m.id, a.name, a.birth_year, a.country, a.club_id, a.club_name, a.team, a.gender, a.club_id == null ? 1 : 0)).meta.last_row_id));
    }
    const stmts = r.entries.map((e, i) => db.prepare(`INSERT INTO meet_entries (event_id, athlete_id, heat, lane, ord, result, status, wind, flag, attempts, heights, place_override, updated_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Roster')`).bind(evIds.get(e.eventKey)!, aIds.get(e.athleteKey)!, e.heat, e.lane, i, e.result, e.status, e.wind, e.flag, e.attempts, e.heights, e.place));
    for (let i = 0; i < stmts.length; i += 80) await db.batch(stmts.slice(i, i + 80));
    await logMeet(db, m.id, null, userName(c), 'las inn úrslit úr Roster', `${r.events.length} greinar, ${r.athletes.length} keppendur, ${r.entries.length} línur`);
    return c.redirect(`/stjorn/mot/${m.id}?m=vistad`);
  });
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));

/** Vistar form greinar; svarar JSON þegar síminn sendir með fetch (svo skráning geti beðið eftir neti) */
export async function saveEvent(c: Context<AppEnv>, m: Meet, eventId: number, who: string, back: string) {
  const db = c.env.DB;
  const ev = await one<MeetEvent>(db, 'SELECT * FROM meet_events WHERE id = ? AND meet_id = ?', eventId, m.id);
  if (!ev) return c.notFound();
  const f = await c.req.formData();
  const entries = await all<DbEntry>(db, 'SELECT * FROM meet_entries WHERE event_id = ?', ev.id);
  const conflicts: string[] = [];
  const invalid: string[] = [];
  const n = await saveEventForm(db, ev, entries, f, who, conflicts, invalid);
  let problems: string[] = [];
  const rows = conflicts.filter((x) => /^\d+$/.test(x)).length;
  const fields = conflicts.length - rows;
  if (rows) problems.push(`${rows} ${rows === 1 ? 'lína var' : 'línur voru'} ekki vistaðar því annar hefur breytt þeim síðan síðan var opnuð. Farðu yfir þær og skráðu aftur ef þarf.`);
  if (fields) problems.push('Staða greinar, vindur eða hæðir voru ekki vistuð því annar hefur breytt þeim síðan síðan var opnuð. Farðu yfir og skráðu aftur ef þarf.');
  if (invalid.length) {
    const names = await all<{ name: string }>(db, `SELECT a.name FROM meet_entries e JOIN meet_athletes a ON a.id = e.athlete_id WHERE e.id IN (${invalid.map(() => '?').join(', ')})`, ...invalid);
    problems.push(`Árangur ${names.map((x) => x.name).join(', ')} var ekki vistaður: tilraun var ólæsileg eða óraunhæf. Skráðu metra með tveimur aukastöfum, t.d. 6,45.`);
  }
  if (f.get('do') === 'add') {
    const aid = Number(f.get('add_athlete'));
    const a = aid ? await one<MeetAthlete>(db, 'SELECT * FROM meet_athletes WHERE id = ? AND meet_id = ?', aid, m.id) : null;
    if (a) problems = await addChecked(db, m, a.id, a, [ev.id]);
  }
  if (n) await logMeet(db, m.id, ev.id, who, `skráði árangur í ${ev.code || eventTitleIs(ev)}`, `${n} línur`);
  if (c.req.header('x-mot-fetch') === '1') return c.json({ ok: true, changed: n, problems, conflicts });
  return c.redirect(`${back}?vistad=${n}${problems.length ? `&athugid=${encodeURIComponent(problems.join('\n'))}` : ''}`);
}

/** Greinastjórar: skráning án innskráningar með tímabundnum tengli (utan /stjorn) */
export function registerMotOfficials(app: Hono<AppEnv>) {
  const shell = (title: string, body: string) => `<!doctype html><html lang="is"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} – Mótakerfi HSK</title><link rel="icon" href="/img/hsk-merki.svg" type="image/svg+xml"><link rel="stylesheet" href="${asset('/css/admin.css')}"><link rel="stylesheet" href="${asset('/css/tables.css')}"></head><body class="mot-official-body"><main class="mot-official-main">${body}</main><script src="${asset('/js/tables.js')}" defer></script><script src="${asset('/js/mot.js')}" defer></script></body></html>`;
  async function ctx(c: Context<AppEnv>) {
    const o = await officialByToken(c.env.DB, c.req.param('token') ?? '', today());
    if (!o) return null;
    const m = await getMeet(c.env.DB, o.meet_id);
    return m ? { o, m } : null;
  }
  const gone = (c: Context<AppEnv>) => { c.header('Cache-Control', 'no-store'); return c.html(shell('Tengill ógildur', '<h1>Tengillinn er ekki lengur virkur</h1><p>Hafðu samband við mótsstjóra til að fá nýjan tengil.</p>'), 404); };

  app.get('/motaskraning/:token', async (c) => {
    const x = await ctx(c);
    if (!x) return gone(c);
    const d = await meetData(c.env.DB, x.m);
    const allowed = officialEvents(x.o);
    const evs = d.events.filter((e) => !allowed.length || allowed.includes(e.id)).sort(scheduleOrder);
    const cnt = (id: number) => d.entries.filter((e) => e.event_id === id).length;
    c.header('Cache-Control', 'no-store');
    return c.html(shell(x.m.name, `<p class="muted">Greinastjóri: ${esc(x.o.name)}</p><h1>${esc(x.m.name)}</h1><ul class="mot-off-list">${evs.map((e) => `<li><a href="/motaskraning/${esc(x.o.token)}/${e.id}"><strong>${esc(eventTitleIs(e))}</strong><span>${esc(e.time)} · ${cnt(e.id)} keppendur · ${esc(EVENT_STATUS[e.status] ?? '')}</span></a></li>`).join('')}</ul>`));
  });

  app.get('/motaskraning/:token/:eid{[0-9]+}', async (c) => {
    const x = await ctx(c);
    if (!x) return gone(c);
    const eid = Number(c.req.param('eid'));
    const allowed = officialEvents(x.o);
    if (allowed.length && !allowed.includes(eid)) return c.notFound();
    const d = await meetData(c.env.DB, x.m);
    const ev = d.events.find((e) => e.id === eid);
    if (!ev) return c.notFound();
    const html = (<>
      <p><a class="back" href={`/motaskraning/${x.o.token}`}><Icon name="chevronLeft" />Greinar</a></p>
      {c.req.query('vistad') != null && <div class="flash ok" role="status">Vistað.</div>}
      <Athugid q={c.req.query('athugid')} />
      <EntryForm ev={ev} entries={d.entries.filter((e) => e.event_id === ev.id)} athletes={new Map(d.athletes.map((a) => [a.id, a]))} clubs={new Map(d.clubs.map((y) => [y.id, y.name]))}
        action={`/motaskraning/${x.o.token}/${ev.id}`} outdoor={!x.m.indoor} />
    </>);
    c.header('Cache-Control', 'no-store');
    return c.html(shell(eventTitleIs(ev), html.toString()));
  });

  app.post('/motaskraning/:token/:eid{[0-9]+}', async (c) => {
    const origin = c.req.header('origin');
    if (origin && new URL(origin).host !== new URL(c.req.url).host) return c.text('Ógild beiðni', 403);
    const x = await ctx(c);
    if (!x) return c.json({ ok: false, error: 'Tengillinn er ekki lengur virkur' }, 403);
    const eid = Number(c.req.param('eid'));
    const allowed = officialEvents(x.o);
    if (allowed.length && !allowed.includes(eid)) return c.notFound();
    return saveEvent(c, x.m, eid, `${x.o.name} (greinastjóri)`, `/motaskraning/${x.o.token}/${eid}`);
  });
}
