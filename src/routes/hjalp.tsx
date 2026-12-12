// Hjálp og leiðbeiningar í vefumsjón (/stjorn/hjalp): leitanlegar leiðbeiningar um allt sem hægt er að gera.
// Hver notandi sér aðeins það sem á við hann: starfsfólk HSK, aðildarfélög eða hlutverk með afmörkuð svæði.
// Heiti reita og hnappa eru skrifuð nákvæmlega eins og í vefumsjóninni; uppfærðu hér ef þau breytast.
import type { Context, Hono } from 'hono';
import type { Child } from 'hono/jsx';
import { type AppEnv, type User, getSetting } from '../lib';
import { Icon, type IconName } from '../views/icons';

const isStaff = (u: User) => u.role === 'admin' || u.role === 'editor';
type PageFn = (c: Context<AppEnv>, title: string, active: string, body: Child, opts?: { error?: string; status?: number }) => Promise<Response>;

/** staff = starfsfólk HSK, club = aðildarfélög, all = allir */
type Who = 'staff' | 'club' | 'all';
type Article = {
  id: string; title: string; summary: string; who: Who; adminOnly?: boolean;
  /** Svæði (src/access.ts) sem hlutverk þarf til að sjá greinina; tómt = almenn grein */
  area?: string;
  keywords?: string; open?: { href: string; label: string }; body: () => Child;
};
type Group = { id: string; title: string; intro?: string; articles: Article[] };

/** Sími og netfang skrifstofu (úr Forsíða og stillingar), sett við hverja birtingu */
const contact = { phone: '482 1189', email: 'hsk@hsk.is' };

const B = ({ children }: { children?: Child }) => <strong class="ui">{children}</strong>;
const Tip = ({ children }: { children?: Child }) => <div class="help-tip">{children}</div>;
const Warn = ({ children }: { children?: Child }) => <div class="help-warn">{children}</div>;

