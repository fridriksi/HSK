// Öryggis- og samtímapróf (úr kóðayfirferð): SVG-upphleðsla, afhending skráa, ársreikningar í einkageymslu,
// síðasta plássið í skráningarformi og eldri mótsfærsla sem berst eftir netrof.
// Keyrt gegn staðbundnum þróunarþjóni (npx wrangler dev --port 8787) með staðbundnum gagnagrunni.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';

const BASE = process.env.BASE || 'http://localhost:8787';
let failed = 0;
const ok = (cond, label) => { console.log(`${cond ? '✓' : '✗'} ${label}`); if (!cond) failed++; };
const sql = (q) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--command', q],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

const browser = await chromium.launch();
const ctx = await browser.newContext();
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
await page.goto(`${BASE}/stjorn/innskraning/gleymt`);
await page.fill('#email', 'stjornandi@hsk.is');
await page.click('button:has-text("Senda tengil")');
await page.locator('.dev-box a').click();
await page.click('form[action="/stjorn/innskra"] button');
await page.waitForURL(/adgangur/);
const req = page.request;
const anon = (await browser.newContext()).request;
const stamp = Date.now();

// 1. SVG er ekki tekið við í upphleðslu; skrár á /media/ fá CSP sem bannar skriftur
const svg = await req.post(`${BASE}/stjorn/upload`, { multipart: { file: { name: 'x.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') } } });
ok(svg.status() === 400, 'SVG-skrá er hafnað í upphleðslu');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const up = await (await req.post(`${BASE}/stjorn/upload`, { multipart: { file: { name: `prof-${stamp}.png`, mimeType: 'image/png', buffer: png } } })).json();
const media = await anon.get(BASE + up.location);
ok(media.status() === 200 && media.headers()['x-content-type-options'] === 'nosniff', 'Skrár á /media/ eru afhentar með nosniff');
// Skrá af öðrum toga (t.d. SVG eða HTML sem kynni að vera í geymslunni) fær CSP sem bannar skriftur
const html = await (await req.post(`${BASE}/stjorn/upload`, { multipart: { file: { name: `x-${stamp}.html`, mimeType: 'text/html', buffer: Buffer.from('<script>alert(1)</script>') } } }));
ok(html.status() === 400, 'HTML-skrá er hafnað í upphleðslu');
// SVG sem þegar er í geymslunni (t.d. úr eldri innflutningi) fær CSP sem bannar skriftur; PDF birtist án hennar
const tmp = `${process.env.TMPDIR || '/tmp'}/prof-${stamp}.svg`;
(await import('node:fs')).writeFileSync(tmp, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
execFileSync('npx', ['wrangler', 'r2', 'object', 'put', `hsk-media/prof/${stamp}.svg`, '--local', '--file', tmp, '--content-type', 'image/svg+xml'], { stdio: 'ignore' });
const oldSvg = await anon.get(`${BASE}/media/prof/${stamp}.svg`);
ok(oldSvg.status() === 200 && /sandbox/.test(oldSvg.headers()['content-security-policy'] ?? ''), 'SVG í geymslu er afhent með CSP sem bannar skriftur');
execFileSync('npx', ['wrangler', 'r2', 'object', 'delete', `hsk-media/prof/${stamp}.svg`, '--local'], { stdio: 'ignore' });

// 2. Ársreikningur fer í einkageymslu; aðeins innskráðir með aðgang að félaginu opna hann
const club = sql('SELECT id FROM clubs ORDER BY id LIMIT 1')[0].id;
const year = new Date().getFullYear();
const before = sql(`SELECT * FROM club_reports WHERE club_id = ${club} AND year = ${year}`)[0] ?? {};
const keep = {
  agm_date: before.agm_date ?? '', members_total: before.members_total ?? '', members_18: before.members_18 ?? '', note: before.note ?? '',
  ...(before.report_done_at ? { report_done: '1' } : {}), ...(before.tax_paid_at ? { tax_paid: '1' } : {}), ...(before.locked ? { locked: '1' } : {}),
};
const pdf = await (await req.post(`${BASE}/stjorn/upload`, { multipart: { file: { name: `arsreikningur-${stamp}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') } } })).json();
await req.post(`${BASE}/stjorn/felog/${club}/skil?ar=${year}`, { form: { ...keep, accounts_file: pdf.location } });
const file = sql(`SELECT accounts_file FROM club_reports WHERE club_id = ${club} AND year = ${year}`)[0]?.accounts_file ?? '';
ok(file.startsWith('/stjorn/skjal/arsreikningar/'), 'Ársreikningur er færður í einkageymslu við vistun');
const pdf2 = await (await req.post(`${BASE}/stjorn/upload`, { multipart: { file: { name: `skjal-${stamp}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') } } })).json();
const pdfRes = await anon.get(BASE + pdf2.location);
ok(pdfRes.status() === 200 && !pdfRes.headers()['content-security-policy'], 'PDF-skjöl á /media/ eru afhent án sandbox svo þau birtist í vafranum');
ok((await req.get(BASE + file)).status() === 200, 'Starfsmaður opnar ársreikninginn');
ok((await anon.get(BASE + file, { maxRedirects: 0 })).status() !== 200, 'Ársreikningur opnast ekki án innskráningar');
ok((await anon.get(BASE + pdf.location)).status() === 404, 'Upphaflega opna slóðin á ársreikninginn virkar ekki lengur');
await req.post(`${BASE}/stjorn/felog/${club}/skil?ar=${year}`, { form: { ...keep, accounts_file: before.accounts_file ?? '' } });
ok((await req.get(BASE + file)).status() === 404, 'Ársreikningi er eytt úr geymslu þegar hann er fjarlægður');

// 3. Síðasta plássið: tvær samtímis skráningar, aðeins önnur fær pláss
const path = `prof-skraning-${stamp}`;
sql(`INSERT INTO pages (slug, path, title, module, status) VALUES (${q(path)}, ${q(path)}, 'Prufuskráning', 'form', 'published')`);
const pid = sql(`SELECT id FROM pages WHERE path = ${q(path)}`)[0].id;
sql(`INSERT INTO page_forms (page_id, fields, max_entries, confirm_email, notify_email) VALUES (${pid}, '[{"name":"nafn","label":"Nafn","type":"text","required":true}]', 1, 0, 'prof@example.com')`);
const opnad = String(Date.now() - 60000);
const [a, b] = await Promise.all(['Fyrri', 'Seinni'].map((nafn) => anon.post(`${BASE}/skraning/${pid}`, { form: { nafn, opnad }, maxRedirects: 0 })));
const n = sql(`SELECT count(*) AS n FROM form_entries WHERE page_id = ${pid}`)[0].n;
ok(n === 1 && [a.status(), b.status()].sort().join() === '303,400', 'Tvær skráningar um síðasta plássið: aðeins ein vistast');
sql(`DELETE FROM form_entries WHERE page_id = ${pid}; DELETE FROM page_forms WHERE page_id = ${pid}; DELETE FROM pages WHERE id = ${pid}`);

// 4. Mótsúrslit: eldri færsla (send eftir netrof) skrifar ekki yfir niðurstöðu sem annar hefur breytt
const ev = sql("SELECT e.id, e.meet_id FROM meet_events e WHERE e.kind = 'hlaup' AND EXISTS (SELECT 1 FROM meet_entries x WHERE x.event_id = e.id) ORDER BY e.id DESC LIMIT 1")[0];
if (ev) {
  const entry = sql(`SELECT id, result, updated_at FROM meet_entries WHERE event_id = ${ev.id} ORDER BY id LIMIT 1`)[0];
  const url = `${BASE}/stjorn/mot/${ev.meet_id}/grein/${ev.id}`;
  const headers = { 'x-mot-fetch': '1' };
  // Annar starfsmaður leiðréttir tímann (síðan er opnuð með útgáfunni sem nú er)
  sql(`UPDATE meet_entries SET updated_at = datetime('now', '-1 hour') WHERE id = ${entry.id}`);
  const v0 = sql(`SELECT updated_at FROM meet_entries WHERE id = ${entry.id}`)[0].updated_at;
  const fix = await (await req.post(url, { headers, form: { [`r_${entry.id}`]: '12.34', [`v_${entry.id}`]: v0 } })).json();
  // Síminn sendir eldri færslu með útgáfunni sem hann opnaði
  const stale = await (await req.post(url, { headers, form: { [`r_${entry.id}`]: '99.99', [`v_${entry.id}`]: v0 } })).json();
  const now = sql(`SELECT result FROM meet_entries WHERE id = ${entry.id}`)[0].result;
  ok(fix.changed === 1 && stale.changed === 0 && stale.conflicts?.length === 1 && now === '12.34', 'Eldri færsla úr síma skrifar ekki yfir nýrri niðurstöðu');
  sql(`UPDATE meet_entries SET result = ${q(entry.result ?? '')} WHERE id = ${entry.id}`);
} else console.log('– Ekkert mót með keppendum í staðbundnum gögnum; keyrðu smoke-mot.mjs fyrst');

// 5. Aðgangstenglar greinastjóra fara ekki í umferðargögn
await anon.get(`${BASE}/motaskraning/ogildur-${stamp}`, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36' } });
await new Promise((r) => setTimeout(r, 1000));
const leaked = sql("SELECT count(*) AS n FROM stats_pages WHERE path LIKE '/motaskraning%'")[0].n + sql("SELECT count(*) AS n FROM stats_notfound WHERE path LIKE '/motaskraning%'")[0].n;
ok(leaked === 0, 'Slóðir greinastjóra (með aðgangslykli) eru ekki í umferðargögnum');

await browser.close();
console.log(failed ? `\n${failed} próf mistókust` : '\nÖll öryggispróf stóðust');
process.exit(failed ? 1 : 0);
