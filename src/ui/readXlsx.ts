import { unzipSync } from 'fflate';
import { MAX_COLUMNS, MAX_ROWS, tableFromRows, type ImportIssue, type Table } from '../tables/table';

const REL_NAMESPACE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const MAX_ZIP_SIZE = 10 * 1024 * 1024;
const MAX_XML_SIZE = 30 * 1024 * 1024;

interface Sheet { name: string; path: string }
export interface Workbook { sheets: Sheet[]; readSheet(index: number): Table }

function parseXml(bytes: Uint8Array | undefined): XMLDocument {
  if (!bytes) throw new Error('В XLSX отсутствует обязательный файл');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('XML с DTD не поддерживается');
  const parsed = new DOMParser().parseFromString(source, 'application/xml');
  if (parsed.getElementsByTagName('parsererror').length) throw new Error('Некорректный XML в XLSX');
  return parsed;
}

const descendants = (root: ParentNode, tag: string) => Array.from(root.querySelectorAll(tag));
const children = (root: Element, name: string) => Array.from(root.children).filter((node) => node.localName === name);
const child = (root: Element, name: string) => children(root, name)[0];
const readText = (root: Element | undefined): string => root ? [ ...children(root, 't'), ...children(root, 'r').flatMap((run) => children(run, 't')) ].map((node) => node.textContent ?? '').join('') : '';

function worksheetPath(target: string): string {
  const segments = target.startsWith('/') ? target.slice(1).split('/') : ['xl', ...target.split('/')];
  const resolved: string[] = [];
  for (const segment of segments) {
    if (segment === '..') resolved.pop();
    else if (segment !== '.') resolved.push(segment);
  }
  const path = resolved.join('/');
  if (!/^xl\/worksheets\/[A-Za-z0-9_.-]+\.xml$/.test(path)) throw new Error('Неподдерживаемый путь листа');
  return path;
}

function columnIndex(ref: string): number {
  const match = /^([A-Z]+)\d+$/.exec(ref);
  if (!match) throw new Error('Некорректный адрес ячейки');
  let index = 0;
  for (const char of match[1]) index = index * 26 + char.charCodeAt(0) - 64;
  return index - 1;
}

/** Read only the workbook XML needed for cell values, with bounded decompression. */
export function readXlsx(data: Uint8Array): Workbook {
  if (data.length > MAX_ZIP_SIZE) throw new Error('XLSX больше 10 МБ');
  let size = 0, entries = 0;
  const files = unzipSync(data, {
    filter: (file) => {
      if (!/^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[A-Za-z0-9_.-]+\.xml)$/.test(file.name)) return false;
      size += file.originalSize;
      if (++entries > 200 || size > MAX_XML_SIZE || file.originalSize < 0) throw new Error('Слишком большой распакованный XLSX');
      return true;
    },
  });
  const book = parseXml(files['xl/workbook.xml']);
  const rels = parseXml(files['xl/_rels/workbook.xml.rels']);
  const relationships = new Map(descendants(rels, 'Relationship').filter((element) => element.getAttribute('TargetMode') !== 'External').map((element) => [element.getAttribute('Id'), element.getAttribute('Target')]));
  const sheets = descendants(book, 'sheet').map((sheet) => {
    const id = sheet.getAttributeNS(REL_NAMESPACE, 'id') ?? sheet.getAttribute('r:id');
    const target = relationships.get(id);
    if (!target) throw new Error('Неподдерживаемый внешний лист');
    return { name: sheet.getAttribute('name') ?? 'Лист', path: worksheetPath(target) };
  });
  if (!sheets.length) throw new Error('В книге нет листов');
  const shared = files['xl/sharedStrings.xml'] ? descendants(parseXml(files['xl/sharedStrings.xml']), 'si').map((element) => readText(element)) : [];
  const styles = files['xl/styles.xml'] ? parseXml(files['xl/styles.xml']) : null;
  const numberFormats = new Map(styles ? descendants(styles, 'numFmt').map((element) => [element.getAttribute('numFmtId'), element.getAttribute('formatCode')]) : []);
  const cellFormats = styles ? Array.from(styles.getElementsByTagName('cellXfs')[0]?.children ?? []).map((element) => numberFormats.get(element.getAttribute('numFmtId')) ?? '') : [];

  return { sheets, readSheet(index) {
    const sheet = sheets[index];
    if (!sheet) throw new Error('Неизвестный лист');
    const source = parseXml(files[sheet.path]);
    const dataRows = descendants(source, 'sheetData')[0];
    if (!dataRows) throw new Error('Лист пуст');
    const records: string[][] = [], rowNumbers: number[] = [], issues: ImportIssue[] = [];
    for (const row of children(dataRows, 'row')) {
      const cells = children(row, 'c');
      if (!cells.length) continue;
      if (records.length > MAX_ROWS) throw new Error('Максимум 5000 строк данных');
      const values: string[] = [];
      const rowNumber = Number(row.getAttribute('r')) || (rowNumbers.at(-1) ?? 0) + 1;
      for (const cell of cells) {
        const ref = cell.getAttribute('r');
        const column = ref ? columnIndex(ref) : values.length;
        if (column < 0 || column >= MAX_COLUMNS) throw new Error('Максимум 100 столбцов');
        while (values.length <= column) values.push('');
        const kind = cell.getAttribute('t');
        const raw = child(cell, 'v')?.textContent ?? '';
        if (kind === 's') {
          if (!/^\d+$/.test(raw) || shared[Number(raw)] === undefined) throw new Error('Некорректный индекс строки XLSX');
          values[column] = shared[Number(raw)];
        } else if (kind === 'inlineStr') values[column] = readText(child(cell, 'is'));
        else if (kind === 'b') values[column] = raw === '1' ? 'TRUE' : 'FALSE';
        else {
          const format = cellFormats[Number(cell.getAttribute('s'))] ?? '';
          values[column] = /^0+$/.test(format) && /^\d+$/.test(raw) ? raw.padStart(format.length, '0') : raw;
          if ((!kind || kind === 'n') && raw && (/^\d{15,}$/.test(raw) || /e[+-]?\d+/i.test(raw))) {
            issues.push({ row: rowNumber, code: 'EXCEL_NUMBER', message: 'Числовая ячейка может потерять точность или ведущие нули' });
          }
        }
        if (child(cell, 'f')) issues.push({ row: rowNumber, code: 'FORMULA', message: raw ? 'Использовано сохранённое значение формулы' : 'У формулы нет сохранённого значения' });
      }
      records.push(values); rowNumbers.push(rowNumber);
    }
    return tableFromRows(records, rowNumbers, issues);
  } };
}