const GROUPS: Group[] = [
  {
    id: 'byrja', title: 'Að byrja', intro: 'Innskráning, valmyndin og hvernig vistun og birting virka.',
    articles: [
      {
        id: 'innskraning', title: 'Skrá sig inn og út', summary: 'Lykilorð, Google eða Microsoft, og gleymt lykilorð.', who: 'all',
        keywords: 'login innskráning lykilorð gleymt nýtt tengill tölvupóstur útskrá google gmail microsoft outlook office 365',
        body: () => <>
          <ol>
            <li>Farðu á <a href="/stjorn/innskraning">innskráningarsíðuna</a>.</li>
            <li>Skrifaðu <B>Netfang</B> og <B>Lykilorð</B> og smelltu á <B>Skrá inn</B>.</li>
            <li>Eða smelltu á <B>Skrá inn með Google</B> (Gmail og aðrir Google-reikningar) eða <B>Skrá inn með Microsoft</B> (@hsk.is-reikningurinn, Outlook og Teams, eða outlook.com og hotmail.com). Netfang reikningsins verður að vera það sama og þér var boðið með.</li>
          </ol>
          <p><B>Gleymt lykilorð?</B> Smelltu á tengilinn undir lykilorðsreitnum, skrifaðu netfangið og smelltu á <B>Senda tengil</B>. Opnaðu póstinn „Nýtt lykilorð á vef HSK“ og smelltu á tengilinn (gildir í 20 mínútur og aðeins einu sinni). Þá ertu skráð/ur inn og velur nýtt lykilorð undir <B>Minn aðgangur</B>. Sama leið gildir ef þú hefur aldrei sett lykilorð.</p>
          <p>Nýir notendur fá boðspóst með tengli sem gildir í 7 daga og velja lykilorð um leið og þeir skrá sig inn. Innskráning gildir í 30 daga. Til að skrá þig út smellir þú á nafnið þitt efst til hægri og velur <B>Skrá út</B>.</p>
          <Tip>Fékkstu „Innskráningartengillinn er útrunninn eða hefur þegar verið notaður“? Smelltu aftur á <B>Gleymt lykilorð?</B> og fáðu nýjan tengil. Ef netfangið hefur ekki aðgang þarf stjórnandi að bjóða þér inn (sjá „Notendur og aðgangur“).</Tip>
        </>,
      },
      {
        id: 'valmynd', title: 'Valmyndin og hvað hver sér', summary: 'Stjórnandi, ritstjóri, aðildarfélag og hlutverk.', who: 'all',
        keywords: 'valmynd aðgangur hlutverk ritstjóri stjórnandi félagsaðgangur réttindi',
        body: () => <>
          <p>Valmyndin vinstra megin sýnir aðeins það sem þú hefur aðgang að. Á síma opnast hún með hnappnum efst.</p>
          <ul>
            <li><B>Stjórnandi</B> sér allt, getur samþykkt innsent efni og stofnað notendur.</li>
            <li><B>Ritstjóri</B> sér allt nema <B>Notendur</B> og getur ekki samþykkt innsent efni.</li>
            <li><B>Félagsaðgangur</B> (formenn og tengiliðir aðildarfélaga) sendir inn fréttir og viðburði, uppfærir <B>Mitt félag</B> og hleður upp myndum og skjölum félagsins.</li>
            <li><B>Hlutverk</B>, t.d. „Ljósmyndari“, sér aðeins þau svæði sem hakað er við í hlutverkinu.</li>
          </ul>
          <p><B>Skoða vef</B> efst til hægri opnar vefinn í nýjum flipa. Þar sést stika efst með <B>Vefumsjón</B>, <B>Nýtt</B> og tengli til að breyta síðunni sem þú ert á.</p>
        </>,
      },
      {
        id: 'vista-birta', title: 'Vista, birta og drög', summary: 'Munurinn á „Birta“, „Vista sem drög“ og „Taka úr birtingu“.', who: 'all',
        keywords: 'vista birta drög fela taka úr birtingu óbirt staða',
        body: () => <>
          <ul>
            <li><B>Birta</B> vistar og setur efnið strax á vefinn.</li>
            <li><B>Vista sem drög</B> vistar án þess að efnið sjáist á vefnum. Gott ef þú ætlar að klára seinna.</li>
            <li><B>Taka úr birtingu</B> felur birt efni aftur án þess að eyða því.</li>
            <li>Á síðum heitir aðalhnappurinn <B>Birta síðu</B> eða <B>Vista og birta</B>.</li>
          </ul>
          <Warn>Vefumsjónin vistar ekki sjálfkrafa. Vafrinn varar þig við ef þú ferð af síðu með óvistuðum breytingum, en mundu að smella á hnappinn neðst áður en þú lokar.</Warn>
          <p>Staða hvers atriðis sést í listanum: <B>Drög</B>, <B>Bíður samþykktar</B>, <B>Birt</B> eða <B>Hafnað</B>.</p>
        </>,
      },
      {
        id: 'saga', title: 'Breytingasaga og endurheimta eldri útgáfu', summary: 'Sjá hver breytti hverju og sækja eldri útgáfu.', who: 'staff',
        keywords: 'saga breytingasaga endurheimta afturkalla eytt óvart eldri útgáfa',
        body: () => <>
          <ol>
            <li>Opnaðu fréttina, síðuna eða annað atriði og smelltu á <B>Breytingasaga</B>.</li>
            <li>Þar sést hvenær, hver og hvað var gert (Stofnaði, Breytti, Eyddi, Samþykkti …).</li>
            <li>Smelltu á <B>Endurheimta</B> við þá útgáfu sem þú vilt fá aftur. Núverandi útgáfa geymist áfram í sögunni.</li>
          </ol>
          <Tip>Þegar atriði er eytt geymist afrit í breytingasögunni, svo það er hægt að fá það aftur.</Tip>
        </>,
      },
    ],
  },
  {
    id: 'frettir', title: 'Fréttir og greinar',
    articles: [
      {
        id: 'skrifa-frett', title: 'Skrifa frétt', summary: 'Fyrirsögn, mynd, inngangur og texti, og svo birta.', who: 'staff', area: 'frettir',
        keywords: 'frétt fréttir grein skrifa ný frétt forsíðumynd inngangur höfundur', open: { href: '/stjorn/frettir/nytt', label: 'Skrá frétt' },
        body: () => <>
          <ol>
            <li>Farðu í <B>Fréttir og greinar</B> og smelltu á <B>Skrá frétt</B>.</li>
            <li>Skrifaðu <B>Fyrirsögn</B> (skylda) og veldu <B>Tegund</B>: Frétt, Grein eða Aðsend grein.</li>
            <li>Veldu <B>Forsíðumynd</B> með <B>Velja úr myndasafni</B> eða <B>Hlaða upp</B>. Myndin birtist í fréttalistum og þegar fréttinni er deilt á Facebook.</li>
            <li>Skrifaðu stuttan <B>Inngang</B>. Ef hann er tómur er byrjun textans notuð í fréttalistum.</li>
            <li>Skrifaðu fréttina í <B>Texti</B>. Sjá „Ritillinn“ hér fyrir neðan um fyrirsagnir, myndir og töflur.</li>
            <li>Ef fréttin tengist félagi, nefnd, móti eða myndaalbúmi veldu það í <B>Aðildarfélag eða nefnd</B>, <B>Tengt mót / viðburður</B> eða <B>Tengt myndaalbúm</B>. Þá birtist fréttin líka á síðu mótsins.</li>
            <li>Smelltu á <B>Birta</B>, eða <B>Vista sem drög</B> ef þú vilt klára seinna.</li>
          </ol>
          <Tip>Eftir birtingu kemur hnappurinn <B>Skoða á vef</B> efst svo þú getir séð fréttina eins og lesendur sjá hana.</Tip>
        </>,
      },
      {
        id: 'timasetja-frett', title: 'Tímasetja frétt', summary: 'Láta frétt birtast sjálfkrafa á ákveðnum tíma.', who: 'staff', area: 'frettir',
        keywords: 'tímasetja birtingartími seinna framtíð sjálfkrafa',
        body: () => <>
          <ol>
            <li>Skrifaðu fréttina eins og venjulega.</li>
            <li>Settu dagsetningu og klukkutíma í framtíðinni í <B>Birtingartími</B>.</li>
            <li>Smelltu á <B>Birta</B>. Fréttin sést ekki á vefnum fyrr en tíminn kemur.</li>
          </ol>
          <p>Ef <B>Birtingartími</B> er tómur þegar þú birtir er núverandi tími settur.</p>
        </>,
      },
      {
        id: 'senda-frett', title: 'Senda inn frétt eða viðburð frá félagi', summary: 'Aðildarfélög senda efni sem starfsfólk HSK samþykkir.', who: 'club',
        keywords: 'senda inn frétt félag samþykkt viðburður formaður', open: { href: '/stjorn/frettir/nytt', label: 'Senda inn frétt' },
        body: () => <>
          <ol>
            <li>Á <B>Yfirliti</B> smellir þú á <B>Senda inn frétt</B> eða <B>Senda inn viðburð</B>.</li>
            <li>Fylltu út reitina. Félagið þitt er valið sjálfkrafa.</li>
            <li>Smelltu á <B>Senda til samþykktar</B>. Starfsfólk HSK fær tilkynningu og fer yfir efnið.</li>
          </ol>
          <p>Þú færð tölvupóst þegar efnið er birt, eða ef því er hafnað. Þá sérðu <B>Athugasemd frá HSK</B>, getur lagað og sent aftur. Staðan sést í töflunni <B>Innsent efni</B> á Yfirliti.</p>
          <Tip>Eftir birtingu getur félagið ekki breytt efninu. Hafðu samband við skrifstofu HSK ef breyta þarf einhverju.</Tip>
        </>,
      },
      {
        id: 'samthykkja', title: 'Samþykkja eða hafna innsendu efni', summary: 'Fréttir og viðburðir frá aðildarfélögum.', who: 'staff', adminOnly: true,
        keywords: 'samþykkja hafna innsent efni bíður samþykktar félag',
        body: () => <>
          <ol>
            <li>Efni sem bíður sést á <B>Yfirliti</B> undir <B>Bíður samþykktar</B> (talan er líka við Yfirlit í valmyndinni).</li>
            <li>Opnaðu atriðið, lagaðu ef þarf og vistaðu.</li>
            <li>Smelltu á <B>Samþykkja og birta</B>, eða skrifaðu <B>Ástæða (send til sendanda)</B> og smelltu á <B>Hafna</B>.</li>
          </ol>
          <p>Sendandinn fær tölvupóst í báðum tilvikum. Aðeins stjórnendur geta samþykkt.</p>
        </>,
      },
    ],
  },
  {
    id: 'sidur', title: 'Síður og valmynd', intro: 'Allar síður vefsins sem eru ekki fréttir, mót eða úrslit.',
    articles: [
      {
        id: 'ny-sida', title: 'Búa til nýja síðu eða undirsíðu', summary: 'Velja tegund, titil, yfirsíðu og hvort hún sé í valmynd.', who: 'staff', area: 'sidur',
        keywords: 'ný síða undirsíða búa til síðu stofna slóð yfirsíða', open: { href: '/stjorn/sidur', label: 'Opna Síður og valmynd' },
        body: () => <>
          <ol>
            <li>Farðu í <B>Síður og valmynd</B>.</li>
            <li>Fyrir undirsíðu smellir þú á <B>Bæta við undirsíðu</B> í línu yfirsíðunnar. Fyrir síðu á efsta stigi smellir þú á <B>Skrá síðu</B>.</li>
            <li>Veldu tegund: <B>Venjuleg síða</B> dugar oftast. Aðrar tegundir eru t.d. <B>Skráningarform</B>, <B>Kaflar í felligluggum</B> og <B>Fréttalisti</B>.</li>
            <li>Skrifaðu <B>Titil</B>. <B>Slóð</B> verður til sjálfkrafa úr titlinum (aðeins litlir stafir, tölur og bandstrik).</li>
            <li>Athugaðu að rétt <B>Yfirsíða</B> sé valin og hakaðu í <B>Sýna í valmynd</B> ef síðan á að sjást í valmyndinni.</li>
            <li>Skrifaðu efnið í <B>Texti</B> og smelltu á <B>Birta síðu</B>.</li>
          </ol>
          <Tip>Síður á efsta stigi sem eru „í valmynd“ mynda aðalvalmynd vefsins og undirsíður þeirra birtast sem flipar.</Tip>
        </>,
      },
      {
        id: 'laga-sidu', title: 'Laga texta á síðu', summary: 'Finna síðuna og breyta efninu.', who: 'staff', area: 'sidur',
        keywords: 'laga síðu breyta síðu texti villa leiðrétta uppfæra',
        body: () => <>
          <p>Fljótlegast er að fara á síðuna á vefnum og smella á <B>Breyta síðu</B> í stikunni efst. Annars:</p>
          <ol>
            <li>Farðu í <B>Síður og valmynd</B> og smelltu á heiti síðunnar. Undirsíður í felligluggum sjást með <B>Sýna kafla</B>.</li>
            <li>Breyttu textanum í <B>Texti</B>.</li>
            <li>Smelltu á <B>Vista og birta</B> og svo <B>Skoða á vef</B> til að sjá útkomuna.</li>
          </ol>
          <Tip>Ef þú gerir mistök getur þú sótt eldri útgáfu í <B>Breytingasaga</B>.</Tip>
        </>,
      },
      {
        id: 'rod-sidna', title: 'Röð síðna, fela síðu og eyða', summary: 'Færa upp og niður, taka úr valmynd eða eyða síðu.', who: 'staff', area: 'sidur',
        keywords: 'röð færa upp niður fela síðu eyða síðu valmynd falin slóð breyta',
        body: () => <>
          <ul>
            <li><B>Röð:</B> notaðu örvarnar <B>Færa upp</B> og <B>Færa niður</B> í listanum.</li>
            <li><B>Taka úr valmynd:</B> taktu hakið úr <B>Sýna í valmynd</B>. Síðan er áfram til á slóðinni sinni.</li>
            <li><B>Fela síðu alveg:</B> smelltu á <B>Vista sem drög</B>.</li>
            <li><B>Eyða:</B> <B>Eyða síðu</B> neðst. Undirsíður færast þá á efsta stig.</li>
          </ul>
          <p>Ef slóð síðu er breytt fylgja undirsíðurnar með og gamla slóðin vísar sjálfkrafa á þá nýju.</p>
        </>,
      },
      {
        id: 'efnislisti', title: 'Sýna fréttir, mót eða skjöl á síðu', summary: 'Reiturinn „Efnislisti á síðunni“.', who: 'staff', area: 'sidur',
        keywords: 'efnislisti eining fréttalisti mót úrslit skjöl myndasöfn félög undirsíður module',
        body: () => <>
          <p>Í <B>Efnislisti á síðunni</B> velur þú hvað birtist fyrir neðan texta síðunnar, t.d.:</p>
          <ul>
            <li><B>Fréttalisti</B>, <B>Greinar</B>, <B>Mót og viðburðir</B>, <B>Úrslit</B>, <B>HSK met</B></li>
            <li><B>Aðildarfélög</B>, <B>Stjórn og nefndir</B>, <B>Fundargerðir og skjöl</B>, <B>Myndasöfn</B>, <B>Styrktaraðilar</B></li>
            <li><B>Listi yfir undirsíður</B> eða <B>Undirsíður á einni síðu, hver í felliglugga</B></li>
            <li><B>Skráningarform</B>, <B>Umsóknarform Verkefnasjóðs</B> og <B>Héraðsþing</B></li>
          </ul>
          <p>Efnið í listanum kemur sjálfkrafa úr viðkomandi hluta vefumsjónarinnar, svo síðan uppfærist þegar t.d. ný frétt er birt.</p>
        </>,
      },
      {
        id: 'skraningarform', title: 'Búa til skráningarform', summary: 'Form á vefnum þar sem fólk skráir sig.', who: 'staff', area: 'sidur',
        keywords: 'skráningarform form skráning reitir þátttakendur csv',
        body: () => <>
          <ol>
            <li>Í <B>Síður og valmynd</B> smellir þú á <B>Skrá síðu</B> og velur <B>Skráningarform</B>.</li>
            <li>Gefðu síðunni titil, skrifaðu kynningartexta og vistaðu.</li>
            <li>Smelltu á <B>Reitir og stillingar formsins</B>. Bættu við reitum með <B>Bæta við reit</B> (heiti, tegund, skylda, hjálpartexti).</li>
            <li>Stilltu <B>Opið fyrir skráningu</B>, <B>Síðasti skráningardagur</B>, <B>Hámarksfjöldi skráninga</B> og hver fær tilkynningu um skráningar.</li>
            <li>Smelltu á <B>Vista form</B>.</li>
          </ol>
          <p>Skráningar sjást undir <B>Skoða skráningar</B> og má sækja með <B>Sækja skráningar (CSV)</B>.</p>
        </>,
      },
    ],
  },
  {
    id: 'ritill', title: 'Ritillinn', intro: 'Textareiturinn sem er notaður í fréttum, síðum, úrslitum og víðar.',
    articles: [
      {
        id: 'ritill-grunnur', title: 'Fyrirsagnir, feitletur og listar', summary: 'Hnapparnir í ritlinum.', who: 'all',
        keywords: 'ritill fyrirsögn feitletur skáletur listi punktalisti númeraður tilvitnun hreinsa snið',
        body: () => <>
          <ul>
            <li>Fyrsti fellilistinn velur <B>Málsgrein</B>, <B>Fyrirsögn</B>, <B>Undirfyrirsögn</B> eða <B>Smáfyrirsögn</B>. Notaðu fyrirsagnir til að skipta löngum texta í kafla.</li>
            <li>Feitletur og skáletur, punktalisti og númeraður listi, tilvitnun og jöfnun.</li>
            <li>Hnappurinn til að hreinsa snið fjarlægir lit og letur sem fylgdi texta sem var afritaður úr Word eða tölvupósti.</li>
          </ul>
          <Tip>Afritaðu helst texta úr Word sem hreinan texta, eða hreinsaðu sniðið á eftir. Þá lítur hann eins út og annar texti á vefnum.</Tip>
        </>,
      },
      {
        id: 'ritill-tenglar', title: 'Tenglar og tenglalisti', summary: 'Tengja á aðra síðu, skjal eða netfang.', who: 'all',
        keywords: 'tengill hlekkur link tenglalisti skjal pdf netfang',
        body: () => <>
          <ol>
            <li>Veldu textann sem á að verða tengill og smelltu á tengilhnappinn.</li>
            <li>Skrifaðu slóðina, eða smelltu á möppuna til að velja skjal úr <B>Myndir og skjöl</B>.</li>
          </ol>
          <p>Hnappurinn <B>Tenglalisti</B> breytir punktalista með tenglum í snyrtilegan tenglalista, t.d. fyrir lista af skjölum.</p>
        </>,
      },
      {
        id: 'ritill-myndir', title: 'Setja mynd inn í texta', summary: 'Úr myndasafni, með upphleðslu eða líma inn.', who: 'all',
        keywords: 'mynd setja inn mynd myndasafn líma upphleðsla texti',
        body: () => <>
          <ol>
            <li>Settu bendilinn þar sem myndin á að koma og smelltu á myndahnappinn.</li>
            <li>Smelltu á möppuna til að opna <B>Velja úr myndasafni</B>. Þar getur þú leitað eða valið <B>Hlaða upp nýrri</B>.</li>
            <li>Skrifaðu stutta lýsingu á myndinni (fyrir skjálesara) og staðfestu.</li>
          </ol>
          <p>Þú getur líka límt mynd beint inn í textann. Hún er þá hlaðin upp sjálfkrafa.</p>
        </>,
      },
      {
        id: 'ritill-toflur', title: 'Töflur og Excel', summary: 'Búa til töflu eða líma inn úr Excel.', who: 'all',
        keywords: 'tafla töflur excel líma dálkar raðir',
        body: () => <>
          <p>Auðveldast er að afrita töfluna úr Excel og líma beint inn í ritilinn. Annars smellir þú á töfluhnappinn og velur fjölda raða og dálka.</p>
          <p>Töflur verða sjálfkrafa jafnbreiðar textanum og raðast í spjöld á síma.</p>
        </>,
      },
      {
        id: 'ritill-myndband', title: 'Myndband af YouTube eða Facebook', summary: 'Fella myndband inn í texta.', who: 'all',
        keywords: 'myndband youtube video facebook fella inn media',
        body: () => <>
          <ol>
            <li>Afritaðu slóð myndbandsins (t.d. af YouTube).</li>
            <li>Smelltu á miðlahnappinn í ritlinum og límdu slóðina.</li>
          </ol>
        </>,
      },
      {
        id: 'ritill-keppandi', title: 'Tengja nafn keppanda', summary: 'Nafn í texta vísar á síðu keppandans.', who: 'staff',
        keywords: 'keppandi tengja keppanda nafn keppandasíða úrslit',
        body: () => <>
          <p>Veldu nafnið í textanum og smelltu á <B>Tengja keppanda</B>. Veldu réttan keppanda og nafnið verður tengill á keppandasíðuna.</p>
          <p>Í úrslitum er líka reiturinn <B>Setja inn nafn keppanda</B> fyrir ofan ritilinn. Þar leitar þú að nafni og það er sett inn rétt stafsett þar sem bendillinn er.</p>
        </>,
      },
    ],
  },
  {
    id: 'skrar', title: 'Myndir og skjöl',
    articles: [
      {
        id: 'hlada-upp', title: 'Hlaða upp myndum og skjölum', summary: 'Draga skrár inn eða velja þær.', who: 'all', area: 'skrar',
        keywords: 'hlaða upp mynd skjal pdf upphleðsla stærð mb myndasafn', open: { href: '/stjorn/skrar', label: 'Opna Myndir og skjöl' },
        body: () => <>
          <ol>
            <li>Farðu í <B>Myndir og skjöl</B>.</li>
            <li>Dragðu skrár inn á svæðið efst, eða smelltu til að velja þær. Hægt er að velja margar í einu.</li>
            <li>Smelltu á <B>Afrita slóð</B> við skrána ef þú þarft slóðina hennar.</li>
          </ol>
          <p>Leyfðar eru myndir (jpg, png, gif, webp, svg), PDF, Word, Excel og PowerPoint, mest 25 MB hver skrá. Stórar myndir eru minnkaðar sjálfkrafa.</p>
          <Tip>Oftast þarf ekki að fara hingað fyrst: <B>Hlaða upp</B> við myndareit og myndahnappurinn í ritlinum setja skrána beint í safnið.</Tip>
        </>,
      },
      {
        id: 'eyda-skra', title: 'Eyða mynd eða skjali', summary: 'Og af hverju það gengur stundum ekki.', who: 'all', area: 'skrar',
        keywords: 'eyða mynd eyða skjali notuð get ekki eytt',
        body: () => <>
          <p>Smelltu á <B>Eyða</B> við skrána, eða hakaðu við fleiri og smelltu á <B>Eyða völdum skrám</B>.</p>
          <p>Ef skráin er notuð einhvers staðar á vefnum (síðu, frétt, félagi …) er ekki hægt að eyða henni. Skilaboðin segja hvar hún er notuð. Fjarlægðu hana þaðan fyrst.</p>
        </>,
      },
      {
        id: 'myndasofn', title: 'Myndasafn (albúm)', summary: 'Búa til albúm, hlaða inn myndum og raða.', who: 'staff', area: 'myndasofn',
        keywords: 'myndasafn albúm myndir myndatexti röð ljósmyndir', open: { href: '/stjorn/myndasofn/nytt', label: 'Skrá albúm' },
        body: () => <>
          <ol>
            <li>Í <B>Myndasöfn</B> skráir þú nýtt albúm með <B>Heiti</B> og <B>Dagsetningu</B>, og tengir við mót ef við á.</li>
            <li>Vistaðu. Þá birtist svæðið <B>Myndir í albúminu</B>.</li>
            <li>Dragðu myndirnar inn. Þær minnka sjálfkrafa.</li>
            <li>Skrifaðu <B>Myndatexta</B>, dragðu myndir til að breyta röð og smelltu á <B>Vista myndatexta og röð</B>.</li>
          </ol>
          <p>Albúm án mynda sést ekki á vefnum fyrr en mynd er komin í það. Sama gildir um úrslit án töflu, skjals og texta og skjöl án skráar og texta.</p>
          <p>Ef engin <B>Forsíðumynd</B> er valin er fyrsta myndin notuð. Myndir má færa í annað albúm með <B>Færa myndir í annað albúm</B>.</p>
        </>,
      },
    ],
  },
  {
    id: 'mot', title: 'Mót og úrslit',
    articles: [
      {
        id: 'skra-mot', title: 'Skrá mót eða viðburð', summary: 'Birtist í Mót og viðburðir og á forsíðu.', who: 'all', area: 'vidburdir',
        keywords: 'mót viðburður skrá mót dagskrá dagatal skráningarfrestur boðsbréf', open: { href: '/stjorn/vidburdir/nytt', label: 'Skrá mót eða viðburð' },
        body: () => <>
          <ol>
            <li>Farðu í <B>Mót og viðburðir</B> og skráðu nýtt.</li>
            <li>Fylltu út <B>Heiti</B>, <B>Tegund</B> (Mót eða Viðburður), <B>Íþróttagrein</B>, <B>Hefst</B> og <B>Lýkur</B>, og <B>Staðsetning</B>.</li>
            <li>Bættu við <B>Skráningarfrestur</B>, <B>Tengill á skráningu eða nánari upplýsingar</B>, <B>Þátttökugjald</B>, mynd og <B>Boðsbréf / reglugerð (PDF)</B> ef við á.</li>
            <li>Smelltu á <B>Birta</B> (aðildarfélög smella á <B>Senda til samþykktar</B>).</li>
          </ol>
        </>,
      },
      {
        id: 'urslit', title: 'Setja inn úrslit', summary: 'Úr Excel eða texta, með tengingu við keppendur.', who: 'staff', area: 'urslit',
        keywords: 'úrslit setja inn úrslit excel pdf keppendur mót', open: { href: '/stjorn/urslit/nytt', label: 'Skrá úrslit' },
        body: () => <>
          <ol>
            <li>Farðu í <B>Úrslit</B> og skráðu ný úrslit.</li>
            <li>Veldu mótið í <B>Mót úr „Mót og viðburðir“</B>. Þá fyllast heiti, dagsetning og grein út sjálfkrafa.</li>
            <li>Afritaðu úrslitatöfluna úr Excel og límdu hana í <B>Úrslit</B>.</li>
            <li>Notaðu <B>Setja inn nafn keppanda</B> þegar nöfn eru skrifuð inn handvirkt, svo þau séu rétt stafsett og tengist keppandasíðum.</li>
            <li>Bættu við <B>Úrslit sem PDF</B> ef til er og smelltu á <B>Birta</B>.</li>
          </ol>
          <p>Eftir vistun sést <B>Keppendur og lið úr úrslitunum</B>: þar má sjá hvaða nöfn og félög voru lesin úr töflunni.</p>
          <Warn>Kennitölur eru fjarlægðar sjálfkrafa úr úrslitum, en settu þær helst aldrei inn.</Warn>
        </>,
      },
      {
        id: 'met', title: 'Skrá nýtt HSK met', summary: 'Eitt met í einu eða heil metaskrá úr Excel.', who: 'staff', area: 'met',
        keywords: 'met hsk met nýtt met metaskrá excel grein árangur', open: { href: '/stjorn/ny-met', label: 'Opna HSK met' },
        body: () => <>
          <ol>
            <li>Í <B>HSK met</B> smellir þú á <B>Skrá nýtt met</B>.</li>
            <li>Veldu <B>Grein</B>, skrifaðu <B>Árangur</B> og leitaðu að <B>Nafni</B> keppanda. Veldu <B>Flokk</B>, <B>Aldursflokk</B> og hvenær <B>Met sett</B>. Ef grein eða aldursflokkur er ekki á listanum velur þú <B>Annað</B> neðst og skrifar heitið.</li>
            <li>Formið sýnir <B>Gilt met núna</B>, svo þú sérð strax hvort nýja metið bætir það.</li>
            <li>Vistaðu.</li>
          </ol>
          <p>Heilar metaskrár eru undir flipanum <B>Metaskrár (Excel)</B>: hlaðið er upp .xlsx-skrá og hún birtist sem tafla á vefnum.</p>
        </>,
      },
      {
        id: 'innlestur', title: 'Lesa inn mörg met eða einstaklinga úr Excel', summary: 'Heil tafla í einu úr .xlsx- eða CSV-skrá.', who: 'staff', area: 'met',
        keywords: 'innlestur lesa inn excel csv xlsx mörg met margir einstaklingar sniðmát tafla flytja inn', open: { href: '/stjorn/einstaklingar/innlestur', label: 'Opna innlestur einstaklinga' },
        body: () => <>
          <ol>
            <li>Smelltu á <B>Lesa inn úr Excel</B> efst í <B>Einstaklingaskrá</B> eða <B>HSK met</B>.</li>
            <li>Veldu skrá (.xlsx eða .csv). Hver lína er einn einstaklingur eða eitt met og fyrsta línan á að vera fyrirsagnir. <B>Sækja sniðmát (CSV)</B> gefur tóma töflu með réttum dálkum.</li>
            <li>Fyrir hvern dálk í skránni velur þú reit, t.d. <B>Netfang</B> eða <B>Árangur</B>. Algeng heiti (Nafn, Netfang, GSM, Grein, Dagsetning …) eru pöruð sjálfkrafa. <B>Sleppa</B> þýðir að dálkurinn er ekki lesinn.</li>
            <li><B>Skoða innlestur</B> sýnir hverja línu sem <B>Nýtt</B>, <B>Uppfært</B>, <B>Óbreytt</B> eða <B>Villa</B> með skýringu. Ekkert er vistað enn.</li>
            <li><B>Lesa inn</B> vistar allt nema línur með villu. Lagaðu þær í skránni og lestu hana inn aftur; það sem þegar er komið inn tvískráist ekki.</li>
          </ol>
          <p><B>Einstaklingar</B> eru bornir saman við skrána eftir kennitölu, svo netfangi og loks nafni. Finnist einstaklingur fá netfang, sími, heimilisfang og félag gildin úr skránni, en tómur reitur eyðir engu og athugasemd bætist við þær sem fyrir eru. Ef tveir heita sama nafni þarf kennitölu eða netfang í skránni. Félag má skrifa stytt, t.d. „Umf. Selfoss“.</p>
          <p><B>Met</B> sem eru þegar skráð (sama grein, árangur og nafn) eru ekki skráð aftur. Dagsetning má vera 14.6.2026 eða 2026-06-14. Ef enginn dálkur er fyrir flokk gildir flokkurinn sem valinn er fyrir alla skrána, t.d. <B>Utanhúss</B>.</p>
        </>,
      },
      {
        id: 'keppendur', title: 'Laga keppanda eða sameina tvítekin nöfn', summary: 'Sama manneskja með tvær nafnamyndir.', who: 'staff', area: 'keppendur',
        keywords: 'keppandi sameina tvískráning nafn leiðrétting félag keppandasíða',
        body: () => <>
          <ul>
            <li>Í <B>Keppendur</B> finnur þú keppandann og opnar síðu hans.</li>
            <li><B>Sameina við annan keppanda</B> sameinar tvær nafnamyndir sömu manneskju. Það má taka til baka.</li>
            <li>Undir <B>Upplýsingar á keppandasíðunni</B> má velja rétt nafn og félag.</li>
            <li>Flipinn <B>Mögulegar tvískráningar</B> stingur upp á nöfnum sem gætu verið sama manneskjan.</li>
          </ul>
          <p>Rangan árangur eða sæti á að laga í úrslitum mótsins. Þá uppfærist keppandasíðan um leið.</p>
        </>,
      },
      {
        id: 'motakerfi', title: 'Mótakerfi', summary: 'Halda mót með skráningu, greinastjórum og stigum.', who: 'all', area: 'mot',
        keywords: 'mótakerfi greinastjóri skráning keppenda stig qr',
        body: () => <>
          <p>Í <B>Mótakerfi</B> stofnar starfsfólk mót með <B>Stofna nýtt mót</B>. Hvert mót hefur flipana <B>Yfirlit og greinar</B>, <B>Keppendur</B>, <B>Úrslit og stig</B>, <B>Greinastjórar</B> og <B>Stillingar</B>.</p>
          <p>Aðildarfélög skrá sína keppendur þegar skráning er opin. Greinastjórar fá tengil eða QR-kóða í símann til að skrá árangur, án lykilorðs.</p>
        </>,
      },
    ],
  },
  {
    id: 'folk', title: 'Félög og fólk',
    articles: [
      {
        id: 'mitt-felag', title: 'Uppfæra upplýsingar um félagið', summary: 'Merki, tengiliðir, samfélagsmiðlar og stjórn.', who: 'club',
        keywords: 'mitt félag upplýsingar stjórn merki netfang sími samfélagsmiðlar',
        body: () => <>
          <ol>
            <li>Smelltu á <B>Mitt félag</B> í valmyndinni.</li>
            <li>Uppfærðu <B>Merki</B>, <B>Íþróttagreinar</B>, <B>Netfang félags</B>, <B>Sími</B>, vefsíðu og samfélagsmiðla.</li>
            <li>Undir <B>Stjórn félagsins</B> skráir þú stjórnina, eina manneskju í hverri línu, og bætir við með <B>Bæta við í stjórn</B>.</li>
            <li>Smelltu á <B>Vista</B>. Breytingarnar birtast strax á síðu félagsins.</li>
          </ol>
          <p>Flipinn <B>Skil</B> er fyrir árleg skil félagsins og <B>Héraðsþing</B> fyrir kjörbréf.</p>
        </>,
      },
      {
        id: 'felog', title: 'Aðildarfélög', summary: 'Upplýsingar, stjórnir, skil og kjörbréf félaga.', who: 'staff', area: 'felog',
        keywords: 'aðildarfélag félag stjórn félags merki', open: { href: '/stjorn/felog', label: 'Opna Aðildarfélög' },
        body: () => <>
          <p>Hvert félag hefur flipana <B>Upplýsingar og stjórn</B>, <B>Skil</B> og <B>Héraðsþing</B>. Félögin geta sjálf uppfært sínar upplýsingar undir <B>Mitt félag</B>.</p>
          <p>Þegar stjórn félags er vistuð uppfærist <B>Einstaklingaskrá</B> og tengiliðir í <B>Samskiptum</B> sjálfkrafa.</p>
        </>,
      },
      {
        id: 'nefndir', title: 'Stjórn, nefndir og ráð', summary: 'Skrá fólk og hlutverk í nefndum HSK.', who: 'staff', area: 'nefndir',
        keywords: 'nefnd stjórn ráð nefndarmaður formaður varamaður fólk', open: { href: '/stjorn/nefndir', label: 'Opna Stjórn, nefndir og ráð' },
        body: () => <>
          <ol>
            <li>Opnaðu nefndina, eða skráðu nýja.</li>
            <li>Undir <B>Fólk og hlutverk</B> er ein lína á hverja manneskju: <B>Staða</B>, <B>Nafn</B>, <B>Heimilisfang</B>, <B>Sími</B> og <B>Netfang</B>. Nýjar línur koma með <B>Bæta við í nefnd</B>.</li>
            <li>Vistaðu. Fólkið raðast eftir stöðu.</li>
          </ol>
          <p>Röð nefndanna á vefnum breytir þú með því að draga þær til í listanum. Við vistun uppfærist <B>Einstaklingaskrá</B> og tengiliðir í <B>Samskiptum</B>.</p>
        </>,
      },
      {
        id: 'einstaklingaskra', title: 'Einstaklingaskrá', summary: 'Allt fólk HSK á einum stað: hlutverk, netföng og símar.', who: 'staff', area: 'keppendur',
        keywords: 'einstaklingaskrá einstaklingur tengiliður netfang sími heimilisfang kennitala nefndarfólk csv óvirkt virkt fyrri hlutverk saga stjórnar aðalfundur tvítekning sameina viðurkenning gullmerki afmæli ferill', open: { href: '/stjorn/einstaklingar', label: 'Opna Einstaklingaskrá' },
        body: () => <>
          <p><B>Einstaklingaskrá</B> er í valmyndinni undir <B>Aðildarfélög</B>. Þar eru keppendur, þingfulltrúar og allir í stjórnum, nefndum og ráðum, með netfangi, síma og heimilisfangi.</p>
          <ul>
            <li>Leitaðu eftir nafni, netfangi eða síma og síaðu eftir <B>Hópur</B>, nefnd eða félagi. <B>Sækja lista (CSV)</B> opnast í Excel.</li>
            <li><B>Lesa inn úr Excel</B> skráir eða uppfærir marga í einu úr .xlsx- eða CSV-skrá (sjá „Lesa inn mörg met eða einstaklinga úr Excel“).</li>
            <li>Fólk í stjórnum og nefndum kemur sjálfkrafa þegar nefnd eða félag er vistað.</li>
            <li>Þegar einhver er tekinn úr stjórn eða nefnd og annar settur í staðinn verður hlutverk þess sem hætti <B>Óvirkt</B> og sá nýi fær það sem <B>Virkt</B>. Sagan heldur sér: hún sést undir <B>Fyrri hlutverk</B> á spjaldi einstaklingsins og sem <B>Fyrri stjórnarmenn</B> á síðu félagsins eða nefndarinnar.</li>
            <li>Veldu <B>Staða: Fyrri hlutverk</B> og félag til að sjá alla sem hafa verið í stjórn þess.</li>
            <li>Félög skrá aðalfund í <B>Skil</B> (eða í reitinn <B>Aðalfundur</B> hjá félaginu, sem er sama dagsetning) og nefndir í <B>Skipuð</B>. Hún verður upphafsdagur nýrra og lokadagur fyrri stjórnarmanna. Staða stjórna er á síðunni <B>Skil félaga</B>: stjórn er <B>Uppfærð</B> þegar félagið hefur farið yfir hana eftir aðalfund síðustu 13 mánuði, og félögin fá áminningu á yfirlitinu.</li>
            <li><B>Tvítekningar</B> sýnir fólk sem gæti verið skráð tvisvar. Veldu hvorn á að halda og smelltu á <B>Sameina</B>; hinn ritháttur nafnsins tengist áfram sama einstaklingi. <B>Ekki sami</B> fjarlægir parið af listanum.</li>
            <li><B>Saga og met</B> ber nöfn úr sögu HSK (heiðursviðurkenningar, íþróttamenn, matmenn o.fl.) og HSK metum saman við einstaklingaskrána. Nöfn sem passa nákvæmlega tengjast sjálfkrafa; nöfn sem eru skrifuð öðruvísi (t.d. „Lárus Ingi Friðfinnsson“ og „Lárus Ingi Friðfinns Bjarnason“) birtast sem tillögur. <B>Tengja</B> skráir rithátinn á einstaklinginn og þá birtast viðurkenningar og met á spjaldinu og í ferlinum.</li>
            <li>Stjórnendur skrá <B>kennitölu</B> á spjaldi einstaklings. Þá tengjast skráningar á héraðsmót, önnur mót og héraðsþing með sömu kennitölu spjaldinu og fæðingardagur reiknast úr henni. Ef kennitalan er þegar á öðrum einstaklingi býðst að sameina þá. HSK met tengjast eftir nafni keppandans.</li>
            <li>Viðurkenningar (t.d. gullmerki) eru skráðar á spjaldi einstaklings. <B>Afmæli og viðurkenningar</B> sýnir stórafmæli næstu 90 daga og allar viðurkenningar. Viðurkenningarnar birtast líka í töflu í kaflanum Heiðursviðurkenningar HSK á vefnum. <B>Ferill</B> neðst á spjaldinu sýnir hlutverk, mót, héraðsþing og viðurkenningar í tímaröð.</li>
            <li>Smelltu á nafn til að sjá núverandi og fyrri hlutverk og breyta upplýsingum. Breyting sem þú gerir þar heldur sér.</li>
            <li>Kennitölur eru dulkóðaðar og aðeins stjórnendur sjá þær.</li>
          </ul>
        </>,
      },
      {
        id: 'kjorbref', title: 'Kjörbréf fyrir héraðsþing', summary: 'Félög skrá þingfulltrúa sína.', who: 'club',
        keywords: 'kjörbréf héraðsþing fulltrúar varafulltrúar þing',
        body: () => <>
          <ol>
            <li>Opnaðu <B>Mitt félag</B> og flipann <B>Héraðsþing</B>.</li>
            <li>Skráðu <B>Fulltrúar</B> og, ef vill, <B>Varafulltrúar</B>. Leitaðu að hverjum og einum eða skrifaðu kennitölu.</li>
            <li>Smelltu á <B>Vista kjörbréf</B>.</li>
          </ol>
          <p>Eftir vistun sést aðeins fæðingardagur, ekki kennitalan. Fjöldi fulltrúa ræðst af skilum félagsins.</p>
        </>,
      },
      {
        id: 'skil', title: 'Skil félaga', summary: 'Aðalfundur, starfsskýrsla, ársreikningur og félagatal.', who: 'all', area: 'skil',
        keywords: 'skil félaga ársreikningur starfsskýrsla aðalfundur félagsmenn skattur staða stjórna stjórn uppfærð',
        body: () => <>
          <ol>
            <li>Félög opna <B>Mitt félag</B> og flipann <B>Skil</B>. Starfsfólk HSK sér yfirlit allra félaga í <B>Skil félaga</B>.</li>
            <li>Fylltu út <B>Aðalfundur haldinn</B>, hakaðu við <B>Starfsskýrsla</B>, hlaððu upp <B>Ársreikningur</B> og skráðu <B>Félagsmenn alls</B>.</li>
            <li>Fjöldi þingfulltrúa og skattur reiknast sjálfkrafa. Smelltu á <B>Vista skil</B>.</li>
            <li>Eftir aðalfund: smelltu á <B>Uppfæra stjórn</B>, farðu yfir stjórnarmenn og vistaðu, líka ef stjórnin er óbreytt. Þá verður stjórnin <B>Uppfærð</B> í skilunum.</li>
          </ol>
          <p>Yfirlitið <B>Skil félaga</B> sýnir líka stöðu stjórna (síuna <B>Stjórn ekki uppfærð</B>) og hvenær nefndir HSK voru skipaðar.</p>
          <p>Þegar starfsfólk hefur hakað við <B>Tölur staðfestar</B> getur félagið ekki breytt tölunum lengur.</p>
        </>,
      },
    ],
  },
  {
    id: 'um-hsk', title: 'Fundargerðir og héraðsþing',
    articles: [
      {
        id: 'fundargerd', title: 'Setja inn fundargerð eða skjal', summary: 'Word-skjöl opnast sem texti á vefnum.', who: 'staff', area: 'skjol',
        keywords: 'fundargerð skjal ársskýrsla ársreikningur word docx pdf', open: { href: '/stjorn/skjol/nytt', label: 'Skrá skjal' },
        body: () => <>
          <ol>
            <li>Farðu í <B>Fundargerðir og skjöl</B> og skráðu nýtt.</li>
            <li>Skrifaðu <B>Heiti</B>, veldu <B>Flokkur</B> (t.d. Fundargerð) og <B>Dagsetning</B>.</li>
            <li>Veldu skrána í <B>Skjal</B> og vistaðu.</li>
          </ol>
          <p>Word-skjöl (.docx) eru lesin sjálfkrafa í <B>Texti skjalsins</B> og opnast í glugga á vefnum, án niðurhals. PDF opnast líka í glugga. Gömul .doc-skjöl þarf fyrst að vista sem .docx.</p>
        </>,
      },
      {
        id: 'heradsthing', title: 'Héraðsþing og þinggögn', summary: 'Skrá þing, hlaða inn gögnum og halda utan um fulltrúa.', who: 'staff', area: 'heradsthing',
        keywords: 'héraðsþing þing þinggögn fulltrúar mætingarlisti kjörbréf', open: { href: '/stjorn/heradsthing', label: 'Opna Héraðsþing' },
        body: () => <>
          <ol>
            <li>Í <B>Héraðsþing</B> smellir þú á <B>Skrá þing</B> og fyllir út <B>Heiti</B>, <B>Þingdagur</B> og <B>Staður</B>.</li>
            <li>Dragðu skjölin inn undir <B>Þinggögn</B>, lagaðu heiti og röð.</li>
            <li>Hakaðu við <B>Birta á vefnum</B> og vistaðu.</li>
          </ol>
          <p>Flipinn <B>Fulltrúar og kjörbréf</B> sýnir kjörbréf félaganna, fresti, <B>Mætingarlisti til útprentunar</B> og skráningu mætingar á þinginu.</p>
        </>,
      },
    ],
  },
  {
    id: 'samskipti', title: 'Samskipti (fjölpóstur)',
    articles: [
      {
        id: 'senda-post', title: 'Senda fjölpóst', summary: 'Hönnun, efnislína, viðtakendur, prufupóstur og sending.', who: 'staff', area: 'samskipti',
        keywords: 'fjölpóstur tölvupóstur fréttabréf senda póst útsending viðtakendur samskipti', open: { href: '/stjorn/samskipti', label: 'Opna Samskipti' },
        body: () => <>
          <ol>
            <li>Í <B>Samskipti</B> smellir þú á <B>Senda tölvupóst</B>.</li>
            <li><B>Hönnun:</B> veldu sniðmát (Fréttabréf, Tilkynning, Viðburður eða Autt) og breyttu kubbunum. <B>Fréttir af vefnum</B>, <B>Viðburðir og mót</B> og <B>Úrslit</B> sækja efni af vefnum.</li>
            <li><B>Upplýsingar:</B> skrifaðu <B>Efnislína</B> og veldu <B>Sendandi</B>.</li>
            <li><B>Viðtakendur:</B> veldu félög, <B>Stjórn, nefndir og ráð HSK</B> eða hlutverk. Með <B>Aldur</B> má þrengja hópinn, t.d. 18 til 25 ára (aðeins tengiliðir með fæðingardag í einstaklingaskrá). Fjöldinn sést efst.</li>
            <li><B>Yfirfara og senda:</B> skoðaðu sýnishornið til hliðar. Prufupóstur er valfrjáls. Svo <B>Senda núna</B> eða <B>Tímasetja</B>.</li>
          </ol>
          <p>Hver fær aðeins einn póst þótt hann sé í fleiri hópum. Þeir sem hafa afþakkað póst fá hann ekki.</p>
        </>,
      },
      {
        id: 'tengilidir', title: 'Tengiliðir', summary: 'Hverjir fá póstinn og hvernig þeim er bætt við.', who: 'staff', area: 'samskipti',
        keywords: 'tengiliðir póstlisti netföng flytja inn excel afskrá',
        body: () => <>
          <ul>
            <li>Fólk í stjórnum, nefndum og stjórnum félaga verður tengiliðir sjálfkrafa.</li>
            <li>Öðrum bætir þú við með <B>Bæta við tengilið</B>, eða mörgum í einu með <B>Flytja inn úr Excel</B>.</li>
            <li>Þeir sem smella á afskráningartengil í pósti merkjast <B>Afskráð</B> og fá ekki fjölpóst. Veldu <B>Staða: Afskráð</B> til að sjá hverjir hafa afskráð sig, hvenær og af hvaða pósti. Niðurstöður hverrar útsendingar sýna líka hverjir afskráðu sig af henni.</li>
          </ul>
        </>,
      },
      {
        id: 'postsaga', title: 'Póstsaga: barst pósturinn?', summary: 'Staða innskráningartengla, tilkynninga og prufupósta.', who: 'staff', area: 'samskipti',
        keywords: 'póstsaga kerfispóstur barst ekki innskráningartengill skoppaði afhent opnað resend ruslpóstur', open: { href: '/stjorn/samskipti/postsaga', label: 'Opna Póstsögu' },
        body: () => <>
          <p>Flipinn <B>Póstsaga</B> í <B>Samskiptum</B> sýnir allan stakan póst sem vefurinn sendir, t.d. innskráningartengla, tilkynningar og prufupósta, með stöðu hvers og eins.</p>
          <ul>
            <li><B>Sendur:</B> farinn frá vefnum. <B>Afhentur:</B> pósthólf viðtakandans tók við honum. Ef hann finnst samt ekki er hann líklega í ruslpósti.</li>
            <li><B>Skoppaði</B> eða <B>Lokað:</B> netfangið er rangt eða pósthólfið hafnar pósti. Skýringin er í dálkinum <B>Nánar</B>.</li>
            <li><B>Ekki sendur:</B> póstþjónustan var ekki tengd þegar pósturinn átti að fara.</li>
            <li>Smelltu á netfang til að sjá allan póst sem hefur farið á það. <B>Staða: Öll vandamál</B> sýnir það sem ekki komst til skila.</li>
          </ul>
          <p>Aðeins viðtakandi og efnislína eru geymd, ekki efni póstsins, og sagan er hreinsuð eftir eitt ár.</p>
        </>,
      },
    ],
  },
  {
    id: 'vefurinn', title: 'Forsíða, stillingar og aðgangur',
    articles: [
      {
        id: 'forsida', title: 'Breyta forsíðunni', summary: 'Stóra myndin, tilkynningaborði og flýtireitir.', who: 'staff', area: 'stillingar',
        keywords: 'forsíða stóra myndin hero tilkynning borði flýtireitir opnunartími starfsfólk', open: { href: '/stjorn/stillingar', label: 'Opna Forsíða og stillingar' },
        body: () => <>
          <ul>
            <li><B>Stóra myndin efst á forsíðu:</B> fyrirsögn, texti og hnappur. Ef fyrirsögnin er tóm birtist nýjasta fréttin. Myndin þarf að vera minnst 1600 px á breidd.</li>
            <li><B>Tilkynningaborði efst á öllum síðum:</B> skrifaðu texta til að sýna mikilvæga tilkynningu. Tómt felur borðann.</li>
            <li><B>Flýtireitir neðst á forsíðu:</B> allt að sex reitir sem opna síður.</li>
            <li>Tengiliðaupplýsingar, opnunartími og starfsfólk skrifstofu.</li>
          </ul>
          <p>Smelltu á <B>Vista</B> neðst.</p>
        </>,
      },
      {
        id: 'styrktaradilar', title: 'Styrktaraðilar og auglýsingar', summary: 'Merki styrktaraðila og auglýsingaborðar.', who: 'staff', area: 'styrktaradilar',
        keywords: 'styrktaraðili samstarfsaðili auglýsing borði merki',
        body: () => <>
          <p>Styrktaraðili fær <B>Nafn</B>, <B>Flokkur</B>, <B>Merki</B> (helst SVG eða PNG með gegnsæjum bakgrunni) og <B>Vefsíða</B>. Með <B>Birtist frá</B> og <B>Birtist til</B> hverfur hann sjálfkrafa.</p>
          <p>Auglýsing fær mynd í réttri stærð fyrir sitt <B>Auglýsingapláss</B> (t.d. 1200 × 200 px) og tengil.</p>
        </>,
      },
      {
        id: 'umferd', title: 'Umferð um vefinn', summary: 'Flettingar, gestir, síður, uppruni, leit, brotnir tenglar og niðurhal.', who: 'staff',
        keywords: 'umferð tölfræði flettingar gestir analytics heimsóknir bæjarfélög netkerfi leit 404 brotnir tenglar tilvísun niðurhal skjöl tæki vafrar lönd fréttabréf csv',
        open: { href: '/stjorn/umferd', label: 'Opna Umferð' },
        body: () => <>
          <p><B>Umferð</B> sýnir hvernig opni vefurinn er notaður. Talningin notar engar vafrakökur og geymir engar IP-tölur; hver gestur er talinn einu sinni á dag.</p>
          <ol>
            <li>Veldu <B>Tímabil</B> eða skrifaðu dagsetningar í <B>Frá</B> og <B>Til</B> og smelltu á <B>Sía</B>.</li>
            <li><B>Yfirlit</B>: flettingar, gestir, flettingar á dag, tími dags, vikudagar, vinsælustu síður og uppruni.</li>
            <li><B>Síður</B>: allar síður með titli, efnisflokki og breytingu frá fyrra tímabili. Smelltu á síðu til að sjá umferð hennar dag frá degi og hvaðan gestir komu á hana.</li>
            <li><B>Uppruni</B>: Google, Facebook, beint o.fl., á hvaða síðu gestir lenda og heimsóknir úr fréttabréfum Samskipta.</li>
            <li><B>Gestir og tæki</B>: sími, spjaldtölva eða tölva, vafrar, stýrikerfi, lönd, bæjarfélög og netkerfi (t.d. Síminn, Nova eða skóli). Allt eru samtölur; einstakir gestir eru aldrei raktir.</li>
            <li><B>Leit</B>: hvað fólk leitar að á vefnum, og leitir sem skiluðu engu. Þær sýna efni sem vantar eða er kallað öðru nafni.</li>
            <li><B>Brotnir tenglar og skjöl</B>: slóðir sem fundust ekki (404) og hve oft skjöl voru sótt. Stjórnandi getur skrifað nýja slóð við brotinn tengil og smellt á <B>Vista</B>; þá er gestum vísað þangað.</li>
          </ol>
          <p>Hver tafla hefur hnappinn <B>Sækja (CSV)</B> sem opnast í Excel.</p>
        </>,
      },
      {
        id: 'notendur', title: 'Notendur og aðgangur', summary: 'Bjóða nýjum notanda og stilla hlutverk.', who: 'staff', adminOnly: true,
        keywords: 'notandi bjóða aðgangur nýr notandi hlutverk loka aðgangi formaður', open: { href: '/stjorn/notendur', label: 'Opna Notendur' },
        body: () => <>
          <ol>
            <li>Í <B>Notendur</B> byrjar þú að skrifa <B>Nafn</B>. Ef viðkomandi er í einstaklingaskrá velur þú hann og netfang, sími, titill og félag fyllast út. Annars fyllir þú út <B>Netfang</B> og velur <B>Aðgangur</B>: Stjórnandi, Ritstjóri, Félagsaðgangur (veldu þá félagið) eða Hlutverk.</li>
            <li>Hakaðu við <B>Senda boð í tölvupósti</B> og smelltu á <B>Stofna notanda</B>. Boðið gildir í 7 daga.</li>
          </ol>
          <p>Undir <B>Hlutverk</B> býrð þú til hlutverk með afmörkuðum aðgangi, t.d. aðeins að Myndasöfnum. Til að loka á notanda velur þú stöðuna <B>Lokaður</B>.</p>
          <Tip>Allir með @hsk.is-netfang fá ritstjóraaðgang sjálfkrafa og þurfa ekki boð.</Tip>
        </>,
      },
      {
        id: 'yfirferd', title: 'Yfirferð gagna', summary: 'Misræmi í gögnum sem HSK þarf að staðfesta.', who: 'staff',
        keywords: 'yfirferð misræmi staðfesta leiðrétta gögn',
        body: () => <>
          <p>Á <B>Yfirferð gagna</B> eru atriði þar sem gögn af gamla vefnum stangast á. Merktu hvert atriði <B>Staðfest</B>, <B>Þarf að leiðrétta</B> (með athugasemd) eða <B>Lokið</B>. Gögnum er ekki breytt fyrr en HSK hefur staðfest.</p>
        </>,
      },
      {
        id: 'umsoknir', title: 'Umsóknir í Verkefnasjóð', summary: 'Afgreiða umsóknir og skrá úthlutanir.', who: 'staff', area: 'umsoknir',
        keywords: 'verkefnasjóður umsókn styrkur úthlutun samþykkja hafna',
        body: () => <>
          <p>Í <B>Umsóknir í Verkefnasjóð</B> opnar þú umsókn og smellir á <B>Samþykkja umsókn</B> eða <B>Hafna umsókn</B> (með ástæðu). Umsækjandi fær tölvupóst. Úthlutanir eru skráðar með <B>Skrá úthlutun</B> og umsóknarforminu breytt með <B>Breyta umsóknarformi</B>.</p>
        </>,
      },
    ],
  },
  {
    id: 'vandamal', title: 'Algeng vandamál',
    articles: [
      {
        id: 'sest-ekki', title: 'Breytingin sést ekki á vefnum', summary: 'Vistaðirðu og er efnið birt?', who: 'all',
        keywords: 'sést ekki birtist ekki vefnum breyting virkar ekki',
        body: () => <>
          <ul>
            <li>Athugaðu að staðan sé <B>Birt</B>, ekki <B>Drög</B>.</li>
            <li>Ef <B>Birtingartími</B> er í framtíðinni birtist fréttin ekki fyrr.</li>
            <li>Endurhlaðið síðuna á vefnum (eða opnaðu hana í nýjum flipa).</li>
            <li>Síður sem eru ekki í valmynd finnast aðeins með slóðinni eða leit.</li>
          </ul>
        </>,
      },
      {
        id: 'facebook-mynd', title: 'Facebook sýnir gamla mynd eða engan texta', summary: 'Þegar frétt eða síðu er deilt.', who: 'staff',
        keywords: 'facebook deila deiling mynd messenger gömul mynd',
        body: () => <>
          <p>Facebook geymir upplýsingar um síður í smá tíma. Opnaðu Sharing Debugger hjá Facebook (developers.facebook.com/tools/debug), límdu slóðina og smelltu á „Scrape Again“.</p>
          <p>Fréttin sýnir <B>Forsíðumynd</B> sína. Ef engin mynd er valin er sjálfgefin mynd HSK notuð.</p>
        </>,
      },
      {
        id: 'mynd-vandi', title: 'Mynd kemst ekki inn eða er of stór', summary: 'Skráartegundir og stærð.', who: 'all',
        keywords: 'mynd of stór hleðst ekki upp villa skráartegund heic iphone',
        body: () => <>
          <p>Skrár mega vera mest 25 MB. Myndir frá iPhone (HEIC) þarf fyrst að vista sem JPG. Ef villa „Skráartegundin er ekki leyfð“ kemur er skráin ekki mynd, PDF, Word, Excel eða PowerPoint.</p>
        </>,
      },
      {
        id: 'hjalp-fra-skrifstofu', title: 'Fannstu ekki svarið?', summary: 'Hafðu samband við skrifstofu HSK.', who: 'all',
        keywords: 'hjálp samband skrifstofa spurning villa tilkynna',
        body: () => <>
          <p>Hafðu samband við skrifstofu HSK í síma {contact.phone} eða á <a href={`mailto:${contact.email}`}>{contact.email}</a>. Lýstu hvað þú varst að gera, á hvaða síðu, og hvað gerðist.</p>
        </>,
      },
    ],
  },
];

