// Umferð um vefinn: flettingar, gestir, vinsælustu síður og hvaðan gestir koma (gögn úr src/stats.ts).
// Aðeins starfsfólk HSK. Engar vafrakökur og engar IP-tölur; gestur er talinn einu sinni á dag.
import type { Context, Hono } from 'hono';
import type { Child } from 'hono/jsx';
import { type AppEnv, all, one, fmtNum, dateLong } from '../lib';

type PageFn = (c: Context<AppEnv>, title: string, active: string, body: Child, opts?: { error?: string; status?: number }) => Promise<Response>;

const PERIODS: [string, string][] = [['7', 'Síðustu 7 dagar'], ['30', 'Síðustu 30 dagar'], ['90', 'Síðustu 90 dagar'], ['365', 'Síðustu 12 mánuðir']];
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return isoDay(d); };
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
/** Hlutfall sem texti: „<1%“ þegar það er lítið en ekki núll */
const share = (a: number, b: number) => (a && b && a / b < 0.005 ? '<1%' : `${pct(a, b)}%`);

/** Breyting frá fyrra tímabili, t.d. „+12% frá fyrra tímabili“ */
const change = (now: number, before: number) => {
  if (!before) return now ? 'Engin gögn frá fyrra tímabili' : '';
  const d = Math.round(((now - before) / before) * 100);
  return `${d > 0 ? '+' : ''}${d}% frá fyrra tímabili`;
};

