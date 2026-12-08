// Próf á mótakerfinu: röðun og stigakeppni borin saman við „Team results“ í Roster-úrslitum HSK 2026
import { readFileSync } from 'node:fs';
import { parseRoster, rosterToMeet } from '../src/meet-roster';
import { type MeetAthlete, type MeetEntry, type MeetEvent, DEFAULT_POINTS, fmtPoints, parseMark, formatMark, rankEvent, teamScores, resultsCsv, attemptsCsv, teamCsv, shortClub, heightStats } from '../src/meet';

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
console.log(fails ? `${fails} próf féllu` : 'Öll mótakerfispróf stóðust');
process.exit(fails ? 1 : 0);
