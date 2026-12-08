# Reglur fyrir þetta verkefni

## Deiling á samfélagsmiðlum (Facebook, Messenger o.fl.)

Hver opinber síða verður að sýna mynd þegar henni er deilt. Gættu þess alltaf, líka þegar nýjum síðum eða leiðum er bætt við:

- `render()` í `src/routes/public.tsx` setur `og:image` með **fullri slóð** (`https://…`). Hlutfallsleg slóð (`/media/…`) virkar ekki í Messenger.
- Síða með eigin mynd (frétt, planta, albúm …) sendir hana í `opts.image`. Annars er sjálfgefna deilimyndin `public/img/deila.jpg` (1200 × 630 px) notuð.
- Ekki fjarlægja `og:url`, `og:site_name`, `og:description` eða `twitter:card` úr `Layout` í `src/views/site.tsx`.
- Ef ný síða er búin til utan `render()` þarf hún sömu merki.
- Eftir breytingar: skoða `og:image` í HTML-kóða síðunnar og að myndin svari 200. Facebook geymir gamlar upplýsingar; „Scrape Again“ í Sharing Debugger (developers.facebook.com/tools/debug) sækir þær upp á nýtt.

## Form í vefumsjón

Allir reitir í vefumsjón eiga að líta eins út: fyrirsögn (feitletruð) fyrir ofan, fullbreiður reitur með sama ramma, og tveir dálkar á breiðum skjá.

- Notaðu `<div class="form-grid">` með `<div class="field"><label for=…>…</label><input …/><small class="help">…</small></div>` (sjá t.d. `src/routes/skil.tsx`).
- Gátreitur við hlið annarra reita: `<div class="field"><span class="field-label">Fyrirsögn</span><label class="check">…</label></div>`. Þá fær hann sömu hæð og ramma og innsláttarreitirnir.
- Síunarstikur: `toolbar filter-bar` með `fb-field`.
- Ef form er skrifað sem `<label>Texti<input/></label>` þarf formið einn af klösunum sem samræma útlitið (`mot-settings`, `mis-form` o.fl. neðst í `public/css/admin.css`). Ekki búa til nýja stíla fyrir reiti.
- Skoðaðu nýtt form á skjáskoti við hlið eldra forms áður en það er gefið út.

## Töflur

Allar gagnatöflur, á vefnum og í vefumsjón, nota `class="tbl"` (`public/css/tables.css`): rammi og ávöl horn, ljós fyrirsagnarlína með litlu gráu letri, línur á milli raða og ljósar oddatölulínur. `public/js/tables.js` bætir við röðun og spjaldasýn í síma; `data-no-sort` og `data-no-cards` slökkva á því (t.d. í mótaúrslitum). Töflur í efni (`.prose table`, t.d. úrslit og lög af gamla vefnum) fá sama útlit í `site.css`. Ekki búa til nýja töflustíla; bættu frekar sérkennum (dálkabreidd o.þ.h.) við `.tbl` með aukaklasa.

## Tímaskráning

Vinnustundir eru skráðar í https://claude.ai/artifact/7A9p43iC6jBcpgngCAci98 (safnið `timar`). Í lok hverrar vinnulotu: bæta við færslu með ArtifactData (`dags`, `klst`, `tegund: "forritun"`, `lysing`, `heimild: "aaetlad"`, `t`), tíminn áætlaður út frá commitum dagsins. Ekki tvískrá dag sem þegar er skráður; uppfæra þá færsluna.

## Opnun á hsk.is

Áður en vefurinn er tengdur léninu hsk.is: fara eftir `docs/opnun-dns.md`. Þar stendur hvaða DNS-færslur breytast og hverjar má aldrei snerta, því pósturinn er hjá Microsoft 365.

## Misræmi í gögnum HSK

Misræmi sem HSK þarf að staðfesta (lög og samþykktir, héraðsmet o.fl.) er skráð á síðunni **Yfirferð gagna** í vefumsjón (`/stjorn/yfirferd`, taflan `misraemi`). Þar merkja starfsmenn hvert atriði *Staðfest*, *Þarf að leiðrétta* (með athugasemd) eða *Lokið*. Nýtt misræmi sem finnst er skráð þar: í vefumsjón („Skrá nýtt misræmi“) eða með migration. Gögnum er ekki breytt á vefnum nema HSK staðfesti; athugaðu stöðu og athugasemdir á síðunni áður en gögnum er breytt. `docs/misraemi-til-skodunar.md` er upphaflegi listinn og er ekki uppfærður lengur.
