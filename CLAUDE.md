# Reglur fyrir þetta verkefni

## Deiling á samfélagsmiðlum (Facebook, Messenger o.fl.)

Hver opinber síða verður að sýna mynd þegar henni er deilt. Gættu þess alltaf, líka þegar nýjum síðum eða leiðum er bætt við:

- `render()` í `src/routes/public.tsx` setur `og:image` með **fullri slóð** (`https://…`). Hlutfallsleg slóð (`/media/…`) virkar ekki í Messenger.
- Síða með eigin mynd (frétt, planta, albúm …) sendir hana í `opts.image`. Annars er sjálfgefna deilimyndin `public/img/deila.jpg` (1200 × 630 px) notuð.
- Ekki fjarlægja `og:url`, `og:site_name`, `og:description` eða `twitter:card` úr `Layout` í `src/views/site.tsx`.
- Ef ný síða er búin til utan `render()` þarf hún sömu merki.
- Eftir breytingar: skoða `og:image` í HTML-kóða síðunnar og að myndin svari 200. Facebook geymir gamlar upplýsingar; „Scrape Again“ í Sharing Debugger (developers.facebook.com/tools/debug) sækir þær upp á nýtt.

## Hönnunarstaðall (skylda)

Allar nýjar síður, form, töflur og hnappar, á vefnum og í vefumsjón, fylgja **`docs/stadall.md`**. Lestu hann áður en þú býrð til eða breytir viðmóti. Í stuttu máli:

- **Reitir:** `<div class="form-grid">` > `<div class="field"><label for=…>…</label><input …/><small class="help">…</small></div>`. Gátreitur við hlið reita: `.field` > `span.field-label` + `label.check`. Síunarstikur: `toolbar filter-bar` með `fb-field`.
- **Töflur:** alltaf `class="tbl"`. Sérkenni fara í aukaklasa. `data-no-sort` og `data-no-cards` slökkva á röðun og spjaldasýn.
- **Hnappar:** `.btn` (einn aðalhnappur á hverju formi), `.btn.ghost` (aukaaðgerð), `.btn.small` (í töflum og síum), `.btn.danger` (eyðing). Engir nýir hnappaklasar og engin `style=` á hnappa.
- **Fyrirsagnir:** stærð eftir hlutverki með breytunum `--h-page`, `--h-section`, `--h-sub` og `--h-card`, aldrei föst stærð.
- **Litir:** aðeins breytur (`var(--blue)`, `var(--ok-bg)` …), aldrei hex-gildi í nýjum reglum. `--blue` er HSK-blár (Pantone 286) og `--brand-red` HSK-rauður (Pantone 485, aðeins vörumerki).
- **Sími:** breiddarmörk 1200 · 980 · 860 · 720 · 520 px; undir 720 px eru form einn dálkur, reitir 16 px letur og snertifletir minnst 40 px.
- **Tákn:** aðeins `<Icon name="…" />` úr `src/views/icons.tsx`; engin emoji eða textatákn (←, ✓, ✕ …).
- **Texti:** textastærðir með `--fs-body`, `--fs-label`, `--fs-small` og `--fs-xs`. Orðalag hnappa, leitarreita og skilaboða eftir kaflanum „Texti og orðalag“ (t.d. *Skrá X* fyrir nýtt, *Vista*, *Leita*, *Sækja X (CSV)*, „íslenskar gæsalappir“).
- **Bil og horn:** bil úr kvarðanum 4 · 8 · 12 · 16 · 20 · 24 · 32 · 48 px. Kassar og spjöld 6px radíus, hnappar og reitir 4px.
- Ekki búa til nýja grunnstíla fyrir reiti, töflur eða hnappa. Ef eitthvað vantar fer það í staðalinn (`docs/stadall.md`) og í sameiginlegu CSS-skrárnar.
- **Áður en viðmót er gefið út:** keyra `npm run stadall` og `npm run static`, taka skjáskot við hlið eldri síðu af sömu gerð og keyra `node scripts/ui-audit.mjs` og `node scripts/mobile-audit.mjs` (sjá staðalinn).

## Tímaskráning

Vinnustundir eru skráðar í https://claude.ai/artifact/7A9p43iC6jBcpgngCAci98 (safnið `timar`). Í lok hverrar vinnulotu: bæta við færslu með ArtifactData (`dags`, `klst`, `tegund: "forritun"`, `lysing`, `heimild: "aaetlad"`, `t`), tíminn áætlaður út frá commitum dagsins. Ekki tvískrá dag sem þegar er skráður; uppfæra þá færsluna.

## Opnun á hsk.is

Áður en vefurinn er tengdur léninu hsk.is: fara eftir `docs/opnun-dns.md`. Þar stendur hvaða DNS-færslur breytast og hverjar má aldrei snerta, því pósturinn er hjá Microsoft 365.

## Misræmi í gögnum HSK

Misræmi sem HSK þarf að staðfesta (lög og samþykktir, héraðsmet o.fl.) er skráð á síðunni **Yfirferð gagna** í vefumsjón (`/stjorn/yfirferd`, taflan `misraemi`). Þar merkja starfsmenn hvert atriði *Staðfest*, *Þarf að leiðrétta* (með athugasemd) eða *Lokið*. Nýtt misræmi sem finnst er skráð þar: í vefumsjón („Skrá nýtt misræmi“) eða með migration. Gögnum er ekki breytt á vefnum nema HSK staðfesti; athugaðu stöðu og athugasemdir á síðunni áður en gögnum er breytt. `docs/misraemi-til-skodunar.md` er upphaflegi listinn og er ekki uppfærður lengur.
