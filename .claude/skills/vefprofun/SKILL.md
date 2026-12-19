---
name: vefprofun
description: Ítarleg prófun á vef og vefumsjón (CMS) fram og til baka. Fyllir út alla reiti allra efnistegunda, vistar, opnar aftur og ber saman, athugar að efnið skili sér á opinberar síður og forsíðu, prófar drög, breytingar og eyðingu, og skríður um vefinn eftir brotnum tenglum og myndum. Notið þegar beðið er um að „prófa vefinn ítarlega“, „prófa allt í vefumsjón“, „gá hvort allt skili sér á forsíðuna“, end-to-end/roundtrip/regression test á vefsíðu, eða fyrir útgáfu eða opnun vefs.
---

# Vefprófun: fram og til baka

Markmið: staðfesta að **allt sem er slegið inn í vefumsjón skili sér óbreytt til baka og á vefinn**, og að ekkert sé brotið. Finna raunverulegar villur, ekki bara fá græn próf.

## Öryggi fyrst

- Keyrðu **aðeins á staðbundnum vef** (t.d. `npx wrangler dev`, `npm run dev`) eða sérstökum prófunarvef. Prófin búa til og eyða efni. Aldrei á raunvef nema notandinn biðji skýrt um það (`"allowRemote": true` í stillingum).
- Allt prófunarefni fær einkvæmt merki (`stamp`) í texta og er eytt í lokin. Ef keyrsla stöðvast: leita að merkinu í vefumsjón og eyða.
- Skriðið (`crawl.mjs`) les aðeins (GET) og má keyra á raunvef.
- Engar raunverulegar persónuupplýsingar í prófunargögnum: nota `example.com`-netföng og tilbúin nöfn.

## Vinnulag

1. **Kortleggja vefinn.** Finna allar efnistegundir í vefumsjón (slóð á „nýtt“-form, hvert vistun vísar, opinber slóð, eyðingarhnappur) og hvar efnið á að birtast (forsíða, listasíður, leit, RSS, dagatal). Lesa skilgreiningu efnistegunda ef hún er til (t.d. `content-types.ts`) frekar en að giska.
2. **Hreinsa prófunargögn** úr staðbundnum gagnagrunni frá fyrri keyrslum. Gamalt prófunarefni (t.d. með dagsetningu í framtíð) getur ýtt nýju efni út af forsíðu og valdið fölskum villum.
3. **Almenn keyrsla** með `scripts/roundtrip.mjs` og stillingaskrá (sjá neðar). Hún fyllir alla reiti sjálfkrafa eftir gerð, hleður upp mynd og PDF, vistar, ber saman reit fyrir reit, skoðar opinbera síðu (200, reitir, myndir, `og:image`) og listasíður, og eyðir.
4. **Sértæk próf** fyrir það sem almenna keyrslan nær ekki. Sjá `checklist.md`. Skrifa þau í verkefnið sjálft (t.d. `scripts/roundtrip-test.mjs`) með Playwright, eitt `ok(skilyrði, lýsing)` á hvert atriði, svo hægt sé að endurkeyra.
5. **Skrið** með `scripts/crawl.mjs <slóð>` eftir brotnum síðum, myndum og skjölum.
6. **Rannsaka hvert fall** áður en það er kallað villa: er það villa í vefnum, rangt próf, eða gömul prófunargögn? Laga villur í vefnum, ekki veikja prófið. Endurkeyra þar til allt stenst.
7. **Keyra önnur próf verkefnisins** líka (reykpróf, einingapróf, útlitspróf) svo lagfæringar brjóti ekki annað.
8. **Skýrsla á mannamáli:** hvað var prófað (tafla eftir efnistegund), hvaða villur fundust og hvernig þær voru lagaðar, fjöldi prófa sem standast, og hvað var ekki prófað.

## Stillingaskrá fyrir `roundtrip.mjs`

