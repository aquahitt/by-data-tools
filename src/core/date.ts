/** The host's current calendar date, represented as a UTC midnight timestamp. */
export function localTodayUtc(): number {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}
