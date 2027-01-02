// Les texta úr Roster-úrslitum (PDF vistað úr vafra) inn í mótakerfið. Notað til að lesa inn eldri mót
// og til að prófa röðun og stigakeppni gegn „Team results“ sem Roster reiknaði.
import { CATALOGUE, type EventKind, type Gender } from './meet';

export type RosterEvent = {
  code: string; name: string; name_en: string; kind: EventKind; spec: string; gender: Gender; category: string;
  round: string; qualify: string; day: string; time: string; heat: number; heats: number; wind: string;
  rows: RosterRow[];
  rawKey: string;
};
export type RosterRow = {
  place: number | null; lane: number | null; name: string; birth_year: number | null; country: string; team: string;
  result: string; status: string; flag: string; wind: string; teamLabel?: string; attempts: { r: string; w?: string }[]; heights: Record<string, string>;
};
export type RosterTeam = { place: number | null; team: string; total: number; perEvent: number[] };

const STATUSES = ['DNS', 'DNF', 'DQ', 'NM'];
const CAT_IS: Record<string, string> = { Senior: 'Fullorðnir' };

function splitName(first: string): { code: string; en: string; spec: string; cat?: typeof CATALOGUE[number] } {
  let spec = '';
  const sm = first.match(/\(([^)]*)\)\s*$/);
  if (sm) { spec = sm[1]; first = first.slice(0, sm.index).trim(); }
  const byLen = [...CATALOGUE].sort((a, b) => b.en.length - a.en.length);
  for (const c of byLen) {
    if (first === c.en || first.endsWith(' ' + c.en)) return { code: first.slice(0, first.length - c.en.length).trim(), en: c.en, spec, cat: c };
  }
  const relay = first.match(/^(.*?)\s*(4x\d+m)(?:\s+Relay)?$/i);
  if (relay) return { code: relay[1], en: relay[2], spec, cat: CATALOGUE.find((c) => c.en === relay[2]) };
  return { code: '', en: first, spec };
}

function genderOf(s: string): Gender { return /^(Women|Girls)$/i.test(s) ? 'kvk' : /^(Men|Boys)$/i.test(s) ? 'kk' : 'blandad'; }
function categoryIs(s: string): string {
  const y = s.match(/^(\d{1,2}) years$/);
  if (y) return `${y[1]} ára`;
  const r = s.match(/^(\d{1,2})-(\d{1,2}) years$/);
  if (r) return `${r[1]}-${r[2]} ára`;
  return CAT_IS[s] ?? s;
}
function dateOf(s: string): { day: string; time: string } {
  const m = s.match(/(\d{2})\/(\d{2})\/(\d{4}),\s*(\d{1,2}):(\d{2})\s*(AM|PM)/);
  if (!m) return { day: '', time: '' };
  let h = Number(m[4]) % 12;
  if (m[6] === 'PM') h += 12;
  return { day: `${m[3]}-${m[1]}-${m[2]}`, time: `${String(h).padStart(2, '0')}:${m[5]}` };
}

const HEAD = /^(?!Attempts · |Team results)(.+?) · (Men|Women|Boys|Girls|Mixed) · ([^·]+?) · (Final|Qualification|Heats?)(?: · (Q: [\d.]+))?(?: · Group ([A-Z]) \(of (\d+)\))?\s*(\d{2}\/\d{2}\/\d{4}, \d{1,2}:\d{2} [AP]M)?(?:\s*·?\s*Wind: ([+-]?\d+\.\d|NWI))?\s*$/;
const ATT_HEAD = /^Attempts · (.+?) · (Men|Women|Boys|Girls|Mixed) · ([^·]+?) · (Final|Qualification|Heats?)/;
const BAR = /(\d\.\d{2}) \/ ([xo-]+)/g;

/** Línur með keppanda: „1 3 Nafn (2012) ISL Félag 9.55 PB“ */
function parseRow(line: string, track: boolean): RosterRow | null {
  const m = line.match(/^(?:(\d+)\s+)?(?:(\d+)\s+)?(.+?)\s*\((\d{0,4})(?:\)|…)\s*(?:([A-Z]{3})\s*|I?…\s*)?(.*?)\s*(\d+(?::\d{2})*\.\d{1,2}|DNS|DNF|DQ|NM|qJ)(?:\s+(?:Q|q))?(?:\s+(=?PB|=?SB))?(?:\s+([+-]\d+\.\d))?\s*$/);
  if (!m) return null;
  let place = m[1] ? Number(m[1]) : null, lane = m[2] ? Number(m[2]) : null;
  const res = m[7];
  const status = STATUSES.includes(res) ? res : res === 'qJ' ? 'qJ' : '';
  if (status && place != null && lane == null) { lane = track ? place : null; place = null; }
  if (!status && track && lane == null && place != null) { /* hlaup án brauta */ }
  return {
    place: status ? null : place, lane: track ? lane : null, name: m[3].trim(), birth_year: m[4]?.length === 4 ? Number(m[4]) : null,
    country: m[5] || 'ISL', team: m[6].replace(/^…/, '').trim(), result: status ? '' : res, status: status === 'qJ' ? '' : status,
    flag: (m[8] || '').replace('=', ''), wind: m[9] || '', attempts: [], heights: {},
  };
}

