// Samskipti: fjöldapóstur til tengiliða HSK og aðildarfélaga (útsendingar, tengiliðir, niðurstöður)
import { syncPeople } from '../people';
import { Hono, type Context } from 'hono';
import type { Child } from 'hono/jsx';
import { type AppEnv, type User, all, one, run, sanitizeHtml, dateTime, dateLong, fmtNum, nowIso, getSetting, samskiptiOwner } from '../lib';
import { AREAS, SPORTS } from '../content-types';
import {
  type Audience, type Campaign, KINDS, STATUS, REASONS, APPROVAL_LIMIT, parseAudience, audienceEmpty, audienceCounts, resolveAudience,
  skipReason, senderName, emailHtml, footerInfo, sendTest, queueCampaign, processQueue, campaignBlocker, campaignContent,
} from '../campaigns';
import { parseContent } from '../email-blocks';
import { asset } from '../static';
import { Icon } from '../views/icons';

type PageFn = (c: Context<AppEnv>, title: string, active: string, body: Child, opts?: { error?: string; status?: number }) => Promise<Response>;

const isStaff = (u: User) => u.role === 'admin' || u.role === 'editor';
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

type MailRow = {
  id: number; to_email: string; subject: string; kind: string; provider: string; message_id: string | null; status: string; error: string;
  created_at: string; delivered_at: string | null; opened_at: string | null; clicked_at: string | null;
};
/** Staða pósts í póstsögu: heiti og skýring á villu */
const MAIL_STATUS: Record<string, [string, string]> = {
  sent: ['Sendur', ''], delivered: ['Afhentur', ''], bounced: ['Skoppaði', 'Pósthólfið tók ekki við:'],
  failed: ['Mistókst', 'Sending mistókst:'], suppressed: ['Lokað', 'Netfangið er á bannlista:'], complained: ['Kvörtun', ''],
  not_sent: ['Ekki sendur', ''],
};

const TABS: [string, string][] = [
  ['', 'Allt'], ['drog', 'Drög'], ['timasett', 'Tímasett'], ['bidur_samthykktar', 'Bíður samþykktar'], ['i_sendingu', 'Í sendingu'], ['sent', 'Sent'], ['rusl', 'Rusl'],
];

