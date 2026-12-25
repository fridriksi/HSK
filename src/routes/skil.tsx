// Skil aðildarfélaga (6. gr. laga HSK): aðalfundur, ársreikningur, starfsskýrsla, félagsmannafjöldi og skattur.
// Gögnin eru ein færsla á félag og ár (club_reports). Formaður sér og skráir skil síns félags á síðu félagsins
// í vefumsjón; skrifstofan sér öll félög í einu yfirliti og staðfestir tölur.
import { Hono, type Context } from 'hono';
import type { Child } from 'hono/jsx';
import { type AppEnv, type User, all, one, run, getSetting, setSetting, dateLong, fmtNum, today, safeHref } from '../lib';
import { mediaUses } from '../media-uses';
import { dmy } from '../kennitala';
import { FieldInput } from '../views/admin';
import { Icon } from '../views/icons';
import { boardStates, BoardTable, STATE_PILL, type BoardState } from './folk';
import { syncPeople } from '../people';

type PageFn = (c: Context<AppEnv>, title: string, active: string, body: Child, opts?: { error?: string; status?: number }) => Promise<Response>;

export type ClubReport = {
  id: number; club_id: number; year: number; agm_date: string | null; accounts_file: string; report_done_at: string | null;
  members_total: number | null; members_18: number | null; tax_paid_at: string | null; locked: number; note: string; source: string; updated_at: string;
};

const isStaff = (u: User) => u.role === 'admin' || u.role === 'editor';
export const currentYear = () => new Date().getFullYear();
/** Skilafrestur starfsskýrslu samkvæmt 6. gr. */
export const reportDeadline = (year: number) => `${year}-04-15`;

