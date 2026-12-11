// Yfirferð gagna: allt sem starfsmenn HSK þurfa að fara yfir fyrir opnun á einni síðu.
// Misræmi í gögnum (staðfesta eða merkja til leiðréttingar), mögulegar tvískráningar keppenda, leiðréttingar,
// óvissar tengingar þingfulltrúa við einstaklingaskrána og hreinsun prufugagna. Síðuna má fela úr valmyndinni þegar allt er búið.
import { type Context, type Hono } from 'hono';
import type { Child } from 'hono/jsx';
import { type AppEnv, type User, all, one, run, getSetting, setSetting, dateLong } from '../lib';
import { createNamedPerson, linkDelegatesByName, personLog, uncertainLinks } from '../persons';
import { hreinsunView } from './hreinsun';
import { clubProfiles } from '../club-profile';

type PageFn = (c: Context<AppEnv>, title: string, active: string, body: Child, opts?: { error?: string; status?: number }) => Promise<Response>;
type Views = {
  dupes: (c: Context<AppEnv>, path: string) => Promise<Child>;
  fixes: (db: D1Database) => Promise<Child>;
  mediaUses: (db: D1Database, key: string) => Promise<string[]>;
};

export type Misraemi = {
  id: number; section: string; title: string; body: string; status: string; note: string; sort: number;
  updated_by: string; created_at: string; updated_at: string;
};

export const MIS_STATUS: Record<string, string> = {
  opid: 'Opið', leidretta: 'Þarf að leiðrétta', stadfest: 'Staðfest: rétt eins og er', lokid: 'Leiðrétt / lokið',
};
const PILL: Record<string, string> = { opid: 'pending', leidretta: 'rejected', stadfest: 'published', lokid: 'published' };
const isStaff = (u: User) => u.role === 'admin' || u.role === 'editor';
const OPEN = "status IN ('opid', 'leidretta')";

/** Fjöldi óafgreiddra atriða fyrir valmyndina, eða null ef síðan hefur verið falin */
export async function yfirferdBadge(db: D1Database): Promise<number | null> {
  try {
    if ((await getSetting(db, 'yfirferd_falin', '0')) === '1') return null;
    return (await one<{ n: number }>(db, `SELECT count(*) AS n FROM misraemi WHERE ${OPEN}`))?.n ?? 0;
  } catch { return null; }
}

const unlinkedCount = async (db: D1Database) =>
  (await one<{ n: number }>(db, "SELECT count(DISTINCT lower(trim(name)) || '|' || coalesce(club_id, '')) AS n FROM assembly_delegates WHERE person_id IS NULL AND trim(name) <> ''"))?.n ?? 0;

const TABS: [string, string][] = [
  ['misraemi', 'Misræmi í gögnum'], ['tviskraning', 'Mögulegar tvískráningar'], ['leidrettingar', 'Leiðréttingar'],
  ['tengingar', 'Óvissar tengingar'], ['felog', 'Upplýsingar félaga'], ['hreinsun', 'Hreinsun prufugagna'],
];

// Upplýsingar sem félagssíðan sýnir og vantar oft: [lykill, heiti, SQL-skilyrði um að það vanti]
const CLUB_GAPS: [string, string, string][] = [
  ['lysing', 'Lýsing', "trim(coalesce(description, '')) = ''"],
  ['greinar', 'Íþróttagreinar', "trim(coalesce(sports, '')) = ''"],
  ['svaedi', 'Sveitarfélag', "trim(coalesce(area, '')) = ''"],
  ['netfang', 'Netfang', "trim(coalesce(email, '')) = ''"],
  ['vefur', 'Vefur eða Facebook', "trim(coalesce(website, '')) = '' AND trim(coalesce(facebook, '')) = ''"],
  ['merki', 'Merki', "trim(coalesce(logo, '')) = ''"],
];

/** Félög þar sem upplýsingar vantar á félagssíðuna; hver reitur sem vantar er merktur.
 * Íþróttagreinar og sveitarfélag sem vefurinn fyllir í sjálfkrafa (club-profile.ts) eru merkt „sjálfvirkt“: þau birtast á vefnum en eru óstaðfest. */
