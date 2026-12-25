/** The host's current calendar date, represented as a UTC midnight timestamp. */
export function localTodayUtc(): number {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

export const DEFAULT_REFERENCE_DATE = '2026-12-09';

export function parseReferenceDate(date: string = DEFAULT_REFERENCE_DATE): number {
  if (!/^20\d\d-\d\d-\d\d$/.test(date) || date < '2002-01-01') return NaN;
  const timestamp = Date.parse(date);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date ? timestamp : NaN;
}

export function requireReferenceDate(date?: string, seed?: number): number {
  if (date === undefined && seed === undefined) return localTodayUtc();
  const timestamp = parseReferenceDate(date);
  if (!Number.isFinite(timestamp)) throw new RangeError('Invalid reference date (YYYY-MM-DD, 2002–2099)');
  return timestamp;
}