```jsonc
{
  "base": "http://localhost:8787",
  "login": [                                  // skref; {goto}, {fill:[sel, gildi]}, {click}, {waitForURL}, {waitFor}
    { "goto": "/admin/login" }, { "fill": ["#email", "{ADMIN_EMAIL}"] }, { "fill": ["#password", "{ADMIN_PASSWORD}"] },
    { "click": "button[type=submit]" }, { "waitForURL": "/admin" }
  ],                                          // {NAFN} er lesið úr umhverfisbreytum; aldrei lykilorð í skrána
  "form": "form.edit-form",                   // form efnistegundar
  "save": "button[type=submit]",              // vistunarhnappur (fyrsti sem passar)
  "savedUrl": "/admin/[a-z]+/\\d+",           // regex fyrir slóð eftir vistun
  "idPattern": "/admin/[a-z]+/(\\d+)",        // regex sem nær í auðkenni færslu
  "deletedUrl": "deleted",                    // regex eftir eyðingu
  "confirmOk": "dialog[open] .ok",            // staðfestingargluggi á síðu (valfrjálst; confirm() er samþykkt sjálfkrafa)
  "errorSelector": ".alert-error",            // villuboð eftir vistun = fall
  "checkOgImage": true,                       // og:image með fullri slóð sem svarar 200
  "image": "test/mynd.jpg",                   // valfrjálst; annars 1×1 PNG
  "routeLocal": { "cdn\\.example\\.com/editor/": "node_modules/editor" },  // bera CDN-skrár fram staðbundið
  "blockHosts": ["fonts\\.googleapis\\.com"],
  "ignoreFields": ["status", "slug"],        // reitir sem breytast eðlilega við vistun
  "types": [
    {
      "name": "frettir",
      "new": "/admin/news/new",
      "edit": "/admin/news/{id}",             // valfrjálst; annars slóðin eftir vistun
      "public": "/frett/{slug}",              // {id}, {slug}
      "slugField": "slug",                    // reitur í forminu sem geymir slóð
      "titleField": "title",
      "values": { "published_at": "{today}T08:00", "kind": "frett" },   // föst gildi: {stamp} {today} {week}
      "skip": ["password"],                   // reitir sem ekki á að snerta
      "publicFields": ["title", "body"],      // þessir VERÐA að sjást á opinberu síðunni; aðrir gefa aðeins ábendingu
      "listedOn": ["/", "/frettir"],          // síður þar sem titillinn á að birtast
      "delete": "form.delete button"          // eyðingarhnappur á breytingasíðu
    }
  ]
}
```

Almenn útfylling: texti → `<merki reits> <stamp>`, netfang → `profun.<stamp>@example.com`, slóð → `https://example.com/<stamp>/…`, tala → 42, dagsetning → eftir viku, fellilisti → fyrsti valkostur sem er ekki tómur eða „Annað“, gátreitir hakaðir, ritill (TinyMCE) → texti með fyrirsögn, feitletri, lista og töflu, skráareitir → mynd eða PDF. Dagsetningar sem stýra birtingu (t.d. birtingartími fréttar) þarf að setja í `values`, annars birtist efnið ekki.

Dæmi: `examples/config.example.json` (almennt). Í HSK-verkefninu er líka `examples/hsk.config.json` (Hono + Cloudflare Workers, TinyMCE, innskráning með tengli, staðfestingargluggi á síðu) sem stenst 36 próf.

## Túlkun niðurstaðna

- `✗ … öll gildi haldast` — reitur breyttist við vistun: villa í vistun eða endurhleðslu (t.d. tímabelti, snið talna, ritill sem hreinsar HTML), eða reitur sem á að vera í `ignoreFields`.
- `✗ … birtist á /` — efnið skilar sér ekki á forsíðu: athuga skyndiminni (cache), síur (staða, dagsetning, birtingartími) og röðun. Gömul prófunargögn geta verið orsökin.
- `! … reitir sem sjást ekki` — ábending, ekki fall. Meta hvort reiturinn á að birtast.
- JavaScript-villur í vafra teljast föll.
