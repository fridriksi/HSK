# Hönnunarstaðall HSK-vefsins

Þessi staðall gildir um **allar** síður, bæði opinbera vefinn (`public/css/site.css`) og vefumsjón (`public/css/admin.css`). Nýjar síður og einingar nota klasana hér að neðan. Ekki búa til nýja stíla fyrir reiti, töflur eða hnappa. Ef eitthvað vantar er frekar bætt við aukaklasa ofan á staðalklasann (t.d. dálkabreidd) en að skrifa nýjan grunnstíl.

## Litir

Allir litir eru breytur á `:root`, með sömu nöfnum og gildum í `site.css` og `admin.css`. **Í nýjum reglum eru eingöngu notaðar breytur, aldrei hex-gildi.** Ef litur vantar er honum bætt við sem breytu í báðum skrám og hér.

**Vörumerki og texti**

Vörumerkjalitirnir koma úr merkjahandbók HSK (`hsk_leidbein.pdf` í HSK-möppunni á Google Drive): Pantone 286 og Pantone 485, hér með opinberum sRGB-gildum Pantone. Merkið (`public/img/hsk-merki.svg`) notar sömu gildi. Villur og eyðing nota `--danger`, ekki `--brand-red`. Guli búningaliturinn (`--brand-yellow`) er mældur af mynd af nýju HSK-treyjunum (JAKO, 2026) og er nálægt Pantone 116 C. Hann verður leiðréttur ef opinbert litanúmer kemur.

| Breyta | Gildi | Notkun |
|---|---|---|
| `--blue` | `#0033a0` | aðallitur (HSK-blár, Pantone 286): hnappar, tenglar, tákn, valið atriði |
| `--brand-red` | `#da291c` | HSK-rauður (Pantone 485): aðeins í merki og vörumerkjaefni, aldrei fyrir villur |
| `--brand-yellow` | `#fad114` | HSK-gulur (búningalitur): aðeins sem áhersla **á bláum grunni** (andstæða 7,2:1). Aldrei texti eða tákn á hvítu (1,5:1); á gulum grunni er texti `--ink`. Notaður: rönd undir haus vefsins (`.site-header`); rönd efst á fæti og fyrirsagnir fótar; stutt rönd yfir fyrirsögn forsíðuborða og sveima á hnappi hans; merkið „Mót“ (`.kind-tag.mot`) og efri rönd mótaspjalda; deilimyndin |
| `--blue-dark` | `#001b6e` | hover á hnöppum |
| `--blue-2` | `#1f4fc4` | fókushringur (`:focus-visible`) |
| `--ink` | `#16203f` | meginmál og fyrirsagnir |
| `--muted` | `#5b6582` | hjálpartexti, dagsetningar, fyrirsagnir í töflum, óvirk tákn |

**Fletir og línur**

| Breyta | Gildi | Notkun |
|---|---|---|
| `--bg` | `#f6f8fc` | daufir kassar og bakgrunnur innskráningarsíðu. Efnissvæði vefumsjónar (`.main-wrap`) er hvítt |
| `--tint` | `#f2f5fb` | ljós flötur: töfluhaus, hover, síðuhaus á vefnum |
| `--blue-tint` | `#e8eefc` | valið eða yfirdregið atriði |
| `--row` / `--row-hover` | `#fafbfe` / `#f4f7fd` | önnur hver lína (2., 4. … lína, `nth-child(even)`) og hover í töflum |
| `--line` | `#e3e8f2` | rammar um kassa og línur milli raða |
| `--line-strong` | `#c9d2e6` | sterkari rammi (dráttarsvæði, upphleðsla) |
| `--field` | `#cdd5e4` | rammi um reiti og gátreiti |
| `--blue-line` | `#aebde8` | rammi við hover í ritlum |
| `--chart-gray`, `--chart-amber` | `#9aa3bb`, `#c98a1a` | aukalitir í gröfum (t.d. hafnað og óafgreitt við hlið `--blue`); aðeins í gröfum, alltaf með skýringu og „Sýna tölur“ |
| `--sp-<grein>`, `--sp-<grein>-ink` | t.d. `#fde4e1` / `#9b1c12` (Frjálsíþróttir) | litur merkimiða íþróttagreinar (`sportTagClass()` í `src/views/site.tsx`, klasi `sp-<slóð>`). Liturinn fylgir greininni alls staðar; ný grein fær hlutlausan merkimiða þar til lit er bætt við. Birtuskil minnst 4,5:1 |

**Stöður**: hver staða hefur texta-, flatar- og rammalit:

