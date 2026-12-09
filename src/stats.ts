// Umferð um vefinn, talin á þjóninum án vafrakaka og án þess að geyma IP-tölur.
// Hver opin síða (HTML, svar 200) bætir einum við flettingar dagsins. Gestur dagsins er SHA-256 af
// dagssalti + IP + vafra; saltið er búið til á hverjum degi og eytt daginn eftir, svo hakkið verður
// ekki rakið til IP-tölu né borið saman milli daga. Vélmenni, forsækjur og vefumsjón eru ekki talin.
import type { Context } from 'hono';
import type { AppEnv } from './lib';
import { one } from './lib';

const BOT = /bot|crawl|spider|slurp|facebookexternalhit|meta-externalagent|preview|monitor|curl|wget|python|httpclient|headless|lighthouse|playwright|scan|fetch|feed/i;
const SKIP = /^\/(stjorn|postur|css|js|img|media|api)(\/|$)|\.(xml|txt|json|ico|png|jpe?g|webp|svg|pdf|rss)$/i;

let saltCache: { day: string; salt: string } | null = null;

async function daySalt(db: D1Database, day: string): Promise<string> {
  if (saltCache?.day === day) return saltCache.salt;
  const fresh = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await db.prepare('INSERT OR IGNORE INTO stats_salt (day, salt) VALUES (?, ?)').bind(day, fresh).run();
  const row = await one<{ salt: string }>(db, 'SELECT salt FROM stats_salt WHERE day = ?', day);
  // Eldri sölt eru felld svo ekki sé hægt að tengja gesti fyrri daga við IP-tölur; gestalistar eldri en 13 mánaða hverfa
  await db.batch([
    db.prepare('DELETE FROM stats_salt WHERE day <> ?').bind(day),
    db.prepare("DELETE FROM stats_visitors WHERE day < date(?, '-400 days')").bind(day),
  ]);
  saltCache = { day, salt: row?.salt ?? fresh };
  return saltCache.salt;
}

/** Hvaðan kom gesturinn: leitarvél, samfélagsmiðill, annar vefur eða beint */
export function sourceOf(referer: string | undefined, ownHost: string): string | null {
  if (!referer) return 'Beint';
  let host: string;
  try { host = new URL(referer).hostname.replace(/^www\./, '').toLowerCase(); } catch { return 'Beint'; }
  if (!host || host === ownHost.replace(/^www\./, '') || host === 'hsk.is') return null; // flakk innan vefsins
  if (/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/.test(host)) return 'Facebook';
  if (/(^|\.)instagram\.com$/.test(host)) return 'Instagram';
  if (/(^|\.)google\.[a-z.]+$/.test(host)) return 'Google';
  if (/(^|\.)bing\.com$/.test(host)) return 'Bing';
  if (/(^|\.)duckduckgo\.com$/.test(host)) return 'DuckDuckGo';
  if (host === 't.co' || /(^|\.)(x|twitter)\.com$/.test(host)) return 'X (Twitter)';
  if (/(^|\.)tiktok\.com$/.test(host)) return 'TikTok';
  if (/(^|\.)youtube\.com$/.test(host)) return 'YouTube';
  return host.slice(0, 80);
}

async function sha(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Skráir flettingu ef svarið er opin HTML-síða. Keyrir eftir að svarið er sent. */
export function trackView(c: Context<AppEnv>): void {
  if (c.req.method !== 'GET' || c.res.status !== 200) return;
  if (!(c.res.headers.get('content-type') ?? '').includes('text/html')) return;
  const url = new URL(c.req.url);
  if (SKIP.test(url.pathname)) return;
  const ua = c.req.header('user-agent') ?? '';
  if (!ua || BOT.test(ua)) return;
  const purpose = c.req.header('sec-purpose') ?? c.req.header('purpose') ?? '';
  if (/prefetch|prerender/i.test(purpose)) return;
  let path = url.pathname.replace(/\/+$/, '') || '/';
  try { path = decodeURIComponent(path); } catch { /* óbreytt */ }
  path = path.slice(0, 200);
  const source = sourceOf(c.req.header('referer'), url.hostname);
  const ip = c.req.header('cf-connecting-ip') ?? '';
  const mobile = /Mobi|Android|iPhone|iPad/i.test(ua) ? 1 : 0;
  const db = c.env.DB;
  const work = (async () => {
    const day = new Date().toISOString().slice(0, 10);
    const hash = await sha(`${await daySalt(db, day)}|${ip}|${ua}`);
    const stmts = [
      db.prepare('INSERT INTO stats_pages (day, path, views) VALUES (?, ?, 1) ON CONFLICT(day, path) DO UPDATE SET views = views + 1').bind(day, path),
      db.prepare('INSERT OR IGNORE INTO stats_visitors (day, hash, mobile) VALUES (?, ?, ?)').bind(day, hash, mobile),
    ];
    if (source) stmts.push(db.prepare('INSERT INTO stats_sources (day, source, views) VALUES (?, ?, 1) ON CONFLICT(day, source) DO UPDATE SET views = views + 1').bind(day, source));
    await db.batch(stmts);
  })().catch((e) => console.error('umferð', e));
  try { c.executionCtx.waitUntil(work); } catch { /* utan Workers (próf) */ }
}
