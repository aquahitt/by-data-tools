import { listGenerators, validateValue } from '../generatorApi';
import { parseReferenceDate } from '../core/date';
import type { Issue } from '../core/types';
import { assertTable, type Table } from './table';

export interface ColumnRule { column: number; generator?: string; required?: boolean; unique?: boolean }
export interface QualityIssue extends Issue { row: number; column: number; severity: 'error' | 'warning' }
export interface ColumnQuality {
  column: number;
  name: string;
  empty: number;
  valid: number;
  invalid: number;
  warnings: number;
  distinct: number;
  duplicates: number;
  changed: number;
}
export interface QualityReport {
  totalRows: number;
  totalCells: number;
  errorRows: number;
  warningRows: number;
  duplicateRows: number;
  emptyCells: number;
  columns: ColumnQuality[];
  issues: QualityIssue[];
  issueCount: number;
  normalized: Table;
}

export function analyzeTable(table: Table, rules: ColumnRule[], date?: string): QualityReport {
  assertTable(table);
  if (!Number.isFinite(parseReferenceDate(date))) throw new Error('Некорректная опорная дата');
  const formats = new Set(listGenerators().filter((entry) => typeof entry.examples[0] === 'string').map((entry) => entry.id));
  const selected = new Map<number, ColumnRule>();
  for (const rule of rules) {
    if (!Number.isInteger(rule.column) || rule.column < 0 || rule.column >= table.headers.length || selected.has(rule.column)) throw new Error('Некорректный или повторяющийся столбец');
    if (rule.generator && !formats.has(rule.generator)) throw new Error('Неизвестный формат столбца');
    selected.set(rule.column, rule);
  }
  const result: QualityReport = {
    totalRows: table.rows.length, totalCells: table.rows.length * table.headers.length,
    errorRows: 0, warningRows: 0, duplicateRows: 0, emptyCells: 0, columns: [], issues: [], issueCount: 0,
    normalized: { headers: [...table.headers], rows: table.rows.map((row) => [...row]), rowNumbers: [...table.rowNumbers], issues: [...table.issues] },
  };
  const errors = new Set<number>(), warnings = new Set<number>();
  function add(row: number, column: number, severity: 'error' | 'warning', issue: Issue) {
    (severity === 'error' ? errors : warnings).add(row);
    result.issueCount++;
    if (result.issues.length < 20_000) result.issues.push({ ...issue, row, column, severity });
  }
  for (const issue of table.issues) add(issue.row, -1, 'warning', issue);
  for (let column = 0; column < table.headers.length; column++) {
    const profile: ColumnQuality = { column, name: table.headers[column], empty: 0, valid: 0, invalid: 0, warnings: 0, distinct: 0, duplicates: 0, changed: 0 };
    const rule = selected.get(column);
    const seen = new Set<string>();
    table.rows.forEach((row, index) => {
      const value = row[column], number = table.rowNumbers[index];
      if (!value.trim()) {
        profile.empty++;
        if (rule?.required) add(number, column, 'error', { code: 'REQUIRED', message: 'Обязательное значение отсутствует' });
        return;
      }
      const check = rule?.generator ? validateValue(rule.generator, value, { date }) : undefined;
      const normalized = check?.valid ? check.normalized : value.trim();
      if (check && !check.valid) {
        profile.invalid++;
        for (const issue of check.errors) add(number, column, 'error', issue);
      } else {
        profile.valid++;
        if (normalized !== value) { profile.changed++; result.normalized.rows[index][column] = normalized; }
      }
      if (check?.warnings.length) {
        profile.warnings++;
        for (const issue of check.warnings) add(number, column, 'warning', issue);
      }
      if (seen.has(normalized)) {
        profile.duplicates++;
        if (rule?.unique) add(number, column, 'error', { code: 'DUPLICATE', message: 'Повтор нормализованного значения' });
      } else seen.add(normalized);
    });
    profile.distinct = seen.size;
    result.columns.push(profile);
    result.emptyCells += profile.empty;
  }
  const seenRows = new Set<string>();
  result.normalized.rows.forEach((row, index) => {
    const key = JSON.stringify(row);
    if (seenRows.has(key)) {
      result.duplicateRows++;
      add(table.rowNumbers[index], -1, 'warning', { code: 'DUPLICATE_ROW', message: 'Повтор всей нормализованной строки' });
    } else seenRows.add(key);
  });
  result.errorRows = errors.size;
  result.warningRows = [...warnings].filter((row) => !errors.has(row)).length;
  return result;
}
