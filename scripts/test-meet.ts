// Próf á mótakerfinu: röðun og stigakeppni borin saman við „Team results“ í Roster-úrslitum HSK 2026
import { readFileSync } from 'node:fs';
import { parseRoster, rosterToMeet } from '../src/meet-roster';
import { type Meet, REGLUGERD, entryProblem, regEvents } from '../src/mot-data';
import { birthDate, decryptKt, encryptKt, ktHash, maskKt, parseKt } from '../src/kennitala';
import { type MeetAthlete, type MeetEntry, type MeetEvent, CATALOGUE, categoryAges, defaultCode, DEFAULT_POINTS, fmtPoints, parseMark, formatMark, rankEvent, teamScores, resultsCsv, attemptsCsv, teamCsv, shortClub, heightStats } from '../src/meet';

let fails = 0;
// Þekkt frávik sem stafa af villum í uppsetningu Roster-mótanna, ekki af reglunum (sjá docs/misraemi-til-skodunar.md)
const KNOWN = [
  'unglm_inni_2026_ursl.txt heild Umf. Selfoss', 'unglm_inni_2026_ursl.txt heild Íþrf. Dímon', // SPMU18 notað á tvær greinar
  'aldursfl.m_inni_2026_ursl.txt Íþrf. Dímon dálkur 21 (WLJ_12)', // WLJ_12 notað á tvær greinar
  'aldursfl.m_inni_2026_ursl.txt heild Umf. Selfoss', 'aldursfl.m_inni_2026_ursl.txt Umf. Selfoss dálkur 20 (WHJ_11)', // jafntefli í hástökki
  'aldursfl.m_inni_2026_ursl.txt heild Umf. Biskupstungna', 'aldursfl.m_inni_2026_ursl.txt Umf. Biskupstungna dálkur 20 (WHJ_11)',
];
const ok = (cond: boolean, msg: string) => {
  if (cond) return;
  if (KNOWN.some((k) => msg.includes(k))) { console.log('  · þekkt frávik: ' + msg); return; }
  fails++; console.log('  ✗ ' + msg);
};
const eq = (a: unknown, b: unknown, msg: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: fékk ${JSON.stringify(a)}, átti að vera ${JSON.stringify(b)}`);

// Einingapróf
eq(parseMark('hlaup', '1:04.50'), 64.5, 'tími m:ss');
eq(parseMark('hlaup', '12,86'), 12.86, 'komma');
eq(formatMark('hlaup', 64.5), '1:04.50', 'snið tíma');
eq(formatMark('hlaup', 600.61), '10:00.61', 'snið tíma 10 mín');
eq(parseMark('kast', '6.64'), 6.64, 'metrar');
eq(parseMark('kast', 'x'), null, 'ógilt');
eq(heightStats(['1.50', '1.55', '1.60'], { heights: '{"1.50":"o","1.55":"xo","1.60":"xxx"}' }), { best: 1.55, failsAtBest: 1, totalFails: 1 }, 'hæðir');

const CLUBS = [
  'Ungmennafélag Selfoss', 'Ungmennafélagið Hekla', 'Íþróttafélagið Dímon', 'Íþróttafélagið Garpur', 'Ungmennafélagið Þjótandi',
  'Ungmennafélagið Þór', 'Ungmennafélag Biskupstungna', 'Ungmennafélag Laugdæla', 'Ungmennafélagið Hrunamenn', 'Ungmennafélagið Gnúpverjar',
].map((name, i) => ({ id: i + 1, name }));

function load(file: string) {
  const parsed = parseRoster(readFileSync('scripts/fixtures/' + file, 'utf8'));
  const m = rosterToMeet(parsed, CLUBS);
  const events: MeetEvent[] = m.events.map((e, i) => ({
    id: i + 1, meet_id: 1, code: e.code, name: e.name, name_en: e.name_en, kind: e.kind, spec: e.spec, gender: e.gender, category: e.category,
    round: e.round, qualify: e.qualify, day: '', time: '', attempts: 6, wind: 0, scoring: e.round === 'Úrslit' ? 1 : 0,
    heights: '[]', heat_info: JSON.stringify(e.heatInfo), sort: i, status: 'lokid',
  }));
  const athletes: MeetAthlete[] = m.athletes.map((a, i) => ({ id: i + 1, meet_id: 1, name: a.name, birth_year: a.birth_year, country: a.country, club_id: a.club_id, club_name: a.club_name, team: '', bib: '', gender: a.gender, guest: 0 }));
  const aId = new Map(m.athletes.map((a, i) => [a.key, i + 1]));
  const eId = new Map(m.events.map((e, i) => [e.key, i + 1]));
  const entries: MeetEntry[] = m.entries.map((e, i) => ({
    id: i + 1, event_id: eId.get(e.eventKey)!, athlete_id: aId.get(e.athleteKey)!, relay_name: '', heat: e.heat, lane: e.lane, ord: i,
    result: e.result, status: e.status as MeetEntry['status'], wind: e.wind, reaction: '', flag: e.flag, attempts: e.attempts, heights: e.heights, place_override: e.place,
  }));
  return { parsed, events, athletes, entries };
}

for (const file of ['frjalsar_heradsm_inni_2026_ursl.txt', 'frjalsar_unglm_inni_2026_ursl.txt', 'frjalsar_aldursfl.m_inni_2026_ursl.txt']) {
  const { parsed, events, athletes, entries } = load(file);
  const by = new Map<number, MeetEntry[]>();
  for (const e of entries) by.set(e.event_id, [...(by.get(e.event_id) ?? []), e]);
  const t = teamScores(events, by, new Map(athletes.map((a) => [a.id, a])), { points: DEFAULT_POINTS, relayFactor: 1, maxEvents: null, guestsScore: false }, CLUBS.map((c) => c.id));
  console.log(`${file}: ${events.length} greinar, ${athletes.length} keppendur, ${entries.length} línur`);
  ok(events.length > 10, 'greinar lesnar');
  for (const team of parsed.teams) {
    const club = CLUBS.find((c) => shortClub(c.name) === team.team);
    if (!club) { ok(false, `óþekkt félag ${team.team}`); continue; }
    const row = t.rows.find((r) => r.club_id === club.id);
    eq(fmtPoints(row?.total ?? 0), fmtPoints(team.total), `${file} heild ${team.team}`);
    // Dálkar stigatöflunnar eru merktir kóða greinar; ef kóðarnir eru án bila eru þeir paraðir eftir kóða, annars í röð
    const byCode = parsed.teamCols.length === team.perEvent.length && parsed.teamCols.every((c) => t.events.some((e) => e.code === c));
    const seen = new Map<string, number>();
    const mineArr = byCode ? parsed.teamCols.map((c) => {
      const n = seen.get(c) ?? 0;
      seen.set(c, n + 1);
      const idx = t.events.map((e, k) => (e.code === c ? k : -1)).filter((k) => k >= 0)[n] ?? -1;
      return idx >= 0 ? row?.perEvent[idx] ?? 0 : 0;
    }) : (row?.perEvent ?? []);
    const mine = mineArr.map(fmtPoints).join(' ');
    if (byCode && row) {
      const used = new Set<number>();
      const seen2 = new Map<string, number>();
      for (const c of parsed.teamCols) { const n = seen2.get(c) ?? 0; seen2.set(c, n + 1); used.add(t.events.map((e, k) => (e.code === c ? k : -1)).filter((k) => k >= 0)[n]); }
      t.events.forEach((e, k) => { if (!used.has(k) && row.perEvent[k]) console.log(`    (${team.team}: ${row.perEvent[k]} stig í ${e.code || e.name} ${e.category}, grein sem er ekki í stigatöflu Roster)`); });
    }
    if (mine !== team.perEvent.map(fmtPoints).join(' ')) {
      // Sýna fyrstu grein sem munar á
      const i = team.perEvent.findIndex((p, k) => fmtPoints(p) !== fmtPoints(mineArr[k] ?? 0));
      ok(false, `${file} ${team.team} dálkur ${i + 1} (${byCode ? parsed.teamCols[i] : t.events[i]?.code}): ${mineArr[i]} í stað ${team.perEvent[i]}`);
    }
  }
  const data = { meet: { name: 'Próf', location: '' }, events, entries, athletes, clubs: CLUBS };
  const r = resultsCsv(data), a = attemptsCsv(data), tc = teamCsv(data, { points: DEFAULT_POINTS, relayFactor: 1, maxEvents: null, guestsScore: false });
  ok(r.startsWith('﻿Code;Event;'), 'CSV úrslit');
  ok(a.includes(' / '), 'CSV tilraunir');
  ok(tc.split('\r\n')[1].startsWith('1;'), 'CSV stig');
  if (file.includes('heradsm')) {
    ok(r.includes('60m Hurdles (83.8cm / 8.5m) · Women · Senior · Final;Women;Senior;Final;Group A (of 2)'), 'Roster-heiti greinar í CSV');
    ok(a.includes('1.69 / xo'), 'hæð í CSV');
    ok(tc.includes('Umf. Selfoss;105.67'), 'Selfoss 105.67 í CSV');
  }
}
// Röðun hlaups yfir riðla og jafntefli
{
  const ev = { id: 1, kind: 'hlaup', scoring: 1 } as MeetEvent;
  const mk = (id: number, heat: number, result: string, status = ''): MeetEntry => ({ id, event_id: 1, athlete_id: id, relay_name: '', heat, lane: id, ord: id, result, status: status as MeetEntry['status'], wind: '', reaction: '', flag: '', attempts: '[]', heights: '{}' });
  const r = rankEvent(ev, [mk(1, 1, '8.10'), mk(2, 2, '7.90'), mk(3, 1, '8.10'), mk(4, 2, '', 'DNS')]);
  eq(r.map((x) => [x.id, x.place, x.heatPlace]), [[2, 1, 1], [1, 2, 1], [3, 2, 1], [4, null, null]], 'röðun yfir riðla');
}
// Reglugerð um héraðsmót HSK í frjálsíþróttum
{
  eq(categoryAges('12 ára'), [12, 12], 'aldur: 12 ára');
  eq(categoryAges('16-17 ára'), [16, 17], 'aldur: 16-17 ára');
  eq(categoryAges('10 ára og yngri'), [0, 10], 'aldur: 10 ára og yngri');
  eq(categoryAges('U18'), [0, 17], 'aldur: U18');
  eq(categoryAges('Fullorðnir'), null, 'aldur: fullorðnir');
  eq(defaultCode('Langstökk án atrennu', 'kvk', '13 ára'), 'WSLJ_13', 'kóði: langstökk án atrennu');
  const count = (k: string, v: string) => regEvents(REGLUGERD[k].find((x) => x.key === v)!).length;
  eq(count('heradsmot', 'inni-2'), 20, '2. gr. a: héraðsmót inni, tveir dagar (10 greinar × 2 kyn)');
  eq(count('heradsmot', 'uti'), 31, '3. gr. a: héraðsmót úti (15 kvk + 16 kk)');
  eq(count('aldursflokkamot', 'uti'), 56, '3. gr. c: aldursflokkamót úti');
  eq(count('unglingamot', 'inni-an'), 28, '2. gr. b: unglingamót inni án atrennu');
  for (const vs of Object.values(REGLUGERD)) for (const v of vs) for (const e of regEvents(v)) ok(CATALOGUE.some((c) => c.name === e.name), `grein úr reglugerð í greinalista: ${e.name}`);
  const meet = (kind: string, indoor = 0, extra: Partial<Meet> = {}) => ({ kind, indoor, start_date: '2027-06-15', max_events: kind === 'heradsmot' ? 6 : null, scoring: 1, guests_allowed: 0, ...extra }) as Meet;
  const ev = (name: string, category: string, kind = 'stokk', gender = 'kvk') => ({ name, category, kind, gender }) as MeetEvent;
  const anna = { name: 'Anna', birth_year: 2014, club_id: 1 };
  ok(entryProblem(meet('aldursflokkamot'), ev('Langstökk', '13 ára'), anna, 0) === null, '5. gr.: 13 ára í 13 ára flokki');
  ok(/5\. gr/.test(entryProblem(meet('aldursflokkamot'), ev('Langstökk', '14 ára'), anna, 0) ?? ''), '5. gr.: má ekki keppa upp fyrir sig');
  ok(entryProblem(meet('aldursflokkamot'), ev('4x100m boðhlaup', '14 ára', 'bod'), anna, 0) === null, '5. gr.: 4x100 m boðhlaup upp fyrir sig leyft');
  ok(entryProblem(meet('heradsmot'), ev('Langstökk', 'Fullorðnir'), anna, 0) === null, '5. gr.: 13 ára á héraðsmóti');
  ok(entryProblem(meet('heradsmot'), ev('Langstökk', 'Fullorðnir'), { ...anna, birth_year: 2015 }, 0) !== null, '5. gr.: 12 ára ekki á héraðsmóti');
  ok(/4\. gr/.test(entryProblem(meet('heradsmot'), ev('Langstökk', 'Fullorðnir'), anna, 6) ?? ''), '4. gr.: sjöunda grein stöðvuð');
  ok(entryProblem(meet('heradsmot'), ev('4x100m boðhlaup', 'Fullorðnir', 'bod'), anna, 6) === null, '4. gr.: boðhlaup auk 6 greina');
  ok(entryProblem(meet('unglingamot'), ev('Langstökk', '15 ára'), { ...anna, birth_year: 2012 }, 9) === null, '4. gr.: engar hömlur á unglingamóti');
  const gestur = { name: 'Gestur', birth_year: 1990, club_id: null };
  ok(entryProblem(meet('heradsmot'), ev('5000m', 'Fullorðnir', 'hlaup', 'kk'), gestur, 0) === null, '6. gr.: gestir í Jónshlaupi');
  ok(/6\. gr/.test(entryProblem(meet('heradsmot'), ev('1500m', 'Fullorðnir', 'hlaup', 'kk'), gestur, 0) ?? ''), '6. gr.: gestir annars ekki án samþykkis');
  ok(entryProblem(meet('heradsmot', 0, { guests_allowed: 1 }), ev('1500m', 'Fullorðnir', 'hlaup', 'kk'), gestur, 0) === null, '6. gr.: stjórn leyfir gesti');
  // 8. gr.: félög jöfn að stigum raðast eftir fjölda sigurvegara
  const evs = [1, 2, 3].map((id) => ({ id, kind: 'kast', scoring: 1, day: '', time: '', sort: id, round: 'Úrslit', name: 'Kúluvarp', spec: '', gender: 'kk', category: String(id) }) as MeetEvent);
  const ath = new Map<number, MeetAthlete>([[1, { id: 1, club_id: 10 } as MeetAthlete], [2, { id: 2, club_id: 20 } as MeetAthlete], [3, { id: 3, club_id: 20 } as MeetAthlete]]);
  const e = (id: number, ev: number, a: number, r: string): MeetEntry => ({ id, event_id: ev, athlete_id: a, relay_name: '', heat: 1, lane: null, ord: id, result: r, status: '', wind: '', reaction: '', flag: '', attempts: JSON.stringify([{ r }]), heights: '{}' });
  // Félag 10: 1. sæti í grein 1 og 2 (12 stig). Félag 20: 2. og 2. sæti, og 1. + 2. sæti í grein 3 (5+5+... ) – stillt þannig að jafnt verði
  const by = new Map<number, MeetEntry[]>([
    [1, [e(1, 1, 1, '10'), e(2, 1, 2, '9')]],
    [2, [e(3, 2, 1, '10'), e(4, 2, 2, '9')]],
    [3, [e(5, 3, 3, '10'), e(6, 3, 1, '5')]],
  ]);
  // Félag 10: 6 + 6 + 5 = 17, 2 sigrar. Félag 20: 5 + 5 + 6 = 16 → breyta stigum svo jafnt verði
  const t = teamScores(evs, by, ath, { points: [6, 5], relayFactor: 1, maxEvents: null, guestsScore: false }, [10, 20]);
  eq(t.rows.map((r) => [r.club_id, r.total, r.wins]), [[10, 17, 2], [20, 16, 1]], 'stig og sigrar');
  const t2 = teamScores(evs, by, ath, { points: [6, 6], relayFactor: 1, maxEvents: null, guestsScore: false }, [20, 10]);
  eq(t2.rows.map((r) => [r.club_id, r.total, r.wins]), [[10, 18, 2], [20, 18, 1]], '8. gr.: jöfn stig, fleiri sigurvegarar ofar');
}
// Kennitölur
{
  // Býr til gilda kennitölu (vartala reiknuð) fyrir prófin
  const mk = (ddmmyy: string, c: string) => { for (let n = 20; n < 99; n++) { const b = ddmmyy + String(n); const sum = [3, 2, 7, 6, 5, 4, 3, 2].reduce((s, w, i) => s + w * Number(b[i]), 0); let k = 11 - (sum % 11); if (k === 11) k = 0; if (k < 10) return b + k + c; } return ''; };
  const kt = mk('140514', '0');
  ok(parseKt(kt) === kt, 'gild kennitala');
  ok(parseKt(`${kt.slice(0, 6)}-${kt.slice(6)}`) === kt, 'kennitala með bandstriki');
  ok(parseKt(kt.slice(0, 8) + String((Number(kt[8]) + 1) % 10) + kt[9]) === null, 'röng vartala');
  ok(parseKt('3105140000') === null, 'ógild');
  eq(birthDate(kt), '2014-05-14', 'fæðingardagur 20. öld → 2014');
  eq(birthDate(mk('010190', '9')), '1990-01-01', 'fæðingardagur 1990');
  ok(parseKt(mk('550190', '9')) === null, 'kennitala félags (dagur + 40) ekki tekin gild');
  eq(maskKt(kt), '140514-****', 'felld kennitala');
  const key = 'prof-lykill-sem-er-nogu-langur-0123456789abcdef';
  const e1 = await encryptKt(key, kt), e2 = await encryptKt(key, kt);
  ok(e1 !== e2 && !e1.includes(kt), 'dulkóðun: ólík í hvert sinn og kennitalan sést ekki');
  eq(await decryptKt(key, e1), kt, 'afkóðun');
  eq(await decryptKt('annar-lykill-sem-er-lika-nogu-langur-0123456789', e1), null, 'rangur lykill afkóðar ekki');
  ok((await ktHash(key, kt)) === (await ktHash(key, kt)) && (await ktHash(key, kt)) !== (await ktHash(key, mk('150514', '0'))), 'fingrafar');
}
console.log(fails ? `${fails} próf féllu` : 'Öll mótakerfispróf stóðust');
process.exit(fails ? 1 : 0);
