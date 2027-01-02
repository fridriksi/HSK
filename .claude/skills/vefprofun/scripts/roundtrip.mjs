#!/usr/bin/env node
// Almenn fram-og-til-baka prófun á vefumsjón (CMS).
// Fyrir hverja efnistegund í stillingaskránni: opnar „nýtt“-formið, fyllir ALLA reiti sjálfkrafa eftir gerð,
// hleður upp mynd/PDF, vistar, opnar færsluna aftur og ber hvern reit saman, skoðar opinbera síðu og
// yfirlitssíður (t.d. forsíðu) og eyðir að lokum.
//
//   node roundtrip.mjs config.json            (sjá examples/config.example.json)
//   node roundtrip.mjs config.json --keep     (eyðir ekki prófunarefni)
//   node roundtrip.mjs config.json --only=frettir,vidburdir
//
// Krefst Playwright (require('playwright')). Keyrið aðeins á staðbundnum vef eða prófunarvef, aldrei á raunvef
// nema notandinn biðji sérstaklega um það: prófið býr til og eyðir efni.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';

const require = createRequire(join(process.cwd(), 'x.js'));
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = createRequire(import.meta.url)('playwright')); }

const args = process.argv.slice(2);
const cfgPath = args.find((a) => !a.startsWith('--'));
if (!cfgPath) { console.error('Notkun: node roundtrip.mjs config.json [--keep] [--only=a,b]'); process.exit(2); }
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const cfgDir = dirname(resolve(cfgPath));
const KEEP = args.includes('--keep');
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const BASE = (process.env.BASE || cfg.base).replace(/\/$/, '');
if (!cfg.allowRemote && !/localhost|127\.0\.0\.1/.test(BASE)) {
  console.error(`Neita að keyra á ${BASE}: setjið "allowRemote": true í stillingar ef þetta er prófunarvefur.`); process.exit(2);
}

// ---------- Niðurstöður ----------
const stamp = Date.now().toString(36).slice(-5);
let passes = 0; const fails = [], warns = [];
const ok = (c, m) => { console.log(`${c ? '✓' : '✗'} ${m}`); c ? passes++ : fails.push(m); return c; };
const warn = (m) => { console.log(`! ${m}`); warns.push(m); };
const head = (t) => console.log(`\n== ${t} ==`);

