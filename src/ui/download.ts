/** A user-triggered download of a local, in-memory file. */
export function downloadDataset(blob: Blob, extension: 'xlsx' | 'json' | 'csv'): void {
  const localUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = localUrl;
  link.download = 'by-data-tools.' + extension;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(localUrl), 1000);
}
