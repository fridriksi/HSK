// Tölfræði Verkefnasjóðs: síun, lykiltölur, gröf og tafla, allt reiknað í vafranum úr #tf-data.
// Hvert graf hunsar eigin síu (t.d. ársgrafið sýnir öll ár) og merkir það sem valið er, svo samhengið sjáist.
(function () {
  const root = document.getElementById('tf');
  const dataEl = document.getElementById('tf-data');
  if (!root || !dataEl) return;
  const { rows } = JSON.parse(dataEl.textContent || '{}');
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const fold = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/þ/g, 'th').replace(/ð/g, 'd').replace(/æ/g, 'ae').replace(/ö/g, 'o');
  const num = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const kr = (n) => num(n) + ' kr.';
  const short = (n) => n >= 1e6 ? (Math.round(n / 1e5) / 10).toString().replace('.', ',') + ' m.kr.' : n >= 1e3 ? Math.round(n / 1e3) + ' þ.kr.' : num(n) + ' kr.';
  const pct = (a, b) => b ? Math.round((a / b) * 100) + '%' : '—';
  const plural = (n, one, many) => (n % 10 === 1 && n % 100 !== 11 ? one : many);
  const ROUND = { fyrri: 'Fyrri', seinni: 'Seinni', arleg: 'Árleg', serstok: 'Sérstök', '': '—' };
  const DEC = { samthykkt: ['published', 'Samþykkt'], hafnad: ['rejected', 'Hafnað'], '': ['pending', 'Óafgreidd'] };
  const chev = $('tf-chev')?.innerHTML ?? '';

  const years = [...new Set(rows.map((r) => r.y).filter(Boolean))].sort((a, b) => a - b);
  const minY = years[0], maxY = years[years.length - 1];
  const state = { fra: minY, til: maxY, uthlutun: '', grein: '', felag: '', leit: '', metric: 'a', group: 'g', sort: 'a', dir: -1, open: new Set() };

  // Síur í slóðinni svo hægt sé að deila eða fara til baka
  const q = new URLSearchParams(location.search);
  for (const k of ['uthlutun', 'grein', 'felag', 'leit', 'metric', 'group', 'sort']) if (q.get(k)) state[k] = q.get(k);
  if (Number(q.get('fra'))) state.fra = Number(q.get('fra'));
  if (Number(q.get('til'))) state.til = Number(q.get('til'));
  if (q.get('dir') === '1') state.dir = 1;

  // Valkostir í síum
  const fill = (sel, values, all) => {
    const counts = new Map();
    for (const r of rows) counts.set(r[values], (counts.get(r[values]) || 0) + 1);
    const keys = [...counts.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b, 'is'));
    sel.innerHTML = `<option value="">${all}</option>` + keys.map((k) => `<option value="${esc(k)}">${esc(k)} (${counts.get(k)})</option>`).join('');
  };
  fill($('tf-grein'), 's', 'Allar');
  fill($('tf-felag'), 'g', 'Öll');

  const syncForm = () => {
    $('tf-fra').value = String(state.fra); $('tf-til').value = String(state.til);
    $('tf-uthlutun').value = state.uthlutun; $('tf-grein').value = state.grein; $('tf-felag').value = state.felag;
    if (document.activeElement !== $('tf-leit')) $('tf-leit').value = state.leit;
    for (const b of root.querySelectorAll('[data-metric]')) { const on = b.dataset.metric === state.metric; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    for (const b of root.querySelectorAll('[data-group]')) { const on = b.dataset.group === state.group; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  };
  const syncUrl = () => {
    const p = new URLSearchParams();
    if (state.fra !== minY) p.set('fra', state.fra);
    if (state.til !== maxY) p.set('til', state.til);
    for (const k of ['uthlutun', 'grein', 'felag', 'leit']) if (state[k]) p.set(k, state[k]);
    if (state.metric !== 'a') p.set('metric', state.metric);
    if (state.group !== 'g') p.set('group', state.group);
    if (state.sort !== 'a') p.set('sort', state.sort);
    if (state.dir === 1) p.set('dir', '1');
    history.replaceState(null, '', location.pathname + (p.toString() ? '?' + p : ''));
  };

  const match = (r, skip) => (skip === 'y' || (r.y >= state.fra && r.y <= state.til))
    && (!state.uthlutun || r.r === state.uthlutun)
    && (skip === 's' || !state.grein || r.s === state.grein)
    && (skip === 'g' || !state.felag || r.g === state.felag)
    && (!state.leit || fold(r.g + ' ' + r.n + ' ' + r.p).includes(fold(state.leit)));
  const sum = (list, f) => list.reduce((t, r) => t + (f(r) || 0), 0);
  const asked = (r) => (r.q > 0 ? r.q : 0);
  const ok = (r) => r.d === 'samthykkt';

  // ---------- Tooltip ----------
  const tip = $('tf-tip');
  const showTip = (el, html, ev) => {
    tip.innerHTML = html; tip.hidden = false;
    const box = root.getBoundingClientRect();
    let x, y;
    if (ev && ev.clientX) { x = ev.clientX - box.left + 12; y = ev.clientY - box.top + 12; }
    else { const b = el.getBoundingClientRect(); x = b.left - box.left + b.width / 2; y = b.top - box.top - 8; }
    const w = tip.offsetWidth;
    if (x + w > box.width - 8) x = Math.max(8, x - w - 24);
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  };
  const hideTip = () => { tip.hidden = true; };
  root.addEventListener('mousemove', (e) => {
    const el = e.target.closest('[data-tip]');
    if (el) showTip(el, el.dataset.tip, e); else hideTip();
  });
  root.addEventListener('mouseleave', hideTip);
  root.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el) showTip(el, el.dataset.tip); });
  root.addEventListener('focusout', hideTip);
  const tipHtml = (title, lines) => `<strong>${esc(title)}</strong>` + lines.map((l) => `<span>${l}</span>`).join('');

  // ---------- Hjálparföll fyrir gröf ----------
  const niceStep = (max, ticks) => {
    const raw = max / ticks, mag = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    const m = raw / mag;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * mag;
  };
  const dataTable = (head, body) => `<details class="tf-data"><summary>Sýna tölur</summary><div class="tbl-scroll"><table class="tbl" data-no-sort data-no-cards><thead><tr>${head.map((h, i) => `<th${i ? ' class="num"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${body.map((row) => `<tr>${row.map((v, i) => `<td${i ? ' class="num"' : ''}>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;

  /** Lóðrétt súlurit; series = [{key, cls, label}], items = [{key, label, values:{}, tip, on}] */
  const vbars = (items, series, fmtAxis, opts = {}) => {
    // Breidd eftir plássinu svo letrið haldist 12 px í síma og á skjá
    const W = Math.round(Math.max(320, Math.min(1100, (opts.width || 760) - 2))), H = W < 520 ? 220 : 260, L = 64, R = 8, T = 12, B = 28;
    const totals = items.map((it) => series.reduce((t, s) => t + (it.values[s.key] || 0), 0));
    const max = Math.max(1, ...totals);
    const step = niceStep(max, 4), top = Math.ceil(max / step) * step;
    const y = (v) => T + (H - T - B) * (1 - v / top);
    const slot = (W - L - R) / Math.max(1, items.length), bw = Math.max(6, Math.min(40, slot * 0.62));
    let g = '';
    for (let v = 0; v <= top + 1e-9; v += step) g += `<line class="tf-grid-l" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tf-ax" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${esc(fmtAxis(v))}</text>`;
    const every = Math.ceil(items.length / Math.max(4, Math.floor((W - L) / (opts.labelW || 44))));
    items.forEach((it, i) => {
      const cx = L + slot * i + slot / 2;
      let acc = 0;
      const segs = series.map((s) => {
        const v = it.values[s.key] || 0;
        if (!v) return '';
        const y0 = y(acc), y1 = y(acc + v); acc += v;
        const h = y0 - y1;
        return `<rect class="tf-bar ${s.cls}" x="${cx - bw / 2}" y="${y1}" width="${bw}" height="${Math.max(h - (series.length > 1 ? 2 : 0), 1)}" rx="${series.length > 1 ? 1 : 3}"/>`;
      }).join('');
      const cls = `tf-col${it.on ? ' on' : ''}${opts.dim && !it.on ? ' dim' : ''}`;
      g += `<g class="${cls}" ${opts.click ? `role="button" tabindex="0" data-pick="${esc(it.key)}"` : 'tabindex="0"'} data-tip="${esc(it.tip)}" aria-label="${esc(it.aria || it.label)}">`
        + `<rect class="tf-hit" x="${L + slot * i}" y="${T}" width="${slot}" height="${H - T - B}"/>${segs}</g>`;
      if (i % every === 0) g += `<text class="tf-ax${it.on ? ' on' : ''}" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(it.label)}</text>`;
    });
    g += `<line class="tf-base" x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}"/>`;
    return `<div class="tf-vscroll"><svg class="tf-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.label || '')}">${g}</svg></div>`;
  };
  const legend = (series) => `<ul class="tf-legend">${series.map((s) => `<li><span class="tf-key ${s.cls}" aria-hidden="true"></span>${esc(s.label)}</li>`).join('')}</ul>`;

  /** Lárétt súlurit í HTML (læsilegt í síma) */
  const hbars = (items, pickAttr, selected) => {
    const max = Math.max(1, ...items.map((i) => i.v));
    return `<ol class="tf-hbars">${items.map((it) => `<li><button type="button" class="tf-hrow${selected === it.key ? ' on' : ''}${selected && selected !== it.key ? ' dim' : ''}" data-${pickAttr}="${esc(it.key)}" data-tip="${esc(it.tip)}" aria-pressed="${selected === it.key}">`
      + `<span class="tf-hl">${esc(it.label)}</span><span class="tf-track"><span class="tf-fill" style="--w:${Math.max(0.5, (it.v / max) * 100).toFixed(1)}%"></span></span><span class="tf-hv">${esc(it.vl)}</span></button></li>`).join('')}</ol>`;
  };

  // ---------- Teikning ----------
  const render = () => {
    syncForm(); syncUrl();
    const F = rows.filter((r) => match(r));
    const approved = F.filter(ok), rejected = F.filter((r) => r.d === 'hafnad'), open = F.filter((r) => !r.d);
    const totalA = sum(approved, (r) => r.a);
    const askedRows = F.filter((r) => r.q > 0);
    const totalQ = sum(askedRows, asked);
    const appAsked = approved.filter((r) => r.q > 0);
    const amounts = approved.map((r) => r.a).filter((a) => a > 0).sort((a, b) => a - b);
    const median = amounts.length ? amounts[Math.floor((amounts.length - 1) / 2)] : 0;
    const recipients = new Set(approved.map((r) => r.g)).size, applicants = new Set(F.map((r) => r.g)).size;

    const range = state.fra === state.til ? String(state.fra) : `${state.fra}–${state.til}`;
    const bits = [range, state.uthlutun && ({ fyrri: 'fyrri úthlutun', seinni: 'seinni úthlutun', arleg: 'árleg úthlutun', serstok: 'sérstakar úthlutanir' })[state.uthlutun], state.grein, state.felag, state.leit && `„${state.leit}“`].filter(Boolean);
    $('tf-summary').textContent = `Sýnir ${num(F.length)} ${plural(F.length, 'umsókn', 'umsóknir')}: ${bits.join(' · ')}`;

    const bad = F.filter((r) => r.q === -1).length;
    $('tf-kpi').innerHTML = [
      ['Umsóknir', num(F.length), open.length ? `þar af ${num(open.length)} óafgreidd${open.length % 10 === 1 && open.length % 100 !== 11 ? '' : 'ar'}` : `${num(applicants)} ${plural(applicants, 'umsækjandi', 'umsækjendur')}`],
      ['Samþykktar', num(approved.length), `${pct(approved.length, approved.length + rejected.length)} afgreiddra umsókna`],
      ['Sótt um samtals', short(totalQ), bad ? `${bad} ${plural(bad, 'upphæð', 'upphæðir')} sleppt (virðast rangar)` : `í ${num(askedRows.length)} ${plural(askedRows.length, 'umsókn', 'umsóknum')}`],
      ['Úthlutað samtals', short(totalA), appAsked.length ? `${pct(sum(appAsked, (r) => r.a), sum(appAsked, asked))} af umbeðinni upphæð samþykktra` : ''],
      ['Meðalstyrkur', amounts.length ? short(sum(approved, (r) => r.a) / amounts.length) : '—', amounts.length ? `miðgildi ${short(median)}` : ''],
      ['Styrkþegar', num(recipients), `af ${num(applicants)} ${plural(applicants, 'umsækjanda', 'umsækjendum')}`],
    ].map(([l, v, n]) => `<div class="kpi"><span>${l}</span><strong>${v}</strong>${n ? `<small>${n}</small>` : ''}</div>`).join('');

    // Ár: hunsar ársíu, merkir valið bil
    const Y = rows.filter((r) => match(r, 'y'));
    const allYears = [];
    for (let yr = minY; yr <= maxY; yr++) allYears.push(yr);
    const byYear = new Map(allYears.map((yr) => [yr, []]));
    for (const r of Y) byYear.get(r.y)?.push(r);
    const yearInfo = allYears.map((yr) => {
      const list = byYear.get(yr) || [];
      const a = list.filter(ok);
      return { yr, n: list.length, ok: a.length, no: list.filter((r) => r.d === 'hafnad').length, open: list.filter((r) => !r.d).length, a: sum(a, (r) => r.a), q: sum(list, asked) };
    });
    const inRange = (yr) => yr >= state.fra && yr <= state.til;
    const narrowed = state.fra !== minY || state.til !== maxY;
    const metricLabel = { a: 'Úthlutað', q: 'Sótt um', n: 'Fjöldi umsókna' }[state.metric];
    const yTip = (d) => tipHtml(String(d.yr), [`Úthlutað: ${kr(d.a)}`, `Sótt um: ${kr(d.q)}`, `${num(d.n)} ${plural(d.n, 'umsókn', 'umsóknir')}, ${num(d.ok)} ${plural(d.ok, 'samþykkt', 'samþykktar')}`, `<em>Smelltu til að sía eftir árinu</em>`]);
    $('tf-years').innerHTML = vbars(
      yearInfo.map((d) => ({ key: String(d.yr), label: String(d.yr), values: { v: state.metric === 'n' ? d.n : d[state.metric] }, tip: yTip(d), on: narrowed && inRange(d.yr), aria: `${d.yr}: ${state.metric === 'n' ? num(d.n) + ' umsóknir' : kr(d[state.metric])}` })),
      [{ key: 'v', cls: 'tf-c1', label: metricLabel }], state.metric === 'n' ? (v) => num(v) : short, { click: true, dim: narrowed, label: `${metricLabel} eftir árum`, width: $('tf-years').clientWidth },
    ) + dataTable(['Ár', 'Umsóknir', 'Samþykktar', 'Sótt um', 'Úthlutað'], yearInfo.filter((d) => d.n).map((d) => [d.yr, num(d.n), num(d.ok), kr(d.q), kr(d.a)]));

    const S = [{ key: 'ok', cls: 'tf-c1', label: 'Samþykktar' }, { key: 'no', cls: 'tf-c2', label: 'Hafnað' }, { key: 'open', cls: 'tf-c3', label: 'Óafgreiddar' }];
    $('tf-status').innerHTML = legend(S) + vbars(
      yearInfo.map((d) => ({ key: String(d.yr), label: String(d.yr), values: d, on: narrowed && inRange(d.yr),
        tip: tipHtml(String(d.yr), [`Samþykktar: ${num(d.ok)}`, `Hafnað: ${num(d.no)}`, d.open ? `Óafgreiddar: ${num(d.open)}` : '', `Samþykkt hlutfall: ${pct(d.ok, d.ok + d.no)}`].filter(Boolean)),
        aria: `${d.yr}: ${d.ok} samþykktar, ${d.no} hafnað, ${d.open} óafgreiddar` })),
      S, (v) => num(v), { click: true, dim: narrowed, label: 'Afgreiðsla umsókna eftir árum', width: $('tf-status').clientWidth },
    ) + dataTable(['Ár', 'Samþykktar', 'Hafnað', 'Óafgreiddar', 'Hlutfall samþykkt'], yearInfo.filter((d) => d.n).map((d) => [d.yr, num(d.ok), num(d.no), num(d.open), pct(d.ok, d.ok + d.no)]));

    // Íþróttagreinar: hunsar greinarsíu
    const grp = (list, key) => {
      const m = new Map();
      for (const r of list) {
        const k = r[key];
        const e = m.get(k) || { key: k, n: 0, ok: 0, no: 0, a: 0, q: 0, first: r.y, last: r.y, rows: [] };
        e.n++; if (ok(r)) { e.ok++; e.a += r.a; } if (r.d === 'hafnad') e.no++; e.q += asked(r);
        if (r.y < e.first) e.first = r.y; if (r.y > e.last) e.last = r.y;
        e.rows.push(r); m.set(k, e);
      }
      return [...m.values()];
    };
    const sports = grp(rows.filter((r) => match(r, 's')), 's').filter((e) => e.a > 0).sort((a, b) => b.a - a.a);
    const sportTotal = sum(sports, (e) => e.a);
    $('tf-sports').innerHTML = sports.length ? hbars(sports.map((e) => ({ key: e.key, label: e.key, v: e.a, vl: short(e.a),
      tip: tipHtml(e.key, [`Úthlutað: ${kr(e.a)} (${pct(e.a, sportTotal)})`, `${num(e.ok)} ${plural(e.ok, 'styrkur', 'styrkir')} af ${num(e.n)} ${plural(e.n, 'umsókn', 'umsóknum')}`, `<em>Smelltu til að sía</em>`]) })), 'grein', state.grein)
      : '<p class="muted">Engir styrkir með þessum síum.</p>';

    const tops = grp(rows.filter((r) => match(r, 'g')), 'g').filter((e) => e.a > 0).sort((a, b) => b.a - a.a);
    const topTotal = sum(tops, (e) => e.a);
    const shown = tops.slice(0, 15);
    if (state.felag && !shown.some((e) => e.key === state.felag)) { const sel = tops.find((e) => e.key === state.felag); if (sel) shown.push(sel); }
    $('tf-top').innerHTML = shown.length ? hbars(shown.map((e) => ({ key: e.key, label: e.key, v: e.a, vl: short(e.a),
      tip: tipHtml(e.key, [`Úthlutað: ${kr(e.a)} (${pct(e.a, topTotal)})`, `${num(e.ok)} ${plural(e.ok, 'styrkur', 'styrkir')} af ${num(e.n)} ${plural(e.n, 'umsókn', 'umsóknum')}`, `<em>Smelltu til að sía</em>`]) })), 'felag', state.felag)
      + (tops.length > 15 ? `<p class="muted small">${tops.length - 15} ${plural(tops.length - 15, 'styrkþegi', 'styrkþegar')} til viðbótar eru í töflunni hér fyrir neðan.</p>` : '')
      : '<p class="muted">Engir styrkir með þessum síum.</p>';

    // Stærð styrkja
    const BINS = [[0, 50e3, 'Undir 50 þ.'], [50e3, 100e3, '50–100 þ.'], [100e3, 200e3, '100–200 þ.'], [200e3, 300e3, '200–300 þ.'], [300e3, 500e3, '300–500 þ.'], [500e3, 1e6, '0,5–1 m.'], [1e6, Infinity, 'Yfir 1 m.']];
    const bins = BINS.map(([lo, hi, label]) => { const l = approved.filter((r) => r.a >= lo && r.a < hi && r.a > 0); return { label, n: l.length, a: sum(l, (r) => r.a) }; });
    $('tf-sizes').innerHTML = vbars(bins.map((b) => ({ key: b.label, label: b.label, values: { v: b.n },
      tip: tipHtml(b.label + ' kr.', [`${num(b.n)} ${plural(b.n, 'styrkur', 'styrkir')} (${pct(b.n, amounts.length)})`, `Samtals ${kr(b.a)}`]), aria: `${b.label}: ${b.n} styrkir` })),
      [{ key: 'v', cls: 'tf-c1', label: 'Fjöldi styrkja' }], (v) => num(v), { label: 'Fjöldi styrkja eftir stærð', width: $('tf-sizes').clientWidth, labelW: 84 })
      + dataTable(['Stærð styrks', 'Fjöldi', 'Samtals'], bins.map((b) => [b.label + ' kr.', num(b.n), kr(b.a)]));

    renderTable(F);
  };

  // ---------- Tafla ----------
  const COLS = [
    ['k', 'Heiti', ''], ['n', 'Umsóknir', 'num'], ['ok', 'Samþykktar', 'num'], ['rate', 'Hlutfall', 'num tf-opt'],
    ['q', 'Sótt um', 'num tf-opt'], ['a', 'Úthlutað', 'num'], ['share', 'Hlutdeild', 'num tf-opt'], ['last', 'Ár', 'tf-opt'],
  ];
  let tableRows = [];
  const renderTable = (F) => {
    const key = state.group;
    $('tf-table-h').textContent = { g: 'Aðildarfélög', n: 'Umsækjendur', s: 'Íþróttagreinar' }[key];
    const m = new Map();
    for (const r of F) {
      const k = r[key] || '—';
      const e = m.get(k) || { k, n: 0, ok: 0, no: 0, a: 0, q: 0, first: r.y, last: r.y, rows: [], club: r.c };
      e.n++; if (ok(r)) { e.ok++; e.a += r.a; } if (r.d === 'hafnad') e.no++; e.q += asked(r);
      if (r.y < e.first) e.first = r.y; if (r.y > e.last) e.last = r.y;
      e.rows.push(r); m.set(k, e);
    }
    const total = sum(F.filter(ok), (r) => r.a);
    tableRows = [...m.values()].map((e) => ({ ...e, rate: e.ok + e.no ? e.ok / (e.ok + e.no) : -1, share: total ? e.a / total : 0 }));
    const dir = state.dir;
    tableRows.sort((x, y) => {
      const a = x[state.sort], b = y[state.sort];
      const c = typeof a === 'string' ? a.localeCompare(b, 'is') : a - b;
      return c * dir || x.k.localeCompare(y.k, 'is');
    });
    if (!tableRows.length) { $('tf-table').innerHTML = '<p class="muted">Engar umsóknir með þessum síum.</p>'; return; }
    const head = COLS.map(([k, l, cls]) => `<th class="${cls}"${state.sort === k ? ` aria-sort="${dir === 1 ? 'ascending' : 'descending'}"` : ''}><button type="button" class="t-sort" data-sort="${k}">${l}</button></th>`).join('');
    const body = tableRows.map((e, i) => {
      const isOpen = state.open.has(key + ':' + e.k);
      const sub = key === 'g' && !e.club && e.k !== 'HSK (ráð og nefndir)' ? '<div class="muted small">Ekki á lista yfir aðildarfélög</div>' : '';
      const row = `<tr class="tf-row${isOpen ? ' open' : ''}" data-row="${i}">`
        + `<td><button type="button" class="tf-toggle" aria-expanded="${isOpen}" aria-controls="tf-d${i}">${chev}<span>${esc(e.k)}</span></button>${sub}</td>`
        + `<td class="num" data-l="Umsóknir">${num(e.n)}</td><td class="num" data-l="Samþykktar">${num(e.ok)}</td><td class="num tf-opt">${e.rate < 0 ? '—' : Math.round(e.rate * 100) + '%'}</td>`
        + `<td class="num tf-opt">${kr(e.q)}</td><td class="num" data-l="Úthlutað"><strong>${kr(e.a)}</strong></td><td class="num tf-opt">${total ? (Math.round(e.share * 1000) / 10).toString().replace('.', ',') + '%' : '—'}</td>`
        + `<td class="tf-opt">${e.first === e.last ? e.first : e.first + '–' + e.last}</td></tr>`;
      return row + (isOpen ? detail(e, i, key) : '');
    }).join('');
    const foot = `<tr class="tf-total"><td>Samtals (${num(tableRows.length)})</td><td class="num" data-l="Umsóknir">${num(sum(tableRows, (e) => e.n))}</td><td class="num" data-l="Samþykktar">${num(sum(tableRows, (e) => e.ok))}</td><td class="num tf-opt"></td><td class="num tf-opt">${kr(sum(tableRows, (e) => e.q))}</td><td class="num" data-l="Úthlutað"><strong>${kr(total)}</strong></td><td class="num tf-opt">${total ? '100%' : ''}</td><td class="tf-opt"></td></tr>`;
    $('tf-table').innerHTML = `<table class="tbl tf-table" data-no-cards><thead><tr>${head}</tr></thead><tbody>${body}</tbody><tfoot>${foot}</tfoot></table>`;
  };
  const detail = (e, i, key) => {
    const list = [...e.rows].sort((a, b) => b.y - a.y || b.id - a.id);
    return `<tr class="tf-detail" id="tf-d${i}"><td colspan="${COLS.length}"><table class="tbl tf-sub" data-no-sort data-no-cards><thead><tr><th>Ár</th><th>Úthlutun</th>${key !== 'n' ? '<th>Umsækjandi</th>' : ''}<th>Verkefni</th><th class="num">Sótt um</th><th class="num">Veitt</th><th>Staða</th></tr></thead><tbody>`
      + list.map((r) => `<tr><td class="tf-y">${r.y ?? '—'}</td><td class="tf-r">${ROUND[r.r] ?? esc(r.r)}</td>${key !== 'n' ? `<td class="tf-n">${esc(r.n)}</td>` : ''}<td class="tf-p"><a href="/stjorn/umsoknir/${r.id}">${esc(r.p || 'Umsókn ' + r.id)}</a></td>`
        + `<td class="num" data-l="Sótt um">${r.q > 0 ? kr(r.q) : r.q === -1 ? '<span class="muted">Röng upphæð</span>' : '—'}</td><td class="num" data-l="Veitt">${ok(r) ? kr(r.a) : '—'}</td><td class="tf-st"><span class="pill ${DEC[r.d]?.[0] ?? ''}">${DEC[r.d]?.[1] ?? esc(r.d)}</span></td></tr>`).join('')
      + '</tbody></table></td></tr>';
  };

  // ---------- Atburðir ----------
  root.addEventListener('click', (e) => {
    const t = e.target;
    const pick = t.closest('[data-pick]');
    if (pick) {
      const yr = Number(pick.dataset.pick);
      if (state.fra === yr && state.til === yr) { state.fra = minY; state.til = maxY; } else { state.fra = yr; state.til = yr; }
      hideTip(); render(); return;
    }
    const g = t.closest('[data-grein]');
    if (g) { state.grein = state.grein === g.dataset.grein ? '' : g.dataset.grein; hideTip(); render(); return; }
    const f = t.closest('[data-felag]');
    if (f) { state.felag = state.felag === f.dataset.felag ? '' : f.dataset.felag; hideTip(); render(); return; }
    const m = t.closest('[data-metric]');
    if (m) { state.metric = m.dataset.metric; render(); return; }
    const gr = t.closest('[data-group]');
    if (gr) { state.group = gr.dataset.group; state.open.clear(); render(); return; }
    const s = t.closest('[data-sort]');
    if (s) {
      const k = s.dataset.sort;
      if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = k === 'k' || k === 'last' ? 1 : -1; }
      render(); root.querySelector(`[data-sort="${k}"]`)?.focus(); return;
    }
    const tr = t.closest('.tf-row');
    if (tr && !t.closest('a')) {
      const row = tableRows[Number(tr.dataset.row)];
      const id = state.group + ':' + row.k;
      if (state.open.has(id)) state.open.delete(id); else state.open.add(id);
      renderTable(rows.filter((r) => match(r)));
      root.querySelector(`.tf-row[data-row="${tr.dataset.row}"] .tf-toggle`)?.focus();
    }
  });
  root.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-pick]')) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  });
  const onFilter = () => {
    let fra = Number($('tf-fra').value), til = Number($('tf-til').value);
    if (fra > til) [fra, til] = [til, fra];
    Object.assign(state, { fra, til, uthlutun: $('tf-uthlutun').value, grein: $('tf-grein').value, felag: $('tf-felag').value });
    render();
  };
  for (const id of ['tf-fra', 'tf-til', 'tf-uthlutun', 'tf-grein', 'tf-felag']) $(id).addEventListener('change', onFilter);
  let timer;
  $('tf-leit').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { state.leit = $('tf-leit').value.trim(); render(); }, 200); });
  $('tf-hreinsa').addEventListener('click', () => {
    Object.assign(state, { fra: minY, til: maxY, uthlutun: '', grein: '', felag: '', leit: '' });
    $('tf-leit').value = ''; render();
  });
  $('tf-csv').addEventListener('click', () => {
    const cell = (v) => /[";\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
    const lines = [['Heiti', 'Umsóknir', 'Samþykktar', 'Hafnað', 'Sótt um (kr.)', 'Úthlutað (kr.)', 'Fyrsta ár', 'Síðasta ár'].join(';')]
      .concat(tableRows.map((e) => [e.k, e.n, e.ok, e.no, e.q, e.a, e.first, e.last].map(cell).join(';')));
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `verkefnasjodur-${{ g: 'felog', n: 'umsaekjendur', s: 'greinar' }[state.group]}-${state.fra}-${state.til}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  let lastW = innerWidth;
  addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(() => { if (Math.abs(innerWidth - lastW) > 40) { lastW = innerWidth; render(); } }, 200); });
  render();
})();
