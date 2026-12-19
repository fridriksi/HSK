// Innlestur taflna í vefumsjón (Einstaklingaskrá, HSK met): les .xlsx eða .csv í vafranum og skilar línum sem texta.
// Byggt í /js/table-import.js (scripts/build-static.mjs). Þjónninn fær aðeins pöruð gildi og fer yfir þau sjálfur.
import { Workbook } from 'exceljs';
import { cellText } from './record-import';

export type Sheet = { name: string; rows: string[][] };

export const MAX_FILE = 5 * 1024 * 1024;
export const MAX_ROWS = 2000;

const trimRow = (row: string[]) => { while (row.length && !row[row.length - 1]) row.pop(); return row; };

/** CSV: skiptitákn (; , eða dálkur) fundið af fyrstu línu, gæsalappir eftir RFC 4180 */
export function parseCsv(text: string): string[][] {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const count = (ch: string) => first.split(ch).length - 1;
  const sep = [';', '\t', ','].sort((a, b) => count(b) - count(a))[0];
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim()); cell = '';
      if (trimRow(row).length) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim());
  if (trimRow(row).length) rows.push(row);
  return rows;
}

/** Texti úr CSV-skrá: UTF-8 ef hún er gild, annars Windows-1252 (algengt þegar íslenskt Excel vistar CSV) */
function decode(buf: ArrayBuffer): string {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(buf); }
  catch { return new TextDecoder('windows-1252').decode(buf); }
}

export async function readTable(file: File): Promise<Sheet[]> {
  if (file.size > MAX_FILE) throw new Error('Skráin má vera að hámarki 5 MB.');
  const buf = await file.arrayBuffer();
  if (/\.(csv|txt)$/i.test(file.name) || file.type === 'text/csv') {
    const rows = parseCsv(decode(buf));
    if (!rows.length) throw new Error('Engar línur fundust í skránni.');
    return [{ name: file.name, rows }];
  }
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Veldu Excel-skrá (.xlsx) eða CSV-skrá (.csv). Eldri .xls-skrár þarf að vista aftur sem .xlsx.');
  const wb = new Workbook();
  try { await wb.xlsx.load(buf); }
  catch { throw new Error('Ekki tókst að lesa Excel-skrána. Opnaðu hana í Excel og vistaðu aftur sem .xlsx.'); }
  const sheets: Sheet[] = [];
  wb.eachSheet((sheet) => {
    if (sheet.state !== 'visible') return;
    const rows: string[][] = [];
    sheet.eachRow((r) => {
      if (r.hidden) return;
      const vals: string[] = [];
      r.eachCell((cell, col) => {
        if (cell.isMerged && cell.master.address !== cell.address) return;
        vals[col - 1] = cellText(cell.value, cell.numFmt || 'General', !!wb.properties.date1904);
      });
      const row = trimRow(Array.from(vals, (v) => v ?? ''));
      if (row.length) rows.push(row);
    });
    if (rows.length) sheets.push({ name: sheet.name, rows });
  });
  if (!sheets.length) throw new Error('Engin gögn fundust í sýnilegum blöðum skrárinnar.');
  return sheets;
}
