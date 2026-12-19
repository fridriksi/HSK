// Valmynd á farsíma, sía á félögum og myndaskoðari
(() => {
  // Mynd sem finnst ekki: auglýsing er falin, smámynd fær HSK-merkið og forsíðumynd víkur fyrir bláum bakgrunni
  const broken = (img) => {
    if (img.dataset.broken) return;
    img.dataset.broken = '1';
    const ad = img.closest('.ad-side, .ad-row, .ad');
    if (ad) { ad.hidden = true; return; }
    if (img.closest('.thumb')) { img.src = '/img/hsk-merki.svg'; img.classList.add('ph'); img.alt = ''; return; }
    if (img.closest('.h2-hero, .hero-main')) img.remove();
  };
  document.addEventListener('error', (e) => { if (e.target instanceof HTMLImageElement) broken(e.target); }, true);
  // Myndir sem brugðust áður en skriftan hlóðst
  for (const img of document.images) if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) broken(img);
  // Fellivalmynd í síma: opnast með Valmynd-hnappi, undirsíður opnast með ör
  const toggle = document.querySelector('.menu-toggle');
  const nav = document.getElementById('valmynd');
  if (toggle && nav) {
    const set = (open) => {
      nav.classList.toggle('open', open);
      toggle.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Loka valmynd' : 'Opna valmynd');
    };
    toggle.addEventListener('click', () => set(!nav.classList.contains('open')));
    nav.querySelectorAll('.sub-toggle').forEach((b) => b.addEventListener('click', () => {
      const li = b.closest('li');
      const open = li.classList.toggle('sub-open');
      b.setAttribute('aria-expanded', String(open));
    }));
    // Undirvalmynd þess hluta sem þú ert í er opin
    nav.querySelector('li.has-sub > a.on')?.parentElement.querySelector('.sub-toggle')?.click();
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && nav.classList.contains('open')) { set(false); toggle.focus(); } });
    document.addEventListener('click', (e) => { if (nav.classList.contains('open') && !nav.contains(e.target) && !toggle.contains(e.target)) set(false); });
  }

  document.querySelectorAll('[data-filter]').forEach((input) => {
    const items = [...document.querySelectorAll(input.dataset.filter)];
    const empty = input.dataset.empty ? document.querySelector(input.dataset.empty) : null;
    // Öll orð í leitinni þurfa að koma fyrir (hástafir skipta ekki máli)
    const norm = (t) => t.normalize('NFC').toLowerCase().replace(/[\u00AD\u200B-\u200F\u2060\uFEFF]/g, '').replace(/\s+/g, ' ');
    const filter = () => {
      const words = norm(input.value).trim().split(' ').filter(Boolean);
      let shown = 0;
      items.forEach((el) => {
        const text = norm(el.dataset.text || el.textContent);
        el.hidden = !words.every((w) => text.includes(w));
        if (!el.hidden) shown++;
        // Felligluggar sem passa við leit opnast; þeir lokast aftur þegar leitin er hreinsuð
        if (el.tagName === 'DETAILS') {
          if (words.length && !el.hidden && !el.open) { el.open = true; el.dataset.autoOpened = '1'; }
          if (!words.length && el.dataset.autoOpened) { el.open = false; delete el.dataset.autoOpened; }
        }
      });
      if (empty) empty.hidden = shown > 0;
    };
    input.addEventListener('input', filter);
    if (input.value) filter();
  });

  // Finndu félag: val á íþróttagrein leitar strax
  document.querySelectorAll('select[data-fill-q]').forEach((sel) => {
    sel.addEventListener('change', () => { if (sel.value) { sel.form.q.value = sel.value; sel.form.submit(); } });
  });

  // Síur sem uppfærast strax þegar valið er
  document.querySelectorAll('select[data-autosubmit]').forEach((sel) => sel.addEventListener('change', () => sel.form.submit()));

  document.querySelectorAll('select[data-link-select]').forEach((select) => {
    select.value = '';
    select.disabled = false;
    select.addEventListener('change', () => {
      if (!select.value) return;
      const url = new URL(select.value, location.href);
      if (url.protocol === 'https:' || url.protocol === 'http:') location.assign(url);
    });
  });

  const sectionForm = document.querySelector('[data-section-search]');
  const sectionResults = document.getElementById('section-results');
  if (sectionForm && sectionResults) {
    const input = sectionForm.elements.namedItem('q');
    const submit = sectionForm.querySelector('button');
    const status = sectionForm.querySelector('[data-section-status]');
    const dynamicSelects = sectionForm.querySelectorAll('select[data-refresh-options]');
    let timer;
    let active;

    const cancelSearch = () => {
      clearTimeout(timer);
      active?.abort();
      sectionResults.removeAttribute('aria-busy');
    };

    async function refresh() {
      cancelSearch();
      const controller = new AbortController();
      active = controller;
      const url = new URL(sectionForm.action);
      for (const [name, value] of new FormData(sectionForm)) {
        if (value.trim()) url.searchParams.set(name, value.trim());
      }
      sectionResults.setAttribute('aria-busy', 'true');
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error('Leit tókst ekki');
        const html = new DOMParser().parseFromString(await response.text(), 'text/html');
        const results = html.getElementById('section-results');
        if (!results) throw new Error('Niðurstöður leitar vantar');
        if (controller.signal.aborted) return;
        for (const select of dynamicSelects) {
          const next = html.getElementById(select.id);
          if (next && next.innerHTML !== select.innerHTML) {
            select.replaceChildren(...next.options);
          }
        }
        sectionResults.replaceChildren(...results.childNodes);
        status.classList.add('sr');
        status.textContent = `${results.dataset.count} niðurstöður á síðunni.`;
        submit.hidden = true;
        history.replaceState(history.state, '', url);
      } catch (error) {
        if (controller.signal.aborted) return;
        status.classList.remove('sr');
        status.textContent = 'Ekki tókst að uppfæra leitina. Ýttu á Leita til að reyna aftur.';
        submit.hidden = false;
      } finally {
        if (active === controller) sectionResults.removeAttribute('aria-busy');
      }
    }

    const queueSearch = () => {
      cancelSearch();
      timer = setTimeout(refresh, 160);
    };
    input.addEventListener('input', event => { if (!event.isComposing) queueSearch(); });
    input.addEventListener('compositionstart', cancelSearch);
    input.addEventListener('compositionend', queueSearch);
    sectionForm.querySelectorAll('select').forEach(select => select.addEventListener('change', refresh));
    sectionForm.addEventListener('submit', event => {
      if (!submit.hidden) return;
      event.preventDefault();
      refresh();
    });
    submit.hidden = true;
  }

  // Opna fellikafla sem vísað er á með # (t.d. eldra héraðsþing)
  const openHash = () => { const el = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1))); if (el && el.tagName === 'DETAILS') { el.open = true; el.scrollIntoView(); } };
  openHash(); window.addEventListener('hashchange', openHash);
  // Opinn felligluggi fær eigin slóð (#kafli) svo hægt sé að deila honum
  document.querySelectorAll('details.acc[id]').forEach((d) => d.addEventListener('toggle', () => {
    if (d.open) history.replaceState(null, '', '#' + d.id);
    else if (location.hash === '#' + d.id) history.replaceState(null, '', location.pathname + location.search);
  }));

  const gallery = document.querySelector('[data-gallery]');
  if (gallery) {
    const links = [...gallery.querySelectorAll('a')];
    let idx = 0;
    let box = null;
    const show = (i) => {
      idx = (i + links.length) % links.length;
      box.querySelector('img').src = links[idx].href;
      box.querySelector('img').alt = links[idx].dataset.caption || '';
      box.querySelector('p').textContent = links[idx].dataset.caption || '';
    };
    const close = () => { box?.remove(); box = null; links[idx]?.focus(); };
    gallery.addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (!a) return;
      e.preventDefault();
      box = document.createElement('div');
      box.className = 'lightbox';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', 'Myndaskoðari');
      const svg = (d) => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
      box.innerHTML = `<img alt=""><p></p><button class="lb-close" aria-label="Loka">${svg('M6 6l12 12M18 6L6 18')}</button><button class="lb-prev" aria-label="Fyrri mynd">${svg('M15 6l-6 6 6 6')}</button><button class="lb-next" aria-label="Næsta mynd">${svg('M9 6l6 6-6 6')}</button>`;
      box.querySelector('.lb-close').onclick = close;
      box.querySelector('.lb-prev').onclick = () => show(idx - 1);
      box.querySelector('.lb-next').onclick = () => show(idx + 1);
      box.addEventListener('click', (ev) => { if (ev.target === box) close(); });
      document.body.appendChild(box);
      show(links.indexOf(a));
      box.querySelector('.lb-close').focus();
    });
    document.addEventListener('keydown', (e) => {
      if (!box) return;
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowLeft') show(idx - 1);
      if (e.key === 'ArrowRight') show(idx + 1);
    });
  }
})();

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

