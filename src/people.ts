// Einstaklingaskrá sem tengiliðaskrá: fólk í stjórn HSK, nefndum og ráðum og í stjórnum aðildarfélaga.
// syncPeople() les stjórnir og nefndir (og eldri nefndaskipan úr Excel-skjölum héraðsþinga), finnur eða stofnar
// einstakling fyrir hvern, uppfærir netfang, síma og heimilisfang, skráir hlutverkin og tengiliði í Samskiptum.
// Keyrt þegar nefnd eða félag er vistað og úr Einstaklingaskrá. Allar skriftir fara í fáar lotur (D1 batch).
import { all } from './lib';
import { parseBoard } from './content-types';

type P = { id: number; name: string; email: string; phone: string; address: string; club_id: number | null; contact_manual: number; created?: boolean };
type Club = { id: number; name: string };
type Entry = {
  name: string; email: string; phone: string; address: string; clubText: string; clubId: number | null;
  role: string; org: string; committeeId: number | null; orgClubId: number | null; year: number | null; current: boolean; source: 'nefnd' | 'felag' | 'skjal';
};

const low = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const digits = (s: string) => s.replace(/\D/g, '');
const firstEmail = (s: string) => (s.split(/[\s,;/]+/).find((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) ?? '').toLowerCase();

/** „Jón Jónsson, Umf. Selfoss“ → nafn og félag. Annað á eftir kommu (t.d. „formaður HSK“) er ekki félag. */
export function splitNameClub(raw: string): { name: string; clubText: string } {
  const i = raw.indexOf(',');
  if (i < 0) return { name: raw.trim(), clubText: '' };
  return { name: raw.slice(0, i).trim(), clubText: raw.slice(i + 1).trim() };
}

// Skammstafanir í nefndaskipan: „Umf. Selfoss“, „Íþr.f. Hamri“, „Golfkl. Hverag.“, „Hestam.f. Geysi“ …
const CLUB_TYPES: [RegExp, RegExp][] = [
  [/^(umf\.?|ungmennaf\S*)\s*/i, /^ungmennafélag/i],
  [/^(íþr\.?\s*f\.?|íþróttaf\S*|íþr\.?|[ií]f)\s*/i, /^íþróttafélag/i],
  [/^(golfkl\S*|golkfl\S*)\s*/i, /^golfklúbb/i],
  [/^(hestam\S*)\s*/i, /^hestamannafélag/i],
  [/^(knattsp\S*)\s*/i, /^knattspyrnufélag/i],
];
const ALIASES: Record<string, string> = { ghg: 'Golfklúbbur Hveragerðis' };

/** Finnur félag út frá skammstöfun í nefndaskipan (beygingarmyndir: „Hamri“ = Hamar, „Garpi“ = Garpur) */
export function matchClub(text: string, clubs: Club[]): number | null {
  const t = text.trim();
  if (!t) return null;
  const alias = ALIASES[t.toLowerCase()];
  if (alias) return clubs.find((c) => c.name === alias)?.id ?? null;
  const exact = clubs.find((c) => low(c.name) === low(t));
  if (exact) return exact.id;
  let pool = clubs;
  let core = t;
  for (const [abbr, full] of CLUB_TYPES) {
    if (abbr.test(t)) { core = t.replace(abbr, ''); pool = clubs.filter((c) => full.test(c.name)); break; }
  }
  core = low(core.replace(/\.$/, ''));
  if (core.length < 3) return null;
  const coreOf = (c: Club) => low(c.name.split(/\s+/).slice(pool === clubs ? 0 : 1).join(' '));
  const hits = pool.filter((c) => coreOf(c).startsWith(core.slice(0, 3)));
  if (hits.length === 1) return hits[0].id;
  // Fleiri en eitt (t.d. Þór og Þórsmörk): það sem passar best
  const best = hits.find((c) => coreOf(c) === core) ?? hits.find((c) => coreOf(c).startsWith(core.replace(/\.$/, '')));
  return best?.id ?? null;
}

/** Les allar stjórnir og nefndir og samstillir einstaklingaskrá, hlutverk og tengiliði */
export async function syncPeople(db: D1Database, who: string): Promise<{ people: number; created: number; roles: number; contacts: number; started: number; ended: number }> {
  const [committees, clubs, history, persons, contacts] = await Promise.all([
    all<{ id: number; name: string; board: string; board_date: string | null }>(db, 'SELECT id, name, board, board_date FROM committees ORDER BY sort, name'),
    all<{ id: number; name: string; email: string; phone: string; board: string; board_date: string | null }>(db, 'SELECT id, name, email, phone, board, board_date FROM clubs ORDER BY name'),
    all<{ year: number; org: string; role: string; name: string; club: string; address: string; phone: string; email: string }>(db,
      'SELECT year, org, role, name, club, address, phone, email FROM board_history ORDER BY year DESC, id'),
    all<P>(db, 'SELECT id, name, email, phone, address, club_id, contact_manual FROM persons'),
    all<{ id: number; email: string; club_id: number | null; source: string }>(db, 'SELECT id, email, club_id, source FROM contacts'),
  ]);
  const oldRoles = await all<{ id: number; person_id: number; committee_id: number | null; club_id: number | null; org: string; role: string; current: number; source: string; started_at: string | null; changed_at: string | null }>(db,
    "SELECT id, person_id, committee_id, club_id, org, role, current, source, started_at, changed_at FROM person_roles WHERE source <> 'skjal'");
  const aliases = await all<{ name: string; person_id: number }>(db, 'SELECT name, person_id FROM person_aliases');
  // Gildistími stjórnar: dagsetning aðalfundar gildir sem upphafs- og lokadagur hlutverka ef hún er nýleg
  // (í mesta lagi 180 dagar aftur í tímann og ekki í framtíðinni). Annars gildir dagurinn sem stjórnin er vistuð.
  const now = new Date();
  const recent = (d: string | null) => {
    if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
    const age = (now.getTime() - Date.parse(d + 'T12:00:00Z')) / 86400000;
    return age >= -1 && age <= 180 ? d : null;
  };
  const meetingDate = new Map<string, string | null>([
    ...committees.map((c) => [`c${c.id}`, recent(c.board_date)] as const), ...clubs.map((c) => [`f${c.id}`, recent(c.board_date)] as const)]);
  const orgDate = (committeeId: number | null, clubId: number | null) => meetingDate.get(committeeId ? `c${committeeId}` : `f${clubId}`) ?? null;
  const clubList: Club[] = clubs.map((c) => ({ id: c.id, name: c.name }));

  // Núverandi hlutverk fyrst (nýjustu upplýsingar), svo eldri nefndaskipan, nýjast fyrst
  const entries: Entry[] = [];
  for (const cm of committees) {
    for (const m of parseBoard(cm.board)) {
      const { name, clubText } = splitNameClub(m.name);
      entries.push({ name, email: firstEmail(m.email ?? ''), phone: (m.phone ?? '').trim(), address: (m.address ?? '').trim(), clubText, clubId: matchClub(clubText, clubList),
        role: m.role, org: cm.name, committeeId: cm.id, orgClubId: null, year: null, current: true, source: 'nefnd' });
    }
  }
  for (const cl of clubs) {
    for (const m of parseBoard(cl.board)) {
      entries.push({ name: splitNameClub(m.name).name, email: firstEmail(m.email ?? ''), phone: (m.phone ?? '').trim(), address: (m.address ?? '').trim(), clubText: cl.name, clubId: cl.id,
        role: m.role, org: cl.name, committeeId: null, orgClubId: cl.id, year: null, current: true, source: 'felag' });
    }
  }
  for (const h of history) {
    // Nefnd með sama heiti í dag (t.d. „Stjórn HSK“ ↔ „Stjórn HSK 2026“) tengist henni
    const base = low(h.org).replace(/\s+\d{4}$/, '');
    const cm = committees.find((c) => low(c.name).replace(/\s+\d{4}$/, '') === base) ?? committees.find((c) => low(c.name).replace(/t{2,}/g, 't') === base.replace(/t{2,}/g, 't'));
    entries.push({ name: h.name.trim(), email: firstEmail(h.email), phone: h.phone.trim(), address: h.address.trim(), clubText: h.club, clubId: matchClub(h.club, clubList),
      role: h.role, org: h.org, committeeId: cm?.id ?? null, orgClubId: null, year: h.year, current: false, source: 'skjal' });
  }

  // Sami einstaklingur: sama nafn (og netfang/sími ef fleiri bera nafnið), eða sama netfang og sama fornafn
  const byName = new Map<string, P[]>();
  const byEmail = new Map<string, P[]>();
  const index = (p: P) => {
    byName.set(low(p.name), [...(byName.get(low(p.name)) ?? []), p]);
    if (p.email) byEmail.set(p.email.toLowerCase(), [...(byEmail.get(p.email.toLowerCase()) ?? []), p]);
  };
  persons.forEach(index);
  // Annar ritháttur nafns sem hefur verið sameinaður einstaklingi (Einstaklingaskrá › Tvítekningar)
  const byId = new Map(persons.map((p) => [p.id, p]));
  for (const a of aliases) { const p = byId.get(a.person_id); if (p && !(byName.get(a.name) ?? []).includes(p)) byName.set(a.name, [...(byName.get(a.name) ?? []), p]); }
  let tmp = -1;
  const created: P[] = [];
  const touched = new Map<number, P>();
  const resolved: [Entry, P][] = [];
  for (const e of entries) {
    if (!e.name) continue;
    const same = byName.get(low(e.name)) ?? [];
    let p: P | undefined = same.length === 1 ? same[0]
      : same.find((x) => e.email && x.email.toLowerCase() === e.email) ?? same.find((x) => digits(e.phone) && digits(x.phone) && digits(x.phone).includes(digits(e.phone).slice(-7))) ?? same[0];
    if (!p && e.email) p = (byEmail.get(e.email) ?? []).find((x) => low(x.name).split(' ')[0] === low(e.name).split(' ')[0]);
    if (!p) {
      p = { id: tmp--, name: e.name, email: '', phone: '', address: '', club_id: null, contact_manual: 0, created: true };
      created.push(p);
      index(p);
    }
    // Netfang, sími og heimilisfang: nýjustu upplýsingar úr stjórn eða nefnd gilda, nema þeim hafi verið breytt handvirkt.
    // Eldri nefndaskipan fyllir aðeins í það sem vantar.
    const overwrite = e.current && !p.contact_manual && !touched.has(p.id);
    const before = `${p.email}|${p.phone}|${p.address}|${p.club_id}`;
    if (e.email && (overwrite || !p.email)) { p.email = e.email; byEmail.set(e.email, [...(byEmail.get(e.email) ?? []), p]); }
    if (e.phone && (overwrite || !p.phone)) p.phone = e.phone;
    if (e.address && (overwrite || !p.address)) p.address = e.address;
    if (!p.club_id && e.clubId) p.club_id = e.clubId;
    if (e.current) touched.set(p.id, p);
    else if (`${p.email}|${p.phone}|${p.address}|${p.club_id}` !== before && !touched.has(p.id)) touched.set(p.id, p);
    resolved.push([e, p]);
  }

  // 1) Nýir einstaklingar
  const ids = new Map<number, number>();
  if (created.length) {
    const res = await db.batch(created.map((p) =>
      db.prepare('INSERT INTO persons (name, email, phone, address, club_id, created_by) VALUES (?, ?, ?, ?, ?, ?) RETURNING id').bind(p.name, p.email, p.phone, p.address, p.club_id, who)));
    created.forEach((p, i) => ids.set(p.id, Number((res[i].results[0] as { id: number }).id)));
  }
  const realId = (p: P) => (p.id < 0 ? ids.get(p.id)! : p.id);

  // 2) Upplýsingar, hlutverk og tengiliðir
  const stmts: D1PreparedStatement[] = [];
  for (const p of touched.values()) {
    if (p.id < 0) continue;
    stmts.push(db.prepare("UPDATE persons SET email = ?, phone = ?, address = ?, club_id = ?, updated_at = datetime('now') WHERE id = ?").bind(p.email, p.phone, p.address, p.club_id, p.id));
  }
  // Hlutverk: eldri nefndaskipan úr skjölum er skráð upp á nýtt. Núverandi hlutverk halda sögu sinni:
  // hlutverk sem er ekki lengur í stjórn eða nefnd verður óvirkt (ended_at) og nýtt hlutverk fær upphafsdag.
  stmts.push(db.prepare("DELETE FROM person_roles WHERE source = 'skjal'"));
  const liveKey = (personId: number, source: string, committeeId: number | null, clubId: number | null, role: string) =>
    `${personId}|${source}|${committeeId ?? ''}|${clubId ?? ''}|${low(role)}`;
  const active = new Map(oldRoles.filter((r) => r.current).map((r) => [liveKey(r.person_id, r.source, r.committee_id, r.club_id, r.role), r]));
  // Hlutverk sem varð óvirkt í dag og kemur aftur (t.d. vistað fyrir mistök) er gert virkt á ný
  const today = new Date().toISOString().slice(0, 10);
  const endedToday = new Map(oldRoles.filter((r) => !r.current && r.changed_at?.startsWith(today)).map((r) => [liveKey(r.person_id, r.source, r.committee_id, r.club_id, r.role), r]));
  const seenRole = new Set<string>();
  let started = 0;
  for (const [e, p] of resolved) {
    const pid = realId(p);
    if (!e.current) {
      const key = `${pid}|${e.org}|${e.role}|${e.year}`;
      if (seenRole.has(key)) continue;
      seenRole.add(key);
      stmts.push(db.prepare("INSERT INTO person_roles (person_id, committee_id, club_id, org, role, year, current, source) VALUES (?, ?, ?, ?, ?, ?, 0, 'skjal')")
        .bind(pid, e.committeeId, e.orgClubId, e.org, e.role, e.year));
      continue;
    }
    const key = liveKey(pid, e.source, e.committeeId, e.orgClubId, e.role);
    if (seenRole.has(key)) continue;
    seenRole.add(key);
    const had = active.get(key);
    if (had) {
      active.delete(key);
      if (had.org !== e.org || had.role !== e.role) stmts.push(db.prepare('UPDATE person_roles SET org = ?, role = ? WHERE id = ?').bind(e.org, e.role, had.id));
      continue;
    }
    const back = endedToday.get(key);
    if (back) {
      stmts.push(db.prepare("UPDATE person_roles SET current = 1, ended_at = NULL, ended_by = '', changed_at = datetime('now'), org = ?, role = ? WHERE id = ?").bind(e.org, e.role, back.id));
      continue;
    }
    started++;
    stmts.push(db.prepare("INSERT INTO person_roles (person_id, committee_id, club_id, org, role, year, current, source, started_at, changed_at) VALUES (?, ?, ?, ?, ?, NULL, 1, ?, coalesce(?, datetime('now')), datetime('now'))")
      .bind(pid, e.committeeId, e.orgClubId, e.org, e.role, e.source, orgDate(e.committeeId, e.orgClubId)));
  }
  const ended = [...active.values()];
  for (const r of ended) {
    // Lokadagur: aðalfundurinn, nema hann sé fyrir upphaf hlutverksins (þá dagurinn í dag)
    const d = orgDate(r.committee_id, r.club_id);
    const end = d && (!r.started_at || d >= r.started_at.slice(0, 10)) ? d : null;
    stmts.push(db.prepare("UPDATE person_roles SET current = 0, ended_at = coalesce(?, datetime('now')), ended_by = ?, changed_at = datetime('now') WHERE id = ?").bind(end, who, r.id));
  }

  // Tengiliðir í Samskiptum: einn á hvert netfang í hverju félagi (stjórn félags) og einn hjá HSK (stjórn, nefndir og ráð)
  const want = new Map<string, { name: string; email: string; phone: string; club_id: number | null; kind: string; person_id: number | null }>();
  const rank: Record<string, number> = { formadur: 3, stjorn: 2, nefnd: 1, netfang_felags: 0 };
  const put = (x: { name: string; email: string; phone: string; club_id: number | null; kind: string; person_id: number | null }) => {
    if (!x.email) return;
    const k = `${x.email}|${x.club_id ?? 0}`;
    const old = want.get(k);
    if (!old || rank[x.kind] > rank[old.kind]) want.set(k, x);
  };
  for (const [e, p] of resolved) {
    if (!e.current) continue;
    const email = p.email;
    if (e.source === 'felag') put({ name: p.name, email, phone: p.phone, club_id: e.orgClubId, kind: /^formaður$/i.test(e.role) ? 'formadur' : 'stjorn', person_id: realId(p) });
    else put({ name: p.name, email, phone: p.phone, club_id: null, kind: 'nefnd', person_id: realId(p) });
  }
  for (const cl of clubs) {
    const email = firstEmail(cl.email);
    if (email && !want.has(`${email}|${cl.id}`)) put({ name: cl.name, email, phone: cl.phone, club_id: cl.id, kind: 'netfang_felags', person_id: null });
  }
  const existing = new Map(contacts.map((c) => [`${c.email.toLowerCase()}|${c.club_id ?? 0}`, c]));
  for (const [k, x] of want) {
    const ex = existing.get(k);
    if (ex) {
      stmts.push(db.prepare("UPDATE contacts SET name = ?, phone = CASE WHEN ? <> '' THEN ? ELSE phone END, kind = ?, person_id = coalesce(?, person_id), updated_at = datetime('now') WHERE id = ?")
        .bind(x.name, x.phone, x.phone, x.kind, x.person_id, ex.id));
    } else {
      stmts.push(db.prepare("INSERT INTO contacts (name, email, phone, club_id, kind, source, person_id) VALUES (?, ?, ?, ?, ?, 'stjorn', ?)")
        .bind(x.name, x.email, x.phone, x.club_id, x.kind, x.person_id));
    }
  }
  // Tengiliðir úr stjórnum sem eru ekki lengur í neinni stjórn eða nefnd. Handskráðir tengiliðir haldast.
  for (const c of contacts) {
    if (['stjorn', 'felag'].includes(c.source) && !want.has(`${c.email.toLowerCase()}|${c.club_id ?? 0}`)) stmts.push(db.prepare('DELETE FROM contacts WHERE id = ?').bind(c.id));
  }
  for (let i = 0; i < stmts.length; i += 200) await db.batch(stmts.slice(i, i + 200));
  return { people: new Set(resolved.map(([, p]) => realId(p))).size, created: created.length, roles: seenRole.size, contacts: want.size, started, ended: ended.length };
}
