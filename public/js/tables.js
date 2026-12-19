// Sameiginleg hegðun allra gagnataflna (.tbl) á aðalvef og í vefumsjón.
// 1. Breið tafla fær .tbl-scroll utan um sig og flettist til hliðar.
// 2. Hver reitur fær data-label úr fyrirsögn dálksins, taflan fær .t-cards og verður að spjöldum í síma.
// 3. Smellt er á fyrirsögn til að raða (sömu örvar og „Raða eftir“-hnappar alls staðar),
//    nema taflan raði sér sjálf (.t-sort fyrir), sé dregin til (data-sortable) eða hafi data-no-sort.
(() => {
  const SCROLLERS = '.tbl-scroll, .table-scroll, .record-table-scroll';
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maí', 'jún', 'júl', 'ágú', 'sep', 'okt', 'nóv', 'des'];
  const collator = new Intl.Collator('is', { numeric: true, sensitivity: 'base' });
  const BLANK = /^[—–-]?$/;

  const headers = (table) => Array.from(table.tHead?.rows[0]?.cells ?? []);
  const label = (th) => (th.textContent || '').replace(/\s+/g, ' ').trim();

  function hasContent(cell) {
    return cell.textContent.trim() !== '' || cell.querySelector('input, select, textarea, button, img, svg, a, form');
  }

  function prepareRow(table, row) {
    if (row.dataset.tReady) return;
    row.dataset.tReady = '1';
    const names = headers(table).map(label);
    let titled = false;
    Array.from(row.cells).forEach((cell, i) => {
      if (!cell.hasAttribute('data-label')) cell.setAttribute('data-label', cell.colSpan > 1 ? '' : names[i] ?? '');
      if (!hasContent(cell)) { cell.classList.add('empty'); return; }
      if (!titled && !cell.classList.contains('drag-col')) { cell.classList.add('t-title'); titled = true; }
      if (cell.firstElementChild?.classList.contains('t-val')) return;
      const val = document.createElement('div');
      val.className = 't-val';
      val.append(...cell.childNodes);
      cell.append(val);
    });
  }

  function sortKey(cell) {
    if (!cell) return { blank: true };
    const raw = (cell.dataset.sort ?? cell.textContent).replace(/\s+/g, ' ').trim();
    if (BLANK.test(raw)) return { blank: true };
    if (cell.dataset.sort && /^-?\d+(\.\d+)?$/.test(raw)) return { n: Number(raw) };
    const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(raw);
    if (iso) return { n: Number(iso.slice(1).map((x) => x ?? '00').join('')) };
    const d = /^(\d{1,2})\.\s*([a-záéíóúýðþæö]+)\.?\s+(\d{4})(?:\s+kl\.\s*(\d{1,2}):(\d{2}))?/i.exec(raw);
    if (d) {
      const m = MONTHS.indexOf(d[2].toLocaleLowerCase('is').slice(0, 3));
      if (m >= 0) return { n: Number(d[3]) * 1e8 + (m + 1) * 1e6 + Number(d[1]) * 1e4 + Number(d[4] ?? 0) * 100 + Number(d[5] ?? 0) };
    }
    const num = /^-?\d{1,3}(?:\.\d{3})+(?:,\d+)?(?=\s*(?:kr\.?|%|$))|^-?\d+(?:,\d+)?(?=\s*(?:kr\.?|%|$))/.exec(raw);
    if (num) return { n: Number(num[0].replace(/\./g, '').replace(',', '.')) };
    return { s: raw };
  }

  function compare(a, b) {
    if (a.blank || b.blank) return a.blank && b.blank ? 0 : a.blank ? 1 : -1;
    if (a.n !== undefined && b.n !== undefined) return a.n - b.n;
    if (a.n !== undefined) return -1;
    if (b.n !== undefined) return 1;
    return collator.compare(a.s, b.s);
  }

  function sortable(table) {
    if (table.hasAttribute('data-no-sort') || table.classList.contains('tree') || table.querySelector('.t-sort')) return false;
    const body = table.tBodies[0];
    if (!body || body.hasAttribute('data-sortable') || table.tBodies.length > 1 || body.rows.length < 3) return false;
    if (body.querySelector('input:not([type=hidden]), select, textarea, [rowspan], [colspan]')) return false;
    return headers(table).length > 1;
  }

  function enableSort(table) {
    const body = table.tBodies[0];
    const ths = headers(table);
    const original = Array.from(body.rows);
    ths.forEach((th, col) => {
      const text = label(th);
      if (!text || th.classList.contains('drag-col') || th.hasAttribute('data-no-sort')) return;
      const keys = original.map((row) => sortKey(row.cells[col]));
      if (keys.every((k) => k.blank)) return;
      const numeric = keys.some((k) => k.n !== undefined) && keys.every((k) => k.blank || k.n !== undefined);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 't-sort';
      button.append(...th.childNodes);
      th.append(button);
      button.addEventListener('click', () => {
        const current = th.getAttribute('aria-sort');
        const dir = current ? (current === 'ascending' ? 'descending' : 'ascending') : numeric ? 'descending' : 'ascending';
        for (const other of ths) other.removeAttribute('aria-sort');
        th.setAttribute('aria-sort', dir);
        const sign = dir === 'ascending' ? 1 : -1;
        const rows = Array.from(body.rows).map((row, i) => ({ row, i, key: sortKey(row.cells[col]) }));
        rows.sort((a, b) => {
          if (a.key.blank !== b.key.blank) return a.key.blank ? 1 : -1;
          return sign * compare(a.key, b.key) || a.i - b.i;
        });
        body.append(...rows.map((r) => r.row));
      });
    });
    if (table.querySelector('.t-sort')) table.classList.add('t-sortable');
  }

  function setup(table) {
    if (table.dataset.tSetup) return;
    table.dataset.tSetup = '1';
    if (!table.parentElement.matches(SCROLLERS)) {
      const wrap = document.createElement('div');
      wrap.className = 'tbl-scroll';
      table.before(wrap);
      wrap.append(table);
    }
    if (table.hasAttribute('data-no-cards')) return;
    if (sortable(table)) enableSort(table);
    else if (table.querySelector('thead .t-sort')) table.classList.add('t-sortable');
    for (const body of table.tBodies) {
      for (const row of body.rows) prepareRow(table, row);
      // Töflur sem teikna raðir upp á nýtt (t.d. HSK met) fá merkingar á nýju raðirnar líka.
      new MutationObserver(() => { for (const row of body.rows) prepareRow(table, row); }).observe(body, { childList: true });
    }
    table.classList.add('t-cards');
  }

  const run = () => document.querySelectorAll('table.tbl').forEach(setup);
  // Listar sem skipta um efni án þess að síðan hlaðist (data-swap í admin.js) kalla á þetta
  window.hskTables = run;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();