// Deilihnappar á fréttum, viðburðum og albúmum
document.querySelectorAll('.share-bar').forEach((bar) => {
  const url = bar.dataset.shareUrl, title = bar.dataset.shareTitle;
  bar.querySelector('[data-share-fb]')?.addEventListener('click', (e) => {
    const w = window.open(e.currentTarget.href, 'fbshare', 'width=640,height=560,noopener=no');
    if (w) e.preventDefault();
  });
  const copy = bar.querySelector('[data-share-copy]');
  copy?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(url); } catch { window.prompt('Afritaðu hlekkinn:', url); return; }
    const label = copy.querySelector('span'); const old = label.textContent;
    label.textContent = 'Hlekkur afritaður'; setTimeout(() => { label.textContent = old; }, 2000);
  });
  const nat = bar.querySelector('[data-share-native]');
  if (nat && navigator.share && matchMedia('(pointer: coarse)').matches) {
    nat.hidden = false;
    nat.addEventListener('click', () => navigator.share({ title, url }).catch(() => {}));
  }
});

// Stjórnendaborði: birtist efst á vefnum þegar notandi er innskráður í vefumsjón (sbr. hsk_stika-vísbendinguna).
// Síðurnar sjálfar eru eins fyrir alla (og má geyma í skyndiminni); borðinn er sóttur sér og heimildin athuguð á þjóninum.
(() => {
  if (!/(?:^|;\s*)hsk_stika=1/.test(document.cookie) || window.top !== window) return;
  fetch('/stjorn/stika?slod=' + encodeURIComponent(location.pathname), { credentials: 'same-origin', cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (!d?.ok) return;
      const el = (tag, attrs = {}, ...kids) => {
        const n = document.createElement(tag);
        for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
        n.append(...kids);
        return n;
      };
      const svg = (path) => {
        const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
        s.innerHTML = path;
        return s;
      };
      const ICON = {
        home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
        plus: '<path d="M12 5v14M5 12h14"/>',
        edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>',
      };
      const bar = el('div', { class: 'admin-bar', role: 'navigation', 'aria-label': 'Stjórnendaborði' });
      const left = el('div', { class: 'admin-bar-l' });
      left.append(el('a', { href: '/stjorn' }, svg(ICON.home), el('span', {}, 'Vefumsjón')));
      if (d.add?.length) {
        const menu = el('details', { class: 'admin-bar-new' },
          el('summary', {}, svg(ICON.plus), el('span', {}, 'Nýtt')),
          el('div', { class: 'admin-bar-menu' }, ...d.add.map((a) => el('a', { href: a.href }, a.label))));
        document.addEventListener('click', (e) => { if (!menu.contains(e.target)) menu.open = false; });
        left.append(menu);
      }
      if (d.edit) left.append(el('a', { href: d.edit.href, class: 'admin-bar-edit' }, svg(ICON.edit), el('span', {}, d.edit.label)));
      const right = el('div', { class: 'admin-bar-r' });
      right.append(el('span', { class: 'admin-bar-user' }, 'Halló, ' + d.name));
      const out = el('form', { method: 'post', action: '/stjorn/utskra' }, el('button', { type: 'submit' }, 'Útskrá'));
      right.append(out);
      bar.append(left, right);
      document.body.prepend(bar);
      document.documentElement.classList.add('has-admin-bar');
    })
    .catch(() => {});
})();

