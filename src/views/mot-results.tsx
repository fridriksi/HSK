// Úrslit greinar og stigatafla, sett upp eins og í Roster-skjölunum sem HSK hefur notað
import type { FC } from 'hono/jsx';
import {
  type Attempt, type HeatInfo, type MeetAthlete, type MeetEvent, type TeamTable, athleteLabel, eventBars, eventTitleIs, fmtPoints,
  formatMark, groupLabelIs, parseJson, rankEvent, shortClub, STATUS_LABEL,
} from '../meet';
import type { DbEntry } from '../mot-data';
import { EVENT_STATUS } from '../mot-data';

const dmy = (d: string) => d ? d.split('-').reverse().join('.') : '';

export const EventResults: FC<{ ev: MeetEvent; entries: DbEntry[]; athletes: Map<number, MeetAthlete>; clubs: Map<number, string>; outdoor: boolean; link?: (name: string) => string | null }> = ({ ev, entries, athletes, clubs, outdoor, link }) => {
  const ranked = rankEvent(ev, entries);
  const heats = Math.max(1, ...entries.map((e) => e.heat || 1));
  const info = parseJson<HeatInfo>(ev.heat_info, {});
  const team = (e: DbEntry) => {
    const a = e.athlete_id != null ? athletes.get(e.athlete_id) : undefined;
    if (!a) return e.relay_club_id != null ? clubs.get(e.relay_club_id) ?? '' : '';
    return a.team || (a.club_id != null ? clubs.get(a.club_id) ?? '' : a.club_name);
  };
  const name = (e: DbEntry) => {
    const a = e.athlete_id != null ? athletes.get(e.athlete_id) : undefined;
    if (!a) return <>{e.relay_name}</>;
    const href = link?.(a.name);
    return href ? <><a href={href}>{a.name}</a>{a.birth_year ? ` (${a.birth_year})` : ''}</> : <>{athleteLabel(a)}</>;
  };
  const res = (e: (typeof ranked)[number]) => e.status ? <abbr title={STATUS_LABEL[e.status as keyof typeof STATUS_LABEL]}>{e.status}</abbr> : <>{e.mark != null ? formatMark(ev.kind, e.mark) : e.result}{e.flag ? <span class="mot-pb"> {e.flag}</span> : null}</>;
  const head = (
    <div class="mot-ev-head">
      <h3>{eventTitleIs(ev)}</h3>
      <span class="muted small">{dmy(ev.day)}{ev.time ? ` kl. ${ev.time}` : ''}{ev.status !== 'opin' ? <span class={'mot-st mot-st-' + ev.status}> · {EVENT_STATUS[ev.status]}</span> : null}</span>
    </div>
  );
  if (!entries.length) return <section class="mot-ev">{head}<p class="muted small">Engir keppendur skráðir.</p></section>;
  if (ev.kind === 'hlaup' || ev.kind === 'bod') {
    return (
      <section class="mot-ev">{head}
        {Array.from({ length: heats }, (_, i) => i + 1).map((h) => {
          const rows = ranked.filter((r) => (r.heat || 1) === h).sort((a, b) => (a.heatPlace ?? 999) - (b.heatPlace ?? 999) || (a.lane ?? 99) - (b.lane ?? 99));
          if (!rows.length) return null;
          const w = info[String(h)]?.wind;
          return (
            <div class="table-wrap">
              {(heats > 1 || (outdoor && w)) && <p class="mot-heat-label">{groupLabelIs(h, heats)}{outdoor && w ? <span class="muted"> · Vindur: {w}</span> : null}</p>}
              <table class="tbl mot-res-tbl" data-no-cards data-no-sort>
                <thead><tr><th class="num">Sæti</th><th class="num">Braut</th><th>Keppandi</th><th>Félag</th><th class="num">Árangur</th>{heats > 1 && <th class="num">Heild</th>}</tr></thead>
                <tbody>{rows.map((r) => <tr><td class="num">{r.heatPlace ?? ''}</td><td class="num">{r.lane ?? ''}</td><td>{name(r)}</td><td class="small">{team(r)}</td><td class="num nowrap">{res(r)}</td>{heats > 1 && <td class="num muted">{r.place ?? ''}</td>}</tr>)}</tbody>
              </table>
            </div>
          );
        })}
      </section>
    );
  }
  if (ev.kind === 'har') {
    const bars = eventBars(ev, entries);
    return (
      <section class="mot-ev">{head}
        <div class="table-wrap"><table class="tbl mot-res-tbl" data-no-cards data-no-sort>
          <thead><tr><th class="num">Sæti</th><th>Keppandi</th><th>Félag</th><th class="num">Árangur</th><th>Hæðir</th></tr></thead>
          <tbody>{ranked.map((r) => {
            const h = parseJson<Record<string, string>>(r.heights, {});
            return <tr><td class="num">{r.place ?? ''}</td><td>{name(r)}</td><td class="small">{team(r)}</td><td class="num nowrap">{res(r)}</td>
              <td class="small"><div class="mot-series">{bars.filter((b) => h[b]).map((b) => <span>{b}/{h[b]}</span>)}</div></td></tr>;
          })}</tbody>
        </table></div>
      </section>
    );
  }
  const windOn = !!ev.wind && outdoor;
  return (
    <section class="mot-ev">{head}
      <div class="table-wrap"><table class="tbl mot-res-tbl" data-no-cards data-no-sort>
        <thead><tr><th class="num">Sæti</th><th>Keppandi</th><th>Félag</th><th class="num">Árangur</th>{windOn && <th class="num">Vindur</th>}<th>Tilraunir</th></tr></thead>
        <tbody>{ranked.map((r) => {
          const att = parseJson<Attempt[]>(r.attempts, []);
          const best = r.mark;
          return <tr><td class="num">{r.place ?? ''}</td><td>{name(r)}</td><td class="small">{team(r)}</td><td class="num nowrap">{res(r)}</td>{windOn && <td class="num">{r.wind}</td>}
            <td class="small"><div class="mot-series">{att.map((t) => <span class={best != null && Number(t.r) === best ? 'best' : ''}>{t.r || '·'}{windOn && t.w ? <sub>{t.w}</sub> : null}</span>)}</div></td></tr>;
        })}</tbody>
      </table></div>
    </section>
  );
};