export function parseRoster(text: string): { events: RosterEvent[]; teams: RosterTeam[]; teamCols: string[] } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const events: RosterEvent[] = [];
  const teams = new Map<string, RosterTeam>();
  let cur: RosterEvent | null = null;
  let att: RosterEvent | null = null;
  let mode: 'rows' | 'att' | 'team' | '' = '';
  let attBuf: string[] = [];
  let pendingClub = '';
  let lastRow: RosterRow | null = null;
  const teamCols: string[] = [];
  let teamTitle: string | undefined;
  const flushAtt = () => { if (att) applyAttempts(att, attBuf); attBuf = []; };
  for (const line of lines) {
    const ah = line.match(ATT_HEAD);
    if (ah) {
      flushAtt();
      const key = `${ah[1]}|${ah[2]}|${ah[3].trim()}|${ah[4]}`;
      att = [...events].reverse().find((e) => e.rawKey === key) ?? null;
      mode = 'att';
      continue;
    }
    if (line.startsWith('Team results')) {
      flushAtt();
      // Aðeins fyrsta stigataflan (heildarstigakeppni); töflur fyrir einstaka aldursflokka eru hunsaðar
      const title = line.replace(/^Team results · /, '').replace(/ · .*$/, '');
      teamTitle ??= title;
      mode = title === teamTitle ? 'team' : '';
      continue;
    }
    const h = line.match(HEAD);
    if (h) {
      flushAtt();
      const n = splitName(h[1]);
      const { day, time } = dateOf(h[8] || '');
      cur = {
        code: n.code, name: n.cat?.name ?? n.en, name_en: n.en, kind: n.cat?.kind ?? 'hlaup', spec: n.spec, gender: genderOf(h[2]),
        category: categoryIs(h[3].trim()), round: h[4] === 'Qualification' ? 'Undankeppni' : 'Úrslit', qualify: h[5] || '', day, time,
        heat: h[6] ? h[6].charCodeAt(0) - 64 : 1, heats: h[7] ? Number(h[7]) : 1, wind: h[9] || '', rows: [], rawKey: `${h[1]}|${h[2]}|${h[3].trim()}|${h[4]}`,
      };
      events.push(cur);
      mode = 'rows';
      continue;
    }
    if (mode === 'team' && /^Place Team Total/.test(line)) { teamCols.push(...line.replace(/^Place Team Total\s*/, '').split(/\s+/)); continue; }
    if (/^Place\s/.test(line)) { pendingClub = ''; lastRow = null; continue; }
    if (mode === 'rows' && cur) {
      const r = parseRow(line, cur.kind === 'hlaup' || cur.kind === 'bod');
      if (r) {
        // Í sumum skjölum stendur félagið í línunni fyrir ofan keppandann og liðið (t.d. „… 11 ára“) í línunni fyrir neðan
        if (!r.team && pendingClub) r.team = pendingClub;
        pendingClub = '';
        cur.rows.push(r);
        lastRow = r;
      } else if (lastRow && lastRow.team && !lastRow.teamLabel && line.startsWith(lastRow.team.slice(0, 12)) && line !== lastRow.team && /\d|…/.test(line)) {
        lastRow.teamLabel = line.replace(/…$/, '');
      } else {
        pendingClub = line;
        lastRow = null;
      }
    } else if (mode === 'att' && att) {
      attBuf.push(line);
    } else if (mode === 'team') {
      const t = line.match(/^(?:(\d+)\s+)?(.+?)\s+(\d+(?:\.\d+)?)((?:\s+\d+(?:\.\d+)?)+)$/);
      if (t && !/^Place/.test(line)) {
        const name = t[2].trim();
        const nums = t[4].trim().split(/\s+/).map(Number);
        const prev = teams.get(name);
        if (prev) prev.perEvent.push(...nums);
        else teams.set(name, { place: t[1] ? Number(t[1]) : null, team: name, total: Number(t[3]), perEvent: nums });
      }
    }
  }
  flushAtt();
  return { events, teams: [...teams.values()], teamCols };
}

