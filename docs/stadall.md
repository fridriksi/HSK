# Hönnunarstaðall HSK-vefsins

Þessi staðall gildir um **allar** síður, bæði opinbera vefinn (`public/css/site.css`) og vefumsjón (`public/css/admin.css`). Nýjar síður og einingar nota klasana hér að neðan. Ekki búa til nýja stíla fyrir reiti, töflur eða hnappa. Ef eitthvað vantar er frekar bætt við aukaklasa ofan á staðalklasann (t.d. dálkabreidd) en að skrifa nýjan grunnstíl.

## Litir og letur

Breytur á `:root` í báðum CSS-skrám:

| Breyta | Gildi | Notkun |
|---|---|---|
| `--blue` | `#01279a` | aðallitur, hnappar, tenglar |
| `--blue-dark` | `#001b6e` | hover á hnöppum |
| `--danger` | `#c00000` | eyðing og hættuaðgerðir |
| `--ink` | `#16203f` | meginmál |
| `--muted` | `#5b6582` | hjálpartexti, fyrirsagnir í töflum |
| `--line` | `#e3e8f2` | rammar og línur |
| `--tint` | `#f2f5fb` | ljós bakgrunnur (töfluhaus, hover) |
| `--ok` / `--warn` | `#0a7a3e` / `#a15c00` | stöðumerki |

Fyrirsagnir nota `--display` (Archivo) og meginmál `--body` (Source Sans 3). Ekki nota harðkóðaða liti þar sem breyta er til.

## Hnappar

Einn hnappaklasi: `.btn`. Hann er eins á vefnum og í vefumsjón.

| Klasi | Útlit | Notkun |
|---|---|---|
| `.btn` | blár, hvítur texti, 2px rammi, radíus 4px, `9px 16px`, 700 .92rem (≈43px hár) | aðalaðgerð síðu eða forms: *Vista*, *Senda*, *Skrá frétt* |
| `.btn.ghost` | hvítur, blár texti og rammi | aukaaðgerð: *Hætta við*, *Skoða á vef*, *Breytingasaga* |
| `.btn.small` | `6px 12px`, .85rem (≈35px hár) | aðgerðir í töflulínum, síunarstikum og listum |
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
- Sérhnappar sem má nota: `.btn-hero` (hvítur hnappur ofan á forsíðumynd, sömu stærðir og `.btn`), `.icon-btn` (táknhnappar í valmyndaritli), `.sort-btn` og `.t-sort` (röðun).
- Ekki nota `style="…"` á hnappa og ekki búa til nýja hnappaklasa.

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

## Töflur

Allar gagnatöflur nota `class="tbl"` (`public/css/tables.css`):

- rammi `1px var(--line)`, radíus 6px;
- haus með bakgrunni `var(--tint)`, letur 600 .85rem, litur `--muted`;
- `padding: 10px 12px`, lína á milli raða, ljósar oddatölulínur (`#fafbfe`).

`public/js/tables.js` bætir við röðun og spjaldasýn í síma. `data-no-sort` og `data-no-cards` slökkva á því (t.d. í mótaúrslitum). Töflur í efni (`.prose table`) fá sama útlit í `site.css`. Sérkenni (dálkabreidd o.þ.h.) fara í aukaklasa: `class="tbl mot-res-tbl"`.

Undantekningar: prentsíður (mætingarlisti, rásaskrár) og töflur í tölvupósti, sem þurfa innbyggða stíla.

## Aðrar einingar

| Eining | Klasi | Athugasemd |
|---|---|---|
| Fyrirsagnarlína síðu í vefumsjón | `.title-row` með `h1` og hnöppum | aðalhnappurinn hægra megin |
| Spjald | `.panel` (`.panel.attention` til að vekja athygli) | `.panel-head` og `.panel-actions` |
| Flipar | `nav.subtabs` með `a.on` | |
| Síuflögur | `nav.chips` | |
| Stöðumerki | `.pill` (`.published`, `.pending`, `.rejected`, `.off`) | |
| Talning í valmynd | `.badge` | |
| Skilaboð eftir aðgerð | `.flash.ok` / `.flash.err` | |
| Tákn | `<Icon name="…" />` (`src/views/icons.tsx`) | aldrei emoji í viðmóti |

## Sannprófun

Áður en ný síða eða eining er gefin út:

1. Keyra `npm run static`. CSS breytist ekki á staðbundna þjóninum fyrr en það hefur verið keyrt.
2. Taka skjáskot af nýju síðunni við hlið eldri síðu af sömu gerð og bera þau saman.
3. Keyra `node scripts/ui-audit.mjs /stjorn 200` (vefumsjón) og `node scripts/ui-audit.mjs / 200` (vefur), með `npx wrangler dev --port 8787` í gangi. Forritið flokkar reiti, töflur og hnappa eftir reiknuðu útliti. Nýr fámennur flokkur bendir á frávik frá staðlinum.
4. Opinberar síður: athuga `og:image` (sjá CLAUDE.md).
