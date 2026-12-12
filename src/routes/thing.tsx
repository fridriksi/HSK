// Héraðsþing og skil félaga (7. gr. laga HSK): fulltrúakvóti úr félagatali síðastliðins starfsárs (skil árið á undan),
// kjörbréf á netinu, atkvæðisréttur (skuldlaus félög), lögmæti (helmingur félaga sendir fulltrúa) og mætingarlisti.
import { Hono, type Context } from 'hono';
import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import { type AppEnv, type User, all, one, run, dateLong, fmtNum, today } from '../lib';
import { type ClubReport, delegates, taxRate } from './skil';
import { resolvePerson } from '../persons';
import { Icon } from '../views/icons';
import { asset } from '../static';

type PageFn = (c: Context<AppEnv>, title: string, active: string, body: Child, opts?: { error?: string; status?: number }) => Promise<Response>;
type Assembly = { id: number; slug: string; title: string; date: string | null; location: string; serrad: string | null };
type Delegate = { id: number; assembly_id: number; club_id: number | null; committee_id: number | null; name: string; email: string; phone: string; alternate: number; attended: number; sort: number; replaces_id: number | null; person_id?: number | null };
type Vote = 'ja' | 'nei' | 'ovist';

const isStaff = (u: User) => u.role === 'admin' || u.role === 'editor';
const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const addMonths = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };

/** Frestir samkvæmt 7. gr.: fyrra fundarboð mánuði fyrir þing, síðara fundarboð og tillögufrestur viku fyrir þing */
export function deadlines(date: string) {
  return { firstNotice: addMonths(date, -1), secondNotice: addDays(date, -7), proposals: addDays(date, -7), lateInYear: date.slice(5) > '03-31' };
}

/** Atkvæðisréttur: félag sem er skuldlaust við sambandið. Ef enginn skattur er skráður er staðan óviss. */
function vote(r: ClubReport | null): Vote {
  if (!r) return 'ovist';
  if (r.tax_paid_at) return 'ja';
  if (r.members_18 != null) return 'nei';
  return 'ovist';
}
const VOTE_LABEL: Record<Vote, string> = { ja: 'Já', nei: 'Nei, skattur ógreiddur', ovist: 'Óvíst, skattur ekki skráður' };

async function serradIds(db: D1Database, a: Assembly): Promise<number[]> {
  if (a.serrad) { try { return JSON.parse(a.serrad) as number[]; } catch { /* sjálfgefið */ } }
  // Sjálfgefið: ráð HSK (t.d. Frjálsíþróttaráð HSK og Glímuráð HSK)
  return (await all<{ id: number }>(db, "SELECT id FROM committees WHERE name LIKE '%ráð HSK%' ORDER BY sort, name")).map((r) => r.id);
}

/** Næsta (eða nýjasta) þing: það sem er fram undan, annars það síðasta */
async function upcoming(db: D1Database): Promise<Assembly | null> {
  return (await one<Assembly>(db, "SELECT * FROM assemblies WHERE date >= ? ORDER BY date, id DESC LIMIT 1", today()))
    ?? one<Assembly>(db, 'SELECT * FROM assemblies WHERE date IS NOT NULL ORDER BY date DESC, id DESC LIMIT 1');
}

/** Staða allra félaga gagnvart þinginu */
async function overview(db: D1Database, a: Assembly) {
  const year = Number((a.date ?? today()).slice(0, 4));
  const skilYear = year - 1;
  const clubs = (await all<{ id: number; name: string }>(db, 'SELECT id, name FROM clubs')).sort((x, y) => x.name.localeCompare(y.name, 'is'));
  const reports = await all<ClubReport>(db, 'SELECT * FROM club_reports WHERE year = ?', skilYear);
  const dels = await all<Delegate>(db, 'SELECT * FROM assembly_delegates WHERE assembly_id = ? ORDER BY alternate, sort, id', a.id);
  const sIds = await serradIds(db, a);
  const serrad = sIds.length ? await all<{ id: number; name: string }>(db, `SELECT id, name FROM committees WHERE id IN (${sIds.map(() => '?').join(',')})`, ...sIds) : [];
  const rows = clubs.map((cl) => {
    const r = reports.find((x) => x.club_id === cl.id) ?? null;
    const mine = dels.filter((d) => d.club_id === cl.id);
    return { club: cl, report: r, quota: delegates(r?.members_total), vote: vote(r), main: mine.filter((d) => !d.alternate), alts: mine.filter((d) => d.alternate) };
  });
  const withDelegates = rows.filter((r) => r.main.length > 0).length;
  return { year, skilYear, rows, serrad: serrad.map((s) => ({ ...s, main: dels.filter((d) => d.committee_id === s.id && !d.alternate), alts: dels.filter((d) => d.committee_id === s.id && d.alternate) })), dels, withDelegates, quorum: Math.ceil(clubs.length / 2), rate: await taxRate(db, skilYear) };
}

