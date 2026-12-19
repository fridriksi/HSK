import { Hono } from 'hono';
import type { AppEnv } from './lib';
import { one } from './lib';
import admin from './routes/admin';
import site, { notFound } from './routes/public';
import postur from './routes/postur';
import { processQueue } from './campaigns';
import { staticFile } from './static';
import { registerMotOfficials } from './routes/mot';
import { trackView, trackNotFound } from './stats';

const app = new Hono<AppEnv>();

app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('X-Frame-Options', 'SAMEORIGIN');
});

// Leitarstrengir á sama Unicode-formi: sumir vafrar/lyklaborð senda „ö“ sem „o“ + tvípunkt (NFD)
// eða ósýnilega stafi, og þá finnst ekkert. Vísað er á sömu slóð með hreinsuðum gildum.
const INVISIBLE = /[\u00AD\u200B-\u200F\u2060\uFEFF]/g;
app.use('*', async (c, next) => {
  const url = new URL(c.req.url);
  if (c.req.method === 'GET' && url.search) {
    let changed = false;
    const params = new URLSearchParams();
    for (const [k, v] of url.searchParams) {
      const clean = v.normalize('NFC').replace(INVISIBLE, '');
      if (clean !== v) changed = true;
      params.append(k, clean);
    }
    if (changed) return c.redirect(url.pathname + '?' + params.toString(), 302);
  }
  await next();
});

// Síður sem hafa verið færðar í veftré vísa á nýja slóð
app.use('*', async (c, next) => {
  await next();
  if (c.res.status === 404 && c.req.method === 'GET') {
    const path = new URL(c.req.url).pathname.replace(/^\/+|\/+$/g, '');
    const hit = path ? await one<{ new_path: string }>(c.env.DB, 'SELECT new_path FROM redirects WHERE old_key = ?', 'path:' + path) : null;
    if (hit) c.res = c.redirect(hit.new_path + new URL(c.req.url).search, 301);
    else trackNotFound(c);
  }
});

// Umferð: flettingar opinna síðna taldar án vafrakaka (sjá src/stats.ts)
app.use('*', async (c, next) => {
  await next();
  trackView(c);
});

app.get('/css/*', (c) => staticFile(new URL(c.req.url).pathname) ?? c.notFound());
app.get('/js/*', (c) => staticFile(new URL(c.req.url).pathname) ?? c.notFound());
app.get('/img/*', (c) => staticFile(new URL(c.req.url).pathname) ?? c.notFound());
// Ritillinn (TinyMCE) úr R2 (scripts/upload-vendor.mjs). Vanti skrána er vísað á sömu útgáfu hjá jsDelivr.
app.get('/vendor/tinymce/:version{[0-9.]+}/*', async (c) => {
  const path = new URL(c.req.url).pathname.slice('/vendor/'.length);
  if (path.includes('..')) return c.notFound();
  const obj = await c.env.MEDIA.get('vendor/' + path);
  if (!obj) return c.redirect(`https://cdn.jsdelivr.net/npm/tinymce@${c.req.param('version')}/${path.split('/').slice(2).join('/')}`, 302);
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  headers.set('x-content-type-options', 'nosniff');
  return new Response(obj.body, { headers });
});

registerMotOfficials(app);
app.route('/stjorn', admin);
app.route('/', postur);
app.route('/', site);
app.notFound((c) => notFound(c));
app.onError((err, c) => {
  console.error(err);
  return c.text('Villa kom upp. Reyndu aftur eftir smá stund.', 500);
});

export default {
  fetch: app.fetch,
  // Á mínútu fresti: sendir tímasettar útsendingar og næstu lotur úr biðröð
  async scheduled(event: ScheduledController, env: AppEnv['Bindings'], ctx: ExecutionContext) {
    ctx.waitUntil(processQueue(env));
    // Einu sinni á sólarhring (kl. 3:00): póstsaga eldri en eitt ár er hreinsuð
    const t = new Date(event.scheduledTime);
    // og útrunnum lotum og innskráningartenglum eytt (dags svigrúm óháð tímasniði)
    if (t.getUTCHours() === 3 && t.getUTCMinutes() === 0) ctx.waitUntil(env.DB.batch([
      env.DB.prepare("DELETE FROM mail_log WHERE created_at < datetime('now', '-1 year')"),
      env.DB.prepare("DELETE FROM sessions WHERE expires_at < datetime('now', '-1 day')"),
      env.DB.prepare("DELETE FROM login_tokens WHERE expires_at < datetime('now', '-1 day')"),
    ]));
  },
} satisfies ExportedHandler<AppEnv['Bindings']>;
