import { describe, expect, it } from 'vitest';
import { generateCases, generateDataset, generateRecords, validateRecord } from '../src/lib';
import { validate } from '../src/lib';
import { proposeChecksumRepair } from '../src/formats/qaCases';
import { ibanBy } from '../src/formats/iban';
import { datasetXlsx } from '../src/ui/xlsx';

describe('QA workflows', () => {
  it('proposes only verified checksum repairs', () => {
    expect(proposeChecksumRepair(ibanBy, 'BY00BLBB30137753158928775643')).toBe('BY15BLBB30137753158928775643');
    expect(proposeChecksumRepair(ibanBy, 'bad')).toBeNull();
  });

  it('generates an XLSX with inline text rather than formulas', () => {
    const file = datasetXlsx([{ key: 'id', value: '=1+1' }], [{ id: '=1+1' }]);
    expect(new DataView(file.buffer).getUint32(0, true)).toBe(0x04034b50);
    expect(new TextDecoder().decode(file)).toContain('<c t="inlineStr"><is><t xml:space="preserve">=1+1</t></is></c>');
  });

  it('reports actual validation outcomes for negative cases', () => {
    const cases = generateCases('unp', { seed: 42 });
    expect(cases.some((item) => item.kind === 'checksum' && !item.valid)).toBe(true);
    expect(cases.some((item) => item.kind === 'empty' && !item.valid)).toBe(true);
    for (const item of cases) expect(validate('unp', item.value, { format: 'organization' }).valid).toBe(item.valid);
  });

  it('builds repeatable datasets with aliases, fixed values and unique identifiers', () => {
    const schema = [
      { key: 'customerId', generator: 'personal-number.modern', unique: true },
      { key: 'region', value: 'BY' },
      { key: 'phone', generator: 'phone.mobile' },
    ];
    const rows = generateDataset(schema, { count: 100, seed: 42 });
    expect(rows).toHaveLength(100);
    expect(new Set(rows.map((r) => r.customerId)).size).toBe(100);
    expect(rows.every((r) => r.region === 'BY')).toBe(true);
    expect(generateDataset(schema, { count: 100, seed: 42 })).toEqual(rows);
    expect(() => generateDataset([{ key: 'x', value: 'a' }, { key: 'x', value: 'b' }])).toThrow();
  });

  it('shares record fields between columns', () => {
    const schema = [
      { key: 'birth', generator: 'persona.test', group: 'person', field: 'birthDate' },
      { key: 'person', generator: 'persona.test', group: 'person' },
    ];
    for (const row of generateDataset(schema, { count: 10, seed: 42 })) {
      expect(row.birth).toBe((row.person as Record<string, string>).birthDate);
    }
  });

  it('generates profiles with chosen dates and document formats', () => {
    const [person] = generateRecords('persona', {
      seed: 42, date: '2026-12-09',
      filters: { birthDate: '01.01.2012', region: 'г. Минск', documentType: 'id-card', numberFormat: 'modern' },
    });
    expect(person.birthDate).toBe('01.01.2012');
    expect(person.region).toBe('г. Минск');
    expect(person.documentType).toBe('id-card');
    expect(person.personalNumber).toMatch(/^7/);
    expect(validateRecord('persona', person, { date: '2026-12-09' }).valid).toBe(true);
  });
});