const VoteTag = ({ v }: { v: Vote }) => <span class={v === 'ja' ? 'skil-ok' : v === 'nei' ? 'skil-no' : 'muted'}>{v === 'ja' ? <><Icon name="check" /> Já</> : v === 'nei' ? <><Icon name="close" /> Nei</> : 'Óvíst'}</span>;

/** Mæting eins aðalfulltrúa: hak ef hann mætti, annars má velja varamann sem mætti í hans stað */
const Attendance = ({ d, alts }: { d: Delegate; alts: Delegate[] }) => {
  const sub = alts.find((x) => x.replaces_id === d.id && x.attended);
  // Varamenn sem eru ekki þegar skráðir í stað annars
  const free = alts.filter((x) => x.sort >= 0 || x.id === sub?.id);
  return (
    <div class={'att-row' + (d.attended ? ' is-in' : sub ? ' is-sub' : '')} data-att>
      <label class="check att-main"><input type="checkbox" name="attended" value={String(d.id)} checked={!!d.attended} data-att-check /> {d.name}</label>
      <div class="att-sub" data-att-sub hidden={!!d.attended}>
        <select name={`sub_${d.id}`} aria-label={`Varamaður í stað ${d.name}`} data-att-select>
          <option value="">{sub ? 'Enginn varamaður' : 'Mætti ekki · velja varamann'}</option>
          {free.map((x) => <option value={`a${x.id}`} selected={sub?.id === x.id}>Varamaður: {x.name}</option>)}
          <option value="annar">Annar varamaður…</option>
        </select>
        <input name={`subname_${d.id}`} placeholder="Nafn varamanns" data-att-other hidden autocomplete="off" />
      </div>
    </div>
  );
};

type DelegateIn = { name: string; email: string; phone: string; kt?: string; person_id?: number | null; person_key?: string };
function readDelegates(f: FormData, prefix: string): DelegateIn[] {
  const col = (n: string) => f.getAll(`${prefix}_${n}`).map((x) => String(x).trim().slice(0, 200));
  const names = col('name'), emails = col('email'), phones = col('phone'), kts = col('kt'), pids = col('pid'), pkeys = col('pkey');
  return names.map((name, i) => ({ name, email: emails[i] ?? '', phone: phones[i] ?? '', kt: kts[i] ?? '', person_id: Number(pids[i]) || null, person_key: pkeys[i] ?? '' })).filter((d) => d.name);
}

/** births: fæðingardagur tengdra einstaklinga (person_id → dd.mm.yyyy); kennitalan sjálf kemur aldrei fram */
const DelegateRows = ({ prefix, count, list, legend, kt = false, births }: { prefix: string; count: number; list: Delegate[]; legend: string; kt?: boolean; births?: Map<number, string> }) => (
  <fieldset class="del-set">
    <legend>{legend}</legend>
    {Array.from({ length: count }, (_, i) => list[i]).map((d, i) => (
      <div class="del-row" data-prow>
        <span class="del-n">{i + 1}.</span>
        <label><span>Nafn</span><input name={`${prefix}_name`} value={d?.name ?? ''} autocomplete="off" {...(kt ? { 'data-psearch': '' } : {})} /></label>
        {kt && <label><span>Kennitala</span><input name={`${prefix}_kt`} inputmode="numeric" autocomplete="off" data-kt
          placeholder={d?.person_id ? `Skráð${births?.get(d.person_id) ? ` (f. ${births.get(d.person_id)})` : ''}` : '000000-0000'} /></label>}
        {kt && <input type="hidden" name={`${prefix}_pid`} value={d?.person_id ? String(d.person_id) : ''} data-person-id />}
        {kt && <input type="hidden" name={`${prefix}_pkey`} value="" data-person-key />}
        <label><span>Netfang</span><input name={`${prefix}_email`} type="email" value={d?.email ?? ''} autocomplete="off" /></label>
        <label><span>Sími</span><input name={`${prefix}_phone`} inputmode="tel" value={d?.phone ?? ''} autocomplete="off" /></label>
      </div>
    ))}
  </fieldset>
);