// Fundargerðir og skjöl: texti skjals opnast í glugga á síðunni í stað þess að sækja Word-skjalið.
// PDF opnast í sama glugga á breiðum skjá; í síma er PDF-tengillinn opnaður venjulega.
(() => {
  const dlg = document.querySelector('[data-doc-dialog]');
  if (!dlg || typeof dlg.showModal !== 'function') return;
  const body = dlg.querySelector('[data-doc-dialog-body]');
  const title = dlg.querySelector('[data-doc-dialog-title]');
  const pageLink = dlg.querySelector('[data-doc-dialog-page]');
  let opener = null;
  const open = (a, html, href) => {
    opener = a;
    title.textContent = a.dataset.docTitle || a.textContent.trim();
    pageLink.href = href;
    body.innerHTML = html;
    dlg.showModal();
    body.scrollTop = 0;
    body.focus();
  };
  document.addEventListener('click', async (ev) => {
    const a = ev.target.closest('a[data-doc-open], a[data-doc-pdf]');
    if (!a || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    if (a.dataset.docPdf) {
      if (window.matchMedia('(max-width: 720px)').matches) return;
      ev.preventDefault();
      const f = document.createElement('iframe');
      f.className = 'doc-pdf'; f.src = a.dataset.docPdf; f.title = a.dataset.docTitle || '';
      open(a, '', a.dataset.docPdf);
      body.appendChild(f);
      return;
    }
    ev.preventDefault();
    open(a, '<p class="muted">Sæki skjalið …</p>', a.getAttribute('href'));
    try {
      const r = await fetch(a.dataset.docOpen, { headers: { Accept: 'text/html' } });
      if (!r.ok) throw new Error(String(r.status));
      body.innerHTML = await r.text();
    } catch {
      body.innerHTML = '<p>Ekki tókst að sækja skjalið. <a href="' + a.getAttribute('href') + '">Opna það sem síðu</a>.</p>';
    }
  });
  dlg.querySelector('[data-doc-dialog-close]').addEventListener('click', () => dlg.close());
  // Smellt utan við gluggann lokar honum
  dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => { body.innerHTML = ''; if (opener) opener.focus(); });
})();
