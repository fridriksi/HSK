// Skráning árangurs í einni grein. Sama form er notað í vefumsjón og af greinastjórum með tímabundinn tengil,
// og það er hannað fyrir síma: ein lína eða eitt spjald á keppanda, stórir reitir og vistun neðst.
import type { FC } from 'hono/jsx';
import {
  type Attempt, type HeatInfo, type MeetAthlete, type MeetEvent, type Ranked, STATUS_LABEL, attemptSeries, athleteLabel, eventBars,
  eventTitleIs, formatMark, formatWind, groupLabelIs, heightStats, parseJson, parseMark, rankEvent,
} from '../meet';
import type { DbEntry } from '../mot-data';
import { EVENT_STATUS } from '../mot-data';
import { run } from '../lib';

const barKey = (b: string) => b.replace('.', '_');

export const EntryForm: FC<{
  ev: MeetEvent; entries: DbEntry[]; athletes: Map<number, MeetAthlete>; clubs: Map<number, string>; action: string; outdoor: boolean;
  addable?: MeetAthlete[]; back?: string;
}> = ({ ev, entries, athletes, clubs, action, outdoor, addable, back }) => {
  const ranked = rankEvent(ev, entries);
  const byId = new Map(ranked.map((r) => [r.id, r]));
  const team = (e: DbEntry) => {
    const a = e.athlete_id != null ? athletes.get(e.athlete_id) : undefined;
    if (!a) return e.relay_club_id != null ? clubs.get(e.relay_club_id) ?? '' : '';
    return a.team || (a.club_id != null ? clubs.get(a.club_id) ?? '' : a.club_name ? `${a.club_name} (gestur)` : 'Gestur');
  };
  const who = (e: DbEntry) => {
    const a = e.athlete_id != null ? athletes.get(e.athlete_id) : undefined;
    return a ? athleteLabel(a) : e.relay_name || 'Sveit';
  };
  const statusSel = (e: DbEntry) => (
    <select name={`s_${e.id}`} aria-label={`Staða: ${who(e)}`} class="mot-status">
      <option value="">Keppir</option>
      {(Object.keys(STATUS_LABEL) as (keyof typeof STATUS_LABEL)[]).map((k) => <option value={k} selected={e.status === k}>{STATUS_LABEL[k]}</option>)}
    </select>
  );
  const flagSel = (e: DbEntry) => (
    <select name={`f_${e.id}`} aria-label={`Merking: ${who(e)}`} class="mot-flag">
      <option value="">Engin</option>
      <option value="PB" selected={e.flag === 'PB'}>PB</option>
      <option value="SB" selected={e.flag === 'SB'}>SB</option>
    </select>
  );
  const place = (e: DbEntry) => { const r = byId.get(e.id); return r?.place ?? ''; };
  const heats = [...new Set(entries.map((e) => e.heat || 1))].sort((a, b) => a - b);
  const heatOf = heats.length;
  const info = parseJson<HeatInfo>(ev.heat_info, {});
  const bars = ev.kind === 'har' ? eventBars(ev, entries) : [];
  const windOn = !!ev.wind && outdoor;

  return (
    <form method="post" action={action} class="mot-entry" data-mot-form data-no-save-status>
      <div class="mot-entry-head">
        <h1>{eventTitleIs(ev)}</h1>
        <p class="muted">{ev.code && <><strong>{ev.code}</strong> · </>}{ev.day && <>{ev.day.split('-').reverse().join('.')} </>}{ev.time && <>kl. {ev.time} · </>}{entries.length} keppendur</p>
        <label class="mot-evstatus">Staða greinar{' '}
          <select name="ev_status">{Object.entries(EVENT_STATUS).map(([k, v]) => <option value={k} selected={ev.status === k}>{v}</option>)}</select>
        </label>
      </div>
      <p class="mot-offline" data-mot-offline hidden></p>
      {/* Útgáfa hverrar línu þegar síðan var opnuð: vistun hafnar línu sem annar hefur breytt síðan */}
      {entries.map((e) => <input type="hidden" name={`v_${e.id}`} value={e.updated_at ?? ''} />)}

      {(ev.kind === 'hlaup' || ev.kind === 'bod') && heats.map((h) => (
        <section class="panel mot-heat">
          <div class="mot-heat-head">
            <h2>{heatOf > 1 ? groupLabelIs(h, heatOf) : 'Úrslit'}</h2>
            {windOn && <label class="mot-wind">Vindur <input name={`hw_${h}`} value={info[String(h)]?.wind ?? ''} inputmode="decimal" placeholder="+0.0" size={5} autocomplete="off" /></label>}
          </div>
          <div class="table-wrap"><table class="tbl mot-tbl">
            <thead><tr><th class="num">Sæti</th><th class="num">Braut</th><th>Keppandi</th><th>Tími</th><th>Staða</th><th>Merking</th><th class="num">Riðill</th></tr></thead>
            <tbody>{entries.filter((e) => (e.heat || 1) === h).sort((a, b) => (a.lane ?? 99) - (b.lane ?? 99) || a.ord - b.ord).map((e) => (
              <tr>
                <td class="num">{byId.get(e.id)?.heatPlace ?? ''}</td>
                <td class="num"><input name={`l_${e.id}`} value={e.lane ?? ''} inputmode="numeric" size={2} class="mot-num" aria-label="Braut" /></td>
                <td><strong>{who(e)}</strong><br /><span class="muted small">{team(e)}</span></td>
                <td><input name={`r_${e.id}`} value={e.result} inputmode="decimal" placeholder="0.00" size={7} class="mot-res" autocomplete="off" aria-label={`Tími: ${who(e)}`} /></td>
                <td>{statusSel(e)}</td>
                <td>{flagSel(e)}</td>
                <td class="num"><input name={`h_${e.id}`} value={e.heat || 1} inputmode="numeric" size={2} class="mot-num" aria-label="Riðill" /></td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
      ))}

      {(ev.kind === 'stokk' || ev.kind === 'kast') && (
        <section class="mot-cards">
          {[...entries].sort((a, b) => a.ord - b.ord || a.id - b.id).map((e) => {
            const att = parseJson<Attempt[]>(e.attempts, []);
            const best = attemptSeries(e)[0];
            return (
              <div class="panel mot-card">
                <div class="mot-card-head">
                  <span class="mot-place">{place(e) || '–'}</span>
                  <div><strong>{who(e)}</strong><br /><span class="muted small">{team(e)}</span></div>
                  <span class="mot-best">{best != null ? formatMark('kast', best) : e.status || ''}</span>
                </div>
                <div class={'mot-attempts' + (windOn ? ' has-wind' : '')} style={`--n:${ev.attempts}`}>
                  {Array.from({ length: ev.attempts }, (_, i) => (
                    <label class="mot-att">
                      <span>{i + 1}.</span>
                      <input name={`a_${e.id}_${i + 1}`} value={att[i]?.r ?? ''} inputmode="decimal" placeholder="x / –" size={5} autocomplete="off" aria-label={`${who(e)}, tilraun ${i + 1}`} />
                      {windOn && <input name={`aw_${e.id}_${i + 1}`} value={att[i]?.w ?? ''} inputmode="decimal" placeholder="vindur" size={4} class="mot-aw" autocomplete="off" aria-label={`Vindur í tilraun ${i + 1}`} />}
                    </label>
                  ))}
                </div>
                <div class="mot-card-foot">{statusSel(e)}{flagSel(e)}
                  <label class="small">Sæti handvirkt <input name={`po_${e.id}`} value={e.place_override ?? ''} inputmode="numeric" size={2} class="mot-num" /></label>
                </div>
              </div>
            );
          })}
          <p class="help">Skráðu árangur í metrum (t.d. 6.64 eða 6,64), <strong>x</strong> fyrir ógilda tilraun og <strong>–</strong> fyrir sleppta. Besta tilraun og sæti reiknast við vistun; jafntefli ráðast af næstbestu tilraun.</p>
        </section>
      )}

      {ev.kind === 'har' && (
        <section class="panel">
          <label class="mot-bars">Hæðir (í röð, aðskildar með kommu eða bili)
            <input name="bars" value={bars.join(' ')} placeholder="1.20 1.25 1.30 1.35" autocomplete="off" />
          </label>
          <div class="table-wrap"><table class="tbl mot-tbl mot-height">
            <thead><tr><th class="num">Sæti</th><th>Keppandi</th>{bars.map((b) => <th class="num">{b}</th>)}<th>Staða</th><th>Merking</th></tr></thead>
            <tbody>{[...entries].sort((a, b) => a.ord - b.ord || a.id - b.id).map((e) => {
              const h = parseJson<Record<string, string>>(e.heights, {});
              const s = heightStats(bars, e);
              return (
                <tr>
                  <td class="num">{place(e)}</td>
                  <td><strong>{who(e)}</strong><br /><span class="muted small">{team(e)}{s.best != null ? ` · ${s.best.toFixed(2)}` : ''}</span></td>
                  {bars.map((b) => <td><input name={`ht_${e.id}_${barKey(b)}`} value={h[b] ?? ''} size={3} class="mot-h" pattern="[xXoO\-–]{0,3}" autocomplete="off" aria-label={`${who(e)} á ${b}`} /></td>)}
                  <td>{statusSel(e)}</td>
                  <td>{flagSel(e)}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
          <p class="help">Skráðu <strong>o</strong> (fór yfir), <strong>xo</strong>, <strong>xxo</strong>, <strong>xxx</strong> eða <strong>–</strong> (sleppti). Sæti ráðast af hæsta stökki, svo fæstum felldum á þeirri hæð og loks fæstum felldum alls.</p>
        </section>
      )}

      <div class="form-actions mot-save">
        <button class="btn">Vista árangur</button>
        {back && <a class="btn ghost" href={back}>Hætta við</a>}
        <span class="muted small" data-mot-saved></span>
      </div>
      {addable && addable.length > 0 && (
        <details class="panel mot-add">
          <summary>Bæta keppanda í greinina</summary>
          <select name="add_athlete" aria-label="Keppandi"><option value="">Veldu keppanda …</option>{addable.map((a) => <option value={a.id}>{athleteLabel(a)}</option>)}</select>
          <button class="btn ghost" name="do" value="add">Bæta við</button>
        </details>
      )}
    </form>
  );
};

/** Les form greinar og vistar breytingar. Skilar fjölda lína sem breyttust. */
/** Vistar skráningarform greinar. Aðeins reitir sem eru sendir breytast. Ef útgáfa línu (v_<id>) er send og línan hefur
 * breyst síðan (annar starfsmaður, eða eldri færsla úr síma sem sendist eftir netrof) er henni sleppt og hún talin í `conflicts`. */
export async function saveEventForm(db: D1Database, ev: MeetEvent, entries: DbEntry[], f: FormData, who: string, conflicts: string[] = [], invalid: string[] = []): Promise<number> {
  const get = (k: string) => { const v = f.get(k); return v == null ? null : String(v).trim(); };
  // Reitir greinarinnar (staða, vindur, hæðir) eru sendir með upphaflegu gildi (o_<reitur>). Ef gildið í grunninum er
  // annað en það sem síðan var opnuð með hefur annar breytt því: breytingunni er sleppt og hún talin í conflicts.
  const stale = (name: string, current: string) => {
    const o = get('o_' + name);
    if (o == null || o === current) return false;
    conflicts.push(name);
    return true;
  };
  const stmts: D1PreparedStatement[] = [];
  // Hæðir í hástökki og stöng
  let bars = ev.kind === 'har' ? eventBars(ev, entries) : [];
  const barsIn = get('bars');
  if (ev.kind === 'har' && barsIn != null && !stale('bars', bars.join(' '))) {
    const list = barsIn.replace(/,(?=\d{2}\b)/g, '.').split(/[\s;,]+/).map((x) => Number(x.replace(',', '.'))).filter((x) => x > 0 && x < 10).map((x) => x.toFixed(2));
    bars = [...new Set(list)].sort((a, b) => Number(a) - Number(b));
    stmts.push(db.prepare('UPDATE meet_events SET heights = ?, updated_at = datetime(\'now\') WHERE id = ?').bind(JSON.stringify(bars), ev.id));
  }
  // Vindur í riðlum
  const info = parseJson<HeatInfo>(ev.heat_info, {});
  let infoChanged = false;
  for (const [k, v] of f.entries()) {
    const m = k.match(/^hw_(\d+)$/);
    if (m) {
      const w = formatWind(String(v));
      if ((info[m[1]]?.wind ?? '') !== w && !stale(k, info[m[1]]?.wind ?? '')) { info[m[1]] = { ...info[m[1]], wind: w }; infoChanged = true; }
    }
  }
  if (infoChanged) stmts.push(db.prepare('UPDATE meet_events SET heat_info = ? WHERE id = ?').bind(JSON.stringify(info), ev.id));
  const evStatus = get('ev_status');
  if (evStatus && evStatus !== ev.status && !stale('ev_status', ev.status)) stmts.push(db.prepare('UPDATE meet_events SET status = ? WHERE id = ?').bind(evStatus, ev.id));
  // Raunhæft hámark í metrum: hærra gildi er nær örugglega innsláttarvilla (t.d. „645“ fyrir 6,45)
  const maxMark = ev.kind === 'stokk' ? 25 : 120;

  let changed = 0;
  for (const e of entries) {
    const next = { ...e };
    const status = get(`s_${e.id}`);
    if (status != null) next.status = (['DNS', 'DNF', 'NM', 'DQ'].includes(status) ? status : '') as DbEntry['status'];
    const flag = get(`f_${e.id}`);
    if (flag != null) next.flag = flag === 'PB' || flag === 'SB' ? flag : '';
    const lane = get(`l_${e.id}`);
    if (lane != null) next.lane = lane === '' ? null : Number(lane) || null;
    const heat = get(`h_${e.id}`);
    if (heat != null) next.heat = Math.max(1, Number(heat) || 1);
    const po = get(`po_${e.id}`);
    if (po != null) next.place_override = po === '' ? null : Number(po) || null;
    if (ev.kind === 'hlaup' || ev.kind === 'bod') {
      const r = get(`r_${e.id}`);
      if (r != null) { const m = parseMark(ev.kind, r); next.result = m != null ? formatMark(ev.kind, m) : r.slice(0, 20); }
    } else if (ev.kind === 'stokk' || ev.kind === 'kast') {
      const att: Attempt[] = [];
      let any = false, bad = false;
      for (let n = 1; n <= Math.max(ev.attempts, 1); n++) {
        const raw = get(`a_${e.id}_${n}`);
        if (raw == null) continue;
        any = true;
        // „6,45m“ og „6,45 m“ ganga; ólæsilegt eða óraunhæft gildi er ekki vistað tómt heldur er línunni sleppt og sagt frá því
        let r = raw.replace(/[–—]/g, '-').toLowerCase().replace(/\s*m$/, '');
        if (r && r !== 'x' && r !== '-') {
          const m = parseMark('kast', r);
          if (m == null || m > maxMark) { bad = true; break; }
          r = formatMark('kast', m);
        }
        const w = get(`aw_${e.id}_${n}`);
        att.push(w ? { r, w: formatWind(w) } : { r });
      }
      if (bad) { invalid.push(String(e.id)); continue; }
      if (any) {
        while (att.length && !att[att.length - 1].r) att.pop();
        next.attempts = JSON.stringify(att);
        const best = attemptSeries(next)[0];
        next.result = best != null ? formatMark('kast', best) : '';
        // Vindur í bestu tilraun fylgir árangrinum
        const bi = att.findIndex((a) => parseMark('kast', a.r) === best);
        next.wind = bi >= 0 ? att[bi].w ?? '' : '';
      }
    } else if (ev.kind === 'har') {
      const h: Record<string, string> = {};
      let any = false;
      for (const b of bars) {
        const raw = get(`ht_${e.id}_${barKey(b)}`);
        if (raw == null) continue;
        any = true;
        const v = raw.toLowerCase().replace(/[–—]/g, '-').replace(/[^xo-]/g, '').slice(0, 3);
        if (v) h[b] = v;
      }
      if (any) {
        next.heights = JSON.stringify(h);
        const s = heightStats(bars, next);
        next.result = s.best != null ? s.best.toFixed(2) : '';
      }
    }
    const keys: (keyof DbEntry)[] = ['status', 'flag', 'lane', 'heat', 'place_override', 'result', 'attempts', 'heights', 'wind'];
    if (keys.some((k) => (next[k] ?? null) !== (e[k] ?? null))) {
      const v = get(`v_${e.id}`);
      if (v != null && v !== (e.updated_at ?? '')) { conflicts.push(String(e.id)); continue; }
      changed++;
      stmts.push(db.prepare(`UPDATE meet_entries SET status = ?, flag = ?, lane = ?, heat = ?, place_override = ?, result = ?, attempts = ?, heights = ?, wind = ?, updated_at = datetime('now'), updated_by = ? WHERE id = ? AND updated_at IS ?`)
        .bind(next.status, next.flag, next.lane, next.heat, next.place_override ?? null, next.result, next.attempts, next.heights, next.wind, who, e.id, e.updated_at ?? null));
    }
  }
  if (stmts.length) await db.batch(stmts);
  return changed;
}

/** Bætir keppanda við grein (ef hann er ekki þegar skráður) */
export async function addToEvent(db: D1Database, eventId: number, athleteId: number) {
  await run(db, `INSERT INTO meet_entries (event_id, athlete_id, ord) SELECT ?, ?, coalesce(max(ord), 0) + 1 FROM meet_entries WHERE event_id = ?
    AND NOT EXISTS (SELECT 1 FROM meet_entries WHERE event_id = ? AND athlete_id = ?)`, eventId, athleteId, eventId, eventId, athleteId);
}

export type { Ranked };
