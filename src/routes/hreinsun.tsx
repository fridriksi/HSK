// Hreinsun prufugagna fyrir opnun: listar allt sem varð til eða breyttist eftir innflutning af gamla vefnum,
// stjórnandi hakar við það sem á að eyða og staðfestir. Engu er eytt nema því sem er á listanum.
import { type Context, type Hono } from 'hono';
import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import { type AppEnv, all, one, run, fmtNum } from '../lib';
import { contentTypes } from '../content-types';
import { deleteVariants } from '../media';
import { dropPrivateReports } from './skil';

type PageFn = (c: Context<AppEnv>, title: string, active: string, body: Child, opts?: { error?: string; status?: number }) => Promise<Response>;
type Item = { id: string; label: string; detail?: string; href?: string; checked: boolean; note?: string };
type Group = { key: string; title: string; help: string; items: Item[] };

/** Gögn af gamla vefnum voru flutt inn 27.–28. nóvember 2026; allt eftir það er prufa nema annað sé valið */
export const DEFAULT_FROM = '2026-11-29';
const CONFIRM = 'EYÐA';
const CONTENT = ['pages', 'news', 'events', 'results'];
const KIND: Record<string, string> = { pages: 'Síða', news: 'Frétt', events: 'Mót/viðburður', results: 'Úrslit' };

const validFrom = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : DEFAULT_FROM);
const dt = (s: string | null | undefined) => (s ? s.slice(0, 16).replace('T', ' ') : '');

