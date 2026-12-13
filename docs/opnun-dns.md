# DNS við opnun nýja vefsins (hsk.is)

Minnisblað fyrir flutninginn. Útbúið 7. desember 2026. Fara yfir það aftur rétt fyrir opnun, því færslur geta hafa breyst.

## Staðan í dag

| Þjónusta | Hvar | Hvernig vitað |
|---|---|---|
| Póstur (hsk@hsk.is o.fl.) | Microsoft 365 / Exchange Online, gagnaver í Evrópu | Hausar í pósti frá hsk@hsk.is: `outbound.protection.outlook.com`, DKIM `selector1`, SPF/DKIM/DMARC í lagi |
| Gamli vefurinn | Apache 2.4 á Ubuntu, hýsingaraðili óstaðfestur | Hausar frá www.hsk.is |
| DNS / nafnaþjónar | **Óstaðfest.** Fletta upp hsk.is á isnic.is (nafnaþjónar og tæknilegur tengiliður) | |
| Nýi vefurinn | Cloudflare Workers (`hsk-vefur`), D1 og R2 | |
| Allur póstur nýja vefsins (kerfispóstur og fjöldapóstur í Samskiptum) | Resend, nú frá `hsk@myticket.is` til bráðabirgða; stöðutilkynningar á `/resend/webhook` | `wrangler.jsonc` |

## Skref 0: Undirbúningur (1–2 vikum fyrir opnun)

1. Fá **afrit af öllum núverandi DNS-færslum** hsk.is (skjáskot eða útflutning frá þeim sem stjórnar DNS).
2. Fá aðgang að lénsstjórn hjá ISNIC eða þeim sem hýsir DNS.
3. Lækka TTL á `hsk.is` og `www` í 300 sekúndur, svo skiptin gangi hratt og hægt sé að bakka.
4. **Ákveða leið:**
   - **A. Mælt með: flytja nafnaþjóna til Cloudflare** (ókeypis). Workers „Custom Domain“ krefst þess að lénið sé á Cloudflare. Bæta léninu við Cloudflare. Cloudflare les inn núverandi færslur. **Bera þær saman við afritið úr lið 1** og bæta við því sem vantar. Skipta svo um nafnaþjóna hjá ISNIC.
   - B. Halda DNS þar sem það er og nota CNAME á Cloudflare. Þetta er flóknara (krefst Cloudflare for SaaS) og ekki mælt með.

## Skref 1: Færslur sem ALDREI má breyta eða týna (póstur)

Þær verða að vera eins eftir flutninginn. Í leið A eru þær afritaðar yfir á Cloudflare óbreyttar. Gildin skal taka úr afritinu en ekki af þessum lista.

| Nafn | Tegund | Gildi (dæmigert fyrir Microsoft 365, staðfesta úr afriti) | Til hvers |
|---|---|---|---|
| `hsk.is` | MX | `hsk-is.mail.protection.outlook.com` (forgangur 0) | Póstur inn |
| `hsk.is` | TXT | `v=spf1 include:spf.protection.outlook.com -all` | SPF: hverjir mega senda |
| `hsk.is` | TXT | `MS=ms…` | Staðfesting léns hjá Microsoft |
| `autodiscover` | CNAME | `autodiscover.outlook.com` | Outlook-uppsetning |
| `selector1._domainkey` | CNAME | `selector1-hsk-is._domainkey.<tenant>.onmicrosoft.com` | DKIM-undirritun (í notkun) |
| `selector2._domainkey` | CNAME | `selector2-hsk-is._domainkey.<tenant>.onmicrosoft.com` | DKIM, lykill til vara |
| `_dmarc` | TXT | `v=DMARC1; …` | DMARC (stenst í dag) |
| Annað | | Til dæmis `enterpriseregistration`, `lyncdiscover`, `sip`, `_sip._tls` og staðfestingarfærslur fyrir Google, Facebook o.fl. | Halda öllu sem er í afritinu |

**Athugið:** í leið A eiga allar póstfærslur að vera „DNS only“ (grátt ský), aldrei „Proxied“.

## Skref 2: Færslur sem breytast (vefurinn)

| Nafn | Tegund | Í dag | Eftir opnun |
|---|---|---|---|
| `hsk.is` | A (og AAAA?) | IP-tala gamla Apache-þjónsins | **Eytt.** Í staðinn kemur Workers Custom Domain `hsk.is` á workerinn `hsk-vefur` (Cloudflare býr færsluna til sjálft) |
| `www` | A/CNAME | Gamli þjónninn | Workers Custom Domain `www.hsk.is`, sem vísar á `https://hsk.is` (eða öfugt, ákveða aðalslóðina) |
| Aðrar undirslóðir gamla vefsins (ef til) | | Til dæmis `gamli`, `ftp`, `webmail` | Meta hverja fyrir sig. Gott að halda `gamli.hsk.is` á gamla þjóninum í nokkra mánuði til öryggis |

## Skref 3: Nýjar færslur (kerfispóstur nýja vefsins frá @hsk.is)

