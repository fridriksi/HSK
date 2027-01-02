# Samskipti: kerfislýsing

Samskipti er fjöldapóstkerfi innbyggt í vefumsjón. Það sér um tengiliði, hönnun fréttabréfa í kubbaritli, val á viðtakendum, prufupóst, tímasetningu og sendingu í lotum. Niðurstöður hverrar útsendingar sjást (afhent, opnað, smellt, skopp, afskráning), og póstsaga sýnir stakan kerfispóst.

Kerfið var smíðað fyrir vef HSK (Hono JSX á Cloudflare Workers, D1, R2). Þessi lýsing segir hvað kerfið gerir, hvernig það er byggt og hvað þarf að laga þegar það er flutt í annað verkefni.

---

## 1. Hvað kerfið gerir

### Útsendingar
- **Listi útsendinga** með stöðuflipum: *Drög*, *Bíður samþykktar*, *Tímasett*, *Í sendingu*, *Sent* og *Rusl*. Sniðmát eru geymd sem útsendingar með `is_template = 1`.
- **Ritill í fjórum skrefum:**
  1. **Upplýsingar:** efnislína, sendandi, svarnetfang og innra heiti.
  2. **Viðtakendur:** hópar teknir saman; fjöldi viðtakenda og fjöldi sem má senda á uppfærast jafnóðum.
  3. **Hönnun:** kubbaritill.
  4. **Yfirfara og senda:** gátlisti, sýnishorn, prufupóstur og síðan *Senda núna* eða *Tímasetja*.
- **Aðgerðir:**
  - afrita útsendingu;
  - vista sem sniðmát;
  - byrja út frá sniðmáti;
  - hætta við tímasetta útsendingu;
  - eyða (fer í rusl);
  - taka útsendingu yfir (eigandi);
  - **framhaldsútsending** á þá sem opnuðu ekki fyrri póst.
- **Niðurstöður:** fjöldi sendur, afhentur, opnaður og smelltur, með hlutföllum. Einnig:
  - mest smelltu tenglar;
  - listi þeirra sem fengu ekki póst og ástæðan (staðlaður kóði, sjá kafla 4);
  - hverjir afskráðu sig af útsendingunni;
  - viðtakendalisti sem CSV.

### Kubbaritill (eins og MailerLite eða Mailchimp)
- **Kubbar:** haus, fyrirsögn, texti, mynd, hnappur, lína, bil, mynd og texti, samfélagsmiðlar, og þrír **efnisstraumar af vefnum**: *Fréttir*, *Viðburðir og mót* og *Úrslit*. Straumarnir sækja nýjasta efnið eða valið efni úr JSON-endapunktum.
- **Vinnsla kubba:** kubbum er bætt við með smelli eða drætti, þeim raðað og þeir afritaðir. Afturkalla og endurtaka virka. Texti er skrifaður beint í póstinn (TinyMCE innfellt).
- **Hönnun:** bakgrunnslitur, litur efnissvæðis, áherslulitur, textalitur, leturgerð og horn. Einnig forskoðunartexti (preheader).
- **Sniðmát:** Fréttabréf, Tilkynning, Viðburður og Autt.
- **Sama skrá teiknar póstinn í vafranum og á þjóni** (`email-blocks.ts`). Ritillinn sýnir því nákvæmlega það sem fer út.
- **Efnið er geymt sem JSON:** `content_json` = `{ v, preheader, design, blocks[] }`. HTML er búið til við sendingu: töflur og innfelldir stílar sem virka í Outlook og Gmail. Textaútgáfa er búin til samhliða.
- **Fótur** er alltaf neðst: nafn sendanda, tengiliðaupplýsingar, samfélagsmiðlatákn, ástæða sendingar („Þú færð þennan póst því …“) og afskráningartengill.

### Viðtakendur
- **Hópar** (`Audience`, geymt sem JSON í `campaigns.audience`):
  - allir;
  - tiltekin félög;
  - hlutverk (formaður, stjórn, þjálfari …);
  - fólk í stjórnum og nefndum;
  - sveitarfélag eða íþróttagrein félags;
  - nýir tengiliðir síðustu N daga;
  - aldursbil (aðeins tengiliðir með fæðingardag);
  - „fengu útsendingu X en opnuðu ekki“.
- Skilyrði eru tengd með OG. Innan hvers skilyrðis gildir EÐA (t.d. félag A eða félag B).
- **Einn póstur á hvert netfang**, þótt viðkomandi sé í fleiri hópum eða félögum.
- **Sleppt sjálfkrafa**, með ástæðukóða: ekkert netfang, ógilt netfang, hefur afþakkað, óvirkt (hart skopp eða ruslpóstskvörtun).