// ---------- Prófunarskrár ----------
const dir = mkdtempSync(join(tmpdir(), 'vefprofun-'));
const PDF = join(dir, `profun-${stamp}.pdf`);
writeFileSync(PDF, '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
// 1×1 PNG nema mynd sé gefin í stillingum
const PNG = cfg.image ? resolve(cfgDir, cfg.image) : join(dir, `mynd-${stamp}.png`);
if (!cfg.image) writeFileSync(PNG, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

// ---------- Hjálparföll ----------
const norm = (s) => String(s ?? '').replace(/&nbsp;| /g, ' ').replace(/\s+/g, ' ').trim();
const unesc = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const fill = (tpl, vars) => String(tpl).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
async function get(path) {
  const r = await fetch(BASE + path, { redirect: 'follow' }).catch(() => null);
  return { status: r?.status ?? 0, html: r && r.status === 200 ? unesc(await r.text()) : '' };
}

const browser = await chromium.launch();
const jsErrors = [];
async function newPage() {
  const ctx = await browser.newContext();
  for (const [pattern, localDir] of Object.entries(cfg.routeLocal ?? {})) {
    // T.d. ritill af CDN borinn fram úr node_modules (prófunarumhverfi án netaðgangs)
    await ctx.route(new RegExp(pattern), (r) => {
      const m = r.request().url().match(new RegExp(pattern + '(.*)$'));
      const file = join(resolve(cfgDir, localDir), (m?.[1] ?? '').split('?')[0]);
      return existsSync(file) ? r.fulfill({ path: file }) : r.fulfill({ status: 404 });
    });
  }
  for (const pattern of cfg.blockHosts ?? []) await ctx.route(new RegExp(pattern), (r) => r.abort());
  // Staðfestingargluggar: bæði confirm() vafrans og <dialog> á síðunni (selector í cfg.confirmOk)
  if (cfg.confirmOk) await ctx.addInitScript((sel) => {
    new MutationObserver(() => { const b = document.querySelector(sel); if (b && !b.__c) { b.__c = 1; setTimeout(() => { b.__c = 0; b.click(); }, 0); } })
      .observe(document, { subtree: true, childList: true, attributes: true });
  }, cfg.confirmOk);
  const p = await ctx.newPage();
  p.on('dialog', (d) => d.accept());
  p.on('pageerror', (e) => jsErrors.push(`${p.url()}: ${e.message}`));
  return p;
}
/** Innskráning eftir skrefum í cfg.login: [{goto}, {fill:[sel,val]}, {click}, {waitForURL}] */
async function login(page) {
  for (const s of cfg.login ?? []) {
    if (s.goto) await page.goto(BASE + s.goto);
    if (s.fill) await page.fill(s.fill[0], fill(s.fill[1], process.env));
    if (s.click) await page.click(s.click);
    if (s.waitForURL) await page.waitForURL(new RegExp(s.waitForURL), { timeout: 20000 });
    if (s.waitFor) await page.waitForSelector(s.waitFor, { timeout: 20000 });
  }
}

/** Fyllir alla reiti í forminu eftir gerð. Skilar textagildum sem ættu að sjást á vefnum. */
async function autofill(page, formSel, t) {
  const over = t.values ?? {};
  const vis = {};
  // Ritlar (TinyMCE) bíða þar til þeir eru tilbúnir
  await page.waitForFunction(() => !window.tinymce || tinymce.get().every((e) => e.initialized), null, { timeout: 20000 }).catch(() => {});
  const controls = await page.evaluate((sel) => [...document.querySelector(sel).querySelectorAll('input,select,textarea')].filter((el) => el.name || el.type === 'file').map((el, i) => {
    el.dataset.vpIdx = String(i);
    const box = el.closest('.field, .form-group, label, div');
    return { i, tag: el.tagName, type: el.type, name: el.name, id: el.id, hidden: el.type === 'hidden' || (el.offsetParent === null && el.type !== 'file'), required: el.required, inTemplate: !!el.closest('template'), rte: !!(window.tinymce && el.id && tinymce.get(el.id)), label: (document.querySelector(`label[for="${el.id}"]`)?.textContent || box?.querySelector('label,span')?.textContent || el.name || '').trim().slice(0, 40) };
  }), formSel);
  const files = [];
  for (const c of controls) {
    if (c.inTemplate || (t.skip ?? []).includes(c.name)) continue;
    const loc = page.locator(`[data-vp-idx="${c.i}"]`);
    const name = c.name || c.id;
    const label = c.label || name;
    try {
      if (c.name in over) {
        const v = fill(over[c.name], { stamp, today: day(0), week: day(7) });
        if (c.tag === 'SELECT') await loc.selectOption(v); else if (c.rte) await page.evaluate(([id, h]) => tinymce.get(id).setContent(h), [c.id, v]); else await loc.fill(v);
        if (c.tag !== 'SELECT') vis[name] = v.replace(/<[^>]+>/g, ' ');
        continue;
      }
      if (c.type === 'file') { files.push({ c, loc }); continue; }
      if (c.hidden || c.type === 'submit' || c.type === 'button') continue;
      if (c.rte) {
        const h = `<h2>Millifyrirsögn ${stamp}</h2><p>Texti ${label} ${stamp} með <strong>feitletri</strong> og <em>skáletri</em>.</p><ul><li>Liður ${stamp}</li></ul><table><tbody><tr><td>Reitur ${stamp}</td><td>8,45</td></tr></tbody></table>`;
        await page.evaluate(([id, v]) => tinymce.get(id).setContent(v), [c.id, h]);
        vis[name] = `Texti ${label} ${stamp}`;
      } else if (c.tag === 'SELECT') {
        const v = await loc.evaluate((el) => [...el.options].find((o) => o.value && !o.disabled && !/^(annað|other)$/i.test(o.value))?.value);
        if (v) await loc.selectOption(v);
      } else if (c.type === 'checkbox' || c.type === 'radio') {
        if (!(await loc.isChecked())) await loc.check({ force: true }).catch(() => {});
      } else {
        const v = { email: `profun.${stamp}@example.com`, url: `https://example.com/${stamp}/${name}`, number: '42', date: day(7), 'datetime-local': `${day(7)}T14:30`, time: '14:30', tel: '5551234', color: '#336699', range: null, search: null }[c.type];
        if (v === null) continue;
        const val = v ?? (c.tag === 'TEXTAREA' ? `${label} lengri texti ${stamp}` : `${label} ${stamp}`.slice(0, 60));
        await loc.fill(val);
        if (v === undefined) vis[name] = val;
      }
    } catch (e) { warn(`${t.name}: gat ekki fyllt „${label}“ (${e.message.split('\n')[0]})`); }
  }
  // Upphleðslur: mynd fyrir myndareiti (accept image/*), annars PDF
  for (const { c, loc } of files) {
    const accept = (await loc.getAttribute('accept')) || '';
    const multiple = await loc.evaluate((el) => el.multiple);
    const f = /image/.test(accept) || /mynd|image|logo|merki|cover/i.test(c.name + c.label) ? PNG : PDF;
    await loc.setInputFiles(multiple ? [f] : f).catch((e) => warn(`${t.name}: upphleðsla í „${c.label}“ mistókst (${e.message.split('\n')[0]})`));
  }
  if (files.length) await page.waitForLoadState('networkidle').catch(() => {});
  if (t.afterFill) await page.waitForTimeout(t.afterFill);
  return vis;
}

/** Öll gildi formsins (til samanburðar eftir vistun) */
const formValues = (page, sel) => page.evaluate((s) => {
  const out = {};
  for (const el of document.querySelector(s).querySelectorAll('[name]')) {
    if (el.type === 'file' || el.type === 'submit' || el.type === 'password' || el.closest('template')) continue;
    if ((el.type === 'checkbox' || el.type === 'radio') && !el.checked) continue;
    const v = window.tinymce && el.id && tinymce.get(el.id) ? tinymce.get(el.id).getContent() : el.value;
    (out[el.name] ??= []).push(v);
  }
  return out;
}, sel);

// ---------- Keyrsla ----------
const created = [];
try {
  const admin = await newPage();
  await login(admin);
  for (const t of cfg.types) {
    if (ONLY.length && !ONLY.includes(t.name)) continue;
    head(t.name);
    const formSel = t.form || cfg.form || 'form';
    await admin.goto(BASE + t.new);
    await admin.waitForSelector(formSel);
    const vis = await autofill(admin, formSel, t);
    const before = await formValues(admin, formSel);
    const saveSel = t.save || cfg.save || 'button[type=submit], form button:not([type=button])';
    await Promise.all([admin.waitForURL(new RegExp(t.savedUrl || cfg.savedUrl), { timeout: 30000 }), admin.locator(`${formSel} ${saveSel}`).first().click()]);
    const editUrl = admin.url().split('#')[0];
    const id = (admin.url().match(new RegExp(t.idPattern || cfg.idPattern || '/(\\d+)')) || [])[1];
    ok(!!id, `${t.name}: vistað (${admin.url().replace(BASE, '')})`);
    created.push({ t, id, editUrl });
    if (cfg.errorSelector && await admin.locator(cfg.errorSelector).count()) ok(false, `${t.name}: villuboð eftir vistun: ${await admin.locator(cfg.errorSelector).first().innerText()}`);

    // Fram og til baka: opna aftur og bera saman reit fyrir reit
    await admin.goto(t.edit ? BASE + fill(t.edit, { id }) : editUrl);
    await admin.waitForSelector(formSel);
    await admin.waitForFunction(() => !window.tinymce || tinymce.get().every((e) => e.initialized), null, { timeout: 20000 }).catch(() => {});
    const after = await formValues(admin, formSel);
    const ignore = new Set([...(cfg.ignoreFields ?? []), ...(t.ignoreFields ?? [])]);
    const diffs = Object.keys(before).filter((k) => !ignore.has(k) && norm(before[k].join('|')) !== norm((after[k] ?? []).join('|')))
      .map((k) => `${k}: „${norm(before[k].join('|')).slice(0, 60)}“ → „${norm((after[k] ?? []).join('|')).slice(0, 60)}“`);
    ok(diffs.length === 0, `${t.name}: öll gildi haldast eftir vistun${diffs.length ? ' — ' + diffs.join('; ') : ''}`);

    // Opinber síða og yfirlitssíður
    const slug = t.slugField ? await admin.inputValue(`[name="${t.slugField}"]`).catch(() => '') : '';
    const vars = { id, slug, stamp };
    if (t.public) {
      const { status, html } = await get(fill(t.public, vars));
      ok(status === 200, `${t.name}: opinber síða ${fill(t.public, vars)} svarar 200 (${status})`);
      const expected = t.publicFields ? Object.fromEntries(Object.entries(vis).filter(([k]) => t.publicFields.includes(k))) : vis;
      const missing = Object.entries(expected).filter(([, v]) => !norm(html).includes(norm(v))).map(([k]) => k);
      if (t.publicFields) ok(missing.length === 0, `${t.name}: reitir birtast á vefnum${missing.length ? ' — vantar: ' + missing.join(', ') : ''}`);
      else if (missing.length) warn(`${t.name}: reitir sem sjást ekki á opinberri síðu (getur verið eðlilegt): ${missing.join(', ')}`);
      if (cfg.checkOgImage) {
        const m = html.match(/<meta property="og:image" content="([^"]+)"/);
        const r = m ? await fetch(m[1].replace(/^https?:\/\/[^/]+/, BASE)).catch(() => null) : null;
        ok(!!m && /^https?:\/\//.test(m[1]) && r?.status === 200, `${t.name}: og:image er full slóð og svarar 200`);
      }
      for (const src of [...html.matchAll(/<img[^>]+src="(\/[^"]+)"/g)].map((x) => x[1]).slice(0, 6)) {
        const r = await fetch(BASE + src).catch(() => null);
        if (r?.status !== 200) ok(false, `${t.name}: mynd ${src} svarar ${r?.status}`);
      }
    }
    const marker = vis[t.titleField] ?? Object.values(vis)[0];
    for (const path of t.listedOn ?? []) ok(norm((await get(fill(path, vars))).html).includes(norm(marker)), `${t.name}: birtist á ${path}`);
  }

  // Eyðing
  if (!KEEP) {
    head('Eyðing');
    for (const c of created.reverse()) {
      if (!c.t.delete) { warn(`${c.t.name} #${c.id}: engin eyðingarleið í stillingum; eyðið handvirkt`); continue; }
      await admin.goto(c.t.edit ? BASE + fill(c.t.edit, { id: c.id }) : c.editUrl);
      await Promise.all([admin.waitForURL(new RegExp(c.t.deletedUrl || cfg.deletedUrl || '.'), { timeout: 20000 }), admin.click(c.t.delete)]);
      if (c.t.public && !c.t.public.includes('{slug}')) { const { status } = await get(fill(c.t.public, { id: c.id })); ok(status === 404 || status === 410, `${c.t.name} #${c.id}: opinber síða horfin eftir eyðingu (${status})`); }
      else ok(true, `${c.t.name} #${c.id}: eytt`);
    }
    const front = (await get('/')).html;
    ok(!front.includes(stamp), 'Forsíða: ekkert prófunarefni eftir eyðingu');
  }
  ok(jsErrors.length === 0, `Engar JavaScript-villur${jsErrors.length ? ': ' + jsErrors.slice(0, 5).join(' | ') : ''}`);
} catch (e) {
  fails.push('Óvænt villa: ' + e.message.split('\n')[0]);
  console.log('✗ Óvænt villa:', e.message);
} finally {
  await browser.close();
}
console.log(`\n${passes} stóðust, ${fails.length} féllu, ${warns.length} ábendingar (merki prófunar: ${stamp})`);
if (fails.length) console.log('Féllu:\n- ' + fails.join('\n- '));
process.exit(fails.length ? 1 : 0);
