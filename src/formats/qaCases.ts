import type { FormatModule, Issue } from '../core/types';

export interface QaCase {
  kind: string;
  label: string;
  value: string;
  valid: boolean;
  errors: Issue[];
  warnings: Issue[];
}

export function casesFor(format: FormatModule, sample: string, referenceDate?: number): QaCase[] {
  const candidates: [string, string, string][] = [
    ['valid', 'Исходное значение', sample],
    ['empty', 'Пустое значение', ''],
    ['short', 'Удалён последний символ', sample.slice(0, -1)],
    ['long', 'Добавлена цифра', sample + '0'],
    ['character', 'Недопустимый символ', '!' + sample.slice(1)],
    ['whitespace', 'Пробелы вокруг значения', ' ' + sample + ' '],
  ];
  const normalized = format.validate(sample, referenceDate).normalized;
  if (/^[A-Z0-9]+$/.test(normalized)) {
    for (let index = normalized.length - 1; index >= 0; index--) {
      if (!/\d/.test(normalized[index])) continue;
      const changed = normalized.slice(0, index) + ((Number(normalized[index]) + 1) % 10) + normalized.slice(index + 1);
      const result = format.validate(changed, referenceDate);
      if ((result.errors.length === 1 && /^CHECK_DIGIT/.test(result.errors[0].code)) || (result.valid && result.warnings.some((issue) => /^CHECK_DIGIT/.test(issue.code)))) {
        candidates.push(['checksum', 'Нарушена контрольная цифра', changed]);
        break;
      }
    }
    const latin = normalized.match(/[ABCEHKMOPT]/);
    const cyrillic: Record<string, string> = { A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т' };
    if (latin) candidates.push(['cyrillic', 'Кириллический аналог', normalized.replace(latin[0], cyrillic[latin[0]])]);
  }
  return candidates.map(([kind, label, value]) => {
    const { valid, errors, warnings } = format.validate(value, referenceDate);
    return { kind, label, value, valid, errors, warnings };
  });
}

/** Suggest only a unique verified correction of a checksum, preserving the other positions. */
export function proposeChecksumRepair(format: FormatModule, value: string, referenceDate?: number): string | null {
  const { valid, normalized, errors } = format.validate(value, referenceDate);
  if (valid || errors.length !== 1 || !/^CHECK_DIGITS?$/.test(errors[0].code)) return null;
  const position = (errors[0].position ?? normalized.length) - 1;
  const width = errors[0].code === 'CHECK_DIGITS' ? 2 : 1;
  if (position < 0 || position + width > normalized.length) return null;
  const variants = Array.from({ length: 10 ** width }, (_, digit) =>
    normalized.slice(0, position) + String(digit).padStart(width, '0') + normalized.slice(position + width),
  ).filter((candidate) => format.validate(candidate, referenceDate).valid);
  return variants.length === 1 ? variants[0] : null;
}