| Staða | Texti | Flötur | Rammi | Notkun |
|---|---|---|---|---|
| Í lagi | `--ok` `#0a7a3e` | `--ok-bg` `#e6f5ec` | `--ok-line` | birt, komið, samþykkt, lokið |
| Athugið | `--warn` `#a15c00` | `--warn-bg` `#fff1d6` (merki), `--warn-tint` `#fffaf0` (kassar) | `--warn-line` `#f0c36b` | bíður, óvistað, þarf athygli |
| Villa / eyðing | `--danger` `#c00000` | `--danger-bg` `#fdecec` | `--danger-line` | hafnað, vantar, eyða, villa |

Á dökkum fleti (fótur vefsins) eru notaðir `--on-dark` (`#dfe6fb`) og `--on-dark-muted` (`#aebde8`).

Reglur:

- Litur einn segir aldrei stöðu: með honum fylgir texti eða tákn (t.d. hak og „Komið“).
- Rautt er aðeins fyrir villur og eyðingu, ekki til áherslu. Staða sem er í gangi („Í gangi“ á móti, lifandi úrslit) er græn (`--ok`), á vefnum og í vefumsjón.
- Leyfðar undantekningar með eigin liti: verðlaunapeningar (`.place.p1–p3`), dökka stjórnstikan á vefnum (`.admin-bar`), forsíðuböndin (`.h2-band`, `.h2-tiles`), litir í tölvupóstritlinum (`.eb-*`, sem líkja eftir póstinum) og stakar síður með innbyggðum stílum (afskráning, prentsíður, tölvupóstar).

## Letur og textastærðir

Fyrirsagnir nota `--display` (Archivo) og meginmál `--body` (Source Sans 3).

Texti er í fjórum stærðum, sem eru breytur á `:root`. Ný regla vísar í breytu, ekki í fasta stærð:

| Breyta | Stærð | Notkun |
|---|---|---|
| `--fs-body` | 1rem | meginmál, reitir. Á opna vefnum er grunnletur `body` 17px á tölvu og 16px undir 520px, svo 1rem í `site.css` miðast við það |
| `--fs-label` | .92rem | merkimiðar reita, hnappar, flipar, valmynd |
| `--fs-small` | .85rem | hjálpartexti (`.help`, `.small`), töfluhaus, litlir hnappar, dagsetningar á kortum |
| `--fs-xs` | .78rem | stöðumerki (`.pill`, `.badge`), smáyfirskriftir |

Fyrirsagnir hafa sínar eigin stærðir (sjá hér á eftir). Undantekningar: forsíðumyndin, verðlaunapeningar og innbyggður texti tölvupósta.

## Texti og orðalag

Allur texti í viðmóti er á íslensku, stuttur og í sama stíl.

**Hnappar** byrja á sögn í nafnhætti og segja hvað gerist:

| Aðgerð | Orðalag | Dæmi |
|---|---|---|
| Opna form fyrir nýtt atriði | **Skrá** + nafnorð (þf.) | *Skrá frétt*, *Skrá mót eða viðburð*, *Skrá síðu*, *Skrá met* |
| Senda form fyrir nýtt atriði | **Stofna** + nafnorð, eða **Vista** | *Stofna mót*, *Stofna notanda* |
| Vista breytingar | **Vista**, eða *Vista* + hvað, ef fleiri en eitt form er á síðunni | *Vista*, *Vista kjörbréf*, *Vista stillingar* |
| Bæta línu eða reit í form | tákn `plus` + **Bæta við** … | *Bæta við reit* |
| Leit eða síun með textareit | **Leita** | |
| Síun eingöngu með fellilistum | **Sía** | |
| Hætta án þess að vista | **Hætta við** (`.btn.ghost`) | |
| Eyða | **Eyða** + hvað, ef það er ekki augljóst | *Eyða mótinu*, *Eyða völdum skrám* |
| Taka úr lista án þess að eyða | **Fjarlægja** | |
| Niðurhal | **Sækja** + hvað + snið í sviga | *Sækja úrslit (CSV)*, *Sækja skráningar (CSV)* |
| Skoða á opinbera vefnum | **Skoða á vef** | |
| Fletta | **Fyrri síða** / **Næsta síða** | |

Ekki nota „+“, örvar eða önnur tákn sem texta í hnöppum; notaðu `<Icon />`.

**Leitarreitir og dæmi í reitum (`placeholder`)**