### Tengiliðir
- Tafla með leit og síum (félag, hlutverk, staða: virkt eða afskráð).
- Skrá einn tengilið, eða **flytja inn úr Excel**: líma línur (dálkar aðskildir með tab eða `;`). Netfang, sími, félag og hlutverk þekkjast sjálfkrafa óháð röð dálka.
- **Sjálfvirk samstilling:** fólk í stjórnum og nefndum (úr einstaklingaskrá) og almennt netfang hvers félags verða tengiliðir. Sá sem hættir í stjórn hverfur af listanum, en handskráðir tengiliðir haldast.
- Afskráðir sjást með dagsetningu og þeirri útsendingu sem þeir afskráðu sig af.

### Póstsaga (kerfispóstur)
- Allur stakur póstur vefsins (innskráningartenglar, tilkynningar, prufupóstar) er skráður í `mail_log` með stöðu: *Sendur*, *Afhentur*, *Opnaður*, *Skoppaði*, *Lokað* eða *Ekki sendur*.
- **Aðeins viðtakandi og efnislína eru geymd**, aldrei meginmál, því þar geta verið innskráningartenglar. Sögunni er eytt eftir eitt ár.
- Smellt á netfang sýnir allan póst sem farið hefur á það. Sían *Öll vandamál* sýnir það sem komst ekki til skila.

### Umferð
- Tenglar á eigin vef í útsendingu fá `utm_source=postur&utm_campaign=<id>` (ekki í prufupóstum). Á umferðarsíðu vefsins sést þá hve margar heimsóknir hver útsending skilaði, án vafrakaka.

---

## 2. Högun

```
Vefumsjón (Hono JSX)              Opinberar slóðir                Cron (á mínútu fresti)
/stjorn/samskipti/…               /afskra (GET staðfesting,        processQueue(env)
  routes/samskipti.tsx              POST afskráir)                    ├ tímasettar útsendingar → queueCampaign
  email-builder-client.ts (vafri) /resend/webhook (Svix-undirritað)   ├ lotur teknar frá (claim)
                                  /postmark/webhook/:lykill           └ sendBatch → Resend / Postmark
          │                                │
          └──────── campaigns.ts ──────────┘   email-blocks.ts (teiknar póst, deilt með vafra)
                    mail.ts (stakur póstur + mail_log)
```

| Skrá | Hlutverk |
|---|---|
| `src/campaigns.ts` | Hópar og viðtakendur, afskráningartákn (HMAC), smíði skeyta, prufupóstur, biðröð, sending í lotum, stöðutilkynningar |
| `src/email-blocks.ts` | Kubbagerðir, hönnun, sniðmát, HTML og texti fyrir póst; notað bæði á þjóni og í vafra |
| `src/email-builder-client.ts` | Kubbaritillinn og skrefin í vafranum (búnt með esbuild í `/js/email-builder.js`) |
| `src/routes/samskipti.tsx` | Allar síður vefumsjónar: listi, ritill, tengiliðir, innflutningur, póstsaga, niðurstöður, JSON fyrir efnisstrauma |
| `src/routes/postur.tsx` | Opinberar slóðir: stöðutilkynningar (webhooks) og afskráning |
| `src/mail.ts` | Stakur póstur (`sendMail`), `mail_log`, `logMailEvent` |
| `src/stats.ts` → `tagCampaignLinks` | UTM-merking tengla |
| `src/people.ts` → `syncPeople` | Samstilling tengiliða úr stjórnum og nefndum (HSK-sértækt) |

### Sendingarferli
1. **Senda núna** (eða tímasett útsending sem komið er að) kallar á `queueCampaign`. Hópurinn er leystur upp í lista og hver viðtakandi settur í `campaign_recipients` sem `queued` eða `skipped` með ástæðu. Einkvæmur lykill (útsending, netfang) og `INSERT OR IGNORE` tryggja að enginn fari tvisvar í biðröð.
2. `processQueue` keyrir strax og síðan á mínútu fresti í cron:
   - **tekur lotu frá** í einni SQL-aðgerð (`UPDATE … SET claim = uuid … RETURNING`), svo tvær keyrslur fá aldrei sömu viðtakendur;
   - sendir lotuna: 100 í hverri Resend-beiðni, 500 í hverri Postmark-beiðni, allt að 4 lotur í hverri keyrslu;
   - notar `Idempotency-Key` hjá Resend (`utsending-<id>-<fyrsta viðtakanda-id>`), svo endurtekin lota sendir ekki aftur.