export const TeamTableView: FC<{ t: TeamTable; clubs: Map<number, string>; athletes: Map<number, MeetAthlete>; showTop?: boolean }> = ({ t, clubs, athletes, showTop = true }) => {
  const rows = t.rows.filter((r) => r.total > 0 || t.rows.length <= 12);
  const cats = [...new Set(t.events.map((e) => e.category))];
  let place = 0, prev: string | null = null;
  // 8. gr. reglugerðar: félög jöfn að stigum raðast eftir fjölda sigurvegara
  const tieBroken = rows.some((r, i) => i > 0 && r.total > 0 && r.total === rows[i - 1].total && r.wins !== rows[i - 1].wins);
  const top = (g: 'kk' | 'kvk') => t.athletes.filter((a) => a.gender === g).slice(0, 3);
  return (
    <>
      <div class="table-wrap"><table class="tbl mot-res-tbl mot-team" data-no-cards data-no-sort>
        <thead><tr><th class="num">Sæti</th><th>Félag</th><th class="num">Stig</th>{cats.length > 1 && cats.map((c) => <th class="num">{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => {
          const k = `${r.total}/${r.wins}`;
          if (k !== prev) place = i + 1;
          prev = k;
          return <tr><td class="num">{r.total > 0 ? place : ''}</td><td>{shortClub(clubs.get(r.club_id) ?? '')}</td><td class="num"><strong>{fmtPoints(r.total)}</strong></td>
            {cats.length > 1 && cats.map((c) => <td class="num">{fmtPoints(r.perCategory[c] ?? 0)}</td>)}</tr>;
        })}</tbody>
      </table></div>
      {tieBroken && <p class="help">Félög sem eru jöfn að stigum raðast eftir fjölda sigurvegara á mótinu (8. gr. reglugerðar um héraðsmót HSK í frjálsíþróttum).</p>}
      {showTop && t.athletes.length > 0 && (
        <div class="mot-top">
          {(['kk', 'kvk'] as const).map((g) => top(g).length > 0 && (
            <div><h3>{g === 'kk' ? 'Stigahæstu karlar' : 'Stigahæstu konur'}</h3>
              <ol>{top(g).map((a) => { const x = athletes.get(a.athlete_id); return <li>{x?.name} <span class="muted small">{x?.club_id != null ? shortClub(clubs.get(x.club_id) ?? '') : ''}</span> <strong>{fmtPoints(a.total)}</strong></li>; })}</ol>
            </div>
          ))}
        </div>
      )}
      <details class="mot-team-detail"><summary>Stig í hverri grein</summary>
        <div class="table-wrap"><table class="tbl mot-res-tbl small" data-no-cards data-no-sort>
          <thead><tr><th>Grein</th>{rows.map((r) => <th class="num">{shortClub(clubs.get(r.club_id) ?? '')}</th>)}</tr></thead>
          <tbody>{t.events.map((e, i) => <tr><td>{e.code || eventTitleIs(e)}</td>{rows.map((r) => <td class="num">{r.perEvent[i] ? fmtPoints(r.perEvent[i]) : ''}</td>)}</tr>)}</tbody>
        </table></div>
      </details>
    </>
  );
};
