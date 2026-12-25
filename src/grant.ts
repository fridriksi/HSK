// Umsókn um styrk úr Verkefnasjóði HSK: reitir formsins, staðfesting og vistun
import type { Env } from './lib';
import { slugify, getSetting, sentTooFast } from './lib';
import { notifyAdmins } from './mail';

export type GrantFieldType = 'text' | 'email' | 'tel' | 'textarea' | 'number' | 'date' | 'select' | 'checkbox' | 'file';
export type GrantField = { name: string; label: string; type?: GrantFieldType; required?: boolean; help?: string; half?: boolean; options?: string[] };

export const GRANT_FIELD_TYPES: Record<GrantFieldType, string> = {
  text: 'Texti (ein lína)', textarea: 'Texti (margar línur)', number: 'Tala / upphæð', email: 'Netfang', tel: 'Sími', date: 'Dagsetning',
  select: 'Fellilisti', checkbox: 'Hak (já/nei)', file: 'Fylgiskjal',
};

/** Reitir sem kerfið notar (heiti umsóknar, upphæð, tölvupóstur til umsækjanda). Ekki hægt að eyða þeim eða breyta tegund. */
export const GRANT_CORE: Record<string, GrantFieldType> = { felag: 'text', verkefni: 'text', upphaed: 'number', netfang: 'email' };

export const GRANT_FIELDS: GrantField[] = [
  { name: 'felag', label: 'Nafn félags', required: true },
  { name: 'kennitala', label: 'Kennitala félags', required: true, help: 'Tíu tölustafir, án bandstriks', half: true },
  { name: 'banki', label: 'Banka- og reikningsnúmer', required: true, half: true },
  { name: 'heimili', label: 'Heimilisfang', required: true },
  { name: 'postnumer', label: 'Póstnúmer og staður', required: true },
  { name: 'abyrgdarmadur', label: 'Ábyrgðarmaður', required: true },
  { name: 'simi', label: 'Sími', type: 'tel', required: true, half: true },
  { name: 'netfang', label: 'Netfang', type: 'email', required: true, half: true },
  { name: 'verkefni', label: 'Heiti verkefnis', required: true },
  { name: 'lysing', label: 'Lýsing á verkefninu og fyrirhugaðri ráðstöfun styrksins', type: 'textarea', required: true },
  { name: 'fjarhagsaaetlun', label: 'Fjárhagsáætlun', type: 'textarea', required: true },
  { name: 'upphaed', label: 'Styrkupphæð sem sótt er um (kr.)', type: 'number', required: true },
];

export const GRANT_FILES = [
  { name: 'skjal1', label: 'Nánari lýsing verkefnis (valfrjálst)' },
  { name: 'skjal2', label: 'Tekju- og kostnaðaráætlun (valfrjálst)' },
];

/** Sjálfgefið form: reitirnir ásamt fylgiskjölunum */
export const DEFAULT_GRANT_FORM: GrantField[] = [...GRANT_FIELDS, ...GRANT_FILES.map((f) => ({ ...f, type: 'file' as const }))];

/** Reitir umsóknarformsins eins og þeir eru stilltir í vefumsjón (sjálfgefið formið ef engu hefur verið breytt) */
export async function grantForm(db: D1Database): Promise<GrantField[]> {
  try {
    const raw = await getSetting(db, 'grant_form_fields', '');
    const list = raw ? JSON.parse(raw) as GrantField[] : null;
    if (Array.isArray(list) && list.length) return list;
  } catch { /* ógild stilling: nota sjálfgefið */ }
  return DEFAULT_GRANT_FORM;
}

const FILE_TYPES = /^(application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet)|application\/vnd\.ms-excel|application\/vnd\.oasis\.opendocument\.(text|spreadsheet)|image\/(jpeg|png))$/;
const MAX_FILE = 10 * 1024 * 1024;

/** Skilar villuboðum eða null ef umsóknin var vistuð */
/** Reitir sem fylgja öllum umsóknum (utan stillanlega formsins): staðfesting formanns sbr. 9. gr. reglugerðar */
export const GRANT_FIXED_LABELS: Record<string, string> = { formadur: 'Formaður félagsins', formadur_stadfest: 'Staðfesting formanns' };