async function collect(db: D1Database, from: string, selfId: number, mediaUses: (db: D1Database, key: string) => Promise<string[]>): Promise<Group[]> {
  const groups: Group[] = [];

  const reports = await all<{ id: number; club: string | null; year: number; source: string; accounts_file: string; updated_at: string }>(db,
    `SELECT r.id, c.name AS club, r.year, r.source, r.accounts_file, r.updated_at FROM club_reports r LEFT JOIN clubs c ON c.id = r.club_id
     WHERE r.updated_at >= ? ORDER BY r.updated_at DESC`, from);
  groups.push({ key: 'skyrslur', title: 'Skýrsluskil félaga', help: 'Skil sem voru skráð eða breytt á prufutímanum. Ársreikningur sem fylgir er eytt með ef hann er hvergi annars staðar notaður.',
    items: reports.map((r) => ({
      id: 'skyrslur:' + r.id, label: `${r.club ?? 'Óþekkt félag'} – ${r.year}`, detail: dt(r.updated_at) + (r.accounts_file ? ' · með ársreikningi' : ''),
      checked: !r.source, note: r.source ? 'Flutt inn af gamla vefnum og síðan breytt. Eyðing fjarlægir líka innfluttu tölurnar.' : undefined,
    })) });

  const assemblies = await all<{ id: number; title: string; date: string | null; updated_at: string; n: number }>(db,
    `SELECT a.id, a.title, a.date, a.updated_at, (SELECT count(*) FROM assembly_delegates d WHERE d.assembly_id = a.id) AS n
     FROM assemblies a WHERE a.updated_at >= ? ORDER BY a.updated_at DESC`, from);
  groups.push({ key: 'thing', title: 'Héraðsþing', help: 'Þing sem voru stofnuð eða breytt á prufutímanum. Ef þingi er eytt fara þinggögn, fulltrúar og mæting með.',
    items: assemblies.map((a) => ({ id: 'thing:' + a.id, label: a.title, detail: `${a.date ?? 'engin dagsetning'} · breytt ${dt(a.updated_at)} · ${a.n} fulltrúar`, href: `/stjorn/heradsthing/${a.id}`, checked: false,
      note: 'Hakaðu aðeins við ef þingið sjálft var prufa. Annars nægir að eyða fulltrúunum hér fyrir neðan.' })) });

  const delegates = await all<{ id: number; name: string; assembly: string; owner: string | null; alternate: number; created_at: string }>(db,
    `SELECT d.id, d.name, a.title AS assembly, coalesce(c.name, k.name) AS owner, d.alternate, d.created_at FROM assembly_delegates d
     JOIN assemblies a ON a.id = d.assembly_id LEFT JOIN clubs c ON c.id = d.club_id LEFT JOIN committees k ON k.id = d.committee_id
     WHERE d.created_at >= ? ORDER BY a.title, owner, d.sort`, from);
  groups.push({ key: 'fulltruar', title: 'Þingfulltrúar og mæting', help: 'Fulltrúar sem voru skráðir á prufutímanum.',
    items: delegates.map((d) => ({ id: 'fulltruar:' + d.id, label: d.name || '(nafnlaus)', detail: `${d.owner ?? ''}${d.alternate ? ' · varamaður' : ''} · ${d.assembly}`, checked: true })) });

  const apps = await all<{ id: number; title: string; files: string; created_at: string }>(db,
    'SELECT id, title, files, created_at FROM applications WHERE created_at >= ? ORDER BY created_at DESC', from);
  groups.push({ key: 'umsoknir', title: 'Umsóknir í Verkefnasjóð', help: 'Fylgiskjölum umsókna er eytt með.',
    items: apps.map((a) => {
      const n = (JSON.parse(a.files || '[]') as unknown[]).length;
      return { id: 'umsoknir:' + a.id, label: a.title, detail: dt(a.created_at) + (n ? ` · ${n} fylgiskjöl` : ''), href: `/stjorn/umsoknir/${a.id}`, checked: true };
    }) });

  const rounds = await all<{ id: number; title: string; created_at: string }>(db, 'SELECT id, title, created_at FROM grant_rounds WHERE created_at >= ? ORDER BY created_at DESC', from);
  groups.push({ key: 'uthlutanir', title: 'Úthlutanir Verkefnasjóðs', help: 'Úthlutanir sem voru stofnaðar á prufutímanum.',
    items: rounds.map((r) => ({ id: 'uthlutanir:' + r.id, label: r.title, detail: dt(r.created_at), checked: true })) });

  const entries = await all<{ page_id: number; title: string | null; n: number }>(db,
    `SELECT e.page_id, p.title, count(*) AS n FROM form_entries e LEFT JOIN pages p ON p.id = e.page_id WHERE e.created_at >= ? GROUP BY e.page_id ORDER BY p.title`, from);
  groups.push({ key: 'skraningar', title: 'Skráningar í skráningarform', help: 'Allar skráningar á prufutímanum, flokkaðar eftir síðu.',
    items: entries.map((e) => ({ id: 'skraningar:' + e.page_id, label: e.title ?? 'Síða sem búið er að eyða', detail: `${fmtNum(e.n)} ${e.n === 1 ? 'skráning' : 'skráningar'}`, href: e.title ? `/stjorn/sidur/${e.page_id}/skraningar` : undefined, checked: true })) });

  // Efni sem var stofnað á prufutímanum (síður, fréttir, mót, úrslit): ekki valið sjálfgefið, getur verið raunverulegt efni
  const created = await all<{ entity: string; entity_id: number }>(db,
    `SELECT DISTINCT entity, entity_id FROM revisions WHERE action = 'create' AND created_at >= ? AND entity IN (${CONTENT.map(() => '?').join(',')})`, from, ...CONTENT);
  const content: Item[] = [];
  for (const r of created) {
    const row = await one<{ title: string }>(db, `SELECT title FROM ${r.entity} WHERE id = ?`, r.entity_id);
    if (!row) continue;
    const t = contentTypes.find((x) => x.table === r.entity);
    content.push({ id: `efni:${r.entity}:${r.entity_id}`, label: row.title, detail: KIND[r.entity],
      href: r.entity === 'pages' ? `/stjorn/sidur/${r.entity_id}` : `/stjorn/${t?.key}/${r.entity_id}`, checked: false });
  }
  groups.push({ key: 'efni', title: 'Nýtt efni', help: 'Síður, fréttir, mót og úrslit sem voru búin til á nýja vefnum. Hakaðu aðeins við það sem var prufa.', items: content });

  const camps = await all<{ id: number; subject: string; internal_name: string; status: string; created_at: string }>(db,
    'SELECT id, subject, internal_name, status, created_at FROM campaigns WHERE created_at >= ? AND is_template = 0 ORDER BY created_at DESC', from);
  groups.push({ key: 'utsendingar', title: 'Útsendingar (Samskipti)', help: 'Fréttabréf og útsendingar. Sniðmát eru ekki á listanum.',
    items: camps.map((m) => ({ id: 'utsendingar:' + m.id, label: m.subject || m.internal_name || '(án titils)', detail: `${m.status} · ${dt(m.created_at)}`, checked: m.status === 'drog' })) });

  const users = await all<{ id: number; name: string; email: string; role: string; created_at: string }>(db,
    'SELECT id, name, email, role, created_at FROM users WHERE created_at >= ? AND id != ? ORDER BY created_at DESC', from, selfId);
  groups.push({ key: 'notendur', title: 'Notendur', help: 'Notendur sem voru stofnaðir á prufutímanum. Þú sjálfur ert aldrei á listanum.',
    items: users.map((u) => ({ id: 'notendur:' + u.id, label: u.name || u.email, detail: `${u.email} · ${u.role}`, href: `/stjorn/notendur/${u.id}`, checked: u.role !== 'admin',
      note: u.role === 'admin' ? 'Stjórnandi: athugaðu hvort aðgangurinn á að halda sér.' : undefined })) });

  const media = await all<{ id: number; key: string; filename: string; content_type: string; size: number; created_at: string }>(db,
    "SELECT id, key, filename, content_type, size, created_at FROM media WHERE created_at >= ? AND key NOT LIKE 'old/%' ORDER BY created_at DESC", from);
  const files: Item[] = [];
  for (const m of media) {
    const uses = await mediaUses(db, m.key);
    const report = await one<{ n: number }>(db, 'SELECT count(*) AS n FROM club_reports WHERE accounts_file = ?', '/media/' + m.key);
    const onlyReport = !uses.length && (report?.n ?? 0) > 0;
    files.push({ id: 'skrar:' + m.id, label: m.filename, detail: `${(m.size / 1048576).toFixed(1).replace('.', ',')} MB · ${dt(m.created_at)}`, href: '/media/' + m.key,
      checked: !uses.length,
      note: uses.length ? `Notuð á vefnum: ${uses.join(', ')}. Henni er ekki eytt nema hún sé fjarlægð þaðan fyrst.`
        : onlyReport ? 'Ársreikningur í skýrsluskilum. Eytt ef skilin eru eydd.' : undefined });
  }
  groups.push({ key: 'skrar', title: 'Skrár sem var hlaðið upp', help: 'Myndir og skjöl sem hlaðið var upp á nýja vefnum. Skrár af gamla vefnum eru ekki á listanum. Skrá sem er enn notuð einhvers staðar er aldrei eytt.', items: files });

  return groups;
}

