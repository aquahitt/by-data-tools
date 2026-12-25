import { DEFAULT_REFERENCE_DATE, parseReferenceDate } from './core/date';
import { DIRECTORY_DATE } from './formats/iban';
import { checkRecord, type RecordKind } from './formats/recordValidation';
import { hasOwn } from './core/own';
import { mulberry32 } from './core/random';
import type { FieldSpec, Issue, ParsedField, Rng, ValidationResult } from './core/types';
import { ADDRESS_SET } from './formats/address';
import { card } from './formats/card';
import { email } from './formats/email';
import { ORGANIZATION_SET } from './formats/organization';
import { PERSONA_SET, generatePersona } from './formats/persona';
import type { RecordSet } from './formats/records';
import { TOOLS } from './tools';

type DataRecord = Record<string, string>;
export type Value = string | DataRecord;
type Result =
  | { ok: true; value: Value; hint?: string; variants?: ParsedField[] }
  | { ok: false; fieldErrors: Record<string, string> };

type Field = Pick<FieldSpec, 'key' | 'label' | 'kind'> & {
  options: NonNullable<FieldSpec['options']>;
  placeholder: string;
};

interface Generator {
  id: string;
  title: string;
  category: string;
  official: boolean;
  notice: string;
  realistic: boolean;
  fields: Field[];
  generate(params: DataRecord, rng: Rng, date: number): Result;
  validate(value: unknown, date: number): ValidationResult;
  parse(value: unknown): ParsedField[] | null;
}

// Part of the seeded API contract. Changing this changes outputs for the same seed.
const DEFAULT_DATE = DEFAULT_REFERENCE_DATE;
const MAX_COUNT = 10_000;

function referenceDate(date: unknown = DEFAULT_DATE): number {
  if (typeof date !== 'string') throw new TypeError('date must be a string (YYYY-MM-DD)');
  return parseReferenceDate(date);
}

function objectArgument(value: unknown, name: string): Record<string, unknown> {
  if (!value || Object.prototype.toString.call(value) !== '[object Object]') {
    throw new TypeError(`${name} must be an object`);
  }
  return value as Record<string, unknown>;
}

function stringArgument(value: unknown): string {
  if (typeof value !== 'string') throw new TypeError('value must be a string');
  return value;
}

function validation(normalized: string, errors: Issue[]): ValidationResult {
  return { valid: errors.length === 0, normalized, errors, warnings: [] };
}

function fail(key: string, message: string): Result {
  return { ok: false, fieldErrors: { [key]: message } };
}

function recordMethods(kind: RecordKind, set: RecordSet, generate: Generator['generate']): Pick<Generator, 'fields' | 'generate' | 'validate' | 'parse'> {
  return {
    fields: set.filters.map(({ key, label, options }) => ({
      key, label, kind: options.length ? 'select' : 'text', placeholder: '',
      options: options.map(([value, label]) => ({ value, label })),
    })),
    generate(params, rng, date) {
      const errors: DataRecord = {};
      for (const filter of set.filters) {
        if (params[filter.key] && filter.options.length && !filter.options.some(([value]) => value === params[filter.key])) {
          errors[filter.key] = 'Выберите значение из списка';
        }
      }
      if (Object.keys(errors).length) return { ok: false, fieldErrors: errors };
      try { return generate(params, rng, date); }
      catch (error) { return fail('profile', error instanceof Error ? error.message : String(error)); }
    },
    validate(value, date) {
      return checkRecord(kind, objectArgument(value, 'value') as DataRecord, date);
    },
    parse(value) {
      const row = objectArgument(value, 'value');
      if (set.fields.some(({ key }) => !hasOwn(row, key) || typeof row[key] !== 'string')) return null;
      return set.fields.map(({ key, label }) => ({ label, value: row[key] as string }));
    },
  };
}

const recordSets = { persona: PERSONA_SET, organization: ORGANIZATION_SET, address: ADDRESS_SET };
const sections = { 'passport-number': 'passport' } as Record<string, string>;
const formats = { card: 'generic', email: 'address' } as Record<string, string>;
const nonRealistic = new Set(['amount.byn', 'card.generic', 'email.address']);
const dateError = 'Дата должна быть в формате YYYY-MM-DD, с 2002-01-01 по 2099-12-31';

function registry(): Map<string, Generator> {
  const entries = new Map<string, Generator>();
  for (const tool of TOOLS) {
    if (tool.page && tool.page !== 'dataset' && tool.page !== 'table') {
      const set = recordSets[tool.page];
      const generate: Generator['generate'] = tool.page === 'persona'
        ? (params, rng, date) => ({
          ok: true,
          value: generatePersona(rng, {
            ...params, gender: (params.gender || undefined) as 'M' | 'F' | undefined,
            referenceDate: date,
          }),
        })
        : (params, rng) => ({ ok: true, value: set.generate(rng, params) });
      const id = `${tool.id}.test`;
      entries.set(id, {
        id, title: tool.title, category: tool.category, official: false, notice: set.notice,
        realistic: true, ...recordMethods(tool.page, set, generate),
      });
    }

    for (const format of tool.formats) {
      const section = sections[tool.id] ?? tool.id;
      const formatIds = tool.id === 'name' ? ['ru', 'be'] : [formats[tool.id] ?? format.id];
      for (const formatId of formatIds) {
        const id = `${section}.${formatId}`;
        const fields: Field[] = format.fields.map((field) => ({
          key: field.key, label: field.label, kind: field.kind, options: field.options ?? [],
          placeholder: section === 'vin' && field.key === 'year' ? DEFAULT_DATE.slice(0, 4) : field.placeholder ?? '',
        }));
        let generate: Generator['generate'] = (params, rng, date) => format.generate(params, rng, date);
        let notice = format.notice ?? '';
        if (format === card) {
          notice = 'Генератор возвращает только опубликованные тестовые номера bePaid и Assist Belarus.';
        }
        if (format === email) {
          notice = 'Генератор использует только резервные домены.';
        }
        if (tool.id === 'name') {
          const label = formatId === 'ru' ? 'Русский' : 'Белорусский';
          fields.push({
            key: 'language', label: 'Язык', kind: 'select', placeholder: '',
            options: [{ value: formatId, label }],
          });
          generate = (params, rng) => {
            if (params.language && params.language !== formatId) return fail('language', `Для этого генератора укажите ${formatId}`);
            const result = format.generate(params, rng);
            if (result.ok && formatId === 'be') return { ...result, value: result.variants!.find(({ label }) => label === 'BY')!.value };
            return result;
          };
        }

        entries.set(id, {
          id, category: tool.category, title: tool.id === 'name' ? `ФИО (${formatId})` : format.title,
          official: format.official, notice, realistic: !nonRealistic.has(id), fields, generate,
          validate: (value, date) => format.validate(stringArgument(value), date),
          parse: (value) => format.parse(stringArgument(value)),
        });
      }
    }
  }
  return entries;
}

