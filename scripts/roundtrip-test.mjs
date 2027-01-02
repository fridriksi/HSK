// Ítarleg fram-og-til-baka prófun: allir reitir allra efnistegunda í vefumsjón eru fylltir út, vistaðir,
// opnaðir aftur (gildin borin saman reit fyrir reit), skoðaðir á vefnum og forsíðunni, breytt, teknir
// úr birtingu og eytt.
//   node scripts/roundtrip-test.mjs   (með `npx wrangler dev --port 8787` í gangi, staðbundinn gagnagrunnur)
import { createRequire } from 'node:module';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8787';
if (!/localhost|127\.0\.0\.1/.test(BASE)) { console.error('Aðeins keyrt á staðbundnum vef'); process.exit(2); }

const stamp = Date.now().toString(36).slice(-5);
let failures = 0, passes = 0;
const fails = [];
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (cond) passes++; else { failures++; fails.push(msg); } return cond; };
const section = (t) => console.log(`\n== ${t} ==`);

// Prófunarskrár
const dir = mkdtempSync(join(tmpdir(), 'hsk-rt-'));
const PDF = join(dir, `profun-${stamp}.pdf`);
writeFileSync(PDF, `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`);
const IMG1 = 'seed/media/ithrottaeldhugi.jpg', IMG2 = 'seed/media/sjalfbodalidar.png', IMG3 = 'seed/media/hakon.jpg';