/** Fulltrúar á héraðsþingi (7. gr.): 1–200 → 1, 201–400 → 2, 401–700 → 3, 701–1000 → 4, síðan einn fyrir hverja byrjaða 300. */
/** Eyðir einkaskrám ársreikninga (öll ár félags eða eitt ár) */
export async function dropPrivateReports(env: AppEnv['Bindings'], clubId: number, year?: number) {
  const prefix = `private/arsreikningar/${clubId}/${year ? year + '/' : ''}`;
  let cursor: string | undefined;
  do {
    const list = await env.MEDIA.list({ prefix, cursor });
    if (list.objects.length) await env.MEDIA.delete(list.objects.map((o) => o.key));
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
}

export function delegates(members: number | null | undefined): number {
  const n = members ?? 0;
  if (n <= 0) return 0;
  if (n <= 200) return 1;
  if (n <= 400) return 2;
  if (n <= 700) return 3;
  if (n <= 1000) return 4;
  return 4 + Math.ceil((n - 1000) / 300);
}

/** Aldursmark skattskyldra félaga fyrir árið, samkvæmt samþykkt héraðsþings (fyrra ár gildir ef ekkert er skráð; sjálfgefið 18) */
export async function taxAge(db: D1Database, year: number): Promise<number> {
  for (let y = year; y >= year - 5; y--) {
    const v = await getSetting(db, `skattur_aldur_${y}`, '');
    if (v !== '') return Number(v) || 0;
  }
  return 18;
}

/** Skattur á skattskyldan félaga fyrir árið, samkvæmt samþykkt héraðsþings (fyrra ár gildir ef ekkert er skráð) */
export async function taxRate(db: D1Database, year: number): Promise<number> {
  for (let y = year; y >= year - 5; y--) {
    const v = await getSetting(db, `skattur_${y}`, '');
    if (v !== '') return Number(v) || 0;
  }
  return 0;
}

/** Skilaatriði. `board` er staða stjórnar (aðeins yfirstandandi ár): stjórn yfirfarin eftir aðalfund. */
const items = (r: ClubReport | null, board?: BoardState['state'] | null) => [
  { key: 'agm', label: 'Aðalfundur', done: !!r?.agm_date },
  ...(board ? [{ key: 'board', label: 'Stjórn uppfærð', done: board === 'ok' }] : []),
  { key: 'accounts', label: 'Ársreikningur', done: !!r?.accounts_file },
  { key: 'report', label: 'Starfsskýrsla', done: !!r?.report_done_at },
  { key: 'members', label: 'Félagsmannafjöldi', done: r?.members_total != null && r?.members_18 != null },
];

const Mark = ({ done, text }: { done: boolean; text?: string }) => (
  <span class={done ? 'skil-ok' : 'skil-no'}>{done ? <Icon name="check" /> : '–'}{text ? <span class="skil-txt"> {text}</span> : null}<span class="sr-only">{done ? ' Komið' : ' Vantar'}</span></span>
);

function int(v: unknown): number | null {
  const s = String(v ?? '').replace(/[^\d]/g, '');
  return s === '' ? null : Math.min(1_000_000, parseInt(s, 10));
}

export function skilRoutes(page: PageFn) {
  const app = new Hono<AppEnv>();

  // ---------- Skrifstofa: öll félög í einu yfirliti ----------
  app.get('/', async (c) => {
    const user = c.get('user')!;
    if (!isStaff(user)) return c.redirect(`/stjorn/felog/${user.club_id ?? 0}/skil`);
    const db = c.env.DB;
    const year = Number(c.req.query('ar')) || currentYear();
    const filter = c.req.query('stada') || '';
    const rows = await all<ClubReport & { name: string; cid: number }>(db,
      `SELECT r.*, cl.name, cl.id AS cid FROM clubs cl LEFT JOIN club_reports r ON r.club_id = cl.id AND r.year = ? `, year).then((r) => r.sort((a, b) => a.name.localeCompare(b.name, 'is')));
    const years = (await all<{ year: number }>(db, 'SELECT DISTINCT year FROM club_reports ORDER BY year DESC')).map((r) => r.year);
    if (!years.includes(year)) years.unshift(year);
    if (!years.includes(currentYear())) years.unshift(currentYear());
    years.sort((a, b) => b - a);
    const rate = await taxRate(db, year);
    const age = await taxAge(db, year);
    const thisYear = year === currentYear();
    const [boards, committees] = await Promise.all([boardStates(db, 'clubs'), boardStates(db, 'committees')]);
    const board = new Map(boards.map((b) => [b.id, b]));
    const rep = (r: (typeof rows)[number]) => (r.id ? (r as ClubReport) : null);
    const its = (r: (typeof rows)[number]) => items(rep(r), thisYear ? board.get(r.cid)?.state : null);
    const complete = (r: (typeof rows)[number]) => its(r).every((i) => i.done);
    const shown = rows.filter((r) => filter === 'vantar' ? !complete(r) : filter === 'lokid' ? complete(r) : filter === 'oskattad' ? !r.tax_paid_at : filter === 'stjorn' ? board.get(r.cid)?.state !== 'ok' : true);
    const count = (k: string) => rows.filter((r) => its(r).find((i) => i.key === k)?.done).length;
    const totals = rows.reduce((a, r) => ({ members: a.members + (r.members_total ?? 0), del: a.del + delegates(r.members_total), tax: a.tax + (r.members_18 ?? 0) * rate, paid: a.paid + (r.tax_paid_at ? (r.members_18 ?? 0) * rate : 0) }), { members: 0, del: 0, tax: 0, paid: 0 });
    const late = today() > reportDeadline(year);
    return page(c, `Skil félaga ${year}`, 'skil', (
      <>
        <div class="title-row"><h1>Skil félaga {year}</h1></div>
        <p class="lead">Árleg skil aðildarfélaga samkvæmt 6. gr. laga HSK. Formenn skrá skil síns félags á síðu félagsins í vefumsjón. Skilafrestur starfsskýrslu er {dateLong(reportDeadline(year))}{late ? ' og er liðinn' : ''}.
          Eftir aðalfund fer félagið yfir stjórnina; hún verður þá <strong>Uppfærð</strong>, og dagsetning aðalfundar verður upphafsdagur nýrra og lokadagur fyrri stjórnarmanna í Einstaklingaskrá. Stjórn sem var kjörin fyrir meira en 13 mánuðum er komin á tíma.</p>
        <div class="kpi-row">
          {[['Aðalfundur', 'agm'], ...(thisYear ? [['Stjórn uppfærð', 'board']] : []), ['Ársreikningur', 'accounts'], ['Starfsskýrsla', 'report'], ['Félagsmannafjöldi', 'members']].map(([l, k]) => (
            <div class="kpi"><strong>{count(k)} <small>af {rows.length}</small></strong><span>{l}</span></div>
          ))}
          <div class="kpi"><strong>{fmtNum(totals.members)}</strong><span>félagsmenn · {totals.del} fulltrúar á þingi {year + 1}</span></div>
          <div class="kpi"><strong>{fmtNum(totals.paid)} kr.</strong><span>skattur greiddur af {fmtNum(totals.tax)} kr.</span></div>
        </div>
        <form method="get" class="toolbar filter-bar">
          <div class="fb-field"><label for="skil-ar">Ár</label><select id="skil-ar" name="ar" data-autosubmit>{years.map((y) => <option value={String(y)} selected={y === year}>{y}</option>)}</select></div>
          <div class="fb-field"><label for="skil-stada">Staða</label><select id="skil-stada" name="stada" data-autosubmit>
            {[['', 'Öll félög'], ['vantar', 'Vantar eitthvað'], ['lokid', 'Allt komið'], ['stjorn', 'Stjórn ekki uppfærð'], ['oskattad', 'Skattur ógreiddur']].map(([v, l]) => <option value={v} selected={v === filter}>{l}</option>)}
          </select></div>
          <noscript><button class="btn small">Sía</button></noscript>
        </form>
        <div class="table-wrap">
          <table class="tbl skil-table">
            <thead><tr><th>Félag</th><th>Aðalfundur</th>{thisYear && <th>Stjórn</th>}<th>Ársreikn.</th><th>Starfsskýrsla</th><th class="num">Félagsm.</th><th class="num">{age}+</th><th class="num">Fulltrúar</th><th class="num">Skattur</th><th>Greitt</th><th>Staðfest</th></tr></thead>
            <tbody>{shown.map((r) => (
              <tr>
                <td><a href={`/stjorn/felog/${r.cid}/skil?ar=${year}`}>{r.name}</a></td>
                <td><Mark done={!!r.agm_date} text={r.agm_date ? r.agm_date.slice(8, 10) + '.' + r.agm_date.slice(5, 7) + '.' : undefined} /></td>
                {thisYear && (() => { const b = board.get(r.cid); return <td data-sort={b?.state ?? ''}>{b ? <span class={`pill ${STATE_PILL[b.state][0]}`}>{STATE_PILL[b.state][1]}</span> : '–'}</td>; })()}
                <td>{safeHref(r.accounts_file) ? <a href={safeHref(r.accounts_file)} target="_blank" rel="noopener" class="skil-ok"><Icon name="check" /><span class="sr-only"> Opna ársreikning</span></a> : <Mark done={false} />}</td>
                <td><Mark done={!!r.report_done_at} /></td>
                <td class="num">{r.members_total != null ? fmtNum(r.members_total) : '–'}</td>
                <td class="num">{r.members_18 != null ? fmtNum(r.members_18) : '–'}</td>
                <td class="num">{r.members_total != null ? delegates(r.members_total) : '–'}</td>
                <td class="num">{r.members_18 != null ? fmtNum(r.members_18 * rate) : '–'}</td>
                <td><Mark done={!!r.tax_paid_at} /></td>
                <td><Mark done={!!r.locked} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {shown.length === 0 && <p class="muted">Ekkert félag passar við síuna.</p>}
        <section class="panel" id="nefndir">
          <h2>Stjórn, nefndir og ráð HSK</h2>
          <p class="help">Dagsetning héraðsþings eða fundar þar sem nefndin var kjörin eða skipuð (reiturinn <strong>Skipuð</strong> hjá nefndinni).</p>
          <BoardTable rows={committees} href="/stjorn/nefndir" dateLabel="Skipuð" />
        </section>
        <section class="panel">
          <h2>Skattur {year}</h2>
          <form method="post" action="/stjorn/skil/skattur" class="inline-form">
            <input type="hidden" name="ar" value={String(year)} />
            <div class="field"><label for="skattur">Kr. á skattskyldan félaga</label><input id="skattur" name="skattur" inputmode="numeric" value={String(rate)} /></div>
            <div class="field"><label for="aldur">Skattskyldir frá aldri</label><input id="aldur" name="aldur" inputmode="numeric" value={String(age)} /></div>
            <button class="btn">Vista</button>
          </form>
          <p class="help">Samkvæmt samþykkt héraðsþings: {rate} kr. á félaga {age} ára og eldri. Árið 2026: 175 kr. á félaga 18 ára og eldri (tillaga nr. 12 á 104. héraðsþingi). Gildin halda sér næstu ár þar til þeim er breytt.</p>
        </section>
      </>
    ));
  });

  app.post('/skattur', async (c) => {
    const user = c.get('user')!;
    if (!isStaff(user)) return c.text('Þú hefur ekki aðgang að þessu.', 403);
    const f = await c.req.formData();
    const year = Number(f.get('ar')) || currentYear();
    await setSetting(c.env.DB, `skattur_${year}`, String(int(f.get('skattur')) ?? 0));
    const age = int(f.get('aldur'));
    if (age != null) await setSetting(c.env.DB, `skattur_aldur_${year}`, String(Math.min(99, age)));
    return c.redirect(`/stjorn/skil?ar=${year}&m=vistad`);
  });

  return app;
}

// ---------- Skil eins félags: /stjorn/felog/:id/skil ----------
export function registerClubSkil(app: Hono<AppEnv>, page: PageFn) {
  const access = (c: Context<AppEnv>, id: number) => {
    const user = c.get('user')!;
    return isStaff(user) || (user.role === 'club' && user.club_id === id);
  };

  // Ársreikningar eru trúnaðarmál: skráin er færð úr almennu upphleðslunni (/media/uploads/…) í einkageymslu
  // (private/arsreikningar/<félag>/<ár>/…) og aðeins starfsmenn HSK og félagið sjálft geta opnað hana.
  const PRIVATE_PREFIX = '/stjorn/skjal/arsreikningar/';
  const FILE_ERRORS = {
    slod: 'Hladdu ársreikningnum upp í reitnum. Ekki er hægt að vísa á aðra slóð.',
    eigandi: 'Hladdu ársreikningnum upp í reitnum. Ekki er hægt að nota skrá sem aðrir hlóðu upp.',
    notud: 'Þessi skrá er notuð annars staðar á vefnum. Hladdu ársreikningnum upp sérstaklega.',
  };
  // Skilar slóðinni sem á að vista, eða { error } ef skráin má ekki fara í einkageymslu
  async function keepPrivate(c: Context<AppEnv>, id: number, year: number, file: string, oldFile: string): Promise<string | { error: keyof typeof FILE_ERRORS }> {
    if (file && file === oldFile) return file;
    const dropOld = async () => {
      if (oldFile.startsWith(PRIVATE_PREFIX)) await c.env.MEDIA.delete('private/arsreikningar/' + decodeURIComponent(oldFile.slice(PRIVATE_PREFIX.length)));
    };
    if (!file) { await dropOld(); return ''; }
    // Ársreikningur er alltaf ný upphleðsla; aðrar slóðir (ytri, javascript: o.fl.) eru ekki teknar gildar
    if (!file.startsWith('/media/uploads/')) {
      if (file.startsWith(PRIVATE_PREFIX)) return oldFile;
      return { error: 'slod' };
    }
    const src = decodeURIComponent(file.slice('/media/'.length));
    // Aðeins skrá sem notandinn hlóð sjálfur upp og er hvergi notuð á vefnum má færa úr almennri geymslu
    const user = c.get('user')!;
    const m = await one<{ uploaded_by: number | null }>(c.env.DB, 'SELECT uploaded_by FROM media WHERE key = ?', src);
    if (!m || m.uploaded_by !== user.id) return { error: 'eigandi' };
    if ((await mediaUses(c.env.DB, src)).length) return { error: 'notud' };
    const obj = await c.env.MEDIA.get(src);
    if (!obj) return oldFile;
    const name = src.split('/').pop()!;
    const rel = `${id}/${year}/${name}`;
    await c.env.MEDIA.put('private/arsreikningar/' + rel, obj.body, { httpMetadata: obj.httpMetadata });
    await c.env.MEDIA.delete(src);
    await run(c.env.DB, 'DELETE FROM media WHERE key = ?', src);
    await dropOld();
    return PRIVATE_PREFIX + rel.split('/').map(encodeURIComponent).join('/');
  }

  app.get('/skjal/arsreikningar/:id{[0-9]+}/:year{[0-9]+}/:name', async (c) => {
    const id = Number(c.req.param('id'));
    if (!access(c, id)) return c.text('Þú hefur ekki aðgang að þessu skjali.', 403);
    const name = c.req.param('name');
    if (name.includes('/') || name.startsWith('.')) return c.text('Skjal fannst ekki', 404);
    const obj = await c.env.MEDIA.get(`private/arsreikningar/${id}/${c.req.param('year')}/${name}`);
    if (!obj) return c.text('Skjal fannst ekki', 404);
    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set('cache-control', 'private, no-store');
    headers.set('x-content-type-options', 'nosniff');
    if (!/^application\/(pdf|msword|vnd\.)/.test((headers.get('content-type') ?? '').toLowerCase())) headers.set('content-security-policy', "default-src 'none'; sandbox");
    headers.set('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(name)}`);
    return new Response(obj.body, { headers });
  });

  app.get('/felog/:id{[0-9]+}/skil', async (c) => {
    const id = Number(c.req.param('id'));
    if (!access(c, id)) return c.text('Þú hefur ekki aðgang að þessu félagi.', 403);
    const user = c.get('user')!;
    const db = c.env.DB;
    const club = await one<{ id: number; name: string }>(db, 'SELECT id, name FROM clubs WHERE id = ?', id);
    if (!club) return c.notFound();
    const year = Number(c.req.query('ar')) || currentYear();
    const r = await one<ClubReport>(db, 'SELECT * FROM club_reports WHERE club_id = ? AND year = ?', id, year);
    const history = await all<ClubReport>(db, 'SELECT * FROM club_reports WHERE club_id = ? ORDER BY year DESC', id);
    const rate = await taxRate(db, year);
    const age = await taxAge(db, year);
    const staff = isStaff(user);
    const readOnly = !!r?.locked && !staff;
    const bs = year === currentYear() ? (await boardStates(db, 'clubs')).find((b) => b.id === id) ?? null : null;
    const boardPeople = await all<{ id: number; name: string; role: string }>(db,
      `SELECT p.id, p.name, r.role FROM person_roles r JOIN persons p ON p.id = r.person_id WHERE r.club_id = ? AND r.current = 1 AND r.source = 'felag' ORDER BY r.id`, id);
    const list = items(r, bs?.state);
    const left = list.filter((i) => !i.done);
    return page(c, `${club.name} – skil ${year}`, 'felog', (
      <>
        <div class="title-row"><h1>{club.name}</h1></div>
        <nav class="subtabs"><a href={`/stjorn/felog/${id}`}>Upplýsingar og stjórn</a><a href={`/stjorn/felog/${id}/skil`} class="on" aria-current="page">Skil</a><a href={`/stjorn/felog/${id}/thing`}>Héraðsþing</a></nav>
        <section class={left.length ? 'panel attention' : 'panel'}>
          <h2>Skil {year}</h2>
          <p>{left.length ? `Eftir að skila: ${left.map((i) => i.label.toLowerCase()).join(', ')}.` : 'Öllu hefur verið skilað fyrir árið. Takk!'}</p>
          <ul class="skil-steps">{list.map((i) => <li class={i.done ? 'done' : ''}><Mark done={i.done} /> {i.label}</li>)}</ul>
          <p class="help">Samkvæmt 6. gr. laga HSK: aðalfundur árlega, ársreikningur sendur HSK eftir fund og starfsskýrslu skilað til ÍSÍ og UMFÍ fyrir {dateLong(reportDeadline(year))}.</p>
        </section>
        {bs && (
          <section class={bs.state === 'ok' ? 'panel' : 'panel attention'}>
            <h2>Stjórn félagsins</h2>
            <p>{bs.state === 'ok' ? `Stjórnin var yfirfarin eftir aðalfund ${dmy(bs.board_date!)}.`
              : bs.state === 'yfirfara' ? `Aðalfundur var ${dmy(bs.board_date!)}. Farðu yfir stjórnina og vistaðu hana, líka ef hún er óbreytt.`
              : bs.state === 'gamalt' ? `Meira en ár er liðið frá aðalfundi ${dmy(bs.board_date!)}. Skráðu nýjan aðalfund hér fyrir neðan og farðu yfir stjórnina.`
              : 'Skráðu dagsetningu aðalfundar hér fyrir neðan og farðu síðan yfir stjórnina.'}</p>
            {boardPeople.length > 0 && <ul class="board-now">{boardPeople.map((b) => <li>{staff ? <a href={`/stjorn/einstaklingar/${b.id}`}>{b.name}</a> : b.name}{b.role ? <span class="muted">, {b.role}</span> : null}</li>)}</ul>}
            <a class={bs.state === 'ok' ? 'btn ghost small' : 'btn small'} href={`/stjorn/felog/${id}#hluti-board`}>Uppfæra stjórn</a>
          </section>
        )}
        {FILE_ERRORS[c.req.query('villa') as keyof typeof FILE_ERRORS] && <div class="flash err">{FILE_ERRORS[c.req.query('villa') as keyof typeof FILE_ERRORS]}</div>}
        {r?.locked ? <div class="flash">Skrifstofa HSK hefur staðfest tölurnar fyrir {year}.{staff ? '' : ' Hafðu samband við skrifstofuna ef þarf að leiðrétta.'}</div> : null}
        <form method="post" action={`/stjorn/felog/${id}/skil?ar=${year}`} class="edit-form">
          <fieldset disabled={readOnly} class="plain-fieldset">
            <div class="form-grid">
              <div class="field"><label for="agm_date">Aðalfundur haldinn</label><input id="agm_date" name="agm_date" type="date" value={r?.agm_date ?? ''} /><small class="help">Dagsetning aðalfundar {year}. Stjórnin sem kjörin var á fundinum tekur gildi þennan dag.</small></div>
              <div class="field"><span class="field-label">Starfsskýrsla</span><label class="check"><input type="checkbox" name="report_done" value="1" checked={!!r?.report_done_at} /> Starfsskýrslu hefur verið skilað til ÍSÍ og UMFÍ</label>{r?.report_done_at && <small class="help">Merkt {dateLong(r.report_done_at)}.</small>}</div>
              <FieldInput f={{ name: 'accounts_file', label: 'Ársreikningur', type: 'file', wide: true, help: 'Hladdu upp ársreikningi félagsins eftir aðalfund (PDF eða Excel).' }} value={r?.accounts_file ?? ''} />
              <div class="field"><label for="members_total">Félagsmenn alls</label><input id="members_total" name="members_total" inputmode="numeric" value={r?.members_total ?? ''} /><small class="help">Sama tala og í starfsskýrslu til ÍSÍ og UMFÍ. Ræður fjölda fulltrúa á héraðsþingi.</small></div>
              <div class="field"><label for="members_18">Félagsmenn {age} ára og eldri</label><input id="members_18" name="members_18" inputmode="numeric" value={r?.members_18 ?? ''} /><small class="help">Skattur til HSK reiknast af þessari tölu.</small></div>
            </div>
            <div class="skil-calc">
              <div><span>Fulltrúar á héraðsþingi {year + 1}</span><strong data-skil-delegates>{r?.members_total != null ? delegates(r.members_total) : '–'}</strong></div>
              <div><span>Skattur til HSK {year}</span><strong><span data-skil-tax data-rate={String(rate)}>{r?.members_18 != null ? fmtNum(r.members_18 * rate) : '–'}</span> kr.</strong><small>{rate} kr. á félaga {age} ára og eldri</small></div>
              <div><span>Skattur greiddur</span><strong>{r?.tax_paid_at ? `Já, ${dateLong(r.tax_paid_at)}` : 'Nei'}</strong></div>
            </div>
            {staff && (
              <div class="form-grid staff-only">
                <div class="form-section"><h2>Fyrir skrifstofu</h2><p class="help">Formaður sér ekki þessa reiti.</p></div>
                <div class="field"><span class="field-label">Skattur</span><label class="check"><input type="checkbox" name="tax_paid" value="1" checked={!!r?.tax_paid_at} /> Skattur greiddur</label></div>
                <div class="field"><span class="field-label">Staðfesting</span><label class="check"><input type="checkbox" name="locked" value="1" checked={!!r?.locked} /> Tölur staðfestar (formaður getur ekki breytt)</label></div>
                <div class="field wide"><label for="note">Athugasemd</label><textarea id="note" name="note" rows={2}>{r?.note ?? ''}</textarea></div>
              </div>
            )}
            <div class="form-actions">
              <button class="btn">Vista skil</button>
              {staff && <a class="btn ghost" href={`/stjorn/skil?ar=${year}`}>Öll félög</a>}
            </div>
          </fieldset>
        </form>
        {history.length > 0 && (
          <section class="panel">
            <h2>Fyrri ár</h2>
            <table class="tbl">
              <thead><tr><th>Ár</th><th>Aðalfundur</th><th>Ársreikn.</th><th>Starfsskýrsla</th><th class="num">Félagsm.</th><th class="num">Skattskyldir</th><th class="num">Fulltrúar</th></tr></thead>
              <tbody>{history.map((h) => (
                <tr class={h.year === year ? 'current' : ''}>
                  <td><a href={`/stjorn/felog/${id}/skil?ar=${h.year}`}>{h.year}</a></td>
                  <td><Mark done={!!h.agm_date} /></td><td><Mark done={!!h.accounts_file} /></td><td><Mark done={!!h.report_done_at} /></td>
                  <td class="num">{h.members_total != null ? fmtNum(h.members_total) : '–'}</td>
                  <td class="num">{h.members_18 != null ? fmtNum(h.members_18) : '–'}</td>
                  <td class="num">{h.members_total != null ? delegates(h.members_total) : '–'}</td>
                </tr>
              ))}</tbody>
            </table>
            {history.some((h) => h.source) && <p class="help">{[...new Set(history.map((h) => h.source).filter(Boolean))].join(' ')}</p>}
          </section>
        )}
      </>
    ));
  });

  app.post('/felog/:id{[0-9]+}/skil', async (c) => {
    const id = Number(c.req.param('id'));
    if (!access(c, id)) return c.text('Þú hefur ekki aðgang að þessu félagi.', 403);
    const user = c.get('user')!;
    const staff = isStaff(user);
    const db = c.env.DB;
    const year = Number(c.req.query('ar')) || currentYear();
    const old = await one<ClubReport>(db, 'SELECT * FROM club_reports WHERE club_id = ? AND year = ?', id, year);
    if (old?.locked && !staff) return c.redirect(`/stjorn/felog/${id}/skil?ar=${year}`);
    const f = await c.req.formData();
    const agm = String(f.get('agm_date') || '').slice(0, 10) || null;
    const kept = await keepPrivate(c, id, year, String(f.get('accounts_file') || '').trim().slice(0, 500), old?.accounts_file ?? '');
    if (typeof kept !== 'string') return c.redirect(`/stjorn/felog/${id}/skil?ar=${year}&villa=${kept.error}`);
    const file = kept;
    const reportDone = f.get('report_done') ? (old?.report_done_at || today()) : null;
    const values: unknown[] = [agm, file, reportDone, int(f.get('members_total')), int(f.get('members_18'))];
    let staffSql = '';
    if (staff) {
      staffSql = ', tax_paid_at = ?, locked = ?, note = ?';
      values.push(f.get('tax_paid') ? (old?.tax_paid_at || today()) : null, f.get('locked') ? 1 : 0, String(f.get('note') || '').trim().slice(0, 2000));
    }
    if (!old) await run(db, 'INSERT INTO club_reports (club_id, year) VALUES (?, ?)', id, year);
    await run(db, `UPDATE club_reports SET agm_date = ?, accounts_file = ?, report_done_at = ?, members_total = ?, members_18 = ?${staffSql}, updated_by = ?, updated_at = datetime('now') WHERE club_id = ? AND year = ?`,
      ...values, user.id, id, year);
    // Aðalfundur er sami dagur og stjórnin var kjörin: reiturinn „Aðalfundur“ hjá félaginu fylgir nýjasta fundinum
    if (agm) {
      const cl = await one<{ board_date: string | null }>(db, 'SELECT board_date FROM clubs WHERE id = ?', id);
      if (!cl?.board_date || agm >= cl.board_date || old?.agm_date === cl.board_date) {
        await run(db, 'UPDATE clubs SET board_date = ? WHERE id = ?', agm, id);
        await syncPeople(db, user.name || user.email);
      }
    }
    return c.redirect(`/stjorn/felog/${id}/skil?ar=${year}&m=vistad`);
  });
}
