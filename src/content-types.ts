/**
 * Efnistegundir í vefumsjón. Hver tegund lýsir töflu, reitum og hverjir mega breyta.
 * Nýrri efnistegund er bætt við með því að bæta við færslu hér (og töflu í migrations/).
 */

export type FieldType = 'text' | 'textarea' | 'richtext' | 'date' | 'datetime' | 'select' | 'multiselect' | 'suggest' | 'image' | 'file' | 'number' | 'url' | 'email' | 'club' | 'clubname' | 'event' | 'album' | 'board';

export type Field = {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  help?: string;
  options?: Record<string, string>;
  /** Fyrir 'select': gildið sem opnar textareit þar sem slá má inn annað heiti (t.d. 'Annað' í íþróttagrein) */
  other?: string;
  /** Fyrir 'club': textadálkur sem geymir „HSK“ eða heiti sem slegið er inn undir „Annað“ (t.d. organizer) */
  otherField?: string;
  /** Texti í „Annað“-reitnum (sjálfgefið „Skrifaðu heiti“) */
  otherPlaceholder?: string;
  /** Reitir sem aðeins starfsfólk HSK sér (ekki félagsaðgangur) */
  staffOnly?: boolean;
  /** Talnareitur sýndur tómur þegar gildið er 0 */
  blankZero?: boolean;
  /** Eining aftast í talnareit, t.d. 'kr.': talan birtist með þúsundapunktum (1.000) */
  unit?: string;
  wide?: boolean;
  /** Millifyrirsögn í forminu á undan þessum reit (og stutt skýring) */
  section?: string;
  /** Fyrir 'board': stöðuheiti í fellilista (sjálfgefið stjórn félags) */
  roles?: string[];
  /** Texti á hnappnum sem bætir við línu í 'board'-reit (sjálfgefið „Bæta við í stjórn“) */
  addLabel?: string;
  sectionHelp?: string;
  /** Leit í einstaklingaskrá HSK og keppendum í úrslitum (einstaklingar.js). Í textareit fer valið nafn í reitinn; í ritli (richtext) fer það inn þar sem bendillinn er */
  personSearch?: boolean;
  /** Fyrir 'suggest': hvaðan tillögur koma (t.d. greinar úr HSK met) */
  suggest?: 'record_events' | 'record_groups' | 'record_places';
};

export type ContentType = {
  key: string;           // slóð í vefumsjón: /stjorn/<key>
  table: string;
  label: string;         // fleirtala
  singular: string;
  titleField: string;
  dateField?: string;
  order: string;
  fields: Field[];
  /** Hefur slug-dálk sem er búinn til úr titli */
  slug?: boolean;
  /** Hefur status-dálk (drög/birt) */
  status?: boolean;
  /** Formenn aðildarfélaga mega senda inn efni sem bíður samþykktar */
  clubSubmit?: boolean;
  /** Formenn mega breyta eigin færslu (t.d. eigið félag) án samþykktar */
  clubOwnRecord?: boolean;
  publicUrl?: (row: Record<string, unknown>) => string;
  listColumns: { field: string; label: string; format?: 'date' | 'datetime' | 'status' | 'option' }[];
  searchFields: string[];
  /** Síur í lista í vefumsjón: fellilisti fyrir hvern reit (valkostir úr reitnum eða gildum í töflunni) */
  /** Síur í lista; all er fyrsti valkosturinn (t.d. „Allar greinar“) */
  filters?: { field: string; label: string; all?: string }[];
  /** Röð stillt með því að draga línur í listanum (dálkurinn sort); reiturinn „Röð“ er ekki í forminu */
  dragSort?: boolean;
  /** Listi í vefumsjón skiptist í hluta eftir þessum reit (hver hluti með sína röðun); heiti hlutanna í groupLabels */
  groupBy?: string;
  groupLabels?: Record<string, string>;
  /** Fjöldi á hverri síðu í lista vefumsjónar (sjálfgefið 50) */
  perPage?: number;
};