const QUICK: { id: string; icon: IconName; title: string; text: string }[] = [
  { id: 'skrifa-frett', icon: 'news', title: 'Skrifa frétt', text: 'Frá fyrirsögn til birtingar' },
  { id: 'senda-frett', icon: 'news', title: 'Senda inn frétt', text: 'Frá aðildarfélagi til HSK' },
  { id: 'ny-sida', icon: 'layout', title: 'Búa til síðu', text: 'Ný síða eða undirsíða' },
  { id: 'laga-sidu', icon: 'layout', title: 'Laga síðu', text: 'Breyta texta á síðu' },
  { id: 'ritill-myndir', icon: 'image', title: 'Setja inn mynd', text: 'Í frétt eða á síðu' },
  { id: 'urslit', icon: 'trophy', title: 'Setja inn úrslit', text: 'Úr Excel með keppendum' },
  { id: 'mitt-felag', icon: 'users', title: 'Uppfæra félagið', text: 'Merki, tengiliðir og stjórn' },
  { id: 'senda-post', icon: 'mail', title: 'Senda fjölpóst', text: 'Fréttabréf og tilkynningar' },
];

/** Hvaða leiðbeiningar notandinn sér: aðeins það sem hann hefur aðgang að. */
function seesFor(u: User) {
  const staff = isStaff(u);
  return (a: Article) => {
    if (a.who === 'club') return !staff || !u.areas;
    if (!staff) return a.who === 'all' && !a.area || (a.who === 'all' && ['skrar', 'vidburdir', 'skil', 'mot'].includes(a.area ?? ''));
    if (a.adminOnly && u.role !== 'admin') return false;
    if (u.areas) return !a.area ? a.who === 'all' : u.areas.includes(a.area);
    return true;
  };
}

