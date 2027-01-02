/**
 * Myndagluggi (lightbox). Engin ytri söfn. Hlaðið á undan site.js, sem kallar á initLightbox.
 *
 *   initLightbox({
 *     gallery: '[data-gallery]',            // albúm: <a href="stór mynd" data-caption="…"><img …></a>
 *     images: '.prose img, .lead-img img',  // stakar myndir í texta sem opnast líka í glugganum
 *     bigUrl: (u) => u,                     // breytir slóð í stóra útgáfu, t.d. (u) => u + '?w=1920'
 *     labels: { dialog: 'Myndaskoðari', close: 'Loka', prev: 'Fyrri mynd', next: 'Næsta mynd', zoom: 'Stækka mynd' },
 *   });
 *
 * Snerting: stroka til hliðar flettir, tveir fingur stækka (0,8–5×), einn fingur færir stækkaða mynd,
 * tvísmellur stækkar í 2,5× eða til baka. Lyklar: Esc, ← og →. Síðan fyrir aftan skrunar ekki (líka í Safari á iPhone).
 * Mynd í tengli á aðra síðu eða skjal heldur tenglinum.
 */
function initLightbox(opts = {}) {
  const L = { dialog: 'Myndaskoðari', close: 'Loka', prev: 'Fyrri mynd', next: 'Næsta mynd', zoom: 'Stækka mynd', ...(opts.labels || {}) };
  const big = opts.bigUrl || ((u) => u);
  // Aðeins slóðin (pathname) ræður, ekki fyrirspurnin (t.d. ?key=mynd.jpg)
  const isImg = (u) => { try { return /\.(jpe?g|png|gif|webp|avif)$/i.test(new URL(u || '', location.href).pathname); } catch { return false; } };
  const items = [];
  const gallerySel = opts.gallery ?? '[data-gallery]';
  document.querySelectorAll(gallerySel).forEach((gal) => gal.querySelectorAll('a').forEach((a) => items.push({ el: a, src: big(a.getAttribute('href') || a.href), caption: a.dataset.caption || a.querySelector('img')?.alt || '' })));
  if (opts.images !== null) document.querySelectorAll(opts.images ?? '.prose img').forEach((img) => {
    if (img.closest(gallerySel) || (img.naturalWidth && img.naturalWidth < 80)) return;
    const link = img.closest('a');
    if (link && !isImg(link.getAttribute('href'))) return;
    const target = link || img;
    target.classList.add('zoomable');
    if (!link) { img.tabIndex = 0; img.setAttribute('role', 'button'); img.setAttribute('aria-label', L.zoom + (img.alt ? ': ' + img.alt : '')); }
    // Myndatexti undir myndinni (.img-cap-text) gengur fyrir alt-lýsingu
    const cap = img.closest('.img-cap')?.querySelector('.img-cap-text')?.textContent;
    items.push({ el: target, src: link ? link.href : big(img.getAttribute('src') || img.src), caption: cap || img.alt || img.title || '' });
  });
  if (!items.length) return;
  let idx = 0;
  let box = null;
  const show = (i) => {
    idx = (i + items.length) % items.length;
    box.querySelector('img').src = items[idx].src;
    box.querySelector('img').alt = items[idx].caption;
    box.querySelector('p').textContent = items[idx].caption;
    box.querySelector('.lb-count').textContent = items.length > 1 ? `${idx + 1} / ${items.length}` : '';
    box.lbReset?.();
    // Næsta og fyrri mynd sóttar fyrirfram svo flett sé án biðar
    if (items.length > 1) [1, -1].forEach((d) => { new Image().src = items[(idx + d + items.length) % items.length].src; });
  };
  // Skrunlás: overflow:hidden dugar ekki í Safari á iPhone, svo síðan er fest á sínum stað á meðan glugginn er opinn
  let scrollY = 0;
  const lock = () => { scrollY = window.scrollY; document.body.style.setProperty('--lb-top', `-${scrollY}px`); document.documentElement.classList.add('lb-open'); document.body.classList.add('lb-open'); };
  const unlock = () => { document.documentElement.classList.remove('lb-open'); document.body.classList.remove('lb-open'); document.body.style.removeProperty('--lb-top'); window.scrollTo(0, scrollY); };
  const close = () => { box?.remove(); box = null; unlock(); items[idx]?.el.focus({ preventScroll: true }); };
  const open = (i) => {
    box = document.createElement('div');
    box.className = 'lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', L.dialog);
    const svg = (d) => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
    box.innerHTML = `<img alt=""><p></p><span class="lb-count"></span><button class="lb-close" aria-label="${L.close}">${svg('M6 6l12 12M18 6L6 18')}</button>` +
      (items.length > 1 ? `<button class="lb-prev" aria-label="${L.prev}">${svg('M15 6l-6 6 6 6')}</button><button class="lb-next" aria-label="${L.next}">${svg('M9 6l6 6-6 6')}</button>` : '');
    box.querySelector('.lb-close').onclick = close;
    box.querySelector('.lb-prev')?.addEventListener('click', () => show(idx - 1));
    box.querySelector('.lb-next')?.addEventListener('click', () => show(idx + 1));
    box.addEventListener('click', (ev) => { if (ev.target === box) close(); });
    box.lbReset = lbSwipe(box, (d) => show(idx + d));
    document.body.appendChild(box);
    lock();
    show(i);
    box.querySelector('.lb-close').focus();
  };
  items.forEach((it, i) => {
    it.el.addEventListener('click', (e) => { e.preventDefault(); open(i); });
    if (it.el.tagName === 'IMG') it.el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(i); } });
  });
  document.addEventListener('keydown', (e) => {
    if (!box) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') show(idx - 1);
    if (e.key === 'ArrowRight') show(idx + 1);
  });
}

