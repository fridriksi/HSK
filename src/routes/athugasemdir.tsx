// Athugasemdir: HSK skráir villur og ábendingar við prófun vefsins (í stað Sheets-skjalsins).
// Hver athugasemd fær dagsetningu og tíma, getur haft skjáskot og fær stöðu og svar þegar hún er afgreidd.
// Skjáskot eru geymd í R2 undir private/ (ekki aðgengileg á /media/) og aðeins starfsmenn sjá þau.
import { type Context, type Hono } from 'hono';
import type { Child } from 'hono/jsx';
import { type AppEnv, type User, all, one, run, dateTime } from '../lib';

type Athugasemd = {
  id: number; body: string; page: string; files: string; status: string; reply: string; user_id: number | null;
  created_by: string; created_at: string; updated_by: string; updated_at: string;
};
type Mynd = { key: string; name: string; type: string };

export const ATH_STATUS: Record<string, string> = { opin: 'Opin', lagad: 'Lagað', ekki: 'Ekki breytt' };
const PILL: Record<string, string> = { opin: 'pending', lagad: 'published', ekki: 'off' };
const FILTERS: [string, string][] = [['', 'Opnar'], ['lagad', 'Lagaðar'], ['ekki', 'Ekki breytt'], ['allar', 'Allar']];
const IMG = /^image\/(png|jpeg|gif|webp)$/;
const MAX_FILES = 8, MAX_MB = 10;

const isStaff = (u: User) => u.role === 'admin' || u.role === 'editor';
const who = (u: User) => u.name || u.email;
const files = (a: Athugasemd): Mynd[] => { try { return JSON.parse(a.files || '[]'); } catch { return []; } };

export const openAthugasemdir = async (db: D1Database) =>
  (await one<{ n: number }>(db, "SELECT count(*) AS n FROM athugasemdir WHERE status = 'opin'"))?.n ?? 0;

