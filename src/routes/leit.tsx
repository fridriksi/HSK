// Leit í vefumsjón (efsta stikan, Ctrl K): fólk, félög, fréttir, síður, mót, úrslit, skjöl og leiðbeiningar.
// Aðeins starfsfólk HSK með fullan aðgang; félög og notendur með hlutverk sjá ekki leitina.
import type { Context, Hono } from 'hono';
import type { Child } from 'hono/jsx';
import { type AppEnv, type User, all } from '../lib';
import { Icon, type IconName } from '../views/icons';
import { helpIndex, fold } from './hjalp';

type PageFn = (c: Context<AppEnv>, title: string, active: string, body: Child, opts?: { error?: string; status?: number }) => Promise<Response>;
type Hit = { id: number; t: string; sub: string | null };
type Source = { label: string; icon: IconName; sql: string; href: (id: number) => string };

const isStaff = (u: User | undefined | null) => !!u && (u.role === 'admin' || u.role === 'editor') && !u.areas;

// Hver flokkur: fyrirsögn, tákn, SQL (? = leitarorð, tvisvar: lágstafir og stór upphafsstafur) og slóð í vefumsjón
const SOURCES: Source[] = [
  { label: 'Fólk', icon: 'user', href: (id) => `/stjorn/einstaklingar/${id}`,
    sql: `SELECT p.id, p.name AS t, coalesce(cl.name, p.email, '') AS sub FROM persons p LEFT JOIN clubs cl ON cl.id = p.club_id WHERE p.name LIKE ?1 OR p.name LIKE ?2 OR p.email LIKE ?1 ORDER BY p.name` },
  { label: 'Aðildarfélög', icon: 'users', href: (id) => `/stjorn/felog/${id}`,
    sql: `SELECT id, name AS t, '' AS sub FROM clubs WHERE name LIKE ?1 OR name LIKE ?2 ORDER BY name` },
  { label: 'Stjórn, nefndir og ráð', icon: 'user', href: (id) => `/stjorn/nefndir/${id}`,
    sql: `SELECT id, name AS t, '' AS sub FROM committees WHERE name LIKE ?1 OR name LIKE ?2 ORDER BY name` },
  { label: 'Fréttir og greinar', icon: 'news', href: (id) => `/stjorn/frettir/${id}`,
    sql: `SELECT id, title AS t, substr(coalesce(published_at, created_at), 1, 10) AS sub FROM news WHERE title LIKE ?1 OR title LIKE ?2 ORDER BY coalesce(published_at, created_at) DESC` },
  { label: 'Síður', icon: 'layout', href: (id) => `/stjorn/sidur/${id}`,
    sql: `SELECT id, title AS t, '/' || path AS sub FROM pages WHERE title LIKE ?1 OR title LIKE ?2 OR path LIKE ?1 ORDER BY title` },
  { label: 'Mót og viðburðir', icon: 'calendar', href: (id) => `/stjorn/vidburdir/${id}`,
    sql: `SELECT id, title AS t, substr(starts_at, 1, 10) AS sub FROM events WHERE title LIKE ?1 OR title LIKE ?2 ORDER BY starts_at DESC` },
  { label: 'Úrslit', icon: 'trophy', href: (id) => `/stjorn/urslit/${id}`,
    sql: `SELECT id, title AS t, date AS sub FROM results WHERE title LIKE ?1 OR title LIKE ?2 ORDER BY date DESC` },
  { label: 'Fundargerðir og skjöl', icon: 'folder', href: (id) => `/stjorn/skjol/${id}`,
    sql: `SELECT id, title AS t, date AS sub FROM documents WHERE title LIKE ?1 OR title LIKE ?2 ORDER BY date DESC` },
  { label: 'Myndasöfn', icon: 'image', href: (id) => `/stjorn/myndasofn/${id}`,
    sql: `SELECT id, title AS t, date AS sub FROM albums WHERE title LIKE ?1 OR title LIKE ?2 ORDER BY date DESC` },
];
const LIMIT = 8;

export function registerLeit(app: Hono<AppEnv>, page: PageFn) {
  app.get('/leit', async (c) => {
    if (!isStaff(c.get('user'))) return c.text('Þú hefur ekki aðgang að þessu.', 403);
    const q = (c.req.query('q') ?? '').trim().slice(0, 80);
    const like = (s: string) => `%${s.replace(/[%_]/g, '')}%`;
    const cap = q.charAt(0).toUpperCase() + q.slice(1);
    const groups = q.length < 2 ? [] : (await Promise.all(SOURCES.map(async (s) => {
      const rows = await all<Hit>(c.env.DB, `${s.sql} LIMIT ${LIMIT + 1}`, like(q.toLowerCase()), like(cap)).catch(() => [] as Hit[]);
      return { s, rows };
    }))).filter((g) => g.rows.length);
    const help = q.length < 2 ? [] : helpIndex(c.get('user')!).filter((h) => h.text.includes(fold(q))).slice(0, 5);
    const total = groups.reduce((n, g) => n + Math.min(g.rows.length, LIMIT), 0) + help.length;
    return page(c, q ? `Leit: ${q}` : 'Leit', 'leit', (
      <>
        <p class="admin-kicker">Leit</p>
        <h1>{q ? <>Niðurstöður fyrir „{q}“</> : 'Leit í vefumsjón'}</h1>
        <form class="toolbar filter-bar" method="get" action="/stjorn/leit" role="search">
          <div class="fb-field">
            <label for="leit-q">Leitarorð</label>
            <input id="leit-q" type="search" name="q" value={q} placeholder="Nafn, félag, frétt eða síða" autofocus={!q} />
          </div>
          <button class="btn small">Leita</button>
        </form>
        {q.length > 0 && q.length < 2 && <p class="muted">Sláðu inn að minnsta kosti tvo stafi.</p>}
        {q.length >= 2 && total === 0 && <p class="muted">Ekkert fannst. Prófaðu annað orð eða hluta úr nafni.</p>}
        {q.length >= 2 && total > 0 && <p class="muted">{total === 1 ? '1 niðurstaða' : `${total} niðurstöður`}</p>}
        <div class="search-groups">
          {groups.map(({ s, rows }) => (
            <section class="search-group">
              <h2><Icon name={s.icon} />{s.label}</h2>
              <ul>
                {rows.slice(0, LIMIT).map((r) => (
                  <li><a href={s.href(r.id)}><strong>{r.t}</strong>{r.sub ? <small>{r.sub}</small> : null}<Icon name="arrowRight" /></a></li>
                ))}
              </ul>
              {rows.length > LIMIT && <p class="muted small">Fleiri fundust. Þrengdu leitina til að sjá þær.</p>}
            </section>
          ))}
          {help.length > 0 && (
            <section class="search-group">
              <h2><Icon name="help" />Hjálp og leiðbeiningar</h2>
              <ul>{help.map((h) => <li><a href={`/stjorn/hjalp#${h.id}`}><strong>{h.title}</strong><small>{h.summary}</small><Icon name="arrowRight" /></a></li>)}</ul>
            </section>
          )}
        </div>
      </>
    ));
  });
}

