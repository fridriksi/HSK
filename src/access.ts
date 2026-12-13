// Hlutverk og aðgangssvæði í vefumsjón (sbr. „Roles“ í Hostly). Notandi með hlutverk er ritstjóri sem sér aðeins
// þau svæði sem hlutverkið nær yfir; breyting á hlutverki gildir strax fyrir alla sem hafa það.
import type { IconName } from './views/icons';

export type Area = { key: string; label: string; href: string; prefixes: string[]; icon: IconName };

export const AREAS: Area[] = [
  { key: 'frettir', label: 'Fréttir og greinar', href: '/stjorn/frettir', prefixes: ['/frettir'], icon: 'news' },
  { key: 'myndasofn', label: 'Myndasöfn', href: '/stjorn/myndasofn', prefixes: ['/myndasofn'], icon: 'image' },
  { key: 'vidburdir', label: 'Mót og viðburðir', href: '/stjorn/vidburdir', prefixes: ['/vidburdir'], icon: 'calendar' },
  { key: 'urslit', label: 'Úrslit', href: '/stjorn/urslit', prefixes: ['/urslit', '/einstaklingar.json'], icon: 'trophy' },
  { key: 'met', label: 'HSK met', href: '/stjorn/ny-met', prefixes: ['/ny-met', '/met', '/met-gild', '/einstaklingar.json'], icon: 'medal' },
  { key: 'mot', label: 'Mótakerfi', href: '/stjorn/mot', prefixes: ['/mot', '/einstaklingar.json'], icon: 'stopwatch' },
  { key: 'keppendur', label: 'Keppendur', href: '/stjorn/keppendur', prefixes: ['/keppendur', '/keppendur-tviskraning', '/keppendur.json', '/einstaklingar', '/einstaklingar.json', '/einstaklingar.csv'], icon: 'user' },
  { key: 'felog', label: 'Aðildarfélög', href: '/stjorn/felog', prefixes: ['/felog'], icon: 'users' },
  { key: 'nefndir', label: 'Stjórn, nefndir og ráð', href: '/stjorn/nefndir', prefixes: ['/nefndir'], icon: 'sitemap' },
  { key: 'skjol', label: 'Fundargerðir og skjöl', href: '/stjorn/skjol', prefixes: ['/skjol'], icon: 'folder' },
  { key: 'heradsthing', label: 'Héraðsþing', href: '/stjorn/heradsthing', prefixes: ['/heradsthing'], icon: 'gavel' },
  { key: 'sidur', label: 'Síður og valmynd', href: '/stjorn/sidur', prefixes: ['/sidur'], icon: 'layout' },
  { key: 'stillingar', label: 'Forsíða og stillingar', href: '/stjorn/stillingar', prefixes: ['/stillingar'], icon: 'sliders' },
  { key: 'styrktaradilar', label: 'Styrktaraðilar og auglýsingar', href: '/stjorn/styrktaradilar', prefixes: ['/styrktaradilar', '/auglysingar'], icon: 'star' },
  { key: 'skrar', label: 'Myndir og skjöl', href: '/stjorn/skrar', prefixes: ['/skrar'], icon: 'image' },
  { key: 'skil', label: 'Skil félaga', href: '/stjorn/skil', prefixes: ['/skil', '/skattur', '/skjal/arsreikningar'], icon: 'inbox' },
  { key: 'umsoknir', label: 'Umsóknir í Verkefnasjóð', href: '/stjorn/umsoknir', prefixes: ['/umsoknir'], icon: 'clipboard' },
];

/** Slóðir sem allir innskráðir mega nota (innskráning, eigið lykilorð, myndaupphleðsla og myndaval í reitum) */
const ALWAYS = ['/hjalp', '/adgangur', '/utskra', '/upload', '/skrar/json', '/stika', '/innskra', '/innskraning', '/lykill', '/google', '/microsoft'];

export function parseAreas(raw: string | null | undefined): string[] {
  try { const a = JSON.parse(raw ?? '[]'); return Array.isArray(a) ? a.filter((k) => AREAS.some((x) => x.key === k)) : []; } catch { return []; }
}

const under = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + '/');

/** Má notandi með þessi svæði opna slóðina (innan /stjorn)? */
export function areaAllows(areas: string[], path: string): boolean {
  if (ALWAYS.some((p) => under(path, p))) return true;
  // Skil hvers félags (/felog/:id/skil) heyra líka undir svæðið Skil félaga
  if (areas.includes('skil') && /^\/felog\/\d+\/skil$/.test(path)) return true;
  return AREAS.some((a) => areas.includes(a.key) && a.prefixes.some((p) => under(path, p)));
}
