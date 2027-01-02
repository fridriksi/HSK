// Prófar helstu leiðir í gegnum vef og vefumsjón á staðbundnum þjóni (npm run dev).
// Krefst ADMIN_EMAILS=stjornandi@hsk.is í .dev.vars og DEV_LOGIN_LINKS=true. SAMSKIPTI_EMAILS=stjornandi@hsk.is (sér Samskipti).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE = process.env.BASE_URL || 'http://localhost:8787';
const stamp = Date.now().toString(36);
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };

async function login(page, email) {
  await page.goto(`${BASE}/stjorn/innskraning/gleymt`);
  await page.fill('#email', email);
  await page.click('button:has-text("Senda tengil")');
  const link = page.locator('.dev-box a');
  await link.waitFor({ timeout: 10000 }).catch(() => {});
  if (!(await link.count())) return false;
  await link.click();
  await page.click('form[action="/stjorn/innskra"] button');
  await page.waitForURL(/adgangur\?nytt=1/);
  await page.goto(`${BASE}/stjorn`);
  return true;
}

async function setRte(page, html) {
  await page.waitForFunction(() => window.tinymce && tinymce.activeEditor && tinymce.activeEditor.initialized);
  await page.evaluate((h) => { const eds = tinymce.get(); eds[eds.length - 1].setContent(h); }, html);
}

