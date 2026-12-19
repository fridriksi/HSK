// Hleður ritlinum (TinyMCE) upp í R2 (vendor/tinymce/<útgáfa>/…) svo vefurinn afhendi hann sjálfur, án jsDelivr.
// Notkun: node scripts/upload-vendor.mjs --local   (prófunarumhverfi)   eða   --remote   (prufuvefur / hsk.is)
// Keyra aftur ef TinyMCE er uppfært (útgáfan er í slóðinni, svo gamlar skrár í skyndiminni trufla ekki).
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const where = process.argv.includes('--remote') ? '--remote' : '--local';
const TINY = 'node_modules/tinymce';
const version = JSON.parse(readFileSync(`${TINY}/package.json`, 'utf8')).version;
const PLUGINS = ['lists', 'link', 'image', 'table', 'autolink', 'media', 'code', 'wordcount'];
const files = ['tinymce.min.js', 'themes/silver/theme.min.js', 'models/dom/model.min.js', 'icons/default/icons.min.js', ...PLUGINS.map((p) => `plugins/${p}/plugin.min.js`)];
const walk = (d) => readdirSync(d).flatMap((f) => statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]);
for (const dir of ['skins/ui/oxide', 'skins/content/default']) files.push(...walk(join(TINY, dir)).filter((f) => /\.min\.css$/.test(f)).map((f) => relative(TINY, f).split(sep).join('/')));
const TYPES = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
for (const f of files) {
  const key = `hsk-media/vendor/tinymce/${version}/${f}`;
  execFileSync('npx', ['wrangler', 'r2', 'object', 'put', key, '--file', join(TINY, f), '--content-type', TYPES[f.split('.').pop()], where], { stdio: 'ignore' });
  console.log('✓', f);
}
console.log(`${files.length} skrár í R2 (${where.slice(2)}), útgáfa ${version}`);
