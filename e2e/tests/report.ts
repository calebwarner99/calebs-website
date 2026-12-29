import { readFile } from 'node:fs/promises';
import { Page } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export const LETTER = { width: 612, height: 792 };

/** Generates the Report and reads it back as an Owner's PDF viewer would. */
export async function generate(page: Page) {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Generate Report' }).click();
  const download = await downloading;
  const report = await getDocument({
    data: new Uint8Array(await readFile(await download.path())),
    // Font names, for one.
    fontExtraProperties: true,
  }).promise;
  const pages = [];
  for (let number = 1; number <= report.numPages; number++) {
    const pdfPage = await report.getPage(number);
    const { width, height } = pdfPage.getViewport({ scale: 1 });
    // Loads the fonts, so that their names can be read.
    await pdfPage.getOperatorList();
    const items = (await pdfPage.getTextContent()).items.filter((item) => 'str' in item);
    pages.push({
      size: { width, height },
      pdfPage,
      rightEdge: Math.max(...items.map((item) => item.transform[4] + item.width)),
      lines: items
        .map(({ str, hasEOL }) => str + (hasEOL ? '\n' : ''))
        .join('')
        .split('\n'),
      fontOf: (text: string): string => {
        const { fontName } = items.find(({ str }) => str.includes(text))!;
        return pdfPage.commonObjs.get(fontName).name;
      },
    });
  }
  return { filename: download.suggestedFilename(), pages, report };
}