3. **Villur:**
   - Ef þjónustan hafnar lotu hækkar `attempts`. Eftir þrjár tilraunir er lotan merkt *mistókst* og útsendingin fer aftast svo aðrar komist að.
   - Lota sem var tekin frá en kláraðist ekki (keyrslan rofnaði) er sett aftur í biðröð eftir 15 mínútur hjá Resend. Hjá Postmark er hún merkt *mistókst*, því Postmark hefur enga idempotency-vörn og annars gæti einhver fengið póstinn tvisvar.
4. Þegar enginn er eftir í biðröð fær útsendingin stöðuna `sent`.
5. **Stöðutilkynningar:**
   - Resend: Svix-undirskrift staðfest. Atburðum Resend er breytt í snið Postmark (`fromResendEvent`), svo ein fallaröð (`handleWebhook`) sér um báðar þjónustur.
   - Uppfært: `delivered_at`, `opened_at`, `clicked_at` og `campaign_clicks`.
   - Hart skopp eða ruslpóstskvörtun bætir netfanginu í `suppressions`, svo aldrei er sent á það aftur.

### Afskráning
- Tengillinn er `/afskra?t=<tákn>`. Táknið er `base64url(netfang|útsending).HMAC-SHA256` með `UNSUBSCRIBE_SECRET`. Engin innskráning þarf, og ekki er hægt að falsa tákn fyrir annað netfang.
- **GET sýnir aðeins staðfestingarsíðu. Afskráning gerist með POST**, svo forskoðun tengla í póstforritum (t.d. Outlook Safe Links) afskráir engan.
- Hausarnir `List-Unsubscribe` og `List-Unsubscribe-Post: List-Unsubscribe=One-Click` fylgja hverjum pósti (krafa Gmail og Yahoo um fjöldapóst).
- Afskráning er skráð í `unsubscribes` (helst þótt tengilið sé síðar eytt) og `contacts.unsubscribed_at` er sett.

---

## 3. Gagnalíkan

Sjá `schema.sql` (samantekt allra migrations). Töflur:

| Tafla | Efni |
|---|---|
| `contacts` | Tengiliðir: nafn, netfang, sími, eining (`club_id`), hlutverk (`kind`), uppruni (`source`: handvirkt, innflutningur, stjorn, felag), `unsubscribed_at`, `person_id` |
| `campaigns` | Útsendingar og sniðmát: staða, efnislína, `content_json`, `audience` (JSON), sendandi, tímasetning, fjöldatölur, eigandi |
| `campaign_recipients` | Einn viðtakandi í útsendingu: staða (queued, sent, delivered, failed, skipped), ástæða, `message_id`, tímar, `claim`/`claimed_at`/`attempts` fyrir biðröðina |
| `campaign_clicks` | Hver smellur: útsending, viðtakandi, slóð |
| `suppressions` | Netföng sem aldrei má senda á (hart skopp, kvörtun, handvirkt) |
| `unsubscribes` | Afskráningarsaga |
| `mail_log` | Póstsaga kerfispósts (án meginmáls) |

---

## 4. Ástæðukóðar og stöður

| Kóði | Merking |
|---|---|
| `ekkert_netfang` | Ekkert netfang |
| `ogilt_netfang` | Ógilt netfang |
| `afthakkad` | Hefur afþakkað |
| `ovirkt` | Óvirkt netfang (skopp eða ruslpóstskvörtun) |
| `villa` | Óþekkt villa (hrátt villuboð geymt í `raw_error`, aldrei notað til flokkunar) |

Stöður útsendinga: `drog`, `bidur_samthykktar`, `timasett`, `i_sendingu`, `sent`, `rusl`.

---

## 5. Stillingar og leynilyklar

| Breyta | Til hvers |
|---|---|
| `EMAIL_FROM` | Sendandanetfang (lén staðfest hjá póstþjónustu: SPF, DKIM, DMARC) |
| `RESEND_API_KEY` **eða** `POSTMARK_SERVER_TOKEN` | Póstþjónusta. Postmark gengur fyrir ef báðar eru stilltar. |
| `RESEND_WEBHOOK_SECRET` (`whsec_…`) | Undirskrift stöðutilkynninga frá Resend |
| `POSTMARK_WEBHOOK_KEY`, `POSTMARK_STREAM`, `POSTMARK_BROADCAST_STREAM` | Postmark: leynilykill í slóð og straumar (kerfispóstur og fjöldapóstur) |
| `UNSUBSCRIBE_SECRET` | Lykill afskráningartengla. **Án hans er ekki hægt að senda fjöldapóst** (`campaignBlocker`). |
| `SITE_URL` | Full slóð vefsins (tenglar, afskráning, myndir) |
| `SAMSKIPTI_EMAILS` | Netföng sem sjá Samskipti áður en opnað er fyrir allt starfsfólk |
| `DEV_LOGIN_LINKS=true` | Þróunarhamur: enginn póstur fer út en allt merkist afhent, svo prófa má viðmótið |

