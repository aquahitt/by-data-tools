import { csvCell } from '../core/csv';

export const MAX_ROWS = 5000;
export const MAX_COLUMNS = 100;
export const MAX_CELLS = 100_000;
export const MAX_TEXT_LENGTH = 10 * 1024 * 1024;

export interface ImportIssue { row: number; code: string; message: string }
export interface Table {
  headers: string[];
  rows: string[][];
  /** Logical spreadsheet rows, including the header. */
  rowNumbers: number[];
  issues: ImportIssue[];
}

export function assertTable(table: Table): void {
  if (!table || !Array.isArray(table.headers) || !Array.isArray(table.rows) || !Array.isArray(table.rowNumbers) || !Array.isArray(table.issues)) throw new Error('Некорректная таблица');
  const width = table.headers.length;
  if (!width || width > MAX_COLUMNS || table.rows.length > MAX_ROWS || table.rows.length * width > MAX_CELLS) throw new Error('Лимит: 5000 строк, 100 столбцов, 100 000 ячеек');
  if (table.headers.some((header) => typeof header !== 'string') || table.rows.some((row) => !Array.isArray(row) || row.length !== width || row.some((value) => typeof value !== 'string')) || table.rowNumbers.length !== table.rows.length) throw new Error('Некорректные строки таблицы');
}

export function tableFromRows(records: string[][], numbers?: number[], initialIssues: ImportIssue[] = []): Table {
  if (!records.length) throw new Error('Таблица пуста');
  const width = Math.max(...records.map((row) => row.length));
  if (records.length > MAX_ROWS + 1 || width > MAX_COLUMNS || (records.length - 1) * width > MAX_CELLS) throw new Error('Лимит: 5000 строк, 100 столбцов, 100 000 ячеек');
  const headers = Array.from({ length: width }, (_, index) => records[0][index] || `Столбец ${index + 1}`);
  const issues = [...initialIssues];
  const rows = records.slice(1).map((row, index) => {
    if (row.length !== records[0].length) issues.push({ row: numbers?.[index + 1] ?? index + 2, code: 'WIDTH', message: 'Количество ячеек отличается от заголовка' });
    return Array.from({ length: width }, (_, column) => row[column] ?? '');
  });
  return { headers, rows, rowNumbers: rows.map((_, index) => numbers?.[index + 1] ?? index + 2), issues };
}

type Delimiter = ';' | ',' | '\t';

function firstRecordDelimiter(text: string): Delimiter {
  const counts = { ';': 0, ',': 0, '\t': 0 };
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === '\r' || char === '\n')) break;
    else if (!quoted && (char === ';' || char === ',' || char === '\t')) counts[char]++;
  }
  return (Object.keys(counts) as Delimiter[]).sort((a, b) => counts[b] - counts[a])[0];
}

/** RFC 4180 quoting with common regional delimiters, preserving text and leading zeros. */
export function parseDelimited(input: string, delimiter?: Delimiter): Table {
  if (typeof input !== 'string' || input.length > MAX_TEXT_LENGTH) throw new Error('Слишком большой текст (максимум 10 МБ)');
  const text = input.replace(/^\uFEFF/, '');
  const separator = delimiter ?? firstRecordDelimiter(text);
  if (![';', ',', '\t'].includes(separator)) throw new Error('Неизвестный разделитель');
  const records: string[][] = [];
  let row: string[] = [], value = '', quoted = false, closed = false;
  const pushCell = () => {
    row.push(value); value = ''; closed = false;
    if (row.length > MAX_COLUMNS) throw new Error('Максимум 100 столбцов');
  };
  const pushRow = () => {
    pushCell(); records.push(row); row = [];
    if (records.length > MAX_ROWS + 1) throw new Error('Максимум 5000 строк данных');
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { value += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else value += char;
    } else if (char === separator) pushCell();
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      pushRow();
    } else if (char === '"' && value === '' && !closed) quoted = true;
    else if (closed || char === '"') throw new Error(`Некорректные кавычки в строке ${records.length + 1}`);
    else value += char;
  }
  if (quoted) throw new Error('Незакрытые кавычки');
  if (row.length || value || closed) pushRow();
  return tableFromRows(records);
}

export function tableCsv(table: Table): string {
  assertTable(table);
  return [table.headers, ...table.rows].map((row) => row.map(csvCell).join(';')).join('\r\n');
}
