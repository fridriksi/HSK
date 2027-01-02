// Keyrir einingapróf (sameining, rofar, innskráning, flokkun umsókna) (scripts/test-einingar.ts) án vafra: esbuild pakkar TypeScript í tímabundna skrá
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hsk-ein-'));
const out = join(dir, 'test-einingar.mjs');
await build({ entryPoints: ['scripts/test-einingar.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'warning' });
try { await import(pathToFileURL(out).href); } finally { rmSync(dir, { recursive: true, force: true }); }