const cleanupScript = raw(`<script>(function(){var f=document.querySelector('[data-cleanup]');if(!f)return;var out=f.querySelector('[data-cleanup-count]');
function n(){out.textContent=f.querySelectorAll('input[name=x]:checked').length;f.querySelectorAll('[data-cleanup-all]').forEach(function(a){var bs=f.querySelectorAll('[data-cleanup-group="'+a.getAttribute('data-cleanup-all')+'"]');a.checked=Array.prototype.every.call(bs,function(b){return b.checked})})}
f.addEventListener('change',function(e){var g=e.target.getAttribute('data-cleanup-all');if(g!==null){f.querySelectorAll('[data-cleanup-group="'+g+'"]').forEach(function(b){b.checked=e.target.checked})}n()});n()})();</script>`);

/** Hreinsun prufugagna, birt á síðunni Yfirferð gagna (aðeins stjórnendur) */
export async function hreinsunView(c: Context<AppEnv>, mediaUses: (db: D1Database, key: string) => Promise<string[]>): Promise<Child> {
  const from = validFrom(c.req.query('fra'));
  const groups = await collect(c.env.DB, from, c.get('user')!.id, mediaUses);
  const total = groups.reduce((s, g) => s + g.items.length, 0);
  const msg = c.req.query('m');
  const err = c.req.query('villa');
  return (
    <>
      <p class="lead">Hér er allt sem varð til eða breyttist eftir að efnið var flutt af gamla vefnum. Hakaðu við það sem á að eyða,
        skrifaðu <strong>{CONFIRM}</strong> neðst og staðfestu. Prufugögn eru valin sjálfgefið; efni sem gæti verið raunverulegt er ekki valið.</p>
    {msg && <div class="flash ok" role="status">{msg}</div>}
    {err && <div class="flash err" role="alert">{err}</div>}
    <form method="get" action="/stjorn/yfirferd" class="toolbar filter-bar"><input type="hidden" name="flipi" value="hreinsun" />
      <div class="fb-field"><label for="hr-fra">Gögn frá og með</label><input id="hr-fra" name="fra" type="date" value={from} /></div>
      <button class="btn small">Uppfæra lista</button>
    </form>
    <p class="muted">{total === 0 ? 'Ekkert fannst. Vefurinn er hreinn.' : `${fmtNum(total)} atriði á listanum.`}</p>
    {total > 0 && (
      <form method="post" action="/stjorn/hreinsun" data-cleanup>
        <input type="hidden" name="fra" value={from} />
        {groups.filter((g) => g.items.length).map((g) => (
          <section class="panel cleanup-group">
            <div class="cleanup-head">
              <h2>{g.title} <span class="muted small">({g.items.length})</span></h2>
              <label class="small nowrap"><input type="checkbox" data-cleanup-all={g.key} /> Velja allt</label>
            </div>
            <p class="muted small">{g.help}</p>
            <div class="tbl-scroll"><table class="tbl cleanup-tbl">
              <tbody>{g.items.map((i) => (
                <tr>
                  <td class="cleanup-check"><input type="checkbox" name="x" value={i.id} checked={i.checked} data-cleanup-group={g.key} id={'x-' + i.id} aria-label={`Eyða: ${i.label}`} /></td>
                  <td><label for={'x-' + i.id}><strong>{i.label}</strong></label>
                    {i.href && <> <a href={i.href} target="_blank" class="small">Opna</a></>}
                    {i.note && <div class="muted small">{i.note}</div>}</td>
                  <td class="muted small">{i.detail}</td>
                </tr>
              ))}</tbody>
            </table></div>
          </section>
        ))}
        <section class="panel attention">
          <h2>Staðfesta eyðingu</h2>
          <p>Eyðingin er endanleg á vefnum. Cloudflare geymir þó endurheimtupunkta gagnagrunnsins í 30 daga, svo hægt er að bakka ef eitthvað fer úrskeiðis
            (skrár sem eytt er úr geymslunni koma þó ekki til baka).</p>
          <p><span data-cleanup-count>0</span> atriði valin.</p>
          <div class="fb-field"><label for="hr-ok">Skrifaðu {CONFIRM} til að staðfesta</label>
            <input id="hr-ok" name="stadfesta" autocomplete="off" required pattern={CONFIRM} /></div>
          <p><button class="btn danger">Eyða völdum atriðum</button></p>
        </section>
      </form>
    )}
    {cleanupScript}
    </>
  );
}

