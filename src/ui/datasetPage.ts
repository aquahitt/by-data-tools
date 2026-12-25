import { datasetXlsx } from './xlsx';
import { downloadDataset } from './download';
import { DEFAULT_REFERENCE_DATE } from '../core/date';
import { cryptoRng } from '../runtimeRandom';
import { datasetCsv, generateDataset, type DatasetColumn, type DatasetRow } from '../formats/dataset';
import { listGenerators } from '../generatorApi';
import { el } from './dom';

export function mountDatasetPage(root: HTMLElement): void {
  const generators = listGenerators();
  const defaults: DatasetColumn[] = [
    { key: 'customerId', generator: 'persona.test', group: 'customer', field: 'personalNumber', unique: true },
    { key: 'lastName', generator: 'persona.test', group: 'customer', field: 'lastName' },
    { key: 'firstName', generator: 'persona.test', group: 'customer', field: 'firstName' },
    { key: 'phone', generator: 'persona.test', group: 'customer', field: 'phone' },
    { key: 'email', generator: 'persona.test', group: 'customer', field: 'email' },
  ];
  const schema = el('textarea', { rows: '12', class: 'dataset-editor', spellcheck: 'false', 'aria-label': 'Схема JSON' });
  schema.value = JSON.stringify(defaults, null, 2);
  const key = el('input', { type: 'text', placeholder: 'customerId', 'aria-label': 'Имя поля' });
  const source = el('select', { 'aria-label': 'Генератор' },
    el('option', { value: '' }, 'Фиксированное значение'),
    ...generators.map((entry) => el('option', { value: entry.id }, entry.id + ' — ' + entry.title)));
  const fixed = el('input', { type: 'text', 'aria-label': 'Фиксированное значение' });
  const parameters = el('input', { type: 'text', placeholder: '{}', 'aria-label': 'Параметры генератора JSON' });
  const group = el('input', { type: 'text', placeholder: 'customer', 'aria-label': 'Группа связанной записи' });
  const projection = el('input', { type: 'text', placeholder: 'firstName', 'aria-label': 'Поле записи', list: 'dataset-record-fields' });
  const projections = el('datalist', { id: 'dataset-record-fields' });
  const showProjectionFields = () => {
    const example = generators.find((generator) => generator.id === source.value)?.examples[0];
    const record = typeof example === 'object' && example !== null;
    group.disabled = projection.disabled = !record;
    parameters.disabled = !source.value;
    fixed.disabled = !!source.value;
    unique.disabled = !source.value;
    projections.replaceChildren(...(record ? Object.keys(example).map((key) => el('option', { value: key })) : []));
  };
  source.addEventListener('change', showProjectionFields);
  const unique = el('input', { type: 'checkbox' });
  showProjectionFields();
  const add = el('md-outlined-button', {}, 'Добавить поле');
  const count = el('input', { type: 'number', min: '1', max: '1000', value: '10', 'aria-label': 'Количество строк' });
  const seed = el('input', { type: 'number', value: '42', 'aria-label': 'Seed' });
  const reference = el('input', { type: 'date', value: DEFAULT_REFERENCE_DATE, 'aria-label': 'Опорная дата' });
  const generate = el('md-filled-button', {}, 'Сгенерировать набор');
  const result = el('div', { 'aria-live': 'polite' });
  const error = el('p', { class: 'status error', role: 'alert' });
  const copy = (label: string, value: string) => {
    const button = el('md-outlined-button', {}, label);
    button.addEventListener('click', () => void navigator.clipboard?.writeText(value));
    return button;
  };
  let columns: DatasetColumn[] = [], rows: DatasetRow[] = [];
  const getSchema = (): DatasetColumn[] => {
    const parsed: unknown = JSON.parse(schema.value);
    if (!Array.isArray(parsed)) throw new Error('Схема должна быть массивом');
    return parsed;
  };
  add.addEventListener('click', () => {
    try {
      const current = getSchema();
      if (!key.value.trim()) throw new Error('Укажите имя поля');
      const column: DatasetColumn = source.value
        ? { key: key.value.trim(), generator: source.value, params: JSON.parse(parameters.value || '{}'), unique: unique.checked, ...(!group.disabled && group.value.trim() ? { group: group.value.trim() } : {}), ...(!projection.disabled && projection.value.trim() ? { field: projection.value.trim() } : {}) }
        : { key: key.value.trim(), value: fixed.value };
      if (current.some((item) => item.key === column.key)) throw new Error('Поле с таким именем уже существует');
      schema.value = JSON.stringify([...current, column], null, 2);
      error.textContent = '';
    } catch (problem) { error.textContent = problem instanceof Error ? problem.message : String(problem); }
  });
  generate.addEventListener('click', () => {
    error.textContent = '';
    result.replaceChildren();
    try {
      columns = getSchema();
      rows = generateDataset(columns, { count: Number(count.value), seed: seed.value === '' ? undefined : Number(seed.value), date: reference.value, rng: seed.value === '' ? cryptoRng : undefined });
      const preview = rows.slice(0, 100);
      const xlsx = el('md-outlined-button', {}, 'Скачать XLSX');
      xlsx.addEventListener('click', () => downloadDataset(new Blob([datasetXlsx(columns, rows)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'xlsx'));
      const json = el('md-outlined-button', {}, 'Скачать JSON');
      json.addEventListener('click', () => downloadDataset(new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' }), 'json'));
      const csv = el('md-outlined-button', {}, 'Скачать CSV');
      csv.addEventListener('click', () => downloadDataset(new Blob(['\uFEFF' + datasetCsv(columns, rows)], { type: 'text/csv;charset=utf-8' }), 'csv'));
      result.append(
        el('p', {}, `Сгенерировано ${rows.length}. В таблице до 100 строк.`),
        el('div', { class: 'actions' },
          copy('Копировать JSON', JSON.stringify(rows, null, 2)), copy('Копировать CSV', datasetCsv(columns, rows)),
          copy('Копировать схему', JSON.stringify(columns, null, 2)), xlsx, json, csv),
        el('div', { class: 'table-scroll', tabindex: '0' }, el('table', { class: 'persona-table' },
          el('thead', {}, el('tr', {}, ...columns.map((column) => el('th', { scope: 'col' }, column.key)))),
          el('tbody', {}, ...preview.map((row) => el('tr', {}, ...columns.map((column) => el('td', {}, typeof row[column.key] === 'string' ? String(row[column.key]) : JSON.stringify(row[column.key])))))))),
      );
    } catch (problem) { error.textContent = problem instanceof Error ? problem.message : String(problem); }
  });
  root.append(
    el('section', { class: 'card' }, el('h2', {}, 'Схема данных'),
      el('div', { class: 'dataset-fields' }, el('label', {}, 'Имя поля', key), el('label', {}, 'Генератор', source),
        el('label', {}, 'Фиксированное значение', fixed), el('label', {}, 'Параметры JSON', parameters), el('label', {}, 'Группа записи', group), el('label', {}, 'Поле записи', projection, projections), el('label', {}, unique, ' Уникальное поле'), add),
      el('p', { class: 'help' }, 'Вставьте сохранённую JSON-схему или добавьте поля. Для общей записи используйте group и field.'),
      schema),
    el('section', { class: 'card' }, el('h2', {}, 'Генерация'),
      el('div', { class: 'dataset-fields' }, el('label', {}, 'Количество строк', count), el('label', {}, 'Seed', seed), el('label', {}, 'Опорная дата', reference)),
      generate, error, result),
  );
}
