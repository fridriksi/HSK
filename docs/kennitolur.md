# Kennitölur og einstaklingaskrá

Kennitölur eru notaðar til að tengja sama einstakling á mótum, héraðsþingum og keppandasíðum (og þar með HSK metum),
og svo aldur á mótum sé réttur (5. gr. reglugerðar um héraðsmót HSK í frjálsíþróttum). Heimild: 13. gr. laga
nr. 90/2018, þar sem notkun kennitölu er heimil ef hún á sér málefnalegan tilgang og er nauðsynleg til öruggrar persónugreiningar.

## Hver sér hvað

| Hver | Sér |
|---|---|
| Stjórnendur HSK (hlutverkið stjórnandi) | Kennitölu á síðu einstaklings (Keppendur › einstaklingur › „Sýna kennitölu“). Hver uppfletting er skráð. |
| Ritstjórar og takmörkuð hlutverk | Fæðingardag og hvort kennitala sé skráð. |
| Formenn félaga | Skrá kennitölur á mót og héraðsþing. Eftir vistun sjá þeir aðeins fæðingardag, og aðeins fyrir einstaklinga síns félags. |
| Greinastjórar (tengill á mótsdegi) | Nafn og fæðingarár. |
| Almenningur | Nafn og fæðingarár í úrslitum, eins og áður. Fæðingardagur er ekki birtur. |

## Skráning

- Kennitala er skylda við skráningu á mót. Ef hún er ekki við höndina er nafnið slegið inn og einstaklingurinn valinn úr
  einstaklingaskránni. Ef nafnið finnst þar aðeins einu sinni tengist það sjálfkrafa.
- Erlendir keppendur án kennitölu eru skráðir með fæðingardegi.
- Á kjörbréfi héraðsþings er kjörbréfið vistað þótt kennitölu vanti, en formaður sér hverja vantar.
- Vartala er sannreynd, svo innsláttarvillur stöðvast. Kennitölur félaga (dagur + 40) eru ekki teknar gildar.
- Ekki er hægt að sameina tvo keppendur sem eru með ólíkar kennitölur.

## Geymsla

- Kennitalan er dulkóðuð (AES-GCM) í töflunni `persons`. Til að finna sama einstakling er geymt fingrafar (HMAC-SHA256)
  hennar. Afrit eða útflutningur úr gagnagrunninum sýnir því engar kennitölur.
- Lykillinn er leyndarmálið `KT_KEY` á Cloudflare Worker (minnst 32 stafir), utan gagnagrunnsins.
- **Ef lykillinn glatast er ekki hægt að lesa kennitölurnar aftur.** Fingraförin hætta líka að passa, svo skrá þyrfti kennitölurnar upp á nýtt.

## Áður en vefurinn fer á hsk.is

1. Búa til nýjan lykil sem eigandi vefsins geymir í lykilorðaskrá, t.d. með `openssl rand -base64 36`, og setja hann með
   `npx wrangler secret put KT_KEY`. Lykillinn hefur ekki enn verið settur á prufuvefinn, svo þar er ekki hægt að vista kennitölur fyrr en það er gert.
   Kennitölur á prufuvefnum eru prufugögn og lykillinn þar á ekki að fara áfram á hsk.is.
2. Uppfæra persónuverndarstefnu HSK: tilgangur (aldursflokkar, tenging við met og úrslit, kjörbréf), hverjir sjá og hve lengi gögnin eru geymd.
3. Ákveða hve lengi kennitölur eru geymdar, t.d. hvort þeim sé eytt af einstaklingum sem hafa ekki keppt eða setið þing í tiltekinn árafjölda.

## Tengingar við eldri gögn

- **Leit við skráningu** (mót og kjörbréf) finnur einstaklinga í skránni, keppendur úr úrslitum sem eru ekki enn í skránni og líkt nafn
  (sama föðurnafn og byrjun fornafns, eða sama fornafn og byrjun föðurnafns). Þegar keppandi úr úrslitum er valinn verður til einstaklingur
  tengdur keppandasíðu hans; kennitalan bætist við þegar hún er slegin inn. Á mót þarf samt kennitölu (eða fæðingardag erlendra) svo aldurinn sé réttur.
- **Eldri þingfulltrúar** eru tengdir í einni keyrslu á síðunni *Yfirferð gagna › Óvissar tengingar*: einn með nafnið í félaginu er tengdur,
  enginn með nafnið verður nýr einstaklingur án kennitölu. Annað (fleiri en einn, eða aðeins í öðru félagi) bíður þar sem
  starfsmenn velja „Sami einstaklingur“ eða „Nýr einstaklingur“.