Til að vefurinn geti sent boðspósta, kvittanir og fréttabréf frá til dæmis `vefur@hsk.is` án þess að lenda í rusli:

1. Bæta `hsk.is` við í Resend (velja svæði `eu-west-1`). Resend gefur upp nákvæm gildi, venjulega:

| Nafn | Tegund | Gildi |
|---|---|---|
| `resend._domainkey` | TXT | DKIM-lykill frá Resend |
| `send` | MX | `feedback-smtp.eu-west-1.amazonses.com` (forgangur 10) |
| `send` | TXT | `v=spf1 include:amazonses.com ~all` |

2. Þetta er á undirléninu `send.hsk.is`, svo **SPF-færsla Microsoft á `hsk.is` helst óbreytt**. Engir árekstrar verða.
3. Ef Postmark verður notað í stað Resend: DKIM TXT `<dagsetning>pm._domainkey` og CNAME `pm-bounces` → `pm.mtasv.net`.

## Skref 4: Stillingar í nýja vefnum við opnun

- `wrangler.jsonc`: setja `SITE_URL` = `https://hsk.is` og `EMAIL_FROM` = netfang á hsk.is (eftir að lénið er staðfest í Resend).
- Google-innskráning: bæta `https://hsk.is/stjorn/google/callback` við leyfðar slóðir í Google Cloud.
- Microsoft-innskráning: bæta `https://hsk.is/stjorn/microsoft/callback` við **Redirect URIs** forritsins í Microsoft Entra (App registrations → Authentication).
- Tilvísanir af gömlum slóðum (`redirects`-taflan) eru þegar til. Prófa nokkrar gamlar slóðir eftir skiptin.
- Deilimyndir (og:image) nota fulla slóð: athuga að þær vísi á `https://hsk.is/…` og svari 200 (sjá CLAUDE.md).
- Facebook Sharing Debugger: „Scrape Again“ á forsíðuna.
- `https://hsk.is/robots.txt` á að leyfa allt nema `/stjorn/` og vísa á `https://hsk.is/sitemap.xml` (prufuvefurinn á workers.dev svarar `Disallow: /`). Senda vefkortið inn í Google Search Console.
- Hreinsun prufugagna: `/stjorn/hreinsun` keyrð **fyrir** opnun.
- **Leyndarmál Workersins** (Cloudflare → Workers → hsk-vefur → Settings → Variables and Secrets; staðfesta með `npx wrangler secret list`, sem sýnir aðeins nöfn):
  - **Eyða** `LOGIN_KEY` (bakdyrainnskráning á `/stjorn/lykill`) og `IMPORT_TOKEN` (innflutningur skráa af gamla vefnum). Þau voru aðeins fyrir uppsetninguna.
  - **Setja** `UNSUBSCRIBE_SECRET` (löng slembiröð) áður en fyrsti fjöldapóstur er sendur. Án hans hafnar vefurinn útsendingum. Ef honum er síðar breytt hætta afskráningartenglar í eldri póstum að virka.
  - **Setja** `KT_KEY` (löng slembiröð) áður en kennitölur eru skráðar, og geyma afrit á öruggum stað. Ef hann týnist er ekki hægt að lesa vistaðar kennitölur.

## Skref 5: Eftir skiptin

1. Senda og taka á móti pósti á hsk@hsk.is. Það verður að virka strax og óbreytt.
2. Athuga í pósthausum að SPF, DKIM og DMARC séu enn „pass“ (bæði fyrir Microsoft og Resend).
3. `https://hsk.is` og `https://www.hsk.is` opna nýja vefinn með gildu SSL.
4. Hækka TTL aftur (til dæmis 3600) þegar allt er stöðugt.
4b. Kveikja á **Bot Fight Mode** (ókeypis) fyrir hsk.is: Cloudflare → hsk.is → Security → Bots → Bot Fight Mode. Það stöðvar mikið af skönnunum áður en þær ná á vefinn. Leyfð vélmenni (Googlebot, Bing, Facebook-deiling) komast áfram. Strax á eftir:
   - senda prufupóst úr Samskiptum og athuga að staða hans uppfærist (vefkrókar Resend á `/resend/webhook` og Postmark á `/postmark/webhook/…`). Á ókeypis áskrift er ekki hægt að undanskilja slóðir frá Bot Fight Mode; ef vefkrókarnir stöðvast þarf að slökkva á því aftur;
   - deila frétt í Facebook Sharing Debugger og athuga að mynd og texti komi fram.
5. Segja gamla hýsingaraðilanum upp **aðeins** eftir nokkrar vikur, og aðeins eftir að efni og skrár hafa verið staðfest flutt.

## Ef eitthvað fer úrskeiðis

- Vefurinn: setja gömlu A-færsluna aftur inn (IP-talan er í afritinu).
- Póstur: bera færslurnar á Cloudflare saman við afritið úr skrefi 0. Næstum alltaf vantar MX, SPF eða DKIM-CNAME.
