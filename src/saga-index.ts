// Samkeyrsla sögu og viðurkenninga við Einstaklingaskrá.
// Sögusíður HSK geyma töflur (class="saga-tafla …"): Íþróttamenn HSK, Sleifarhafar, Skjaldarhafar, Matmenn,
// Berþóra og Heiðursviðurkenningar. Hér eru nöfnin lesin úr töflunum og pöruð við einstaklinga:
//  - sama nafn (einn einstaklingur með það nafn) eða staðfestur ritháttur (person_aliases) = tengt
//  - líkt nafn („Lárus Ingi Friðfinnsson“ ↔ „Lárus Ingi Friðfinns Bjarnason“) = tillaga sem starfsfólk staðfestir
// HSK met eru pöruð á sama hátt eftir nafni keppanda.
import { all } from './lib';

export type SagaItem = { name: string; year: number | null; title: string; detail: string; path: string; page: string; born?: number | null };

const strip = (h: string) => h.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').trim();
export const lowName = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const fold = (s: string) => lowName(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ð/g, 'd').replace(/þ/g, 'th').replace(/æ/g, 'ae').replace(/ö/g, 'o');

// Heiti hverrar töflu (eftir klasa); Berþóra hefur tvær töflur: kvennaflokkur fyrir 2002 og skjöldurinn eftir það
const TITLES: Record<string, string[]> = {
  ithrottamenn: ['Íþróttamaður HSK'], sleifarhafar: ['Sleifarhafi HSK'], skjaldarhafar: ['Skjaldarhafi Skarphéðins'],
  matmenn: ['Matmaður HSK'], berthora: ['Sigurvegari í kvennaflokki á héraðsglímu', 'Skjaldarhafi Berþóru'],
};
const NAME_COLS = /^(íþróttamaður|sleifarhafi|skjaldarhafi|matmaður hsk|sigurvegari|nafn|skjaldarhafi berþóru)$/i;