- Lýsa því sem leitað er að: *Nafn, grein eða staður*, *Styrkþegi eða verkefni*. Ekki bara *Leita*, nema ekkert betra eigi við.
- Dæmi byrja á *T.d.* með stórum staf: *T.d. Selfoss*.
- Enginn úrfellingarpunktur (…) í lokin, nema í slóðum (*https://www.facebook.com/…*).
- `placeholder` kemur aldrei í stað merkimiða. Hver reitur hefur `<label>`.

**Skilaboð**

- Staðfesting eftir aðgerð: `<div class="flash ok" role="status">`, stutt og í þátíð: *Vistað.*, *Eytt.*, *Birt á vefnum.* Ef meira gerist er því bætt við: *Hafnað. Sendandi fær athugasemdina.*
- Villa: `<div class="flash err" role="status">` segir hvað fór úrskeiðis og hvað á að gera: *Kennitölu vantar fyrir X. Skráðu hana í …*
- Tómur listi: `<p class="muted">` í mynstrinu *Engin(n/ar) X fannst/fundust.* eða *Engar X enn.*
- Spurning fyrir eyðingu (`data-confirm`) nefnir hvað hverfur: *Eyða þessu þingi af vefnum?*

**Ritháttur**

- Íslenskar gæsalappir „svona“, aldrei "svona" eða “svona”.
- Strik milli talna og í stað „til“: 1–200, 2025–2026 (en-strik –, ekki bandstrik -).
- Dagsetningar í texta: *8. desember 2026*, með tíma *8. desember 2026 kl. 11:20*. Í þéttum töflum má nota *08.12.2026*.
- Tölur með íslenskum þúsundaskilum: *2.859.150 kr.* (`fmtNum`), tugabrot með kommu: *12,86*.
- Heiti í hnöppum og fyrirsögnum með stórum staf aðeins í fyrsta orði og sérnöfnum: *Skrá mót eða viðburð*, ekki *Skrá Mót eða Viðburð*.
- Ávarp í annarri persónu eintölu: *Veldu …*, *Skrifaðu …*, *Þú getur …*.

## Tákn

Eitt táknasafn: `src/views/icons.tsx`, notað með `<Icon name="…" />`. Öll tákn eru línuteikningar á 24×24 grunni með línuþykkt 1.75 og fá lit úr CSS.

- **Engin emoji og engin textatákn í viðmóti.** Ekki nota ←, →, ↑, ↓, ✓, ✗, ✕, ⋮⋮ eða sambærilegt. Notaðu táknin:

| Þörf | Tákn |
|---|---|
| Til baka | `chevronLeft` í `<a class="back">` |
| Áfram, opna, nánar | `chevronRight` |
| Fella saman eða opna | `chevronDown` / `chevronUp` |
| Færa upp eða niður | `arrowUp` / `arrowDown` |
| Komið, samþykkt | `check` |
| Loka, eyða úr lista, nei | `close` |
| Viðvörun, vantar | `alert` |
| Draga til að raða | `grip` |
| Afturkalla / endurgera | `undo` / `redo` |
| Bæta við | `plus` |
| Upplýsingar | `info` |

- **Litur:** tákn er sjálfgefið `--blue`. Í hnöppum og stöðumerkjum tekur það lit textans (`currentColor`), svo það er hvítt í fylltum hnappi, blátt í `ghost` og rautt í `danger`. Í hliðarvalmynd eru tákn `--muted` og `--blue` á völdu atriði.
- **Stærð:** sjálfgefið 1.15em, þ.e. fylgir textanum. Fast 20–24px aðeins í hnöppum sem eru bara tákn (valmynd, myndaskoðari, farsímastika).
- **Aðgengi:** tákn með texta er skraut (`aria-hidden`, sjálfgefið). Hnappur sem er bara tákn fær `aria-label` og `title`, t.d. `<button aria-label="Færa upp"><Icon name="arrowUp" /></button>`.
- **Nýtt tákn:** er bætt við `PATHS` í `icons.tsx` í sama stíl (24×24, aðeins línur, enginn fylltur flötur). Ef það þarf líka í vafrakóða (t.d. `email-builder-client.ts`) er sama slóðin afrituð í `ICON_PATHS` þar.
- Merki samfélagsmiðla (`facebook`, `instagram`, `youtube`, `tiktok`) eru aðeins notuð sem tenglar á viðkomandi miðil.

## Fyrirsagnir

Stærðir eru breytur á `:root` (`--h-page`, `--h-section`, `--h-sub`, `--h-card`). Ný regla vísar í breytuna, aldrei í fasta stærð. Fyrirsögn velst eftir **hlutverki**, ekki eftir því hvaða stærð lítur vel út.

**Opinberi vefurinn** (`site.css`, allar í Archivo 700):

| Hlutverk | Merki | Stærð | Dæmi |
|---|---|---|---|
| Síðutitill | `h1` | `--h-page` = clamp(1.7rem, 4vw, 2.5rem) | „Fréttir“, „Lög og reglugerðir“ |
| Kafli á síðu | `h2` | `--h-section` = 1.45rem | „Fréttir“ og „Framundan“ á forsíðu, „Lög“, „Starfsfólk“, kaflar í efni |
| Undirkafli eða hópur | `h3` (eða `h2` í lista) | `--h-sub` = 1.15rem | mánuðir í mótalista, metaflokkar, ár á keppandasíðu |
| Titill á korti | `h3` | `--h-card` = 1.1rem | fréttakort, línur í fréttalista |
| Smáfyrirsögn | `h4` | 1rem | |

Undantekningar: fyrirsögn á forsíðumynd (`.h2-hero h1`, `.hero-txt h2`) og stóra fréttakortið á forsíðu (`.news-card.big h3`). Smáyfirskrift í hástöfum (t.d. „Eldri fréttir“) er gráir hástafir í `--body`, ekki fyrirsagnarstærð.

**Vefumsjón** (`admin.css`):

| Hlutverk | Merki | Stærð | Letur |
|---|---|---|---|
| Síðutitill | `h1` í `.title-row` | `--h-page` = 2.15rem | Archivo |
| Kafli, spjald, kort | `h2` | `--h-section` = 1.15rem | Archivo |
| Atriði í spjaldi eða lista | `h3` | `--h-sub` = 1rem | Source Sans 3 |
| Titill á korti, ártal í tímalínu, fyrirsögn í staðfestingarglugga | `h2`/`strong` | `--h-card` = 1.1rem | Archivo |
| Smáfyrirsögn | `h4` | .92rem | Source Sans 3 |

Bil: `h2` á síðu er `24px 0 12px` og `h3` er `20px 0 8px`. Í hausum (`.panel-head`, `.camp-card-head`, `.mis-head` o.fl.) er bilið 0 og haus-einingin sér um bilið. Kaflafyrirsögn á vefnum hefur 12px bil niður að efninu.

## Bil og horn

Bil eru tekin úr kvarðanum **4 · 8 · 12 · 16 · 20 · 24 · 32 · 48 px**. Ekki nota gildi utan hans, t.d. 10px, 14px, .6rem eða 1.3em, í nýjum reglum.

| Staður | Bil |
|---|---|
| Milli hnappa (`.btn-row`, `.panel-actions`, `.toolbar`) | 8px |
| Milli reita í `.form-grid` | 16px lóðrétt, 24px lárétt |
| Síunarstika | 12px milli reita, 16px niður að töflu |
| Milli korta eða spjalda í lista (`.mis-item`, `.camp-card`) | 12px |
| Spjald (`.panel`) | 20px innan, 20px á milli |
| Undir síðutitli (`.title-row`) | 16px |
| Kaflar á opinberu síðunni | 32px á milli, 48px milli stórra banda á forsíðu |

Horn:

- Kassar, spjöld, kort, töflur og myndarammar eru með **6px** radíus.
- Hnappar og reitir eru með **4px** radíus.
- Merki og flögur (`.pill`, `.badge`, `.chip`) eru alveg ávöl (99px).
- Valmyndaratriði og táknhnappar í hliðarvalmynd mega hafa eigin radíus, og sömuleiðis valmyndarhnappur og liðir í símavalmynd vefsins (10px).
- Eldri kort á opna vefnum (fréttamyndir, forsíðukort, félagaspjöld) nota `--radius` = 4px. Ný kort nota 6px; eldri einingar færast í 6px þegar þeim er breytt.

## Hnappar

Einn hnappaklasi: `.btn`. Hann er eins á vefnum og í vefumsjón.

| Klasi | Útlit | Notkun |
|---|---|---|
| `.btn` | blár, hvítur texti, 2px rammi, radíus 4px, `8px 16px`, 700 .92rem, minnst 40px hár | aðalaðgerð síðu eða forms: *Vista*, *Senda*, *Skrá frétt* |
| `.btn.ghost` | hvítur, blár texti og rammi | aukaaðgerð: *Hætta við*, *Skoða á vef*, *Breytingasaga* |
| `.btn.small` | `4px 12px`, .85rem, minnst 32px hár (40px undir 720px) | aðgerðir í töflulínum, síunarstikum og listum |
| `.btn.danger` | hvítur, rauður texti og rammi, fyllist við hover | eyðing: *Eyða*, *Fjarlægja* úr skrá |
| `.btn:disabled` | gegnsæi .5 | óvirkur hnappur |

Reglur:

- **Einn aðalhnappur** (fylltur `.btn`) á hverju formi eða spjaldi. Aðrir hnappar við hliðina eru `.btn.ghost`.
- Eyðing er alltaf `.btn.danger`, ekki fylltur rauður hnappur. Hún er ekki notuð sem aðalhnappur.
- Í töflulínum eru allir hnappar `.btn.small`: *Breyta* er `small ghost` og *Eyða* er `small danger`.
- Hnappar í röð fara í `.btn-row` (bil 8px) eða `.panel-actions`.
- Hnappur við hlið reits (t.d. *Hlaða upp* við slóðarreit, *Sía* í síunarstiku) teygist í hæð reitsins. Það er rétt.
- Tengill sem lítur út eins og hnappur er `<a class="btn">`. Hnappur sem lítur út eins og tengill er `<button class="linklike">`.
- Hnappur í formi á opinbera vefnum (`.gf`) er `.btn` og raðast til vinstri.
- Sérhnappar sem má nota: `.btn-hero` (hvítur hnappur ofan á forsíðumynd, sömu stærðir og `.btn`), `.icon-btn` (táknhnappar í valmyndaritli), `.search-go` (stækkunargler sem sendir leitarreit hauss), `.sort-btn` og `.t-sort` (röðun).
- Ekki nota `style="…"` á hnappa og ekki búa til nýja hnappaklasa.

### Hnappar neðst á efnissíðum (fréttir, mót, albúm)

Þrjár gerðir sem eiga að þekkjast í sundur í fljótu bragði:

| Hlutverk | Útlit | Dæmi |
|---|---|---|
| **Aðgerðir** í `.btn-row` | fyrsta aðgerðin er fylltur `.btn`, hinar `.btn.ghost` | *Skráning og nánari upplýsingar* (eða *Boðsbréf og reglugerð* ef enginn skráningartengill er), *Bæta í dagatal* |
| **Deila** í `.share-bar` | `.share-btn`: ávöl flaga, 1px grár rammi, dökkur texti, blátt tákn (Facebook-táknið í bláum hring) | *Facebook*, *Afrita hlekk* |
| **Til baka** í `p.back-row` | `a.back-link`: feitletraður blár texti með ör í ljósbláum hring, enginn rammi | *Allar fréttir*, *Öll mót og viðburðir* |

Deilihnappar og til-baka-tengill nota aldrei `.btn`, svo þeir líti ekki út eins og aðgerðir.

## Reitir í formum

Allir innsláttarreitir (`input`, `select`, `textarea`):

- rammi `1px solid #cdd5e4`, radíus 4px, `padding: 9px 11px`, letur 1rem, þyngd 400, hvítur bakgrunnur;
- við fókus: blár rammi og `outline: 2px rgba(1,39,154,.15)`;
- fyrirsögn feitletruð (700, .92rem) **fyrir ofan** reitinn;
- hjálpartexti `<small class="help">` fyrir neðan.

Uppbygging í vefumsjón:

```html
<div class="form-grid">
  <div class="field">
    <label for="x">Fyrirsögn</label>
    <input id="x" name="x" />
    <small class="help">Hjálpartexti</small>
  </div>
  <div class="field">
    <span class="field-label">Gátreitur</span>
    <label class="check"><input type="checkbox" name="y" /> Texti</label>
  </div>
</div>
```

- `.form-grid` gefur tvo dálka á breiðum skjá og einn í síma. Reitur sem á að ná yfir báða dálka fær `class="field wide"`.
- Gátreitur við hlið annarra reita er í `.field` með `span.field-label` og `label.check`. Þá fær hann sama ramma og hæð (42px) og hinir reitirnir.
- Síunarstikur: `<form class="toolbar filter-bar">` með `<div class="fb-field"><label>…</label><select>…</select></div>`. Reitir þar eru aðeins lægri (`7px 10px`, 40px) og hnappurinn er `.btn.small`.
- Eldri form sem skrifuð eru sem `<label>Texti<input/></label>` þurfa einn af samræmingarklösunum neðst í `admin.css` (`mot-settings`, `mis-form` o.fl.). Ný form nota `.form-grid`.
- Opinber form (umsóknir, skráningar) nota `.grant-form` með `.gf` / `.gf.half`.

### Sérstakir reitir

- **Upphæðir (kr.)**: reitur með `type: 'number', unit: 'kr.'` (og `blankZero` ef 0 þýðir „ekkert“). Hann birtist sem textareitur `.input-unit` með „kr.“ aftast og þúsundapunktum meðan slegið er inn (1000 → 1.000). Vistað sem heiltala. Fyrirsögnin er án einingar („Þátttökugjald“, ekki „Þátttökugjald (kr.)“). Á vefnum er upphæðin birt með `fmtNum()` og „ kr.“: *1.000 kr.*
- **Fellilisti með „Annað“**: síðasti valmöguleikinn er „Annað …“ og opnar textareit (`.other-input`) undir listanum. Notað fyrir íþróttagrein og mótshaldara.
- **Mótshaldari / félag**: einn fellilisti (`type: 'club'`) með *HSK* efst, síðan flokkunum *Nefndir og ráð HSK* og *Aðildarfélög*, og *Annað …* neðst. Ekki hafa sérstakan textareit fyrir sama hlut við hliðina.
- **Félag sem texti** (t.d. félag methafa): `type: 'clubname', other: 'Annað'`. Fellilisti með öllum aðildarfélögum HSK (vistað sem heiti félagsins) og *Annað …* fyrir félag utan HSK. Eldra gildi sem er ekki á listanum birtist undir *Annað*.
- **Nafn einstaklings**: textareitur með `personSearch: true` leitar í einstaklingaskrá HSK og keppendum í úrslitum (`/js/einstaklingar.js`, `/stjorn/einstaklingar.json`). Tillögur birtast sem `.mot-psuggest` undir reitnum; við val fyllist félagafellilistinn (`select[name=club]`) út ef hann er tómur. Aðgangssvæði sem nota leitina þurfa `/einstaklingar.json` í `prefixes` (`src/access.ts`).
- **Nafn inn í ritil** (t.d. Úrslit): `personSearch: true` á `richtext`-reit setur leitarreitinn „Setja inn nafn keppanda“ (`.name-lookup`) fyrir ofan ritilinn. Valið nafn fer inn þar sem bendillinn er, rétt stafsett, og leitarreiturinn tæmist.

- **Skjal í glugga** (fundargerðir og skjöl): skjal með texta (`documents.content`) opnast í `<dialog class="doc-dialog">` á listasíðunni; tengillinn vísar á `/skjal/:id` svo hann virkar án JavaScript og má deila. PDF opnast í sama glugga á breiðum skjá. Frumskjalið er alltaf hægt að sækja (*Sækja frumskjal (Word)*). Í síma fyllir glugginn skjáinn. Sama gildir um þingskjöl á Héraðsþingssíðunni (`assembly_docs.content`, slóðin `/thingskjal/:id`). Notaðu `<DocDialog />` og `<DocLink />` í `src/routes/public.tsx`, ekki ný afbrigði.

### Fellilistar

Sama orðalag alls staðar í vefumsjón og á vefnum:

| Hlutverk | Fyrsti valmöguleiki (`value=""`) | Dæmi |
|---|---|---|
| Valfrjáls reitur í formi | **— Ekkert —** eða lýsing innan strika | *— Ekkert —*, *— Engin úthlutun —*, *— Efsta stig —* |
| Skylt val án sjálfgefins gildis | **Veldu …** eða *Veldu X …* | *Veldu …*, *Veldu albúm …*, *Veldu keppanda …* |
| Sía í `filter-bar` | **Allar / Allir / Öll / Allur** + nafnorð í fleirtölu | *Öll félög*, *Allar greinar*, *Allir flokkar*, *Öll ár* |
| Eigið heiti | **Annað …** síðast í listanum, opnar `.other-input` | íþróttagrein, mótshaldari, félag, stöðuheiti |

- Ekki „Allt“, „Öll“ eða „—“ eitt og sér: segðu alltaf hvað er valið. Síur í `content-types.ts` fá texta í `all` (`{ field: 'event', label: 'Grein', all: 'Allar greinar' }`).
- Þrípunktur með bili á undan: *Veldu …*, *Annað …* (ekki *Annað…*).
- Gildi sem er raunverulegt val má standa eitt (t.d. *HSK (ekkert félag)*, *Gestur (utan HSK)*, *Keppir*).
- Langur listi félaga eða nefnda skiptist í `<optgroup>` (*Nefndir og ráð HSK*, *Aðildarfélög*).

## Töflur

Allar gagnatöflur nota `class="tbl"` (`public/css/tables.css`):

- rammi `1px var(--line)`, radíus 6px;
- haus með bakgrunni `var(--tint)`, letur 600 .85rem, litur `--muted`;
- `padding: 12px`, letur .95rem, lína á milli raða, önnur hver lína ljós (`--row`).

`public/js/tables.js` bætir við röðun og spjaldasýn í síma. `data-no-sort` og `data-no-cards` slökkva á því (t.d. í mótaúrslitum). Töflur í efni (`.prose table`) fá sama útlit í `site.css`. Sérkenni (dálkabreidd o.þ.h.) fara í aukaklasa: `class="tbl mot-res-tbl"`.

**Í vefumsjón** eru töflur án umgjarðar á hvítum fleti: enginn rammi eða radíus, haus án litaflatar í gráum hástöfum (`--fs-xs`, 700, `--muted`) með 2px línu í `--ink` undir. Reglurnar eru neðst í `admin.css` (`.main .tbl`) og gilda sjálfkrafa um allar `.tbl` í vefumsjón.

Undantekningar: prentsíður (mætingarlisti, rásaskrár), töflur í tölvupósti, sem þurfa innbyggða stíla, og úrslit sem lesin voru úr gömlum Word-, Excel- og PDF-skjölum (`.urslit table`). Þau eru breið og þétt (rammi um hvern reit, `4px 8px`) svo þau passi á skjá.

## Aðrar einingar

| Eining | Klasi | Athugasemd |
|---|---|---|
| Fyrirsagnarlína síðu í vefumsjón | `.title-row` með `h1` og hnöppum | aðalhnappurinn hægra megin |
| Rammi vefumsjónar | `AdminLayout` (`src/views/admin.tsx`) | dökkblá valmynd (`--side-bg`) með flokkaheitum í venjulegum stöfum (`--fs-small`, `--side-muted`); valmyndin flettist með síðunni á tölvu og er skúffa í síma; „Minnka valmynd“ neðst; efsta stika (`.topbar`) með leit (`/stjorn/leit`, Ctrl K), *Sýn*, *Skoða vef* og notandavalmynd (Lykilorð, Hjálp, Skrá út). Yfirflokkur síðunnar (`.admin-kicker`) birtist sjálfkrafa fyrir ofan `h1` og blá áherslulína undir henni |
| Yfirlitssíða | `DashHead`, `DashSection`, `Spark`, `MonthBars` (`src/views/dash.tsx`) | haus dagsins (dagsetning, kveðja, staða), númeraðir kaflar „01 Bíður þín“ með sterkri línu undir, stórar tölur með smálínuriti og hliðardálkur |
| Leit í vefumsjón | `src/routes/leit.tsx` | nýr efnisflokkur í vefumsjón fær línu í `SOURCES` svo hann finnist í leitinni |
| Spjald | `.panel` (`.panel.attention` til að vekja athygli) | `.panel-head` og `.panel-actions` |
| Flipar | `nav.subtabs` með `a.on` | |
| Síuflögur | `nav.chips` | |
| Stöðumerki | `.pill` (`.published`, `.pending`, `.rejected`, `.off`) | |
| Upplýsingakassi (Hvenær, Hvar …) | `dl.facts-list` | ein röð ef atriðin eru 6 eða færri; fleiri fá `data-cols="4"` og raðast 4 + 3 svo ekkert atriði standi eitt í línu |
| Sími og netfang | `<Phone value=… />` og `<Email value=… />` úr `src/views/site.tsx` (`a.contact-link`) | alltaf tengill (`tel:` / `mailto:`), blár, feitletraður, undirstrikaður við hover. Með tákni í spjöldum og listum; `plain` þegar fyrirsögnin „Sími“ eða „Netfang“ stendur við. Númer birtast sem *482 1189* (`phoneList()`), aldrei með „s.“ framan við. Fleiri númer hvert í sinni línu. |
| Tegund síðu fyrir ofan heiti | `PageHead` með `kicker` (`p.kind-tag.page-kicker`) | *Mót* gult (`kickerMot`), annars hvítt með bláum texta: *Viðburður*, *Frétt*, *Grein*, *Úrslit*, *Keppandi*, *Aðildarfélag*, *Myndaalbúm* |
| Talning í valmynd | `.badge` | |
| Skilaboð eftir aðgerð | `.flash.ok` / `.flash.err` | |
| Tákn | `<Icon name="…" />` (`src/views/icons.tsx`) | aldrei emoji í viðmóti |
| Leiðbeining í vefumsjón | `details.help-item` í `src/routes/hjalp.tsx` (`/stjorn/hjalp`) | ný aðgerð í vefumsjón fær grein í Hjálp og leiðbeiningar: heiti hnappa nákvæmlega eins og í viðmótinu (`<B>`), skref í `ol`, `who`/`area` svo réttir notendur sjái hana og leitarorð í `keywords` |

## Vistun

Notandinn veit alltaf hvort það sem hann gerði er vistað. Útfært í `public/js/vistun.js` (hlaðið á öllum síðum, `data-vistun="admin"` í vefumsjón og `"public"` á vef) og stílum neðst í `admin.css` og `site.css`. Engin síða smíðar eigin „óvistað“-viðvörun eða stöðutexta.

- **Vista-hnappur** er sjálfgefinn (allt efni og allar stillingar). **Sjálfvirk vistun** aðeins í löngum skjölum (póstritill í Samskiptum), við röðun (draga línur) og þegar eitt val í lista er aðgerð (`data-autosubmit`, sent með `requestSubmit()`). Aldrei bæði á sama formi.
- **Staða vistunar** er alltaf `.save-status` með `data-state`: `dirty` „Óvistaðar breytingar“ (appelsínugulur punktur), `saving` „Vistar…“ (blikkandi punktur), `saved` „Vistað kl. 14:32“ (grænt, `<Icon name="check" />`), `error` „Ekki tókst að vista“ og hvað gerist næst (rautt). Tíminn er klukka vafrans.
- **Form með Vista-hnappi:** staðan bætist sjálfkrafa aftast í `.form-actions`. Við breytingu fær hnappurinn hring (`.is-dirty`); meðan vistað er stendur „Vistar…“ á honum og ekki er hægt að senda tvisvar. Eftir vistun blikkar borðinn efst (`.flash.ok.pop`) og „Vistað.“ verður „Vistað kl. 14:32.“ Löng form (`.edit-form` eða 6+ reitir). Hnappar sem byrja á „Vista“, „Uppfæra“ eða „Birta“ teljast Vista-hnappar fá vistunarröð sem fylgir neðst á skjánum (`.save-bar`).
- **Farið af síðu** með óvistaðar breytingar: vafrinn varar við, á öllum formum með Vista-hnappi. Ekki þegar smellt er á aðra hnappa formsins eða á forskoðun (`data-preview`).
- **Þjónninn** vísar aftur á síðuna eftir vistun (`?m=…`) og skilaboðin segja hvað gerðist þegar það er ekki augljóst.
- **Sjálfvirk vistun** kallar á `Vistun.status(el, state, texti?)`. Formið fær `data-autosave` (eða `data-no-save-status` ef það hefur eigið kerfi, t.d. skráning árangurs í mótakerfi). Aðgerð sem endurhleður síðuna skilur eftir skilaboð með `Vistun.noteAfterReload('5 myndir vistaðar í albúminu kl. 14:32.')`.
- **Form á vef** (umsóknir, skráningar, póstlisti): hnappurinn segir hvað gerist („Senda umsókn“, „Skrá mig“). Meðan sent er stendur „Sendir…“. Vafrinn varar við ef farið er frá útfylltu formi. Staðfesting (`.form-ok` með `<Icon name="check" />`) og villa (`.form-error`) eru færðar í sjónlínu og fá fókus.
- **Úttekt:** `node scripts/vistun-uttekt.cjs scripts/vistun-uttekt.json` á staðbundnum vef smellir á hvern Vista-hnapp án breytinga og fellur ef engin staðfesting birtist, ef „Óvistaðar breytingar“ sést án breytingar eða ef JavaScript-villa kemur upp.

## Sími

Allar síður eiga að virka við 390 px breidd (iPhone) án lárétts skruns.

- **Breiddarmörk:** aðeins 1200 · 980 · 860 · 720 · 520 px (`max-width`). 720 px eru símamörkin. Tvær undantekningar með `min-width` á vefnum: 1560 px (hliðarauglýsingar birtast) og 760 px (föst stjórnstika).
- **Undir 720 px:**
  - form verða einn dálkur (`.form-grid`);
  - textareitir, fellilistar og textasvæði fá 16 px letur svo iOS stækki ekki síðuna;
  - snertifletir (hnappar, `.btn.small`, síðuflettingar, raðhnappar, `label.check`) eru minnst 40 px háir;
  - töflur `.tbl` verða spjöld (`tables.js`) nema `data-no-cards`.
- **Gátreitir:** texti með tengli eða kóða inni í `label.check` fer í `<span>`, annars brotnar hann í sundur í flex-röðinni.
- Breiðar einingar (rásaskrár, ritlar) fá eigin `overflow-x: auto` umbúðir; síðan sjálf skrunar aldrei til hliðar.

## Sannprófun

Áður en ný síða eða eining er gefin út:

1. Keyra `npm run stadall`. Hún finnur hex-liti í CSS utan `:root`, textatákn í viðmótskóða og í `content` í CSS, CSS-breytur sem eru ekki skilgreindar (t.d. `--h-card` í vefumsjón) og frávik í orðalagi (t.d. „+ Bæta við“ og placeholder með „t.d.“ eða „…“). Hún á að skila „Engin frávik“.
2. Keyra `npm run static`. CSS breytist ekki á staðbundna þjóninum fyrr en það hefur verið keyrt.
3. Taka skjáskot af nýju síðunni við hlið eldri síðu af sömu gerð og bera þau saman.
4. Keyra `node scripts/ui-audit.mjs /stjorn 200` (vefumsjón) og `node scripts/ui-audit.mjs / 200` (vefur), með `npx wrangler dev --port 8787` í gangi. Forritið flokkar reiti, töflur, hnappa, fyrirsagnir og bil eftir reiknuðu útliti. Nýr fámennur flokkur bendir á frávik frá staðlinum.
5. Keyra `node scripts/mobile-audit.mjs / 300` og `node scripts/mobile-audit.mjs /stjorn 300`. Hún skoðar síður við 390 px og á að skila „Engin frávik“ (yfirflæði, snertifletir undir 32 px, reitir undir 16 px letri, letur undir 12 px).
6. Opinberar síður: athuga `og:image` (sjá CLAUDE.md).
