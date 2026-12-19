// Flokkun umsókna í Verkefnasjóð fyrir tölfræðisíðuna: aðildarfélag og íþróttagrein út frá heiti styrkþega.
// Heitin eru skráð á marga vegu („Fimleikadeild Umf. Selfoss“, „Fimleikadeild UMFS“, „Hamar - Badmintondeild“ …).
import { fold } from './result-entries';

export type GrantClub = { id: number; name: string };

const SPORTS: [RegExp, string][] = [
  [/fimleik/, 'Fimleikar'],
  [/handkn|handbolt/, 'Handknattleikur'],
  [/korfu|karfa|karfan|\bkkd\b/, 'Körfuknattleikur'],
  [/knattsp|fotbolt|^kna$/, 'Knattspyrna'],
  [/judo|jusdo/, 'Júdó'],
  [/frjals/, 'Frjálsíþróttir'],
  [/taekwondo/, 'Taekwondo'],
  [/golf/, 'Golf'],
  [/hesta|sleipnir|ljufur|hafeti|jokull/, 'Hestaíþróttir'],
  [/motokross|motocross|velhjol|aksturs|torfaeru/, 'Akstursíþróttir'],
  [/lyfting/, 'Lyftingar'],
  [/blak/, 'Blak'],
  [/bordtenn/, 'Borðtennis'],
  [/sund/, 'Sund'],
  [/glim/, 'Glíma'],
  [/skot|skyttur/, 'Skotíþróttir'],
  [/badminton/, 'Badminton'],
  [/pilu/, 'Pílukast'],
  [/rafithrott|gaming/, 'Rafíþróttir'],
  [/almennings/, 'Almenningsíþróttir'],
];
export const OTHER_SPORT = 'Annað eða óskilgreint';
const TEST_NAME = /^(test|sfsdf|keiei|prufa\b.*)$/;
const ALIAS: Record<string, string> = { umfs: 'selfoss', fsu: 'selfoss#korfu', umfl: 'laugdaela', umfthor: 'thor', umfg: '', surdurlands: 'sudurlands' };

/** Íþróttagrein út frá heiti (tómt ef hún sést ekki) */
export function sportOf(name: string): string {
  const f = fold(name);
  return SPORTS.find(([re]) => re.test(f))?.[1] ?? '';
}

/** Skilar falli sem flokkar heiti styrkþega: aðildarfélag (eða ráð og nefndir HSK) og íþróttagrein */
export function grantClassifier(clubs: GrantClub[]) {
  const keyed = clubs.map((c) => {
    const words = fold(c.name).split(/[^a-z]+/).filter(Boolean);
    const key = words[words.length - 1] ?? '';
    const kind = /^golf/.test(words[0]) ? 'golf' : /^hesta/.test(words[0]) ? 'hesta' : /^(ungmenna|ithrotta)/.test(words[0]) ? 'umf' : words[0] ?? '';
    return { ...c, key, kind, sport: sportOf(c.name) };
  });
  const hit = (key: string, t: string) => t === key || (t.startsWith(key) && t.length <= key.length + 2)
    || (key.length >= 7 && t.length >= 7 && t.startsWith(key.slice(0, key.length - 3)));
  return (raw: string): { test: boolean; club: GrantClub | null; group: string; sport: string } => {
    const name = raw.replace(/\s+/g, ' ').trim();
    const f = fold(name);
    if (!f || TEST_NAME.test(f)) return { test: true, club: null, group: name, sport: '' };
    let sport = sportOf(name);
    let tokens = f.split(/[^a-z]+/).filter(Boolean);
    const extra: string[] = [];
    for (const t of tokens) {
      const a = ALIAS[t] ?? (t.startsWith('umf') && t.length > 4 ? ALIAS['umf' + t.slice(3)] ?? t.slice(3) : undefined);
      if (a) { const [k, s] = a.split('#'); extra.push(k); if (s && !sport) sport = sportOf(s); }
    }
    tokens = [...tokens, ...extra];
    if (tokens.includes('hsk')) return { test: false, club: null, group: 'HSK (ráð og nefndir)', sport: sport || OTHER_SPORT };
    const words = new Set(tokens);
    const score = (c: (typeof keyed)[number]) => {
      let s = 0;
      if (c.kind === 'golf') s += words.has('golfklubbur') || words.has('golfklubburinn') || /golf/.test(f) ? 3 : -5;
      else if (c.kind === 'hesta') s += /hesta/.test(f) || !/golf/.test(f) ? 1 : -5;
      else if (c.kind === 'umf') s += 2;
      else s += f.includes(c.kind.slice(0, 6)) ? 4 : (c.sport && c.sport === sport ? 3 : 0);
      if (c.kind === 'korfuknattleiksfelag' && sport === 'Körfuknattleikur' && !/\bumf/.test(f)) s += 4;
      return s;
    };
    // Fyrsta orðið sem passar við félag ræður (t.d. „Hamar-Þór“ → Hamar)
    for (const t of tokens) {
      const cand = keyed.filter((c) => c.key && hit(c.key, t));
      if (!cand.length) continue;
      cand.sort((a, b) => score(b) - score(a));
      const club = cand[0];
      if (score(club) < 0) continue;
      return { test: false, club: { id: club.id, name: club.name }, group: club.name, sport: sport || club.sport || OTHER_SPORT };
    }
    return { test: false, club: null, group: name, sport: sport || OTHER_SPORT };
  };
}

const CORE_PREFIX = /^(ungmennafélag(ið)?|íþróttafélag(ið)?|íþr\.?\s*f\.?|umf\.?|íf\.?)\s+/i;
/** Sameinar heiti sem eru ekki á lista yfir aðildarfélög en eru sama félagið („Umf Vaka“ og „Umf. Vaka“, „Suðri“ og „Íþróttafélagið Suðri“) */
export function mergeUnmatched<T extends { g: string; c: number }>(rows: T[], keep = 'HSK (ráð og nefndir)'): T[] {
  const core = (s: string) => fold(s.replace(CORE_PREFIX, '')).replace(/[^a-z]/g, '');
  const best = new Map<string, string>();
  for (const r of rows) {
    if (r.c || r.g === keep) continue;
    const k = core(r.g), cur = best.get(k);
    if (!cur || r.g.length > cur.length || (r.g.length === cur.length && r.g.includes('.') && !cur.includes('.'))) best.set(k, r.g);
  }
  return rows.map((r) => (r.c || r.g === keep ? r : { ...r, g: best.get(core(r.g)) ?? r.g }));
}
