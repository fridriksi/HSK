// Innlestrargluggi í vefumsjón: velja skrá, velja blað, para dálka við reiti og senda í forskoðun.
// Formið (form[data-table-import]) segir hvaða reitir eru í boði í data-fields:
//   [{ "key": "name", "label": "Nafn", "syn": ["nafn", "fullt nafn"], "req": true }, …]
import { readTable, MAX_ROWS, type Sheet } from './table-import';

type Field = { key: string; label: string; syn: string[]; req?: boolean };

const norm = (s: string) => s.toLocaleLowerCase('is').replace(/[.:*()]/g, ' ').replace(/\s+/g, ' ').trim();
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

function guess(header: string, fields: Field[]): string {
  const h = norm(header);
  if (!h) return '';
  const exact = fields.find((f) => norm(f.label) === h || f.syn.some((s) => norm(s) === h));
  if (exact) return exact.key;
  const part = fields.find((f) => f.syn.some((s) => s.length > 3 && h.includes(norm(s))));
  return part?.key ?? '';
}

/** Fyrirsagnalína: sú af fyrstu 10 línunum sem flestir dálkar þekkjast í */
function headerRow(rows: string[][], fields: Field[]) {
  let best = 0, score = -1;
  rows.slice(0, 10).forEach((r, i) => {
    const s = r.filter((c) => guess(c, fields)).length;
    if (s > score) { score = s; best = i; }
  });
  return best;
}

function mount(form: HTMLFormElement) {
  const fields: Field[] = JSON.parse(form.dataset.fields || '[]');
  const file = form.querySelector<HTMLInputElement>('input[type=file]')!;
  const out = form.querySelector<HTMLElement>('[data-import-map]')!;
  const status = form.querySelector<HTMLElement>('[data-import-status]')!;
  const data = form.querySelector<HTMLInputElement>('input[name=gogn]')!;
  const submit = form.querySelector<HTMLButtonElement>('button[data-import-submit]')!;
  let sheets: Sheet[] = [];
  let sheet = 0;

  const say = (t: string, err = false) => { status.hidden = !t; status.textContent = t; status.className = err ? 'flash err' : 'muted'; };

  function render() {
    const rows = sheets[sheet].rows;
    const h = headerRow(rows, fields);
    const head = rows[h] ?? [];
    const body = rows.slice(h + 1);
    const width = Math.max(head.length, ...body.slice(0, 50).map((r) => r.length));
    const used = new Set<string>();
    const opts = (sel: string) => `<option value="">Sleppa</option>` + fields.map((f) => `<option value="${f.key}"${f.key === sel ? ' selected' : ''}>${esc(f.label)}${f.req ? ' *' : ''}</option>`).join('');
    const lines = Array.from({ length: width }, (_, i) => {
      let g = guess(head[i] ?? '', fields);
      if (used.has(g)) g = ''; else if (g) used.add(g);
      const sample = body.slice(0, 3).map((r) => r[i] ?? '').filter(Boolean).join(' · ');
      return `<tr><td class="t-title">${esc(head[i] || `Dálkur ${i + 1}`)}</td><td class="muted">${esc(sample.slice(0, 80))}</td>
        <td><label class="sr-only" for="map-${i}">Reitur fyrir ${esc(head[i] || `dálk ${i + 1}`)}</label><select id="map-${i}" data-col="${i}">${opts(g)}</select></td></tr>`;
    }).join('');
    out.innerHTML = `${sheets.length > 1 ? `<div class="field"><label for="import-sheet">Blað</label><select id="import-sheet">${sheets.map((s, i) => `<option value="${i}"${i === sheet ? ' selected' : ''}>${esc(s.name)} (${s.rows.length} línur)</option>`).join('')}</select></div>` : ''}
      <p class="help">${body.length} línur fundust fyrir neðan fyrirsagnalínuna. Veldu hvaða reit hver dálkur á að fara í. Dálkar merktir „Sleppa“ eru ekki lesnir inn.</p>
      <div class="tbl-scroll"><table class="tbl import-map-tbl" data-no-sort data-no-cards><thead><tr><th>Dálkur í skrá</th><th>Dæmi</th><th>Reitur</th></tr></thead><tbody>${lines}</tbody></table></div>`;
    out.hidden = false;
    submit.hidden = false;
    out.querySelector<HTMLSelectElement>('#import-sheet')?.addEventListener('change', (e) => { sheet = Number((e.target as HTMLSelectElement).value); render(); });
    form.dataset.header = String(h);
  }

  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    out.hidden = true; submit.hidden = true;
    if (!f) return;
    say('Les skrána …');
    try {
      sheets = await readTable(f);
      sheet = 0;
      render();
      say('');
    } catch (e) { say(e instanceof Error ? e.message : 'Ekki tókst að lesa skrána.', true); }
  });

  form.addEventListener('submit', (e) => {
    if (!sheets.length) { e.preventDefault(); say('Veldu skrá fyrst.', true); return; }
    const map: [number, string][] = [...out.querySelectorAll<HTMLSelectElement>('select[data-col]')].filter((s) => s.value).map((s) => [Number(s.dataset.col), s.value]);
    const keys = map.map(([, k]) => k);
    const dup = keys.find((k, i) => keys.indexOf(k) !== i);
    if (dup) { e.preventDefault(); say(`Reiturinn „${fields.find((f) => f.key === dup)?.label}“ er valinn fyrir fleiri en einn dálk.`, true); return; }
    const missing = fields.filter((f) => f.req && !keys.includes(f.key) && !form.querySelector<HTMLSelectElement>(`[name="sjalfgefid_${f.key}"]`)?.value);
    if (missing.length) { e.preventDefault(); say(`Veldu dálk fyrir: ${missing.map((f) => f.label).join(', ')}.`, true); return; }
    const rows = sheets[sheet].rows.slice(Number(form.dataset.header) + 1)
      .map((r) => Object.fromEntries(map.map(([i, k]) => [k, (r[i] ?? '').trim()])))
      .filter((o) => Object.values(o).some(Boolean));
    if (!rows.length) { e.preventDefault(); say('Engar línur með gögnum fundust.', true); return; }
    if (rows.length > MAX_ROWS) { e.preventDefault(); say(`Skráin hefur ${rows.length} línur. Hámarkið er ${MAX_ROWS} í einu; skiptu henni upp.`, true); return; }
    data.value = JSON.stringify(rows);
  });
}

document.querySelectorAll<HTMLFormElement>('form[data-table-import]').forEach(mount);