export async function athugasemdirView(c: Context<AppEnv>): Promise<Child> {
  const db = c.env.DB;
  const user = c.get('user')!;
  const q = c.req.query('stada') || '';
  const filter = FILTERS.some(([k]) => k === q) ? q : '';
  const where = filter === '' ? "WHERE status = 'opin'" : filter === 'allar' ? '' : 'WHERE status = ?';
  const items = await all<Athugasemd>(db, `SELECT * FROM athugasemdir ${where} ORDER BY created_at DESC, id DESC`, ...(filter && filter !== 'allar' ? [filter] : []));
  const byStatus = new Map((await all<{ status: string; n: number }>(db, 'SELECT status, count(*) AS n FROM athugasemdir GROUP BY status')).map((r) => [r.status, r.n]));
  const chipN = (k: string) => k === '' ? byStatus.get('opin') ?? 0 : k === 'allar' ? [...byStatus.values()].reduce((a, b) => a + b, 0) : byStatus.get(k) ?? 0;
  const m = c.req.query('m');
  const msg = m === 'ath-skrad' ? 'Athugasemdin hefur verið skráð. Takk fyrir!' : m === 'ath-vistad' ? 'Vistað.' : m === 'ath-eytt' ? 'Athugasemdinni var eytt.' : '';
  const err = c.req.query('villa') || '';
  const back = `/stjorn/yfirferd?flipi=athugasemdir${filter ? '&stada=' + filter : ''}`;
  return (
    <>
      {msg && <div class="flash ok" role="status">{msg}</div>}
      {err && <div class="flash err" role="alert">{err}</div>}
      <p class="muted">Villur og ábendingar sem koma upp við prófun vefsins. Lýstu því sem er að og hvar, og hengdu við skjáskot ef það hjálpar.
        Hver athugasemd er skráð með dagsetningu og tíma og merkt <strong>Lagað</strong> þegar búið er að laga hana.</p>
      <section class="panel ath-new">
        <h2>Skrá athugasemd</h2>
        <form method="post" action="/stjorn/yfirferd/athugasemdir" enctype="multipart/form-data" data-ath-form>
          <div class="form-grid">
            <div class="field wide">
              <label for="ath-body">Athugasemd</label>
              <textarea id="ath-body" name="body" rows={5} required maxlength={5000}></textarea>
              <small class="help">Hvað er að, eða hverju mætti breyta? Hvað áttirðu von á að gerðist?</small>
            </div>
            <div class="field">
              <label for="ath-page">Slóð síðunnar</label>
              <input id="ath-page" name="page" type="text" maxlength={500} placeholder="T.d. hsk-vefur…/felag/hamar" />
              <small class="help">Valfrjálst. Afritaðu slóðina úr vafranum.</small>
            </div>
            <div class="field">
              <label for="ath-files">Skjáskot</label>
              <input id="ath-files" name="myndir" type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple />
              <small class="help">Valfrjálst, mest {MAX_FILES} myndir. Einnig má líma skjáskot beint inn (Ctrl+V eða Cmd+V).</small>
            </div>
          </div>
          <ul class="ath-preview" data-ath-preview hidden></ul>
          <div class="form-actions"><button class="btn">Skrá athugasemd</button></div>
        </form>
      </section>
      <nav class="chips">{FILTERS.map(([k, label]) => (
        <a href={`/stjorn/yfirferd?flipi=athugasemdir${k ? '&stada=' + k : ''}`} class={filter === k ? 'on' : ''}>{label} ({chipN(k)})</a>
      ))}</nav>
      {items.length === 0 && <p class="muted">{filter === '' ? 'Engar opnar athugasemdir.' : 'Engin athugasemd í þessum flokki.'}</p>}
      {items.map((a) => {
        const imgs = files(a);
        const mine = a.user_id != null && a.user_id === user.id;
        return (
          <article class={`panel ath-item ath-${a.status}`} id={`a${a.id}`}>
            <div class="mis-head">
              <h3>#{a.id} · {dateTime(a.created_at)}</h3>
              <span class={`pill ${PILL[a.status] ?? ''}`}>{ATH_STATUS[a.status] ?? a.status}</span>
            </div>
            <p class="muted small">{a.created_by}{a.page && <> · <a href={/^https?:\/\//.test(a.page) ? a.page : a.page.startsWith('/') ? a.page : 'https://' + a.page} rel="noopener" target="_blank">{a.page}</a></>}</p>
            <p class="ath-body">{a.body}</p>
            {imgs.length > 0 && (
              <ul class="ath-shots">{imgs.map((f, n) => (
                <li><a href={`/stjorn/yfirferd/athugasemdir/${a.id}/mynd/${n}`} target="_blank" rel="noopener">
                  <img src={`/stjorn/yfirferd/athugasemdir/${a.id}/mynd/${n}`} alt={`Skjáskot ${n + 1}: ${f.name}`} loading="lazy" /></a></li>
              ))}</ul>
            )}
            {a.reply && <p class="mis-note"><strong>Svar:</strong> {a.reply}</p>}
            {a.status !== 'opin' && <p class="muted small">{ATH_STATUS[a.status]} {dateTime(a.updated_at)}{a.updated_by && ` · ${a.updated_by}`}</p>}
            <details class="mis-edit">
              <summary>Afgreiða</summary>
              <form method="post" action={`/stjorn/yfirferd/athugasemdir/${a.id}`} class="mis-form">
                <input type="hidden" name="back" value={back} />
                <fieldset class="mis-status"><legend>Staða</legend>
                  {Object.entries(ATH_STATUS).map(([k, label]) => (
                    <label class="check small"><input type="radio" name="status" value={k} checked={a.status === k} /> {label}</label>
                  ))}
                </fieldset>
                <div class="field">
                  <label for={`ath-reply-${a.id}`}>Svar</label>
                  <textarea id={`ath-reply-${a.id}`} name="reply" rows={2} maxlength={3000}>{a.reply}</textarea>
                  <small class="help">T.d. hvað var gert eða af hverju engu var breytt.</small>
                </div>
                <div class="form-actions">
                  <button class="btn small" name="action" value="save">Vista</button>
                  {(mine || user.role === 'admin') && <button class="btn small ghost danger" name="action" value="delete" data-confirm-btn="Eyða athugasemdinni og skjáskotum hennar?">Eyða</button>}
                </div>
              </form>
            </details>
          </article>
        );
      })}
    </>
  );
}

export function registerAthugasemdir(app: Hono<AppEnv>) {
  const deny = (c: Context<AppEnv>) => (isStaff(c.get('user')!) ? null : c.text('Þú hefur ekki aðgang að þessu.', 403));
  const tab = '/stjorn/yfirferd?flipi=athugasemdir';

  app.post('/yfirferd/athugasemdir', async (c) => {
    const d = deny(c); if (d) return d;
    const user = c.get('user')!;
    const f = await c.req.formData();
    const body = String(f.get('body') ?? '').trim().slice(0, 5000);
    const page = String(f.get('page') ?? '').trim().slice(0, 500);
    const fail = (e: string) => c.redirect(`${tab}&villa=${encodeURIComponent(e)}`);
    const uploads = f.getAll('myndir').filter((x): x is File => x instanceof File && x.size > 0);
    if (!body && !uploads.length) return fail('Skrifaðu athugasemd eða hengdu við skjáskot.');
    if (uploads.length > MAX_FILES) return fail(`Mest ${MAX_FILES} myndir með hverri athugasemd.`);
    for (const x of uploads) {
      if (!IMG.test(x.type)) return fail(`„${x.name}“ er ekki mynd. Leyfðar eru PNG, JPG, GIF og WebP.`);
      if (x.size > MAX_MB * 1024 * 1024) return fail(`„${x.name}“ er stærri en ${MAX_MB} MB.`);
    }
    const saved: Mynd[] = [];
    const stamp = new Date().toISOString().slice(0, 7).replace('-', '/');
    for (const x of uploads) {
      const ext = x.type === 'image/jpeg' ? 'jpg' : x.type.split('/')[1];
      const key = `private/athugasemdir/${stamp}/${crypto.randomUUID()}.${ext}`;
      await c.env.MEDIA.put(key, x.stream(), { httpMetadata: { contentType: x.type } });
      saved.push({ key, name: x.name.slice(0, 200) || `skjáskot.${ext}`, type: x.type });
    }
    await run(c.env.DB, 'INSERT INTO athugasemdir (body, page, files, user_id, created_by) VALUES (?, ?, ?, ?, ?)',
      body || '(Aðeins skjáskot)', page, JSON.stringify(saved), user.id, who(user));
    return c.redirect(`${tab}&m=ath-skrad`);
  });

  app.post('/yfirferd/athugasemdir/:id', async (c) => {
    const d = deny(c); if (d) return d;
    const user = c.get('user')!;
    const db = c.env.DB;
    const a = await one<Athugasemd>(db, 'SELECT * FROM athugasemdir WHERE id = ?', Number(c.req.param('id')));
    if (!a) return c.text('Athugasemd fannst ekki', 404);
    const f = await c.req.formData();
    const backRaw = String(f.get('back') ?? '');
    const back = backRaw.startsWith('/stjorn/yfirferd?flipi=athugasemdir') ? backRaw : tab;
    if (f.get('action') === 'delete') {
      if (user.role !== 'admin' && a.user_id !== user.id) return c.text('Aðeins sá sem skráði athugasemdina eða stjórnandi getur eytt henni.', 403);
      for (const x of files(a)) await c.env.MEDIA.delete(x.key);
      await run(db, 'DELETE FROM athugasemdir WHERE id = ?', a.id);
      return c.redirect(`${back}&m=ath-eytt`);
    }
    const status = String(f.get('status') ?? '');
    await run(db, "UPDATE athugasemdir SET status = ?, reply = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?",
      ATH_STATUS[status] ? status : a.status, String(f.get('reply') ?? '').trim().slice(0, 3000), who(user), a.id);
    return c.redirect(`${back}&m=ath-vistad#a${a.id}`);
  });

  app.get('/yfirferd/athugasemdir/:id/mynd/:n', async (c) => {
    const d = deny(c); if (d) return d;
    const a = await one<Athugasemd>(c.env.DB, 'SELECT * FROM athugasemdir WHERE id = ?', Number(c.req.param('id')));
    const x = a && files(a)[Number(c.req.param('n'))];
    const obj = x && await c.env.MEDIA.get(x.key);
    if (!obj) return c.text('Mynd fannst ekki', 404);
    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set('cache-control', 'private, max-age=3600');
    headers.set('x-content-type-options', 'nosniff');
    return new Response(obj.body, { headers });
  });
}