async function saveDelegates(db: D1Database, assemblyId: number, owner: { club_id?: number; committee_id?: number }, main: DelegateIn[], alts: DelegateIn[]) {
  const col = owner.club_id ? 'club_id' : 'committee_id';
  const ownerId = owner.club_id ?? owner.committee_id!;
  // Mæting helst ef sami einstaklingur er áfram skráður
  const old = await all<Delegate>(db, `SELECT * FROM assembly_delegates WHERE assembly_id = ? AND ${col} = ?`, assemblyId, ownerId);
  await run(db, `DELETE FROM assembly_delegates WHERE assembly_id = ? AND ${col} = ?`, assemblyId, ownerId);
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const newIds = new Map<number, number>();
  const put = async (d: DelegateIn, alternate: number, i: number, replaces: number | null = null) => {
    const prev = old.find((o) => same(o.name, d.name) && o.alternate === alternate);
    const r = await run(db, `INSERT INTO assembly_delegates (assembly_id, ${col}, name, email, phone, alternate, attended, sort, replaces_id, person_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      assemblyId, ownerId, d.name, d.email, d.phone, alternate, prev?.attended ?? 0, i, replaces, d.person_id ?? prev?.person_id ?? null);
    if (prev) newIds.set(prev.id, Number(r.meta.last_row_id));
  };
  for (const [i, d] of main.entries()) await put(d, 0, i);
  // Varamaður sem mætti í stað aðalfulltrúa heldur tengingunni ef aðalfulltrúinn er áfram skráður
  const mapRep = (o?: Delegate) => (o?.replaces_id && newIds.get(o.replaces_id)) || null;
  for (const [i, d] of alts.entries()) await put(d, 1, i, mapRep(old.find((o) => o.alternate && same(o.name, d.name))));
}

const attScript = raw(`<script>(()=>{document.querySelectorAll('[data-att]').forEach((row)=>{const c=row.querySelector('[data-att-check]'),sub=row.querySelector('[data-att-sub]'),sel=row.querySelector('[data-att-select]'),other=row.querySelector('[data-att-other]');const t=()=>{sub.hidden=c.checked;other.hidden=c.checked||sel.value!=='annar';row.classList.toggle('is-in',c.checked);row.classList.toggle('is-sub',!c.checked&&sel.value!=='');if(!other.hidden)other.focus();};c.addEventListener('change',t);sel.addEventListener('change',t);});})();</script>`);

export function registerThing(app: Hono<AppEnv>, page: PageFn) {
  // ---------- Skrifstofa: fulltrúar og kjörbréf eins þings ----------
  app.get('/heradsthing/:id{[0-9]+}/fulltruar', async (c) => {
    if (!isStaff(c.get('user')!)) return c.text('Þú hefur ekki aðgang að þessu.', 403);
    const db = c.env.DB;
    const a = await one<Assembly>(db, 'SELECT * FROM assemblies WHERE id = ?', Number(c.req.param('id')));
    if (!a) return c.notFound();
    if (!a.date) return page(c, a.title, 'heradsthing', <><h1>{a.title}</h1><div class="flash err" role="status">Skráðu þingdag fyrst.</div></>);
    const o = await overview(db, a);
    const dl = deadlines(a.date);
    const quotaTotal = o.rows.reduce((s, r) => s + r.quota, 0) + o.serrad.length;
    const registered = o.rows.reduce((s, r) => s + r.main.length, 0) + o.serrad.reduce((s, r) => s + r.main.length, 0);
    const attended = o.dels.filter((d) => d.attended && (!d.alternate || d.replaces_id)).length;
    const subs = o.dels.filter((d) => d.alternate && d.attended && d.replaces_id).length;
    const allSerrad = (await all<{ id: number; name: string }>(db, 'SELECT id, name FROM committees ORDER BY sort, name'));
    const sIds = o.serrad.map((s) => s.id);
    return page(c, `${a.title}: fulltrúar`, 'heradsthing', (
      <>
        <p><a class="back" href="/stjorn/heradsthing"><Icon name="chevronLeft" />Öll þing</a></p>
        <h1>{a.title}</h1>
        <nav class="subtabs"><a href={`/stjorn/heradsthing/${a.id}`}>Upplýsingar og þinggögn</a><a href={`/stjorn/heradsthing/${a.id}/fulltruar`} class="on" aria-current="page">Fulltrúar og kjörbréf</a></nav>
        <div class="kpi-row">
          <div class="kpi"><span>Félög með fulltrúa</span><strong>{o.withDelegates} <small>af {o.rows.length}</small></strong><small class={o.withDelegates >= o.quorum ? 'skil-ok' : 'skil-no'}>{o.withDelegates >= o.quorum ? 'Þingið er lögmætt' : `Þarf ${o.quorum} til að þingið sé lögmætt`}</small></div>
          <div class="kpi"><span>Skráðir fulltrúar</span><strong>{registered} <small>af {quotaTotal}</small></strong><small>með sérráðum</small></div>
          <div class="kpi"><span>Mættir</span><strong>{attended}</strong><small>{subs ? `þar af ${subs} ${subs === 1 ? 'varamaður' : 'varamenn'}` : 'fulltrúar sem eru mættir'}</small></div>
          <div class="kpi"><span>Félagatal {o.skilYear}</span><strong>{fmtNum(o.rows.reduce((s, r) => s + (r.report?.members_total ?? 0), 0))}</strong><small>félagsmenn ráða fulltrúafjölda</small></div>
        </div>
        <section class="panel">
          <h2>Frestir samkvæmt 7. gr.</h2>
          <ul class="deadlines">
            <li><span>Fyrra fundarboð í síðasta lagi</span><strong>{dateLong(dl.firstNotice)}</strong></li>
            <li><span>Síðara fundarboð með dagskrá og tillögum</span><strong>{dateLong(dl.secondNotice)}</strong></li>
            <li><span>Tillögur berist stjórn</span><strong>{dateLong(dl.proposals)}</strong></li>
            <li><span>Þingdagur</span><strong>{dateLong(a.date)}</strong></li>
          </ul>
          {dl.lateInYear && <div class="flash err" role="status">Samkvæmt 7. gr. skal héraðsþing háð fyrir lok mars.</div>}
          <p class="help">Fulltrúafjöldi miðast við félagatal síðastliðins starfsárs, þ.e. skil félaga {o.skilYear}. Atkvæðisrétt hafa fulltrúar félaga sem eru skuldlaus við sambandið (skattur {o.skilYear} greiddur).</p>
        </section>
        <p class="toolbar"><a class="btn ghost" href={`/stjorn/heradsthing/${a.id}/fulltruar/listi`} target="_blank">Mætingarlisti til útprentunar</a> <a class="btn ghost" href={`/stjorn/heradsthing/${a.id}/fulltruar.csv`}>Sækja lista (CSV)</a></p>
        <form method="post" action={`/stjorn/heradsthing/${a.id}/maeting`}>
          <div class="table-wrap">
            <table class="tbl skil-table">
              <thead><tr><th>Félag</th><th class="num">Félagsm. {o.skilYear}</th><th class="num">Kvóti</th><th>Atkvæðisréttur</th><th>Mæting <span class="muted small">(hakaðu við mætta; annars má velja varamann)</span></th></tr></thead>
              <tbody>{o.rows.map((r) => (
                <tr>
                  <td><a href={`/stjorn/felog/${r.club.id}/thing`}>{r.club.name}</a></td>
                  <td class="num">{r.report?.members_total != null ? fmtNum(r.report.members_total) : <span class="skil-no">Vantar</span>}</td>
                  <td class="num">{r.quota || '–'}</td>
                  <td><VoteTag v={r.vote} /></td>
                  <td class="del-cell">
                    {r.main.length === 0 && <span class="muted">Engir skráðir</span>}
                    {r.main.map((d) => <Attendance d={d} alts={r.alts} />)}
                    {r.alts.filter((x) => x.sort >= 0).length > 0 && <div class="muted small att-alts">Varafulltrúar: {r.alts.filter((x) => x.sort >= 0).map((d) => d.name).join(', ')}</div>}
                  </td>
                </tr>
              ))}
              {o.serrad.map((s) => (
                <tr class="current">
                  <td>{s.name} <span class="muted small">(sérráð)</span></td><td class="num">–</td><td class="num">1</td><td><span class="skil-ok"><Icon name="check" /> Já</span></td>
                  <td class="del-cell">{s.main.length === 0 && <span class="muted">Engir skráðir</span>}{s.main.map((d) => <Attendance d={d} alts={s.alts} />)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div class="form-actions"><button class="btn">Vista mætingu</button></div>
        </form>
        {attScript}
        <section class="panel">
          <h2>Fulltrúar sérráða</h2>
          <form method="post" action={`/stjorn/heradsthing/${a.id}/serrad`} class="edit-form">
            <p class="help">Sérráð eiga rétt á einum fulltrúa hvert. Hakaðu við þau ráð sem eiga rétt og skráðu fulltrúa þeirra.</p>
            <div class="serrad-pick">{allSerrad.map((s) => <label class="check"><input type="checkbox" name="serrad" value={String(s.id)} checked={sIds.includes(s.id)} /> {s.name}</label>)}</div>
            {o.serrad.length > 0 && (
              <div class="table-wrap"><table class="tbl serrad-tbl">
                <thead><tr><th>Sérráð</th><th>Nafn fulltrúa</th><th>Netfang</th><th>Sími</th></tr></thead>
                <tbody>{o.serrad.map((s) => (
                  <tr>
                    <th scope="row">{s.name}</th>
                    <td><input name={`s${s.id}_name`} value={s.main[0]?.name ?? ''} aria-label={`Nafn fulltrúa ${s.name}`} autocomplete="off" /></td>
                    <td><input name={`s${s.id}_email`} type="email" value={s.main[0]?.email ?? ''} aria-label={`Netfang fulltrúa ${s.name}`} autocomplete="off" /></td>
                    <td><input name={`s${s.id}_phone`} inputmode="tel" value={s.main[0]?.phone ?? ''} aria-label={`Sími fulltrúa ${s.name}`} autocomplete="off" /></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
            <div class="form-actions"><button class="btn">Vista sérráð</button></div>
          </form>
        </section>
      </>
    ));
  });

  app.post('/heradsthing/:id{[0-9]+}/maeting', async (c) => {
    if (!isStaff(c.get('user')!)) return c.text('Þú hefur ekki aðgang að þessu.', 403);
    const id = Number(c.req.param('id'));
    const f = await c.req.formData();
    const db = c.env.DB;
    const ids = new Set(f.getAll('attended').map(Number).filter(Boolean));
    const dels = await all<Delegate>(db, 'SELECT * FROM assembly_delegates WHERE assembly_id = ?', id);
    const owner = (d: Delegate) => d.club_id ? `c${d.club_id}` : `s${d.committee_id}`;
    const stmts: D1PreparedStatement[] = [db.prepare('UPDATE assembly_delegates SET attended = 0, replaces_id = NULL WHERE assembly_id = ?').bind(id)];
    const used = new Set<number>();
    for (const d of dels.filter((x) => !x.alternate)) {
      if (ids.has(d.id)) { stmts.push(db.prepare('UPDATE assembly_delegates SET attended = 1 WHERE id = ?').bind(d.id)); continue; }
      // Varamaður í stað aðalfulltrúa: einn af skráðum varamönnum sama félags/ráðs, eða nýtt nafn
      const pick = String(f.get(`sub_${d.id}`) ?? '');
      const alt = pick.startsWith('a') ? dels.find((x) => x.id === Number(pick.slice(1)) && x.alternate && owner(x) === owner(d) && !used.has(x.id)) : undefined;
      if (alt) { used.add(alt.id); stmts.push(db.prepare('UPDATE assembly_delegates SET attended = 1, replaces_id = ? WHERE id = ?').bind(d.id, alt.id)); }
      const name = String(f.get(`subname_${d.id}`) ?? '').trim().slice(0, 200);
      if (pick === 'annar' && name) {
        // Varamaður sem var ekki á kjörbréfi: skráður sérstaklega (sort = -1)
        stmts.push(db.prepare(`INSERT INTO assembly_delegates (assembly_id, club_id, committee_id, name, alternate, attended, sort, replaces_id) VALUES (?, ?, ?, ?, 1, 1, -1, ?)`)
          .bind(id, d.club_id, d.committee_id, name, d.id));
      }
    }
    // Varamenn utan kjörbréfs sem eru ekki lengur valdir falla út
    const keepAdhoc = [...used].filter((x) => dels.find((d) => d.id === x)?.sort === -1);
    stmts.splice(1, 0, db.prepare(`DELETE FROM assembly_delegates WHERE assembly_id = ? AND sort = -1${keepAdhoc.length ? ` AND id NOT IN (${keepAdhoc.join(',')})` : ''}`).bind(id));
    await db.batch(stmts);
    return c.redirect(`/stjorn/heradsthing/${id}/fulltruar?m=vistad`);
  });

  app.post('/heradsthing/:id{[0-9]+}/serrad', async (c) => {
    if (!isStaff(c.get('user')!)) return c.text('Þú hefur ekki aðgang að þessu.', 403);
    const db = c.env.DB;
    const id = Number(c.req.param('id'));
    const f = await c.req.formData();
    const ids = f.getAll('serrad').map(Number).filter(Boolean);
    await run(db, 'UPDATE assemblies SET serrad = ? WHERE id = ?', JSON.stringify(ids), id);
    await run(db, `DELETE FROM assembly_delegates WHERE assembly_id = ? AND committee_id IS NOT NULL${ids.length ? ` AND committee_id NOT IN (${ids.map(() => '?').join(',')})` : ''}`, id, ...ids);
    for (const sid of ids) {
      if (!f.has(`s${sid}_name`)) continue;
      await saveDelegates(db, id, { committee_id: sid }, readDelegates(f, `s${sid}`).slice(0, 1), []);
    }
    return c.redirect(`/stjorn/heradsthing/${id}/fulltruar?m=vistad`);
  });

  // Mætingarlisti og atkvæðaskrá til útprentunar
  app.get('/heradsthing/:id{[0-9]+}/fulltruar/listi', async (c) => {
    if (!isStaff(c.get('user')!)) return c.text('Þú hefur ekki aðgang að þessu.', 403);
    const db = c.env.DB;
    const a = await one<Assembly>(db, 'SELECT * FROM assemblies WHERE id = ?', Number(c.req.param('id')));
    if (!a || !a.date) return c.notFound();
    const o = await overview(db, a);
    const subOf = (d: Delegate) => o.dels.find((x) => x.replaces_id === d.id && x.attended);
    const lines = [
      ...o.rows.flatMap((r) => r.main.map((d) => ({ org: r.club.name, d, vote: r.vote, sub: subOf(d) }))),
      ...o.serrad.flatMap((s) => s.main.map((d) => ({ org: s.name, d, vote: 'ja' as Vote, sub: subOf(d) }))),
    ];
    return c.html('<!doctype html>' + (
      <html lang="is"><head><meta charset="utf-8" /><title>{`Mætingarlisti – ${a.title}`}</title>
        <style>{`body{font:14px/1.4 system-ui,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 4px}p{margin:0 0 16px;color:#444}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:6px 8px;text-align:left;vertical-align:top}th{background:#eee}td.box{width:70px}.no{color:#b42318}@media print{body{margin:10mm}}`}</style></head>
        <body>
          <h1>Mætingarlisti og atkvæðaskrá</h1>
          <p>{a.title} · {dateLong(a.date)} · {lines.length} skráðir fulltrúar. Hver fulltrúi fer með eitt atkvæði (7. gr.).</p>
          <table><thead><tr><th>#</th><th>Fulltrúi</th><th>Félag / sérráð</th><th>Atkvæðisréttur</th><th>Mætt</th><th>Varamaður í stað</th></tr></thead>
            <tbody>{lines.map((l, i) => <tr><td>{i + 1}</td><td>{l.d.name}</td><td>{l.org}</td><td class={l.vote === 'nei' ? 'no' : ''}>{l.vote === 'ja' ? 'Já' : l.vote === 'nei' ? 'Nei' : 'Óvíst'}</td><td class="box">{/* stadall-undantekning: prentsíða */}{l.d.attended ? '✓' : ''}</td><td>{l.sub?.name ?? ''}</td></tr>)}</tbody>
          </table>
        </body></html>
    ));
  });

  app.get('/heradsthing/:id{[0-9]+}/fulltruar.csv', async (c) => {
    if (!isStaff(c.get('user')!)) return c.text('Þú hefur ekki aðgang að þessu.', 403);
    const db = c.env.DB;
    const a = await one<Assembly>(db, 'SELECT * FROM assemblies WHERE id = ?', Number(c.req.param('id')));
    if (!a || !a.date) return c.notFound();
    const o = await overview(db, a);
    const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const out = [['Félag', 'Félagsmenn', 'Kvóti', 'Atkvæðisréttur', 'Fulltrúi', 'Netfang', 'Sími', 'Varafulltrúi', 'Mætt', 'Í stað'].map(q).join(';')];
    for (const r of o.rows) {
      const ds = [...r.main, ...r.alts];
      if (!ds.length) out.push([r.club.name, r.report?.members_total ?? '', r.quota, VOTE_LABEL[r.vote], '', '', '', '', '', ''].map(q).join(';'));
      for (const d of ds) out.push([r.club.name, r.report?.members_total ?? '', r.quota, VOTE_LABEL[r.vote], d.name, d.email, d.phone, d.alternate ? 'Já' : '', d.attended ? 'Já' : '', o.dels.find((x) => x.id === d.replaces_id)?.name ?? ''].map(q).join(';'));
    }
    for (const s of o.serrad) for (const d of [...s.main, ...s.alts]) out.push([s.name, '', 1, VOTE_LABEL.ja, d.name, d.email, d.phone, d.alternate ? 'Já' : '', d.attended ? 'Já' : '', o.dels.find((x) => x.id === d.replaces_id)?.name ?? ''].map(q).join(';'));
    return new Response('﻿' + out.join('\r\n'), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="fulltruar-${a.date}.csv"` } });
  });

  // ---------- Formaður: kjörbréf félagsins á næsta þing ----------
  const access = (c: Context<AppEnv>, id: number) => { const u = c.get('user')!; return isStaff(u) || (u.role === 'club' && u.club_id === id); };

  app.get('/felog/:id{[0-9]+}/thing', async (c) => {
    const id = Number(c.req.param('id'));
    if (!access(c, id)) return c.text('Þú hefur ekki aðgang að þessu félagi.', 403);
    const db = c.env.DB;
    const club = await one<{ id: number; name: string }>(db, 'SELECT id, name FROM clubs WHERE id = ?', id);
    if (!club) return c.notFound();
    const a = await upcoming(db);
    const tabs = <nav class="subtabs"><a href={`/stjorn/felog/${id}`}>Upplýsingar og stjórn</a><a href={`/stjorn/felog/${id}/skil`}>Skil</a><a href={`/stjorn/felog/${id}/thing`} class="on" aria-current="page">Héraðsþing</a></nav>;
    if (!a || !a.date) return page(c, `${club.name} – héraðsþing`, 'felog', <><div class="title-row"><h1>{club.name}</h1></div>{tabs}<p class="muted">Ekkert héraðsþing hefur verið skráð enn.</p></>);
    const year = Number(a.date.slice(0, 4));
    const r = await one<ClubReport>(db, 'SELECT * FROM club_reports WHERE club_id = ? AND year = ?', id, year - 1);
    const quota = delegates(r?.members_total);
    const dels = await all<Delegate>(db, 'SELECT * FROM assembly_delegates WHERE assembly_id = ? AND club_id = ? ORDER BY alternate, sort, id', a.id, id);
    const births = new Map((await all<{ id: number; birth_date: string | null }>(db,
      'SELECT id, birth_date FROM persons WHERE id IN (SELECT person_id FROM assembly_delegates WHERE assembly_id = ? AND club_id = ?)', a.id, id)).map((p) => [p.id, p.birth_date ? p.birth_date.split('-').reverse().join('.') : '']));
    const missing = dels.filter((d) => d.sort >= 0 && !d.person_id).map((d) => d.name);
    const past = a.date < today();
    const v = vote(r);
    const rate = await taxRate(db, year - 1);
    const dl = deadlines(a.date);
    return page(c, `${club.name} – héraðsþing`, 'felog', (
      <>
        <div class="title-row"><h1>{club.name}</h1></div>
        {tabs}
        <section class="panel">
          <h2>{a.title}</h2>
          <ul class="deadlines">
            <li><span>Þingdagur</span><strong>{dateLong(a.date)}{a.location ? `, ${a.location}` : ''}</strong></li>
            <li><span>Tillögur berist stjórn HSK</span><strong>{dateLong(dl.proposals)}</strong></li>
            <li><span>Fjöldi fulltrúa</span><strong>{quota || 'Óljóst'}</strong></li>
            <li><span>Atkvæðisréttur</span><strong><VoteTag v={v} /></strong></li>
          </ul>
          {r?.members_total != null
            ? <p class="help">Félagið á rétt á {quota} {quota === 1 ? 'fulltrúa' : 'fulltrúum'} miðað við {fmtNum(r.members_total)} félagsmenn í skilum {year - 1} (7. gr. laga HSK).</p>
            : <div class="flash err" role="status">Félagsmannafjöldi fyrir {year - 1} hefur ekki verið skráður. Skráðu hann undir <a href={`/stjorn/felog/${id}/skil?ar=${year - 1}`}>Skil {year - 1}</a> til að sjá fjölda fulltrúa.</div>}
          {v === 'nei' && <div class="flash err" role="status">Samkvæmt skráningu hefur skattur {year - 1} ({fmtNum((r?.members_18 ?? 0) * rate)} kr.) ekki verið greiddur. Aðeins fulltrúar skuldlausra félaga hafa atkvæðisrétt á þinginu.</div>}
        </section>
        {past ? (
          <section class="panel"><h2>Fulltrúar félagsins</h2>
            {dels.length ? <ul>{dels.map((d) => <li>{d.name}{d.alternate ? ' (varafulltrúi)' : ''}{d.attended ? (d.replaces_id ? ` · mætti í stað ${dels.find((x) => x.id === d.replaces_id)?.name ?? 'aðalfulltrúa'}` : ' · mætti') : ''}</li>)}</ul> : <p class="muted">Engir fulltrúar voru skráðir.</p>}
          </section>
        ) : quota > 0 && (
          <form method="post" action={`/stjorn/felog/${id}/thing`} class="edit-form">
            <h2>Kjörbréf: fulltrúar {club.name}</h2>
            {c.req.query('m') === 'vistad' && <div class="flash ok" role="status">Kjörbréfið hefur verið vistað.</div>}
            {c.req.query('villa') && <div class="flash err" role="status">{c.req.query('villa')}</div>}
            {missing.length > 0 && <div class="flash err" role="status">Kennitölu vantar fyrir: {missing.join(', ')}. Sláðu hana inn eða veldu einstaklinginn úr leitinni.</div>}
            <p class="help">Skráðu fulltrúa félagsins á þingið. Varafulltrúar taka sæti ef aðalfulltrúi forfallast. Hægt er að breyta skráningunni fram að þingi.</p>
            <p class="help">Kennitala hvers fulltrúa er skráð svo hann tengist réttum einstaklingi í einstaklingaskrá HSK. Hún er dulkóðuð og aðeins stjórnendur HSK sjá hana. Ef kennitalan er ekki við höndina má slá inn nafnið og velja einstaklinginn úr leitinni.</p>
            <DelegateRows prefix="main" count={quota} list={dels.filter((d) => !d.alternate)} legend={`Fulltrúar (${quota})`} kt births={births} />
            <DelegateRows prefix="alt" count={quota} list={dels.filter((d) => d.alternate && d.sort >= 0)} legend="Varafulltrúar (valfrjálst)" kt births={births} />
            <div class="form-actions"><button class="btn">Vista kjörbréf</button></div>
            <script src={asset('/js/einstaklingar.js')} defer></script>
          </form>
        )}
      </>
    ));
  });

  app.post('/felog/:id{[0-9]+}/thing', async (c) => {
    const id = Number(c.req.param('id'));
    if (!access(c, id)) return c.text('Þú hefur ekki aðgang að þessu félagi.', 403);
    const db = c.env.DB;
    const a = await upcoming(db);
    if (!a || !a.date || a.date < today()) return c.redirect(`/stjorn/felog/${id}/thing`);
    const r = await one<ClubReport>(db, 'SELECT * FROM club_reports WHERE club_id = ? AND year = ?', id, Number(a.date.slice(0, 4)) - 1);
    const quota = delegates(r?.members_total);
    const f = await c.req.formData();
    const u = c.get('user')!;
    const main = readDelegates(f, 'main').slice(0, quota), alts = readDelegates(f, 'alt').slice(0, quota);
    const errors: string[] = [];
    // Hver fulltrúi tengist einstaklingi: kennitala, val úr leit eða nafn sem finnst í einstaklingaskránni
    for (const d of [...main, ...alts]) {
      const r = await resolvePerson(c.env, { name: d.name, kt: d.kt, personId: d.person_id, personKey: d.person_key, clubId: id }, u.name || u.email, isStaff(u) ? null : id);
      if (r.person) d.person_id = r.person.id;
      else { d.person_id = null; if (d.kt) errors.push(r.error!); }
    }
    await saveDelegates(db, a.id, { club_id: id }, main, alts);
    return c.redirect(`/stjorn/felog/${id}/thing?m=vistad${errors.length ? `&villa=${encodeURIComponent(errors.join(' '))}` : ''}`);
  });
}
