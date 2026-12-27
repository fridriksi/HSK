import { Hono, type Context } from 'hono';
import { serveMedia, srcset, sized, responsiveImgs, withCaptions } from '../media';
import { featureFlags } from '../features';
import type { Child } from 'hono/jsx';
import {
  type AppEnv, type Preview, all, one, slugify, DEFAULT_TILES, getSetting, dateLong, today, plainText, weekday, timeOf, monthYear, escapeHtml,
  fmtNum, motPublic,
  safeHref, run,
} from '../lib';
import {
  Layout, PageHead, SectionTabs, NewsCard, EventItem, ResultItem, sportTagClass, DateBox, Pager, Prose, Phone, Email,
  type MenuItem, type SiteChrome, type NewsRow, type EventRow,
} from '../views/site';
import { Icon } from '../views/icons';
import { RecordBookView, recordBook, recordEditions, recordLink } from '../views/records';
import { RECORDS_PATH, uploadedRecordKey, type RecordBook, type RecordSheet } from '../record-books';
import { buildCatalogue, mergeCatalogue, type RecordResult } from '../record-catalogue';
import { archivedRecords } from '../record-catalogue-data';
import { FilterField, YearFilter } from '../views/filters';
import { RecordCatalogue } from '../views/record-catalogue';
import { catalogueRows } from '../record-rows';
import { HISTORY_MARK } from '../record-history';

/** Síða með sögu héraðsmeta: vísa á leitarbæru töfluna á HSK met þar sem sömu met eru */
function withRecordLink(html: string) {
  if (!html.includes(`saga-tafla ${HISTORY_MARK}`)) return html;
  return `<p class="history-link">Öll metin í þessari samantekt eru líka í leitarbærri töflu á síðunni <a href="${RECORDS_PATH}">HSK met</a>, þar sem hægt er að sía eftir grein, ári og nafni.</p>` + html;
}
import { athleteParts, fold, linkNames, nameKey } from '../result-entries';
import { HIDDEN_KEYS, getOverride, hiddenKeys, mergedFrom } from '../athletes';
import { clubAthleteCount, clubAthletes, clubRecords, clubResultSports, spreadPodium } from '../club-stats';
import { type GrantField, type GrantRound, grantForm, openRounds, saveGrant } from '../grant';
import { GrantAwards, grantPageIntro, type ExtraAward } from '../views/grant-awards';
import { asset } from '../static';
import { registerMotPublic } from './mot-public';
import { type FormField, type PageForm, formState, getPageForm, saveEntry } from '../page-forms';
import { parseBoard, RECORD_CATEGORIES, AREAS, type BoardMember } from '../content-types';
import { trackSearch, trackDownload } from '../stats';
import { loadUser, VIEW_COOKIE } from '../auth';
import { getCookie } from 'hono/cookie';
import { isMaster } from '../features';

const app = new Hono<AppEnv>();

// Forskoðun úr ritli: ?forskodun=<lykill> sýnir óvistað efni, aðeins þeim sem bjó forskoðunina til (sjá /stjorn/:type/forskodun)
app.use('*', async (c, next) => {
  const token = c.req.query('forskodun');
  if (token && /^[a-f0-9]{32}$/.test(token)) {
    await loadUser(c, async () => {});
    const user = c.get('user');
    const row = user ? await one<{ tbl: string; row_id: number | null; data: string; edit_url: string }>(c.env.DB,
      "SELECT tbl, row_id, data, edit_url FROM previews WHERE token = ? AND user_id = ? AND created_at > datetime('now', '-1 day')", token, user.id) : null;
    if (row) c.set('preview', { tbl: row.tbl, rowId: row.row_id, data: JSON.parse(row.data), editUrl: row.edit_url });
  }
  await next();
});
// Master-sýn („Sýn“ › Master í vefumsjón): eigandinn sér viðbætur sem slökkt er á, aðrir aldrei
app.use('*', async (c, next) => {
  if (getCookie(c, VIEW_COOKIE) === 'master') {
    if (c.get('user') === undefined) await loadUser(c, async () => {});
    if (isMaster(c.env, c.get('user'))) c.set('masterSyn', true);
  }
  await next();
});
/** Virkir hlutar á opna vefnum; í Master-sýn er kveikt á öllu */
async function siteFlags(c: Context<AppEnv>) {
  const flags = await featureFlags(c.env.DB);
  return c.get('masterSyn') ? Object.fromEntries(Object.keys(flags).map((k) => [k, true])) as typeof flags : flags;
}

/** Forskoðun fyrir þessa töflu (eða null) */
const previewOf = (c: Context<AppEnv>, tbl: string): Preview | null => (c.get('preview')?.tbl === tbl ? c.get('preview')! : null);
/** Vistaða línan (ef einhver) með óvistuðu gildunum úr ritlinum ofan á */
function withPreview<T>(row: T | null, pv: Preview | null): T | null {
  return pv ? ({ id: -1, ...(row ?? {}), ...pv.data } as T) : row;
}
const DEFAULT_DESCRIPTION = 'Héraðssambandið Skarphéðinn (HSK) er héraðssamband íþrótta- og ungmennafélaga á Suðurlandi, stofnað 1910.';
const PER_PAGE = 12;

type PageRow = { id: number; parent_id: number | null; slug: string; path: string; title: string; body: string; module: string; sort: number; in_menu: number; status: string };

const CHROME_KEYS = ['notice', 'contact_address', 'contact_phone', 'contact_email', 'social_facebook', 'social_instagram', 'social_tiktok', 'social_youtube'];

