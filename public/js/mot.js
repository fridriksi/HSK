// Mótakerfi: skráning árangurs í síma. Formið er sent með fetch; ef netið bregst er skráningin geymd í
// símanum (localStorage) og send sjálfkrafa þegar samband kemst á aftur. Ekkert tapast þótt netið detti út í höllinni.
(() => {
  const form = document.querySelector('[data-mot-form]');
  if (!form) return;
  const KEY = 'mot-queue';
  const note = form.querySelector('[data-mot-offline]');
  const saved = form.querySelector('[data-mot-saved]');
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
  const write = (q) => { try { localStorage.setItem(KEY, JSON.stringify(q)); } catch { /* fullt eða lokað */ } };
  const show = () => {
    const q = read();
    if (!note) return;
    note.hidden = q.length === 0;
    note.textContent = q.length ? `${q.length} ${q.length === 1 ? 'skráning bíður' : 'skráningar bíða'} eftir netsambandi og ${q.length === 1 ? 'verður send' : 'verða sendar'} sjálfkrafa. Ekki loka vafranum.` : '';
  };
  const send = async (item) => {
    const body = new URLSearchParams(item.data);
    const r = await fetch(item.url, { method: 'POST', body, headers: { 'x-mot-fetch': '1' }, credentials: 'same-origin' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  };
  // Aðeins breyttar línur eru sendar (allir reitir línunnar, því tilraunir og hæðir eru vistaðar saman) ásamt útgáfu línunnar.
  // Þannig getur gömul færsla úr síma ekki skrifað yfir reiti sem hún breytti ekki, og netþjónninn hafnar línu sem annar hefur breytt.
  const ENTRY = /^(s|f|l|h|po|r|a|aw|ht)_(\d+)(_|$)/;
  const isChanged = (el) => {
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked !== el.defaultChecked;
    if (el.tagName === 'SELECT') return [...el.options].some((o) => o.selected !== o.defaultSelected);
    return el.value !== el.defaultValue;
  };
  const changedData = () => {
    const fields = [...form.elements].filter((el) => el.name && !el.disabled && el.type !== 'submit' && el.type !== 'button');
    const entries = new Set();
    const out = [];
    for (const el of fields) { const m = el.name.match(ENTRY); if (m && isChanged(el)) entries.add(m[2]); }
    for (const el of fields) {
      const m = el.name.match(ENTRY);
      const v = el.name.match(/^v_(\d+)$/);
      const keep = m ? entries.has(m[2]) : v ? entries.has(v[1]) : el.type !== 'hidden' && isChanged(el) && el.name !== 'add_athlete';
      if (!keep) continue;
      if ((el.type === 'checkbox' || el.type === 'radio') && !el.checked) continue;
      out.push([el.name, String(el.value)]);
      // Reitir greinarinnar (staða, vindur, hæðir) fara með upphaflegu gildi svo netþjónninn sjái ef annar breytti þeim
      if (!m && !v) out.push(['o_' + el.name, el.tagName === 'SELECT' ? ([...el.options].find((o) => o.defaultSelected) || el.options[0] || { value: '' }).value : el.defaultValue]);
    }
    return out;
  };
  // Ný færsla fyrir sömu grein sameinast þeirri sem bíður: nýjustu gildin gilda en útgáfa línu er sú sem síðan var opnuð með
  const enqueue = (item) => {
    const q = read();
    const prev = q.find((x) => x.url === item.url);
    if (!prev) { q.push(item); write(q); return; }
    const map = new Map(prev.data);
    for (const [k, v] of item.data) if (!((k.startsWith('v_') || k.startsWith('o_')) && map.has(k))) map.set(k, v);
    prev.data = [...map.entries()];
    prev.at = item.at;
    write(q);
  };
  const report = (res) => {
    const msg = (res && res.problems || []).join(' ');
    if (msg) { try { sessionStorage.setItem('mot-msg', msg); } catch { /* lokað */ } }
  };
  let flushing = false;
  const flush = async () => {
    if (flushing) return;
    flushing = true;
    try {
      let q = read();
      while (q.length) {
        try { report(await send(q[0])); } catch { break; }
        q = read().slice(1);
        write(q);
      }
    } finally { flushing = false; show(); }
  };
  form.addEventListener('submit', async (ev) => {
    const submitter = ev.submitter;
    // Að bæta keppanda við fer eðlilega leið (síðan þarf að endurhlaðast)
    if (submitter && submitter.name === 'do') return;
    ev.preventDefault();
    const data = changedData();
    if (!data.length) { if (saved) saved.textContent = 'Engar breytingar til að vista.'; return; }
    const item = { url: form.action, data, at: Date.now() };
    const btn = form.querySelector('.mot-save .btn');
    if (btn) btn.disabled = true;
    try {
      await flush();
      if (read().some((x) => x.url === item.url)) throw new Error('bíður');
      report(await send(item));
      // Sækja síðuna aftur svo sæti og bestu tilraunir uppfærist; staðfesting birtist eftir endurhleðslu (public/js/vistun.js)
      if (window.Vistun) Vistun.noteAfterReload(`Árangur vistaður kl. ${Vistun.hhmm()}.`);
      location.reload();
    } catch {
      enqueue(item);
      show();
      if (saved) saved.textContent = 'Vistað í símanum. Sendist þegar netið kemur aftur.';
      if (btn) btn.disabled = false;
    }
  });
  // Merkja breytta reiti svo sjáist hvað á eftir að vista
  form.addEventListener('input', (e) => { if (e.target.matches('input,select')) e.target.classList.add('mot-dirty'); });
  window.addEventListener('online', flush);
  setInterval(() => { if (read().length) flush(); }, 15000);
  show();
  flush();
  // Skilaboð frá síðustu vistun (t.d. línur sem annar hafði breytt) birtast eftir að síðan endurhleðst
  try {
    const msg = sessionStorage.getItem('mot-msg');
    if (msg && saved) { saved.textContent = msg; sessionStorage.removeItem('mot-msg'); }
  } catch { /* lokað */ }
  // Hástökk: fljótlegt að skrá o/xo/xxo/xxx með einum smelli á reitinn (hringar milli gilda)
  const cycle = ['', 'o', 'xo', 'xxo', 'xxx', '-'];
  form.querySelectorAll('.mot-h').forEach((inp) => {
    inp.addEventListener('dblclick', () => {
      const i = cycle.indexOf(inp.value.toLowerCase());
      inp.value = cycle[(i + 1) % cycle.length];
      inp.classList.add('mot-dirty');
    });
  });
})();
