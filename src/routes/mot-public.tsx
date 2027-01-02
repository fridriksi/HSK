// Mótakerfi á vefnum: lifandi úrslit og stigakeppni móta (/mot/beint). Sést aðeins ef kveikt er á motakerfi_vefur
// (eða eigandi viðbótarinnar er innskráður) og mótið sjálft er merkt til birtingar.
import type { Context, Hono } from 'hono';
import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import { type AppEnv, all, motOwner, motPublic, dateLong } from '../lib';
import { loadUser } from '../auth';
import { nameKey } from '../result-entries';
import { eventTitleIs, scheduleOrder, teamScores } from '../meet';
import { type Meet, MEET_STATUS, awardsTopAthletes, meetData, relayClub, rulesOf } from '../mot-data';
import { EventResults, TeamTableView } from '../views/mot-results';
import { PageHead } from '../views/site';

type RenderFn = (c: Context<AppEnv>, title: string, body: Child, opts?: { description?: string; image?: string; status?: number; fresh?: boolean }) => Promise<Response>;

const dmy = (d: string) => d ? d.split('-').reverse().join('.') : '';
const dates = (m: Meet) => m.end_date && m.end_date !== m.start_date ? `${dmy(m.start_date)}–${dmy(m.end_date)}` : dateLong(m.start_date);

export function registerMotPublic(app: Hono<AppEnv>, render: RenderFn, notFound: (c: Context<AppEnv>) => Response | Promise<Response>) {
  app.use('/mot/beint', loadUser);
  app.use('/mot/beint/*', loadUser);
  // 404 hér má ekki geymast í skyndiminni: síðan á að birtast um leið og kveikt er á rofanum.
  const hidden = async (c: Context<AppEnv>) => { const r = await notFound(c); const o = new Response(r.body, r); o.headers.set('Cache-Control', 'no-store'); return o; };
  const visible = async (c: Context<AppEnv>) => (await motPublic(c.env)) || motOwner(c.env, c.get('user') ?? null);

  app.get('/mot/beint', async (c) => {
    if (!(await visible(c))) return hidden(c);
    const meets = await all<Meet>(c.env.DB, 'SELECT * FROM meets WHERE published = 1 ORDER BY start_date DESC LIMIT 50');
    return render(c, 'Mót í beinni', (
      <article class="article">
        <PageHead title="Mót í beinni" crumbs={[{ title: 'Mót og úrslit', path: '/mot' }]} lead="Lifandi úrslit og stigakeppni á mótum HSK. Úrslitin uppfærast jafnóðum og þau eru skráð á vellinum." />
        <div class="wrap">
          {meets.length ? <ul class="mot-pub-list">{meets.map((m) => (
            <li><a href={`/mot/beint/${m.slug}`}><strong>{m.name}</strong><span>{dates(m)}{m.location ? ` · ${m.location}` : ''}</span>
              {m.status === 'i_gangi' ? <span class="mot-live">Í gangi</span> : <span class="muted small">{MEET_STATUS[m.status]}</span>}</a></li>
          ))}</ul> : <p class="muted">Engin mót eru birt enn.</p>}
        </div>
      </article>
    ), { fresh: true });
  });

  app.get('/mot/beint/:slug', async (c) => {
    if (!(await visible(c))) return hidden(c);
    const all_ = await all<Meet>(c.env.DB, 'SELECT * FROM meets WHERE slug = ?', c.req.param('slug'));
    const m = all_[0];
    if (!m || (!m.published && !motOwner(c.env, c.get('user') ?? null))) return hidden(c);
    const d = await meetData(c.env.DB, m);
    const clubs = new Map(d.clubs.map((x) => [x.id, x.name]));
    const athletes = new Map(d.athletes.map((a) => [a.id, a]));
    const by = new Map<number, typeof d.entries>();
    for (const e of d.entries) by.set(e.event_id, [...(by.get(e.event_id) ?? []), e]);
    const t = m.scoring ? teamScores(d.events, by, athletes, rulesOf(m), d.clubs.map((x) => x.id), relayClub) : null;
    const days = [...new Set(d.events.map((e) => e.day))].sort();
    const live = m.status === 'i_gangi';
    const filter = c.req.query('grein') ?? '';
    const evs = [...d.events].sort(scheduleOrder).filter((e) => !filter || String(e.id) === filter);
    const content = (
      <div id="mot-live" data-live={live ? '1' : '0'}>
        <p class="meta">{dates(m)}{m.location ? ` · ${m.location}` : ''} · {MEET_STATUS[m.status]}{live && <span class="mot-live"> Úrslitin uppfærast sjálfkrafa</span>}</p>
        {t && t.rows.some((r) => r.total > 0) && (
          <section class="mot-pub-team"><h2>Stigakeppni félaga</h2><TeamTableView t={t} clubs={clubs} athletes={athletes} showTop={awardsTopAthletes(m)} /></section>
        )}
        <form method="get" class="filter-row mot-pub-filter">
          <label>Grein <select name="grein" onchange="this.form.submit()"><option value="">Allar greinar</option>{[...d.events].sort(scheduleOrder).map((e) => <option value={e.id} selected={filter === String(e.id)}>{eventTitleIs(e)}</option>)}</select></label>
        </form>
        {days.map((day) => {
          const list = evs.filter((e) => e.day === day);
          if (!list.length) return null;
          return <section><h2>{day ? dateLong(day) : 'Greinar'}</h2>
            {list.map((ev) => <EventResults ev={ev} entries={by.get(ev.id) ?? []} athletes={athletes} clubs={clubs} outdoor={!m.indoor} link={(n) => `/mot/keppendur/${nameKey(n)}`} />)}
          </section>;
        })}
      </div>
    );
    if (c.req.query('brot') === '1') { c.header('Cache-Control', 'no-store'); return c.html(content.toString()); }
    return render(c, m.name, (
      <article class="article">
        <PageHead title={m.name} crumbs={[{ title: 'Mót í beinni', path: '/mot/beint' }]} />
        <div class="wrap article-body wide mot-pub">
          {content}
          {raw(`<script>(()=>{const box=document.getElementById('mot-live');if(!box||box.dataset.live!=='1')return;setInterval(async()=>{if(document.hidden)return;try{const u=new URL(location.href);u.searchParams.set('brot','1');const r=await fetch(u,{cache:'no-store'});if(r.ok){const h=await r.text();const t=document.createElement('div');t.innerHTML=h;const n=t.querySelector('#mot-live');if(n)document.getElementById('mot-live').replaceWith(n);}}catch(e){}},20000);})();</script>`)}
        </div>
      </article>
    ), { description: `${m.name}: úrslit og stigakeppni, ${dates(m)}${m.location ? ', ' + m.location : ''}.`, fresh: true });
  });
}
