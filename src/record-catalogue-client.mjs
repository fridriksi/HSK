import { athleteParts } from './result-entries';
import { CATALOGUE_PAGE_SIZE, CATEGORY_ORDER, catalogueSearch, isSwimEvent, catalogueSource, compareRecords, currentRecords, formatRecordCount } from './record-catalogue';

const catalogue = document.querySelector('[data-record-catalogue]');
// Keppendur sem eru faldir í vefumsjón fá ekki tengil á keppandasíðu
const hiddenAthletes = new Set((catalogue?.dataset.hiddenAthletes || '').split(',').filter(Boolean));
if (catalogue) {
  const controls = catalogue.querySelector('form');
  const search = controls.elements.namedItem('leit');
  const eventFilter = controls.elements.namedItem('grein');
  const category = controls.elements.namedItem('flokkur');
  const age = controls.elements.namedItem('aldur');
  const year = controls.elements.namedItem('ar');
  const onlyCurrent = controls.elements.namedItem('gildandi');
  let current = new Set();
  const body = catalogue.querySelector('tbody');
  const summaries = Array.from(catalogue.querySelectorAll('[data-record-count]'));
  const prevs = Array.from(catalogue.querySelectorAll('[data-record-prev]'));
  const nexts = Array.from(catalogue.querySelectorAll('[data-record-next]'));
  const sortButtons = Array.from(catalogue.querySelectorAll('[data-record-sort]'));
  const icelandic = new Intl.Collator('is', { numeric: true });
  let records;
  let activeRows = [];
  let lookup = new Map();
  let sort = 'date';
  let order = 'desc';
  let page = 0;

  const yearOf = (row) => row.dateKey ? String(Math.floor(row.dateKey / 10000)) : '';
  const agesOf = (row) => row.groups.map((group) => /\b(\d+–\d+|\d+\+|\d+ ára)(?=\s|$)/u.exec(group)?.[1]).filter(Boolean)
    .map((group) => group.endsWith(' ára') ? group : `${group} ára`);

  function cell(tr, text, header = false, cls = '') {
    const td = document.createElement(header ? 'th' : 'td');
    if (header) td.scope = 'row';
    if (cls) td.className = cls;
    td.textContent = text || '—';
    tr.append(td);
    return td;
  }

  function resultRow(row) {
    const tr = document.createElement('tr');
    cell(tr, row.event, true);
    cell(tr, row.result);
    const athlete = cell(tr, row.athlete);
    if (row.athlete) {
      athlete.textContent = '';
      for (const part of athleteParts(row.athlete)) {
        if (typeof part === 'string') { athlete.append(part); continue; }
        if (hiddenAthletes.has(part.key)) { athlete.append(part.name); continue; }
        const link = document.createElement('a');
        link.className = 'athlete-link';
        link.href = `/mot/keppendur/${part.key}`;
        link.textContent = part.name;
        athlete.append(link);
      }
    }
    if (row.teammates) {
      const team = document.createElement('small');
      team.textContent = row.teammates;
      athlete.append(team);
    }
    const classes = cell(tr, row.categories.join(' · '));
    if (row.groups.length) {
      const group = document.createElement('small');
      group.textContent = row.groups.join(' · ');
      classes.append(group);
    }
    cell(tr, row.date);
    cell(tr, row.place);
    const source = document.createElement('td');
    const href = catalogueSource(row);
    if (catalogue.dataset.recordAdmin && row.entry) {
      const edit = document.createElement('a');
      edit.href = `/stjorn/ny-met/${row.entry}`;
      edit.textContent = 'Breyta';
      source.append(edit);
    } else if (href) {
      const link = document.createElement('a');
      link.href = href;
      link.textContent = 'Heimild';
      link.setAttribute('aria-label', `Heimild fyrir ${row.event}${row.athlete ? `, ${row.athlete}` : ''}`);
      source.append(link);
    } else {
      const span = document.createElement('span');
      span.className = 'muted';
      span.textContent = 'Nýtt met';
      source.append(span);
    }
    tr.append(source);
    return tr;
  }

  function render() {
    const start = page * CATALOGUE_PAGE_SIZE;
    const end = Math.min(start + CATALOGUE_PAGE_SIZE, activeRows.length);
    body.replaceChildren(...activeRows.slice(start, end).map(resultRow));
    if (!activeRows.length) {
      const tr = document.createElement('tr');
      cell(tr, 'Engin met fundust með þessari leit.').colSpan = 7;
      body.append(tr);
    }
    const text = activeRows.length ? `${formatRecordCount(start + 1)}–${formatRecordCount(end)} af ${formatRecordCount(activeRows.length)} metum` : '0 met';
    for (const summary of summaries) summary.textContent = text;
    for (const prev of prevs) prev.disabled = page === 0;
    for (const next of nexts) next.disabled = end >= activeRows.length;
    for (const button of sortButtons) {
      const th = button.closest('th');
      if (button.dataset.recordSort === sort) th.setAttribute('aria-sort', order === 'asc' ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
    }
  }

  function filter() {
    if (!records) return;
    const words = catalogueSearch(search.value).split(/\s+/).filter(Boolean);
    page = 0;
    activeRows = records.filter((row) => (!onlyCurrent.checked || current.has(row)) && (!eventFilter.value || row.event === eventFilter.value) &&
      (!category.value || row.categories.includes(category.value)) && (!age.value || agesOf(row).includes(age.value)) &&
      (!year.value || yearOf(row) === year.value) && words.every((word) => lookup.get(row).includes(word)));
    if (sort !== 'date' || order !== 'desc') activeRows.sort((a, b) => compareRecords(a, b, sort, order));
    render();
  }

  function setOptions(select, values, reverse = false) {
    const items = [...new Set(values.filter(Boolean))].sort(icelandic.compare);
    if (reverse) items.reverse();
    for (const item of items) select.append(new Option(item, item));
  }

  let timer;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(filter, 120); });
  for (const select of [eventFilter, category, age, year, onlyCurrent]) select.addEventListener('change', filter);
  controls.addEventListener('submit', (event) => { event.preventDefault(); filter(); });
  controls.addEventListener('reset', () => setTimeout(filter, 0));
  for (const button of sortButtons) button.addEventListener('click', () => {
    const column = button.dataset.recordSort;
    order = column === sort ? (order === 'asc' ? 'desc' : 'asc') : column === 'date' ? 'desc' : 'asc';
    sort = column;
    filter();
  });
  // Neðri hnapparnir færa lesandann efst í töfluna svo nýja síðan byrji þar
  const turn = (by, i) => {
    page += by;
    render();
    const top = summaries[0].closest('.record-catalogue-pages');
    if (i > 0) top.scrollIntoView({ block: 'start' });
    else catalogue.querySelector('.record-table-scroll').scrollIntoView({ block: 'nearest' });
    if (by > 0 && nexts[i].disabled) prevs[i].focus({ preventScroll: true });
    if (by < 0 && prevs[i].disabled) nexts[i].focus({ preventScroll: true });
  };
  prevs.forEach((button, i) => button.addEventListener('click', () => turn(-1, i)));
  nexts.forEach((button, i) => button.addEventListener('click', () => turn(1, i)));

  fetch(catalogue.dataset.recordCatalogue).then((res) => {
    if (!res.ok) throw new Error('Metaskrá fannst ekki');
    return res.json();
  }).then((data) => {
    records = data;
    current = currentRecords(records);
    lookup = new Map(records.map((row) => [row, catalogueSearch([row.event, row.athlete, row.teammates, row.place, row.book, ...row.categories, ...row.groups].filter(Boolean).join(' '))]));
    // Sundgreinar í sérhópi í fellilistanum, aðrar greinar saman
    const events = records.map((row) => row.event);
    for (const [label, swim] of [['Frjálsíþróttir og hlaup', false], ['Sund', true]]) {
      const group = document.createElement('optgroup');
      group.label = label;
      setOptions(group, events.filter((event) => isSwimEvent(event) === swim));
      if (group.children.length) eventFilter.append(group);
    }
    const rank = (name) => { const i = CATEGORY_ORDER.indexOf(name); return i < 0 ? CATEGORY_ORDER.length : i; };
    for (const name of [...new Set(records.flatMap((row) => row.categories))].sort((a, b) => rank(a) - rank(b) || icelandic.compare(a, b))) category.add(new Option(name, name));
    setOptions(age, records.flatMap(agesOf));
    setOptions(year, records.map(yearOf), true);
    // Tenglar af forsíðu o.fl. geta sent síur í slóðinni (?grein=…&ar=…&leit=…)
    const params = new URLSearchParams(location.search);
    for (const [name, field] of [['leit', search], ['grein', eventFilter], ['flokkur', category], ['aldur', age], ['ar', year]]) {
      const value = params.get(name);
      if (!value) continue;
      if (field.tagName === 'SELECT' && !Array.from(field.options).some((o) => o.value === value)) continue;
      field.value = value;
    }
    if (params.get('gildandi') === '1') onlyCurrent.checked = true;
    controls.querySelector('fieldset').disabled = false;
    for (const button of sortButtons) button.disabled = false;
    filter();
  }).catch(() => { summaries[0].textContent = 'Ekki tókst að sækja síur og fleiri met. Endurhladdu síðuna til að reyna aftur.'; });
}
