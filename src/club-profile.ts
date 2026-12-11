// Íþróttagreinar og sveitarfélag félags eins og vefurinn sýnir þær.
// Skráð gildi úr vefumsjón ráða. Ef ekkert er skráð er fyllt í sjálfkrafa:
//   - íþróttagreinar: greinar sem félagið hefur keppt í samkvæmt úrslitum
//   - sveitarfélög: úr heiti félagsins (svæðisheiti ná yfir fleiri) eða heimilisföngum allra stjórnarmanna á svæðinu
// Sjálfvirku gildin eru merkt (auto) svo vefumsjón og Yfirferð gagna geti sýnt að þau séu óstaðfest.
// Allir staðir sem sýna eða leita í greinum og sveitarfélagi nota þetta: félagssíða, félagalisti, leit, vefumsjón og Yfirferð gagna.
import { all } from './lib';
import { AREAS, SPORTS } from './content-types';
import { allClubResultSports, clubResultSports } from './club-stats';

export type ClubProfile = { sports: string; sportsAuto: boolean; area: string; areaAuto: boolean };

const fold = (s: string) => s.toLowerCase().normalize('NFC');

// Staðir og orðstofnar → sveitarfélag
const PLACES: [string, RegExp][] = [
  ['Sveitarfélagið Árborg', /selfoss|eyrarbakk|stokkseyr|sandvík|árborg/],
  ['Hveragerðisbær', /hveragerð/],
  ['Sveitarfélagið Ölfus', /þorlákshöfn|ölfus/],
  ['Flóahreppur', /flóahrepp|villingaholt|gaulverjab/],
  ['Rangárþing eystra', /hvolsvell|hvolsvöll|fljótshlíð|landeyj|eyjafjöll|rang\.? eystra|rangárþing\w* eystra/],
  ['Rangárþing ytra', /\bhell[au]\b|landsveit|rangárvöll|\bholtum\b|þykkvab|rauðalæk|rangárþing\w* ytra/],
  ['Ásahreppur', /ásahrepp/],
  ['Hrunamannahreppur', /hrunamann|flúð/],
  ['Bláskógabyggð', /biskupstung|reykholt|laugarvatn|laugdæl|laugarás|bláskógabyg|úthlíð/],
  ['Grímsnes- og Grafningshreppur', /grímsnes|sólheim|grafning|írafoss|kiðjaberg|öndverðarnes/],
  ['Skeiða- og Gnúpverjahreppur', /skeiða|gnúpverja|brautarholt|\bárnes/],
];

// Heimilisföng utan HSK-svæðisins (götuheiti þar geta líkst staðarheitum á svæðinu, t.d. „Rauðalæk, Reykjavík“)
const OUTSIDE = /reykjavík|kópav|hafnarfj|garðab|mosfellsb|seltjarnarn|akureyr|reykjanesb|keflav|\bvík\b/;

function placeOf(text: string): string {
  const t = fold(text);
  if (OUTSIDE.test(t)) return '';
  return PLACES.find(([, re]) => re.test(t))?.[0] ?? '';
}

// Svæðisheiti í nafni félags sem ná yfir fleiri sveitarfélög
const REGIONS: [RegExp, string[]][] = [
  [/rangæing|rangárþing(?!\w* (eystra|ytra))/, ['Rangárþing ytra', 'Rangárþing eystra']],
  [/uppsveit/, ['Bláskógabyggð', 'Hrunamannahreppur', 'Skeiða- og Gnúpverjahreppur', 'Grímsnes- og Grafningshreppur']],
];

/**
 * Sveitarfélög félags: úr heiti þess (svæðisheiti eins og „Rangæinga“ ná yfir fleiri), annars úr heimilisföngum
 * stjórnar: öll sveitarfélög stjórnarmanna innan HSK-svæðisins, formaður fyrst. Stjórnarmenn utan svæðisins teljast ekki.
 */
export function guessAreas(name: string, boardJson: string): string[] {
  const n = fold(name);
  const region = REGIONS.find(([re]) => re.test(n));
  if (region) return region[1];
  const fromName = placeOf(name);
  if (fromName) return [fromName];
  let board: { role?: string; address?: string }[] = [];
  try { board = JSON.parse(boardJson || '[]'); } catch { board = []; }
  const isChair = (m: { role?: string }) => /formaður/i.test(m.role ?? '') && !/vara/i.test(m.role ?? '');
  const ordered = [...board.filter(isChair), ...board.filter((m) => !isChair(m))];
  return [...new Set(ordered.map((m) => (m.address ? placeOf(m.address) : '')).filter(Boolean))];
}

type ClubRow = { id: number; name: string; sports: string; area: string; board: string };

function profileOf(c: ClubRow, resultSports: string[]): ClubProfile {
  const sports = (c.sports ?? '').trim();
  const area = (c.area ?? '').trim();
  const autoSports = sports ? '' : resultSports.join(', ');
  const autoArea = area ? '' : guessAreas(c.name, c.board ?? '').join(', ');
  return { sports: sports || autoSports, sportsAuto: !sports && !!autoSports, area: area || autoArea, areaAuto: !area && !!autoArea };
}

/** Greinar og sveitarfélag eins félags */
export async function clubProfile(db: D1Database, c: ClubRow): Promise<ClubProfile> {
  const rs = (c.sports ?? '').trim() ? [] : (await clubResultSports(db, c.id)).map((x) => x.sport).slice(0, 6);
  return profileOf(c, rs);
}

/** Greinar og sveitarfélag allra félaga (eftir id) */
export async function clubProfiles(db: D1Database): Promise<Map<number, ClubProfile>> {
  const [clubs, rs] = await Promise.all([
    all<ClubRow>(db, 'SELECT id, name, sports, area, board FROM clubs'),
    allClubResultSports(db),
  ]);
  return new Map(clubs.map((c) => [c.id, profileOf(c, (rs.get(c.id) ?? []).slice(0, 6))]));
}

/** Gildi sem forvelja má í vefumsjón: aðeins þau sem eru á valmöguleikalistanum */
export const pickable = {
  sports: (p: ClubProfile) => p.sportsAuto ? p.sports.split(', ').filter((s) => SPORTS.includes(s)) : [],
  area: (p: ClubProfile) => p.areaAuto ? p.area.split(', ').filter((a) => AREAS.includes(a)) : [],
};