export function registerHreinsun(app: Hono<AppEnv>, _page: PageFn, mediaUses: (db: D1Database, key: string) => Promise<string[]>) {
  const adminOnly = (c: Context<AppEnv>) => (c.get('user')?.role === 'admin' ? null : c.text('Aðeins stjórnendur hafa aðgang að þessu.', 403));

  // Hreinsunin er nú á síðunni Yfirferð gagna
  app.get('/hreinsun', (c) => c.redirect('/stjorn/yfirferd?' + new URLSearchParams({ ...c.req.query(), flipi: 'hreinsun' }).toString()));

  app.post('/hreinsun', async (c) => {
    const deny = adminOnly(c); if (deny) return deny;
    const db = c.env.DB;
    const f = await c.req.formData();
    const from = validFrom(String(f.get('fra') ?? ''));
    const back = (q: Record<string, string>) => c.redirect('/stjorn/yfirferd?' + new URLSearchParams({ flipi: 'hreinsun', fra: from, ...q }));
    if (String(f.get('stadfesta') ?? '').trim().toUpperCase() !== CONFIRM) return back({ villa: `Skrifaðu ${CONFIRM} til að staðfesta. Engu var eytt.` });
    // Aðeins atriði sem eru á listanum núna má eyða
    const allowed = new Set((await collect(db, from, c.get('user')!.id, mediaUses)).flatMap((g) => g.items.map((i) => i.id)));
    const picked = [...new Set(f.getAll('x').map(String))].filter((x) => allowed.has(x));
    if (!picked.length) return back({ villa: 'Ekkert var valið. Engu var eytt.' });
    const ids = (prefix: string) => picked.filter((x) => x.startsWith(prefix + ':')).map((x) => x.slice(prefix.length + 1));
    const count: Record<string, number> = {};
    const add = (k: string, n = 1) => { count[k] = (count[k] ?? 0) + n; };

    for (const pid of ids('skraningar')) {
      const r = await db.prepare('DELETE FROM form_entries WHERE page_id = ? AND created_at >= ?').bind(pid, from).run();
      add('skráningum', r.meta.changes ?? 0);
    }
    for (const id of ids('fulltruar')) {
      await run(db, 'UPDATE assembly_delegates SET replaces_id = NULL WHERE replaces_id = ?', id);
      await run(db, 'DELETE FROM assembly_delegates WHERE id = ?', id); add('þingfulltrúum');
    }
    for (const id of ids('umsoknir')) {
      const a = await one<{ files: string }>(db, 'SELECT files FROM applications WHERE id = ?', id);
      if (a) for (const file of JSON.parse(a.files || '[]') as { key: string }[]) await c.env.MEDIA.delete(file.key);
      await run(db, 'DELETE FROM applications WHERE id = ?', id); add('umsóknum');
    }
    for (const id of ids('uthlutanir')) {
      await run(db, "DELETE FROM applications WHERE round_id = ? AND source = 'an_umsoknar'", id);
      await run(db, 'UPDATE applications SET round_id = NULL WHERE round_id = ?', id);
      await run(db, 'DELETE FROM grant_rounds WHERE id = ?', id); add('úthlutunum');
    }
    for (const id of ids('skyrslur')) {
      const rep = await one<{ club_id: number; year: number }>(db, 'SELECT club_id, year FROM club_reports WHERE id = ?', id);
      if (rep) await dropPrivateReports(c.env, rep.club_id, rep.year);
      await run(db, 'DELETE FROM club_reports WHERE id = ?', id); add('skýrsluskilum');
    }
    for (const id of ids('thing')) {
      await run(db, 'DELETE FROM assembly_delegates WHERE assembly_id = ?', id);
      await run(db, 'DELETE FROM assembly_docs WHERE assembly_id = ?', id);
      await run(db, 'DELETE FROM assemblies WHERE id = ?', id); add('héraðsþingum');
    }
    for (const x of ids('efni')) {
      const [entity, id] = x.split(':');
      if (!CONTENT.includes(entity)) continue;
      if (entity === 'pages') {
        await run(db, 'UPDATE pages SET parent_id = NULL WHERE parent_id = ?', id);
        await run(db, 'DELETE FROM form_entries WHERE page_id = ?', id);
        await run(db, 'DELETE FROM page_forms WHERE page_id = ?', id);
      }
      if (entity === 'results') await run(db, 'DELETE FROM result_entries WHERE result_id = ?', id);
      await run(db, `DELETE FROM ${entity} WHERE id = ?`, id);
      await run(db, 'DELETE FROM revisions WHERE entity = ? AND entity_id = ?', entity, id); add('efnisatriðum');
    }
    for (const id of ids('utsendingar')) {
      await run(db, 'DELETE FROM campaign_clicks WHERE campaign_id = ?', id);
      await run(db, 'DELETE FROM campaign_recipients WHERE campaign_id = ?', id);
      await run(db, 'DELETE FROM campaigns WHERE id = ?', id); add('útsendingum');
    }
    for (const id of ids('notendur')) {
      await run(db, 'DELETE FROM sessions WHERE user_id = ?', id);
      await run(db, 'DELETE FROM users WHERE id = ?', id); add('notendum');
    }
    // Skrár síðast, eftir að færslur sem vísa í þær eru farnar. Skrá sem er enn í notkun er ekki eytt.
    let kept = 0;
    for (const id of ids('skrar')) {
      const m = await one<{ key: string }>(db, 'SELECT key FROM media WHERE id = ?', id);
      if (!m) continue;
      const inReport = await one<{ n: number }>(db, 'SELECT count(*) AS n FROM club_reports WHERE accounts_file = ?', '/media/' + m.key);
      if ((await mediaUses(db, m.key)).length || (inReport?.n ?? 0) > 0) { kept++; continue; }
      await c.env.MEDIA.delete(m.key);
      await deleteVariants(c.env.MEDIA, m.key);
      await run(db, 'DELETE FROM media WHERE id = ?', id); add('skrám');
    }
    const parts = Object.entries(count).filter(([, n]) => n > 0).map(([k, n]) => `${fmtNum(n)} ${k}`);
    console.log('hreinsun', JSON.stringify({ from, count, kept }));
    return back({ m: `Eytt: ${parts.join(', ') || 'engu'}.${kept ? ` ${kept} ${kept === 1 ? 'skrá var' : 'skrám var'} ekki eytt af því að þær eru enn í notkun.` : ''}` });
  });
}
