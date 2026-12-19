---
name: samskipti
description: Setja upp fjöldapóstkerfi (fréttabréf, póstlista) í vefumsjón eftir fyrirmynd Samskipta á vef HSK. Kubbaritill, tengiliðir, val á viðtakendum, prufupóstur, tímasetning, sending í lotum um Resend eða Postmark, stöðutilkynningar, afskráning og niðurstöður. Nota þegar beðið er um fréttabréf, fjöldapóst, póstlista, „Samskipti“ eða „senda tölvupóst á hópa“ í verkefni, sérstaklega Hono / Cloudflare Workers / D1.
---

# Samskipti: fjöldapóstkerfi

Þessi pakki lýsir fullbúnu fjöldapóstkerfi sem var smíðað og prófað í vef HSK. Hann inniheldur:

- `kerfislysing.md`: hvað kerfið gerir, högun, sendingarferli, öryggi og hvað er HSK-sértækt. **Lestu hana fyrst.**
- `schema.sql`: gagnagrunnsskema (D1/SQLite) í einni migration.
- `kodi/`: frumkóði úr HSK eins og hann var þegar pakkinn var búinn til (fyrirmynd, ekki pakki sem er settur upp óbreyttur).

## Vinnulag

1. **Kynntu þér verkefnið** sem kerfið á að fara í: ramma (Hono, Express, Next …), gagnagrunn, innskráningu, útlit vefumsjónar og hvort til séu einingar (félög, deildir) eða einstaklingaskrá.
2. **Spurðu notandann aðeins um það sem breytir hönnuninni:**
   - hvaða póstþjónustu á að nota (Resend eða Postmark);
   - hverjir eiga að fá póst (hópar og hlutverk);
   - hvort efnisstraumar af vefnum (fréttir, viðburðir) eiga að vera kubbar;
   - hverjir eiga að hafa aðgang.
3. **Byggðu í þessari röð:**
   1. Skema úr `schema.sql`. Fjarlægðu `club_id`, `person_id` og `REFERENCES` sem eiga ekki við.
   2. `kodi/src/email-blocks.ts`: settu merki, liti og leturgerð verkefnisins í stað `HSK_LOGO`, `HSK_BLUE` og `DEFAULT_DESIGN`.
   3. `kodi/src/mail.ts` og `kodi/src/campaigns.ts`: hópar (`Audience`, `resolveAudience`), afskráningartákn, smíði skeyta, biðröð (`queueCampaign`, `processQueue`) og stöðutilkynningar (`handleWebhook`, `fromResendEvent`, `verifyResend`). Lagaðu síur að hópum verkefnisins.
   4. `kodi/src/routes/postur.tsx`: `/afskra` (GET staðfesting, POST afskráir) og webhook-slóðir.
   5. `kodi/src/routes/samskipti.tsx` og `kodi/src/email-builder-client.ts`: viðmót vefumsjónar, tengt við útlit, innskráningu og myndasafn verkefnisins. Búntaðu ritilinn fyrir vafra (esbuild).
   6. Cron á mínútu fresti sem kallar á `processQueue(env)`, og hreinsun `mail_log` eldri en árs.
4. **Haltu þessum eiginleikum óbreyttum.** Þeir eru ástæða þess að kerfið er traust:
   - Lota er tekin frá í einni SQL-aðgerð (`UPDATE … SET claim … RETURNING`), og einkvæmur lykill er á (útsending, netfang). Enginn fær tvo pósta.
   - `Idempotency-Key` er sent til Resend. Postmark-lota sem rofnar er merkt *mistókst* frekar en send aftur.
   - Eftir þrjár hafnanir er lotan merkt *mistókst* og útsendingin fer aftast í röðina.
   - Afskráningartákn er `HMAC-SHA256` með `UNSUBSCRIBE_SECRET`. Afskráning gerist aðeins með POST, og hausarnir `List-Unsubscribe` og `List-Unsubscribe-Post` fylgja hverjum pósti.
   - Ekki er hægt að senda fjöldapóst nema póstþjónusta og `UNSUBSCRIBE_SECRET` séu stillt (`campaignBlocker`).
   - Hart skopp og ruslpóstskvartanir fara í `suppressions`.
   - Ástæður þess að viðtakandi fékk ekki póst eru staðlaðir kóðar. Hrá villuboð eru aldrei notuð til flokkunar.
   - Prufupóstar eru ekki raktir og fá „[Prufa]“ framan við efnislínu.
   - Meginmál kerfispósts er aldrei geymt.
   - Undirskrift stöðutilkynninga frá Resend (Svix) er staðfest, og tímastimpill má ekki vera eldri en 10 mínútur.
   - Sama `email-blocks.ts` teiknar póstinn í ritlinum og við sendingu.
5. **Leynilyklar** (`RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `UNSUBSCRIBE_SECRET`) eru settir af notandanum hjá hýsingaraðila, aldrei í kóða eða git. Leiðbeindu um staðfestingu léns (SPF, DKIM, DMARC) hjá póstþjónustunni, og um webhook-slóðina `https://<vefur>/resend/webhook`.
6. **Prófaðu:**
   1. Í þróunarham (`DEV_LOGIN_LINKS=true`) fer enginn póstur út en allt merkist afhent.
   2. Skrifaðu próf sem búa til útsendingu, senda prufupóst, senda og athuga að hver viðtakandi fái eina línu.
   3. Athugaðu að afskráður tengiliður fái ekki póst og að ógilt webhook fái 403.
   4. Sendu síðan prufupóst á netfang notandans og útsendingu á lítinn hóp.

## Mikilvægt
- Kóðinn í `kodi/` vísar í HSK-sértæka hluti: `clubs`, `persons`, `person_roles`, `users`, `AdminLayout`, `Icon`, `isStaff`, `samskiptiAccess`, `syncPeople`, `hskMedia`, `TINYMCE_VERSION` og töflurnar `news`, `events` og `results`. Kafli 7 í `kerfislysing.md` segir hvað á að koma í staðinn.
- Texti viðmóts er á íslensku. Haltu tungumáli verkefnisins.
- Ekki senda raunverulegan póst á fólk án þess að notandinn hafi staðfest hópinn.