/** Lágstafir án kommna, ð/þ/æ/ö umrituð, svo leit verði óháð stafsetningu (sama regla og í admin.js). */
export const fold = (s: string) => s.toLowerCase().replace(/ð/g, 'd').replace(/þ/g, 'th').replace(/æ/g, 'ae').replace(/ö/g, 'o')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Leiðbeiningar sem notandinn sér, til leitar í efstu stikunni. */
export function helpIndex(u: User) {
  const sees = seesFor(u);
  return GROUPS.flatMap((g) => g.articles.filter(sees).map((a) => ({ id: a.id, title: a.title, summary: a.summary, text: fold(`${a.title} ${a.summary} ${a.keywords ?? ''}`) })));
}

export function registerHjalp(app: Hono<AppEnv>, page: PageFn) {
  app.get('/hjalp', async (c) => {
    const u = c.get('user')!;
    contact.phone = await getSetting(c.env.DB, 'contact_phone', '482 1189');
    contact.email = await getSetting(c.env.DB, 'contact_email', 'hsk@hsk.is');
    const sees = seesFor(u);
    const groups = GROUPS.map((g) => ({ ...g, articles: g.articles.filter(sees) })).filter((g) => g.articles.length);
    const ids = new Set(groups.flatMap((g) => g.articles.map((a) => a.id)));
    const quick = QUICK.filter((q) => ids.has(q.id)).slice(0, 6);
    return page(c, 'Hjálp og leiðbeiningar', 'hjalp', (
      <>
        <h1>Hjálp og leiðbeiningar</h1>
        <p class="lead">Hér er útskýrt hvernig á að gera það helsta í vefumsjóninni, skref fyrir skref. Leitaðu að því sem þú ætlar að gera, t.d. „frétt“, „undirsíða“ eða „mynd“.</p>
        <div class="toolbar filter-bar help-search" role="search">
          <div class="fb-field"><label for="hjalp-leit">Leita í leiðbeiningum</label>
            <input id="hjalp-leit" type="search" placeholder="Hvað viltu gera?" autocomplete="off" data-help-search /></div>
        </div>
        {quick.length > 0 && (
          <ul class="help-quick" aria-label="Algengast">
            {quick.map((q) => <li><a href={`#${q.id}`}><Icon name={q.icon} /><span><strong>{q.title}</strong><small>{q.text}</small></span></a></li>)}
          </ul>
        )}
        <p class="muted" data-help-empty hidden>Ekkert fannst. Prófaðu annað orð, eða hafðu samband við skrifstofu HSK í síma {contact.phone} eða á <a href={`mailto:${contact.email}`}>{contact.email}</a>.</p>
        {groups.map((g) => (
          <section class="help-group" id={`hopur-${g.id}`}>
            <h2>{g.title}</h2>
            {g.intro && <p>{g.intro}</p>}
            {g.articles.map((a) => (
              <details class="help-item" id={a.id} data-keywords={a.keywords ?? ''}>
                <summary><span><strong>{a.title}</strong><small>{a.summary}</small></span><Icon name="chevronDown" /></summary>
                <div class="help-body">
                  {a.body()}
                  {a.open && (!u.areas || !a.area || u.areas.includes(a.area)) && <p class="help-open"><a class="btn small ghost" href={a.open.href}>{a.open.label}</a></p>}
                </div>
              </details>
            ))}
          </section>
        ))}
      </>
    ));
  });
}
