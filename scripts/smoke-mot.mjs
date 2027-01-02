// Prófar mótakerfið í vafra á staðbundnum þjóni (npm run dev): mót, greinar, keppendur, skráning árangurs
// (hlaup, stökk með vindi, hástökk), stigakeppni, CSV, greinastjóra án nets, birtingu á vef og Roster-innlestur.
// Krefst sömu .dev.vars og smoke-test.mjs (stjornandi@hsk.is er eigandi viðbótarinnar). Skilur rofa vefsins eftir lokaðan.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:8787';
const SHOT = process.env.SHOT_DIR || '';
let fails = 0;
const ok = (c, m) => { console.log(`${c ? '✓' : '✗'} ${m}`); if (!c) fails++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addCookies([{ name: 'hsk_syn', value: 'master', url: BASE }]); // eigandinn prófar í Master-sýn (allar viðbætur)
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
async function login(p, email) {
  await p.goto(`${BASE}/stjorn/innskraning/gleymt`);
  await p.fill('#email', email);
  await p.click('button:has-text("Senda tengil")');
  await p.locator('.dev-box a').click(); await p.click('form[action="/stjorn/innskra"] button');
  await p.waitForURL(/adgangur/);
  await p.goto(`${BASE}/stjorn`);
}
const openDet = async (p, sel) => { const d = p.locator(`details:has(${sel})`).first(); if (!(await d.evaluate((e) => e.open))) await d.locator('summary').first().click(); };
await login(page, 'stjornandi@hsk.is');
await page.goto(`${BASE}/stjorn/mot`);
ok(await page.locator('h1:has-text("Mótakerfi")').count() === 1, 'Mótakerfi opnast hjá eiganda');
const name = 'Prófmót ' + Date.now().toString(36);
await openDet(page, '.mot-create'); await page.fill('.mot-create [name=name]', name);
await page.selectOption('.mot-create [name=kind]', 'aldursflokkamot');
await page.fill('.mot-create [name=location]', 'Selfossvöllur');
await page.fill('.mot-create [name=start_date]', '2027-06-15');
await page.click('.mot-create button');
await page.waitForURL(/\/stjorn\/mot\/\d+/);
const id = page.url().match(/mot\/(\d+)/)[1];
await openDet(page, '.mot-add-events');
for (const g of ['60m', 'Langstökk', 'Hástökk', 'Kúluvarp']) await page.check(`.mot-add-events input[name=g][value="${g}"]`);
await page.fill('.mot-add-events [name=categories]', '12 ára');
await page.fill('.mot-add-events [name=time]', '10:00');
await page.click('.mot-add-events button');
await page.waitForLoadState();
ok(await page.locator('a:has-text("Langstökk kvk · 12 ára")').count() === 1, 'Greinar búnar til (Langstökk kvk 12 ára)');
// Keppendur
await page.goto(`${BASE}/stjorn/mot/${id}/keppendur`);
const opts = await page.locator('.mot-athlete-form [name=club_id] option').evaluateAll((os) => os.map((o) => [o.value, o.textContent]));
const realClubs = opts.filter(([v]) => v);
// Gild kennitala (vartala reiknuð) úr fæðingardegi, raðnúmeri og öld: sama kennitala í hverri keyrslu
const kt = (ddmm, yyyy, n = 20) => { for (let i = n; i < 99; i++) { const b = ddmm + yyyy.slice(2) + String(i); const sum = [3, 2, 7, 6, 5, 4, 3, 2].reduce((t, w, j) => t + w * Number(b[j]), 0); let k = 11 - (sum % 11); if (k === 11) k = 0; if (k < 10) return b + k + (yyyy < '2000' ? '9' : '0'); } };
const people = [['Anna Prufa', kt('0101', '2015', 21), 'kvk', 0], ['Bára Prufa', kt('0202', '2015', 22), 'kvk', 1], ['Dísa Prufa', kt('0303', '2015', 23), 'kvk', 0], ['Gestur Gestsson', kt('0404', '2015', 24), 'kk', -1], ['Jón Prufa', kt('0505', '2015', 25), 'kk', 1]];
const register = async (pg, mid, [n, y, g, ci]) => {
  await pg.goto(`${BASE}/stjorn/mot/${mid}/keppendur`);
  await openDet(pg, '.mot-athlete-form');
  await pg.fill('.mot-athlete-form [name=name]', n);
  await pg.fill('.mot-athlete-form [name=kt]', y);
  await pg.selectOption('.mot-athlete-form [name=gender]', g);
  await pg.selectOption('.mot-athlete-form [name=club_id]', ci < 0 ? '' : realClubs[ci][0]);
  if (ci < 0) await pg.fill('.mot-athlete-form [name=club_name]', 'FH');
  const boxes = pg.locator(`.mot-evpick[data-gender=${g}] input`);
  for (let i = 0; i < await boxes.count(); i++) await boxes.nth(i).check();
  await pg.click('.mot-athlete-form button:has-text("Skrá keppanda")');
  await pg.waitForLoadState();
};
for (const p of people) {
  await register(page, id, p);
  if (p[3] < 0) {
    // 6. gr. reglugerðar: gestir aðeins með samþykki stjórnar frjálsíþróttaráðs
    ok(/6\. gr/.test(await page.locator('.mot-athugid').textContent().catch(() => '')), 'Gestur ekki skráður í greinar án samþykkis (6. gr.)');
    await page.goto(`${BASE}/stjorn/mot/${id}/stillingar`);
    await page.check('[name=guests_allowed]');
    await Promise.all([page.waitForNavigation(), page.click('.mot-settings button')]);
    await register(page, id, p);
    ok(await page.locator('.mot-athugid').count() === 0, 'Gestur skráður þegar gestir eru leyfðir');
  }
}
// 5. gr.: ekki keppt upp fyrir sig í aldri
await register(page, id, ['Yngri Prufa', kt('0606', '2016', 26), 'kk', 0]);
ok(/5\. gr/.test(await page.locator('.mot-athugid').textContent().catch(() => '')), 'Ellefu ára ekki skráður í 12 ára flokk (5. gr.)');
await page.goto(`${BASE}/stjorn/mot/${id}/keppendur`);
ok((await page.locator('tbody tr:has-text("Prufa"), tbody tr:has-text("Gestur")').count()) >= 5, 'Keppendur skráðir');
// 60m kvk
await page.goto(`${BASE}/stjorn/mot/${id}`);
await page.click('a:has-text("60m kvk · 12 ára")');
await page.waitForLoadState();
const ev60 = page.url();
const res = page.locator('.mot-res');
await res.nth(0).fill('9,85'); await res.nth(1).fill('9.60'); await res.nth(2).fill('10.1');
await page.click('.mot-save .btn');
await page.waitForLoadState('networkidle');
await page.waitForTimeout(800);
const places = await page.locator('.mot-tbl tbody tr td:first-child').allTextContents();
ok(places.join(',') === '2,1,3', `Sæti í 60m reiknuð: ${places.join(',')}`);
ok((await res.nth(2).inputValue()) === '10.10', 'Tími sniðinn 10.10');
// Langstökk kvk með vindi
await page.goto(`${BASE}/stjorn/mot/${id}`);
await page.click('a:has-text("Langstökk kvk · 12 ára")');
await page.waitForLoadState();
const att = page.locator('.mot-card');
const fillAtt = async (k, vals, winds) => { for (const [i, v] of vals.entries()) { await att.nth(k).locator(`input[name$="_${i + 1}"]:not(.mot-aw)`).first().fill(v); if (winds) await att.nth(k).locator('.mot-aw').nth(i).fill(winds[i]); } };
ok(await att.nth(0).locator('.mot-aw').count() > 0, 'Vindreitir í langstökki utanhúss');
await fillAtt(0, ['3.50', 'x', '3.80', '-'], ['+1.0', '', '+2.1', '']);
await fillAtt(1, ['3.80', '3.60', 'x', 'x'], ['0.5', '0', '', '']);
await fillAtt(2, ['x', 'x', 'x', 'x']);
await page.click('.mot-save .btn');
await page.waitForLoadState('networkidle'); await page.waitForTimeout(800);
const best = await page.locator('.mot-best').allTextContents();
const lp = await page.locator('.mot-place').allTextContents();
ok(best.slice(0, 2).join(',') === '3.80,3.80' && lp.slice(0, 2).join(',') === '2,1', `Jafntefli í langstökki ráðið af næstbestu: sæti ${lp.join(',')} best ${best.join(',')}`);
if (SHOT) await page.screenshot({ path: SHOT + 'langstokk.png', fullPage: true });
// Hástökk kvk
await page.goto(`${BASE}/stjorn/mot/${id}`);
await page.click('a:has-text("Hástökk kvk · 12 ára")');
await page.waitForLoadState();
await page.fill('[name=bars]', '1.00 1.05 1.10');
await page.click('.mot-save .btn');
await page.waitForLoadState('networkidle'); await page.waitForTimeout(800);
const h = page.locator('.mot-h');
ok(await h.count() === 9, `Hæðatafla 3×3 (${await h.count()})`);
const hv = ['o', 'xo', 'xxx', 'o', 'o', 'xxx', 'xo', 'xxx', ''];
for (const [i, v] of hv.entries()) await h.nth(i).fill(v);
await page.click('.mot-save .btn');
await page.waitForLoadState('networkidle'); await page.waitForTimeout(800);
const hp = await page.locator('.mot-height tbody tr td:first-child').allTextContents();
ok(hp.join(',') === '2,1,3', `Hástökk: sæti eftir felldum ${hp.join(',')}`);
// Úrslit og stig
await page.goto(`${BASE}/stjorn/mot/${id}/urslit`);
const team = await page.locator('.mot-team tbody tr').allTextContents();
ok(team.length >= 2 && /\d/.test(team[0]), 'Stigatafla birtist: ' + team.slice(0, 2).join(' | '));
if (SHOT) await page.screenshot({ path: SHOT + 'urslit.png', fullPage: true });
// CSV
for (const k of ['urslit', 'tilraunir', 'stig']) {
  const r = await page.request.get(`${BASE}/stjorn/mot/${id}/csv/${k}`);
  const t = await r.text();
  ok(r.ok() && t.startsWith('﻿') && t.includes(';'), `CSV ${k}: ${t.split('\r\n')[0].slice(1, 80)}`);
  if (k === 'tilraunir') ok(t.includes('3.80 / +2.1') && t.includes('1.05 / xo'), 'Tilraunir með vindi og hæðum eins og í Roster');
  if (k === 'urslit') ok(t.includes('60m · Girls · 12 years · Final'), 'Roster-heiti greinar í CSV');
}
// Greinastjóri
await page.goto(`${BASE}/stjorn/mot/${id}/greinastjorar`);
await page.fill('form [name=name]', 'Foreldri Prufa');
await page.click('form button:has-text("Búa til tengil")');
await page.waitForLoadState();
const link = await page.locator('.mot-link input').first().inputValue();
ok(link.includes('/motaskraning/'), 'Tengill greinastjóra búinn til');
const anon = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
const op = await anon.newPage();
await op.goto(link);
ok(await op.locator('.mot-off-list li').count() === 8, 'Greinastjóri sér allar greinar án innskráningar');
await op.click('.mot-off-list a:has-text("Kúluvarp kk")');
await op.waitForLoadState();
await op.locator('.mot-card').first().locator('input').first().fill('8,42');
await op.click('.mot-save .btn');
await op.waitForLoadState('networkidle'); await op.waitForTimeout(800);
ok((await op.locator('.mot-best').first().textContent()) === '8.42', 'Greinastjóri vistar kast');
if (SHOT) await op.screenshot({ path: SHOT + 'simi-kast.png', fullPage: true });
// Án nets: skráning bíður í símanum
await anon.setOffline(true);
await op.locator('.mot-card').first().locator('input').nth(1).fill('8.90');
await op.click('.mot-save .btn');
await op.waitForTimeout(600);
ok(await op.locator('[data-mot-offline]').isVisible(), 'Án nets: skráning geymd í símanum');
await anon.setOffline(false);
await op.waitForTimeout(16500);
await op.reload();
ok((await op.locator('.mot-best').first().textContent()) === '8.90', 'Skráningin barst þegar netið kom aftur');
// Vefurinn: lokað sjálfgefið fyrir almenning
const pub = await anon.newPage();
const r1 = await pub.goto(`${BASE}/mot/beint`);
ok(r1.status() === 404, 'Mót í beinni lokað almenningi meðan rofinn er af');
await page.goto(`${BASE}/stjorn/mot/${id}/stillingar`);
await page.check('[name=published]');
await page.selectOption('[name=status]', 'i_gangi');
await Promise.all([page.waitForNavigation(), page.click('.mot-settings button')]);
await page.goto(`${BASE}/stjorn/master`);
await page.check('#feat_mot_vefur');
await Promise.all([page.waitForNavigation(), page.click('form[action="/stjorn/master"] button')]);
const r2 = await pub.goto(`${BASE}/mot/beint`);
ok(r2.status() === 200 && await pub.locator(`text=${name}`).count() > 0, 'Mótið birtist á vefnum eftir að kveikt er');
await pub.click(`text=${name}`);
await pub.waitForLoadState();
ok(await pub.locator('.mot-ev').count() === 8, 'Lifandi úrslit: allar greinar');
const og = await pub.locator('meta[property="og:image"]').getAttribute('content');
ok(og?.startsWith('http'), 'og:image með fullri slóð: ' + og);
if (SHOT) await pub.screenshot({ path: SHOT + 'vefur-simi.png', fullPage: true });
// Greinar samkvæmt reglugerð (3. gr. a) og hámark greina (4. gr.)
await page.goto(`${BASE}/stjorn/mot`);
await openDet(page, '.mot-create');
await page.fill('.mot-create [name=name]', 'Héraðsmót utanhúss ' + Date.now().toString(36));
await page.selectOption('.mot-create [name=kind]', 'heradsmot');
await page.fill('.mot-create [name=start_date]', '2027-07-10');
await page.click('.mot-create button');
await page.waitForURL(/\/stjorn\/mot\/\d+/);
const id3 = page.url().match(/mot\/(\d+)/)[1];
await page.selectOption('.mot-reg [name=variant]', 'uti');
await page.click('.mot-reg button');
await page.waitForLoadState();
ok(await page.locator('a.btn:has-text("Skrá árangur")').count() === 31, 'Héraðsmót utanhúss: 31 grein samkvæmt reglugerð');
await register(page, id3, ['Margreyndur Prufa', kt('0707', '1995', 27), 'kk', 0]);
ok(/4\. gr/.test(await page.locator('.mot-athugid').textContent().catch(() => '')), 'Héraðsmót: skráning í fleiri en 6 greinar stöðvuð (4. gr.)');
// Kennitölur: skylda, leit í einstaklingaskrá, aðeins stjórnendur sjá
await register(page, id3, ['Óþekktur Prufuson', '', 'kk', 0]);
ok(/Kennitölu vantar/.test(await page.locator('.mot-athugid').textContent().catch(() => '')), 'Kennitala er skylda (óþekktur einstaklingur ekki skráður)');
await register(page, id3, ['Margreyndur Prufa', '1234567890', 'kk', 0]);
ok(/ekki gild/.test(await page.locator('.mot-athugid').textContent().catch(() => '')), 'Ógild kennitala stöðvuð');
await page.goto(`${BASE}/stjorn/mot/${id3}/keppendur`);
await openDet(page, '.mot-athlete-form');
await page.fill('.mot-athlete-form [name=name]', 'Margreyndur Pru');
await page.waitForSelector('.mot-psuggest button', { timeout: 4000 }).catch(() => {});
ok(await page.locator('.mot-psuggest button:has-text("Margreyndur Prufa")').count() > 0, 'Leit í einstaklingaskrá finnur keppanda');
ok(!(await page.content()).includes(kt('0707', '1995', 27)) && (await page.content()).includes('07.07.1995'), 'Kennitala birtist ekki í skráningu, aðeins fæðingardagur');
await page.goto(`${BASE}/stjorn/keppendur/margreyndur-prufa`);
ok((await page.locator('.kt-panel').textContent()).includes('070795-****'), 'Keppandasíða: felld kennitala');
await page.click('.kt-panel button:has-text("Sýna kennitölu")');
await page.waitForLoadState();
const full = kt('0707', '1995', 27);
ok((await page.locator('.kt-panel code').textContent()) === `${full.slice(0, 6)}-${full.slice(6)}`, 'Stjórnandi sér kennitöluna');
ok(/skoðaði kennitölu/.test(await page.locator('.kt-log').textContent()), 'Uppfletting skráð');


// Roster-innlestur: Héraðsmót inni 2026
await page.goto(`${BASE}/stjorn/mot`);
await openDet(page, '.mot-create'); await page.fill('.mot-create [name=name]', 'Héraðsmót innanhúss (Roster) ' + Date.now().toString(36));
await page.selectOption('.mot-create [name=kind]', 'heradsmot');
await page.fill('.mot-create [name=start_date]', '2026-03-20');
await page.check('.mot-create [name=indoor]');
await page.click('.mot-create button');
await page.waitForURL(/\/stjorn\/mot\/\d+/);
const id2 = page.url().match(/mot\/(\d+)/)[1];
await page.locator('summary:has-text("Lesa inn úrslit úr Roster")').click();
await page.fill('textarea[name=text]', readFileSync(new URL('./fixtures/frjalsar_heradsm_inni_2026_ursl.txt', import.meta.url), 'utf8'));
await page.click('button:has-text("Lesa inn")');
await page.waitForLoadState();
await page.goto(`${BASE}/stjorn/mot/${id2}/urslit`);
const t2 = await page.locator('.mot-team tbody tr').first().textContent();
ok(t2.includes('Selfoss') && t2.includes('105.67'), 'Roster-innlestur: Selfoss 105.67 eins og í Roster: ' + t2);
if (SHOT) await page.screenshot({ path: SHOT + 'roster.png', fullPage: false });
// Loka vefnum aftur (sjálfgefið)
await page.goto(`${BASE}/stjorn/master`);
await page.uncheck('#feat_mot_vefur');
await Promise.all([page.waitForNavigation(), page.click('form[action="/stjorn/master"] button')]);
await browser.close();
console.log(fails ? `\n${fails} mótakerfispróf mistókust` : '\nÖll mótakerfispróf í vafra stóðust');
process.exit(fails ? 1 : 0);
