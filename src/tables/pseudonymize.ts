import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { generateValue, listGenerators, validateValue } from '../generatorApi';
import { parseReferenceDate } from '../core/date';
import type { Rng } from '../core/types';
import { assertTable, type Table } from './table';

export type RedactionMode = 'drop' | 'keep' | 'mask' | 'token' | 'replace';
export interface RedactionRule {
  column: number;
  mode: RedactionMode;
  namespace?: string;
  generator?: string;
}
export interface RedactionOptions { key: string; date?: string }

/** Input is a random 256-bit key encoded in hexadecimal, never part of the exported table. */
function keyBytes(key: string): Uint8Array {
  if (!/^[0-9a-f]{64}$/i.test(key)) throw new Error('Ключ должен содержать 64 шестнадцатеричных символа');
  return Uint8Array.from(key.match(/../g)!.map((pair) => parseInt(pair, 16)));
}

/** UTF-8 without requiring a browser or Node.js global. */
function utf8(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const char of text) {
    const point = char.codePointAt(0)!;
    if (point < 0x80) bytes.push(point);
    else if (point < 0x800) bytes.push(0xc0 | (point >> 6), 0x80 | (point & 63));
    else if (point < 0x10000) bytes.push(0xe0 | (point >> 12), 0x80 | ((point >> 6) & 63), 0x80 | (point & 63));
    else bytes.push(0xf0 | (point >> 18), 0x80 | ((point >> 12) & 63), 0x80 | ((point >> 6) & 63), 0x80 | (point & 63));
  }
  return Uint8Array.from(bytes);
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function keyedRandom(key: Uint8Array, message: string): Rng {
  let block = new Uint8Array(0);
  let counter = 0, index = 0;
  return () => {
    if (index >= block.length) {
      block = hmac(sha256, key, utf8(JSON.stringify([message, counter++])));
      index = 0;
    }
    const value = new DataView(block.buffer, block.byteOffset + index, 4).getUint32(0);
    index += 4;
    return value / 4294967296;
  };
}

export function pseudonymizeTable(table: Table, rules: RedactionRule[], options: RedactionOptions): Table {
  assertTable(table);
  if (!Number.isFinite(parseReferenceDate(options.date))) throw new Error('Некорректная опорная дата');
  const key = keyBytes(options.key);
  const formats = new Set(listGenerators().filter((entry) => typeof entry.examples[0] === 'string').map((entry) => entry.id));
  const selected = new Map<number, RedactionRule>();
  const namespaces = new Map<string, string>();
  for (const rule of rules) {
    if (!Number.isInteger(rule.column) || rule.column < 0 || rule.column >= table.headers.length || selected.has(rule.column)) throw new Error('Некорректный или повторяющийся столбец');
    if (!['drop', 'keep', 'mask', 'token', 'replace'].includes(rule.mode)) throw new Error('Неизвестный режим');
    if (rule.generator && !formats.has(rule.generator)) throw new Error('Неизвестный формат');
    if (rule.mode === 'replace' && !rule.generator) throw new Error('Выберите генератор замены');
    if (rule.mode === 'replace' || rule.mode === 'token') {
      const namespace = rule.namespace || `column:${rule.column}`;
      const signature = JSON.stringify([rule.mode, rule.generator ?? '']);
      if (namespaces.has(namespace) && namespaces.get(namespace) !== signature) throw new Error('Связанные столбцы должны использовать одинаковый режим и формат');
      namespaces.set(namespace, signature);
    }
    selected.set(rule.column, rule);
  }
  const active = [...selected.values()].filter((rule) => rule.mode !== 'drop').sort((a, b) => a.column - b.column);
  if (!active.length) throw new Error('Выберите хотя бы один столбец для экспорта');
  const cache = new Map<string, string>();
  const owners = new Map<string, string>();
  const rows = table.rows.map((row) => active.map((rule) => {
    const input = row[rule.column];
    if (rule.mode === 'keep' || !input.trim()) return input.trim() ? input : '';
    if (rule.mode === 'mask') return '***';
    const checked = rule.generator ? validateValue(rule.generator, input, { date: options.date }) : undefined;
    const normalized = checked?.valid ? checked.normalized : input;
    const namespace = rule.namespace || `column:${rule.column}`;
    const message = JSON.stringify(['by-data-tools/pseudonym/v1', namespace, rule.mode, rule.generator ?? '', normalized]);
    if (cache.has(message)) return cache.get(message)!;
    let output: string;
    if (rule.mode === 'token') output = 'p_' + hex(hmac(sha256, key, utf8(message)).slice(0, 16));
    else {
      const rng = keyedRandom(key, message);
      const generator = rule.generator!;
      let generated = '';
      for (let attempt = 0; attempt < 20; attempt++) {
        const result = generateValue(generator, {}, { rng, date: options.date });
        if (!result.ok || typeof result.value !== 'string') throw new Error('Не удалось создать синтетическое значение');
        if (result.value !== normalized && result.value !== input) { generated = result.value; break; }
      }
      if (!generated) throw new Error('Замена совпадает с исходным значением');
      output = generated;
    }
    const ownerKey = JSON.stringify([namespace, output]);
    const owner = owners.get(ownerKey);
    if (owner && owner !== message) throw new Error('Коллизия синтетических значений: используйте HMAC-токены или другой формат');
    owners.set(ownerKey, message);
    cache.set(message, output);
    return output;
  }));
  return { headers: active.map((rule) => table.headers[rule.column]), rows, rowNumbers: [...table.rowNumbers], issues: [] };
}