async function felogView(db: D1Database): Promise<Child> {
  const [rows, profs] = await Promise.all([
    all<Record<string, string | number>>(db,
      `SELECT id, name, slug, ${CLUB_GAPS.map(([k, , w]) => `(${w}) AS ${k}`).join(', ')} FROM clubs ORDER BY name COLLATE NOCASE`),
    clubProfiles(db),
  ]);
  // Staða hvers reits: '' skráð, 'auto' sjálfvirkt (birtist á vefnum), 'missing' vantar
  const state = (r: Record<string, string | number>, k: string): '' | 'auto' | 'missing' => {
    if (!r[k]) return '';
    const p = profs.get(Number(r.id));
    if (k === 'greinar' && p?.sportsAuto) return 'auto';
    if (k === 'svaedi' && p?.areaAuto) return 'auto';
    return 'missing';
  };
  const autoText = (r: Record<string, string | number>, k: string) => k === 'greinar' ? profs.get(Number(r.id))?.sports : profs.get(Number(r.id))?.area;
  const flagged = rows.filter((r) => CLUB_GAPS.some(([k]) => state(r, k)));
  return <>
    <p class="muted">Upplýsingar sem birtast á félagssíðum á vefnum og vantar hjá sumum félögum. Formenn félaga geta fyllt þær inn sjálfir undir „Uppfæra upplýsingar um félagið“; starfsmenn HSK í <a href="/stjorn/felog">Aðildarfélögum</a>.
      Þar sem íþróttagreinar eða sveitarfélag vantar fyllir vefurinn í sjálfkrafa: greinar úr úrslitum og sveitarfélag úr heiti félagsins eða heimilisföngum stjórnar. Það er merkt <strong>sjálfvirkt</strong> hér að neðan og er forvalið á síðu félagsins í vefumsjón; þegar félagið er vistað telst það staðfest.</p>
    <div class="kpi-row">{CLUB_GAPS.map(([k, label]) => {
      const miss = rows.filter((r) => state(r, k) === 'missing').length, auto = rows.filter((r) => state(r, k) === 'auto').length;
      return <div class="kpi"><span>{label} vantar</span><strong>{miss}</strong><small>af {rows.length} félögum{auto > 0 && ` · ${auto} sjálfvirkt`}</small></div>;
    })}</div>
    {flagged.length === 0 ? <p class="muted">Allar upplýsingar eru skráðar hjá öllum félögum.</p> : (
      <table class="tbl" data-no-sort>
        <thead><tr><th>Félag</th><th>Vantar eða óstaðfest</th><th></th></tr></thead>
        <tbody>{flagged.map((r) => (
          <tr><td><a href={`/felag/${r.slug}`}>{r.name}</a></td>
            <td data-label="Vantar">{CLUB_GAPS.filter(([k]) => state(r, k)).map(([k, label]) => state(r, k) === 'auto'
              ? <><span class="pill pending" title={`Birtist á vefnum: ${autoText(r, k)}`}>{label}: sjálfvirkt</span>{' '}</>
              : <><span class="pill off">{label}</span>{' '}</>)}</td>
            <td><a class="btn small ghost" href={`/stjorn/felog/${r.id}`}>Breyta</a></td></tr>
        ))}</tbody>
      </table>
    )}
  </>;
}

const FILTERS: [string, string][] = [['', 'Óafgreitt'], ['opid', 'Opið'], ['leidretta', 'Þarf að leiðrétta'], ['stadfest', 'Staðfest'], ['lokid', 'Lokið'], ['allt', 'Allt']];

