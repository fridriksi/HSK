// Vistunarstaðall (docs/stadall.md › Vistun): samræmd vistun í vefumsjón og á vef.
// Hlaðið með <script src="/js/vistun.js" data-vistun="admin|public" defer>; ræsist sjálft þegar síðan er tilbúin.
// Sjálfvirk vistun (fetch) notar Vistun.status(el, state, texti?) til að sýna sama merki.
(function () {
  const me = document.currentScript;
  const pad = (n) => String(n).padStart(2, '0');
  const hhmm = (t = new Date()) => `${pad(t.getHours())}:${pad(t.getMinutes())}`;
  const T = {
    dirty: 'Óvistaðar breytingar', saving: 'Vistar…', saved: () => `Vistað kl. ${hhmm()}`, error: 'Ekki tókst að vista',
    errorTop: 'Ekki vistað, sjá villu efst', sending: 'Sendir…', savedFlash: () => `Vistað kl. ${hhmm()}.`,
  };
  const KEY = 'vistun-nylega', NOTE = 'vistun-skilabod';
  // Sama tákn og <Icon name="check" /> (src/views/icons.tsx)
  const CHECK = '<svg class="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const text = (v) => (typeof v === 'function' ? v() : v);
  const btnText = (b) => (b.tagName === 'INPUT' ? b.value : b.textContent).trim();
  const setBtn = (b, v) => { if (b.tagName === 'INPUT') b.value = v; else b.textContent = v; };
  const isPost = (f) => (f.getAttribute('method') || '').toLowerCase() === 'post';
  const store = { get(k) { try { const v = sessionStorage.getItem(k); sessionStorage.removeItem(k); return v; } catch { return null; } }, set(k, v) { try { sessionStorage.setItem(k, v); } catch {} } };

  /** Sama merki allsstaðar. state: idle | dirty | saving | saved | error */
  function status(el, state, t) {
    if (!el) return;
    el.classList.add('save-status');
    el.dataset.state = state;
    el.textContent = t ?? text(T[state]) ?? '';
    if (state === 'saved') el.insertAdjacentHTML('afterbegin', CHECK);
  }
  /** Skilaboð sem eiga að birtast eftir endurhleðslu (t.d. „5 myndir vistaðar“) */
  function noteAfterReload(msg) { store.set(NOTE, msg); }

  function init(opts = {}) {
    Object.assign(T, opts.texts || {});
    const mode = opts.mode || 'admin';
    const saveRe = opts.saveButton || /^(vista|uppfæra|birta|save|update)/i;
    const skip = opts.skip || '[data-autosave], [data-no-save-status]';
    const flashOk = opts.flashOk || '.flash.ok, .form-ok';
    const flashErr = opts.flashErr || '.flash.err, .form-error';
    const flashParent = opts.flashParent || 'main';
    // Skilaboð eftir endurhleðslu fara þar sem borðinn efst er, á eftir borðum um sýn og forskoðun
    const flashBefore = opts.flashBefore || ((parent) => [...parent.children].find((c) => !c.matches('.view-banner, .preview-bar, .skip-link')));
    const longForm = opts.longForm || ((form, fields) => form.matches('.edit-form') || fields >= 6);
    const forms = [...document.querySelectorAll('form')].filter((f) => isPost(f) && !f.matches(skip));
    const tracked = new Map();
    let leaving = false;

    forms.forEach((form, idx) => {
      const fields = form.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([tabindex="-1"]), select, textarea');
      if (!fields.length) return;
      const buttons = [...form.querySelectorAll('button, input[type=submit]')].filter((b) => (b.type || 'submit') === 'submit');
      // Vefumsjón: form með Vista-hnappi. Vefur: öll form með fleiri en einum reit (umsóknir, skráning)
      const btn = mode === 'admin' ? buttons.find((b) => saveRe.test(btnText(b))) : (fields.length > 1 ? buttons[0] : null);
      if (!btn) return;
      const st = { dirty: false, saving: false, btn, idx, status: null };
      tracked.set(form, st);
      const actions = btn.closest('.form-actions');
      if (mode === 'admin' && actions) {
        st.status = document.createElement('span');
        st.status.className = 'save-status';
        st.status.setAttribute('role', 'status');
        st.status.setAttribute('aria-live', 'polite');
        actions.append(st.status);
        if (longForm(form, fields.length)) {
          actions.classList.add('save-bar');
          const mark = document.createElement('div');
          actions.after(mark);
          new IntersectionObserver(([e]) => actions.classList.toggle('stuck', !e.isIntersecting)).observe(mark);
        }
      }
      const markDirty = (e) => {
        if (st.saving || e?.target?.closest?.('[data-autosubmit], [data-no-dirty], .hp')) return;
        st.dirty = true;
        btn.classList.add('is-dirty');
        status(st.status, 'dirty');
      };
      form.addEventListener('input', markDirty);
      form.addEventListener('change', markDirty);
      // Ritlar (TinyMCE) skrifa ekki í formið fyrr en við vistun
      const watch = (ed) => { if (form.contains(ed.getElement?.())) ed.on('input change', () => markDirty()); };
      window.tinymce?.get?.()?.forEach?.(watch);
      window.tinymce?.on?.('AddEditor', ({ editor }) => watch(editor));
    });

    // Sending: merkt þegar formið fer í raun (ekki forskoðun í nýjum flipa, ekki ef staðfesting var afþökkuð)
    window.addEventListener('submit', (e) => {
      const f = e.target;
      const st = tracked.get(f);
      if (e.submitter?.hasAttribute('data-preview') || e.submitter?.formTarget === '_blank' || f.target === '_blank') return;
      if (st?.saving) { e.preventDefault(); return; } // ekki sent tvisvar
      setTimeout(() => {
        if (e.defaultPrevented) return;
        leaving = true;
        if (!st) { if (isPost(f)) store.set(KEY, JSON.stringify({ path: location.pathname, idx: -1 })); return; }
        st.saving = true;
        status(st.status, 'saving');
        const b = e.submitter && (mode === 'public' || saveRe.test(btnText(e.submitter))) ? e.submitter : null;
        if (b) { b.dataset.label = btnText(b); setBtn(b, mode === 'admin' ? text(T.saving) : text(T.sending)); b.setAttribute('aria-busy', 'true'); }
        store.set(KEY, JSON.stringify({ path: location.pathname, idx: st.idx }));
      });
    }, true);
    window.addEventListener('beforeunload', (e) => {
      if (leaving) return;
      if ([...tracked.values()].some((st) => st.dirty && !st.saving)) { e.preventDefault(); e.returnValue = ''; }
    });
    window.addEventListener('pageshow', () => {
      leaving = false;
      tracked.forEach((st) => {
        st.saving = false;
        if (st.btn.dataset.label) { setBtn(st.btn, st.btn.dataset.label); st.btn.removeAttribute('aria-busy'); delete st.btn.dataset.label; }
      });
    });

    // Eftir vistun eða sendingu
    let saved = null;
    try { saved = JSON.parse(store.get(KEY) || 'null'); } catch {}
    const ok = document.querySelector(flashOk);
    const err = document.querySelector(flashErr);
    const list = [...tracked.values()];
    const st = saved && (saved.path === location.pathname ? list.find((x) => x.idx === saved.idx) : list[0]);
    if (saved && err) status(st?.status, 'error', text(T.errorTop));
    else if (saved && ok) {
      status(st?.status, 'saved');
      if (/^(Vistað|Saved)\.?$/.test(ok.textContent.trim())) {
        const tn = [...ok.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
        if (tn) tn.textContent = text(T.savedFlash); else ok.textContent = text(T.savedFlash);
      }
    }
    const note = store.get(NOTE);
    let shown = ok;
    if (note && !ok) {
      shown = document.createElement('div');
      shown.className = 'flash ok';
      shown.setAttribute('role', 'status');
      shown.innerHTML = CHECK;
      shown.append(note);
      const parent = document.querySelector(flashParent);
      parent?.insertBefore(shown, parent && (flashBefore(parent) ?? null));
    }
    if (shown && (saved || note || mode === 'public')) shown.classList.add('pop');
    // Á vef getur niðurstaðan verið neðarlega á síðunni: færð í sjónlínu og fær fókus (skjálesarar)
    const target = mode === 'public' ? (err || shown) : null;
    if (target) { target.setAttribute('tabindex', '-1'); target.scrollIntoView({ block: 'center' }); target.focus({ preventScroll: true }); }
  }

  window.Vistun = { init, status, noteAfterReload, hhmm };
  const mode = me?.dataset.vistun;
  if (mode) {
    const go = () => init({ mode });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
  }
})();
