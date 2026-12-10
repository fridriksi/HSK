# Gátlisti fyrir sértæk próf

Almenna keyrslan (`roundtrip.mjs`) nær yfir: alla reiti → vistun → endurhleðslu → opinbera síðu → listasíður → eyðingu. Þetta þarf yfirleitt að prófa sérstaklega:

## Efni og birting
- [ ] **Drög / óbirt:** efni í drögum er 404 á vefnum og sést ekki á forsíðu, listum, leit, RSS eða vefkorti (sitemap).
- [ ] **Birtingartími í framtíð:** birtist ekki fyrr en tíminn kemur.
- [ ] **Breyting:** ný fyrirsögn birtist á sömu slóð. Gamla fyrirsögnin er horfin af forsíðu.
- [ ] **Slóð (slug):** búin til úr titli með íslenskum stöfum (á→a, ð→d, þ→th, æ→ae, ö→o). Tveir eins titlar fá ólíkar slóðir.
- [ ] **Tegund / flokkur:** færir efnið á rétta listasíðu (t.d. frétt → grein).
- [ ] **Tengingar:** frétt tengd viðburði sést á síðu viðburðarins og öfugt, albúm tengt frétt, félag tengt frétt.
- [ ] **Gildistími:** styrktaraðili eða auglýsing með „til“-dagsetningu í fortíð hverfur. Falin auglýsing birtist ekki.
- [ ] **Eyðing:** opinber síða verður 404 og efnið hverfur af öllum listum og forsíðu. Skrár sem eru í notkun eyðast ekki.

## Sjálfvirkni í formum
- [ ] Val á tengdu efni fyllir út reiti sjálfkrafa (t.d. mót → heiti, dagsetning, grein í úrslitum).
- [ ] „Annað“ í fellilista opnar textareit og textinn vistast.
- [ ] Talnareitir með einingu vistast sem tala og birtast með þúsundapunktum (2.500 kr.).
- [ ] Endurteknar línur (stjórn, nefnd): bæta við, fjarlægja, röð heldur sér.
- [ ] Upphleðsla: mynd og PDF hlaðast upp, forskoðun birtist, „Fjarlægja“ tæmir reitinn.

## Ritill (TinyMCE o.fl.)
- [ ] Feitletur, skáletur, fyrirsagnir, listar, töflur og tenglar haldast eftir vistun og á vefnum.
- [ ] Hættulegt HTML (`<script>`, `onerror=`) er hreinsað út.
- [ ] Tafla límd úr Excel heldur sér.

## Leit
- [ ] Leit að **fleiri en einu orði** sem standa ekki saman finnur efnið.
- [ ] Leit er óháð há- og lágstöfum, **líka íslenskum** (Á/á, Ð/ð, Ó/ó, Þ/þ, Æ/æ, Ö/ö). SQLite `LIKE`/`lower()` ræður bara við ASCII.
- [ ] Leit í vefumsjón finnur nýtt efni.

## Deiling og lýsigögn
- [ ] `og:image` er **full slóð** (`https://…`) og svarar 200. Hlutfallsleg slóð virkar ekki í Messenger.
- [ ] `og:title`, `og:description` (inngangur), `og:url`, `twitter:card`.
- [ ] RSS (`/rss.xml`), dagatal (`.ics`) og vefkort (`/sitemap.xml`) innihalda nýtt efni.

## Skyndiminni (cache)
- [ ] Nýtt efni sést **strax** á forsíðu og í listum. Skyndiminni í minni (t.d. „5 mínútur“) þarf að ógildast þegar gögn breytast. Prófa: skrá, skoða forsíðu strax, eyða, skoða strax.
- [ ] CSS og JS með útgáfumerki (`?v=…`) svo vafrar sæki nýja útgáfu.

## Aðgangur og hlutverk
- [ ] Notandi með takmarkað hlutverk sér aðeins sín svæði og kemst ekki á slóðir annarra (403/beint á innskráningu).
- [ ] Innsending félags fer í „Bíður samþykktar“. Samþykkt birtir efnið, höfnun sendir ástæðu.
- [ ] Útrunninn aðgangur virkar ekki.
- [ ] Opinberar síður birta engar persónuupplýsingar sem eiga ekki að sjást (kennitölur, heimilisföng).

## Útlit
- [ ] Engar JavaScript-villur í vafra (`page.on('pageerror')`).
- [ ] Sími (390 px): enginn lárétt skrun, snertifletir ≥ 40 px, reitir ≥ 16 px letur.
- [ ] Skjáskot af nýjum síðum borin saman við eldri síður af sömu gerð.

## Breytingasaga og yfirlit
- [ ] Breytingasaga sýnir fyrri útgáfu eftir breytingu og eyðingu.
- [ ] „Nýlegar breytingar“ á yfirliti sýna nýtt efni.