Cron: `"triggers": { "crons": ["* * * * *"] }` og `scheduled()` kallar á `processQueue(env)`.

---

## 6. Aðgangur og persónuvernd

- Samskipti er viðbót sem kveikt er á í stillingum (`samskipti_opid`). Áður sjá hana aðeins netföng í `SAMSKIPTI_EMAILS`. Aðeins starfsfólk (admin og editor) hefur aðgang. Aðildarfélög sjá Samskipti aldrei.
- Kóðinn styður enn að félög sendi á eigin tengiliði (`sender_club_id`), og að útsendingar yfir 150 viðtakendum frá félagi bíði samþykktar (`APPROVAL_LIMIT`). Hjá HSK er þetta lokað.
- Prufupóstar eru aldrei rakdir (engin opnun eða smellir) og fá „[Prufa]“ framan við efnislínu.
- Meginmál kerfispósts er ekki geymt. Póstsögu er eytt eftir ár. Hrá villuboð sjást aðeins í niðurstöðum útsendingar.
- Myndir í pósti eru vistaðar í R2 og skráðar í `media-uses` svo þeim sé ekki eytt meðan útsending notar þær.

---

## 7. Flutningur í annað verkefni

**Almennt (má nota óbreytt):**
- `email-blocks.ts`, nema merki og litir HSK (`HSK_LOGO`, `HSK_BLUE`, `DEFAULT_DESIGN`);
- biðröð, sending, stöðutilkynningar og afskráning í `campaigns.ts`;
- `postur.tsx` og `mail.ts`.

**HSK-sértækt og þarf að laga:**
1. **Einingar:** `club_id` og `clubs` (félög með `area` og `sports`). Í öðru verkefni gæti það verið deild, hópur eða ekkert. Einfaldast er að halda `club_id` sem „hópi“ eða fjarlægja hann ásamt síunum `areas` og `sports`.
2. **Hlutverk (`KINDS`):** formaður, stjórn, nefnd, þjálfari … Skiptið út fyrir hlutverk verkefnisins.
3. **Stjórnir, nefndir og aldur:** `person_roles`, `persons` og `syncPeople`. Sleppið þessu ef engin einstaklingaskrá er til.
4. **Efnisstraumar:** `/frettir.json`, `/vidburdir.json` og `/urslit.json` lesa töflurnar `news`, `events` og `results`. Breytið þeim í efni verkefnisins, eða fjarlægið straumkubbana.
5. **Notendur og aðgangur:** `users`, `isStaff`, `samskiptiAccess` og `c.get('user')`. Tengið við innskráningu verkefnisins.
6. **Útlit vefumsjónar:** `AdminLayout`, `Icon`, staðalklasar (`tbl`, `btn`, `form-grid` …) og TinyMCE (`TINYMCE_VERSION`).
7. **Myndir:** `hskMedia.upload` og `pick` í vafranum (R2-upphal og myndasafn).
8. **Texti** er á íslensku. Fótur nefnir HSK („skráð/ur á póstlista HSK“).

**Röð verka við uppsetningu:**
1. `schema.sql` sem migration. Fjarlægið dálka eða töflur sem eiga ekki við.
2. `email-blocks.ts`, `mail.ts`, `campaigns.ts` og `postur.tsx`. Lagið innflutning (`Env`, `all`, `one`, `run`, `getSetting`).
3. `samskipti.tsx` og `email-builder-client.ts`, tengt við útlit og innskráningu verkefnisins. Búntið ritilinn með esbuild.
4. Cron á mínútu fresti sem kallar á `processQueue`.
5. Lén staðfest hjá Resend (eða Postmark), og `EMAIL_FROM`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` og `UNSUBSCRIBE_SECRET` sett sem leynilyklar. Webhook stilltur á `https://<vefur>/resend/webhook` með atburðum delivered, bounced, complained, opened, clicked, failed og suppressed.
6. Prófað með `DEV_LOGIN_LINKS=true`, síðan prufupóstur á eigið netfang og loks útsending á lítinn hóp.