export const SPORTS = ['Almenningsíþróttir', 'Badminton', 'Blak', 'Boccia', 'Borðtennis', 'Bogfimi', 'Fimleikar', 'Frjálsíþróttir', 'Glíma', 'Golf', 'Handknattleikur', 'Hestaíþróttir', 'Hjólreiðar', 'Júdó', 'Knattspyrna', 'Körfuknattleikur', 'Lyftingar', 'Motocross', 'Pílukast', 'Skák', 'Skotíþróttir', 'Starfsíþróttir', 'Sund', 'Taekwondo', 'Annað'];
const sportOptions = Object.fromEntries(SPORTS.map((s) => [s, s]));

/** Sveitarfélög á sambandssvæði HSK (Árnessýsla og Rangárvallasýsla) */
/** Auglýsingapláss á forsíðu og stærð myndar sem passar í hvert */
// Staða í stjórn félags (röðin ræður röð á síðu félagsins)
export const BOARD_ROLES = ['Framkvæmdastjóri', 'Formaður', 'Varaformaður', 'Ritari', 'Gjaldkeri', 'Meðstjórnandi', 'Varastjórn'];
// Staða í stjórn, nefndum og ráðum HSK
export const COMMITTEE_ROLES = ['Formaður', 'Varaformaður', 'Ritari', 'Gjaldkeri', 'Meðstjórnandi', 'Nefndarmaður', 'Varastjórn', 'Varamaður', 'Skoðunarmaður'];
// Starfsfólk skrifstofu HSK
export const OFFICE_ROLES = ['Framkvæmdastjóri', 'Starfsmaður', 'Verkefnastjóri', 'Bókari'];
export type BoardMember = { role: string; name: string; address: string; phone: string; email: string };
export function parseBoard(v: unknown): BoardMember[] {
  try { const a = JSON.parse(String(v ?? '[]')); return Array.isArray(a) ? a.filter((m) => m && m.name) : []; } catch { return []; }
}

export const AD_SLOTS: Record<string, string> = {
  'forsida-midja': 'Forsíða 1: borði milli frétta og Framundan (1200 × 200 px)',
  'forsida-hlid': 'Forsíða 2: hliðarborði meðfram síðunni, breiðir skjáir (160 × 600 px)',
  'forsida-nedri': 'Forsíða 3: borði neðar á síðunni, fyrir ofan félagaleit (1200 × 200 px)',
};

export const AREAS = ['Ásahreppur', 'Bláskógabyggð', 'Flóahreppur', 'Grímsnes- og Grafningshreppur', 'Hrunamannahreppur', 'Hveragerðisbær', 'Rangárþing eystra', 'Rangárþing ytra', 'Skeiða- og Gnúpverjahreppur', 'Sveitarfélagið Árborg', 'Sveitarfélagið Ölfus'];
const areaOptions = Object.fromEntries(AREAS.map((a) => [a, a]));

/** Flokkar metaskráa: hver flokkur er eitt spjald á síðunni HSK met */
export const RECORD_CATEGORIES: Record<string, string> = {
  utanhuss: 'Utanhúss', innanhuss: 'Innanhúss', oldungar_uti: 'Öldungar utanhúss', oldungar_inni: 'Öldungar innanhúss',
  fatladir: 'Fatlaðir', sund: 'Sund', annad: 'Önnur met', reglur: 'Reglur og skýringar',
};

export const STATUS_LABELS: Record<string, string> = {
  draft: 'Drög', pending: 'Bíður samþykktar', published: 'Birt', rejected: 'Hafnað',
};

