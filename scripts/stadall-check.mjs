// Kyrrstæð athugun á hönnunarstaðlinum (docs/stadall.md), keyrð án vafra:
//  1. hex-litir í CSS utan :root og leyfðra undantekninga
//  2. textatákn (←, ✓, ✕, ⋮ …) í viðmótskóða þar sem nota á <Icon />
//  3. textatákn í CSS (content: '↑' o.fl.; nota á \2191 eins og .t-sort) og breytur sem eru ekki skilgreindar
//  4. orðalag: „+ Bæta við“ í hnöppum og placeholder sem byrjar á „t.d.“ eða endar á „…“
// Tölvupóstar (email-blocks.ts) eru undanskildir; stakar undantekningar (t.d. prentsíður)
// eru merktar með athugasemdinni „stadall-undantekning“ í sömu línu.
// Notkun: node scripts/stadall-check.mjs   (skilar villukóða 1 ef eitthvað finnst)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ALLOWED_SEL = /eb-thumb|eb-mail|ebflash|mask-image|\.place\.p[123]|admin-bar|h2-band|h2-links|h2-tiles/;
const problems = [];

for (const f of ['public/css/admin.css', 'public/css/site.css', 'public/css/tables.css']) {
  const css = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const sel = m[1].trim();
    if (sel.startsWith(':root') || ALLOWED_SEL.test(sel)) continue;
    const hex = m[2].match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g)?.filter((h) => !/^#(fff|ffffff|000|000000)$/i.test(h));
    if (hex?.length) {
      const line = css.slice(0, m.index).split('\n').length + (m[1].match(/^\s*\n/)?.[0].split('\n').length - 1 || 0);
      problems.push(`${f}:${line}  ${sel.slice(0, 60)}  →  ${hex.join(' ')} (notaðu litabreytu)`);
    }
  }
}

// CSS: textatákn í content og breytur (var(--x)) sem eru ekki skilgreindar í skránni sem hleðst með.
// admin.css og site.css hlaðast hvor með tables.css, svo tables.css þarf breytur sem báðar skilgreina.
const cssFiles = { 'public/css/admin.css': null, 'public/css/site.css': null, 'public/css/tables.css': null };
for (const f of Object.keys(cssFiles)) cssFiles[f] = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
const defs = (css) => new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
const dAdmin = defs(cssFiles['public/css/admin.css']), dSite = defs(cssFiles['public/css/site.css']), dTables = defs(cssFiles['public/css/tables.css']);
// Breytur sem viðmótskóðinn setur í style-eigindi (t.d. --n, --eb-accent)
const walkSrc = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walkSrc(p) : [p]; });
const inline = new Set([...walkSrc('src'), ...walkSrc('public/js')].flatMap((p) => [...readFileSync(p, 'utf8').matchAll(/['"`{;\s](--[a-z][\w-]*)['"]?\s*[:,]/g)].map((m) => m[1])));
const known = {
  'public/css/admin.css': (v) => dAdmin.has(v) || dTables.has(v),
  'public/css/site.css': (v) => dSite.has(v) || dTables.has(v),
  'public/css/tables.css': (v) => dTables.has(v) || (dAdmin.has(v) && dSite.has(v)),
};
for (const [f, css] of Object.entries(cssFiles)) {
  css.split('\n').forEach((l, i) => {
    if (/content:\s*['"][^'"]*[←→↑↓↕✓✔✗✕✖⋮]/.test(l)) problems.push(`${f}:${i + 1}  textatákn í content (notaðu \\2191 o.fl. eins og .t-sort): ${l.trim().slice(0, 90)}`);
    for (const m of l.matchAll(/var\((--[\w-]+)\s*\)/g)) if (!known[f](m[1]) && !inline.has(m[1])) problems.push(`${f}:${i + 1}  breytan ${m[1]} er ekki skilgreind`);
  });
}

const SYMBOLS = /[←→↑↓↶↷✓✔✗✕✖⋮⠿⧉]/;
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
for (const f of [...walk('src'), ...walk('public/js')].filter((p) => /\.(tsx|ts|js|mjs)$/.test(p) && !p.includes('-data.') && !p.endsWith('email-blocks.ts'))) {
  readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
    const code = l.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '').replace(/^\s*\*.*$/, '');
    if (l.includes('stadall-undantekning')) return;
    for (const m of code.matchAll(/placeholder="([^"$]+)"/g)) {
      const v = m[1];
      if (/^t\.d\. /.test(v)) problems.push(`${f}:${i + 1}  placeholder byrjar á litlu „t.d.“: ${v}`);
      if (/…$/.test(v) && !/(\/|@)…$/.test(v)) problems.push(`${f}:${i + 1}  placeholder endar á „…“: ${v}`);
    }
    if (/>\s*\+ [A-ZÁÐÉÍÓÚÝÞÆÖ]/.test(code)) problems.push(`${f}:${i + 1}  „+“ sem texti í hnappi (notaðu tákn plus): ${l.trim().slice(0, 90)}`);
    if (!SYMBOLS.test(code)) return;
    // Textatákn í JSX-texta eða HTML-strengjum (milli > og <) eða sem textContent
    if (/>[^<]*[←→↑↓↶↷✓✔✗✕✖⋮⠿⧉][^<]*</.test(code) || /'[←→↑↓✓✗✕]'/.test(code) || /textContent\s*=.*[←→]/.test(code)) {
      problems.push(`${f}:${i + 1}  textatákn í viðmóti (notaðu <Icon />): ${l.trim().slice(0, 90)}`);
    }
  });
}

if (problems.length) {
  console.log(`Frávik frá hönnunarstaðli (${problems.length}):\n` + problems.join('\n'));
  process.exit(1);
}
console.log('Engin frávik: litir eru breytur, engin textatákn og orðalag í lagi.');
