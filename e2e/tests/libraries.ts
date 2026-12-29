import { expect, Page } from '@playwright/test';

/** Text that only the code of the library itself has. */
const CODE = {
  pdfmake: 'PDFKit',
  'pdf-lib': 'github.com/Hopding/pdf-lib',
  xlsx: 'Text length must not exceed 32767 characters',
  jszip: "Can't find end of central directory",
};

/**
 * Watches from now on for scripts holding large libraries, told by their code: file names differ with how the
 * dev server bundles. The returned function resolves to the libraries loaded so far.
 */
export function watchLibraries(page: Page) {
  const scripts: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.request().resourceType() !== 'script') return;
    scripts.push(response.text());
  });
  return async () => {
    const loaded = await Promise.all(scripts);
    // Or finding no library would prove nothing.
    expect(loaded).not.toEqual([]);
    return Object.entries(CODE)
      .filter(([, text]) => loaded.some((code) => code.includes(text)))
      .map(([library]) => library);
  };
}
