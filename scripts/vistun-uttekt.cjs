// Úttekt á vistun (docs/stadall.md › Vistun): skríður um vefumsjón (eða vef), skráir hvert form og smellir á hvern Vista-hnapp án breytinga.
// Fall ef: engin staðfesting eftir vistun, „Óvistaðar breytingar“ birtist án breytingar, eða JavaScript-villa.
// AÐEINS á staðbundnum vef eða prófunarvef (vistar form). Notkun: node uttekt.cjs config.json [skýrsla.json]
// config: { "base": "http://localhost:8787", "start": "/stjorn", "prefix": "/stjorn", "maxPages": 260,
//   "login": [{ "goto": "/innskraning" }, { "fill": ["#email", "{ADMIN_EMAIL}"] }, { "click": "button[type=submit]" }, { "waitForURL": "/stjorn" }],
//   "ok": ".flash.ok, .form-ok, [role=status]", "err": ".flash.err, .form-error, [role=alert]",
//   "skip": "(utskra|logout|eyda|delete|\\.csv|\\.pdf|export)", "saveButton": "^(vista|uppfæra|save)" }
const { chromium } = require('playwright');
const fs = require('fs');
const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const out = process.argv[3] || 'vistun-uttekt.json';
const env = (s) => String(s).replace(/\{(\w+)\}/g, (_, k) => process.env[k] ?? '');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  if (cfg.cookies) await ctx.addCookies(cfg.cookies.map((c) => ({ url: cfg.base, ...c })));
  const p = await ctx.newPage();
  p.on('dialog', (d) => d.accept());
  let jsErrors = [];
  p.on('pageerror', (e) => jsErrors.push(String(e).slice(0, 160)));
  for (const s of cfg.login || []) {
    if (s.goto) await p.goto(cfg.base + s.goto);
    if (s.fill) await p.fill(s.fill[0], env(s.fill[1]));
    if (s.click) await p.click(s.click);
    if (s.waitForURL) await p.waitForURL((u) => u.pathname.startsWith(s.waitForURL));
    if (s.waitFor) await p.waitForSelector(s.waitFor);
  }
  const SKIP = new RegExp(cfg.skip || '(utskra|logout|eyda|delete|\\.csv|\\.pdf|export)', 'i');
  const SAVE = new RegExp(cfg.saveButton || '^(vista|uppfæra|save)', 'i');
  const prefix = cfg.prefix || '/';
  const norm = (u) => { const x = new URL(u, cfg.base); if (x.origin !== new URL(cfg.base).origin || !x.pathname.startsWith(prefix)) return null; x.hash = ''; return x.pathname + x.search; };
  const shape = (u) => u.replace(/\/\d+(?=\/|$|\?)/g, '/N').replace(/\/[0-9a-f]{16,}(?=\/|$|\?)/g, '/H');
  const seen = new Set(), shapes = new Set(), queue = [cfg.start || prefix], pages = [];
  while (queue.length && pages.length < (cfg.maxPages || 260)) {
    const u = queue.shift();
    if (seen.has(u)) continue; seen.add(u);
    if (shapes.has(shape(u))) continue; shapes.add(shape(u));
    jsErrors = [];
    const res = await p.goto(cfg.base + u, { waitUntil: 'load' }).catch(() => null);
    if (!res || res.status() >= 400) continue;
    await p.waitForTimeout(250);
    const info = await p.evaluate((saveSrc) => {
      const SAVE = new RegExp(saveSrc, 'i');
      const t = (el) => (el.tagName === 'INPUT' ? el.value : el.textContent).trim().replace(/\s+/g, ' ');
      const forms = [...document.querySelectorAll('form')].map((f, i) => ({ i, post: (f.getAttribute('method') || '').toLowerCase() === 'post',
        save: [...f.querySelectorAll('button, input[type=submit]')].filter((x) => (x.type || 'submit') === 'submit' && x.getClientRects().length).map(t).find((x) => SAVE.test(x)) || null, // faldir hnappar (lokaðar línur) ekki prófaðir
        autosubmit: !!f.querySelector('[data-autosubmit]'), autosave: f.matches('[data-autosave]') }));
      return { forms, dirtyOnLoad: document.querySelectorAll('.save-status[data-state=dirty]').length, links: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')) };
    }, SAVE.source);
    pages.push({ url: u, forms: info.forms.filter((f) => f.post), dirtyOnLoad: info.dirtyOnLoad, jsErrors });
    for (const l of info.links) { const n = norm(l); if (n && !SKIP.test(n)) queue.push(n); }
  }
  const saves = [];
  for (const pg of pages) {
    if (/\/(nytt|ny|new)(\/|$|\?)/.test(pg.url)) continue; // ný færsla yrði til
    for (const f of pg.forms.filter((x) => x.save)) {
      await p.goto(cfg.base + pg.url, { waitUntil: 'load' });
      const btn = p.locator('form').nth(f.i).locator('button, input[type=submit]').filter({ hasText: f.save }).first();
      const before = p.url();
      const nav = p.waitForNavigation({ timeout: 5000 }).catch(() => null);
      const clicked = await btn.click({ timeout: 4000 }).then(() => true, () => false);
      await nav; await p.waitForTimeout(500);
      const r = await p.evaluate(([ok, err]) => ({ ok: [...document.querySelectorAll(ok)].map((e) => e.textContent.trim()).filter(Boolean)[0] || null,
        err: [...document.querySelectorAll(err)].map((e) => e.textContent.trim()).filter(Boolean)[0] || null,
        status: document.querySelector('.save-status')?.dataset.state || null }), [cfg.ok || '.flash.ok, .form-ok, [role=status]', cfg.err || '.flash.err, .form-error, [role=alert]']);
      const invalid = !r.ok && !r.err && p.url() === before ? await p.evaluate((i) => !!document.querySelectorAll('form')[i]?.querySelector(':invalid'), f.i) : false;
      saves.push({ url: pg.url, button: f.save, clicked, moved: p.url() !== before, invalid, ...r });
    }
  }
  const bad = saves.filter((s) => s.clicked && !s.ok && !s.err && !s.invalid);
  const report = { pages: pages.length, saves: saves.length, confirmed: saves.filter((s) => s.ok).length,
    noConfirmation: bad, dirtyOnLoad: pages.filter((x) => x.dirtyOnLoad), jsErrors: pages.filter((x) => x.jsErrors.length),
    autosubmitPosts: pages.flatMap((x) => x.forms.filter((f) => f.autosubmit && !f.save).map(() => x.url)), all: { pages, saves } };
  fs.writeFileSync(out, JSON.stringify(report, null, 1));
  console.log(`Síður: ${report.pages} · Vista-hnappar prófaðir: ${report.saves} · með staðfestingu: ${report.confirmed}`);
  console.log(`Án staðfestingar: ${bad.length} · „Óvistað“ við hleðslu: ${report.dirtyOnLoad.length} · JS-villur: ${report.jsErrors.length}`);
  for (const s of bad) console.log('  ✗', s.url, '|', s.button);
  for (const x of report.dirtyOnLoad) console.log('  ✗ óvistað við hleðslu', x.url);
  for (const x of report.jsErrors) console.log('  ✗ JS', x.url, x.jsErrors[0]);
  await b.close();
  process.exit(bad.length || report.dirtyOnLoad.length || report.jsErrors.length ? 1 : 0);
})();
