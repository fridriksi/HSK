# Reglur fyrir þetta verkefni

## Deiling á samfélagsmiðlum (Facebook, Messenger o.fl.)

Hver opinber síða verður að sýna mynd þegar henni er deilt. Gættu þess alltaf, líka þegar nýjum síðum eða leiðum er bætt við:

- `render()` í `src/routes/public.tsx` setur `og:image` með **fullri slóð** (`https://…`). Hlutfallsleg slóð (`/media/…`) virkar ekki í Messenger.
- Síða með eigin mynd (frétt, planta, albúm …) sendir hana í `opts.image`. Annars er sjálfgefna deilimyndin `public/img/deila.jpg` (1200 × 630 px) notuð.
- Ekki fjarlægja `og:url`, `og:site_name`, `og:description` eða `twitter:card` úr `Layout` í `src/views/site.tsx`.
- Ef ný síða er búin til utan `render()` þarf hún sömu merki.
- Eftir breytingar: skoða `og:image` í HTML-kóða síðunnar og að myndin svari 200. Facebook geymir gamlar upplýsingar; „Scrape Again“ í Sharing Debugger (developers.facebook.com/tools/debug) sækir þær upp á nýtt.

## Tímaskráning

Vinnustundir eru skráðar í https://claude.ai/artifact/7A9p43iC6jBcpgngCAci98 (safnið `timar`). Í lok hverrar vinnulotu: bæta við færslu með ArtifactData (`dags`, `klst`, `tegund: "forritun"`, `lysing`, `heimild: "aaetlad"`, `t`), tíminn áætlaður út frá commitum dagsins. Ekki tvískrá dag sem þegar er skráður; uppfæra þá færsluna.

## Opnun á hsk.is

Áður en vefurinn er tengdur léninu hsk.is: fara eftir `docs/opnun-dns.md`. Þar stendur hvaða DNS-færslur breytast og hverjar má aldrei snerta, því pósturinn er hjá Microsoft 365.

## Misræmi í gögnum HSK

Misræmi sem HSK þarf að staðfesta (lög og samþykktir, héraðsmet o.fl.) er skráð á síðunni **Yfirferð gagna** í vefumsjón (`/stjorn/yfirferd`, taflan `misraemi`). Þar merkja starfsmenn hvert atriði *Staðfest*, *Þarf að leiðrétta* (með athugasemd) eða *Lokið*. Nýtt misræmi sem finnst er skráð þar: í vefumsjón („Skrá nýtt misræmi“) eða með migration. Gögnum er ekki breytt á vefnum nema HSK staðfesti; athugaðu stöðu og athugasemdir á síðunni áður en gögnum er breytt. `docs/misraemi-til-skodunar.md` er upphaflegi listinn og er ekki uppfærður lengur.