/** Tilraunir og hæðir: línur með nafni og línur sem halda áfram fyrir ofan eða neðan nafnið */
function applyAttempts(ev: RosterEvent, buf: string[]) {
  const isBars = (l: string) => /^(\d\.\d{2} \/ [xo-]+\s*)+$/.test(l);
  const used = new Set<number>();
  buf.forEach((line, i) => {
    if (isBars(line)) return;
    const m = line.match(/^(?:(\d+)\s+)?(.+?)\s*\((\d{0,4})(?:\)|…)\s*(?:[A-Z]{3}|I?…)?\s*(.*)$/);
    if (!m) return;
    const name = m[2].trim();
    const row = ev.rows.find((r) => r.name === name) ?? ev.rows.find((r) => r.name.startsWith(name) || name.startsWith(r.name));
    if (!row) return;
    let rest = m[4];
    if (ev.kind === 'har') {
      if (!/\d\.\d{2} \//.test(rest)) {
        if (i > 0 && isBars(buf[i - 1]) && !used.has(i - 1)) { rest = buf[i - 1] + ' ' + rest; used.add(i - 1); }
        if (i + 1 < buf.length && isBars(buf[i + 1]) && !used.has(i + 1)) { rest = rest + ' ' + buf[i + 1]; used.add(i + 1); }
      }
      for (const b of rest.matchAll(BAR)) row.heights[b[1]] = b[2];
    } else {
      const toks = rest.match(/x \/ NWI|\d+\.\d{2} \/ [+-]\d+\.\d|\d+\.\d{2}|x|-/g) ?? [];
      row.attempts = toks.map((t) => {
        const [r, w] = t.split(' / ');
        return w ? { r, w: w === 'NWI' ? '' : w } : { r };
      });
    }
  });
}

/** Breytir innlesnum Roster-úrslitum í gögn mótakerfisins. Félög eru pöruð við félagaskrá HSK eftir nafni. */
export function rosterToMeet(parsed: { events: RosterEvent[] }, clubs: { id: number; name: string }[]) {
  const norm = (s: string) => s.toLowerCase().replace(/ungmennafélagið|ungmennafélag|umf\.?/g, 'umf').replace(/íþróttafélagið|íþróttafélag|íþrf\.?/g, 'ithrf').replace(/\s+/g, ' ').trim();
  const clubFor = (team: string) => {
    if (!team) return null;
    const t = norm(team);
    return clubs.find((c) => norm(c.name) === t) ?? clubs.find((c) => t.startsWith(norm(c.name)) || norm(c.name).startsWith(t.replace(/…$/, ''))) ?? null;
  };
  // Hver grein (sama heiti, kyn, flokkur og umferð) verður ein grein; riðlar sameinast
  const events: Array<Omit<RosterEvent, 'rows' | 'heat' | 'heats' | 'wind' | 'rawKey'> & { key: string; heatInfo: Record<string, { wind?: string; time?: string }> }> = [];
  const athletes: { key: string; name: string; birth_year: number | null; country: string; club_id: number | null; club_name: string; gender: Gender; team: string }[] = [];
  const entries: { eventKey: string; athleteKey: string; heat: number; lane: number | null; result: string; status: string; wind: string; flag: string; attempts: string; heights: string; place: number | null }[] = [];
  for (const e of parsed.events) {
    const key = [e.code, e.name_en, e.spec, e.gender, e.category, e.round].join('|');
    let ev = events.find((x) => x.key === key);
    if (!ev) {
      ev = { key, code: e.code, name: e.name, name_en: e.name_en, kind: e.kind, spec: e.spec, gender: e.gender, category: e.category, round: e.round, qualify: e.qualify, day: e.day, time: e.time, heatInfo: {} };
      events.push(ev);
    }
    if (e.wind || e.time) ev.heatInfo[String(e.heat)] = { wind: e.wind || undefined, time: e.time || undefined };
    for (const r of e.rows) {
      const club = clubFor(r.team);
      const aKey = `${r.name}|${r.birth_year ?? ''}`;
      if (!athletes.some((a) => a.key === aKey)) athletes.push({ key: aKey, name: r.name, birth_year: r.birth_year, country: r.country, club_id: club?.id ?? null, club_name: club ? '' : r.team, gender: e.gender, team: r.teamLabel ?? '' });
      entries.push({
        eventKey: key, athleteKey: aKey, heat: e.heat, lane: r.lane, result: r.result, status: r.status, wind: r.wind, flag: r.flag,
        attempts: r.attempts.length ? JSON.stringify(r.attempts) : '[]', heights: Object.keys(r.heights).length ? JSON.stringify(r.heights) : '{}',
        // Í tæknigreinum er sæti úr Roster haldið (þar ræður umstökk og fjöldi tilrauna sem ekki sést alltaf í textanum)
        place: e.kind === 'hlaup' || e.kind === 'bod' ? null : r.place,
      });
    }
  }
  return { events, athletes, entries };
}
