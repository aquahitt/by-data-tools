import { hasOwn } from './core/own';
import { mulberry32, pick } from './core/random';
import type { FieldSpec, Issue, ParsedField, Rng, ValidationResult } from './core/types';
import { ADDRESS_SET } from './formats/address';
import { TEST_CARDS, card } from './formats/card';
import { email, isReservedDomain } from './formats/email';
import { ORGANIZATION_SET } from './formats/organization';
import { PERSONA_SET, generatePersona } from './formats/persona';
import type { RecordSet } from './formats/records';
import { TOOLS } from './tools';

declare const __EMBEDDED_VERSION__: string;
declare const __EMBEDDED_COMMIT__: string;
declare const __EMBEDDED_LICENSE__: string;

type DataRecord = Record<string, string>;
type Value = string | DataRecord;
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
const DEFAULT_DATE = '2026-12-09';
const MAX_COUNT = 10_000;

function referenceDate(date: unknown = DEFAULT_DATE): number {
  if (typeof date !== 'string') throw new TypeError('date must be a string (YYYY-MM-DD)');
  if (!/^20\d\d-\d\d-\d\d$/.test(date) || date < '2002-01-01') return NaN;
  const timestamp = Date.parse(date);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date ? timestamp : NaN;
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

const sandboxCards = {
  visa: ['4200000000000000', '4005550000000019', '4111111111111111'],
  mastercard: ['5467929858074128'],
};
const allSandboxCards = [...sandboxCards.visa, ...sandboxCards.mastercard];

const cardField: Field = {
  key: 'scheme', label: 'Платёжная система', kind: 'select', placeholder: '',
  options: [{ value: 'visa', label: 'Visa' }, { value: 'mastercard', label: 'Mastercard' }],
};

function cardResult(params: DataRecord, rng: Rng): Result {
  const scheme = params.scheme || '';
  if (scheme !== '' && scheme !== 'visa' && scheme !== 'mastercard') {
    return fail('scheme', 'Выберите Visa или Mastercard');
  }
  const value = pick(rng, scheme === '' ? allSandboxCards : sandboxCards[scheme]);
  return { ok: true, value, hint: TEST_CARDS[value] };
}

function recordMethods(set: RecordSet, generate: Generator['generate']): Pick<Generator, 'fields' | 'generate' | 'validate' | 'parse'> {
  return {
    fields: set.filters.map(({ key, label, options }) => ({
      key, label, kind: 'select', placeholder: '',
      options: options.map(([value, label]) => ({ value, label })),
    })),
    generate(params, rng, date) {
      const errors: DataRecord = {};
      for (const filter of set.filters) {
        if (params[filter.key] && !filter.options.some(([value]) => value === params[filter.key])) {
          errors[filter.key] = 'Выберите значение из списка';
        }
      }
      return Object.keys(errors).length ? { ok: false, fieldErrors: errors } : generate(params, rng, date);
    },
    validate(value) {
      const row = objectArgument(value, 'value');
      const errors = set.fields.filter(({ key }) =>
        !hasOwn(row, key) || typeof row[key] !== 'string' || (key !== 'flat' && row[key] === ''),
      ).map(({ key, label }) => ({ code: 'FIELD', message: `${key}: ожидается значение поля «${label}»` }));
      return validation(JSON.stringify(row), errors);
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
    if (tool.page) {
      const set = recordSets[tool.page];
      const generate: Generator['generate'] = tool.page === 'persona'
        ? (params, rng, date) => ({
          ok: true,
          value: generatePersona(rng, {
            gender: (params.gender || undefined) as 'M' | 'F' | undefined,
            referenceDate: date,
            generateCard: (random) => pick(random, allSandboxCards),
          }),
        })
        : (params, rng) => ({ ok: true, value: set.generate(rng, params) });
      const id = `${tool.id}.test`;
      entries.set(id, {
        id, title: tool.title, category: tool.category, official: false, notice: set.notice,
        realistic: true, ...recordMethods(set, generate),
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
          fields.splice(0, fields.length, cardField);
          generate = cardResult;
          notice = 'Генератор возвращает только опубликованные тестовые номера bePaid и Assist Belarus.';
        }
        if (format === email) {
          fields[0].options = fields[0].options.filter(({ value }) => isReservedDomain(value));
          generate = (params, rng) => params.domain && !isReservedDomain(params.domain)
            ? fail('domain', 'Используйте резервный домен')
            : email.generate(params, rng);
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

function generate(id: string, params: unknown = {}, options: unknown = {}): Result | { ok: true; value: Value[] } {
  const entry = generator(id);
  const { count, ...fields } = objectArgument(params, 'params');
  const { rng, seed, date } = objectArgument(options, 'opts');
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
  const values: Value[] = [];
  for (let i = 0; i < size; i++) {
    const result = entry.generate(input, random, reference);
    if (!result.ok) return result;
    values.push(result.value);
  }
  return { ok: true, value: values };
}

function validate(id: string, value: unknown, options: unknown = {}): ValidationResult {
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

function list() {
  const generators = [...entries.values()].map((entry) => {
    const { id, title, category, official, notice, realistic, fields } = entry;
    const example = entry.generate({}, mulberry32(1), referenceDate());
    return { id, title, category, official, notice, realistic, fields, examples: example.ok ? [example.value] : [] };
  });
  // Return a copy, including field options, so consumers cannot alter the registry.
  return JSON.parse(JSON.stringify({ version: __EMBEDDED_VERSION__, license: __EMBEDDED_LICENSE__, commit: __EMBEDDED_COMMIT__, generators }));
}

export default {
  version: __EMBEDDED_VERSION__,
  list,
  generate,
  validate,
  parse: (id: string, value: unknown) => generator(id).parse(value),
};
