// Pakkar Samskiptum (fjöldapóstkerfinu) í zip-skrá sem má nota í öðrum verkefnum:
// lýsing, skema, Claude-skill (SKILL.md) og frumkóðinn eins og hann er núna.
// Notkun: node scripts/pakka-samskipti.mjs [útskrá.zip]   (sjálfgefið dist/samskipti-pakki.zip)
// Pakkann má afþjappa í .claude/skills/samskipti/ í öðru verkefni; þá finnur Claude hann sem skill.
import { cpSync, mkdirSync, rmSync, existsSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';

const root = resolve(dirname(new URL(import.meta.url).pathname), '..');
const out = resolve(process.argv[2] || join(root, 'dist', 'samskipti-pakki.zip'));

const docs = ['SKILL.md', 'kerfislysing.md', 'schema.sql'];
const code = [
  'src/campaigns.ts', 'src/email-blocks.ts', 'src/email-builder-client.ts', 'src/mail.ts', 'src/stats.ts',
  'src/routes/samskipti.tsx', 'src/routes/postur.tsx',
  // Til viðmiðunar: samstilling tengiliða úr stjórnum og nefndum (HSK-sértækt)
  'src/people.ts',
];

const tmp = mkdtempSync(join(tmpdir(), 'samskipti-'));
const dir = join(tmp, 'samskipti');
mkdirSync(join(dir, 'kodi'), { recursive: true });
for (const f of docs) cpSync(join(root, 'docs/samskipti', f), join(dir, f));
for (const f of code) {
  if (!existsSync(join(root, f))) throw new Error(`Skrá vantar: ${f}`);
  mkdirSync(dirname(join(dir, 'kodi', f)), { recursive: true });
  cpSync(join(root, f), join(dir, 'kodi', f));
}
const commit = (() => { try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root }).toString().trim(); } catch { return 'óþekkt'; } })();
writeFileSync(join(dir, 'kodi', 'UPPRUNI.txt'),
  `Frumkóði úr vef HSK (commit ${commit}, ${new Date().toISOString().slice(0, 10)}).\n`
  + 'Fyrirmynd, ekki uppsetningarpakki: skrárnar vísa í aðra hluta HSK-vefsins (sjá kafla 7 í kerfislysing.md).\n'
  + 'src/stats.ts: aðeins tagCampaignLinks tilheyrir Samskiptum. src/people.ts: aðeins syncPeople (tengiliðir úr stjórnum).\n');

mkdirSync(dirname(out), { recursive: true });
rmSync(out, { force: true });
execFileSync('zip', ['-qr', out, 'samskipti'], { cwd: tmp });
rmSync(tmp, { recursive: true, force: true });
console.log(`Pakki búinn til: ${out}`);
