// Úttekt á útliti: flakkar um vefinn (eða vefumsjón) á staðbundnum þjóni og flokkar
// reiti, töflur, hnappa, fyrirsagnir og bil eftir reiknuðu útliti. Hver flokkur á að vera einn af
// þeim sem docs/stadall.md lýsir; frávik sjást sem fámennir flokkar.
//
// Notkun (með `npx wrangler dev --port 8787` í gangi):
//   node scripts/ui-audit.mjs /stjorn 200   # vefumsjón (innskráning með dev-tengli)
//   node scripts/ui-audit.mjs / 200         # opinberi vefurinn
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.BASE || 'http://localhost:8787';
const START = process.argv[2] || '/';
const MAX = Number(process.argv[3] || 150);
const admin = START.startsWith('/stjorn');

const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
if (admin) {
  await p.goto(`${BASE}/stjorn/innskraning/gleymt`);
  await p.fill('#email', 'stjornandi@hsk.is');
  await p.click('button:has-text("Senda tengil")');
  await p.locator('.dev-box a').click(); await p.click('form[action="/stjorn/innskra"] button');
  await p.waitForURL(/adgangur/);
  await p.goto(`${BASE}/stjorn`);
}

const seen = new Set(), queue = [START], patSeen = new Map();
const groups = { reitir: new Map(), toflur: new Map(), hnappar: new Map(), fyrirsagnir: new Map(), bil: new Map() };
const pattern = (u) => u.replace(/\/\d+/g, '/:id').replace(/\?.*$/, '') + (u.match(/flipi=[^&]*/)?.[0] ?? '');
const skip = /utskra|eyda|csv|\.json|\/media\/|innskra|listi$|saga\/|\.(pdf|jpg|png|xlsx|docx?)$/i;
const add = (kind, sig, page, ex) => {
  const g = groups[kind].get(sig) ?? { n: 0, pages: new Set(), ex: new Set() };
  g.n++; g.pages.add(page); if (g.ex.size < 3) g.ex.add(ex); groups[kind].set(sig, g);
};

while (queue.length && seen.size < MAX) {
  const u = queue.shift(); if (seen.has(u)) continue; seen.add(u);
  const pat = pattern(u); const n = patSeen.get(pat) ?? 0; if (n >= 2) continue; patSeen.set(pat, n + 1);
  try { const r = await p.goto(BASE + u, { timeout: 60000 }); if (!r || r.status() >= 400) continue; } catch { continue; }
  const found = await p.evaluate(() => {
    const vis = (el) => el.getBoundingClientRect().width > 0 && !el.closest('.tox, .side, .site-header, nav, .pager');
    const out = [];
    for (const el of document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=file]), select, textarea')) {
      if (!vis(el)) continue; const c = getComputedStyle(el);
      out.push(['reitir', `b${c.borderTopWidth} ${c.borderTopColor} r${c.borderTopLeftRadius} p${c.paddingTop}/${c.paddingLeft} fs${c.fontSize} fw${c.fontWeight} h${Math.round(el.getBoundingClientRect().height)}`, el.tagName + '.' + el.className]);
    }
    for (const t of document.querySelectorAll('table')) {
      if (!vis(t)) continue; const c = getComputedStyle(t); const th = t.querySelector('th'); const s = th ? getComputedStyle(th) : null;
      out.push(['toflur', `b${c.borderTopWidth} r${c.borderTopLeftRadius} th:${s ? `${s.backgroundColor} ${s.fontWeight} ${s.fontSize}` : '-'}`, 'TABLE.' + t.className]);
    }
    for (const el of document.querySelectorAll('button, a.btn, input[type=submit], .btn-hero')) {
      if (!vis(el)) continue; const c = getComputedStyle(el);
      out.push(['hnappar', `bg${c.backgroundColor} fg${c.color} b${c.borderTopWidth} r${c.borderTopLeftRadius} p${c.paddingTop}/${c.paddingLeft} fs${c.fontSize} fw${c.fontWeight}`, `${el.tagName}.${el.className} „${el.textContent.trim().slice(0, 20)}“`]);
    }
    for (const el of document.querySelectorAll('h1, h2, h3, h4')) {
      if (!vis(el) || el.closest('.prose, .eb-mail, .rte-content, footer')) continue; const c = getComputedStyle(el);
      out.push(['fyrirsagnir', `${el.tagName} ${c.fontFamily.split(',')[0]} ${c.fontSize} fw${c.fontWeight} lh${c.lineHeight} m${c.marginTop}/${c.marginBottom} ${c.color}`, `${el.tagName}.${el.className} „${el.textContent.trim().slice(0, 20)}“ í .${el.parentElement.className.split(' ')[0]}`]);
    }
    for (const el of document.querySelectorAll('.panel, .form-section, .card, .camp-card, section, .mis-item, .flash, .title-row, .toolbar, .form-grid, .btn-row, .subtabs, .chips')) {
      if (!vis(el)) continue; const c = getComputedStyle(el);
      out.push(['bil', `.${el.className.split(' ')[0] || el.tagName} p${c.paddingTop}/${c.paddingRight}/${c.paddingBottom} m${c.marginTop}/${c.marginBottom} gap${c.rowGap}/${c.columnGap} r${c.borderTopLeftRadius} b${c.borderTopWidth}`, `${el.tagName}.${el.className}`.slice(0, 50)]);
    }
    return out;
  });
  for (const [k, sig, ex] of found) add(k, sig, u, ex);
  const links = await p.evaluate((sel) => [...document.querySelectorAll(sel)].map((a) => a.getAttribute('href')), admin ? 'a[href^="/stjorn"]' : 'a[href^="/"]');
  for (const l of links) { const c = l.split('#')[0]; if (!skip.test(c) && !(!admin && c.startsWith('/stjorn')) && !seen.has(c)) queue.push(c); }
}
await b.close();

console.log(`Síður skoðaðar: ${seen.size}`);
for (const [kind, m] of Object.entries(groups)) {
  console.log(`\n== ${kind} (${m.size} útlitsflokkar)`);
  for (const [sig, g] of [...m].sort((a, b) => b[1].n - a[1].n)) {
    console.log(`${String(g.n).padStart(5)}  ${sig}\n       t.d. ${[...g.ex].join(' · ')}  (${[...g.pages][0]})`);
  }
}
