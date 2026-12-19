// Master: viðbætur og hlutar vefumsjónar sem eigandinn (netföng í SAMSKIPTI_EMAILS) kveikir og slekkur á fyrir alla
// (sbr. master-síðuna í Hamar Sport). Hluti sem er slökkt á sést ekki í valmyndinni og slóðir hans svara „ekki virkt“.
// Eigandinn sér allt nema hann skoði vefumsjónina með „Sýn“; þá sér hann það sama og aðrir.
import type { Context } from 'hono';
import type { AppEnv, Env, User } from './lib';
import { all, setSetting, samskiptiOwner } from './lib';

export type Feature = {
  key: string;
  label: string;
  help: string;
  /** Sjálfgefið kveikt (grunnverk) eða slökkt (viðbót sem bætist við) */
  default: boolean;
  /** Stillingin sem geymir gildið (eldri viðbætur nota sína eigin lykla) */
  setting?: string;
  /** Slóðir í vefumsjón (án /stjorn) sem tilheyra hlutanum */
  paths: string[];
  /** Aðrar slóðir, t.d. síður einstakra félaga (/felog/12/skil) */
  match?: RegExp;
  /** Viðbót utan grunnverks: falin með „Fela viðbætur“ */
  extra?: boolean;
  /** Varðar opna vefinn en ekki vefumsjón */
  web?: boolean;
};

export const FEATURES: Feature[] = [
  { key: 'samskipti', label: 'Samskipti: fréttabréf og póstlistar', help: 'Tengiliðir, útsendingar fjöldapósts og niðurstöður. Aðeins starfsfólk HSK; aðildarfélög sjá Samskipti aldrei.', default: false, setting: 'samskipti_opid', paths: ['/samskipti'], extra: true },
  { key: 'mot', label: 'Mótakerfi', help: 'Skráning keppenda, árangur á mótsdegi, lifandi úrslit og stigakeppni félaga. Starfsfólk HSK og aðildarfélög.', default: false, setting: 'motakerfi_opid', paths: ['/mot'], extra: true },
  { key: 'mot_vefur', label: 'Mótasíður á vefnum', help: 'Mótasíður og lifandi úrslit á /mot/beint, sýnileg öllum á opna vefnum.', default: false, setting: 'motakerfi_vefur', paths: [], extra: true, web: true },
  { key: 'umsoknir', label: 'Umsóknir í Verkefnasjóð', help: 'Afgreiðsla umsókna og úthlutanir.', default: true, paths: ['/umsoknir'] },
  { key: 'skil', label: 'Skil félaga', help: 'Ársskýrslur, ársreikningar og félagatal aðildarfélaga, bæði yfirlit HSK og skil félaganna sjálfra.', default: true, paths: ['/skil', '/skattur', '/skjal/arsreikningar'], match: /^\/felog\/\d+\/skil(\/|$)/ },
  { key: 'heradsthing', label: 'Héraðsþing', help: 'Þingfulltrúar, kjörbréf, mæting og þinggögn, einnig skráning fulltrúa hjá félögunum.', default: true, paths: ['/heradsthing'], match: /^\/felog\/\d+\/thing(\/|$)/ },
  { key: 'keppendur', label: 'Keppendur', help: 'Keppendalisti, tvískráningar og leiðréttingar á keppandasíðum.', default: true, paths: ['/keppendur', '/keppendur-tviskraning', '/keppendur.json'] },
  // /einstaklingar.json er utan hlutans: nafnaleit í úrslitum, metum og mótakerfi notar hana
  { key: 'einstaklingar', label: 'Einstaklingaskrá', help: 'Einstaklingar með kennitölum, tengiliðaupplýsingum, hlutverkum í stjórnum og nefndum og viðurkenningum, ásamt CSV-útflutningi. Aðeins starfsfólk HSK.', default: true, paths: ['/einstaklingar', '/einstaklingar.csv'] },
  { key: 'auglysingar', label: 'Auglýsingar', help: 'Auglýsingapláss á vefnum, stillt með styrktaraðilum.', default: true, paths: ['/auglysingar'] },
  { key: 'yfirferd', label: 'Yfirferð gagna', help: 'Misræmi, tvískráningar, tengingar og hreinsun prufugagna fyrir opnun. Má fela þegar vefurinn er kominn í loftið.', default: true, paths: ['/yfirferd', '/hreinsun'] },
];

export type Flags = Record<string, boolean>;

const settingKey = (f: Feature) => f.setting ?? 'feature_' + f.key;

/** Hvaða hlutar eru virkir fyrir alla (vistuð gildi; annars sjálfgefið) */
export async function featureFlags(db: D1Database): Promise<Flags> {
  const keys = FEATURES.map(settingKey);
  const rows = await all<{ key: string; value: string }>(db, `SELECT key, value FROM settings WHERE key IN (${keys.map(() => '?').join(',')})`, ...keys);
  const set = new Map(rows.map((r) => [r.key, r.value === '1']));
  return Object.fromEntries(FEATURES.map((f) => [f.key, set.get(settingKey(f)) ?? f.default]));
}

export async function setFeature(db: D1Database, f: Feature, on: boolean) {
  await setSetting(db, settingKey(f), on ? '1' : '0');
}

/** Hlutinn sem slóð í vefumsjón tilheyrir (slóð án /stjorn) */
export function featureForPath(path: string): Feature | undefined {
  return FEATURES.find((f) => !f.web && (f.paths.some((p) => path === p || path.startsWith(p + '/')) || !!f.match?.test(path)));
}

export const isMaster = (env: Env, user: User | null | undefined) => samskiptiOwner(env, user ?? null);

/** Eigandinn í eigin aðgangi (ekki að skoða vefumsjónina með „Sýn“) */
export function masterView(c: Context<AppEnv>): boolean {
  return !c.get('realUser') && isMaster(c.env, c.get('user'));
}