export function registerUmferd(app: Hono<AppEnv>, page: PageFn) {
  app.get('/umferd', async (c) => {
    const u = c.get('user')!;
    if (u.areas || (u.role !== 'admin' && u.role !== 'editor')) return c.text('Þú hefur ekki aðgang að þessu.', 403);
    const db = c.env.DB;
    const days = Number(PERIODS.find(([k]) => k === c.req.query('timabil'))?.[0] ?? 30);
    const today = isoDay(new Date());
    const from = addDays(today, -(days - 1));
    const prevFrom = addDays(from, -days);
    const prevTo = addDays(from, -1);

    const totals = async (a: string, b: string) => ({
      views: (await one<{ n: number }>(db, 'SELECT coalesce(sum(views), 0) AS n FROM stats_pages WHERE day BETWEEN ? AND ?', a, b))?.n ?? 0,
      visitors: (await one<{ n: number; m: number }>(db, 'SELECT count(*) AS n, coalesce(sum(mobile), 0) AS m FROM stats_visitors WHERE day BETWEEN ? AND ?', a, b)) ?? { n: 0, m: 0 },
    });
    const now = await totals(from, today);
    const before = await totals(prevFrom, prevTo);
    const todayViews = (await one<{ n: number }>(db, 'SELECT coalesce(sum(views), 0) AS n FROM stats_pages WHERE day = ?', today))?.n ?? 0;

    // Dagar (eða vikur fyrir 12 mánuði) í súluritinu
    const perDay = new Map((await all<{ day: string; views: number }>(db, 'SELECT day, sum(views) AS views FROM stats_pages WHERE day BETWEEN ? AND ? GROUP BY day', from, today)).map((r) => [r.day, r.views]));
    const visDay = new Map((await all<{ day: string; n: number }>(db, 'SELECT day, count(*) AS n FROM stats_visitors WHERE day BETWEEN ? AND ? GROUP BY day', from, today)).map((r) => [r.day, r.n]));
    const step = days > 90 ? 7 : 1;
    const bars: { label: string; views: number; visitors: number }[] = [];
    for (let d = from; d <= today; d = addDays(d, step)) {
      let v = 0, g = 0;
      for (let i = 0; i < step; i++) { const x = addDays(d, i); if (x > today) break; v += perDay.get(x) ?? 0; g += visDay.get(x) ?? 0; }
      bars.push({ label: step > 1 ? `Vika frá ${dateLong(d)}` : dateLong(d), views: v, visitors: g });
    }
    const max = Math.max(1, ...bars.map((b) => b.views));

    const pages = await all<{ path: string; views: number }>(db, 'SELECT path, sum(views) AS views FROM stats_pages WHERE day BETWEEN ? AND ? GROUP BY path ORDER BY views DESC LIMIT 25', from, today);
    const sources = await all<{ source: string; views: number }>(db, 'SELECT source, sum(views) AS views FROM stats_sources WHERE day BETWEEN ? AND ? GROUP BY source ORDER BY views DESC LIMIT 15', from, today);
    const srcTotal = sources.reduce((s, r) => s + r.views, 0);
    const W = 720, H = 160, gap = bars.length > 60 ? 1 : 2, bw = W / bars.length;

    return page(c, 'Umferð', 'umferd', (
      <>
        <div class="title-row"><h1>Umferð um vefinn</h1></div>
        <p class="lead">Flettingar og gestir á opna vefnum. Talið án vafrakaka og án þess að geyma IP-tölur: hver gestur er talinn einu sinni á dag. Vélmenni leitarvéla og vefumsjónin eru ekki talin.</p>
        <form method="get" class="toolbar filter-bar">
          <div class="fb-field"><label for="u-t">Tímabil</label>
            <select id="u-t" name="timabil" data-autosubmit>{PERIODS.map(([k, l]) => <option value={k} selected={Number(k) === days}>{l}</option>)}</select>
          </div>
          <button class="btn small">Sýna</button>
        </form>
        <div class="kpi-row">
          <div class="kpi"><span>Flettingar</span><strong>{fmtNum(now.views)}</strong><small>{change(now.views, before.views)}</small></div>
          <div class="kpi"><span>Gestir</span><strong>{fmtNum(now.visitors.n)}</strong><small>{change(now.visitors.n, before.visitors.n)}</small></div>
          <div class="kpi"><span>Flettingar á gest</span><strong>{now.visitors.n ? (now.views / now.visitors.n).toFixed(1).replace('.', ',') : '0'}</strong><small>að meðaltali</small></div>
          <div class="kpi"><span>Í síma</span><strong>{pct(now.visitors.m, now.visitors.n)}%</strong><small>af gestum</small></div>
          <div class="kpi"><span>Í dag</span><strong>{fmtNum(todayViews)}</strong><small>flettingar hingað til</small></div>
        </div>
        <section class="panel">
          <h2>{step > 1 ? 'Flettingar á viku' : 'Flettingar á dag'}</h2>
          {now.views ? (
            <svg class="traffic-chart" viewBox={`0 0 ${W} ${H + 4}`} role="img" aria-label={`Flettingar ${PERIODS.find(([k]) => Number(k) === days)?.[1].toLowerCase()}, mest ${fmtNum(max)}`} preserveAspectRatio="none">
              {bars.map((b, i) => {
                const h = Math.round((b.views / max) * H);
                return <rect x={(i * bw + gap / 2).toFixed(1)} y={H - h} width={Math.max(1, bw - gap).toFixed(1)} height={Math.max(h, b.views ? 2 : 0)} rx="1"><title>{`${b.label}: ${fmtNum(b.views)} flettingar, ${fmtNum(b.visitors)} gestir`}</title></rect>;
              })}
              <line x1="0" x2={W} y1={H + 1} y2={H + 1} />
            </svg>
          ) : <p class="muted">Engar flettingar skráðar á tímabilinu enn. Talning hófst þegar þessi síða var sett upp.</p>}
          {now.views > 0 && <p class="help">{bars[0].label} til {dateLong(today)}. Mest {fmtNum(max)} flettingar {step > 1 ? 'á viku' : 'á dag'}. Haltu músinni yfir súlu til að sjá tölurnar.</p>}
        </section>
        <div class="traffic-grid">
          <section class="panel">
            <h2>Vinsælustu síður</h2>
            <table class="tbl" data-no-cards>
              <thead><tr><th>Síða</th><th class="num">Flettingar</th><th class="num">Hlutfall</th></tr></thead>
              <tbody>{pages.length ? pages.map((p) => (
                <tr><td><a href={p.path} target="_blank">{p.path === '/' ? 'Forsíða' : p.path}</a></td><td class="num">{fmtNum(p.views)}</td><td class="num">{share(p.views, now.views)}</td></tr>
              )) : <tr><td colspan={3} class="muted">Engar flettingar enn.</td></tr>}</tbody>
            </table>
          </section>
          <section class="panel">
            <h2>Hvaðan koma gestir?</h2>
            <table class="tbl" data-no-cards>
              <thead><tr><th>Uppruni</th><th class="num">Heimsóknir</th><th class="num">Hlutfall</th></tr></thead>
              <tbody>{sources.length ? sources.map((s) => (
                <tr><td>{s.source}</td><td class="num">{fmtNum(s.views)}</td><td class="num">{share(s.views, srcTotal)}</td></tr>
              )) : <tr><td colspan={3} class="muted">Engar heimsóknir enn.</td></tr>}</tbody>
            </table>
            <p class="help">„Beint“: slóðin slegin inn, bókamerki eða tengill úr tölvupósti eða smáforriti (t.d. Messenger).</p>
          </section>
        </div>
      </>
    ));
  });
}