// Haus og fótur hverrar síðu: valmynd, styrktaraðilar og stillingar sóttar í einni ferð í gagnagrunninn
async function chrome(c: Context<AppEnv>): Promise<SiteChrome> {
  const db = c.env.DB;
  const d = today();
  const [pagesRes, sponsorsRes, settingsRes] = await db.batch([
    db.prepare("SELECT id, parent_id, path, title, sort, in_menu FROM pages WHERE status = 'published' AND in_menu = 1 ORDER BY sort, title"),
    db.prepare(`SELECT name, logo, url, tier FROM sponsors WHERE (active_from IS NULL OR active_from = '' OR active_from <= ?) AND (active_to IS NULL OR active_to = '' OR active_to >= ?)
     ORDER BY sort, name`).bind(d, d),
    db.prepare(`SELECT key, value FROM settings WHERE key IN (${CHROME_KEYS.map(() => '?').join(', ')})`).bind(...CHROME_KEYS),
  ]);
  const pages = (pagesRes.results ?? []) as PageRow[];
  const sponsors = (sponsorsRes.results ?? []) as SiteChrome['sponsors'];
  const set = new Map(((settingsRes.results ?? []) as { key: string; value: string }[]).map((r) => [r.key, r.value]));
  const setting = (k: string, fallback = '') => set.get(k) ?? fallback;
  const byParent = new Map<number | null, MenuItem[]>();
  for (const p of pages) {
    const list = byParent.get(p.parent_id) ?? [];
    list.push({ id: p.id, title: p.title, path: p.path, children: [] });
    byParent.set(p.parent_id, list);
  }
  const menu = (byParent.get(null) ?? []).map((m) => ({ ...m, children: byParent.get(m.id) ?? [] }));
  return {
    menu,
    sponsors,
    notice: setting('notice'),
    contact: {
      address: setting('contact_address', 'Selinu, Engjavegi 48, 800 Selfossi'),
      phone: setting('contact_phone', '482 1189'),
      email: setting('contact_email', 'hsk@hsk.is'),
    },
    // Samfélagsmiðlar HSK (stillt í Forsíða og stillingar); röðin birtist aðeins ef einhver slóð er skráð
    social: (([['Facebook', 'facebook'], ['Instagram', 'instagram'], ['TikTok', 'tiktok'], ['YouTube', 'youtube']] as const)
      .map(([name, icon]) => ({ name, icon, url: setting('social_' + icon).trim() })))
      .filter((x) => /^https?:\/\//.test(x.url)),
  };
}

async function render(c: Context<AppEnv>, title: string, body: Child, opts: { description?: string; image?: string; status?: number; lang?: string; fresh?: boolean } = {}) {
  const ch = await chrome(c);
  // Deilimyndir þurfa fulla slóð; síður án eigin myndar fá sjálfgefnu deilimyndina
  const reqUrl = new URL(c.req.url);
  const image = new URL(opts.image || '/img/deila.jpg', reqUrl.origin).href;
  const description = opts.description || DEFAULT_DESCRIPTION;
  const pv = c.get('preview');
  const ms = c.get('masterSyn');
  const html = (
    <Layout title={title} chrome={ch} path={reqUrl.pathname} description={description} image={image} url={reqUrl.origin + reqUrl.pathname} lang={opts.lang}>
      {pv && (
        <div class="preview-bar" role="status">
          <Icon name="eye" /><p><strong>Forskoðun.</strong> Svona mun síðan líta út. Hún er ekki birt og breytingarnar eru ekki vistaðar fyrr en þú vistar í ritlinum.</p>
          {pv.editUrl && <a class="btn small ghost" href={pv.editUrl}>Til baka í ritilinn</a>}
        </div>
      )}
      {ms && !pv && (
        <div class="preview-bar" role="status">
          <Icon name="eye" /><p><strong>Master-sýn.</strong> Þú sérð viðbætur sem slökkt er á, t.d. póstlistann. Aðrir gestir sjá þær ekki.</p>
          <a class="btn small ghost" href="/stjorn">Vefumsjón</a>
        </div>
      )}
      {body}
    </Layout>
  );
  c.header('Cache-Control', pv || ms ? 'private, no-store' : opts.fresh ? 'public, max-age=0, must-revalidate' : 'public, max-age=60');
  if (pv) c.header('X-Robots-Tag', 'noindex');
  // Myndatextar úr skráasafni birtast undir myndum merktum data-cap (myndir í texta og aðalmyndir)
  const out = await withCaptions(html.toString(), async (keys) => new Map(
    (await all<{ key: string; caption: string }>(c.env.DB, `SELECT key, caption FROM media WHERE caption <> '' AND key IN (${keys.map(() => '?').join(',')})`, ...keys)).map((r) => [r.key, r.caption])));
  return c.html('<!doctype html>' + out, (opts.status ?? 200) as 200);
}

/** Síðan sem sýnir tiltekinn efnislista (t.d. fréttir eða myndasöfn): heiti og slóð eins og þau eru í Síður og valmynd */
async function modulePage(db: D1Database, module: string, fallback: { title: string; path: string }): Promise<{ title: string; path: string }> {
  const p = await one<{ title: string; path: string }>(db, "SELECT title, path FROM pages WHERE module = ? AND status = 'published' ORDER BY parent_id IS NOT NULL, sort LIMIT 1", module);
  return p ? { title: p.title, path: '/' + p.path } : fallback;
}

function pageNum(c: Context<AppEnv>) {
  return Math.max(1, parseInt(c.req.query('s') || '1', 10) || 1);
}

// Efni án innihalds (myndasafn án mynda, úrslit án töflu, skrár eða texta, skjal án skrár og texta) er falið á vefnum
// þar til efni bætist við. Það sést áfram í vefumsjón og er skráð á Yfirferð gagna.
const ALBUM_OK = (a: string) => `(coalesce(${a}.cover, '') <> '' OR EXISTS (SELECT 1 FROM photos ph WHERE ph.album_id = ${a}.id))`;
const RESULT_OK = (r: string) => `(coalesce(${r}.body, '') <> '' OR coalesce(${r}.attachment, '') <> '' OR EXISTS (SELECT 1 FROM result_entries re WHERE re.result_id = ${r}.id))`;
const DOC_OK = (d: string) => `(coalesce(${d}.file, '') <> '' OR coalesce(${d}.body, '') <> '' OR coalesce(${d}.content, '') <> '')`;

// Kafli undir Saga og viðurkenningar sem sýnir heiðursviðurkenningar úr Einstaklingaskrá
const HONORS_SLUG = 'heidursvidurkenningar-hsk';

// ---------- Forsíða ----------

app.get('/forsida-ny', (c) => c.redirect('/', 301));

// Skráning á póstlista af forsíðunni. Fer í tengiliði Samskipta undir hlutverkinu Póstlisti.
// Vélmenni (falinn reitur útfylltur eða sent innan 3 sekúndna) fá sama svar en ekkert er vistað.
// Netfang sem er þegar skráð (eða hefur afþakkað póst) breytist ekki, og svarið segir ekkert um hvort það var til.
app.post('/postlisti', async (c) => {
  const f = await c.req.formData().catch(() => null);
  const val = (k: string) => String(f?.get(k) ?? '').trim();
  const name = val('nafn').replace(/\s+/g, ' '), email = val('netfang').toLowerCase();
  const t = Number(val('t')), age = Date.now() - t;
  const done = c.redirect('/?postlisti=takk#postlisti', 303);
  if (val('vefsida') || !t || age < 3000 || age > 24 * 3600 * 1000) return done;
  if (!name || name.length > 120 || email.length > 200 || !/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(email)) return c.redirect('/?postlisti=villa#postlisti', 303);
  const db = c.env.DB;
  // Póstskráning er aðeins opin þegar kveikt er á Samskiptum í stillingum
  if (!(await siteFlags(c)).samskipti) return c.redirect('/', 303);
  // Hámark 30 skráningar á 10 mínútum, svo enginn geti fyllt tengiliðaskrána
  const recent = (await one<{ n: number }>(db, "SELECT count(*) AS n FROM contacts WHERE source = 'vefskraning' AND created_at > datetime('now', '-10 minutes')"))?.n ?? 0;
  if (recent >= 30) return done;
  await run(db, "INSERT INTO contacts (name, email, kind, source, note) SELECT ?, ?, 'postlisti', 'vefskraning', 'Skráði sig á póstlista á forsíðu' WHERE NOT EXISTS (SELECT 1 FROM contacts WHERE email = ? AND club_id IS NULL)", name, email, email);
  return done;
});

app.get('/', async (c) => {
  const db = c.env.DB;
  const s = (k: string) => getSetting(db, k, '');
  const news = await all<NewsRow & { id: number }>(db, "SELECT id, slug, title, excerpt, body, image, published_at, kind, author FROM news WHERE status = 'published' AND published_at <= datetime('now') ORDER BY published_at DESC LIMIT 7");
  // Heiti og slóðir hluta á forsíðu koma úr Síður og valmynd, svo þau breytast ef síða er endurnefnd eða færð
  const newsPage = await modulePage(db, 'news', { title: 'Fréttir', path: '/frettir' });
  const albumsPage = await modulePage(db, 'albums', { title: 'Myndir', path: '/frettir/myndir' });
  const eventsPage = await modulePage(db, 'events', { title: 'Viðburðir', path: '/vidburdir' });
  const resultsPage = await modulePage(db, 'results', { title: 'Úrslit', path: '/urslit' });
  // Stóra myndin: stillt í vefumsjón, annars nýjasta fréttin með mynd
  let hero = { title: await s('hero_title'), text: await s('hero_text'), image: await s('hero_image'), link: await s('hero_link'), button: await s('hero_button') };
  if (!hero.title) {
    const n = news.find((x) => x.image) ?? news[0];
    if (n) hero = { title: n.title, text: n.excerpt || plainText(n.body, 160), image: n.image, link: '/frett/' + n.slug, button: 'Lesa frétt' };
  }
  // Fréttir: ein aðalfrétt, tvær með lítilli mynd og þrjár eldri í lista (jafnhátt aðalfréttinni) (fréttin í stóru myndinni ekki endurtekin)
  const rest = news.filter((n) => '/frett/' + n.slug !== hero.link);
  const [lead, ...others] = rest;
  const side = others.slice(0, 2);
  const older = others.slice(2, 5);
  const events = await all<EventRow>(db, "SELECT id, kind, title, starts_at, ends_at, location, sport, image FROM events WHERE status = 'published' AND substr(coalesce(ends_at, starts_at), 1, 10) >= ? ORDER BY starts_at LIMIT 5", today());
  const results = await all<{ id: number; title: string; date: string; sport: string }>(db, `SELECT id, title, date, sport FROM results WHERE status = 'published' AND ${RESULT_OK('results')} ORDER BY date DESC LIMIT 5`);
  const postlisti = c.req.query('postlisti');
  // Póstskráningin birtist aðeins þegar kveikt er á Samskiptum (Stillingar › Vefumsjón)
  const signupOn = (await siteFlags(c)).samskipti;
  const sports = [...new Set((await all<{ sports: string }>(db, "SELECT sports FROM clubs WHERE sports <> ''")).flatMap((r) => r.sports.split(/\s*,\s*/)).filter((x) => x && x !== 'Annað'))].sort((a, b) => a.localeCompare(b, 'is'));
  const clubCount = (await one<{ n: number }>(db, 'SELECT count(*) AS n FROM clubs'))?.n ?? 0;
  // Ein mynd úr hverju af nýjustu myndasöfnunum
  const tiles = (await getSetting(db, 'home_tiles', DEFAULT_TILES)).split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((l) => l[0] && l[2]).slice(0, 6);
  const photos = await all<{ src: string; slug: string; title: string }>(db, "SELECT coalesce(nullif(a.cover, ''), (SELECT src FROM photos p WHERE p.album_id = a.id ORDER BY sort LIMIT 1)) AS src, a.slug, a.title FROM albums a ORDER BY a.date DESC, a.id DESC LIMIT 6").then((r) => r.filter((x) => x.src));

  // Auglýsingar: ein af handahófi í hverju plássi af þeim sem eru virkar í dag
  const adRows = await all<Ad & { slot: string }>(db,
    `SELECT slot, title, image, url FROM ads WHERE active = 'birt' AND image <> ''
       AND (active_from IS NULL OR active_from = '' OR active_from <= ?) AND (active_to IS NULL OR active_to = '' OR active_to >= ?)
     ORDER BY random()`, today(), today());
  const ad = (slot: string) => adRows.find((a) => a.slot === slot);

  return render(c, 'Forsíða', (
    <div class="home2">
      {hero.title && (
        <section class="h2-hero">
          {hero.image && <img src={sized(hero.image, 1280)} srcset={srcset(hero.image)} sizes="100vw" alt="" />}
          <div class="wrap h2-hero-txt">
            <div>
              <h1>{hero.title}</h1>
              {hero.text && <p>{hero.text}</p>}
              {safeHref(hero.link) && <a class="btn-hero" href={safeHref(hero.link)}>{hero.button || 'Nánar'}<Icon name="chevronRight" /></a>}
            </div>
          </div>
        </section>
      )}
      {/* Flýtileiðir undir stóru myndinni, aðeins sýndar í síma */}
      <nav class="wrap h2-quick" aria-label="Flýtileiðir">
        <a href={eventsPage.path}><Icon name="calendar" />{eventsPage.title}</a>
        <a href={resultsPage.path}><Icon name="trophy" />{resultsPage.title}</a>
        <a href="#finndu-felag"><Icon name="users" />Finndu félag</a>
      </nav>

      <div class="home2-body">
      {ad('forsida-hlid') && <aside class="ad-side" aria-label="Auglýsing"><div class="ad-side-in"><AdBanner ad={ad('forsida-hlid')!} /></div></aside>}
      {lead && (
        <section class="wrap h2-block">
          <div class="h2-head"><h2>{newsPage.title}</h2><a href={newsPage.path}>Allar fréttir</a></div>
          <div class="hn">
            <NewsCard n={lead} big />
            <div class="hn-side">
              {side.map((n) => (
                <article class="hn-row"><a href={'/frett/' + n.slug}>
                  <div class="thumb">{n.image ? <img src={n.image} alt="" loading="lazy" /> : <img class="ph" src="/img/hsk-merki.svg" alt="" />}</div>
                  <div><time datetime={n.published_at}>{dateLong(n.published_at)}</time><h3>{n.title}</h3></div>
                </a></article>
              ))}
              {older.length > 0 && (
                <div class="hn-more">
                  <h3 class="hn-more-h">Eldri fréttir</h3>
                  <ul>{older.map((n) => (
                    <li><a href={'/frett/' + n.slug}><time datetime={n.published_at}>{dateLong(n.published_at)}</time><span>{n.title}</span></a></li>
                  ))}</ul>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {ad('forsida-midja') && <div class="wrap ad-row"><AdBanner ad={ad('forsida-midja')!} /></div>}

      {signupOn && <section class="wrap h2-block" id="postlisti">
        <div class="h2-finder h2-signup">
          <div>
            <h2>Póstlisti HSK</h2>
            <p>Fáðu fréttir af mótum, viðburðum og starfi HSK í tölvupósti. Þú getur afskráð þig hvenær sem er með tengli neðst í hverjum pósti.</p>
          </div>
          {postlisti === 'takk' ? (
            <p class="form-ok" role="status"><Icon name="check" />Takk fyrir. Þú ert komin(n) á póstlista HSK.</p>
          ) : (
            <form action="/postlisti" method="post" class="filter-row h2-find" aria-label="Skráning á póstlista">
              {postlisti === 'villa' && <p class="form-error" role="alert">Athugaðu nafn og netfang og reyndu aftur.</p>}
              <FilterField id="pl-nafn" label="Nafn"><input id="pl-nafn" name="nafn" autocomplete="name" required maxlength={120} /></FilterField>
              <FilterField id="pl-netfang" label="Netfang"><input id="pl-netfang" name="netfang" type="email" autocomplete="email" required maxlength={200} /></FilterField>
              <div class="gf hp" aria-hidden="true"><label for="pl-vefsida">Vefsíða</label><input id="pl-vefsida" name="vefsida" tabindex={-1} autocomplete="off" /></div>
              <input type="hidden" name="t" value={String(Date.now())} />
              <button class="btn">Skrá mig</button>
            </form>
          )}
        </div>
      </section>}

      <section class="h2-band">
        <div class="wrap h2-two">
          <div>
            <div class="h2-head"><h2>Framundan</h2><a href={eventsPage.path}>Viðburðadagatal</a></div>
            {events.length ? (
              // Sama útlit og Nýjustu úrslit: dagsetning, íþróttagrein og heiti. Mót fá bláan dagsetningarreit, viðburðir hvítan
              <ul class="event-list">{events.map((e) => (
                <li class={'event-item' + (e.kind === 'mot' ? ' is-mot' : '')}><a href={'/vidburdur/' + e.id}>
                  <DateBox d={e.starts_at} />
                  <span class="ev-txt">
                    <span class={sportTagClass(e.sport)}>{e.sport || (e.kind === 'mot' ? 'Mót' : 'Viðburður')}</span>
                    <strong>{e.title}</strong>
                  </span>
                </a></li>
              ))}</ul>
            ) : <p class="muted">Engir viðburðir skráðir á næstunni.</p>}
          </div>
          <div>
            <div class="h2-head"><h2>Nýjustu úrslit</h2><a href={resultsPage.path}>Öll úrslit</a></div>
            <ul class="event-list">{results.map((r) => <ResultItem r={r} />)}</ul>
          </div>
        </div>
      </section>

      {ad('forsida-nedri') && <div class="wrap ad-row"><AdBanner ad={ad('forsida-nedri')!} /></div>}

      <section class="wrap h2-block">
        <div class="h2-finder" id="finndu-felag">
        <div>
          <h2>Finndu félag</h2>
          <p>{clubCount} íþrótta- og ungmennafélög á Suðurlandi eru aðilar að HSK. Leitaðu eftir nafni, íþróttagrein eða heimabyggð.</p>
        </div>
        <form action="/adildarfelog" method="get" class="filter-row h2-find" role="search" aria-label="Finndu félag">
          <FilterField id="ff-q" label="Leit"><input id="ff-q" name="q" type="search" placeholder="T.d. Hamar, sund eða Hella" /></FilterField>
          <FilterField id="ff-g" label="Íþróttagrein">
            <select id="ff-g" data-fill-q>
              <option value="">Allar greinar</option>
              {sports.map((sp) => <option value={sp}>{sp}</option>)}
            </select>
          </FilterField>
          <FilterField id="ff-s" label="Sveitarfélag">
            <select id="ff-s" data-fill-q>
              <option value="">Öll sveitarfélög</option>
              {AREAS.map((a) => <option value={a}>{a}</option>)}
            </select>
          </FilterField>
          <button class="btn">Leita</button>
        </form>
        </div>
      </section>

      {photos.length > 0 && (
        <section class="wrap h2-block">
          <div class="h2-head"><h2>{albumsPage.title}</h2><a href={albumsPage.path}>Öll myndasöfn</a></div>
          <div class="h2-photos">
            {photos.map((p) => <a href={'/album/' + p.slug} title={p.title}><img src={sized(p.src, 480)} srcset={srcset(p.src, [320, 480, 640])} sizes="(max-width: 720px) 50vw, 240px" alt="" loading="lazy" /></a>)}
          </div>
        </section>
      )}

      {tiles.length > 0 && (
        <section class="wrap h2-block h2-tiles">
          {tiles.map(([t, txt, url]) => <a href={url}><strong>{t}<Icon name="chevronRight" /></strong>{txt && <span>{txt}</span>}</a>)}
        </section>
      )}
      </div>
    </div>
  ), { description: 'Héraðssambandið Skarphéðinn (HSK) er héraðssamband íþrótta- og ungmennafélaga á Suðurlandi, stofnað 1910.' });
});

type Ad = { title: string; image: string; url: string };

/** Auglýsing: mynd með tengli, merkt sem auglýsing */
const AdBanner = ({ ad }: { ad: Ad }) => (
  <div class="ad">
    <span class="ad-label">Auglýsing</span>
    {ad.url
      ? <a href={ad.url} target="_blank" rel="noopener sponsored"><img src={sized(ad.image, 640)} srcset={srcset(ad.image, [320, 480, 640, 960])} sizes="(max-width: 720px) 100vw, 320px" alt={ad.title} loading="lazy" /></a>
      : <img src={sized(ad.image, 640)} srcset={srcset(ad.image, [320, 480, 640, 960])} sizes="(max-width: 720px) 100vw, 320px" alt={ad.title} loading="lazy" />}
  </div>
);

// ---------- Fréttir ----------

// Deilihnappar (fréttir, viðburðir, albúm, úrslit): Facebook, afrita hlekk og (í síma) deiliglugga tækisins
const ShareBar = ({ url, title }: { url: string; title: string }) => (
  <div class="share-bar" data-share-url={url} data-share-title={title}>
    <span class="share-label">Deila</span>
    <a class="share-btn fb" href={'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url)} target="_blank" rel="noopener" data-share-fb><Icon name="facebook" />Facebook</a>
    <button type="button" class="share-btn" data-share-copy><Icon name="link" /><span>Afrita hlekk</span></button>
    <button type="button" class="share-btn" data-share-native hidden><Icon name="share" />Deila…</button>
  </div>
);

app.get('/frett/:slug', async (c) => {
  const pv = previewOf(c, 'news');
  const saved = await one<NewsRow & { id: number; club_name: string | null; album_slug: string | null; ev_id: number | null; ev_title: string | null; ev_start: string | null; ev_location: string | null; ev_kind: string | null }>(c.env.DB,
    `SELECT n.*, coalesce(cm.name, cl.name) AS club_name, a.slug AS album_slug, ev.id AS ev_id, ev.title AS ev_title, ev.starts_at AS ev_start, ev.location AS ev_location, ev.kind AS ev_kind
     FROM news n LEFT JOIN clubs cl ON cl.id = n.club_id LEFT JOIN committees cm ON cm.id = n.committee_id LEFT JOIN albums a ON a.id = n.album_id AND ${ALBUM_OK('a')} LEFT JOIN events ev ON ev.id = n.event_id AND ev.status = 'published'
     WHERE ${pv ? 'n.id = ?' : "n.slug = ? AND n.status = 'published'"}`, pv ? pv.rowId ?? -1 : c.req.param('slug'));
  const n = withPreview(saved, pv);
  if (!n) return notFound(c);
  if (pv && !n.published_at) n.published_at = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const crumb = n.kind === 'frett'
    ? await modulePage(c.env.DB, 'news', { title: 'Fréttir', path: '/frettir' })
    : await modulePage(c.env.DB, 'articles', { title: 'Greinar', path: '/frettir/greinar' });
  return render(c, n.title, (
    <article class="article">
      <PageHead title={n.title} crumbs={[crumb]} kicker={n.kind === 'grein' ? 'Grein' : n.kind === 'adsend' ? 'Aðsend grein' : 'Frétt'} />
      <div class="wrap article-body reading">
        <p class="meta">
          <time datetime={n.published_at}>{dateLong(n.published_at)}</time>
          {n.author && <> · {n.author}</>}
          {n.club_name && <> · {n.club_name}</>}
        </p>
        {n.image && <figure class="lead-img"><img data-cap="" src={sized(n.image, 1280)} srcset={srcset(n.image)} sizes="(max-width: 900px) 100vw, 900px" alt="" /></figure>}
        <Prose html={n.body} />
        {n.ev_id && <a class="news-event" href={'/vidburdur/' + n.ev_id}>
          <span class="news-event-label">{n.ev_kind === 'mot' ? 'Tengt mót' : 'Tengdur viðburður'}</span>
          <strong>{n.ev_title}</strong>
          <span>{dateLong(n.ev_start)}{n.ev_location && ` · ${n.ev_location}`}</span>
        </a>}
        {n.album_slug && <p><a class="btn" href={'/album/' + n.album_slug}>Skoða myndir<Icon name="chevronRight" /></a></p>}
        <ShareBar url={new URL('/frett/' + n.slug, c.req.url).href} title={n.title} />
        <p class="back-row"><a class="back-link" href={(await modulePage(c.env.DB, 'news', { title: 'Fréttir', path: '/frettir' })).path}><Icon name="chevronLeft" />Allar fréttir</a></p>
      </div>
    </article>
  ), { description: n.excerpt || plainText(n.body, 160), image: n.image || undefined });
});

/** Leitarskilyrði: hvert orð þarf að koma fyrir í einhverjum reitanna, óháð há- og lágstöfum (líka íslenskum) */
function wordsMatch(fields: string[], term: string): [string, string[]] {
  const text = [...'ÁÐÉÍÓÚÝÞÆÖ'].reduce((sql, letter) =>
    `replace(${sql}, '${letter}', '${letter.toLowerCase()}')`, fields.map((f) => `coalesce(${f}, '')`).join(" || ' ' || "));
  const words = term.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  return [words.map(() => `instr(lower(${text}), ?) > 0`).join(' AND ') || '1', words];
}

function sectionSearch(c: Context<AppEnv>, fields: string[], where: string[], params: unknown[]) {
  const term = (c.req.query('q') ?? '').trim().slice(0, 100);
  if (term) {
    // SQLite lower() only covers ASCII. Fold the uppercase Icelandic letters first.
    const text = [...'ÁÐÉÍÓÚÝÞÆÖ'].reduce((sql, letter) =>
      `replace(${sql}, '${letter}', '${letter.toLowerCase()}')`, fields.join(" || ' ' || "));
    for (const word of term.toLowerCase().split(/\s+/)) {
      where.push(`instr(lower(${text}), ?) > 0`);
      params.push(word);
    }
  }
  return term;
}

function sectionUrl(base: string, filters: Record<string, string | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
  return query.size ? `${base}?${query}` : base;
}

function SectionSearchField({ term, placeholder }: { term: string; placeholder: string }) {
  return <>
    <FilterField id="section-search" label="Leit">
      <input id="section-search" name="q" type="search" value={term} maxlength={100} placeholder={placeholder} />
    </FilterField>
    <span class="sr" role="status" data-section-status></span>
  </>;
}

async function newsList(c: Context<AppEnv>, kind?: string | string[]) {
  const kinds = kind ? ([] as string[]).concat(kind) : [];
  const page = pageNum(c);
  const ar = c.req.query('ar');
  const year = ar && /^\d{4}$/.test(ar) ? ar : undefined;
  const where = ["status = 'published'", "published_at <= datetime('now')"];
  const params: unknown[] = [];
  if (kinds.length) { where.push(`kind IN (${kinds.map(() => '?').join(',')})`); params.push(...kinds); }
  if (year) { where.push("substr(published_at, 1, 4) = ?"); params.push(year); }
  const term = sectionSearch(c, ['title', 'excerpt', 'body', 'author'], where, params);
  const rows = await all<NewsRow>(c.env.DB, `SELECT slug, title, excerpt, body, image, published_at, kind, author FROM news WHERE ${where.join(' AND ')} ORDER BY published_at DESC LIMIT ? OFFSET ?`, ...params, PER_PAGE + 1, (page - 1) * PER_PAGE);
  const years = await all<{ y: string }>(c.env.DB, `SELECT DISTINCT substr(published_at, 1, 4) AS y FROM news WHERE status = 'published' ${kinds.length ? `AND kind IN (${kinds.map(() => '?').join(',')})` : ''} ORDER BY y DESC`, ...kinds);
  return { rows: rows.slice(0, PER_PAGE), hasNext: rows.length > PER_PAGE, page, years: years.map((y) => y.y).filter(Boolean), year, term };
}

const NewsListing = ({ data, base }: { data: Awaited<ReturnType<typeof newsList>>; base: string }) => (
  <>
    <form action={base} method="get" class="filter-row" role="search" aria-label="Leita í fréttum og greinum" data-section-search>
      <SectionSearchField term={data.term} placeholder="Titill, efni eða höfundur" />
      {data.years.length > 0 && <YearFilter id="news-year" years={data.years} year={data.year} />}
      <button class="btn">Leita</button>
    </form>
    <div id="section-results" data-count={data.rows.length}>
      {data.rows.length ? <div class="news-grid">{data.rows.map((n) => <NewsCard n={n} />)}</div> : <p class="muted">Engar fréttir fundust.</p>}
      <Pager page={data.page} hasNext={data.hasNext} base={sectionUrl(base, { ar: data.year, q: data.term })} />
    </div>
  </>
);

// ---------- Viðburðir, mót, úrslit ----------

app.get('/vidburdur/:id{[0-9]+}', async (c) => {
  const pv = previewOf(c, 'events');
  const saved = await one<EventRow & { description: string; url: string; age_groups: string; organizer: string; reg_deadline: string | null; attachment: string; club_name: string | null; fee: number }>(c.env.DB,
    "SELECT e.*, coalesce(cm.name, cl.name) AS club_name FROM events e LEFT JOIN clubs cl ON cl.id = e.club_id LEFT JOIN committees cm ON cm.id = e.committee_id WHERE e.id = ?" + (pv ? '' : " AND e.status = 'published'"), pv ? pv.rowId ?? -1 : c.req.param('id'));
  const e = withPreview(saved, pv);
  if (!e || !e.starts_at) return notFound(c);
  const results = await all<{ id: number; title: string; date: string; sport: string }>(c.env.DB, `SELECT id, title, date, sport FROM results WHERE event_id = ? AND status = 'published' AND ${RESULT_OK('results')}`, e.id);
  // Mót í mótakerfinu tengt þessu móti: lifandi úrslit og stigakeppni
  const liveMeet = (await motPublic(c.env)) ? await one<{ slug: string; name: string }>(c.env.DB, 'SELECT slug, name FROM meets WHERE event_id = ? AND published = 1', e.id) : null;
  const albums = await all<{ slug: string; title: string }>(c.env.DB, `SELECT slug, title FROM albums WHERE event_id = ? AND ${ALBUM_OK('albums')}`, e.id);
  const news = await all<{ slug: string; title: string; published_at: string }>(c.env.DB,
    "SELECT slug, title, published_at FROM news WHERE event_id = ? AND status = 'published' AND published_at <= datetime('now') ORDER BY published_at DESC LIMIT 20", e.id);
  const isMot = e.kind === 'mot';
  const multiDay = !!e.ends_at && e.ends_at.slice(0, 10) !== e.starts_at.slice(0, 10);
  const when = multiDay
    ? `${dateLong(e.starts_at)} – ${dateLong(e.ends_at!)}`
    : `${weekday(e.starts_at)} ${dateLong(e.starts_at)} ${timeOf(e.starts_at)}`;
  // Í reitnum „Hvenær“: dagsetning í einni línu og vikudagur með tíma í annarri, svo textinn brotni ekki í miðri dagsetningu
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const whenBox = multiDay
    ? <>{dateLong(e.starts_at)} –<span class="dd-sub">{dateLong(e.ends_at!)}</span></>
    : <>{dateLong(e.starts_at)}<span class="dd-sub">{cap(`${weekday(e.starts_at)} ${timeOf(e.starts_at)}`.trim())}</span></>;
  return render(c, e.title, (
    <article class="article">
      <PageHead title={e.title} crumbs={[{ title: 'Mót og úrslit', path: '/mot' }, { title: 'Mót og viðburðir', path: '/mot/dagskra' }]} kicker={isMot ? 'Mót' : 'Viðburður'} kickerMot={isMot} />
      <div class="wrap article-body wide">
        {/* Fleiri en 6 atriði: tvær jafnar raðir (4 + 3) í stað einnar fullrar og eins staks atriðis í annarri */}
        <dl class="facts-list" data-cols={[true, e.location, e.sport, e.age_groups, e.club_name || e.organizer, e.reg_deadline, e.fee > 0].filter(Boolean).length > 6 ? '4' : undefined}>
          <div><dt>Hvenær</dt><dd>{whenBox}</dd></div>
          {e.location && <div><dt>Hvar</dt><dd>{e.location}</dd></div>}
          {e.sport && <div><dt>Íþróttagrein</dt><dd>{e.sport}</dd></div>}
          {e.age_groups && <div><dt>Aldursflokkar</dt><dd>{e.age_groups}</dd></div>}
          {(e.club_name || e.organizer) && <div><dt>{isMot ? 'Mótshaldari' : 'Umsjón'}</dt><dd>{e.club_name || e.organizer}</dd></div>}
          {e.reg_deadline && <div><dt>Skráningarfrestur</dt><dd>{dateLong(e.reg_deadline)}</dd></div>}
          {e.fee > 0 && <div><dt>Þátttökugjald</dt><dd>{fmtNum(e.fee)} kr.</dd></div>}
        </dl>
        {e.image && <figure class="lead-img"><img data-cap="" src={sized(e.image, 1280)} srcset={srcset(e.image)} sizes="(max-width: 900px) 100vw, 900px" alt="" /></figure>}
        <Prose html={e.description} />
        <p class="btn-row">
          {e.url && <a class="btn" href={e.url} rel="noopener">Skráning og nánari upplýsingar</a>}
          {safeHref(e.attachment) && <a class={e.url ? 'btn ghost' : 'btn'} href={safeHref(e.attachment)}><Icon name="file" />{isMot ? 'Boðsbréf og reglugerð' : 'Fylgiskjal'}</a>}
          <a class="btn ghost" href={`/vidburdur/${e.id}.ics`}><Icon name="calendar" />Bæta í dagatal</a>
        </p>
        {liveMeet && <p><a class="btn ghost" href={`/mot/beint/${liveMeet.slug}`}><Icon name="trophy" />Lifandi úrslit og stigakeppni</a></p>}
        {results.length > 0 && <><h2>Úrslit</h2><ul class="event-list">{results.map((r) => <ResultItem r={r} />)}</ul></>}
        {news.length > 0 && <><h2>Fréttir um mótið</h2><ul class="event-news">{news.map((n) => <li><a href={'/frett/' + n.slug}>{n.title}</a> <span class="muted">{dateLong(n.published_at)}</span></li>)}</ul></>}
        {albums.length > 0 && <><h2>Myndir</h2><ul>{albums.map((a) => <li><a href={'/album/' + a.slug}>{a.title}</a></li>)}</ul></>}
        <ShareBar url={new URL('/vidburdur/' + e.id, c.req.url).href} title={e.title} />
        <p class="back-row"><a class="back-link" href="/mot/dagskra"><Icon name="chevronLeft" />Öll mót og viðburðir</a></p>
      </div>
    </article>
  ), { description: plainText(e.description, 160) || `${e.title}, ${when}`, image: e.image || undefined });
});

function icsDate(d: string) {
  if (d.length <= 10) return `;VALUE=DATE:${d.replace(/-/g, '')}`;
  return ':' + d.replace(' ', 'T').replace(/[-:]/g, '').slice(0, 15) + 'Z';
}
function icsEscape(s: string) {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}
function icsEvent(site: string, e: EventRow & { description?: string }) {
  return [
    'BEGIN:VEVENT', `UID:hsk-${e.id}@hsk.is`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART${icsDate(e.starts_at)}`, ...(e.ends_at ? [`DTEND${icsDate(e.ends_at)}`] : []),
    `SUMMARY:${icsEscape(e.title)}`, ...(e.location ? [`LOCATION:${icsEscape(e.location)}`] : []),
    `URL:${site}/vidburdur/${e.id}`, ...(e.description ? [`DESCRIPTION:${icsEscape(plainText(e.description, 500))}`] : []), 'END:VEVENT',
  ];
}
function ics(lines: string[]) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HSK//Vefur//IS', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:HSK', ...lines, 'END:VCALENDAR'].join('\r\n');
}
app.get('/vidburdur/:id{[0-9]+\\.ics}', async (c) => {
  const id = parseInt(c.req.param('id'), 10);
  const e = await one<EventRow & { description: string }>(c.env.DB, "SELECT * FROM events WHERE id = ? AND status = 'published'", id);
  if (!e) return notFound(c);
  return c.body(ics(icsEvent(c.env.SITE_URL, e)), 200, { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': `attachment; filename="hsk-${id}.ics"` });
});
app.get('/dagatal.ics', async (c) => {
  const rows = await all<EventRow & { description: string }>(c.env.DB, "SELECT * FROM events WHERE status = 'published' AND starts_at >= date('now', '-60 days') ORDER BY starts_at");
  return c.body(ics(rows.flatMap((e) => icsEvent(c.env.SITE_URL, e))), 200, { 'content-type': 'text/calendar; charset=utf-8' });
});

async function eventList(c: Context<AppEnv>, fixed: 'vidburdur' | 'mot' | null) {
  const t = c.req.query('tegund');
  const kind = fixed ?? (t === 'mot' || t === 'vidburdur' ? t : null);
  const past = c.req.query('lidid') === '1';
  const sport = c.req.query('grein') || '';
  const where = ["status = 'published'", past ? "substr(coalesce(ends_at, starts_at), 1, 10) < ?" : "substr(coalesce(ends_at, starts_at), 1, 10) >= ?"];
  const params: unknown[] = [today()];
  if (kind) { where.push('kind = ?'); params.push(kind); }
  if (sport) { where.push('sport = ?'); params.push(sport); }
  const term = sectionSearch(c, ['title', 'description', 'sport', 'location', 'organizer'], where, params);
  const rows = await all<EventRow>(c.env.DB, `SELECT id, kind, title, starts_at, ends_at, location, sport, image FROM events WHERE ${where.join(' AND ')} ORDER BY starts_at ${past ? 'DESC' : 'ASC'} LIMIT 200`, ...params);
  const sports = await all<{ sport: string }>(c.env.DB, `SELECT DISTINCT sport FROM events WHERE sport != '' ${kind ? 'AND kind = ?' : ''} ORDER BY sport`, ...(kind ? [kind] : []));
  return { rows, past, sport, kind, fixed: !!fixed, sports: sports.map((s) => s.sport), term };
}

const EventListing = ({ data, base }: { data: Awaited<ReturnType<typeof eventList>>; base: string }) => {
  const groups = new Map<string, EventRow[]>();
  for (const e of data.rows) {
    const k = monthYear(e.starts_at);
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  return (
    <>
      <form action={base} method="get" class="filter-row" role="search" aria-label="Leita að mótum og viðburðum" data-section-search>
        <SectionSearchField term={data.term} placeholder="Heiti, íþróttagrein eða staður" />
        <FilterField id="event-period" label="Tímabil">
          <select id="event-period" name="lidid">
            <option value="">Framundan</option>
            <option value="1" selected={data.past}>Liðið</option>
          </select>
        </FilterField>
        {!data.fixed && (
          <FilterField id="event-kind" label="Tegund">
            <select id="event-kind" name="tegund">
              <option value="">Allar tegundir</option>
              <option value="mot" selected={data.kind === 'mot'}>Mót</option>
              <option value="vidburdur" selected={data.kind === 'vidburdur'}>Viðburðir</option>
            </select>
          </FilterField>
        )}
        <FilterField id="grein" label="Íþróttagrein">
          <select id="grein" name="grein" data-refresh-options>
            <option value="">Allar greinar</option>
            {data.sport && !data.sports.includes(data.sport) && <option value={data.sport} selected>{data.sport}</option>}
            {data.sports.map((s) => <option value={s} selected={s === data.sport}>{s}</option>)}
          </select>
        </FilterField>
        <a class="ics-link" href="/dagatal.ics"><Icon name="calendar" />Bæta við dagatali</a>
        <button class="btn">Leita</button>
      </form>
      <div id="section-results" data-count={data.rows.length}>
        {data.rows.length === 0 && <p class="muted">{data.term ? 'Engin mót eða viðburðir fundust.' : 'Ekkert skráð.'}</p>}
        {[...groups].map(([month, list]) => (
          <section class="month-group">
            <h2>{month}</h2>
            <ul class="event-list wide">{list.map((e) => <EventItem e={e} />)}</ul>
          </section>
        ))}
      </div>
    </>
  );
};

app.get('/urslit/:id{[0-9]+}', async (c) => {
  const pv = previewOf(c, 'results');
  const r = withPreview(await one<{ id: number; title: string; date: string; sport: string; body: string; attachment: string; event_id: number | null }>(c.env.DB,
    pv ? 'SELECT * FROM results WHERE id = ?' : `SELECT * FROM results WHERE id = ? AND status = 'published' AND ${RESULT_OK('results')}`, pv ? pv.rowId ?? -1 : c.req.param('id')), pv);
  if (!r) return notFound(c);
  const names = await all<{ name: string; name_key: string }>(c.env.DB, `SELECT DISTINCT name, name_key FROM result_entries WHERE result_id = ? AND kind = 'person' AND name_key NOT IN ${HIDDEN_KEYS}`, r.id);
  const keyOf = new Map(names.map((n) => [n.name, n.name_key]));
  const body = linkNames(r.body, names.map((n) => n.name), (n) => `/mot/keppendur/${keyOf.get(n) ?? nameKey(n)}`);
  return render(c, r.title, (
    <article class="article">
      <PageHead title={r.title} crumbs={[{ title: 'Úrslit', path: '/mot/urslit' }]} kicker="Úrslit" />
      <div class="wrap article-body wide">
        <p class="meta">{dateLong(r.date)}{r.sport && <> · {r.sport}</>}{r.event_id && <> · <a href={'/vidburdur/' + r.event_id}>Um mótið</a></>}</p>
        {names.length > 0 && <p class="help-line">Smelltu á nafn keppanda til að sjá öll úrslit hans á mótum HSK.</p>}
        <div class="table-wrap"><Prose html={body} /></div>
        {safeHref(r.attachment) && <p><a class="btn ghost" href={safeHref(r.attachment)}><Icon name="file" />{r.body.includes('class="urslit"') ? 'Upprunalega skjalið' : 'Úrslit í skjali'}</a></p>}
        <ShareBar url={new URL('/urslit/' + r.id, c.req.url).href} title={r.title} />
      </div>
    </article>
  ), { description: `Úrslit: ${r.title}, ${dateLong(r.date)}${r.sport ? ` · ${r.sport}` : ''}` });
});

// ---------- Skjal: texti fundargerðar eða annars skjals á vefnum ----------
// Opnast í glugga í skjalalistanum (?brot=1 skilar aðeins textanum) eða sem sérsíða með deilitengli.
const DOC_CATS: Record<string, string> = { fundargerd: 'Fundargerð', arsskyrsla: 'Ársskýrsla', arsreikningur: 'Ársreikningur', log: 'Lög og reglugerðir', eydublad: 'Eyðublað', aaetlun: 'Stefna eða áætlun', met: 'Metaskrá', annad: 'Skjal' };
const fileKind = (f: string) => /\.pdf$/i.test(f) ? 'PDF' : /\.docx?$/i.test(f) ? 'Word' : /\.xlsx?$/i.test(f) ? 'Excel' : 'skjal';

// Gluggi sem skjöl opnast í (public/js/site.js): fundargerðir og þingskjöl
const DocDialog = () => (
  <dialog class="doc-dialog" data-doc-dialog aria-labelledby="doc-dialog-title">
    <div class="doc-dialog-head">
      <h2 id="doc-dialog-title" data-doc-dialog-title></h2>
      <a class="btn ghost small" href="#" target="_blank" data-doc-dialog-page>Opna sem síðu</a>
      <button type="button" class="btn ghost small" data-doc-dialog-close aria-label="Loka"><Icon name="close" /></button>
    </div>
    <div class="doc-dialog-body" data-doc-dialog-body tabindex={-1}></div>
  </dialog>
);

// Tengill á skjal: texti opnast í glugganum, PDF í glugga vafrans (nema í síma), annað er sótt
const DocLink = ({ page, file, title, icon }: { page: string | null; file: string; title: string; icon?: boolean }) => {
  const ic = icon ? <Icon name="file" /> : null;
  if (page) return <a href={page} data-doc-open={page + '?brot=1'} data-doc-title={title}>{ic}{title}</a>;
  if (/\.pdf$/i.test(file)) return <a href={file} data-doc-pdf={file} data-doc-title={title}>{ic}{title}</a>;
  return <a href={file}>{ic}{title}</a>;
};

app.get('/skjal/:id{[0-9]+}', async (c) => {
  const d = await one<{ id: number; title: string; category: string; date: string; file: string; body: string; content: string }>(c.env.DB,
    'SELECT id, title, category, date, file, body, content FROM documents WHERE id = ?', c.req.param('id'));
  if (!d) return notFound(c);
  if (!d.content) return d.file ? c.redirect(d.file, 302) : notFound(c);
  const download = safeHref(d.file) ? <a class="btn ghost" href={safeHref(d.file)} download><Icon name="download" />Sækja frumskjal ({fileKind(d.file)})</a> : null;
  if (c.req.query('brot') === '1') {
    c.header('Cache-Control', 'no-store');
    return c.html((<div class="doc-view"><Prose html={d.content} />{download && <p class="doc-actions">{download}</p>}</div>).toString());
  }
  const list = (await modulePage(c.env.DB, 'documents', { title: 'Fundargerðir og skjöl', path: '/um-hsk/fundargerdir' }));
  return render(c, d.title, (
    <article class="article">
      <PageHead title={d.title} crumbs={[{ title: list.title, path: list.path }]} kicker={DOC_CATS[d.category] ?? 'Skjal'} />
      <div class="wrap article-body reading">
        <p class="meta">{dateLong(d.date)}</p>
        <div class="doc-view table-wrap"><Prose html={d.content} /></div>
        {download && <p class="doc-actions">{download}</p>}
        <ShareBar url={new URL('/skjal/' + d.id, c.req.url).href} title={d.title} />
        <p class="back-row"><a class="back-link" href={list.path}><Icon name="chevronLeft" />Allar fundargerðir og skjöl</a></p>
      </div>
    </article>
  ), { description: `${DOC_CATS[d.category] ?? 'Skjal'}: ${d.title}, ${dateLong(d.date)}` });
});

// Þingskjal af héraðsþingi: texti Word- og Excel-skjala, birtur í glugga eða sem síða
app.get('/thingskjal/:id{[0-9]+}', async (c) => {
  const d = await one<{ id: number; title: string; file: string; content: string; atitle: string; slug: string; date: string | null; status: string }>(c.env.DB,
    'SELECT d.id, d.title, d.file, d.content, a.title AS atitle, a.slug, a.date, a.status FROM assembly_docs d JOIN assemblies a ON a.id = d.assembly_id WHERE d.id = ?', c.req.param('id'));
  if (!d || d.status !== 'published') return notFound(c);
  if (!d.content) return c.redirect(d.file, 302);
  const download = <a class="btn ghost" href={safeHref(d.file)} download><Icon name="download" />Sækja frumskjal ({fileKind(d.file)})</a>;
  if (c.req.query('brot') === '1') {
    c.header('Cache-Control', 'no-store');
    return c.html((<div class="doc-view"><Prose html={d.content} /><p class="doc-actions">{download}</p></div>).toString());
  }
  const list = await modulePage(c.env.DB, 'assemblies', { title: 'Héraðsþing', path: '/um-hsk/heradsthing' });
  return render(c, d.title, (
    <article class="article">
      <PageHead title={d.title} crumbs={[{ title: list.title, path: list.path }]} kicker={d.atitle} />
      <div class="wrap article-body reading">
        {d.date && <p class="meta">{dateLong(d.date)}</p>}
        <div class="doc-view table-wrap"><Prose html={d.content} /></div>
        <p class="doc-actions">{download}</p>
        <ShareBar url={new URL('/thingskjal/' + d.id, c.req.url).href} title={d.title} />
        <p class="back-row"><a class="back-link" href={list.path + '#' + d.slug}><Icon name="chevronLeft" />Öll þinggögn</a></p>
      </div>
    </article>
  ), { description: `${d.atitle}: ${d.title}` });
});

// ---------- Keppendur: öll úrslit eins keppanda ----------

type EntryRow = { result_id: number; kind: string; heading: string; place: number | null; name: string; name_key: string; partner: string; club: string; club_id: number | null; opp_club_id: number | null; perf: string; born: number | null; title: string; date: string; sport: string; club_name: string | null; club_slug: string | null };
const ENTRY_SQL = `SELECT e.*, r.title, r.date, r.sport, cl.name AS club_name, cl.slug AS club_slug FROM result_entries e
  JOIN results r ON r.id = e.result_id AND r.status = 'published' LEFT JOIN clubs cl ON cl.id = e.club_id`;

const Place = ({ p }: { p: number | null }) => p ? <span class={`place${p <= 3 ? ' p' + p : ''}`}>{p}.</span> : <span class="muted">–</span>;

app.get('/mot/keppendur', async (c) => {
  const q = (c.req.query('q') || '').trim().slice(0, 80);
  const key = nameKey(q);
  const rows = q.length >= 2
    ? await all<{ name: string; name_key: string; n: number; first: string; last: string; sports: string; clubs: string }>(c.env.DB,
      `SELECT coalesce((SELECT nullif(o.display_name, '') FROM athlete_overrides o WHERE o.name_key = e.name_key), max(e.name)) AS name, e.name_key, count(*) AS n, min(r.date) AS first, max(r.date) AS last, group_concat(DISTINCT r.sport) AS sports, coalesce((SELECT oc.name FROM athlete_overrides o JOIN clubs oc ON oc.id = o.club_id WHERE o.name_key = e.name_key), group_concat(DISTINCT cl.name)) AS clubs
       FROM result_entries e JOIN results r ON r.id = e.result_id AND r.status = 'published' LEFT JOIN clubs cl ON cl.id = e.club_id
       WHERE e.kind = 'person' AND e.name_key LIKE ? AND e.name_key NOT IN ${HIDDEN_KEYS} GROUP BY e.name_key ORDER BY (e.name_key LIKE ?) DESC, n DESC LIMIT 60`, `%${key.replace(/-/g, '%')}%`, `${key}%`)
    : await all<{ name: string; name_key: string; n: number; first: string; last: string; sports: string; clubs: string }>(c.env.DB,
      `SELECT coalesce((SELECT nullif(o.display_name, '') FROM athlete_overrides o WHERE o.name_key = e.name_key), max(e.name)) AS name, e.name_key, count(*) AS n, min(r.date) AS first, max(r.date) AS last, group_concat(DISTINCT r.sport) AS sports, coalesce((SELECT oc.name FROM athlete_overrides o JOIN clubs oc ON oc.id = o.club_id WHERE o.name_key = e.name_key), group_concat(DISTINCT cl.name)) AS clubs
       FROM result_entries e JOIN results r ON r.id = e.result_id AND r.status = 'published' LEFT JOIN clubs cl ON cl.id = e.club_id
       WHERE e.kind = 'person' AND r.date >= date('now', '-1 year') AND e.name_key NOT IN ${HIDDEN_KEYS} GROUP BY e.name_key ORDER BY max(r.date) DESC, n DESC LIMIT 30`);
  const total = (await one<{ n: number }>(c.env.DB, `SELECT count(DISTINCT name_key) AS n FROM result_entries WHERE kind = 'person' AND name_key NOT IN ${HIDDEN_KEYS}`))?.n ?? 0;
  return render(c, 'Keppendur', (
    <>
      <PageHead title="Keppendur" crumbs={[{ title: 'Úrslit', path: '/mot/urslit' }]} lead={`Leitaðu að keppanda og sjáðu öll úrslit hans á mótum HSK. ${fmtNum(total)} keppendur eru skráðir í úrslitum.`} />
      <div class="wrap block">
        <form action="/mot/keppendur" method="get" class="filter-row search-big" role="search" aria-label="Leita að keppanda">
          <FilterField id="q" label="Nafn keppanda"><input id="q" name="q" type="search" value={q} placeholder="T.d. Guðrún Jónsdóttir" autofocus /></FilterField>
          <button class="btn">Leita</button>
        </form>
        {!q && rows.length > 0 && <h2>Kepptu á síðasta ári</h2>}
        {q && rows.length === 0 && <p class="muted">Enginn keppandi fannst með þessu nafni.</p>}
        <ul class="athlete-list">
          {rows.map((a) => (
            <li><a href={`/mot/keppendur/${a.name_key}`}><strong>{a.name}</strong>
              <span>{[a.clubs?.split(',').slice(0, 2).join(', '), a.sports?.split(',').slice(0, 3).join(', ')].filter(Boolean).join(' · ')}</span>
              <small>{a.n} {a.n === 1 ? 'úrslit' : 'úrslit'} · {a.first.slice(0, 4) === a.last.slice(0, 4) ? a.first.slice(0, 4) : `${a.first.slice(0, 4)}–${a.last.slice(0, 4)}`}</small></a></li>
          ))}
        </ul>
      </div>
    </>
  ));
});

app.get('/mot/keppendur/:key', async (c) => {
  const key = c.req.param('key');
  // Leiðréttingar úr vefumsjón: sameinuð nafnamynd vísar á réttan keppanda, falinn keppandi hefur enga síðu
  const over = await getOverride(c.env.DB, key);
  if (over?.merge_into) return c.redirect(`/mot/keppendur/${over.merge_into}`, 301);
  if (over?.hidden) return notFound(c);
  const keys = new Set([key, ...(await mergedFrom(c.env.DB, key))]);
  const rows = await all<EntryRow>(c.env.DB, `${ENTRY_SQL} WHERE e.name_key = ? AND e.kind = 'person' ORDER BY r.date DESC, e.result_id, e.sort`, key);
  // HSK met keppandans (úr metaskrá): nafnið þarf að standa eitt og sér í reitnum um keppanda
  const records = (await catalogueRows(c.env)).filter((r) => r.athlete && athleteParts(r.athlete).some((p) => typeof p !== 'string' && keys.has(p.key)));
  if (!rows.length && !records.length) return notFound(c);
  const recordName = records.length ? (athleteParts(records[0].athlete!).find((p) => typeof p !== 'string' && keys.has(p.key)) as { name: string }).name : '';
  const name = over?.display_name || rows[0]?.name || recordName;
  const fixedClub = over?.club_id ? await one<{ slug: string; name: string }>(c.env.DB, 'SELECT slug, name FROM clubs WHERE id = ?', over.club_id) : null;
  const clubs = fixedClub ? [[fixedClub.slug, fixedClub.name] as [string, string]] : [...new Map(rows.filter((r) => r.club_slug).map((r) => [r.club_slug!, r.club_name!])).entries()];
  const born = [...new Set(rows.map((r) => r.born).filter((b): b is number => !!b))].sort();
  const sports = [...new Set(rows.map((r) => r.sport).filter(Boolean))];
  const medals = [1, 2, 3].map((p) => rows.filter((r) => r.place === p).length);
  const meets = new Set(rows.map((r) => r.result_id)).size;
  const years = [...new Set(rows.map((r) => r.date.slice(0, 4)))];
  return render(c, name, (
    <>
      <PageHead title={name} crumbs={[{ title: 'Úrslit', path: '/mot/urslit' }, { title: 'Keppendur', path: '/mot/keppendur' }]} kicker="Keppandi" />
      <div class="wrap block athlete">
        <dl class="athlete-facts">
          {clubs.length > 0 && <div><dt>{clubs.length === 1 ? 'Félag' : 'Félög'}</dt><dd>{clubs.map(([slug, n], i) => <>{i > 0 && ', '}<a href={`/felag/${slug}`}>{n}</a></>)}</dd></div>}
          {born.length > 0 && <div><dt>Fæðingarár</dt><dd>{born.join(', ')}</dd></div>}
          {sports.length > 0 && <div><dt>Greinar</dt><dd>{sports.join(', ')}</dd></div>}
          {meets > 0 && <div><dt>Mót</dt><dd>{meets}</dd></div>}
          {medals.some(Boolean) && <div><dt>Verðlaunasæti</dt><dd class="medals">{medals.map((m, i) => m > 0 && <span class={`place p${i + 1}`} title={`${i + 1}. sæti`}>{i + 1}. sæti × {m}</span>)}</dd></div>}
        </dl>
        {born.length > 1 && <p class="help-line">Fleiri en einn keppandi kann að bera þetta nafn. Fæðingarárin hér að ofan sjást í úrslitunum.</p>}
        <ShareBar url={new URL(new URL(c.req.url).pathname, c.req.url).href} title={name} />
        {records.length > 0 && (
          <section class="athlete-records">
            <h2>HSK met</h2>
            <div class="table-scroll"><table class="tbl">
              <thead><tr><th>Grein</th><th>Árangur</th><th>Flokkur</th><th>Dagsetning</th></tr></thead>
              <tbody>{records.map((r) => <tr><td>{r.event}</td><td><strong>{r.result}</strong></td><td>{[...r.categories, ...r.groups].join(', ')}</td><td>{r.date}</td></tr>)}</tbody>
            </table></div>
            <p class="help-line"><a href="/mot/hsk-met">Öll HSK met</a></p>
          </section>
        )}
        {rows.length > 0 && <h2>Úrslit á mótum HSK</h2>}
        {years.map((y) => (
          <section class="athlete-year">
            <h3>{y}</h3>
            <div class="table-scroll"><table class="tbl athlete-results">
              <thead><tr><th>Mót</th><th>Grein / flokkur</th><th>Sæti</th><th>Árangur</th><th>Félag</th></tr></thead>
              <tbody>{rows.filter((r) => r.date.startsWith(y)).map((r) => (
                <tr>
                  <td><a href={`/urslit/${r.result_id}`}>{r.title}</a><small>{dateLong(r.date)}</small></td>
                  <td>{r.heading}{r.partner && <small>með {r.partner}</small>}</td>
                  <td data-label="Sæti"><Place p={r.place} /></td>
                  <td data-label="Árangur">{r.perf}</td>
                  <td data-label="Félag">{r.club_slug ? <a href={`/felag/${r.club_slug}`}>{r.club}</a> : r.club}</td>
                </tr>
              ))}</tbody>
            </table></div>
          </section>
        ))}
        {rows.length > 0 && <p class="help-line">Úrslitin eru lesin sjálfkrafa úr úrslitaskjölum mótanna. Ef eitthvað er rangt má hafa samband við skrifstofu HSK.</p>}
      </div>
    </>
  ), { description: meets ? `Úrslit ${name} á mótum HSK: ${meets} mót${sports.length ? ' í ' + sports.join(', ') : ''}.` : `HSK met ${name}: ${records.length} met.` });
});

/** HSK met í töflu; nöfn keppenda tengjast keppandasíðum */
const RecordTable = ({ rows }: { rows: RecordResult[] }) => (
  <div class="table-scroll"><table class="tbl" data-no-sort>
    <thead><tr><th>Grein</th><th>Árangur</th><th>Keppandi</th><th>Flokkur</th><th>Dagsetning</th></tr></thead>
    <tbody>{rows.map((r) => (
      <tr><td>{r.event}</td><td data-label="Árangur"><strong>{r.result}</strong></td>
        <td data-label="Keppandi">{athleteParts(r.athlete).map((p) => typeof p === 'string' ? p : <a href={`/mot/keppendur/${p.key}`}>{p.name}</a>)}</td>
        <td data-label="Flokkur">{[...r.categories, ...r.groups].join(', ')}</td><td data-label="Dagsetning">{r.date}</td></tr>
    ))}</tbody>
  </table></div>
);

type ClubHead = { id: number; name: string; slug: string; logo: string };
const clubBySlug = (c: Context<AppEnv>) => one<ClubHead>(c.env.DB, 'SELECT id, name, slug, logo FROM clubs WHERE slug = ?', c.req.param('slug'));

app.get('/felag/:slug/keppendur', async (c) => {
  const f = await clubBySlug(c);
  if (!f) return notFound(c);
  const rows = await clubAthletes(c.env.DB, f.id);
  return render(c, `Keppendur – ${f.name}`, (
    <>
      <PageHead title={`Keppendur: ${f.name}`} crumbs={[{ title: 'Aðildarfélög', path: '/adildarfelog' }, { title: f.name, path: `/felag/${f.slug}` }]}
        lead={`${fmtNum(rows.length)} ${rows.length % 10 === 1 && rows.length % 100 !== 11 ? 'keppandi' : 'keppendur'} sem hafa keppt fyrir félagið á mótum HSK, flest mót fyrst.`} />
      <div class="wrap block">
        {rows.length === 0 ? <p class="muted">Engir keppendur fundust fyrir félagið.</p> : <>
          <div class="filter-row" role="search" aria-label="Leita að keppanda">
            <FilterField id="kepp-leit" label="Leit"><input id="kepp-leit" type="search" placeholder="Nafn keppanda" data-filter=".club-athlete-table tbody tr" data-empty="#kepp-tomt" /></FilterField>
          </div>
          <p id="kepp-tomt" class="filter-empty" hidden>Enginn keppandi fannst.</p>
          <div class="table-scroll"><table class="tbl club-athlete-table">
            <thead><tr><th>Nafn</th><th class="num">Mót</th><th class="num">1. sæti</th><th>Greinar</th><th>Ár</th></tr></thead>
            <tbody>{rows.map((a) => (
              <tr data-text={a.name.toLowerCase()}><td><a href={`/mot/keppendur/${a.key}`}>{a.name}</a></td><td class="num" data-label="Mót">{a.meets}</td>
                <td class="num" data-label="1. sæti">{a.gold || ''}</td><td data-label="Greinar">{(a.sports ?? '').split(',').join(', ')}</td>
                <td data-label="Ár">{a.first.slice(0, 4) === a.last.slice(0, 4) ? a.first.slice(0, 4) : `${a.first.slice(0, 4)}–${a.last.slice(0, 4)}`}</td></tr>
            ))}</tbody>
          </table></div>
        </>}
        <p class="help-line">Keppendur eru lesnir úr úrslitum mótanna. Keppandi sem hefur keppt fyrir fleiri en eitt félag birtist hjá þeim öllum.</p>
      </div>
    </>
  ), { description: `Keppendur ${f.name} á mótum HSK.`, image: f.logo ? new URL(f.logo, c.req.url).href : undefined });
});

app.get('/felag/:slug/met', async (c) => {
  const f = await clubBySlug(c);
  if (!f) return notFound(c);
  const rows = await clubRecords(c.env, f.id);
  return render(c, `HSK met – ${f.name}`, (
    <>
      <PageHead title={`HSK met: ${f.name}`} crumbs={[{ title: 'Aðildarfélög', path: '/adildarfelog' }, { title: f.name, path: `/felag/${f.slug}` }]}
        lead={`${fmtNum(rows.length)} HSK met sem keppendur félagsins eiga, nýjustu fyrst.`} />
      <div class="wrap block">
        {rows.length === 0 ? <p class="muted">Keppendur félagsins eiga engin HSK met.</p> : <RecordTable rows={rows} />}
        <p class="help-line">Met eru tengd félagi í gegnum keppandann: keppandi sem hefur keppt fyrir félagið á mótum HSK. <a href="/mot/hsk-met">Öll HSK met</a></p>
      </div>
    </>
  ), { description: `HSK met sem keppendur ${f.name} eiga.`, image: f.logo ? new URL(f.logo, c.req.url).href : undefined });
});

app.get('/felag/:slug/urslit', async (c) => {
  const f = await one<{ id: number; name: string; slug: string; logo: string }>(c.env.DB, 'SELECT id, name, slug, logo FROM clubs WHERE slug = ?', c.req.param('slug'));
  if (!f) return notFound(c);
  const sport = c.req.query('grein') || '';
  const rows = await all<EntryRow>(c.env.DB, `${ENTRY_SQL} WHERE (e.club_id = ? OR e.opp_club_id = ?)${sport ? ' AND r.sport = ?' : ''} ORDER BY r.date DESC, e.result_id, e.sort LIMIT 1500`, ...(sport ? [f.id, f.id, sport] : [f.id, f.id]));
  const sports = await clubResultSports(c.env.DB, f.id);
  const hidden = await hiddenKeys(c.env.DB);
  const byResult = new Map<number, EntryRow[]>();
  for (const r of rows) byResult.set(r.result_id, [...(byResult.get(r.result_id) ?? []), r]);
  return render(c, `Úrslit – ${f.name}`, (
    <>
      <PageHead title={`Úrslit: ${f.name}`} crumbs={[{ title: 'Aðildarfélög', path: '/adildarfelog' }, { title: f.name, path: `/felag/${f.slug}` }]} />
      <div class="wrap block">
        {sports.length > 1 && (
          <nav class="chip-row" aria-label="Íþróttagreinar">
            <a class={!sport ? 'chip on' : 'chip'} href={`/felag/${f.slug}/urslit`}>Allar greinar</a>
            {sports.map((s) => <a class={s.sport === sport ? 'chip on' : 'chip'} href={`/felag/${f.slug}/urslit?grein=${encodeURIComponent(s.sport)}`}>{s.sport}</a>)}
          </nav>
        )}
        {rows.length === 0 && <p class="muted">Engin úrslit fundust fyrir félagið.</p>}
        {[...byResult].map(([id, list]) => (
          <section class="club-result">
            <h2><a href={`/urslit/${id}`}>{list[0].title}</a> <small>{dateLong(list[0].date)}</small></h2>
            <div class="table-scroll"><table class="tbl">
              <thead><tr><th>Grein / flokkur</th><th>Sæti</th><th>Keppandi / lið</th><th>Árangur</th></tr></thead>
              <tbody>{list.map((r) => (
                <tr><td>{r.heading}</td><td><Place p={r.place} /></td>
                  <td>{r.kind === 'person' && !hidden.has(r.name_key) ? <a href={`/mot/keppendur/${r.name_key}`}>{r.name}</a> : r.name}</td><td>{r.perf}</td></tr>
              ))}</tbody>
            </table></div>
          </section>
        ))}
      </div>
    </>
  ), { image: f.logo || undefined });
});

async function resultList(c: Context<AppEnv>) {
  const sport = c.req.query('grein') || '';
  const years = (await all<{ y: string }>(c.env.DB, "SELECT DISTINCT substr(date, 1, 4) AS y FROM results WHERE status = 'published' ORDER BY y DESC")).map((y) => y.y);
  // Sjálfgefið nýjasta árið; „oll“ sýnir öll ár
  const year = c.req.query('ar') || (sport ? 'oll' : years[0] || 'oll');
  const where = ["status = 'published'", RESULT_OK('results')];
  const params: unknown[] = [];
  if (sport) { where.push('sport = ?'); params.push(sport); }
  if (/^\d{4}$/.test(year)) { where.push('substr(date, 1, 4) = ?'); params.push(year); }
  const term = sectionSearch(c, ['title', 'sport', 'body'], where, params);
  const rows = await all<{ id: number; title: string; date: string; sport: string }>(c.env.DB, `SELECT id, title, date, sport FROM results WHERE ${where.join(' AND ')} ORDER BY date DESC LIMIT 300`, ...params);
  const sports = (await all<{ sport: string }>(c.env.DB, "SELECT DISTINCT sport FROM results WHERE sport != '' ORDER BY sport")).map((s) => s.sport);
  return { rows, sport, year, sports, years, term };
}

// ---------- Félög, myndir ----------

// Fólk í stjórn eða nefnd: spjald á mann með stöðu, nafni og tengiupplýsingum
const BoardCards = ({ members }: { members: BoardMember[] }) => (
  <ul class="board-list">
    {members.map((m) => (
      <li>
        <span class="board-role-tag">{m.role}</span>
        <strong>{m.name}</strong>
        {m.address && <span>{m.address}</span>}
        {(m.phone || m.email) && <span class="contact-lines"><Phone value={m.phone} /><Email value={m.email} /></span>}
      </li>
    ))}
  </ul>
);
// Varastjórn og varamenn alltaf aðskilin frá aðalstjórn, undir eigin fyrirsögn
const ALT_ROLES = ['Varastjórn', 'Varamaður'];
const BoardList = ({ members }: { members: BoardMember[] }) => {
  const main = members.filter((m) => !ALT_ROLES.includes(m.role));
  const alt = members.filter((m) => ALT_ROLES.includes(m.role));
  return (
    <>
      {main.length > 0 && <BoardCards members={main} />}
      {alt.length > 0 && (
        <div class="board-alt">
          <h3>{alt.every((m) => m.role === 'Varastjórn') ? 'Varastjórn' : 'Varamenn'}</h3>
          <BoardCards members={alt} />
        </div>
      )}
    </>
  );
};

app.get('/felag/:slug', async (c) => {
  const f = await one<{ id: number; name: string; logo: string; sports: string; area: string; email: string; phone: string; website: string; facebook: string; instagram: string; tiktok: string; youtube: string; kennitala: string; description: string; board: string }>(c.env.DB,
    previewOf(c, 'clubs') ? 'SELECT * FROM clubs WHERE id = ?' : 'SELECT * FROM clubs WHERE slug = ?', previewOf(c, 'clubs') ? previewOf(c, 'clubs')!.rowId ?? -1 : c.req.param('slug'));
  if (f && previewOf(c, 'clubs')) Object.assign(f, previewOf(c, 'clubs')!.data);
  if (!f) return notFound(c);
  const news = await all<NewsRow>(c.env.DB, "SELECT slug, title, excerpt, body, image, published_at, kind, author FROM news WHERE club_id = ? AND status = 'published' ORDER BY published_at DESC LIMIT 6", f.id);
  const events = await all<EventRow>(c.env.DB, "SELECT id, kind, title, starts_at, ends_at, location, sport, image FROM events WHERE club_id = ? AND status = 'published' AND starts_at >= date('now') ORDER BY starts_at LIMIT 6", f.id);
  const hidden = await hiddenKeys(c.env.DB);
  // Nýjustu verðlaunasætin, í mesta lagi tvö úr hverju móti svo fleiri mót sjáist
  const podium = spreadPodium(await all<EntryRow>(c.env.DB, `${ENTRY_SQL} WHERE e.club_id = ? AND e.place BETWEEN 1 AND 3 AND e.kind <> 'match' ORDER BY r.date DESC, e.result_id, e.place LIMIT 200`, f.id), 8, 2);
  const tally = await one<{ n: number; gold: number; meets: number }>(c.env.DB, "SELECT count(*) AS n, sum(e.place = 1) AS gold, count(DISTINCT e.result_id) AS meets FROM result_entries e JOIN results r ON r.id = e.result_id AND r.status = 'published' WHERE e.club_id = ? OR e.opp_club_id = ?", f.id, f.id);
  const [athletes, athleteN, records] = await Promise.all([
    clubAthletes(c.env.DB, f.id, 10), clubAthleteCount(c.env.DB, f.id), clubRecords(c.env, f.id),
  ]);
  const short = f.name.replace(/^(Ungmennafélag(ið)?|Íþróttafélag(ið)?)\s+/, '');
  return render(c, f.name, (
    <article class="article">
      <PageHead title={f.name} crumbs={[{ title: 'Aðildarfélög', path: '/adildarfelog' }]} kicker="Aðildarfélag" />
      <div class="wrap club-layout">
        <aside class="club-card">
          {f.logo && <img src={f.logo} alt={'Merki ' + f.name} />}
          <dl class="facts-list">
            {f.sports && <div><dt>Íþróttagreinar</dt><dd>{f.sports}</dd></div>}
            {f.area && <div><dt>{f.area.includes(', ') ? 'Sveitarfélög' : 'Sveitarfélag'}</dt><dd>{f.area}</dd></div>}
            {f.email && <div><dt>Netfang</dt><dd><Email value={f.email} plain /></dd></div>}
            {f.phone && <div><dt>Sími</dt><dd class="contact-lines"><Phone value={f.phone} plain /></dd></div>}
            {f.website && <div><dt>Vefur</dt><dd><a href={f.website} rel="noopener">{f.website.replace(/^https?:\/\//, '')}</a></dd></div>}
            {f.kennitala && <div><dt>Kennitala</dt><dd>{f.kennitala}</dd></div>}
            {(f.facebook || f.instagram || f.tiktok || f.youtube) && (
              <div><dt>Samfélagsmiðlar</dt><dd class="social">
                {[['Facebook', f.facebook], ['Instagram', f.instagram], ['TikTok', f.tiktok], ['YouTube', f.youtube]].filter(([, u]) => u).map(([l, u]) => <a href={u} rel="noopener">{l}</a>)}
              </dd></div>
            )}
          </dl>
        </aside>
        <div class="article-body">
          <Prose html={f.description} />
          {parseBoard(f.board).length > 0 && (
            <section class="club-board" aria-labelledby="stjorn-h">
              <h2 id="stjorn-h">Stjórn</h2>
              <BoardList members={parseBoard(f.board)} />
            </section>
          )}
          {events.length > 0 && <><h2>Á döfinni</h2><ul class="event-list">{events.map((e) => <EventItem e={e} />)}</ul></>}
          {(tally?.n ?? 0) > 0 && (
            <section class="club-results" aria-labelledby="urslit-h">
              <h2 id="urslit-h">Árangur á mótum HSK</h2>
              <p>{short} kemur fyrir í úrslitum <strong>{fmtNum(tally!.meets)}</strong> {tally!.meets % 10 === 1 && tally!.meets % 100 !== 11 ? 'móts' : 'móta'}{(tally!.gold ?? 0) > 0 && <>. Keppendur félagsins hafa <strong>{fmtNum(tally!.gold)}</strong> sinnum lent í 1. sæti</>}.</p>
              {podium.length > 0 && <ul class="podium-list">{podium.map((r) => (
                <li><Place p={r.place} /> <span>{r.kind === 'person' && !hidden.has(r.name_key) ? <a href={`/mot/keppendur/${r.name_key}`}>{r.name}</a> : r.name}{r.heading && <> · {r.heading}</>}{r.perf && <> · {r.perf}</>}</span>
                  <small><a href={`/urslit/${r.result_id}`}>{r.title}</a></small></li>
              ))}</ul>}
              <p><a class="btn ghost" href={`/felag/${c.req.param('slug')}/urslit`}>Öll úrslit félagsins</a></p>
            </section>
          )}
          {athletes.length > 0 && (
            <section class="club-athletes" aria-labelledby="keppendur-h">
              <h2 id="keppendur-h">Keppendur</h2>
              <p>{fmtNum(athleteN)} {athleteN % 10 === 1 && athleteN % 100 !== 11 ? 'keppandi' : 'keppendur'} {athleteN % 10 === 1 && athleteN % 100 !== 11 ? 'hefur' : 'hafa'} keppt fyrir {short} á mótum HSK. Þessir hafa keppt á flestum mótum:</p>
              <ul class="athlete-chips">{athletes.map((a) => <li><a href={`/mot/keppendur/${a.key}`}>{a.name}</a> <small>{a.meets} mót</small></li>)}</ul>
              {athleteN > athletes.length && <p><a class="btn ghost" href={`/felag/${c.req.param('slug')}/keppendur`}>Allir keppendur félagsins</a></p>}
            </section>
          )}
          {records.length > 0 && (
            <section class="club-records" aria-labelledby="met-h">
              <h2 id="met-h">HSK met</h2>
              <p>Keppendur félagsins eiga <strong>{fmtNum(records.length)}</strong> HSK met. Nýjustu metin:</p>
              <RecordTable rows={records.slice(0, 6)} />
              {records.length > 6 && <p><a class="btn ghost" href={`/felag/${c.req.param('slug')}/met`}>Öll met félagsins</a></p>}
            </section>
          )}
          {news.length > 0 && <><h2>Fréttir frá félaginu</h2><div class="news-grid">{news.map((n) => <NewsCard n={n} />)}</div></>}
        </div>
      </div>
    </article>
  ));
});

app.get('/album/:slug', async (c) => {
  const pv = previewOf(c, 'albums');
  const a = withPreview(await one<{ id: number; title: string; date: string; description: string }>(c.env.DB,
    pv ? 'SELECT * FROM albums WHERE id = ?' : `SELECT * FROM albums WHERE slug = ? AND ${ALBUM_OK('albums')}`, pv ? pv.rowId ?? -1 : c.req.param('slug')), pv);
  if (!a) return notFound(c);
  // Mynd án eigin texta í albúminu fær myndatexta skráarinnar úr skráasafni
  const photos = await all<{ src: string; caption: string }>(c.env.DB, `SELECT p.src, coalesce(nullif(p.caption, ''), m.caption, '') AS caption FROM photos p LEFT JOIN media m ON '/media/' || m.key = p.src WHERE p.album_id = ? ORDER BY p.sort, p.id`, a.id);
  return render(c, a.title, (
    <>
      <PageHead title={a.title} crumbs={[await modulePage(c.env.DB, 'albums', { title: 'Myndir', path: '/frettir/myndir' })]} lead={a.date.slice(0, 4)} kicker="Myndaalbúm" />
      <div class="wrap block">
        {a.description && <Prose html={a.description} />}
        <div class="gallery" data-gallery>
          {photos.map((p, i) => (
            <a href={p.src} data-index={i} data-caption={p.caption}>
              <img src={sized(p.src, 480)} srcset={srcset(p.src, [320, 480, 640])} sizes="(max-width: 720px) 50vw, 240px" alt={p.caption} loading="lazy" />
            </a>
          ))}
        </div>
        {photos.length === 0 && <p class="muted">Engar myndir í þessu albúmi enn.</p>}
        <ShareBar url={new URL('/album/' + c.req.param('slug'), c.req.url).href} title={a.title} />
      </div>
    </>
  ), { image: photos[0]?.src });
});

// ---------- Leit ----------

app.get('/leit', async (c) => {
  const q = (c.req.query('q') || '').trim().slice(0, 100);
  type Hit = { type: string; title: string; url: string; date: string; snippet: string };
  // Flokkar leitarniðurstaðna: slóðarheiti → birt heiti (í þessari röð)
  const TYPES: [string, string][] = [['keppandi', 'Keppandi'], ['frett', 'Frétt'], ['urslit', 'Úrslit'], ['sida', 'Síða'], ['felag', 'Félag'], ['vidburdur', 'Viðburður'], ['skjal', 'Skjal']];
  const chosen = c.req.queries('flokkur')?.filter((f) => TYPES.some(([k]) => k === f)) ?? [];
  let hits: Hit[] = [];
  if (q.length >= 2) {
    const db = c.env.DB;
    // Hvert orð þarf að finnast (ekki endilega hlið við hlið)
    const m = (fields: string[]) => wordsMatch(fields, q);
    const [nw, nwP] = m(['title', 'body']), [pg, pgP] = m(['title', 'body']), [evw, evP] = m(['title', 'description']);
    const [rw, rP] = m(['title', 'body']), [fw, fP] = m(['name', 'sports', 'area']), [dw, dP] = m(['title', 'body', 'content']);
    // Valinn flokkur fær fleiri niðurstöður
    const lim = (k: string, base: number) => chosen.includes(k) ? base * 5 : base;
    const [n, p, e, r, f, d] = await Promise.all([
      all<{ slug: string; title: string; published_at: string; body: string }>(db, `SELECT slug, title, published_at, body FROM news WHERE status = 'published' AND ${nw} ORDER BY published_at DESC LIMIT ${lim('frett', 40)}`, ...nwP),
      all<{ path: string; title: string; body: string }>(db, `SELECT path, title, body FROM pages WHERE status = 'published' AND ${pg} LIMIT ${lim('sida', 20)}`, ...pgP),
      all<{ id: number; title: string; starts_at: string; description: string }>(db, `SELECT id, title, starts_at, description FROM events WHERE status = 'published' AND ${evw} ORDER BY starts_at DESC LIMIT ${lim('vidburdur', 20)}`, ...evP),
      all<{ id: number; title: string; date: string; body: string }>(db, `SELECT id, title, date, body FROM results WHERE status = 'published' AND ${RESULT_OK('results')} AND ${rw} ORDER BY date DESC LIMIT ${lim('urslit', 20)}`, ...rP),
      all<{ slug: string; name: string; sports: string; area: string }>(db, `SELECT slug, name, sports, area FROM clubs WHERE ${fw} LIMIT ${lim('felag', 20)}`, ...fP),
      all<{ id: number; title: string; date: string; file: string; body: string; content: string }>(db, `SELECT id, title, date, file, body, content FROM documents WHERE ${DOC_OK('documents')} AND ${dw} ORDER BY date DESC LIMIT ${lim('skjal', 20)}`, ...dP),
    ]);
    const athletes = await all<{ name: string; name_key: string; n: number; sports: string }>(db,
      `SELECT coalesce((SELECT nullif(o.display_name, '') FROM athlete_overrides o WHERE o.name_key = e.name_key), max(e.name)) AS name, e.name_key, count(*) AS n, group_concat(DISTINCT r.sport) AS sports FROM result_entries e JOIN results r ON r.id = e.result_id AND r.status = 'published'
       WHERE e.kind = 'person' AND e.name_key LIKE ? AND e.name_key NOT IN ${HIDDEN_KEYS} GROUP BY e.name_key ORDER BY n DESC LIMIT ${lim('keppandi', 10)}`, `%${nameKey(q).replace(/-/g, '%')}%`);
    hits = [
      ...p.map((x) => ({ type: 'Síða', title: x.title, url: '/' + x.path, date: '', snippet: plainText(x.body, 160) })),
      ...f.map((x) => ({ type: 'Félag', title: x.name, url: '/felag/' + x.slug, date: '', snippet: [x.sports, x.area].filter(Boolean).join(' · ') })),
      ...athletes.map((x) => ({ type: 'Keppandi', title: x.name, url: '/mot/keppendur/' + x.name_key, date: '', snippet: `${x.n} úrslit · ${(x.sports ?? '').split(',').join(', ')}` })),
      ...n.map((x) => ({ type: 'Frétt', title: x.title, url: '/frett/' + x.slug, date: x.published_at, snippet: plainText(x.body, 160) })),
      ...e.map((x) => ({ type: 'Viðburður', title: x.title, url: '/vidburdur/' + x.id, date: x.starts_at, snippet: plainText(x.description, 160) })),
      ...r.map((x) => ({ type: 'Úrslit', title: x.title, url: '/urslit/' + x.id, date: x.date, snippet: '' })),
      ...d.map((x) => ({ type: 'Skjal', title: x.title, url: x.content ? '/skjal/' + x.id : x.file || '/um-hsk/fundargerdir', date: x.date, snippet: plainText(x.body || x.content, 120) })),
    ];
    // Leit talin einu sinni (ekki aftur þegar flokkur er valinn)
    if (!chosen.length) trackSearch(c, q, hits.length);
  }
  return render(c, 'Leit', (
    <>
      <PageHead title="Leit" />
      <div class="wrap block">
        <form action="/leit" method="get" class="filter-row search-big" role="search" aria-label="Leita á vefnum">
          <FilterField id="q" label="Leit"><input id="q" name="q" type="search" value={q} placeholder="Hverju ertu að leita að?" autofocus /></FilterField>
          {chosen.map((f) => <input type="hidden" name="flokkur" value={f} />)}
          <button class="btn">Leita</button>
        </form>
        {q.length >= 2 && hits.length > 0 && (() => {
          const counts = new Map(TYPES.map(([k, label]) => [k, hits.filter((h) => h.type === label).length]));
          // Ef hámarki var náð eru fleiri til („40+“)
          const BASE: Record<string, number> = { frett: 40, keppandi: 10, sida: 20, felag: 20, vidburdur: 20, urslit: 20, skjal: 20 };
          const shownN = (k: string) => { const n = counts.get(k) ?? 0; return n >= (chosen.includes(k) ? BASE[k] * 5 : BASE[k]) ? `${n}+` : String(n); };
          const href = (set: string[]) => `/leit?q=${encodeURIComponent(q)}${set.map((f) => `&flokkur=${f}`).join('')}`;
          return (
            <nav class="chip-row search-filter" aria-label="Sía eftir flokki">
              <a class={chosen.length ? 'chip' : 'chip on'} href={href([])} aria-current={chosen.length ? undefined : 'true'}>Allt<span class="n">{hits.length}</span></a>
              {TYPES.filter(([k]) => counts.get(k)).map(([k, label]) => {
                const on = chosen.includes(k);
                return <a class={on ? 'chip on' : 'chip'} href={href(on ? chosen.filter((f) => f !== k) : [...chosen, k])} aria-pressed={on ? 'true' : 'false'}>{label}<span class="n">{shownN(k)}</span></a>;
              })}
            </nav>
          );
        })()}
        {q.length >= 2 && (() => {
          const shown = chosen.length ? hits.filter((h) => chosen.some((k) => TYPES.find(([t]) => t === k)![1] === h.type)).length : hits.length;
          return <p class="muted">{shown} {shown === 1 ? 'niðurstaða' : 'niðurstöður'} fyrir „{q}“{chosen.length > 0 && ` í flokknum ${chosen.map((k) => TYPES.find(([t]) => t === k)![1]).join(', ')}`}</p>;
        })()}
        <ol class="search-hits">
          {hits.filter((h) => !chosen.length || chosen.some((k) => TYPES.find(([t]) => t === k)![1] === h.type)).map((h) => (
            <li>
              <span class="hit-type">{h.type}</span>
              <a href={h.url}><strong>{h.title}</strong></a>
              {h.date && <time> · {dateLong(h.date)}</time>}
              {h.snippet && <p>{h.snippet}</p>}
            </li>
          ))}
        </ol>
      </div>
    </>
  ));
});

// ---------- robots.txt ----------
// Prufuvefurinn (*.workers.dev) er lokaður leitarvélum svo hann skráist ekki sem afrit af hsk.is.
// Forskoðunarvélmenni samfélagsmiðla (Facebook, Messenger, X, LinkedIn, Slack …) mega sækja síður svo deilimynd
// og lýsing birtist; Facebook virðir robots.txt og svarar annars „Bad Response Code“ í Sharing Debugger.
const PREVIEW_BOTS = ['facebookexternalhit', 'Facebot', 'Twitterbot', 'LinkedInBot', 'Slackbot', 'Discordbot', 'WhatsApp', 'TelegramBot'];

app.get('/robots.txt', (c) => {
  const host = new URL(c.req.url).hostname;
  const test = host.endsWith('.workers.dev') || host === 'localhost' || host === '127.0.0.1';
  const body = test
    ? PREVIEW_BOTS.map((b) => `User-agent: ${b}\nAllow: /\nDisallow: /stjorn/\n`).join('\n') + '\nUser-agent: *\nDisallow: /\n'
    : `User-agent: *\nDisallow: /stjorn/\n\nSitemap: ${c.env.SITE_URL}/sitemap.xml\n`;
  return c.body(body, 200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' });
});

// ---------- Vefkort fyrir leitarvélar ----------

app.get('/sitemap.xml', async (c) => {
  const site = c.env.SITE_URL;
  const day = (d: string | null | undefined) => (d ? d.slice(0, 10) : '');
  const db = c.env.DB;
  const [pages, news, events, results, clubs, albums] = await Promise.all([
    // Undirsíður kaflasíðna og skjalasafna vísa áfram á yfirsíðuna; 'first' vísar á fyrstu undirsíðu
    all<{ path: string; d: string }>(db, `SELECT p.path, p.updated_at d FROM pages p LEFT JOIN pages par ON par.id = p.parent_id
      WHERE p.status = 'published' AND p.module != 'first' AND (par.id IS NULL OR par.module NOT IN ('sections', 'archive', 'laws', 'documents')) ORDER BY p.path`),
    all<{ slug: string; d: string }>(db, "SELECT slug, COALESCE(updated_at, published_at) d FROM news WHERE status = 'published' AND published_at <= datetime('now') ORDER BY published_at DESC"),
    all<{ id: number; d: string }>(db, "SELECT id, updated_at d FROM events WHERE status = 'published' ORDER BY starts_at DESC"),
    all<{ id: number; d: string }>(db, `SELECT id, updated_at d FROM results WHERE status = 'published' AND ${RESULT_OK('results')} ORDER BY date DESC`),
    all<{ slug: string; d: string }>(db, 'SELECT slug, updated_at d FROM clubs ORDER BY slug'),
    all<{ slug: string; d: string }>(db, `SELECT slug, updated_at d FROM albums WHERE ${ALBUM_OK('albums')} ORDER BY date DESC`),
  ]);
  const url = (path: string, d?: string) => `<url><loc>${escapeHtml(site + path)}</loc>${day(d) ? `<lastmod>${day(d)}</lastmod>` : ''}</url>`;
  const urls = [
    url('/'),
    ...pages.map((p) => url('/' + p.path.split('/').map(encodeURIComponent).join('/'), p.d)),
    ...news.map((n) => url('/frett/' + encodeURIComponent(n.slug), n.d)),
    ...events.map((e) => url('/vidburdur/' + e.id, e.d)),
    ...results.map((r) => url('/urslit/' + r.id, r.d)),
    ...clubs.map((f) => url('/felag/' + encodeURIComponent(f.slug), f.d)),
    ...albums.map((a) => url('/album/' + encodeURIComponent(a.slug), a.d)),
  ];
  return c.body(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`, 200,
    { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' });
});

// ---------- RSS ----------

app.get('/rss.xml', async (c) => {
  const rows = await all<NewsRow>(c.env.DB, "SELECT slug, title, excerpt, body, image, published_at, kind, author FROM news WHERE status = 'published' AND published_at <= datetime('now') ORDER BY published_at DESC LIMIT 30");
  const site = c.env.SITE_URL;
  // Opnað beint í vafra: læsileg síða í stað hrás XML (fréttalesarar senda ekki Sec-Fetch-Dest: document)
  if (c.req.header('sec-fetch-dest') === 'document') {
    c.header('Vary', 'Sec-Fetch-Dest');
    return render(c, 'Fréttaveita HSK (RSS)', (
      <>
        <PageHead title="Fréttaveita HSK (RSS)" lead="Nýjustu fréttir HSK beint í fréttalesarann þinn." />
        <div class="wrap block">
          <div class="rss-about">
            <p><strong>Svona gerist þú áskrifandi:</strong> afritaðu slóðina hér fyrir neðan og settu hana inn í fréttalesara, t.d. Feedly, Inoreader eða Outlook. Nýjar fréttir birtast þar sjálfkrafa.</p>
            <p><code>{site}/rss.xml</code></p>
          </div>
          <h2>Nýjustu fréttir í veitunni</h2>
          <div class="news-grid">{rows.slice(0, 12).map((n) => <NewsCard n={n} />)}</div>
          <p><a href="/frettir">Allar fréttir</a></p>
        </div>
      </>
    ), { description: 'Fréttaveita HSK (RSS) fyrir fréttalesara.' });
  }
  const items = rows.map((n) => `<item><title>${escapeHtml(n.title)}</title><link>${site}/frett/${n.slug}</link><guid>${site}/frett/${n.slug}</guid><pubDate>${new Date(n.published_at.replace(' ', 'T') + 'Z').toUTCString()}</pubDate><description>${escapeHtml(n.excerpt || plainText(n.body, 300))}</description></item>`).join('');
  c.header('Vary', 'Sec-Fetch-Dest');
  return c.body(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Fréttir HSK</title><link>${site}</link><description>Fréttir frá Héraðssambandinu Skarphéðni</description><language>is</language>${items}</channel></rss>`, 200, { 'content-type': 'application/rss+xml; charset=utf-8' });
});

// ---------- Myndir og skjöl úr R2 ----------

app.get('/media/*', async (c) => {
  const key = decodeURIComponent(new URL(c.req.url).pathname.slice('/media/'.length));
  if (key.startsWith('private/')) return c.text('Skrá fannst ekki', 404);
  // Minni útgáfur (?w=…) teljast ekki sem niðurhal
  if (!c.req.query('w')) trackDownload(c, key);
  return serveMedia(c.req.raw, c.env.MEDIA, c.env.IMAGES);
});

// ---------- Umsókn í Verkefnasjóð ----------

const shortDate = (iso: string) => { const [, m, d] = iso.split('-').map(Number); return `${d}. ${['janúar', 'febrúar', 'mars', 'apríl', 'maí', 'júní', 'júlí', 'ágúst', 'september', 'október', 'nóvember', 'desember'][m - 1]}`; };
const GrantForm = ({ fields, intro, values = {}, error, rounds = [] }: { fields: GrantField[]; intro?: string; values?: Record<string, string>; error?: string; rounds?: GrantRound[] }) => (
  <section class="grant" id="umsokn">
    <h2>Sækja um styrk</h2>
    <p class="muted">{intro || 'Reitir merktir * eru nauðsynlegir. Umsóknin berst skrifstofu HSK.'}</p>
    {error && <p class="form-error" role="alert">{error}</p>}
    <form method="post" action="/umsokn/verkefnasjodur" enctype="multipart/form-data" class="grant-form">
      {rounds.length > 0 && (
        <div class="gf">
          <label for="g-uthlutun">Úthlutun sem sótt er um í *</label>
          <select id="g-uthlutun" name="uthlutun" required>
            {rounds.length > 1 && <option value="">Veldu úthlutun …</option>}
            {rounds.map((r) => <option value={String(r.id)} selected={values.uthlutun === String(r.id) || rounds.length === 1}>{r.title}{r.deadline ? ` – umsóknir berist fyrir ${shortDate(r.deadline)}` : ''}</option>)}
          </select>
          <small>Úthlutað er úr sjóðnum 1. maí og 1. nóvember. Umsóknir þurfa að berast fyrir 1. apríl vegna úthlutunar í maí og fyrir 1. október vegna úthlutunar í nóvember.</small>
        </div>
      )}
      {fields.map((f) => {
        const id = 'g-' + f.name;
        const label = <label for={id}>{f.label}{f.required && ' *'}</label>;
        let input;
        switch (f.type) {
          case 'textarea': input = <textarea id={id} name={f.name} rows={6} required={f.required}>{values[f.name] ?? ''}</textarea>; break;
          case 'select': input = (
            <select id={id} name={f.name} required={f.required}>
              <option value="">Veldu …</option>
              {(f.options ?? []).map((o) => <option value={o} selected={values[f.name] === o}>{o}</option>)}
            </select>
          ); break;
          case 'checkbox': return (
            <div class={'gf' + (f.half ? ' half' : '')}>
              <label class="gf-check"><input id={id} name={f.name} type="checkbox" value="1" checked={!!values[f.name]} required={f.required} /> {f.label}{f.required && ' *'}</label>
              {f.help && <small>{f.help}</small>}
            </div>
          );
          case 'file': input = <input id={id} name={f.name} type="file" required={f.required} accept=".pdf,.doc,.docx,.xls,.xlsx,.odt,.ods,.jpg,.jpeg,.png" />; break;
          default: input = <input id={id} name={f.name} type={f.type === 'number' ? 'text' : (f.type ?? 'text')} inputmode={f.type === 'number' || f.name === 'kennitala' ? 'numeric' : undefined} data-kr={f.type === 'number' ? true : undefined} value={values[f.name] ?? ''} required={f.required} />;
        }
        return (
          <div class={'gf' + (f.half ? ' half' : '')}>
            {label}{input}
            {f.help && <small>{f.help}</small>}
          </div>
        );
      })}
      <div class="gf">
        <label for="g-formadur">Nafn formanns félagsins *</label>
        <input id="g-formadur" name="formadur" value={values.formadur ?? ''} required autocomplete="name" />
      </div>
      <div class="gf">
        <label class="gf-check"><input id="g-formadur-stadfest" name="formadur_stadfest" type="checkbox" value="1" checked={!!values.formadur_stadfest} required /> Formaður félagsins hefur samþykkt umsóknina og staðfestir hana fyrir hönd félagsins *</label>
        <small>Umsóknir skulu vera undirritaðar af formanni viðkomandi umsækjenda (9. gr. reglugerðar Verkefnasjóðs HSK).</small>
      </div>
      <div class="gf hp" aria-hidden="true"><label for="g-vefsida">Vefsíða</label><input id="g-vefsida" name="vefsida" tabindex={-1} autocomplete="off" /></div>
      <input type="hidden" name="opnad" value={String(Date.now())} />
      <div class="gf"><button class="btn">Senda umsókn</button></div>
    </form>
  </section>
);

/** Tengill sem stendur einn í málsgrein og vísar á kafla á annarri síðu (t.d. reglugerð í Lögum og reglugerðum,
 *  „/um-hsk/log-og-reglugerdir#reglugerd-…“) birtist sem fellilisti með texta kaflans á staðnum. */
async function inlineSections(db: D1Database, html: string): Promise<string> {
  const re = /<p>\s*<a href="\/([^"#?]+?)\/?#([a-z0-9-]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/p>/g;
  const hits = [...html.matchAll(re)];
  if (!hits.length) return html;
  const chevron = (<Icon name="chevronDown" />).toString();
  for (const m of hits) {
    const ch = await one<{ body: string }>(db, "SELECT body FROM pages WHERE path = ? AND status = 'published'", `${m[1]}/${m[2]}`);
    if (!ch?.body) continue;
    html = html.replace(m[0], `<div class="accordion inline-acc"><details class="acc" id="${m[2]}"><summary>${m[3]}${chevron}</summary><div class="acc-body">${ch.body}</div></details></div>`);
  }
  return html;
}

/** Úthlutanir sem voru samþykktar og birtar í vefumsjón; bætast við töfluna úr gamla vefnum */
async function grantExtras(db: D1Database): Promise<ExtraAward[]> {
  return all<ExtraAward>(db,
    `SELECT award_recipient AS recipient, award_project AS project, award_amount AS amount, award_year AS year, award_round AS roundId
     FROM applications WHERE decision = 'samthykkt' AND award_published = 1 AND award_year IS NOT NULL`);
}

/** Er tekið við umsóknum? Já, á meðan einhver úthlutun er opin og umsóknarfrestur hennar er ekki liðinn */
async function grantAccepting(db: D1Database): Promise<{ open: boolean; rounds: GrantRound[] }> {
  const rounds = await openRounds(db);
  return { open: rounds.length > 0, rounds };
}

const GrantClosed = ({ text }: { text: string }) => (
  <section class="grant" id="umsokn">
    <h2>Lokað fyrir umsóknir</h2>
    <p>{text || 'Ekki er tekið við umsóknum í Verkefnasjóð eins og er. Opnað verður fyrir umsóknir fyrir næstu úthlutun og það auglýst hér á vefnum.'}</p>
  </section>
);

app.post('/umsokn/verkefnasjodur', async (c) => {
  if (!(await grantAccepting(c.env.DB)).open) return c.redirect('/um-hsk/verkefnasjodur#umsokn', 303);
  const form = await c.req.formData();
  const r = await saveGrant(c.env, form);
  if (!r.error) return c.redirect('/um-hsk/verkefnasjodur?umsokn=send#umsokn', 303);
  return render(c, 'Umsókn í Verkefnasjóð', (
    <>
      <PageHead title="Umsókn í Verkefnasjóð" />
      <div class="wrap block"><GrantForm fields={await grantForm(c.env.DB)} intro={await getSetting(c.env.DB, 'grant_form_intro', '')} values={r.values} error={r.error} rounds={await openRounds(c.env.DB)} /></div>
    </>
  ), { status: 400 });
});

// ---------- Skráningarform á síðum ----------

const PageFormView = ({ pageId, f, values = {}, error }: { pageId: number; f: PageForm; values?: Record<string, string>; error?: string }) => (
  <section class="grant" id="skraning">
    <h2>Skráning</h2>
    <p class="muted">{f.intro || 'Reitir merktir * eru nauðsynlegir.'}</p>
    {error && <p class="form-error" role="alert">{error}</p>}
    <form method="post" action={`/skraning/${pageId}`} class="grant-form">
      {f.fields.map((x: FormField) => {
        const id = 's-' + x.name;
        if (x.type === 'checkbox') return (
          <div class={'gf' + (x.half ? ' half' : '')}>
            <label class="gf-check"><input id={id} name={x.name} type="checkbox" value="1" checked={!!values[x.name]} required={x.required} /> {x.label}{x.required && ' *'}</label>
            {x.help && <small>{x.help}</small>}
          </div>
        );
        const input = x.type === 'textarea' ? <textarea id={id} name={x.name} rows={5} required={x.required}>{values[x.name] ?? ''}</textarea>
          : x.type === 'select' ? (
            <select id={id} name={x.name} required={x.required}>
              <option value="">Veldu …</option>
              {(x.options ?? []).map((o) => <option value={o} selected={values[x.name] === o}>{o}</option>)}
            </select>
          )
          : <input id={id} name={x.name} type={x.type === 'number' ? 'text' : (x.type ?? 'text')} inputmode={x.type === 'number' ? 'numeric' : undefined}
              autocomplete={x.type === 'email' ? 'email' : x.type === 'tel' ? 'tel' : x.name === 'nafn' ? 'name' : undefined} value={values[x.name] ?? ''} required={x.required} />;
        return <div class={'gf' + (x.half ? ' half' : '')}><label for={id}>{x.label}{x.required && ' *'}</label>{input}{x.help && <small>{x.help}</small>}</div>;
      })}
      <div class="gf hp" aria-hidden="true"><label for="s-vefsida">Vefsíða</label><input id="s-vefsida" name="vefsida" tabindex={-1} autocomplete="off" /></div>
      <input type="hidden" name="opnad" value={String(Date.now())} />
      <div class="gf"><button class="btn">{f.button || 'Senda skráningu'}</button></div>
    </form>
  </section>
);

async function pageFormSection(c: Context<AppEnv>, pageId: number): Promise<Child> {
  const f = await getPageForm(c.env.DB, pageId);
  if (c.req.query('skraning') === 'send') {
    return <section class="grant" id="skraning"><h2>Skráning móttekin</h2><p class="form-ok" role="status">{f.thanks || 'Takk fyrir. Skráningin hefur borist.'}</p></section>;
  }
  const st = await formState(c.env.DB, f);
  if (!st.open) {
    const text = f.closed_text || (st.reason === 'full' ? 'Því miður er orðið fullt og ekki tekið við fleiri skráningum.' : 'Lokað hefur verið fyrir skráningu.');
    return <section class="grant" id="skraning"><h2>Skráningu lokið</h2><p>{text}</p></section>;
  }
  return <PageFormView pageId={pageId} f={f} />;
}

app.post('/skraning/:id{[0-9]+}', async (c) => {
  const p = await one<PageRow>(c.env.DB, "SELECT id, title, path, module FROM pages WHERE id = ? AND status = 'published'", c.req.param('id'));
  if (!p || p.module !== 'form') return notFound(c);
  const r = await saveEntry(c.env, p, await c.req.formData());
  if (!r.error) return c.redirect(`/${p.path}?skraning=send#skraning`, 303);
  return render(c, p.title, (
    <>
      <PageHead title={p.title} />
      <div class="wrap block"><PageFormView pageId={p.id} f={await getPageForm(c.env.DB, p.id)} values={r.values} error={r.error} /></div>
    </>
  ), { status: 400 });
});

// ---------- Gamlar slóðir af hsk.is ----------

app.get('/web/*', async (c) => {
  const u = new URL(c.req.url);
  const page = u.searchParams.get('page') || '';
  const id = u.searchParams.get('frett_id') || u.searchParams.get('id') || u.searchParams.get('grein') || u.searchParams.get('flokkur') || '';
  const file = u.pathname.split('/').pop() || '';
  const key = `${file === 'myndir_yfirl.cfm' ? 'myndir' : page}:${id}`;
  const hit = await one<{ new_path: string }>(c.env.DB, 'SELECT new_path FROM redirects WHERE old_key = ?', key);
  if (hit) return c.redirect(hit.new_path, 301);
  if (page === 'frettirnar' && id) {
    const n = await one<{ slug: string }>(c.env.DB, 'SELECT slug FROM news WHERE legacy_id = ?', parseInt(id, 10));
    if (n) return c.redirect('/frett/' + n.slug, 301);
  }
  const sections: Record<string, string> = {
    frettir: '/frettir', frettir_old: '/frettir', adsgr: '/frettir/greinar', felog: '/adildarfelog', nefndir: '/um-hsk/stjorn-nefndir-og-rad',
    log: '/um-hsk/log-og-reglugerdir', fundarg: '/um-hsk/fundargerdir', urslit: '/mot/urslit', motaskra: '/mot/dagskra?tegund=mot', vidburdir_l: '/mot/dagskra',
    myndir: '/frettir/myndir', hsk_met_b: '/mot/hsk-met', hsk: '/um-hsk', verkefnasjodur: '/um-hsk/verkefnasjodur',
  };
  return c.redirect(sections[page] ?? '/', 301);
});

// ---------- Mótakerfi: lifandi úrslit (viðbót) ----------
registerMotPublic(app, render, notFound);

// ---------- Síður úr veftré (allar aðrar slóðir) ----------

async function sectionPages(db: D1Database, path: string) {
  return all<{ title: string; path: string }>(db,
    "SELECT title, path FROM pages WHERE parent_id = (SELECT id FROM pages WHERE path = ?) AND in_menu = 1 AND status = 'published' ORDER BY sort, title COLLATE NOCASE", path);
}

app.get(`${RECORDS_PATH}/gogn`, async (c) => {
  c.header('Cache-Control', 'public, max-age=0, must-revalidate');
  return c.json((await catalogueRows(c.env)).map(({ key, ...row }) => row));
});

app.get(`${RECORDS_PATH}/skra/:id`, async (c) => {
  const id = c.req.param('id');
  const db = c.env.DB;
  let book: RecordBook | undefined = recordBook(id);
  const uploaded = /^innflutt-(\d+)$/.exec(id);
  if (uploaded) {
    const row = await one<{ file: string; title: string; updated_at: string }>(db,
      "SELECT file, title, updated_at FROM records WHERE id = ? AND category <> 'reglur'", Number(uploaded[1]));
    const key = row && uploadedRecordKey(row.file);
    if (!row || !key) return notFound(c);
    const data = await c.env.MEDIA.get(key);
    if (!data) return c.redirect(row.file);
    book = { id, title: row.title, source: row.file, updatedAt: row.updated_at, sheets: await data.json<RecordSheet[]>() };
  }
  if (!book) return notFound(c);
  const [parent, tabs] = await Promise.all([one<{ title: string; module: string }>(db, "SELECT title, module FROM pages WHERE path = 'mot' AND status = 'published'"), sectionPages(db, 'mot')]);
  return render(c, book.title, (
    <>
      <PageHead title={book.title} />
      {parent && <SectionTabs title={parent.title} path={`${RECORDS_PATH}/skra/${id}`} tabs={tabs.map((tab) => ({ ...tab, path: '/' + tab.path }))}
        overview={parent.module !== 'first' ? '/mot' : undefined} />}
      <RecordBookView book={book} sheetParam={c.req.query('blad')} query={c.req.query('q')} />
    </>
  ), { fresh: !!uploaded });
});

app.get('/*', async (c) => {
  const path = decodeURIComponent(new URL(c.req.url).pathname).replace(/^\/+|\/+$/g, '');
  if (!path || path.includes('.')) return notFound(c);
  const pv = previewOf(c, 'pages');
  const p = withPreview(await one<PageRow>(c.env.DB, pv ? 'SELECT * FROM pages WHERE id = ?' : "SELECT * FROM pages WHERE path = ? AND status = 'published'", pv ? pv.rowId ?? -1 : path), pv);
  if (!p) return notFound(c);
  if (p.parent_id && !pv) {
    // Undirsíður sem birtast á yfirsíðunni sjálfri vísa á sinn kafla þar
    const par = await one<{ path: string; module: string }>(c.env.DB, 'SELECT path, module FROM pages WHERE id = ?', p.parent_id);
    if (par && ['sections', 'archive', 'laws'].includes(par.module)) return c.redirect(`/${par.path}#${p.slug}`, 301);
    // Undirsíða skjalasafns er inngangur að samnefndum flokki (t.d. Verkefnasjóður)
    if (par && par.module === 'documents') return c.redirect(`/${par.path}?flokkur=${p.slug}`, 301);
  }
  if (p.module === 'first' && !pv) {
    const first = await one<{ path: string }>(c.env.DB, "SELECT path FROM pages WHERE parent_id = ? AND in_menu = 1 AND status = 'published' ORDER BY sort, title COLLATE NOCASE LIMIT 1", p.id);
    if (first) return c.redirect('/' + first.path, 302);
  }
  const crumbs: { title: string; path: string }[] = [];
  let parentId = p.parent_id;
  while (parentId) {
    const par = await one<PageRow>(c.env.DB, 'SELECT id, parent_id, title, path FROM pages WHERE id = ?', parentId);
    if (!par) break;
    crumbs.unshift({ title: par.title, path: '/' + par.path });
    parentId = par.parent_id;
  }
  const children = await all<PageRow>(c.env.DB, "SELECT title, slug, path, body FROM pages WHERE parent_id = ? AND status = 'published' ORDER BY sort, title COLLATE NOCASE", p.id);
  const base = '/' + p.path;
  let moduleView: Child = null;
  switch (p.module) {
    case 'news': moduleView = <NewsListing data={await newsList(c)} base={base} />; break;
    case 'articles': moduleView = <NewsListing data={await newsList(c, ['grein', 'adsend'])} base={base} />; break;
    case 'submitted': moduleView = <NewsListing data={await newsList(c, 'adsend')} base={base} />; break;
    case 'events': moduleView = <EventListing data={await eventList(c, null)} base={base} />; break;
    case 'competitions': moduleView = <EventListing data={await eventList(c, 'mot')} base={base} />; break;
    case 'results': {
      const d = await resultList(c);
      const groups = new Map<string, typeof d.rows>();
      for (const r of d.rows) { const k = monthYear(r.date); groups.set(k, [...(groups.get(k) ?? []), r]); }
      moduleView = (
        <>
          <form action={base} method="get" class="filter-row" role="search" aria-label="Leita í úrslitum" data-section-search>
            <SectionSearchField term={d.term} placeholder="Mót, íþróttagrein eða nafn" />
            <YearFilter id="ar" years={d.years} year={d.year} all="oll" />
            <FilterField id="grein" label="Íþróttagrein">
              <select id="grein" name="grein">
                <option value="">Allar greinar</option>
                {d.sports.map((s) => <option selected={s === d.sport}>{s}</option>)}
              </select>
            </FilterField>
            <button class="btn">Leita</button>
          </form>
          <div id="section-results" data-count={d.rows.length}>
            {d.rows.length === 0 && <p class="muted">Engin úrslit fundust.</p>}
            {[...groups].map(([month, list]) => (
              <section class="month-group">
                <h2>{month}</h2>
                <ul class="event-list wide">{list.map((r) => <ResultItem r={r} />)}</ul>
              </section>
            ))}
          </div>
        </>
      );
      break;
    }
    case 'records': {
      // Metaskrár á spjöldum eftir flokki; nýjasta árið efst og eldri ár sem tenglar
      const rows = await all<{ id: number; title: string; category: string; year: number | null; file: string; body: string }>(c.env.DB, 'SELECT id, title, category, year, file, body FROM records ORDER BY year DESC, title');
      const archiveFiles = new Set(recordEditions.map((edition) => edition.file));
      const hasPublishedArchive = rows.some((r) => archiveFiles.has(r.file));
      const groups = Object.entries(RECORD_CATEGORIES).filter(([k]) => k !== 'reglur')
        .map(([k, label]) => {
          const fromDb = rows.filter((r) => r.category === k && r.file);
          const archive = hasPublishedArchive ? [] : recordEditions.filter((r) => r.category === label).map((r) => ({ ...r, id: null }));
          return [label, [...fromDb, ...archive].sort((a, b) => (b.year ?? 0) - (a.year ?? 0))] as const;
        }).filter(([, l]) => l.length);
      const rules = rows.filter((r) => r.category === 'reglur' || (!r.file && r.body));
      const historyPage = await one<{ path: string; title: string }>(c.env.DB, "SELECT path, title FROM pages WHERE status = 'published' AND instr(body, ?) > 0 LIMIT 1", `saga-tafla ${HISTORY_MARK}`);
      moduleView = (
        <>
          <RecordCatalogue rows={await catalogueRows(c.env)} hidden={await hiddenKeys(c.env.DB)} />
          {historyPage && <p class="muted small record-history-note">Taflan nær líka yfir eldri héraðsmet karla og kvenna utanhúss, allt aftur til 1914, úr samantektinni <a href={'/' + historyPage.path}>{historyPage.title}</a>. Merkið „Aðeins gild met“ sýnir núgildandi met.</p>}
          {rules.length > 0 && <div class="accordion">{rules.map((r) => <details class="acc"><summary>{r.title}<Icon name="chevronDown" /></summary><div class="acc-body"><Prose html={r.body} /></div></details>)}</div>}
          <details class="acc record-archive">
            <summary>Frumskrár og eldri útgáfur<Icon name="chevronDown" /></summary>
            <div class="acc-body record-grid">
            {groups.map(([label, list], index) => {
              if (label === 'Önnur met') {
                return <section class="record-card"><h2>{label}</h2><div class="prose"><ul class="link-list">{list.map((d) => <li><a href={recordLink(d.file, d.id)}>{d.title}</a></li>)}</ul></div></section>;
              }
              const [latest, ...older] = list;
              return (
                <section class="record-card">
                  <h2>{label}</h2>
                  <a class="record-latest" href={recordLink(latest.file, latest.id)}><Icon name="chevronRight" />Metaskrá {latest.year ?? ''}</a>
                  {older.length > 0 && <div class="record-older">
                    <FilterField id={`record-edition-${index}`} label="Eldri útgáfur">
                      <select id={`record-edition-${index}`} data-link-select disabled>
                        <option value="">Veldu ár …</option>
                        {older.map((d) => <option value={recordLink(d.file, d.id)}>{d.year ?? d.title}</option>)}
                      </select>
                    </FilterField>
                    <noscript><ul>{older.map((d) => <li><a href={recordLink(d.file, d.id)}>{d.year ?? d.title}</a></li>)}</ul></noscript>
                  </div>}
                </section>
              );
            })}
            </div>
          </details>
        </>
      );
      break;
    }
    case 'grant': {
      // Opið eða lokað fyrir umsóknir er stillt í vefumsjón (Umsóknir í Verkefnasjóð)
      const { open, rounds } = await grantAccepting(c.env.DB);
      const application = c.req.query('umsokn') === 'send'
        ? <section class="grant" id="umsokn"><h2>Umsókn móttekin</h2><p class="form-ok" role="status">Takk fyrir. Umsóknin hefur borist skrifstofu HSK og verður tekin fyrir við næstu úthlutun.</p></section>
        : open ? <GrantForm fields={await grantForm(c.env.DB)} intro={await getSetting(c.env.DB, 'grant_form_intro', '')} rounds={rounds} /> : <GrantClosed text={await getSetting(c.env.DB, 'grant_closed_text', '')} />;
      moduleView = <>{application}<GrantAwards params={c.req.query()} script={asset('/js/grant-awards.js')} extra={await grantExtras(c.env.DB)} /></>;
      break;
    }
    case 'form': moduleView = await pageFormSection(c, p.id); break;
    case 'assemblies': {
      // Héraðsþing úr vefumsjón (Héraðsþing): nýjasta þingið opið efst, eldri þing í felligluggum
      const list = await all<{ id: number; slug: string; title: string; date: string | null; location: string; intro: string }>(c.env.DB,
        "SELECT id, slug, title, date, location, intro FROM assemblies WHERE status = 'published' ORDER BY date DESC, id DESC");
      const docs = await all<{ id: number; assembly_id: number; title: string; file: string; has_content: number }>(c.env.DB, "SELECT id, assembly_id, title, file, content <> '' AS has_content FROM assembly_docs ORDER BY sort, id");
      const body = (a: (typeof list)[number]) => {
        const mine = docs.filter((d) => d.assembly_id === a.id);
        return (
          <>
            {a.date && <p class="muted">{dateLong(a.date)}{a.location && ` · ${a.location}`}</p>}
            {a.intro && <Prose html={a.intro} />}
            {mine.length > 0
              ? <div class="prose"><ul class="link-list">{mine.map((d) => <li><DocLink page={d.has_content ? '/thingskjal/' + d.id : null} file={d.file} title={d.title} /></li>)}</ul></div>
              : <p class="muted">Þinggögn verða birt hér.</p>}
          </>
        );
      };
      const [latest, ...older] = list;
      moduleView = latest ? (
        <>
          <section class="merged" id={latest.slug}><h2>{latest.title}</h2>{body(latest)}</section>
          {older.length > 0 && <h2 class="older-h">Eldri þing</h2>}
          <div class="accordion">{older.map((a) => <details class="acc" id={a.slug}><summary>{a.title}<Icon name="chevronDown" /></summary><div class="acc-body">{body(a)}</div></details>)}</div>
          <DocDialog />
        </>
      ) : null;
      break;
    }
    case 'sections':
    case 'archive': {
      // Undirsíður birtar á einni síðu: „sections“ með efnisyfirliti, „archive“ með nýjasta opið og eldra í felligluggum
      if (p.module === 'sections') {
        // Kaflinn „Heiðursviðurkenningar HSK“ fær töflu yfir viðurkenningar sem skráðar eru í Einstaklingaskrá
        const honors = children.some((ch) => ch.slug === HONORS_SLUG) ? await all<{ name: string; title: string; year: number | null; club: string | null }>(c.env.DB,
          `SELECT p.name, h.title, h.year, cl.name AS club FROM person_honors h JOIN persons p ON p.id = h.person_id
           LEFT JOIN clubs cl ON cl.id = p.club_id ORDER BY h.year DESC, h.title, p.name`) : [];
        const honorTable = honors.length > 0 && (
          <>
            <h3>Skráðar heiðursviðurkenningar</h3>
            <div class="tbl-scroll"><table class="tbl honors-tbl">
              <thead><tr><th>Ár</th><th>Viðurkenning</th><th>Nafn</th><th>Félag</th></tr></thead>
              <tbody>{honors.map((h) => <tr><td>{h.year ?? ''}</td><td>{h.title}</td><td class="t-title">{h.name}</td><td>{h.club ?? ''}</td></tr>)}</tbody>
            </table></div>
          </>
        );
        // Hver kafli opnast í felliglugga þegar smellt er á hann
        moduleView = (
          <div class="accordion">
            {children.map((ch) => <details class="acc" id={ch.slug}><summary>{ch.title}<Icon name="chevronDown" /></summary><div class="acc-body"><Prose html={withRecordLink(ch.body)} />{ch.slug === HONORS_SLUG && honorTable}</div></details>)}
          </div>
        );
      } else {
        const [latest, ...older] = children;
        moduleView = latest ? (
          <>
            <section class="merged" id={latest.slug}><h2>{latest.title}</h2><Prose html={latest.body} /></section>
            {older.length > 0 && <h2 class="older-h">Eldri þing</h2>}
            <div class="accordion">{older.map((ch) => <details class="acc" id={ch.slug}><summary>{ch.title}<Icon name="chevronDown" /></summary><div class="acc-body"><Prose html={ch.body} /></div></details>)}</div>
          </>
        ) : null;
      }
      break;
    }
    case 'clubs': {
      const rows = await all<{ slug: string; name: string; logo: string; sports: string; area: string }>(c.env.DB, 'SELECT slug, name, logo, sports, area FROM clubs ORDER BY name');
      moduleView = (
        <>
          <div class="filter-row" role="search" aria-label="Leita að félagi">
            <FilterField id="felag-leit" label="Leit">
              <input id="felag-leit" type="search" placeholder="Nafn félags, íþróttagrein eða svæði" value={c.req.query('q') ?? ''} data-filter=".club-grid > a" data-empty="#felag-tomt" />
            </FilterField>
          </div>
          <p id="felag-tomt" class="filter-empty" hidden>Ekkert félag fannst.</p>
          <div class="club-grid">
            {rows.map((f) => (
              <a href={'/felag/' + f.slug} data-text={`${f.name} ${f.sports} ${f.area}`.toLowerCase()}>
                <span class="club-logo">{f.logo ? <img src={f.logo} alt="" loading="lazy" /> : f.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 3)}</span>
                <span><strong>{f.name}</strong><small>{f.sports}</small></span>
              </a>
            ))}
          </div>
        </>
      );
      break;
    }
    case 'office': {
      // Skrifstofa HSK: tengiliðaspjöld og starfsfólk úr Forsíða og stillingar
      const db = c.env.DB;
      const [address, phone, email, hours, staffJson] = await Promise.all([
        getSetting(db, 'contact_address', 'Selinu, Engjavegi 48, 800 Selfossi'), getSetting(db, 'contact_phone', '482 1189'),
        getSetting(db, 'contact_email', 'hsk@hsk.is'), getSetting(db, 'office_hours', ''), getSetting(db, 'office_staff', '[]'),
      ]);
      const staff = parseBoard(staffJson);
      moduleView = (
        <div class="office">
          <ul class="office-cards">
            <li><Icon name="pin" /><span class="oc-lbl">Heimilisfang</span><strong>{address}</strong>
              <a href={'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(address)} rel="noopener">Sjá á korti</a></li>
            <li><Icon name="phone" /><span class="oc-lbl">Sími</span><Phone value={phone} plain class="oc-big" /></li>
            <li><Icon name="mail" /><span class="oc-lbl">Netfang</span><Email value={email} plain class="oc-big" /></li>
            {hours && <li><Icon name="clock" /><span class="oc-lbl">Opnunartími</span>{hours.split('\n').map((l) => <span>{l}</span>)}</li>}
          </ul>
          {staff.length > 0 && <section class="club-board" aria-labelledby="starfsfolk-h"><h2 id="starfsfolk-h">Starfsfólk</h2><BoardList members={staff} /></section>}
        </div>
      );
      break;
    }
    case 'committees': {
      const rows = await all<{ id: number; name: string; body: string; board: string }>(c.env.DB, 'SELECT id, name, body, board FROM committees ORDER BY sort, name');
      // Mót og viðburðir fram undan sem nefndin heldur (Mótshaldari í vefumsjón)
      const upcoming = await all<EventRow & { committee_id: number }>(c.env.DB,
        "SELECT id, kind, title, starts_at, ends_at, location, sport, image, committee_id FROM events WHERE committee_id IS NOT NULL AND status = 'published' AND coalesce(ends_at, starts_at) >= date('now') ORDER BY starts_at");
      moduleView = (
        <>
          <div class="filter-row" role="search" aria-label="Leita í stjórn, nefndum og ráðum">
            <FilterField id="nefnd-leit" label="Leit">
              <input id="nefnd-leit" type="search" placeholder="Nafn nefndar eða einstaklings" data-filter=".committee-list > details" data-empty="#nefnd-tomt" />
            </FilterField>
          </div>
          <p id="nefnd-tomt" class="filter-empty" hidden>Engin nefnd eða manneskja fannst.</p>
          {/* Hver nefnd opnast í felliglugga; leit opnar þær sem passa */}
          <div class="accordion committee-list">{rows.map((r) => (
            <details class="acc" id={slugify(r.name)} data-text={`${r.name} ${parseBoard(r.board).map((m) => `${m.role} ${m.name}`).join(' ')} ${plainText(r.body)}`.toLowerCase()}>
              <summary>{r.name}<Icon name="chevronDown" /></summary>
              <div class="acc-body">
                {parseBoard(r.board).length > 0 && <BoardList members={parseBoard(r.board)} />}
                <Prose html={r.body} />
                {upcoming.some((e) => e.committee_id === r.id) && <><h3>Á döfinni</h3><ul class="event-list">{upcoming.filter((e) => e.committee_id === r.id).map((e) => <EventItem e={e} />)}</ul></>}
              </div>
            </details>
          ))}</div>
        </>
      );
      break;
    }
    case 'documents': {
      // Fundargerðir og skjöl: leit í titli og lýsingu, ár og flokkur; skjöl flokkuð eftir árum
      const cat = c.req.query('flokkur') || '';
      const term = (c.req.query('q') || '').trim().slice(0, 100);
      const year = /^\d{4}$/.test(c.req.query('ar') || '') ? c.req.query('ar')! : '';
      const where: string[] = [DOC_OK('documents')];
      const params: unknown[] = [];
      if (cat) { where.push('category = ?'); params.push(cat); }
      if (year) { where.push("substr(date, 1, 4) = ?"); params.push(year); }
      for (const w of term.split(/\s+/).filter(Boolean)) { where.push('(title LIKE ? OR body LIKE ? OR content LIKE ?)'); params.push(`%${w}%`, `%${w}%`, `%${w}%`); }
      const rows = await all<{ id: number; title: string; category: string; date: string; file: string; body: string; has_content: number }>(c.env.DB,
        `SELECT id, title, category, date, file, body, content <> '' AS has_content FROM documents ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY date DESC LIMIT 500`, ...params);
      const cats: Record<string, string> = { fundargerd: 'Fundargerðir', arsskyrsla: 'Ársskýrslur', arsreikningur: 'Ársreikningar', log: 'Lög og reglugerðir', eydublad: 'Eyðublöð', aaetlun: 'Stefnur og áætlanir', met: 'Metaskrár', annad: 'Annað' };
      // Inngangstexti flokks: undirsíða skjalasafnsins með sama slóðarheiti og flokkurinn
      const intro = cat ? children.find((ch) => ch.slug === cat) : undefined;
      // Aðeins flokkar og ár sem innihalda skjöl eru í boði
      const used = new Set((await all<{ category: string }>(c.env.DB, 'SELECT DISTINCT category FROM documents')).map((r) => r.category));
      const shown = Object.entries(cats).filter(([k]) => used.has(k));
      const years = (await all<{ y: string }>(c.env.DB, "SELECT DISTINCT substr(date, 1, 4) AS y FROM documents WHERE date IS NOT NULL AND date <> '' ORDER BY y DESC")).map((r) => r.y).filter(Boolean);
      const byYear = new Map<string, typeof rows>();
      for (const d of rows) { const y = (d.date || '').slice(0, 4) || 'Án dagsetningar'; byYear.set(y, [...(byYear.get(y) ?? []), d]); }
      moduleView = (
        <>
          <form action={base} method="get" class="filter-row" role="search" aria-label="Leita í fundargerðum og skjölum" data-section-search>
            <SectionSearchField term={term} placeholder="T.d. stjórnarfundur, ársskýrsla eða frjálsíþróttaráð" />
            <YearFilter id="ar" years={years} year={year} />
            {shown.length > 1 && <FilterField id="document-category" label="Flokkur">
              <select id="document-category" name="flokkur">
                <option value="">Allir flokkar</option>
                {shown.map(([key, title]) => <option value={key} selected={cat === key}>{title}</option>)}
              </select>
            </FilterField>}
            <button class="btn">Leita</button>
          </form>
          <div id="section-results" data-count={rows.length}>
            {intro && <div class="cat-intro"><Prose html={intro.body} /></div>}
            {rows.length === 0 && <p class="muted">Engin skjöl fundust. Prófaðu annað leitarorð eða veldu „Öll ár“.</p>}
            {[...byYear].map(([y, list]) => (
              <section class="month-group">
                <h2>{y}</h2>
                <ul class="doc-list">
                  {list.map((d) => (
                    <li>
                      <time>{dateLong(d.date)}</time>
                      {d.file || d.has_content ? (
                        // Texti skjalsins opnast í glugga á síðunni; PDF opnast í glugga vafrans. Frumskjalið má sækja.
                        <div class="doc-main">
                          <DocLink page={d.has_content ? '/skjal/' + d.id : null} file={d.file} title={d.title} icon />
                          {d.body && <div class="doc-desc"><Prose html={d.body} /></div>}
                        </div>
                      ) : <details><summary>{d.title}</summary><Prose html={d.body} /></details>}
                      <span class="muted small">{cats[d.category] ?? d.category}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <DocDialog />
        </>
      );
      break;
    }
    case 'albums': {
      // Myndasöfn: leit í heiti og lýsingu og ár, með leit við innslátt
      const page = pageNum(c);
      const term = (c.req.query('q') || '').trim().slice(0, 100);
      const year = /^\d{4}$/.test(c.req.query('ar') || '') ? c.req.query('ar')! : '';
      const where: string[] = [ALBUM_OK('albums')];
      const params: unknown[] = [];
      if (year) { where.push('substr(date, 1, 4) = ?'); params.push(year); }
      for (const w of term.split(/\s+/).filter(Boolean)) { where.push('(title LIKE ? OR description LIKE ?)'); params.push(`%${w}%`, `%${w}%`); }
      const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
      const rows = await all<{ slug: string; title: string; cover: string; date: string }>(c.env.DB,
        `SELECT slug, title, coalesce(nullif(cover, ''), (SELECT src FROM photos p WHERE p.album_id = albums.id ORDER BY sort LIMIT 1), '') AS cover, date FROM albums ${w} ORDER BY date DESC LIMIT ? OFFSET ?`,
        ...params, 25, (page - 1) * 24);
      const total = (await one<{ n: number }>(c.env.DB, `SELECT count(*) AS n FROM albums ${w}`, ...params))?.n ?? 0;
      const years = (await all<{ y: string }>(c.env.DB, `SELECT DISTINCT substr(date, 1, 4) AS y FROM albums WHERE date <> '' AND ${ALBUM_OK('albums')} ORDER BY y DESC`)).map((r) => r.y).filter(Boolean);
      moduleView = (
        <>
          <form action={base} method="get" class="filter-row" role="search" aria-label="Leita í myndasöfnum" data-section-search>
            <SectionSearchField term={term} placeholder="T.d. landsmót, glíma eða Selfoss" />
            <YearFilter id="ar" years={years} year={year} />
            <button class="btn">Leita</button>
          </form>
          <div id="section-results" data-count={total}>
            <p class="muted small">{total === 1 ? '1 myndasafn' : `${total.toLocaleString('de-DE')} myndasöfn`}</p>
            {rows.length === 0 && <p class="muted">Engin myndasöfn fundust. Prófaðu annað leitarorð eða veldu „Öll ár“.</p>}
            <div class="album-grid">
              {rows.slice(0, 24).map((a) => (
                <a class="album-card" href={'/album/' + a.slug}>
                  <div class="thumb">{a.cover ? <img src={a.cover} alt="" loading="lazy" /> : <img class="ph" src="/img/hsk-merki.svg" alt="" />}</div>
                  <strong>{a.title}</strong><small>{/-01-01/.test(a.date) ? a.date.slice(0, 4) : dateLong(a.date)}</small>
                </a>
              ))}
            </div>
            <Pager page={page} hasNext={rows.length > 24} base={sectionUrl(base, { ar: year, q: term })} />
          </div>
        </>
      );
      break;
    }
    case 'subpages':
    case 'laws': {
      // Sjálfvirkur tenglalisti yfir undirsíður. „laws“ flokkar í Lög, Reglugerðir og Aðrar reglur eftir upphafi titils.
      const list = (items: PageRow[]) => (
        <ul class="link-list">{items.map((ch) => <li><a href={'/' + ch.path}>{ch.title}</a></li>)}</ul>
      );
      if (p.module === 'subpages') {
        moduleView = <div class="prose">{list(children)}</div>;
      } else {
        const groups: [string, PageRow[]][] = [
          ['Lög', children.filter((ch) => /^lög\b/i.test(ch.title))],
          ['Reglugerðir', children.filter((ch) => /^reglugerð/i.test(ch.title))],
        ];
        groups.push(['Aðrar reglur', children.filter((ch) => !groups.some(([, g]) => g.includes(ch)))]);
        // Hver regla opnast í felliglugga innan síns flokks
        moduleView = groups.filter(([, g]) => g.length).map(([title, g]) => (
          <section class="acc-group">
            <h2>{title}</h2>
            <div class="accordion">{g.map((ch) => <details class="acc" id={ch.slug}><summary>{ch.title}<Icon name="chevronDown" /></summary><div class="acc-body"><Prose html={ch.body} /></div></details>)}</div>
          </section>
        ));
      }
      break;
    }
    case 'sponsors': {
      const rows = await all<{ name: string; logo: string; url: string; tier: string }>(c.env.DB, "SELECT name, logo, url, tier FROM sponsors ORDER BY CASE tier WHEN 'styrktaradili' THEN 0 ELSE 1 END, sort, name");
      const tiers: Record<string, string> = { styrktaradili: 'Styrktaraðilar', samstarfsadili: 'Samstarfsaðilar' };
      moduleView = Object.entries(tiers).map(([k, label]) => {
        const list = rows.filter((r) => r.tier === k);
        return list.length ? (
          <section class="sponsor-section"><h2>{label}</h2>
            <div class="sponsor-grid">{list.map((s) => <a href={s.url || undefined} rel="noopener">{s.logo ? <img src={s.logo} alt={s.name} /> : <strong>{s.name}</strong>}</a>)}</div>
          </section>
        ) : null;
      });
      break;
    }
  }
  // Hliðarvalmynd hlutans (t.d. allt undir „Um HSK“): síður sem eru í valmynd, núverandi síða merkt
  const top = p.parent_id ? crumbs[0] : { title: p.title, path: '/' + p.path };
  const sectionPath = top.path.slice(1);
  const section = await sectionPages(c.env.DB, sectionPath);
  const topModule = p.parent_id ? (await one<{ module: string }>(c.env.DB, 'SELECT module FROM pages WHERE path = ?', sectionPath))?.module : p.module;
  // Undirsíður sem eru hvorki í valmynd né tengdar í textanum birtast sem listi neðst
  const linked = new Set([...p.body.matchAll(/href="\/?([^"#?]+)/g)].map((m) => m[1].replace(/\/$/, '')));
  const inNav = new Set(section.map((x) => x.path));
  const extra = p.module ? [] : children.filter((ch) => !linked.has(ch.path) && !inNav.has(ch.path));
  const body = withRecordLink(await inlineSections(c.env.DB, p.module === 'grant' ? grantPageIntro(p.body) : p.body));
  return render(c, p.title, (
    <>
      <PageHead title={p.title} crumbs={crumbs} />
      <SectionTabs title={top.title} path={'/' + p.path} tabs={section.map((tab) => ({ ...tab, path: '/' + tab.path }))}
        overview={topModule !== 'first' ? top.path : undefined} />
      <div class="wrap block page-layout">
        <div class="page-main">
          {body && <Prose html={body} />}
          {moduleView}
          {extra.length > 0 && <div class="prose"><ul class="link-list">{extra.map((ch) => <li><a href={'/' + ch.path}>{ch.title}</a></li>)}</ul></div>}
        </div>
      </div>
    </>
  ), { description: plainText(p.body, 160) || undefined, lang: p.path === 'en' ? 'en' : undefined, fresh: p.module === 'records' });
});

export async function notFound(c: Context<AppEnv>) {
  return render(c, 'Síða fannst ekki', (
    <>
      <PageHead title="Síða fannst ekki" />
      <div class="wrap block">
        <p>Síðan sem þú leitaðir að er ekki til eða hefur verið færð.</p>
        <form action="/leit" method="get" class="filter-row search-big" role="search" aria-label="Leita á vefnum">
          <FilterField id="q404" label="Leit"><input id="q404" name="q" type="search" placeholder="Leita á vefnum" /></FilterField>
          <button class="btn">Leita</button>
        </form>
        <p><a href="/"><Icon name="chevronLeft" />Forsíða</a></p>
      </div>
    </>
  ), { status: 404 });
}

export default app;
