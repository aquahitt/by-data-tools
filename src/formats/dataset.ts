import { csvCell } from '../core/csv';
import { parseReferenceDate } from '../core/date';
import { mulberry32 } from '../core/random';
import type { Rng } from '../core/types';
import { generateValue, type Value } from '../generatorApi';

export type DatasetValue = Value | number | boolean | null;
export interface DatasetColumn {
  key: string;
  generator?: string;
  value?: DatasetValue;
  params?: Record<string, string | number>;
  unique?: boolean;
  /** Several projections with the same group share one generated record. */
  group?: string;
  field?: string;
}
export type DatasetRow = Record<string, DatasetValue>;
export interface DatasetOptions { count?: number; seed?: number; date?: string; rng?: Rng }

export function generateDataset(schema: DatasetColumn[], options: DatasetOptions = {}): DatasetRow[] {
  if (!Array.isArray(schema) || schema.length < 1 || schema.length > 100) throw new Error('Schema must contain 1–100 columns');
  const count = options.count ?? 1;
  if (!Number.isInteger(count) || count < 1 || count > 1000) throw new Error('Count must be 1–1000');
  if (!Number.isFinite(parseReferenceDate(options.date))) throw new Error('Invalid reference date');
  const keys = new Set<string>();
  const groups = new Map<string, string>();
  for (const column of schema) {
    if (!column || typeof column.key !== 'string' || !column.key.trim() || keys.has(column.key)) throw new Error('Invalid or duplicate column key');
    keys.add(column.key);
    if ((typeof column.generator === 'string') === (column.value !== undefined)) throw new Error('Supply exactly one generator or fixed value: ' + column.key);
    if (column.params && (typeof column.params !== 'object' || Array.isArray(column.params) || 'count' in column.params)) throw new Error('Invalid generator parameters: ' + column.key);
    if (column.unique && column.value !== undefined && count > 1) throw new Error('Fixed values cannot be unique: ' + column.key);
    if (column.group) {
      if (!column.generator) throw new Error('Group requires a generator');
      const signature = JSON.stringify([column.generator, column.params ?? {}]);
      if (groups.has(column.group) && groups.get(column.group) !== signature) throw new Error('Group generators and parameters must match: ' + column.group);
      groups.set(column.group, signature);
    }
  }
  const rng = options.rng ?? (options.seed === undefined ? Math.random : mulberry32(options.seed));
  const seen = new Map(schema.filter((c) => c.unique).map((c) => [c.key, new Set<string>()]));
  const rows: DatasetRow[] = [];
  let duplicates = 0;
  while (rows.length < count) {
    const generated = new Map<string, Value>();
    const row: DatasetRow = Object.create(null);
    for (const column of schema) {
      if (column.generator === undefined) {
        row[column.key] = column.value!;
        continue;
      }
      let value = column.group ? generated.get(column.group) : undefined;
      if (value === undefined) {
        const result = generateValue(column.generator, column.params ?? {}, { rng, date: options.date });
        if (!result.ok) throw new Error(column.key + ': ' + Object.values(result.fieldErrors).join('; '));
        if (Array.isArray(result.value)) throw new Error('Use one value per column');
        value = result.value;
        if (column.group) generated.set(column.group, value);
      }
      if (column.field) {
        if (typeof value !== 'object' || typeof value[column.field] !== 'string') throw new Error('Unknown record field: ' + column.field);
        row[column.key] = value[column.field];
      } else row[column.key] = value;
    }
    if ([...seen].some(([key, values]) => values.has(JSON.stringify(row[key])))) {
      if (++duplicates > Math.max(100, count * 20)) throw new Error('Cannot generate enough unique rows');
      continue;
    }
    for (const [key, values] of seen) values.add(JSON.stringify(row[key]));
    rows.push(row);
  }
  return rows;
}

export function datasetCsv(schema: DatasetColumn[], rows: DatasetRow[]): string {
  const cell = (value: DatasetValue): string => csvCell(typeof value === 'string' ? value : JSON.stringify(value));
  return [schema.map((column) => csvCell(column.key)).join(';'), ...rows.map((row) => schema.map((column) => cell(row[column.key])).join(';'))].join('\r\n');
}
