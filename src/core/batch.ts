/** Generate a bounded list. A duplicate budget prevents hangs for fixed or small domains. */
export function batch<T>(count: number, generate: () => T, key?: (value: T) => string): T[] {
  if (!Number.isInteger(count) || count < 0 || count > 10_000) throw new RangeError('Count must be between 0 and 10000');
  const values: T[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  while (values.length < count) {
    const value = generate();
    if (key) {
      const id = key(value);
      if (seen.has(id)) {
        if (++duplicates > Math.max(100, count * 20)) throw new Error('Cannot generate enough unique values');
        continue;
      }
      seen.add(id);
    }
    values.push(value);
  }
  return values;
}
