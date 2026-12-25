/** Excel treats formula-like input as executable formulas even in quoted CSV cells. */
export function csvCell(value: string): string {
  const text = /^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(value) || /^[\t\r\n]/.test(value)
    ? '\t' + value : value;
  return '"' + text.replace(/"/g, '""') + '"';
}
