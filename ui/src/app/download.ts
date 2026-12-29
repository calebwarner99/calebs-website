export function download(file: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  // Some browsers are still reading the file after the click.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
