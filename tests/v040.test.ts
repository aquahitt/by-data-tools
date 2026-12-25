import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { analyzeTable, parseDelimited, pseudonymizeTable, tableCsv } from '../src/lib';

describe('table quality', () => {
  it('parses quoted CSV, leading zeroes, BOM, embedded newlines and ragged rows', () => {
    const result = parseDelimited('\uFEFFid;name;note\r\n001;"Иванов; Иван";"a\nb"\r\n002;Петров\r\n');
    expect(result.headers).toEqual(['id', 'name', 'note']);
    expect(result.rows).toEqual([['001', 'Иванов; Иван', 'a\nb'], ['002', 'Петров', '']]);
    expect(result.issues).toHaveLength(1);
    expect(result.rowNumbers).toEqual([2, 3]);
  });

  it('rejects invalid quoting and profiles complete duplicate rows', () => {
    expect(() => parseDelimited('id;name\n1;"unclosed')).toThrow(/кавычки/);
    const report = analyzeTable(parseDelimited('ID;Name\n001;Иван\n001;Иван\n002;'), []);
    expect(report.duplicateRows).toBe(1);
    expect(report.emptyCells).toBe(1);
    expect(report.issues.some((issue) => issue.code === 'DUPLICATE_ROW' && issue.row === 3)).toBe(true);
  });

  it('finds blanks, normalized duplicates, invalid formats and preserves row numbers', () => {
    const table = parseDelimited('phone;unp\n+375291234567;500273577\n+375 29 123-45-67;bad\n;500273577');
    const report = analyzeTable(table, [{ column: 0, generator: 'phone.mobile', required: true, unique: true }, { column: 1, generator: 'unp.organization' }]);
    expect(report.columns[0]).toMatchObject({ empty: 1, duplicates: 1, invalid: 0 });
    expect(report.issues.some((issue) => issue.code === 'REQUIRED' && issue.row === 4)).toBe(true);
    expect(report.issues.some((issue) => issue.column === 1 && issue.row === 3)).toBe(true);
    expect(report.normalized.rows[1][0]).toBe('+375291234567');
  });
});

describe('keyed pseudonymization', () => {
  const key = '0123456789abcdef'.repeat(4);
  const table = parseDelimited('id;other;name;secret\n001;001;Иван;secret1\n002;002;Пётр;secret2\n001;001;Иван;secret3');
  it('preserves joins with keyed tokens, drops unconfigured columns and changes with the key', () => {
    const rules = [{ column: 0, mode: 'token' as const, namespace: 'customer' }, { column: 1, mode: 'token' as const, namespace: 'customer' }];
    const result = pseudonymizeTable(table, rules, { key });
    expect(result.headers).toEqual(['id', 'other']);
    expect(result.rows[0][0]).toBe(result.rows[0][1]);
    expect(result.rows[0][0]).toBe(result.rows[2][0]);
    expect(result.rows[1][0]).not.toBe(result.rows[0][0]);
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(pseudonymizeTable(table, rules, { key })).toEqual(result);
    expect(pseudonymizeTable(table, rules, { key: 'abcdef0123456789'.repeat(4) })).not.toEqual(result);
  });
  it('matches standard HMAC-SHA-256 and supports normalized input', () => {
    const t = parseDelimited('phone\n+375291234567\n+375 29 123-45-67');
    const result = pseudonymizeTable(t, [{ column: 0, mode: 'token', generator: 'phone.mobile', namespace: 'phone' }], { key });
    const message = JSON.stringify(['by-data-tools/pseudonym/v1', 'phone', 'token', 'phone.mobile', '+375291234567']);
    const expected = 'p_' + createHmac('sha256', Buffer.from(key, 'hex')).update(message).digest('hex').slice(0, 32);
    expect(result.rows).toEqual([[expected], [expected]]);
    expect(() => pseudonymizeTable(t, [{ column: 0, mode: 'token' }], { key: 'weak' })).toThrow();
    expect(() => pseudonymizeTable(t, [], { key })).toThrow();
  });

  it('refuses conflicting synthetic joins and matches UTF-8 HMAC', () => {
    const result = pseudonymizeTable(table, [{ column: 2, mode: 'token', namespace: 'name' }], { key });
    const message = JSON.stringify(['by-data-tools/pseudonym/v1', 'name', 'token', '', 'Иван']);
    expect(result.rows[0][0]).toBe('p_' + createHmac('sha256', Buffer.from(key, 'hex')).update(message).digest('hex').slice(0, 32));
    const cards = parseDelimited('id\na\nb\nc\nd\ne');
    expect(() => pseudonymizeTable(cards, [{ column: 0, mode: 'replace', generator: 'card.generic' }], { key })).toThrow(/Коллизия/);
    expect(() => pseudonymizeTable(table, [{ column: 0, mode: 'token', namespace: 'same' }, { column: 1, mode: 'replace', namespace: 'same', generator: 'unp.organization' }], { key })).toThrow(/Связанные/);
  });

  it('replaces by valid generators and masks explicitly', () => {
    const result = pseudonymizeTable(table, [{ column: 0, mode: 'replace', generator: 'unp.organization' }, { column: 2, mode: 'mask' }], { key });
    expect(result.rows[0][0]).toMatch(/^\d{9}$/);
    expect(result.rows[0][0]).toBe(result.rows[2][0]);
    expect(result.rows[0][1]).toBe('***');
    expect(tableCsv(result)).not.toContain('Иван');
  });
});
