// Allar línur í töflunni HSK met: met úr eldri metaskrám, innfluttum Excel-skrám og met skráð í vefumsjón
import { groupLabel } from './record-catalogue';
import { type Env, all } from './lib';
import { RECORD_CATEGORIES } from './content-types';
import { uploadedRecordKey, type RecordSheet } from './record-books';
import { buildCatalogue, canonicalCatalogue, formatResult, mergeCatalogue, type RecordResult } from './record-catalogue';
import { archivedRecords } from './record-catalogue-data';
import { HISTORY_MARK, looseKeys, parseHistory } from './record-history';

export async function catalogueRows(env: Env): Promise<RecordResult[]> {
  const rows = await all<{ id: number; category: string; year: number | null; file: string }>(env.DB,
    "SELECT id, category, year, file FROM records WHERE category <> 'reglur' AND file LIKE '/media/uploads/%.xlsx' ORDER BY year DESC, id DESC");
  const books = await Promise.all(rows.map(async (row) => {
    const key = uploadedRecordKey(row.file);
    if (!key) return null;
    const data = await env.MEDIA.get(key);
    if (!data) return null;
    return { id: `innflutt-${row.id}`, category: RECORD_CATEGORIES[row.category] ?? RECORD_CATEGORIES.annad, year: row.year, sheets: await data.json<RecordSheet[]>() };
  }));
  const available = books.filter((book) => book !== null);
  // Met skráð í vefumsjón (Ný met)
  const entries = await all<{ id: number; event: string; result: string; athlete: string; club: string; category: string; age_group: string; date: string; place: string; note: string }>(env.DB,
    'SELECT * FROM record_entries ORDER BY date DESC, id DESC');
  const added: RecordResult[] = entries.map((e) => {
    const [y, m, d] = e.date.split('-').map(Number);
    return {
      key: JSON.stringify(['vefumsjon', e.id]), event: e.event, result: e.result, athlete: e.athlete, place: e.place,
      date: `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.${y}`, dateKey: y * 10000 + m * 100 + d,
      categories: [RECORD_CATEGORIES[e.category] ?? RECORD_CATEGORIES.annad], groups: groupLabel(e.age_group ?? '') ? [groupLabel(e.age_group)] : [],
      book: '', sheet: 0, entry: e.id, teammates: [e.club, e.note].filter(Boolean).join(' · ') || undefined,
    };
  });
  const base = available.length ? mergeCatalogue([...buildCatalogue(available).rows, ...archivedRecords]) : archivedRecords;
  const history = await historyRows(env, base);
  const merged = canonicalCatalogue(added.length || history.length ? mergeCatalogue([...added, ...base, ...history]) : base);
  // Samræmt snið á árangri (tímar m:ss,hh, stökk x,xx); sjá formatResult
  return merged.map((r) => {
    const result = formatResult(r.event, r.result);
    return result === r.result ? r : { ...r, result };
  });
}

// Saga héraðsmeta (síða með töflum merktum „heradsmet“); lesin einu sinni á hverja útgáfu síðunnar
let historyCache: { stamp: string; rows: RecordResult[] } | null = null;
async function historyRows(env: Env, base: RecordResult[]): Promise<RecordResult[]> {
  const pages = await all<{ path: string; body: string; updated_at: string }>(env.DB,
    `SELECT path, body, updated_at FROM pages WHERE status = 'published' AND instr(body, ?) > 0 ORDER BY id`, `saga-tafla ${HISTORY_MARK}`);
  const stamp = pages.map((p) => p.path + p.updated_at).join('|') + '#' + base.length;
  if (historyCache?.stamp === stamp) return historyCache.rows;
  const events = new Map<string, Set<string>>();
  for (const r of base) if (r.categories.includes('Utanhúss')) for (const g of r.groups) (events.get(g) ?? events.set(g, new Set()).get(g)!).add(r.event);
  const seen = new Set(base.filter((r) => r.categories.includes('Utanhúss') && r.dateKey).flatMap(looseKeys));
  const rows = pages.flatMap((p) => parseHistory(p.body, '/' + p.path, (g) => events.get(g) ?? new Set()))
    .filter((r) => !r.dateKey || !looseKeys(r).some((k) => seen.has(k)));
  historyCache = { stamp, rows };
  return rows;
}