export function registerYfirferd(app: Hono<AppEnv>, page: PageFn, views: Views) {
  const deny = (c: Context<AppEnv>) => (isStaff(c.get('user')!) ? null : c.text('Þú hefur ekki aðgang að þessu.', 403));
  const who = (c: Context<AppEnv>) => { const u = c.get('user')!; return u.name || u.email; };

  app.get('/yfirferd', async (c) => {
    const d = deny(c); if (d) return d;
    const db = c.env.DB;
    const admin = c.get('user')!.role === 'admin';
    const tabs = TABS.filter(([k]) => k !== 'hreinsun' || admin);
    const flipi = c.req.query('flipi') || 'misraemi';
    const tab = tabs.some(([k]) => k === flipi) ? flipi : 'misraemi';
    const hidden = (await getSetting(db, 'yfirferd_falin', '0')) === '1';
    const counts: Record<string, number> = {
      misraemi: (await one<{ n: number }>(db, `SELECT count(*) AS n FROM misraemi WHERE ${OPEN}`))?.n ?? 0,
      leidrettingar: (await one<{ n: number }>(db, 'SELECT count(*) AS n FROM athlete_overrides'))?.n ?? 0,
      tengingar: await unlinkedCount(db),
      felog: (await one<{ n: number }>(db, `SELECT count(*) AS n FROM clubs WHERE ${CLUB_GAPS.map(([, , w]) => w).join(' OR ')}`))?.n ?? 0,
    };
    const nav = (
      <nav class="subtabs">{tabs.map(([k, label]) => (
        <a href={`/stjorn/yfirferd?flipi=${k}`} class={tab === k ? 'on' : ''}>{label}{counts[k] != null ? ` (${counts[k]})` : ''}</a>
      ))}</nav>
    );
    let body: Child;
    if (tab === 'tviskraning') body = await views.dupes(c, '/stjorn/yfirferd');
    else if (tab === 'leidrettingar') body = <>
      <p class="muted">Leiðréttingar sem hafa verið gerðar á keppandasíðum (sameiningar, falin nöfn, rétt félag). Til yfirlits; þeim er breytt á síðu hvers keppanda.</p>
      {await views.fixes(db)}</>;
    else if (tab === 'tengingar') body = await tengingarView(c);
    else if (tab === 'felog') body = await felogView(db);
    else if (tab === 'hreinsun') body = await hreinsunView(c, views.mediaUses);
    else body = await misraemiView(c);
    return page(c, 'Yfirferð gagna', 'yfirferd', (
      <>
        <h1>Yfirferð gagna</h1>
        <p class="lead">Allt sem þarf að fara yfir áður en vefurinn opnar, á einum stað. Þegar allt hefur verið afgreitt má fela síðuna úr valmyndinni.</p>
        {hidden && <div class="flash" role="status">Síðan er falin úr valmyndinni. Hún er áfram aðgengileg hér og úr <a href="/stjorn/stillingar">Forsíðu og stillingum</a>.</div>}
        {nav}
        {body}
        {admin && (
          <section class="panel">
            <h2>{hidden ? 'Sýna síðuna aftur' : 'Búið að fara yfir allt?'}</h2>
            <p class="muted small">{hidden
              ? 'Síðan birtist aftur í valmynd starfsmanna með fjölda óafgreiddra atriða.'
              : 'Þegar allt misræmi er afgreitt, tvískráningar skoðaðar og prufugögnum eytt má fela síðuna úr valmyndinni. Ekkert eyðist við það.'}</p>
            <form method="post" action="/stjorn/yfirferd/fela"><input type="hidden" name="falin" value={hidden ? '0' : '1'} />
              <button class="btn small ghost">{hidden ? 'Sýna í valmynd' : 'Fela síðuna úr valmyndinni'}</button></form>
          </section>
        )}
      </>
    ));
  });

  async function misraemiView(c: Context<AppEnv>): Promise<Child> {
    const db = c.env.DB;
    const f = c.req.query('stada') || '';
    const filter = FILTERS.some(([k]) => k === f) ? f : '';
    const where = filter === '' ? `WHERE ${OPEN}` : filter === 'allt' ? '' : 'WHERE status = ?';
    const items = await all<Misraemi>(db, `SELECT * FROM misraemi ${where} ORDER BY sort, id`, ...(filter && filter !== 'allt' ? [filter] : []));
    const byStatus = new Map((await all<{ status: string; n: number }>(db, 'SELECT status, count(*) AS n FROM misraemi GROUP BY status')).map((r) => [r.status, r.n]));
    const total = [...byStatus.values()].reduce((a, b) => a + b, 0);
    const chipN = (k: string) => k === '' ? (byStatus.get('opid') ?? 0) + (byStatus.get('leidretta') ?? 0) : k === 'allt' ? total : byStatus.get(k) ?? 0;
    const sections = [...new Set(items.map((i) => i.section))];
    const allSections = (await all<{ section: string }>(db, "SELECT section FROM misraemi WHERE section <> '' GROUP BY section ORDER BY min(sort)")).map((r) => r.section);
    const msg = c.req.query('m') === 'mis-vistad' ? 'Vistað.' : c.req.query('m') === 'mis-nytt' ? 'Nýju atriði bætt við.' : c.req.query('m') === 'mis-eytt' ? 'Atriðinu var eytt.' : '';
    const admin = c.get('user')!.role === 'admin';
    return (
      <>
        {msg && <div class="flash ok" role="status">{msg}</div>}
        <p class="muted">Atriði þar sem heimildir HSK stangast á (lög, héraðsmet, úrslit, reglugerðir). Vefurinn birtir gögnin eins og þau eru skráð:
          gögnum er ekki breytt nema HSK staðfesti. Veldu <strong>Staðfest</strong> ef skráningin er rétt, <strong>Þarf að leiðrétta</strong> með athugasemd um hvað á að standa,
          og <strong>Lokið</strong> þegar leiðréttingin hefur verið gerð.</p>
        <nav class="chips">{FILTERS.map(([k, label]) => (
          <a href={`/stjorn/yfirferd?flipi=misraemi${k ? '&stada=' + k : ''}`} class={filter === k ? 'on' : ''}>{label} ({chipN(k)})</a>
        ))}</nav>
        {items.length === 0 && <p class="muted">{filter === '' ? 'Ekkert óafgreitt misræmi. Vel gert!' : 'Ekkert atriði í þessum flokki.'}</p>}
        {sections.map((sec) => (
          <section class="mis-section">
            {sec && <h2>{sec}</h2>}
            {items.filter((i) => i.section === sec).map((i) => (
              <article class={`panel mis-item mis-${i.status}`} id={`m${i.id}`}>
                <div class="mis-head">
                  <h3>{i.title}</h3>
                  <span class={`pill ${PILL[i.status] ?? ''}`}>{MIS_STATUS[i.status] ?? i.status}</span>
                </div>
                {i.body && <p class="mis-body">{i.body}</p>}
                {i.note && <p class="mis-note"><strong>Athugasemd HSK:</strong> {i.note}</p>}
                <p class="muted small">{i.updated_by && i.updated_by !== 'Flutt úr skjali' ? `Síðast breytt ${dateLong(i.updated_at)} · ${i.updated_by}` : 'Óyfirfarið'}</p>
                <details class="mis-edit">
                  <summary>Afgreiða eða breyta</summary>
                  <form method="post" action={`/stjorn/yfirferd/misraemi/${i.id}`} class="mis-form">
                    <input type="hidden" name="back" value={filter} />
                    <fieldset class="mis-status"><legend>Staða</legend>
                      {Object.entries(MIS_STATUS).map(([k, label]) => (
                        <label class="check small"><input type="radio" name="status" value={k} checked={i.status === k} /> {label}</label>
                      ))}
                    </fieldset>
                    <label><span>Athugasemd (t.d. hvað er rétt eða hver staðfesti)</span><textarea name="note" rows={2}>{i.note}</textarea></label>
                    <details><summary class="small">Breyta texta atriðisins</summary>
                      <label><span>Fyrirsögn</span><input name="title" value={i.title} maxlength={300} /></label>
                      <label><span>Lýsing</span><textarea name="body" rows={4}>{i.body}</textarea></label>
                      <label><span>Flokkur</span><input name="section" value={i.section} list="mis-sections" /></label>
                    </details>
                    <p><button class="btn small" name="action" value="save">Vista</button>
                      {admin && <button class="btn small ghost danger" name="action" value="delete" data-confirm-btn="Eyða þessu atriði?">Eyða</button>}</p>
                  </form>
                </details>
              </article>
            ))}
          </section>
        ))}
        <datalist id="mis-sections">{allSections.map((s) => <option value={s} />)}</datalist>
        <details class="panel">
          <summary><strong>Skrá nýtt misræmi</strong></summary>
          <form method="post" action="/stjorn/yfirferd/misraemi" class="mis-form">
            <label><span>Fyrirsögn</span><input name="title" required maxlength={300} /></label>
            <label><span>Lýsing: hvað stangast á og hvar</span><textarea name="body" rows={4}></textarea></label>
            <label><span>Flokkur</span><input name="section" list="mis-sections" placeholder="T.d. Héraðsmet" /></label>
            <p><button class="btn small">Bæta við</button></p>
          </form>
        </details>
      </>
    );
  }

  app.post('/yfirferd/misraemi', async (c) => {
    const d = deny(c); if (d) return d;
    const f = await c.req.formData();
    const s = (k: string, max: number) => String(f.get(k) ?? '').trim().slice(0, max);
    const title = s('title', 300);
    if (!title) return c.redirect('/stjorn/yfirferd?flipi=misraemi');
    const sort = ((await one<{ m: number }>(c.env.DB, 'SELECT coalesce(max(sort), 0) AS m FROM misraemi'))?.m ?? 0) + 10;
    await run(c.env.DB, 'INSERT INTO misraemi (section, title, body, sort, updated_by) VALUES (?, ?, ?, ?, ?)', s('section', 200), title, s('body', 4000), sort, who(c));
    return c.redirect('/stjorn/yfirferd?flipi=misraemi&m=mis-nytt');
  });

  app.post('/yfirferd/misraemi/:id{[0-9]+}', async (c) => {
    const d = deny(c); if (d) return d;
    const db = c.env.DB;
    const id = Number(c.req.param('id'));
    const item = await one<Misraemi>(db, 'SELECT * FROM misraemi WHERE id = ?', id);
    if (!item) return c.notFound();
    const f = await c.req.formData();
    const back = String(f.get('back') ?? '');
    const to = (m: string, anchor = '') => c.redirect(`/stjorn/yfirferd?flipi=misraemi${FILTERS.some(([k]) => k && k === back) ? '&stada=' + back : ''}&m=${m}${anchor}`);
    if (f.get('action') === 'delete') {
      if (c.get('user')!.role !== 'admin') return c.text('Aðeins stjórnendur geta eytt atriðum.', 403);
      await run(db, 'DELETE FROM misraemi WHERE id = ?', id);
      return to('mis-eytt');
    }
    const s = (k: string, max: number, fallback: string) => (f.has(k) ? String(f.get(k) ?? '').trim().slice(0, max) : fallback);
    const status = String(f.get('status') ?? '');
    await run(db, `UPDATE misraemi SET status = ?, note = ?, title = ?, body = ?, section = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`,
      MIS_STATUS[status] ? status : item.status, s('note', 2000, item.note), s('title', 300, item.title) || item.title, s('body', 4000, item.body), s('section', 200, item.section), who(c), id);
    return to('mis-vistad', `#m${id}`);
  });

  async function tengingarView(c: Context<AppEnv>): Promise<Child> {
    const db = c.env.DB;
    const groups = await uncertainLinks(db);
    const msg = c.req.query('tengt');
    const persons = (await one<{ n: number }>(db, 'SELECT count(*) AS n FROM persons'))?.n ?? 0;
    return (
      <>
        {msg && <div class="flash ok" role="status">{msg}</div>}
        <p class="muted">Þingfulltrúar sem voru skráðir áður en einstaklingaskráin kom til eru ekki tengdir einstaklingum. Sjálfvirk tenging tengir alla þar sem nafnið er ótvírætt:
          einn með nafnið í félaginu, eða enginn með nafnið (þá verður til nýr einstaklingur án kennitölu, tengdur keppandasíðu með sama nafni ef hún er til).
          Það sem eftir stendur er óvisst og er afgreitt hér fyrir neðan. Kennitölu má bæta við síðar.</p>
        <form method="post" action="/stjorn/yfirferd/tengja" class="toolbar">
          <button class="btn small" name="action" value="auto">Tengja sjálfkrafa þar sem nafnið er ótvírætt</button>
          <span class="muted small">{persons} einstaklingar í skránni · {groups.length} nöfn ótengd</span>
        </form>
        {groups.length === 0
          ? <p class="muted">Allir þingfulltrúar eru tengdir einstaklingaskránni.</p>
          : <table class="tbl" data-no-sort>
            <thead><tr><th>Þingfulltrúi</th><th>Gæti verið</th><th></th></tr></thead>
            <tbody>{groups.map((g, gi) => {
              const fid = `tg${gi}`;
              return (
                <tr>
                  <td><strong>{g.name}</strong><br /><small class="muted">{g.club ?? 'Nefnd eða ráð'} · {g.n} {g.n === 1 ? 'skráning' : 'skráningar'}</small>
                    <br /><small class="muted">{(g.things ?? '').split(',').slice(0, 4).join(', ')}</small></td>
                  <td>{g.candidates.length
                    ? g.candidates.map((p, i) => (
                      <label class="check small"><input type="radio" name="person_id" value={String(p.id)} form={fid} checked={i === 0 && g.candidates.length === 1} />{' '}
                        {p.name} <span class="muted">{[p.club ?? 'ekkert félag', p.birth_date ? `f. ${p.birth_date.slice(0, 4)}` : '', p.has_kt ? 'kennitala skráð' : '', p.things ? `${p.things} þing` : ''].filter(Boolean).join(' · ')}</span></label>
                    ))
                    : <span class="muted small">Enginn með sama eða líkt nafn</span>}</td>
                  <td class="dupe-actions">
                    <form method="post" action="/stjorn/yfirferd/tengja" id={fid} class="inline">
                      <input type="hidden" name="ids" value={g.ids} /><input type="hidden" name="name" value={g.name} /><input type="hidden" name="club_id" value={g.club_id == null ? '' : String(g.club_id)} />
                      {g.candidates.length > 0 && <button class="btn small" name="action" value="link">Sami einstaklingur</button>}
                      <button class="btn small ghost" name="action" value="new">Skrá nýjan einstakling</button>
                    </form>
                  </td>
                </tr>
              );
            })}</tbody>
          </table>}
      </>
    );
  }

  app.post('/yfirferd/tengja', async (c) => {
    const d = deny(c); if (d) return d;
    const db = c.env.DB;
    const f = await c.req.formData();
    const action = String(f.get('action') ?? '');
    const done = (t: string) => c.redirect('/stjorn/yfirferd?flipi=tengingar&tengt=' + encodeURIComponent(t));
    if (action === 'auto') {
      const r = await linkDelegatesByName(db, who(c));
      return done(`Tengdir: ${r.linked} (þar af ${r.created} nýir einstaklingar). Óviss: ${r.uncertain}.`);
    }
    const ids = String(f.get('ids') ?? '').split(',').map(Number).filter((n) => n > 0).slice(0, 200);
    if (!ids.length) return done('Ekkert valið.');
    const name = String(f.get('name') ?? '').trim().slice(0, 120);
    const clubId = Number(f.get('club_id')) || null;
    let pid: number | null = null;
    if (action === 'link') {
      pid = Number(f.get('person_id')) || null;
      if (!pid || !(await one(db, 'SELECT id FROM persons WHERE id = ?', pid))) return done('Veldu einstakling til að tengja við.');
      await personLog(db, pid, who(c), `tengdur þingfulltrúa „${name}“ við yfirferð`);
    } else if (action === 'new') {
      if (!name) return done('Nafn vantar.');
      pid = await createNamedPerson(db, name, clubId, who(c), 'stofnaður við yfirferð þingfulltrúa');
    } else return done('Óþekkt aðgerð.');
    await run(db, `UPDATE assembly_delegates SET person_id = ? WHERE person_id IS NULL AND id IN (${ids.map(() => '?').join(',')})`, pid, ...ids);
    return done(`${name} ${action === 'new' ? 'skráður sem nýr einstaklingur' : 'tengdur'}.`);
  });

  app.post('/yfirferd/fela', async (c) => {
    if (c.get('user')!.role !== 'admin') return c.text('Aðeins stjórnendur geta falið síðuna.', 403);
    const f = await c.req.formData();
    await setSetting(c.env.DB, 'yfirferd_falin', f.get('falin') === '1' ? '1' : '0');
    return c.redirect('/stjorn/yfirferd');
  });
}