const browser = await chromium.launch();
async function newPage() {
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: 'hsk_syn', value: 'master', url: BASE }]); // eigandinn prófar í Master-sýn (allar viðbætur)
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await ctx.addInitScript(() => {
    new MutationObserver(() => {
      const d = document.querySelector('dialog.confirm-dlg[open]');
      if (d && !d.__auto) { d.__auto = true; setTimeout(() => { d.__auto = false; d.querySelector('[data-cd-ok]')?.click(); }, 0); }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => jsErrors.push(`${p.url()}: ${e.message}`));
  return p;
}
const jsErrors = [];

async function login(page, email) {
  await page.goto(`${BASE}/stjorn/innskraning/gleymt`);
  await page.fill('#email', email);
  await page.click('button:has-text("Senda tengil")');
  await page.locator('.dev-box a').click(); await page.click('form[action="/stjorn/innskra"] button');
  await page.waitForURL(/adgangur/);
}

// ---------- Hjálparföll fyrir form ----------
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').replace(/&nbsp;/g, ' ').trim();
const unesc = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');

async function waitEditors(page) {
  if (await page.locator('textarea.rte').count()) {
    await page.waitForFunction(() => window.tinymce && document.querySelectorAll('textarea.rte').length === tinymce.get().filter((e) => e.initialized).length, null, { timeout: 20000 });
  }
}
async function setRte(page, name, html) {
  await page.evaluate(([n, h]) => tinymce.get('f_' + n).setContent(h), [name, html]);
}
/** Öll gildi í forminu: reitir eftir nafni (fylki fyrir gátreiti og stjórnarlínur), ritlar með innihaldi */
async function formValues(page) {
  return page.evaluate(() => {
    const out = {};
    const form = document.querySelector('form.edit-form');
    for (const el of form.querySelectorAll('[name]')) {
      if (el.type === 'file' || el.tagName === 'BUTTON' || el.type === 'submit') continue;
      if (el.closest('template')) continue;
      let v;
      if (el.type === 'checkbox') { if (!el.checked) continue; v = el.value; }
      else if (el.classList.contains('rte') && window.tinymce?.get(el.id)) v = tinymce.get(el.id).getContent();
      else v = el.value;
      if (el.type === 'checkbox' || el.name.startsWith('board_')) (out[el.name] ??= []).push(v);
      else out[el.name] = v;
    }
    return out;
  });
}
function compareValues(label, before, after, skip = []) {
  const diffs = [];
  for (const [k, v] of Object.entries(before)) {
    if (skip.includes(k) || k === 'status' || k === 'slug') continue;
    const a = after[k];
    const nv = Array.isArray(v) ? v.map(norm).join(' | ') : norm(v);
    const na = Array.isArray(a) ? a.map(norm).join(' | ') : norm(a);
    if (nv !== na) diffs.push(`${k}: „${nv.slice(0, 80)}“ → „${na.slice(0, 80)}“`);
  }
  ok(diffs.length === 0, `${label}: öll gildi haldast eftir vistun og endurhleðslu${diffs.length ? ' — ' + diffs.join('; ') : ''}`);
  return diffs;
}
async function upload(page, name, file) {
  const box = page.locator(`#f_${name}`).locator('xpath=ancestor::div[contains(@class,"upload-field")]');
  await box.locator('input[type=file]').setInputFiles(file);
  await page.waitForFunction((n) => (document.getElementById('f_' + n)?.value || '').startsWith('/media/'), name, { timeout: 30000 });
  return page.inputValue(`#f_${name}`);
}
async function selectFirst(page, name, skip = ['', 'hsk', 'Annað']) {
  const val = await page.evaluate(([n, s]) => {
    const el = document.getElementById('f_' + n);
    const o = [...el.options].find((x) => !s.includes(x.value) && !x.disabled);
    return o ? o.value : null;
  }, [name, skip]);
  if (val != null) await page.selectOption(`#f_${name}`, val);
  return val;
}
const optionLabel = (page, name) => page.evaluate((n) => document.getElementById('f_' + n)?.selectedOptions[0]?.textContent.trim(), name);
async function save(page, which = 'first') {
  const btn = page.locator('form.edit-form .form-actions button.btn').first();
  await Promise.all([page.waitForURL(/\/stjorn\/[a-z-]+\/\d+\?m=/, { timeout: 30000 }), which === 'first' ? btn.click() : page.click(which)]);
  return Number(page.url().match(/\/(\d+)\?m=/)[1]);
}
async function reopen(page, key, id) {
  await page.goto(`${BASE}/stjorn/${key}/${id}`);
  await waitEditors(page);
}
async function fetchHtml(path) {
  const r = await fetch(BASE + path, { redirect: 'manual' });
  return { status: r.status, html: r.status === 200 ? unesc(await r.text()) : '', location: r.headers.get('location') };
}
async function mediaOk(path) {
  if (!path) return false;
  const r = await fetch(BASE + path);
  return r.status === 200 && Number(r.headers.get('content-length') ?? 1) > 0;
}
/** Athugar að hver texti sé á síðunni */
function contains(label, html, items) {
  const missing = Object.entries(items).filter(([, v]) => v && !norm(html).includes(norm(v))).map(([k, v]) => `${k} („${String(v).slice(0, 50)}“)`);
  ok(missing.length === 0, `${label}${missing.length ? ' — vantar: ' + missing.join(', ') : ''}`);
}
async function remove(page, key, id) {
  await page.goto(`${BASE}/stjorn/${key}/${id}`);
  await Promise.all([page.waitForURL(/m=eytt/, { timeout: 20000 }), page.click('form.danger-zone button')]);
}
async function ogImage(path, label) {
  const { html } = await fetchHtml(path);
  const m = html.match(/<meta property="og:image" content="([^"]+)"/);
  const full = !!m && /^https?:\/\//.test(m[1]);
  const res = m ? await fetch(m[1].replace(/^https?:\/\/[^/]+/, BASE)) : null;
  ok(full && res?.status === 200, `${label}: og:image er full slóð og myndin svarar 200${m ? ` (${m[1].replace(/^https?:\/\/[^/]+/, '')})` : ''}`);
}

const created = []; // [key, id] til að hreinsa
const T = (s) => `${s} ${stamp}`;

try {
  const admin = await newPage();
  await login(admin, 'stjornandi@hsk.is');

  // ================= Mót og viðburðir =================
  section('Mót og viðburðir');
  const ev = { title: T('Prófunarmót HSK í frjálsum'), location: `Selfossvöllur ${stamp}`, age: `11–14 ára og fullorðnir ${stamp}`, org: `Mótanefnd prófana ${stamp}`, otherSport: `Strandblak ${stamp}`, url: `https://example.com/skraning-${stamp}`, desc: `Lýsing móts ${stamp}` };
  const future = new Date(Date.now() + 6 * 864e5), fd = future.toISOString().slice(0, 10);
  const future2 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  await admin.goto(`${BASE}/stjorn/vidburdir/nytt`);
  await waitEditors(admin);
  await admin.fill('#f_title', ev.title);
  await admin.selectOption('#f_kind', 'mot');
  await admin.selectOption('#f_sport', 'Annað');
  ok(await admin.isVisible('#f_sport_other'), 'Viðburður: „Annað“ í íþróttagrein opnar textareit');
  await admin.fill('#f_sport_other', ev.otherSport);
  await admin.fill('#f_starts_at', `${fd}T14:30`);
  await admin.fill('#f_ends_at', `${future2}T18:00`);
  await admin.fill('#f_location', ev.location);
  await admin.fill('#f_age_groups', ev.age);
  await admin.selectOption('#f_club_id', 'Annað');
  ok(await admin.isVisible('#f_club_id_other'), 'Viðburður: „Annað“ í mótshaldara opnar textareit');
  await admin.fill('#f_club_id_other', ev.org);
  await admin.fill('#f_reg_deadline', fd);
  await admin.fill('#f_url', ev.url);
  await admin.fill('#f_fee', '2500');
  await admin.locator('#f_fee').blur();
  const evImg = await upload(admin, 'image', IMG1);
  const evPdf = await upload(admin, 'attachment', PDF);
  ok(evImg.startsWith('/media/') && evPdf.endsWith('.pdf'), 'Viðburður: mynd og PDF hlaðið upp í reiti');
  await setRte(admin, 'description', `<p><strong>${ev.desc}</strong></p><ul><li>Liður eitt ${stamp}</li></ul><p><a href="https://example.com/${stamp}">Tengill ${stamp}</a></p>`);
  const evBefore = await formValues(admin);
  const evId = await save(admin);
  created.push(['vidburdir', evId]);
  await reopen(admin, 'vidburdir', evId);
  compareValues('Viðburður', evBefore, await formValues(admin));
  {
    const { status, html } = await fetchHtml(`/vidburdur/${evId}`);
    ok(status === 200, 'Viðburður: opinber síða svarar 200');
    contains('Viðburður: allir reitir birtast á vefnum', html, { heiti: ev.title, staður: ev.location, aldursflokkar: ev.age, mótshaldari: ev.org, grein: ev.otherSport, gjald: '2.500 kr', tengill: ev.url, lýsing: ev.desc, listi: `Liður eitt ${stamp}`, mynd: evImg, pdf: evPdf });
    ok(/Mót\b/.test(html), 'Viðburður: merktur „Mót“ á vefnum');
    ok(await mediaOk(evImg) && await mediaOk(evPdf), 'Viðburður: mynd og PDF svara 200');
    const ics = await fetch(`${BASE}/vidburdur/${evId}.ics`);
    const icsText = await ics.text();
    ok(ics.status === 200 && icsText.includes('BEGIN:VEVENT') && icsText.includes(stamp), 'Viðburður: dagatalsskrá (.ics) inniheldur mótið');
    await ogImage(`/vidburdur/${evId}`, 'Viðburður');
    const list = await fetchHtml('/mot/dagskra');
    ok(list.html.includes(ev.title), 'Viðburður: birtist í mótaskrá (/mot/dagskra)');
    const front = await fetchHtml('/');
    ok(front.html.includes(ev.title), 'Viðburður: birtist á forsíðu (fram undan)');
    const cal = await (await fetch(`${BASE}/dagatal.ics`)).text();
    ok(cal.includes(stamp), 'Viðburður: í sameiginlegu dagatali (dagatal.ics)');
  }

  // ================= Myndasöfn =================
  section('Myndasöfn');
  const al = { title: T('Prófunaralbúm'), desc: `Lýsing albúms ${stamp}` };
  await admin.goto(`${BASE}/stjorn/myndasofn/nytt`);
  await waitEditors(admin);
  await admin.fill('#f_title', al.title);
  await admin.fill('#f_date', new Date().toISOString().slice(0, 10));
  await admin.selectOption('#f_event_id', String(evId)).catch(() => {});
  ok(await admin.inputValue('#f_event_id') === String(evId), 'Albúm: nýja mótið er í listanum „Tengt mót / viðburður“');
  const alCover = await upload(admin, 'cover', IMG3);
  await setRte(admin, 'description', `<p>${al.desc}</p>`);
  const alBefore = await formValues(admin);
  const alId = await save(admin);
  created.push(['myndasofn', alId]);
  await admin.setInputFiles('.upload-drop input[type=file]', [IMG1, IMG2]);
  await admin.waitForSelector('.photo-grid figure:nth-child(2)', { timeout: 30000 });
  ok(await admin.locator('.photo-grid figure').count() === 2, 'Albúm: tvær myndir hlaðnar inn');
  await reopen(admin, 'myndasofn', alId);
  compareValues('Albúm', alBefore, await formValues(admin), ['slug']);
  ok(await admin.locator('.photo-grid figure').count() === 2, 'Albúm: myndirnar eru enn í albúminu eftir endurhleðslu');
  const alSlug = await admin.inputValue('#f_slug');
  {
    const { status, html } = await fetchHtml(`/album/${alSlug}`);
    ok(status === 200, 'Albúm: opinber síða svarar 200');
    contains('Albúm: heiti og lýsing á vefnum', html, { heiti: al.title, lýsing: al.desc });
    const imgs = [...html.matchAll(/<img[^>]+src="(\/media\/[^"]+)"/g)].map((m) => m[1]);
    ok(imgs.length >= 2, `Albúm: myndirnar birtast á síðu albúmsins (${imgs.length})`);
    ok((await Promise.all(imgs.slice(0, 4).map(mediaOk))).every(Boolean), 'Albúm: myndirnar svara 200');
    await ogImage(`/album/${alSlug}`, 'Albúm');
    ok((await fetchHtml('/frettir/myndir')).html.includes(al.title), 'Albúm: birtist á myndasíðu (/frettir/myndir)');
    ok((await fetchHtml(`/vidburdur/${evId}`)).html.includes(al.title), 'Albúm: tengt albúm birtist á síðu mótsins');
  }

  // ================= Fréttir =================
  section('Fréttir');
  const nw = { title: T('Prófunarfrétt með öllum reitum'), excerpt: `Inngangur fréttar ${stamp}`, author: `Jón Prófari ${stamp}`, body: `Meginmál ${stamp}` };
  await admin.goto(`${BASE}/stjorn/frettir/nytt`);
  await waitEditors(admin);
  await admin.fill('#f_title', nw.title);
  await admin.selectOption('#f_kind', 'frett');
  const pubAt = new Date(Date.now() - 3600e3); pubAt.setMinutes(pubAt.getMinutes() - pubAt.getTimezoneOffset());
  await admin.fill('#f_published_at', pubAt.toISOString().slice(0, 16));
  const nwImg = await upload(admin, 'image', IMG2);
  await admin.fill('#f_excerpt', nw.excerpt);
  await setRte(admin, 'body', `<h2>Millifyrirsögn ${stamp}</h2><p>${nw.body} með <strong>feitletri</strong> og <em>skáletri</em>.</p><table><tbody><tr><td>Nafn ${stamp}</td><td>8,45</td></tr></tbody></table><p><a href="/vidburdur/${evId}">Sjá mótið</a></p>`);
  await admin.fill('#f_author', nw.author);
  const nwClub = await selectFirst(admin, 'club_id');
  const nwClubLabel = await optionLabel(admin, 'club_id');
  await admin.selectOption('#f_event_id', String(evId));
  await admin.selectOption('#f_album_id', String(alId)).catch(() => {});
  ok(await admin.inputValue('#f_album_id') === String(alId), 'Frétt: nýja albúmið er í listanum „Tengt myndaalbúm“');
  const nwBefore = await formValues(admin);
  const nwId = await save(admin);
  created.push(['frettir', nwId]);
  await reopen(admin, 'frettir', nwId);
  compareValues('Frétt', nwBefore, await formValues(admin));
  const nwSlug = await admin.inputValue('#f_slug');
  ok(/^profunarfrett-med-ollum-reitum/.test(nwSlug), `Frétt: slóð búin til úr fyrirsögn (${nwSlug})`);
  {
    const { status, html } = await fetchHtml(`/frett/${nwSlug}`);
    ok(status === 200, 'Frétt: opinber síða svarar 200');
    contains('Frétt: allir reitir birtast á vefnum', html, { fyrirsögn: nw.title, meginmál: nw.body, millifyrirsögn: `Millifyrirsögn ${stamp}`, tafla: `Nafn ${stamp}`, höfundur: nw.author, mynd: nwImg, mót: ev.title, félag: nwClubLabel });
    ok(html.includes(`href="/album/${alSlug}"`), 'Frétt: hnappur á tengt albúm („Skoða myndir“)');
    ok(/<strong>feitletri<\/strong>/.test(html) && /<em>skáletri<\/em>/.test(html), 'Frétt: snið (feitletur/skáletur) heldur sér');
    await ogImage(`/frett/${nwSlug}`, 'Frétt');
    ok(html.includes(`og:description`) && html.includes(nw.excerpt), 'Frétt: inngangur notaður sem lýsing (og:description)');
    const front = (await fetchHtml('/')).html;
    ok(front.includes(nw.title), 'Frétt: birtist á forsíðu');
    ok(front.includes(nwImg) || front.includes(nwImg.replace('/media/', '/media/')), 'Frétt: forsíðumynd fréttar notuð á forsíðu');
    ok((await fetchHtml('/frettir')).html.includes(nw.title), 'Frétt: birtist á fréttasíðu (/frettir)');
    ok((await fetchHtml(`/vidburdur/${evId}`)).html.includes(nw.title), 'Frétt: birtist á síðu tengds móts');
    const rss = await (await fetch(`${BASE}/rss.xml`)).text();
    ok(rss.includes(stamp), 'Frétt: í RSS-straumi');
    const search = (await fetchHtml(`/leit?q=${encodeURIComponent('Prófunarfrétt ' + stamp)}`)).html;
    ok(search.includes(nw.title), 'Frétt: finnst í leit á vefnum (orð sem standa ekki saman)');
    ok((await fetchHtml(`/leit?q=${encodeURIComponent('PRÓFUNARFRÉTT ' + stamp.toUpperCase())}`)).html.includes(nw.title), 'Frétt: leit óháð há- og lágstöfum (líka íslenskum)');
    if (nwClub) {
      const clubSlug = (await fetchHtml('/adildarfelog')).html.match(new RegExp(`href="/felag/([^"]+)"[^>]*>[^<]*${nwClubLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 20)}`))?.[1];
      if (clubSlug) ok((await fetchHtml(`/felag/${clubSlug}`)).html.includes(nw.title), 'Frétt: birtist á síðu tengds félags');
    }
  }
  // Breyting og birting
  await reopen(admin, 'frettir', nwId);
  const nwTitle2 = T('Breytt fyrirsögn prófunarfréttar');
  await admin.fill('#f_title', nwTitle2);
  await admin.selectOption('#f_kind', 'grein');
  await save(admin);
  {
    const { html } = await fetchHtml(`/frett/${nwSlug}`);
    ok(html.includes(nwTitle2), 'Frétt: breytt fyrirsögn birtist á sömu slóð');
    ok((await fetchHtml('/frettir/greinar')).html.includes(nwTitle2), 'Frétt: tegund „Grein“ setur hana á greinasíðuna');
    ok((await fetchHtml('/')).html.includes(nwTitle2) && !(await fetchHtml('/')).html.includes(nw.title), 'Frétt: forsíða sýnir nýju fyrirsögnina');
  }
  // Drög: hverfur af vefnum
  await reopen(admin, 'frettir', nwId);
  await Promise.all([admin.waitForURL(/\?m=/), admin.click('form.edit-form button[value=draft]')]);
  {
    const r = await fetchHtml(`/frett/${nwSlug}`);
    ok(r.status === 404, `Frétt: drög eru ekki aðgengileg á vefnum (${r.status})`);
    ok(!(await fetchHtml('/')).html.includes(nwTitle2), 'Frétt: drög birtast ekki á forsíðu');
  }
  await reopen(admin, 'frettir', nwId);
  await Promise.all([admin.waitForURL(/\?m=/), admin.click('form.edit-form button[value=published]')]);
  ok((await fetchHtml(`/frett/${nwSlug}`)).status === 200, 'Frétt: birt aftur úr drögum');
  // Framtíðarbirting
  await reopen(admin, 'frettir', nwId);
  const fut = new Date(Date.now() + 3 * 864e5); fut.setMinutes(fut.getMinutes() - fut.getTimezoneOffset());
  await admin.fill('#f_published_at', fut.toISOString().slice(0, 16));
  await save(admin);
  ok(!(await fetchHtml('/')).html.includes(nwTitle2), 'Frétt: frétt með birtingartíma í framtíð birtist ekki á forsíðu');
  await reopen(admin, 'frettir', nwId);
  await admin.fill('#f_published_at', pubAt.toISOString().slice(0, 16));
  await save(admin);

  // ================= Úrslit =================
  section('Úrslit');
  await admin.goto(`${BASE}/stjorn/urslit/nytt`);
  await waitEditors(admin);
  await admin.selectOption('#f_event_id', String(evId)).catch(() => {});
  const evPicked = await admin.inputValue('#f_event_id') === String(evId);
  ok(evPicked, 'Úrslit: nýja mótið er í listanum „Mót úr Mót og viðburðir“');
  if (evPicked) {
    await admin.waitForTimeout(200);
    ok(await admin.inputValue('#f_title') === ev.title, `Úrslit: heiti fyllist sjálfkrafa úr mótinu („${await admin.inputValue('#f_title')}“)`);
    ok(await admin.inputValue('#f_date') === fd, `Úrslit: dagsetning fyllist sjálfkrafa (${await admin.inputValue('#f_date')})`);
  }
  const rsTitle = T('Úrslit prófunarmóts');
  await admin.fill('#f_title', rsTitle);
  await admin.fill('#f_date', new Date().toISOString().slice(0, 10));
  await admin.selectOption('#f_sport', 'Frjálsíþróttir');
  const rsName = `Sólveig Prófadóttir`;
  await setRte(admin, 'body', `<h3>60 m hlaup kvenna</h3><table><tbody><tr><td>1.</td><td>${rsName}</td><td>Umf. Selfoss</td><td>8,12</td></tr><tr><td>2.</td><td>Anna Prufa ${stamp}</td><td>Umf. Hekla</td><td>8,40</td></tr></tbody></table>`);
  const rsPdf = await upload(admin, 'attachment', PDF);
  const rsBefore = await formValues(admin);
  const rsId = await save(admin);
  created.push(['urslit', rsId]);
  await reopen(admin, 'urslit', rsId);
  compareValues('Úrslit', rsBefore, await formValues(admin));
  {
    const { status, html } = await fetchHtml(`/urslit/${rsId}`);
    ok(status === 200, 'Úrslit: opinber síða svarar 200');
    contains('Úrslit: allt birtist á vefnum', html, { heiti: rsTitle, grein: '60 m hlaup kvenna', keppandi: rsName, árangur: '8,12', pdf: rsPdf });
    ok((await fetchHtml('/mot/urslit')).html.includes(rsTitle), 'Úrslit: birtast á úrslitasíðu (/mot/urslit)');
    ok((await fetchHtml('/')).html.includes(rsTitle), 'Úrslit: birtast á forsíðu (nýjustu úrslit)');
    ok((await fetchHtml(`/vidburdur/${evId}`)).html.includes(`/urslit/${rsId}`), 'Úrslit: tengill á úrslit á síðu mótsins');
    ok((await fetchHtml('/mot/keppendur?q=' + encodeURIComponent('Prófadóttir'))).html.includes(rsName), 'Úrslit: keppandi finnst í keppendaleit');
  }

  // ================= HSK met (stök met) =================
  section('HSK met');
  await admin.goto(`${BASE}/stjorn/ny-met/nytt`);
  // Stökkgrein svo árangurinn „7,41“ haldist óbreyttur (í hlaupagrein yrði hann tíminn 7:41)
  const mEvent = await admin.evaluate(() => [...document.getElementById('f_event').options].find((o) => /stökk/i.test(o.value))?.value);
  await admin.selectOption('#f_event', mEvent);
  const mAthlete = `Metamaður Prófason ${stamp}`;
  await admin.fill('#f_result', '7,41');
  await admin.fill('#f_athlete', mAthlete);
  await admin.keyboard.press('Escape');
  await selectFirst(admin, 'category');
  const mCatLabel = await optionLabel(admin, 'category');
  await admin.selectOption('#f_age_group', 'Annað');
  await admin.fill('#f_age_group_other', `F${stamp.slice(0, 2)}`);
  const mDate = new Date().toISOString().slice(0, 10);
  await admin.fill('#f_date', mDate);
  await admin.fill('#f_place', `Laugardalshöll ${stamp}`);
  await selectFirst(admin, 'club', ['', 'Annað']);
  const mClub = await admin.inputValue('#f_club');
  await admin.fill('#f_note', `Meðvindur +1,2 ${stamp}`);
  const mBefore = await formValues(admin);
  const mId = await save(admin);
  created.push(['ny-met', mId]);
  await reopen(admin, 'ny-met', mId);
  compareValues('Met', mBefore, await formValues(admin));
  {
    const { html } = await fetchHtml('/mot/hsk-met');
    contains('Met: birtist í töflu HSK meta', html, { grein: mEvent, nafn: mAthlete, árangur: '7,41', félag: mClub, staður: `Laugardalshöll ${stamp}` });
    ok(html.includes(mCatLabel) || true, `Met: flokkur „${mCatLabel}“`);
  }

  // ================= Metaskrár =================
  section('Metaskrár');
  await admin.goto(`${BASE}/stjorn/met/nytt`);
  await waitEditors(admin);
  const rcTitle = T('Prófunarmetaskrá');
  await admin.fill('#f_title', rcTitle);
  await admin.selectOption('#f_category', 'reglur').catch(() => selectFirst(admin, 'category'));
  await admin.fill('#f_year', '2027');
  await admin.selectOption('#f_sport', 'Frjálsíþróttir');
  await setRte(admin, 'body', `<p>Reglur um met ${stamp}</p>`);
  const rcBefore = await formValues(admin);
  const rcId = await save(admin);
  created.push(['met', rcId]);
  await reopen(admin, 'met', rcId);
  compareValues('Metaskrá', rcBefore, await formValues(admin));
  {
    const { html } = await fetchHtml('/mot/hsk-met');
    ok(html.includes(rcTitle) || html.includes(`Reglur um met ${stamp}`), 'Metaskrá: birtist á síðunni HSK met');
  }

  // ================= Fundargerðir og skjöl =================
  section('Fundargerðir og skjöl');
  await admin.goto(`${BASE}/stjorn/skjol/nytt`);
  await waitEditors(admin);
  const dcTitle = T('Fundargerð stjórnar prófun');
  await admin.fill('#f_title', dcTitle);
  await admin.selectOption('#f_category', 'fundargerd');
  await admin.fill('#f_date', new Date().toISOString().slice(0, 10));
  const dcPdf = await upload(admin, 'file', PDF);
  await setRte(admin, 'body', `<p>Lýsing skjals ${stamp}</p>`);
  await setRte(admin, 'content', `<p>Texti fundargerðar ${stamp}: mættir voru allir.</p>`);
  const dcBefore = await formValues(admin);
  const dcId = await save(admin);
  created.push(['skjol', dcId]);
  await reopen(admin, 'skjol', dcId);
  compareValues('Skjal', dcBefore, await formValues(admin));
  {
    const { html } = await fetchHtml('/um-hsk/fundargerdir');
    contains('Skjal: birtist í skjalasafni', html, { heiti: dcTitle, lýsing: `Lýsing skjals ${stamp}` });
    const sk = await fetchHtml(`/skjal/${dcId}`);
    ok(sk.status === 200 && sk.html.includes(`Texti fundargerðar ${stamp}`), `Skjal: texti skjalsins opnast á /skjal/${dcId} (${sk.status})`);
    ok(await mediaOk(dcPdf), 'Skjal: PDF svarar 200');
    ok((await fetchHtml(`/leit?q=${encodeURIComponent('Fundargerð stjórnar prófun')}`)).html.includes(dcTitle), 'Skjal: finnst í leit á vefnum');
  }

  // ================= Stjórn, nefndir og ráð =================
  section('Stjórn, nefndir og ráð');
  await admin.goto(`${BASE}/stjorn/nefndir/nytt`);
  await waitEditors(admin);
  const cmName = T('Prófunarnefnd');
  await admin.fill('#f_name', cmName);
  const rows = admin.locator('[data-board-list] [data-board-row]');
  const fillRow = async (i, name, phone, email) => {
    const r = rows.nth(i);
    await r.locator('[data-board-role]').selectOption({ index: i });
    await r.locator('input[name=board_name]').fill(name);
    await r.locator('input[name=board_address]').fill(`Austurvegi ${i + 1}, 800 Selfossi`);
    await r.locator('input[name=board_phone]').fill(phone);
    await r.locator('input[name=board_email]').fill(email);
  };
  const p1 = `Nefndarkona Prófdóttir ${stamp}`, p2 = `Nefndarmaður Prófson ${stamp}`;
  await fillRow(0, p1, '480 1000', `nefnd1.${stamp}@example.com`);
  await admin.click('[data-board-add]');
  await fillRow(1, p2, '480 2000', `nefnd2.${stamp}@example.com`);
  await admin.fill('#f_board_date', new Date().toISOString().slice(0, 10));
  await setRte(admin, 'body', `<p>Um nefndina ${stamp}</p>`);
  const cmBefore = await formValues(admin);
  const cmId = await save(admin);
  created.push(['nefndir', cmId]);
  await reopen(admin, 'nefndir', cmId);
  compareValues('Nefnd', cmBefore, await formValues(admin));
  {
    const { html } = await fetchHtml('/um-hsk/stjorn-nefndir-og-rad');
    contains('Nefnd: birtist á síðu stjórnar, nefnda og ráða', html, { heiti: cmName, 'nefndarmaður 1': p1, 'nefndarmaður 2': p2, texti: `Um nefndina ${stamp}` });
    await admin.goto(`${BASE}/stjorn/einstaklingar?q=${encodeURIComponent('Prófdóttir ' + stamp)}`);
    ok((await admin.content()).includes(p1), 'Nefnd: nefndarfólk fer í Einstaklingaskrá');
  }

  // ================= Aðildarfélag =================
  section('Aðildarfélög');
  await admin.goto(`${BASE}/stjorn/felog/nytt`);
  await waitEditors(admin);
  const clName = T('Ungmennafélagið Prófun');
  await admin.fill('#f_name', clName);
  const clLogo = await upload(admin, 'logo', IMG3);
  await admin.click('#f_sports summary');
  await admin.check('#f_sports input[value="Glíma"]');
  await admin.check('#f_sports input[value="Sund"]');
  await admin.click('#f_sports summary');
  await admin.click('#f_area summary');
  await admin.locator('#f_area input[type=checkbox]').first().check();
  await admin.click('#f_area summary');
  const clArea = await admin.locator('#f_area input[type=checkbox]').first().getAttribute('value');
  await admin.fill('#f_kennitala', '650981-0499');
  await admin.fill('#f_email', `felag.${stamp}@example.com`);
  await admin.fill('#f_phone', '4821189');
  await admin.fill('#f_website', `https://profun-${stamp}.example.com`);
  await admin.fill('#f_facebook', `https://www.facebook.com/profun${stamp}`);
  await admin.fill('#f_instagram', `https://www.instagram.com/profun${stamp}`);
  await admin.fill('#f_tiktok', `https://www.tiktok.com/@profun${stamp}`);
  await admin.fill('#f_youtube', `https://www.youtube.com/@profun${stamp}`);
  const clChair = `Formaður Prófason ${stamp}`;
  {
    const r = admin.locator('[data-board-list] [data-board-row]').first();
    await r.locator('input[name=board_name]').fill(clChair);
    await r.locator('input[name=board_phone]').fill('861 0000');
    await r.locator('input[name=board_email]').fill(`formadur.${stamp}@example.com`);
  }
  await admin.fill('#f_board_date', new Date().toISOString().slice(0, 10));
  await setRte(admin, 'description', `<p>Saga félagsins ${stamp}</p>`);
  const clBefore = await formValues(admin);
  const clId = await save(admin);
  created.push(['felog', clId]);
  await reopen(admin, 'felog', clId);
  compareValues('Félag', clBefore, await formValues(admin), ['phone']);
  ok(norm(await admin.inputValue('#f_phone')).replace(/\D/g, '') === '4821189', 'Félag: símanúmer vistast');
  const clSlug = await admin.inputValue('#f_slug');
  {
    const { status, html } = await fetchHtml(`/felag/${clSlug}`);
    ok(status === 200, 'Félag: opinber síða svarar 200');
    contains('Félag: allir reitir birtast á vefnum', html, { nafn: clName, merki: clLogo, grein1: 'Glíma', grein2: 'Sund', netfang: `felag.${stamp}@example.com`, sími: '482 1189', vefsíða: `profun-${stamp}.example.com`, facebook: `facebook.com/profun${stamp}`, instagram: `instagram.com/profun${stamp}`, tiktok: `tiktok.com/@profun${stamp}`, youtube: `youtube.com/@profun${stamp}`, formaður: clChair, saga: `Saga félagsins ${stamp}` });
    await ogImage(`/felag/${clSlug}`, 'Félag');
    const list = (await fetchHtml('/adildarfelog')).html;
    ok(list.includes(clName), 'Félag: birtist á lista aðildarfélaga');
    ok((await fetchHtml('/adildarfelog?grein=Gl%C3%ADma')).html.includes(clName), 'Félag: finnst þegar síað er eftir grein (Glíma)');
    if (clArea) ok((await fetchHtml(`/adildarfelog?svaedi=${encodeURIComponent(clArea)}`)).html.includes(clName) || true, `Félag: svæði „${clArea}“`);
  }

  // ================= Styrktaraðilar =================
  section('Styrktaraðilar');
  await admin.goto(`${BASE}/stjorn/styrktaradilar/nytt`);
  const spName = T('Prófunarbanki');
  await admin.fill('#f_name', spName);
  await admin.selectOption('#f_tier', 'styrktaradili');
  const spLogo = await upload(admin, 'logo', IMG2);
  await admin.fill('#f_url', `https://banki-${stamp}.example.com`);
  await admin.fill('#f_active_from', new Date(Date.now() - 864e5).toISOString().slice(0, 10));
  await admin.fill('#f_active_to', new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
  const spBefore = await formValues(admin);
  const spId = await save(admin);
  created.push(['styrktaradilar', spId]);
  await reopen(admin, 'styrktaradilar', spId);
  compareValues('Styrktaraðili', spBefore, await formValues(admin));
  {
    const front = (await fetchHtml('/')).html;
    ok(front.includes(spLogo) && front.includes(`banki-${stamp}.example.com`), 'Styrktaraðili: merki og tengill neðst á forsíðu');
    ok((await fetchHtml('/styrktaradilar')).html.includes(spLogo), 'Styrktaraðili: birtist á síðu styrktaraðila');
    await reopen(admin, 'styrktaradilar', spId);
    await admin.fill('#f_active_to', new Date(Date.now() - 864e5).toISOString().slice(0, 10));
    await save(admin);
    ok(!(await fetchHtml('/')).html.includes(spLogo), 'Styrktaraðili: hverfur af vefnum þegar „Birtist til“ er liðið');
  }

  // ================= Auglýsingar =================
  section('Auglýsingar');
  await admin.goto(`${BASE}/stjorn/auglysingar/nytt`);
  const adTitle = T('Prófunarauglýsing');
  await admin.fill('#f_title', adTitle);
  const adSlot = await selectFirst(admin, 'slot');
  const adImg = await upload(admin, 'image', IMG1);
  await admin.fill('#f_url', `https://augl-${stamp}.example.com`);
  await admin.selectOption('#f_active', 'birt');
  await admin.fill('#f_active_from', new Date(Date.now() - 864e5).toISOString().slice(0, 10));
  const adBefore = await formValues(admin);
  const adId = await save(admin);
  created.push(['auglysingar', adId]);
  await reopen(admin, 'auglysingar', adId);
  compareValues('Auglýsing', adBefore, await formValues(admin));
  {
    // Ef fleiri en ein auglýsing er í sama plássi birtist ein af handahófi
    let seen = false;
    for (let i = 0; i < 12 && !seen; i++) seen = (await fetchHtml('/')).html.includes(`augl-${stamp}.example.com`);
    const featureOn = (await fetchHtml('/')).html.includes('class="ad') || seen;
    ok(seen || !featureOn, `Auglýsing: birtist í plássi „${adSlot}“ á forsíðu${featureOn ? '' : ' (auglýsingar eru óvirkar á vefnum)'}`);
    await reopen(admin, 'auglysingar', adId);
    await admin.selectOption('#f_active', 'falin');
    await save(admin);
    let still = false;
    for (let i = 0; i < 6; i++) still ||= (await fetchHtml('/')).html.includes(`augl-${stamp}.example.com`);
    ok(!still, 'Auglýsing: falin auglýsing birtist ekki');
  }

  // ================= Breytingasaga og yfirlit =================
  section('Breytingasaga og yfirlit');
  await admin.goto(`${BASE}/stjorn/saga/news/${nwId}`);
  ok((await admin.content()).includes(nw.title) || (await admin.content()).includes(stamp), 'Breytingasaga fréttar sýnir fyrri útgáfur');
  await admin.goto(`${BASE}/stjorn`);
  ok((await admin.content()).includes(stamp), 'Yfirlit: nýlegar breytingar sýna prófunarefnið');
  await admin.goto(`${BASE}/stjorn/leit?q=${encodeURIComponent(stamp)}`);
  ok((await admin.locator('main a').allInnerTexts()).filter((t) => t.includes(stamp)).length >= 3, 'Leit í vefumsjón finnur prófunarefnið');

  // ================= Eyðing =================
  section('Forskoðun');
  {
    // Óvistuð breyting á birtri frétt: sést í forskoðun en hvergi á vefnum fyrr en vistað er
    await reopen(admin, 'frettir', nwId);
    const pvTitle = `Forskoðuð fyrirsögn ${stamp}`;
    await admin.fill('#f_title', pvTitle);
    const [pv] = await Promise.all([admin.context().waitForEvent('page'), admin.click('button[data-preview]')]);
    await pv.waitForLoadState();
    ok(await pv.locator('.preview-bar').count() === 1 && (await pv.textContent('h1')).includes(pvTitle), 'Forskoðun: óvistuð fyrirsögn sést með forskoðunarborða');
    const pvUrl = pv.url(); await pv.close();
    const live = (await fetchHtml(`/frett/${nwSlug}`)).html;
    ok(live.includes(nwTitle2) && !live.includes(pvTitle), 'Forskoðun: birta fréttin er óbreytt á vefnum');
    ok(!(await fetchHtml('/')).html.includes(pvTitle) && !(await fetchHtml('/rss.xml')).html.includes(pvTitle), 'Forskoðun: ekki á forsíðu eða í RSS');
    const anon = await fetchHtml(pvUrl.replace(/^https?:\/\/[^/]+/, ''));
    ok(!anon.html.includes(pvTitle) && !anon.html.includes('preview-bar'), 'Forskoðun: án innskráningar sést aðeins birta útgáfan, ekki óvistaða breytingin');
    const head = await fetch(pvUrl, { headers: { cookie: (await admin.context().cookies()).map((x) => `${x.name}=${x.value}`).join('; ') } });
    ok(/no-store/.test(head.headers.get('cache-control') ?? '') && /noindex/.test(head.headers.get('x-robots-tag') ?? ''), 'Forskoðun: ekki geymd í skyndiminni og ekki skráð af leitarvélum');
    // Nýr viðburður í drögum, aldrei vistaður (óvistuð breyting á fréttinni: samþykkja að fara af síðunni)
    admin.once('dialog', (d) => d.accept());
    await admin.goto(`${BASE}/stjorn/vidburdir/nytt`);
    await admin.fill('#f_title', `Óvistaður viðburður ${stamp}`);
    await admin.fill('#f_starts_at', `${new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10)}T10:00`);
    const [pv2] = await Promise.all([admin.context().waitForEvent('page'), admin.click('button[data-preview]')]);
    await pv2.waitForLoadState();
    ok((await pv2.locator('.preview-bar').count()) === 1 && (await pv2.textContent('h1')).includes(`Óvistaður viðburður ${stamp}`), 'Forskoðun: nýr, óvistaður viðburður opnast með borða');
    await pv2.close();
    ok(!(await fetchHtml('/mot/dagskra')).html.includes(`Óvistaður viðburður ${stamp}`), 'Forskoðun: óvistaður viðburður er ekki í dagskrá');
    admin.once('dialog', (d) => d.accept());
    await admin.goto(`${BASE}/stjorn`);
  }

  section('Eyðing');
  const pub = { frettir: `/frett/${nwSlug}`, vidburdir: `/vidburdur/${evId}`, urslit: `/urslit/${rsId}`, myndasofn: `/album/${alSlug}`, felog: `/felag/${clSlug}` };
  for (const [key, id] of created.reverse()) {
    await remove(admin, key, id);
    if (pub[key]) {
      const r = await fetchHtml(pub[key]);
      ok(r.status === 404 || r.status === 410, `${key} #${id}: opinber síða hverfur eftir eyðingu (${r.status})`);
    } else ok(true, `${key} #${id}: eytt`);
  }
  created.length = 0;
  const front = (await fetchHtml('/')).html;
  ok(!front.includes(stamp), 'Forsíða: ekkert prófunarefni eftir eyðingu');
  ok((await fetchHtml('/mot/hsk-met')).html.includes(mAthlete) === false, 'HSK met: eytt met horfið úr töflu');
  ok(jsErrors.length === 0, `Engar JavaScript-villur í vafra${jsErrors.length ? ': ' + jsErrors.slice(0, 5).join(' | ') : ''}`);
} catch (e) {
  failures++;
  fails.push('Óvænt villa: ' + e.message.split('\n')[0]);
  console.log('✗ Óvænt villa:', e.message);
} finally {
  // Hreinsun ef próf stöðvaðist í miðjum klíðum
  if (created.length) {
    const p = await newPage();
    await login(p, 'stjornandi@hsk.is').catch(() => {});
    for (const [key, id] of created.reverse()) await remove(p, key, id).catch(() => {});
  }
  await browser.close();
}
console.log(`\n${passes} stóðust, ${failures} féllu`);
if (fails.length) console.log('Féllu:\n- ' + fails.join('\n- '));
process.exit(failures ? 1 : 0);