/** Les sögutöflur á einni síðu */
export function parseSaga(body: string, path: string, page: string): SagaItem[] {
  const out: SagaItem[] = [];
  const seen: Record<string, number> = {};
  for (const t of body.matchAll(/<table class="saga-tafla ([a-z-]+)"[^>]*>([\s\S]*?)<\/table>/g)) {
    const kind = t[1];
    if (kind !== 'heidur' && !TITLES[kind]) continue;
    const idx = seen[kind] = (seen[kind] ?? -1) + 1;
    const heads = [...(t[2].match(/<thead>([\s\S]*?)<\/thead>/)?.[1] ?? '').matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => strip(m[1]));
    const nameCol = heads.findIndex((h) => NAME_COLS.test(h));
    const yearCol = heads.findIndex((h) => /^ár$/i.test(h));
    if (nameCol < 0) continue;
    for (const r of t[2].matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
      if (/<th/.test(r[1]) || /colspan/.test(r[1])) continue;
      const cells = [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
      const name = strip(cells[nameCol] ?? '').replace(/\s*\(.*\)$/, '');
      if (!name || !/\p{L}{2,}\s+\p{L}/u.test(name)) continue;
      if (kind === 'heidur') {
        // Nafn, félag, fæðingarár, HSK, UMFÍ, ÍSÍ: hver viðurkenning í sinni línu með ártali
        const club = strip(cells[1] ?? '');
        const born = Number((strip(cells[2] ?? '').match(/\d{4}/) ?? [])[0]) || null;
        heads.forEach((h, i) => {
          if (!/^(HSK|UMFÍ|ÍSÍ)$/.test(h)) return;
          for (const line of strip(cells[i] ?? '').split('\n').map((x) => x.trim()).filter(Boolean)) {
            const m = line.match(/^(.*?)\s*(\d{4})\b(.*)$/);
            const what = (m ? m[1] : line).replace(/\s+(x|vantar ár)$/i, '').trim();
            const title = /HSK|UMFÍ|ÍSÍ|ársins/.test(what) ? what : `${what} ${h}`;
            out.push({ name, year: m ? Number(m[2]) : null, title, detail: club, path, page, born });
          }
        });
        continue;
      }
      const year = Number((strip(cells[yearCol] ?? '').match(/\d{4}/) ?? [])[0]) || null;
      const detail = cells.filter((_, i) => i !== nameCol && i !== yearCol && !(kind === 'skjaldarhafar' && i === 0)).map(strip).filter(Boolean).join(', ');
      out.push({ name, year, title: TITLES[kind][Math.min(idx, TITLES[kind].length - 1)], detail, path, page });
    }
  }
  return out;
}

let cache: { stamp: string; items: SagaItem[] } | null = null;
/** Allar sögufærslur af birtum síðum (lesnar einu sinni á hverja útgáfu síðnanna) */
export async function sagaItems(db: D1Database): Promise<SagaItem[]> {
  const pages = await all<{ path: string; title: string; body: string; updated_at: string }>(db,
    "SELECT path, title, body, updated_at FROM pages WHERE status = 'published' AND instr(body, 'saga-tafla') > 0 ORDER BY id");
  const stamp = pages.map((p) => p.path + p.updated_at).join('|');
  if (cache?.stamp === stamp) return cache.items;
  const items = pages.flatMap((p) => parseSaga(p.body, '/' + p.path, p.title));
  cache = { stamp, items };
  return items;
}

/**
 * Líkt nafn: sama fornafn og hvert orð í styttra nafninu passar við orð í lengra nafninu, í sömu röð:
 * eins, upphafsstafur („T.“ ↔ „Theodór“) eða upphaf orðs („Friðfinnsson“ ↔ „Friðfinns“, „Sigurðard.“ ↔ „Sigurðardóttir“).
 */
const tokCache = new Map<string, string[]>();
const tokens = (s: string) => {
  let t = tokCache.get(s);
  if (!t) { t = fold(s).replace(/\./g, '. ').split(/\s+/).map((w) => w.replace(/\.$/, '')).filter(Boolean); if (tokCache.size > 20000) tokCache.clear(); tokCache.set(s, t); }
  return t;
};
export function similarName(a: string, b: string): boolean {
  const x = tokens(a), y = tokens(b);
  if (x.length < 2 || y.length < 2 || x[0] !== y[0]) return false;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  const fits = (p: string, q: string) => p === q || (p.length === 1 && q[0] === p) || (q.length === 1 && p[0] === q)
    || (Math.min(p.length, q.length) >= 5 && (p.startsWith(q) || q.startsWith(p)));
  let j = 1;
  for (let i = 1; i < s.length; i++) {
    while (j < l.length && !fits(s[i], l[j])) j++;
    if (j >= l.length) return false;
    j++;
  }
  // Síðasta orðið (föðurnafn) verður að passa við orð í lengra nafninu, ekki bara millinafn
  return fits(s[s.length - 1], l[l.length - 1]) || l.slice(1).some((w) => w.length >= 5 && fits(s[s.length - 1], w));
}

export type PersonLite = { id: number; name: string; birth_date: string | null };
export type NameLink = { personId: number; auto: boolean };

/**
 * Tengir nöfn við einstaklinga: staðfestur ritháttur, eða sama nafn sem aðeins einn ber (og fæðingarár stangast ekki á).
 * Skilar líka tillögum (líkt nafn) fyrir nöfn sem eru ekki tengd.
 */
export async function linkNames(db: D1Database, names: { name: string; born?: number | null }[]) {
  const persons = await all<PersonLite>(db, 'SELECT id, name, birth_date FROM persons');
  const aliases = new Map((await all<{ name: string; person_id: number }>(db, 'SELECT name, person_id FROM person_aliases')).map((a) => [a.name, a.person_id]));
  const rejects = new Set((await all<{ name: string; person_id: number }>(db, 'SELECT name, person_id FROM person_name_rejects')).map((r) => `${r.name}|${r.person_id}`));
  const byName = new Map<string, PersonLite[]>();
  for (const p of persons) byName.set(lowName(p.name), [...(byName.get(lowName(p.name)) ?? []), p]);
  const yearOk = (p: PersonLite, born?: number | null) => !born || !p.birth_date || Number(p.birth_date.slice(0, 4)) === born;
  const links = new Map<string, NameLink>();
  const suggestions = new Map<string, PersonLite[]>();
  for (const n of names) {
    const key = lowName(n.name);
    if (links.has(key) || suggestions.has(key)) continue;
    const alias = aliases.get(key);
    if (alias) { links.set(key, { personId: alias, auto: false }); continue; }
    const same = (byName.get(key) ?? []).filter((p) => yearOk(p, n.born) && !rejects.has(`${key}|${p.id}`));
    if (same.length === 1) { links.set(key, { personId: same[0].id, auto: true }); continue; }
    const cands = (same.length > 1 ? same : persons.filter((p) => similarName(n.name, p.name) && yearOk(p, n.born))).filter((p) => !rejects.has(`${key}|${p.id}`));
    if (cands.length) suggestions.set(key, cands.slice(0, 4));
  }
  return { links, suggestions, persons };
}

/** Nöfn sem tengjast einum einstaklingi (fyrir spjaldið): eigið nafn ef enginn annar ber það, og staðfestir rithættir */
export async function namesOf(db: D1Database, person: { id: number; name: string }): Promise<Set<string>> {
  const own = lowName(person.name);
  const out = new Set((await all<{ name: string }>(db, 'SELECT name FROM person_aliases WHERE person_id = ?', person.id)).map((a) => a.name));
  const others = await all<{ id: number }>(db, 'SELECT id FROM persons WHERE lower(name) = ? AND id <> ?', own, person.id);
  const rejected = await all<{ name: string }>(db, 'SELECT name FROM person_name_rejects WHERE person_id = ?', person.id);
  if (!others.length && !rejected.some((r) => r.name === own)) out.add(own);
  for (const r of rejected) out.delete(r.name);
  return out;
}
