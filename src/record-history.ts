// Saga héraðsmeta: síða með töflum (h3 = kyn, h4 = grein, tafla = metaröð) lesin inn í töfluna HSK met,
// svo eldri met (allt frá 1914) séu leitarbær með núgildandi metum. Síðan sjálf er áfram heimildin og er breytt í vefumsjón.
import { type RecordResult, dateInfo, eventLabel, recordKey } from './record-catalogue';

export const HISTORY_MARK = 'heradsmet';

const MONTHS: Record<string, number> = {
  jan: 1, janúar: 1, feb: 2, febrúar: 2, mar: 3, mars: 3, apr: 4, apríl: 4, maí: 5, jún: 6, júní: 6, júl: 7, júlí: 7,
  ág: 8, ágúst: 8, júli: 7, sep: 9, sept: 9, september: 9, okt: 10, október: 10, nóv: 11, nóvember: 11, des: 12, desember: 12,
};

/** Heiti greina í sögunni sem heita öðru nafni í metaskránum */
const ALIASES: Record<string, Record<string, string>> = {
  Karlar: {
    '1500 m hindrunarhlaup': '1500 m hindrunarh.', '2000 m hindrunarhlaup': '2000 m hindrunarh.', '3000 m hindrunarhlaup': '3000 m hindrunarh.',
    'Spjótkast (eldra)': 'Spjótkast (fyrir 1986)', 'Spjótkast (1986 og síðan)': 'Spjótkast', 'Hálfmaraþonhlaup': 'Hálfmaraþon', 'Maraþonhlaup': 'Maraþon',
  },
  Konur: {
    '3000 m hindrunarhlaup': '3000 m hindrunarh.', 'Kúluvarp (4 kg)': 'Kúluvarp', 'Kringlukast (1 kg)': 'Kringlukast',
    'Spjótkast (nýtt spjót frá 1999)': 'Spjótkast', 'Hálfmaraþonhlaup': 'Hálfmaraþon', 'Maraþonhlaup': 'Maraþon',
    'Beggja handa kastþraut (kúla, kringla og spjót)': 'Beggja handa kastþraut (kúla, kr. sp)',
  },
};
/** Löng heiti stytt */
const RENAME: Record<string, string> = { '4×400 m boðhlaup (tveir drengir og tvær stúlkur mynda boðklaupsveit)': '4×400 m boðhlaup, blönduð sveit' };
const GENDERS: Record<string, string> = { karlar: 'Karlar', konur: 'Konur', 'bæði kyn': 'Blandaðar sveitir' };

const text = (html: string) => html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/\s+/g, ' ').trim();

/** Dagsetningar í sögunni: „21. júlí 1940“, „12. ág. 1945“, „5.-6. júlí 1968“, „17.-18. 7.1976“, „1945“ … */
export function historyDate(value: string): { date: string; dateKey: number } {
  const v = value.replace(/\(.*?\)/g, '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  const m = /^(\d{1,2})\.?(?:\s*[-–]\s*\d{1,2}\.?)?\s*(?:([a-záéíóúýþæö]+)\.?|(\d{1,2})\.)\s*(\d{4})$/i.exec(v);
  if (m) {
    const month = m[3] ? Number(m[3]) : MONTHS[m[2].toLowerCase()];
    if (month) return dateInfo(`${m[1]}.${month}.${m[4]}`);
  }
  const my = /^([a-záéíóúýþæö]+)\.?\s*(\d{4})$/i.exec(v);
  if (my && MONTHS[my[1].toLowerCase()]) return { date: v, dateKey: Number(my[2]) * 10000 + MONTHS[my[1].toLowerCase()] * 100 };
  return dateInfo(v);
}

/** Les metasöguna úr HTML síðunnar. `known` eru greinaheiti í metaskránum (fyrir kyn) svo heitin passi saman. */
export function parseHistory(html: string, source: string, known: (group: string) => Set<string>): RecordResult[] {
  const rows: RecordResult[] = [];
  let group = '';
  let event = '';
  const token = /<h3[^>]*>([\s\S]*?)<\/h3>|<h4[^>]*>([\s\S]*?)<\/h4>|<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let previous: RecordResult | undefined;
  for (let t; (t = token.exec(html));) {
    if (t[1] !== undefined) { group = GENDERS[text(t[1]).toLowerCase()] ?? ''; event = ''; continue; }
    if (t[2] !== undefined) {
      const raw = eventLabel(text(t[2]).replace(/\b(\d)\.(\d{3})\b/g, '$1$2'));
      const alias = ALIASES[group]?.[raw];
      event = alias && known(group).has(alias) ? alias : RENAME[raw] ?? raw;
      previous = undefined;
      continue;
    }
    if (!group || !event || /<th/i.test(t[3]!)) continue;
    const cells = [...t[3]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => text(c[1]));
    // Lína með einum reit: nöfn í boðhlaupssveit eða einstakar greinar í þraut
    if (cells.length < 4) {
      const extra = cells.join(' ').replace(/^\(|\)$/g, '');
      if (previous && extra) previous.teammates = [previous.teammates, extra].filter(Boolean).join(' · ');
      continue;
    }
    const [resultRaw, athlete, club, place, dateRaw] = cells;
    if (!/\d/.test(resultRaw)) continue;
    const result = resultRaw.replace(/\s*(sek|mín|min|m)\.?$/i, '').trim();
    const recorded = historyDate(dateRaw ?? '');
    const note = /\((.*?)\)/.exec(dateRaw ?? '')?.[1];
    previous = {
      key: recordKey('utanhuss', event, result, athlete, recorded, place), event, result, athlete, place, ...recorded,
      categories: ['Utanhúss'], groups: [group], book: '', sheet: 0, source, historic: true,
      teammates: [club, note].filter(Boolean).join(' · ') || undefined,
    };
    rows.push(previous);
  }
  return rows;
}

/** Laust auðkenni: sama grein, flokkur og ár og sömu tölustafir í árangri (eða sama dagsetning og fornafn).
 *  Sögulína sem passar við línu úr metaskrá er sama metið skráð örlítið öðruvísi og er þá ekki birt tvisvar. */
export function looseKeys(row: Pick<RecordResult, 'event' | 'groups' | 'result' | 'dateKey' | 'athlete'>): string[] {
  const year = Math.floor(row.dateKey / 10000);
  const digits = row.result.replace(/\D/g, '');
  const first = row.athlete.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  return row.groups.flatMap((g) => [`${g}|${row.event}|${digits}|${year}`, `${g}|${row.event}|${row.dateKey}|${first}`]);
}