const entries = registry();

function generator(id: string): Generator {
  if (typeof id !== 'string') throw new TypeError('id must be a string');
  const entry = entries.get(id);
  if (!entry) throw new RangeError(`Unknown generator "${id}"`);
  return entry;
}

export function generateValue(id: string, params: unknown = {}, options: unknown = {}): Result | { ok: true; value: Value[] } {
  const entry = generator(id);
  const { count, ...fields } = objectArgument(params, 'params');
  const { rng, seed, date, unique } = objectArgument(options, 'opts');
  if (rng !== undefined && typeof rng !== 'function') throw new TypeError('opts.rng must be a function');
  if (seed !== undefined && (typeof seed !== 'number' || !Number.isFinite(seed))) {
    throw new TypeError('opts.seed must be a finite number');
  }
  const reference = referenceDate(date);
  if (!Number.isFinite(reference)) return fail('date', dateError);
  const input: DataRecord = Object.create(null);
  for (const [key, value] of Object.entries(fields)) {
    if (typeof value !== 'string' && (typeof value !== 'number' || !Number.isFinite(value))) {
      throw new TypeError(`params.${key} must be a string or finite number`);
    }
    if (!entry.fields.some((field) => field.key === key)) return fail(key, 'Неизвестный параметр');
    input[key] = String(value).trim();
  }
  const random = (rng as Rng | undefined) ?? (seed === undefined ? Math.random : mulberry32(seed));
  if (count === undefined) return entry.generate(input, random, reference);
  if (typeof count !== 'number' && typeof count !== 'string') throw new TypeError('params.count must be a number or numeric string');
  const size = Number(count);
  if (!Number.isInteger(size) || size < 1 || size > MAX_COUNT) return fail('count', `Количество от 1 до ${MAX_COUNT}`);
  if (unique !== undefined && typeof unique !== 'boolean') throw new TypeError('opts.unique must be a boolean');
  const values: Value[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  while (values.length < size) {
    const result = entry.generate(input, random, reference);
    if (!result.ok) return result;
    if (unique) {
      const key = typeof result.value === 'string' ? result.value : result.value.personalNumber ?? result.value.unp ?? result.value.full;
      if (seen.has(key)) {
        if (++duplicates > Math.max(100, size * 20)) return fail('count', 'Невозможно создать столько уникальных значений');
        continue;
      }
      seen.add(key);
    }
    values.push(result.value);
  }
  return { ok: true, value: values };
}

export function validateValue(id: string, value: unknown, options: unknown = {}): ValidationResult {
  const entry = generator(id);
  const date = referenceDate(objectArgument(options, 'opts').date);
  if (!Number.isFinite(date)) return validation('', [{ code: 'DATE', message: dateError }]);
  if (!Array.isArray(value)) return entry.validate(value, date);
  if (value.length === 0) return validation('[]', [{ code: 'EMPTY', message: 'Список пустой' }]);
  const results = value.map((item) => entry.validate(item, date));
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  for (const [index, result] of results.entries()) {
    for (const issue of result.errors) errors.push({ ...issue, message: `[${index}] ${issue.message}` });
    for (const issue of result.warnings) warnings.push({ ...issue, message: `[${index}] ${issue.message}` });
  }
  return { ...validation(JSON.stringify(results.map((result) => result.normalized)), errors), warnings };
}

export function listGenerators() {
  const generators = [...entries.values()].map((entry) => {
    const { id, title, category, official, notice, realistic, fields } = entry;
    const example = entry.generate({}, mulberry32(1), referenceDate());
    const level = entry.id.endsWith('.test') ? 'consistency' : official ? 'normative' : 'format';
    const directoryDate = ['iban.by', 'bic.bic'].includes(id) ? DIRECTORY_DATE : null;
    return { id, title, category, official, notice, realistic, fields, verification: { level, directoryDate, source: 'https://github.com/aquahitt/by-data-tools#справочник-форматов' }, examples: example.ok ? [example.value] : [] };
  });
  // Return a copy, including field options, so consumers cannot alter the registry.
  return JSON.parse(JSON.stringify(generators)) as GeneratorManifest[];
}

export interface GeneratorManifest {
  id: string; title: string; category: string; official: boolean; notice: string; realistic: boolean;
  fields: Field[]; examples: Value[];
  verification: { level: string; directoryDate: string | null; source: string };
}

export function parseValue(id: string, value: unknown): ParsedField[] | null {
  return generator(id).parse(value);
}