export function samskiptiRoutes(page: PageFn) {
  const app = new Hono<AppEnv>();

  async function load(c: Context<AppEnv>): Promise<Campaign | null> {
    const user = c.get('user')!;
    const camp = await one<Campaign>(c.env.DB, 'SELECT * FROM campaigns WHERE id = ?', Number(c.req.param('id')));
    if (!camp) return null;
    if (!isStaff(user) && (camp.is_template ? false : (user.club_id == null || camp.sender_club_id !== user.club_id))) return null;
    return camp;
  }

  // ---------- Yfirlit ----------
  app.get('/', async (c) => {
    const user = c.get('user')!;
    const db = c.env.DB;
    const tab = c.req.query('tab') || '';
    const q = (c.req.query('q') || '').trim();
    const view = c.req.query('syn') === 'tafla' ? 'tafla' : 'kort';
    const limit = Math.min(500, Math.max(20, Number(c.req.query('fjoldi')) || 20));
    const where = ['is_template = 0'];
    const p: unknown[] = [];
    if (tab === 'rusl') where.push('deleted_at IS NOT NULL');
    else { where.push('deleted_at IS NULL'); if (tab) { where.push('status = ?'); p.push(tab); } }
    if (!isStaff(user)) { where.push('sender_club_id = ?'); p.push(user.club_id ?? 0); }
    if (q) { where.push('(subject LIKE ? OR internal_name LIKE ?)'); p.push(`%${q}%`, `%${q}%`); }
    const rows = await all<Campaign & { unit: string; delivered: number; attempted: number }>(db,
      `SELECT k.*, COALESCE(cl.name, 'HSK') AS unit,
         (SELECT count(*) FROM campaign_recipients r WHERE r.campaign_id = k.id AND r.status = 'delivered') AS delivered,
         (SELECT count(*) FROM campaign_recipients r WHERE r.campaign_id = k.id AND r.status <> 'skipped') AS attempted
       FROM campaigns k LEFT JOIN clubs cl ON cl.id = k.sender_club_id
       WHERE ${where.join(' AND ')} ORDER BY COALESCE(k.sent_at, k.scheduled_at, k.updated_at) DESC LIMIT ?`, ...p, limit + 1);
    const more = rows.length > limit;
    // Lykiltölur síðustu 30 daga
    const scope = isStaff(user) ? '' : 'AND k.sender_club_id = ' + Number(user.club_id ?? 0);
    const kpi = await one<{ sent: number; delivered: number; opened: number }>(db,
      `SELECT count(*) AS sent, sum(r.status = 'delivered') AS delivered, sum(r.opened_at IS NOT NULL) AS opened
       FROM campaign_recipients r JOIN campaigns k ON k.id = r.campaign_id
       WHERE r.status IN ('sent', 'delivered', 'failed') AND r.sent_at >= datetime('now', '-30 days') ${scope}`);
    const uns = await one<{ now: number; before: number }>(db,
      `SELECT sum(created_at >= datetime('now', '-30 days')) AS now,
              sum(created_at < datetime('now', '-30 days') AND created_at >= datetime('now', '-60 days')) AS before FROM unsubscribes`);
    const diff = (uns?.now ?? 0) - (uns?.before ?? 0);
    const qs = (extra: Record<string, string>) => '?' + new URLSearchParams(Object.entries({ tab, q, syn: view === 'tafla' ? 'tafla' : '', ...extra }).filter(([, v]) => v));
    return page(c, 'Samskipti', 'samskipti', (
      <>
        <div class="title-row">
          <div><h1>Samskipti</h1><p class="lead">Fjölpóstur til tengiliða HSK og aðildarfélaga.</p></div>
          <div class="title-actions">
            <form method="post" action="/stjorn/samskipti/nytt" class="inline"><button class="btn">Senda tölvupóst</button></form>
          </div>
        </div>
        {samskiptiOwner(c.env, c.get('realUser') ?? user) && (
          <div class="owner-box">
            <p><strong>{(await getSetting(db, 'samskipti_opid', '0')) === '1' ? 'Samskipti eru opin starfsfólki HSK.' : 'Aðeins þú sérð Samskipti.'}</strong> Aðildarfélög sjá þau aldrei. Sýnileika er stýrt á <a href="/stjorn/master">Master-síðunni</a>.</p>
          </div>
        )}
        {campaignBlocker(c.env) && <div class="flash err" role="status">{campaignBlocker(c.env)} Hægt er að skrifa drög og velja viðtakendur.</div>}
        <nav class="subtabs">{TABS.map(([k, l]) => <a href={'/stjorn/samskipti' + qs({ tab: k })} class={tab === k ? 'on' : ''}>{l}</a>)}<a href="/stjorn/samskipti/tengilidir">Tengiliðir</a>{isStaff(user) && <a href="/stjorn/samskipti/postsaga">Póstsaga</a>}</nav>
        <div class="kpi-row">
          <div class="kpi"><span>Póstar sendir</span><strong>{fmtNum(kpi?.sent ?? 0)}</strong><small>síðustu 30 daga</small></div>
          <div class="kpi"><span>Afhent</span><strong>{fmtNum(kpi?.delivered ?? 0)}</strong><small>{pct(kpi?.delivered ?? 0, kpi?.sent ?? 0)}% af sendum</small></div>
          <div class="kpi"><span>Opnað</span><strong>{pct(kpi?.opened ?? 0, kpi?.delivered ?? 0)}%</strong><small>{fmtNum(kpi?.opened ?? 0)} af {fmtNum(kpi?.delivered ?? 0)} afhentum</small></div>
          <a class="kpi" href="/stjorn/samskipti/tengilidir?stada=afskrad"><span>Afskráðu sig</span><strong>{fmtNum(uns?.now ?? 0)}</strong><small>{diff >= 0 ? '+' : ''}{diff} frá fyrri 30 dögum · Sjá lista</small></a>
        </div>
        <form method="get" class="toolbar filter-bar">
          <input type="hidden" name="tab" value={tab} />
          <div class="fb-field"><label for="sk-q">Leit</label><input id="sk-q" name="q" type="search" value={q} placeholder="Leita að útsendingu" /></div>
          <div class="fb-field"><label for="sk-t">Tegund</label><select id="sk-t" name="tegund" data-autosubmit><option value="">Allar tegundir</option><option value="email">Tölvupóstur</option></select></div>
          <div class="fb-field"><label for="sk-s">Sýn</label><select id="sk-s" name="syn" data-autosubmit><option value="">Kort</option><option value="tafla" selected={view === 'tafla'}>Tafla</option></select></div>
          <button class="btn small">Leita</button>
        </form>
        {!rows.length && <p class="muted">Engar útsendingar hér enn.</p>}
        {view === 'kort' ? (
          <div class="camp-cards">
            {rows.slice(0, limit).map((k) => (
              <article class="camp-card">
                <div class="camp-card-head">
                  <h2><a href={`/stjorn/samskipti/${k.id}${['sent', 'i_sendingu'].includes(k.status) ? '/nidurstodur' : ''}`}>{k.subject || '(engin efnislína)'}</a></h2>
                  <span class="tag">Tölvupóstur</span><span class={`tag st-${k.status}`}>{k.deleted_at ? 'Rusl' : STATUS[k.status]}</span>
                </div>
                {k.internal_name && <p class="muted small">{k.internal_name}</p>}
                <p class="small">{k.unit} · {fmtNum(k.recipient_count || k.sendable_count)} viðtakendur</p>
                {k.description && <p class="small">{k.description}</p>}
                {['sent', 'i_sendingu'].includes(k.status) ? (
                  <>
                    <p class="small">{fmtNum(k.delivered)} af {fmtNum(k.attempted)} afhent · {pct(k.delivered, k.attempted)}%</p>
                    <div class="bar"><span style={`width:${pct(k.delivered, k.attempted)}%`}></span></div>
                    <p class="small muted">{k.sent_at ? `Sent ${dateTime(k.sent_at)}` : 'Í sendingu'} · <a href={`/stjorn/samskipti/${k.id}/nidurstodur`}>Sjá niðurstöður</a></p>
                  </>
                ) : k.status === 'timasett' ? (
                  <p class="small muted">Sendist {dateTime(k.scheduled_at)} · <a href={`/stjorn/samskipti/${k.id}`}>Opna</a></p>
                ) : (
                  <p class="small muted">Breytt {dateTime(k.updated_at)} · <a href={`/stjorn/samskipti/${k.id}`}>Halda áfram</a></p>
                )}
              </article>
            ))}
          </div>
        ) : (
          <table class="tbl">
            <thead><tr><th>Efnislína</th><th>Sendandi</th><th>Staða</th><th>Viðtakendur</th><th>Afhent</th><th>Dags.</th></tr></thead>
            <tbody>{rows.slice(0, limit).map((k) => (
              <tr>
                <td><a href={`/stjorn/samskipti/${k.id}${['sent', 'i_sendingu'].includes(k.status) ? '/nidurstodur' : ''}`}>{k.subject || '(engin efnislína)'}</a>{k.internal_name && <div class="muted small">{k.internal_name}</div>}</td>
                <td>{k.unit}</td><td>{k.deleted_at ? 'Rusl' : STATUS[k.status]}</td><td>{fmtNum(k.recipient_count || k.sendable_count)}</td>
                <td>{k.attempted ? `${pct(k.delivered, k.attempted)}%` : '—'}</td><td>{dateLong(k.sent_at || k.scheduled_at || k.updated_at)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
        {more && <p><a class="btn ghost" href={'/stjorn/samskipti' + qs({ fjoldi: String(limit + 20) })}>Hlaða meira</a></p>}
      </>
    ));
  });

  // Ný drög
  app.post('/nytt', async (c) => {
    const user = c.get('user')!;
    const r = await run(c.env.DB, 'INSERT INTO campaigns (sender_club_id, created_by, owner_id, audience) VALUES (?, ?, ?, ?)',
      isStaff(user) ? null : user.club_id, user.id, user.id, '{}');
    return c.redirect(`/stjorn/samskipti/${r.meta.last_row_id}`);
  });

  // ---------- Póstsaga: kerfispóstur (innskráning, tilkynningar, prufupóstar) og staða hans ----------
  app.get('/postsaga', async (c) => {
    const user = c.get('user')!;
    if (!isStaff(user)) return c.text('Þú hefur ekki aðgang að þessu.', 403);
    const db = c.env.DB;
    const q = (c.req.query('q') || '').trim();
    const stada = c.req.query('stada') || '';
    const limit = Math.min(1000, Math.max(50, Number(c.req.query('fjoldi')) || 100));
    const where: string[] = [];
    const p: unknown[] = [];
    if (q) { where.push('(to_email LIKE ? OR subject LIKE ?)'); p.push(`%${q}%`, `%${q}%`); }
    if (stada === 'vandi') where.push("status IN ('failed', 'bounced', 'complained', 'suppressed', 'not_sent')");
    else if (stada) { where.push('status = ?'); p.push(stada); }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const rows = await all<MailRow>(db, `SELECT * FROM mail_log ${w} ORDER BY id DESC LIMIT ?`, ...p, limit + 1);
    const more = rows.length > limit;
    const kpi = await one<{ n: number; delivered: number; opened: number; problems: number }>(db,
      `SELECT count(*) AS n, sum(status IN ('delivered')) AS delivered, sum(opened_at IS NOT NULL) AS opened,
         sum(status IN ('failed', 'bounced', 'complained', 'suppressed', 'not_sent')) AS problems
       FROM mail_log WHERE created_at >= datetime('now', '-30 days')`);
    const qs = (extra: Record<string, string>) => '?' + new URLSearchParams(Object.entries({ q, stada, ...extra }).filter(([, v]) => v));
    return page(c, 'Póstsaga', 'samskipti', (
      <>
        <div class="title-row"><h1>Póstsaga</h1></div>
        <nav class="subtabs"><a href="/stjorn/samskipti">Útsendingar</a><a href="/stjorn/samskipti/tengilidir">Tengiliðir</a><a href="/stjorn/samskipti/postsaga" class="on">Póstsaga</a></nav>
        <p class="lead">Allur stakur póstur sem vefurinn sendir: innskráningartenglar, tilkynningar, svör við umsóknum og prufupóstar úr Samskiptum. Staðan uppfærist frá póstþjónustunni (Resend) þegar pósturinn er afhentur, opnaður eða skoppar. Aðeins viðtakandi og efnislína eru geymd og sagan er hreinsuð eftir eitt ár.</p>
        <div class="kpi-row">
          <div class="kpi"><span>Sendir póstar</span><strong>{fmtNum(kpi?.n ?? 0)}</strong><small>síðustu 30 daga</small></div>
          <div class="kpi"><span>Afhent</span><strong>{pct(kpi?.delivered ?? 0, kpi?.n ?? 0)}%</strong><small>{fmtNum(kpi?.delivered ?? 0)} af {fmtNum(kpi?.n ?? 0)}</small></div>
          <div class="kpi"><span>Opnað</span><strong>{fmtNum(kpi?.opened ?? 0)}</strong><small>ef mæling er virk</small></div>
          <div class="kpi"><span>Vandamál</span><strong>{fmtNum(kpi?.problems ?? 0)}</strong><small><a href="/stjorn/samskipti/postsaga?stada=vandi">Skoða</a></small></div>
        </div>
        <form method="get" class="toolbar filter-bar">
          <div class="fb-field"><label for="ps-q">Leit</label><input id="ps-q" name="q" type="search" value={q} placeholder="Netfang eða efnislína" /></div>
          <div class="fb-field"><label for="ps-s">Staða</label><select id="ps-s" name="stada" data-autosubmit>
            <option value="">Allar stöður</option><option value="vandi" selected={stada === 'vandi'}>Öll vandamál</option>
            {Object.entries(MAIL_STATUS).map(([k, [l]]) => <option value={k} selected={stada === k}>{l}</option>)}</select></div>
          <button class="btn small">Leita</button>
        </form>
        {!rows.length ? <p class="muted">{q || stada ? 'Enginn póstur fannst.' : 'Enginn póstur hefur verið skráður enn. Póstsagan byrjaði 9. desember 2026.'}</p> : (
          <table class="tbl mail-log">
            <thead><tr><th>Sent</th><th>Viðtakandi</th><th>Efnislína</th><th>Staða</th><th>Nánar</th></tr></thead>
            <tbody>{rows.slice(0, limit).map((r) => (
              <tr>
                <td class="nowrap">{dateTime(r.created_at)}</td>
                <td><a href={'/stjorn/samskipti/postsaga' + qs({ q: r.to_email, stada: '' })}>{r.to_email}</a></td>
                <td>{r.subject}{r.kind === 'prufa' && <span class="tag">Prufa</span>}</td>
                <td><span class={`tag ml-${r.status}`}>{(MAIL_STATUS[r.status] ?? [r.status])[0]}</span></td>
                <td class="small">{[
                  r.delivered_at ? `Afhent ${dateTime(r.delivered_at)}` : '',
                  r.opened_at ? `Opnað ${dateTime(r.opened_at)}` : '',
                  r.clicked_at ? `Smellt ${dateTime(r.clicked_at)}` : '',
                  r.error ? (MAIL_STATUS[r.status]?.[1] ?? '') + ' ' + r.error : '',
                  r.status === 'not_sent' ? 'Póstþjónusta var ekki tengd' : '',
                ].filter(Boolean).join(' · ')}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
        {more && <p><a class="btn ghost" href={'/stjorn/samskipti/postsaga' + qs({ fjoldi: String(limit + 100) })}>Hlaða meira</a></p>}
      </>
    ));
  });

  // ---------- Tengiliðir ----------
  app.get('/tengilidir', async (c) => {
    const user = c.get('user')!;
    const db = c.env.DB;
    const q = (c.req.query('q') || '').trim();
    const club = isStaff(user) ? Number(c.req.query('felag') || 0) : (user.club_id ?? -1);
    const kind = c.req.query('hlutverk') || '';
    const stada = c.req.query('stada') || '';
    // Fyrsta opnun: fólk í stjórnum og nefndum sótt í einstaklingaskrá og tengiliði
    if (isStaff(user) && !(await one(db, 'SELECT 1 FROM person_roles LIMIT 1'))) await syncPeople(db, user.name || user.email);
    const where = ['1 = 1'];
    const p: unknown[] = [];
    if (club) { where.push('t.club_id = ?'); p.push(club); }
    if (kind) { where.push('t.kind = ?'); p.push(kind); }
    if (q) { where.push('(t.name LIKE ? OR t.email LIKE ?)'); p.push(`%${q}%`, `%${q}%`); }
    if (stada === 'afskrad') where.push('t.unsubscribed_at IS NOT NULL');
    if (stada === 'ovirkt') where.push('t.unsubscribed_at IS NULL AND s.reason IS NOT NULL');
    if (stada === 'virkt') where.push("t.unsubscribed_at IS NULL AND s.reason IS NULL AND t.email <> ''");
    const rows = await all<{ id: number; name: string; email: string; phone: string; kind: string; club: string | null; unsubscribed_at: string | null; suppressed: string | null; person_id: number | null; unsub_from: string | null }>(db,
      `SELECT t.id, t.person_id, t.name, t.email, t.phone, t.kind, cl.name AS club, t.unsubscribed_at, s.reason AS suppressed,
         CASE WHEN t.unsubscribed_at IS NOT NULL THEN (SELECT k.subject FROM unsubscribes u JOIN campaigns k ON k.id = u.campaign_id WHERE u.email = t.email ORDER BY u.id DESC LIMIT 1) END AS unsub_from
       FROM contacts t LEFT JOIN clubs cl ON cl.id = t.club_id LEFT JOIN suppressions s ON s.email = t.email
       WHERE ${where.join(' AND ')} ORDER BY ${stada === 'afskrad' ? 't.unsubscribed_at DESC,' : ''} cl.name, t.name LIMIT 500`, ...p);
    const total = (await one<{ n: number }>(db, `SELECT count(*) AS n FROM contacts t LEFT JOIN suppressions s ON s.email = t.email WHERE ${where.join(' AND ')}`, ...p))?.n ?? 0;
    const clubs = isStaff(user) ? await all<{ id: number; name: string }>(db, 'SELECT id, name FROM clubs ORDER BY name') : [];
    const msg = c.req.query('m');
    return page(c, 'Tengiliðir', 'samskipti', (
      <>
        <div class="title-row"><h1>Tengiliðir</h1></div>
        <nav class="subtabs"><a href="/stjorn/samskipti">Útsendingar</a><a href="/stjorn/samskipti/tengilidir" class="on">Tengiliðir</a>{isStaff(user) && <a href="/stjorn/samskipti/postsaga">Póstsaga</a>}</nav>
        {msg && <div class="flash ok" role="status">{msg}</div>}
        <p class="lead">Fólk sem hægt er að senda fjölpóst á. Svæði og íþróttagreinar ráðast af félaginu sem tengiliðurinn tilheyrir.</p>
        <form method="get" class="toolbar filter-bar">
          <div class="fb-field"><label for="t-q">Leit</label><input id="t-q" name="q" type="search" value={q} placeholder="Nafn eða netfang" /></div>
          {isStaff(user) && <div class="fb-field"><label for="t-f">Félag</label><select id="t-f" name="felag" data-autosubmit><option value="">Öll félög</option>{clubs.map((cl) => <option value={String(cl.id)} selected={club === cl.id}>{cl.name}</option>)}</select></div>}
          <div class="fb-field"><label for="t-h">Hlutverk</label><select id="t-h" name="hlutverk" data-autosubmit><option value="">Öll hlutverk</option>{Object.entries(KINDS).map(([k, l]) => <option value={k} selected={kind === k}>{l}</option>)}</select></div>
          <div class="fb-field"><label for="t-s">Staða</label><select id="t-s" name="stada" data-autosubmit><option value="">Allar stöður</option>{[['virkt', 'Virkt'], ['afskrad', 'Afskráð'], ['ovirkt', 'Óvirkt netfang']].map(([k, l]) => <option value={k} selected={stada === k}>{l}</option>)}</select></div>
          <button class="btn small">Leita</button>
        </form>
        <p class="muted">{fmtNum(total)} tengiliðir{total > rows.length && ` · fyrstu ${rows.length} sýndir`}</p>
        <table class="tbl">
          <thead><tr><th>Nafn</th><th>Netfang</th><th>Sími</th><th>Félag</th><th>Hlutverk</th><th>Staða</th><th></th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr>
              <td>{r.person_id && isStaff(user) ? <a href={`/stjorn/einstaklingar/${r.person_id}`}>{r.name}</a> : r.name}</td><td>{r.email}</td><td>{r.phone}</td><td>{r.club ?? 'HSK'}</td><td>{KINDS[r.kind] ?? r.kind}</td>
              <td>{r.unsubscribed_at ? <>Afskráð {dateLong(r.unsubscribed_at)}{r.unsub_from && <div class="muted small">af „{r.unsub_from}“</div>}</> : r.suppressed ? 'Óvirkt netfang' : !r.email ? 'Ekkert netfang' : 'Virkt'}</td>
              <td><form method="post" action={`/stjorn/samskipti/tengilidir/${r.id}/eyda`} class="inline" data-confirm={`Eyða ${r.name || r.email}?`}><button class="btn small ghost danger">Eyða</button></form></td>
            </tr>
          ))}</tbody>
        </table>
        <section class="panel">
          <h2>Bæta við tengilið</h2>
          <form method="post" action="/stjorn/samskipti/tengilidir" class="form-grid">
            <div class="field"><label for="c-name">Nafn</label><input id="c-name" name="name" /></div>
            <div class="field"><label for="c-email">Netfang</label><input id="c-email" name="email" type="email" /></div>
            <div class="field"><label for="c-phone">Sími</label><input id="c-phone" name="phone" /></div>
            {isStaff(user) && <div class="field"><label for="c-club">Félag</label><select id="c-club" name="club_id"><option value="">— HSK, ekkert félag —</option>{clubs.map((cl) => <option value={String(cl.id)}>{cl.name}</option>)}</select></div>}
            <div class="field"><label for="c-kind">Hlutverk</label><select id="c-kind" name="kind">{Object.entries(KINDS).map(([k, l]) => <option value={k} selected={k === 'felagi'}>{l}</option>)}</select></div>
            <div class="form-actions wide"><button class="btn">Bæta við</button></div>
          </form>
        </section>
        <section class="panel">
          <h2>Flytja inn úr Excel</h2>
          <p class="muted">Afritaðu dálkana <strong>Nafn, Netfang, Sími, Hlutverk{isStaff(user) && ', Félag'}</strong> úr Excel og límdu hér, ein lína á hvern tengilið. Hlutverk getur verið formaður, stjórn, þjálfari, forráðamaður eða félagi. Netföng sem eru þegar skráð í sama félag eru uppfærð.</p>
          <form method="post" action="/stjorn/samskipti/tengilidir/innflutningur">
            <div class="field"><label for="c-rows">Línur úr Excel</label>
              <textarea id="c-rows" name="rows" rows={6} placeholder={'Jón Jónsson\tjon@daemi.is\t8881234\tformaður' + (isStaff(user) ? '\tUmf. Selfoss' : '')}></textarea>
              <small class="help">Einn tengiliður í hverri línu. Dálkarnir mega vera aðskildir með dálkabili (beint úr Excel) eða semíkommu.</small></div>
            <div class="form-actions"><button class="btn">Flytja inn</button></div>
          </form>
        </section>
        {isStaff(user) && (
          <section class="panel">
            <h2>Tengiliðir úr stjórnum og nefndum</h2>
            <p class="muted">Fólk í stjórn HSK, nefndum og ráðum og í stjórnum aðildarfélaga kemur sjálfkrafa hingað úr <a href="/stjorn/einstaklingar">Einstaklingaskrá</a>, ásamt netfangi hvers félags. Listinn uppfærist þegar nefnd eða félag er vistað. Handskráðir tengiliðir haldast óbreyttir.</p>
            <form method="post" action="/stjorn/samskipti/tengilidir/felog"><button class="btn ghost">Uppfæra úr stjórnum og nefndum</button></form>
          </section>
        )}
      </>
    ));
  });

  const KIND_WORDS: [RegExp, string][] = [[/forma/i, 'formadur'], [/stj[oó]rn/i, 'stjorn'], [/þjálf|thjalf/i, 'thjalfari'], [/forr[aá]ð/i, 'forradamadur'], [/f[eé]lag/i, 'felagi']];
  const kindOf = (s: string) => KINDS[s] ? s : KIND_WORDS.find(([re]) => re.test(s))?.[1] ?? 'felagi';

  async function upsertContact(db: D1Database, x: { name: string; email: string; phone: string; club_id: number | null; kind: string; source: string }) {
    const email = x.email.trim().toLowerCase();
    if (email) {
      const ex = await one<{ id: number }>(db, 'SELECT id FROM contacts WHERE email = ? AND IFNULL(club_id, 0) = ?', email, x.club_id ?? 0);
      if (ex) {
        await run(db, "UPDATE contacts SET name = CASE WHEN ? <> '' THEN ? ELSE name END, phone = CASE WHEN ? <> '' THEN ? ELSE phone END, kind = ?, updated_at = datetime('now') WHERE id = ?",
          x.name, x.name, x.phone, x.phone, x.kind, ex.id);
        return 'uppfaert';
      }
    }
    await run(db, 'INSERT INTO contacts (name, email, phone, club_id, kind, source) VALUES (?, ?, ?, ?, ?, ?)', x.name.trim(), email, x.phone.trim(), x.club_id, x.kind, x.source);
    return 'nytt';
  }

  app.post('/tengilidir', async (c) => {
    const user = c.get('user')!;
    const f = await c.req.formData();
    const clubId = isStaff(user) ? (Number(f.get('club_id')) || null) : user.club_id;
    await upsertContact(c.env.DB, { name: String(f.get('name') || ''), email: String(f.get('email') || ''), phone: String(f.get('phone') || ''), club_id: clubId, kind: kindOf(String(f.get('kind') || '')), source: 'handvirkt' });
    return c.redirect('/stjorn/samskipti/tengilidir?m=' + encodeURIComponent('Tengilið bætt við.'));
  });

  app.post('/tengilidir/innflutningur', async (c) => {
    const user = c.get('user')!;
    const db = c.env.DB;
    const text = String((await c.req.formData()).get('rows') || '');
    const clubs = await all<{ id: number; name: string }>(db, 'SELECT id, name FROM clubs');
    const norm = (s: string) => s.toLowerCase().replace(/ungmennafélagið|ungmennafélag|umf\.?|íþróttafélagið|golfklúbburinn|hestamannafélagið/g, '').replace(/[^a-záðéíóúýþæö0-9]/g, '');
    let added = 0, updated = 0;
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const cols = line.split(/\t|;/).map((s) => s.trim());
      const email = cols.find((x) => /@/.test(x)) ?? '';
      const name = cols[0] && !/@/.test(cols[0]) ? cols[0] : '';
      const phone = cols.find((x) => /^\+?[\d\s-]{7,}$/.test(x)) ?? '';
      const rest = cols.filter((x) => x && x !== email && x !== name && x !== phone);
      const kindCol = rest.find((x) => KIND_WORDS.some(([re]) => re.test(x)) && !clubs.some((cl) => norm(cl.name) === norm(x))) ?? '';
      let clubId: number | null = user.club_id;
      if (isStaff(user)) {
        const clubCol = rest.find((x) => x !== kindCol) ?? '';
        clubId = clubCol ? clubs.find((cl) => norm(cl.name) === norm(clubCol) || cl.name.toLowerCase() === clubCol.toLowerCase())?.id ?? null : null;
      }
      if (!email && !name) continue;
      const r = await upsertContact(db, { name, email, phone, club_id: clubId, kind: kindOf(kindCol), source: 'innflutningur' });
      if (r === 'nytt') added++; else updated++;
    }
    return c.redirect('/stjorn/samskipti/tengilidir?m=' + encodeURIComponent(`${added} tengiliðum bætt við, ${updated} uppfærðir.`));
  });

  app.post('/tengilidir/felog', async (c) => {
    const user = c.get('user')!;
    if (!isStaff(user)) return c.text('Þú hefur ekki aðgang að þessu.', 403);
    const r = await syncPeople(c.env.DB, user.name || user.email);
    return c.redirect('/stjorn/samskipti/tengilidir?m=' + encodeURIComponent(`${r.contacts} tengiliðir úr stjórnum og nefndum (${r.people} einstaklingar).`));
  });

  app.post('/tengilidir/:id{[0-9]+}/eyda', async (c) => {
    const user = c.get('user')!;
    const id = Number(c.req.param('id'));
    if (isStaff(user)) await run(c.env.DB, 'DELETE FROM contacts WHERE id = ?', id);
    else await run(c.env.DB, 'DELETE FROM contacts WHERE id = ? AND club_id = ?', id, user.club_id ?? -1);
    return c.redirect('/stjorn/samskipti/tengilidir?m=' + encodeURIComponent('Tengilið eytt.'));
  });

  // ---------- Ritill ----------

  /** Les reiti ritilsins og vistar. Félagsaðgangur sendir alltaf frá eigin félagi. */
  async function save(c: Context<AppEnv>, camp: Campaign, f: FormData) {
    const user = c.get('user')!;
    const nums = (k: string) => f.getAll(k).map(Number).filter(Boolean);
    const strs = (k: string) => f.getAll(k).map(String).filter(Boolean);
    const audience: Audience = {
      all: f.get('aud_all') === '1' || undefined,
      clubs: nums('aud_clubs'), committees: nums('aud_committees'), kinds: strs('aud_kinds'), areas: strs('aud_areas'), sports: strs('aud_sports'),
      notOpened: Number(f.get('aud_notopened')) || undefined, newDays: Number(f.get('aud_newdays')) || undefined,
      ageMin: Math.floor(Math.min(120, Number(f.get('aud_age_min')))) || undefined, ageMax: Math.floor(Math.min(120, Number(f.get('aud_age_max')))) || undefined,
    };
    if (audience.ageMin && audience.ageMax && audience.ageMin > audience.ageMax) [audience.ageMin, audience.ageMax] = [audience.ageMax, audience.ageMin];
    const sender = isStaff(user) ? (Number(f.get('sender_club_id')) || null) : user.club_id;
    const counts = await audienceCounts(c.env.DB, audience, sender);
    // Kubbaritill: efni og hönnun sem JSON; forskoðunartextinn kemur úr skrefi 1
    const content = f.has('content_json') ? parseContent(String(f.get('content_json')), sanitizeHtml) : null;
    if (content && f.has('preheader')) content.preheader = String(f.get('preheader')).trim().slice(0, 200);
    await run(c.env.DB,
      `UPDATE campaigns SET internal_name = ?, notes = ?, description = ?, sender_club_id = ?, subject = ?, header_image = ?, body_html = ?,
         reply_to = ?, track_clicks = ?, audience = ?, recipient_count = ?, sendable_count = ?, content_json = COALESCE(?, content_json), updated_at = datetime('now') WHERE id = ?`,
      String(f.get('internal_name') ?? camp.internal_name), String(f.get('notes') ?? camp.notes), String(f.get('description') ?? camp.description),
      sender, String(f.get('subject') ?? camp.subject).trim(), String(f.get('header_image') ?? camp.header_image),
      sanitizeHtml(String(f.get('body_html') ?? camp.body_html)), String(f.get('reply_to') ?? '').trim(),
      1, JSON.stringify(audience), counts.total, counts.sendable, content ? JSON.stringify(content) : null, camp.id);
    return { audience, counts, sender };
  }

  const editable = (k: Campaign) => !k.deleted_at && ['drog', 'bidur_samthykktar', 'timasett'].includes(k.status);

  app.get('/:id{[0-9]+}', async (c) => {
    const user = c.get('user')!;
    const db = c.env.DB;
    const k = await load(c);
    if (!k) return c.notFound();
    if (['sent', 'i_sendingu'].includes(k.status)) return c.redirect(`/stjorn/samskipti/${k.id}/nidurstodur`);
    const a = parseAudience(k.audience);
    const clubs = await all<{ id: number; name: string }>(db, isStaff(user) ? 'SELECT id, name FROM clubs ORDER BY name' : 'SELECT id, name FROM clubs WHERE id = ?', ...(isStaff(user) ? [] : [user.club_id ?? 0]));
    const committees = isStaff(user) ? await all<{ id: number; name: string; n: number }>(db,
      'SELECT cm.id, cm.name, (SELECT count(DISTINCT r.person_id) FROM person_roles r WHERE r.committee_id = cm.id AND r.current = 1) AS n FROM committees cm ORDER BY cm.sort, cm.name') : [];
    const sources = await all<{ id: number; label: string }>(db,
      `SELECT id, CASE WHEN is_template = 1 THEN internal_name ELSE COALESCE(NULLIF(subject, ''), internal_name, 'Án efnislínu') || ' (' || substr(COALESCE(sent_at, updated_at), 1, 10) || ')' END AS label
       FROM campaigns WHERE id <> ? AND deleted_at IS NULL AND (is_template = 1 OR status = 'sent') ${isStaff(user) ? '' : 'AND (is_template = 1 OR sender_club_id = ' + Number(user.club_id ?? 0) + ')'}
       ORDER BY is_template DESC, COALESCE(sent_at, updated_at) DESC LIMIT 30`, k.id);
    const prior = await all<{ id: number; subject: string; sent_at: string }>(db,
      `SELECT id, subject, sent_at FROM campaigns WHERE status = 'sent' AND deleted_at IS NULL ${isStaff(user) ? '' : 'AND sender_club_id = ' + Number(user.club_id ?? 0)} ORDER BY sent_at DESC LIMIT 20`);
    const owner = k.owner_id && k.owner_id !== user.id ? await one<{ name: string; email: string }>(db, 'SELECT name, email FROM users WHERE id = ?', k.owner_id) : null;
    const unit = await senderName(db, k.sender_club_id);
    const counts = await audienceCounts(db, a, k.sender_club_id);
    const needsApproval = !isStaff(user) && counts.sendable > APPROVAL_LIMIT;
    const ready = { sender: true, audience: counts.sendable > 0, subject: !!k.subject.trim(), test: !!k.test_sent_at };
    const msg = c.req.query('m');
    const err = c.req.query('villa');
    const disabled = !editable(k);
    const check = (on: boolean) => on ? <span class="step-ok">Tilbúið</span> : null;
    const content = campaignContent(k, unit);
    const foot = await footerInfo(c.env, k.sender_club_id, unit, '#');
    const social = foot.social;
    const steps: [string, string, boolean][] = [
      ['honnun', 'Hönnun', content.blocks.length > 0],
      ['upplysingar', 'Upplýsingar', ready.subject],
      ['vidtakendur', 'Viðtakendur', ready.audience],
      ['senda', 'Yfirfara og senda', false],
    ];
    const canSend = ready.audience && ready.subject;
    const row = (ok: boolean, title: string, value: Child, step: string) => (
      <li class={ok ? 'ok' : 'todo'}><span class="dot" aria-hidden="true">{ok ? <Icon name="check" /> : <Icon name="alert" />}</span><div><strong>{title}</strong><div class="muted small">{value}</div></div>
        {!disabled && <a href={`#${step}`} data-goto={step} class="small">Breyta</a>}</li>
    );
    return page(c, k.internal_name || k.subject || 'Ný útsending', 'samskipti', (
      <form method="post" action={`/stjorn/samskipti/${k.id}/vista`} class="camp-editor" data-autosave data-campaign={String(k.id)}
        data-start-step={disabled ? 'senda' : 'honnun'}>
        <p class="crumbs"><a href="/stjorn/samskipti">Samskipti</a> / {k.internal_name || k.subject || 'Ný útsending'}</p>
        {msg && <div class="flash ok" role="status">{msg}</div>}
        {err && <div class="flash err" role="alert">{err}</div>}
        {k.status === 'timasett' && <div class="flash ok" role="status">Tímasett: sendist {dateTime(k.scheduled_at)}. <button class="linklike" formaction={`/stjorn/samskipti/${k.id}/haetta`}>Hætta við tímasetningu</button></div>}
        {k.status === 'bidur_samthykktar' && (
          <div class="flash err" role="status">Bíður samþykktar starfsfólks HSK.
            {isStaff(user) && <> <button class="btn small" formaction={`/stjorn/samskipti/${k.id}/samthykkja`}>Samþykkja og senda</button></>}
          </div>
        )}
        {owner && isStaff(user) && (
          <div class="view-banner"><span><strong>{owner.name || owner.email}</strong> skrifaði þennan póst. Skrifstofan getur tekið við honum og klárað hann.</span>
            <button class="btn small" formaction={`/stjorn/samskipti/${k.id}/taka`}>Taka við póstinum</button></div>
        )}
        <div class="camp-head">
          <input class="camp-name" name="internal_name" value={k.internal_name} placeholder="Innra heiti (sést ekki viðtakendum)" aria-label="Innra heiti" disabled={disabled} />
          <span class="muted small" data-saved>{disabled ? STATUS[k.status] : `Vistað ${dateTime(k.updated_at)}`}</span>
          <details class="menu">
            <summary class="btn small ghost">Aðgerðir</summary>
            <div class="menu-items">
              <button class="linklike" formaction={`/stjorn/samskipti/${k.id}/afrita`}>Afrita</button>
              {isStaff(user) && <button class="linklike" formaction={`/stjorn/samskipti/${k.id}/snidmat`}>Vista sem sniðmát</button>}
              <button class="linklike danger" formaction={`/stjorn/samskipti/${k.id}/eyda`} data-confirm-click="Færa útsendinguna í rusl?">Eyða útsendingu</button>
            </div>
          </details>
        </div>

        <nav class="camp-stepper" aria-label="Skref útsendingar">
          {steps.map(([key, label, ok], i) => (
            <button type="button" data-step-btn={key} data-label={label} class={ok ? 'done' : ''}><span class="n">{ok ? <Icon name="check" /> : i + 1}</span>{label}</button>
          ))}
        </nav>

        <section class="camp-pane" data-step="upplysingar" hidden>
          <div class="camp-card">
            <h2>Upplýsingar</h2>
            <div class="field"><label for="f_subject">Efnislína</label>
              <input id="f_subject" name="subject" value={k.subject} placeholder="T.d. Fréttabréf HSK í desember" disabled={disabled} maxlength={150} />
              <small class="help">Það fyrsta sem viðtakandi sér í pósthólfinu. Stutt og lýsandi virkar best.</small></div>
            <div class="field"><label for="f_preheader">Forskoðunartexti (valfrjálst)</label>
              <input id="f_preheader" name="preheader" value={content.preheader} placeholder="Birtist á eftir efnislínunni í mörgum póstforritum" disabled={disabled} maxlength={150} /></div>
            <div class="form-grid">
              <div class="field"><label for="f_sender">Sendandi</label>
                <select id="f_sender" name="sender_club_id" disabled={disabled || !isStaff(user)}>
                  {isStaff(user) && <option value="">HSK</option>}
                  {clubs.map((cl) => <option value={String(cl.id)} selected={k.sender_club_id === cl.id}>{cl.name}</option>)}
                </select>
                <small class="help">Birtist sem „{unit}“ í pósthólfinu.</small></div>
              <div class="field"><label for="f_reply">Svarnetfang (valfrjálst)</label>
                <input id="f_reply" name="reply_to" type="email" value={k.reply_to} placeholder="Sjálfgefið: ekki hægt að svara" disabled={disabled} /></div>
            </div>
            <details class="notes"><summary>Minnispunktar</summary>
              <textarea name="notes" rows={3} placeholder="Innri athugasemdir, sjást ekki viðtakendum" disabled={disabled}>{k.notes}</textarea>
              <label class="small">Lýsing á yfirlitssíðu<input name="description" value={k.description} placeholder="T.d. Þeir sem áttu eftir að fá póstinn" disabled={disabled} /></label>
            </details>
          </div>
        </section>

        <section class="camp-pane" data-step="vidtakendur" hidden>
          <div class="camp-card aud">
            <h2>Viðtakendur</h2>
            <p class="aud-count big" data-aud-count role="status">{audienceEmpty(a) ? 'Enginn hópur valinn' : `${fmtNum(counts.total)} í hópi · ${fmtNum(counts.sendable)} hægt að senda á`}</p>
            <h4>Félagar í einingum</h4>
            {isStaff(user) && <label class="check"><input type="checkbox" name="aud_all" value="1" checked={!!a.all} disabled={disabled} /> Allt HSK (allir tengiliðir)</label>}
            <input type="search" class="aud-search" placeholder="Leita að félagi" aria-label="Leita að félagi" />
            <div class="aud-tools"><button type="button" class="linklike" data-aud-all>Allir</button> · <button type="button" class="linklike" data-aud-none>Fjarlægja</button></div>
            <div class="aud-list">
              {clubs.map((cl) => <label class="check" data-name={cl.name.toLowerCase()}><input type="checkbox" name="aud_clubs" value={String(cl.id)} checked={a.clubs?.includes(cl.id)} disabled={disabled} /> {cl.name}</label>)}
            </div>
            {isStaff(user) && committees.length > 0 && (
              <details class="aud-more" open={!!a.committees?.length}><summary>Stjórn, nefndir og ráð HSK</summary>
                <div class="aud-tools"><button type="button" class="linklike" data-aud-set="1">Allir</button> · <button type="button" class="linklike" data-aud-set="0">Fjarlægja</button></div>
                <div class="aud-list">
                  {committees.map((cm) => <label class="check"><input type="checkbox" name="aud_committees" value={String(cm.id)} checked={a.committees?.includes(cm.id)} disabled={disabled} /> {cm.name} <span class="muted small">({cm.n})</span></label>)}
                </div>
              </details>
            )}
            <h4>Stjórnarfólk og hlutverk</h4>
            <div class="aud-inline">{Object.entries(KINDS).map(([v, l]) => <label class="check"><input type="checkbox" name="aud_kinds" value={v} checked={a.kinds?.includes(v)} disabled={disabled} /> {l}</label>)}</div>
            <h4>Aldur</h4>
            <div class="form-grid aud-age">
              <div class="field"><label for="f_age_min">Frá (ára)</label>
                <input id="f_age_min" type="number" name="aud_age_min" min="0" max="120" inputmode="numeric" placeholder="T.d. 18" value={a.ageMin ? String(a.ageMin) : ''} disabled={disabled} /></div>
              <div class="field"><label for="f_age_max">Til (ára)</label>
                <input id="f_age_max" type="number" name="aud_age_max" min="0" max="120" inputmode="numeric" placeholder="T.d. 25" value={a.ageMax ? String(a.ageMax) : ''} disabled={disabled} /></div>
            </div>
            <small class="help">Aldursbilið þrengir hópinn hér fyrir ofan. Aðeins tengiliðir sem eru tengdir einstaklingaskrá með fæðingardag (kennitölu) passa.</small>
            <details class="aud-more"><summary>Eftir svæði</summary>
              <div class="aud-inline">{AREAS.map((v) => <label class="check"><input type="checkbox" name="aud_areas" value={v} checked={a.areas?.includes(v)} disabled={disabled} /> {v}</label>)}</div>
            </details>
            <details class="aud-more"><summary>Opna síu: íþróttagrein, nýir, opnuðu ekki</summary>
              <div class="aud-inline">{SPORTS.map((v) => <label class="check"><input type="checkbox" name="aud_sports" value={v} checked={a.sports?.includes(v)} disabled={disabled} /> {v}</label>)}</div>
              <label class="small">Nýir tengiliðir
                <select name="aud_newdays" disabled={disabled}><option value="">Allir tengiliðir</option>{[7, 30, 90, 365].map((d) => <option value={String(d)} selected={a.newDays === d}>Skráðir síðustu {d} daga</option>)}</select>
              </label>
              <label class="small">Opnuðu ekki fyrri póst
                <select name="aud_notopened" disabled={disabled}><option value="">— Ekkert —</option>{prior.map((p) => <option value={String(p.id)} selected={a.notOpened === p.id}>{p.subject} ({dateLong(p.sent_at)})</option>)}</select>
              </label>
            </details>
            <p class="small"><a href={`/stjorn/samskipti/${k.id}/vidtakendur.csv`} data-aud-csv>Sækja lista (CSV)</a></p>
          </div>
        </section>

        <section class="camp-pane" data-step="honnun">
          <input type="hidden" name="content_json" value={JSON.stringify(content)} data-eb-input />
          <div class="eb" data-eb data-unit={unit} data-social={JSON.stringify(social)} data-footer={JSON.stringify(foot)}
            data-news-url="/stjorn/samskipti/frettir.json" data-events-url="/stjorn/samskipti/vidburdir.json" data-results-url="/stjorn/samskipti/urslit.json" data-disabled={disabled ? '1' : '0'}>
            <p class="muted">Hleð ritli…</p>
          </div>
          {sources.length > 0 && !disabled && (
            <div class="eb-sources camp-start" hidden>
              <label for="source">Eða byrja á eldri pósti eða vistuðu sniðmáti</label>
              <select id="source" name="source"><option value="">Veldu …</option>{sources.map((s) => <option value={String(s.id)}>{s.label}</option>)}</select>
              <button class="btn small ghost" formaction={`/stjorn/samskipti/${k.id}/byrja`} data-confirm-click="Skipta út efni og efnislínu fyrir efni úr völdum pósti?">Nota</button>
            </div>
          )}
        </section>

        <section class="camp-pane" data-step="senda" hidden>
          <div class="camp-review">
            <div class="camp-card">
              <h2>Yfirfara og senda</h2>
              <ul class="checklist">
                {row(content.blocks.length > 0, 'Hönnun', content.blocks.length ? `${content.blocks.length} kubbar` : 'Ekkert efni', 'honnun')}
                {row(ready.subject, 'Efnislína', k.subject || 'Vantar efnislínu', 'upplysingar')}
                {row(true, 'Sendandi', unit, 'upplysingar')}
                {row(ready.audience, 'Viðtakendur', audienceEmpty(a) ? 'Enginn hópur valinn' : `${fmtNum(counts.sendable)} fá póstinn (${fmtNum(counts.total)} í hópi)`, 'vidtakendur')}
                <li class={k.test_sent_at ? "ok" : "opt"}><span class="dot" aria-hidden="true"><Icon name={k.test_sent_at ? 'check' : 'mail'} /></span><div><strong>Prufupóstur <span class="muted small">(valfrjálst)</span></strong><div class="muted small">{k.test_sent_at ? `Sendur ${dateTime(k.test_sent_at)}` : 'Ekki sendur. Sýnishornið til hliðar sýnir póstinn eins og hann birtist.'}</div></div></li>
              </ul>
              <h3>Prufupóstur (valfrjálst)</h3>
              <p class="small">Sýnishornið til hliðar sýnir póstinn. Prufupóstur er gagnlegur til að skoða hann í eigin pósthólfi og prófa tenglana.</p>
              <textarea name="test_emails" rows={2} placeholder="Allt að 5 netföng" aria-label="Netföng fyrir prufupóst">{user.email}</textarea>
              <button class="btn small ghost" formaction={`/stjorn/samskipti/${k.id}/prufa`} disabled={disabled}>Senda prufupóst</button>
              <h3>Hvenær á pósturinn að fara?</h3>
              <div class="when-choice" role="radiogroup" aria-label="Hvenær á að senda">
                <label class="when-opt"><input type="radio" name="when" value="now" checked disabled={disabled} />
                  <span><strong>Senda núna</strong><small>Pósturinn fer strax á alla viðtakendur.</small></span></label>
                <label class="when-opt"><input type="radio" name="when" value="later" disabled={disabled} />
                  <span><strong>Tímasetja</strong><small>Veldu dag og tíma. Hægt er að hætta við fram að sendingu.</small></span></label>
              </div>
              <div class="when-at" data-when-at hidden>
                <label for="f_when_at">Sendingartími</label>
                <input id="f_when_at" type="datetime-local" name="scheduled_at" disabled={disabled} />
              </div>
              <div class="form-actions">
                <button class="btn" formaction={`/stjorn/samskipti/${k.id}/senda`} disabled={disabled || !canSend} data-send
                  data-now-label={needsApproval ? 'Senda til samþykktar' : `Senda núna á ${fmtNum(counts.sendable)} viðtakendur`}
                  data-count={String(counts.sendable)}
                  data-later-label={needsApproval ? 'Senda til samþykktar' : `Tímasetja sendingu á ${fmtNum(counts.sendable)} viðtakendur`}
                  data-confirm-click={`Senda núna á ${counts.sendable} viðtakendur?`} data-confirm-ok="Senda">{needsApproval ? 'Senda til samþykktar' : `Senda núna á ${fmtNum(counts.sendable)} viðtakendur`}</button>
              </div>
              {!canSend && <p class="muted small">Ljúktu atriðunum hér fyrir ofan fyrst.</p>}
              {needsApproval && <p class="muted small">Útsendingar félaga á fleiri en {APPROVAL_LIMIT} fara í samþykkt hjá HSK.</p>}
            </div>
            <div class="camp-preview-wrap">
              <div class="eb-device" role="group" aria-label="Skjástærð">
                <button type="button" data-preview-device="tolva" class="on">Tölva</button>
                <button type="button" data-preview-device="simi">Sími</button>
              </div>
              <div class="inbox-line"><strong>{unit}</strong> <span>{k.subject || '(engin efnislína)'}</span> <span class="muted">{content.preheader}</span></div>
              <iframe class="camp-preview" title="Forskoðun" data-src={`/stjorn/samskipti/${k.id}/forskodun`}></iframe>
            </div>
          </div>
        </section>

        <div class="camp-foot-nav">
          <button type="button" class="btn ghost" data-step-prev hidden></button>
          <button type="button" class="btn" data-step-next></button>
        </div>
        <script type="module" src={asset('/js/email-builder.js')}></script>
      </form>
    ));
  });

  // Fréttir af vefnum fyrir fréttakubbinn
  app.get('/frettir.json', async (c) => {
    const site = c.env.SITE_URL.replace(/\/$/, '');
    const rows = await all<{ slug: string; title: string; excerpt: string; body: string; image: string; published_at: string }>(c.env.DB,
      "SELECT slug, title, excerpt, body, image, published_at FROM news WHERE status = 'published' AND published_at <= datetime('now') ORDER BY published_at DESC LIMIT 40");
    const plain = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    const cut = (s: string) => s.length > 180 ? s.slice(0, 177).replace(/\s+\S*$/, '') + '…' : s;
    return c.json(rows.map((r) => ({ title: r.title, excerpt: cut(plain(r.excerpt || r.body)), image: r.image, href: `${site}/frett/${r.slug}`, date: dateLong(r.published_at) })));
  });

  // Viðburðir og mót fyrir kubbinn „Viðburðir og mót“: fram undan fyrst, svo síðustu 60 daga
  app.get('/vidburdir.json', async (c) => {
    const site = c.env.SITE_URL.replace(/\/$/, '');
    const today = new Date().toISOString().slice(0, 10);
    const rows = await all<{ id: number; kind: string; title: string; starts_at: string; ends_at: string | null; location: string; description: string; image: string; sport: string }>(c.env.DB,
      `SELECT id, kind, title, starts_at, ends_at, location, description, image, sport FROM events
       WHERE status = 'published' AND substr(coalesce(ends_at, starts_at), 1, 10) >= date(?, '-60 days')
       ORDER BY substr(coalesce(ends_at, starts_at), 1, 10) < ? , CASE WHEN substr(coalesce(ends_at, starts_at), 1, 10) < ? THEN starts_at END DESC, starts_at LIMIT 60`, today, today, today);
    const plain = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    const cut = (s: string) => s.length > 160 ? s.slice(0, 157).replace(/\s+\S*$/, '') + '…' : s;
    const when = (r: { starts_at: string; ends_at: string | null }) => {
      const a = dateLong(r.starts_at), b = r.ends_at && r.ends_at.slice(0, 10) !== r.starts_at.slice(0, 10) ? dateLong(r.ends_at) : '';
      return b ? `${a} – ${b}` : a;
    };
    return c.json(rows.map((r) => ({
      title: r.title, image: r.image, href: `${site}/vidburdur/${r.id}`,
      date: [when(r), r.location].filter(Boolean).join(' · '),
      excerpt: cut(plain(r.description)) || [r.kind === 'mot' ? 'Mót' : 'Viðburður', r.sport].filter(Boolean).join(' · '),
    })));
  });

  // Nýjustu úrslit fyrir kubbinn „Úrslit“ (aðeins úrslit með efni, eins og á vefnum)
  app.get('/urslit.json', async (c) => {
    const site = c.env.SITE_URL.replace(/\/$/, '');
    const rows = await all<{ id: number; title: string; date: string; sport: string; image: string | null; event: string | null; location: string | null }>(c.env.DB,
      `SELECT r.id, r.title, r.date, r.sport, e.image, e.title AS event, e.location FROM results r LEFT JOIN events e ON e.id = r.event_id
       WHERE r.status = 'published' AND (coalesce(r.body, '') <> '' OR coalesce(r.attachment, '') <> '' OR EXISTS (SELECT 1 FROM result_entries re WHERE re.result_id = r.id))
       ORDER BY r.date DESC, r.id DESC LIMIT 40`);
    return c.json(rows.map((r) => ({
      title: r.title, image: r.image ?? '', href: `${site}/urslit/${r.id}`, date: [dateLong(r.date), r.location].filter(Boolean).join(' · '),
      excerpt: [r.sport, r.event && r.event !== r.title ? r.event : ''].filter(Boolean).join(' · '),
    })));
  });

  // Sjálfvirk vistun úr ritlinum
  app.post('/:id{[0-9]+}/vista', async (c) => {
    const k = await load(c);
    if (!k || !editable(k)) return c.json({ error: 'Ekki hægt að breyta' }, 400);
    const { counts, audience } = await save(c, k, await c.req.formData());
    const now = new Date();
    return c.json({ saved: `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}`, total: counts.total, sendable: counts.sendable, empty: audienceEmpty(audience) });
  });

  app.get('/:id{[0-9]+}/forskodun', async (c) => {
    const k = await load(c);
    if (!k) return c.notFound();
    return c.html(await emailHtml(c.env, k, await senderName(c.env.DB, k.sender_club_id), '#'));
  });

  app.get('/:id{[0-9]+}/vidtakendur.csv', async (c) => {
    const k = await load(c);
    if (!k) return c.notFound();
    const people = await resolveAudience(c.env.DB, parseAudience(k.audience), k.sender_club_id);
    const csv = ['Nafn;Netfang;Hægt að senda;Ástæða', ...people.map((p) => { const r = skipReason(p); return [p.name, p.email, r ? 'Nei' : 'Já', r ? REASONS[r] : ''].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(';'); })].join('\n');
    return c.body('﻿' + csv, 200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="vidtakendur-${k.id}.csv"` });
  });

  const back = (c: Context<AppEnv>, id: number, m: string, err = false, step = '') => c.redirect(`/stjorn/samskipti/${id}?${err ? 'villa' : 'm'}=${encodeURIComponent(m)}${step ? '#' + step : ''}`);

  app.post('/:id{[0-9]+}/prufa', async (c) => {
    const k = await load(c);
    if (!k) return c.notFound();
    const f = await c.req.formData();
    if (editable(k)) await save(c, k, f);
    const fresh = (await one<Campaign>(c.env.DB, 'SELECT * FROM campaigns WHERE id = ?', k.id))!;
    if (!fresh.subject) return back(c, k.id, 'Settu inn efnislínu áður en prufupóstur er sendur.', true, 'upplysingar');
    const emails = String(f.get('test_emails') || '').split(/[\s,;]+/).filter(Boolean);
    if (!emails.length) return back(c, k.id, 'Settu inn netfang fyrir prufupóstinn.', true, 'senda');
    const r = await sendTest(c.env, fresh, emails);
    if (!r.ok) return back(c, k.id, r.errors.join(' ') || 'Prufupóstur sendist ekki.', true, 'senda');
    await run(c.env.DB, "UPDATE campaigns SET test_sent_at = datetime('now') WHERE id = ?", k.id);
    return back(c, k.id, `Prufupóstur sendur á ${r.ok} netfang${r.ok === 1 ? '' : 'a'}.${r.errors.length ? ' Villur: ' + r.errors.join(', ') : ''}`, false, 'senda');
  });

  app.post('/:id{[0-9]+}/senda', async (c) => {
    const user = c.get('user')!;
    const k = await load(c);
    if (!k || !editable(k)) return c.notFound();
    const f = await c.req.formData();
    const { counts } = await save(c, k, f);
    const fresh = (await one<Campaign>(c.env.DB, 'SELECT * FROM campaigns WHERE id = ?', k.id))!;
    if (!counts.sendable) return back(c, k.id, 'Enginn viðtakandi sem hægt er að senda á.', true, 'senda');
    if (!fresh.subject) return back(c, k.id, 'Efnislínu vantar.', true, 'senda');
    const blocked = campaignBlocker(c.env);
    if (blocked) return back(c, k.id, blocked, true, 'senda');
    if (!isStaff(user) && counts.sendable > APPROVAL_LIMIT) {
      await run(c.env.DB, "UPDATE campaigns SET status = 'bidur_samthykktar', scheduled_at = ?, updated_at = datetime('now') WHERE id = ?",
        f.get('when') === 'later' && f.get('scheduled_at') ? String(f.get('scheduled_at')).replace('T', ' ') + ':00' : null, k.id);
      return back(c, k.id, 'Útsendingin bíður samþykktar starfsfólks HSK.', false, 'senda');
    }
    if (f.get('when') === 'later') {
      const at = String(f.get('scheduled_at') || '');
      if (!at) return back(c, k.id, 'Veldu tíma fyrir tímasetta sendingu.', true, 'senda');
      if (at.replace('T', ' ') + ':00' <= nowIso().replace('T', ' ').slice(0, 19)) return back(c, k.id, 'Sendingartíminn er liðinn. Veldu tíma fram í tímann.', true, 'senda');
      await run(c.env.DB, "UPDATE campaigns SET status = 'timasett', scheduled_at = ?, approved_by = ?, updated_at = datetime('now') WHERE id = ?", at.replace('T', ' ') + ':00', user.id, k.id);
      return back(c, k.id, `Útsending tímasett ${dateTime(at.replace('T', ' '))}.`, false, 'senda');
    }
    await queueCampaign(c.env, k.id);
    c.executionCtx.waitUntil(processQueue(c.env));
    return c.redirect(`/stjorn/samskipti/${k.id}/nidurstodur`);
  });

  app.post('/:id{[0-9]+}/samthykkja', async (c) => {
    const user = c.get('user')!;
    if (!isStaff(user)) return c.text('Þú hefur ekki aðgang að þessu.', 403);
    const k = await load(c);
    if (!k || k.status !== 'bidur_samthykktar') return c.notFound();
    const blocked = campaignBlocker(c.env);
    if (blocked) return back(c, k.id, blocked, true);
    await run(c.env.DB, 'UPDATE campaigns SET approved_by = ? WHERE id = ?', user.id, k.id);
    if (k.scheduled_at && k.scheduled_at > nowIso().replace('T', ' ').slice(0, 19)) {
      await run(c.env.DB, "UPDATE campaigns SET status = 'timasett' WHERE id = ?", k.id);
      return back(c, k.id, 'Samþykkt og tímasett.');
    }
    await queueCampaign(c.env, k.id);
    c.executionCtx.waitUntil(processQueue(c.env));
    return c.redirect(`/stjorn/samskipti/${k.id}/nidurstodur`);
  });

  app.post('/:id{[0-9]+}/haetta', async (c) => {
    const k = await load(c);
    if (!k || k.status !== 'timasett') return c.notFound();
    await run(c.env.DB, "UPDATE campaigns SET status = 'drog', scheduled_at = NULL WHERE id = ?", k.id);
    return back(c, k.id, 'Hætt við tímasetningu. Útsendingin er aftur í drögum.');
  });

  async function copy(c: Context<AppEnv>, k: Campaign, opts: { template?: boolean; audience?: Audience; parent?: number; description?: string }) {
    const user = c.get('user')!;
    const r = await run(c.env.DB,
      `INSERT INTO campaigns (is_template, internal_name, sender_club_id, subject, header_image, body_html, content_json, reply_to, track_clicks, audience, parent_id, description, created_by, owner_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      opts.template ? 1 : 0, opts.template ? `Sniðmát: ${k.internal_name || k.subject}` : (k.internal_name ? `${k.internal_name} (afrit)` : ''),
      isStaff(user) ? k.sender_club_id : user.club_id, k.subject, k.header_image, k.body_html, k.content_json ?? null, k.reply_to, k.track_clicks,
      JSON.stringify(opts.audience ?? (opts.template ? {} : parseAudience(k.audience))), opts.parent ?? null, opts.description ?? '', user.id, user.id);
    return Number(r.meta.last_row_id);
  }

  app.post('/:id{[0-9]+}/afrita', async (c) => {
    const k = await load(c);
    if (!k) return c.notFound();
    if (editable(k)) await save(c, k, await c.req.formData());
    const fresh = (await one<Campaign>(c.env.DB, 'SELECT * FROM campaigns WHERE id = ?', k.id))!;
    return c.redirect(`/stjorn/samskipti/${await copy(c, fresh, {})}?m=${encodeURIComponent('Afrit búið til.')}`);
  });

  app.post('/:id{[0-9]+}/snidmat', async (c) => {
    const k = await load(c);
    if (!k || !isStaff(c.get('user')!)) return c.notFound();
    if (editable(k)) await save(c, k, await c.req.formData());
    const fresh = (await one<Campaign>(c.env.DB, 'SELECT * FROM campaigns WHERE id = ?', k.id))!;
    await copy(c, fresh, { template: true });
    return back(c, k.id, 'Vistað sem sniðmát. Það birtist í „Byrja á eldri pósti eða sniðmáti“.');
  });

  app.post('/:id{[0-9]+}/byrja', async (c) => {
    const k = await load(c);
    if (!k || !editable(k)) return c.notFound();
    const f = await c.req.formData();
    await save(c, k, f);
    const src = await one<Campaign>(c.env.DB, 'SELECT * FROM campaigns WHERE id = ?', Number(f.get('source')));
    if (!src) return back(c, k.id, 'Veldu póst eða sniðmát.', true);
    await run(c.env.DB, "UPDATE campaigns SET subject = ?, header_image = ?, body_html = ?, content_json = ?, updated_at = datetime('now') WHERE id = ?", src.subject, src.header_image, src.body_html, src.content_json ?? null, k.id);
    return c.redirect(`/stjorn/samskipti/${k.id}?m=${encodeURIComponent('Efni sótt. Fylltu inn í hornklofana, t.d. [Dagsetning].')}#honnun`);
  });

  app.post('/:id{[0-9]+}/eyda', async (c) => {
    const k = await load(c);
    if (!k || k.status === 'i_sendingu') return c.notFound();
    await run(c.env.DB, "UPDATE campaigns SET deleted_at = datetime('now'), status = CASE WHEN status = 'timasett' THEN 'drog' ELSE status END WHERE id = ?", k.id);
    return c.redirect('/stjorn/samskipti?tab=rusl');
  });

  app.post('/:id{[0-9]+}/taka', async (c) => {
    const user = c.get('user')!;
    const k = await load(c);
    if (!k || !isStaff(user)) return c.notFound();
    await run(c.env.DB, 'UPDATE campaigns SET owner_id = ? WHERE id = ?', user.id, k.id);
    return back(c, k.id, 'Þú ert nú eigandi útsendingarinnar.');
  });

  // ---------- Niðurstöður ----------
  app.get('/:id{[0-9]+}/nidurstodur', async (c) => {
    const db = c.env.DB;
    const k = await load(c);
    if (!k) return c.notFound();
    const s = await one<{ total: number; skipped: number; queued: number; sent: number; delivered: number; failed: number; opened: number }>(db,
      `SELECT count(*) AS total, sum(status = 'skipped') AS skipped, sum(status = 'queued') AS queued, sum(status = 'sent') AS sent,
              sum(status = 'delivered') AS delivered, sum(status = 'failed') AS failed, sum(opened_at IS NOT NULL) AS opened
       FROM campaign_recipients WHERE campaign_id = ?`, k.id);
    const total = s?.total ?? 0, sendable = total - (s?.skipped ?? 0), delivered = s?.delivered ?? 0;
    const reasons = await all<{ reason: string; n: number }>(db,
      "SELECT reason, count(*) AS n FROM campaign_recipients WHERE campaign_id = ? AND status IN ('skipped', 'failed') GROUP BY reason ORDER BY n DESC", k.id);
    const names = await all<{ reason: string; name: string; email: string }>(db,
      "SELECT reason, name, email FROM campaign_recipients WHERE campaign_id = ? AND status IN ('skipped', 'failed') ORDER BY name LIMIT 2000", k.id);
    const links = await all<{ url: string; n: number; people: number }>(db,
      'SELECT url, count(*) AS n, count(DISTINCT recipient_id) AS people FROM campaign_clicks WHERE campaign_id = ? GROUP BY url ORDER BY n DESC', k.id);
    const creator = k.created_by ? await one<{ name: string; email: string }>(db, 'SELECT name, email FROM users WHERE id = ?', k.created_by) : null;
    const unit = await senderName(db, k.sender_club_id);
    const notOpened = Math.max(0, delivered - (s?.opened ?? 0));
    const unsubs = await all<{ email: string; name: string | null; created_at: string }>(db,
      'SELECT u.email, (SELECT name FROM contacts WHERE email = u.email LIMIT 1) AS name, u.created_at FROM unsubscribes u WHERE u.campaign_id = ? ORDER BY u.created_at DESC', k.id);
    return page(c, `Niðurstöður: ${k.subject}`, 'samskipti', (
      <>
        <p class="crumbs"><a href="/stjorn/samskipti">Samskipti</a> / {k.internal_name || k.subject}</p>
        {c.req.query('m') && <div class="flash ok" role="status">{c.req.query('m')}</div>}
        <h1>{k.subject}</h1>
        <p class="lead">{k.status === 'i_sendingu' ? `Í sendingu: ${fmtNum(s?.queued ?? 0)} eftir í biðröð.` : `Sent á ${fmtNum(sendable)} viðtakendur ${dateTime(k.sent_at)}.`}</p>
        <div class="kpi-row">
          <div class="kpi"><span>Afhent</span><strong>{fmtNum(delivered)}</strong><small>{pct(delivered, sendable)}% af þeim sem hægt var að senda á</small></div>
          <div class="kpi"><span>Mistókst</span><strong>{fmtNum(s?.failed ?? 0)}</strong><small>{fmtNum(s?.skipped ?? 0)} að auki ekki sent</small></div>
          <div class="kpi"><span>Opnað</span><strong>{pct(s?.opened ?? 0, delivered)}%</strong><small>{fmtNum(s?.opened ?? 0)} af {fmtNum(delivered)} afhentum</small></div>
          <div class="kpi"><span>Smellir</span><strong>{fmtNum(links.reduce((x, l) => x + l.n, 0))}</strong><small>á {links.length} hlekki</small></div>
        </div>
        {links.length > 0 && (
          <section class="panel"><h2>Smellir á hlekki</h2>
            <table class="tbl"><thead><tr><th>Hlekkur</th><th>Smellir</th><th>Fólk</th></tr></thead>
              <tbody>{links.map((l) => <tr><td><a href={l.url} target="_blank" rel="noopener">{l.url}</a></td><td>{fmtNum(l.n)}</td><td>{fmtNum(l.people)}</td></tr>)}</tbody></table>
          </section>
        )}
        <section class="panel">
          <h2>Afskráðu sig</h2>
          {!unsubs.length ? <p class="muted">Enginn hefur afskráð sig af þessari útsendingu.</p> : (
            <table class="tbl" data-no-cards><thead><tr><th>Nafn</th><th>Netfang</th><th>Afskráð</th></tr></thead>
              <tbody>{unsubs.map((u) => <tr><td>{u.name || '(nafn vantar)'}</td><td>{u.email}</td><td>{dateTime(u.created_at)}</td></tr>)}</tbody></table>
          )}
        </section>
        <section class="panel">
          <h2>Hverjir fengu ekki skilaboðin?</h2>
          {!reasons.length ? <p class="muted">Allir sem hægt var að senda á fengu póstinn{k.status === 'i_sendingu' ? ' hingað til' : ''}.</p> : reasons.map((r) => (
            <details class="reason">
              <summary><strong>{REASONS[r.reason] ?? REASONS.villa}</strong> · {fmtNum(r.n)} · Sýna nöfn</summary>
              <ul>{names.filter((x) => x.reason === r.reason).map((x) => <li>{x.name || '(nafn vantar)'}{x.email && ` – ${x.email}`}</li>)}</ul>
            </details>
          ))}
        </section>
        {k.status === 'sent' && notOpened > 0 && (
          <section class="panel">
            <h2>Framhaldsútsending</h2>
            <p class="muted">Búa til ný drög með sama efni á þá {fmtNum(notOpened)} sem fengu póstinn en opnuðu hann ekki. Drögin eru ekki send héðan.</p>
            <form method="post" action={`/stjorn/samskipti/${k.id}/framhald`}><button class="btn ghost">Búa til framhaldsútsendingu</button></form>
          </section>
        )}
        <section class="panel">
          <h2>Innihald</h2>
          <p><strong>Sendandi:</strong> Fjölpóstur · frá {unit}<br /><strong>Efnislína:</strong> {k.subject}</p>
          <iframe class="camp-preview" title="Innihald" src={`/stjorn/samskipti/${k.id}/forskodun`}></iframe>
        </section>
        <section class="panel">
          <h2>Upplýsingar</h2>
          <dl class="facts">
            <dt>Viðtakendur</dt><dd>{fmtNum(total)}</dd>
            <dt>Hægt að senda á</dt><dd>{fmtNum(sendable)}</dd>
            <dt>Stofnað</dt><dd>{dateTime(k.created_at)}</dd>
            <dt>Stofnandi</dt><dd>{creator ? (creator.name || creator.email) : '—'}</dd>
            <dt>Sent</dt><dd>{k.sent_at ? dateTime(k.sent_at) : '—'}</dd>
            <dt>Eining</dt><dd>{unit}</dd>
          </dl>
        </section>
      </>
    ));
  });

  app.post('/:id{[0-9]+}/framhald', async (c) => {
    const k = await load(c);
    if (!k || k.status !== 'sent') return c.notFound();
    const id = await copy(c, k, { audience: { notOpened: k.id }, parent: k.id, description: 'Þeir sem opnuðu ekki fyrri póst' });
    return c.redirect(`/stjorn/samskipti/${id}?m=${encodeURIComponent('Framhaldsútsending búin til á þá sem opnuðu ekki. Farðu yfir efnið og sendu prufupóst.')}`);
  });

  return app;
}
