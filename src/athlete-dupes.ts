// Mögulegar tvískráningar keppenda (vefumsjón › Keppendur › Mögulegar tvískráningar).
// Nöfn eru borin saman eftir lykli (nameKey). Tvær nafnamyndir sem keppa á sama móti eru ekki sami maður.

export type DupeKey = { key: string; name: string; rids: string | null; clubs: string | null; sports: string | null; first: string | null; last: string | null };
export type DupeReason = 'stytt' | 'rithattur' | 'millinafn';
export type DupePair = { a: DupeKey; b: DupeKey; reason: DupeReason };

export const DUPE_REASONS: Record<DupeReason, string> = {
  stytt: 'Stytt nafn',
  rithattur: 'Líkur ritháttur',
  millinafn: 'Millinafn vantar eða er stytt',
};

/** Er `s` stytt mynd af `l`? Hvert orð í `s` er upphaf orðs í `l` í sömu röð, fyrsta og síðasta orð þar með talin
 *  (aldis-freyja-kristjansd → aldis-freyja-kristjansdottir, gudrun-m-sveinsd → gudrun-margret-sveinsdottir, jon-jonsson → jon-gunnar-jonsson). */
export function isShortForm(s: string, l: string): boolean {
  if (s === l || s.length >= l.length) return false;
  const ws = s.split('-'), wl = l.split('-');
  if (ws[0] !== wl[0] && !(ws.length === 1 && wl[0].startsWith(ws[0]))) return false;
  if (!wl[wl.length - 1].startsWith(ws[ws.length - 1])) return false;
  let j = 0;
  for (let i = 0; i < ws.length; i++) {
    const last = i === ws.length - 1;
    if (last) j = Math.max(j, wl.length - 1);
    while (j < wl.length && !wl[j].startsWith(ws[i])) j++;
    if (j >= wl.length) return false;
    // Einn stafur til viðbótar er frekar innsláttarvilla en stytting (Stefánsdóttir/Stefánsdóttire)
    if (wl[j] !== ws[i] && wl[j].length - ws[i].length < 2) return false;
    j++;
  }
  return true;
}

/** Hvaða lykill heldur sér þegar `from` er sameinaður við `into`: fulla nafnið ef annað er stytt mynd hins, annars `into` */
export function keepKey(from: string, into: string): string {
  return isShortForm(into, from) ? from : into;
}

/** Jafnlangt eða styttra en `max` í breytingum (Levenshtein), annars max + 1 */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

const split = (s: string | null) => (s ? s.split(',').filter(Boolean) : []);
const overlaps = (x: string[], y: string[]) => x.some((v) => y.includes(v));

/** Millinöfn passa ef annað vantar eða hvert millinafn í styttra nafninu er upphaf millinafns í hinu (t.d. „g“ og „gunnar“) */
function middlesCompatible(m1: string[], m2: string[]): boolean {
  if (m1.join('-') === m2.join('-')) return false;
  const [s, l] = m1.length <= m2.length ? [m1, m2] : [m2, m1];
  if (s.length === 0) return true;
  let j = 0;
  for (const w of s) {
    while (j < l.length && !l[j].startsWith(w)) j++;
    if (j === l.length) return false;
    j++;
  }
  return true;
}