const browser = await chromium.launch();
// Ytri leturgerðir eru óþarfar í prófun
async function newPage() {
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: 'hsk_syn', value: 'master', url: BASE }]); // eigandinn prófar í Master-sýn (allar viðbætur)
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  // Staðfestingargluggi vefumsjónar (dialog.confirm-dlg) samþykktur sjálfkrafa, eins og confirm() vafrans
  await ctx.addInitScript(() => {
    new MutationObserver(() => {
      const d = document.querySelector('dialog.confirm-dlg[open]');
      if (d && !d.__auto) { d.__auto = true; setTimeout(() => { d.__auto = false; d.querySelector('[data-cd-ok]')?.click(); }, 0); }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
  });
  return ctx.newPage();
}
// Prufuþing sem prófið stofnar; þeim sem standa eftir er eytt í lokin, líka þegar próf fellur
const testThings = new Set();
// Prufumót og prufuúrslit eru dagsett fram í tímann og er eytt í lokin svo þau ýti ekki öðru út af listum
const testItems = [];
let adminPage = null;
try {
  // 1. Stjórnandi
  const admin = await newPage();
  adminPage = admin;
  admin.on('dialog', (d) => d.accept());
  ok(await login(admin, 'stjornandi@hsk.is'), 'Stjórnandi skráir sig inn með „Gleymt lykilorð?“ tengli');
  {
    // Forskoðun: óvistuð frétt opnast á vefnum með borða, vistast ekki og sést ekki öðrum
    await admin.goto(`${BASE}/stjorn/frettir/nytt`);
    const ptitle = `Forskoðun ${Date.now()}`;
    await admin.fill('#f_title', ptitle);
    const [pv] = await Promise.all([admin.context().waitForEvent('page'), admin.click('button[data-preview]')]);
    await pv.waitForLoadState();
    ok(await pv.locator('.preview-bar').count() === 1 && (await pv.textContent('h1')).includes(ptitle), 'Forskoðun: óvistuð frétt birtist með forskoðunarborða');
    const pvUrl = pv.url(); await pv.close();
    ok((await fetch(pvUrl)).status === 404, 'Forskoðun sést ekki án innskráningar');
    ok(!(await (await fetch(`${BASE}/frettir`)).text()).includes(ptitle), 'Forskoðun vistar ekki fréttina');
  }
  {
    const lp = await newPage();
    await lp.goto(`${BASE}/stjorn/innskraning`);
    ok(await lp.locator('a:has-text("Gleymt lykilorð?")').count() === 1 && await lp.locator('button:has-text("Senda innskráningartengil")').count() === 0, 'Innskráning: „Gleymt lykilorð?“ í stað innskráningartengils');
    await lp.click('a:has-text("Gleymt lykilorð?")');
    await lp.fill('#email', 'stjornandi@hsk.is');
    await lp.click('button:has-text("Senda tengil")');
    const href = await lp.locator('.dev-box a').getAttribute('href');
    // Póstskanni sem opnar tengilinn sjálfkrafa: tengillinn gildir áfram og ekkert breytist
    const scan = await lp.request.get(href.replace(/^https?:\/\/[^/]+/, BASE));
    ok(scan.status() === 200 && (await scan.text()).includes('action="/stjorn/innskra"'), 'Gleymt lykilorð: að opna tengilinn notar hann ekki (staðfestingarsíða)');
    await lp.locator('.dev-box a').click(); await lp.click('form[action="/stjorn/innskra"] button');
    await lp.waitForURL(/adgangur\?nytt=1/);
    ok(await lp.locator('.flash.ok:has-text("lykilorð til að nota næst")').count() === 1 && await lp.locator('#current').count() === 0, 'Gleymt lykilorð: tengill opnar „Minn aðgangur“ til að velja nýtt lykilorð');
    await lp.close();
  }
  ok(await admin.locator('a:has-text("Notendur")').count() > 0, 'Stjórnandi sér notendastjórnun');

  // 1b. Lykilorð: stjórnandi setur lykilorð og skráir sig inn með því
  const pw = "Prufa-lykilord-2026";  // fast lykilorð svo prófið virki aftur og aftur á sama gagnagrunni
  await admin.goto(`${BASE}/stjorn/adgangur`);
  if (await admin.locator('#current').count()) await admin.fill('#current', pw);
  await admin.fill('#new', pw);
  await admin.fill('#again', pw);
  await admin.click('button:has-text("Vista lykilorð")');
  const pwPage = await newPage();
  await pwPage.goto(`${BASE}/stjorn/innskraning`);
  await pwPage.fill('#pw-email', 'stjornandi@hsk.is');
  await pwPage.fill('#pw', 'rangt-lykilord-123');
  await pwPage.click('button:has-text("Skrá inn")');
  await pwPage.locator('.flash.err').waitFor({ timeout: 10000 }).catch(() => {});
  ok(await pwPage.locator('.flash.err').count() > 0, 'Rangt lykilorð er hafnað');
  await pwPage.fill('#pw-email', 'stjornandi@hsk.is');
  await pwPage.fill('#pw', pw);
  await pwPage.click('button:has-text("Skrá inn")');
  await pwPage.waitForURL(`${BASE}/stjorn`);
  ok(await pwPage.locator('.dash-head h1').count() > 0, 'Stjórnandi skráir sig inn með lykilorði');


  // 2. Ný frétt með mynd
  await admin.goto(`${BASE}/stjorn/frettir/nytt`);
  await admin.fill('#f_title', `Prófunarfrétt ${stamp}`);
  await admin.setInputFiles('.upload-field[data-kind=image] input[type=file]', 'seed/media/hakon.jpg');
  await admin.waitForFunction(() => document.querySelector('#f_image').value.startsWith('/media/'));
  await setRte(admin, '<p>Þetta er <strong>prófun</strong>.</p><script>alert(1)</script>');
  await admin.click('button[value=published]');
  await admin.waitForURL(/m=birt/);
  const newsUrl = await admin.locator('a:has-text("Skoða á vef")').getAttribute('href');
  const pub = await (await fetch(BASE + newsUrl)).text();
  ok(pub.includes(`Prófunarfrétt ${stamp}`) && pub.includes('<strong>prófun</strong>'), 'Frétt birtist á vefnum');
  ok(!pub.includes('<script>alert(1)'), 'Hættulegur kóði er hreinsaður úr texta');
  const imgSrc = pub.match(/class="lead-img"><img src="([^"]+)"/)?.[1];
  const img = imgSrc ? await fetch(BASE + imgSrc) : null;
  ok(img?.ok && Number(img.headers.get('content-length') || (await img.arrayBuffer()).byteLength) < 1_500_000, 'Mynd var minnkuð og er sótt úr R2');
  ok((await (await fetch(BASE + '/')).text()).includes(`Prófunarfrétt ${stamp}`), 'Frétt birtist á forsíðu');
  await admin.click('form.danger-zone button');
  await admin.waitForURL(/m=eytt/);
  ok((await fetch(BASE + newsUrl)).status === 404 && !(await (await fetch(BASE + '/')).text()).includes(`Prófunarfrétt ${stamp}`), 'Eydd frétt hverfur af vefnum og forsíðu');

  // 3. Ný undirsíða
  await admin.goto(`${BASE}/stjorn/sidur/nytt?gerd=sida`);
  await admin.fill('#title', `Prufusíða ${stamp}`);
  await admin.selectOption('#parent_id', { label: 'Um HSK (/um-hsk)' });
  await setRte(admin, '<p>Texti undirsíðu.</p>');
  await admin.click('button[value=published]');
  await admin.waitForURL(/m=vistad/);
  const sub = await fetch(`${BASE}/um-hsk/prufusida-${stamp}`);
  ok(sub.ok, 'Undirsíða birtist á /um-hsk/prufusida-…');
  ok((await (await fetch(BASE + '/')).text()).includes(`Prufusíða ${stamp}`), 'Undirsíða birtist í valmynd');
  await admin.click('button:has-text("Eyða síðu")');
  await admin.waitForURL(/m=eytt/);
  ok(!(await (await fetch(BASE + '/')).text()).includes(`Prufusíða ${stamp}`), 'Eydd undirsíða hverfur úr valmynd');

  // 3b. Ný reglugerð birtist sjálfkrafa í flokkaða listanum á Lög og reglugerðir og hverfur þegar henni er eytt
  await admin.goto(`${BASE}/stjorn/sidur/nytt?gerd=sida`);
  await admin.fill('#title', `Reglugerð um prufumót ${stamp}`);
  await admin.selectOption('#parent_id', { label: 'Lög og reglugerðir (/um-hsk/log-og-reglugerdir)' });
  await admin.uncheck('input[name=in_menu]');
  await setRte(admin, '<p>1. gr. Prufa.</p>');
  await admin.click('button[value=published]');
  await admin.waitForURL(/m=vistad/);
  const lawsHtml = await (await fetch(`${BASE}/um-hsk/log-og-reglugerdir`)).text();
  const regSection = lawsHtml.split('<h2>Reglugerðir</h2>')[1]?.split('<h2>')[0] ?? '';
  ok(regSection.includes(`Reglugerð um prufumót ${stamp}`), 'Ný reglugerð birtist undir Reglugerðir á Lög og reglugerðir');
  await admin.click('button:has-text("Eyða síðu")');
  await admin.waitForURL(/m=eytt/);
  ok(!(await (await fetch(`${BASE}/um-hsk/log-og-reglugerdir`)).text()).includes(`prufumót ${stamp}`), 'Eydd reglugerð hverfur af listanum');

  // 3b2. Ný síða: valið um tegund síðu; skráningarform tekur við skráningu, lokar þegar fullt er, skráningar sjást og fást sem CSV
  await admin.goto(`${BASE}/stjorn/sidur/nytt`);
  ok(await admin.locator('.type-card:has-text("Skráningarform")').count() === 1, 'Ný síða býður upp á tegundir síðna, m.a. skráningarform');
  await admin.click('.type-card:has-text("Skráningarform")');
  ok(await admin.locator('#module').inputValue() === 'form', 'Skráningarform velur efnislistann Skráningarform');
  await admin.fill('#title', `Skráning á prufunámskeið ${stamp}`);
  await admin.click('button[value=published]');
  await admin.waitForURL(/\/form\?ny=1/);
  ok(await admin.locator('[data-ff-row]').count() >= 3, 'Nýtt skráningarform byrjar með sjálfgefnum reitum');
  await admin.click('[data-ff-add]');
  const pfRow = admin.locator("[data-ff-row]").last();
  await pfRow.locator("input[name=field_label]").fill('Aldursflokkur');
  await pfRow.locator("select[name=field_type]").selectOption('select');
  await pfRow.locator("textarea[name=field_options]").fill('U12\nU14');
  await admin.fill('#max_entries', '1');
  await admin.click('button:has-text("Vista form")');
  await admin.waitForURL(/m=/);
  const formUrl = `${BASE}/um-hsk/skraning-a-prufunamskeid-${stamp}`.replace('/um-hsk', '');
  const visitor = await newPage();
  await visitor.goto(formUrl);
  ok(await visitor.locator('#s-aldursflokkur option[value=U14]').count() === 1, 'Nýr fellilistareitur birtist í forminu á vefnum');
  await visitor.fill('#s-nafn', 'Prufa Prufuson');
  await visitor.fill('#s-netfang', 'prufa@example.com');
  await visitor.selectOption('#s-aldursflokkur', 'U14');
  await visitor.waitForTimeout(3100); // ruslpóstvörn: formið má ekki sendast strax
  await visitor.click('button:has-text("Senda skráningu")');
  await visitor.waitForURL(/skraning=send/);
  ok(await visitor.locator('.form-ok').count() === 1, 'Skráning er móttekin á vefnum');
  await visitor.goto(formUrl);
  ok(await visitor.locator('#s-nafn').count() === 0 && (await visitor.content()).includes('orðið fullt'), 'Formið lokast þegar hámarksfjölda er náð');
  await visitor.close();
  const formPageId = admin.url().match(/sidur\/(\d+)\/form/)[1];
  await admin.goto(`${BASE}/stjorn/sidur/${formPageId}/skraningar`);
  ok((await admin.content()).includes('Prufa Prufuson') && (await admin.content()).includes('U14'), 'Skráningin sést í vefumsjón');
  const csv = await admin.evaluate(async (u) => (await fetch(u)).text(), `${BASE}/stjorn/sidur/${formPageId}/skraningar.csv`);
  ok(csv.includes('Aldursflokkur') && csv.includes('Prufa Prufuson'), 'Skráningar fást sem CSV');
  await admin.goto(`${BASE}/stjorn/sidur/${formPageId}`);
  await admin.click('button:has-text("Eyða síðu")');
  await admin.waitForURL(/m=eytt/);

  // 3c. Umsókn í Verkefnasjóð: send af opinbera vefnum, berst í vefumsjón, fylgiskjal er ekki opinbert.
  // Formið birtist aðeins á meðan úthlutun er opin fyrir umsóknir.
  await admin.goto(`${BASE}/stjorn/umsoknir/uthlutun/ny?tegund=seinni&ar=2099`);
  await admin.fill('#title', `Grunnúthlutun ${stamp}`);
  await Promise.all([admin.waitForURL(/uthlutun\/\d+\?m=/), admin.click('button:has-text("Stofna úthlutun")')]);
  const baseRound = admin.url().split('?')[0];
  const gp = await newPage();
  await gp.goto(`${BASE}/um-hsk/verkefnasjodur`);
  const fill = async (vals) => { for (const [k, v] of Object.entries(vals)) await gp.fill(`#g-${k}`, v); };
  const grant = { felag: `Umf. Prufa ${stamp}`, kennitala: '470169-1234', banki: '0152-26-1234', heimili: 'Engjavegi 1', postnumer: '800 Selfoss',
    abyrgdarmadur: 'Jón Jónsson', simi: '8991234', netfang: 'prufa@example.com', verkefni: `Leikjanámskeið ${stamp}`, lysing: 'Námskeið fyrir börn.', fjarhagsaaetlun: 'Kostnaður 200.000 kr.', upphaed: '150000', formadur: 'Anna Formannsdóttir' };
  await fill(grant);
  await gp.check('#g-formadur-stadfest');
  // Ruslpóstvörn: umsókn sem berst strax eftir að formið opnaðist er stöðvuð
  await gp.evaluate(() => { document.querySelector('input[name=opnad]').value = String(Date.now()); });
  await gp.click('button:has-text("Senda umsókn")');
  ok(await gp.locator('.form-error:has-text("of fljótt")').count() > 0, 'Umsókn sem er send of fljótt er stöðvuð og innsláttur helst');
  ok(await gp.locator('#g-daemi').count() === 0, 'Ekkert reikningsdæmi í forminu');
  await gp.waitForTimeout(3100);
  ok((await gp.inputValue('#g-felag')) === grant.felag, 'Útfylltir reitir haldast eftir villu');
  // Án staðfestingar formanns (vafrinn myndi annars stöðva sendinguna) hafnar þjónninn umsókninni
  await gp.uncheck('#g-formadur-stadfest');
  await gp.evaluate(() => document.querySelector('#g-formadur-stadfest').removeAttribute('required'));
  await gp.click('button:has-text("Senda umsókn")');
  await gp.waitForSelector('.form-error:has-text("Formaður")', { timeout: 10000 }).catch(() => {});
  ok(await gp.locator('.form-error:has-text("Formaður")').count() > 0, 'Umsókn án staðfestingar formanns er stöðvuð (9. gr.)');
  await gp.check('#g-formadur-stadfest');
  await gp.waitForTimeout(3100);
  await gp.setInputFiles('#g-skjal1', { name: 'lysing.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 prufa') });
  await gp.click('button:has-text("Senda umsókn")');
  await gp.waitForURL(/umsokn=send/);
  ok(await gp.locator('.form-ok').count() > 0, 'Umsókn í Verkefnasjóð send af vefnum');
  await admin.goto(`${BASE}/stjorn/umsoknir`);
  ok(await admin.locator(`text=Umf. Prufa ${stamp}`).count() > 0, 'Umsóknin birtist í vefumsjón');
  await Promise.all([admin.waitForURL(/umsoknir\/\d+/), admin.click(`text=Umf. Prufa ${stamp}`)]);
  ok(await admin.locator('dd:has-text("4701691234")').count() > 0, 'Kennitala vistuð án bandstriks');
  const fileHref = await admin.locator('a:has-text("lysing.pdf")').getAttribute('href');
  const dl = await admin.request.get(`${BASE}${fileHref}`);
  ok(dl.ok() && (await dl.text()).includes('%PDF'), 'Starfsfólk getur sótt fylgiskjal');
  ok((await (await fetch(`${BASE}${fileHref}`, { redirect: 'manual' })).status) !== 200, 'Fylgiskjal er ekki aðgengilegt án innskráningar');
  // Samþykkt umsókn birtist í úthlutunartöflunni á vefnum
  await admin.fill('#award_amount', '120000');
  ok(await admin.locator('input[name=notify], input[name=award_published]').count() === 0, 'Umsókn í úthlutun: engin birting eða póstur af síðu umsóknarinnar');
  await Promise.all([admin.waitForURL(/\?m=/), admin.click('button[value=samthykkja]')]);
  ok(!(await (await fetch(`${BASE}/um-hsk/verkefnasjodur?q=${encodeURIComponent('Prufa ' + stamp)}`)).text()).includes(`Umf. Prufa ${stamp}`), 'Samþykkt umsókn birtist ekki fyrr en úthlutunin er birt');
  const appUrl = admin.url().split('?')[0];
  // Tölfræði Verkefnasjóðs: síun í vafranum finnur samþykktu umsóknina
  const tfErr = []; admin.on('pageerror', (e) => tfErr.push(e.message));
  await admin.goto(`${BASE}/stjorn/umsoknir/tolfraedi`);
  await admin.fill('#tf-leit', `Prufa ${stamp}`);
  await admin.waitForFunction(() => /Sýnir 1 umsókn/.test(document.getElementById('tf-summary')?.textContent ?? ''));
  ok(await admin.locator('#tf-kpi .kpi').count() === 6 && (await admin.textContent('#tf-kpi')).includes('120 þ.kr.'), 'Tölfræði: lykiltölur reiknast fyrir leitina');
  await admin.click('.tf-row .tf-toggle');
  ok(await admin.locator(`.tf-sub a[href^="/stjorn/umsoknir/"]`).count() === 1 && tfErr.length === 0, 'Tölfræði: lína opnast og vísar á umsóknina, engar villur');
  await admin.goto(baseRound);
  await admin.check('input[name=publish]');
  await admin.check('input[name=notify]');
  await Promise.all([admin.waitForURL(/\?m=/), admin.click('button:has-text("Vista ákvarðanir")')]);
  ok(await admin.locator('.flash.ok:has-text("1 umsækjandi fékk tölvupóst")').count() > 0, 'Niðurstöður sendar umsækjendum í einu lagi af síðu úthlutunar');
  await admin.goto(appUrl);
  const awardsHtml = await (await fetch(`${BASE}/um-hsk/verkefnasjodur?q=${encodeURIComponent('Prufa ' + stamp)}`)).text();
  ok(awardsHtml.includes(`Umf. Prufa ${stamp}`) && awardsHtml.includes('120.000 kr.'), 'Samþykkt umsókn birtist í úthlutunum á vefnum');
  await Promise.all([admin.waitForURL(/\?m=/), admin.click('button[value=afturkalla]')]);
  ok(!(await (await fetch(`${BASE}/um-hsk/verkefnasjodur?q=${encodeURIComponent('Prufa ' + stamp)}`)).text()).includes(`Umf. Prufa ${stamp}`), 'Afturkölluð ákvörðun fjarlægir úthlutun af vefnum');
  await admin.click('button:has-text("Eyða umsókn")');
  await admin.waitForURL(/m=eytt/);
  // Lokuð úthlutun: formið hverfur, skilaboðin birtast og vefurinn tekur ekki við umsóknum
  await admin.goto(`${BASE}/stjorn/umsoknir/form`);
  await admin.fill('#closed_text', `Lokað til vors ${stamp}`);
  await Promise.all([admin.waitForURL(/form\?m=/), admin.click('button:has-text("Vista form")')]);
  const setRound = async (status) => { await admin.goto(baseRound); await admin.selectOption('#status', status); await Promise.all([admin.waitForURL(/\?m=/), admin.click('button:has-text("Vista stillingar")')]); };
  await setRound('lokud');
  const closedHtml = await (await fetch(`${BASE}/um-hsk/verkefnasjodur`)).text();
  const closedPost = await fetch(`${BASE}/umsokn/verkefnasjodur`, { method: 'POST', body: new URLSearchParams({ felag: 'x' }), redirect: 'manual' });
  await setRound('opin');
  ok(closedHtml.includes(`Lokað til vors ${stamp}`) && !closedHtml.includes('Senda umsókn') && closedPost.status === 303
    && (await (await fetch(`${BASE}/um-hsk/verkefnasjodur`)).text()).includes('Senda umsókn'), 'Lokuð úthlutun felur formið og opin úthlutun sýnir það');
  const grantPage = await (await fetch(`${BASE}/um-hsk/verkefnasjodur`)).text();
  ok(!grantPage.includes('Reglugerð fyrir Verkefnasjóð') || /inline-acc[\s\S]*?<summary>Reglugerð fyrir Verkefnasjóð[\s\S]*?1\. gr/.test(grantPage), 'Reglugerð birtist í fellilista á síðu Verkefnasjóðs');
  // Umsóknarform stillt í vefumsjón: nýr fellilisti birtist á vefnum og svarið vistast með umsókninni
  await admin.goto(`${BASE}/stjorn/umsoknir/form`);
  await admin.click('[data-ff-add]');
  const newRow = admin.locator("[data-ff-row]").last();
  await newRow.locator("input[name=field_label]").fill(`Aldurshópur ${stamp}`);
  await newRow.locator("select[name=field_type]").selectOption('select');
  await newRow.locator("textarea[name=field_options]").fill('6–9 ára\n10–12 ára');
  await newRow.locator('select[name=field_required]').selectOption('1');
  await Promise.all([admin.waitForURL(/form\?m=/), admin.click('.ff-form button:has-text("Vista form")')]);
  await gp.goto(`${BASE}/um-hsk/verkefnasjodur`);
  const newSel = gp.locator(`label:has-text("Aldurshópur ${stamp}")`);
  ok(await newSel.count() > 0, 'Nýr reitur í umsóknarformi birtist á vefnum');
  await fill({ ...grant, felag: `Umf. Reitur ${stamp}` });
  await gp.selectOption(`#${await newSel.getAttribute('for')}`, '10–12 ára');
  await gp.check('#g-formadur-stadfest');
  await gp.waitForTimeout(3100);
  await gp.click('button:has-text("Senda umsókn")');
  await gp.waitForURL(/umsokn=send/);
  await admin.goto(`${BASE}/stjorn/umsoknir`);
  await Promise.all([admin.waitForURL(/umsoknir\/\d+/), admin.click(`text=Umf. Reitur ${stamp}`)]);
  ok(await admin.locator(`dt:has-text("Aldurshópur ${stamp}") + dd:has-text("10–12 ára")`).count() > 0, 'Svar í nýjum reit vistast með umsókninni');
  await admin.click('button:has-text("Eyða umsókn")');
  await admin.waitForURL(/m=eytt/);
  await admin.goto(`${BASE}/stjorn/umsoknir/form`);
  await Promise.all([admin.waitForURL(/form\?m=/), admin.click('button[name=reset]')]);
  ok(!(await (await fetch(`${BASE}/um-hsk/verkefnasjodur`)).text()).includes(`Aldurshópur ${stamp}`), 'Endurstillt umsóknarform fjarlægir nýja reitinn');
  ok(await admin.locator(`text=Umf. Prufa ${stamp}`).count() === 0, 'Umsókn eytt');

  // 3c-2. Úthlutun Verkefnasjóðs: stofnuð, félag sækir um í hana, stjórn samþykkir lægri upphæð og sér hvað er eftir
  await admin.goto(`${BASE}/stjorn/umsoknir/uthlutun/ny?tegund=fyrri&ar=2099`);
  ok((await admin.inputValue('#deadline')) === '2099-04-01' && (await admin.inputValue('#award_date')) === '2099-05-01', 'Ný fyrri úthlutun fær frest 1. apríl og úthlutun 1. maí');
  await admin.fill('#title', `Fyrri úthlutun ${stamp}`);
  await admin.fill('#budget', '1000000');
  await Promise.all([admin.waitForURL(/uthlutun\/\d+\?m=/), admin.click('button:has-text("Stofna úthlutun")')]);
  const roundUrl = admin.url().split('?')[0];
  await gp.goto(`${BASE}/um-hsk/verkefnasjodur`);
  await gp.selectOption('#g-uthlutun', { label: (await gp.locator('#g-uthlutun option', { hasText: `Fyrri úthlutun ${stamp}` }).textContent()).trim() });
  await fill({ ...grant, felag: `Dímon ${stamp}`, verkefni: `Æfingabúðir ${stamp}`, upphaed: '200000' });
  await gp.check('#g-formadur-stadfest');
  await gp.waitForTimeout(3100);
  await gp.click('button:has-text("Senda umsókn")');
  await gp.waitForURL(/umsokn=send/);
  await admin.goto(roundUrl);
  const row = admin.locator('[data-round-row]', { hasText: `Dímon ${stamp}` });
  ok(await row.count() === 1, 'Umsókn í úthlutun birtist í yfirliti úthlutunar');
  await row.locator('[data-decision]').selectOption('samthykkt');
  await row.locator('[data-amount]').fill('100000');
  ok((await admin.locator('[data-left]').textContent()).includes('900.000'), 'Eftir til úthlutunar uppfærist um leið');
  await admin.check('input[name=publish]');
  await Promise.all([admin.waitForURL(/\?m=/), admin.click('button:has-text("Vista ákvarðanir")')]);
  ok((await admin.locator('[data-left]').textContent()).includes('900.000') && (await admin.locator('[data-granted]').textContent()).includes('100.000'), 'Samþykkt 100.000 kr. af 200.000 kr. umsókn; 900.000 kr. eftir');
  const roundAwards = await (await fetch(`${BASE}/um-hsk/verkefnasjodur?q=${encodeURIComponent('Dímon ' + stamp)}`)).text();
  ok(roundAwards.includes(`Dímon ${stamp}`) && roundAwards.includes('100.000 kr.') && roundAwards.includes('2099'), 'Samþykktur styrkur úr úthlutun birtist í töflunni á vefnum');
  await admin.fill('#s_recipient', `Afrekslið ${stamp}`);
  await admin.fill('#s_amount', '50000');
  await admin.fill('#s_project', 'Íslandsmeistarar');
  await Promise.all([admin.waitForURL(/\?m=/), admin.click('button:has-text("Bæta við styrk")')]);
  ok((await admin.locator('[data-left]').textContent()).includes('850.000'), 'Styrkur án umsóknar dregst frá upphæðinni');
  await admin.goto(`${BASE}/stjorn/umsoknir/uthlutun/ny?tegund=landsmot&ar=2099`);
  await admin.fill('#prev_income', '3000000');
  await admin.fill('#budget', '1500000');
  await Promise.all([admin.waitForURL(/villa=/), admin.click('button:has-text("Stofna úthlutun")')]);
  ok(await admin.locator('.flash.err:has-text("1/3")').count() > 0, 'Landsmótsúthlutun má ekki fara yfir 1/3 af tekjum síðasta árs');
  await admin.goto(roundUrl);
  await admin.locator(`a:has-text("Dímon ${stamp}")`).click();
  await admin.click('button:has-text("Eyða umsókn")');
  await admin.waitForURL(/m=eytt/);
  await admin.goto(roundUrl);
  await Promise.all([admin.waitForURL(/umsoknir\?m=/), admin.click('button:has-text("Eyða úthlutun")')]);
  ok(!(await (await fetch(`${BASE}/um-hsk/verkefnasjodur?q=${encodeURIComponent(stamp)}`)).text()).includes(`Afrekslið ${stamp}`), 'Eydd úthlutun fjarlægir styrki án umsóknar af vefnum');
  await admin.goto(baseRound);
  await Promise.all([admin.waitForURL(/umsoknir\?m=/), admin.click('button:has-text("Eyða úthlutun")')]);

  // 3d. Ný metaskrá fer á rétt spjald á HSK met eftir flokki og ári
  await admin.goto(`${BASE}/stjorn/met/nytt`);
  await admin.fill('#f_title', `HSK metaskrá öldunga innanhúss prufa ${stamp}`);
  await admin.selectOption('#f_category', 'oldungar_inni');
  await admin.fill('#f_year', '2099');
  await admin.fill('#f_file', `/media/prufa-${stamp}.xlsx`);
  await admin.click('button:has-text("Vista")');
  await admin.waitForURL(/m=vistad/);
  const metHtml = await (await fetch(`${BASE}/mot/hsk-met`)).text();
  const oldCard = metHtml.split('<h2>Öldungar innanhúss</h2>')[1]?.split('</section>')[0] ?? '';
  ok(oldCard.includes(`prufa-${stamp}.xlsx`) && oldCard.includes('Metaskrá 2099'), 'Ný metaskrá birtist efst á spjaldinu Öldungar innanhúss');
  await admin.click('button:has-text("Eyða")');
  await admin.waitForURL(/m=eytt/);

  // 3e. Flýtireitir neðst á forsíðu eru stillanlegir í töflu (fyrirsögn, texti, síða)
  await admin.goto(`${BASE}/stjorn/stillingar`);
  const lastTitle = admin.locator('input[name=tile_title]').last();
  const lastUrl = admin.locator('input[name=tile_url]').last();
  await lastTitle.fill(`Prufureitur ${stamp}`);
  await lastUrl.fill('/um-hsk');
  await Promise.all([admin.waitForURL(/m=/), admin.click('form .form-actions button:has-text("Vista")')]);
  const tilesHome = await (await fetch(`${BASE}/`)).text();
  await admin.goto(`${BASE}/stjorn/stillingar`);
  await admin.locator(`input[name=tile_title][value="Prufureitur ${stamp}"]`).fill('');
  await Promise.all([admin.waitForURL(/m=/), admin.click('form .form-actions button:has-text("Vista")')]);
  ok(tilesHome.includes(`Prufureitur ${stamp}`) && !(await (await fetch(`${BASE}/`)).text()).includes(`Prufureitur ${stamp}`), 'Flýtireitir á forsíðu breytast í stillingum');

  // 3f. Héraðsþing: nýtt þing með þinggögnum birtist efst á síðunni Héraðsþing
  await admin.goto(`${BASE}/stjorn/heradsthing/nytt`);
  await admin.fill('#title', `Héraðsþing prufa ${stamp}`);
  await admin.fill('#date', '2099-03-20');
  await admin.fill('#location', 'Selfoss');
  await admin.setInputFiles('[data-doc-upload] input[type=file]', { name: 'Dagskra_thing.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 prufa') });
  await admin.waitForSelector('[data-doc-rows] .doc-row');
  await admin.fill('[data-doc-rows] .doc-row input[name=doc_title]', 'Dagskrá héraðsþings');
  await admin.click('button:has-text("Vista")');
  await admin.waitForURL(/m=vistad/);
  const thing1 = admin.url().match(/heradsthing\/(\d+)/)?.[1];
  if (thing1) testThings.add(thing1);
  const thingHtml = await (await fetch(`${BASE}/um-hsk/heradsthing`)).text();
  const firstThing = thingHtml.split('class="merged"')[1]?.split('</section>')[0] ?? '';
  ok(firstThing.includes(`Héraðsþing prufa ${stamp}`) && firstThing.includes('Dagskrá héraðsþings'), 'Nýtt héraðsþing með þinggögnum birtist efst');
  await admin.click('button:has-text("Eyða þingi")');
  await admin.waitForURL(/m=eytt/);
  testThings.delete(thing1);

  // 3g. Íþróttagreinar félags: hakað við margar greinar í fellilista
  await admin.goto(`${BASE}/stjorn/felog/1`);
  const sportsBefore = await admin.evaluate(() => [...document.querySelectorAll('#f_sports input:checked')].map((i) => i.value));
  await admin.click('#f_sports summary');
  for (const sp of ['Golf', 'Sund']) { const cb = admin.locator(`#f_sports input[value="${sp}"]`); if (!(await cb.isChecked())) await cb.check(); }
  ok((await admin.textContent('#f_sports [data-multi-label]')).includes('Sund'), 'Valdar greinar birtast í fellilistanum');
  await admin.click('button:has-text("Vista")');
  await admin.waitForURL(/m=vistad/);
  const saved = await admin.evaluate(() => [...document.querySelectorAll('#f_sports input:checked')].map((i) => i.value));
  ok(saved.includes('Golf') && saved.includes('Sund'), 'Margar íþróttagreinar vistast á félag');
  await admin.click('#f_sports summary');
  for (const sp of ['Golf', 'Sund']) { if (!sportsBefore.includes(sp)) await admin.locator(`#f_sports input[value="${sp}"]`).uncheck(); }
  await admin.click('button:has-text("Vista")');
  await admin.waitForURL(/m=vistad/);

  // 3h. Sveitarfélag félags: sami fellilisti; félagið finnst eftir sveitarfélagi
  await admin.goto(`${BASE}/stjorn/felog/1`);
  const areaWas = await admin.locator('#f_area input[value="Bláskógabyggð"]').isChecked();
  await admin.click('#f_area summary');
  if (!areaWas) await admin.check('#f_area input[value="Bláskógabyggð"]');
  await admin.click('button:has-text("Vista")');
  await admin.waitForURL(/m=vistad/);
  const clubsHtml = await (await fetch(`${BASE}/adildarfelog`)).text();
  ok(/data-text="[^"]*bláskógabyggð/.test(clubsHtml), 'Sveitarfélag vistast og félagið finnst eftir því');
  if (!areaWas) { await admin.click('#f_area summary'); await admin.uncheck('#f_area input[value="Bláskógabyggð"]'); await admin.click('button:has-text("Vista")'); await admin.waitForURL(/m=vistad/); }

  // 3i. Nýtt met skráð í vefumsjón birtist í töflunni á HSK met
  await admin.goto(`${BASE}/stjorn/ny-met/nytt`);
  ok(await admin.locator('#f_event optgroup[label="Hlaup á braut"] option[value="60 m hlaup"]').count() > 0
    && await admin.locator('#f_age_group optgroup[label="Öldungar, konur"] option[value="Konur 60–64 ára"]').count() > 0, 'Greinar og aldursflokkar eru í flokkuðum fellilistum við skráningu nýs mets');
  await admin.selectOption('#f_event', '60 m hlaup');
  await admin.fill('#f_result', '6,99');
  await admin.fill('#f_athlete', `Prufa Metsdóttir ${stamp}`);
  await admin.selectOption('#f_category', 'innanhuss');
  await admin.selectOption('#f_age_group', 'Konur');
  await admin.fill('#f_date', '2026-11-20');
  await admin.fill('#f_place', 'Selfoss');
  await admin.click('button:has-text("Vista")');
  await admin.waitForURL(/m=vistad/);
  const recs = await (await fetch(`${BASE}/mot/hsk-met/gogn`)).json();
  const mine = recs.find((r) => r.athlete === `Prufa Metsdóttir ${stamp}`);
  ok(mine && mine.result === '6,99' && mine.categories.includes('Innanhúss') && mine.date === '20.11.2026', 'Nýja metið birtist í töflunni á HSK met');
  // Saga héraðsmeta (síða með töflum merktum heradsmet) er lesin inn í töfluna með tengli á síðuna sem heimild
  const sagaRows = recs.filter((r) => r.historic);
  const sagaMetHtml = await (await fetch(`${BASE}/mot/hsk-met`)).text();
  ok(sagaRows.length === 0 ? !sagaMetHtml.includes('record-history-note')
    : sagaRows.every((r) => r.source && r.dateKey > 0 && r.categories.includes('Utanhúss')) && sagaMetHtml.includes('record-history-note')
      && (await (await fetch(`${BASE}${sagaRows[0].source}`)).text()).includes('class="history-link"'),
    'Saga héraðsmeta er hluti af töflunni HSK met og síðurnar vísa hvor á aðra');
  const entryUrl = admin.url().split('?')[0];
  await admin.goto(`${BASE}/stjorn/ny-met`);
  await admin.waitForSelector('[data-record-catalogue] fieldset:not([disabled])');
  await admin.fill('#records-search', `Metsdóttir ${stamp}`);
  await admin.waitForTimeout(400);
  ok(await admin.locator(`[data-record-catalogue] a[href="${new URL(entryUrl).pathname}"]:has-text("Breyta")`).count() > 0, 'Skráð met birtast í öllu metatöflunni í vefumsjón með tengli til að breyta');
  await admin.goto(entryUrl);
  await admin.click('button:has-text("Eyða")');
  await admin.waitForURL(/m=eytt/);

  // 3j. Sía fyrir gildandi met fækkar metum en fjarlægir þau ekki
  const recPage = await newPage();
  await recPage.goto(`${BASE}/mot/hsk-met`);
  await recPage.waitForSelector('fieldset:not([disabled])');
  const allCount = await recPage.textContent('[data-record-count]');
  await recPage.check('input[name=gildandi]');
  const curCount = await recPage.textContent('[data-record-count]');
  await recPage.uncheck('input[name=gildandi]');
  ok(curCount !== allCount && (await recPage.textContent('[data-record-count]')) === allCount, 'Sían „Aðeins gild met“ fækkar metum og öll birtast aftur án hennar');

  // 3j2. Innlestur úr CSV: forskoðun sýnir nýtt, villu og tvískráningu; ekkert vistast fyrr en „Lesa inn“
  {
    const csvFile = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from('\ufeff' + text) });
    await admin.goto(`${BASE}/stjorn/ny-met/innlestur`);
    await admin.setInputFiles('#imp-file', csvFile('met.csv', `Grein;Árangur;Keppandi;Dags.\n100 m;10,01;Innlestrarson ${stamp};14.6.2026\nKúluvarp;15,00;Innlestrarson ${stamp};32.1.2026\n`));
    await admin.waitForSelector('[data-import-map] select[data-col]');
    const mapped = await admin.$$eval('select[data-col]', (s) => s.map((x) => x.value).join(','));
    await admin.click('button[data-import-submit]');
    await admin.waitForSelector('.import-tbl');
    const prev = await admin.textContent('.import-tbl');
    ok(mapped === 'event,result,athlete,date' && prev.includes('100 m hlaup') && prev.includes('skilst ekki'), 'Innlestur meta: dálkar paraðir sjálfkrafa og forskoðun sýnir nýtt met og villu');
    await admin.click('button:has-text("Lesa inn 1 met")');
    await admin.waitForURL(/\/stjorn\/ny-met\?m=/);
    ok((await admin.textContent('.flash.ok')).includes('1 met skráð'), 'Innlestur meta: gilda línan er skráð og villulínunni sleppt');
    await admin.goto(`${BASE}/stjorn/ny-met/innlestur`);
    await admin.setInputFiles('#imp-file', csvFile('met.csv', `Grein;Árangur;Nafn;Dagsetning\n100 m hlaup;10,01;Innlestrarson ${stamp};2026-06-14\n`));
    await admin.waitForSelector('[data-import-map] select[data-col]');
    await admin.click('button[data-import-submit]');
    await admin.waitForSelector('.import-tbl');
    ok((await admin.textContent('.import-tbl')).includes('þegar skráð') && await admin.locator('button:has-text("Lesa inn")').count() === 0, 'Innlestur meta: met sem er þegar skráð er ekki skráð aftur');

    await admin.goto(`${BASE}/stjorn/einstaklingar/innlestur`);
    await admin.setInputFiles('#imp-file', csvFile('folk.csv', `Nafn;Netfang;GSM;Félag\nInnlestur Prufuson ${stamp};innlestur.${stamp}@daemi.is;888 1234;\nÖnnur Prufa ${stamp};ekki-netfang;;\n`));
    await admin.waitForSelector('[data-import-map] select[data-col]');
    await admin.click('button[data-import-submit]');
    await admin.waitForSelector('.import-tbl');
    ok((await admin.textContent('.import-tbl')).includes('ekki gilt'), 'Innlestur einstaklinga: ógilt netfang er villa í forskoðun');
    await admin.click('button:has-text("Lesa inn 1 einstakling")');
    await admin.waitForURL(/\/stjorn\/einstaklingar\?m=/);
    await admin.goto(`${BASE}/stjorn/einstaklingar/innlestur`);
    await admin.setInputFiles('#imp-file', csvFile('folk.csv', `Nafn;Sími\nInnlestur Prufuson ${stamp};899 4321\n`));
    await admin.waitForSelector('[data-import-map] select[data-col]');
    await admin.click('button[data-import-submit]');
    await admin.waitForSelector('.import-tbl');
    ok((await admin.textContent('.import-tbl')).includes('Uppfært'), 'Innlestur einstaklinga: sami einstaklingur er uppfærður en ekki tvískráður');
    await admin.click('button:has-text("Lesa inn 1 einstakling")');
    await admin.waitForURL(/\/stjorn\/einstaklingar\?m=/);
    await admin.goto(`${BASE}/stjorn/einstaklingar?q=${encodeURIComponent(`Innlestur Prufuson ${stamp}`)}`);
    ok((await admin.textContent('.person-tbl')).includes('899 4321') && await admin.locator('.person-tbl tbody tr').count() === 1, 'Innlestur einstaklinga: síminn uppfærður og einn einstaklingur í skránni');
  }

  // 3k. Skrá nýtt met: gilt met í völdum flokki birtist og varað er við röngum aldursflokki
  await admin.goto(`${BASE}/stjorn/ny-met/nytt`);
  await admin.selectOption('#f_event', '60 m hlaup');
  await admin.selectOption('#f_category', 'innanhuss');
  await admin.selectOption('#f_age_group', 'Piltar 11 ára');
  await admin.fill('#f_date', '2030-01-01');
  await admin.waitForSelector('.record-check.info:has-text("Gilt met núna")');
  ok(await admin.locator('.record-check .ok').count() > 0, 'Formið sýnir gilt met og að nýja metið leysi það af');
  // „Annað …“ opnar textareit; „Piltar 11“ án „ára“ er sami flokkur og „Piltar 11 ára“
  await admin.selectOption('#f_age_group', 'Annað');
  ok(await admin.isVisible('#f_age_group_other'), '„Annað …“ í aldursflokki opnar textareit');
  await admin.fill('#f_age_group_other', 'Piltar 11');
  await admin.waitForTimeout(600);
  await admin.waitForSelector('.record-check.info:has-text("Gilt met núna")');
  ok(true, 'Aldursflokkur án „ára“ þekkist sem sami flokkur');
  await admin.fill('#f_age_group_other', 'Piltar 10');
  await admin.waitForSelector('.record-check.warn:has-text("Ekkert met finnst")');
  await admin.click('.record-check [data-pick-group="Piltar 11 ára"]');
  await admin.waitForSelector('.record-check.info');
  ok((await admin.inputValue('#f_age_group')) === 'Piltar 11 ára' && !(await admin.isVisible('#f_age_group_other')), 'Varað við óþekktum aldursflokki og hægt að velja réttan');

  // 3l. Mót og viðburðir: Lesa úr texta fyllir út reiti eftir reglum (dagsetning, tími, staður, frestur, tengill, grein)
  await admin.goto(`${BASE}/stjorn/vidburdir/nytt`);
  await admin.fill('.ai-fill textarea', 'Aldursflokkamót HSK í sundi\nStaður: Sundhöll Selfoss\nDagsetning: 8.–9. mars 2027 kl. 10\nAldur: 11-12 ára, 13-14 ára\nSkráning í síðasta lagi 1. mars 2027. Nánar á https://hsk.is/sund');
  await admin.click('.ai-fill button');
  await admin.waitForSelector('.ai-fill-msg.ok');
  const aiVals = await Promise.all(['title', 'kind', 'sport', 'starts_at', 'ends_at', 'location', 'reg_deadline', 'url', 'age_groups'].map((n) => admin.inputValue('#f_' + n)));
  ok(aiVals.join('|') === 'Aldursflokkamót HSK í sundi|mot|Sund|2027-03-08T10:00|2027-03-09T00:00|Sundhöll Selfoss|2027-03-01|https://hsk.is/sund|11-12 ára, 13-14 ára'
    && await admin.locator('.field.ai-filled').count() >= 9, 'Lesa úr texta fyllir út reiti og merkir þá');

  // 3m. Sýn: stjórnandi skoðar vefumsjónina sem félagsaðgangur og fer aftur í eigin aðgang
  await admin.goto(`${BASE}/stjorn`);
  const clubOpt = await admin.$eval('#syn optgroup option', (o) => ({ v: o.value, t: o.textContent.trim() }));
  // Síðan er þegar á /stjorn, svo waitForURL bíður ekki eftir nýrri síðu: beðið er eftir svari við POST /stjorn/syn og hleðslu síðunnar á eftir
  const synPost = () => admin.waitForResponse((r) => r.url().endsWith('/stjorn/syn') && r.request().method() === 'POST');
  await Promise.all([synPost(), admin.selectOption('#syn', clubOpt.v)]);
  await admin.waitForLoadState('load');
  await admin.waitForSelector('.view-banner');
  const asClub = (await admin.textContent('.view-banner')).includes(clubOpt.t) && await admin.locator('.side a:has-text("Mitt félag")').count() > 0
    && (await admin.request.get(`${BASE}/stjorn/notendur`)).status() === 403;
  await Promise.all([synPost(), admin.click('.view-banner button')]);
  await admin.waitForLoadState('load');
  await admin.locator('.view-banner').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
  await admin.locator('a:has-text("Notendur")').first().waitFor({ timeout: 10000 }).catch(() => {});
  ok(asClub && await admin.locator('.view-banner').count() === 0 && await admin.locator('a:has-text("Notendur")').count() > 0,
    'Sýn: stjórnandi skoðar sem félagsaðgangur og fer aftur í eigin aðgang');

  // Eftir „Hætta“ er eigandinn í Stjórnanda-sýn: sér vefumsjónina eins og aðrir stjórnendur, án Master
  await admin.goto(`${BASE}/stjorn`);
  ok(await admin.locator('.side a[href="/stjorn/master"]').count() === 0 && (await admin.request.get(`${BASE}/stjorn/master`)).status() === 403
    && await admin.locator('#syn option[value="master"]').count() === 1, 'Sýn: eigandinn í Stjórnanda-sýn sér ekki Master en getur valið það');
  const masterAgain = () => admin.context().addCookies([{ name: 'hsk_syn', value: 'master', url: BASE }]);
  await masterAgain();

  // 3m2. Master: eigandinn slekkur á hluta fyrir alla; sjálfur sér hann hann áfram nema með „Sýn“
  await admin.goto(`${BASE}/stjorn/master`);
  ok(await admin.locator('.side a[href="/stjorn/master"]').count() === 1 && await admin.locator('#feat_umsoknir').isChecked(), 'Master: síðan opnast og Umsóknir eru virkar');
  await admin.uncheck('#feat_umsoknir');
  await Promise.all([admin.waitForURL(/master\?m=vistad/), admin.click('form[action="/stjorn/master"] button')]);
  const ownerSees = await admin.locator('.side a[href="/stjorn/umsoknir"]').count() === 1;
  await Promise.all([admin.waitForURL(`${BASE}/stjorn`), admin.selectOption('#syn', 'editor')]);
  const editorHidden = await admin.locator('.side a[href="/stjorn/umsoknir"]').count() === 0 && (await admin.request.get(`${BASE}/stjorn/umsoknir`)).status() === 404;
  await Promise.all([admin.waitForURL(`${BASE}/stjorn`), admin.click('.view-banner button')]);
  await admin.locator('.view-banner').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
  await masterAgain();
  await admin.goto(`${BASE}/stjorn/master`);
  await admin.check('#feat_umsoknir');
  await Promise.all([admin.waitForURL(/master\?m=vistad/), admin.click('form[action="/stjorn/master"] button')]);
  ok(ownerSees && editorHidden, 'Master: Umsóknir faldar öðrum en eigandanum sér þær áfram');

  // 3n. Samskipti: tengiliðir fluttir inn, útsending búin til, prufupóstur, sending og niðurstöður (þróunarhamur sendir ekki í raun)
  {
    const saga = await (await admin.request.get(`${BASE}/stjorn/samskipti/postsaga?q=stjornandi%40hsk.is`)).text();
    ok(saga.includes('Nýtt lykilorð á vef HSK') && saga.includes('mail-log'), 'Póstsaga: innskráningarpóstur er skráður með stöðu');
  }
  await admin.goto(`${BASE}/stjorn/samskipti/tengilidir`);
  const campClub = await admin.$eval('#c-club option:nth-child(2)', (o) => ({ id: o.value, name: o.textContent.trim() }));
  await admin.fill('textarea[name=rows]', [
    `Anna Prófa\tanna.${stamp}@example.com\t8881111\tformaður\t${campClub.name}`,
    `Bjarni Prófa\tbjarni.${stamp}@example.com\t\tfélagi\t${campClub.name}`,
    `Án Netfangs ${stamp}\t\t\tfélagi\t${campClub.name}`,
  ].join('\n'));
  await Promise.all([admin.waitForURL(/tengilidir\?m=/), admin.click('form[action$="innflutningur"] button')]);
  ok((await admin.textContent('.flash')).includes('3 tengiliðum bætt við'), 'Samskipti: tengiliðir fluttir inn úr Excel');
  await admin.goto(`${BASE}/stjorn/samskipti`);
  await Promise.all([admin.waitForURL(/samskipti\/\d+$/), admin.click('button:has-text("Senda tölvupóst")')]);
  const campUrl = admin.url();
  await admin.fill('input[name=internal_name]', `Prufuútsending ${stamp}`);
  // Kubbaritill er fyrsta skrefið: sniðmát valið, texti skrifaður beint í póstinn og kubbi bætt við úr hliðarstiku
  ok(await admin.isVisible('[data-step=honnun]') && (await admin.textContent('.camp-stepper button')).includes('Hönnun'), 'Samskipti: ný útsending opnast í hönnun sem fyrsta skrefi');
  await admin.click('[data-tpl=tilkynning]');
  const textBlock = admin.locator('.eb-block', { has: admin.locator('.txt') }).first();
  await textBlock.click();
  await admin.waitForSelector('.eb-block.sel [data-edit][contenteditable=true]');
  await textBlock.locator('[data-edit]').click();
  await admin.keyboard.press('Control+A');
  await admin.keyboard.type(`Halló félagar ${stamp}`);
  await admin.click('[data-back]');
  await admin.click('.eb-tile[data-new=divider]');
  ok(await admin.locator('.eb-block').count() === 6, 'Samskipti: sniðmát valið og kubbi bætt við í ritlinum');
  await admin.click('[data-step-next]');
  await admin.fill('input[name=subject]', `Fréttabréf ${stamp}`);
  await admin.click('[data-step-next]');
  await admin.check(`input[name=aud_clubs][value="${campClub.id}"]`);
  await admin.waitForFunction(() => /\d+ í hópi · \d+ hægt að senda á/.test(document.querySelector('[data-aud-count]').textContent), null, { timeout: 15000 });
  const countText = await admin.textContent('[data-aud-count]');
  await admin.click('[data-step-btn=senda]');
  await admin.waitForSelector('[data-step-btn=senda].on');
  await admin.waitForFunction(() => document.querySelector('[data-saved]')?.textContent.startsWith('Vistað'));
  // „Vistað“ getur átt við eldri sjálfvirka vistun: reyna aftur í nokkrar sekúndur
  let preview = '';
  for (let i = 0; i < 10; i++) {
    preview = await (await admin.request.get(`${campUrl}/forskodun`)).text();
    if (preview.includes(`Halló félagar ${stamp}`)) break;
    await admin.waitForTimeout(500);
  }
  ok(preview.includes(`Halló félagar ${stamp}`) && preview.includes('Tilkynning') && preview.includes('Afskrá af póstlista'), 'Samskipti: forskoðun sýnir efni úr kubbaritli og fastan fót');
  await Promise.all([admin.waitForURL(/\?m=/), admin.click('button:has-text("Senda prufupóst")')]);
  const [, inGroup, canSend] = countText.replace(/\./g, '').match(/(\d+) í hópi · (\d+) hægt/) || [];
  ok((await admin.textContent('.flash')).includes('Prufupóstur sendur') && Number(inGroup) >= 3 && Number(inGroup) - Number(canSend) >= 1,
    'Samskipti: viðtakendur taldir og prufupóstur sendur');
  await admin.click('[data-step-btn=senda]');
  await admin.check('input[name=when][value=later]');
  const laterLabel = await admin.textContent('[data-send]');
  const laterVisible = await admin.isVisible('input[name=scheduled_at]') && !!(await admin.inputValue('input[name=scheduled_at]'));
  await admin.check('input[name=when][value=now]');
  ok(laterVisible && laterLabel.startsWith('Tímasetja') && (await admin.textContent('[data-send]')).startsWith('Senda núna') && !(await admin.isVisible('input[name=scheduled_at]')),
    'Samskipti: hægt að velja senda núna eða tímasetja');
  await Promise.all([admin.waitForURL(/nidurstodur/), admin.click('[data-send]')]);
  await admin.waitForTimeout(800);
  await admin.reload();
  const res = await admin.textContent('main');
  ok(res.includes('Ekkert netfang') && res.includes(`Án Netfangs ${stamp}`) && /Afhent\s*[1-9]/.test(res), 'Samskipti: útsending send og niðurstöður sýna afhent og ástæðu');
  await admin.goto(`${BASE}/stjorn/samskipti?tab=sent`);
  ok((await admin.textContent('main')).includes(`Fréttabréf ${stamp}`), 'Samskipti: send útsending birtist í yfirliti');
  ok((await fetch(`${BASE}/afskra?t=ogilt.tak`)).status === 400 && (await fetch(`${BASE}/postmark/webhook/rangt`, { method: 'POST', body: '{}' })).status === 403,
    'Samskipti: ógildur afskráningartengill og óheimil stöðutilkynning hafnað');

  // 3o. Samfélagsmiðlar: röð birtist fyrir ofan fótinn þegar slóð er skráð í stillingum, annars ekki
  await admin.goto(`${BASE}/stjorn/stillingar`);
  await admin.fill('#social_facebook', 'https://www.facebook.com/hsk.prufa');
  await admin.fill('#social_instagram', 'https://www.instagram.com/hsk.prufa');
  await Promise.all([admin.waitForURL(/m=/), admin.click('form .form-actions button:has-text("Vista")')]);
  const withSocial = await (await fetch(`${BASE}/`)).text();
  await admin.goto(`${BASE}/stjorn/stillingar`);
  await admin.fill('#social_facebook', '');
  await admin.fill('#social_instagram', '');
  await Promise.all([admin.waitForURL(/m=/), admin.click('form .form-actions button:has-text("Vista")')]);
  ok(withSocial.includes('social-band') && withSocial.includes('https://www.instagram.com/hsk.prufa') && !(await (await fetch(`${BASE}/`)).text()).includes('social-band'),
    'Samfélagsmiðlar birtast í röð fyrir ofan fótinn aðeins þegar slóð er skráð');

  // 3p. Auglýsingar: auglýsing í plássi 1 birtist á forsíðu og hverfur þegar hún er falin
  await admin.goto(`${BASE}/stjorn/auglysingar/nytt`);
  await admin.fill('#f_title', `Prufuauglýsing ${stamp}`);
  await admin.selectOption('#f_slot', 'forsida-midja');
  await admin.fill('#f_image', `/img/hsk-merki-512.png?ad=${stamp}`);
  await admin.fill('#f_url', 'https://example.com/auglysing');
  await Promise.all([admin.waitForURL(/auglysingar\/\d+\?m=/), admin.click('.form-actions button:has-text("Vista")')]);
  const adHome = await (await fetch(`${BASE}/`)).text();
  await admin.selectOption('#f_active', 'falin');
  await Promise.all([admin.waitForURL(/auglysingar\/\d+\?m=/), admin.click('.form-actions button:has-text("Vista")')]);
  ok(adHome.includes(`ad=${stamp}`) && adHome.includes('ad-row') && !(await (await fetch(`${BASE}/`)).text()).includes(`ad=${stamp}`),
    'Auglýsing birtist í auglýsingaplássi á forsíðu og hverfur þegar hún er falin');

  // 3q. Stjórnir og nefndir: röð breytt með örvum í listanum og birtist eins á vefnum; enginn Röð-reitur í formi
  await admin.goto(`${BASE}/stjorn/nefndir`);
  const firstName = (await admin.textContent('tbody[data-sortable] tr:nth-child(1) td:nth-child(2)')).trim();
  const secondName = (await admin.textContent('tbody[data-sortable] tr:nth-child(2) td:nth-child(2)')).trim();
  await Promise.all([admin.waitForResponse((r) => r.url().endsWith('/stjorn/nefndir/rod') && r.ok()), admin.click('tbody[data-sortable] tr:nth-child(2) [data-move="-1"]')]);
  await admin.reload();
  const nowFirst = (await admin.textContent('tbody[data-sortable] tr:nth-child(1) td:nth-child(2)')).trim();
  await Promise.all([admin.waitForResponse((r) => r.url().endsWith('/stjorn/nefndir/rod') && r.ok()), admin.click('tbody[data-sortable] tr:nth-child(2) [data-move="-1"]')]);
  await admin.goto(`${BASE}/stjorn/nefndir/nytt`);
  ok(nowFirst === secondName && firstName !== secondName && await admin.locator('#f_sort').count() === 0, 'Röð stjórna og nefnda breytist í listanum og Röð-reitur er farinn úr forminu');

  // 3r. Velja mynd úr myndasafni í myndareit
  await admin.goto(`${BASE}/stjorn/frettir/nytt`);
  await admin.click('.upload-field [data-pick]');
  await admin.waitForSelector('.media-picker .mp-item');
  const pickedUrl = await admin.locator('.media-picker .mp-item').first().evaluate((b) => (b.querySelector('img')?.getAttribute('src') || '').replace(/\?w=\d+$/, ''));
  await admin.locator('.media-picker .mp-item').first().click();
  ok(!!pickedUrl && await admin.inputValue('.upload-field input[type=text]') === pickedUrl && !(await admin.locator('.media-picker').evaluate((d) => d.open)),
    'Hægt er að velja mynd úr myndasafninu í myndareit');

  // 3s. Stjórn félags: línur vistaðar, raðað eftir stöðu og birtar á síðu félagsins
  await admin.goto(`${BASE}/stjorn/felog/1`);
  const br = admin.locator('[data-board-row]');
  await br.last().locator('[data-board-role]').selectOption('Gjaldkeri');
  await br.last().locator('[name=board_name]').fill(`Gjaldkeri ${stamp}`);
  await admin.click('[data-board-add]');
  await br.last().locator('[data-board-role]').selectOption('Formaður');
  await br.last().locator('[name=board_name]').fill(`Formaður ${stamp}`);
  await Promise.all([admin.waitForURL(/m=/), admin.click('.form-actions button:has-text("Vista")')]);
  const clubHref = await admin.locator('a:has-text("Skoða á vef")').first().getAttribute('href');
  const clubHtml = await (await fetch(`${BASE}${clubHref}`)).text();
  ok(clubHtml.includes('club-board') && clubHtml.indexOf(`Formaður ${stamp}`) > -1 && clubHtml.indexOf(`Formaður ${stamp}`) < clubHtml.indexOf(`Gjaldkeri ${stamp}`),
    'Stjórn félags vistast, raðast eftir stöðu og birtist á síðu félagsins');

  // 3t. Nefndir: fólk skráð í sérreiti og birtist á síðunni Stjórn, nefndir og ráð
  await admin.goto(`${BASE}/stjorn/nefndir/nytt`);
  await admin.fill('#f_name', `Prufunefnd ${stamp}`);
  const nr = admin.locator('[data-board-row]');
  await nr.last().locator('[data-board-role]').selectOption('Nefndarmaður');
  await nr.last().locator('[name=board_name]').fill(`Nefndarmaður ${stamp}`);
  await admin.click('[data-board-add]');
  await nr.last().locator('[data-board-role]').selectOption('Formaður');
  await nr.last().locator('[name=board_name]').fill(`Nefndarformaður ${stamp}`);
  await Promise.all([admin.waitForURL(/nefndir\/\d+\?m=/), admin.click('.form-actions button:has-text("Vista")')]);
  ok(await admin.locator('[data-board-role] option[value="Nefndarmaður"]').count() > 0 && await admin.locator(`[name=board_name][value="Nefndarformaður ${stamp}"]`).count() > 0
    && await admin.locator('[data-board-row]').first().locator('[name=board_name]').inputValue() === `Nefndarformaður ${stamp}`,
    'Nefnd: fólk vistast í sérreitum og raðast eftir stöðu');

  // 3u. Einstaklingaskrá: fólk í nefnd verður einstaklingur með hlutverk og tengiliður í Samskiptum
  const nefndUrl = admin.url().split('?')[0];
  await admin.locator('[data-board-row]').first().locator('[name=board_email]').fill(`formadur.${stamp}@daemi.is`);
  await admin.locator('[data-board-row]').first().locator('[name=board_phone]').fill('555 1234');
  await Promise.all([admin.waitForURL(/nefndir\/\d+\?m=/), admin.click('.form-actions button:has-text("Vista")')]);
  await admin.goto(`${BASE}/stjorn/einstaklingar?q=${encodeURIComponent(`Nefndarformaður ${stamp}`)}`);
  const pRow = admin.locator('table.person-tbl tbody tr').first();
  ok((await pRow.innerText()).includes(`Formaður · Prufunefnd ${stamp}`) && (await pRow.innerText()).includes(`formadur.${stamp}@daemi.is`), 'Einstaklingaskrá: nefndarfólk skráð með hlutverki og netfangi');
  await pRow.locator('a').first().click();
  await admin.waitForURL(/einstaklingar\/\d+/);
  const personUrl = admin.url();
  ok(await admin.locator(`.person-roles li:has-text("formadur.${stamp}@daemi.is")`).count() === 1, 'Einstaklingur er tengiliður í Samskiptum');
  await admin.fill('#e-phone', '666 9999');
  await Promise.all([admin.waitForURL(/m=vistad/), admin.click('.form-actions button:has-text("Vista")')]);
  await admin.goto(nefndUrl);
  await Promise.all([admin.waitForURL(/nefndir\/\d+\?m=/), admin.click('.form-actions button:has-text("Vista")')]);
  await admin.goto(personUrl);
  ok(await admin.inputValue('#e-phone') === '666 9999', 'Handvirk breyting í einstaklingaskrá heldur þegar nefnd er vistuð aftur');
  const tl = await (await admin.request.get(`${BASE}/stjorn/samskipti/tengilidir?q=${encodeURIComponent(`formadur.${stamp}`)}`)).text();
  ok(tl.includes('Stjórn, nefnd eða ráð HSK') && tl.includes(`Nefndarformaður ${stamp}`), 'Samskipti: nefndarmaður með hlutverkið Stjórn, nefnd eða ráð HSK');
  const pcsv = await (await admin.request.get(`${BASE}/stjorn/einstaklingar.csv?hopur=hsk&q=${encodeURIComponent(`Nefndarformaður ${stamp}`)}`)).text();
  ok(pcsv.includes(`formadur.${stamp}@daemi.is`) && pcsv.includes('666 9999'), 'Einstaklingaskrá: listi sóttur sem CSV');
  const anon = await fetch(personUrl, { redirect: 'manual' });
  ok(anon.status >= 300 && anon.status < 400, 'Einstaklingaskrá er lokuð þeim sem eru ekki innskráðir');

  // 3u2. Nýr formaður tekur við: sá fyrri verður óvirkur en sagan heldur sér. Dagsetning fundar verður lokadagur.
  await admin.goto(nefndUrl);
  const fundur = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);
  const fundurIs = `${Number(fundur.slice(8, 10))}.${Number(fundur.slice(5, 7))}.${fundur.slice(0, 4)}`;
  await admin.fill('#f_board_date', fundur);
  await admin.locator('[data-board-row]').first().locator('[name=board_name]').fill(`Nýr formaður ${stamp}`);
  await admin.locator('[data-board-row]').first().locator('[name=board_email]').fill('');
  await Promise.all([admin.waitForURL(/nefndir\/\d+\?m=/), admin.click('.form-actions button:has-text("Vista")')]);
  ok(await admin.locator(`section.panel:has(h2:has-text("Fyrri nefndarmenn")) a:has-text("Nefndarformaður ${stamp}")`).count() === 1, 'Nefnd: fyrri formaður sést undir Fyrri nefndarmenn');
  await admin.goto(personUrl);
  ok(await admin.locator(`.person-roles li:has(.pill:text-is("Óvirkt")):has-text("Prufunefnd ${stamp}")`).count() === 1, 'Einstaklingaskrá: hlutverk þess sem hætti verður Óvirkt');
  ok(await admin.locator(`.timeline li:has-text("Hætti sem Formaður")`).count() >= 1, 'Einstaklingaskrá: ferill sýnir þegar hlutverki lauk');
  await admin.goto(`${BASE}/stjorn/einstaklingar?q=${encodeURIComponent(`Nýr formaður ${stamp}`)}`);
  await admin.locator('table.person-tbl tbody tr a').first().click();
  await admin.waitForURL(/einstaklingar\/\d+/);
  ok(await admin.locator(`.person-roles li:has(.pill:text-is("Virkt")):has-text("Prufunefnd ${stamp}")`).count() === 1, 'Einstaklingaskrá: nýr formaður fær hlutverkið sem Virkt');
  ok((await admin.locator(`.person-roles li:has(.pill:text-is("Virkt")):has-text("Prufunefnd ${stamp}")`).innerText()).includes(`frá ${fundurIs}`), 'Einstaklingaskrá: upphafsdagur hlutverks er dagsetning fundarins');
  // Aftur eins og áður fyrir prófin hér á eftir: sá fyrri verður virkur á ný (sama dag)
  await admin.goto(nefndUrl);
  await admin.locator('[data-board-row]').first().locator('[name=board_name]').fill(`Nefndarformaður ${stamp}`);
  await admin.locator('[data-board-row]').first().locator('[name=board_email]').fill(`formadur.${stamp}@daemi.is`);
  await Promise.all([admin.waitForURL(/nefndir\/\d+\?m=/), admin.click('.form-actions button:has-text("Vista")')]);
  await admin.goto(personUrl);
  ok(await admin.locator(`.person-roles li:has(.pill:text-is("Virkt")):has-text("Prufunefnd ${stamp}")`).count() === 1, 'Einstaklingaskrá: hlutverk verður virkt á ný ef breytingin er dregin til baka');

  // 3u3. Viðurkenning á spjaldi einstaklings, í ferli og á síðunni Afmæli og viðurkenningar
  await admin.goto(personUrl);
  await admin.locator('.honor-add summary').click();
  await admin.fill('#h-title', 'Gullmerki HSK');
  await admin.fill('#h-year', '2025');
  await Promise.all([admin.waitForURL(/m=vistad/), admin.click('.honor-add button:has-text("Skrá viðurkenningu")')]);
  ok(await admin.locator('.honor-row:has-text("Gullmerki HSK")').count() === 1 && await admin.locator('.timeline ul li:has-text("Hlaut Gullmerki HSK")').count() === 1, 'Einstaklingaskrá: viðurkenning skráð og birtist í ferli');
  await admin.goto(`${BASE}/stjorn/einstaklingar/afmaeli`);
  ok(await admin.locator(`table tr:has-text("Nefndarformaður ${stamp}"):has-text("Gullmerki HSK")`).count() === 1, 'Afmæli og viðurkenningar: viðurkenningin er á listanum');
  ok((await admin.goto(`${BASE}/stjorn/einstaklingar/stjornir`)).url().includes('/stjorn/skil?stada=stjorn') && await admin.locator(`#nefndir tr:has-text("Prufunefnd ${stamp}") .pill`).innerText() === 'Uppfærð', 'Staða stjórna (á Skilum félaga): nefnd með nýlegum fundi er uppfærð');

  // 3u3b. Kennitala á spjaldi: fæðingardagur reiknast og sama kennitala á öðrum býður sameiningu
  const ktOf = (ddmm, yyyy) => { for (let i = 20 + Math.floor(Math.random() * 60); i < 99; i++) { const x = ddmm + yyyy.slice(2) + String(i); const sum = [3, 2, 7, 6, 5, 4, 3, 2].reduce((t, w, j) => t + w * Number(x[j]), 0); let k = 11 - (sum % 11); if (k === 11) k = 0; if (k < 10) return x + k + '9'; } };
  // Prófgagnagrunnurinn geymir kennitölur eldri keyrslna: reyna nýja ef sú valda er þegar skráð
  let dd = '', testKt = '';
  for (let tries = 0; tries < 20; tries++) {
    dd = String(1 + Math.floor(Math.random() * 28)).padStart(2, '0');
    testKt = ktOf(dd + '03', '1970');
    if (!testKt) continue;
    await admin.goto(personUrl);
    await admin.fill('#e-kt', testKt);
    await Promise.all([admin.waitForURL(/m=vistad|villa=/), admin.click('button:has-text("Vista kennitölu")')]);
    if (admin.url().includes('m=vistad')) break;
  }
  ok((await admin.locator('main').innerText()).includes(`Fæðingardagur ${dd}.03.1970`), 'Spjald einstaklings: kennitala skráð og fæðingardagur reiknaður úr henni');
  await admin.goto(`${BASE}/stjorn/einstaklingar`);
  await admin.fill('#n-name', `Kt Tvífari ${stamp}`);
  await Promise.all([admin.waitForURL(/einstaklingar\/\d+\?m=vistad/), admin.click('button:has-text("Skrá einstakling")')]);
  await admin.fill('#e-kt', testKt);
  await Promise.all([admin.waitForURL(/villa=/), admin.click('button:has-text("Vista kennitölu")')]);
  ok(await admin.locator(`button:has-text("Sameina við Nefndarformaður ${stamp}")`).count() === 1, 'Spjald einstaklings: kennitala sem er á öðrum býður sameiningu');
  await Promise.all([admin.waitForURL(/m=sameinad/), admin.click(`button:has-text("Sameina við Nefndarformaður ${stamp}")`)]);
  ok(admin.url().startsWith(personUrl.split('?')[0]), 'Spjald einstaklings: sameinað við þann sem á kennitöluna');

  // 3u4. Tvítekning: tveir rithættir sama nafns sameinaðir; annar verður „einnig skráð sem“
  for (const nm of [`Tvítak Prufa ${stamp}`, `Tvitak Prufa ${stamp}`]) {
    await admin.goto(`${BASE}/stjorn/einstaklingar`);
    await admin.fill('#n-name', nm);
    await Promise.all([admin.waitForURL(/einstaklingar\/\d+\?m=vistad/), admin.click('button:has-text("Skrá einstakling")')]);
  }
  await admin.goto(`${BASE}/stjorn/einstaklingar/tvitekningar`);
  const dupRow = admin.locator(`.dup-tbl tbody tr:has-text("Tvítak Prufa ${stamp}"):has-text("Tvitak Prufa ${stamp}")`);
  ok(await dupRow.count() === 1 && (await dupRow.innerText()).includes('Líkt nafn'), 'Tvítekningar: líkt nafn finnst');
  await Promise.all([admin.waitForURL(/m=sameinad/), dupRow.locator('button:has-text("Sameina")').click()]);
  ok(await admin.locator('.flash.ok:has-text("sameinaðir")').count() === 1 && (await admin.locator('main').innerText()).includes('Einnig skráð sem'), 'Tvítekningar: sameinað og hinn rithátturinn skráður');
  await admin.goto(`${BASE}/stjorn/einstaklingar?q=${encodeURIComponent(`Prufa ${stamp}`)}`);
  ok(await admin.locator('table.person-tbl tbody tr').count() === 1, 'Tvítekningar: aðeins einn einstaklingur eftir');

  // 3u5. Samkeyrsla: saga og HSK met borin saman við nöfn í einstaklingaskrá
  await admin.goto(`${BASE}/stjorn/einstaklingar/samkeyrsla`);
  ok((await admin.locator('main').innerText()).includes('tengd sjálfkrafa'), 'Samkeyrsla: síðan opnast með yfirliti');
  const rej = admin.locator('form[action$="/samkeyrsla/hafna"]:visible').first();
  if (await rej.count()) {
    const nm = await rej.locator('input[name=name]').inputValue(), pid = await rej.locator('input[name=person]').inputValue();
    const pair = `form[action$="/samkeyrsla/hafna"]:has(input[name=name][value="${nm.replace(/"/g, '\\"')}"]):has(input[name=person][value="${pid}"])`;
    await Promise.all([admin.waitForNavigation(), rej.locator('button').click()]);
    ok(await admin.locator(pair).count() === 0, 'Samkeyrsla: „Ekki sami“ fjarlægir tillögu');
  }

  // 3v. Hjálparsíða: leit finnur leiðbeiningar og opnar þær
  await admin.goto(`${BASE}/stjorn/hjalp`);
  await admin.fill('#hjalp-leit', 'undirsíða');
  ok(await admin.locator('.help-item:not([hidden])').count() >= 1 && await admin.locator('#ny-sida').evaluate((e) => e.open), 'Hjálp: leit að „undirsíða“ opnar leiðbeiningar um nýja síðu');

  // 3w. Leit efst í vefumsjón (Ctrl K) finnur fólk úr nefnd og leiðbeiningar
  await admin.goto(`${BASE}/stjorn`);
  await admin.keyboard.press('Control+k');
  await admin.keyboard.type(`Nefndarformaður ${stamp}`);
  await Promise.all([admin.waitForURL(/\/stjorn\/leit\?q=/), admin.keyboard.press('Enter')]);
  ok(await admin.locator(`.search-group a:has-text("Nefndarformaður ${stamp}")`).count() === 1, 'Leit í vefumsjón finnur einstakling úr nefnd');
  ok((await (await admin.request.get(`${BASE}/stjorn/leit?q=undirs%C3%AD%C3%B0a`)).text()).includes('/stjorn/hjalp#ny-sida'), 'Leit í vefumsjón finnur leiðbeiningar');

  // 4. Viðburður (mót)
  await admin.goto(`${BASE}/stjorn/vidburdir/nytt`);
  await admin.fill('#f_title', `Héraðsmót ${stamp}`);
  await admin.selectOption('#f_kind', 'mot');
  await admin.selectOption('#f_sport', 'Frjálsíþróttir');
  await admin.fill('#f_starts_at', '2027-01-15T10:00');
  await admin.fill('#f_location', 'Selfoss');
  await admin.click('button[value=published]');
  await admin.waitForURL(/m=birt/);
  testItems.push(['vidburdir', admin.url().match(/vidburdir\/(\d+)/)[1]]);
  ok((await (await fetch(`${BASE}/mot/dagskra?tegund=mot`)).text()).includes(`Héraðsmót ${stamp}`), 'Mót birtist í Mót og viðburðir (sía: mót)');

  // 4a. Hætta við: fer aftur á listann og heldur síum
  await admin.goto(`${BASE}/stjorn/vidburdir?q=${encodeURIComponent('Héraðsmót')}`);
  await Promise.all([admin.waitForURL(`${BASE}/stjorn/vidburdir/nytt`), admin.click('a[href="/stjorn/vidburdir/nytt"]')]);
  await Promise.all([admin.waitForURL(/\/stjorn\/vidburdir\?q=/), admin.click('.form-actions a[data-back]')]);
  await admin.goto(`${BASE}/stjorn/frettir/nytt`);
  await Promise.all([admin.waitForURL(`${BASE}/stjorn/frettir`), admin.click('.form-actions a[data-back]')]);
  await admin.goto(`${BASE}/stjorn/stillingar`);
  await Promise.all([admin.waitForURL(`${BASE}/stjorn`), admin.click('.form-actions a[data-back]')]);
  ok(true, 'Hætta við fer aftur á listann (og heldur síum ef komið var þaðan)');

  // 4b. Skrá úrslit: val á móti úr Mót og viðburðir fyllir út heiti, dagsetningu og grein
  await admin.goto(`${BASE}/stjorn/urslit/nytt`);
  const evVal = await admin.$eval('#f_event_id', (sel, t) => [...sel.options].find((o) => o.textContent.includes(t))?.value, `Héraðsmót ${stamp}`);
  await admin.selectOption('#f_event_id', evVal);
  ok((await admin.inputValue('#f_title')) === `Héraðsmót ${stamp}` && (await admin.inputValue('#f_date')) === '2027-01-15'
    && (await admin.inputValue('#f_sport')) === 'Frjálsíþróttir', 'Skrá úrslit: val á móti fyllir út heiti, dagsetningu og grein');
  // Úrslitatafla er lesin í línur: keppandi fær síðu og kennitölur eru fjarlægðar
  await setRte(admin, '<p><strong>60 m hlaup pilta</strong></p><table><tr><td>Sæti</td><td>Nafn</td><td>Félag</td><td>Tími</td></tr>'
    + '<tr><td>1</td><td>Sólveig Prufudóttir kt. 010203-2390</td><td>Umf. Selfoss</td><td>8,45</td></tr><tr><td>2</td><td>Gunnar Prufuson</td><td>Dímon</td><td>8,90</td></tr></table>');
  await Promise.all([admin.waitForURL(/urslit\/\d+\?m=/), admin.click('button[name=status][value=published]')]);
  const resId = admin.url().match(/urslit\/(\d+)/)[1];
  testItems.push(['urslit', resId]);
  ok(await admin.locator('.entries-panel').innerText().then((t) => /2\s*línur keppenda/.test(t)), 'Vistuð úrslit eru lesin í línur keppenda');
  const resHtml = await (await fetch(`${BASE}/urslit/${resId}`)).text();
  ok(resHtml.includes('href="/mot/keppendur/solveig-prufudottir"') && !resHtml.includes('010203'), 'Nöfn í úrslitum tengjast keppandasíðu og kennitala er fjarlægð');
  const athHtml = await (await fetch(`${BASE}/mot/keppendur/solveig-prufudottir`)).text();
  ok(athHtml.includes(`Héraðsmót ${stamp}`) && athHtml.includes('8,45') && athHtml.includes('/felag/ungmennafelag-selfoss') && athHtml.includes('60 m hlaup pilta'), 'Keppandasíða sýnir mót, grein, árangur og félag');

  // 5. Albúm með myndum
  await admin.goto(`${BASE}/stjorn/myndasofn/nytt`);
  await admin.fill('#f_title', `Albúm ${stamp}`);
  await admin.click('button:has-text("Vista")');
  await admin.waitForURL(/myndasofn\/\d+\?m=/);
  await admin.setInputFiles('.upload-drop input[type=file]', ['seed/media/ithrottaeldhugi.jpg', 'seed/media/sjalfbodalidar.png']);
  await admin.waitForSelector('.photo-grid figure:nth-child(2)', { timeout: 20000 });
  ok(await admin.locator('.photo-grid figure').count() === 2, 'Tvær myndir hlaðnar í albúm');
  // Röð mynda er 1, 2, 3 …; mynd sem fær röð 0 fer fremst og síðan er númerað upp á nýtt
  ok((await admin.inputValue('.photo-grid figure:nth-child(1) input[name^=sort_]')) === '1' && (await admin.inputValue('.photo-grid figure:nth-child(2) input[name^=sort_]')) === '2', 'Röð mynda er númeruð 1, 2');
  const secondSrc = await admin.getAttribute('.photo-grid figure:nth-child(2) img', 'src');
  await admin.fill('.photo-grid figure:nth-child(2) input[name^=sort_]', '0');
  await Promise.all([admin.waitForURL(/m=myndir/), admin.click('button:has-text("Vista myndatexta og röð")')]);
  ok((await admin.getAttribute('.photo-grid figure:nth-child(1) img', 'src')) === secondSrc && (await admin.inputValue('.photo-grid figure:nth-child(2) input[name^=sort_]')) === '2', 'Breytt röð mynda vistast og er númeruð upp á nýtt');

  // 5a0. Draga mynd til innan albúms breytir röðinni
  const firstBefore = await admin.getAttribute('.photo-grid figure:nth-child(1) img', 'src');
  await admin.locator('.photo-grid figure:nth-child(2)').dragTo(admin.locator('.photo-grid figure:nth-child(1)'), { targetPosition: { x: 5, y: 40 } });
  const hintShown = await admin.locator('[data-reorder-hint]').isVisible();
  await Promise.all([admin.waitForURL(/m=myndir/), admin.click('button:has-text("Vista myndatexta og röð")')]);
  ok(hintShown && (await admin.getAttribute('.photo-grid figure:nth-child(2) img', 'src')) === firstBefore && await admin.locator('[data-drop-album]').count() > 0,
    'Draga mynd innan albúms breytir röðinni og albúmsreitir til að draga á birtast');

  // 5a. Færa mynd úr einu albúmi í annað
  const srcAlbumUrl = admin.url().split('?')[0];
  await admin.goto(`${BASE}/stjorn/myndasofn/nytt`);
  await admin.fill('#f_title', `Albúm B ${stamp}`);
  await admin.click('button:has-text("Vista")');
  await admin.waitForURL(/myndasofn\/\d+\?m=/);
  const targetAlbumId = admin.url().match(/myndasofn\/(\d+)/)[1];
  await admin.goto(srcAlbumUrl);
  const movedSrc = await admin.getAttribute('.photo-grid figure:nth-child(2) img', 'src');
  await admin.check('.photo-grid figure:nth-child(2) input[name^=move_]');
  await admin.selectOption('#move_to', targetAlbumId);
  await Promise.all([admin.waitForURL(/m=fluttar/), admin.click('[data-move-btn]')]);
  const leftInSource = await admin.locator('.photo-grid figure').count();
  await admin.goto(`${BASE}/stjorn/myndasofn/${targetAlbumId}`);
  ok(leftInSource === 1 && await admin.locator('.photo-grid figure').count() === 1 && (await admin.getAttribute('.photo-grid figure img', 'src')) === movedSrc,
    'Mynd færð úr einu albúmi í annað');
  await admin.goto(srcAlbumUrl);

  // 5b. Myndir og skjöl: eyða ónotaðri skrá; skrá sem er notuð í myndasafni er ekki eytt
  const usedSrc = await admin.getAttribute('.photo-grid figure img', 'src');
  await admin.goto(`${BASE}/stjorn/skrar?uppruni=nyjar`);
  await Promise.all([admin.waitForEvent('load'), admin.setInputFiles('.upload-drop input[type=file]', ['seed/media/sjalfbodalidar.png'])]);
  const newest = await admin.getAttribute('.media-grid figure:first-child button[name=key]', 'value');
  await Promise.all([admin.waitForURL(/eytt=1/), admin.click('.media-grid figure:first-child button[name=key]')]);
  const gone = (await fetch(`${BASE}/media/${newest}`)).status === 404;
  const usedKey = usedSrc.replace(/^\/media\//, '');
  await admin.goto(`${BASE}/stjorn/skrar?uppruni=nyjar`);
  await admin.check(`input[name=keys][value="${usedKey}"]`);
  await Promise.all([admin.waitForURL(/eytt=0/), admin.click('.media-select-bar button[name=bulk]')]);
  ok(gone && (await admin.textContent('.flash')).includes(`Albúm ${stamp}`) && (await fetch(`${BASE}${usedSrc}`)).status === 200,
    'Myndir og skjöl: ónotaðri skrá eytt en skrá í myndasafni haldið');

  // 5c. Félagsaðgangur sér aðeins skrár síns félags; stjórnandi sér allt
  await admin.goto(`${BASE}/stjorn`);
  const synClub = await admin.$eval('#syn optgroup option', (o) => o.value);
  await Promise.all([admin.waitForURL(`${BASE}/stjorn`), admin.selectOption('#syn', synClub)]);
  await admin.waitForSelector('.view-banner');
  await admin.goto(`${BASE}/stjorn/skrar`);
  const adminFileHidden = await admin.locator(`.media-grid img[src="${usedSrc}"], input[name=keys][value="${usedKey}"]`).count() === 0;
  await Promise.all([admin.waitForEvent('load'), admin.setInputFiles('.upload-drop input[type=file]', ['seed/media/sjalfbodalidar.png'])]);
  const clubKey = await admin.getAttribute('.media-grid figure:first-child button[name=key]', 'value');
  await Promise.all([admin.waitForURL(`${BASE}/stjorn`), admin.click('.view-banner button')]);
  await admin.locator('.view-banner').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
  await admin.goto(`${BASE}/stjorn/skrar?uppruni=nyjar`);
  ok(adminFileHidden && !!clubKey && await admin.locator(`input[name=keys][value="${clubKey}"]`).count() === 1,
    'Félagsaðgangur sér aðeins skrár síns félags en stjórnandi sér þær allar');
  await Promise.all([admin.waitForURL(/eytt=1/), admin.click(`.media-grid figure:has(input[value="${clubKey}"]) button[name=key]`)]);

  // 6. Bjóða formanni
  await admin.goto(`${BASE}/stjorn/notendur`);
  const clubEmail = `formadur.${stamp}@gmail.com`;
  await admin.fill('#email', clubEmail);
  await admin.fill('#name', 'Prófunar Formaður');
  await admin.selectOption('#club_id', { label: 'Ungmennafélag Selfoss' });
  ok(await admin.locator('#password').count() === 0, 'Nýr notandi: engir lykilorðsreitir');
  const nuLeit = await admin.request.get(`${BASE}/stjorn/notendur/leit.json?q=${encodeURIComponent('Fulltrúi Eitt')}`);
  const nuRows = nuLeit.ok() ? await nuLeit.json() : null;
  ok(Array.isArray(nuRows) && nuRows.every((r) => r.kind === 'person' || r.kind === 'tengilidur'), 'Nýr notandi: nafnaleit sýnir aðeins einstaklingaskrá og tengiliði');
  await admin.click('button:has-text("Stofna notanda")');
  await admin.waitForURL(/m=(stofnadur|bodid)/);

  // 6b. Hlutverk: nýtt hlutverk með Myndasöfnum, tímabundinn notandi sér aðeins það svæði; útrunninn aðgangur virkar ekki
  await admin.goto(`${BASE}/stjorn/notendur/hlutverk/nytt`);
  await admin.fill('#rname', `Ljósmyndari ${stamp}`);
  await admin.check('input[name=areas][value=myndasofn]');
  await admin.click('button:has-text("Vista hlutverk")');
  await admin.waitForURL(/hlutverk/);
  ok(await admin.locator(`.role-row:has-text("Ljósmyndari ${stamp}") .chip:has-text("Myndasöfn")`).count() === 1, 'Nýtt hlutverk birtist með aðgangsspjöldum');
  const photoEmail = `ljosmyndari.${stamp}@gmail.com`;
  await admin.fill('#email', photoEmail);
  await admin.fill('#name', 'Prófunar Ljósmyndari');
  await admin.fill('#phone', '899 1234');
  await admin.selectOption('#role', { label: `Ljósmyndari ${stamp}` });
  await admin.fill('#expires_at', '2099-12-31');
  await admin.click('button:has-text("Stofna notanda")');
  await admin.waitForURL(/m=(stofnadur|bodid)/);
  ok((await admin.content()).includes('Gildir til 31. desember 2099'), 'Tímabundinn aðgangur sést í notendalista');
  ok(await admin.locator('a[href="tel:8991234"]').count() >= 1, 'Símanúmer notanda sést í notendalista');
  const photo = await newPage();
  photo.on('dialog', (d) => d.accept());
  await photo.goto(`${BASE}/stjorn/innskraning/gleymt`);
  await photo.fill('#email', photoEmail);
  await photo.click('button:has-text("Senda tengil")');
  await photo.locator('.dev-box a').click(); await photo.click('form[action="/stjorn/innskra"] button');
  await photo.waitForURL(/adgangur/);
  await photo.goto(`${BASE}/stjorn`);
  await photo.waitForURL(/\/stjorn\/myndasofn/);
  ok(await photo.locator('.side nav a:not([href="/stjorn/hjalp"])').count() === 1 && await photo.locator('.side nav a:has-text("Myndasöfn")').count() === 1, 'Notandi með hlutverk sér aðeins Myndasöfn og lendir þar við innskráningu');
  ok((await photo.goto(`${BASE}/stjorn/frettir`)).status() === 403 && (await photo.goto(`${BASE}/stjorn/sidur`)).status() === 403, 'Notandi með hlutverk kemst ekki í önnur svæði');
  ok((await photo.goto(`${BASE}/stjorn/myndasofn/nytt`)).status() === 200, 'Notandi með hlutverk getur búið til albúm');
  // Útrunninn aðgangur: setan hættir að gilda og ekki er hægt að skrá sig inn aftur
  await admin.click(`a:has-text("Prófunar Ljósmyndari")`);
  await admin.fill('#expires_at', '2020-01-01');
  await admin.click('button:has-text("Vista")');
  await admin.waitForURL(/m=vistad/);
  ok((await photo.goto(`${BASE}/stjorn/myndasofn`)).url().includes('innskraning'), 'Útrunninn aðgangur: notandinn er skráður út');
  ok(!(await login(await newPage(), photoEmail)), 'Útrunninn aðgangur: getur ekki skráð sig inn');
  await admin.goto(`${BASE}/stjorn/notendur`);
  await admin.locator(`.role-row:has-text("Ljósmyndari ${stamp}") button:has-text("Eyða")`).click();
  await admin.waitForURL(/m=vistad/);
  ok(await admin.locator(`.role-row:has-text("Ljósmyndari ${stamp}")`).count() === 0, 'Hlutverki eytt');

  // 7. Formaður sendir inn frétt
  const club = await newPage();
  ok(await login(club, clubEmail), 'Formaður skráir sig inn með Gmail-netfangi');
  ok(!(await login(await newPage(), `okunnugur.${stamp}@gmail.com`)), 'Óboðið netfang fær ekki aðgang');
  const denied = await club.goto(`${BASE}/stjorn/sidur`);
  ok(denied.status() === 403, 'Formaður hefur ekki aðgang að síðum');
  ok((await club.goto(`${BASE}/stjorn/samskipti`)).status() === 404 && await club.locator('.side a:has-text("Samskipti")').count() === 0, 'Formaður sér ekki Samskipti');
  // Mótakerfið er aukaverk sem er lokað sjálfgefið (rofinn motakerfi_opid)
  ok((await club.goto(`${BASE}/stjorn/mot`)).status() === 404 && await club.locator('.side a[href="/stjorn/mot"]').count() === 0, 'Formaður sér ekki Mótakerfi meðan það er lokað');
  await club.goto(`${BASE}/stjorn/frettir/nytt`);
  ok(await club.locator('#f_kind').count() === 0, 'Formaður sér ekki reiti sem eru aðeins fyrir starfsfólk');
  await club.fill('#f_title', `Frétt frá félagi ${stamp}`);
  await setRte(club, '<p>Frá Umf. Selfoss.</p>');
  await club.click('button[value=pending]');
  await club.waitForURL(/m=sent/);
  const pendingId = club.url().match(/frettir\/(\d+)/)[1];
  ok(!(await (await fetch(`${BASE}/frettir`)).text()).includes(`Frétt frá félagi ${stamp}`), 'Innsend frétt er ekki birt fyrr en hún er samþykkt');

  // 8. Formaður uppfærir sitt félag
  await club.click('a:has-text("Mitt félag")');
  await club.locator('[data-board-row]').first().locator('[data-board-role]').selectOption('Formaður');
  await club.locator('[data-board-row]').first().locator('[name=board_name]').fill('Prófunar Formaður');
  await club.click('button:has-text("Vista")');
  await club.waitForURL(/m=vistad/);
  ok((await (await fetch(`${BASE}/felag/ungmennafelag-selfoss`)).text()).includes('Prófunar Formaður'), 'Formaður uppfærði upplýsingar um félagið');
  const other = await club.goto(`${BASE}/stjorn/felog/1`);
  ok(other.status() === 403, 'Formaður getur ekki breytt öðru félagi');

  // 8b. Skil félags: formaður skráir skil, fulltrúar og skattur reiknast, skrifstofa sér í yfirliti; annað félag lokað
  await club.goto(`${BASE}/stjorn/felog`);
  await club.click('a:has-text("Mitt félag")');
  await club.click('.subtabs a:has-text("Skil")');
  await club.fill('#agm_date', '2026-03-10');
  await club.check('input[name=report_done]');
  await club.fill('#members_total', '1082');
  await club.fill('#members_18', '600');
  const liveDel = await club.textContent('[data-skil-delegates]');
  await Promise.all([club.waitForURL(/skil.*m=vistad/), club.click('button:has-text("Vista skil")')]);
  const clubId = club.url().match(/felog\/(\d+)\/skil/)[1];
  ok(liveDel.trim() === '5' && (await club.textContent('[data-skil-delegates]')).trim() === '5' && await club.locator('.skil-steps li.done').count() >= 3,
    'Skil félags vistast og fulltrúar reiknast (1082 félagsmenn = 5 fulltrúar)');
  // Stjórn félagsins er hluti af skilunum: aðalfundur í skilum verður dagsetning stjórnar, og stjórnin er uppfærð eftir að hún er vistuð
  ok(await club.locator('section:has(h2:has-text("Stjórn félagsins"))').count() === 1, 'Skil félags sýna stöðu stjórnar');
  await club.click('a:has-text("Uppfæra stjórn")');
  ok(await club.inputValue('#f_board_date') === '2026-03-10', 'Aðalfundur úr skilum er dagsetning stjórnar hjá félaginu');
  await Promise.all([club.waitForURL(/felog\/\d+\?m=/), club.click('.form-actions button:has-text("Vista")')]);
  await club.goto(`${BASE}/stjorn/felog/${clubId}/skil`);
  ok(await club.locator('.skil-steps li.done:has-text("Stjórn uppfærð")').count() === 1, 'Stjórn uppfærð eftir að félagið fer yfir hana');
  const otherSkil = await club.goto(`${BASE}/stjorn/felog/${clubId === '1' ? 2 : 1}/skil`);
  ok(otherSkil.status() === 403 && (await club.goto(`${BASE}/stjorn/skil`)) && club.url().includes(`/felog/${clubId}/skil`), 'Formaður sér aðeins skil síns félags');
  await admin.goto(`${BASE}/stjorn/skil`);
  const skilRow = admin.locator(`.skil-table tr:has(a[href^="/stjorn/felog/${clubId}/skil"])`);
  ok((await skilRow.textContent()).includes('1.082') && (await skilRow.textContent()).includes('105.000'), 'Skrifstofa sér skil félagsins í yfirliti með skatti (600 × 175 kr.)');

  // 8c. Héraðsþing: kvóti úr skilum fyrra árs, formaður skráir kjörbréf, skrifstofa sér fulltrúa og merkir mætingu
  await admin.goto(`${BASE}/stjorn/heradsthing/nytt`);
  await admin.fill('#title', `Héraðsþing prufa ${stamp}`);
  await admin.fill('#date', `${new Date().getFullYear() + 1}-03-18`);  // þingið er árið eftir skilaárið (skil eru skráð fyrir líðandi ár)
  await Promise.all([admin.waitForURL(/heradsthing\/\d+\?m=/), admin.click('.form-actions button:has-text("Vista")')]);
  const thingId = admin.url().match(/heradsthing\/(\d+)/)[1];
  testThings.add(thingId);
  await club.goto(`${BASE}/stjorn/felog/${clubId}/thing`);
  const delRows = await club.locator('input[name=main_name]').count();
  await club.locator('input[name=main_name]').nth(0).fill(`Fulltrúi Eitt ${stamp}`);
  await club.locator('input[name=main_name]').nth(1).fill(`Fulltrúi Tvö ${stamp}`);
  // Kennitala fyrsta fulltrúans (gild, slembin); sá seinni fær enga og birtist sem „vantar“
  const dkt = (() => { for (;;) { const d = String(1 + Math.floor(Math.random() * 28)).padStart(2, '0'), m = String(1 + Math.floor(Math.random() * 12)).padStart(2, '0'); const b = d + m + '85' + String(20 + Math.floor(Math.random() * 79)); const sum = [3, 2, 7, 6, 5, 4, 3, 2].reduce((t, w, j) => t + w * Number(b[j]), 0); let k = 11 - (sum % 11); if (k === 11) k = 0; if (k < 10) return b + k + '9'; } })();
  await club.locator('input[name=main_kt]').nth(0).fill(dkt);
  await club.locator('input[name=alt_name]').nth(0).fill(`Varamaður ${stamp}`);
  await Promise.all([club.waitForURL(/thing\?m=vistad/), club.click('button:has-text("Vista kjörbréf")')]);
  ok(delRows === 5 && await club.locator(`input[name=main_name][value="Fulltrúi Tvö ${stamp}"]`).count() === 1, 'Formaður skráir kjörbréf: kvóti 5 fulltrúar úr skilum ársins á undan');
  ok(!(await club.content()).includes(dkt) && /^Skráð \(f\. \d\d\.\d\d\.1985\)$/.test(await club.locator('input[name=main_kt]').nth(0).getAttribute('placeholder')), 'Kjörbréf: kennitala vistuð, formaður sér aðeins fæðingardag');
  ok((await club.locator('.flash.err').allTextContents()).some((t) => t.includes(`Kennitölu vantar fyrir: Fulltrúi Tvö ${stamp}`)), 'Kjörbréf: bent á fulltrúa sem vantar kennitölu');
  // Einstaklingaskrá: leit finnur keppanda úr úrslitum (Sólveig úr úrslitum hér að ofan) og skráning tengist keppandasíðunni
  const sj = await (await admin.request.get(`${BASE}/stjorn/einstaklingar.json?q=${encodeURIComponent('Sólveig Prufudóttir')}`)).json();
  ok(sj.some((p) => p.key === 'solveig-prufudottir' && (p.kind === 'keppandi' ? p.info.includes('í úrslitum') : true)), 'Leit í einstaklingaskrá finnur keppanda úr úrslitum');
  const sim = await (await admin.request.get(`${BASE}/stjorn/einstaklingar.json?q=${encodeURIComponent('Sólrún Prufudóttir')}`)).json();
  ok(sim.some((p) => p.key === 'solveig-prufudottir' && p.similar), 'Leit sýnir líkt nafn (sama föðurnafn, svipað fornafn)');
  await admin.goto(`${BASE}/stjorn/felog/${clubId}/thing`);
  await admin.locator('input[name=alt_name]').nth(1).pressSequentially('Sólveig Prufud', { delay: 20 });
  await admin.locator('.mot-psuggest button:has-text("Sólveig Prufudóttir")').first().click();
  await Promise.all([admin.waitForURL(/thing\?m=vistad/), admin.click('button:has-text("Vista kjörbréf")')]);
  const sj2 = await (await admin.request.get(`${BASE}/stjorn/einstaklingar.json?q=${encodeURIComponent('Sólveig Prufudóttir')}`)).json();
  ok(sj2.some((p) => p.kind === 'person' && p.key === 'solveig-prufudottir'), 'Val á keppanda úr úrslitum býr til einstakling tengdan keppandasíðunni');

  // Yfirferð gagna: ein síða fyrir misræmi, tvískráningar, leiðréttingar, tengingar og hreinsun
  // Athugasemdir (fyrsti flipinn): skrá með skjáskoti, mynd aðeins fyrir starfsmenn, merkja lagað, eyða
  await admin.goto(`${BASE}/stjorn/yfirferd`);
  ok(await admin.locator('.subtabs a.on[href$="athugasemdir"]').count() === 1, 'Yfirferð gagna opnast á Athugasemdum');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await admin.fill('#ath-body', `Prufuathugasemd ${stamp}`);
  await admin.setInputFiles('#ath-files', { name: 'skjaskot.png', mimeType: 'image/png', buffer: png });
  const athAt = new Date();
  await Promise.all([admin.waitForURL(/m=ath-skrad/), admin.click('button:has-text("Skrá athugasemd")')]);
  const ath = admin.locator(`.ath-item:has-text("Prufuathugasemd ${stamp}")`);
  const shot = await ath.locator('.ath-shots img').getAttribute('src');
  // Tíminn kl. 00:00 er ekki sýndur (timeOf), svo athugasemd sem skráð er á miðnætti (UTC) sýnir aðeins dagsetningu
  const athMidnight = [athAt, new Date()].some((d) => d.getUTCHours() === 0 && d.getUTCMinutes() === 0);
  const athHead = await ath.locator('h3').textContent();
  ok(await ath.count() === 1 && (/\d{4} kl\. \d\d:\d\d/.test(athHead) || (athMidnight && /\d{4}\s*$/.test(athHead))) && (await admin.request.get(BASE + shot)).status() === 200,
    'Athugasemd skráð með dagsetningu, tíma og skjáskoti');
  ok((await club.request.get(BASE + shot, { maxRedirects: 0 })).status() !== 200, 'Skjáskot athugasemda eru ekki opin öðrum en starfsmönnum');
  await ath.locator('summary:has-text("Afgreiða")').click();
  await ath.locator('input[name=status][value=lagad]').check();
  await Promise.all([admin.waitForURL(/m=ath-vistad/), ath.locator('button:has-text("Vista")').click()]);
  ok(await admin.locator(`.ath-item:has-text("Prufuathugasemd ${stamp}")`).count() === 0, 'Lagfærð athugasemd hverfur úr opnum');
  await admin.goto(`${BASE}/stjorn/yfirferd?flipi=athugasemdir&stada=lagad`);
  await ath.locator('summary:has-text("Afgreiða")').click();
  await Promise.all([admin.waitForURL(/m=ath-eytt/), ath.locator('button:has-text("Eyða")').click()]);
  ok((await admin.request.get(BASE + shot)).status() === 404, 'Eyðing athugasemdar eyðir skjáskotinu');

  await admin.goto(`${BASE}/stjorn/yfirferd?flipi=misraemi`);
  ok(await admin.locator('.side a[href="/stjorn/yfirferd"]').count() === 1 && await admin.locator('.mis-item').count() > 0, 'Yfirferð gagna: í valmynd, misræmi úr skjalinu birtist');
  const mis = admin.locator('.mis-item').first();
  const misTitle = await mis.locator('h3').textContent();
  await mis.locator('summary:has-text("Afgreiða")').click();
  await mis.locator('input[name=status][value=stadfest]').check();
  await mis.locator('textarea[name=note]').fill(`Prófun ${stamp}`);
  await Promise.all([admin.waitForURL(/m=mis-vistad/), mis.locator('button:has-text("Vista")').click()]);
  ok(await admin.locator(`.mis-item h3:text-is("${misTitle}")`).count() === 0, 'Staðfest misræmi hverfur úr óafgreiddum');
  await admin.goto(`${BASE}/stjorn/yfirferd?flipi=misraemi&stada=stadfest`);
  const done = admin.locator(`.mis-item:has(h3:text-is("${misTitle}"))`);
  ok(await done.count() === 1 && (await done.textContent()).includes(`Prófun ${stamp}`), 'Staðfest misræmi sést með athugasemd');
  await done.locator('summary:has-text("Afgreiða")').click();
  await done.locator('input[name=status][value=opid]').check();
  await done.locator('textarea[name=note]').fill('');
  await Promise.all([admin.waitForURL(/m=mis-vistad/), done.locator('button:has-text("Vista")').click()]);
  await admin.goto(`${BASE}/stjorn/yfirferd?flipi=tengingar`);
  ok(await admin.locator(`td:has-text("Fulltrúi Tvö ${stamp}")`).count() === 1, 'Óvissar tengingar: þingfulltrúi án kennitölu er ótengdur');
  await Promise.all([admin.waitForURL(/tengt=/), admin.click('button:has-text("Tengja sjálfkrafa")')]);
  ok(await admin.locator(`td:has-text("Fulltrúi Tvö ${stamp}")`).count() === 0 && (await admin.locator('.flash.ok').textContent()).includes('Tengdir'), 'Sjálfvirk tenging tengir ótvíræð nöfn');
  for (const t of ['tviskraning', 'leidrettingar']) {
    await admin.goto(`${BASE}/stjorn/yfirferd?flipi=${t}`);
    ok(await admin.locator(`.subtabs a.on[href$="${t}"]`).count() === 1, `Yfirferð gagna: flipinn ${t} birtist`);
  }
  ok((await club.request.get(`${BASE}/stjorn/yfirferd`)).status() === 403, 'Yfirferð gagna er aðeins fyrir starfsmenn HSK');

  await admin.goto(`${BASE}/stjorn/heradsthing/${thingId}/fulltruar`);
  const thingRow = admin.locator(`.skil-table tr:has(a[href="/stjorn/felog/${clubId}/thing"])`);
  await thingRow.locator('label:has-text("Fulltrúi Eitt") input').check();
  // Fulltrúi Tvö mætti ekki; varamaður af kjörbréfi mætti í hans stað. Fulltrúi Þrjú (ekki skráður) fær varamann utan kjörbréfs.
  const twoRow = thingRow.locator('[data-att]:has-text("Fulltrúi Tvö")');
  await twoRow.locator('select').selectOption({ label: `Varamaður: Varamaður ${stamp}` });
  await Promise.all([admin.waitForURL(/fulltruar\?m=vistad/), admin.click('button:has-text("Vista mætingu")')]);
  const listi = await (await admin.request.get(`${BASE}/stjorn/heradsthing/${thingId}/fulltruar/listi`)).text();
  ok(await admin.locator(`.skil-table tr:has(a[href="/stjorn/felog/${clubId}/thing"]) label:has-text("Fulltrúi Eitt") input`).isChecked()
    && listi.includes(`Fulltrúi Tvö ${stamp}`), 'Skrifstofa sér fulltrúa á þinginu, merkir mætingu og prentar mætingarlista');
  ok(await admin.locator(`.skil-table tr:has(a[href="/stjorn/felog/${clubId}/thing"]) [data-att].is-sub:has-text("Fulltrúi Tvö")`).count() === 1
    && listi.includes(`<td>Varamaður ${stamp}</td>`), 'Varamaður merktur mættur í stað aðalfulltrúa og sést á mætingarlista');
  const twoRow2 = admin.locator(`.skil-table tr:has(a[href="/stjorn/felog/${clubId}/thing"]) [data-att]:has-text("Fulltrúi Tvö")`);
  await twoRow2.locator('select').selectOption('annar');
  await twoRow2.locator('input[data-att-other]').fill(`Óvæntur Varamaður ${stamp}`);
  await Promise.all([admin.waitForURL(/fulltruar\?m=vistad/), admin.click('button:has-text("Vista mætingu")')]);
  const listi2 = await (await admin.request.get(`${BASE}/stjorn/heradsthing/${thingId}/fulltruar/listi`)).text();
  ok(listi2.includes(`<td>Óvæntur Varamaður ${stamp}</td>`) && !listi2.includes(`<td>Varamaður ${stamp}</td>`), 'Varamaður utan kjörbréfs skráður í stað aðalfulltrúa');

  // Hreinsun prufugagna: listi, staðfesting krafist, eyðir aðeins völdu
  // Hreinsunarlistinn getur verið hægur á prufugagnagrunni með mörgum skrám
  await admin.goto(`${BASE}/stjorn/hreinsun`, { timeout: 90000 });
  const subRow = admin.locator(`tr:has-text("Óvæntur Varamaður ${stamp}")`);
  ok(await subRow.count() === 1 && await admin.locator('h2:has-text("Þingfulltrúar og mæting")').count() === 1, 'Hreinsun sýnir prufugögn flokkuð');
  const clubFetch = await club.request.get(`${BASE}/stjorn/hreinsun`);
  ok(clubFetch.status() === 403, 'Hreinsun er aðeins fyrir stjórnendur');
  await admin.evaluate(() => document.querySelectorAll('input[name=x]').forEach((b) => { b.checked = false; }));
  await subRow.locator('input[name=x]').check();
  await admin.fill('#hr-ok', 'EYÐA');
  await Promise.all([admin.waitForURL(/flipi=hreinsun.*m=/, { timeout: 90000 }), admin.click('button:has-text("Eyða völdum atriðum")', { timeout: 90000 })]);
  ok((await admin.locator('.flash.ok').textContent()).includes('1 þingfulltrúum'), 'Hreinsun eyðir völdu atriði og segir frá');
  const listi3 = await (await admin.request.get(`${BASE}/stjorn/heradsthing/${thingId}/fulltruar/listi`)).text();
  ok(!listi3.includes(`Óvæntur Varamaður ${stamp}`) && listi3.includes(`Fulltrúi Eitt`), 'Hreinsun eyddi aðeins völdum fulltrúa');
  const noConfirm = await admin.request.post(`${BASE}/stjorn/hreinsun`, { form: { x: 'notendur:1', stadfesta: 'nei' }, maxRedirects: 0 });
  ok(noConfirm.status() === 302 && (noConfirm.headers().location ?? '').includes('villa='), 'Hreinsun án staðfestingar er hafnað');
  await admin.goto(`${BASE}/stjorn/heradsthing/${thingId}`);
  await Promise.all([admin.waitForURL(/m=eytt/), admin.click('form.danger-zone button')]);
  testThings.delete(thingId);

  // 9. Stjórnandi samþykkir
  await admin.goto(`${BASE}/stjorn`);
  ok(await admin.locator(`text=Frétt frá félagi ${stamp}`).count() > 0, 'Innsend frétt birtist í biðröð stjórnanda');
  await admin.goto(`${BASE}/stjorn/frettir/${pendingId}`);
  await admin.click('button:has-text("Samþykkja og birta")');
  await admin.waitForURL(/m=samthykkt/);
  ok((await (await fetch(`${BASE}/frettir`)).text()).includes(`Frétt frá félagi ${stamp}`), 'Samþykkt frétt birtist á vefnum');

  // 10. Breytingasaga
  await admin.goto(`${BASE}/stjorn/saga/news/${pendingId}`);
  ok(await admin.locator('td:has-text("Samþykkti")').count() > 0, 'Breytingasaga skráir samþykkt');
} catch (e) {
  console.error(e);
  failures++;
} finally {
  for (const [type, id] of testItems.reverse()) {
    const r = await adminPage?.request.post(`${BASE}/stjorn/${type}/${id}/eyda`, { maxRedirects: 0 }).catch(() => null);
    if (!r || r.status() >= 400) console.log(`Gat ekki eytt ${type}/${id}`);
  }
  for (const id of testThings) {
    const r = await adminPage?.request.post(`${BASE}/stjorn/heradsthing/${id}/eyda`, { maxRedirects: 0 }).catch(() => null);
    console.log(r && r.status() < 400 ? `Prufuþingi ${id} eytt` : `Gat ekki eytt prufuþingi ${id}`);
  }
  await browser.close();
}
console.log(failures ? `\n${failures} próf mistókust` : '\nÖll próf stóðust');
process.exit(failures ? 1 : 0);
