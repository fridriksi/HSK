// Vefumsjón HSK: ritill, upphleðsla með sjálfvirkri minnkun mynda, albúm og staðfestingar
(() => {
  // Staðfesting inni á síðunni í stað glugga vafrans (confirm)
  let confirmDlg = null;
  const VERBS = ['Eyða', 'Senda', 'Tímasetja', 'Færa', 'Sameina', 'Fjarlægja', 'Hafna', 'Skipta', 'Afturkalla', 'Loka', 'Birta', 'Samþykkja', 'Hætta', 'Endurheimta', 'Tæma'];
  const hskConfirm = (msg, opts = {}) => new Promise((resolve) => {
    if (!confirmDlg) {
      confirmDlg = document.createElement('dialog');
      confirmDlg.className = 'confirm-dlg';
      confirmDlg.setAttribute('aria-labelledby', 'cd-title');
      confirmDlg.innerHTML = '<h2 id="cd-title"></h2><p class="cd-msg"></p><div class="form-actions"><button type="button" class="btn" data-cd-ok></button><button type="button" class="btn ghost" data-cd-cancel>Hætta við</button></div>';
      document.body.appendChild(confirmDlg);
      confirmDlg.querySelector('[data-cd-cancel]').addEventListener('click', () => confirmDlg.close(''));
      confirmDlg.querySelector('[data-cd-ok]').addEventListener('click', () => confirmDlg.close('ok'));
      confirmDlg.addEventListener('click', (e) => { if (e.target === confirmDlg) confirmDlg.close(''); });
    }
    const first = String(msg).split(/[\s?]/)[0];
    const verb = opts.ok || (VERBS.includes(first) ? first : 'Já, halda áfram');
    const danger = opts.danger ?? /^(Eyða|Fjarlægja|Hafna|Tæma)/.test(String(msg));
    confirmDlg.querySelector('h2').textContent = opts.title || (danger ? 'Ertu viss?' : 'Staðfesta');
    confirmDlg.querySelector('.cd-msg').textContent = msg;
    const ok = confirmDlg.querySelector('[data-cd-ok]');
    ok.textContent = verb;
    ok.classList.toggle('danger', danger);
    confirmDlg.returnValue = '';
    confirmDlg.onclose = () => resolve(confirmDlg.returnValue === 'ok');
    confirmDlg.showModal();
    (danger ? confirmDlg.querySelector('[data-cd-cancel]') : ok).focus();
  });
  window.hskConfirm = hskConfirm;
  // Í submit-atburði: stöðva sendingu, spyrja og senda formið svo áfram ef svarað er játandi
  const confirmSubmit = (e, msg, opts) => {
    const form = e.target;
    if (form.__confirmed || e.defaultPrevented) return;
    e.preventDefault();
    const sub = e.submitter && e.submitter.form === form ? e.submitter : undefined;
    hskConfirm(msg, opts).then((yes) => {
      if (!yes) return;
      form.__confirmed = true;
      try { form.requestSubmit(sub); } finally { form.__confirmed = false; }
    });
  };

  // Sömu skilaboð birtast aðeins einu sinni (almenn skilaboð síðunnar og skilaboð einstakra síðna)
  const seenFlash = new Set();
  document.querySelectorAll('.flash').forEach((f) => {
    const t = f.textContent.trim();
    if (!t) return;
    if (seenFlash.has(t)) f.remove(); else seenFlash.add(t);
  });

  // Flipastikur í síma: virki flipinn sýnilegur og dofnun hverfur þegar komið er á enda
  document.querySelectorAll('.subtabs').forEach((bar) => {
    const on = bar.querySelector('a.on');
    if (on && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = on.offsetLeft - bar.clientWidth / 2 + on.offsetWidth / 2;
    const edge = () => bar.classList.toggle('at-end', bar.scrollLeft + bar.clientWidth >= bar.scrollWidth - 4);
    bar.addEventListener('scroll', edge, { passive: true }); edge();
  });

  // Valmynd í síma: opna/loka
  const side = document.querySelector('.side');
  // Minnka valmynd í táknastiku á tölvu; valið er munað í vafranum
  const mini = document.querySelector('[data-side-mini]');
  const shell = document.documentElement;
  if (mini) {
    const setMini = (on) => {
      shell.classList.toggle('side-compact', on);
      mini.setAttribute('aria-pressed', String(on));
      mini.title = on ? 'Stækka valmynd' : 'Minnka valmynd';
      const l = mini.querySelector('.side-label'); if (l) l.textContent = on ? 'Stækka valmynd' : 'Minnka valmynd';
    };
    setMini(shell.classList.contains('side-compact'));
    mini.addEventListener('click', () => {
      const on = !shell.classList.contains('side-compact'); setMini(on);
      try { localStorage.setItem('hsk-side-mini', on ? '1' : '0'); } catch (e) { /* ekkert */ }
    });
  }
  // Ctrl K / Cmd K: leit efst á síðunni
  const topQ = document.querySelector('[data-top-search]');
  if (topQ) document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); topQ.focus(); topQ.select(); }
  });
  // Notandavalmynd lokast þegar smellt er utan hennar
  document.addEventListener('click', (e) => {
    document.querySelectorAll('details.user-menu[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; });
  });
  const toggle = document.querySelector('[data-side-toggle]');
  if (side && toggle) {
    const set = (open) => {
      side.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Loka valmynd' : 'Opna valmynd');
      toggle.title = open ? 'Loka valmynd' : 'Opna valmynd';
    };
    toggle.addEventListener('click', () => set(!side.classList.contains('open')));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && side.classList.contains('open')) { set(false); toggle.focus(); } });
    document.addEventListener('click', (e) => { if (side.classList.contains('open') && !side.contains(e.target)) set(false); });
  }

  const MAX_SIDE = 2000;   // lengsta hlið myndar eftir minnkun
  const QUALITY = 0.85;

  /** Minnkar stórar myndir í vafranum áður en þær eru sendar */
  async function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400 * 1024) return file;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      if (scale === 1 && file.size < 2.5 * 1024 * 1024) return file;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bmp.width * scale);
      canvas.height = Math.round(bmp.height * scale);
      canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      const blob = await new Promise((r) => canvas.toBlob(r, type, QUALITY));
      if (!blob || blob.size >= file.size) return file;
      const name = file.name.replace(/\.[^.]+$/, '') + (type === 'image/png' ? '.png' : '.jpg');
      return new File([blob], name, { type });
    } catch {
      return file;
    }
  }

  async function upload(file) {
    const mb = (n) => (n / 1024 / 1024).toLocaleString('is-IS', { maximumFractionDigits: 1 });
    if (file.size > 25 * 1024 * 1024) throw new Error(`Skráin „${file.name}“ er ${mb(file.size)} MB en hámarkið er 25 MB.`);
    const fd = new FormData();
    fd.append('file', await shrink(file));
    // Hættir eftir 2 mínútur svo reiturinn festist ekki ef tengingin slitnar
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 120000);
    let res;
    try {
      res = await fetch('/stjorn/upload', { method: 'POST', body: fd, credentials: 'same-origin', signal: ctl.signal });
    } catch (e) {
      throw new Error(e.name === 'AbortError' ? 'Upphleðslan tók of langan tíma. Reyndu aftur.' : 'Ekki náðist samband við vefinn. Athugaðu nettenginguna og reyndu aftur.');
    } finally { clearTimeout(timer); }
    const json = await res.json().catch(() => ({}));
    if (res.status === 401 || res.redirected) throw new Error('Þú ert ekki lengur skráð/ur inn. Endurhlaðið síðunni og skráðu þig inn aftur.');
    if (!res.ok || !json.location) throw new Error(json.error || `Upphleðsla mistókst (villa ${res.status}).`);
    return json.location;
  }

  // Ritill (TinyMCE 6)
  if (window.tinymce && document.querySelector('textarea.rte')) {
    const base = {
      menubar: false,
      branding: false,
      promotion: false,
      license_key: 'gpl',
      language: 'is_IS',
      language_url: document.querySelector('script[data-tinymce-is]')?.dataset.tinymceIs || '/js/tinymce-is.js',
      content_style: 'ul.link-list{list-style:none;padding:0;border-top:1px solid #e3e8f2} ul.link-list li{border-bottom:1px solid #e3e8f2;padding:8px 0;font-weight:600} body{font-family:"Source Sans 3",system-ui,sans-serif;font-size:17px;line-height:1.6;color:#16203f;margin:16px 20px} table{border-collapse:collapse} td,th{border:1px solid #e3e8f2;padding:6px 8px} img{max-width:100%;height:auto}',
      convert_urls: false,
      entity_encoding: 'raw',
      relative_urls: false,
      paste_data_images: true,
      images_upload_handler: (blobInfo) => upload(new File([blobInfo.blob()], blobInfo.filename(), { type: blobInfo.blob().type })),
      file_picker_types: 'file image',
      file_picker_callback: (cb, _value, meta) => {
        pickMedia(meta.filetype === 'image' ? 'image' : 'file', (url, name) => cb(url, { text: name, alt: '' }));
      },
      link_default_target: '',
      table_default_attributes: {},
      table_default_styles: { width: '100%' },
      block_formats: 'Málsgrein=p; Fyrirsögn=h2; Undirfyrirsögn=h3; Smáfyrirsögn=h4',
    };
    tinymce.init({
      ...base,
      selector: 'textarea.rte:not(.rte-small)',
      height: 520,
      plugins: 'lists link image table autolink media code wordcount',
      toolbar: 'blocks | bold italic | bullist numlist hsklinklist | link hskathlete image media table | blockquote alignleft aligncenter | removeformat code',
      setup: (editor) => {
        // Punktalisti af tenglum birtist sem snyrtilegur tenglalisti á vefnum (eins og á Lög og reglugerðir).
        // Hnappurinn er virkur þegar bendillinn er í punktalista.
        const listOf = () => editor.dom.getParent(editor.selection.getNode(), 'ul');
        editor.ui.registry.addToggleButton('hsklinklist', {
          text: 'Tenglalisti',
          tooltip: 'Gera punktalista að tenglalista',
          onAction: () => {
            const ul = listOf();
            if (!ul) return;
            editor.undoManager.transact(() => editor.dom.toggleClass(ul, 'link-list'));
            editor.nodeChanged();
          },
          onSetup: (api) => {
            const update = () => {
              const ul = listOf();
              api.setEnabled(!!ul);
              api.setActive(!!ul && editor.dom.hasClass(ul, 'link-list'));
            };
            update();
            editor.on('NodeChange', update);
            return () => editor.off('NodeChange', update);
          },
        });
        // Tengja nafn í texta við keppandasíðu (úrslit og HSK met keppandans)
        editor.ui.registry.addIcon('hskathlete', '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="7" r="3.2"/><path d="M3.5 19.5c.6-3.3 2.9-5.2 5.5-5.2 1.3 0 2.5.5 3.4 1.3"/><path d="M15.5 16.5l2-2a2.1 2.1 0 0 1 3 3l-2 2M18.5 18.5l-2 2a2.1 2.1 0 0 1-3-3l2-2M15.8 18.2l2.4-2.4"/></svg>');
        editor.ui.registry.addButton('hskathlete', {
          icon: 'hskathlete',
          tooltip: 'Tengja keppanda',
          onAction: () => pickAthlete(editor.selection.getContent({ format: 'text' }).trim(), (a) => {
            const href = '/mot/keppendur/' + a.key;
            if (editor.selection.isCollapsed()) editor.insertContent(`<a href="${href}">${editor.dom.encode(a.name)}</a>&nbsp;`);
            else editor.execCommand('mceInsertLink', false, { href });
            editor.focus();
          }),
        });
      },
    });
    tinymce.init({ ...base, selector: 'textarea.rte-small', height: 160, plugins: 'link autolink', toolbar: 'bold italic link | removeformat' });
  }

  // Tengja keppanda: leitað í keppendum úr úrslitum og HSK metum
  let athleteDlg = null;
  function pickAthlete(initial, done, opts = {}) {
    if (!athleteDlg) {
      athleteDlg = document.createElement('dialog');
      athleteDlg.className = 'media-picker athlete-picker';
      athleteDlg.innerHTML = '<div class="mp-head"><h2>Tengja keppanda</h2><button type="button" class="btn small ghost" data-ap-close>Loka</button></div>'
        + '<p class="muted small">Nafnið verður tengill á síðu keppandans með úrslitum og HSK metum. Merktu nafnið í textanum fyrst, eða veldu keppanda og nafnið bætist við.</p>'
        + '<input type="search" placeholder="Nafn keppanda" aria-label="Nafn keppanda" />'
        + '<ul class="ap-list" aria-live="polite"></ul><p class="ap-status muted small" role="status"></p>';
      document.body.appendChild(athleteDlg);
      athleteDlg.querySelector('[data-ap-close]').addEventListener('click', () => athleteDlg.close());
      athleteDlg.addEventListener('click', (e) => { if (e.target === athleteDlg) athleteDlg.close(); });
    }
    athleteDlg.querySelector('h2').textContent = opts.title || 'Tengja keppanda';
    athleteDlg.querySelector('p.muted').textContent = opts.intro || 'Nafnið verður tengill á síðu keppandans með úrslitum og HSK metum. Merktu nafnið í textanum fyrst, eða veldu keppanda og nafnið bætist við.';
    const input = athleteDlg.querySelector('input');
    const list = athleteDlg.querySelector('.ap-list');
    const status = athleteDlg.querySelector('.ap-status');
    let timer = 0, seq = 0;
    async function search() {
      const q = input.value.trim();
      const my = ++seq;
      list.innerHTML = '';
      if (q.length < 2) { status.textContent = 'Skrifaðu að minnsta kosti tvo stafi.'; return; }
      status.textContent = 'Leita…';
      try {
        const res = await fetch('/stjorn/keppendur.json?q=' + encodeURIComponent(q) + (opts.all ? '&allir=1' : ''), { credentials: 'same-origin' });
        const rows = (await res.json()).filter((a) => a.key !== opts.exclude);
        if (my !== seq) return;
        for (const a of rows) {
          const li = document.createElement('li');
          const b = document.createElement('button');
          b.type = 'button';
          const n = document.createElement('strong'); n.textContent = a.name;
          const i = document.createElement('span'); i.textContent = a.info || '';
          b.append(n, i);
          b.addEventListener('click', () => { athleteDlg.close(); done(a); });
          li.appendChild(b); list.appendChild(li);
        }
        status.textContent = rows.length ? '' : 'Enginn keppandi fannst. Keppendur verða til úr úrslitum og HSK metum.';
      } catch { status.textContent = 'Ekki tókst að leita. Reyndu aftur.'; }
    }
    input.oninput = () => { clearTimeout(timer); timer = setTimeout(search, 200); };
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); list.querySelector('button')?.click(); } };
    input.value = initial || '';
    athleteDlg.showModal();
    input.focus();
    search();
  }

  // Keppendur í vefumsjón: velja keppanda til að sameina við
  document.querySelectorAll('[data-merge-form]').forEach((form) => {
    const into = form.querySelector('[data-merge-into]');
    const label = form.querySelector('[data-merge-name]');
    const submit = form.querySelector('[data-merge-submit]');
    form.querySelector('[data-merge-pick]').addEventListener('click', () => pickAthlete('', (a) => {
      into.value = a.key;
      label.textContent = a.name + (a.info ? ' (' + a.info + ')' : '');
      submit.disabled = false;
    }, { title: 'Sameina við keppanda', intro: 'Veldu keppandann sem þessi nafnamynd á að sameinast. Úrslitin færast á síðu hans.', all: true, exclude: form.dataset.self }));
    form.addEventListener('submit', (e) => {
      if (!into.value) { e.preventDefault(); return; }
      confirmSubmit(e, `Sameina við ${label.textContent}? Það má taka til baka síðar.`);
    });
  });

  // Velja úr myndasafni: einn gluggi sem allir mynda- og skjalareitir (og ritillinn) nota
  let picker = null;
  window.hskMedia = { upload: (f) => upload(f), pick: (kind, done) => pickMedia(kind, done) };
  function pickMedia(kind, done) {
    if (!picker) {
      picker = document.createElement('dialog');
      picker.className = 'media-picker';
      picker.innerHTML = '<div class="mp-head"><h2>Velja úr myndasafni</h2><button type="button" class="btn small ghost" data-mp-close>Loka</button></div>'
        + '<div class="mp-tools"><input type="search" placeholder="Skráarheiti" aria-label="Leita í myndasafni" />'
        + '<label class="btn small">Hlaða upp nýrri<input type="file" hidden /></label></div>'
        + '<div class="mp-grid" aria-live="polite"></div><p class="mp-status muted small"></p>'
        + '<div class="mp-foot"><button type="button" class="btn small ghost" data-mp-more hidden>Sýna fleiri</button></div>';
      document.body.appendChild(picker);
      picker.querySelector('[data-mp-close]').addEventListener('click', () => picker.close());
      picker.addEventListener('click', (e) => { if (e.target === picker) picker.close(); });
    }
    const grid = picker.querySelector('.mp-grid');
    const status = picker.querySelector('.mp-status');
    const more = picker.querySelector('[data-mp-more]');
    const search = picker.querySelector('input[type=search]');
    const file = picker.querySelector('input[type=file]');
    file.accept = kind === 'image' ? 'image/*' : '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,image/*';
    let pageNo = 1; let timer = 0; let seq = 0;
    const choose = (url, name) => { picker.close(); done(url, name); };
    async function load(reset) {
      if (reset) { pageNo = 1; grid.innerHTML = ''; }
      const my = ++seq;
      status.textContent = 'Sæki…';
      const qs = new URLSearchParams({ q: search.value.trim(), s: String(pageNo) });
      if (kind === 'image') qs.set('tegund', 'myndir');
      try {
        const res = await fetch('/stjorn/skrar/json?' + qs, { credentials: 'same-origin' });
        const data = await res.json();
        if (my !== seq) return;
        for (const it of data.items) {
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'mp-item'; b.title = it.name;
          if (it.image) { const img = document.createElement('img'); img.src = it.thumb || it.url; img.alt = ''; img.loading = 'lazy'; b.appendChild(img); }
          else { const ext = document.createElement('span'); ext.className = 'mp-ext'; ext.textContent = (it.name.split('.').pop() || '').toUpperCase(); b.appendChild(ext); }
          const cap = document.createElement('span'); cap.className = 'mp-name'; cap.textContent = it.name; b.appendChild(cap);
          b.addEventListener('click', () => choose(it.url, it.name));
          grid.appendChild(b);
        }
        more.hidden = !data.more;
        status.textContent = grid.children.length ? '' : 'Ekkert fannst.';
      } catch { status.textContent = 'Ekki tókst að sækja myndasafnið.'; }
    }
    search.oninput = () => { clearTimeout(timer); timer = setTimeout(() => load(true), 250); };
    search.onkeydown = (e) => { if (e.key === 'Enter') e.preventDefault(); };
    more.onclick = () => { pageNo++; load(false); };
    file.onchange = async () => {
      const f = file.files[0]; if (!f) return;
      status.textContent = 'Hleð upp…';
      try { const url = await upload(f); file.value = ''; choose(url, f.name); } catch (e) { status.textContent = e.message; file.value = ''; }
    };
    search.value = '';
    picker.showModal();
    search.focus();
    load(true);
  }

  // Stjórn félags: bæta við / fjarlægja línur, „Annað…“ sýnir reit fyrir eigið stöðuheiti
  document.querySelectorAll('[data-board]').forEach((box) => {
    const list = box.querySelector('[data-board-list]');
    const tpl = box.querySelector('[data-board-template]');
    const wire = (row) => {
      const sel = row.querySelector('[data-board-role]');
      const other = row.querySelector('[data-board-other]');
      const sync = () => { other.hidden = sel.value !== '__annad'; if (!other.hidden && document.activeElement === sel) other.focus(); };
      sel.addEventListener('change', sync);
      row.querySelector('[data-board-remove]').addEventListener('click', () => {
        if (list.children.length > 1) row.remove();
        else row.querySelectorAll('input').forEach((i) => { i.value = ''; });
      });
    };
    list.querySelectorAll('[data-board-row]').forEach(wire);
    box.querySelector('[data-board-add]').addEventListener('click', () => {
      const row = tpl.content.firstElementChild.cloneNode(true);
      const prev = list.lastElementChild?.querySelector('[data-board-role]');
      // Ný lína fær næstu stöðu á eftir þeirri síðustu (t.d. Formaður → Varaformaður)
      if (prev && prev.selectedIndex < prev.options.length - 2) row.querySelector('[data-board-role]').selectedIndex = prev.selectedIndex + 1;
      list.appendChild(row); wire(row); row.querySelector('input[name=board_name]').focus();
    });
  });

  // Skil félags: fulltrúar og skattur reiknast um leið og fjöldi er sleginn inn
  const skilTotal = document.getElementById('members_total');
  const skilAdult = document.getElementById('members_18');
  if (skilTotal && skilAdult && document.querySelector('[data-skil-delegates]')) {
    const num = (el) => { const v = el.value.replace(/[^\d]/g, ''); return v === '' ? null : parseInt(v, 10); };
    const fmt = (n) => n.toLocaleString('is-IS');
    const delegates = (n) => n <= 0 ? 0 : n <= 200 ? 1 : n <= 400 ? 2 : n <= 700 ? 3 : n <= 1000 ? 4 : 4 + Math.ceil((n - 1000) / 300);
    const del = document.querySelector('[data-skil-delegates]');
    const tax = document.querySelector('[data-skil-tax]');
    const sync = () => {
      const t = num(skilTotal), a = num(skilAdult);
      del.textContent = t == null ? '–' : String(delegates(t));
      tax.textContent = a == null ? '–' : fmt(a * Number(tax.dataset.rate || 0));
    };
    skilTotal.addEventListener('input', sync); skilAdult.addEventListener('input', sync);
  }

  // Færa myndir milli albúma: telja valdar myndir og staðfesta
  const moveBar = document.querySelector('[data-move-bar]');
  if (moveBar) {
    const form = moveBar.closest('form');
    const sel = moveBar.querySelector('#move_to');
    const btn = moveBar.querySelector('[data-move-btn]');
    const count = moveBar.querySelector('[data-move-count]');
    const picked = () => form.querySelectorAll('[data-move-pick]:checked').length;
    const sync = () => {
      const n = picked();
      count.textContent = n ? `${n} ${n === 1 ? 'mynd valin' : 'myndir valdar'}` : 'Engin mynd valin';
      btn.disabled = !n || !sel.value;
    };
    form.addEventListener('change', sync);
    btn.addEventListener('click', (e) => {
      if (form.__confirmed) return;
      e.preventDefault();
      const n = picked();
      const name = sel.options[sel.selectedIndex]?.textContent ?? '';
      hskConfirm(`Færa ${n} ${n === 1 ? 'mynd' : 'myndir'} í „${name}“?`).then((yes) => {
        if (!yes) return;
        form.__confirmed = true;
        try { form.requestSubmit(btn); } finally { form.__confirmed = false; }
      });
    });
    sync();
  }

  // Draga myndir: innan albúmsins breytir röðinni, á albúmsreit færir myndina (og aðrar hakaðar) í það albúm
  const photoGrid = document.querySelector('.photo-grid');
  if (photoGrid && moveBar) {
    const form = photoGrid.closest('form');
    const sel = form.querySelector('#move_to');
    const btn = form.querySelector('[data-move-btn]');
    const hint = form.querySelector('[data-reorder-hint]');
    let dragged = null;
    const renumber = () => {
      photoGrid.querySelectorAll('figure').forEach((fig, i) => { const inp = fig.querySelector('input[name^=sort_]'); if (inp) inp.value = String(i + 1); });
      if (hint) hint.hidden = false;
    };
    photoGrid.querySelectorAll('figure[data-pid]').forEach((fig) => {
      fig.addEventListener('dragstart', (e) => {
        if (e.target.closest('input, textarea, label')) { e.preventDefault(); return; }
        dragged = fig; fig.classList.add('dragging'); moveBar.classList.add('drag-on');
        e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', fig.dataset.pid);
      });
      fig.addEventListener('dragend', () => { fig.classList.remove('dragging'); moveBar.classList.remove('drag-on'); dragged = null; });
      fig.addEventListener('dragover', (e) => {
        if (!dragged || dragged === fig) return;
        e.preventDefault();
        const r = fig.getBoundingClientRect();
        const after = (e.clientX - r.left) > r.width / 2;
        fig.parentNode.insertBefore(dragged, after ? fig.nextSibling : fig);
      });
      fig.addEventListener('drop', (e) => { if (dragged) { e.preventDefault(); renumber(); } });
    });
    form.querySelectorAll('[data-drop-album]').forEach((li) => {
      li.addEventListener('dragover', (e) => { if (dragged) { e.preventDefault(); li.classList.add('over'); } });
      li.addEventListener('dragleave', () => li.classList.remove('over'));
      li.addEventListener('drop', (e) => {
        e.preventDefault(); li.classList.remove('over');
        if (!dragged) return;
        const box = dragged.querySelector('[data-move-pick]');
        // Dregin mynd sem er hökuð tekur allar hakaðar með sér; annars fer aðeins hún
        if (!box.checked) form.querySelectorAll('[data-move-pick]').forEach((b) => { b.checked = false; });
        box.checked = true;
        const n = form.querySelectorAll('[data-move-pick]:checked').length;
        const name = li.querySelector('strong').textContent;
        hskConfirm(`Færa ${n} ${n === 1 ? 'mynd' : 'myndir'} í „${name}“?`).then((yes) => {
          if (!yes) return;
          sel.value = li.dataset.dropAlbum;
          btn.disabled = false;
          form.__confirmed = true;
          try { form.requestSubmit(btn); } finally { form.__confirmed = false; }
        });
      });
    });
  }

  // Mynda- og skjalareitir
  document.querySelectorAll('.upload-field').forEach((box) => {
    const pick = document.createElement('button');
    pick.type = 'button'; pick.className = 'btn small ghost'; pick.dataset.pick = '';
    pick.textContent = box.dataset.kind === 'file' ? 'Velja úr safni' : 'Velja úr myndasafni';
    box.querySelector('.upload-row label.btn')?.before(pick);
    pick.addEventListener('click', () => pickMedia(box.dataset.kind === 'file' ? 'file' : 'image', (url) => {
      const t = box.querySelector('input[type=text]'); t.value = url; t.dispatchEvent(new Event('input', { bubbles: true }));
    }));
    const text = box.querySelector('input[type=text]');
    const file = box.querySelector('input[type=file]');
    const preview = box.querySelector('img.preview');
    const sync = () => { if (preview) { preview.src = text.value; preview.hidden = !text.value; } };
    // Of lítil mynd verður óskýr þegar hún er teygð yfir breiðan borða (t.d. forsíðuborðinn)
    const minW = Number(box.dataset.minWidth || 0), warn = box.querySelector('.size-warn');
    if (preview && minW && warn) {
      const check = () => {
        const w = preview.naturalWidth;
        warn.hidden = !(text.value && w && w < minW);
        if (!warn.hidden) warn.textContent = `Myndin er aðeins ${w} px á breidd og verður óskýr á borðanum. Notaðu mynd sem er minnst ${minW} px á breidd, helst 2400 px.`;
      };
      preview.addEventListener('load', check);
      text.addEventListener('input', () => { if (!text.value) warn.hidden = true; });
      if (preview.complete) check();
    }
    text.addEventListener('input', sync);
    box.querySelector('[data-clear]').addEventListener('click', () => { text.value = ''; sync(); });
    // Staða upphleðslu birtist við reitinn (ekki í sprettiglugga sem vafrinn getur lokað á)
    const status = box.querySelector('.upload-status');
    const say = (msg, kind) => { if (!status) { if (kind === 'err') alert(msg); return; } status.textContent = msg; status.hidden = !msg; status.className = 'upload-status' + (kind ? ' ' + kind : ''); };
    file.addEventListener('change', async () => {
      const f = file.files[0];
      if (!f) return;
      box.classList.add('busy');
      say(`Hleð upp „${f.name}“…`);
      try {
        text.value = await upload(f); sync();
        say(`„${f.name}“ hefur verið hlaðið upp. Mundu að vista.`, 'ok');
      } catch (e) { say(e.message, 'err'); }
      finally { box.classList.remove('busy'); file.value = ''; }
    });
  });

  const recordForm = document.querySelector('form[data-record-import]');
  if (recordForm) {
    const attachment = recordForm.elements.namedItem('file');
    const sheets = recordForm.elements.namedItem('record_sheets');
    const status = recordForm.querySelector('[data-record-status]');
    let preparedFor = '';
    let working = false;
    const message = (text, error = false) => {
      status.hidden = !text;
      status.textContent = text;
      status.className = error ? 'flash err' : 'muted';
    };
    recordForm.addEventListener('submit', async (event) => {
      if (working || recordForm.querySelector('.upload-field.busy')) {
        event.preventDefault();
        message(working ? 'Útbý vef­töflu…' : 'Bíddu þar til upphleðslan klárast.');
        return;
      }
      const source = attachment.value.trim();
      if (source !== preparedFor) sheets.value = '';
      if (!/^\/media\/uploads\/\d{4}\/\d{2}\/[\w-]+\.xlsx$/i.test(source) || source === recordForm.dataset.recordReady || source === preparedFor) return;
      event.preventDefault();
      working = true;
      message('Útbý vef­töflu…');
      try {
        const { importRecordBook } = await import(recordForm.dataset.recordImport);
        const file = await fetch(source);
        if (!file.ok) throw new Error('Excel-skráin fannst ekki. Hladdu henni upp aftur.');
        const data = await importRecordBook(await file.blob());
        if (attachment.value.trim() !== source) {
          message('Metaskránni var breytt. Vistaðu aftur til að lesa nýju skrána.');
          return;
        }
        sheets.value = data;
        preparedFor = source;
        working = false;
        recordForm.requestSubmit(event.submitter || undefined);
      } catch (error) {
        message(error instanceof Error ? error.message : 'Ekki tókst að útbúa vef­töflu.', true);
      } finally {
        working = false;
      }
    });
  }

  // Fjölupphleðsla: myndasafn og albúm
  document.querySelectorAll('.upload-drop:not([data-doc-upload])').forEach((drop) => {
    const input = drop.querySelector('input[type=file]');
    const bar = drop.querySelector('progress');
    const albumId = drop.dataset.album;
    async function handle(files) {
      files = [...files];
      if (!files.length) return;
      bar.hidden = false; bar.max = files.length; bar.value = 0;
      const errors = [];
      for (const f of files) {
        try {
          const src = await upload(f);
          if (albumId) {
            const r = await fetch(`/stjorn/myndasofn/${albumId}/baeta`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ src }) });
            if (!r.ok) throw new Error('Ekki tókst að bæta mynd í albúm');
          }
        } catch (e) { errors.push(`${f.name}: ${e.message}`); }
        bar.value += 1;
      }
      if (errors.length) alert('Sumar skrár fóru ekki upp:\n' + errors.join('\n'));
      location.reload();
    }
    input.addEventListener('change', () => handle(input.files));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); handle(e.dataTransfer.files); });
  });

  // Úrslit: þegar mót er valið úr „Mót og viðburðir“ fyllast heiti, dagsetning og grein út.
  // Reitum sem notandinn hefur sjálfur breytt er ekki skrifað yfir.
  const resEvent = document.getElementById('f_event_id');
  if (resEvent && location.pathname.startsWith('/stjorn/urslit')) {
    const targets = { title: 'f_title', date: 'f_date', sport: 'f_sport' };
    const auto = {};
    for (const [k, id] of Object.entries(targets)) { const el = document.getElementById(id); if (el) auto[k] = el.value; }
    resEvent.addEventListener('change', () => {
      const o = resEvent.selectedOptions[0];
      if (!o || !o.dataset.title) return;
      for (const [k, id] of Object.entries(targets)) {
        const el = document.getElementById(id);
        const val = o.dataset[k] || '';
        if (!el || !val || (el.value && el.value !== auto[k])) continue;
        if (el.tagName === 'SELECT' && ![...el.options].some((x) => x.value === val)) continue;
        el.value = val;
        auto[k] = val;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.closest('.field')?.classList.add('ai-filled');
      }
    });
  }

  // „Hætta við“: aftur á fyrri lista. Ef komið var af listanum er farið til baka svo síur og blaðsíða haldist.
  document.querySelectorAll('a[data-back]').forEach((a) => {
    a.addEventListener('click', (e) => {
      let ref = null;
      try { ref = document.referrer ? new URL(document.referrer) : null; } catch { ref = null; }
      if (ref && ref.origin === location.origin && ref.pathname === a.getAttribute('href') && history.length > 1) {
        e.preventDefault();
        history.back();
      }
    });
  });

  // Samskipti: ritill fyrir útsendingu (sjálfvirk vistun, flipar, viðtakendur, staðfesting)
  const camp = document.querySelector('form.camp-editor');
  if (camp) {
    const id = camp.dataset.campaign;
    const savedEl = camp.querySelector('[data-saved]');
    const countEl = camp.querySelector('[data-aud-count]');
    const fmt = (n) => Number(n).toLocaleString('de-DE');
    let timer = null;
    let saving = Promise.resolve();
    const save = () => {
      if (camp.querySelector('[name=subject]')?.disabled) return saving;
      window.tinymce?.triggerSave?.();
      saving = fetch(`/stjorn/samskipti/${id}/vista`, { method: 'POST', body: new FormData(camp), credentials: 'same-origin' })
        .then((r) => r.ok ? r.json() : null)
        .then((d) => {
          if (!d) return;
          savedEl.textContent = `Vistað kl. ${d.saved}`;
          countEl.textContent = d.empty ? 'Enginn hópur valinn' : `${fmt(d.total)} í hópi · ${fmt(d.sendable)} hægt að senda á`;
        }).catch(() => {});
      return saving;
    };
    window.hskCampSave = save;
    const schedule = () => { clearTimeout(timer); savedEl.textContent = 'Óvistaðar breytingar…'; timer = setTimeout(save, 1200); };
    camp.addEventListener('input', (e) => { if (!e.target.closest('.aud-search')) schedule(); });
    camp.addEventListener('change', (e) => { if (!e.target.closest('.aud-search') && e.target.name !== 'source') schedule(); });
    window.tinymce?.on?.('AddEditor', ({ editor }) => editor.on('input change', schedule));

    // Skrifa / Forskoða
    camp.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', async () => {
      camp.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b));
      camp.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.tab; });
      if (b.dataset.tab === 'forskoda') {
        await save();
        const frame = camp.querySelector('.camp-preview');
        frame.src = frame.dataset.src + '?t=' + Date.now();
      }
    }));

    // Leit í félögum og Allir / Fjarlægja
    const search = camp.querySelector('.aud-search');
    const items = [...camp.querySelectorAll('.aud-list .check')];
    search?.addEventListener('input', () => { const q = search.value.trim().toLowerCase(); items.forEach((l) => { l.hidden = !!q && !l.dataset.name.includes(q); }); });
    camp.querySelector('[data-aud-all]')?.addEventListener('click', () => { items.filter((l) => !l.hidden).forEach((l) => { l.querySelector('input').checked = true; }); schedule(); });
    // Stjórn, nefndir og ráð: velja alla eða enga í sama hópi
    camp.querySelectorAll('[data-aud-set]').forEach((b) => b.addEventListener('click', () => {
      b.closest('details').querySelectorAll('.aud-list input[type=checkbox]').forEach((i) => { if (!i.disabled) i.checked = b.dataset.audSet === '1'; });
      schedule();
    }));
    camp.querySelector('[data-aud-none]')?.addEventListener('click', () => { items.forEach((l) => { l.querySelector('input').checked = false; }); schedule(); });

    // Staðfesting á hnöppum (sending, eyðing, sækja efni). Vistar fyrst svo ekkert glatist.
    camp.addEventListener('submit', (e) => {
      const b = e.submitter;
      window.tinymce?.triggerSave?.();
      if (b?.dataset.confirmClick) confirmSubmit(e, b.dataset.confirmClick, { ok: b.dataset.confirmOk });
    });
    // Enter í reit á ekki að senda formið (sjálfvirk vistun sér um það)
    camp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); save(); } });
    camp.querySelector('[data-aud-csv]')?.addEventListener('click', async (e) => { e.preventDefault(); await save(); location.href = e.target.href; });
  }

  // Athugasemdir: líma skjáskot inn (Ctrl+V / Cmd+V) og forskoða valdar myndir áður en sent er
  document.querySelectorAll('form[data-ath-form]').forEach((form) => {
    const input = form.querySelector('input[type=file]');
    const list = form.querySelector('[data-ath-preview]');
    if (!input || !list || typeof DataTransfer === 'undefined') return;
    const show = () => {
      list.replaceChildren(...[...input.files].map((f) => {
        const li = document.createElement('li');
        const img = document.createElement('img');
        img.src = URL.createObjectURL(f); img.alt = '';
        li.append(img, f.name);
        return li;
      }));
      list.hidden = input.files.length === 0;
    };
    input.addEventListener('change', show);
    document.addEventListener('paste', (e) => {
      const imgs = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
      if (!imgs.length) return;
      e.preventDefault();
      const dt = new DataTransfer();
      [...input.files].forEach((f) => dt.items.add(f));
      const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
      imgs.forEach((f, i) => dt.items.add(new File([f], `skjaskot-${stamp}${imgs.length > 1 ? '-' + (i + 1) : ''}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type })));
      input.files = dt.files;
      show();
    });
  });

  // Hnappar með data-confirm-btn biðja um staðfestingu áður en formið er sent (t.d. hafna umsókn)
  document.addEventListener('submit', (e) => {
    const msg = e.submitter?.dataset?.confirmBtn;
    if (msg) confirmSubmit(e, msg);
  });

  // Umsóknarform Verkefnasjóðs: bæta við, færa og eyða reitum
  const ffList = document.querySelector('[data-ff-list]');
  if (ffList) {
    const tpl = document.querySelector('[data-ff-template]');
    const wire = (row) => {
      const type = row.querySelector('[data-ff-type]');
      const opts = row.querySelector('[data-ff-options]');
      type?.addEventListener('change', () => { opts.hidden = type.value !== 'select'; });
      row.querySelector('[data-ff-up]').addEventListener('click', () => { if (row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling); });
      row.querySelector('[data-ff-down]').addEventListener('click', () => { if (row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling, row); });
      row.querySelector('[data-ff-remove]')?.addEventListener('click', () => { hskConfirm('Fjarlægja reitinn úr forminu?').then((yes) => { if (yes) row.remove(); }); });
    };
    ffList.querySelectorAll('[data-ff-row]').forEach(wire);
    document.querySelector('[data-ff-add]').addEventListener('click', () => {
      const row = tpl.content.firstElementChild.cloneNode(true);
      ffList.append(row);
      wire(row);
      row.querySelector('input[name=field_label]').focus();
    });
  }

  // Röðun með því að draga línur (t.d. stjórnir og nefndir); örvar fyrir síma og lyklaborð. Vistast strax.
  document.querySelectorAll('tbody[data-sortable]').forEach((body) => {
    const status = document.querySelector('[data-sort-status]');
    let dragged = null;
    const save = async () => {
      const ids = [...body.querySelectorAll('tr[data-id]')].map((tr) => tr.dataset.id);
      if (status) status.textContent = 'Vista röð…';
      try {
        const r = await fetch(body.dataset.sortable, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) });
        if (!r.ok) throw new Error();
        if (status) status.textContent = 'Röð vistuð.';
      } catch { if (status) status.textContent = 'Ekki tókst að vista röðina. Endurhlaðið síðuna og reynið aftur.'; }
    };
    body.addEventListener('dragstart', (e) => {
      dragged = e.target.closest('tr[data-id]');
      if (!dragged) return;
      dragged.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragged.dataset.id);
    });
    body.addEventListener('dragover', (e) => {
      if (!dragged) return;
      e.preventDefault();
      const over = e.target.closest('tr[data-id]');
      if (!over || over === dragged) return;
      const box = over.getBoundingClientRect();
      over.parentNode.insertBefore(dragged, e.clientY > box.top + box.height / 2 ? over.nextSibling : over);
    });
    body.addEventListener('drop', (e) => e.preventDefault());
    body.addEventListener('dragend', () => {
      if (!dragged) return;
      dragged.classList.remove('dragging');
      dragged = null;
      save();
    });
    body.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-move]');
      if (!btn) return;
      const tr = btn.closest('tr');
      const other = btn.dataset.move === '-1' ? tr.previousElementSibling : tr.nextElementSibling;
      if (!other) return;
      if (btn.dataset.move === '-1') tr.parentNode.insertBefore(tr, other);
      else tr.parentNode.insertBefore(other, tr);
      btn.focus();
      save();
    });
  });

  // Myndir og skjöl: eyða einni skrá eða mörgum völdum, með staðfestingu
  const mediaForm = document.querySelector('form[data-media-delete]');
  if (mediaForm) {
    const bar = mediaForm.querySelector('.media-select-bar');
    const count = mediaForm.querySelector('[data-selected-count]');
    const boxes = () => [...mediaForm.querySelectorAll('input[name=keys]:checked')];
    const update = () => {
      const n = boxes().length;
      bar.hidden = n === 0;
      count.textContent = n === 1 ? '1 valin' : `${n} valdar`;
      mediaForm.querySelectorAll('input[name=keys]').forEach((b) => b.closest('figure').classList.toggle('selected', b.checked));
    };
    mediaForm.addEventListener('change', (e) => { if (e.target.name === 'keys') update(); });
    mediaForm.querySelector('[data-select-none]').addEventListener('click', () => { boxes().forEach((b) => { b.checked = false; }); update(); });
    mediaForm.addEventListener('submit', (e) => {
      const btn = e.submitter;
      const msg = btn && btn.name === 'key'
        ? `Eyða „${btn.dataset.name}“? Það er ekki hægt að afturkalla.`
        : `Eyða ${boxes().length} völdum skrám? Það er ekki hægt að afturkalla.`;
      confirmSubmit(e, msg);
    });
    update();
  }

  // Síðutré: sýna/fela kafla undir yfirsíðu
  document.querySelectorAll('[data-unfold]').forEach((btn) => {
    const label = btn.textContent;
    btn.addEventListener('click', () => {
      const rows = document.querySelectorAll('tr.' + btn.dataset.unfold);
      const open = btn.getAttribute('aria-expanded') !== 'true';
      rows.forEach((r) => { r.hidden = !open; });
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? 'Fela kafla' : label;
    });
  });


  // Héraðsþing: þinggögn sem röð af skjölum (hlaða upp mörgum, breyta heiti, raða, fjarlægja)
  const docRows = document.querySelector('[data-doc-rows]');
  if (docRows) {
    const tpl = document.getElementById('doc-row-tpl');
    const wire = (row) => {
      row.querySelector('[data-doc-remove]').addEventListener('click', () => row.remove());
      row.querySelector('[data-doc-up]').addEventListener('click', () => { if (row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling); });
      row.querySelector('[data-doc-down]').addEventListener('click', () => { if (row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling, row); });
    };
    docRows.querySelectorAll('.doc-row').forEach(wire);
    const drop = document.querySelector('[data-doc-upload]');
    const input = drop.querySelector('input[type=file]');
    const bar = drop.querySelector('progress');
    const add = async (files) => {
      files = [...files];
      if (!files.length) return;
      bar.hidden = false; bar.max = files.length; bar.value = 0;
      for (const f of files) {
        try {
          const url = await upload(f);
          const row = tpl.content.firstElementChild.cloneNode(true);
          row.querySelector('input[name=doc_title]').value = f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
          row.querySelector('input[name=doc_file]').value = url;
          const a = row.querySelector('.doc-file'); a.href = url; a.textContent = f.name;
          docRows.appendChild(row); wire(row);
          row.closest('form').dispatchEvent(new Event('input', { bubbles: true }));
        } catch (e) { alert(`${f.name}: ${e.message}`); }
        bar.value += 1;
      }
      bar.hidden = true; input.value = '';
    };
    input.addEventListener('change', () => add(input.files));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); add(e.dataTransfer.files); });
  }

  // Fellilisti með gátreitum (t.d. íþróttagreinar félags)
  document.querySelectorAll('details[data-multi]').forEach((d) => {
    const label = d.querySelector('[data-multi-label]');
    d.addEventListener('change', () => {
      const picked = [...d.querySelectorAll('input:checked')].map((i) => i.value);
      label.textContent = picked.length ? picked.join(', ') : label.dataset.empty;
    });
    document.addEventListener('click', (e) => { if (d.open && !d.contains(e.target)) d.open = false; });
  });

  // Mót og viðburðir: líma inn texta (boðsbréf, tölvupóst) og fylla reitina út eftir reglum. Allt gerist í vafranum.
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maí', 'jún', 'júl', 'ágú', 'sep', 'okt', 'nóv', 'des'];
  const SPORT_WORDS = [
    [/frjáls|langstökk|hástökk|kúluvarp|spjótkast|kringlukast|hlaup/i, 'Frjálsíþróttir'], [/\bsund/i, 'Sund'], [/glím/i, 'Glíma'],
    [/golf/i, 'Golf'], [/knattspyrn|fótbolt/i, 'Knattspyrna'], [/körfu/i, 'Körfuknattleikur'], [/handknatt|handbolt/i, 'Handknattleikur'],
    [/badminton/i, 'Badminton'], [/hjólreið|hjólamót|götuhjól|fjallahjól/i, 'Hjólreiðar'], [/lyfting|kraftlyft|ólympískar lyft/i, 'Lyftingar'], [/blak/i, 'Blak'], [/boccia/i, 'Boccia'], [/borðtenn/i, 'Borðtennis'], [/bogfim/i, 'Bogfimi'], [/fimleik/i, 'Fimleikar'], [/hesta|reiðmennsk|tölt/i, 'Hestaíþróttir'],
    [/júdó/i, 'Júdó'], [/motocross/i, 'Motocross'], [/pílu/i, 'Pílukast'], [/\bskák/i, 'Skák'], [/skotfimi|skotíþrótt/i, 'Skotíþróttir'],
    [/starfsíþrótt/i, 'Starfsíþróttir'], [/taekwondo/i, 'Taekwondo'], [/almenningshlaup|almenningsíþrótt|hreyfivika/i, 'Almenningsíþróttir'],
  ];
  const PLACES = ['Selfoss', 'Hveragerði', 'Þorlákshöfn', 'Hella', 'Hellu', 'Hvolsvöll', 'Laugarvatn', 'Flúðum', 'Flúðir', 'Reykholt', 'Borg',
    'Árnes', 'Stokkseyri', 'Eyrarbakka', 'Laugaland', 'Aratung', 'Þjórsárver', 'Brautarholt', 'Sandvík', 'Kirkjubæjarklaustr', 'Vík', 'Hvoli', 'Vesturbyggð'];
  const pad = (n) => String(n).padStart(2, '0');
  const escHtml = (t) => t.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

  // Allar dagsetningar í línu: „14. mars 2027“, „14.–15. mars“, „14.3.2027“, „14/3“
  function datesIn(line) {
    const out = [];
    const monthRe = /(\d{1,2})\.?\s*(?:[–-]\s*(\d{1,2})\.?\s*)?(jan|feb|mar|apr|maí|mai|jún|jun|júl|jul|ágú|ag|sep|okt|nóv|nov|des)[a-zúíáéóöæþð]*\.?(?:\s+(\d{4}))?/gi;
    let m;
    while ((m = monthRe.exec(line))) {
      const key = m[3].toLowerCase().replace('mai', 'maí').replace('jun', 'jún').replace('jul', 'júl').replace(/^ag$/, 'ágú').replace('nov', 'nóv');
      const mo = MONTHS.indexOf(key.slice(0, 3)) + 1;
      if (mo) out.push({ day: +m[1], end: m[2] ? +m[2] : 0, month: mo, year: m[4] ? +m[4] : 0, at: m.index });
    }
    const numRe = /\b(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?\b(?!\s*(?:km|m\b|ára|kr))/g;
    while ((m = numRe.exec(line))) {
      if (+m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31 && (m[3] || /[./]/.test(m[0]))) {
        if (!m[3] && /kl\.?\s*$/i.test(line.slice(0, m.index))) continue; // „kl. 10.30“ er tími
        out.push({ day: +m[1], end: 0, month: +m[2], year: m[3] ? +m[3] : 0, at: m.index });
      }
    }
    out.sort((a, b) => a.at - b.at);
    // „30. október – 1. nóvember 2026“: dagsetning án árs fær ár næstu dagsetningar í sömu línu
    out.forEach((d, i) => {
      if (d.year) return;
      const next = out.slice(i + 1).find((x) => x.year);
      if (next) d.year = next.month < d.month ? next.year - 1 : next.year;
    });
    return out;
  }
  function isoDate(d, today) {
    let y = d.year || today.getFullYear();
    if (!d.year && new Date(y, d.month - 1, d.day) < new Date(today.getFullYear(), today.getMonth(), today.getDate())) y++;
    return `${y}-${pad(d.month)}-${pad(d.day)}`;
  }
  const timeIn = (line) => {
    const m = line.match(/(?:kl\.?|klukkan)\s*(\d{1,2})(?:[.:](\d{2}))?/i) || line.match(/\b(\d{1,2})[:](\d{2})\b/);
    return m && +m[1] < 24 ? `${pad(m[1])}:${m[2] || '00'}` : '';
  };

  function parseEvent(text, clubs) {
    const today = new Date();
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    // Setningar: punktur, spurningar- eða upphrópunarmerki og síðan hástafur (ekki „16. janúar“)
    const sentences = (l) => l.split(/(?<=[.!?])\s+(?=[A-ZÁÐÉÍÓÚÝÞÆÖ])/).map((x) => x.trim()).filter(Boolean);
    const parts = lines.flatMap(sentences);
    const f = {};
    const label = (re) => { for (const l of lines) { const m = l.match(new RegExp('^(?:' + re + ')\\s*[:–-]\\s*(.+)$', 'i')); if (m) return m[1].trim(); } return ''; };

    // Heiti: stutt fyrirsögn í fyrstu línu; annars heiti mótsins úr textanum („Íslandsmót í boccia“); annars fyrsta setning
    const first = lines[0] || '';
    const named = (() => {
      const W = '[A-Za-zÁÐÉÍÓÚÝÞÆÖáðéíóúýþæö0-9-]';
      const re = new RegExp('(?:^|[^\\wáðéíóúýþæö])((?:[A-ZÁÐÉÍÓÚÝÞÆÖ]|[a-záðéíóúýþæö])' + W + '{2,}?(?:mót|leikar|leikarnir|meistaramót|bikarkeppni|hlaup|þing)(?:ið|inu|sins|in)?)(?![\\wáðéíóúýþæö])'
        + '((?:\\s+(?:HSK|UMFÍ|ÍSÍ|\\d{4}|U-?\\d{2}))*(?:\\s+(?:í|fyrir)\\s+(?!dag\\b)[a-záðéíóúýþæö0-9]' + W + '*(?:\\s+(?:og|\\d{1,2}[–-]\\d{1,2})\\s*' + W + '*)?)*)');
      for (const part of parts) {
        const m = part.match(re);
        if (!m || /^(?:starfs|af)/i.test(m[1])) continue;
        const head = m[1].replace(/(mót|leikar|hlaup|þing)(?:ið|inu|sins|in)$/i, '$1');
        const t = (head + m[2]).replace(/\s+(?:og)$/, '');
        return t.charAt(0).toUpperCase() + t.slice(1);
      }
      return '';
    })();
    const heading = first.length <= 60 && !/[.!?]$/.test(first) && !/\s(verður|fer fram|mun)\s/i.test(first);
    let title = heading ? first : named || (first.length <= 90 ? first : sentences(first)[0]);
    // Löng setning: heitið er það sem kemur á undan „verður haldið“, „fer fram“ o.þ.h.
    if (title.length > 60) { const cut = title.split(/\s(?:verður|verða|fer fram|fara fram|er haldið|er haldin|hefst|var haldið)\s/i)[0]; if (cut.length >= 8) title = cut; }
    f.title = title.replace(/[.:]$/, '').slice(0, 120);

    // Dagsetningar: skráningarfrestur úr línu sem nefnir skráningu/frest, annars fyrsta dagsetning er upphaf
    let start = null; let deadline = null; let startLine = '';
    for (const l of parts) {
      const ds = datesIn(l);
      if (!ds.length) continue;
      if (/skráning\w*\s*(lýkur|frest)|frest\w*|skrá\w* (fyrir|í síðasta lagi|eigi síðar)|síðasti skráningardagur/i.test(l)) { if (!deadline) deadline = ds[ds.length - 1]; continue; }
      if (!start) { start = ds[0]; startLine = l; if (ds[1] && !start.end) start.endDate = ds[1]; }
    }
    if (start) {
      const t = timeIn(startLine) || timeIn(label('tími|klukkan|hefst|keppni hefst'));
      f.starts_at = `${isoDate(start, today)}T${t || '00:00'}`;
      const endD = start.end ? { ...start, day: start.end } : start.endDate;
      if (endD) {
        const ts = startLine.match(/(\d{1,2})(?:[.:](\d{2}))?\s*[–-]\s*(\d{1,2})(?:[.:](\d{2}))?/);
        f.ends_at = `${isoDate({ ...endD, year: endD.year || start.year }, today)}T${ts && +ts[3] < 24 && !start.end ? pad(ts[3]) + ':' + (ts[4] || '00') : '00:00'}`;
      } else {
        const range = startLine.match(/(?:kl\.?|klukkan)\s*\d{1,2}(?:[.:]\d{2})?\s*[–-]\s*(\d{1,2})(?:[.:](\d{2}))?/i);
        if (range && +range[1] < 24) f.ends_at = `${isoDate(start, today)}T${pad(range[1])}:${range[2] || '00'}`;
      }
    }
    if (deadline) f.reg_deadline = isoDate(deadline, today);
    // Þátttökugjald: „Þátttökugjald er 1000 kr á keppanda“, „skráningargjald 1.500 kr.“
    const fee = text.match(/(?:þátttöku|skráningar|keppnis|móts)gjald\w*[^.\n\d]{0,40}?(\d{1,3}(?:[.\s]\d{3})+|\d+)\s*(?:kr|krónur)/i);
    if (fee) f.fee = fee[1].replace(/\D/g, '');

    // Tengill: helst sá sem tengist skráningu
    const urls = text.match(/https?:\/\/[^\s<>()"]+[^\s<>()".,;:!?]/gi) || [];
    const www = text.match(/\bwww\.[^\s<>()"]+[^\s<>()".,;:!?]/gi) || [];
    const all = [...urls, ...www.map((u) => 'https://' + u)];
    f.url = all.find((u) => /skra|skraning|sportabler|netskraning|abler|forms|mot/i.test(u)) || all[0] || '';

    // Tegund og íþróttagrein
    f.kind = /námskeið|fundur|fundi|þing\b|ársþing|héraðsþing|ráðstefn|hátíð|fyrirlest|vinnustof|æfingabúð/i.test(f.title)
      ? 'vidburdur' : /mót|keppni|leikar|meistara|bikar|hlaup|deild/i.test(text) ? 'mot' : 'vidburdur';
    // Grein: úr heitinu, annars sú sem er nefnd fyrst í textanum
    const firstAt = (re) => { const m = text.match(re); return m ? m.index : Infinity; };
    const sport = SPORT_WORDS.find(([re]) => re.test(f.title))
      || SPORT_WORDS.filter(([re]) => re.test(text)).sort((a, b) => firstAt(a[0]) - firstAt(b[0]))[0];
    f.sport = sport ? sport[1] : '';

    // Staður: merktur reitur, annars „í/á <Staður>“ eða þekkt staðarheiti
    f.location = label('staður|staðsetning|keppnisstaður|vettvangur');
    if (!f.location) {
      const m = text.match(/(?:haldi[nð]\w*|fer fram|verður)\s[^.\n]*?\s(?:í|á)\s+((?:[A-ZÁÐÉÍÓÚÝÞÆÖ][\wáðéíóúýþæö-]*)(?:\s+(?:[A-ZÁÐÉÍÓÚÝÞÆÖ][\wáðéíóúýþæö-]*|á|í|við))*)/);
      if (m) f.location = m[1].replace(/\s+(á|í|við)$/, '');
      else { const p = PLACES.find((pl) => new RegExp('\\b' + pl, 'i').test(text)); if (p) f.location = text.match(new RegExp('\\b' + p + '\\w*', 'i'))[0]; }
    }

    // Aldursflokkar
    f.age_groups = label('aldur|aldursflokk\\w*|keppnisflokk\\w*|flokkar');
    if (!f.age_groups) {
      const ages = [...text.matchAll(/\b\d{1,2}\s*(?:[–-]\s*\d{1,2}\s*)?ára(?!\s*(?:starfs)?afmæl|\s*gaml|\s*reynsl|\s*sögu)(?:\s+og\s+(?:eldri|yngri))?|\bU-?\d{2}\b|fullorðn\w*|öldung\w*|\d{1,2}\.\s*flokk\w*/gi)].map((m) => m[0].replace(/\s+/g, ' '));
      f.age_groups = [...new Set(ages.map((a) => a.toLowerCase()))].slice(0, 6).join(', ');
    }

    // Félag og mótshaldari
    const norm = (s) => s.toLowerCase().replace(/ungmennafélagið|ungmennafélag|umf\.?|íþróttafélagið|íf\.?|golfklúbburinn|gk\.?|hestamannafélagið|hmf\.?/g, '').replace(/[^a-záðéíóúýþæö0-9 ]/g, '').trim();
    const lower = text.toLowerCase();
    const club = clubs.find((c) => lower.includes(c.label.toLowerCase()))
      || clubs.find((c) => { const n = norm(c.label); return n.length > 3 && new RegExp('(umf\\.?|ungmennafélag\\w*|íþróttafélag\\w*|golfklúbb\\w*|hestamannafélag\\w*|félag\\w*)\\s+' + n.replace(/ /g, '\\s+') + '\\b', 'i').test(text); });
    f.club_id = club ? club.value : '';
    // Mótshaldari: félag eða nefnd úr listanum, annars „Annað“ með heitinu úr textanum, annars HSK
    const org = label('mótshaldari|umsjón|skipuleggjandi|framkvæmd|haldari');
    if (!club && org && !/^HSK$/i.test(org)) { f.club_id = 'Annað'; f.club_id_other = org; }
    else if (!club && (org || /\bHSK\b|Héraðssamband/i.test(text))) f.club_id = 'hsk';

    // Lýsing: allur textinn sem málsgreinar, tenglar virkir
    f.description = text.trim().split(/\n\s*\n/).map((p) => '<p>' + escHtml(p.trim()).replace(/\n/g, '<br>')
      .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1">$1</a>') + '</p>').join('\n');
    return f;
  }

  const evForm = document.querySelector('form.edit-form[action^="/stjorn/vidburdir/"]');
  if (evForm && document.getElementById('f_starts_at')) {
    const isNew = evForm.getAttribute('action').endsWith('/nytt');
    const panel = document.createElement('details');
    panel.className = 'ai-fill';
    panel.open = isNew;
    panel.innerHTML = '<summary>Lesa úr texta</summary>'
      + '<p class="help">Límdu inn boðsbréf, tölvupóst eða frétt um mótið. Kerfið les dagsetningar, tíma, stað, skráningarfrest, tengla, íþróttagrein og félag úr textanum og fyllir út reitina hér fyrir neðan. Farðu yfir allt áður en þú vistar.</p>'
      + '<textarea rows="7" placeholder="Límdu textann hér"></textarea>'
      + '<div class="ai-fill-row"><button type="button" class="btn">Fylla út reiti</button><span class="ai-fill-msg" role="status"></span></div>';
    evForm.prepend(panel);
    const area = panel.querySelector('textarea');
    const msg = panel.querySelector('.ai-fill-msg');
    panel.querySelector('button').addEventListener('click', () => {
      const text = area.value.trim();
      msg.className = 'ai-fill-msg';
      if (!text) { msg.textContent = 'Límdu fyrst inn texta.'; return; }
      const clubSel = document.getElementById('f_club_id');
      const clubs = clubSel ? [...clubSel.options].filter((o) => o.value && o.value !== 'hsk' && o.value !== clubSel.dataset.other).map((o) => ({ value: o.value, label: o.textContent.trim() })) : [];
      const fields = parseEvent(text, clubs);
      document.querySelectorAll('.field.ai-filled').forEach((el) => el.classList.remove('ai-filled'));
      let n = 0;
      for (const [name, value] of Object.entries(fields)) {
        if (!value) continue;
        const el = document.getElementById('f_' + name);
        if (!el) continue;
        if (name === 'description' && window.tinymce?.get('f_description')) window.tinymce.get('f_description').setContent(value);
        else if (el.tagName === 'SELECT') { if (![...el.options].some((o) => o.value === value)) continue; el.value = value; }
        else el.value = value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        (el.closest('.field') || el).classList.add('ai-filled');
        n++;
      }
      msg.classList.add(n ? 'ok' : 'bad');
      msg.textContent = n ? `${n} reitir fylltir út og merktir með gulu. Farðu yfir þá, lagaðu ef þarf og vistaðu.` : 'Engar upplýsingar fundust í textanum.';
    });
  }

  // Mótakerfi: nýtt mót út frá boðuðu móti í Mót og viðburðir
  const meetNew = document.querySelector('form[data-meet-new]');
  if (meetNew) {
    const ev = meetNew.querySelector('[name=event_id]');
    const set = (name, val, force) => { const el = meetNew.querySelector(`[name=${name}]`); if (el && (force || !el.value)) el.value = val || ''; };
    const guessKind = (t) => /unglinga/i.test(t) ? 'unglingamot' : /aldursflokka/i.test(t) ? 'aldursflokkamot' : /héraðsleik/i.test(t) ? 'heradsleikar'
      : /vormót/i.test(t) ? 'vormot' : /fatlaðra/i.test(t) ? 'fatladra' : /héraðsmót/i.test(t) ? 'heradsmot' : '';
    ev?.addEventListener('change', () => {
      const o = ev.selectedOptions[0];
      if (!o || !o.value) return;
      const d = o.dataset;
      set('name', d.title, true); set('location', d.location, true); set('start_date', d.start, true); set('end_date', d.end || d.start, true);
      const k = guessKind(d.title || ''); if (k) set('kind', k, true);
      const indoor = meetNew.querySelector('[name=indoor]'); if (indoor) indoor.checked = /innanhúss|\binni\b|höll/i.test(`${d.title} ${d.location}`);
    });
  }

  // Fellilisti með „Annað“: textareitur fyrir eigið heiti birtist þegar „Annað“ er valið
  document.querySelectorAll('select[data-other]').forEach((sel) => {
    const box = document.getElementById(sel.id + '_other');
    if (!box) return;
    sel.addEventListener('change', () => {
      const on = sel.value === sel.dataset.other;
      box.hidden = !on;
      if (on && sel.matches(':focus')) box.focus();
    });
  });

  // Síur í listum uppfærast strax þegar valið er
  document.querySelectorAll('select[data-autosubmit]').forEach((sel) => sel.addEventListener('change', () => sel.form.submit()));

  // Skrá nýtt met: sýna gilt met í völdum flokki svo rangt heiti greinar eða aldursflokks sjáist strax
  const recEvent = document.getElementById('f_event');
  const recGroup = document.getElementById('f_age_group');
  const recCat = document.getElementById('f_category');
  const recDate = document.getElementById('f_date');
  if (recEvent && recGroup && recCat && location.pathname.startsWith('/stjorn/ny-met')) {
    const box = document.createElement('div');
    box.className = 'record-check';
    box.setAttribute('role', 'status');
    recGroup.closest('.field').after(box);
    const self = (location.pathname.match(/\/ny-met\/(\d+)/) || [])[1] || '';
    const toKey = (iso) => iso ? Number(iso.replaceAll('-', '')) : 0;
    const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    let timer;
    // Fellilisti með „Annað …“: gildið er þá textinn í aukareitnum
    const otherBox = (el) => document.getElementById(el.id + '_other');
    const val = (el) => el.dataset.other && el.value === el.dataset.other ? (otherBox(el)?.value || '') : el.value;
    const pickGroup = (g) => {
      if ([...recGroup.options].some((o) => o.value === g)) { recGroup.value = g; if (otherBox(recGroup)) otherBox(recGroup).hidden = true; }
      else if (recGroup.dataset.other && otherBox(recGroup)) { recGroup.value = recGroup.dataset.other; otherBox(recGroup).hidden = false; otherBox(recGroup).value = g; }
      else recGroup.value = g;
    };
    const check = async () => {
      const params = new URLSearchParams({ grein: val(recEvent), flokkur: recCat.value, aldur: val(recGroup), id: self });
      if (!val(recEvent).trim()) { box.hidden = true; return; }
      const res = await fetch('/stjorn/met-gild?' + params, { credentials: 'same-origin' });
      const d = await res.json().catch(() => ({}));
      box.hidden = false;
      box.className = 'record-check';
      if (d.status === 'ny-grein') {
        box.classList.add('warn');
        box.innerHTML = '<strong>Greinin finnst ekki í metaskrám.</strong> Veldu heiti úr listanum ef hægt er. Ef þetta er ný grein má vista samt.';
      } else if (d.status === 'enginn-flokkur') {
        box.classList.add('warn');
        box.innerHTML = '<strong>Ekkert met finnst í þessum aldursflokki.</strong> ' + (d.groups.length
          ? 'Aldursflokkar sem til eru í þessari grein og flokki: ' + d.groups.map((g) => `<button type="button" class="linklike" data-pick-group="${esc(g)}">${esc(g)}</button>`).join(', ') + '.'
          : 'Engin met eru í þessari grein í völdum flokki.');
        box.querySelectorAll('[data-pick-group]').forEach((b) => b.addEventListener('click', () => { pickGroup(b.dataset.pickGroup); check(); }));
      } else if (d.status === 'til') {
        const newKey = toKey(recDate && recDate.value);
        const latest = Math.max(0, ...d.current.map((r) => r.dateKey || 0));
        const list = d.current.map((r) => `<li><strong>${esc(r.result)}</strong> – ${esc(r.athlete || 'nafn vantar')}${r.date ? ', ' + esc(r.date) : ''}${r.place ? ', ' + esc(r.place) : ''}</li>`).join('');
        const verdict = !newKey ? '' : newKey > latest
          ? '<p class="ok">Nýja metið verður gilt met og það eldra fer úr síunni „Aðeins gild met“.</p>'
          : '<p class="bad">Dagsetning nýja metsins er ekki síðari en gilda metsins, svo það verður ekki gilt met. Athugaðu dagsetninguna.</p>';
        box.classList.add(newKey && newKey <= latest ? 'warn' : 'info');
        box.innerHTML = `<strong>Gilt met núna:</strong><ul>${list}</ul>${verdict}`;
      } else box.hidden = true;
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(check, 300); };
    [recEvent, recGroup, otherBox(recEvent), otherBox(recGroup)].forEach((el) => el && el.addEventListener('input', later));
    [recEvent, recGroup, recCat, recDate].forEach((el) => el && el.addEventListener('change', check));
    check();
  }

  // Afrita slóð
  document.querySelectorAll('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const url = location.origin + btn.dataset.copy;
      try { await navigator.clipboard.writeText(url); btn.textContent = 'Afritað!'; } catch { prompt('Slóð:', url); }
    });
  });

  // Staðfesting fyrir eyðingu o.fl.
  document.querySelectorAll('form[data-confirm]').forEach((f) => {
    f.addEventListener('submit', (e) => confirmSubmit(e, f.dataset.confirm));
  });

  // Slóð búin til úr titli á nýrri síðu
  const src = document.querySelector('[data-slug-source]');
  const target = document.querySelector('[data-slug-target]');
  if (src && target && !target.value) {
    const map = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ý: 'y', ð: 'd', þ: 'th', æ: 'ae', ö: 'o' };
    let touched = false;
    target.addEventListener('input', () => { touched = true; });
    src.addEventListener('input', () => {
      if (touched) return;
      target.value = src.value.toLowerCase().replace(/[áéíóúýðþæö]/g, (c) => map[c]).normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    });
  }

  // Vara við ef farið er af síðu með óvistuðum breytingum
  const form = document.querySelector('form.edit-form');
  if (form) {
    let dirty = false;
    let saving = false;
    form.addEventListener('input', () => { dirty = true; });
    window.tinymce?.on?.('AddEditor', ({ editor }) => editor.on('change', () => { dirty = true; }));
    // Vistun: ritillinn getur merkt breytingu um leið og hann skrifar textann í formið, svo vistun er merkt sérstaklega
    // (þegar formið er í raun sent) og þá er aldrei varað við.
    // „Forskoða“ opnar nýjan flipa og vistar ekkert, svo breytingarnar teljast enn óvistaðar
    let previewing = false;
    window.addEventListener('submit', (e) => { if (e.target === form) previewing = !!e.submitter?.hasAttribute('data-preview'); }, true);
    form.addEventListener('formdata', () => { if (!previewing) saving = true; });
    window.addEventListener('submit', (e) => { if (e.target === form && !previewing) setTimeout(() => { if (!e.defaultPrevented) saving = true; }); }, true);
    window.addEventListener('beforeunload', (e) => { if (dirty && !saving) { e.preventDefault(); e.returnValue = ''; } });
    window.addEventListener('pageshow', () => { saving = false; });
  }
})();

// Form sem halda sjálf áfram (t.d. lestur allra úrslita í skömmtum)
document.querySelectorAll('form[data-autosubmit]').forEach((f) => setTimeout(() => f.requestSubmit(), 300));

// Úthlutun Verkefnasjóðs: „Samþykkt“ og „Eftir til úthlutunar“ uppfærast um leið og upphæð eða niðurstöðu er breytt
document.querySelectorAll('form[data-round-form]').forEach((form) => {
  const budget = Number(form.dataset.budget || 0);
  const cap = form.dataset.cap ? Number(form.dataset.cap) : null;
  const fmt = (n) => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} kr.`;
  const num = (v) => Number(String(v || '').replace(/\D/g, '')) || 0;
  const granted = document.querySelector('[data-granted]');
  const left = document.querySelector('[data-left]');
  const leftBox = document.querySelector('[data-left-box]');
  const update = () => {
    let total = 0;
    form.querySelectorAll('[data-round-row]').forEach((row) => {
      const dec = row.querySelector('[data-decision]').value;
      const input = row.querySelector('[data-amount]');
      // Samþykkt án upphæðar: sótt upphæð er notuð
      if (dec === 'samthykkt' && !input.value && num(input.dataset.asked)) input.value = krStr(num(input.dataset.asked));
      // readOnly (ekki disabled) svo allir reitir sendist og raðist rétt við umsóknirnar
      input.readOnly = dec !== 'samthykkt';
      if (dec !== 'samthykkt') input.value = '';
      row.classList.toggle('approved', dec === 'samthykkt');
      row.classList.toggle('rejected', dec === 'hafnad');
      if (dec === 'samthykkt') total += num(input.value);
    });
    if (granted) granted.textContent = fmt(total);
    const limit = budget || cap || 0;
    if (left && limit) { left.textContent = fmt(limit - total); leftBox?.classList.toggle('over', limit - total < 0); }
  };
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  update();
});

// Upphæðir: þúsundapunktar settir inn um leið og skrifað er (200000 → 200.000)
const krStr = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const fmtKr = (el) => {
  const pos = el.selectionStart ?? el.value.length;
  const before = el.value.slice(0, pos).replace(/\D/g, '').length;
  const digits = el.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  const out = krStr(digits);
  if (out === el.value) return;
  el.value = out;
  if (document.activeElement === el) {
    let i = 0, n = 0;
    while (i < out.length && n < before) { if (/\d/.test(out[i])) n++; i++; }
    el.setSelectionRange(i, i);
  }
};
document.addEventListener('input', (e) => { if (e.target.matches && e.target.matches('input[data-kr]')) fmtKr(e.target); }, true);
document.querySelectorAll('input[data-kr]').forEach(fmtKr);

// Krónureitir o.þ.h. (data-thousands): 1000 verður 1.000 meðan slegið er inn
document.querySelectorAll('input[data-thousands]').forEach((el) => {
  const fmt = () => {
    const digits = el.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
    const out = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    if (out === el.value) return;
    // Bendillinn helst á sama stað miðað við fjölda tölustafa á undan honum
    const before = el.value.slice(0, el.selectionStart ?? el.value.length).replace(/\D/g, '').length;
    el.value = out;
    let pos = 0, seen = 0;
    while (pos < out.length && seen < before) { if (/\d/.test(out[pos])) seen++; pos++; }
    if (document.activeElement === el) el.setSelectionRange(pos, pos);
  };
  el.addEventListener('input', fmt);
  el.addEventListener('change', fmt);
});

// Hjálp og leiðbeiningar: leit í leiðbeiningum, opnar það sem passar; #slóð opnar eina grein
(() => {
  const input = document.querySelector('[data-help-search]');
  if (!input) return;
  const items = [...document.querySelectorAll('.help-item')];
  const groups = [...document.querySelectorAll('.help-group')];
  const empty = document.querySelector('[data-help-empty]');
  const quick = document.querySelector('.help-quick');
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ð/g, 'd').replace(/þ/g, 'th').replace(/æ/g, 'ae').replace(/ö/g, 'o');
  items.forEach((d) => { d.dataset.text = norm(d.textContent + ' ' + (d.dataset.keywords || '')); });
  const run = () => {
    const words = norm(input.value).split(/\s+/).filter((w) => w.length > 1);
    let shown = 0;
    items.forEach((d) => {
      const hit = words.every((w) => d.dataset.text.includes(w));
      d.hidden = !hit;
      if (hit) shown++;
      if (words.length) d.open = hit && shown <= 3;
    });
    groups.forEach((g) => { g.hidden = !g.querySelector('.help-item:not([hidden])'); });
    if (quick) quick.hidden = words.length > 0;
    empty.hidden = shown > 0;
  };
  input.addEventListener('input', run);
  const q = new URLSearchParams(location.search).get('q');
  if (q) { input.value = q; run(); }
  const open = () => {
    const d = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (d && d.classList.contains('help-item')) { d.open = true; d.scrollIntoView({ block: 'start' }); }
  };
  window.addEventListener('hashchange', open);
  open();
})();

// Listar með data-swap (t.d. umsóknir): flipar og síður sækja aðeins listann og setja hann í stað þess gamla.
// Síðan hleðst ekki og helst á sama stað. Slóðin uppfærist svo til baka og endurhleðsla virki.
(() => {
  const swap = async (box, url, push) => {
    box.setAttribute('aria-busy', 'true');
    try {
      const res = await fetch(url, { headers: { 'x-swap': box.id } });
      if (!res.ok || res.redirected) { location.href = url; return; }
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      const fresh = doc.getElementById(box.id);
      if (!fresh) { location.href = url; return; }
      box.replaceChildren(...fresh.childNodes);
      if (push) history.pushState({ swap: box.id }, '', url);
      if (window.hskTables) window.hskTables();
      // Ef efsti hluti listans er kominn upp fyrir skjáinn (t.d. eftir „Næsta síða“ neðst) er flett að honum
      if (box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start' });
    } catch { location.href = url; }
    finally { box.removeAttribute('aria-busy'); }
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('[data-swap] a[href]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || a.target) return;
    const box = a.closest('[data-swap]');
    const url = new URL(a.href, location.href);
    // Aðeins tenglar á sama lista (flipar og síður); tenglar á einstakar umsóknir opnast eins og venjulega
    if (url.origin !== location.origin || url.pathname !== location.pathname) return;
    e.preventDefault();
    swap(box, url.pathname + url.search, true);
  });
  window.addEventListener('popstate', () => {
    const box = document.querySelector('[data-swap]');
    if (box) swap(box, location.pathname + location.search, false);
  });
})();

// Tímabilsval (t.d. Umferð): forstillt tímabil fyllir dagsetningareitina og sendir síuna, breyttar dagsetningar velja „Velja dagsetningar“
(() => {
  document.querySelectorAll('select[data-range]').forEach((sel) => {
    const [fra, til] = sel.dataset.range.split(' ').map((id) => document.getElementById(id));
    if (!fra || !til) return;
    const iso = (d) => d.toISOString().slice(0, 10);
    sel.addEventListener('change', () => {
      const n = Number(sel.value);
      if (!n) return;
      // Dagurinn í dag eins og þjónninn reiknar hann (hámark reitsins)
      const today = new Date((til.max || iso(new Date())) + 'T00:00:00Z');
      til.value = iso(today);
      fra.value = iso(new Date(today.getTime() - (n - 1) * 864e5));
      // Forstillt tímabil sendir síuna strax; sjálfvaldar dagsetningar bíða eftir „Sía“
      if (sel.form) sel.form.requestSubmit ? sel.form.requestSubmit() : sel.form.submit();
    });
    const custom = () => { if (sel.querySelector('option[value="sjalf"]')) sel.value = 'sjalf'; };
    fra.addEventListener('input', custom);
    til.addEventListener('input', custom);
  });
})();
