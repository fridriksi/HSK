// Íþróttagreinar og sveitarfélag félags eins og vefurinn sýnir þær.
// Skráð gildi úr vefumsjón ráða. Ef ekkert er skráð er fyllt í sjálfkrafa:
//   - íþróttagreinar: greinar sem félagið hefur keppt í samkvæmt úrslitum
//   - sveitarfélag: úr heiti félagsins eða heimilisföngum stjórnar (formaður fyrst)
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

function placeOf(text: string): string {
  const t = fold(text);
  return PLACES.find(([, re]) => re.test(t))?.[0] ?? '';
}

/** Sveitarfélag fundið úr heiti félagsins, annars heimilisfangi formanns, annars algengasta sveitarfélagi stjórnar */
export function guessArea(name: string, boardJson: string): string {
  const fromName = placeOf(name);
  if (fromName) return fromName;
  let board: { role?: string; address?: string }[] = [];
  try { board = JSON.parse(boardJson || '[]'); } catch { board = []; }
  const chair = board.find((m) => /formaður/i.test(m.role ?? '') && !/vara/i.test(m.role ?? ''));
  const fromChair = chair?.address ? placeOf(chair.address) : '';
  if (fromChair) return fromChair;
  const counts = new Map<string, number>();
  for (const m of board) { const a = m.address ? placeOf(m.address) : ''; if (a) counts.set(a, (counts.get(a) ?? 0) + 1); }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

type ClubRow = { id: number; name: string; sports: string; area: string; board: string };

function profileOf(c: ClubRow, resultSports: string[]): ClubProfile {
  const sports = (c.sports ?? '').trim();
  const area = (c.area ?? '').trim();
  const autoSports = sports ? '' : resultSports.join(', ');
  const autoArea = area ? '' : guessArea(c.name, c.board ?? '');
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
  area: (p: ClubProfile) => p.areaAuto && AREAS.includes(p.area) ? [p.area] : [],
};