export async function saveGrant(env: Env, form: FormData): Promise<{ error?: string; values: Record<string, string> }> {
  const fields = await grantForm(env.DB);
  const rounds = await openRounds(env.DB);
  const inputs = fields.filter((f) => f.type !== 'file');
  const values: Record<string, string> = {};
  for (const f of inputs) {
    const v = f.type === 'checkbox' ? (form.get(f.name) ? 'Já' : '') : String(form.get(f.name) ?? '').trim().slice(0, 5000);
    values[f.name] = f.type === 'select' && f.options?.length && v && !f.options.includes(v) ? '' : v;
  }
  // Úthlutun sem sótt er um í (ef úthlutanir hafa verið stofnaðar) og staðfesting formanns
  values.formadur = String(form.get('formadur') ?? '').trim().slice(0, 200);
  values.formadur_stadfest = form.get('formadur_stadfest') ? 'Já' : '';
  values.uthlutun = String(form.get('uthlutun') ?? '');
  // Ruslpóstvörn: falinn reitur sem fólk fyllir ekki út, og tími frá því formið opnaðist
  if (String(form.get('vefsida') ?? '')) return { error: 'Umsóknin var ekki send.', values };
  if (sentTooFast(form)) return { error: 'Umsóknin var send of fljótt eftir að síðan opnaðist. Bíddu augnablik og sendu aftur.', values };
  const missing = inputs.filter((f) => f.required && !values[f.name]).map((f) => f.label);
  if (!values.formadur) missing.push('Nafn formanns');
  if (missing.length) return { error: `Vinsamlegast fylltu út: ${missing.join(', ')}.`, values };
  if (!values.formadur_stadfest) return { error: 'Formaður félagsins þarf að staðfesta umsóknina (sbr. 9. gr. reglugerðar Verkefnasjóðs).', values };
  const round = rounds.find((r) => String(r.id) === values.uthlutun) ?? (rounds.length === 1 ? rounds[0] : undefined);
  if (rounds.length && !round) return { error: 'Veldu úthlutun sem sótt er um í.', values };
  if ('kennitala' in values && values.kennitala) {
    values.kennitala = values.kennitala.replace(/\D/g, '');
    if (values.kennitala.length !== 10) return { error: 'Kennitala þarf að vera tíu tölustafir.', values };
  }
  for (const f of inputs) {
    if (f.type === 'email' && values[f.name] && !/^\S+@\S+\.\S+$/.test(values[f.name])) return { error: `${f.label}: netfangið virðist ekki rétt.`, values };
    if (f.type === 'number') values[f.name] = values[f.name].replace(/[^\d]/g, '');
  }
  const files: { file: File; label: string }[] = [];
  for (const def of fields.filter((f) => f.type === 'file')) {
    const f = form.get(def.name);
    if (!(f instanceof File) || f.size === 0) {
      if (def.required) return { error: `Vinsamlegast láttu fylgja: ${def.label}.`, values };
      continue;
    }
    if (f.size > MAX_FILE) return { error: `${def.label}: skráin er of stór (hámark 10 MB).`, values };
    if (!FILE_TYPES.test(f.type)) return { error: `${def.label}: sendu PDF-, Word- eða Excel-skjal.`, values };
    files.push({ file: f, label: def.label });
  }
  const title = [values.felag, values.verkefni].filter(Boolean).join(' – ') || 'Umsókn í Verkefnasjóð';
  const { uthlutun: _u, ...data } = values;
  // Fylgiskjölin eru vistuð fyrst; umsóknin er aðeins skráð þegar þau eru öll komin í geymslu.
  // Ef vistun skjals mistekst fær umsækjandinn villuboð og engin hálfkláruð umsókn verður til.
  const folder = crypto.randomUUID();
  const stored: { key: string; name: string; type: string; label: string }[] = [];
  try {
    for (const [i, { file: f, label }] of files.entries()) {
      const safe = slugify(f.name.replace(/\.[^.]+$/, '')) + (f.name.match(/\.[a-zA-Z0-9]+$/)?.[0].toLowerCase() ?? '');
      // Skrár umsókna eru utan opinbera myndasafnsins og aðeins aðgengilegar innskráðu starfsfólki
      const key = `private/umsoknir/${folder}/${i + 1}-${safe}`;
      await env.MEDIA.put(key, f.stream(), { httpMetadata: { contentType: f.type } });
      stored.push({ key, name: f.name, type: f.type, label });
    }
  } catch (e) {
    console.error('Fylgiskjal umsóknar vistaðist ekki', e);
    for (const x of stored) await env.MEDIA.delete(x.key).catch(() => {});
    return { error: 'Ekki tókst að vista fylgiskjölin. Umsóknin var ekki send. Reyndu aftur eftir smástund.', values };
  }
  const res = await env.DB.prepare('INSERT INTO applications (kind, title, data, round_id, files) VALUES (?, ?, ?, ?, ?) RETURNING id')
    .bind('verkefnasjodur', title, JSON.stringify(data), round?.id ?? null, JSON.stringify(stored)).first<{ id: number }>();
  const id = res!.id;
  await notifyAdmins(env, `Ný umsókn í Verkefnasjóð: ${title}`,
    `Ný umsókn hefur borist í Verkefnasjóð HSK${round ? ` (${round.title})` : ''}.\n\n${title}${values.upphaed ? `\nUpphæð: ${values.upphaed} kr.` : ''}\n\nSjá umsóknina: ${env.SITE_URL}/stjorn/umsoknir/${id}`);
  return { values };
}