export function findDupes(keys: DupeKey[], dismissed: Set<string>): DupePair[] {
  const info = new Map(keys.map((k) => [k.key, { k, words: k.key.split('-'), rids: new Set(split(k.rids)), clubs: split(k.clubs), sports: split(k.sports) }]));
  type Info = NonNullable<ReturnType<typeof info.get>>;
  const found = new Map<string, DupePair>();
  const consider = (x: Info, y: Info, reason: DupeReason) => {
    if (x.k.key === y.k.key) return;
    const [a, b] = x.k.key < y.k.key ? [x, y] : [y, x];
    const id = a.k.key + '|' + b.k.key;
    if (found.has(id) || dismissed.has(id)) return;
    for (const r of a.rids) if (b.rids.has(r)) return; // kepptu á sama móti
    if (reason !== 'stytt') {
      if (!overlaps(a.clubs, b.clubs) && !overlaps(a.sports, b.sports)) return;
      // Kepptu á svipuðum tíma (innan 8 ára)
      const gap = (p: DupeKey, q: DupeKey) => (p.last && q.first ? Number(q.first.slice(0, 4)) - Number(p.last.slice(0, 4)) : 0);
      if (Math.max(gap(a.k, b.k), gap(b.k, a.k)) > 8) return;
    }
    found.set(id, { a: a.k, b: b.k, reason });
  };

  const all = [...info.values()].filter((i) => i.words.length >= 2);
  // Stytt nafn: annar lykillinn er upphaf hins inni í orði (aldis-freyja-kristjansd → …kristjansdottir)
  const sorted = [...all].sort((p, q) => (p.k.key < q.k.key ? -1 : 1));
  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i].k.key;
    if (s.length < 8) continue;
    for (let j = i + 1; j < sorted.length && sorted[j].k.key.startsWith(s); j++) {
      // Einn stafur til viðbótar er líklega innsláttarvilla (Snævar/Snævarr) frekar en stytting
      if (sorted[j].k.key[s.length] !== '-') consider(sorted[i], sorted[j], sorted[j].k.key.length - s.length < 2 ? 'rithattur' : 'stytt');
    }
  }
  // Millinafn: sama fyrsta og síðasta orð
  const byEnds = new Map<string, Info[]>();
  for (const i of all) {
    const k = i.words[0] + '|' + i.words[i.words.length - 1];
    byEnds.set(k, [...(byEnds.get(k) ?? []), i]);
  }
  for (const group of byEnds.values()) {
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
      if (middlesCompatible(group[i].words.slice(1, -1), group[j].words.slice(1, -1))) consider(group[i], group[j], 'millinafn');
    }
  }
  // Ritháttur: sama orðafjöldi og aðeins eitt orð ólíkt, um einn staf (tvo í löngu orði með sama upphafsstaf):
  // Egil/Egill, Snævarsson/Snævarson. Borið saman innan hópa með sama fornafn eða sama eftirnafn.
  const blocks = new Map<string, Info[]>();
  for (const i of all) {
    for (const b of ['f:' + i.words.length + ':' + i.words[0], 'l:' + i.words.length + ':' + i.words[i.words.length - 1]]) blocks.set(b, [...(blocks.get(b) ?? []), i]);
  }
  for (const group of blocks.values()) {
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
      const x = group[i].words, y = group[j].words;
      const diff = x.map((w, n) => n).filter((n) => x[n] !== y[n]);
      if (diff.length !== 1) continue;
      const w1 = x[diff[0]], w2 = y[diff[0]];
      const max = Math.min(w1.length, w2.length) >= 8 ? 2 : 1;
      const d = editDistance(w1, w2, max);
      if (d <= max && (d === 1 || w1[0] === w2[0])) consider(group[i], group[j], 'rithattur');
    }
  }
  const order: DupeReason[] = ['stytt', 'millinafn', 'rithattur'];
  return [...found.values()].sort((p, q) => order.indexOf(p.reason) - order.indexOf(q.reason) || p.a.name.localeCompare(q.a.name, 'is'));
}

export type DupeGroup = { members: DupeKey[]; pairs: DupePair[]; keep: string; reasons: DupeReason[] };

/** Pör sem tengjast (A–B, B–C …) mynda hóp sem má sameina í einu lagi. `keep` er fyllsta nafnið:
 *  það sem flestar hinna nafnamyndanna eru styttar myndir af, svo það sem kemur oftast fyrir, svo lengsti lykillinn. */
export function groupDupes(pairs: DupePair[]): DupeGroup[] {
  const parent = new Map<string, string>();
  const find = (k: string): string => { let r = k; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(k, r); return r; };
  const byKey = new Map<string, DupeKey>();
  for (const p of pairs) for (const k of [p.a, p.b]) if (!parent.has(k.key)) { parent.set(k.key, k.key); byKey.set(k.key, k); }
  for (const p of pairs) { const x = find(p.a.key), y = find(p.b.key); if (x !== y) parent.set(x, y); }
  const groups = new Map<string, DupeGroup>();
  for (const p of pairs) {
    const r = find(p.a.key);
    const g = groups.get(r) ?? { members: [], pairs: [], keep: '', reasons: [] };
    g.pairs.push(p);
    for (const k of [p.a, p.b]) if (!g.members.some((m) => m.key === k.key)) g.members.push(k);
    if (!g.reasons.includes(p.reason)) g.reasons.push(p.reason);
    groups.set(r, g);
  }
  const meets = (k: DupeKey) => (k.rids ? k.rids.split(',').length : 0);
  for (const g of groups.values()) {
    const score = (k: DupeKey) => g.members.filter((m) => isShortForm(m.key, k.key)).length;
    g.members.sort((x, y) => score(y) - score(x) || meets(y) - meets(x) || y.key.length - x.key.length || x.name.localeCompare(y.name, 'is'));
    g.keep = g.members[0].key;
  }
  return [...groups.values()];
}
