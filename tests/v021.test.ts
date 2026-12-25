import { describe, expect, it } from 'vitest';
import { generate, generateMany, generateRecords, validateRecord } from '../src/lib';
import { TEST_CARDS } from '../src/formats/card';
import { bulkCsv } from '../src/ui/bulkPanel';

describe('safe and reproducible data', () => {
  it('uses only published sandbox cards across the package and records', () => {
    for (const card of generateMany('card', 100, { seed: 42 })) expect(card in TEST_CARDS).toBe(true);
    for (const person of generateRecords('persona', { count: 30, seed: 42 })) expect(person.card in TEST_CARDS).toBe(true);
    expect(() => generate('email', { fields: { domain: 'gmail.com' } })).toThrow();
  });

  it('accepts reference dates and detects inconsistent records', () => {
    const options = { seed: 42, date: '2030-01-01' };
    const [person] = generateRecords('persona', options);
    expect(validateRecord('persona', person, options).valid).toBe(true);
    expect(validateRecord('persona', { ...person, birthDate: '01.01.1900' }, options).valid).toBe(false);
    expect(validateRecord('persona', { ...person, email: 'broken' }, options).valid).toBe(false);
    expect(generateRecords('persona', options)).toEqual([person]);
    expect(() => generateRecords('persona', { date: '2030-02-29' })).toThrow();
  });

  it('validates generated records across regions and detects organization mismatches', () => {
    for (const kind of ['persona', 'organization', 'address'] as const) {
      for (const row of generateRecords(kind, { count: 100, seed: 7 })) {
        expect(validateRecord(kind, row, { date: '2026-12-09' }).errors).toEqual([]);
      }
    }
    const [org] = generateRecords('organization', { seed: 7 });
    expect(validateRecord('organization', { ...org, bic: 'WRONG' }).valid).toBe(false);
  });

  it('supports bounded unique generation', () => {
    const values = generateMany('unp', 100, { seed: 3, unique: true });
    expect(new Set(values).size).toBe(100);
    expect(() => generateMany('card', 5, { seed: 42, unique: true })).toThrow(/unique/i);
  });

  it('exports dangerous input as spreadsheet text', () => {
    const csv = bulkCsv([{ line: 1, input: '=1+1', status: 'error', message: '' }]);
    expect(csv).toContain('"\t=1+1"');
  });
});
