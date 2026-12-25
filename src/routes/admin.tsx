import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Child } from 'hono/jsx';
import {
  type AppEnv, type User, all, one, run, sanitizeHtml, uniqueSlug, slugify, logRevision, getSetting, setSetting,
  dateLong, dateTime, nowIso, plainText, fmtNum,
} from '../lib';
import {
  loadUser, requireUser, VIEW_COOKIE, resolveLoginUser, createLoginToken, consumeLoginToken, loginTokenValid, startSession, endSession, can,
  googleEnabled, googleAuthUrl, googleEmailFromCode, msEnabled, msAuthUrl, msEmailFromCode, randomId, passwordLogin, hashPassword, verifyPassword,
  endOtherSessions, garbledName,
} from '../auth';
import { sendMail, notifyAdmins } from '../mail';
import { type GrantField, type GrantFieldType, type GrantRound, GRANT_FIELD_TYPES, GRANT_CORE, GRANT_FIXED_LABELS, DEFAULT_GRANT_FORM, ROUND_KINDS, ROUND_STATUS, grantForm, landsmotCap, todayIso } from '../grant';
import { archivedRecords } from '../record-catalogue-data';
import { catalogueRows } from '../record-rows';
import { AGE_GROUPS, canonicalEvent, currentRecords, EVENT_GROUP_ORDER, eventGroup, groupLabel, isSwimEvent, SWIM_CATEGORY } from '../record-catalogue';
import { RECORD_CATEGORIES } from '../content-types';
import { BOARD_ROLES, OFFICE_ROLES } from '../content-types';
import { RecordCatalogue } from '../views/record-catalogue';
import { DEFAULT_TILES, samskiptiAccess, samskiptiOwner, motAccess, safeHref } from '../lib';
import { contentTypes, getType, STATUS_LABELS, type ContentType, type Field } from '../content-types';
import { AdminLayout, FieldInput, StatusPill } from '../views/admin';
import { Icon } from '../views/icons';
import { raw } from 'hono/html';
import { MAX_RECORD_FILE, uploadedRecordKey, validateRecordSheets } from '../record-books';
import { asset } from '../static';
import { samskiptiRoutes } from './samskipti';
import { athleteParts, nameKey, preToTables, refreshEntries, stripKennitolur } from '../result-entries';
import { type DupeKey, type DupeReason, DUPE_REASONS, findDupes, groupDupes, isShortForm } from '../athlete-dupes';
import { type AthleteOverride, HIDDEN_KEYS, getOverride, mergeAthlete, mergedFrom, setDetails, setHidden, unmergeAthlete } from '../athletes';
import { skilRoutes, registerClubSkil, dropPrivateReports } from './skil';
import { mediaUses } from '../media-uses';
import { deleteVariants, sized } from '../media';
import { registerThing } from './thing';
import { registerHreinsun } from './hreinsun';
import { registerYfirferd, yfirferdBadge } from './yfirferd';
import { registerUmferd } from './umferd';
import { registerHjalp } from './hjalp';
import { registerLeit } from './leit';
import { registerInnlestur } from './innlestur';
import { namesOf, sagaItems, lowName } from '../saga-index';
import { registerFolk, PeopleTabs, staleBoards, clubBoardDue, upcomingBirthdays, HONOR_SUGGESTIONS } from './folk';
import { DashHead, DashSection, Spark, MonthBars, MONTHS_SHORT, MONTHS, greeting } from '../views/dash';
import { docxToHtml } from '../docx';
import { syncPeople } from '../people';
import { KINDS } from '../campaigns';
import { registerMot } from './mot';
import { grantClassifier, mergeUnmatched } from '../grant-stats';
import { AREAS, areaAllows, parseAreas } from '../access';
import { FEATURES, featureFlags, featureForPath, isMaster, masterView, setFeature } from '../features';
import { FORM_FIELD_TYPES, PAGE_TYPES, type FormField, entryCount, fieldsFromForm, formEntries, formState, getPageForm } from '../page-forms';
import { type Person, canSeeKt, foldSql, personLog, revealKt, searchPersons, setPersonKt } from '../persons';
import { dmy as dmyKt, maskKt, parseKt, ktEnabled, ktHash } from '../kennitala';

const app = new Hono<AppEnv>();
type Row = Record<string, unknown> & { id: number };

const MESSAGES: Record<string, string> = {
  vistad: 'Vistað.', birt: 'Birt á vefnum.', eytt: 'Eytt.', sent: 'Sent til samþykktar. Starfsfólk HSK fær tilkynningu.',
  lesin: 'Öll úrslit hafa verið lesin upp á nýtt.', samthykkt: 'Samþykkt og birt.', hafnad: 'Hafnað. Sendandi fær athugasemdina.', endurheimt: 'Eldri útgáfa endurheimt.',
  bodid: 'Notandi stofnaður og boð sent.', stofnadur: 'Notandi stofnaður. Láttu hann fá netfangið og lykilorðið til að skrá sig inn á /stjorn.', myndir: 'Myndir uppfærðar.',
  tilvisun: 'Tilvísun vistuð. Gestir sem fara á gömlu slóðina lenda nú á nýju síðunni.',
  'bodid-ekki': 'Notandinn var stofnaður en ekki tókst að senda boðspóst. Hann getur samt skráð sig inn á /stjorn með netfanginu sínu.',
};

function isStaff(u: User) { return u.role === 'admin' || u.role === 'editor'; }
// Myndasöfn og allar skrár eru ein síða í vefumsjón, með flipum
function MediaTabs({ user, on }: { user: User; on: 'myndasofn' | 'skrar' }) {
  const both = user.areas ? ['myndasofn', 'skrar'].every((k) => user.areas!.includes(k)) : isStaff(user);
  if (!both) return null;
  return <nav class="subtabs"><a href="/stjorn/myndasofn" class={on === 'myndasofn' ? 'on' : undefined} aria-current={on === 'myndasofn' ? 'page' : undefined}>Myndasöfn</a><a href="/stjorn/skrar" class={on === 'skrar' ? 'on' : undefined} aria-current={on === 'skrar' ? 'page' : undefined}>Allar myndir og skjöl</a></nav>;
}

async function page(c: Context<AppEnv>, title: string, active: string, body: Child, opts: { error?: string; status?: number } = {}) {
  const user = c.get('user');
  let pending = 0;
  let applications = 0;
  if (user && (user.role === 'admin' || user.role === 'editor') && (masterView(c) || (await featureFlags(c.env.DB)).umsoknir)) {
    applications = (await one<{ n: number }>(c.env.DB, "SELECT count(*) AS n FROM applications WHERE status = 'ny'"))?.n ?? 0;
  }
  if (user?.role === 'admin') {
    const r = await one<{ n: number }>(c.env.DB, "SELECT (SELECT count(*) FROM news WHERE status = 'pending') + (SELECT count(*) FROM events WHERE status = 'pending') AS n");
    pending = r?.n ?? 0;
  }
  // Sýn: aðeins raunverulegur stjórnandi fær valið
  const realUser = c.get('realUser') ?? null;
  let viewAs: { current: string; label: string; clubs: { id: number; name: string }[] } | undefined;
  if (realUser || user?.role === 'admin') {
    const clubs = await all<{ id: number; name: string }>(c.env.DB, 'SELECT id, name FROM clubs ORDER BY name');
    // Eigandinn í Stjórnanda-sýn er með realUser en sama hlutverk; það er sjálfgefna sýnin, ekki takmörkuð
    const current = !realUser ? (masterView(c) ? 'master' : '') : user!.role === 'admin' ? '' : user!.role === 'club' ? `club:${user!.club_id}` : 'editor';
    const label = !realUser || user!.role === 'admin' ? '' : user!.role === 'club' ? `félagsaðgangur – ${clubs.find((cl) => cl.id === user!.club_id)?.name ?? 'óþekkt félag'}` : 'ritstjóri';
    viewAs = { current, label, clubs };
  }
  const flash = MESSAGES[c.req.query('m') || ''];
  const isOwner = samskiptiOwner(c.env, realUser ?? user ?? null);
  const samskipti = await samskiptiAccess(c.env, user ?? null, !!realUser);
  const motakerfi = await motAccess(c.env, user ?? null, !!realUser);
  // Master: hlutar sem slökkt er á sjást ekki í valmynd (eigandinn sér allt nema hann noti „Sýn“)
  const flags = await featureFlags(c.env.DB);
  const features: Record<string, boolean> = masterView(c) ? Object.fromEntries(FEATURES.map((f) => [f.key, true])) : flags;
  const yfirferd = features.yfirferd && user && !user.areas && (user.role === 'admin' || user.role === 'editor') ? await yfirferdBadge(c.env.DB) : null;
  c.header('Cache-Control', 'no-store');
  return c.html('<!doctype html>' + (
    <AdminLayout title={title} user={user} active={active} flash={flash} error={opts.error} pending={pending} applications={applications} samskipti={samskipti} motakerfi={motakerfi} features={features} master={isOwner} masterMenu={masterView(c)} yfirferd={yfirferd} viewAs={viewAs}>{body}</AdminLayout>
  ).toString(), (opts.status ?? 200) as 200);
}

app.use('*', loadUser);

// ---------- Innskráning ----------

app.get('/innskraning', async (c) => {
  if (c.get('user')) return c.redirect('/stjorn');
  const err = c.req.query('villa');
  return page(c, 'Innskráning', '', (
    <div class="login-box">
      <img src="/img/hsk-merki.svg" alt="" width="64" />
      <h1>Vefumsjón HSK</h1>
      {err && <div class="flash err" role="status">{LOGIN_ERRORS[err] ?? LOGIN_ERRORS.adgangur}</div>}
      <form method="post" action="/stjorn/innskraning/lykilord">
        <label for="pw-email">Netfang</label>
        <input id="pw-email" name="email" type="email" required autocomplete="username" />
        <label for="pw">Lykilorð</label>
        <input id="pw" name="password" type="password" required autocomplete="current-password" />
        <p class="forgot"><a href="/stjorn/innskraning/gleymt" data-forgot>Gleymt lykilorð?</a></p>
        <button class="btn">Skrá inn</button>
      </form>
      {(msEnabled(c.env) || googleEnabled(c.env)) && <p class="or"><span>eða</span></p>}
      {googleEnabled(c.env) && <a class="btn ghost" href="/stjorn/google"><img src="/img/innskraning/google.svg" alt="" width="20" height="20" />Skrá inn með Google</a>}
      {msEnabled(c.env) && <a class="btn ghost" href="/stjorn/microsoft"><img src="/img/innskraning/microsoft.svg" alt="" width="20" height="20" />Skrá inn með Microsoft</a>}
      <p class="muted small">Notaðu netfangið sem þér var boðið með. Ef þú hefur ekki sett lykilorð smellir þú á <strong>Gleymt lykilorð?</strong> og færð tengil í tölvupósti.</p>
    </div>
  ));
});

app.get('/innskraning/gleymt', async (c) => {
  if (c.get('user')) return c.redirect('/stjorn/adgangur');
  return page(c, 'Gleymt lykilorð', '', (
    <div class="login-box">
      <img src="/img/hsk-merki.svg" alt="" width="64" />
      <h1>Gleymt lykilorð</h1>
      <p>Sláðu inn netfangið þitt. Við sendum þér tengil til að skrá þig inn og velja nýtt lykilorð. Þetta á líka við ef þú hefur aldrei sett lykilorð.</p>
      <form method="post" action="/stjorn/innskraning/gleymt">
        <label for="email">Netfang</label>
        <input id="email" name="email" type="email" required autocomplete="email" value={c.req.query('netfang') ?? ''} />
        <button class="btn">Senda tengil</button>
      </form>
      <p><a class="back" href="/stjorn/innskraning"><Icon name="chevronLeft" />Til baka</a></p>
    </div>
  ));
});

const LOGIN_ERRORS: Record<string, string> = {
  tengill: 'Innskráningartengillinn er útrunninn eða hefur þegar verið notaður. Biddu um nýjan.',
  adgangur: 'Þetta netfang hefur ekki aðgang að vefumsjón. Hafðu samband við skrifstofu HSK.',
  lykilord: 'Netfang eða lykilorð er rangt.',
  laest: 'Of margar rangar tilraunir. Reyndu aftur eftir 15 mínútur eða smelltu á „Gleymt lykilorð?“.',
};

app.post('/innskraning/lykilord', async (c) => {
  const form = await c.req.formData();
  const r = await passwordLogin(c.env, String(form.get('email') || ''), String(form.get('password') || ''));
  if (!r.user) return c.redirect('/stjorn/innskraning?villa=' + (r.locked ? 'laest' : 'lykilord'));
  await startSession(c, r.user);
  return c.redirect('/stjorn');
});

// Gleymt lykilorð: tengill í tölvupósti skráir inn og opnar „Minn aðgangur“ til að velja nýtt lykilorð
app.post('/innskraning/gleymt', async (c) => {
  const form = await c.req.formData();
  const email = String(form.get('email') || '').trim().toLowerCase();
  const user = await resolveLoginUser(c.env, email, false);
  let devLink = '';
  if (user) {
    const token = await createLoginToken(c.env, email);
    const link = `${c.env.SITE_URL}/stjorn/innskra?t=${encodeURIComponent(token)}&nytt=1`;
    const sent = await sendMail(c.env, email, 'Nýtt lykilorð á vef HSK',
      `Smelltu á tengilinn til að skrá þig inn í vefumsjón HSK og velja nýtt lykilorð:\n\n${link}\n\nTengillinn gildir í 20 mínútur og aðeins einu sinni. Ef þú baðst ekki um þetta máttu hunsa póstinn; lykilorðið þitt breytist ekki.`);
    if (!sent && c.env.DEV_LOGIN_LINKS === 'true') devLink = link;
  }
  return page(c, 'Athugaðu tölvupóstinn', '', (
    <div class="login-box">
      <img src="/img/hsk-merki.svg" alt="" width="64" />
      <h1>Athugaðu tölvupóstinn</h1>
      <p>Ef <strong>{email}</strong> hefur aðgang að vefumsjón fær það tengil á næstu mínútum til að skrá sig inn og velja nýtt lykilorð.</p>
      {devLink && (
        <div class="dev-box">
          <strong>Þróunarhamur:</strong> póstur er ekki stilltur, svo hér er tengillinn:
          <a href={devLink}>Skrá inn</a>
        </div>
      )}
      <p><a class="back" href="/stjorn/innskraning"><Icon name="chevronLeft" />Til baka</a></p>
    </div>
  ));
});
// Eldri slóð (innskráningartengill): sama og Gleymt lykilorð
app.post('/innskraning', (c) => c.redirect('/stjorn/innskraning/gleymt', 303));

// Tengillinn í póstinum opnar staðfestingarsíðu; hann er fyrst notaður þegar smellt er á hnappinn.
// Póstöryggiskerfi sem opna tengla sjálfkrafa eyða honum því ekki og breyta engu.
app.get('/innskra', async (c) => {
  const t = c.req.query('t') || '';
  if (!(await loginTokenValid(c.env, t))) return c.redirect('/stjorn/innskraning?villa=tengill');
  const nytt = !!c.req.query('nytt');
  return page(c, 'Skrá inn', '', (
    <div class="login-box">
      <img src="/img/hsk-merki.svg" alt="" width="64" />
      <h1>{nytt ? 'Nýtt lykilorð' : 'Skrá inn'}</h1>
      <p>{nytt ? 'Smelltu á hnappinn til að skrá þig inn og velja nýtt lykilorð. Núverandi lykilorð gildir þar til nýtt hefur verið vistað.' : 'Smelltu á hnappinn til að skrá þig inn í vefumsjón HSK.'}</p>
      <form method="post" action="/stjorn/innskra">
        <input type="hidden" name="t" value={t} />
        {nytt && <input type="hidden" name="nytt" value="1" />}
        <button class="btn">Skrá inn</button>
      </form>
    </div>
  ));
});

app.post('/innskra', async (c) => {
  const f = await c.req.formData();
  const email = await consumeLoginToken(c.env, String(f.get('t') || ''));
  if (!email) return c.redirect('/stjorn/innskraning?villa=tengill');
  const user = await resolveLoginUser(c.env, email, true);
  if (!user) return c.redirect('/stjorn/innskraning?villa=adgangur');
  await startSession(c, user);
  // Tengill úr „Gleymt lykilorð“ eða boðspósti: velja (nýtt) lykilorð. Gamla lykilorðið gildir þar til nýtt er vistað.
  if (f.get('nytt')) {
    await run(c.env.DB, "UPDATE users SET pw_reset_until = datetime('now', '+30 minutes'), failed_logins = 0, locked_until = NULL WHERE id = ?", user.id);
    return c.redirect('/stjorn/adgangur?nytt=1');
  }
  return c.redirect('/stjorn');
});

app.get('/google', (c) => {
  if (!googleEnabled(c.env)) return c.redirect('/stjorn/innskraning');
  const state = randomId(16);
  setCookie(c, 'hsk_oauth', state, { httpOnly: true, sameSite: 'Lax', path: '/stjorn', maxAge: 600, secure: c.env.SITE_URL.startsWith('https') });
  return c.redirect(googleAuthUrl(c.env, state));
});

app.get('/google/callback', async (c) => {
  const state = getCookie(c, 'hsk_oauth');
  deleteCookie(c, 'hsk_oauth', { path: '/stjorn' });
  if (!state || state !== c.req.query('state') || !c.req.query('code')) return c.redirect('/stjorn/innskraning?villa=adgangur');
  const g = await googleEmailFromCode(c.env, c.req.query('code')!);
  if (!g) return c.redirect('/stjorn/innskraning?villa=adgangur');
  const user = await resolveLoginUser(c.env, g.email, true);
  if (!user) return c.redirect('/stjorn/innskraning?villa=adgangur');
  // Nafn frá Google ef ekkert er skráð, eða ef eldri innskráning vistaði það skemmt (UTF-8 lesið sem Latin-1)
  if (g.name && (!user.name || user.name === g.email.split('@')[0] || (user.name !== g.name && user.name === garbledName(g.name)))) await run(c.env.DB, 'UPDATE users SET name = ? WHERE id = ?', g.name, user.id);
  await startSession(c, user);
  return c.redirect('/stjorn');
});

app.get('/microsoft', (c) => {
  if (!msEnabled(c.env)) return c.redirect('/stjorn/innskraning');
  const state = randomId(16);
  setCookie(c, 'hsk_oauth', state, { httpOnly: true, sameSite: 'Lax', path: '/stjorn', maxAge: 600, secure: c.env.SITE_URL.startsWith('https') });
  return c.redirect(msAuthUrl(c.env, state));
});

app.get('/microsoft/callback', async (c) => {
  const state = getCookie(c, 'hsk_oauth');
  deleteCookie(c, 'hsk_oauth', { path: '/stjorn' });
  if (!msEnabled(c.env) || !state || state !== c.req.query('state') || !c.req.query('code')) return c.redirect('/stjorn/innskraning?villa=adgangur');
  const m = await msEmailFromCode(c.env, c.req.query('code')!);
  if (!m) return c.redirect('/stjorn/innskraning?villa=adgangur');
  const user = await resolveLoginUser(c.env, m.email, true);
  if (!user) return c.redirect('/stjorn/innskraning?villa=adgangur');
  if (m.name && (!user.name || user.name === m.email.split('@')[0])) await run(c.env.DB, 'UPDATE users SET name = ? WHERE id = ?', m.name, user.id);
  await startSession(c, user);
  return c.redirect('/stjorn');
});

app.post('/utskra', async (c) => {
  await endSession(c);
  return c.redirect('/stjorn/innskraning');
});

// Stjórnendaborði á vefnum: site.js spyr hvaða síðu í vefumsjón á að opna fyrir þá slóð sem verið er að skoða
app.get('/stika', async (c) => {
  c.header('Cache-Control', 'no-store');
  const user = c.get('user');
  if (!user) return c.json({ ok: false }, 401);
  const db = c.env.DB;
  let slod = c.req.query('slod') || '/';
  try { slod = decodeURIComponent(slod); } catch { /* ógild slóð */ }
  const path = slod.replace(/[?#].*$/, '').replace(/\/+$/, '') || '/';
  let edit: { href: string; label: string; club_id?: number | null } | null = null;
  let m: RegExpMatchArray | null;
  if (path === '/') edit = { href: '/stjorn/stillingar', label: 'Breyta forsíðu' };
  else if ((m = path.match(/^\/frett\/([^/]+)$/))) {
    const r = await one<{ id: number; club_id: number | null }>(db, 'SELECT id, club_id FROM news WHERE slug = ?', m[1]);
    if (r) edit = { href: `/stjorn/frettir/${r.id}`, label: 'Breyta frétt', club_id: r.club_id };
  } else if ((m = path.match(/^\/vidburdur\/(\d+)$/))) {
    const r = await one<{ id: number; club_id: number | null }>(db, 'SELECT id, club_id FROM events WHERE id = ?', Number(m[1]));
    if (r) edit = { href: `/stjorn/vidburdir/${r.id}`, label: 'Breyta viðburði', club_id: r.club_id };
  } else if ((m = path.match(/^\/urslit\/(\d+)$/))) {
    edit = { href: `/stjorn/urslit/${m[1]}`, label: 'Breyta úrslitum' };
  } else if ((m = path.match(/^\/album\/([^/]+)$/))) {
    const r = await one<{ id: number }>(db, 'SELECT id FROM albums WHERE slug = ?', m[1]);
    if (r) edit = { href: `/stjorn/myndasofn/${r.id}`, label: 'Breyta albúmi' };
  } else if ((m = path.match(/^\/felag\/([^/]+)(\/urslit)?$/))) {
    const r = await one<{ id: number }>(db, 'SELECT id FROM clubs WHERE slug = ?', m[1]);
    if (r) edit = { href: `/stjorn/felog/${r.id}`, label: 'Breyta félagi', club_id: r.id };
  } else if ((m = path.match(/^\/mot\/hsk-met\/skra\/innflutt-(\d+)$/))) {
    edit = { href: `/stjorn/met/${m[1]}`, label: 'Breyta metaskrá' };
  } else if ((m = path.match(/^\/mot\/keppendur\/([^/]+)$/))) {
    edit = { href: `/stjorn/keppendur/${encodeURIComponent(m[1])}`, label: 'Laga keppandasíðu' };
  } else {
    const r = await one<{ id: number }>(db, 'SELECT id FROM pages WHERE path = ?', path.replace(/^\//, ''));
    if (r) edit = { href: `/stjorn/sidur/${r.id}`, label: 'Breyta síðu' };
  }
  // Félagsaðgangur fær aðeins tengil á eigið efni
  if (edit && user.role === 'club' && (edit.club_id == null || edit.club_id !== user.club_id)) edit = null;
  if (edit && user.areas && !areaAllows(user.areas, edit.href.replace(/^\/stjorn/, ''))) edit = null;
  const staff = isStaff(user);
  const add = staff
    ? [{ href: '/stjorn/frettir/nytt', label: 'Frétt' }, { href: '/stjorn/vidburdir/nytt', label: 'Mót eða viðburð' }, { href: '/stjorn/urslit/nytt', label: 'Úrslit' }, { href: '/stjorn/myndasofn/nytt', label: 'Albúm' }]
    : [{ href: '/stjorn/frettir/nytt', label: 'Frétt' }, { href: '/stjorn/vidburdir/nytt', label: 'Viðburð' }];
  const allowed = user.areas ? add.filter((a) => areaAllows(user.areas!, a.href.replace(/^\/stjorn/, ''))) : add;
  return c.json({ ok: true, name: user.name || user.email, edit: edit && { href: edit.href, label: edit.label }, add: allowed });
});

// Allt hér fyrir neðan krefst innskráningar
app.use('*', requireUser);

// Hlutar sem slökkt er á (Master) svara „ekki virkt“, nema eigandanum í eigin aðgangi
app.use('*', async (c, next) => {
  const f = featureForPath(new URL(c.req.url).pathname.replace(/^\/stjorn/, ''));
  if (!f || masterView(c) || (await featureFlags(c.env.DB))[f.key]) return next();
  return page(c, 'Ekki virkt', '', <><h1>Ekki virkt</h1><p class="lead">{f.label} er ekki virkt í vefumsjóninni.</p></>, { status: 404 });
});

// ---------- Master: hvað allir sjá í vefumsjón ----------

function masterOnly(c: Context<AppEnv>) {
  return masterView(c) ? null : c.text('Þú hefur ekki aðgang að þessu.', 403);
}

app.get('/master', async (c) => {
  const deny = masterOnly(c); if (deny) return deny;
  const flags = await featureFlags(c.env.DB);
  const row = (f: (typeof FEATURES)[number]) => (
    <tr>
      <td><label class="check"><input type="checkbox" name={'feat_' + f.key} id={'feat_' + f.key} value="1" checked={flags[f.key]} /> <span><strong>{f.label}</strong>{f.extra && <> <span class="pill">Viðbót</span></>}</span></label></td>
      <td class="muted">{f.help}</td>
    </tr>
  );
  return page(c, 'Master', 'master', (
    <>
      <h1>Master</h1>
      <p class="lead">Veldu hvaða hlutar vefumsjónarinnar eru virkir fyrir starfsfólk HSK og aðildarfélög. Það sem ekki er hakað við hverfur úr valmyndinni og slóðir þess svara „ekki virkt“. Aðeins þú sérð þessa síðu, og þú sérð alltaf allt nema þú skoðir vefumsjónina með „Sýn“.</p>
      <form method="post" action="/stjorn/master">
        <h2>Vefumsjón</h2>
        <div class="table-wrap"><table class="tbl" data-no-sort>
          <thead><tr><th>Virkt</th><th>Lýsing</th></tr></thead>
          <tbody>{FEATURES.filter((f) => !f.web).map(row)}</tbody>
        </table></div>
        <h2>Opni vefurinn</h2>
        <div class="table-wrap"><table class="tbl" data-no-sort>
          <thead><tr><th>Virkt</th><th>Lýsing</th></tr></thead>
          <tbody>{FEATURES.filter((f) => f.web).map(row)}</tbody>
        </table></div>
        <button class="btn">Vista</button>
      </form>
      <p class="muted small">Til að sjá vefumsjónina eins og aðrir: veldu „Ritstjóri“ eða félag undir „Sýn“ efst á síðunni.</p>
    </>
  ));
});

app.post('/master', async (c) => {
  const deny = masterOnly(c); if (deny) return deny;
  const form = await c.req.formData();
  for (const f of FEATURES) await setFeature(c.env.DB, f, form.get('feat_' + f.key) === '1');
  await logRevision(c.env.DB, 'settings', 0, (c.get('realUser') ?? c.get('user'))!.id, 'update', { master: Object.fromEntries(FEATURES.map((f) => [f.key, form.get('feat_' + f.key) === '1'])) });
  return c.redirect('/stjorn/master?m=vistad');
});

// Notandi með hlutverk (t.d. Ljósmyndari) sér aðeins svæði hlutverksins; yfirlitið vísar á fyrsta svæðið
app.use('*', async (c, next) => {
  const u = c.get('user');
  if (!u?.areas) return next();
  const path = new URL(c.req.url).pathname.replace(/^\/stjorn/, '') || '/';
  if (path === '/') {
    const first = AREAS.find((a) => u.areas!.includes(a.key));
    return first ? c.redirect(first.href) : page(c, 'Enginn aðgangur', 'home', <p class="lead">Hlutverkið þitt nær ekki yfir neitt svæði í vefumsjón. Hafðu samband við skrifstofu HSK.</p>);
  }
  if (!areaAllows(u.areas, path)) return c.text('Þú hefur ekki aðgang að þessu.', 403);
  return next();
});

// Samskipti: fjöldapóstur (útsendingar, tengiliðir, niðurstöður). Viðbót sem sést aðeins þeim sem hafa aðgang (sjá samskiptiAccess).
const samskiptiGuard: MiddlewareHandler<AppEnv> = async (c, next) => (await samskiptiAccess(c.env, c.get('user') ?? null, !!c.get('realUser'))) ? next() : c.notFound();
app.use('/samskipti', samskiptiGuard);
app.use('/samskipti/*', samskiptiGuard);
app.route('/samskipti', samskiptiRoutes(page));
app.route('/skil', skilRoutes(page));
registerClubSkil(app, page);
registerThing(app, page);
registerHreinsun(app, page, mediaUses);
registerUmferd(app, page);
registerHjalp(app, page);
registerLeit(app, page);
registerFolk(app, page, staffOnly);
registerInnlestur(app, page, staffOnly);
registerYfirferd(app, page, { dupes: (c, path) => dupesView(c, path), fixes: (db) => fixesView(db), mediaUses });
registerMot(app, page);

// „Sýn“: stjórnandi skoðar vefumsjónina sem ritstjóri eða félagsaðgangur tiltekins félags
app.post('/syn', async (c) => {
  const real = c.get('realUser') ?? c.get('user')!;
  if (real.role !== 'admin') return c.text('Þú hefur ekki aðgang að þessu.', 403);
  const v = String((await c.req.formData()).get('syn') ?? '');
  const club = v.match(/^club:(\d+)$/);
  // Master: aðeins eigandinn. Opni vefurinn sýnir þá viðbætur sem slökkt er á (t.d. póstlista á forsíðu), bara honum
  if (v === 'master' && !samskiptiOwner(c.env, real)) return c.text('Þú hefur ekki aðgang að þessu.', 403);
  if (v === 'master' || v === 'editor' || (club && await one(c.env.DB, 'SELECT id FROM clubs WHERE id = ?', Number(club[1])))) {
    setCookie(c, VIEW_COOKIE, v, { httpOnly: true, sameSite: 'Lax', path: '/', maxAge: 60 * 60 * 8, secure: c.env.SITE_URL.startsWith('https') });
  } else deleteCookie(c, VIEW_COOKIE, { path: '/' });
  // Vafrinn má ekki sýna síður úr skyndiminni sem voru sóttar í annarri sýn
  c.header('Clear-Site-Data', '"cache"');
  return c.redirect('/stjorn');
});

// ---------- Yfirlit ----------

app.get('/', async (c) => {
  const user = c.get('user')!;
  const db = c.env.DB;
  if (!isStaff(user)) {
    const club = await one<{ name: string }>(db, 'SELECT name FROM clubs WHERE id = ?', user.club_id ?? 0);
    const mine = await all<{ t: string; id: number; title: string; status: string; review_note: string; created_at: string }>(db,
      `SELECT 'frettir' AS t, id, title, status, review_note, created_at FROM news WHERE club_id = ?
       UNION ALL SELECT 'vidburdir', id, title, status, review_note, created_at FROM events WHERE club_id = ?
       ORDER BY created_at DESC LIMIT 30`, user.club_id ?? 0, user.club_id ?? 0);
    const waiting = mine.filter((r) => r.status === 'pending').length;
    const boardDue = user.club_id ? await clubBoardDue(db, user.club_id) : null;
    return page(c, 'Yfirlit', 'home', (
      <div class="dash">
        <DashHead title={greeting(user.name)} lead={<>Þú ert skráð/ur inn fyrir <strong>{club?.name ?? 'aðildarfélag'}</strong>. {waiting ? `${waiting === 1 ? '1 innsending bíður' : `${waiting} innsendingar bíða`} samþykktar HSK.` : 'Fréttir og viðburðir sem þú sendir inn birtast eftir að starfsfólk HSK hefur samþykkt þau.'}</>} />
        <div class="dash-body">
          <div class="dash-main">
            {boardDue && (
              <section class="panel attention">
                <h2>Uppfærið stjórn félagsins</h2>
                <p>{boardDue === 'vantar' ? 'Dagsetning aðalfundar hefur ekki verið skráð í Skil.' : boardDue === 'yfirfara' ? 'Stjórnin hefur ekki verið yfirfarin eftir síðasta aðalfund.' : 'Meira en ár er liðið frá skráðum aðalfundi.'} Skráið aðalfundinn í Skil og farið yfir stjórnina, líka ef hún er óbreytt.</p>
                <a class="btn" href={`/stjorn/felog/${user.club_id}/skil`}>Opna skil</a>
              </section>
            )}
            <DashSection n={1} title="Senda inn">
              <ul class="dash-actions">
                <li><a href="/stjorn/frettir/nytt"><Icon name="news" /><span><strong>Senda inn frétt</strong><small>Birtist eftir samþykki HSK</small></span><Icon name="arrowRight" /></a></li>
                <li><a href="/stjorn/vidburdir/nytt"><Icon name="calendar" /><span><strong>Senda inn viðburð</strong><small>Mót, námskeið eða annar viðburður</small></span><Icon name="arrowRight" /></a></li>
                <li><a href={`/stjorn/felog/${user.club_id ?? 0}`}><Icon name="users" /><span><strong>Uppfæra upplýsingar um félagið</strong><small>Stjórn, netfang, merki og fleira</small></span><Icon name="arrowRight" /></a></li>
              </ul>
            </DashSection>
            <DashSection n={2} title="Innsent efni">
              {mine.length === 0 ? <p class="muted">Ekkert innsent efni enn.</p> : (
                <table class="tbl">
                  <thead><tr><th>Heiti</th><th>Sent</th><th>Staða</th><th>Athugasemd</th></tr></thead>
                  <tbody>{mine.map((r) => (
                    <tr><td><a href={`/stjorn/${r.t}/${r.id}`}>{r.title}</a></td><td>{dateLong(r.created_at)}</td><td><StatusPill status={r.status} /></td><td>{r.review_note}</td></tr>
                  ))}</tbody>
                </table>
              )}
            </DashSection>
          </div>
        </div>
      </div>
    ));
  }
  const pending = await all<{ t: string; id: number; title: string; club: string | null; created_at: string }>(db,
    `SELECT 'frettir' AS t, n.id, n.title, cl.name AS club, n.created_at FROM news n LEFT JOIN clubs cl ON cl.id = n.club_id WHERE n.status = 'pending'
     UNION ALL SELECT 'vidburdir', e.id, e.title, cl.name, e.created_at FROM events e LEFT JOIN clubs cl ON cl.id = e.club_id WHERE e.status = 'pending'
     ORDER BY created_at`);
  const counts = await one<Record<string, number>>(db, `SELECT
    (SELECT count(*) FROM news WHERE status = 'published') AS news,
    (SELECT count(*) FROM news WHERE status = 'published' AND published_at >= date('now', '-30 days')) AS news30,
    (SELECT count(*) FROM events WHERE status = 'published' AND starts_at >= date('now')) AS upcoming,
    (SELECT count(*) FROM results) AS results, (SELECT count(*) FROM pages) AS pages,
    (SELECT count(*) FROM clubs) AS clubs, (SELECT count(*) FROM photos) AS photos, (SELECT count(*) FROM persons) AS persons`);
  const flags = await featureFlags(db);
  const newApps = masterView(c) || flags.umsoknir ? await all<{ id: number; title: string; created_at: string }>(db, "SELECT id, title, created_at FROM applications WHERE status = 'ny' ORDER BY created_at") : [];
  const yf = (masterView(c) || flags.yfirferd) ? await yfirferdBadge(db) : null;
  const recent = await all<{ entity: string; entity_id: number; action: string; created_at: string; who: string | null; data: string }>(db,
    'SELECT r.entity, r.entity_id, r.action, r.created_at, coalesce(u.name, u.email) AS who, r.data FROM revisions r LEFT JOIN users u ON u.id = r.user_id ORDER BY r.id DESC LIMIT 10');
  // Heiti úr töflunni sjálfri þegar sagan geymir það ekki (t.d. breyting á félagi eða eytt hlutverk)
  const NAME_TABLES = new Set(['clubs', 'access_roles', 'committees', 'sponsors', 'users', 'assemblies', 'albums', 'events', 'news', 'pages', 'results']);
  const NAME_COL: Record<string, string> = { news: 'title', pages: 'title', events: 'title', albums: 'title', results: 'title', assemblies: 'title', users: 'coalesce(nullif(name, \'\'), email)' };
  const recentNames = new Map<string, string>();
  for (const r of recent) {
    let has = false;
    try { const d = JSON.parse(r.data) ?? {}; has = !!(d.title || d.name || d.master); } catch { /* tómt */ }
    if (has || r.entity === 'settings' || !NAME_TABLES.has(r.entity)) continue;
    const row = await one<{ n: string }>(db, `SELECT ${NAME_COL[r.entity] ?? 'name'} AS n FROM ${r.entity} WHERE id = ?`, r.entity_id).catch(() => null);
    if (row?.n) recentNames.set(`${r.entity}:${r.entity_id}`, row.n);
  }
  // Umferð: gestir á dag síðustu 60 daga (tveir 30 daga gluggar til samanburðar)
  const visits = await all<{ day: string; n: number }>(db, "SELECT day, count(*) AS n FROM stats_visitors WHERE day >= date('now', '-59 days') GROUP BY day").catch(() => []);
  const vmap = new Map(visits.map((v) => [v.day, v.n]));
  const days = Array.from({ length: 60 }, (_, i) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - 59 + i); return vmap.get(d.toISOString().slice(0, 10)) ?? 0; });
  const v30 = days.slice(30).reduce((a, b) => a + b, 0), vPrev = days.slice(0, 30).reduce((a, b) => a + b, 0);
  const v7 = days.slice(53).reduce((a, b) => a + b, 0);
  // Fréttir birtar á mánuði, síðustu 12 mánuði
  const monthly = await all<{ m: string; n: number }>(db, "SELECT substr(published_at, 1, 7) AS m, count(*) AS n FROM news WHERE status = 'published' AND published_at >= date('now', 'start of month', '-11 months') GROUP BY m");
  const mmap = new Map(monthly.map((r) => [r.m, r.n]));
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 11 + i); return { label: MONTHS_SHORT[d.getUTCMonth()], name: MONTHS[d.getUTCMonth()], n: mmap.get(d.toISOString().slice(0, 7)) ?? 0 }; });
  const newsYear = months.reduce((a, m) => a + m.n, 0);
  const best = months.reduce((a, m) => (m.n > a.n ? m : a), months[0]);
  const next = await all<{ id: number; title: string; starts_at: string }>(db, "SELECT id, title, starts_at FROM events WHERE status = 'published' AND starts_at >= date('now') ORDER BY starts_at LIMIT 4");
  const latest = await all<{ id: number; title: string; published_at: string; author: string }>(db, "SELECT id, title, published_at, author FROM news WHERE status = 'published' ORDER BY published_at DESC LIMIT 3");
  const oldest = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso.replace(' ', 'T') + (iso.includes('Z') ? '' : 'Z'))) / 86400000));
  const boardsDue = await staleBoards(db);
  const birthdays = (await upcomingBirthdays(db, 30)).slice(0, 5);
  const tasks = (pending.length ? 1 : 0) + (newApps.length ? 1 : 0) + (yf ? 1 : 0) + (boardsDue ? 1 : 0);
  const diff = v30 - vPrev;
  return page(c, 'Yfirlit', 'home', (
    <div class="dash">
      <DashHead title={greeting(user.name)} lead={tasks === 0 ? 'Ekkert bíður þín í dag.' : tasks === 1 ? '1 mál bíður þín.' : `${tasks} mál bíða þín.`} aside={
        <a class="dash-card" href="/stjorn/umferd">
          <span class="dash-card-k">Gestir á vefnum</span>
          <strong>{fmtNum(v7)}</strong>
          <span class="dash-card-s">síðustu 7 daga</span>
          <Spark values={days.slice(30)} label={`Gestir á dag síðustu 30 daga, ${fmtNum(v30)} alls`} w={120} h={36} />
          <img src="/img/hsk-merki.svg" alt="" width="34" class="dash-card-logo" />
        </a>
      } />
      <div class="dash-body">
        <div class="dash-main">
          <DashSection n={1} title="Bíður þín" link={pending.length ? undefined : { href: '/stjorn/frettir', label: 'Allar fréttir' }}>
            <ul class="dash-tasks">
              {pending.length > 0 && (
                <li>
                  <span class="dash-big">{pending.length}</span>
                  <div><strong>Innsent efni bíður samþykktar</strong><small>Elsta: {oldest(pending[0].created_at)} {oldest(pending[0].created_at) === 1 ? 'dagur' : 'dagar'}</small>
                    <ul class="dash-items">{pending.slice(0, 5).map((p) => (
                      <li><a href={`/stjorn/${p.t}/${p.id}`}>{p.title}</a> <span class="muted">· {p.t === 'frettir' ? 'Frétt' : 'Mót eða viðburður'}{p.club ? ` · ${p.club}` : ''}</span></li>
                    ))}</ul>
                    {user.role !== 'admin' && <small>Aðeins stjórnendur geta samþykkt innsent efni.</small>}
                  </div>
                  <a class="dash-open" href={`/stjorn/${pending[0].t}/${pending[0].id}`}>Opna<Icon name="arrowRight" /></a>
                </li>
              )}
              {newApps.length > 0 && (
                <li>
                  <span class="dash-big">{newApps.length}</span>
                  <div><strong>Nýjar umsóknir í Verkefnasjóð</strong><small>Elsta: {oldest(newApps[0].created_at)} {oldest(newApps[0].created_at) === 1 ? 'dagur' : 'dagar'}</small></div>
                  <a class="dash-open" href="/stjorn/umsoknir">Opna<Icon name="arrowRight" /></a>
                </li>
              )}
              {yf ? (
                <li>
                  <span class="dash-big">{yf}</span>
                  <div><strong>Yfirferð gagna</strong><small>Opnar athugasemdir og misræmi sem HSK þarf að staðfesta eða leiðrétta</small></div>
                  <a class="dash-open" href="/stjorn/yfirferd">Opna<Icon name="arrowRight" /></a>
                </li>
              ) : null}
              {boardsDue > 0 && (
                <li>
                  <span class="dash-big">{boardsDue}</span>
                  <div><strong>Stjórnir félaga ekki uppfærðar</strong><small>Aðalfundur ekki skráður síðustu 13 mánuði</small></div>
                  <a class="dash-open" href="/stjorn/skil?stada=stjorn">Opna<Icon name="arrowRight" /></a>
                </li>
              )}
            </ul>
            <p class="dash-done"><Icon name="check" />{tasks === 0 ? 'Allt afgreitt: ekkert innsent efni, umsóknir eða yfirferð bíður.' : `Annað er afgreitt${pending.length ? '' : ': ekkert innsent efni bíður samþykktar'}.`}</p>
          </DashSection>

          <DashSection n={2} title="Staðan" link={{ href: '/stjorn/umferd', label: 'Umferð' }}>
            <div class="dash-stats">
              <a href="/stjorn/umferd">
                <span class="dash-k">Gestir síðustu 30 daga</span>
                <span class="dash-row"><strong>{fmtNum(v30)}</strong><Spark values={days.slice(30)} label="Gestir á dag síðustu 30 daga" /></span>
                <small>{vPrev ? <><span class={diff >= 0 ? 'up' : 'down'}>{diff >= 0 ? '+' : '−'}{fmtNum(Math.abs(diff))}</span> frá 30 dögum þar á undan</> : 'Talning hófst nýlega'}</small>
              </a>
              <a href="/stjorn/frettir">
                <span class="dash-k">Birtar fréttir</span>
                <span class="dash-row"><strong>{fmtNum(counts?.news ?? 0)}</strong><Spark values={months.map((m) => m.n)} label="Birtar fréttir á mánuði síðustu 12 mánuði" /></span>
                <small>{counts?.news30 ?? 0} síðustu 30 daga</small>
              </a>
              <a href="/stjorn/vidburdir">
                <span class="dash-k">Mót og viðburðir framundan</span>
                <span class="dash-row"><strong>{fmtNum(counts?.upcoming ?? 0)}</strong></span>
                <small>{next[0] ? <>Næst: {next[0].title}, {dateLong(next[0].starts_at)}</> : 'Ekkert skráð framundan'}</small>
              </a>
            </div>
            <dl class="dash-facts">
              <div><dt>Aðildarfélög</dt><dd><a href="/stjorn/felog">{fmtNum(counts?.clubs ?? 0)}</a></dd></div>
              <div><dt>Úrslit</dt><dd><a href="/stjorn/urslit">{fmtNum(counts?.results ?? 0)}</a></dd></div>
              <div><dt>Síður</dt><dd><a href="/stjorn/sidur">{fmtNum(counts?.pages ?? 0)}</a></dd></div>
              <div><dt>Myndir í söfnum</dt><dd><a href="/stjorn/myndasofn">{fmtNum(counts?.photos ?? 0)}</a></dd></div>
              <div><dt>Einstaklingaskrá</dt><dd><a href="/stjorn/einstaklingar">{fmtNum(counts?.persons ?? 0)}</a></dd></div>
            </dl>
            <figure class="dash-chart">
              <figcaption>
                <h3>{newsYear === 0 ? 'Engar fréttir birtar síðustu 12 mánuði' : `${fmtNum(newsYear)} fréttir birtar síðustu 12 mánuði, flestar í ${best.name}`}</h3>
                <p class="muted small">Birtar fréttir á mánuði</p>
              </figcaption>
              <MonthBars data={months} label="Birtar fréttir á mánuði síðustu 12 mánuði" />
            </figure>
          </DashSection>

          <DashSection n={3} title="Nýlegar breytingar">
            <table class="tbl">
              <thead><tr><th>Hvenær</th><th>Hver</th><th>Hvað</th></tr></thead>
              <tbody>{recent.map((r) => {
                const t = contentTypes.find((x) => x.table === r.entity);
                let title = '';
                let d: Record<string, unknown> = {};
                try { d = JSON.parse(r.data) ?? {}; title = String(d.title || d.name || ''); } catch { /* tómt */ }
                // Notendur og stillingar eru ekki efnistegundir: eigið heiti og slóð
                const what = r.entity === 'users' ? (r.action === 'create' ? 'notandann ' : 'notandanum ')
                  : r.entity === 'access_roles' && recentNames.has(`${r.entity}:${r.entity_id}`) ? 'hlutverkinu ' : '';
                if (r.entity === 'settings') title = d.master ? 'Master-stillingum' : 'Forsíðu og stillingum';
                title ||= recentNames.get(`${r.entity}:${r.entity_id}`) ?? '';
                const noun = ({ access_roles: 'hlutverk', clubs: 'félag', committees: 'nefnd', sponsors: 'styrktaraðila' } as Record<string, string>)[r.entity];
                if (!title && noun) title = `${noun} #${r.entity_id}`;
                const href = r.entity === 'pages' ? `/stjorn/sidur/${r.entity_id}` : r.entity === 'users' ? `/stjorn/notendur/${r.entity_id}`
                  : r.entity === 'access_roles' ? `/stjorn/notendur/hlutverk/${r.entity_id}`
                  : r.entity === 'settings' ? (d.master ? '/stjorn/master' : '/stjorn/stillingar') : t ? `/stjorn/${t.key}/${r.entity_id}` : '#';
                return <tr><td>{dateTime(r.created_at)}</td><td>{r.who ?? '—'}</td><td>{actionLabel(r.action)} {what}<a href={href}>{title || `#${r.entity_id}`}</a></td></tr>;
              })}</tbody>
            </table>
          </DashSection>
        </div>

        <aside class="dash-aside">
          <section>
            <h2 class="dash-aside-h">Skrá nýtt</h2>
            <ul class="dash-quick">
              <li><a href="/stjorn/frettir/nytt"><Icon name="news" />Skrá frétt</a></li>
              <li><a href="/stjorn/vidburdir/nytt"><Icon name="calendar" />Skrá mót eða viðburð</a></li>
              <li><a href="/stjorn/urslit/nytt"><Icon name="trophy" />Skrá úrslit</a></li>
              <li><a href="/stjorn/myndasofn/nytt"><Icon name="image" />Skrá myndaalbúm</a></li>
              <li><a href="/stjorn/sidur/nytt"><Icon name="layout" />Skrá síðu</a></li>
            </ul>
          </section>
          {latest.length > 0 && (
            <section>
              <h2 class="dash-aside-h">Nýjast á vefnum</h2>
              <ul class="dash-news">{latest.map((n) => (
                <li><a href={`/stjorn/frettir/${n.id}`}>{n.title}</a><small>{[n.author, dateLong(n.published_at)].filter(Boolean).join(' · ')}</small></li>
              ))}</ul>
              <a class="dash-more" href="/stjorn/frettir">Allar fréttir<Icon name="arrowRight" /></a>
            </section>
          )}
          {next.length > 0 && (
            <section>
              <h2 class="dash-aside-h">Næstu mót og viðburðir</h2>
              <ul class="dash-news">{next.map((e) => (
                <li><a href={`/stjorn/vidburdir/${e.id}`}>{e.title}</a><small>{dateLong(e.starts_at)}</small></li>
              ))}</ul>
              <a class="dash-more" href="/stjorn/vidburdir">Öll mót og viðburðir<Icon name="arrowRight" /></a>
            </section>
          )}
          {birthdays.length > 0 && (
            <section>
              <h2 class="dash-aside-h">Stórafmæli á næstunni</h2>
              <ul class="dash-news">{birthdays.map((b) => (
                <li><a href={`/stjorn/einstaklingar/${b.id}`}>{b.name}</a><small>{b.age} ára {b.days === 0 ? 'í dag' : b.days === 1 ? 'á morgun' : dateLong(b.next)}</small></li>
              ))}</ul>
              <a class="dash-more" href="/stjorn/einstaklingar/afmaeli">Afmæli og viðurkenningar<Icon name="arrowRight" /></a>
            </section>
          )}
          <section>
            <h2 class="dash-aside-h">Þarftu aðstoð?</h2>
            <p class="small muted">Leiðbeiningar um fréttir, síður, myndir og úrslit, skref fyrir skref.</p>
            <a class="dash-more" href="/stjorn/hjalp">Hjálp og leiðbeiningar<Icon name="arrowRight" /></a>
          </section>
        </aside>
      </div>
    </div>
  ));
});

function actionLabel(a: string) {
  return ({ create: 'Stofnaði', update: 'Breytti', delete: 'Eyddi', approve: 'Samþykkti', reject: 'Hafnaði', restore: 'Endurheimti', submit: 'Sendi inn' } as Record<string, string>)[a] ?? a;
}

// ---------- Upphleðsla ----------

const ALLOWED_UPLOAD = /^(image\/(jpeg|png|gif|webp)|application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.[a-z.]+|application\/vnd\.ms-(excel|powerpoint)|application\/vnd\.oasis\.opendocument\.(text|spreadsheet|presentation))$/;
const EXT_MIME: Record<string, string> = {
  pdf: 'application/pdf', doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet', odp: 'application/vnd.oasis.opendocument.presentation',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
};

app.post('/upload', async (c) => {
  const form = await c.req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return c.json({ error: 'Engin skrá' }, 400);
  const mb = (n: number) => (n / 1024 / 1024).toLocaleString('is-IS', { maximumFractionDigits: 1 });
  console.log('upload', JSON.stringify({ name: file.name, type: file.type, size: file.size, length: c.req.header('content-length') }));
  if (file.size > 25 * 1024 * 1024) return c.json({ error: `Skráin „${file.name}“ er ${mb(file.size)} MB en hámarkið er 25 MB.` }, 400);
  // Sumar tölvur (t.d. Windows án Office) senda enga skráartegund; þá er hún ráðin af endingunni
  const ext = (file.name.match(/\.([a-zA-Z0-9]+)$/)?.[1] ?? '').toLowerCase();
  const mime = ALLOWED_UPLOAD.test(file.type) ? file.type : (EXT_MIME[ext] ?? file.type);
  if (!ALLOWED_UPLOAD.test(mime)) return c.json({ error: `Skráartegundin er ekki leyfð (${ext ? '.' + ext : 'óþekkt'}). Leyfðar eru myndir, PDF, Word, Excel og PowerPoint.` }, 400);
  const d = new Date();
  const safe = slugify(file.name.replace(/\.[^.]+$/, '')) + (file.name.match(/\.[a-zA-Z0-9]+$/)?.[0].toLowerCase() ?? '');
  const key = `uploads/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${randomId(6)}-${safe}`;
  await c.env.MEDIA.put(key, file.stream(), { httpMetadata: { contentType: mime } });
  const uploader = c.get('user')!;
  await run(c.env.DB, 'INSERT INTO media (key, filename, content_type, size, uploaded_by, club_id) VALUES (?, ?, ?, ?, ?, ?)', key, file.name, mime, file.size, uploader.id, uploader.role === 'club' ? uploader.club_id : null);
  return c.json({ location: '/media/' + key });
});

// Félagsaðgangur sér skrár síns félags; aðgangur án félags aðeins eigin skrár. Stjórnendur og ritstjórar sjá allt.
function ownMediaWhere(user: User): [string, number] {
  return user.role === 'club' && user.club_id ? ['club_id = ?', user.club_id] : ['uploaded_by = ?', user.id];
}
function ownsMedia(user: User, m: { uploaded_by: number | null; club_id: number | null }) {
  if (isStaff(user)) return true;
  return user.role === 'club' && user.club_id ? m.club_id === user.club_id : m.uploaded_by === user.id;
}

// Eyða skrám: ein eða fleiri í einu. Félagsaðgangur getur aðeins eytt eigin skrám.
app.post('/skrar/eyda', async (c) => {
  const user = c.get('user')!;
  const f = await c.req.formData();
  const keys = [...new Set((f.getAll('key').length ? f.getAll('key') : f.getAll('keys')).map(String))].slice(0, 200);
  let deleted = 0;
  const kept: string[] = [];
  for (const key of keys) {
    const m = await one<{ id: number; uploaded_by: number | null; club_id: number | null }>(c.env.DB, 'SELECT id, uploaded_by, club_id FROM media WHERE key = ?', key);
    if (!m || !ownsMedia(user, m)) continue;
    if ((await mediaUses(c.env.DB, key)).length) { kept.push(key); continue; }
    await c.env.MEDIA.delete(key);
    await deleteVariants(c.env.MEDIA, key);
    await run(c.env.DB, 'DELETE FROM media WHERE id = ?', m.id);
    deleted++;
  }
  const back = new URLSearchParams(String(f.get('back') || ''));
  back.set('eytt', String(deleted));
  back.delete('notad');
  for (const k of kept.slice(0, 10)) back.append('notad', k);
  if (kept.length > 10) back.set('fleiri', String(kept.length - 10));
  return c.redirect('/stjorn/skrar?' + back);
});

// Myndaval: JSON-listi úr myndasafninu fyrir „Velja úr safni“ í mynda- og skjalareitum
app.get('/skrar/json', async (c) => {
  const user = c.get('user')!;
  const q = (c.req.query('q') || '').trim();
  const pageNo = Math.max(1, parseInt(c.req.query('s') || '1', 10) || 1);
  const PER = 48;
  // Leit nær yfir heiti og myndatexta
  const where = ['(filename LIKE ? OR caption LIKE ?)'];
  const params: unknown[] = [`%${q}%`, `%${q}%`];
  if (!isStaff(user)) { const [w, v] = ownMediaWhere(user); where.push(w); params.push(v); }
  if (c.req.query('tegund') === 'myndir') where.push("content_type LIKE 'image/%'");
  const rows = await all<{ key: string; filename: string; content_type: string }>(c.env.DB,
    `SELECT key, filename, content_type FROM media WHERE ${where.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`, ...params, PER + 1, (pageNo - 1) * PER);
  return c.json({
    items: rows.slice(0, PER).map((r) => ({ url: '/media/' + r.key, thumb: sized('/media/' + r.key, 320), name: r.filename, image: r.content_type.startsWith('image/') })),
    more: rows.length > PER,
  });
});

// Breyta heiti og myndatexta skráar. Slóð skrárinnar (lykill) breytist aldrei, svo myndir í efni brotna ekki.
const editMediaUrl = (key: string, back = '') => '/stjorn/skrar/breyta?' + new URLSearchParams({ key, ...(back ? { back } : {}) });

app.get('/skrar/breyta', async (c) => {
  const user = c.get('user')!;
  const key = c.req.query('key') || '';
  const back = c.req.query('back') || '';
  const m = await one<{ id: number; key: string; filename: string; caption: string; content_type: string; size: number; created_at: string; uploaded_by: number | null; club_id: number | null }>(c.env.DB, 'SELECT * FROM media WHERE key = ?', key);
  if (!m || !ownsMedia(user, m)) return c.text('Skrá fannst ekki', 404);
  const isImage = m.content_type.startsWith('image/');
  const uses = await mediaUses(c.env.DB, m.key);
  const url = '/media/' + m.key;
  return page(c, 'Breyta skrá', 'skrar', (
    <>
      <h1>Breyta skrá</h1>
      {c.req.query('vistad') && <div class="flash ok" role="status">Breytingarnar voru vistaðar. Síður á vefnum sýna nýjan myndatexta innan nokkurra mínútna.</div>}
      <div class="media-edit">
        <div class="media-edit-preview">
          {isImage ? <a href={url} target="_blank"><img src={sized(url, 960)} alt="" /></a> : <a class="file-icon" href={url} target="_blank">{m.filename.split('.').pop()?.toUpperCase()}</a>}
          <p class="muted small">{fmtNum(Math.round(m.size / 1024))} KB · {m.content_type}</p>
          <p class="small"><a href={url} target="_blank">Opna skrána</a></p>
        </div>
        <form method="post" action="/stjorn/skrar/breyta" class="form-card">
          <input type="hidden" name="key" value={m.key} />
          <input type="hidden" name="back" value={back} />
          <div class="form-grid">
            <div class="field wide">
              <label for="m-heiti">Heiti</label>
              <input id="m-heiti" name="filename" value={m.filename} required maxlength={200} />
              <small class="help">Sést aðeins í vefumsjón. Slóð skrárinnar breytist ekki.</small>
            </div>
            {isImage && (
              <div class="field wide">
                <label for="m-texti">Myndatexti</label>
                <textarea id="m-texti" name="caption" rows={3} maxlength={500}>{m.caption}</textarea>
                <small class="help">Birtist fyrir neðan myndina á vefnum alls staðar þar sem hún er notuð, t.d. hverjir eru á myndinni eða hvaðan hún er.</small>
              </div>
            )}
            <div class="field wide">
              <span class="field-label">Slóð</span>
              <p class="media-url"><code>{url}</code> <button type="button" class="btn small ghost" data-copy={url}>Afrita slóð</button></p>
            </div>
            <div class="field wide">
              <span class="field-label">Notuð á vefnum</span>
              {uses.length ? <ul class="kept-list">{uses.map((u) => <li>{u}</li>)}</ul> : <p class="muted">Hvergi, svo vitað sé.</p>}
            </div>
          </div>
          <div class="form-actions"><button class="btn">Vista</button><a class="btn ghost cancel" href={'/stjorn/skrar' + (back ? '?' + back : '')}>Til baka í skráasafn</a></div>
        </form>
      </div>
    </>
  ));
});

app.post('/skrar/breyta', async (c) => {
  const user = c.get('user')!;
  const f = await c.req.formData();
  const key = String(f.get('key') || '');
  const back = String(f.get('back') || '');
  const m = await one<{ id: number; filename: string; caption: string; content_type: string; uploaded_by: number | null; club_id: number | null }>(c.env.DB, 'SELECT id, filename, caption, content_type, uploaded_by, club_id FROM media WHERE key = ?', key);
  if (!m || !ownsMedia(user, m)) return c.text('Skrá fannst ekki', 404);
  const filename = String(f.get('filename') || '').trim().slice(0, 200) || m.filename;
  const caption = m.content_type.startsWith('image/') ? String(f.get('caption') ?? m.caption).replace(/\s+/g, ' ').trim().slice(0, 500) : '';
  await run(c.env.DB, 'UPDATE media SET filename = ?, caption = ? WHERE id = ?', filename, caption, m.id);
  await logRevision(c.env.DB, 'media', m.id, user.id, 'update', { key, filename, caption, before: { filename: m.filename, caption: m.caption } });
  return c.redirect(editMediaUrl(key, back) + '&vistad=1');
});

app.get('/skrar', async (c) => {
  const user = c.get('user')!;
  const q = (c.req.query('q') || '').trim();
  const kind = c.req.query('tegund') || '';
  const source = c.req.query('uppruni') || '';
  const pageNo = Math.max(1, parseInt(c.req.query('s') || '1', 10) || 1);
  const PER = 120;
  // Leit nær yfir heiti og myndatexta
  const where = ['(filename LIKE ? OR caption LIKE ?)'];
  const params: unknown[] = [`%${q}%`, `%${q}%`];
  if (!isStaff(user)) { const [w, v] = ownMediaWhere(user); where.push(w); params.push(v); }
  if (kind === 'myndir') where.push("content_type LIKE 'image/%'");
  if (kind === 'skjol') where.push("content_type NOT LIKE 'image/%'");
  // Skrár af gamla vefnum eru geymdar undir old/
  if (source === 'gamli') where.push("key LIKE 'old/%'");
  if (source === 'nyjar') where.push("key NOT LIKE 'old/%'");
  const w = where.join(' AND ');
  const total = (await one<{ n: number }>(c.env.DB, `SELECT count(*) AS n FROM media WHERE ${w}`, ...params))?.n ?? 0;
  const rows = await all<{ key: string; filename: string; caption: string; content_type: string; size: number; created_at: string }>(c.env.DB,
    `SELECT key, filename, caption, content_type, size, created_at FROM media WHERE ${w} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`, ...params, PER, (pageNo - 1) * PER);
  const qs = (extra: Record<string, string>) => '?' + new URLSearchParams(Object.entries({ q, tegund: kind, uppruni: source, ...extra }).filter(([, v]) => v));
  const pages = Math.max(1, Math.ceil(total / PER));
  // Niðurstaða eyðingar: fjöldi eyddra og skrár sem voru ekki eyddar af því þær eru í notkun
  const deletedN = c.req.query('eytt');
  const keptKeys = c.req.queries('notad') ?? [];
  const kept = await Promise.all(keptKeys.map(async (k) => ({
    name: (await one<{ filename: string }>(c.env.DB, 'SELECT filename FROM media WHERE key = ?', k))?.filename ?? k,
    uses: await mediaUses(c.env.DB, k),
  })));
  const more = Number(c.req.query('fleiri') || 0);
  const backQs = new URLSearchParams(Object.entries({ q, tegund: kind, uppruni: source, s: pageNo > 1 ? String(pageNo) : '' }).filter(([, v]) => v)).toString();
  return page(c, 'Myndir og skjöl', 'skrar', (
    <>
      <h1>Myndir og skjöl</h1>
      <MediaTabs user={user} on="skrar" />
      {deletedN !== undefined && (
        <div class={kept.length ? 'flash err' : 'flash ok'} role="status">
          {Number(deletedN) === 1 ? '1 skrá eytt.' : `${fmtNum(Number(deletedN))} skrám eytt.`}
          {kept.length > 0 && <>
            {' '}{kept.length + more === 1 ? 'Einni skrá var ekki eytt' : `${kept.length + more} skrám var ekki eytt`} af því að {kept.length + more === 1 ? 'hún er' : 'þær eru'} notuð á vefnum. Fjarlægðu þær þaðan fyrst:
            <ul class="kept-list">{kept.map((k) => <li><strong>{k.name}</strong>: {k.uses.join(', ')}</li>)}</ul>
            {more > 0 && <p>…og {more} í viðbót.</p>}
          </>}
        </div>
      )}
      <div class="upload-drop" data-library>
        <p><strong>Dragðu skrár hingað</strong> eða <label class="linklike">veldu skrár<input type="file" multiple hidden /></label>. Myndir eru minnkaðar sjálfkrafa.</p>
        <progress hidden max="100" value="0"></progress>
      </div>
      <form method="get" class="toolbar filter-bar">
        <div class="fb-field"><label for="sk-q">Leit</label><input id="sk-q" name="q" type="search" value={q} placeholder="Leita að heiti eða myndatexta" /></div>
        <div class="fb-field"><label for="sk-t">Tegund</label><select id="sk-t" name="tegund" data-autosubmit>
          <option value="">Allar tegundir</option><option value="myndir" selected={kind === 'myndir'}>Myndir</option><option value="skjol" selected={kind === 'skjol'}>Skjöl</option>
        </select></div>
        <div class="fb-field"><label for="sk-u">Uppruni</label><select id="sk-u" name="uppruni" data-autosubmit>
          <option value="">Allur uppruni</option><option value="nyjar" selected={source === 'nyjar'}>Hlaðið upp á nýja vefnum</option><option value="gamli" selected={source === 'gamli'}>Af gamla vefnum</option>
        </select></div>
        <button class="btn small">Leita</button>
      </form>
      <p class="muted">{fmtNum(total)} {total === 1 ? 'skrá' : 'skrár'}{pages > 1 && ` · síða ${pageNo} af ${pages}`}</p>
      <form method="post" action="/stjorn/skrar/eyda" id="media-form" data-media-delete>
        <input type="hidden" name="back" value={backQs} />
        <div class="media-select-bar" hidden>
          <span data-selected-count>0 valdar</span>
          <button type="button" class="btn small ghost" data-select-none>Afvelja</button>
          <button class="btn small danger" name="bulk" value="1">Eyða völdum skrám</button>
        </div>
        <div class="media-grid">
          {rows.map((m) => (
            <figure>
              <label class="media-check" title="Velja"><input type="checkbox" name="keys" value={m.key} aria-label={`Velja ${m.filename}`} /></label>
              {m.content_type.startsWith('image/') ? <a href={editMediaUrl(m.key, backQs)}><img src={sized('/media/' + m.key, 320)} alt="" loading="lazy" /></a> : <a class="file-icon" href={editMediaUrl(m.key, backQs)}>{m.filename.split('.').pop()?.toUpperCase()}</a>}
              <figcaption>
                <a class="media-name" href={editMediaUrl(m.key, backQs)} title={m.filename}>{m.filename}</a>
                {m.caption && <small class="media-caption">{m.caption}</small>}
                <div class="media-actions">
                  <button type="button" class="btn small ghost" data-copy={'/media/' + m.key}>Afrita slóð</button>
                  <button class="btn small ghost danger" name="key" value={m.key} data-name={m.filename}>Eyða</button>
                </div>
              </figcaption>
            </figure>
          ))}
        </div>
      </form>
      {pages > 1 && (
        <nav class="pager-admin">
          {pageNo > 1 ? <a class="btn small ghost" href={qs({ s: String(pageNo - 1) })}>Fyrri síða</a> : <span></span>}
          <span class="muted">Síða {pageNo} af {pages}</span>
          {pageNo < pages ? <a class="btn small ghost" href={qs({ s: String(pageNo + 1) })}>Næsta síða</a> : <span></span>}
        </nav>
      )}
    </>
  ));
});

// ---------- Síður og valmynd ----------

type PageRow = { id: number; parent_id: number | null; slug: string; path: string; title: string; body: string; module: string; sort: number; in_menu: number; status: string; updated_at: string };

// Efnislistar sem eru ekki lengur notaðir á vefnum (sameinaðir öðrum); birtast ekki í vali fyrir nýjar síður
const RETIRED_MODULES = ['competitions', 'submitted'];
const MODULES: Record<string, string> = {
  '': 'Engin (venjuleg síða)', news: 'Fréttalisti', articles: 'Greinar (ásamt aðsendum greinum)', submitted: 'Aðsendar greinar (eingöngu)', events: 'Mót og viðburðir', competitions: 'Mótaskrá (eingöngu mót)',
  results: 'Úrslit', records: 'HSK met', clubs: 'Aðildarfélög', committees: 'Stjórn og nefndir', documents: 'Fundargerðir og skjöl', albums: 'Myndasöfn', sponsors: 'Styrktaraðilar',
  subpages: 'Listi yfir undirsíður', laws: 'Lög og reglugerðir (undirsíður í felligluggum, flokkaðar)',
  sections: 'Undirsíður á einni síðu, hver í felliglugga', grant: 'Umsóknarform Verkefnasjóðs', assemblies: 'Héraðsþing (úr liðnum Héraðsþing í vefumsjón)', archive: 'Undirsíður á einni síðu, nýjasta opin og eldri í felligluggum', first: 'Vísa beint á fyrstu undirsíðu', form: 'Skráningarform', office: 'Skrifstofa (tengiliðir, opnunartími og starfsfólk úr stillingum)',
};

function staffOnly(c: Context<AppEnv>) {
  return isStaff(c.get('user')!) ? null : c.text('Þú hefur ekki aðgang að þessu.', 403);
}

app.get('/sidur', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const pages = await all<PageRow>(c.env.DB, 'SELECT id, parent_id, title, path, module, sort, in_menu, status FROM pages ORDER BY sort, title');
  // Undirsíður sem birtast sem felligluggar á yfirsíðunni eru faldar þar til smellt er á „Sýna kafla“
  const FOLDED = ['sections', 'archive', 'laws'];
  const tree = (parent: number | null, depth: number, folded = false): Child[] => pages.filter((p) => p.parent_id === parent).flatMap((p, i, arr) => {
    const kids = pages.filter((k) => k.parent_id === p.id).length;
    const folds = FOLDED.includes(p.module) && kids > 0;
    return [
      <tr class={folded ? `fold-${parent}` : ''} hidden={folded}>
        <td style={`padding-left:${0.75 + depth * 1.75}rem`} class={depth ? 'child' : ''}>
          <a href={`/stjorn/sidur/${p.id}`}><strong>{p.title}</strong></a>
          <div class="muted small">/{p.path}{p.module && ` · ${MODULES[p.module]}`}</div>
          {folds && <button type="button" class="linklike small" data-unfold={`fold-${p.id}`} aria-expanded="false">Sýna {kids} kafla</button>}
        </td>
        <td>{folded ? <span class="muted">Felligluggi</span> : p.in_menu ? 'Í valmynd' : <span class="muted">Falin</span>}</td>
        <td><StatusPill status={p.status} /></td>
        <td class="row-actions">
          <form method="post" action={`/stjorn/sidur/${p.id}/faera`} class="inline">
            <button name="att" value="upp" class="icon-btn" title="Færa upp" aria-label="Færa upp" disabled={i === 0}><Icon name="chevronUp" /></button>
            <button name="att" value="nidur" class="icon-btn" title="Færa niður" aria-label="Færa niður" disabled={i === arr.length - 1}><Icon name="chevronDown" /></button>
          </form>
          {!folded && <a class="btn small ghost" href={`/stjorn/sidur/nytt?foreldri=${p.id}${FOLDED.includes(p.module) ? '&gerd=sida' : ''}`}>{FOLDED.includes(p.module) ? 'Bæta við kafla' : 'Bæta við undirsíðu'}</a>}
        </td>
      </tr>,
      ...tree(p.id, depth + 1, folds),
    ];
  });
  return page(c, 'Síður og valmynd', 'sidur', (
    <>
      <div class="title-row"><h1>Síður og valmynd</h1><a class="btn" href="/stjorn/sidur/nytt">Skrá síðu</a></div>
      <p class="lead">Efstu síðurnar sem eru „í valmynd“ mynda aðalvalmynd vefsins og undirsíður þeirra birtast sem flipar. Sumar síður, t.d. Lög og reglugerðir og Héraðsþing, sýna undirsíður sínar sem felliglugga; smelltu á „Sýna kafla“ til að sjá þær. Notaðu örvarnar til að raða.</p>
      <table class="tbl tree">
        <thead><tr><th>Síða</th><th>Valmynd</th><th>Staða</th><th></th></tr></thead>
        <tbody>{tree(null, 0)}</tbody>
      </table>
    </>
  ));
});

async function pageForm(c: Context<AppEnv>, p: Partial<PageRow>, error?: string) {
  const pages = await all<PageRow>(c.env.DB, 'SELECT id, title, path FROM pages ORDER BY path');
  const isNew = !p.id;
  return page(c, isNew ? 'Ný síða' : p.title!, 'sidur', (
    <>
      <div class="title-row">
        <h1>{isNew ? 'Ný síða' : p.title}</h1>
        {!isNew && <a class="btn ghost" href={'/' + p.path} target="_blank">Skoða á vef</a>}
      </div>
      {!isNew && p.module === 'form' && (
        <div class="form-panel">
          <div><strong>Skráningarform</strong><div class="muted small">{await entryCount(c.env.DB, p.id!)} skráningar hafa borist</div></div>
          <a class="btn small" href={`/stjorn/sidur/${p.id}/form`}>Reitir og stillingar formsins</a>
          <a class="btn small ghost" href={`/stjorn/sidur/${p.id}/skraningar`}>Skoða skráningar</a>
        </div>
      )}
      <form method="post" class="edit-form">
        <div class="form-grid">
          <div class="field wide"><label for="title">Titill <span class="req">*</span></label><input id="title" name="title" value={p.title ?? ''} required data-slug-source /></div>
          <div class="field"><label for="slug">Slóð</label><input id="slug" name="slug" value={p.slug ?? ''} data-slug-target placeholder="búin til úr titli" /><small class="help">Aðeins litlir stafir, tölur og bandstrik.</small></div>
          <div class="field"><label for="parent_id">Yfirsíða</label>
            <select id="parent_id" name="parent_id">
              <option value="">— Efsta stig —</option>
              {pages.filter((x) => x.id !== p.id && !(p.path && x.path.startsWith(p.path + '/'))).map((x) => <option value={String(x.id)} selected={x.id === p.parent_id}>{x.title} (/{x.path})</option>)}
            </select>
          </div>
          <div class="field"><label for="module">Efnislisti á síðunni</label>
            <select id="module" name="module">{Object.entries(MODULES).filter(([k]) => !RETIRED_MODULES.includes(k) || k === p.module).map(([k, l]) => <option value={k} selected={k === (p.module ?? '')}>{l}</option>)}</select>
            <small class="help">Birtir t.d. fréttir eða mót og viðburði fyrir neðan texta síðunnar.</small>
          </div>
          <div class="field"><label class="check"><input type="checkbox" name="in_menu" value="1" checked={p.in_menu !== 0} /> Sýna í valmynd</label></div>
          <div class="field wide"><label for="body">Texti</label><textarea id="body" name="body" class="rte" rows={16}>{p.body ?? ''}</textarea></div>
        </div>
        <div class="form-actions">
          <button class="btn" name="status" value="published">{isNew ? 'Birta síðu' : 'Vista og birta'}</button>
          <button class="btn ghost" name="status" value="draft">Vista sem drög</button>
          <button class="btn ghost" data-preview formaction={`/stjorn/sidur/forskodun${isNew ? '' : `?id=${p.id}`}`} formtarget="_blank" formnovalidate><Icon name="eye" />Forskoða</button>
          {!isNew && <a class="btn ghost" href={`/stjorn/saga/pages/${p.id}`}>Breytingasaga</a>}
          <a class="btn ghost cancel" href="/stjorn/sidur" data-back>Hætta við</a>
        </div>
      </form>
      {!isNew && (
        <form method="post" action={`/stjorn/sidur/${p.id}/eyda`} class="danger-zone" data-confirm="Eyða síðunni? Undirsíður færast á efsta stig.">
          <button class="btn danger small">Eyða síðu</button>
        </form>
      )}
    </>
  ), { error });
}

app.get('/sidur/nytt', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const parentId = c.req.query('foreldri') ? parseInt(c.req.query('foreldri')!, 10) : null;
  const type = PAGE_TYPES.find((t) => t.key === c.req.query('gerd'));
  if (type) return pageForm(c, { parent_id: parentId, in_menu: 1, module: type.module, body: type.body });
  // Fyrst er valið hvers konar síða þetta á að vera; síðan opnast venjulega síðuformið með réttum stillingum
  const parent = parentId ? await one<PageRow>(c.env.DB, 'SELECT title FROM pages WHERE id = ?', parentId) : null;
  const q = parentId ? `&foreldri=${parentId}` : '';
  return page(c, 'Ný síða', 'sidur', (
    <>
      <p><a class="back" href="/stjorn/sidur" data-back><Icon name="chevronLeft" />Síður og valmynd</a></p>
      <h1>Ný síða{parent ? ` undir „${parent.title}“` : ''}</h1>
      <p class="lead">Hvers konar síðu viltu búa til? Þú getur alltaf breytt þessu síðar undir „Efnislisti á síðunni“.</p>
      <div class="type-grid">
        {PAGE_TYPES.map((t) => (
          <a class="type-card" href={`/stjorn/sidur/nytt?gerd=${t.key}${q}`}>
            <Icon name={t.icon} />
            <strong>{t.title}</strong>
            <span>{t.text}</span>
          </a>
        ))}
      </div>
    </>
  ));
});
app.get('/sidur/:id{[0-9]+}', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const p = await one<PageRow>(c.env.DB, 'SELECT * FROM pages WHERE id = ?', c.req.param('id'));
  return p ? pageForm(c, p) : c.notFound();
});

async function savePage(c: Context<AppEnv>, id: number | null) {
  const db = c.env.DB;
  const f = await c.req.formData();
  const user = c.get('user')!;
  const title = String(f.get('title') || '').trim();
  const parentId = f.get('parent_id') ? parseInt(String(f.get('parent_id')), 10) : null;
  const slug = slugify(String(f.get('slug') || '') || title);
  const parent = parentId ? await one<PageRow>(db, 'SELECT id, path FROM pages WHERE id = ?', parentId) : null;
  const path = parent ? `${parent.path}/${slug}` : slug;
  const data = {
    title, slug, path, parent_id: parent?.id ?? null, module: String(f.get('module') || ''), in_menu: f.get('in_menu') ? 1 : 0,
    status: f.get('status') === 'draft' ? 'draft' : 'published', body: sanitizeHtml(String(f.get('body') || '')),
  };
  const RESERVED = ['stjorn', 'frett', 'vidburdur', 'urslit', 'felag', 'album', 'media', 'leit', 'web', 'css', 'js', 'img', 'vendor'];
  const clash = await one<{ id: number }>(db, 'SELECT id FROM pages WHERE path = ? AND id != ?', path, id ?? -1);
  if (!title || clash || (!parent && RESERVED.includes(slug))) {
    return pageForm(c, { ...data, id: id ?? undefined }, !title ? 'Titil vantar.' : `Slóðin /${path} er þegar í notkun. Veldu aðra slóð.`);
  }
  if (id) {
    const old = await one<PageRow>(db, 'SELECT path FROM pages WHERE id = ?', id);
    await run(db, "UPDATE pages SET title=?, slug=?, path=?, parent_id=?, module=?, in_menu=?, status=?, body=?, updated_at=datetime('now'), updated_by=? WHERE id=?",
      data.title, data.slug, data.path, data.parent_id, data.module, data.in_menu, data.status, data.body, user.id, id);
    if (old && old.path !== path) {
      // Uppfæra slóðir undirsíðna og vísa gömlu slóðinni á nýja
      await run(db, 'UPDATE pages SET path = ? || substr(path, ?) WHERE path LIKE ?', path, old.path.length + 1, old.path + '/%');
      await run(db, 'INSERT OR REPLACE INTO redirects (old_key, new_path) VALUES (?, ?)', 'path:' + old.path, '/' + path);
    }
    await logRevision(db, 'pages', id, user.id, 'update', data);
  } else {
    const maxSort = await one<{ s: number }>(db, 'SELECT coalesce(max(sort), 0) + 10 AS s FROM pages WHERE parent_id IS ?', data.parent_id);
    const r = await run(db, 'INSERT INTO pages (title, slug, path, parent_id, module, in_menu, status, body, sort, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
      data.title, data.slug, data.path, data.parent_id, data.module, data.in_menu, data.status, data.body, maxSort?.s ?? 10, user.id);
    id = Number(r.meta.last_row_id);
    await logRevision(db, 'pages', id, user.id, 'create', data);
    // Nýtt skráningarform: beint í reitina
    if (data.module === 'form') return c.redirect(`/stjorn/sidur/${id}/form?ny=1`);
  }
  return c.redirect(`/stjorn/sidur/${id}?m=vistad`);
}
app.post('/sidur/nytt', async (c) => staffOnly(c) ?? savePage(c, null));
app.post('/sidur/:id{[0-9]+}', async (c) => staffOnly(c) ?? savePage(c, parseInt(c.req.param('id'), 10)));

app.post('/sidur/:id{[0-9]+}/faera', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const p = await one<PageRow>(db, 'SELECT id, parent_id FROM pages WHERE id = ?', c.req.param('id'));
  if (!p) return c.notFound();
  const sibs = await all<PageRow>(db, 'SELECT id FROM pages WHERE parent_id IS ? ORDER BY sort, title', p.parent_id);
  const i = sibs.findIndex((s) => s.id === p.id);
  const j = (await c.req.formData()).get('att') === 'upp' ? i - 1 : i + 1;
  if (j >= 0 && j < sibs.length) [sibs[i], sibs[j]] = [sibs[j], sibs[i]];
  await db.batch(sibs.map((s, k) => db.prepare('UPDATE pages SET sort = ? WHERE id = ?').bind((k + 1) * 10, s.id)));
  return c.redirect('/stjorn/sidur');
});

app.post('/sidur/:id{[0-9]+}/eyda', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const id = parseInt(c.req.param('id'), 10);
  const p = await one<PageRow>(c.env.DB, 'SELECT * FROM pages WHERE id = ?', id);
  if (!p) return c.notFound();
  await logRevision(c.env.DB, 'pages', id, c.get('user')!.id, 'delete', p);
  await run(c.env.DB, 'UPDATE pages SET parent_id = NULL WHERE parent_id = ?', id);
  await run(c.env.DB, 'DELETE FROM pages WHERE id = ?', id);
  return c.redirect('/stjorn/sidur?m=eytt');
});

// ---------- Skráningarform á síðum ----------

async function formPage(c: Context<AppEnv>) {
  const deny = staffOnly(c); if (deny) return { deny };
  const p = await one<PageRow>(c.env.DB, 'SELECT id, title, path, module FROM pages WHERE id = ?', c.req.param('id'));
  return { p };
}

app.get('/sidur/:id{[0-9]+}/form', async (c) => {
  const { deny, p } = await formPage(c); if (deny) return deny;
  if (!p) return c.notFound();
  const f = await getPageForm(c.env.DB, p.id);
  const state = await formState(c.env.DB, f);
  const msg = c.req.query('m') || (c.req.query('ny') ? 'Síðan var búin til. Nú getur þú stillt reitina í forminu.' : '');
  const Row = ({ f }: { f: FormField }) => (
    <fieldset class="ff-row" data-ff-row>
      <input type="hidden" name="field_name" value={f.name} />
      <div class="ff-main">
        <div class="field"><label>Heiti reits</label><input name="field_label" value={f.label} required /></div>
        <div class="field"><label>Tegund</label>
          <select name="field_type" data-ff-type>{Object.entries(FORM_FIELD_TYPES).map(([k, l]) => <option value={k} selected={(f.type ?? 'text') === k}>{l}</option>)}</select></div>
        <div class="field"><label>Skylda</label><select name="field_required"><option value="1" selected={!!f.required}>Já</option><option value="0" selected={!f.required}>Nei</option></select></div>
        <div class="field"><label>Breidd</label><select name="field_half"><option value="0" selected={!f.half}>Heil lína</option><option value="1" selected={!!f.half}>Hálf lína</option></select></div>
        <div class="field wide"><label>Hjálpartexti (valfrjálst)</label><input name="field_help" value={f.help ?? ''} /></div>
        <div class="field wide" data-ff-options hidden={f.type !== 'select'}><label>Valmöguleikar (einn í hverri línu)</label><textarea name="field_options" rows={3}>{(f.options ?? []).join('\n')}</textarea></div>
      </div>
      <div class="ff-tools">
        <button type="button" class="btn small ghost" data-ff-up aria-label="Færa upp"><Icon name="arrowUp" /></button>
        <button type="button" class="btn small ghost" data-ff-down aria-label="Færa niður"><Icon name="arrowDown" /></button>
        <button type="button" class="btn small ghost danger" data-ff-remove>Eyða</button>
      </div>
    </fieldset>
  );
  return page(c, `Skráningarform: ${p.title}`, 'sidur', (
    <>
      <p><a class="back" href={`/stjorn/sidur/${p.id}`}><Icon name="chevronLeft" />{p.title}</a></p>
      <div class="title-row"><h1>Skráningarform</h1><a class="btn ghost" href={`/stjorn/sidur/${p.id}/skraningar`}>Skráningar ({state.count})</a></div>
      {msg && <div class="flash ok" role="status">{msg}</div>}
      {p.module !== 'form' && <div class="flash err" role="status">Formið birtist ekki á vefnum því síðan er ekki stillt sem skráningarform. Veldu „Skráningarform“ undir „Efnislisti á síðunni“.</div>}
      <p class="lead">Formið birtist fyrir neðan texta síðunnar <a href={'/' + p.path} target="_blank">/{p.path}</a>. Hver skráning berst í tölvupósti og vistast hér í vefumsjón. Ef formið er með netfangsreit fær sá sem skráir staðfestingu.</p>
      <form method="post" class="ff-form">
        <h2>Stillingar</h2>
        <div class="form-grid">
          <div class="field"><label class="check"><input type="checkbox" name="is_open" value="1" checked={!!f.is_open} /> Opið fyrir skráningu</label></div>
          <div class="field"><label for="closes_at">Síðasti skráningardagur</label><input id="closes_at" name="closes_at" type="date" value={f.closes_at ?? ''} /><small class="help">Tómt = engin tímamörk</small></div>
          <div class="field"><label for="max_entries">Hámarksfjöldi skráninga</label><input id="max_entries" name="max_entries" type="number" min="1" value={f.max_entries ?? ''} /><small class="help">Tómt = ótakmarkað</small></div>
          <div class="field"><label for="notify_email">Tilkynning um skráningar berst til</label><input id="notify_email" name="notify_email" value={f.notify_email} placeholder="Stjórnenda vefsins" /><small class="help">Eitt eða fleiri netföng, aðskilin með kommu</small></div>
          <div class="field wide"><label class="check"><input type="checkbox" name="confirm_email" value="1" checked={!!f.confirm_email} /> Senda staðfestingu í tölvupósti til þess sem skráir sig</label></div>
          <div class="field wide"><label for="intro">Texti fyrir ofan formið</label><input id="intro" name="intro" value={f.intro} placeholder="Reitir merktir * eru nauðsynlegir." /></div>
          <div class="field"><label for="button">Texti á hnappi</label><input id="button" name="button" value={f.button} placeholder="Senda skráningu" /></div>
          <div class="field wide"><label for="thanks">Skilaboð eftir skráningu</label><textarea id="thanks" name="thanks" rows={2} placeholder="Takk fyrir. Skráningin hefur borist.">{f.thanks}</textarea></div>
          <div class="field wide"><label for="closed_text">Skilaboð þegar lokað er fyrir skráningu</label><textarea id="closed_text" name="closed_text" rows={2} placeholder="Lokað hefur verið fyrir skráningu.">{f.closed_text}</textarea></div>
        </div>
        <h2>Reitir</h2>
        <div class="ff-list" data-ff-list>{f.fields.map((x) => <Row f={x} />)}</div>
        <template data-ff-template><Row f={{ name: '', label: '', type: 'text' }} /></template>
        <p><button type="button" class="btn ghost" data-ff-add><Icon name="plus" />Bæta við reit</button></p>
        <div class="form-actions">
          <button class="btn">Vista form</button>
          <a class="btn ghost" href={'/' + p.path} target="_blank">Skoða á vef</a>
          <a class="btn ghost cancel" href={`/stjorn/sidur/${p.id}`} data-back>Hætta við</a>
        </div>
      </form>
    </>
  ));
});

app.post('/sidur/:id{[0-9]+}/form', async (c) => {
  const { deny, p } = await formPage(c); if (deny) return deny;
  if (!p) return c.notFound();
  const f = await c.req.formData();
  const fields = fieldsFromForm(f);
  const str = (k: string, n: number) => String(f.get(k) ?? '').trim().slice(0, n);
  const closes = str('closes_at', 10);
  const max = parseInt(str('max_entries', 6), 10);
  const data = {
    fields: JSON.stringify(fields), intro: str('intro', 500), button: str('button', 60), thanks: str('thanks', 1000), closed_text: str('closed_text', 1000),
    is_open: f.get('is_open') ? 1 : 0, closes_at: /^\d{4}-\d{2}-\d{2}$/.test(closes) ? closes : null, max_entries: max > 0 ? max : null,
    notify_email: str('notify_email', 300), confirm_email: f.get('confirm_email') ? 1 : 0,
  };
  await run(c.env.DB, `INSERT INTO page_forms (page_id, fields, intro, button, thanks, closed_text, is_open, closes_at, max_entries, notify_email, confirm_email, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?, datetime('now'))
    ON CONFLICT(page_id) DO UPDATE SET fields=excluded.fields, intro=excluded.intro, button=excluded.button, thanks=excluded.thanks, closed_text=excluded.closed_text,
      is_open=excluded.is_open, closes_at=excluded.closes_at, max_entries=excluded.max_entries, notify_email=excluded.notify_email, confirm_email=excluded.confirm_email, updated_at=excluded.updated_at`,
    p.id, data.fields, data.intro, data.button, data.thanks, data.closed_text, data.is_open, data.closes_at, data.max_entries, data.notify_email, data.confirm_email);
  await logRevision(c.env.DB, 'page_forms', p.id, c.get('user')!.id, 'update', { ...data, fields });
  return c.redirect(`/stjorn/sidur/${p.id}/form?m=` + encodeURIComponent(fields.length ? 'Formið var vistað og birtist strax á vefnum.' : 'Formið var vistað en það hefur enga reiti.'));
});

/** Dálkar skráningalistans: reitir formsins í núverandi röð og reitir sem hafa verið fjarlægðir en eru í eldri skráningum */
function entryColumns(fields: FormField[], entries: { data: Record<string, string> }[]) {
  const cols = fields.map((f) => ({ name: f.name, label: f.label }));
  for (const e of entries) for (const k of Object.keys(e.data)) if (!cols.some((x) => x.name === k)) cols.push({ name: k, label: k });
  return cols;
}

app.get('/sidur/:id{[0-9]+}/skraningar', async (c) => {
  const { deny, p } = await formPage(c); if (deny) return deny;
  if (!p) return c.notFound();
  const f = await getPageForm(c.env.DB, p.id);
  const entries = await formEntries(c.env.DB, p.id);
  const cols = entryColumns(f.fields, entries);
  const msg = c.req.query('m');
  return page(c, `Skráningar: ${p.title}`, 'sidur', (
    <>
      <p><a class="back" href={`/stjorn/sidur/${p.id}`}><Icon name="chevronLeft" />{p.title}</a></p>
      <div class="title-row"><h1>Skráningar ({entries.length})</h1>
        <div class="btn-row"><a class="btn ghost" href={`/stjorn/sidur/${p.id}/form`}>Reitir og stillingar</a>{entries.length > 0 && <a class="btn" href={`/stjorn/sidur/${p.id}/skraningar.csv`}>Sækja skráningar (CSV)</a>}</div></div>
      {msg && <div class="flash ok" role="status">{msg}</div>}
      {entries.length === 0
        ? <p class="lead">Engar skráningar hafa borist enn.</p>
        : (
          <div class="tbl-scroll"><table class="tbl">
            <thead><tr><th>#</th><th>Skráð</th>{cols.map((x) => <th>{x.label}</th>)}<th></th></tr></thead>
            <tbody>{entries.map((e, i) => (
              <tr><td>{i + 1}</td><td class="nowrap">{dateTime(e.created_at)}</td>{cols.map((x) => <td>{e.data[x.name] ?? ''}</td>)}
                <td><form method="post" action={`/stjorn/sidur/${p.id}/skraningar/${e.id}/eyda`} data-confirm="Eyða þessari skráningu?"><button class="btn small ghost danger">Eyða</button></form></td></tr>
            ))}</tbody>
          </table></div>
        )}
    </>
  ));
});

app.get('/sidur/:id{[0-9]+}/skraningar.csv', async (c) => {
  const { deny, p } = await formPage(c); if (deny) return deny;
  if (!p) return c.notFound();
  const f = await getPageForm(c.env.DB, p.id);
  const entries = await formEntries(c.env.DB, p.id);
  const cols = entryColumns(f.fields, entries);
  // Semíkomma og BOM svo íslenskir stafir og dálkar opnist rétt í Excel
  const cell = (v: string) => { v = String(v ?? ''); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  const lines = [['Skráð', ...cols.map((x) => x.label)], ...entries.map((e) => [e.created_at, ...cols.map((x) => e.data[x.name] ?? '')])].map((r) => r.map(cell).join(';'));
  return c.body('﻿' + lines.join('\r\n'), 200, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="skraningar-${slugify(p.title) || p.id}.csv"`,
  });
});

app.post('/sidur/:id{[0-9]+}/skraningar/:eid{[0-9]+}/eyda', async (c) => {
  const { deny, p } = await formPage(c); if (deny) return deny;
  if (!p) return c.notFound();
  const e = await one<{ id: number; data: string }>(c.env.DB, 'SELECT id, data FROM form_entries WHERE id = ? AND page_id = ?', c.req.param('eid'), p.id);
  if (e) {
    await logRevision(c.env.DB, 'form_entries', e.id, c.get('user')!.id, 'delete', JSON.parse(e.data));
    await run(c.env.DB, 'DELETE FROM form_entries WHERE id = ?', e.id);
  }
  return c.redirect(`/stjorn/sidur/${p.id}/skraningar?m=` + encodeURIComponent('Skráningu eytt.'));
});

// ---------- Stillingar ----------

app.get('/stillingar', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const s = async (k: string, d = '') => getSetting(db, k, d);
  const tilesRaw = await s('home_tiles', DEFAULT_TILES);
  // Síður sem hægt er að velja fyrir flýtireiti (birtar síður, efstu tvö stigin)
  const tilePages = await all<{ path: string; title: string }>(db, "SELECT path, title FROM pages WHERE status = 'published' AND (parent_id IS NULL OR parent_id IN (SELECT id FROM pages WHERE parent_id IS NULL)) ORDER BY path");
  const heroEvents = await all<{ id: number; title: string; starts_at: string }>(db, "SELECT id, title, starts_at FROM events WHERE COALESCE(ends_at, starts_at) >= date('now') ORDER BY starts_at LIMIT 40");
  return page(c, 'Forsíða og stillingar', 'stillingar', (
    <>
      <h1>Forsíða og stillingar</h1>
      <p class="muted small"><a href="/stjorn/yfirferd">Yfirferð gagna fyrir opnun</a> (athugasemdir, misræmi, tvískráningar, tengingar{c.get('user')?.role === 'admin' ? ' og hreinsun prufugagna' : ''})</p>
      <form method="post" class="edit-form">
        <div class="form-grid">
          <div class="field wide"><h2 class="sub-h">Stóra myndin efst á forsíðu</h2><small class="help">Skildu fyrirsögn eftir tóma til að sýna nýjustu fréttina sjálfkrafa.</small></div>
          <div class="field"><label for="hero_title">Fyrirsögn</label><input id="hero_title" name="hero_title" value={await s('hero_title')} placeholder="T.d. Unglingalandsmót UMFÍ 2027" /></div>
          <div class="field"><label for="hero_button">Texti á hnappi</label><input id="hero_button" name="hero_button" value={await s('hero_button')} placeholder="Nánar" /></div>
          <div class="field wide"><label for="hero_text">Stuttur texti</label><textarea id="hero_text" name="hero_text" rows={2}>{await s('hero_text')}</textarea></div>
          <div class="field"><label for="hero_link">Slóð hnapps</label><input id="hero_link" name="hero_link" value={await s('hero_link')} list="hero-links" placeholder="Veldu síðu eða viðburð, eða skrifaðu slóð" />
            <datalist id="hero-links">{heroEvents.map((e) => <option value={'/vidburdur/' + e.id}>{e.title} ({e.starts_at.slice(8, 10)}.{e.starts_at.slice(5, 7)}.{e.starts_at.slice(0, 4)})</option>)}{tilePages.map((p) => <option value={'/' + p.path}>{p.title}</option>)}</datalist>
            <small class="help">Veldu úr listanum eða skrifaðu slóð, t.d. https://…</small></div>
          <div class="field wide"><label for="hero_image">Mynd</label>
            <div class="upload-field" data-kind="image" data-min-width="1600">
              <img class="preview" src={(await s('hero_image')) || undefined} alt="" hidden={!(await s('hero_image'))} />
              <div class="upload-row">
                <input id="hero_image" name="hero_image" type="text" value={await s('hero_image')} placeholder="Slóð á mynd" />
                <label class="btn small ghost">Hlaða upp<input type="file" accept="image/*" hidden /></label>
                <button type="button" class="btn small ghost" data-clear>Fjarlægja</button>
              </div>
              <small class="size-warn" role="status" aria-live="polite" hidden></small>
            </div>
            <small class="help">Breið ljósmynd, minnst 1600 px og helst 2400 px á breidd. Texti birtist neðst á myndinni.</small>
          </div>
          <div class="field wide"><label for="notice">Tilkynningaborði efst á öllum síðum</label>
            <textarea id="notice" name="notice" class="rte rte-small" rows={3}>{await s('notice')}</textarea>
            <small class="help">Skildu eftir tómt til að fela borðann. T.d. „Opið fyrir umsóknir í Hvatasjóð til 12. desember“.</small>
          </div>
          <div class="field wide"><label>Flýtireitir neðst á forsíðu</label>
            <small class="help">Hver reitur er hnappur sem vísar á síðu. Fylltu út fyrirsögn, stuttan texta og veldu síðuna sem reiturinn opnar. Tómar línur eru ekki sýndar. Mest 6 reitir; 3 passa í eina röð.</small>
            <table class="tiles-edit">
              <thead><tr><th>Fyrirsögn</th><th>Stuttur texti</th><th>Opnar síðu</th></tr></thead>
              <tbody>{(() => {
                const rows = (tilesRaw).split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((l) => l[0]);
                while (rows.length < 6) rows.push(['', '', '']);
                return rows.slice(0, 6).map(([t, txt, url], i) => (
                  <tr>
                    <td><input name="tile_title" value={t ?? ''} aria-label={`Fyrirsögn reits ${i + 1}`} placeholder={i === 0 ? 'T.d. Styrkir og sjóðir' : ''} /></td>
                    <td><input name="tile_text" value={txt ?? ''} aria-label={`Texti reits ${i + 1}`} placeholder={i === 0 ? 'T.d. Verkefnasjóður HSK og umsóknir' : ''} /></td>
                    <td><input name="tile_url" value={url ?? ''} list="tile-pages" aria-label={`Síða reits ${i + 1}`} placeholder="Veldu síðu eða skrifaðu slóð" /></td>
                  </tr>
                ));
              })()}</tbody>
            </table>
            <datalist id="tile-pages">{tilePages.map((p) => <option value={'/' + p.path}>{p.title}</option>)}</datalist>
          </div>
          <div class="field"><label for="contact_address">Heimilisfang</label><input id="contact_address" name="contact_address" value={await s('contact_address', 'Selinu, Engjavegi 48, 800 Selfossi')} /></div>
          <div class="field"><label for="contact_phone">Sími</label><input id="contact_phone" name="contact_phone" value={await s('contact_phone', '482 1189')} /></div>
          <div class="field"><label for="contact_email">Netfang</label><input id="contact_email" name="contact_email" type="email" value={await s('contact_email', 'hsk@hsk.is')} /></div>
          <div class="field"><label for="office_hours">Opnunartími skrifstofu</label><textarea id="office_hours" name="office_hours" rows={3}>{await s('office_hours')}</textarea><small class="help">Ein lína fyrir hvern tíma, t.d. „Virka daga 10–12 og 13–15“.</small></div>
          <div class="field wide"><h2 class="sub-h">Starfsfólk skrifstofu</h2><small class="help">Birtist á síðunni Skrifstofa HSK.</small></div>
          <FieldInput f={{ name: 'office_staff', label: 'Starfsfólk', type: 'board', roles: OFFICE_ROLES, wide: true, addLabel: 'Bæta við starfsmanni' }} value={await s('office_staff', '[]')} />
          <div class="field wide"><h2 class="sub-h">Samfélagsmiðlar</h2><small class="help">Slóðir á miðla HSK. Röð með tenglum birtist neðst á öllum síðum, fyrir ofan fótinn, um leið og a.m.k. ein slóð er skráð.</small></div>
          <div class="field"><label for="social_facebook">Facebook</label><input id="social_facebook" name="social_facebook" type="url" placeholder="https://www.facebook.com/…" value={await s('social_facebook')} /></div>
          <div class="field"><label for="social_instagram">Instagram</label><input id="social_instagram" name="social_instagram" type="url" placeholder="https://www.instagram.com/…" value={await s('social_instagram')} /></div>
          <div class="field"><label for="social_tiktok">TikTok</label><input id="social_tiktok" name="social_tiktok" type="url" placeholder="https://www.tiktok.com/@…" value={await s('social_tiktok')} /></div>
          <div class="field"><label for="social_youtube">YouTube</label><input id="social_youtube" name="social_youtube" type="url" placeholder="https://www.youtube.com/@…" value={await s('social_youtube')} /></div>
        </div>
        <div class="form-actions"><button class="btn">Vista</button><a class="btn ghost cancel" href="/stjorn" data-back>Hætta við</a></div>
      </form>
    </>
  ));
});

app.post('/stillingar', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const f = await c.req.formData();
  // Flýtireitir: ein lína á reit, „Fyrirsögn | texti | slóð“
  const tt = f.getAll('tile_title').map(String), tx = f.getAll('tile_text').map(String), tu = f.getAll('tile_url').map(String);
  if (tt.length) {
    const clean = (v: string) => v.replace(/\|/g, '/').trim();
    await setSetting(c.env.DB, 'home_tiles', tt.map((t, i) => [clean(t), clean(tx[i] ?? ''), clean(tu[i] ?? '')]).filter(([t, , u]) => t && u).map((r) => r.join(' | ')).join('\n'));
  }
  for (const k of ['hero_title', 'hero_text', 'hero_image', 'hero_link', 'hero_button', 'contact_address', 'contact_phone', 'contact_email', 'social_facebook', 'social_instagram', 'social_tiktok', 'social_youtube']) await setSetting(c.env.DB, k, String(f.get(k) ?? '').trim());
  await setSetting(c.env.DB, 'office_hours', String(f.get('office_hours') ?? '').trim());
  if (f.has('board_name')) await setSetting(c.env.DB, 'office_staff', boardFromForm(f, OFFICE_ROLES));
  const notice = sanitizeHtml(String(f.get('notice') ?? '')).trim();
  await setSetting(c.env.DB, 'notice', plainText(notice) ? notice : '');
  await logRevision(c.env.DB, 'settings', 0, c.get('user')!.id, 'update', Object.fromEntries(f));
  return c.redirect('/stjorn/stillingar?m=vistad');
});



// ---------- Minn aðgangur: lykilorð ----------

app.get('/adgangur', async (c) => {
  const user = c.get('user')!;
  const row = await one<{ password_hash: string | null; reset: number }>(c.env.DB, "SELECT password_hash, coalesce(pw_reset_until > datetime('now'), 0) AS reset FROM users WHERE id = ?", user.id);
  const has = !!row?.password_hash;
  const reset = !!row?.reset;
  const err = c.req.query('villa');
  return page(c, 'Minn aðgangur', 'adgangur', (
    <>
      <h1>Minn aðgangur</h1>
      <p class="lead">{user.email}</p>
      {c.req.query('nytt') && (!has || reset) && <div class="flash ok" role="status">Þú ert skráð/ur inn. Veldu {has ? 'nýtt ' : ''}lykilorð til að nota næst þegar þú skráir þig inn.{has ? ' Gamla lykilorðið gildir þar til það nýja hefur verið vistað.' : ''}</div>}
      <section class="panel">
        <h2>{has ? 'Breyta lykilorði' : 'Setja lykilorð'}</h2>
        {err && <div class="flash err" role="status">{err === 'rangt' ? 'Núverandi lykilorð er rangt.' : err === 'stutt' ? 'Nýja lykilorðið þarf að vera að minnsta kosti 10 stafir.' : 'Lykilorðin tvö eru ekki eins.'}</div>}
        <form method="post" action="/stjorn/adgangur" class="form-grid">
          {has && !reset && <div class="field wide"><label for="current">Núverandi lykilorð</label><input id="current" name="current" type="password" required autocomplete="current-password" /></div>}
          <div class="field"><label for="new">Nýtt lykilorð</label><input id="new" name="new" type="password" required minlength={10} autocomplete="new-password" /><small class="help">Að minnsta kosti 10 stafir.</small></div>
          <div class="field"><label for="again">Nýtt lykilorð aftur</label><input id="again" name="again" type="password" required minlength={10} autocomplete="new-password" /></div>
          <div class="form-actions wide"><button class="btn">Vista lykilorð</button></div>
        </form>
      </section>
    </>
  ));
});

app.post('/adgangur', async (c) => {
  const user = c.get('user')!;
  const f = await c.req.formData();
  const row = await one<{ password_hash: string | null; reset: number }>(c.env.DB, "SELECT password_hash, coalesce(pw_reset_until > datetime('now'), 0) AS reset FROM users WHERE id = ?", user.id);
  if (row?.password_hash && !row.reset && !(await verifyPassword(String(f.get('current') || ''), row.password_hash))) return c.redirect('/stjorn/adgangur?villa=rangt');
  const pw = String(f.get('new') || '');
  if (pw.length < 10) return c.redirect('/stjorn/adgangur?villa=stutt');
  if (pw !== String(f.get('again') || '')) return c.redirect('/stjorn/adgangur?villa=ekki-eins');
  await run(c.env.DB, 'UPDATE users SET password_hash = ?, pw_reset_until = NULL, failed_logins = 0, locked_until = NULL WHERE id = ?', await hashPassword(pw), user.id);
  await endOtherSessions(c, user.id);
  return c.redirect('/stjorn/adgangur?m=vistad');
});

// ---------- Héraðsþing ----------

type Assembly = { id: number; slug: string; title: string; date: string | null; location: string; intro: string; status: string };

app.get('/heradsthing', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const rows = await all<Assembly & { docs: number; delegates: number }>(c.env.DB,
    'SELECT a.*, (SELECT count(*) FROM assembly_docs d WHERE d.assembly_id = a.id) AS docs, (SELECT count(*) FROM assembly_delegates g WHERE g.assembly_id = a.id AND g.alternate = 0) AS delegates FROM assemblies a ORDER BY a.date IS NOT NULL, a.date DESC, a.id DESC');
  return page(c, 'Héraðsþing', 'heradsthing', (
    <>
      <div class="title-row"><h1>Héraðsþing</h1><a class="btn" href="/stjorn/heradsthing/nytt">Skrá þing</a></div>
      <p class="lead">Þingin birtast á síðunni <a href="/um-hsk/heradsthing" target="_blank">Héraðsþing</a>, nýjasta þingið efst eftir dagsetningu og eldri þing í felligluggum.</p>
      <table class="tbl">
        <thead><tr><th>Þing</th><th>Dagsetning</th><th>Þinggögn</th><th>Fulltrúar</th><th>Staða</th></tr></thead>
        <tbody>{rows.map((a) => (
          <tr>
            <td><a href={`/stjorn/heradsthing/${a.id}`}><strong>{a.title}</strong></a>{a.location && <div class="muted small">{a.location}</div>}</td>
            <td>{a.date ? dateLong(a.date) : <span class="muted">Vantar</span>}</td>
            <td>{a.docs}</td>
            <td><a href={`/stjorn/heradsthing/${a.id}/fulltruar`}>{a.delegates} skráðir</a></td>
            <td><StatusPill status={a.status} /></td>
          </tr>
        ))}</tbody>
      </table>
    </>
  ));
});

async function assemblyForm(c: Context<AppEnv>, a: Partial<Assembly>, docs: { title: string; file: string }[], error?: string) {
  const isNew = !a.id;
  const docRow = (d: { title: string; file: string }) => (
    <div class="doc-row">
      <input name="doc_title" value={d.title} placeholder="Heiti skjals, t.d. Dagskrá héraðsþings" aria-label="Heiti skjals" />
      <a class="doc-file" href={safeHref(d.file)} target="_blank">{decodeURIComponent(d.file.split('/').pop() ?? '')}</a>
      <input type="hidden" name="doc_file" value={d.file} />
      <button type="button" class="icon-btn" data-doc-up title="Færa upp" aria-label="Færa upp"><Icon name="chevronUp" /></button>
      <button type="button" class="icon-btn" data-doc-down title="Færa niður" aria-label="Færa niður"><Icon name="chevronDown" /></button>
      <button type="button" class="btn small ghost" data-doc-remove>Fjarlægja</button>
    </div>
  );
  return page(c, isNew ? 'Nýtt héraðsþing' : a.title!, 'heradsthing', (
    <>
      <p><a class="back" href="/stjorn/heradsthing"><Icon name="chevronLeft" />Öll þing</a></p>
      <h1>{isNew ? 'Nýtt héraðsþing' : a.title}</h1>
      {!isNew && <nav class="subtabs"><a href={`/stjorn/heradsthing/${a.id}`} class="on" aria-current="page">Upplýsingar og þinggögn</a><a href={`/stjorn/heradsthing/${a.id}/fulltruar`}>Fulltrúar og kjörbréf</a></nav>}
      <form method="post" class="edit-form" action={isNew ? '/stjorn/heradsthing/nytt' : `/stjorn/heradsthing/${a.id}`}>
        <div class="form-grid">
          <div class="field wide"><label for="title">Heiti <span class="req">*</span></label><input id="title" name="title" value={a.title ?? ''} required placeholder="T.d. Héraðsþing á Selfossi 18. mars 2027" /></div>
          <div class="field"><label for="date">Þingdagur <span class="req">*</span></label><input id="date" name="date" type="date" value={a.date ?? ''} required /><small class="help">Ræður röðinni: nýjasta þingið birtist efst.</small></div>
          <div class="field"><label for="location">Staður</label><input id="location" name="location" value={a.location ?? ''} placeholder="T.d. Selfoss" /></div>
          <div class="field wide"><label for="intro">Inngangur (valfrjálst)</label><textarea id="intro" name="intro" class="rte rte-small" rows={3}>{a.intro ?? ''}</textarea></div>
          <div class="field wide">
            <label>Þinggögn</label>
            <div class="doc-rows" data-doc-rows>{docs.map(docRow)}</div>
            <template id="doc-row-tpl">{docRow({ title: '', file: '' })}</template>
            <div class="upload-drop" data-doc-upload>
              <p><strong>Dragðu skjöl hingað</strong> eða <label class="linklike">veldu skjöl<input type="file" multiple hidden accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,image/*" /></label>. Heiti skjals er búið til úr skráarnafninu og má breyta.</p>
              <progress hidden max="100" value="0"></progress>
            </div>
          </div>
          <div class="field"><label class="check"><input type="checkbox" name="published" value="1" checked={(a.status ?? 'published') === 'published'} /> Birta á vefnum</label></div>
        </div>
        {error && <div class="flash err" role="status">{error}</div>}
        <div class="form-actions"><button class="btn">Vista</button>{!isNew && <a class="btn ghost" href={`/um-hsk/heradsthing#${a.slug}`} target="_blank">Skoða á vef</a>}<a class="btn ghost cancel" href="/stjorn/heradsthing" data-back>Hætta við</a></div>
      </form>
      {!isNew && (
        <form method="post" action={`/stjorn/heradsthing/${a.id}/eyda`} class="danger-zone" data-confirm="Eyða þessu þingi af vefnum? Skjölin sjálf haldast í „Myndir og skjöl“.">
          <button class="btn danger small">Eyða þingi</button>
        </form>
      )}
    </>
  ));
}

app.get('/heradsthing/nytt', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  return assemblyForm(c, {}, []);
});

app.get('/heradsthing/:id{[0-9]+}', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const a = await one<Assembly>(c.env.DB, 'SELECT * FROM assemblies WHERE id = ?', c.req.param('id'));
  if (!a) return c.notFound();
  const docs = await all<{ title: string; file: string }>(c.env.DB, 'SELECT title, file FROM assembly_docs WHERE assembly_id = ? ORDER BY sort, id', a.id);
  return assemblyForm(c, a, docs);
});

async function saveAssembly(c: Context<AppEnv>, id: number | null) {
  const f = await c.req.formData();
  const title = String(f.get('title') ?? '').trim();
  const date = String(f.get('date') ?? '').trim();
  const titles = f.getAll('doc_title').map(String);
  const docs = f.getAll('doc_file').map(String).map((file, i) => ({ file, title: (titles[i] ?? '').trim() || decodeURIComponent(file.split('/').pop() ?? 'Skjal') })).filter((d) => d.file);
  const a: Partial<Assembly> = { id: id ?? undefined, title, date: date || null, location: String(f.get('location') ?? '').trim(), intro: sanitizeHtml(String(f.get('intro') ?? '')), status: f.get('published') ? 'published' : 'draft' };
  if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return assemblyForm(c, a, docs, 'Heiti og þingdagur eru nauðsynleg.');
  const db = c.env.DB;
  if (id) {
    await run(db, "UPDATE assemblies SET title = ?, date = ?, location = ?, intro = ?, status = ?, updated_at = datetime('now') WHERE id = ?", title, date, a.location, a.intro, a.status, id);
  } else {
    const slug = await uniqueSlug(db, 'assemblies', title);
    id = Number((await run(db, 'INSERT INTO assemblies (slug, title, date, location, intro, status) VALUES (?, ?, ?, ?, ?, ?)', slug, title, date, a.location, a.intro, a.status)).meta.last_row_id);
  }
  // Skjöl haldast með sama númeri (slóðin /thingskjal/:id) og texta; ný Word-skjöl eru breytt í texta
  const before = await all<{ id: number; file: string; content: string }>(db, 'SELECT id, file, content FROM assembly_docs WHERE assembly_id = ?', id);
  const kept = new Set<number>();
  for (const [i, d] of docs.entries()) {
    const old = before.find((b) => b.file === d.file && !kept.has(b.id));
    if (old) {
      kept.add(old.id);
      await run(db, 'UPDATE assembly_docs SET title = ?, sort = ? WHERE id = ?', d.title, i * 10, old.id);
      continue;
    }
    let content = '';
    if (/\.docx$/i.test(d.file) && d.file.startsWith('/media/')) {
      const obj = await c.env.MEDIA.get(decodeURIComponent(d.file.slice('/media/'.length)));
      const html = obj ? await docxToHtml(await obj.arrayBuffer()) : '';
      if (html) content = sanitizeHtml(html);
    }
    await run(db, 'INSERT INTO assembly_docs (assembly_id, title, file, sort, content) VALUES (?, ?, ?, ?, ?)', id, d.title, d.file, i * 10, content);
  }
  for (const b of before) if (!kept.has(b.id)) await run(db, 'DELETE FROM assembly_docs WHERE id = ?', b.id);
  await logRevision(db, 'assemblies', id, c.get('user')!.id, 'update', { ...a, docs });
  return c.redirect(`/stjorn/heradsthing/${id}?m=vistad`);
}

app.post('/heradsthing/nytt', async (c) => { const deny = staffOnly(c); if (deny) return deny; return saveAssembly(c, null); });
app.post('/heradsthing/:id{[0-9]+}', async (c) => { const deny = staffOnly(c); if (deny) return deny; return saveAssembly(c, Number(c.req.param('id'))); });
app.post('/heradsthing/:id{[0-9]+}/eyda', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  await run(c.env.DB, 'DELETE FROM assemblies WHERE id = ?', c.req.param('id'));
  return c.redirect('/stjorn/heradsthing?m=eytt');
});

// ---------- Umsóknir (Verkefnasjóður) ----------

type AppRow = {
  id: number; kind: string; title: string; data: string; files: string; status: string; note: string; created_at: string;
  decision: string; award_recipient: string; award_project: string; award_amount: number; award_year: number | null; award_round: string;
  award_published: number; decided_at: string | null; round_id: number | null; source: string;
  decision_reason?: string; notified_at?: string | null;
};

/** Tölvupóstur til umsækjanda um niðurstöðu umsóknar */
const sendResultMail = (env: AppEnv['Bindings'], a: AppRow, d: Record<string, string>, roundTitle?: string) => {
  const where = roundTitle ? ` (${roundTitle})` : '';
  if (a.decision === 'samthykkt') {
    const asked = amountOf(d.upphaed);
    return sendMail(env, d.netfang, `Umsókn í Verkefnasjóð HSK samþykkt: ${a.award_project || d.verkefni}`,
      `Sæl/l,\n\nHSK hefur samþykkt umsókn ${a.award_recipient || d.felag} í Verkefnasjóð HSK vegna verkefnisins „${a.award_project || d.verkefni}“${where}. Veittur styrkur er ${fmtNum(a.award_amount)} kr.${asked > a.award_amount ? ` Sótt var um ${fmtNum(asked)} kr.` : ''}\n\nTil hamingju og gangi ykkur vel með verkefnið. Nánari upplýsingar veitir skrifstofa HSK.\n\nKveðja,\nHéraðssambandið Skarphéðinn`);
  }
  return sendMail(env, d.netfang, `Umsókn í Verkefnasjóð HSK: ${d.verkefni}`,
    `Sæl/l,\n\nTakk fyrir umsókn ${d.felag} í Verkefnasjóð HSK vegna verkefnisins „${d.verkefni}“. Því miður var ekki unnt að verða við umsókninni að þessu sinni${where}.${a.decision_reason ? `\n\n${a.decision_reason}` : ''}\n\nNánari upplýsingar veitir skrifstofa HSK.\n\nKveðja,\nHéraðssambandið Skarphéðinn`);
};
const GRANT_ROUNDS: Record<string, string> = { fyrri: 'Fyrri úthlutun', seinni: 'Seinni úthlutun', serstok: 'Sérstök úthlutun', arleg: 'Árleg úthlutun' };
const DECISION_TABS: [string, string][] = [['', 'Óafgreiddar'], ['samthykkt', 'Samþykktar'], ['hafnad', 'Hafnaðar'], ['allar', 'Allar']];
const DecisionPill = ({ d }: { d: string }) => d === 'samthykkt' ? <span class="pill published">Samþykkt</span>
  : d === 'hafnad' ? <span class="pill rejected">Hafnað</span> : <span class="pill pending">Óafgreidd</span>;

// Keppendur fyrir „Tengja keppanda“ í ritlinum: úr úrslitum og HSK metum
// ---------- Keppendur: leiðréttingar á keppandasíðum ----------

type AthleteSummary = { name: string; key: string; n: number; meets: number; clubs: string | null; sports: string | null; last: string | null };

const KEPP_MSG: Record<string, string> = {
  sameinad: 'Keppendurnir hafa verið sameinaðir. Gamla slóðin vísar nú hingað.', adskilid: 'Sameiningin var tekin til baka.',
  falinn: 'Keppandasíðan er falin á vefnum.', birtur: 'Keppandasíðan birtist aftur á vefnum.', vistad: 'Breytingarnar hafa verið vistaðar.',
};

/** Mögulegar tvískráningar keppenda (á síðunum Keppendur og Yfirferð gagna) */
export async function dupesView(c: Context<AppEnv>, path: string): Promise<Child> {
  const db = c.env.DB;
  const keys = await all<DupeKey>(db,
    `SELECT e.name_key AS key, max(e.name) AS name, group_concat(DISTINCT e.result_id) AS rids, group_concat(DISTINCT e.club_id) AS clubs,
       group_concat(DISTINCT r.sport) AS sports, min(r.date) AS first, max(r.date) AS last
     FROM result_entries e JOIN results r ON r.id = e.result_id WHERE e.kind = 'person' AND e.name_key NOT IN ${HIDDEN_KEYS} GROUP BY e.name_key`);
  const dismissed = new Set((await all<{ k: string }>(db, "SELECT key_a || '|' || key_b AS k FROM athlete_not_dupes")).map((r) => r.k));
  const reason = (c.req.query('tegund') || '') as DupeReason | '';
  const allGroups = groupDupes(findDupes(keys, dismissed));
  const counts = new Map<string, number>();
  for (const g of allGroups) for (const r of g.reasons) counts.set(r, (counts.get(r) ?? 0) + 1);
  const groups = reason ? allGroups.filter((g) => g.reasons.includes(reason)) : allGroups;
  const PER = 50;
  const pages = Math.max(1, Math.ceil(groups.length / PER));
  const cur = Math.min(pages, Math.max(1, parseInt(c.req.query('s') || '1', 10) || 1));
  const clubNames = new Map((await all<{ id: number; name: string }>(db, 'SELECT id, name FROM clubs')).map((r) => [String(r.id), r.name]));
  const nmeets = (k: DupeKey) => (k.rids ? k.rids.split(',').length : 0);
  const years = (k: DupeKey) => { const a = k.first?.slice(0, 4), b = k.last?.slice(0, 4); return a === b ? a : `${a}–${b}`; };
  const side = (k: DupeKey) => (
    <div class="dupe-side">
      <a href={`/stjorn/keppendur/${k.key}`}><strong>{k.name}</strong></a>
      <small class="muted">{nmeets(k)} mót · {years(k)}</small>
      <small class="muted">{[(k.clubs ?? '').split(',').map((id) => clubNames.get(id) ?? '').filter(Boolean).join(', '), (k.sports ?? '').split(',').filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</small>
    </div>
  );
  const back = `${path}?flipi=tviskraning${reason ? '&tegund=' + reason : ''}${cur > 1 ? '&s=' + cur : ''}`;
  const qs = (patch: Record<string, string>) => {
    const u = new URLSearchParams({ flipi: 'tviskraning' });
    const v = { tegund: reason, s: '', ...patch };
    for (const [k, x] of Object.entries(v)) if (x && !(k === 's' && x === '1')) u.set(k, x);
    return path + '?' + u.toString();
  };
  const flash = c.req.query('m') === 'sameinad' ? 'Sameinað.' : c.req.query('m') === 'ekki' ? 'Merkt sem ekki tvískráning.' : '';
  return (
    <>
    {flash && <div class="flash ok" role="status">{flash}</div>}
    <p class="muted">Nafnamyndir sem gætu verið sami keppandinn: stytt nafn, líkur ritháttur eða millinafn sem vantar. Nöfn sem kepptu á sama móti eru ekki talin með,
      og í rithætti og millinöfnum þurfa keppendurnir að eiga félag eða grein sameiginlega og hafa keppt á svipuðum tíma. Við sameiningu heldur fulla nafnið sér og slóð þess.</p>
    <nav class="chips">
      <a href={qs({ tegund: '' })} class={!reason ? 'on' : ''}>Allt ({allGroups.length})</a>
      {(Object.keys(DUPE_REASONS) as DupeReason[]).map((r) => <a href={qs({ tegund: r })} class={reason === r ? 'on' : ''}>{DUPE_REASONS[r]} ({counts.get(r) ?? 0})</a>)}
    </nav>
    {groups.length === 0
      ? <p class="muted">Engar mögulegar tvískráningar fundust.</p>
      : <table class="tbl dupes" data-no-sort>
        <thead><tr><th>Nafnamynd</th><th>Nafnamynd</th><th>Ástæða</th><th></th></tr></thead>
        <tbody>{groups.slice((cur - 1) * PER, cur * PER).map((g) => {
          const reasons = <>{g.reasons.map((r) => <span class="pill">{DUPE_REASONS[r]}</span>)}</>;
          const dismiss = (
            <form method="post" action="/stjorn/keppendur-tviskraning" class="inline">
              {g.pairs.map((p) => <input type="hidden" name="pair" value={`${p.a.key}|${p.b.key}`} />)}
              <input type="hidden" name="back" value={back} />
              <button class="btn small ghost" name="action" value="dismiss">Ekki tvískráning</button>
            </form>
          );
          if (g.members.length > 2) {
            // Hópur: fleiri en tvær nafnamyndir sem tengjast. Sameinað í einu lagi undir því nafni sem er valið.
            const keepKeyG = g.keep;
            const linked = (m: DupeKey) => m.key === keepKeyG || isShortForm(m.key, keepKeyG) || g.pairs.some((p) => (p.a.key === m.key && p.b.key === keepKeyG) || (p.b.key === m.key && p.a.key === keepKeyG));
            const fid = 'grp-' + keepKeyG;
            return (
              <tr class="dupe-group">
                <td colspan={2}>
                  <p class="dupe-group-head">{g.members.length} nafnamyndir sem tengjast. Veldu nafnið sem heldur sér og hakaðu við þær sem á að sameina við það.</p>
                  <ul class="dupe-members">{g.members.map((m) => (
                    <li>
                      <label class="check small"><input type="radio" name="keep" value={m.key} form={fid} checked={m.key === keepKeyG} /> Halda</label>
                      <label class="check small"><input type="checkbox" name="member" value={m.key} form={fid} checked={linked(m)} /> Sameina</label>
                      {side(m)}
                    </li>
                  ))}</ul>
                </td>
                <td>{reasons}</td>
                <td class="dupe-actions">
                  <form method="post" action="/stjorn/keppendur-tviskraning" class="inline" id={fid}>
                    <input type="hidden" name="back" value={back} />
                    <button class="btn small" name="action" value="merge-group">Sameina valin</button>
                  </form>
                  {dismiss}
                </td>
              </tr>
            );
          }
          const [pa, pb] = g.members;
          const short = isShortForm(pa.key, pb.key) ? pa : isShortForm(pb.key, pa.key) ? pb : null;
          const btn = (keep: DupeKey, lose: DupeKey, label: string) => (
            <form method="post" action="/stjorn/keppendur-tviskraning" class="inline">
              <input type="hidden" name="from" value={lose.key} /><input type="hidden" name="into" value={keep.key} /><input type="hidden" name="back" value={back} />
              <button class="btn small" name="action" value="merge">{label}</button>
            </form>
          );
          return (
            <tr>
              <td>{side(pa)}</td><td>{side(pb)}</td>
              <td>{reasons}</td>
              <td class="dupe-actions">
                {short
                  ? btn(short === pa ? pb : pa, short, 'Sameina')
                  : <>{btn(pa, pb, `Sameina undir „${pa.name}“`)}{btn(pb, pa, `Sameina undir „${pb.name}“`)}</>}
                {dismiss}
              </td>
            </tr>
          );
        })}</tbody>
      </table>}
    {pages > 1 && (
      <nav class="pager">
        {cur > 1 ? <a href={qs({ s: String(cur - 1) })}><Icon name="chevronLeft" />Fyrri</a> : <span></span>}
        <span>Síða {cur} af {pages}</span>
        {cur < pages ? <a href={qs({ s: String(cur + 1) })}>Næsta<Icon name="chevronRight" /></a> : <span></span>}
      </nav>
    )}
    </>
  );
}

/** Leiðréttingar á keppandasíðum */
export async function fixesView(db: D1Database): Promise<Child> {
  const fixes = await all<AthleteOverride & { club: string | null; target: string | null }>(db,
    `SELECT o.*, cl.name AS club, (SELECT max(name) FROM result_entries WHERE name_key = o.merge_into) AS target FROM athlete_overrides o LEFT JOIN clubs cl ON cl.id = o.club_id ORDER BY o.updated_at DESC LIMIT 500`);
  return (
    <>
    {fixes.length === 0
      ? <p class="muted">Engar leiðréttingar hafa verið gerðar.</p>
      : <table class="tbl">
        <thead><tr><th>Keppandi</th><th>Leiðrétting</th><th>Breytt</th></tr></thead>
        <tbody>{fixes.map((f) => (
          <tr>
            <td><a href={`/stjorn/keppendur/${f.name_key}`}><strong>{f.display_name || f.name_key}</strong></a></td>
            <td>{[
              f.merge_into && `Sameinaður við ${f.target ?? f.merge_into}`,
              f.hidden && 'Falinn á vefnum',
              f.club && `Félag: ${f.club}`,
              f.display_name && `Nafn: ${f.display_name}`,
              f.note && `Athugasemd: ${f.note}`,
            ].filter(Boolean).join(' · ')}</td>
            <td>{dateLong(f.updated_at)}{f.updated_by && <small class="muted"> · {f.updated_by}</small>}</td>
          </tr>
        ))}</tbody>
      </table>}
    </>
  );
}

app.get('/keppendur', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const flipi = c.req.query('flipi');
  const tab = flipi === 'leidrettingar' || flipi === 'tviskraning' ? flipi : 'allir';
  const fixes = await all<AthleteOverride & { club: string | null; target: string | null }>(db,
    `SELECT o.*, cl.name AS club, (SELECT max(name) FROM result_entries WHERE name_key = o.merge_into) AS target FROM athlete_overrides o LEFT JOIN clubs cl ON cl.id = o.club_id ORDER BY o.updated_at DESC LIMIT 500`);
  const tabs = (
    <nav class="subtabs">
      <a href="/stjorn/keppendur" class={tab === 'allir' ? 'on' : ''}>Allir keppendur</a>
      <a href="/stjorn/keppendur?flipi=tviskraning" class={tab === 'tviskraning' ? 'on' : ''}>Mögulegar tvískráningar</a>
      <a href="/stjorn/keppendur?flipi=leidrettingar" class={tab === 'leidrettingar' ? 'on' : ''}>Leiðréttingar ({fixes.length})</a>
    </nav>
  );
  const lead = <p class="lead">Keppandasíður verða til sjálfkrafa úr úrslitum móta. Hér má sameina nafnamyndir sama keppanda, fela keppandasíðu og velja rétt félag eða nafn.
    Rangan flokk, sæti eða árangur á að laga í úrslitum mótsins. Þá uppfærist keppandasíðan um leið.</p>;

  // Einstaklingaskrá er komin á eigin slóð (undir Aðildarfélög í valmyndinni)
  if (flipi === 'einstaklingar') {
    const rest = new URLSearchParams(c.req.query()); rest.delete('flipi');
    return c.redirect('/stjorn/einstaklingar' + (rest.size ? `?${rest}` : ''));
  }

  if (tab === 'tviskraning') return page(c, 'Keppendur', 'keppendur', <><h1>Keppendur</h1>{lead}{tabs}{await dupesView(c, '/stjorn/keppendur')}</>);
  if (tab === 'leidrettingar') return page(c, 'Keppendur', 'keppendur', <><h1>Keppendur</h1>{lead}{tabs}{await fixesView(db)}</>);

  const PER = 50;
  const q = (c.req.query('q') || '').trim().slice(0, 80);
  const key = nameKey(q);
  const clubId = parseInt(c.req.query('felag') || '', 10) || 0;
  const sport = (c.req.query('grein') || '').slice(0, 60);
  const state = c.req.query('stada') || '';
  const sort = c.req.query('rod') || '';
  const pageNo = Math.max(1, parseInt(c.req.query('s') || '1', 10) || 1);
  const where: string[] = []; const wargs: unknown[] = [];
  if (key.length >= 1) { where.push('e.name_key LIKE ?'); wargs.push(`%${key.replace(/-/g, '%')}%`); }
  if (state === 'faldir') where.push(`e.name_key IN ${HIDDEN_KEYS}`);
  if (state === 'leidrettir') where.push("e.name_key IN (SELECT name_key FROM athlete_overrides WHERE club_id IS NOT NULL OR display_name <> '' OR note <> '')");
  const having: string[] = []; const hargs: unknown[] = [];
  if (clubId) { having.push('(sum(e.club_id = ?) > 0 OR e.name_key IN (SELECT name_key FROM athlete_overrides WHERE club_id = ?))'); hargs.push(clubId, clubId); }
  if (sport) { having.push('sum(r.sport = ?) > 0'); hargs.push(sport); }
  const base = `FROM result_entries e JOIN results r ON r.id = e.result_id LEFT JOIN clubs cl ON cl.id = e.club_id
    WHERE e.kind = 'person'${where.map((w) => ' AND ' + w).join('')} GROUP BY e.name_key${having.length ? ' HAVING ' + having.join(' AND ') : ''}`;
  const order = sort === 'nafn' ? 'name COLLATE NOCASE' : sort === 'nyjast' ? 'last DESC, name COLLATE NOCASE' : key ? '(key LIKE ?) DESC, meets DESC, name COLLATE NOCASE' : 'meets DESC, name COLLATE NOCASE';
  const oargs = !sort && key ? [`${key}%`] : [];
  const total = (await one<{ n: number }>(db, `SELECT count(*) AS n FROM (SELECT e.name_key ${base})`, ...wargs, ...hargs))?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / PER));
  const cur = Math.min(pageNo, pages);
  const rows = await all<AthleteSummary>(db,
    `SELECT max(e.name) AS name, e.name_key AS key, count(*) AS n, count(DISTINCT e.result_id) AS meets, coalesce((SELECT oc.name FROM athlete_overrides o JOIN clubs oc ON oc.id = o.club_id WHERE o.name_key = e.name_key), group_concat(DISTINCT cl.name)) AS clubs, group_concat(DISTINCT r.sport) AS sports, max(r.date) AS last
     ${base} ORDER BY ${order} LIMIT ? OFFSET ?`, ...wargs, ...hargs, ...oargs, PER, (cur - 1) * PER);
  const clubs = await all<{ id: number; name: string }>(db, 'SELECT id, name FROM clubs ORDER BY name COLLATE NOCASE');
  const sports = (await all<{ sport: string }>(db, "SELECT DISTINCT sport FROM results WHERE sport <> '' ORDER BY sport COLLATE NOCASE")).map((r) => r.sport);
  const fixedKeys = new Map(fixes.map((f) => [f.name_key, f]));
  const status = (k: string) => {
    const o = fixedKeys.get(k);
    if (!o) return null;
    return <>{o.hidden ? <span class="pill off">Falinn</span> : null} {o.club_id || o.display_name ? <span class="pill">Leiðrétt</span> : null}</>;
  };
  const qs = (patch: Record<string, string>) => {
    const u = new URLSearchParams();
    const cur0: Record<string, string> = { q, felag: clubId ? String(clubId) : '', grein: sport, stada: state, rod: sort, s: '' };
    for (const [k, v] of Object.entries({ ...cur0, ...patch })) if (v && !(k === 's' && v === '1')) u.set(k, v);
    const str = u.toString();
    return '/stjorn/keppendur' + (str ? '?' + str : '');
  };
  const filtered = !!(q || clubId || sport || state);
  return page(c, 'Keppendur', 'keppendur', (
    <>
      <h1>Keppendur</h1>{lead}{tabs}
      <form method="get" action="/stjorn/keppendur" class="toolbar filter-bar" role="search">
        <div class="fb-field"><label for="tb-q">Leit</label><input id="tb-q" name="q" type="search" value={q} placeholder="Nafn keppanda" /></div>
        <div class="fb-field"><label for="tb-felag">Félag</label>
          <select id="tb-felag" name="felag" data-autosubmit><option value="">Öll félög</option>
            {clubs.map((cl) => <option value={String(cl.id)} selected={cl.id === clubId}>{cl.name}</option>)}</select></div>
        <div class="fb-field"><label for="tb-grein">Íþróttagrein</label>
          <select id="tb-grein" name="grein" data-autosubmit><option value="">Allar greinar</option>
            {sports.map((sp) => <option value={sp} selected={sp === sport}>{sp}</option>)}</select></div>
        <div class="fb-field"><label for="tb-stada">Staða</label>
          <select id="tb-stada" name="stada" data-autosubmit>
            <option value="">Allir</option>
            <option value="leidrettir" selected={state === 'leidrettir'}>Með leiðréttu nafni eða félagi</option>
            <option value="faldir" selected={state === 'faldir'}>Faldir</option>
          </select></div>
        <div class="fb-field"><label for="tb-rod">Röðun</label>
          <select id="tb-rod" name="rod" data-autosubmit>
            <option value="">Flest mót</option>
            <option value="nafn" selected={sort === 'nafn'}>Stafrófsröð</option>
            <option value="nyjast" selected={sort === 'nyjast'}>Keppti síðast</option>
          </select></div>
        <button class="btn small">Leita</button>
      </form>
      <p class="muted small">{fmtNum(total)} {total % 10 === 1 && total % 100 !== 11 ? 'keppandi' : 'keppendur'}{filtered && <> · <a href="/stjorn/keppendur">Hreinsa síur</a></>}</p>
      {rows.length === 0
        ? <p class="muted">Enginn keppandi fannst.</p>
        : <table class="tbl" data-no-sort>
          <thead><tr><th>Nafn</th><th class="num">Mót</th><th>Félag</th><th>Greinar</th><th>Síðast</th><th></th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr><td><a href={`/stjorn/keppendur/${r.key}`}><strong>{fixedKeys.get(r.key)?.display_name || r.name}</strong></a></td><td class="num">{r.meets}</td>
              <td>{(r.clubs ?? '').split(',').join(', ')}</td>
              <td>{(r.sports ?? '').split(',').join(', ')}</td><td>{r.last?.slice(0, 4)}</td><td>{status(r.key)}</td></tr>
          ))}</tbody>
        </table>}
      {pages > 1 && (
        <nav class="pager">
          {cur > 1 ? <a href={qs({ s: String(cur - 1) })}><Icon name="chevronLeft" />Fyrri</a> : <span></span>}
          <span>Síða {cur} af {pages}</span>
          {cur < pages ? <a href={qs({ s: String(cur + 1) })}>Næsta<Icon name="chevronRight" /></a> : <span></span>}
        </nav>
      )}
    </>
  ));
});

app.post('/keppendur-tviskraning', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const user = c.get('user')!;
  const by = user.name || user.email;
  const f = await c.req.formData();
  const from = String(f.get('from') || ''), into = String(f.get('into') || '');
  let back = String(f.get('back') || '');
  if (!back.startsWith('/stjorn/keppendur')) back = '/stjorn/keppendur?flipi=tviskraning';
  const sep = back.includes('?') ? '&' : '?';
  if (f.get('action') === 'dismiss') {
    const pairs = f.getAll('pair').map(String).map((p) => p.split('|')).filter((p) => p.length === 2 && p[0] && p[1] && p[0] !== p[1]);
    if (from && into && from !== into) pairs.push([from, into]);
    for (const [x, y] of pairs) {
      const [a, b] = x < y ? [x, y] : [y, x];
      await run(db, 'INSERT OR IGNORE INTO athlete_not_dupes (key_a, key_b, created_by) VALUES (?, ?, ?)', a, b, by);
    }
    if (pairs.length) await logRevision(db, 'athlete', 0, user.id, 'ekki-tviskraning', { pairs });
    return c.redirect(back + sep + 'm=ekki');
  }
  if (f.get('action') === 'merge-group') {
    const keepK = String(f.get('keep') || '');
    const members = [...new Set(f.getAll('member').map(String))].filter((m) => m && m !== keepK);
    if (!keepK || !members.length) return c.redirect(back);
    for (const m of members) {
      const { error, keep } = await mergeAthlete(db, m, keepK, by);
      if (!error) await logRevision(db, 'athlete', 0, user.id, 'sameina', { from: m, into: keepK, keep });
    }
    return c.redirect(back + sep + 'm=sameinad');
  }
  if (f.get('action') === 'merge') {
    const { error, keep } = await mergeAthlete(db, from, into, by);
    if (error) return c.redirect(`/stjorn/keppendur/${from}?villa=${encodeURIComponent(error)}`);
    await logRevision(db, 'athlete', 0, user.id, 'sameina', { from, into, keep });
    return c.redirect(back + sep + 'm=sameinad');
  }
  return c.redirect(back);
});


/** Kennitala og skráningar einstaklings á keppandasíðu í vefumsjón. Aðeins stjórnendur HSK sjá og skrá kennitölur. */
async function personPanelData(c: Context<AppEnv>, person: Person | null) {
  const db = c.env.DB;
  const admin = canSeeKt(c.get('user'));
  const meets = person ? await all<{ id: number; name: string; start_date: string }>(db,
    'SELECT m.id, m.name, m.start_date FROM meet_athletes a JOIN meets m ON m.id = a.meet_id WHERE a.person_id = ? ORDER BY m.start_date DESC', person.id) : [];
  const things = person ? await all<{ id: number; title: string; alternate: number }>(db,
    'SELECT a.id, a.title, d.alternate FROM assembly_delegates d JOIN assemblies a ON a.id = d.assembly_id WHERE d.person_id = ? ORDER BY a.date DESC', person.id) : [];
  const log = person && admin ? await all<{ who: string; action: string; at: string }>(db, 'SELECT who, action, at FROM person_log WHERE person_id = ? ORDER BY id DESC LIMIT 8', person.id) : [];
  const club = person?.club_id ? await one<{ name: string }>(db, 'SELECT name FROM clubs WHERE id = ?', person.club_id) : null;
  const shown = c.get('ktShown' as never) as unknown as string | undefined;
  return { admin, meets, things, log, club, shown };
}

function PersonPanel({ keyName, person, name, d }: { keyName: string; person: Person | null; name: string; d: Awaited<ReturnType<typeof personPanelData>> }) {
  const { admin, meets, things, log, club, shown } = d;
  return (
    <section class="panel kt-panel" id="kennitala">
      <h2>Einstaklingur og kennitala</h2>
      {person ? (
        <dl>
          <dt>Fæðingardagur</dt><dd>{dmyKt(person.birth_date) || '—'}</dd>
          <dt>Kennitala</dt><dd>{person.kt_hash
            ? (admin ? (shown ? <code>{shown}</code> : <><code>{person.birth_date ? maskKt(person.birth_date.slice(8, 10) + person.birth_date.slice(5, 7) + person.birth_date.slice(2, 4) + '0000') : 'Skráð'}</code>{' '}
              <form method="post" action={`/stjorn/keppendur/${keyName}#kennitala`} class="inline"><input type="hidden" name="action" value="reveal" /><button class="btn ghost small">Sýna kennitölu</button></form></>)
              : <span>Skráð (aðeins stjórnendur HSK sjá kennitölur)</span>)
            : person.no_kt ? 'Án íslenskrar kennitölu' : <span class="pill off">Vantar</span>}</dd>
          {club && <><dt>Félag</dt><dd>{club.name}</dd></>}
          {meets.length > 0 && <><dt>Mót</dt><dd>{meets.map((m, i) => <>{i > 0 && ', '}<a href={`/stjorn/mot/${m.id}/keppendur`}>{m.name}</a></>)}</dd></>}
          {things.length > 0 && <><dt>Héraðsþing</dt><dd>{things.map((t, i) => <>{i > 0 && ', '}<a href={`/stjorn/heradsthing/${t.id}/fulltruar`}>{t.title}</a>{t.alternate ? ' (varafulltrúi)' : ''}</>)}</dd></>}
        </dl>
      ) : <p class="help">{name} er ekki enn í einstaklingaskrá HSK. Þegar kennitala er skráð hér, á móti eða héraðsþingi tengjast skráningarnar þessari síðu og HSK metum keppandans.</p>}
      {admin && (
        <form method="post" action={`/stjorn/keppendur/${keyName}#kennitala`} class="mot-row">
          <input type="hidden" name="action" value="kt" />
          <label>{person?.kt_hash ? 'Breyta kennitölu' : 'Skrá kennitölu'}<input name="kt" inputmode="numeric" autocomplete="off" placeholder="000000-0000" size={12} required /></label>
          <button class="btn ghost">Vista kennitölu</button>
        </form>
      )}
      <p class="help">Kennitalan er dulkóðuð í gagnagrunninum. Formenn félaga skrá kennitölur á mót og héraðsþing en sjá aðeins fæðingardag eftir það. Hver uppfletting er skráð.</p>
      {log.length > 0 && <ul class="kt-log plain-list">{log.map((l) => <li>{l.at.slice(0, 16)} · {l.who} {l.action}</li>)}</ul>}
    </section>
  );
}

async function keppandiPage(c: Context<AppEnv, '/keppendur/:key'>) {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const key = c.req.param('key');
  const over = await getOverride(db, key);
  const entries = await all<{ result_id: number; title: string; date: string; heading: string; place: number | null; perf: string; club: string; club_id: number | null; name: string; status: string }>(db,
    `SELECT e.result_id, r.title, r.date, r.status, e.heading, e.place, e.perf, e.club, e.club_id, e.name FROM result_entries e JOIN results r ON r.id = e.result_id
     WHERE e.name_key = ? AND e.kind = 'person' ORDER BY r.date DESC, e.result_id, e.sort`, key);
  const merged = await mergedFrom(db, key);
  const records = (await catalogueRows(c.env)).filter((r) => r.athlete && athleteParts(r.athlete).some((p) => typeof p !== 'string' && (p.key === key || merged.includes(p.key))));
  // Sameinaður keppandi: lítil síða sem vísar á keppandann og býður að taka sameininguna til baka
  const target = over?.merge_into ? await one<{ name: string }>(db, 'SELECT max(name) AS name FROM result_entries WHERE name_key = ?', over.merge_into) : null;
  const person = await one<Person>(db, 'SELECT * FROM persons WHERE name_key = ?', key);
  const personData = await personPanelData(c, person);
  if (!entries.length && !records.length && !over && !person) return page(c, 'Keppandi fannst ekki', 'keppendur', <><h1>Keppandi fannst ekki</h1><p><a href="/stjorn/keppendur">Til baka í Keppendur</a></p></>, { status: 404 });
  const variants = [...new Map(entries.map((e) => [e.name, entries.filter((x) => x.name === e.name).length])).entries()];
  const name = over?.display_name || entries[0]?.name || person?.name || (records.length ? (athleteParts(records[0].athlete!).find((p) => typeof p !== 'string' && p.key === key) as { name: string } | undefined)?.name : '') || key;
  const clubs = await all<{ id: number; name: string }>(db, 'SELECT id, name FROM clubs ORDER BY name');
  // Rithættir sem tengjast sama aðildarfélagi birtast sem eitt félag (opinbert heiti); ótengdir eins og þeir eru ritaðir
  const clubName = new Map(clubs.map((cl) => [cl.id, cl.name]));
  const clubSpellings = new Map<string, Set<string>>();
  for (const e of entries) {
    if (!e.club) continue;
    const label = (e.club_id && clubName.get(e.club_id)) || e.club;
    if (!clubSpellings.has(label)) clubSpellings.set(label, new Set());
    clubSpellings.get(label)!.add(e.club);
  }
  const readClubs = [...clubSpellings.keys()];
  const mergedNames = await all<{ key: string; name: string | null }>(db,
    `SELECT o.name_key AS key, (SELECT max(name) FROM result_entries e WHERE e.name_key = ? AND e.kind = 'person' AND lower(e.name) <> lower(?)) AS name FROM athlete_overrides o WHERE o.merge_into = ?`, key, name, key);
  const msg = KEPP_MSG[c.req.query('m') ?? ''];
  const err = c.req.query('villa');
  const meets = new Set(entries.map((e) => e.result_id)).size;
  return page(c, name, 'keppendur', (
    <>
      <p class="crumbs"><a href="/stjorn/keppendur">Keppendur</a></p>
      <div class="title-row"><h1>{name}</h1>{!over?.merge_into && !over?.hidden && (entries.length > 0 || records.length > 0) && <a class="btn ghost" href={`/mot/keppendur/${key}`} target="_blank">Skoða á vef</a>}</div>
      {msg && <div class="flash ok" role="status">{msg}</div>}
      {err && <div class="flash err" role="status">{err}</div>}
      {over?.merge_into ? (
        <section class="panel">
          <h2>Sameinaður öðrum keppanda</h2>
          <p>Þessi nafnamynd er sameinuð <a href={`/stjorn/keppendur/${over.merge_into}`}>{target?.name ?? over.merge_into}</a>. Úrslitin birtast á síðu þess keppanda og gamla slóðin vísar þangað.</p>
          <form method="post" action={`/stjorn/keppendur/${key}`}><input type="hidden" name="action" value="unmerge" /><button class="btn ghost">Taka sameiningu til baka</button></form>
        </section>
      ) : (
        <>
          <dl class="athlete-facts-admin">
            <div><dt>Mót</dt><dd>{meets}</dd></div>
            {records.length > 0 && <div><dt>HSK met</dt><dd>{records.length}</dd></div>}
            <div><dt>Félag í úrslitum</dt><dd>{readClubs.length ? readClubs.map((l, i) => {
              const sp = [...clubSpellings.get(l)!].filter((s) => s !== l);
              return <>{i > 0 && ', '}<span title={sp.length ? `Ritað í úrslitum: ${sp.join(', ')}` : undefined}>{l}</span></>;
            }) : '—'}</dd></div>
            {variants.length > 1 && <div><dt>Nafnamyndir</dt><dd>{variants.map(([n, k]) => `${n} (${k})`).join(', ')}</dd></div>}
            <div><dt>Á vefnum</dt><dd>{over?.hidden ? <span class="pill off">Falinn</span> : <span class="pill published">Birtur</span>}</dd></div>
          </dl>

          <PersonPanel keyName={key} person={person} name={name} d={personData} />

          <section class="panel">
            <h2>Sameina við annan keppanda</h2>
            <p class="help">Ef sami keppandi er skráður á fleiri en einn veg, t.d. með millinafni, upphafsstaf eða innsláttarvillu, má sameina síðurnar. Úrslit og met þessa keppanda færast þá á síðu hins og gamla slóðin vísar þangað.</p>
            <form method="post" action={`/stjorn/keppendur/${key}`} class="merge-form" data-merge-form data-self={key}>
              <input type="hidden" name="action" value="merge" />
              <input type="hidden" name="into" value="" data-merge-into />
              <button type="button" class="btn ghost" data-merge-pick>Velja keppanda</button>
              <span class="merge-pick" data-merge-name></span>
              <button class="btn" data-merge-submit disabled>Sameina</button>
            </form>
            {mergedNames.length > 0 && (
              <>
                <h3>Sameinaðar nafnamyndir</h3>
                <ul class="plain-list">{mergedNames.map((m) => (
                  <li><span>{m.key.replace(/-/g, ' ')}</span>
                    <form method="post" action={`/stjorn/keppendur/${m.key}`} class="inline"><input type="hidden" name="action" value="unmerge" /><input type="hidden" name="back" value={key} /><button class="btn ghost small">Aðskilja</button></form></li>
                ))}</ul>
              </>
            )}
          </section>

          <section class="panel">
            <h2>Birting á vefnum</h2>
            {over?.hidden
              ? <p class="help">Keppandasíðan er falin. Nafnið er ekki tengt í úrslitum, HSK metum eða leit, en það stendur áfram í úrslitatöflunum sjálfum. Til að taka nafnið alveg út þarf að breyta úrslitum mótanna.</p>
              : <p class="help">Ef keppandi eða forráðamaður biður um að nafnið birtist ekki má fela keppandasíðuna. Nafnið verður þá ekki tengt í úrslitum, HSK metum eða leit, en það stendur áfram í úrslitatöflunum sjálfum.</p>}
            <form method="post" action={`/stjorn/keppendur/${key}`}>
              <input type="hidden" name="action" value={over?.hidden ? 'show' : 'hide'} />
              <button class={over?.hidden ? 'btn' : 'btn danger'}>{over?.hidden ? 'Birta keppandasíðu aftur' : 'Fela keppandasíðu'}</button>
            </form>
          </section>

          <section class="panel">
            <h2>Upplýsingar á keppandasíðunni</h2>
            <form method="post" action={`/stjorn/keppendur/${key}`} class="form-grid">
              <input type="hidden" name="action" value="details" />
              <div class="field"><label for="display_name">Nafn á síðunni</label><input id="display_name" name="display_name" value={over?.display_name ?? ''} placeholder={entries[0]?.name ?? name} /><small class="help">Autt: nafnið eins og það stendur í úrslitunum.</small></div>
              <div class="field"><label for="club_id">Félag</label>
                <select id="club_id" name="club_id"><option value="">— Eins og í úrslitunum —</option>{clubs.map((cl) => <option value={cl.id} selected={cl.id === over?.club_id}>{cl.name}</option>)}</select>
                <small class="help">Birtist sem félag keppandans efst á síðunni.</small></div>
              <div class="field wide"><label for="note">Athugasemd (aðeins í vefumsjón)</label><textarea id="note" name="note" rows={2}>{over?.note ?? ''}</textarea><small class="help">T.d. hver bað um breytinguna og hvenær.</small></div>
              <div class="form-actions wide"><button class="btn">Vista</button></div>
            </form>
          </section>

          <h2>Mót keppandans</h2>
          <p class="help">Rangan flokk, sæti eða árangur á að laga í úrslitum mótsins. Keppandasíðan uppfærist þegar úrslitin eru vistuð.</p>
          {entries.length === 0 ? <p class="muted">Engin úrslit, aðeins HSK met.</p> : (
            <table class="tbl">
              <thead><tr><th>Mót</th><th>Grein / flokkur</th><th class="num">Sæti</th><th>Árangur</th><th>Félag</th><th></th></tr></thead>
              <tbody>{entries.map((e) => (
                <tr><td>{e.title}<small>{dateLong(e.date)}{e.status !== 'published' && ' · ekki birt'}</small></td><td>{e.heading}</td><td class="num">{e.place ?? '–'}</td><td>{e.perf}</td><td>{e.club}</td>
                  <td><a href={`/stjorn/urslit/${e.result_id}`}>Laga í úrslitum</a></td></tr>
              ))}</tbody>
            </table>
          )}
          {records.length > 0 && <p class="help">HSK met keppandans ({records.length}) eru löguð í <a href="/stjorn/ny-met">HSK met</a>.</p>}
        </>
      )}
    </>
  ));
}
app.get('/keppendur/:key', keppandiPage);

app.post('/keppendur/:key', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const key = c.req.param('key');
  const user = c.get('user')!;
  const by = user.name || user.email;
  const f = await c.req.formData();
  const action = String(f.get('action') || '');
  const go = (k: string, m: string) => c.redirect(`/stjorn/keppendur/${k}?m=${m}`);
  if (action === 'reveal' || action === 'kt') {
    if (!canSeeKt(user)) return c.text('Aðeins stjórnendur HSK sjá og skrá kennitölur.', 403);
    let person = await one<Person>(db, 'SELECT * FROM persons WHERE name_key = ?', key);
    if (action === 'kt') {
      if (!person) {
        const nm = (await one<{ name: string }>(db, `SELECT max(name) AS name FROM result_entries WHERE name_key = ?`, key))?.name || key.replace(/-/g, ' ');
        const r = await run(db, 'INSERT INTO persons (name, name_key, created_by) VALUES (?, ?, ?)', nm, key, by);
        person = (await one<Person>(db, 'SELECT * FROM persons WHERE id = ?', Number(r.meta.last_row_id)))!;
      }
      const err = await setPersonKt(c.env, person, String(f.get('kt') || ''), by);
      if (err) return c.redirect(`/stjorn/keppendur/${key}?villa=${encodeURIComponent(err)}#kennitala`);
      return go(key, 'vistad');
    }
    if (!person) return c.redirect(`/stjorn/keppendur/${key}`);
    const kt = await revealKt(c.env, person, by);
    c.set('ktShown' as never, (kt ? `${kt.slice(0, 6)}-${kt.slice(6)}` : 'Ekki tókst að lesa kennitöluna') as never);
    return keppandiPage(c);
  }
  if (action === 'merge') {
    const into = String(f.get('into') || '').trim();
    const { error, keep } = await mergeAthlete(db, key, into, by);
    if (error) return c.redirect(`/stjorn/keppendur/${key}?villa=${encodeURIComponent(error)}`);
    await logRevision(db, 'athlete', 0, user.id, 'sameina', { from: key, into, keep });
    return go(keep, 'sameinad');
  }
  if (action === 'unmerge') {
    const target = (await getOverride(db, key))?.merge_into;
    await unmergeAthlete(db, key, by);
    await logRevision(db, 'athlete', 0, user.id, 'adskilja', { from: key, into: target });
    return go(String(f.get('back') || key), 'adskilid');
  }
  if (action === 'hide' || action === 'show') {
    await setHidden(db, key, action === 'hide', by);
    await logRevision(db, 'athlete', 0, user.id, action === 'hide' ? 'fela' : 'birta', { key });
    return go(key, action === 'hide' ? 'falinn' : 'birtur');
  }
  if (action === 'details') {
    const club = parseInt(String(f.get('club_id') || ''), 10);
    await setDetails(db, key, { club_id: Number.isFinite(club) ? club : null, display_name: String(f.get('display_name') || '').trim(), note: String(f.get('note') || '').trim() }, by);
    await logRevision(db, 'athlete', 0, user.id, 'breyta', { key });
    return go(key, 'vistad');
  }
  return c.redirect(`/stjorn/keppendur/${key}`);
});

// Leit í einstaklingaskrá HSK þegar kennitala er ekki við höndina (skráning á mót og héraðsþing).
// Formaður félags sér aðeins einstaklinga síns félags; kennitölur koma aldrei fram, aðeins fæðingardagur.
// ---------- Einstaklingaskrá: listi, síða einstaklings og CSV ----------

const PERSON_GROUPS: Record<string, string> = {
  '': 'Allir', hsk: 'Í stjórn, nefnd eða ráði HSK', felag: 'Í stjórn aðildarfélags', fyrr: 'Aðeins fyrri hlutverk', keppendur: 'Keppendur', thing: 'Þingfulltrúar', netfang: 'Með netfang',
};
type PersonRole = { id: number; person_id: number; org: string; role: string; year: number | null; current: number; committee_id: number | null; club_id: number | null; source: string; started_at: string | null; ended_at: string | null; since?: number; from?: number };
type PersonListRow = Person & { email: string; phone: string; address: string; club: string | null; meets: number; things: number; cur: PersonRole[]; prev: PersonRole[] };
const PERSON_STATUS: Record<string, string> = { '': 'Virk hlutverk', fyrri: 'Fyrri hlutverk', oll: 'Öll hlutverk' };
const ROLE_COLS = 'id, person_id, org, role, year, current, committee_id, club_id, source, started_at, ended_at';
// Fyrri hlutverk: nýjast fyrst (lokadagur eða ár nefndaskipanar)
const pastOrder = (a: PersonRole, b: PersonRole) => (b.ended_at ?? String(b.year ?? '')).localeCompare(a.ended_at ?? String(a.year ?? ''));
/** Eldri nefndaskipan (eitt hlutverk í mörg ár) dregin saman: sama hlutverk í dag verður „frá 2024“,
 *  og sama hlutverk mörg ár verður eitt fyrra hlutverk „2024–2025“ */
function splitRoles(list: PersonRole[]): { cur: PersonRole[]; prev: PersonRole[] } {
  const low = (v: string) => v.toLowerCase().trim();
  const cur = list.filter((r) => r.current).map((r) => ({ ...r }));
  const prev: PersonRole[] = [];
  const grouped = new Map<string, PersonRole>();
  for (const r of list.filter((x) => !x.current)) {
    if (r.source === 'skjal' && r.year) {
      const now = cur.find((x) => x.committee_id && x.committee_id === r.committee_id && low(x.role) === low(r.role));
      if (now) { now.since = Math.min(now.since ?? r.year, r.year); continue; }
      const key = `${r.committee_id ?? low(r.org)}|${low(r.role)}`;
      const g = grouped.get(key);
      if (g) { g.from = Math.min(g.from ?? g.year!, r.year); g.year = Math.max(g.year!, r.year); continue; }
      const copy = { ...r };
      grouped.set(key, copy);
      prev.push(copy);
    } else prev.push(r);
  }
  return { cur, prev: prev.sort(pastOrder) };
}
const dmy = (iso: string | null) => iso ? `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.${iso.slice(0, 4)}` : '';
/** Tímabil hlutverks: „frá 9.12.2026“, „9.12.2026–3.1.2027“, „til 3.1.2027“ eða ár nefndaskipanar */
function rolePeriod(r: PersonRole) {
  if (r.current) return r.started_at ? `frá ${dmy(r.started_at)}` : r.since ? `frá ${r.since} (nefndaskipan)` : '';
  if (r.ended_at) return r.started_at ? `${dmy(r.started_at)}–${dmy(r.ended_at)}` : `til ${dmy(r.ended_at)}`;
  return r.year ? `nefndaskipan ${r.from && r.from !== r.year ? `${r.from}–` : ''}${r.year}` : '';
}
const roleText = (r: PersonRole) => `${r.role}, ${r.org}${r.current ? '' : r.ended_at ? ` (til ${dmy(r.ended_at)})` : r.year ? ` (${r.from && r.from !== r.year ? `${r.from}–` : ''}${r.year})` : ''}`;

async function personListQuery(c: Context<AppEnv>, limit = 500) {
  const db = c.env.DB;
  const q = (c.req.query('q') || '').trim().slice(0, 80);
  const hopur = PERSON_GROUPS[c.req.query('hopur') ?? ''] ? (c.req.query('hopur') ?? '') : '';
  const nefnd = parseInt(c.req.query('nefnd') || '', 10) || 0;
  const felag = parseInt(c.req.query('felag') || '', 10) || 0;
  const stada = PERSON_STATUS[c.req.query('stada') ?? ''] ? (c.req.query('stada') ?? '') : '';
  const cur = stada === 'fyrri' ? 'current = 0' : stada === 'oll' ? '1' : 'current = 1';
  const where: string[] = []; const args: unknown[] = [];
  for (const w of q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 4)) {
    where.push("(lower(p.name) LIKE ? OR lower(p.email) LIKE ? OR replace(p.phone, ' ', '') LIKE ?)"); args.push(`%${w}%`, `%${w}%`, `%${w.replace(/\s/g, '')}%`);
  }
  if (hopur === 'hsk') where.push("p.id IN (SELECT person_id FROM person_roles WHERE current = 1 AND source = 'nefnd')");
  if (hopur === 'felag') where.push("p.id IN (SELECT person_id FROM person_roles WHERE current = 1 AND source = 'felag')");
  if (hopur === 'fyrr') where.push('p.id IN (SELECT person_id FROM person_roles WHERE current = 0) AND p.id NOT IN (SELECT person_id FROM person_roles WHERE current = 1)');
  if (hopur === 'keppendur') where.push('(p.name_key IS NOT NULL OR p.id IN (SELECT person_id FROM meet_athletes WHERE person_id IS NOT NULL))');
  if (hopur === 'thing') where.push('p.id IN (SELECT person_id FROM assembly_delegates WHERE person_id IS NOT NULL)');
  if (hopur === 'netfang') where.push("p.email <> ''");
  if (nefnd) { where.push(`p.id IN (SELECT person_id FROM person_roles WHERE ${cur} AND committee_id = ?)`); args.push(nefnd); }
  if (felag) {
    // Virk hlutverk: allir í félaginu. Fyrri hlutverk: aðeins þeir sem voru í stjórn félagsins.
    where.push(stada === 'fyrri' ? 'p.id IN (SELECT person_id FROM person_roles WHERE current = 0 AND club_id = ?)' : `(p.club_id = ? OR p.id IN (SELECT person_id FROM person_roles WHERE ${cur} AND club_id = ?))`);
    args.push(...(stada === 'fyrri' ? [felag] : [felag, felag]));
  }
  if (stada === 'fyrri' && !nefnd && !felag && hopur !== 'fyrr') where.push('p.id IN (SELECT person_id FROM person_roles WHERE current = 0)');
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const rows = await all<PersonListRow>(db,
    `SELECT p.*, cl.name AS club,
       (SELECT count(*) FROM meet_athletes a WHERE a.person_id = p.id) AS meets, (SELECT count(*) FROM assembly_delegates d WHERE d.person_id = p.id) AS things
     FROM persons p LEFT JOIN clubs cl ON cl.id = p.club_id ${w} ORDER BY p.name COLLATE NOCASE LIMIT ?`, ...args, limit);
  const total = (await one<{ n: number }>(db, `SELECT count(*) AS n FROM persons p ${w}`, ...args))?.n ?? 0;
  const byPerson = new Map<number, PersonRole[]>();
  for (const r of await all<PersonRole>(db, `SELECT ${ROLE_COLS} FROM person_roles ORDER BY source DESC, id`)) (byPerson.get(r.person_id) ?? byPerson.set(r.person_id, []).get(r.person_id)!).push(r);
  for (const p of rows) {
    ({ cur: p.cur, prev: p.prev } = splitRoles(byPerson.get(p.id) ?? []));
  }
  return { rows, total, q, hopur, nefnd, felag, stada };
}

// Einstaklingaskrá: allir einstaklingar HSK á einum stað: keppendur (kennitala), þingfulltrúar og fólk í stjórnum og nefndum
app.get('/einstaklingar', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
    if (!(await one(db, 'SELECT 1 FROM person_roles LIMIT 1'))) await syncPeople(db, c.get('user')!.name || c.get('user')!.email);
    const view = await personListQuery(c);
    const { rows, total, q, hopur, nefnd, felag, stada } = view;
    const samskipti = await samskiptiAccess(c.env, c.get('user') ?? null, !!c.get('realUser'));
    const committees = await all<{ id: number; name: string }>(db, 'SELECT id, name FROM committees ORDER BY sort, name');
    const clubs = await all<{ id: number; name: string }>(db, 'SELECT id, name FROM clubs ORDER BY name');
    const totals = await one<{ n: number; kt: number; roles: number; email: number }>(db,
      "SELECT count(*) AS n, sum(kt_hash IS NOT NULL) AS kt, (SELECT count(DISTINCT person_id) FROM person_roles WHERE current = 1) AS roles, sum(email <> '') AS email FROM persons");
    const msg = c.req.query('m');
    const qs = new URLSearchParams(Object.entries({ q, hopur, stada, nefnd: nefnd ? String(nefnd) : '', felag: felag ? String(felag) : '' }).filter(([, v]) => v));
    // Í listanum: hlutverkið og stjórnin eða nefndin, en félagið aðeins ef það er annað en í dálkinum Félag
    const roleLine = (p: PersonListRow, r: PersonRole) => <span class="role-line">{r.role || 'Í stjórn'}{r.org !== p.club && <span class="muted"> · {r.org}</span>}</span>;
    return page(c, 'Einstaklingaskrá', 'einstaklingar', (
      <>
        <div class="title-row"><h1>Einstaklingaskrá</h1><a class="btn ghost" href="/stjorn/einstaklingar/innlestur"><Icon name="upload" />Lesa inn úr Excel</a></div>
        <PeopleTabs on="" />
        {msg && <div class="flash ok" role="status">{msg}</div>}
        <p class="lead">Allir einstaklingar HSK á einum stað: keppendur, þingfulltrúar og fólk í stjórn HSK, nefndum, ráðum og stjórnum aðildarfélaga, með netfangi, síma og heimilisfangi.
          Stjórnir og nefndir uppfærast hér þegar þær eru vistaðar{samskipti ? <> og fólkið verður um leið tengiliðir í <a href="/stjorn/samskipti/tengilidir">Samskiptum</a></> : null}. Kennitalan er dulkóðuð og aðeins stjórnendur HSK sjá hana.</p>
        <form method="get" action="/stjorn/einstaklingar" class="toolbar filter-bar">
          <div class="fb-field"><label for="p-q">Leit</label><input id="p-q" type="search" name="q" value={q} placeholder="Nafn, netfang eða sími" /></div>
          <div class="fb-field"><label for="p-h">Hópur</label><select id="p-h" name="hopur" data-autosubmit>
            {Object.entries(PERSON_GROUPS).map(([k, l]) => <option value={k} selected={hopur === k}>{l}</option>)}</select></div>
          <div class="fb-field"><label for="p-s">Staða</label><select id="p-s" name="stada" data-autosubmit>
            {Object.entries(PERSON_STATUS).map(([k, l]) => <option value={k} selected={stada === k}>{l}</option>)}</select></div>
          <div class="fb-field"><label for="p-n">Stjórn, nefnd eða ráð</label><select id="p-n" name="nefnd" data-autosubmit><option value="">Allar nefndir</option>
            {committees.map((cm) => <option value={String(cm.id)} selected={nefnd === cm.id}>{cm.name}</option>)}</select></div>
          <div class="fb-field"><label for="p-f">Félag</label><select id="p-f" name="felag" data-autosubmit><option value="">Öll félög</option>
            {clubs.map((cl) => <option value={String(cl.id)} selected={felag === cl.id}>{cl.name}</option>)}</select></div>
          <button class="btn small">Leita</button>
          <a class="btn small ghost" href={`/stjorn/einstaklingar.csv?${qs}`}><Icon name="download" />Sækja lista (CSV)</a>
        </form>
        <p class="muted">{fmtNum(total)} {total === 1 ? 'einstaklingur' : 'einstaklingar'}{total > rows.length && ` · fyrstu ${rows.length} sýndir`} · Alls í skránni {fmtNum(totals?.n ?? 0)}, þar af {fmtNum(totals?.roles ?? 0)} í stjórnum og nefndum, {fmtNum(totals?.email ?? 0)} með netfang og {fmtNum(totals?.kt ?? 0)} með kennitölu</p>
        <table class="tbl person-tbl">
          <thead><tr><th>Nafn</th><th>{stada === 'fyrri' ? 'Fyrri hlutverk' : 'Núverandi hlutverk'}</th><th>Félag</th><th>Netfang</th><th>Sími</th></tr></thead>
          <tbody>{rows.length ? rows.map((p) => (
            <tr><td><a href={`/stjorn/einstaklingar/${p.id}`}>{p.name}</a>{(p.birth_date || p.kt_hash) && <small class="muted block">{[p.birth_date ? `f. ${dmyKt(p.birth_date)}` : '', p.kt_hash ? 'kennitala skráð' : ''].filter(Boolean).join(' · ')}</small>}</td>
              <td>{stada !== 'fyrri' && p.cur.map((r) => roleLine(p, r))}
                {(stada !== '' || !p.cur.length) && p.prev.slice(0, stada === '' ? 1 : 6).map((r) => <span class="role-line role-past"><span class="pill">Óvirkt</span> {r.role}<span class="muted"> · {r.org}{r.ended_at ? `, til ${dmy(r.ended_at)}` : r.year ? `, ${r.from && r.from !== r.year ? `${r.from}–` : ''}${r.year}` : ''}</span></span>)}
                {!p.cur.length && !p.prev.length && <span class="muted">{[p.meets ? 'Keppandi' : '', p.things ? 'Þingfulltrúi' : ''].filter(Boolean).join(', ')}</span>}
                {stada === '' && p.cur.length > 0 && p.prev.length > 0 && <small class="muted block">{p.prev.length} {p.prev.length === 1 ? 'fyrra hlutverk' : 'fyrri hlutverk'}</small>}</td>
              <td>{p.club ?? ''}</td>
              <td class="person-email">{p.email && <a href={`mailto:${p.email}`}>{p.email}</a>}</td><td class="nowrap">{p.phone}</td></tr>
          )) : <tr><td colspan={5} class="muted">Engir einstaklingar fundust.</td></tr>}</tbody>
        </table>
        <section class="panel">
          <h2>Skrá einstakling</h2>
          <p class="help">Fyrir fólk sem er hvorki í stjórn né nefnd, t.d. tengilið eða sjálfboðaliða. Fólk í stjórnum og nefndum er skráð í <a href="/stjorn/nefndir">Nefndir og ráð</a> og <a href="/stjorn/felog">Aðildarfélög</a>.</p>
          <form method="post" action="/stjorn/einstaklingar/nytt" class="form-grid">
            <div class="field"><label for="n-name">Nafn</label><input id="n-name" name="name" required /></div>
            <div class="field"><label for="n-email">Netfang</label><input id="n-email" name="email" type="email" /></div>
            <div class="field"><label for="n-phone">Sími</label><input id="n-phone" name="phone" inputmode="tel" /></div>
            <div class="form-actions wide"><button class="btn">Skrá einstakling</button></div>
          </form>
        </section>
        <section class="panel">
          <h2>Uppfæra úr stjórnum og nefndum</h2>
          <p class="help">Gerist sjálfkrafa þegar nefnd eða félag er vistað. Eldri nefndaskipan úr Excel-skjölum héraðsþinga (2024 og 2025) er skráð sem fyrri hlutverk og fyllir aðeins í það sem vantar.</p>
          <form method="post" action="/stjorn/einstaklingar/uppfaera"><button class="btn ghost">Uppfæra núna</button></form>
        </section>
      </>
    ));
  });

app.get('/einstaklingar.csv', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const { rows } = await personListQuery(c, 10000);
  const cell = (v: unknown) => { let x = String(v ?? ''); if (/^[=+\-@]/.test(x)) x = "'" + x; return /[";\n\r]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
  const lines = [['Nafn', 'Netfang', 'Sími', 'Heimilisfang', 'Félag', 'Núverandi hlutverk', 'Fyrri hlutverk'],
    ...rows.map((p) => [p.name, p.email, p.phone, p.address, p.club ?? '', p.cur.map(roleText).join(' | '), p.prev.map(roleText).join(' | ')])].map((r) => r.map(cell).join(';'));
  return c.body('\ufeff' + lines.join('\r\n'), 200, {
    'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="einstaklingar-hsk.csv"', 'cache-control': 'no-store',
  });
});

app.post('/einstaklingar/uppfaera', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const u = c.get('user')!;
  const r = await syncPeople(c.env.DB, u.name || u.email);
  const m = `Uppfært: ${r.people} einstaklingar í stjórnum og nefndum (${r.created} nýir), ${r.started} ný hlutverk, ${r.ended} urðu óvirk og ${r.contacts} tengiliðir í Samskiptum.`;
  return c.redirect('/stjorn/einstaklingar?m=' + encodeURIComponent(m));
});

app.post('/einstaklingar/nytt', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const f = await c.req.formData();
  const name = String(f.get('name') ?? '').trim().slice(0, 120);
  if (!name) return c.redirect('/stjorn/einstaklingar');
  const u = c.get('user')!;
  const r = await run(c.env.DB, 'INSERT INTO persons (name, email, phone, contact_manual, created_by) VALUES (?, ?, ?, 1, ?)',
    name, String(f.get('email') ?? '').trim().toLowerCase(), String(f.get('phone') ?? '').trim(), u.name || u.email);
  return c.redirect(`/stjorn/einstaklingar/${r.meta.last_row_id}?m=vistad`);
});

async function personPage(c: Context<AppEnv>, id: number, msg = '') {
  const db = c.env.DB;
  const p = await one<Person & { email: string; phone: string; address: string; note: string; contact_manual: number }>(db, 'SELECT * FROM persons WHERE id = ?', id);
  if (!p) return page(c, 'Einstaklingur fannst ekki', 'einstaklingar', <><h1>Einstaklingur fannst ekki</h1><p><a href="/stjorn/einstaklingar">Til baka í Einstaklingaskrá</a></p></>, { status: 404 });
  const roles = await all<PersonRole>(db, `SELECT ${ROLE_COLS} FROM person_roles WHERE person_id = ? ORDER BY current DESC, source DESC, id`, id);
  const contacts = await all<{ id: number; email: string; kind: string; club: string | null; unsubscribed_at: string | null; suppressed: string | null }>(db,
    'SELECT t.id, t.email, t.kind, cl.name AS club, t.unsubscribed_at, s.reason AS suppressed FROM contacts t LEFT JOIN clubs cl ON cl.id = t.club_id LEFT JOIN suppressions s ON s.email = t.email WHERE t.person_id = ? ORDER BY cl.name', id);
  const clubs = await all<{ id: number; name: string }>(db, 'SELECT id, name FROM clubs ORDER BY name');
  const d = await personPanelData(c, p);
  const orgLink = (r: (typeof roles)[number]) => r.committee_id ? <a href={`/stjorn/nefndir/${r.committee_id}`}>{r.org}</a> : r.club_id ? <a href={`/stjorn/felog/${r.club_id}`}>{r.org}</a> : r.org;
  const { cur: current, prev: past } = splitRoles(roles);
  const fromBoards = current.length > 0;
  const honors = await all<{ id: number; title: string; year: number | null; note: string }>(db, 'SELECT id, title, year, note FROM person_honors WHERE person_id = ? ORDER BY year DESC, id DESC', id);
  const aliases = await all<{ name: string }>(db, 'SELECT name FROM person_aliases WHERE person_id = ? ORDER BY name', id);
  const things = await all<{ id: number; title: string; date: string | null; alternate: number }>(db,
    'SELECT a.id, a.title, a.date, d.alternate FROM assembly_delegates d JOIN assemblies a ON a.id = d.assembly_id WHERE d.person_id = ?', id);
  // Ferill: hlutverk, mót, héraðsþing og viðurkenningar í einni tímalínu, nýjast efst
  type Ev = { at: string; text: Child };
  const evs: Ev[] = [];
  for (const r of roles.filter((x) => x.source !== 'skjal')) {
    if (r.started_at) evs.push({ at: r.started_at.slice(0, 10), text: <>Tók við sem <strong>{r.role}</strong>, {orgLink(r)}</> });
    if (r.ended_at) evs.push({ at: r.ended_at.slice(0, 10), text: <>Hætti sem {r.role}, {orgLink(r)}</> });
  }
  for (const r of current) if (!r.started_at && r.since) evs.push({ at: String(r.since), text: <><strong>{r.role}</strong>, {orgLink(r)} <span class="muted">(nefndaskipan)</span></> });
  for (const r of past) if (r.source === 'skjal' && r.year) evs.push({ at: String(r.from ?? r.year), text: <>{r.role}, {orgLink(r)} <span class="muted">({rolePeriod(r)})</span></> });
  for (const m of d.meets) if (m.start_date) evs.push({ at: m.start_date.slice(0, 10), text: <>Keppti á <a href={`/stjorn/mot/${m.id}/keppendur`}>{m.name}</a></> });
  for (const t of things) if (t.date) evs.push({ at: t.date.slice(0, 10), text: <>{t.alternate ? 'Varafulltrúi' : 'Fulltrúi'} á <a href={`/stjorn/heradsthing/${t.id}/fulltruar`}>{t.title}</a></> });
  for (const h of honors) if (h.year) evs.push({ at: String(h.year), text: <>Hlaut <strong>{h.title}</strong></> });
  // HSK met keppandans: tengd eftir nafnalykli (sama og á keppandasíðu)
  // Nöfn einstaklingsins í sögu og metum: eigið nafn (ef enginn annar ber það) og staðfestir rithættir (Saga og met)
  const myNames = await namesOf(db, p);
  const myKey = p.name_key ?? nameKey(p.name);
  const myKeys = new Set([...(p.name_key ? [p.name_key] : []), ...[...myNames].map(nameKey)]);
  const records = (await catalogueRows(c.env)).filter((r) => r.athlete && athleteParts(r.athlete).some((x) => typeof x !== 'string' && myKeys.has(x.key)));
  const saga = (await sagaItems(db)).filter((it) => myNames.has(lowName(it.name)));
  for (const it of saga) if (it.year) evs.push({ at: String(it.year), text: <>{/merki|félagi|kross|orða|formaður|Öðlingur/i.test(it.title) ? 'Hlaut' : ''} <a href={it.path}>{it.title}</a>{it.detail && <span class="muted"> ({it.detail})</span>}</> });
  for (const r of records) if (r.dateKey) evs.push({ at: `${Math.floor(r.dateKey / 10000)}-${String(Math.floor(r.dateKey / 100) % 100).padStart(2, '0')}-${String(r.dateKey % 100).padStart(2, '0')}`,
    text: <>HSK met í {r.event}: <strong>{r.result}</strong> <span class="muted">({[...r.categories, ...r.groups].join(', ')})</span></> });
  evs.sort((a, b) => b.at.localeCompare(a.at));
  const ktErr = c.req.query('villa');
  const sameKt = Number(c.req.query('sama')) || 0;
  const sameName = sameKt ? (await one<{ name: string }>(db, 'SELECT name FROM persons WHERE id = ?', sameKt))?.name : null;
  const years = [...new Set(evs.map((e) => e.at.slice(0, 4)))];
  return page(c, p.name, 'einstaklingar', (
    <>
      <p class="crumbs"><a href="/stjorn/felog">Aðildarfélög</a> / <a href="/stjorn/einstaklingar">Einstaklingaskrá</a></p>
      <h1>{p.name}</h1>
      {aliases.length > 0 && <p class="muted">Einnig skráð sem: {aliases.map((a) => a.name.replace(/(^|\s)\S/g, (x) => x.toUpperCase())).join(', ')}</p>}
      {msg && <div class="flash ok" role="status">{msg}</div>}
      <div class="person-grid">
        <section class="panel">
          <h2>Tengiliðaupplýsingar</h2>
          <form method="post" class="form-grid">
            <div class="field wide"><label for="e-name">Nafn</label><input id="e-name" name="name" value={p.name} required /></div>
            <div class="field"><label for="e-email">Netfang</label><input id="e-email" name="email" type="email" value={p.email} /></div>
            <div class="field"><label for="e-phone">Sími</label><input id="e-phone" name="phone" value={p.phone} inputmode="tel" /></div>
            <div class="field wide"><label for="e-addr">Heimilisfang</label><input id="e-addr" name="address" value={p.address} /></div>
            <div class="field wide"><label for="e-club">Félag</label><select id="e-club" name="club_id"><option value="">— Ekkert —</option>
              {clubs.map((cl) => <option value={String(cl.id)} selected={p.club_id === cl.id}>{cl.name}</option>)}</select></div>
            <div class="field wide"><label for="e-note">Athugasemd</label><textarea id="e-note" name="note" rows={2}>{p.note}</textarea><small class="help">Sést aðeins í vefumsjón.</small></div>
            {fromBoards && (
              <div class="field wide"><span class="field-label">Uppfærsla úr stjórnum og nefndum</span>
                <label class="check"><input type="checkbox" name="contact_manual" value="1" checked={!!p.contact_manual} /> Halda netfangi, síma og heimilisfangi eins og þau eru skráð hér</label>
                <small class="help">Breyting hér heldur sér. Hakaðu úr til að upplýsingarnar úr stjórn eða nefnd gildi aftur næst þegar hún er vistuð.</small></div>
            )}
            <div class="form-actions wide"><button class="btn">Vista</button></div>
          </form>
          <h3 id="kennitala">Kennitala</h3>
          {ktErr && <div class="flash err" role="alert">{ktErr}{sameKt && sameName ? <> Ef þetta er sami einstaklingurinn má sameina þá.</> : null}</div>}
          {sameKt > 0 && sameName ? (
            <form method="post" action="/stjorn/einstaklingar/sameina" class="inline" data-confirm={`Sameina ${p.name} og ${sameName}? Þetta er ekki hægt að afturkalla.`}>
              <input type="hidden" name="a" value={String(sameKt)} /><input type="hidden" name="b" value={String(id)} /><input type="hidden" name="keep" value={String(sameKt)} />
              <button class="btn small">Sameina við {sameName}</button>
            </form>
          ) : null}
          <p>{p.kt_hash
            ? (d.admin ? (d.shown ? <code>{d.shown}</code> : <><code>{p.birth_date ? maskKt(p.birth_date.slice(8, 10) + p.birth_date.slice(5, 7) + p.birth_date.slice(2, 4) + '0000') : 'Skráð'}</code>{' '}
                <form method="post" action={`/stjorn/einstaklingar/${id}/kennitala#kennitala`} class="inline"><input type="hidden" name="action" value="reveal" /><button class="btn ghost small">Sýna kennitölu</button></form></>)
              : 'Skráð (aðeins stjórnendur HSK sjá kennitölur)')
            : p.no_kt ? `Án íslenskrar kennitölu${p.birth_date ? `, f. ${dmyKt(p.birth_date)}` : ''}` : <span class="pill">Ekki skráð</span>}
            {p.kt_hash && p.birth_date && <small class="muted block">Fæðingardagur {dmyKt(p.birth_date)}</small>}</p>
          {d.admin && (
            <form method="post" action={`/stjorn/einstaklingar/${id}/kennitala#kennitala`} class="form-grid">
              <input type="hidden" name="action" value="kt" />
              <div class="field"><label for="e-kt">{p.kt_hash ? 'Breyta kennitölu' : 'Skrá kennitölu'}</label><input id="e-kt" name="kt" inputmode="numeric" autocomplete="off" placeholder="000000-0000" required /></div>
              <div class="form-actions"><button class="btn ghost">Vista kennitölu</button></div>
            </form>
          )}
          <p class="help">Með kennitölu tengjast skráningar á héraðsmót, önnur mót og héraðsþing sjálfkrafa þessu spjaldi, og fæðingardagur reiknast úr henni. HSK met tengjast eftir nafni keppandans. Kennitalan er dulkóðuð og hver uppfletting er skráð.</p>
        </section>
        <section class="panel">
          <h2>Núverandi hlutverk</h2>
          {current.length ? <ul class="person-roles">{current.map((r) => <li><span class="pill published">Virkt</span> <strong>{r.role}</strong>, {orgLink(r)}{rolePeriod(r) && <small class="muted block">{rolePeriod(r)}</small>}</li>)}</ul> : <p class="muted">Ekki í stjórn, nefnd eða ráði núna.</p>}
          <h3>Fyrri hlutverk</h3>
          {past.length ? <ul class="person-roles">{past.map((r) => <li><span class="pill">Óvirkt</span> {r.role}, {orgLink(r)}{rolePeriod(r) && <small class="muted block">{rolePeriod(r)}</small>}</li>)}</ul> : <p class="muted">Engin fyrri hlutverk skráð.</p>}
          <p class="help">Hlutverkum er breytt í <a href="/stjorn/nefndir">Stjórn, nefndir og ráð</a> og hjá <a href="/stjorn/felog">Aðildarfélögum</a>. Þegar einstaklingur er tekinn úr stjórn eða nefnd verður hlutverkið óvirkt hér og sagan heldur sér. Hlutverk merkt „nefndaskipan“ eru úr Excel-skjölum héraðsþinga.</p>
          <h3>Í Samskiptum</h3>
          {contacts.length ? <ul class="person-roles">{contacts.map((t) => <li>{t.email} · {KINDS[t.kind] ?? t.kind} · {t.club ?? 'HSK'} · {t.unsubscribed_at ? 'Afskráð' : t.suppressed ? 'Óvirkt netfang' : 'Virkt'}</li>)}</ul>
            : <p class="muted">{p.email ? 'Ekki tengiliður í Samskiptum. Fólk í stjórnum og nefndum verður tengiliðir sjálfkrafa.' : 'Ekkert netfang skráð.'}</p>}
          {saga.length > 0 && <>
            <h3>Saga og viðurkenningar HSK</h3>
            <ul class="person-roles">{saga.map((it) => <li><strong>{it.title}</strong>{it.year ? `, ${it.year}` : ''} <small class="muted block"><a href={it.path}>{it.page}</a>{it.detail ? ` · ${it.detail}` : ''}{lowName(it.name) !== lowName(p.name) ? ` · skráð sem ${it.name}` : ''}</small></li>)}</ul>
          </>}
          <h3 id="vidurkenningar">Viðurkenningar</h3>
          {honors.length ? <ul class="person-roles">{honors.map((h) => <li class="honor-row"><span><strong>{h.title}</strong>{h.year ? `, ${h.year}` : ''}{h.note && <small class="muted block">{h.note}</small>}</span>
            <form method="post" action={`/stjorn/einstaklingar/${id}/vidurkenning/${h.id}/eyda`} class="inline" data-confirm={`Eyða viðurkenningunni ${h.title}?`}><button class="btn small ghost danger">Eyða</button></form></li>)}</ul>
            : <p class="muted">Engar viðurkenningar skráðar.</p>}
          <details class="honor-add">
            <summary>Skrá viðurkenningu</summary>
            <form method="post" action={`/stjorn/einstaklingar/${id}/vidurkenning`} class="form-grid">
              <div class="field"><label for="h-title">Viðurkenning</label><input id="h-title" name="title" list="honor-list" required /><datalist id="honor-list">{HONOR_SUGGESTIONS.map((t) => <option value={t} />)}</datalist></div>
              <div class="field"><label for="h-year">Ár</label><input id="h-year" name="year" type="number" min="1900" max="2200" inputmode="numeric" value={String(new Date().getUTCFullYear())} /></div>
              <div class="field wide"><label for="h-note">Athugasemd</label><input id="h-note" name="note" /><small class="help">Valfrjálst, t.d. tilefni eða hvar hún var veitt.</small></div>
              <div class="form-actions wide"><button class="btn">Skrá viðurkenningu</button></div>
            </form>
          </details>
          <h3>Keppni og héraðsþing</h3>
          <ul class="person-roles">
            {records.length > 0 && <li>HSK met: <a href={`/mot/keppendur/${myKey}`}>{records.length} {records.length === 1 ? 'met' : 'met'}</a> <span class="muted">(sjá Feril)</span></li>}
            {p.name_key && <li><a href={`/stjorn/keppendur/${p.name_key}#kennitala`}>Keppandasíða og kennitala</a></li>}
            {d.meets.map((m) => <li>Mót: <a href={`/stjorn/mot/${m.id}/keppendur`}>{m.name}</a></li>)}
            {d.things.map((t) => <li>Héraðsþing: <a href={`/stjorn/heradsthing/${t.id}/fulltruar`}>{t.title}</a>{t.alternate ? ' (varafulltrúi)' : ''}</li>)}
            {!p.name_key && !d.meets.length && !d.things.length && !records.length && <li class="muted">Hvorki keppandi né þingfulltrúi.</li>}
          </ul>
        </section>
      </div>
      <section class="panel person-timeline">
        <h2>Ferill</h2>
        {years.length ? <ol class="timeline">{years.map((y) => (
          <li><span class="tl-year">{y}</span>
            <ul>{evs.filter((e) => e.at.startsWith(y)).map((e) => <li>{e.at.length > 4 && <span class="tl-date">{dmyKt(e.at)}</span>}<span>{e.text}</span></li>)}</ul>
          </li>
        ))}</ol> : <p class="muted">Ekkert skráð enn. Hlutverk, mót, HSK met, héraðsþing og viðurkenningar birtast hér.</p>}
      </section>
    </>
  ));
}

app.get('/einstaklingar/:id{[0-9]+}', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  return personPage(c, Number(c.req.param('id')), c.req.query('m') === 'sameinad' ? 'Einstaklingarnir voru sameinaðir.' : '');
});

app.post('/einstaklingar/:id{[0-9]+}', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const id = Number(c.req.param('id'));
  const db = c.env.DB;
  const p = await one<{ email: string; phone: string; address: string }>(db, 'SELECT email, phone, address FROM persons WHERE id = ?', id);
  if (!p) return c.notFound();
  const f = await c.req.formData();
  const v = (k: string, max = 200) => String(f.get(k) ?? '').trim().slice(0, max);
  const name = v('name', 120);
  if (!name) return personPage(c, id);
  const email = v('email').toLowerCase(), phone = v('phone'), address = v('address');
  const hasRoles = !!(await one(db, 'SELECT 1 FROM person_roles WHERE person_id = ? AND current = 1', id));
  // Breyting hér heldur: stjórnir og nefndir yfirskrifa hana ekki. Hakað úr (án breytinga) = upplýsingar úr stjórn eða nefnd gilda aftur.
  const changed = email !== p.email || phone !== p.phone || address !== p.address;
  const manual = !hasRoles || changed || f.get('contact_manual') === '1' ? 1 : 0;
  await run(db, "UPDATE persons SET name = ?, email = ?, phone = ?, address = ?, club_id = ?, note = ?, contact_manual = ?, updated_at = datetime('now') WHERE id = ?",
    name, email, phone, address, Number(f.get('club_id')) || null, v('note', 2000), manual, id);
  await run(db, "UPDATE contacts SET name = ?, phone = CASE WHEN ? <> '' THEN ? ELSE phone END, updated_at = datetime('now') WHERE person_id = ?", name, phone, phone, id);
  if (email && email !== p.email) await run(db, 'UPDATE OR IGNORE contacts SET email = ? WHERE person_id = ? AND email = ?', email, id, p.email);
  const u = c.get('user')!;
  await personLog(db, id, u.name || u.email, 'breytti tengiliðaupplýsingum');
  return c.redirect(`/stjorn/einstaklingar/${id}?m=vistad`);
});

// Kennitala á spjaldi einstaklings: skrá, breyta eða sýna (aðeins stjórnendur HSK)
app.post('/einstaklingar/:id{[0-9]+}/kennitala', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const user = c.get('user')!;
  if (!canSeeKt(user)) return c.text('Aðeins stjórnendur HSK sjá og skrá kennitölur.', 403);
  const id = Number(c.req.param('id'));
  const person = await one<Person>(c.env.DB, 'SELECT * FROM persons WHERE id = ?', id);
  if (!person) return c.notFound();
  const by = user.name || user.email;
  const f = await c.req.formData();
  if (f.get('action') === 'reveal') {
    const kt = await revealKt(c.env, person, by);
    c.set('ktShown' as never, (kt ? `${kt.slice(0, 6)}-${kt.slice(6)}` : 'Ekki tókst að lesa kennitöluna') as never);
    return personPage(c, id);
  }
  const input = String(f.get('kt') || '');
  const err = await setPersonKt(c.env, person, input, by);
  if (err) {
    // Kennitalan er þegar á öðrum einstaklingi (t.d. skráðum á mót): bjóða sameiningu
    const kt = parseKt(input);
    const other = kt && ktEnabled(c.env.KT_KEY) ? await one<{ id: number }>(c.env.DB, 'SELECT id FROM persons WHERE kt_hash = ? AND id <> ?', await ktHash(c.env.KT_KEY, kt), id) : null;
    return c.redirect(`/stjorn/einstaklingar/${id}?villa=${encodeURIComponent(err)}${other ? `&sama=${other.id}` : ''}#kennitala`);
  }
  return c.redirect(`/stjorn/einstaklingar/${id}?m=vistad#kennitala`);
});

app.get('/einstaklingar.json', async (c) => {
  const u = c.get('user')!;
  const scope = isStaff(u) || u.areas ? null : (u.club_id ?? -1);
  const rows = await searchPersons(c.env.DB, (c.req.query('q') || '').slice(0, 80), scope);
  return c.json(rows.map((r) => ({ id: r.id, key: r.key, kind: r.kind, similar: r.similar, name: r.name, gender: r.gender, has_kt: !!r.has_kt,
    club: r.club ?? '',
    info: (r.kind === 'person'
      // Félagsaðgangur sér fullan fæðingardag aðeins hjá eigin félagi; hjá einstaklingum án félags aðeins fæðingarár
      ? [r.birth_date ? (scope != null && !r.club ? `f. ${r.birth_date.slice(0, 4)}` : `f. ${dmyKt(r.birth_date)}`) : '', r.club ?? '', r.has_kt ? 'kennitala skráð' : 'kennitölu vantar']
      : ['í úrslitum', r.club ?? '', r.born ? `f. ${r.born}` : '', r.last ? `síðast ${r.last.slice(0, 4)}` : '']).filter(Boolean).join(' · ') })));
});

// Stofna notanda: leit í einstaklingaskrá og tengiliðum Samskipta (ekki keppendum úr úrslitum).
// Skilar netfangi, síma, félagi og núverandi hlutverki svo formið fyllist út. Aðeins starfsfólk.
app.get('/notendur/leit.json', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const words = nameKey((c.req.query('q') || '').slice(0, 80)).split('-').filter(Boolean).slice(0, 4);
  if (!words.length) return c.json([]);
  const match = (col: string) => words.map(() => `${foldSql(col)} LIKE ?`).join(' AND ');
  const args = words.map((w) => `%${w}%`);
  type Hit = { id: number; name: string; email: string; phone: string; club_id: number | null; club: string | null; title: string | null; birth_date?: string | null };
  const persons = await all<Hit>(c.env.DB,
    `SELECT p.id, p.name, p.email, p.phone, p.club_id, cl.name AS club, p.birth_date,
       (SELECT pr.role FROM person_roles pr WHERE pr.person_id = p.id AND pr.current = 1 AND pr.role <> '' ORDER BY pr.committee_id IS NULL, pr.id LIMIT 1) AS title
     FROM persons p LEFT JOIN clubs cl ON cl.id = p.club_id WHERE ${match('p.name')} ORDER BY p.name LIMIT 10`, ...args);
  const pRoles = await currentRoles(c.env.DB, persons.map((p) => p.id));
  const contacts = await all<Hit & { kind: string }>(c.env.DB,
    `SELECT t.id, t.name, t.email, t.phone, t.club_id, cl.name AS club, t.kind, NULL AS title
     FROM contacts t LEFT JOIN clubs cl ON cl.id = t.club_id
     WHERE ${match('t.name')} AND (t.person_id IS NULL OR t.person_id NOT IN (${persons.map((p) => p.id).join(',') || 0})) ORDER BY t.name LIMIT 10`, ...args);
  const titleOf: Record<string, string> = { formadur: 'Formaður', stjorn: 'Stjórnarmaður', thjalfari: 'Þjálfari' };
  return c.json([
    ...persons.map((p) => ({ id: p.id, kind: 'person', similar: false, name: p.name,
      info: [p.birth_date ? `f. ${dmyKt(p.birth_date)}` : '', p.club ?? '', p.email].filter(Boolean).join(' · '),
      contact: { email: p.email, phone: p.phone, club_id: p.club_id, title: p.title, roles: (pRoles.get(p.id) ?? []).map(userRoleText) } })),
    ...contacts.map((t) => ({ id: t.id, kind: 'tengilidur', similar: false, name: t.name,
      info: [t.club ?? 'HSK', t.email].filter(Boolean).join(' · '),
      contact: { email: t.email, phone: t.phone, club_id: t.club_id, title: titleOf[t.kind] ?? null } })),
  ]);
});

app.get('/keppendur.json', async (c) => {
  const q = (c.req.query('q') || '').trim().slice(0, 80);
  const key = nameKey(q);
  if (key.length < 2) return c.json([]);
  const words = key.split('-').filter(Boolean);
  const rows = await all<{ name: string; key: string; clubs: string | null; sports: string | null; last: string }>(c.env.DB,
    `SELECT max(e.name) AS name, e.name_key AS key, coalesce((SELECT oc.name FROM athlete_overrides o JOIN clubs oc ON oc.id = o.club_id WHERE o.name_key = e.name_key), group_concat(DISTINCT cl.name)) AS clubs, group_concat(DISTINCT r.sport) AS sports, max(r.date) AS last
     FROM result_entries e JOIN results r ON r.id = e.result_id AND r.status = 'published' LEFT JOIN clubs cl ON cl.id = e.club_id
     WHERE e.kind = 'person' AND e.name_key LIKE ? ${c.req.query('allir') ? '' : `AND e.name_key NOT IN ${HIDDEN_KEYS}`} GROUP BY e.name_key ORDER BY (e.name_key LIKE ?) DESC, count(*) DESC LIMIT 12`,
    `%${words.join('%')}%`, `${key}%`);
  const seen = new Set(rows.map((r) => r.key));
  const out = rows.map((r) => ({ name: r.name, key: r.key, info: [r.clubs?.split(',')[0], r.sports?.split(',').slice(0, 2).join(', '), r.last?.slice(0, 4)].filter(Boolean).join(' · ') }));
  for (const rec of await catalogueRows(c.env)) {
    if (out.length >= 15 || !rec.athlete) continue;
    for (const p of athleteParts(rec.athlete)) {
      if (typeof p === 'string' || seen.has(p.key) || !words.every((w) => p.key.includes(w))) continue;
      seen.add(p.key);
      out.push({ name: p.name, key: p.key, info: `HSK met · ${rec.event}` });
    }
  }
  return c.json(out);
});

app.get('/umsoknir', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const tab = c.req.query('flipi') ?? '';
  const where = tab === 'allar' ? '1 = 1' : 'decision = ?';
  const params = tab === 'allar' ? [] : [tab];
  // 50 umsóknir á síðu; flipar og síður skipta aðeins um listann (data-swap í admin.js), síðan helst á sama stað
  const PER = 50;
  const total = (await one<{ n: number }>(db, `SELECT count(*) AS n FROM applications WHERE ${where}`, ...params))?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / PER));
  const pageNo = Math.min(pages, Math.max(1, Number(c.req.query('s')) || 1));
  const rows = await all<AppRow>(db, `SELECT * FROM applications WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`, ...params, PER, (pageNo - 1) * PER);
  const listUrl = (s: number) => `/stjorn/umsoknir?${new URLSearchParams({ ...(tab ? { flipi: tab } : {}), ...(s > 1 ? { s: String(s) } : {}) })}`.replace(/\?$/, '');
  const counts = Object.fromEntries((await all<{ decision: string; n: number }>(db, 'SELECT decision, count(*) AS n FROM applications GROUP BY decision')).map((r) => [r.decision, r.n]));
  const msg = c.req.query('m');
  const rounds = await all<RoundStats>(db, `${ROUND_STATS_SQL} GROUP BY g.id ORDER BY g.year DESC, COALESCE(g.award_date, g.deadline, g.created_at) DESC`);
  const roundTitle = new Map(rounds.map((r) => [r.id, r.title]));
  return page(c, 'Umsóknir', 'umsoknir', (
    <>
      <h1>Umsóknir í Verkefnasjóð</h1>
      {msg && <div class="flash ok" role="status">{msg}</div>}
      <RoundsPanel rounds={rounds} />
      <div id="umsoknir-listi" data-swap>
      <nav class="subtabs">{DECISION_TABS.map(([k, l]) => (
        <a href={`/stjorn/umsoknir${k ? '?flipi=' + k : ''}`} class={tab === k ? 'on' : ''} aria-current={tab === k ? 'page' : undefined}>{l}{k !== 'allar' && ` (${counts[k] ?? 0})`}</a>
      ))}</nav>
      {rows.length === 0 ? <p class="muted">Engar umsóknir hér.</p> : (
        <table class="tbl">
          <thead><tr><th>Umsókn</th><th>Úthlutun</th><th>Sótt um</th><th>Veitt</th><th>Barst</th><th>Staða</th></tr></thead>
          <tbody>{rows.map((r) => {
            const d = JSON.parse(r.data) as Record<string, string>;
            return (
              <tr>
                <td><a href={`/stjorn/umsoknir/${r.id}`}><strong>{d.felag}</strong></a><div class="muted small">{d.verkefni}</div></td>
                <td>{r.round_id ? <a href={`/stjorn/umsoknir/uthlutun/${r.round_id}`}>{roundTitle.get(r.round_id)}</a> : '—'}{r.source === 'an_umsoknar' && <div class="muted small">Án umsóknar</div>}</td>
                <td>{r.source === 'an_umsoknar' ? '—' : `${fmtNum(Number(d.upphaed || 0))} kr.`}</td>
                <td>{r.decision === 'samthykkt' ? `${fmtNum(r.award_amount)} kr.` : '—'}{r.decision === 'samthykkt' && !r.award_published && <div class="muted small">Ekki birt</div>}</td>
                <td>{dateLong(r.created_at)}</td>
                <td><DecisionPill d={r.decision} /></td>
              </tr>
            );
          })}</tbody>
        </table>
      )}
      {pages > 1 && (
        <nav class="pager-admin" aria-label="Síður">
          {pageNo > 1 ? <a class="btn small ghost" href={listUrl(pageNo - 1)}>Fyrri síða</a> : <span></span>}
          <span class="muted">Síða {pageNo} af {pages} · {fmtNum(total)} umsóknir</span>
          {pageNo < pages ? <a class="btn small ghost" href={listUrl(pageNo + 1)}>Næsta síða</a> : <span></span>}
        </nav>
      )}
      </div>
    </>
  ));
});

// ---------- Tölfræði Verkefnasjóðs ----------
// Gögnin fara sem JSON á síðuna; síun, gröf og tafla eru reiknuð í vafranum (umsoknir-tolfraedi.js)
app.get('/umsoknir/tolfraedi', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const clubs = await all<{ id: number; name: string }>(db, 'SELECT id, name FROM clubs ORDER BY name');
  const apps = await all<{ id: number; data: string; decision: string; award_recipient: string; award_project: string; award_amount: number; award_year: number | null; award_round: string; created_at: string; source: string; kind: string | null; ryear: number | null }>(db,
    `SELECT a.id, a.data, a.decision, a.award_recipient, a.award_project, a.award_amount, a.award_year, a.award_round, a.created_at, a.source, g.kind, g.year AS ryear
       FROM applications a LEFT JOIN grant_rounds g ON g.id = a.round_id ORDER BY a.created_at`);
  const classify = grantClassifier(clubs);
  let tests = 0;
  const rows = mergeUnmatched(apps.flatMap((a) => {
    let d: Record<string, string> = {};
    try { d = JSON.parse(a.data) ?? {}; } catch { /* ógilt JSON */ }
    const name = (a.award_recipient || d.felag || '').trim();
    const k = classify(name);
    if (k.test) { tests++; return []; }
    const asked = a.source === 'an_umsoknar' ? 0 : amountOf(d.upphaed);
    return [{
      id: a.id,
      y: a.award_year || a.ryear || Number(String(a.created_at).slice(0, 4)) || null,
      r: (a.kind && ROUND_KINDS[a.kind]?.awardRound) || a.award_round || '',
      d: a.decision || '',
      g: k.group, c: k.club ? 1 : 0, n: name, s: k.sport,
      p: (a.decision === 'samthykkt' && a.award_project) || d.verkefni || '',
      q: asked > 50_000_000 ? -1 : asked,
      a: a.decision === 'samthykkt' ? a.award_amount || 0 : 0,
    }];
  }));
  const json = JSON.stringify({ rows, tests }).replace(/</g, '\\u003c');
  const years = [...new Set(rows.map((r) => r.y).filter(Boolean))].sort() as number[];
  const yearOpts = (sel: number | undefined) => years.map((y) => <option value={String(y)} selected={y === sel}>{y}</option>);
  return page(c, 'Tölfræði Verkefnasjóðs', 'umsoknir', (
    <>
      <p><a class="back" href="/stjorn/umsoknir"><Icon name="chevronLeft" />Umsóknir í Verkefnasjóð</a></p>
      <h1>Tölfræði Verkefnasjóðs</h1>
      <p class="muted">Allar umsóknir sem skráðar eru í kerfið, {years[0]}–{years[years.length - 1]}. Umsóknir eru flokkaðar á aðildarfélag og íþróttagrein út frá heiti umsækjanda, t.d. telst „Fimleikadeild Umf. Selfoss“ til Ungmennafélags Selfoss. Smelltu á súlu eða línu til að sía eftir henni.</p>
      <div id="tf" class="tf">
        <form class="toolbar filter-bar tf-filters" id="tf-filters" onsubmit="return false">
          <div class="fb-field"><label for="tf-fra">Ár frá</label><select id="tf-fra" name="fra">{yearOpts(years[0])}</select></div>
          <div class="fb-field"><label for="tf-til">Ár til</label><select id="tf-til" name="til">{yearOpts(years[years.length - 1])}</select></div>
          <div class="fb-field"><label for="tf-uthlutun">Úthlutun</label><select id="tf-uthlutun" name="uthlutun">
            <option value="">Allar</option><option value="fyrri">Fyrri úthlutun</option><option value="seinni">Seinni úthlutun</option><option value="arleg">Árleg úthlutun</option><option value="serstok">Sérstakar úthlutanir</option></select></div>
          <div class="fb-field"><label for="tf-grein">Íþróttagrein</label><select id="tf-grein" name="grein"><option value="">Allar</option></select></div>
          <div class="fb-field"><label for="tf-felag">Félag</label><select id="tf-felag" name="felag"><option value="">Öll</option></select></div>
          <div class="fb-field"><label for="tf-leit">Leita</label><input id="tf-leit" name="leit" type="search" placeholder="Félag eða verkefni" /></div>
          <button type="button" class="btn small ghost" id="tf-hreinsa">Hreinsa síur</button>
        </form>
        <p class="tf-summary muted" id="tf-summary" aria-live="polite"></p>
        <div class="kpi-row" id="tf-kpi"></div>
        <div class="tf-grid">
          <section class="panel tf-chart tf-wide">
            <div class="panel-head"><h2>Úthlutað á ári</h2>
              <div class="tf-seg" role="group" aria-label="Sýna">
                <button type="button" class="btn small ghost on" data-metric="a" aria-pressed="true">Úthlutað</button>
                <button type="button" class="btn small ghost" data-metric="q" aria-pressed="false">Sótt um</button>
                <button type="button" class="btn small ghost" data-metric="n" aria-pressed="false">Fjöldi umsókna</button>
              </div></div>
            <div id="tf-years"></div>
          </section>
          <section class="panel tf-chart tf-wide">
            <div class="panel-head"><h2>Afgreiðsla umsókna á ári</h2></div>
            <div id="tf-status"></div>
          </section>
          <section class="panel tf-chart">
            <div class="panel-head"><h2>Úthlutað eftir íþróttagrein</h2></div>
            <div id="tf-sports"></div>
          </section>
          <section class="panel tf-chart">
            <div class="panel-head"><h2>Hæstu styrkþegar</h2></div>
            <div id="tf-top"></div>
          </section>
          <section class="panel tf-chart tf-wide">
            <div class="panel-head"><h2>Stærð styrkja</h2></div>
            <div id="tf-sizes"></div>
          </section>
        </div>
        <section class="panel">
          <div class="panel-head"><h2 id="tf-table-h">Félög</h2>
            <div class="panel-actions">
              <div class="tf-seg" role="group" aria-label="Flokka eftir">
                <button type="button" class="btn small ghost on" data-group="g" aria-pressed="true">Aðildarfélög</button>
                <button type="button" class="btn small ghost" data-group="n" aria-pressed="false">Umsækjendur</button>
                <button type="button" class="btn small ghost" data-group="s" aria-pressed="false">Íþróttagreinar</button>
              </div>
              <button type="button" class="btn small ghost" id="tf-csv"><Icon name="download" />Sækja yfirlit (CSV)</button>
            </div></div>
          <p class="muted small">Smelltu á línu til að sjá umsóknirnar á bak við hana.</p>
          <div class="tbl-scroll" id="tf-table"></div>
        </section>
        <div class="tf-tip" id="tf-tip" role="tooltip" hidden></div>
        <template id="tf-chev"><Icon name="chevronRight" /></template>
      </div>
      <script type="application/json" id="tf-data">{raw(json)}</script>
      <script src={asset('/js/umsoknir-tolfraedi.js')} defer></script>
    </>
  ));
});

// ---------- Úthlutanir Verkefnasjóðs (sbr. 9. gr. reglugerðar) ----------

type RoundStats = GrantRound & { apps: number; requested: number; granted: number; approved: number; pending: number };
const ROUND_STATS_SQL = `SELECT g.*, count(a.id) AS apps,
    COALESCE(sum(CAST(json_extract(a.data, '$.upphaed') AS INTEGER)), 0) AS requested,
    COALESCE(sum(CASE WHEN a.decision = 'samthykkt' THEN a.award_amount END), 0) AS granted,
    COALESCE(sum(a.decision = 'samthykkt'), 0) AS approved, COALESCE(sum(a.decision = ''), 0) AS pending
  FROM grant_rounds g LEFT JOIN applications a ON a.round_id = g.id`;
const kr = (n: number) => `${fmtNum(n)} kr.`;
const isoDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? String(v) : null;
const amountOf = (v: unknown) => Number(String(v ?? '').replace(/\D/g, '')) || 0;
const RoundStatus = ({ s, deadline }: { s: string; deadline?: string | null }) => s === 'opin' && deadline && deadline <= todayIso()
  ? <span class="pill pending">Umsóknarfrestur liðinn</span>
  : <span class={`pill ${s === 'opin' ? 'published' : s === 'uthlutad' ? '' : 'pending'}`}>{ROUND_STATUS[s] ?? s}</span>;

/** Yfirlit yfir úthlutanir efst á síðunni Umsóknir */
const RoundsPanel = ({ rounds }: { rounds: RoundStats[] }) => (
  <section class="panel">
    <div class="panel-head"><h2>Úthlutanir</h2>
      <div class="panel-actions"><a class="btn ghost" href="/stjorn/umsoknir/tolfraedi"><Icon name="chart" />Tölfræði</a><a class="btn ghost" href="/stjorn/umsoknir/form">Breyta umsóknarformi</a><a class="btn ghost" href="/um-hsk/verkefnasjodur#umsokn" target="_blank">Skoða á vef</a><a class="btn" href="/stjorn/umsoknir/uthlutun/ny">Skrá úthlutun</a></div></div>
    <p class="muted">Umsóknarformið birtist á vefnum á meðan einhver úthlutun er opin fyrir umsóknir og umsóknarfrestur hennar er ekki liðinn. Annars birtast skilaboðin sem stillt eru í umsóknarforminu.</p>
    {rounds.length === 0 ? <p class="muted">Engin úthlutun hefur verið stofnuð. Stofnaðu úthlutun (t.d. fyrri úthlutun, 1. maí) svo félögin geti sótt um í hana og stjórn sjóðsins fái yfirlit yfir umsóknir og upphæðir.</p> : (
      <table class="tbl">
        <thead><tr><th>Úthlutun</th><th>Umsóknir</th><th class="num">Til úthlutunar</th><th class="num">Samþykkt</th><th class="num">Eftir</th><th>Staða</th></tr></thead>
        <tbody>{rounds.map((r) => {
          const left = r.budget - r.granted;
          return (
            <tr>
              <td><a href={`/stjorn/umsoknir/uthlutun/${r.id}`}><strong>{r.title}</strong></a>
                <div class="muted small">{r.deadline ? `Umsóknir berist fyrir ${dateLong(r.deadline)}` : ROUND_KINDS[r.kind]?.label}{r.award_date && ` · úthlutað ${dateLong(r.award_date)}`}</div></td>
              <td>{r.apps === 0 ? <span class="muted">Engar</span> : <>{r.apps} {r.apps % 10 === 1 && r.apps % 100 !== 11 ? 'umsókn' : 'umsóknir'}{r.pending > 0 && <div class="muted small">{r.pending === r.apps ? (r.apps === 1 ? 'óafgreidd' : 'allar óafgreiddar') : `þar af ${r.pending} óafgreidd${r.pending % 10 === 1 && r.pending % 100 !== 11 ? '' : 'ar'}`}</div>}</>}</td>
              <td class="num">{r.budget ? kr(r.budget) : '—'}</td>
              <td class="num">{kr(r.granted)}</td>
              <td class={`num${left < 0 ? ' over' : ''}`}>{r.budget ? kr(left) : '—'}</td>
              <td><RoundStatus s={r.status} deadline={r.deadline} /></td>
            </tr>
          );
        })}</tbody>
      </table>
    )}
  </section>
);

/** Reitir úthlutunar (stofna og breyta) */
const RoundFields = ({ r }: { r: Partial<GrantRound> & { kind: string; year: number } }) => {
  const k = ROUND_KINDS[r.kind];
  return (
    <div class="form-grid">
      <input type="hidden" name="kind" value={r.kind} />
      <div class="field wide"><label for="title">Heiti úthlutunar</label><input id="title" name="title" value={r.title ?? `${k.label} ${r.year}`} required /></div>
      <div class="field"><label for="year">Ár</label><input id="year" name="year" inputmode="numeric" value={String(r.year)} required /></div>
      <div class="field"><label for="budget">Upphæð til úthlutunar</label><div class="input-unit"><input id="budget" name="budget" inputmode="numeric" data-kr value={r.budget ? String(r.budget) : ''} placeholder="T.d. 2.000.000" /><span aria-hidden="true">kr.</span></div></div>
      {k.applications && <div class="field"><label for="deadline">Umsóknir þurfa að berast fyrir</label><input id="deadline" name="deadline" type="date" value={r.deadline ?? ''} /><small class="muted">Formið á vefnum lokast sjálfkrafa þennan dag.</small></div>}
      <div class="field"><label for="award_date">Úthlutunardagur</label><input id="award_date" name="award_date" type="date" value={r.award_date ?? ''} /></div>
      {r.kind === 'landsmot' && (
        <div class="field"><label for="prev_income">Heildartekjur sjóðsins síðastliðið ár</label><div class="input-unit"><input id="prev_income" name="prev_income" inputmode="numeric" data-kr value={r.prev_income ? String(r.prev_income) : ''} required /><span aria-hidden="true">kr.</span></div>
          <small class="muted">Úthlutunin má ekki vera hærri en 1/3 af þessari upphæð{r.prev_income ? ` (${kr(Math.floor(r.prev_income / 3))})` : ''}.</small></div>
      )}
      <div class="field"><label for="status">Staða</label><select id="status" name="status">
        {Object.entries(ROUND_STATUS).filter(([s]) => k.applications || s !== 'opin').map(([s, l]) => <option value={s} selected={(r.status ?? (k.applications ? 'opin' : 'lokud')) === s}>{l}</option>)}</select></div>
      <div class="field wide"><label for="note">Athugasemd stjórnar (sést ekki opinberlega)</label><textarea id="note" name="note" rows={2}>{r.note ?? ''}</textarea></div>
    </div>
  );
};

function readRound(f: FormData): { error?: string; r: Omit<GrantRound, 'id' | 'created_at'> } {
  const kind = ROUND_KINDS[String(f.get('kind'))] ? String(f.get('kind')) : 'fyrri';
  const year = amountOf(f.get('year')) || new Date().getUTCFullYear();
  const r = {
    kind, year, title: String(f.get('title') || `${ROUND_KINDS[kind].label} ${year}`).trim().slice(0, 200),
    deadline: ROUND_KINDS[kind].applications ? isoDate(f.get('deadline')) : null, award_date: isoDate(f.get('award_date')),
    budget: amountOf(f.get('budget')), prev_income: kind === 'landsmot' ? amountOf(f.get('prev_income')) || null : null,
    status: ROUND_STATUS[String(f.get('status'))] && (ROUND_KINDS[kind].applications || f.get('status') !== 'opin') ? String(f.get('status')) : (ROUND_KINDS[kind].applications ? 'opin' : 'lokud'),
    note: String(f.get('note') ?? '').trim().slice(0, 2000),
  };
  const cap = landsmotCap(r);
  if (cap !== null && r.budget > cap) return { r, error: `Úthlutun til undirbúnings Landsmótsliðs má ekki vera hærri en 1/3 af heildartekjum sjóðsins síðastliðið ár, þ.e. ${kr(cap)}.` };
  if (year < 2000 || year > 2100) return { r, error: 'Árið virðist ekki rétt.' };
  return { r };
}

app.get('/umsoknir/uthlutun/ny', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const kind = c.req.query('tegund') ?? '';
  const year = Number(c.req.query('ar')) || new Date().getUTCFullYear() + (new Date().getUTCMonth() >= 10 ? 1 : 0);
  const k = ROUND_KINDS[kind];
  return page(c, 'Stofna úthlutun', 'umsoknir', (
    <>
      <p><a class="back" href="/stjorn/umsoknir"><Icon name="chevronLeft" />Umsóknir í Verkefnasjóð</a></p>
      <h1>Stofna úthlutun</h1>
      {c.req.query('villa') && <div class="flash err" role="alert">{c.req.query('villa')}</div>}
      {!k ? (
        <>
          <p class="lead">Úthlutun úr sjóðnum fer fram tvisvar á ári, 1. maí og 1. nóvember (9. gr. reglugerðar Verkefnasjóðs HSK). Veldu tegund úthlutunar.</p>
          <div class="round-kinds">{Object.entries(ROUND_KINDS).map(([key, v]) => (
            <a class="round-kind" href={`/stjorn/umsoknir/uthlutun/ny?tegund=${key}&ar=${year}`}><strong>{v.label}</strong><span>{v.help}</span></a>
          ))}</div>
        </>
      ) : (
        <>
        <p class="lead">{k.help}{k.applications && ' Félögin velja úthlutunina í umsóknarforminu á vefnum á meðan hún er opin.'}</p>
        <form method="post" action="/stjorn/umsoknir/uthlutun" class="edit-form">
          <RoundFields r={{ kind, year, deadline: k.deadline ? `${year}-${k.deadline}` : null, award_date: k.award ? `${year}-${k.award}` : null }} />
          <div class="form-actions"><button class="btn">Stofna úthlutun</button><a class="btn ghost cancel" href="/stjorn/umsoknir/uthlutun/ny" data-back>Hætta við</a></div>
        </form>
        </>
      )}
    </>
  ));
});

app.post('/umsoknir/uthlutun', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const { r, error } = readRound(await c.req.formData());
  if (error) return c.redirect(`/stjorn/umsoknir/uthlutun/ny?tegund=${r.kind}&ar=${r.year}&villa=${encodeURIComponent(error)}`);
  const res = await one<{ id: number }>(c.env.DB, `INSERT INTO grant_rounds (year, kind, title, deadline, award_date, budget, prev_income, status, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    r.year, r.kind, r.title, r.deadline, r.award_date, r.budget, r.prev_income, r.status, r.note);
  return c.redirect(`/stjorn/umsoknir/uthlutun/${res!.id}?m=${encodeURIComponent('Úthlutun stofnuð.')}`);
});

app.get('/umsoknir/uthlutun/:id{[0-9]+}', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const r = await one<RoundStats>(db, `${ROUND_STATS_SQL} WHERE g.id = ? GROUP BY g.id`, c.req.param('id'));
  if (!r) return c.notFound();
  const apps = await all<AppRow>(db, "SELECT * FROM applications WHERE round_id = ? ORDER BY source, CASE decision WHEN '' THEN 0 WHEN 'samthykkt' THEN 1 ELSE 2 END, created_at", r.id);
  const k = ROUND_KINDS[r.kind];
  const cap = landsmotCap(r);
  const left = r.budget - r.granted;
  const msg = c.req.query('m'), err = c.req.query('villa');
  const anyPublished = apps.some((a) => a.award_published);
  const unmailed = apps.filter((a) => a.decision && !a.notified_at && a.source !== 'an_umsoknar' && JSON.parse(a.data).netfang).length;
  const undecided = apps.filter((a) => !a.decision).length;
  return page(c, r.title, 'umsoknir', (
    <>
      <p><a class="back" href="/stjorn/umsoknir"><Icon name="chevronLeft" />Umsóknir í Verkefnasjóð</a></p>
      {msg && <div class="flash ok" role="status">{msg}</div>}
      {err && <div class="flash err" role="alert">{err}</div>}
      <h1>{r.title}</h1>
      <p class="lead">{k?.label}{r.deadline && ` · umsóknir berist fyrir ${dateLong(r.deadline)}`}{r.award_date && ` · úthlutað ${dateLong(r.award_date)}`} · <RoundStatus s={r.status} deadline={r.deadline} /></p>
      <div class="kpi-row" data-round-kpi>
        <div class="kpi"><span>Til úthlutunar</span><strong>{r.budget ? kr(r.budget) : '—'}</strong>{cap !== null && <small class="muted">Hámark: {kr(cap)}</small>}</div>
        <div class="kpi"><span>Sótt um</span><strong>{kr(r.requested)}</strong><small class="muted">{r.apps - apps.filter((a) => a.source === 'an_umsoknar').length} umsóknir</small></div>
        <div class="kpi"><span>Samþykkt</span><strong data-granted>{kr(r.granted)}</strong><small class="muted">{r.approved} styrkir</small></div>
        <div class={`kpi${left < 0 ? ' over' : ''}`} data-left-box><span>Eftir til úthlutunar</span><strong data-left>{r.budget ? kr(left) : '—'}</strong></div>
      </div>

      <form method="post" action={`/stjorn/umsoknir/uthlutun/${r.id}/akvardanir`} class="edit-form" data-round-form data-budget={String(r.budget)} data-cap={cap !== null ? String(cap) : undefined}>
        <h2>{k?.applications ? 'Umsóknir og ákvarðanir' : 'Styrkir'}</h2>
        {apps.length === 0 ? <p class="muted">{k?.applications ? 'Engar umsóknir hafa borist í þessa úthlutun.' : 'Engir styrkir hafa verið skráðir. Bættu við styrk hér fyrir neðan.'}</p> : (
          <>
            <p class="muted">Veldu niðurstöðu og upphæð fyrir hverja umsókn. Upphæðin sem stjórn samþykkir getur verið lægri en sótt var um. „Eftir til úthlutunar“ uppfærist um leið.</p>
            <table class="tbl round-table">
              <thead><tr><th>Umsækjandi og verkefni</th><th class="num">Sótt um</th><th>Niðurstaða</th><th class="num">Veitt upphæð (kr.)</th></tr></thead>
              <tbody>{apps.map((a) => {
                const d = JSON.parse(a.data) as Record<string, string>;
                const asked = amountOf(d.upphaed);
                return (
                  <tr data-round-row>
                    <td><input type="hidden" name="app_id" value={String(a.id)} />
                      <a href={`/stjorn/umsoknir/${a.id}`}><strong>{a.source === 'an_umsoknar' ? a.award_recipient : d.felag}</strong></a>
                      <div class="muted small">{a.source === 'an_umsoknar' ? `${a.award_project} · án umsóknar` : `${d.verkefni} · barst ${dateLong(a.created_at)}`}</div></td>
                    <td class="num">{asked ? kr(asked) : '—'}</td>
                    <td><select name="decision" aria-label="Niðurstaða" data-decision>
                      <option value="" selected={a.decision === ''}>Óafgreidd</option>
                      <option value="samthykkt" selected={a.decision === 'samthykkt'}>Samþykkt</option>
                      <option value="hafnad" selected={a.decision === 'hafnad'}>Hafnað</option></select></td>
                    <td class="num"><input name="amount" inputmode="numeric" data-kr aria-label="Veitt upphæð" class="amount" data-amount data-asked={String(asked)}
                      value={a.decision === 'samthykkt' ? String(a.award_amount) : ''} placeholder={asked ? fmtNum(asked) : ''} /></td>
                  </tr>
                );
              })}</tbody>
            </table>
            <fieldset class="publish-box">
              <legend>Birta niðurstöður</legend>
              <p class="muted small">Ákvarðanir eru vistaðar án þess að nokkuð birtist. Þegar stjórn hefur farið yfir allar umsóknir er hakað við hér og niðurstöðurnar birtar og sendar öllum í einu.{undecided > 0 && <> <strong>{undecided} {undecided === 1 ? 'umsókn er' : 'umsóknir eru'} enn óafgreidd{undecided === 1 ? '' : 'ar'}.</strong></>}</p>
              <label class="check"><input type="checkbox" name="publish" value="1" checked={anyPublished} /> Birta samþykkta styrki á vefnum (í töflunni Úthlutanir fyrri ára á síðunni Verkefnasjóður)</label>
              <label class="check"><input type="checkbox" name="notify" value="1" /> Senda umsækjendum tölvupóst um niðurstöðuna, bæði samþykktum og höfnuðum{unmailed > 0 && ` (${unmailed} hafa ekki fengið póst)`}</label>
            </fieldset>
            <div class="form-actions"><button class="btn">Vista ákvarðanir</button></div>
          </>
        )}
      </form>

      <form method="post" action={`/stjorn/umsoknir/uthlutun/${r.id}/styrkur`} class="edit-form">
        <h2>Bæta við styrk án umsóknar</h2>
        <p class="muted">Stjórn sjóðsins er heimilt að veita styrki vegna framúrskarandi árangurs einstaklinga og liða, án þess að umsókn hafi borist (9. gr.).</p>
        <div class="form-grid">
          <div class="field"><label for="s_recipient">Styrkþegi</label><input id="s_recipient" name="recipient" required placeholder="Einstaklingur, lið eða félag" /></div>
          <div class="field"><label for="s_amount">Upphæð</label><div class="input-unit"><input id="s_amount" name="amount" inputmode="numeric" data-kr required /><span aria-hidden="true">kr.</span></div></div>
          <div class="field wide"><label for="s_project">Tilefni (eins og það birtist á vefnum)</label><input id="s_project" name="project" required placeholder="T.d. Norðurlandameistari í glímu" /></div>
        </div>
        <div class="form-actions"><button class="btn ghost">Bæta við styrk</button></div>
      </form>

      <form method="post" action={`/stjorn/umsoknir/uthlutun/${r.id}/stillingar`} class="edit-form">
        <h2>Stillingar úthlutunar</h2>
        <RoundFields r={r} />
        <div class="form-actions"><button class="btn ghost">Vista stillingar</button></div>
      </form>
      <form method="post" action={`/stjorn/umsoknir/uthlutun/${r.id}/eyda`} class="danger-zone" data-confirm="Eyða úthlutuninni? Umsóknir í henni eyðast ekki, en þær tengjast ekki lengur neinni úthlutun. Styrkir án umsóknar eyðast.">
        <button class="btn danger">Eyða úthlutun</button>
      </form>
    </>
  ));
});

app.post('/umsoknir/uthlutun/:id{[0-9]+}/akvardanir', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const r = await one<GrantRound>(db, 'SELECT * FROM grant_rounds WHERE id = ?', c.req.param('id'));
  if (!r) return c.notFound();
  const back = (q: string) => c.redirect(`/stjorn/umsoknir/uthlutun/${r.id}?${q}`);
  const f = await c.req.formData();
  const ids = f.getAll('app_id').map(Number), decisions = f.getAll('decision').map(String), amounts = f.getAll('amount');
  const apps = new Map((await all<AppRow>(db, 'SELECT * FROM applications WHERE round_id = ?', r.id)).map((a) => [a.id, a]));
  const plan = ids.map((id, i) => {
    const a = apps.get(id);
    if (!a) return null;
    const d = JSON.parse(a.data) as Record<string, string>;
    const decision = ['', 'samthykkt', 'hafnad'].includes(decisions[i]) ? decisions[i] : '';
    const amount = decision === 'samthykkt' ? (amountOf(amounts[i]) || amountOf(d.upphaed)) : 0;
    return { a, d, decision, amount };
  }).filter((x): x is NonNullable<typeof x> => !!x);
  const total = plan.reduce((s, p) => s + p.amount, 0);
  const cap = landsmotCap(r);
  if (cap !== null && total > cap) return back(`villa=${encodeURIComponent(`Samþykktir styrkir (${kr(total)}) eru hærri en leyfilegt hámark landsmótsúthlutunar (${kr(cap)}). Ekkert var vistað.`)}`);
  const user = c.get('user')!;
  const publish = f.get('publish') ? 1 : 0;
  const notify = !!f.get('notify');
  const round = ROUND_KINDS[r.kind]?.awardRound ?? 'serstok';
  for (const { a, d, decision, amount } of plan) {
    const changed = decision !== a.decision;
    // Breytt niðurstaða: umsækjandi þarf að fá nýjan póst þegar niðurstöður eru sendar
    if (decision === 'samthykkt') {
      await run(db, `UPDATE applications SET decision = 'samthykkt', status = 'afgreidd', award_recipient = ?, award_project = ?, award_amount = ?, award_year = ?, award_round = ?,
        notified_at = CASE WHEN decision = 'samthykkt' AND award_amount = ? THEN notified_at ELSE NULL END,
        decided_at = CASE WHEN decision = 'samthykkt' THEN decided_at ELSE datetime('now') END, decided_by = CASE WHEN decision = 'samthykkt' THEN decided_by ELSE ? END WHERE id = ?`,
        a.award_recipient || d.felag || '', a.award_project || d.verkefni || '', amount, r.year, round, amount, user.id, a.id);
    } else if (decision === 'hafnad') {
      if (changed) await run(db, "UPDATE applications SET decision = 'hafnad', status = 'afgreidd', award_published = 0, notified_at = NULL, decided_at = datetime('now'), decided_by = ? WHERE id = ?", user.id, a.id);
    } else if (changed) {
      await run(db, "UPDATE applications SET decision = '', status = 'ny', award_published = 0, notified_at = NULL, decision_reason = '', decided_at = NULL, decided_by = NULL WHERE id = ?", a.id);
    }
  }
  // Birting á vef nær til allra samþykktra styrkja úthlutunarinnar í einu
  await run(db, "UPDATE applications SET award_published = ? WHERE round_id = ? AND decision = 'samthykkt'", publish, r.id);
  let mailed = 0;
  if (notify) {
    const pending = await all<AppRow>(db, "SELECT * FROM applications WHERE round_id = ? AND decision != '' AND notified_at IS NULL AND source != 'an_umsoknar'", r.id);
    for (const a of pending) {
      const d = JSON.parse(a.data) as Record<string, string>;
      if (!d.netfang) continue;
      await sendResultMail(c.env, a, d, r.title);
      await run(db, "UPDATE applications SET notified_at = datetime('now') WHERE id = ?", a.id);
      mailed++;
    }
  }
  const open = (await one<{ n: number }>(db, "SELECT count(*) AS n FROM applications WHERE round_id = ? AND decision = ''", r.id))?.n ?? 0;
  if (publish && !open && r.status !== 'uthlutad') await run(db, "UPDATE grant_rounds SET status = 'uthlutad' WHERE id = ?", r.id);
  const over = r.budget && total > r.budget ? ` Athugið: samþykktir styrkir eru ${kr(total - r.budget)} umfram upphæðina til úthlutunar.` : '';
  const parts = ['Ákvarðanir vistaðar.', publish ? 'Samþykktir styrkir eru birtir á vefnum.' : '', mailed ? `${mailed} ${mailed === 1 ? 'umsækjandi fékk' : 'umsækjendur fengu'} tölvupóst um niðurstöðuna.` : '', over.trim()];
  return back(`m=${encodeURIComponent(parts.filter(Boolean).join(' '))}`);
});

app.post('/umsoknir/uthlutun/:id{[0-9]+}/styrkur', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const r = await one<GrantRound>(db, 'SELECT * FROM grant_rounds WHERE id = ?', c.req.param('id'));
  if (!r) return c.notFound();
  const f = await c.req.formData();
  const recipient = String(f.get('recipient') ?? '').trim().slice(0, 200), project = String(f.get('project') ?? '').trim().slice(0, 500), amount = amountOf(f.get('amount'));
  if (!recipient || !project || !amount) return c.redirect(`/stjorn/umsoknir/uthlutun/${r.id}?villa=${encodeURIComponent('Fylltu út styrkþega, tilefni og upphæð.')}`);
  const cap = landsmotCap(r);
  const granted = (await one<{ n: number }>(db, "SELECT COALESCE(sum(award_amount), 0) AS n FROM applications WHERE round_id = ? AND decision = 'samthykkt'", r.id))?.n ?? 0;
  if (cap !== null && granted + amount > cap) return c.redirect(`/stjorn/umsoknir/uthlutun/${r.id}?villa=${encodeURIComponent(`Styrkurinn fer yfir hámark landsmótsúthlutunar (${kr(cap)}).`)}`);
  const published = (await one<{ n: number }>(db, 'SELECT count(*) AS n FROM applications WHERE round_id = ? AND award_published = 1', r.id))?.n ? 1 : r.status === 'uthlutad' ? 1 : 0;
  await run(db, `INSERT INTO applications (kind, title, data, status, source, round_id, decision, award_recipient, award_project, award_amount, award_year, award_round, award_published, decided_at, decided_by)
    VALUES ('verkefnasjodur', ?, ?, 'afgreidd', 'an_umsoknar', ?, 'samthykkt', ?, ?, ?, ?, ?, ?, datetime('now'), ?)`,
    `${recipient} – ${project}`, JSON.stringify({ felag: recipient, verkefni: project }), r.id, recipient, project, amount, r.year, ROUND_KINDS[r.kind]?.awardRound ?? 'serstok', published, c.get('user')!.id);
  return c.redirect(`/stjorn/umsoknir/uthlutun/${r.id}?m=${encodeURIComponent(`Styrk til ${recipient} bætt við.`)}`);
});

app.post('/umsoknir/uthlutun/:id{[0-9]+}/stillingar', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const old = await one<GrantRound>(db, 'SELECT * FROM grant_rounds WHERE id = ?', c.req.param('id'));
  if (!old) return c.notFound();
  const f = await c.req.formData();
  f.set('kind', old.kind);
  const { r, error } = readRound(f);
  if (error) return c.redirect(`/stjorn/umsoknir/uthlutun/${old.id}?villa=${encodeURIComponent(error)}`);
  await run(db, 'UPDATE grant_rounds SET year = ?, title = ?, deadline = ?, award_date = ?, budget = ?, prev_income = ?, status = ?, note = ? WHERE id = ?',
    r.year, r.title, r.deadline, r.award_date, r.budget, r.prev_income, r.status, r.note, old.id);
  // Ár úthlutunar fylgir samþykktum styrkjum í töflunni á vefnum
  if (r.year !== old.year) await run(db, "UPDATE applications SET award_year = ? WHERE round_id = ? AND decision = 'samthykkt'", r.year, old.id);
  return c.redirect(`/stjorn/umsoknir/uthlutun/${old.id}?m=${encodeURIComponent('Stillingar vistaðar.')}`);
});

app.post('/umsoknir/uthlutun/:id{[0-9]+}/eyda', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const id = c.req.param('id');
  await run(c.env.DB, "DELETE FROM applications WHERE round_id = ? AND source = 'an_umsoknar'", id);
  await run(c.env.DB, 'UPDATE applications SET round_id = NULL WHERE round_id = ?', id);
  await run(c.env.DB, 'DELETE FROM grant_rounds WHERE id = ?', id);
  return c.redirect('/stjorn/umsoknir?m=' + encodeURIComponent('Úthlutun eytt.'));
});

// ---------- Umsóknarform Verkefnasjóðs: reitir stilltir í vefumsjón ----------
app.get('/umsoknir/form', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const fields = await grantForm(c.env.DB);
  const intro = await getSetting(c.env.DB, 'grant_form_intro', '');
  const closedText = await getSetting(c.env.DB, 'grant_closed_text', '');
  const msg = c.req.query('m');
  const Row = ({ f }: { f: GrantField }) => {
    const core = f.name in GRANT_CORE;
    return (
      <fieldset class="ff-row" data-ff-row>
        <input type="hidden" name="field_name" value={f.name} />
        <div class="ff-main">
          <div class="field"><label>Heiti reits</label><input name="field_label" value={f.label} required /></div>
          <div class="field"><label>Tegund</label>
            {core
              ? <><input type="hidden" name="field_type" value={GRANT_CORE[f.name]} /><select disabled aria-label="Tegund"><option>{GRANT_FIELD_TYPES[GRANT_CORE[f.name]]}</option></select></>
              : <select name="field_type" data-ff-type>{Object.entries(GRANT_FIELD_TYPES).map(([k, l]) => <option value={k} selected={(f.type ?? 'text') === k}>{l}</option>)}</select>}
          </div>
          <div class="field"><label>Skylda</label><select name="field_required"><option value="1" selected={!!f.required}>Já</option><option value="0" selected={!f.required}>Nei</option></select></div>
          <div class="field"><label>Breidd</label><select name="field_half"><option value="0" selected={!f.half}>Heil lína</option><option value="1" selected={!!f.half}>Hálf lína</option></select></div>
          <div class="field wide"><label>Hjálpartexti (valfrjálst)</label><input name="field_help" value={f.help ?? ''} /></div>
          <div class="field wide" data-ff-options hidden={f.type !== 'select'}><label>Valmöguleikar (einn í hverri línu)</label><textarea name="field_options" rows={3}>{(f.options ?? []).join('\n')}</textarea></div>
        </div>
        <div class="ff-tools">
          <button type="button" class="btn small ghost" data-ff-up aria-label="Færa upp"><Icon name="arrowUp" /></button>
          <button type="button" class="btn small ghost" data-ff-down aria-label="Færa niður"><Icon name="arrowDown" /></button>
          {core ? <span class="muted small" title="Kerfið notar þennan reit">Fastur reitur</span> : <button type="button" class="btn small ghost danger" data-ff-remove>Eyða</button>}
        </div>
      </fieldset>
    );
  };
  return page(c, 'Umsóknarform', 'umsoknir', (
    <>
      <p><a class="back" href="/stjorn/umsoknir"><Icon name="chevronLeft" />Umsóknir í Verkefnasjóð</a></p>
      <h1>Umsóknarform Verkefnasjóðs</h1>
      {msg && <div class="flash ok" role="status">{msg}</div>}
      <p class="lead">Reitirnir birtast í þessari röð á síðunni Verkefnasjóður. Breytingar hafa ekki áhrif á umsóknir sem hafa þegar borist. Fastir reitir eru notaðir í kerfinu (heiti umsóknar, upphæð og tölvupóstur til umsækjanda) og þeim er ekki hægt að eyða.</p>
      <form method="post" action="/stjorn/umsoknir/form" class="ff-form">
        <div class="field wide"><label for="intro">Texti fyrir ofan formið</label>
          <input id="intro" name="intro" value={intro} placeholder="Reitir merktir * eru nauðsynlegir. Umsóknin berst skrifstofu HSK." /></div>
        <div class="field wide"><label for="closed_text">Skilaboð þegar ekki er tekið við umsóknum</label>
          <textarea id="closed_text" name="closed_text" rows={2} placeholder="Ekki er tekið við umsóknum í Verkefnasjóð eins og er. Opnað verður fyrir umsóknir fyrir næstu úthlutun og það auglýst hér á vefnum.">{closedText}</textarea>
          <small class="muted">Birtist í stað formsins þegar engin úthlutun er opin fyrir umsóknir.</small></div>
        <div class="ff-list" data-ff-list>{fields.map((f) => <Row f={f} />)}</div>
        <template data-ff-template><Row f={{ name: '', label: '', type: 'text' }} /></template>
        <p><button type="button" class="btn ghost" data-ff-add><Icon name="plus" />Bæta við reit</button></p>
        <div class="form-actions">
          <button class="btn">Vista form</button>
          <a class="btn ghost" href="/um-hsk/verkefnasjodur#umsokn" target="_blank">Skoða á vef</a>
          <button class="btn ghost" name="reset" value="1" formnovalidate data-confirm-btn="Setja formið aftur í upphaflega útgáfu? Reitir sem þú hefur bætt við hverfa úr forminu.">Endurstilla sjálfgefið form</button>
          <a class="btn ghost cancel" href="/stjorn/umsoknir" data-back>Hætta við</a>
        </div>
      </form>
    </>
  ));
});

app.post('/umsoknir/form', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const f = await c.req.formData();
  await setSetting(c.env.DB, 'grant_form_intro', String(f.get('intro') ?? '').trim().slice(0, 500));
  await setSetting(c.env.DB, 'grant_closed_text', String(f.get('closed_text') ?? '').trim().slice(0, 1000));
  if (f.get('reset')) {
    await setSetting(c.env.DB, 'grant_form_fields', '');
    return c.redirect('/stjorn/umsoknir/form?m=' + encodeURIComponent('Formið var endurstillt.'));
  }
  const col = (k: string) => f.getAll(k).map(String);
  const names = col('field_name'), labels = col('field_label'), types = col('field_type'), req = col('field_required'),
    half = col('field_half'), help = col('field_help'), opts = col('field_options');
  const used = new Set(['vefsida', 'daemi', 'opnad']);
  const out: GrantField[] = [];
  labels.forEach((label, i) => {
    label = label.trim().slice(0, 200);
    if (!label) return;
    let name = names[i] || slugify(label).replace(/-/g, '_').slice(0, 40) || 'reitur';
    if (!names[i]) { const base = name; let n = 2; while (used.has(name) || name in GRANT_CORE) name = `${base}_${n++}`; }
    if (used.has(name)) return;
    used.add(name);
    const type = (GRANT_CORE[name] ?? (types[i] in GRANT_FIELD_TYPES ? types[i] : 'text')) as GrantFieldType;
    const field: GrantField = { name, label, type, required: req[i] === '1', half: half[i] === '1' };
    if (help[i]?.trim()) field.help = help[i].trim().slice(0, 300);
    if (type === 'select') field.options = (opts[i] ?? '').split(/\r?\n/).map((o) => o.trim()).filter(Boolean).slice(0, 50);
    out.push(field);
  });
  // Fastir reitir mega ekki hverfa
  for (const core of Object.keys(GRANT_CORE)) if (!out.some((x) => x.name === core)) out.push(DEFAULT_GRANT_FORM.find((x) => x.name === core)!);
  await setSetting(c.env.DB, 'grant_form_fields', JSON.stringify(out));
  return c.redirect('/stjorn/umsoknir/form?m=' + encodeURIComponent('Formið var vistað og birtist strax á vefnum.'));
});


app.get('/umsoknir/:id{[0-9]+}', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const r = await one<AppRow>(c.env.DB, 'SELECT * FROM applications WHERE id = ?', c.req.param('id'));
  if (!r) return c.notFound();
  const d = JSON.parse(r.data) as Record<string, string>;
  const files = JSON.parse(r.files) as { key: string; name: string; label: string }[];
  const decided = r.decision !== '';
  const year = r.award_year ?? new Date().getUTCFullYear();
  // Reitir eins og formið er núna, og reitir sem voru í forminu þegar umsóknin barst en hafa síðan verið fjarlægðir
  const current = (await grantForm(c.env.DB)).filter((f) => f.type !== 'file');
  const fieldList: GrantField[] = [...current, ...Object.keys(d).filter((k) => !current.some((f) => f.name === k))
    .map((k) => ({ name: k, label: GRANT_FIXED_LABELS[k] ?? DEFAULT_GRANT_FORM.find((f) => f.name === k)?.label ?? k }))];
  const rounds = await all<GrantRound>(c.env.DB, 'SELECT * FROM grant_rounds ORDER BY year DESC, id DESC');
  const round = rounds.find((x) => x.id === r.round_id);
  const msg = c.req.query('m');
  const editing = c.req.query('breyta') === '1';
  const awardFields = (
    <div class="form-grid">
      <div class="field"><label for="award_recipient">Styrkþegi</label><input id="award_recipient" name="award_recipient" value={r.award_recipient || d.felag} required /></div>
      <div class="field"><label for="award_amount">Veitt upphæð</label><div class="input-unit"><input id="award_amount" name="award_amount" inputmode="numeric" data-kr value={String(r.award_amount || Number(String(d.upphaed || '0').replace(/\D/g, '')) || '')} required /><span aria-hidden="true">kr.</span></div></div>
      <div class="field wide"><label for="award_project">Verkefni (eins og það birtist á vefnum)</label><input id="award_project" name="award_project" value={r.award_project || d.verkefni} required /></div>
      {round ? (
        <div class="field wide"><label>Úthlutun</label><p><a href={`/stjorn/umsoknir/uthlutun/${round.id}`}>{round.title}</a> <span class="muted small">(ár og tegund úthlutunar koma úr henni)</span></p></div>
      ) : (
        <>
          <div class="field"><label for="award_year">Ár úthlutunar</label><input id="award_year" name="award_year" inputmode="numeric" value={String(year)} required /></div>
          <div class="field"><label for="award_round">Úthlutun</label><select id="award_round" name="award_round">
            {Object.entries(GRANT_ROUNDS).map(([k, l]) => <option value={k} selected={(r.award_round || 'fyrri') === k}>{l}</option>)}</select></div>
        </>
      )}
      {!round && <div class="field wide"><label class="check"><input type="checkbox" name="award_published" value="1" checked={!decided || !!r.award_published} /> Birta úthlutunina á vefnum (Úthlutanir fyrri ára á síðunni Verkefnasjóður)</label></div>}
    </div>
  );
  return page(c, r.title, 'umsoknir', (
    <>
      <p><a class="back" href="/stjorn/umsoknir"><Icon name="chevronLeft" />Allar umsóknir</a></p>
      {msg && <div class="flash ok" role="status">{msg}</div>}
      <h1>{d.verkefni}</h1>
      <p class="lead">{d.felag} · {r.source === 'an_umsoknar' ? 'styrkur án umsóknar' : `barst ${dateLong(r.created_at)}`} · <DecisionPill d={r.decision} />{r.decided_at && ` ${dateLong(r.decided_at)}`}</p>
      <form method="post" action={`/stjorn/umsoknir/${r.id}/uthlutun`} class="inline-form round-move">
        <label for="round_id">Úthlutun:</label>
        <select id="round_id" name="round_id"><option value="">— Engin úthlutun —</option>{rounds.map((x) => <option value={String(x.id)} selected={x.id === r.round_id}>{x.title}</option>)}</select>
        <button class="btn small ghost">Færa</button>
      </form>
      {editing ? (
        <form method="post" action={`/stjorn/umsoknir/${r.id}/gogn`} class="edit-form">
          <h2>Breyta umsókn</h2>
          <p class="muted">Leiðréttingar á því sem umsækjandi sendi inn, t.d. upphæð sem misritaðist við flutning úr eldra kerfi. Breytingin er skráð í breytingasögu.</p>
          <div class="form-grid">
            {fieldList.map((f) => {
              const id = 'd_' + f.name.replace(/[^a-zA-Z0-9_]/g, '_');
              const v = d[f.name] ?? '';
              const long = f.type === 'textarea' || v.length > 120 || v.includes('\n');
              return (
                <div class={long ? 'field wide' : 'field'}><label for={id}>{f.type === 'number' ? f.label.replace(/\s*\(kr\.\)$/, '') : f.label}</label>
                  {long ? <textarea id={id} name={'d:' + f.name} rows={4}>{v}</textarea>
                    : f.type === 'number' ? <div class="input-unit"><input id={id} name={'d:' + f.name} inputmode="numeric" data-kr value={v} />{f.name === 'upphaed' && <span aria-hidden="true">kr.</span>}</div>
                    : <input id={id} name={'d:' + f.name} type={f.type === 'email' ? 'email' : 'text'} value={v} />}
                </div>
              );
            })}
          </div>
          <div class="form-actions">
            <button class="btn">Vista</button>
            <a class="btn ghost cancel" href={`/stjorn/umsoknir/${r.id}`}>Hætta við</a>
          </div>
        </form>
      ) : (<>
      <dl class="app-data">
        {fieldList.map((f) => <><dt>{f.label}</dt><dd style="white-space: pre-wrap">{f.type === 'number' && d[f.name] ? `${fmtNum(Number(d[f.name] || 0))}${f.name === 'upphaed' ? ' kr.' : ''}` : d[f.name] || '—'}</dd></>)}
        <dt>Fylgiskjöl</dt>
        <dd>{files.length ? files.map((f, i) => <div><a href={`/stjorn/umsoknir/${r.id}/skra/${i}`}>{f.name}</a> <span class="muted small">({f.label})</span></div>) : '—'}</dd>
      </dl>
      <p><a class="btn ghost small" href={`/stjorn/umsoknir/${r.id}?breyta=1`}>Breyta umsókn</a></p>
      </>)}

      {!editing && <>
      <form method="post" action={`/stjorn/umsoknir/${r.id}/akvordun`} class="edit-form decision-form">
        <h2>{decided ? 'Ákvörðun' : 'Afgreiða umsókn'}</h2>
        {r.decision === 'hafnad' ? (
          <p>Umsókninni var hafnað {r.decided_at && dateLong(r.decided_at)}. Hún birtist ekki á vefnum.{r.decision_reason && <><br /><span class="muted">Ástæða: {r.decision_reason}</span></>}</p>
        ) : (
          <>
            {!decided && !round && <p class="muted">Ef umsóknin er samþykkt bætist úthlutunin í töfluna „Úthlutanir fyrri ára“ á síðunni Verkefnasjóður (ef hakað er við að birta hana).</p>}
            {awardFields}
          </>
        )}
        {round && <p class="muted round-note">Ákvörðunin er aðeins vistuð hér. Hún birtist ekki á vefnum og umsækjandi fær ekki tölvupóst fyrr en niðurstöður eru birtar á síðu úthlutunarinnar <a href={`/stjorn/umsoknir/uthlutun/${round.id}`}>{round.title}</a>{r.notified_at && `. Umsækjandi fékk póst um niðurstöðuna ${dateLong(r.notified_at)}`}.</p>}
        {!decided && (
          <div class="field wide"><label for="reason">Ástæða höfnunar (valfrjálst, fer í póstinn til umsækjanda ef hafnað er)</label><textarea id="reason" name="reason" rows={2}>{r.decision_reason}</textarea></div>
        )}
        {!decided && !round && d.netfang && <div class="field wide"><label class="check"><input type="checkbox" name="notify" value="1" checked /> Senda umsækjanda tölvupóst um niðurstöðuna ({d.netfang})</label></div>}
        <div class="form-actions">
          {!decided ? (
            <>
              <button class="btn" name="action" value="samthykkja">Samþykkja umsókn</button>
              <button class="btn danger" name="action" value="hafna" formnovalidate data-confirm-btn="Hafna umsókninni?">Hafna umsókn</button>
              <button class="btn ghost" name="action" value="vista-drog" formnovalidate>Vista</button>
            </>
          ) : (
            <>
              {r.decision === 'samthykkt' && <button class="btn" name="action" value="vista">Vista breytingar</button>}
              <button class="btn ghost" name="action" value="afturkalla" formnovalidate data-confirm-btn="Afturkalla ákvörðunina? Umsóknin verður aftur óafgreidd og úthlutunin hverfur af vefnum.">Afturkalla ákvörðun</button>
            </>
          )}
          <a class="btn ghost cancel" href="/stjorn/umsoknir" data-back>Hætta við</a>
        </div>
      </form>

      <form method="post" action={`/stjorn/umsoknir/${r.id}/stada`} class="edit-form">
        <div class="field wide"><label for="note">Athugasemd starfsfólks (sést ekki opinberlega)</label><textarea id="note" name="note" rows={3}>{r.note}</textarea></div>
        <div class="form-actions"><button class="btn ghost" name="status" value={r.status}>Vista athugasemd</button></div>
      </form>
      <form method="post" action={`/stjorn/umsoknir/${r.id}/eyda`} class="danger-zone" data-confirm="Eyða umsókninni og fylgiskjölum hennar fyrir fullt og allt?">
        <button class="btn danger">Eyða umsókn</button>
      </form>
      </>}
    </>
  ));
});

app.post('/umsoknir/:id{[0-9]+}/akvordun', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const id = Number(c.req.param('id'));
  const r = await one<AppRow>(db, 'SELECT * FROM applications WHERE id = ?', id);
  if (!r) return c.notFound();
  const d = JSON.parse(r.data) as Record<string, string>;
  const f = await c.req.formData();
  const action = String(f.get('action') || '');
  const user = c.get('user')!;
  const back = (m: string) => c.redirect(`/stjorn/umsoknir/${id}?m=${encodeURIComponent(m)}`);
  const round = r.round_id ? await one<GrantRound>(db, 'SELECT * FROM grant_rounds WHERE id = ?', r.round_id) : null;
  const award = () => ({
    recipient: String(f.get('award_recipient') || d.felag || '').trim().slice(0, 200),
    project: String(f.get('award_project') || d.verkefni || '').trim().slice(0, 500),
    amount: Number(String(f.get('award_amount') || '0').replace(/\D/g, '')) || 0,
    year: round?.year ?? (Number(String(f.get('award_year') || '').replace(/\D/g, '')) || new Date().getUTCFullYear()),
    round: round ? (ROUND_KINDS[round.kind]?.awardRound ?? 'serstok') : GRANT_ROUNDS[String(f.get('award_round'))] ? String(f.get('award_round')) : 'fyrri',
    published: round ? (r.decision === 'samthykkt' ? r.award_published : 0) : f.get('award_published') ? 1 : 0,
  });
  // Í úthlutun er birt og sent í einu lagi af síðu úthlutunarinnar
  const mailNow = !round && !!f.get('notify') && !!d.netfang;
  if (action === 'samthykkja' || action === 'vista') {
    const a = award();
    await run(db, `UPDATE applications SET decision = 'samthykkt', status = 'afgreidd', award_recipient = ?, award_project = ?, award_amount = ?,
      award_year = ?, award_round = ?, award_published = ?, notified_at = CASE WHEN decision = 'samthykkt' AND award_amount = ? THEN notified_at ELSE NULL END,
      decided_at = COALESCE(decided_at, datetime('now')), decided_by = COALESCE(decided_by, ?) WHERE id = ?`,
      a.recipient, a.project, a.amount, a.year, a.round, a.published, a.amount, user.id, id);
    if (action === 'samthykkja' && mailNow) {
      await sendResultMail(c.env, { ...r, decision: 'samthykkt', award_recipient: a.recipient, award_project: a.project, award_amount: a.amount }, d);
      await run(db, "UPDATE applications SET notified_at = datetime('now') WHERE id = ?", id);
    }
    if (action === 'vista') return back('Breytingar vistaðar.');
    if (round) return back(`Umsókn samþykkt. Niðurstaðan birtist og umsækjandi fær póst þegar niðurstöður „${round.title}“ eru birtar.`);
    return back(a.published ? 'Umsókn samþykkt og úthlutunin birt á vefnum.' : 'Umsókn samþykkt. Úthlutunin er ekki birt á vefnum.');
  }
  if (action === 'vista-drog' && !r.decision) {
    // Breytingar á óafgreiddri umsókn (upphæð, styrkþegi, verkefni, ástæða) vistaðar án ákvörðunar og án pósts
    const a = award();
    await run(db, 'UPDATE applications SET award_recipient = ?, award_project = ?, award_amount = ?, award_year = ?, award_round = ?, decision_reason = ? WHERE id = ?',
      a.recipient, a.project, a.amount, a.year, a.round, String(f.get('reason') || '').trim().slice(0, 2000), id);
    return back('Vistað. Umsóknin er enn óafgreidd.');
  }
  if (action === 'hafna') {
    const reason = String(f.get('reason') || '').trim().slice(0, 2000);
    await run(db, "UPDATE applications SET decision = 'hafnad', status = 'afgreidd', award_published = 0, decision_reason = ?, notified_at = NULL, decided_at = datetime('now'), decided_by = ? WHERE id = ?", reason, user.id, id);
    if (mailNow) {
      await sendResultMail(c.env, { ...r, decision: 'hafnad', decision_reason: reason }, d);
      await run(db, "UPDATE applications SET notified_at = datetime('now') WHERE id = ?", id);
    }
    return back(round ? `Umsókn hafnað. Umsækjandi fær póst þegar niðurstöður „${round.title}“ eru birtar.` : 'Umsókn hafnað.');
  }
  if (action === 'afturkalla') {
    await run(db, "UPDATE applications SET decision = '', status = 'ny', award_published = 0, decision_reason = '', notified_at = NULL, decided_at = NULL, decided_by = NULL WHERE id = ?", id);
    return back('Ákvörðun afturkölluð. Umsóknin er aftur óafgreidd.');
  }
  return back('Engin breyting.');
});

// Leiðrétting á gögnum umsóknar (reitir sem umsækjandi sendi inn). Aðeins reitir sem umsóknin hefur þegar eða eru í forminu.
app.post('/umsoknir/:id{[0-9]+}/gogn', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const id = Number(c.req.param('id'));
  const r = await one<AppRow>(db, 'SELECT * FROM applications WHERE id = ?', id);
  if (!r) return c.notFound();
  const d = JSON.parse(r.data) as Record<string, string>;
  const form = (await grantForm(db)).filter((f) => f.type !== 'file');
  const allowed = new Set([...Object.keys(d), ...form.map((f) => f.name)]);
  const numeric = new Set(form.filter((f) => f.type === 'number').map((f) => f.name));
  const f = await c.req.formData();
  const next: Record<string, string> = { ...d };
  for (const [k, v] of f.entries()) {
    if (!k.startsWith('d:') || typeof v !== 'string') continue;
    const name = k.slice(2);
    if (!allowed.has(name)) continue;
    const val = v.trim().slice(0, 10000);
    next[name] = numeric.has(name) ? val.replace(/\D/g, '') : val;
  }
  const changed = Object.keys(next).filter((k) => (next[k] ?? '') !== (d[k] ?? ''));
  if (changed.length) {
    await run(db, 'UPDATE applications SET data = ?, title = ? WHERE id = ?', JSON.stringify(next), next.verkefni || r.title, id);
    await logRevision(db, 'applications', id, c.get('user')!.id, 'update', { breytt: changed, adur: Object.fromEntries(changed.map((k) => [k, d[k] ?? ''])) });
  }
  return c.redirect(`/stjorn/umsoknir/${id}?m=${encodeURIComponent(changed.length ? 'Umsókn leiðrétt.' : 'Engin breyting.')}`);
});

app.post('/umsoknir/:id{[0-9]+}/uthlutun', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const id = Number(c.req.param('id'));
  const f = await c.req.formData();
  const round = await one<GrantRound>(db, 'SELECT * FROM grant_rounds WHERE id = ?', Number(f.get('round_id')) || 0);
  await run(db, 'UPDATE applications SET round_id = ? WHERE id = ?', round?.id ?? null, id);
  if (round) await run(db, "UPDATE applications SET award_year = ?, award_round = ? WHERE id = ? AND decision = 'samthykkt'", round.year, ROUND_KINDS[round.kind]?.awardRound ?? 'serstok', id);
  return c.redirect(`/stjorn/umsoknir/${id}?m=${encodeURIComponent(round ? `Umsóknin tilheyrir nú: ${round.title}.` : 'Umsóknin tilheyrir ekki lengur neinni úthlutun.')}`);
});

app.get('/umsoknir/:id{[0-9]+}/skra/:n{[0-9]+}', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const r = await one<AppRow>(c.env.DB, 'SELECT files FROM applications WHERE id = ?', c.req.param('id'));
  const f = r ? (JSON.parse(r.files) as { key: string; name: string; type: string }[])[Number(c.req.param('n'))] : undefined;
  const obj = f && await c.env.MEDIA.get(f.key);
  if (!f || !obj) return c.notFound();
  return new Response(obj.body, { headers: {
    'content-type': f.type || 'application/octet-stream',
    'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    'cache-control': 'private, no-store',
  } });
});

app.post('/umsoknir/:id{[0-9]+}/stada', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const f = await c.req.formData();
  const status = f.get('status') === 'afgreidd' ? 'afgreidd' : 'ny';
  await run(c.env.DB, 'UPDATE applications SET status = ?, note = ? WHERE id = ?', status, String(f.get('note') ?? '').slice(0, 5000), c.req.param('id'));
  return c.redirect(`/stjorn/umsoknir/${c.req.param('id')}?m=vistad`);
});

app.post('/umsoknir/:id{[0-9]+}/eyda', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const r = await one<AppRow>(c.env.DB, 'SELECT files FROM applications WHERE id = ?', c.req.param('id'));
  if (r) for (const f of JSON.parse(r.files) as { key: string }[]) await c.env.MEDIA.delete(f.key);
  await run(c.env.DB, 'DELETE FROM applications WHERE id = ?', c.req.param('id'));
  return c.redirect('/stjorn/umsoknir?m=eytt');
});

// ---------- Notendur ----------

function adminOnly(c: Context<AppEnv>) {
  return can(c.get('user'), 'admin') ? null : c.text('Aðeins stjórnendur hafa aðgang að þessu.', 403);
}

// Titlar sem stungið er upp á (hægt að skrifa annað)
const JOB_TITLES = ['Formaður', 'Varaformaður', 'Gjaldkeri', 'Ritari', 'Meðstjórnandi', 'Framkvæmdastjóri', 'Starfsmaður', 'Þjálfari'];
/** Einstaklingur notanda: tengdur beint eða fundinn eftir netfangi í einstaklingaskrá */
const USER_PERSON = "coalesce(u.person_id, (SELECT p.id FROM persons p WHERE p.email <> '' AND lower(p.email) = lower(u.email) LIMIT 1))";
type CurrentRole = { person_id: number; org: string; role: string; committee_id: number | null; club_id: number | null };
/** Núverandi hlutverk (stjórnir, nefndir og ráð HSK fyrst, svo félög) fyrir einstaklinga */
async function currentRoles(db: D1Database, personIds: number[]): Promise<Map<number, CurrentRole[]>> {
  const ids = [...new Set(personIds.filter(Boolean))];
  const out = new Map<number, CurrentRole[]>();
  if (!ids.length) return out;
  const rows = await all<CurrentRole>(db, `SELECT person_id, org, role, committee_id, club_id FROM person_roles WHERE current = 1 AND person_id IN (${ids.map(() => '?').join(',')})
    ORDER BY committee_id IS NULL, CASE WHEN org LIKE 'Stjórn HSK%' THEN 0 WHEN org LIKE 'Framkvæmdastjórn%' THEN 1 ELSE 2 END, org`, ...ids);
  for (const r of rows) {
    const list = out.get(r.person_id) ?? [];
    if (!list.some((x) => x.org === r.org && x.role === r.role)) list.push(r);
    out.set(r.person_id, list);
  }
  return out;
}
const userRoleText = (r: CurrentRole) => r.role ? `${r.role}, ${r.org}` : r.org;
/** Stjórnir, nefndir og ráð úr einstaklingaskrá: aðeins til sýnis, breytt í einstaklingaskrá */
const PersonRolesField = ({ personId, roles }: { personId: number | null; roles: CurrentRole[] }) => (
  <div class="field wide" data-person-roles hidden={!roles.length && !personId}>
    <span class="field-label">Stjórn, nefndir og ráð</span>
    <ul class="role-list" data-role-list>{roles.map((r) => <li>{userRoleText(r)}</li>)}</ul>
    {!roles.length && <p class="muted small" data-role-empty>Ekki í stjórn, nefnd eða ráði samkvæmt einstaklingaskrá.</p>}
    <small class="help">Úr einstaklingaskrá. {personId ? <a href={`/stjorn/einstaklingar/${personId}`} data-role-link>Opna í einstaklingaskrá</a> : <a href="#" data-role-link hidden>Opna í einstaklingaskrá</a>}. Hlutverkum er breytt þar.</small>
  </div>
);

const JOB_OTHER = 'Annað';
/** Titill notanda: fellilisti eins og aðrir, „Annað …“ opnar textareit fyrir eigið heiti (t.d. Ljósmyndari) */
const JobTitleField = ({ value }: { value?: string | null }) => {
  const v = (value ?? '').trim();
  const custom = !!v && !JOB_TITLES.includes(v);
  return (
    <div class="field"><label for="job_title">Titill</label>
      <select id="job_title" name="job_title" data-other={JOB_OTHER}>
        <option value="">— Enginn titill —</option>
        {JOB_TITLES.map((t) => <option value={t} selected={t === v}>{t}</option>)}
        <option value={JOB_OTHER} selected={custom}>Annað …</option>
      </select>
      <input type="text" class="other-input" id="job_title_other" name="job_title__other" value={custom ? v : ''} placeholder="T.d. Ljósmyndari" aria-label="Titill: annað" hidden={!custom} />
    </div>
  );
};
/** Titill úr formi: valinn titill eða eigið heiti ef „Annað“ er valið */
const jobTitleOf = (f: FormData) => {
  const t = String(f.get('job_title') || '').trim();
  return (t === JOB_OTHER ? String(f.get('job_title__other') || '').trim() : t).slice(0, 80);
};
const USER_ROLES: Record<string, string> = { admin: 'Stjórnandi', editor: 'Ritstjóri', club: 'Félagsaðgangur' };
const USER_ERRORS: Record<string, string> = {
  netfang: 'Sláðu inn gilt netfang.',
  til: 'Notandi með þetta netfang er þegar til.',
  stutt: 'Lykilorðið þarf að vera að minnsta kosti 10 stafir.',
  'ekki-eins': 'Lykilorðin eru ekki eins.',
  lykilord: 'Settu lykilorð, því tölvupóstur er ekki tengdur og notandinn fær því ekki boðspóst.',
  club: 'Veldu félag fyrir félagsaðgang.',
};
/** „Í dag kl. 14:05“, „Í gær“ eða dagsetning (tími í UTC = íslenskur tími) */
const seenText = (d: string) => {
  const day = d.slice(0, 10), now = new Date();
  if (day === now.toISOString().slice(0, 10)) return `í dag kl. ${d.slice(11, 16)}`;
  if (day === new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10)) return 'í gær';
  return dateLong(d);
};
type StaffRow = { id: number; email: string; name: string; job_title: string; role: string; club_id: number | null; club: string | null; active: number; last_login_at: string | null; has_password: number; phone: string; access_role_id: number | null; role_name: string | null; expires_at: string | null; person_id: number | null };
const STAFF_SQL = "SELECT u.id, u.email, u.name, u.job_title, u.role, u.club_id, cl.name AS club, u.active, COALESCE(u.last_seen_at, u.last_login_at) AS last_login_at, u.password_hash IS NOT NULL AND u.password_hash <> '' AS has_password, u.phone, u.access_role_id, ar.name AS role_name, u.expires_at, " + USER_PERSON + " AS person_id FROM users u LEFT JOIN clubs cl ON cl.id = u.club_id LEFT JOIN access_roles ar ON ar.id = u.access_role_id AND u.role = 'editor'";
type AccessRole = { id: number; name: string; areas: string; users: number };
const accessRoles = (db: D1Database) => all<AccessRole>(db, "SELECT r.id, r.name, r.areas, (SELECT count(*) FROM users u WHERE u.access_role_id = r.id AND u.role = 'editor' AND u.active = 1) AS users FROM access_roles r ORDER BY r.name");
/** Gildi í „Aðgangur“: admin, editor, club eða r:<id> fyrir hlutverk (ritstjóri sem sér aðeins svæði hlutverksins) */
const accessValue = (u: { role: string; access_role_id: number | null }) => u.role === 'editor' && u.access_role_id ? `r:${u.access_role_id}` : u.role;
async function readAccess(db: D1Database, v: string): Promise<{ role: string; roleId: number | null }> {
  const m = v.match(/^r:(\d+)$/);
  if (m && await one(db, 'SELECT id FROM access_roles WHERE id = ?', m[1])) return { role: 'editor', roleId: Number(m[1]) };
  return { role: ['admin', 'editor', 'club'].includes(v) ? v : 'club', roleId: null };
}
const AccessSelect = ({ roles, value, disabled }: { roles: AccessRole[]; value: string; disabled?: boolean }) => (
  <select id="role" name="role" disabled={disabled}>
    {Object.entries(USER_ROLES).map(([k, l]) => <option value={k} selected={k === value}>{l}</option>)}
    {roles.length > 0 && <optgroup label="Hlutverk (takmarkaður aðgangur)">{roles.map((r) => <option value={`r:${r.id}`} selected={value === `r:${r.id}`}>{r.name}</option>)}</optgroup>}
  </select>
);
const ExpiryField = ({ value }: { value?: string | null }) => (
  <div class="field"><label for="expires_at">Aðgangur gildir til</label><input id="expires_at" name="expires_at" type="date" value={value ?? ''} />
    <small class="help">Fyrir tímabundinn aðgang, t.d. sjálfboðaliða á móti. Tómt = ótímabundið.</small></div>
);
const readExpiry = (f: FormData) => { const d = String(f.get('expires_at') || ''); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null; };
const RoleChips = ({ areas }: { areas: string[] }) => (
  <div class="chips">{AREAS.filter((a) => areas.includes(a.key)).map((a) => <span class="chip">{a.label}</span>)}{!areas.length && <span class="muted small">Engin svæði</span>}</div>
);
const mailReady = (env: AppEnv['Bindings']) => !!((env.RESEND_API_KEY && env.EMAIL_FROM) || env.POSTMARK_SERVER_TOKEN);

/** Lykilorð úr formi: tómt = ekki breytt; annars a.m.k. 10 stafir og eins í báðum reitum */
function readNewPassword(f: FormData): { pw?: string; error?: string } {
  const pw = String(f.get('password') || '');
  if (!pw) return {};
  if (pw.length < 10) return { error: 'stutt' };
  if (pw !== String(f.get('password2') || '')) return { error: 'ekki-eins' };
  return { pw };
}

const PasswordFields = ({ required }: { required?: boolean }) => (
  <>
    <div class="field"><label for="password">{required ? 'Lykilorð' : 'Nýtt lykilorð'}</label><input id="password" name="password" type="password" autocomplete="new-password" minlength={10} placeholder="Að minnsta kosti 10 stafir" />
      <small class="help">{required ? 'Láttu notandann fá lykilorðið. Hann getur breytt því sjálfur undir „Lykilorð“.' : 'Skildu eftir tómt til að halda núverandi lykilorði.'}</small></div>
    <div class="field"><label for="password2">Endurtaka lykilorð</label><input id="password2" name="password2" type="password" autocomplete="new-password" minlength={10} /></div>
  </>
);

/** Aðildarfélag sést aðeins þegar félagsaðgangur er valinn */
const ClubField = ({ clubs, value }: { clubs: { id: number; name: string }[]; value?: number | null }) => (
  <div class="field" data-club-field><label for="club_id">Aðildarfélag</label>
    <select id="club_id" name="club_id"><option value="">Veldu …</option>{clubs.map((cl) => <option value={String(cl.id)} selected={cl.id === value}>{cl.name}</option>)}</select>
    <small class="help">Aðeins fyrir félagsaðgang.</small></div>
);
const clubToggle = raw(`<script>(()=>{const r=document.getElementById('role'),f=document.querySelector('[data-club-field]');if(!r||!f)return;const t=()=>{f.style.display=r.value==='club'?'':'none'};r.addEventListener('change',t);t();})();</script>`);

app.get('/notendur', async (c) => {
  const deny = adminOnly(c); if (deny) return deny;
  const users = await all<StaffRow>(c.env.DB, STAFF_SQL + ' ORDER BY u.active DESC, u.role, u.name, u.email');
  const userRoles = await currentRoles(c.env.DB, users.map((u) => u.person_id ?? 0));
  const clubs = await all<{ id: number; name: string }>(c.env.DB, 'SELECT id, name FROM clubs ORDER BY name');
  const roles = await accessRoles(c.env.DB);
  const mail = mailReady(c.env);
  const v = (k: string) => c.req.query(k) ?? '';
  const today = new Date().toISOString().slice(0, 10);
  return page(c, 'Notendur', 'notendur', (
    <>
      <h1>Notendur</h1>
      <p class="lead">Starfsfólk og stjórnarfólk HSK sem hefur aðgang að vefumsjón. <strong>Stjórnendur</strong> hafa fullan aðgang, þar á meðal að notendum. <strong>Ritstjórar</strong> sjá um allt efni vefsins. <strong>Félagsaðgangur</strong>: formenn og tengiliðir aðildarfélaga uppfæra sitt félag og senda inn fréttir og viðburði til samþykktar. <strong>Hlutverk</strong> gefa aðgang að völdum svæðum, t.d. ljósmyndara sem setur myndir beint inn. Allir með @{c.env.STAFF_DOMAIN}-netfang geta skráð sig inn sem ritstjórar án boðs.</p>
      <section class="panel">
        <h2>Nýr notandi</h2>
        <form method="post" action="/stjorn/notendur/nytt" class="form-grid">
          <div class="field name-lookup"><label for="name">Nafn</label><input id="name" name="name" required value={v('name')} autocomplete="off" data-psearch data-pfill /><input type="hidden" name="person_id" value={v('person_id')} data-person-id /><small class="help">Byrjaðu að skrifa nafn til að sækja netfang, síma og félag úr einstaklingaskrá.</small></div>
          <div class="field"><label for="email">Netfang</label><input id="email" name="email" type="email" required value={v('email')} /></div>
          <div class="field"><label for="phone">Símanúmer</label><input id="phone" name="phone" type="tel" autocomplete="tel" value={v('phone')} placeholder="T.d. 899 1234" /></div>
          <JobTitleField value={v('job_title')} />
          <div class="field"><label for="role">Aðgangur</label><AccessSelect roles={roles} value={v('role') || 'club'} /></div>
          <ClubField clubs={clubs} value={v('club_id') ? Number(v('club_id')) : null} />
          <PersonRolesField personId={null} roles={[]} />
          <ExpiryField value={v('expires_at')} />
          {mail
            ? <div class="field wide"><label class="check"><input type="checkbox" name="send" value="1" checked /> Senda boð í tölvupósti</label><small class="help">Notandinn fær tengil til að skrá sig inn. Eftir það skráir hann sig inn með netfanginu (tengill í pósti eða Google) og getur sett sér lykilorð sjálfur.</small></div>
            : <div class="field wide"><small class="help">Tölvupóstur er ekki tengdur, svo boð er ekki sent. Notandinn skráir sig inn með Google-aðgangi sínum á /stjorn.</small></div>}
          <div class="form-actions wide"><button class="btn">Stofna notanda</button></div>
        </form>
        <script src={asset('/js/einstaklingar.js')} defer></script>
      </section>
      <section class="panel roles" id="hlutverk">
        <div class="title-row"><div><h2>Hlutverk</h2><p class="muted small">Hlutverk er safn aðgangssvæða sem þú gefur fólki. Breyttu hlutverki og allir sem hafa það fá breytinguna strax.</p></div>
          <a class="btn ghost" href="/stjorn/notendur/hlutverk/nytt">Skrá hlutverk</a></div>
        {roles.length === 0 && <p class="muted">Engin hlutverk enn.</p>}
        {roles.map((r) => (
          <div class="role-row">
            <div class="role-main"><strong>{r.name}</strong> <span class="muted small">{r.users} {r.users === 1 ? 'notandi' : 'notendur'}</span><RoleChips areas={parseAreas(r.areas)} /></div>
            <div class="row-actions">
              <a class="btn small ghost" href={`/stjorn/notendur/hlutverk/${r.id}`}>Breyta</a>
              <form method="post" action={`/stjorn/notendur/hlutverk/${r.id}/eyda`} class="inline" data-confirm={r.users ? `Eyða hlutverkinu? ${r.users} ${r.users === 1 ? 'notanda með það verður lokað' : 'notendum með það verður lokað'} þar til þú gefur þeim annan aðgang.` : 'Eyða hlutverkinu?'}><button class="btn small ghost danger">Eyða</button></form>
            </div>
          </div>
        ))}
      </section>
      <table class="tbl">
        <thead><tr><th>Notandi</th><th>Aðgangur</th><th>Lykilorð</th><th>Síðast inni</th><th></th></tr></thead>
        <tbody>{users.map((u) => {
          const gone = !!u.expires_at && u.expires_at < today;
          return (
          <tr class={u.active && !gone ? '' : 'inactive'}>
            <td><a href={`/stjorn/notendur/${u.id}`}><strong>{u.name || u.email}</strong></a>{u.job_title && <span class="muted"> · {u.job_title}</span>}{(() => { const rs = (u.person_id && userRoles.get(u.person_id)) || []; return rs.length > 0 && <div class="muted small">{rs.slice(0, 2).map(userRoleText).join(' · ')}{rs.length > 2 && ` · og ${rs.length - 2} í viðbót`}</div>; })()}<div class="muted small">{u.email}{u.phone && <> · <a href={`tel:${u.phone.replace(/\s/g, '')}`}>{u.phone}</a></>}</div></td>
            <td>{!u.active ? <span class="muted">Lokaður</span> : <>{u.role_name ?? USER_ROLES[u.role] ?? u.role}{u.role === 'club' && u.club && <div class="muted small">{u.club}</div>}
              {u.expires_at && <div class={gone ? 'small err-text' : 'muted small'}>{gone ? 'Rann út' : 'Gildir til'} {dateLong(u.expires_at)}</div>}</>}</td>
            <td>{u.has_password ? 'Sett' : <span class="muted">Ekki sett</span>}</td>
            <td data-sort={u.last_login_at ? u.last_login_at.replace(/\D/g, '') : '0'}>{u.last_login_at ? seenText(u.last_login_at) : <span class="muted">Aldrei</span>}</td>
            <td class="row-actions"><a class="btn small ghost" href={`/stjorn/notendur/${u.id}`}>Breyta</a></td>
          </tr>
        ); })}</tbody>
      </table>
      {clubToggle}
    </>
  ), { error: USER_ERRORS[c.req.query('villa') ?? ''] });
});

// ---------- Hlutverk ----------

const RoleForm = ({ r, action }: { r?: { name: string; areas: string }; action: string }) => {
  const areas = parseAreas(r?.areas);
  return (
    <form method="post" action={action} class="edit-form">
      <div class="form-grid">
        <div class="field wide"><label for="rname">Heiti hlutverks</label><input id="rname" name="name" value={r?.name ?? ''} required maxlength={60} placeholder="T.d. Ljósmyndari" /></div>
        <div class="field wide"><label>Aðgangur að</label>
          <div class="area-grid">{AREAS.map((a) => <label class="check area-opt"><input type="checkbox" name="areas" value={a.key} checked={areas.includes(a.key)} /> <Icon name={a.icon} /> {a.label}</label>)}</div>
          <small class="help">Notendur með hlutverkið sjá aðeins þessi svæði í vefumsjón og geta birt efni þar beint. Notendur, Samskipti og breytingasaga eru alltaf undanskilin.</small></div>
      </div>
      <div class="form-actions"><button class="btn">Vista hlutverk</button><a class="btn ghost cancel" href="/stjorn/notendur#hlutverk">Hætta við</a></div>
    </form>
  );
};
const readRole = (f: FormData) => ({
  name: String(f.get('name') || '').trim().slice(0, 60),
  areas: JSON.stringify(f.getAll('areas').map(String).filter((k) => AREAS.some((a) => a.key === k))),
});

app.get('/notendur/hlutverk/nytt', async (c) => {
  const deny = adminOnly(c); if (deny) return deny;
  return page(c, 'Nýtt hlutverk', 'notendur', <><p><a class="back" href="/stjorn/notendur#hlutverk"><Icon name="chevronLeft" />Notendur</a></p><h1>Nýtt hlutverk</h1><RoleForm action="/stjorn/notendur/hlutverk/nytt" /></>);
});
app.post('/notendur/hlutverk/nytt', async (c) => {
  const deny = adminOnly(c); if (deny) return deny;
  const r = readRole(await c.req.formData());
  if (!r.name) return c.redirect('/stjorn/notendur/hlutverk/nytt');
  const res = await run(c.env.DB, 'INSERT INTO access_roles (name, areas) VALUES (?, ?)', r.name, r.areas);
  await logRevision(c.env.DB, 'access_roles', Number(res.meta.last_row_id), c.get('user')!.id, 'create', r);
  return c.redirect('/stjorn/notendur?m=vistad#hlutverk');
});
app.get('/notendur/hlutverk/:id{[0-9]+}', async (c) => {
  const deny = adminOnly(c); if (deny) return deny;
  const r = await one<{ id: number; name: string; areas: string }>(c.env.DB, 'SELECT * FROM access_roles WHERE id = ?', c.req.param('id'));
  if (!r) return c.notFound();
  const holders = await all<{ id: number; name: string; email: string }>(c.env.DB, "SELECT id, name, email FROM users WHERE access_role_id = ? AND role = 'editor' AND active = 1 ORDER BY name", r.id);
  return page(c, r.name, 'notendur', (
    <>
      <p><a class="back" href="/stjorn/notendur#hlutverk"><Icon name="chevronLeft" />Notendur</a></p>
      <h1>{r.name}</h1>
      <p class="lead">{holders.length ? <>Með þetta hlutverk: {holders.map((h, i) => <>{i > 0 && ', '}<a href={`/stjorn/notendur/${h.id}`}>{h.name || h.email}</a></>)}</> : 'Enginn notandi hefur þetta hlutverk.'}</p>
      <RoleForm r={r} action={`/stjorn/notendur/hlutverk/${r.id}`} />
    </>
  ));
});
app.post('/notendur/hlutverk/:id{[0-9]+}', async (c) => {
  const deny = adminOnly(c); if (deny) return deny;
  const id = Number(c.req.param('id'));
  const r = readRole(await c.req.formData());
  if (!r.name) return c.redirect(`/stjorn/notendur/hlutverk/${id}`);
  await run(c.env.DB, 'UPDATE access_roles SET name = ?, areas = ? WHERE id = ?', r.name, r.areas, id);
  await logRevision(c.env.DB, 'access_roles', id, c.get('user')!.id, 'update', r);
  return c.redirect('/stjorn/notendur?m=vistad#hlutverk');
});
app.post('/notendur/hlutverk/:id{[0-9]+}/eyda', async (c) => {
  const deny = adminOnly(c); if (deny) return deny;
  const id = Number(c.req.param('id'));
  // Notendur með hlutverkið eru lokaðir frekar en að fá óvart fullan ritstjóraaðgang
  await run(c.env.DB, "UPDATE users SET active = 0 WHERE access_role_id = ? AND role = 'editor'", id);
  await run(c.env.DB, "DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE access_role_id = ?)", id);
  await run(c.env.DB, 'UPDATE users SET access_role_id = NULL WHERE access_role_id = ?', id);
  await run(c.env.DB, 'DELETE FROM access_roles WHERE id = ?', id);
  await logRevision(c.env.DB, 'access_roles', id, c.get('user')!.id, 'delete', {});
  return c.redirect('/stjorn/notendur?m=vistad#hlutverk');
});

app.post('/notendur/nytt', async (c) => {
  const deny = adminOnly(c); if (deny) return deny;
  const f = await c.req.formData();
  const email = String(f.get('email') || '').trim().toLowerCase();
  const name = String(f.get('name') || '').trim().slice(0, 120);
  const jobTitle = jobTitleOf(f);
  const phone = String(f.get('phone') || '').trim().slice(0, 30);
  const { role, roleId } = await readAccess(c.env.DB, String(f.get('role') || ''));
  const clubId = role === 'club' && f.get('club_id') ? parseInt(String(f.get('club_id')), 10) || null : null;
  const expires = readExpiry(f);
  const back = (villa: string) => c.redirect('/stjorn/notendur?' + new URLSearchParams({ villa, email, name, phone, person_id: String(f.get('person_id') || ''), job_title: jobTitle, role: roleId ? `r:${roleId}` : role, club_id: clubId ? String(clubId) : '', expires_at: expires ?? '' }) + '#email');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return back('netfang');
  if (role === 'club' && !clubId) return back('club');
  if (await one(c.env.DB, 'SELECT id FROM users WHERE email = ?', email)) return back('til');
  const send = !!f.get('send') && mailReady(c.env);
  const personId = Number(f.get('person_id')) || null;
  const person = personId ? await one<{ id: number }>(c.env.DB, 'SELECT id FROM persons WHERE id = ?', personId) : null;
  const ins = await run(c.env.DB, 'INSERT INTO users (email, name, phone, job_title, role, club_id, access_role_id, expires_at, person_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    email, name, phone, jobTitle, role, clubId, roleId, expires, person?.id ?? null);
  // Nýlegar breytingar á yfirliti: stofnun notanda (aldrei lykilorð í sögunni)
  await logRevision(c.env.DB, 'users', Number(ins.meta.last_row_id), (c.get('realUser') ?? c.get('user'))!.id, 'create',
    { name: name || email, email, role, club_id: clubId, job_title: jobTitle, access_role_id: roleId, expires_at: expires });
  if (send) {
    // Boðstengill gildir í 7 daga svo fólk nái að opna póstinn
    const token = await createLoginToken(c.env, email, 7 * 24 * 60);
    const sent = await sendMail(c.env, email, 'Þér hefur verið boðinn aðgangur að vef HSK',
      `Halló,\n\nÞér hefur verið boðinn aðgangur að vefumsjón Héraðssambandsins Skarphéðins (HSK).\n\nSkráðu þig inn hér:\n${c.env.SITE_URL}/stjorn/innskra?t=${encodeURIComponent(token)}&nytt=1\n\nTengillinn gildir í 7 daga og aðeins einu sinni. Þegar þú hefur skráð þig inn velur þú lykilorð. Eftir það skráir þú þig inn á ${c.env.SITE_URL}/stjorn með netfangi og lykilorði, eða með Google eða Microsoft ef netfangið er tengt þeim.${expires ? `\n\nAðgangurinn gildir til ${dateLong(expires)}.` : ''}`);
    return c.redirect(`/stjorn/notendur?m=${sent ? 'bodid' : 'bodid-ekki'}`);
  }
  return c.redirect('/stjorn/notendur?m=stofnadur');
});

app.get('/notendur/:id{[0-9]+}', async (c) => {
  const deny = adminOnly(c); if (deny) return deny;
  const u = await one<StaffRow>(c.env.DB, STAFF_SQL + ' WHERE u.id = ?', c.req.param('id'));
  if (!u) return c.notFound();
  const clubs = await all<{ id: number; name: string }>(c.env.DB, 'SELECT id, name FROM clubs ORDER BY name');
  const roles = await accessRoles(c.env.DB);
  const self = u.id === c.get('user')!.id;
  const myRoles = u.person_id ? (await currentRoles(c.env.DB, [u.person_id])).get(u.person_id) ?? [] : [];
  return page(c, u.name || u.email, 'notendur', (
    <>
      <p><a class="back" href="/stjorn/notendur"><Icon name="chevronLeft" />Allir notendur</a></p>
      <h1>{u.name || u.email}</h1>
      <p class="lead">{u.email} · {u.last_login_at ? `Síðast inni ${seenText(u.last_login_at)}` : 'Hefur aldrei skráð sig inn'} · Lykilorð {u.has_password ? 'sett' : 'ekki sett'}</p>
      <form method="post" class="edit-form">
        <div class="form-grid">
          <div class="field"><label for="name">Nafn</label><input id="name" name="name" value={u.name} required /></div>
          <div class="field"><label for="phone">Símanúmer</label><input id="phone" name="phone" type="tel" autocomplete="tel" value={u.phone} /></div>
          <JobTitleField value={u.job_title} />
          <div class="field"><label for="role">Aðgangur</label>
            <AccessSelect roles={roles} value={accessValue(u)} disabled={self} />
            {self && <small class="help">Þú getur ekki breytt eigin aðgangi.</small>}</div>
          <div class="field"><label for="active">Staða</label>
            <select id="active" name="active" disabled={self}><option value="1" selected={!!u.active}>Virkur</option><option value="0" selected={!u.active}>Lokaður (getur ekki skráð sig inn)</option></select></div>
          <ClubField clubs={clubs} value={u.club_id} />
          {u.person_id && <PersonRolesField personId={u.person_id} roles={myRoles} />}
          {!self && <ExpiryField value={u.expires_at} />}
          <div class="field wide"><h2 class="sub-h">Lykilorð</h2></div>
          <PasswordFields />
        </div>
        <div class="form-actions"><button class="btn">Vista</button><a class="btn ghost cancel" href="/stjorn/notendur">Hætta við</a></div>
      </form>
      {clubToggle}
    </>
  ), { error: USER_ERRORS[c.req.query('villa') ?? ''] });
});

app.post('/notendur/:id{[0-9]+}', async (c) => {
  const deny = adminOnly(c); if (deny) return deny;
  const id = parseInt(c.req.param('id'), 10);
  const u = await one<{ id: number; email: string; role: string; club_id: number | null; access_role_id: number | null; expires_at: string | null }>(c.env.DB, 'SELECT id, email, role, club_id, access_role_id, expires_at FROM users WHERE id = ?', id);
  if (!u) return c.notFound();
  const f = await c.req.formData();
  const self = id === c.get('user')!.id;
  const { pw, error } = readNewPassword(f);
  if (error) return c.redirect(`/stjorn/notendur/${id}?villa=${error}`);
  // Stjórnandi getur hvorki breytt eigin aðgangi né lokað honum
  const { role, roleId } = self ? { role: u.role, roleId: u.access_role_id } : await readAccess(c.env.DB, String(f.get('role') || ''));
  const expires = self ? u.expires_at : readExpiry(f);
  const clubId = role === 'club' ? (self ? u.club_id : (f.get('club_id') ? parseInt(String(f.get('club_id')), 10) || null : null)) : null;
  if (role === 'club' && !clubId) return c.redirect(`/stjorn/notendur/${id}?villa=club`);
  const active = self ? 1 : f.get('active') === '0' ? 0 : 1;
  await run(c.env.DB, 'UPDATE users SET name = ?, phone = ?, job_title = ?, role = ?, club_id = ?, active = ?, access_role_id = ?, expires_at = ? WHERE id = ?',
    String(f.get('name') || '').trim().slice(0, 120), String(f.get('phone') || '').trim().slice(0, 30), jobTitleOf(f), role, clubId, active, roleId, expires, id);
  if (pw) {
    await run(c.env.DB, 'UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?', await hashPassword(pw), id);
    // Stjórnandi setti nýtt lykilorð: allar lotur notandans lokast (líka ef stjórnandi breytir eigin aðgangi hér)
    await endOtherSessions(c, id, id === c.get('user')!.id);
  }
  await logRevision(c.env.DB, 'users', id, (c.get('realUser') ?? c.get('user'))!.id, 'update',
    { name: String(f.get('name') || '').trim().slice(0, 120) || u.email, email: u.email, role, club_id: clubId, job_title: jobTitleOf(f), active, access_role_id: roleId, expires_at: expires, password_changed: !!pw });
  // Lokaður notandi er skráður út strax
  if (!active) await run(c.env.DB, 'DELETE FROM sessions WHERE user_id = ?', id);
  return c.redirect('/stjorn/notendur?m=vistad');
});

// ---------- Breytingasaga ----------

app.get('/saga/:table/:id{[0-9]+}', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const table = c.req.param('table');
  const id = parseInt(c.req.param('id'), 10);
  const revs = await all<{ id: number; action: string; created_at: string; who: string | null; data: string }>(c.env.DB,
    'SELECT r.id, r.action, r.created_at, u.email AS who, r.data FROM revisions r LEFT JOIN users u ON u.id = r.user_id WHERE r.entity = ? AND r.entity_id = ? ORDER BY r.id DESC LIMIT 100', table, id);
  const t = contentTypes.find((x) => x.table === table);
  const back = table === 'pages' ? `/stjorn/sidur/${id}` : t ? `/stjorn/${t.key}/${id}` : '/stjorn';
  return page(c, 'Breytingasaga', t?.key ?? 'sidur', (
    <>
      <h1>Breytingasaga</h1>
      <p><a class="back" href={back}><Icon name="chevronLeft" />Til baka</a></p>
      <table class="tbl">
        <thead><tr><th>Hvenær</th><th>Hver</th><th>Aðgerð</th><th>Útgáfa</th><th></th></tr></thead>
        <tbody>{revs.map((r, i) => {
          let d: Record<string, unknown> = {};
          try { d = JSON.parse(r.data); } catch { /* tómt */ }
          return (
            <tr>
              <td>{dateTime(r.created_at)}</td><td>{r.who ?? '—'}</td><td>{actionLabel(r.action)}</td>
              <td><details><summary>{String(d.title ?? d.name ?? 'Skoða')}</summary><div class="rev-preview">{plainText(String(d.body ?? d.description ?? ''), 600)}</div></details></td>
              <td>{i > 0 && r.action !== 'delete' && (
                <form method="post" action={`/stjorn/saga/${r.id}/endurheimta`} data-confirm="Endurheimta þessa útgáfu? Núverandi útgáfa geymist í sögunni.">
                  <button class="btn small ghost">Endurheimta</button>
                </form>
              )}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </>
  ));
});

app.post('/saga/:rev{[0-9]+}/endurheimta', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const rev = await one<{ entity: string; entity_id: number; data: string }>(db, 'SELECT entity, entity_id, data FROM revisions WHERE id = ?', c.req.param('rev'));
  if (!rev) return c.notFound();
  const data = JSON.parse(rev.data) as Record<string, unknown>;
  const allowed = rev.entity === 'pages'
    ? ['title', 'body', 'module', 'in_menu', 'status']
    : contentTypes.find((t) => t.table === rev.entity)?.fields.map((f) => f.name) ?? [];
  const cols = allowed.filter((k) => k in data);
  if (!cols.length) return c.redirect('/stjorn');
  await run(db, `UPDATE ${rev.entity} SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...cols.map((k) => data[k] as never), rev.entity_id);
  await logRevision(db, rev.entity, rev.entity_id, c.get('user')!.id, 'restore', data);
  const t = contentTypes.find((x) => x.table === rev.entity);
  return c.redirect((rev.entity === 'pages' ? `/stjorn/sidur/${rev.entity_id}` : `/stjorn/${t?.key}/${rev.entity_id}`) + '?m=endurheimt');
});

// ---------- HSK met: öll met í einni töflu ----------

// „Skráð met“ sýnir allar línur úr töflunni á vefnum; met skráð í vefumsjón fá tengilinn „Breyta“
// Gilt met í grein, flokki og aldursflokki: sýnt í „Skrá nýtt met“ svo innsláttarvillur sjáist strax
app.get('/met-gild', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const low = (v: string) => v.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('is');
  const event = low(c.req.query('grein') ?? '');
  const catLabel = RECORD_CATEGORIES[c.req.query('flokkur') ?? ''] ?? '';
  const group = low(groupLabel(c.req.query('aldur') ?? ''));
  const self = Number(c.req.query('id') || 0);
  if (!event || !catLabel) return c.json({ status: 'tomt' });
  const all_ = (await catalogueRows(c.env)).filter((r) => !(self && r.entry === self));
  const current = currentRecords(all_);
  const sameEvent = all_.filter((r) => low(r.event) === event);
  if (!sameEvent.length) return c.json({ status: 'ny-grein' });
  const wanted = isSwimEvent(sameEvent[0].event) ? SWIM_CATEGORY : catLabel;
  const sameCat = sameEvent.filter((r) => r.categories.includes(wanted));
  const groupsHere = [...new Set(sameCat.flatMap((r) => r.groups))].sort((a, b) => a.localeCompare(b, 'is', { numeric: true }));
  const combo = sameCat.filter((r) => group ? r.groups.some((g) => low(g) === group) : r.groups.length === 0);
  if (!combo.length) return c.json({ status: 'enginn-flokkur', groups: groupsHere.slice(0, 40) });
  const valid = combo.filter((r) => current.has(r)).map(({ result, athlete, date, place, dateKey }) => ({ result, athlete, date, place, dateKey }));
  return c.json({ status: 'til', current: valid });
});

app.get('/ny-met', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const rows = await catalogueRows(c.env);
  const entries = rows.filter((r) => r.entry).length;
  return page(c, 'HSK met', 'ny-met', (
    <>
      <div class="title-row"><h1>HSK met</h1><a class="btn ghost" href="/stjorn/ny-met/innlestur"><Icon name="upload" />Lesa inn úr Excel</a><a class="btn" href="/stjorn/ny-met/nytt">Skrá met</a></div>
      <nav class="subtabs"><a href="/stjorn/ny-met" class="on">Skráð met</a><a href="/stjorn/met">Metaskrár (Excel)</a></nav>
      <p class="lead">Öll met eins og þau birtast á síðunni <a href="/mot/hsk-met" target="_blank">HSK met</a>. {entries > 0 ? `${entries} met hafa verið skráð hér í vefumsjón og má breyta þeim.` : 'Met sem skráð eru hér birtast strax í töflunni.'} Met úr metaskrám breytast í gegnum metaskrána sjálfa.</p>
      {c.req.query('m') && <div class="flash ok" role="status">{c.req.query('m')}</div>}
      <RecordCatalogue rows={rows} admin />
    </>
  ));
});

// ---------- Almennar efnistegundir ----------

export type RefOption = { id: number; label: string; group?: string; data?: Record<string, string> };

/** Mót og viðburðir til að tengja við: birt atriði síðustu tveggja ára og fram undan, auk þess sem þegar er tengt.
 *  Hverju fylgja heiti, dagsetning og grein svo formið geti fyllt þau út. */
async function eventOptions(db: D1Database, current?: number, onlyMot = false): Promise<RefOption[]> {
  const rows = await all<{ id: number; title: string; starts_at: string; sport: string; kind: string }>(db,
    `SELECT id, title, starts_at, sport, kind FROM events
     WHERE (status = 'published' AND starts_at >= date('now', '-2 years')${onlyMot ? " AND kind = 'mot'" : ''}) OR id = ? ORDER BY starts_at DESC`, current ?? 0);
  const today = new Date().toISOString().slice(0, 10);
  const opt = (r: typeof rows[number], group: string): RefOption => ({
    id: r.id, group, label: `${dateLong(r.starts_at)} – ${r.title}${r.kind === 'vidburdur' ? ' (viðburður)' : ''}`,
    data: { title: r.title, date: r.starts_at.slice(0, 10), sport: r.sport || '' },
  });
  // Liðin mót fyrst (nýjast efst), svo það sem er fram undan (næst efst)
  return [
    ...rows.filter((r) => r.starts_at.slice(0, 10) <= today).map((r) => opt(r, onlyMot ? 'Liðin mót' : 'Liðin mót og viðburðir')),
    ...rows.filter((r) => r.starts_at.slice(0, 10) > today).reverse().map((r) => opt(r, 'Fram undan')),
  ];
}

async function refOptions(c: Context<AppEnv>, t: ContentType, row?: Partial<Row> | null) {
  const db = c.env.DB;
  const need = new Set(t.fields.map((f) => f.type));
  return {
    // Nefndir og ráð HSK fyrst (oftast boða þær til móta), síðan aðildarfélög. Nefnd er vistuð í committee_id.
    club: need.has('club') ? [
      ...(await all<{ id: number; name: string }>(db, 'SELECT id, name FROM committees ORDER BY sort, name')).map((r) => ({ id: 'n:' + r.id, label: r.name, group: 'Nefndir og ráð HSK' })),
      ...(await all<{ id: number; name: string }>(db, 'SELECT id, name FROM clubs ORDER BY name')).map((r) => ({ id: r.id, label: r.name, group: 'Aðildarfélög' })),
    ] : [],
    clubname: need.has('clubname') ? (await all<{ id: number; name: string }>(db, 'SELECT id, name FROM clubs ORDER BY name')).map((r) => ({ id: r.id, label: r.name })) : [],
    event: need.has('event') ? await eventOptions(db, Number(row?.event_id) || undefined, t.key === 'urslit') : [],
    album: need.has('album') ? (await all<{ id: number; title: string; date: string }>(db, 'SELECT id, title, date FROM albums ORDER BY date DESC LIMIT 300')).map((r) => ({ id: r.id, label: `${dateLong(r.date)} – ${r.title}` })) : [],
    ...(need.has('suggest') ? await recordSuggestions(db) : {}),
  };
}

/** Valkostir við skráningu nýrra meta: greinar og aldursflokkar í flokkuðum fellilistum, staðir sem tillögur */
async function recordSuggestions(db: D1Database) {
  const added = await all<{ event: string; age_group: string; place: string }>(db, 'SELECT event, age_group, place FROM record_entries');
  const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'is', { numeric: true }));
  // Greinar með samræmdum heitum (eins og í metaskránni), flokkaðar; greinar sem passa engum flokki fara undir „Annað …“
  const events = uniq([...archivedRecords.map((r) => r.event), ...added.map((r) => r.event)].map(canonicalEvent))
    .map((label) => ({ label, group: eventGroup(label) }))
    .filter((o) => o.group !== 'Aðrar greinar')
    .sort((a, b) => EVENT_GROUP_ORDER.indexOf(a.group) - EVENT_GROUP_ORDER.indexOf(b.group));
  return {
    record_events: events.map((o, id) => ({ id, label: o.label, group: o.group })),
    record_groups: AGE_GROUPS.flatMap((g) => g.items.map((label) => ({ label, group: g.group }))).map((o, id) => ({ id, ...o })),
    record_places: uniq([...archivedRecords.map((r) => r.place), ...added.map((r) => r.place)]).map((label, id) => ({ id, label })),
  };
}

function visibleFields(t: ContentType, user: User): Field[] {
  return t.fields.filter((f) => isStaff(user) || !f.staffOnly);
}

/** Má notandinn skoða / breyta þessari færslu? */
function canEdit(t: ContentType, user: User, row: Row | null): boolean {
  if (isStaff(user)) return true;
  // Félagsaðgangur án félags (t.d. eftir að félagi var eytt) á ekkert efni; null === null má ekki teljast eign
  if (user.club_id == null) return false;
  if (t.clubOwnRecord) return !!row && row.id === user.club_id;
  if (!t.clubSubmit) return false;
  if (!row) return true; // nýtt innsent efni
  return row.club_id === user.club_id && row.status !== 'published';
}

// ---------- Forskoðun ----------
// „Forskoða“ í ritli sendir formið hingað (nýr flipi). Ekkert er vistað í efnið sjálft: gildin eru geymd í previews
// í sólarhring og opinbera síðan sýnir þau með borða, aðeins þeim sem bjó forskoðunina til.
const PREVIEW_TABLES = ['news', 'events', 'results', 'clubs', 'albums'];
async function startPreview(c: Context<AppEnv>, tbl: string, rowId: number | null, data: Record<string, unknown>, url: string, editUrl: string) {
  const token = crypto.randomUUID().replace(/-/g, '');
  await run(c.env.DB, "DELETE FROM previews WHERE created_at < datetime('now', '-1 day')");
  await run(c.env.DB, 'INSERT INTO previews (token, user_id, tbl, row_id, data, edit_url) VALUES (?, ?, ?, ?, ?, ?)', token, c.get('user')!.id, tbl, rowId, JSON.stringify(data), editUrl);
  return c.redirect(`${url}${url.includes('?') ? '&' : '?'}forskodun=${token}`);
}
app.post('/sidur/forskodun', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const f = await c.req.formData();
  const id = Number(c.req.query('id')) || null;
  const title = String(f.get('title') || '').trim() || 'Síða án titils';
  const parentId = f.get('parent_id') ? parseInt(String(f.get('parent_id')), 10) : null;
  const parent = parentId ? await one<{ id: number; path: string }>(c.env.DB, 'SELECT id, path FROM pages WHERE id = ?', parentId) : null;
  const slug = slugify(String(f.get('slug') || '') || title) || 'forskodun';
  const path = parent ? `${parent.path}/${slug}` : slug;
  const data = { title, slug, path, parent_id: parent?.id ?? null, module: String(f.get('module') || ''), body: sanitizeHtml(String(f.get('body') || '')) };
  return startPreview(c, 'pages', id, data, '/' + path.split('/').map(encodeURIComponent).join('/'), id ? `/stjorn/sidur/${id}` : '');
});
app.post('/:type/forskodun', async (c) => {
  const t = getType(c.req.param('type'));
  if (!t || !t.publicUrl || !PREVIEW_TABLES.includes(t.table)) return c.notFound();
  const user = c.get('user')!;
  const id = Number(c.req.query('id')) || null;
  const existing = id ? await one<Row>(c.env.DB, `SELECT * FROM ${t.table} WHERE id = ?`, id) : null;
  if ((id && !existing) || !canEdit(t, user, existing)) return c.text('Þú hefur ekki aðgang að þessu.', 403);
  const data = readFields(t, user, await c.req.formData());
  if (!data[t.titleField]) data[t.titleField] = `${t.singular[0].toUpperCase()}${t.singular.slice(1)} án heitis`;
  if (t.table === 'results' && typeof data.body === 'string') data.body = preToTables(stripKennitolur(data.body));
  const url = t.publicUrl({ ...existing, ...data, id: id ?? 0, slug: existing?.slug || 'forskodun' } as Row);
  return startPreview(c, t.table, id, data, url, id ? `/stjorn/${t.key}/${id}` : '');
});

app.get('/:type', async (c) => {
  const t = getType(c.req.param('type'));
  if (!t) return c.notFound();
  const user = c.get('user')!;
  if (!isStaff(user)) {
    if (t.clubOwnRecord) return c.redirect(`/stjorn/${t.key}/${user.club_id ?? 0}`);
    if (!t.clubSubmit) return c.text('Þú hefur ekki aðgang að þessu.', 403);
  }
  const q = (c.req.query('q') || '').trim();
  const status = c.req.query('stada') || '';
  const pageNo = Math.max(1, parseInt(c.req.query('s') || '1', 10) || 1);
  const where: string[] = [];
  const params: unknown[] = [];
  if (q) { where.push('(' + t.searchFields.map((f) => `${f} LIKE ?`).join(' OR ') + ')'); t.searchFields.forEach(() => params.push(`%${q}%`)); }
  // Tvítekningar sem voru faldar við flutning af gamla vefnum sjást aðeins ef beðið er um þær
  const DUP = "(status = 'draft' AND (review_note LIKE 'Tvískráð%' OR review_note LIKE 'Tvítekin%'))";
  if (status === 'tvitekid' && t.status) where.push(DUP);
  else if (status && t.status) { where.push('status = ?'); params.push(status); }
  if (status !== 'tvitekid' && t.status && (t.table === 'events' || t.table === 'news')) where.push('NOT ' + DUP);
  if (!isStaff(user)) { where.push('club_id = ?'); params.push(user.club_id ?? 0); }
  // Síur (t.d. flokkur og ár á HSK met): valkostir úr skilgreiningu reitsins eða gildum sem eru til í töflunni
  const filterVals: Record<string, string> = {};
  const filterOpts: Record<string, [string, string][]> = {};
  for (const fl of t.filters ?? []) {
    const def = t.fields.find((f) => f.name === fl.field);
    const present = (await all<{ v: string }>(c.env.DB, `SELECT DISTINCT ${fl.field} AS v FROM ${t.table} WHERE ${fl.field} IS NOT NULL AND ${fl.field} <> '' ORDER BY ${fl.field} ${fl.field === 'year' ? 'DESC' : ''}`)).map((r) => String(r.v));
    filterOpts[fl.field] = present.map((v) => [v, def?.options?.[v] ?? v]);
    const val = c.req.query(fl.field) ?? '';
    if (val && present.includes(val)) { filterVals[fl.field] = val; where.push(`${fl.field} = ?`); params.push(val); }
  }
  // Dráttarröðun: aðeins þegar allur listinn sést (engin leit eða sía)
  const dragging = !!t.dragSort && !q && !Object.keys(filterVals).length && pageNo === 1;
  const per = dragging ? 1000 : t.perPage ?? 50;
  const rows = await all<Row>(c.env.DB, `SELECT * FROM ${t.table} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${t.order} LIMIT ? OFFSET ?`, ...params, per + 1, (pageNo - 1) * per);
  const fmt = (col: ContentType['listColumns'][number], r: Row): Child => {
    const v = r[col.field];
    if (col.format === 'status') return <StatusPill status={String(v)} />;
    if (col.format === 'date') return v ? dateLong(String(v)) : '—';
    if (col.format === 'datetime') return v ? dateTime(String(v)) : '—';
    if (col.format === 'option') return t.fields.find((f) => f.name === col.field)?.options?.[String(v)] ?? String(v ?? '');
    return String(v ?? '');
  };
  const qs = (extra: Record<string, string>) => '?' + new URLSearchParams({ ...(q ? { q } : {}), ...(status ? { stada: status } : {}), ...filterVals, ...extra });
  return page(c, t.label, t.key, (
    <>
      {(t.key === 'ny-met' || t.key === 'met') ? (
        // HSK met: stök met og metaskrár (Excel) á einum stað, með flipum
        <>
          <div class="title-row"><h1>HSK met</h1>{t.key === 'ny-met' && <a class="btn ghost" href="/stjorn/ny-met/innlestur"><Icon name="upload" />Lesa inn úr Excel</a>}<a class="btn" href={`/stjorn/${t.key}/nytt`}>{t.key === 'ny-met' ? 'Skrá nýtt met' : 'Hlaða inn metaskrá'}</a></div>
          <nav class="subtabs"><a href="/stjorn/ny-met" class={t.key === 'ny-met' ? 'on' : ''}>Skráð met</a><a href="/stjorn/met" class={t.key === 'met' ? 'on' : ''}>Metaskrár (Excel)</a></nav>
          <p class="lead">{t.key === 'ny-met' ? 'Stök met sem skráð eru hér birtast strax í töflunni á síðunni HSK met.' : 'Heilar metaskrár í Excel. Metin í þeim birtast í sömu töflu á síðunni HSK met.'}</p>
          {c.req.query('m') && <div class="flash ok" role="status">{c.req.query('m')}</div>}
        </>
      ) : (t.key === 'styrktaradilar' || t.key === 'auglysingar') ? (
        // Styrktaraðilar og auglýsingar: ein síða í vefumsjón með flipum; aðskilið á vefnum
        <>
          <div class="title-row"><h1>Styrktaraðilar og auglýsingar</h1><a class="btn" href={`/stjorn/${t.key}/nytt`}>{t.key === 'styrktaradilar' ? 'Skrá styrktaraðila' : 'Skrá auglýsingu'}</a></div>
          {(masterView(c) || (await featureFlags(c.env.DB)).auglysingar) && <nav class="subtabs"><a href="/stjorn/styrktaradilar" class={t.key === 'styrktaradilar' ? 'on' : ''}>Styrktaraðilar</a><a href="/stjorn/auglysingar" class={t.key === 'auglysingar' ? 'on' : ''}>Auglýsingar</a></nav>}
          <p class="lead">{t.key === 'styrktaradilar'
            ? 'Merki birtast neðst á öllum síðum vefsins, í þeirri röð sem hér er: styrktaraðilar stærri efst og samstarfsaðilar minni fyrir neðan.'
            : 'Auglýsingar birtast í auglýsingaplássum á forsíðunni. Veldu pláss og hladdu upp mynd í stærðinni sem plássið gefur upp.'}</p>
        </>
      ) : t.key === 'myndasofn' ? (
        <>
          <div class="title-row"><h1>Myndir og skjöl</h1><a class="btn" href="/stjorn/myndasofn/nytt">Skrá albúm</a></div>
          <MediaTabs user={user} on="myndasofn" />
        </>
      ) : (
        <div class="title-row"><h1>{t.label}</h1><a class="btn" href={`/stjorn/${t.key}/nytt`}>{isStaff(user) ? `Skrá ${t.singular}` : `Senda inn ${t.singular}`}</a></div>
      )}
      <form method="get" class="toolbar filter-bar" role="search">
        <div class="fb-field"><label for="tb-q">Leit</label><input id="tb-q" name="q" type="search" value={q} placeholder="Heiti eða texti" /></div>
        {(t.filters ?? []).map((fl) => (
          <div class="fb-field"><label for={'tb-' + fl.field}>{fl.label}</label>
            <select id={'tb-' + fl.field} name={fl.field} data-autosubmit>
              <option value="">{fl.all ?? 'Allt'}</option>
              {filterOpts[fl.field].map(([v, l]) => <option value={v} selected={filterVals[fl.field] === v}>{l}</option>)}
            </select>
          </div>
        ))}
        {t.status && (
          <div class="fb-field"><label for="tb-stada">Staða</label>
            <select id="tb-stada" name="stada" data-autosubmit>
              <option value="">Allar stöður</option>
              {Object.entries(STATUS_LABELS).map(([k, l]) => <option value={k} selected={k === status}>{l}</option>)}
              {(t.table === 'events' || t.table === 'news') && <option value="tvitekid" selected={status === 'tvitekid'}>Tvítekið (falið)</option>}
            </select>
          </div>
        )}
        <button class="btn small">Leita</button>
      </form>
      {dragging && <p class="muted small sort-hint">Dragðu línu í handfanginu <Icon name="grip" /> til að breyta röðinni, eða notaðu örvarnar. Röðin vistast strax og birtist eins á vefnum. <span role="status" data-sort-status></span></p>}
      {(dragging && t.groupBy ? Object.entries(t.groupLabels ?? {}).map(([g, label]) => [label, rows.filter((r) => String(r[t.groupBy!] ?? '') === g)] as const) : [[null, rows.slice(0, per)] as const]).map(([label, list]) => (<>
      {label && <h2>{label}</h2>}
      <table class="tbl">
        <thead><tr>{dragging && <th class="drag-col"><span class="sr">Röð</span></th>}{t.listColumns.map((col) => <th>{col.label}</th>)}</tr></thead>
        <tbody data-sortable={dragging ? `/stjorn/${t.key}/rod` : undefined}>
          {list.map((r) => (
            <tr data-id={dragging ? String(r.id) : undefined} draggable={dragging ? 'true' : undefined}>
              {dragging && <td class="drag-col"><span class="drag-handle" title="Dragðu til að raða" aria-hidden="true"><Icon name="grip" /></span>
                <button type="button" class="icon-btn" data-move="-1" title="Færa upp" aria-label={`Færa ${String(r[t.titleField] ?? '')} upp`}><Icon name="chevronUp" /></button>
                <button type="button" class="icon-btn" data-move="1" title="Færa niður" aria-label={`Færa ${String(r[t.titleField] ?? '')} niður`}><Icon name="chevronDown" /></button></td>}
              {t.listColumns.map((col, i) => <td>{i === 0 ? <a href={`/stjorn/${t.key}/${r.id}`}><strong>{fmt(col, r)}</strong></a> : fmt(col, r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {label && list.length === 0 && <p class="muted">Enginn skráður.</p>}
      </>))}
      {rows.length === 0 && <p class="muted">Ekkert fannst.</p>}
      <nav class="pager">
        {pageNo > 1 ? <a href={qs({ s: String(pageNo - 1) })}><Icon name="chevronLeft" />Fyrri</a> : <span></span>}
        <span>Síða {pageNo}</span>
        {rows.length > per ? <a href={qs({ s: String(pageNo + 1) })}>Næsta<Icon name="chevronRight" /></a> : <span></span>}
      </nav>
    </>
  ));
});

// Ný röð úr dráttarröðun: listi af auðkennum í réttri röð → sort 1, 2, 3 …
app.post('/:type/rod', async (c) => {
  const t = getType(c.req.param('type'));
  if (!t || !t.dragSort) return c.notFound();
  const deny = staffOnly(c); if (deny) return deny;
  const body = await c.req.json<{ ids?: unknown[] }>().catch(() => ({ ids: [] as unknown[] }));
  const ids = (body.ids ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) return c.json({ error: 'Engin röð' }, 400);
  await c.env.DB.batch(ids.map((id, i) => c.env.DB.prepare(`UPDATE ${t.table} SET sort = ? WHERE id = ?`).bind(i + 1, id)));
  return c.json({ ok: true });
});

async function editForm(c: Context<AppEnv>, t: ContentType, row: Partial<Row> | null, error?: string) {
  const user = c.get('user')!;
  const opts = await refOptions(c, t, row);
  const isNew = !row?.id;
  const status = String(row?.status ?? '');
  const title = isNew ? (isStaff(user) ? `Skrá ${t.singular}` : `Senda inn ${t.singular}`) : String(row![t.titleField] ?? '');
  const photos = t.table === 'albums' && row?.id ? await all<{ id: number; src: string; caption: string; sort: number }>(c.env.DB, 'SELECT * FROM photos WHERE album_id = ? ORDER BY sort, id', row.id) : [];
  // Önnur albúm sem hægt er að færa myndir í, flokkuð eftir ári
  const otherAlbums = t.table === 'albums' && row?.id ? await all<{ id: number; title: string; date: string | null }>(c.env.DB, 'SELECT id, title, date FROM albums WHERE id <> ? ORDER BY date DESC, id DESC', row.id) : [];
  // Albúm næst í tíma: birtast sem reitir sem hægt er að draga myndir á
  const nearAlbums = (() => {
    const d = String(row?.date ?? '');
    const t0 = d ? Date.parse(d.slice(0, 10)) : NaN;
    if (!Number.isFinite(t0)) return otherAlbums.slice(0, 8);
    return [...otherAlbums].filter((a) => a.date).sort((a, b) => Math.abs(Date.parse(a.date!.slice(0, 10)) - t0) - Math.abs(Date.parse(b.date!.slice(0, 10)) - t0)).slice(0, 8);
  })();
  const isPending = status === 'pending';
  const entries = t.table === 'results' && row?.id ? await all<EntryRow>(c.env.DB, 'SELECT * FROM result_entries WHERE result_id = ? ORDER BY sort', row.id) : [];
  const recordSource = t.table === 'records' ? String(row?.file ?? '') : '';
  const recordKey = uploadedRecordKey(recordSource);
  const readyFile = recordKey && await c.env.MEDIA.head(recordKey) ? recordSource : undefined;
  // Fyrri stjórnar- og nefndarmenn (hlutverk sem urðu óvirk þegar stjórnin eða nefndin var vistuð)
  const boardCol = t.key === 'felog' ? 'club_id' : t.key === 'nefndir' ? 'committee_id' : '';
  const formerBoard = boardCol && row?.id && isStaff(user) ? await all<PersonRole & { name: string }>(c.env.DB,
    `SELECT ${ROLE_COLS.split(', ').map((x) => 'r.' + x).join(', ')}, p.name FROM person_roles r JOIN persons p ON p.id = r.person_id
     WHERE r.${boardCol} = ? AND r.current = 0 AND r.ended_at IS NOT NULL ORDER BY r.ended_at DESC LIMIT 50`, row.id) : [];
  return page(c, title, t.key, (
    <>
      <div class="title-row">
        <h1>{title}</h1>
        {t.status && !isNew && <StatusPill status={status} />}
        {!isNew && t.publicUrl && (!t.status || status === 'published') && <a class="btn ghost" href={t.publicUrl(row as Row)} target="_blank">Skoða á vef</a>}
      </div>
      {t.key === 'felog' && !isNew && (
        <nav class="subtabs"><a href={`/stjorn/felog/${row!.id}`} class="on" aria-current="page">Upplýsingar og stjórn</a><a href={`/stjorn/felog/${row!.id}/skil`}>Skil</a><a href={`/stjorn/felog/${row!.id}/thing`}>Héraðsþing</a></nav>
      )}
      {row?.review_note && status === 'rejected' && <div class="flash err" role="status">Athugasemd frá HSK: {String(row.review_note)}</div>}
      {isPending && user.role === 'admin' && (
        <section class="panel attention">
          <h2>Bíður samþykktar</h2>
          <p>Farðu yfir efnið, lagaðu ef þarf og vistaðu, og samþykktu svo eða hafnaðu.</p>
          <div class="approve-row">
            <form method="post" action={`/stjorn/${t.key}/${row!.id}/samthykkja`}><button class="btn">Samþykkja og birta</button></form>
            <form method="post" action={`/stjorn/${t.key}/${row!.id}/hafna`} class="reject-form">
              <input name="note" placeholder="Ástæða (send til sendanda)" aria-label="Ástæða höfnunar" />
              <button class="btn ghost">Hafna</button>
            </form>
          </div>
        </section>
      )}
      <form method="post" action={isNew ? `/stjorn/${t.key}/nytt` : `/stjorn/${t.key}/${row!.id}`} class="edit-form"
        data-record-import={t.table === 'records' ? asset('/js/record-import.js') : undefined} data-record-ready={readyFile}
        enctype={t.table === 'records' ? 'multipart/form-data' : undefined}>
        <div class="form-grid">
          {t.slug && isStaff(user) && !isNew && (
            <div class="field"><label for="f_slug">Slóð</label><input id="f_slug" name="slug" value={String(row?.slug ?? '')} /></div>
          )}
          {(() => {
            // Millifyrirsagnir: fyrirsögn falins reits (t.d. nafn félags hjá félagsaðgangi) færist á næsta sýnilega reit
            const shown = new Set(visibleFields(t, user));
            let pending: { title: string; help?: string } | null = null;
            return t.fields.map((f) => {
              if (f.section) pending = { title: f.section, help: f.sectionHelp };
              if (!shown.has(f)) return null;
              const head = pending; pending = null;
              return <>
                {head && <div class="form-section" id={`hluti-${f.name}`}><h2>{head.title}</h2>{head.help && <p class="help">{head.help}</p>}</div>}
                <FieldInput f={f} {...clubValue(f, row)} options={f.type === 'suggest' && f.suggest ? (opts as Record<string, { id: number; label: string; group?: string }[]>)[f.suggest] : opts[f.type as 'club' | 'clubname' | 'event' | 'album']} />
                {/* Tengiliður af gamla vefnum: aðeins til samanburðar við stjórnina, birtist ekki á vefnum */}
                {t.table === 'clubs' && f.type === 'board' && isStaff(user) && row?.contact_name && (
                  <div class="field wide"><span class="field-label">Tengiliður af gamla vefnum</span><p class="muted">{String(row.contact_name)}</p><small class="help">Til samanburðar við stjórnina hér fyrir ofan. Birtist ekki á vefnum og er ekki uppfærður lengur.</small></div>
                )}
              </>;
            });
          })()}
        </div>
        {t.fields.some((f) => f.personSearch) && <script src={asset('/js/einstaklingar.js')} defer></script>}
        {t.table === 'records' && <><input type="hidden" name="record_sheets" /><p role="status" data-record-status hidden></p></>}
        <div class="form-actions">
          {isStaff(user) ? (
            t.status ? (
              <>
                <button class="btn" name="status" value="published">{status === 'published' ? 'Vista' : 'Birta'}</button>
                <button class="btn ghost" name="status" value="draft">{status === 'published' ? 'Taka úr birtingu' : 'Vista sem drög'}</button>
              </>
            ) : <button class="btn">Vista</button>
          ) : t.clubOwnRecord ? <button class="btn">Vista</button> : (
            <>
              <button class="btn" name="status" value="pending">Senda til samþykktar</button>
              <button class="btn ghost" name="status" value="draft">Vista sem drög</button>
            </>
          )}
          {t.publicUrl && PREVIEW_TABLES.includes(t.table) && (t.table !== 'clubs' || !isNew) && (
            <button class="btn ghost" data-preview formaction={`/stjorn/${t.key}/forskodun${isNew ? '' : `?id=${row!.id}`}`} formtarget="_blank" formnovalidate><Icon name="eye" />Forskoða</button>
          )}
          {!isNew && isStaff(user) && <a class="btn ghost" href={`/stjorn/saga/${t.table}/${row!.id}`}>Breytingasaga</a>}
          <a class="btn ghost cancel" href={isStaff(user) || !t.clubOwnRecord ? `/stjorn/${t.key}` : '/stjorn'} data-back>Hætta við</a>
        </div>
      </form>
      {formerBoard.length > 0 && (
        <section class="panel">
          <h2>{t.key === 'felog' ? 'Fyrri stjórnarmenn' : 'Fyrri nefndarmenn'}</h2>
          <p class="help">Fólk sem hefur verið tekið úr {t.key === 'felog' ? 'stjórninni' : 'nefndinni'}. Hlutverkið er merkt óvirkt í <a href="/stjorn/einstaklingar">Einstaklingaskrá</a> og sagan heldur sér.</p>
          <table class="tbl" data-no-cards>
            <thead><tr><th>Nafn</th><th>Hlutverk</th><th>Tímabil</th></tr></thead>
            <tbody>{formerBoard.map((r) => <tr><td><a href={`/stjorn/einstaklingar/${r.person_id}`}>{r.name}</a></td><td>{r.role}</td><td>{rolePeriod(r)}</td></tr>)}</tbody>
          </table>
        </section>
      )}
      {t.table === 'results' && row?.id && <EntriesPanel entries={entries} admin={user.role === 'admin'} />}
      {t.table === 'albums' && row?.id && (
        <section class="panel">
          <h2>Myndir í albúminu ({photos.length})</h2>
          {c.req.query('m') === 'fluttar' && c.req.query('til') && (
            <p class="moved-note">{c.req.query('n')} {c.req.query('n') === '1' ? 'mynd var færð' : 'myndir voru færðar'}. <a href={`/stjorn/myndasofn/${parseInt(c.req.query('til') ?? '0', 10)}`}>Opna albúmið sem þær fóru í</a></p>
          )}
          <div class="upload-drop" data-album={String(row.id)}>
            <p><strong>Dragðu myndir hingað</strong> eða <label class="linklike">veldu myndir<input type="file" accept="image/*" multiple hidden /></label>. Hægt er að velja margar í einu. Myndir eru minnkaðar sjálfkrafa.</p>
            <progress hidden max="100" value="0"></progress>
          </div>
          {photos.length > 0 && (
            <form method="post" action={`/stjorn/myndasofn/${row.id}/myndir`}>
              <div class="photo-grid">
                {photos.map((p, i) => (
                  <figure draggable="true" data-pid={String(p.id)}>
                    <img src={p.src} alt="" loading="lazy" draggable="false" />
                    <input type="hidden" name="id" value={String(p.id)} />
                    <div class="photo-fields">
                      <input class="photo-caption" name={`caption_${p.id}`} value={p.caption} placeholder="Myndatexti" aria-label={`Myndatexti myndar ${i + 1}`} />
                      <div class="photo-tools">
                        <label class="photo-order">Röð <input name={`sort_${p.id}`} type="number" step="any" value={String(i + 1)} aria-label={`Röð myndar ${i + 1}`} /></label>
                        <label class="check small"><input type="checkbox" name={`move_${p.id}`} value="1" data-move-pick /> Færa</label>
                        <label class="check small"><input type="checkbox" name={`delete_${p.id}`} value="1" /> Eyða</label>
                      </div>
                    </div>
                  </figure>
                ))}
              </div>
              <p class="help" data-reorder-hint hidden>Röðinni hefur verið breytt. Smelltu á „Vista myndatexta og röð“ til að vista hana.</p>
              <div class="form-actions"><button class="btn">Vista myndatexta og röð</button></div>
              <div class="move-bar" data-move-bar>
                <h3>Færa myndir í annað albúm</h3>
                <p class="help">Dragðu mynd á albúm hér fyrir neðan, eða hakaðu við „Færa“ á myndunum, veldu albúm og smelltu á Færa. Ef dregin mynd er hökuð fara allar hakaðar myndir með. Myndirnar bætast aftast í hitt albúmið.</p>
                {nearAlbums.length > 0 && (
                  <ul class="move-targets" aria-label="Albúm næst í tíma">
                    {nearAlbums.map((a) => <li data-drop-album={String(a.id)}><strong>{a.title}</strong><span>{a.date ? dateLong(a.date) : ''}</span></li>)}
                  </ul>
                )}
                <div class="move-row">
                  <label class="sr-only" for="move_to">Albúm</label>
                  <select id="move_to" name="move_to">
                    <option value="">Veldu albúm …</option>
                    {[...new Set(otherAlbums.map((a) => (a.date ?? '').slice(0, 4) || 'Án ártals'))].map((y) => (
                      <optgroup label={y}>{otherAlbums.filter((a) => ((a.date ?? '').slice(0, 4) || 'Án ártals') === y).map((a) => <option value={String(a.id)}>{a.title}</option>)}</optgroup>
                    ))}
                  </select>
                  <button class="btn ghost" name="action" value="move" data-move-btn>Færa valdar myndir</button>
                  <span class="muted small" data-move-count></span>
                </div>
              </div>
            </form>
          )}
        </section>
      )}
      {!isNew && isStaff(user) && (
        <form method="post" action={`/stjorn/${t.key}/${row!.id}/eyda`} class="danger-zone" data-confirm={`Eyða þessu (${t.singular})? Afrit geymist í breytingasögu.`}>
          <button class="btn danger small">Eyða</button>
        </form>
      )}
    </>
  ), { error });
}

app.get('/:type/nytt', async (c) => {
  const t = getType(c.req.param('type'));
  if (!t) return c.notFound();
  const user = c.get('user')!;
  if (!canEdit(t, user, null) || (t.clubOwnRecord && !isStaff(user))) return c.text('Þú hefur ekki aðgang að þessu.', 403);
  const defaults: Partial<Row> = {};
  for (const f of t.fields) if (f.type === 'select' && f.options) defaults[f.name] = Object.keys(f.options)[0];
  if (t.dateField === 'date') defaults.date = new Date().toISOString().slice(0, 10);
  // Höfundur: sá sem er innskráður, en má breyta (t.d. ef annar skrifaði fréttina)
  if (t.fields.some((f) => f.name === 'author')) defaults.author = (c.get('realUser') ?? user).name || user.email.split('@')[0];
  return editForm(c, t, defaults);
});

app.get('/:type/:id{[0-9]+}', async (c) => {
  const t = getType(c.req.param('type'));
  if (!t) return c.notFound();
  const row = await one<Row>(c.env.DB, `SELECT * FROM ${t.table} WHERE id = ?`, c.req.param('id'));
  const user = c.get('user')!;
  if (!row) return t.clubOwnRecord && !isStaff(user) ? c.text('Aðgangurinn þinn er ekki tengdur við félag. Hafðu samband við HSK.', 404) : c.notFound();
  if (!canEdit(t, user, row)) {
    if (!isStaff(user) && user.club_id != null && row.club_id === user.club_id) return editFormReadOnly(c, t, row);
    return c.text('Þú hefur ekki aðgang að þessu.', 403);
  }
  return editForm(c, t, row);
});

type EntryRow = { kind: string; heading: string; place: number | null; name: string; name_key: string; partner: string; club: string; club_id: number | null; perf: string; born: number | null };

// Línur sem lesnar voru úr úrslitunum: starfsfólk sér hvað birtist á keppanda- og félagssíðum
const EntriesPanel = ({ entries, admin }: { entries: EntryRow[]; admin: boolean }) => {
  const people = entries.filter((e) => e.kind === 'person');
  const teams = entries.filter((e) => e.kind !== 'person');
  return (
    <section class="panel entries-panel">
      <h2>Keppendur og lið úr úrslitunum</h2>
      <p class="help">Þegar úrslitin eru vistuð eru þau lesin í línur: nafn, félag, sæti og árangur. Línurnar birtast á síðu hvers keppanda og félags.
        Ef eitthvað er rangt lesið er best að laga töfluna í úrslitunum sjálfum og vista aftur.</p>
      <p><strong>{people.length}</strong> línur keppenda (<strong>{new Set(people.map((e) => e.name_key)).size}</strong> nöfn) · <strong>{teams.length}</strong> línur liða og leikja
        {entries.length > 0 && <> · {entries.filter((e) => e.club_id).length} tengdar aðildarfélagi</>}</p>
      {entries.length > 0 && (
        <details>
          <summary>Sýna línurnar</summary>
          <div class="record-table-scroll">
            <table class="tbl entries-table">
              <thead><tr><th>Grein / flokkur</th><th>Sæti</th><th>Nafn</th><th>Félag</th><th>Árangur</th></tr></thead>
              <tbody>{entries.slice(0, 400).map((e) => (
                <tr><td>{e.heading}</td><td>{e.place ?? ''}</td>
                  <td>{e.kind === 'person' ? <a href={`/mot/keppendur/${e.name_key}`} target="_blank">{e.name}</a> : e.name}{e.born ? ` (${e.born})` : ''}{e.partner && e.kind === 'person' ? ` · með ${e.partner}` : ''}</td>
                  <td>{e.club}{e.club && !e.club_id && e.kind === 'person' ? <span class="muted" title="Ekki tengt aðildarfélagi"> ·</span> : ''}</td><td>{e.perf}</td></tr>
              ))}</tbody>
            </table>
          </div>
          {entries.length > 400 && <p class="help">Sýndar eru fyrstu 400 línurnar af {entries.length}.</p>}
        </details>
      )}
      {admin && <form method="post" action="/stjorn/urslit/lesa-oll" class="inline-form"><button class="btn ghost small" data-confirm-btn="Lesa öll úrslit upp á nýtt? Það tekur smá stund.">Lesa öll úrslit upp á nýtt</button></form>}
    </section>
  );
};

// Les öll úrslit upp á nýtt í skömmtum (t.d. eftir að lesarinn hefur verið bættur)
app.post('/urslit/lesa-oll', async (c) => {
  const deny = adminOnly(c); if (deny) return deny;
  const from = parseInt(c.req.query('fra') ?? '0', 10) || 0;
  const ids = await all<{ id: number }>(c.env.DB, 'SELECT id FROM results WHERE id > ? ORDER BY id LIMIT 20', from);
  let n = 0;
  for (const { id } of ids) n += await refreshEntries(c.env.DB, id);
  const last = ids.length ? ids[ids.length - 1].id : from;
  const left = (await one<{ n: number }>(c.env.DB, 'SELECT count(*) AS n FROM results WHERE id > ?', last))?.n ?? 0;
  if (!left) {
    const total = (await one<{ n: number }>(c.env.DB, 'SELECT count(*) AS n FROM result_entries'))?.n ?? 0;
    return c.redirect(`/stjorn/urslit?m=lesin&n=${total}`);
  }
  return page(c, 'Les úrslit', 'urslit', (
    <>
      <h1>Les úrslit…</h1>
      <p>{left} úrslit eftir. Síðan heldur sjálfkrafa áfram.</p>
      <form method="post" action={`/stjorn/urslit/lesa-oll?fra=${last}`} data-autosubmit><button class="btn">Halda áfram</button></form>
    </>
  ));
});

async function editFormReadOnly(c: Context<AppEnv>, t: ContentType, row: Row) {
  return page(c, String(row[t.titleField]), t.key, (
    <>
      <div class="title-row"><h1>{String(row[t.titleField])}</h1><StatusPill status={String(row.status)} /></div>
      <p>Þetta efni hefur verið birt. Hafðu samband við skrifstofu HSK ef breyta þarf því.</p>
      {t.publicUrl && <p><a class="btn" href={t.publicUrl(row)} target="_blank">Skoða á vef</a></p>}
    </>
  ));
}

// Línur stjórnar/starfsfólks úr formi: tómar línur hverfa, raðað eftir stöðu (Formaður fyrst o.s.frv.)
function boardFromForm(f: FormData, roleList: string[]): string {
  const col = (n: string) => f.getAll(n).map((x) => String(x).trim().slice(0, 200));
  const roles = col('board_role'), others = col('board_role_other'), names = col('board_name'), addr = col('board_address'), phones = col('board_phone'), emails = col('board_email');
  const rank = (r: string) => { const i = roleList.indexOf(r); return i < 0 ? roleList.length : i; };
  const members = names.map((name, i) => ({ role: roles[i] === '__annad' ? (others[i] || 'Annað') : (roles[i] || roleList[0]), name, address: addr[i] ?? '', phone: phones[i] ?? '', email: emails[i] ?? '' }))
    .filter((m) => m.name).map((m, i) => ({ m, i })).sort((a, b) => rank(a.m.role) - rank(b.m.role) || a.i - b.i).map(({ m }) => m);
  return JSON.stringify(members);
}

/** Gildi í fellilista mótshaldara: nefnd („n:id“), félag (id), „hsk“ eða „Annað“ með texta úr otherField */
function clubValue(f: Field, row?: Partial<Row> | null): { value: unknown; otherText?: string } {
  if (f.type !== 'club') return { value: row?.[f.name] };
  if (row?.committee_id) return { value: 'n:' + row.committee_id };
  if (row?.[f.name]) return { value: row[f.name] };
  const text = f.otherField ? String(row?.[f.otherField] ?? '').trim() : '';
  if (!text) return { value: '' };
  return /^HSK$/i.test(text) ? { value: 'hsk' } : { value: f.other, otherText: text };
}

function readFields(t: ContentType, user: User, f: FormData): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const field of visibleFields(t, user)) {
    const raw = f.get(field.name);
    // NFC: sama form á séríslenskum stöfum hvaða vafri sem skrifar
    const v = raw === null ? '' : String(raw).normalize('NFC').trim();
    switch (field.type) {
      case 'richtext': data[field.name] = sanitizeHtml(v); break;
      // Þúsundapunktar og bil („1.000“) eru fjarlægð áður en talan er lesin
      case 'number': data[field.name] = v === '' ? 0 : parseInt(field.unit ? v.replace(/\D/g, '') : v, 10) || 0; break;
      case 'club': {
        // Gildið er annaðhvort id aðildarfélags eða „n:id“ nefndar
        const com = v.startsWith('n:') ? parseInt(v.slice(2), 10) || null : null;
        data[field.name] = com || !v ? null : parseInt(v, 10) || null;
        data.committee_id = com;
        if (field.otherField) {
          // „HSK“ og „Annað“ eru geymd sem texti; félag eða nefnd úr listanum hreinsar textann
          data[field.otherField] = v === 'hsk' ? 'HSK' : field.other && v === field.other ? String(f.get(field.name + '__other') ?? '').trim().slice(0, 120) : '';
        }
        break;
      }
      case 'clubname': data[field.name] = field.other && v === field.other ? String(f.get(field.name + '__other') ?? '').normalize('NFC').trim().slice(0, 120) : v; break;
      case 'event': case 'album': data[field.name] = v ? parseInt(v, 10) : null; break;
      case 'datetime': data[field.name] = v ? (v.length === 10 ? v : v.replace('T', ' ').slice(0, 16) + ':00') : null; break;
      case 'date': data[field.name] = v ? v.slice(0, 10) : null; break;
      case 'select': {
        const other = field.other && v === field.other ? String(f.get(field.name + '__other') ?? '').trim().slice(0, 60) : '';
        data[field.name] = other || (field.options && v in field.options ? v : Object.keys(field.options ?? { '': '' })[0]);
        break;
      }
      case 'multiselect': data[field.name] = f.getAll(field.name).map((x) => String(x).trim()).filter(Boolean).join(', '); break;
      case 'url': data[field.name] = v && !/^(https?:|mailto:|\/)/.test(v) ? 'https://' + v : v; break;
      // Skrár og myndir: aðeins slóðir innan vefsins eða http(s), aldrei javascript: eða data:
      case 'image': case 'file': data[field.name] = safeHref(v); break;
      case 'board': data[field.name] = boardFromForm(f, field.roles ?? BOARD_ROLES); break;
      case 'suggest': {
        // Fellilisti með „Annað …“: textinn úr aukareitnum er vistaður
        const val = field.other && v === field.other ? String(f.get(field.name + '__other') ?? '').normalize('NFC').trim().slice(0, 200) : v;
        data[field.name] = field.suggest === 'record_groups' ? groupLabel(val) : val;
        break;
      }
      default: data[field.name] = v;
    }
  }
  return data;
}

async function saveRecordWorkbook(c: Context<AppEnv>, source: string, form: FormData) {
  const key = uploadedRecordKey(source);
  if (!key || await c.env.MEDIA.head(key)) return '';
  const original = await c.env.MEDIA.head(source.slice('/media/'.length));
  if (!original) return 'Excel-skráin fannst ekki. Hladdu henni upp aftur í reitnum Metaskrá.';
  if (original.size > MAX_RECORD_FILE) return 'Metaskrá má vera að hámarki 5 MB.';
  const json = form.get('record_sheets');
  const sheets = typeof json === 'string' ? validateRecordSheets(json) : null;
  if (!sheets) return 'Ekki tókst að útbúa vef­töflu úr skránni. Prófaðu að velja .xlsx-skrána aftur.';
  // Skráin er tilbúin áður en færslan vísar á hana. Upphleðsluslóðir eru einstakar.
  await c.env.MEDIA.put(key, JSON.stringify(sheets), { httpMetadata: { contentType: 'application/json' }, onlyIf: { etagDoesNotMatch: '*' } });
  return '';
}

async function saveItem(c: Context<AppEnv>, t: ContentType, id: number | null) {
  const db = c.env.DB;
  const user = c.get('user')!;
  const existing = id ? await one<Row>(db, `SELECT * FROM ${t.table} WHERE id = ?`, id) : null;
  if (id && !existing) return c.notFound();
  if (!canEdit(t, user, existing) || (!id && t.clubOwnRecord && !isStaff(user))) return c.text('Þú hefur ekki aðgang að þessu.', 403);
  const f = await c.req.formData();
  const data = readFields(t, user, f);
  const missing = t.fields.filter((x) => x.required && visibleFields(t, user).includes(x) && !data[x.name]);
  if (missing.length) return editForm(c, t, { ...existing, ...data }, `Fylla þarf út: ${missing.map((m) => m.label).join(', ')}`);
  if (data.ends_at && data.starts_at && String(data.ends_at) < String(data.starts_at)) {
    return editForm(c, t, { ...existing, ...data }, 'Lokatími getur ekki verið á undan upphafstíma.');
  }
  if (t.table === 'records') {
    const error = await saveRecordWorkbook(c, String(data.file ?? ''), f);
    if (error) return editForm(c, t, { ...existing, ...data }, error);
  }

  let action = id ? 'update' : 'create';
  if (t.status) {
    const wanted = String(f.get('status') || 'draft');
    if (isStaff(user)) {
      data.status = wanted === 'published' ? 'published' : 'draft';
      if (existing?.status === 'pending' && wanted === 'published' && user.role !== 'admin') data.status = 'pending';
    } else {
      data.status = wanted === 'pending' ? 'pending' : 'draft';
      data.club_id = user.club_id;
      if (data.status === 'pending') action = 'submit';
    }
    if (t.table === 'news' && data.status === 'published' && !data.published_at) data.published_at = existing?.published_at || nowIso();
    if (t.table === 'news' && !isStaff(user)) data.kind = existing?.kind ?? 'frett';
  }
  if (t.slug) {
    const wantSlug = isStaff(user) && f.get('slug') ? String(f.get('slug')) : existing?.slug ? String(existing.slug) : String(data[t.titleField]);
    data.slug = await uniqueSlug(db, t.table, wantSlug, id ?? undefined);
  }
  // Ný færsla í lista sem raðað er með því að draga fer aftast
  if (t.dragSort && !id) data.sort = ((await one<{ s: number }>(db, `SELECT coalesce(max(sort), 0) + 1 AS s FROM ${t.table}`))?.s ?? 1);
  if (t.table === 'results' && typeof data.body === 'string') data.body = preToTables(stripKennitolur(data.body));
  // Fundargerð í Word (.docx): textinn er lesinn úr skjalinu svo hún opnist á vefnum, nema texti hafi verið skrifaður
  if (t.table === 'documents') {
    const file = String(data.file ?? '');
    const newFile = file !== String(existing?.file ?? '');
    const typed = String(data.content ?? '').replace(/<[^>]*>|&nbsp;/g, '').trim();
    if (/\.docx$/i.test(file) && file.startsWith('/media/') && (newFile || !typed)) {
      const obj = await c.env.MEDIA.get(decodeURIComponent(file.slice('/media/'.length)));
      const html = obj ? await docxToHtml(await obj.arrayBuffer()) : '';
      if (html) data.content = sanitizeHtml(html);
    }
  }
  const cols = Object.keys(data);
  const hasUpdated = ['news', 'events', 'results', 'records', 'clubs', 'committees', 'documents', 'sponsors', 'albums'].includes(t.table);
  if (id) {
    await run(db, `UPDATE ${t.table} SET ${cols.map((k) => `${k} = ?`).join(', ')}${hasUpdated ? ", updated_at = datetime('now')" : ''} WHERE id = ?`, ...cols.map((k) => data[k] as never), id);
  } else {
    const extra = t.clubSubmit ? { created_by: user.id } : {};
    const all = { ...data, ...extra };
    const keys = Object.keys(all);
    const r = await run(db, `INSERT INTO ${t.table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...keys.map((k) => all[k as keyof typeof all] as never));
    id = Number(r.meta.last_row_id);
  }
  await logRevision(db, t.table, id, user.id, action, data);
  // Úrslit lesin í línur (keppendur, félög, sæti) fyrir keppanda- og félagssíður
  if (t.table === 'results') await refreshEntries(db, id);
  // Fólk í stjórnum og nefndum: einstaklingaskrá og tengiliðir í Samskiptum uppfærast
  // Aðalfundur félags er sá sami og „Aðalfundur haldinn“ í Skilum ársins
  if (t.table === 'clubs' && typeof data.board_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.board_date)) {
    const y = Number(data.board_date.slice(0, 4));
    const rep = await one<{ agm_date: string | null; locked: number }>(db, 'SELECT agm_date, locked FROM club_reports WHERE club_id = ? AND year = ?', id, y);
    if (!rep) await run(db, "INSERT INTO club_reports (club_id, year, agm_date, updated_by, updated_at) VALUES (?, ?, ?, ?, datetime('now'))", id, y, data.board_date, user.id);
    else if (rep.agm_date !== data.board_date && (!rep.locked || isStaff(user))) await run(db, "UPDATE club_reports SET agm_date = ?, updated_by = ?, updated_at = datetime('now') WHERE club_id = ? AND year = ?", data.board_date, user.id, id, y);
  }
  if (t.table === 'clubs' || t.table === 'committees') await syncPeople(db, user.name || user.email);
  if (action === 'submit') {
    const club = await one<{ name: string }>(db, 'SELECT name FROM clubs WHERE id = ?', user.club_id ?? 0);
    await notifyAdmins(c.env, `Nýtt efni bíður samþykktar: ${data[t.titleField]}`,
      `${user.name || user.email} (${club?.name ?? 'aðildarfélag'}) sendi inn ${t.singular}:\n\n${data[t.titleField]}\n\nFarðu yfir það hér: ${c.env.SITE_URL}/stjorn/${t.key}/${id}`);
  }
  const msg = action === 'submit' ? 'sent' : data.status === 'published' ? 'birt' : 'vistad';
  return c.redirect(`/stjorn/${t.key}/${id}?m=${msg}`);
}

app.post('/:type/nytt', async (c) => {
  const t = getType(c.req.param('type'));
  return t ? saveItem(c, t, null) : c.notFound();
});
app.post('/:type/:id{[0-9]+}', async (c) => {
  const t = getType(c.req.param('type'));
  return t ? saveItem(c, t, parseInt(c.req.param('id'), 10)) : c.notFound();
});

app.post('/:type/:id{[0-9]+}/eyda', async (c) => {
  const t = getType(c.req.param('type'));
  if (!t) return c.notFound();
  const deny = staffOnly(c); if (deny) return deny;
  const id = parseInt(c.req.param('id'), 10);
  const row = await one<Row>(c.env.DB, `SELECT * FROM ${t.table} WHERE id = ?`, id);
  if (!row) return c.notFound();
  await logRevision(c.env.DB, t.table, id, c.get('user')!.id, 'delete', row);
  if (t.table === 'results') await run(c.env.DB, 'DELETE FROM result_entries WHERE result_id = ?', id);
  if (t.table === 'clubs') {
    // Aðgangar félagsins lokast og lotum þeirra er eytt; einkaskrár ársreikninga fara með
    await run(c.env.DB, "UPDATE users SET active = 0 WHERE role = 'club' AND club_id = ?", id);
    await run(c.env.DB, "DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role = 'club' AND club_id = ?)", id);
    await dropPrivateReports(c.env, id);
  }
  await run(c.env.DB, `DELETE FROM ${t.table} WHERE id = ?`, id);
  if (t.table === 'clubs' || t.table === 'committees') await syncPeople(c.env.DB, c.get('user')!.name || c.get('user')!.email);
  return c.redirect(`/stjorn/${t.key}?m=eytt`);
});

async function review(c: Context<AppEnv>, approve: boolean) {
  const t = getType(c.req.param('type') ?? '');
  if (!t || !t.clubSubmit) return c.notFound();
  const deny = adminOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const id = parseInt(c.req.param('id') ?? '0', 10);
  const row = await one<Row>(db, `SELECT t.*, u.email AS submitter FROM ${t.table} t LEFT JOIN users u ON u.id = t.created_by WHERE t.id = ?`, id);
  if (!row) return c.notFound();
  const note = approve ? '' : String((await c.req.formData()).get('note') || '').trim();
  if (approve) {
    await run(db, `UPDATE ${t.table} SET status = 'published', review_note = ''${t.table === 'news' ? ", published_at = coalesce(published_at, datetime('now'))" : ''} WHERE id = ?`, id);
  } else {
    await run(db, `UPDATE ${t.table} SET status = 'rejected', review_note = ? WHERE id = ?`, note, id);
  }
  await logRevision(db, t.table, id, c.get('user')!.id, approve ? 'approve' : 'reject', { title: row[t.titleField], note });
  if (row.submitter) {
    await sendMail(c.env, String(row.submitter), approve ? `Birt á vef HSK: ${row[t.titleField]}` : `Ekki birt á vef HSK: ${row[t.titleField]}`,
      approve
        ? `Efnið sem þú sendir inn hefur verið samþykkt og birt:\n\n${row[t.titleField]}\n${c.env.SITE_URL}${t.publicUrl?.(row) ?? ''}`
        : `Efnið sem þú sendir inn var ekki birt:\n\n${row[t.titleField]}\n\nAthugasemd: ${note || '(engin)'}\n\nÞú getur lagað það og sent aftur: ${c.env.SITE_URL}/stjorn/${t.key}/${id}`);
  }
  return c.redirect(`/stjorn/${t.key}/${id}?m=${approve ? 'samthykkt' : 'hafnad'}`);
}
app.post('/:type/:id{[0-9]+}/samthykkja', (c) => review(c, true));
app.post('/:type/:id{[0-9]+}/hafna', (c) => review(c, false));

// ---------- Myndir í albúmum ----------

app.post('/myndasofn/:id{[0-9]+}/baeta', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const id = parseInt(c.req.param('id'), 10);
  const { src, caption } = await c.req.json<{ src: string; caption?: string }>();
  if (!src || !src.startsWith('/media/')) return c.json({ error: 'Ógild slóð' }, 400);
  const max = await one<{ s: number }>(c.env.DB, 'SELECT coalesce(max(sort), 0) + 1 AS s FROM photos WHERE album_id = ?', id);
  await run(c.env.DB, 'INSERT INTO photos (album_id, src, caption, sort) VALUES (?, ?, ?, ?)', id, src, caption ?? '', max?.s ?? 1);
  await run(c.env.DB, "UPDATE albums SET cover = ? WHERE id = ? AND cover = ''", src, id);
  return c.json({ ok: true });
});

app.post('/myndasofn/:id{[0-9]+}/myndir', async (c) => {
  const deny = staffOnly(c); if (deny) return deny;
  const db = c.env.DB;
  const albumId = parseInt(c.req.param('id'), 10);
  const f = await c.req.formData();
  const stmts: D1PreparedStatement[] = [];
  const deleted: string[] = [];
  // Röð: raðað eftir tölunum sem voru slegnar inn (jafnar tölur halda fyrri röð) og síðan númerað 1, 2, 3 …
  const keep: { pid: number; n: number; idx: number }[] = [];
  // Færa valdar myndir í annað albúm (aftast í það), en vista myndatexta þeirra fyrst
  const moveTo = f.get('action') === 'move' ? parseInt(String(f.get('move_to') || ''), 10) : NaN;
  const target = Number.isFinite(moveTo) && moveTo !== albumId ? await one<{ id: number; slug: string; title: string; cover: string }>(db, 'SELECT id, slug, title, cover FROM albums WHERE id = ?', moveTo) : null;
  const moved: string[] = [];
  let next = target ? ((await one<{ s: number }>(db, 'SELECT coalesce(max(sort), 0) AS s FROM photos WHERE album_id = ?', target.id))?.s ?? 0) : 0;
  for (const [idx, raw] of f.getAll('id').entries()) {
    const pid = parseInt(String(raw), 10);
    if (target && f.get(`move_${pid}`) && !f.get(`delete_${pid}`)) {
      const ph = await one<{ src: string }>(db, 'SELECT src FROM photos WHERE id = ? AND album_id = ?', pid, albumId);
      if (!ph) continue;
      moved.push(ph.src);
      stmts.push(db.prepare('UPDATE photos SET album_id = ?, sort = ?, caption = ? WHERE id = ? AND album_id = ?').bind(target.id, ++next, String(f.get(`caption_${pid}`) || ''), pid, albumId));
      continue;
    }
    if (f.get(`delete_${pid}`)) {
      const ph = await one<{ src: string }>(db, 'SELECT src FROM photos WHERE id = ? AND album_id = ?', pid, albumId);
      if (ph) deleted.push(ph.src);
      stmts.push(db.prepare('DELETE FROM photos WHERE id = ? AND album_id = ?').bind(pid, albumId));
    } else {
      const n = parseFloat(String(f.get(`sort_${pid}`) ?? '').replace(',', '.'));
      keep.push({ pid, n: Number.isFinite(n) ? n : idx + 1, idx });
    }
  }
  keep.sort((a, b) => a.n - b.n || a.idx - b.idx).forEach(({ pid }, rank) => {
    stmts.push(db.prepare('UPDATE photos SET caption = ?, sort = ? WHERE id = ? AND album_id = ?').bind(String(f.get(`caption_${pid}`) || ''), rank + 1, pid, albumId));
  });
  if (stmts.length) await db.batch(stmts);
  // Ef forsíðumynd var eytt er fyrsta mynd notuð
  const album = await one<{ cover: string }>(db, 'SELECT cover FROM albums WHERE id = ?', albumId);
  if (album && (deleted.includes(album.cover) || moved.includes(album.cover))) {
    await run(db, "UPDATE albums SET cover = coalesce((SELECT src FROM photos WHERE album_id = ? ORDER BY sort, id LIMIT 1), '') WHERE id = ?", albumId, albumId);
  }
  if (target && moved.length) {
    if (!target.cover) await run(db, 'UPDATE albums SET cover = ? WHERE id = ?', moved[0], target.id);
    await logRevision(db, 'albums', albumId, c.get('user')!.id, 'update', { moved_to: target.title, photos: moved });
    return c.redirect(`/stjorn/myndasofn/${albumId}?m=fluttar&n=${moved.length}&til=${target.id}`);
  }
  return c.redirect(`/stjorn/myndasofn/${albumId}?m=myndir`);
});

export default app;
