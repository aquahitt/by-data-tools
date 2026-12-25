import { DEFAULT_REFERENCE_DATE } from '../core/date';
import { csvCell } from '../core/csv';
import { listGenerators } from '../generatorApi';
import { parseDelimited, tableCsv, type Table } from '../tables/table';
import { analyzeTable, type ColumnRule, type QualityReport } from '../tables/quality';
import { pseudonymizeTable, type RedactionMode, type RedactionRule } from '../tables/pseudonymize';
import { downloadDataset } from './download';
import { readXlsx, type Workbook } from './readXlsx';
import { tableXlsx } from './xlsx';
import { el } from './dom';

function button(label: string, action: () => void, filled = false): HTMLElement {
  const control = el(filled ? 'md-filled-button' : 'md-outlined-button', {}, label);
  control.addEventListener('click', action);
  return control;
}

function grid(headers: string[], rows: string[][]): HTMLElement {
  return el('div', { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': 'Таблица' },
    el('table', { class: 'persona-table table-analysis' },
      el('thead', {}, el('tr', {}, ...headers.map((header) => el('th', { scope: 'col' }, header)))),
      el('tbody', {}, ...rows.map((row) => el('tr', {}, ...row.map((value) => el('td', {}, value)))))));
}

function exportsFor(table: Table): HTMLElement {
  return el('div', { class: 'actions' },
    button('Скачать XLSX', () => downloadDataset(new Blob([tableXlsx(table.headers, table.rows)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'xlsx')),
    button('Скачать CSV', () => downloadDataset(new Blob(['\uFEFF' + tableCsv(table)], { type: 'text/csv;charset=utf-8' }), 'csv')),
    button('Скачать JSON', () => downloadDataset(new Blob([JSON.stringify({ headers: table.headers, rows: table.rows }, null, 2)], { type: 'application/json' }), 'json')),
  );
}

function randomKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

interface ColumnControls {
  format: HTMLSelectElement;
  required: HTMLInputElement;
  unique: HTMLInputElement;
  mode: HTMLSelectElement;
  namespace: HTMLInputElement;
}

export function mountTablePage(root: HTMLElement): void {
  const formats = listGenerators().filter((entry) => typeof entry.examples[0] === 'string');
  const file = el('input', { type: 'file', accept: '.csv,.tsv,.txt,.xlsx', 'aria-label': 'Файл таблицы' });
  const paste = el('textarea', { class: 'dataset-editor', rows: '5', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Вставить таблицу', placeholder: 'УНП;Телефон\n500273577;+375291234567' });
  const separator = el('select', { 'aria-label': 'Разделитель' }, el('option', { value: '' }, 'Авто'), el('option', { value: ';' }, ';'), el('option', { value: ',' }, ','), el('option', { value: '\t' }, 'Табуляция'));
  const encoding = el('select', { 'aria-label': 'Кодировка CSV' }, el('option', { value: 'utf-8' }, 'UTF-8'), el('option', { value: 'windows-1251' }, 'Windows-1251'));
  const sheet = el('select', { 'aria-label': 'Лист XLSX' });
  const sheetLabel = el('label', { hidden: '' }, 'Лист', sheet);
  const reference = el('input', { type: 'date', value: DEFAULT_REFERENCE_DATE, 'aria-label': 'Опорная дата' });
  const error = el('p', { class: 'status error', role: 'alert' });
  const status = el('p', { 'aria-live': 'polite' });
  const preview = el('div');
  const configuration = el('div');
  const reportBox = el('div', { 'aria-live': 'polite' });
  const redactedBox = el('div', { 'aria-live': 'polite' });
  const rulesCard = el('section', { class: 'card', hidden: '' }, el('h2', {}, 'Правила столбцов'), configuration);
  const reportCard = el('section', { class: 'card', hidden: '' }, el('h2', {}, 'Качество данных'), reportBox);
  const redactionKey = el('input', { type: 'password', 'aria-label': 'Ключ обезличивания', autocomplete: 'off', spellcheck: 'false', value: randomKey() });
  const redactionCard = el('section', { class: 'card', hidden: '' }, el('h2', {}, 'Обезличивание'),
    el('p', { class: 'notice' }, 'По умолчанию столбцы исключены. Токены и синтетические значения сохраняют связи при одинаковом ключе и пространстве имён. Сохранение исходного поля оставляет его содержимое в файле. Псевдонимизация может сохранять возможность сопоставления записей.'),
    el('div', { class: 'dataset-fields' }, el('label', {}, 'Секретный ключ (64 hex)', redactionKey),
      button('Новый ключ', () => { redactionKey.value = randomKey(); redactedBox.replaceChildren(); }),
      button('Копировать ключ', () => void navigator.clipboard?.writeText(redactionKey.value))),
    redactedBox);
  let table: Table | undefined, workbook: Workbook | undefined, controls: ColumnControls[] = [];
  let loadId = 0;

  const fail = (problem: unknown) => { error.textContent = problem instanceof Error ? problem.message : String(problem); };
  const clearResults = () => { reportBox.replaceChildren(); redactedBox.replaceChildren(); reportCard.hidden = true; };
  const analyze = () => {
    if (!table) return;
    error.textContent = '';
    try {
      const rules: ColumnRule[] = controls.map((control, column) => ({
        column, generator: control.format.value || undefined, required: control.required.checked, unique: control.unique.checked,
      }));
      showReport(analyzeTable(table, rules, reference.value));
    } catch (problem) { fail(problem); }
  };
  function showReport(report: QualityReport): void {
    reportCard.hidden = false;
    const summary = el('div', { class: 'quality-summary' },
      ...[
        ['Строк', report.totalRows], ['Ячеек', report.totalCells],
        ['Строк с ошибками', report.errorRows], ['Строк с предупреждениями', report.warningRows], ['Пустых ячеек', report.emptyCells], ['Повторы строк', report.duplicateRows],
      ].map(([label, value]) => el('div', {}, el('strong', {}, String(value)), el('span', {}, String(label)))));
    const columns = grid(['Столбец', 'Пустые', 'Валидные', 'Ошибки формата', 'Предупр.', 'Различных', 'Повторы', 'Нормализация'],
      report.columns.map((column) => [column.name, ...[column.empty, column.valid, column.invalid, column.warnings, column.distinct, column.duplicates, column.changed].map(String)]));
    const issues = report.issues.map((issue) => [String(issue.row), issue.column < 0 ? 'Строка / лист' : `${issue.column + 1}. ${table!.headers[issue.column]}`, issue.severity === 'error' ? 'Ошибка' : 'Предупреждение', issue.code, issue.message]);
    const reportRows = ['Строка', 'Столбец', 'Статус', 'Код', 'Сообщение'];
    const reportCsv = [reportRows, ...issues].map((row) => row.map(csvCell).join(';')).join('\r\n');
    reportBox.replaceChildren(summary, columns,
      el('p', { class: 'help' }, `Диагностик: ${report.issueCount}. В отчёте до 20 000, в предпросмотре до 200.`),
      el('div', { class: 'actions' }, button('Скачать отчёт CSV', () => downloadDataset(new Blob(['\uFEFF' + reportCsv], { type: 'text/csv;charset=utf-8' }), 'csv'))),
      grid(reportRows, issues.slice(0, 200)),
      el('h3', {}, 'Нормализованная таблица'),
      el('p', { class: 'help' }, 'Валидные значения приведены к каноническому виду. Испорченные значения сохраняются для ручного исправления.'),
      exportsFor(report.normalized));
  }
  function redact(): void {
    if (!table) return;
    error.textContent = '';
    redactedBox.replaceChildren();
    try {
      const rules: RedactionRule[] = controls.map((control, column) => ({
        column, mode: control.mode.value as RedactionMode, namespace: control.namespace.value.trim() || undefined,
        generator: control.format.value || undefined,
      }));
      const output = pseudonymizeTable(table, rules, { key: redactionKey.value, date: reference.value });
      const kept = rules.filter((rule) => rule.mode === 'keep').length;
      redactedBox.replaceChildren(
        el('p', { class: 'help' }, `Строк: ${output.rows.length}. Столбцов: ${output.headers.length}. Исходных столбцов с сохранением без изменений: ${kept}.`),
        exportsFor(output), grid(output.headers, output.rows.slice(0, 10)));
    } catch (problem) { fail(problem); }
  }
  redactionKey.addEventListener('input', () => redactedBox.replaceChildren());
  reference.addEventListener('change', clearResults);
  redactionCard.insertBefore(button('Обезличить таблицу', redact, true), redactedBox);

  function load(next: Table): void {
    table = next;
    clearResults();
    error.textContent = '';
    status.textContent = `Загружено ${next.rows.length} строк, ${next.headers.length} столбцов. Предпросмотр первых 10 строк.`;
    preview.replaceChildren(grid(['Строка', ...next.headers], next.rows.slice(0, 10).map((row, index) => [String(next.rowNumbers[index]), ...row])));
    controls = next.headers.map((header, index) => {
      const format = el('select', { 'aria-label': `Формат ${index + 1}: ${header}` }, el('option', { value: '' }, 'Любой текст'),
        ...formats.map((entry) => el('option', { value: entry.id }, entry.id + ' — ' + entry.title)));
      const required = el('input', { type: 'checkbox', 'aria-label': `Обязательное ${index + 1}: ${header}` });
      const unique = el('input', { type: 'checkbox', 'aria-label': `Уникальное ${index + 1}: ${header}` });
      const mode = el('select', { 'aria-label': `Обезличивание ${index + 1}: ${header}` },
        ...[['drop', 'Исключить'], ['mask', 'Маска ***'], ['token', 'HMAC-токен'], ['replace', 'Синтетическая замена'], ['keep', 'Сохранить']].map(([value, label]) => el('option', { value }, label)));
      const namespace = el('input', { type: 'text', placeholder: 'customer', 'aria-label': `Связь ${index + 1}: ${header}`, autocomplete: 'off' });
      format.addEventListener('change', clearResults);
      for (const control of [required, unique]) control.addEventListener('change', () => { reportBox.replaceChildren(); reportCard.hidden = true; });
      for (const control of [mode, namespace]) control.addEventListener('change', () => redactedBox.replaceChildren());
      return { format, required, unique, mode, namespace };
    });
    const headings = ['Столбец', 'Формат / генератор', 'Обяз.', 'Уник.', 'Обезличивание', 'Связь (namespace)'];
    configuration.replaceChildren(
      el('p', { class: 'help' }, 'Выберите тип каждого поля. Одинаковая связь и формат позволяют сохранить соответствие между таблицами.'),
      el('div', { class: 'table-scroll', tabindex: '0' }, el('table', { class: 'persona-table rules-table' },
        el('thead', {}, el('tr', {}, ...headings.map((header) => el('th', { scope: 'col' }, header)))),
        el('tbody', {}, ...controls.map((control, index) => el('tr', {}, el('th', { scope: 'row' }, next.headers[index]),
          ...[control.format, control.required, control.unique, control.mode, control.namespace].map((item, cell) => el('td', { 'data-label': headings[cell + 1] }, item))))))),
      el('div', { class: 'dataset-fields' }, el('label', {}, 'Опорная дата', reference), button('Проверить таблицу', analyze, true)));
    rulesCard.hidden = false;
    redactionCard.hidden = false;
  }
  function resetImport(): void {
    table = undefined;
    workbook = undefined;
    controls = [];
    status.textContent = '';
    preview.replaceChildren();
    configuration.replaceChildren();
    clearResults();
    rulesCard.hidden = redactionCard.hidden = sheetLabel.hidden = true;
  }
  file.addEventListener('change', async () => {
    const selected = file.files?.[0], id = ++loadId;
    resetImport();
    error.textContent = '';
    if (!selected) return;
    try {
      if (selected.size > 10 * 1024 * 1024) throw new Error('Максимальный размер файла 10 МБ');
      const bytes = new Uint8Array(await selected.arrayBuffer());
      if (id !== loadId || !root.isConnected) return;
      if (/\.xlsx$/i.test(selected.name)) {
        workbook = readXlsx(bytes);
        sheet.replaceChildren(...workbook.sheets.map((item, index) => el('option', { value: String(index) }, item.name)));
        load(workbook.readSheet(0));
        sheetLabel.hidden = false;
      } else load(parseDelimited(new TextDecoder(encoding.value, { fatal: true }).decode(bytes), separator.value as ';' | ',' | '\t' || undefined));
    } catch (problem) { fail(problem); }
  });
  sheet.addEventListener('change', () => {
    if (!workbook) return;
    try { load(workbook.readSheet(Number(sheet.value))); }
    catch (problem) { table = undefined; rulesCard.hidden = redactionCard.hidden = true; preview.replaceChildren(); clearResults(); fail(problem); }
  });
  const importPaste = () => {
    loadId++;
    resetImport();
    try { load(parseDelimited(paste.value, separator.value as ';' | ',' | '\t' || undefined)); }
    catch (problem) { fail(problem); }
  };
  root.append(el('section', { class: 'card' }, el('h2', {}, 'Импорт CSV, TSV, XLSX'),
    el('p', { class: 'help' }, 'Файл до 10 МБ, 5000 строк, 100 столбцов и 100 000 ячеек. Первая строка — заголовки. CSV в UTF-8 или Windows-1251.'),
    el('div', { class: 'dataset-fields' }, el('label', {}, 'Выбрать файл', file), el('label', {}, 'Разделитель текста', separator), el('label', {}, 'Кодировка CSV', encoding), sheetLabel),
    paste, el('div', { class: 'actions' }, button('Загрузить вставленный текст', importPaste, true),
      button('Очистить', () => { loadId++; resetImport(); paste.value = ''; file.value = ''; error.textContent = ''; redactionKey.value = randomKey(); })),
    status, error, preview), rulesCard, reportCard, redactionCard);
}