export const contentTypes: ContentType[] = [
  {
    key: 'frettir', table: 'news', label: 'Fréttir og greinar', singular: 'frétt', titleField: 'title', dateField: 'published_at',
    order: 'coalesce(published_at, created_at) DESC', slug: true, status: true, clubSubmit: true,
    publicUrl: (r) => `/frett/${r.slug}`,
    fields: [
      { name: 'title', label: 'Fyrirsögn', type: 'text', required: true, wide: true },
      { name: 'kind', label: 'Tegund', type: 'select', options: { frett: 'Frétt', grein: 'Grein', adsend: 'Aðsend grein' }, staffOnly: true },
      { name: 'published_at', label: 'Birtingartími', type: 'datetime', help: 'Ef tíminn er í framtíðinni birtist fréttin þá.', staffOnly: true },
      { name: 'image', label: 'Forsíðumynd', type: 'image' },
      { name: 'excerpt', label: 'Inngangur', type: 'textarea', help: 'Stutt samantekt sem birtist í fréttalistum. Ef tómt er byrjun textans notuð.', wide: true },
      { name: 'body', label: 'Texti', type: 'richtext', wide: true },
      { name: 'author', label: 'Höfundur', type: 'text', help: 'Sjálfgefið sá sem er innskráður. Breyttu ef annar skrifaði.' },
      { name: 'club_id', label: 'Aðildarfélag eða nefnd', type: 'club', staffOnly: true, help: 'Félag, nefnd eða ráð HSK sem fréttin tengist.' },
      { name: 'event_id', label: 'Tengt mót / viðburður', type: 'event', help: 'Fréttin birtist á síðu mótsins og tengill á mótið birtist með fréttinni.' },
      { name: 'album_id', label: 'Tengt myndaalbúm', type: 'album' },
    ],
    listColumns: [{ field: 'title', label: 'Fyrirsögn' }, { field: 'published_at', label: 'Birt', format: 'datetime' }, { field: 'status', label: 'Staða', format: 'status' }],
    searchFields: ['title', 'body'],
  },
  {
    key: 'vidburdir', table: 'events', label: 'Mót og viðburðir', singular: 'mót eða viðburð', titleField: 'title', dateField: 'starts_at',
    order: 'starts_at DESC', status: true, clubSubmit: true,
    publicUrl: (r) => `/vidburdur/${r.id}`,
    fields: [
      { name: 'title', label: 'Heiti', type: 'text', required: true, wide: true },
      { name: 'kind', label: 'Tegund', type: 'select', options: { mot: 'Mót', vidburdur: 'Viðburður' }, help: 'Mót fá bláan dagsetningarreit og merkið „Mót“ á vefnum.' },
      { name: 'sport', label: 'Íþróttagrein', type: 'select', options: { '': '— Ekkert —', ...sportOptions }, other: 'Annað' },
      { name: 'starts_at', label: 'Hefst', type: 'datetime', required: true },
      { name: 'ends_at', label: 'Lýkur', type: 'datetime' },
      { name: 'location', label: 'Staðsetning', type: 'text' },
      { name: 'age_groups', label: 'Aldursflokkar', type: 'text', help: 'T.d. 11–14 ára, fullorðnir' },
      { name: 'club_id', label: 'Mótshaldari', type: 'club', staffOnly: true, other: 'Annað', otherField: 'organizer', help: 'HSK, nefnd, ráð eða aðildarfélag. Veldu „Annað“ ef mótshaldari er ekki á listanum.' },
      { name: 'reg_deadline', label: 'Skráningarfrestur', type: 'date' },
      { name: 'url', label: 'Tengill á skráningu eða nánari upplýsingar', type: 'url' },
      { name: 'fee', label: 'Þátttökugjald', type: 'number', unit: 'kr.', blankZero: true, help: 'Gjald á hvern keppanda. Skildu eftir tómt ef ekkert gjald er.' },
      { name: 'image', label: 'Mynd', type: 'image' },
      { name: 'attachment', label: 'Boðsbréf / reglugerð (PDF)', type: 'file' },
      { name: 'description', label: 'Lýsing', type: 'richtext', wide: true },
    ],
    listColumns: [{ field: 'title', label: 'Heiti' }, { field: 'kind', label: 'Tegund', format: 'option' }, { field: 'starts_at', label: 'Hefst', format: 'datetime' }, { field: 'status', label: 'Staða', format: 'status' }],
    searchFields: ['title', 'location', 'sport'],
  },
  {
    key: 'urslit', table: 'results', label: 'Úrslit', singular: 'úrslit', titleField: 'title', dateField: 'date',
    order: 'date DESC', status: true, publicUrl: (r) => `/urslit/${r.id}`,
    fields: [
      { name: 'event_id', label: 'Mót úr „Mót og viðburðir“', type: 'event', wide: true, help: 'Veldu mótið og heiti, dagsetning og íþróttagrein fyllast út sjálfkrafa. Ef mótið var ekki skráð í Mót og viðburðir skaltu skilja þetta eftir autt og fylla reitina út sjálf/ur.' },
      { name: 'title', label: 'Heiti móts', type: 'text', required: true, wide: true },
      { name: 'date', label: 'Dagsetning', type: 'date', required: true },
      { name: 'sport', label: 'Íþróttagrein', type: 'select', options: { '': '— Ekkert —', ...sportOptions }, other: 'Annað' },
      { name: 'body', label: 'Úrslit', type: 'richtext', personSearch: true, help: 'Hægt er að líma töflu beint úr Excel inn í ritilinn. Settu bendilinn í reit og leitaðu að nafni keppanda fyrir ofan ritilinn; nafnið fer inn rétt stafsett svo úrslitin tengist síðu keppandans.', wide: true },
      { name: 'attachment', label: 'Úrslit sem PDF', type: 'file' },
    ],
    listColumns: [{ field: 'title', label: 'Mót' }, { field: 'sport', label: 'Grein' }, { field: 'date', label: 'Dags.', format: 'date' }, { field: 'status', label: 'Staða', format: 'status' }],
    searchFields: ['title', 'sport'],
  },
  {
    key: 'met', table: 'records', label: 'Metaskrár', singular: 'metaskrá', titleField: 'title', order: "CASE category WHEN 'reglur' THEN 0 ELSE 1 END, year DESC, category, title",
    fields: [
      { name: 'title', label: 'Heiti', type: 'text', required: true, help: 'T.d. HSK metaskrá öldunga í frjálsum innanhúss 2027', wide: true },
      { name: 'category', label: 'Flokkur', type: 'select', required: true, options: RECORD_CATEGORIES, help: 'Ræður á hvaða spjaldi skráin birtist á síðunni HSK met.' },
      { name: 'year', label: 'Ár', type: 'number', help: 'Nýjasta árið birtist efst á spjaldinu.' },
      { name: 'file', label: 'Metaskrá (skjal)', type: 'file', help: 'Hladdu upp .xlsx-skrá og vistaðu til að birta metin sem töflu á vefnum.' },
      { name: 'sport', label: 'Íþróttagrein', type: 'select', options: { '': '— Ekkert —', ...sportOptions }, other: 'Annað' },
      { name: 'body', label: 'Texti', type: 'richtext', help: 'Aðeins fyrir flokkinn „Reglur og skýringar“, eða ef metin eru sett inn sem tafla í stað skjals.', wide: true },
    ],
    listColumns: [{ field: 'title', label: 'Heiti' }, { field: 'category', label: 'Flokkur', format: 'option' }, { field: 'year', label: 'Ár' }],
    searchFields: ['title'],
    filters: [{ field: 'category', label: 'Flokkur', all: 'Allir flokkar' }, { field: 'year', label: 'Ár', all: 'Öll ár' }],
  },
  {
    // Stök met sem skráð eru í vefumsjón; birtast í töflunni á HSK met með metum úr metaskrám
    key: 'ny-met', table: 'record_entries', label: 'Ný met', singular: 'nýtt met', titleField: 'event', dateField: 'date', order: 'date DESC, id DESC',
    publicUrl: () => '/mot/hsk-met',
    fields: [
      { name: 'event', label: 'Grein', type: 'suggest', suggest: 'record_events', other: 'Annað', otherPlaceholder: 'Heiti greinar', required: true, help: 'Veldu grein úr listanum svo metið raðist með sömu grein í töflunni. „Annað“ ef greinin er ekki á listanum.', wide: true },
      { name: 'result', label: 'Árangur', type: 'text', required: true, help: 'Eins og í metaskrá, t.d. 7,41 eða 2:05,30' },
      { name: 'athlete', label: 'Nafn', type: 'text', required: true, personSearch: true, help: 'Sláðu inn nafn og veldu úr einstaklingaskrá eða keppendum í úrslitum. Fyrir boðhlaup: nafn sveitar eða félags.' },
      { name: 'category', label: 'Flokkur', type: 'select', required: true, options: Object.fromEntries(Object.entries(RECORD_CATEGORIES).filter(([k]) => k !== 'reglur')) },
      { name: 'age_group', label: 'Aldursflokkur', type: 'suggest', suggest: 'record_groups', other: 'Annað', otherPlaceholder: 'T.d. F38', help: '„Annað“ ef flokkurinn er ekki á listanum, t.d. annar fötlunarflokkur.' },
      { name: 'date', label: 'Met sett', type: 'date', required: true },
      { name: 'place', label: 'Staður', type: 'suggest', suggest: 'record_places' },
      { name: 'club', label: 'Félag', type: 'clubname', other: 'Annað', help: 'Valfrjálst. „Annað“ fyrir félag utan HSK.' },
      { name: 'note', label: 'Athugasemd', type: 'textarea', help: 'Valfrjálst, t.d. meðvindur eða liðsmenn í boðhlaupi', wide: true },
    ],
    listColumns: [{ field: 'event', label: 'Grein' }, { field: 'athlete', label: 'Nafn' }, { field: 'result', label: 'Árangur' }, { field: 'category', label: 'Flokkur', format: 'option' }, { field: 'date', label: 'Met sett', format: 'date' }],
    searchFields: ['event', 'athlete', 'place', 'age_group'],
    filters: [{ field: 'category', label: 'Flokkur', all: 'Allir flokkar' }, { field: 'event', label: 'Grein', all: 'Allar greinar' }],
  },
  {
    key: 'felog', table: 'clubs', label: 'Aðildarfélög', singular: 'félag', titleField: 'name', order: 'name', slug: true, clubOwnRecord: true, perPage: 1000,
    publicUrl: (r) => `/felag/${r.slug}`,
    fields: [
      { name: 'name', label: 'Nafn félags', type: 'text', required: true, wide: true, staffOnly: true, section: 'Upplýsingar um félagið', sectionHelp: 'Birtast í dálkinum til hliðar á síðu félagsins.' },
      { name: 'logo', label: 'Merki', type: 'image', wide: true },
      { name: 'sports', label: 'Íþróttagreinar', type: 'multiselect', options: sportOptions, help: 'Hakaðu við allar greinar sem félagið býður upp á.' },
      { name: 'area', label: 'Svæði / sveitarfélag', type: 'multiselect', options: areaOptions, help: 'Hakaðu við öll sveitarfélög sem félagið starfar í.' },
      { name: 'kennitala', label: 'Kennitala félags', type: 'text', help: 'T.d. 650981-0499' },
      { name: 'email', label: 'Netfang félags', type: 'email' },
      { name: 'phone', label: 'Sími', type: 'text', help: 'T.d. 482 1189. Fleiri númer aðskilin með „/“. Birtist alltaf sem „482 1189“ á vefnum.' },
      { name: 'website', label: 'Vefsíða', type: 'url', wide: true },
      { name: 'facebook', label: 'Facebook', type: 'url', help: 'Slóð á síðu félagsins' },
      { name: 'instagram', label: 'Instagram', type: 'url', help: 'T.d. https://www.instagram.com/felagid' },
      { name: 'tiktok', label: 'TikTok', type: 'url' },
      { name: 'youtube', label: 'YouTube', type: 'url' },
      { name: 'board', label: 'Stjórnarmenn', type: 'board', wide: true, section: 'Stjórn félagsins', sectionHelp: 'Einn í hverri línu. Birtist á síðu félagsins, raðað eftir stöðu.' },
      { name: 'board_date', label: 'Aðalfundur', type: 'date', help: 'Dagsetning aðalfundar þar sem stjórnin var kjörin. Sama dagsetning og „Aðalfundur haldinn“ í Skilum og uppfærist með henni. Hún verður upphafsdagur nýrra og lokadagur fyrri stjórnarmanna í Einstaklingaskrá.' },
      { name: 'description', label: 'Um félagið', type: 'richtext', wide: true, section: 'Um félagið', sectionHelp: 'Frjáls texti um félagið, t.d. saga, starfsemi og æfingar.' },
    ],
    listColumns: [{ field: 'name', label: 'Félag' }, { field: 'sports', label: 'Greinar' }, { field: 'updated_at', label: 'Uppfært', format: 'datetime' }],
    searchFields: ['name', 'sports', 'area'],
  },
  {
    key: 'nefndir', table: 'committees', label: 'Stjórn, nefndir og ráð', singular: 'nefnd', titleField: 'name', order: 'sort, name', dragSort: true,
    fields: [
      { name: 'name', label: 'Heiti', type: 'text', required: true, wide: true },
      { name: 'board', label: 'Fólk og hlutverk', type: 'board', roles: COMMITTEE_ROLES, wide: true, addLabel: 'Bæta við í nefnd', section: 'Fólk og hlutverk', sectionHelp: 'Einn í hverri línu. Birtist á vefnum, raðað eftir stöðu.' },
      { name: 'board_date', label: 'Skipuð', type: 'date', help: 'Dagsetning héraðsþings eða fundar þar sem nefndin var kjörin eða skipuð. Hún verður upphafsdagur nýrra og lokadagur fyrri nefndarmanna í Einstaklingaskrá.' },
      { name: 'body', label: 'Annað', type: 'richtext', wide: true, section: 'Annað', sectionHelp: 'Frjáls texti sem birtist fyrir neðan, t.d. tengill á fundargerðir.' },
    ],
    listColumns: [{ field: 'name', label: 'Heiti' }, { field: 'updated_at', label: 'Uppfært', format: 'datetime' }],
    searchFields: ['name', 'body'],
  },
  {
    key: 'skjol', table: 'documents', label: 'Fundargerðir og skjöl', singular: 'skjal', titleField: 'title', dateField: 'date', order: 'date DESC',
    fields: [
      { name: 'title', label: 'Heiti', type: 'text', required: true, wide: true },
      { name: 'category', label: 'Flokkur', type: 'select', options: { fundargerd: 'Fundargerð', arsskyrsla: 'Ársskýrsla', arsreikningur: 'Ársreikningur', eydublad: 'Eyðublað', aaetlun: 'Stefna eða áætlun', annad: 'Annað' }, help: 'Lög og reglugerðir eru settar inn sem síður, og metaskrár undir HSK met.' },
      { name: 'date', label: 'Dagsetning', type: 'date', required: true },
      { name: 'file', label: 'Skjal', type: 'file', help: 'Word-skjal (.docx) er lesið við vistun og textinn opnast á vefnum í glugga. Eldra Word-snið (.doc) þarf að vista sem .docx eða PDF fyrst.' },
      { name: 'body', label: 'Lýsing', type: 'richtext', help: 'Valfrjálst. Stutt lýsing sem birtist undir heiti skjalsins í listanum.', wide: true },
      { name: 'content', label: 'Texti skjalsins', type: 'richtext', help: 'Fyllist út sjálfkrafa úr Word-skjali (.docx) við vistun. Má laga hér. Ef textinn er tómur opnast skjalið sjálft.', wide: true },
    ],
    listColumns: [{ field: 'title', label: 'Heiti' }, { field: 'category', label: 'Flokkur', format: 'option' }, { field: 'date', label: 'Dags.', format: 'date' }],
    searchFields: ['title'],
  },
  {
    key: 'styrktaradilar', table: 'sponsors', label: 'Styrktaraðilar', singular: 'styrktaraðila', titleField: 'name', order: 'sort, name', dragSort: true,
    groupBy: 'tier', groupLabels: { styrktaradili: 'Styrktaraðilar', samstarfsadili: 'Samstarfsaðilar' },
    fields: [
      { name: 'name', label: 'Nafn', type: 'text', required: true },
      { name: 'tier', label: 'Flokkur', type: 'select', options: { styrktaradili: 'Styrktaraðili', samstarfsadili: 'Samstarfsaðili' }, help: 'Styrktaraðilar birtast stærri efst; samstarfsaðilar minni fyrir neðan.' },
      { name: 'logo', label: 'Merki', type: 'image', help: 'Helst SVG eða PNG með gegnsæjum bakgrunni.' },
      { name: 'url', label: 'Vefsíða', type: 'url' },
      { name: 'active_from', label: 'Birtist frá', type: 'date' },
      { name: 'active_to', label: 'Birtist til', type: 'date', help: 'Tómt = ótímabundið' },
    ],
    listColumns: [{ field: 'name', label: 'Nafn' }, { field: 'tier', label: 'Flokkur', format: 'option' }, { field: 'active_to', label: 'Til', format: 'date' }],
    searchFields: ['name'],
  },
  {
    key: 'auglysingar', table: 'ads', label: 'Auglýsingar', singular: 'auglýsingu', titleField: 'title', order: 'slot, title',
    fields: [
      { name: 'title', label: 'Heiti (sést ekki á vefnum)', type: 'text', required: true, help: 'T.d. „Arion banki – vetur 2026“' },
      { name: 'slot', label: 'Auglýsingapláss', type: 'select', options: AD_SLOTS, help: 'Myndin þarf að vera í stærðinni sem plássið gefur upp, eða í sömu hlutföllum. Ef fleiri en ein auglýsing er í sama plássi birtist ein þeirra af handahófi.' },
      { name: 'image', label: 'Auglýsing (mynd)', type: 'image', required: true },
      { name: 'url', label: 'Tengill', type: 'url', help: 'Slóð sem opnast þegar smellt er á auglýsinguna.' },
      { name: 'active', label: 'Birta', type: 'select', options: { birt: 'Já', falin: 'Nei (falin)' } },
      { name: 'active_from', label: 'Birtist frá', type: 'date' },
      { name: 'active_to', label: 'Birtist til', type: 'date', help: 'Tómt = ótímabundið' },
    ],
    listColumns: [{ field: 'title', label: 'Heiti' }, { field: 'slot', label: 'Pláss', format: 'option' }, { field: 'active', label: 'Birt', format: 'option' }, { field: 'active_to', label: 'Til', format: 'date' }],
    searchFields: ['title'],
  },
  {
    key: 'myndasofn', table: 'albums', label: 'Myndasöfn', singular: 'albúm', titleField: 'title', dateField: 'date', order: 'date DESC', slug: true,
    publicUrl: (r) => `/album/${r.slug}`,
    fields: [
      { name: 'title', label: 'Heiti', type: 'text', required: true, wide: true },
      { name: 'date', label: 'Dagsetning', type: 'date', required: true },
      { name: 'event_id', label: 'Tengt mót / viðburður', type: 'event' },
      { name: 'cover', label: 'Forsíðumynd', type: 'image', help: 'Ef tómt er fyrsta myndin notuð.' },
      { name: 'description', label: 'Lýsing', type: 'richtext', wide: true },
    ],
    listColumns: [{ field: 'title', label: 'Heiti' }, { field: 'date', label: 'Dags.', format: 'date' }],
    searchFields: ['title'],
  },
];

export function getType(key: string) {
  return contentTypes.find((t) => t.key === key);
}