// ---------- Úthlutanir (sbr. 9. gr. reglugerðar Verkefnasjóðs HSK) ----------

export type GrantRound = {
  id: number; year: number; kind: string; title: string; deadline: string | null; award_date: string | null;
  budget: number; prev_income: number | null; status: string; note: string; created_at: string;
};

/** Tegundir úthlutana: sjálfgefinn umsóknarfrestur og úthlutunardagur, og hvar þær birtast í töflunni yfir úthlutanir á vefnum */
export const ROUND_KINDS: Record<string, { label: string; deadline?: string; award?: string; awardRound: string; applications: boolean; help: string }> = {
  fyrri: { label: 'Fyrri úthlutun', deadline: '04-01', award: '05-01', awardRound: 'fyrri', applications: true, help: 'Úthlutað 1. maí. Umsóknir þurfa að berast fyrir 1. apríl.' },
  seinni: { label: 'Seinni úthlutun', deadline: '10-01', award: '11-01', awardRound: 'seinni', applications: true, help: 'Úthlutað 1. nóvember. Umsóknir þurfa að berast fyrir 1. október.' },
  landsmot: { label: 'Undirbúningur Landsmótsliðs HSK', awardRound: 'serstok', applications: false, help: 'Á fyrri hluta landsmótsárs. Upphæðin má ekki vera hærri en 1/3 af heildartekjum sjóðsins síðastliðið ár.' },
  serstok: { label: 'Styrkir vegna framúrskarandi árangurs', awardRound: 'serstok', applications: false, help: 'Styrkir til einstaklinga og liða án þess að umsókn hafi borist.' },
};

export const ROUND_STATUS: Record<string, string> = { opin: 'Opin fyrir umsóknir', lokud: 'Lokuð, í afgreiðslu', uthlutad: 'Úthlutað' };

/** Hámark landsmótsúthlutunar: 1/3 af heildartekjum sjóðsins síðastliðið ár */
export const landsmotCap = (r: Pick<GrantRound, 'kind' | 'prev_income'>) => r.kind === 'landsmot' && r.prev_income ? Math.floor(r.prev_income / 3) : null;

/** Dagsetning í dag á Íslandi (UTC) sem YYYY-MM-DD */
export const todayIso = () => new Date().toISOString().slice(0, 10);

/** Úthlutanir sem taka við umsóknum núna: opnar og fresturinn ekki liðinn */
export async function openRounds(db: D1Database): Promise<GrantRound[]> {
  const rows = (await db.prepare("SELECT * FROM grant_rounds WHERE status = 'opin' ORDER BY COALESCE(deadline, '9999') , id").all<GrantRound>()).results;
  return rows.filter((r) => ROUND_KINDS[r.kind]?.applications && (!r.deadline || r.deadline > todayIso()));
}