// Snertistjórnun: tveir fingur eða tvísmellur stækka, einn fingur færir stækkaða mynd til, og stroka til hliðar
// flettir (aðeins þegar myndin er ekki stækkuð). Vafrinn sjálfur stækkar ekki síðuna (touch-action: none).
// Fingur sem lyftast hvor á eftir öðrum skilja myndina aldrei eftir litla eða skakka (settle).
function lbSwipe(box, go) {
  const img = () => box.querySelector('img');
  let s = 1, tx = 0, ty = 0;
  let g = null; // virk hreyfing
  let lastTap = 0;
  const apply = (anim) => {
    const el = img(); if (!el) return;
    el.classList.toggle('lb-anim', !!anim);
    el.style.setProperty('--lb-t', `translate(${tx}px, ${ty}px) scale(${s})`);
  };
  const clamp = () => {
    const el = img(); if (!el) return;
    const w = el.offsetWidth * s, h = el.offsetHeight * s;
    const mx = Math.max(0, (w - box.clientWidth) / 2), my = Math.max(0, (h - box.clientHeight) / 2);
    tx = Math.min(mx, Math.max(-mx, tx)); ty = Math.min(my, Math.max(-my, ty));
  };
  const reset = () => { s = 1; tx = 0; ty = 0; g = null; apply(false); };
  // Í lok hreyfingar: minnkuð mynd smellur aftur í upphaflega stærð og stöðu, stækkuð helst innan ramma
  const settle = () => { if (s <= 1.05) { s = 1; tx = 0; ty = 0; } else clamp(); apply(true); };
  const center = () => { const r = img().getBoundingClientRect(); return { x: r.left + r.width / 2 - tx, y: r.top + r.height / 2 - ty }; };
  const zoomAt = (ns, px, py, anim) => {
    const c = center();
    const ux = (px - c.x - tx) / s, uy = (py - c.y - ty) / s;
    s = ns; tx = px - c.x - ux * s; ty = py - c.y - uy * s;
    if (s <= 1.01) { s = 1; tx = 0; ty = 0; } else clamp();
    apply(anim);
  };
  const slide = (dir) => {
    const el = img(); if (!el) return;
    const w = box.clientWidth;
    tx = -dir * w; apply(true);
    setTimeout(() => {
      go(dir);
      tx = dir * w; apply(false);
      void el.offsetWidth;
      tx = 0; apply(true);
    }, 160);
  };
  const pts = (ev) => [...ev.touches].map((t) => ({ x: t.clientX, y: t.clientY }));
  box.addEventListener('touchstart', (ev) => {
    if (!img() || ev.target.closest('button')) return;
    const p = pts(ev);
    if (p.length >= 2) {
      const [a, b] = p;
      g = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, s0: s, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, tx0: tx, ty0: ty };
      return;
    }
    g = { kind: s > 1 ? 'pan' : 'swipe', x0: p[0].x, y0: p[0].y, tx0: tx, ty0: ty, t0: Date.now(), h: null, moved: false };
  }, { passive: true });
  box.addEventListener('touchmove', (ev) => {
    if (!g) return;
    ev.preventDefault();
    const p = pts(ev);
    if (g.kind === 'pinch' && p.length >= 2) {
      const [a, b] = p;
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const ns = Math.min(5, Math.max(0.8, g.s0 * Math.hypot(a.x - b.x, a.y - b.y) / g.d0));
      // Punkturinn milli fingranna helst undir fingrunum
      const c = center();
      const ux = (g.m0.x - c.x - g.tx0) / g.s0, uy = (g.m0.y - c.y - g.ty0) / g.s0;
      s = ns; tx = m.x - c.x - ux * s; ty = m.y - c.y - uy * s;
      apply(false);
      return;
    }
    if (p.length !== 1 || g.kind === 'pinch') return;
    const dx = p[0].x - g.x0, dy = p[0].y - g.y0;
    if (Math.abs(dx) + Math.abs(dy) > 8) g.moved = true;
    if (g.kind === 'pan') { tx = g.tx0 + dx; ty = g.ty0 + dy; clamp(); apply(false); return; }
    if (g.h === null && g.moved) g.h = Math.abs(dx) > Math.abs(dy);
    if (g.h) { tx = dx; apply(false); }
  }, { passive: false });
  box.addEventListener('touchend', (ev) => {
    if (!g) return;
    if (g.kind === 'pinch') {
      if (ev.touches.length === 1) { // annar fingur eftir: halda áfram að færa myndina
        const t = ev.touches[0]; g = { kind: 'pan', x0: t.clientX, y0: t.clientY, tx0: tx, ty0: ty, t0: Date.now(), h: null, moved: true, fromPinch: true };
        return;
      }
      settle(); g = null; return;
    }
    if (ev.touches.length) return;
    const t = ev.changedTouches[0], dx = t.clientX - g.x0, dt = Math.max(1, Date.now() - g.t0);
    const cur = g; g = null;
    if (cur.fromPinch && !cur.moved) { settle(); return; }
    if (!cur.moved) { // smellur: tvísmellur stækkar eða minnkar
      const now = Date.now();
      if (now - lastTap < 300 && ev.target === img()) { zoomAt(s > 1 ? 1 : 2.5, t.clientX, t.clientY, true); lastTap = 0; ev.preventDefault(); }
      else lastTap = now;
      return;
    }
    if (cur.kind === 'swipe' && cur.h && (Math.abs(dx) > box.clientWidth * 0.2 || (Math.abs(dx) > 30 && Math.abs(dx) / dt > 0.4))) { slide(dx < 0 ? 1 : -1); return; }
    settle();
  });
  box.addEventListener('touchcancel', () => { g = null; settle(); });
  return reset;
}
window.initLightbox = initLightbox;
