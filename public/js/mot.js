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
  let flushing = false;
  const flush = async () => {
    if (flushing) return;
    flushing = true;
    try {
      let q = read();
      while (q.length) {
        try { await send(q[0]); } catch { break; }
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
    const data = [...new FormData(form).entries()].map(([k, v]) => [k, String(v)]);
    const item = { url: form.action, data, at: Date.now() };
    const btn = form.querySelector('.mot-save .btn');
    if (btn) btn.disabled = true;
    try {
      await flush();
      await send(item);
      // Sækja síðuna aftur svo sæti og bestu tilraunir uppfærist
      location.reload();
    } catch {
      const q = read();
      q.push(item);
      write(q);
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
