import { expect, Locator, Page, test } from '@playwright/test';
import { generate, LETTER } from './report.js';
import { pdf } from './sample-files.js';

/**
 * Watches from now on for scripts holding the PDF libraries, told by their code: file names differ
 * with how the dev server bundles. The returned function resolves to the libraries loaded so far.
 */
function watchPdfLibraries(page: Page) {
  const scripts: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.request().resourceType() !== 'script') return;
    scripts.push(response.text());
  });
  return async () => {
    const loaded = await Promise.all(scripts);
    // Or finding no library would prove nothing.
    expect(loaded).not.toEqual([]);
    // Text that only the code of the library itself has.
    return Object.entries({ pdfmake: 'PDFKit', 'pdf-lib': 'github.com/Hopding/pdf-lib' })
      .filter(([, text]) => loaded.some((code) => code.includes(text)))
      .map(([library]) => library);
  };
}

const row = (page: Page, name: string) => page.getByRole('group', { name });

test('downloads the Report, keeping everything on the device', async ({ page }) => {
  const pdfLibraries = watchPdfLibraries(page);
  await page.goto('/vehicle');
  await page.waitForLoadState('networkidle');
  const requests: string[] = [];
  page.on('request', (request) => {
    // Files of the Site: the PDF libraries and fonts.
    expect(request.method()).toBe('GET');
    if (!request.url().startsWith('blob:')) {
      expect(new URL(request.url()).origin).toBe(new URL(page.url()).origin);
    }
    requests.push(request.url());
  });

  await page.getByLabel('Maintenance date', { exact: true }).fill('2026-01-31');
  await page.getByLabel('Odometer').fill('12345');
  await page.getByLabel('Name', { exact: true }).fill('Sample Owner');
  await page.getByLabel('Address line 1').fill('1 Example Street');
  await page.getByLabel('Make').fill('Sample Make');
  await page.getByLabel('VIN').fill('SAMPLEVIN');
  await row(page, 'Service 1').getByLabel('Service description').fill('Oil change\nand filter');
  await row(page, 'Part 1').getByLabel('Part name/detail').fill('Oil');
  await row(page, 'Part 1').getByLabel('Quantity').fill('1.5');
  await row(page, 'Part 1').getByLabel('Unit cost ($)').fill('10.01');
  await page.locator('section', { hasText: 'Total parts cost' }).getByText('Add another').click();
  await row(page, 'Part 2').getByLabel('Notes').fill('No charge');
  await page.getByLabel('Signature text').fill('Sample Signature');
  await page.getByLabel('Signature date', { exact: true }).fill('2026-02-01');
  await page.getByLabel('Choose files').setInputFiles({
    name: 'example.pdf',
    mimeType: 'application/pdf',
    buffer: pdf([{}]),
  });
  await expect(page.getByRole('button', { name: 'Remove example.pdf' })).toBeVisible();
  expect(await pdfLibraries()).toEqual([]);

  const { filename, pages } = await generate(page);

  expect(filename).toBe('2026-01-31 Maintenance Record.pdf');
  expect(pages).toHaveLength(2);
  expect(pages[0].size).toEqual(LETTER);
  const lines = pages[0].lines.filter((line) => line.trim());
  expect(lines).toEqual([
    'Vehicle Maintenance Report',
    'Sample Owner',
    '1 Example Street',
    '01/31/2026',
    'Sample Make',
    'Odometer: 12345',
    'License plate:',
    'VIN: SAMPLEVIN',
    'Services',
    'Service description Notes',
    'Oil change',
    'and filter',
    'Parts',
    'Part name/detail Notes Quantity Unit cost Line total',
    'Oil 1.5 $10.01 $15.02',
    'No charge $0.00',
    'Total parts cost $15.02',
    'I, Sample Owner, attest that I performed the above maintenance on the date listed.',
    'Signature: Sample Signature Date: 02/01/2026',
  ]);
  expect(pages[0].fontOf('Sample Signature')).toContain('DancingScript');

  expect(await pdfLibraries()).toEqual(['pdfmake', 'pdf-lib']);
  expect(requests.filter((url) => /sample|12345|example/i.test(url))).toEqual([]);
  expect(await page.context().storageState()).toEqual({
    cookies: [],
    origins: [],
  });
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

test('adds taxes to the Parts cost', async ({ page }) => {
  await page.goto('/vehicle');
  await row(page, 'Part 1').getByLabel('Part name/detail').fill('Oil');
  await row(page, 'Part 1').getByLabel('Quantity').fill('2');
  await row(page, 'Part 1').getByLabel('Unit cost ($)').fill('50');
  await page.getByRole('button', { name: 'Add taxes' }).click();
  const rate = page.getByLabel('Tax rate (%)');
  await expect(rate).toBeFocused();
  await rate.fill('8.875');

  const totals = async () => {
    const { lines } = (await generate(page)).pages[0];
    const printed = lines.filter((line) => line.trim());
    const statement = printed.findIndex((line) => line.startsWith('I, '));
    return printed.slice(printed.indexOf('Oil 2 $50.00 $100.00') + 1, statement);
  };
  expect(await totals()).toEqual(['Subtotal $100.00', 'Tax (8.875%) $8.88', 'Total $108.88']);

  await rate.fill('');
  expect(await totals()).toEqual(['Subtotal $100.00', 'Tax (0%) $0.00', 'Total $100.00']);

  await row(page, 'Taxes').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('button', { name: 'Add taxes' })).toBeFocused();
  expect(await totals()).toEqual(['Total parts cost $100.00']);
});

test('leaves out what is empty and prints a line for a blank name', async ({ page }) => {
  await page.goto('/vehicle');
  await page.getByLabel('Maintenance date', { exact: true }).fill('2026-01-31');
  await page.getByLabel('Signature date', { exact: true }).fill('');
  // Without Parts there is nothing to tax.
  await page.getByRole('button', { name: 'Add taxes' }).click();
  await page.getByLabel('Tax rate (%)').fill('5');

  const { pages } = await generate(page);

  const text = pages[0].lines.join('\n');
  expect(text).toContain('I, ______________________________, attest that I performed');
  expect(text).not.toMatch(/Services|Parts|Total|Tax/);
});

test('keeps long unbroken text on the page', async ({ page }) => {
  await page.goto('/vehicle');
  const long = 'x'.repeat(200);
  await page.getByLabel('Name', { exact: true }).fill(long);
  await page.getByLabel('VIN').fill(long);
  await row(page, 'Service 1').getByLabel('Service description').fill(long);
  await row(page, 'Part 1').getByLabel('Notes').fill(long);
  await row(page, 'Part 1').getByLabel('Quantity').fill('9'.repeat(40));
  await page.getByRole('button', { name: 'Add taxes' }).click();
  await page.getByLabel('Tax rate (%)').fill('9'.repeat(200));
  await page.getByLabel('Signature text').fill(long);

  const { pages } = await generate(page);

  for (const { rightEdge } of pages) expect(rightEdge).toBeLessThan(LETTER.width - 39);
});

test('wraps long numbers on a phone instead of scrolling sideways', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/vehicle');
  await row(page, 'Part 1').getByLabel('Quantity').fill('9'.repeat(60));
  await row(page, 'Part 1').getByLabel('Unit cost ($)').fill('1');
  await page.getByRole('button', { name: 'Add taxes' }).click();
  await page.getByLabel('Tax rate (%)').fill('9'.repeat(60));
  await expect(page.getByText('Tax (999')).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

test('keeps a section title on the same page as the start of its table', async ({ page }) => {
  await page.goto('/vehicle');
  const description = row(page, 'Service 1').getByLabel('Service description');
  await row(page, 'Part 1').getByLabel('Part name/detail').fill('Sample Part');

  // Somewhere in this range the Parts title reaches the foot of the first page.
  const pagesWithTitle = new Set<number>();
  for (let count = 32; count <= 46; count++) {
    await description.fill(Array(count).fill('line').join('\n'));
    const { pages } = await generate(page);
    const title = pages.findIndex(({ lines }) => lines.includes('Parts'));
    expect(pages[title].lines.join('\n'), `${count} lines`).toContain('Sample Part');
    pagesWithTitle.add(title);
  }
  expect([...pagesWithTitle]).toEqual([0, 1]);
});

test('asks for a full date when one is partly cleared', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'warning') warnings.push(message.text());
  });
  await page.goto('/vehicle');
  const date = page.getByLabel('Maintenance date', { exact: true });
  const today = await date.inputValue();
  const error = page.getByText('Enter a full date, or clear it.');

  const clearOneSegment = async () => {
    await date.click({ position: { x: 20, y: 20 } });
    await page.keyboard.press('Backspace');
  };
  await clearOneSegment();
  await expect(error).toBeVisible();
  await expect(date).toHaveAttribute('aria-invalid', 'true');
  await expect(date).toHaveAccessibleDescription('Enter a full date, or clear it.');

  // Something to lose, even as the only entry.
  let asked = false;
  page.once('dialog', (dialog) => {
    asked = true;
    return dialog.dismiss();
  });
  await page.getByRole('navigation').getByRole('link', { name: 'Punsite' }).click();
  expect(asked).toBe(true);
  await expect(page).toHaveURL('/vehicle');
  await expect(error).toBeVisible();

  await page.getByRole('button', { name: 'Generate Report' }).click();
  await expect(page.getByText('Correct the fields marked in red')).toBeVisible();
  await expect(date).toBeFocused();

  await date.fill('2026-01-31');
  await expect(error).toBeHidden();
  expect((await generate(page)).filename).toBe('2026-01-31 Maintenance Record.pdf');

  await clearOneSegment();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Clear form' }).click();
  await expect(error).toBeHidden();
  await expect(date).toHaveValue(today);

  // Clearing right after, when the entries already hold today.
  await clearOneSegment();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Clear form' }).click();
  await expect(error).toBeHidden();
  await expect(date).toHaveValue(today);
  expect(warnings).toEqual([]);
});

test('keeps Remove level with the inputs of its row', async ({ page }) => {
  await page.goto('/vehicle');
  const service = row(page, 'Service 1');
  const part = row(page, 'Part 1');
  await page.getByRole('button', { name: 'Add taxes' }).click();
  const top = async (locator: Locator) => (await locator.boundingBox())!.y;
  const expectLevel = async () => {
    for (const [group, label] of [
      [service, 'Service description'],
      [part, 'Quantity'],
      [row(page, 'Taxes'), 'Tax rate (%)'],
    ] as const) {
      const input = await top(group.getByLabel(label));
      expect(await top(group.getByRole('button', { name: 'Remove' }))).toBeCloseTo(input, 0);
    }
  };
  await expectLevel();

  await service.getByLabel('Service description').fill('one\ntwo\nthree');
  await part.getByLabel('Notes').fill('one\ntwo\nthree');
  await part.getByLabel('Quantity').fill('-1');
  await page.getByLabel('Tax rate (%)').fill('-1');
  await expect(part.getByRole('alert')).toBeVisible();
  await expectLevel();
});

test('stays on Vehicle Report when Back is cancelled, and can still go back later', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('navigation').getByRole('link', { name: 'Punsite' }).click();
  await page.getByRole('navigation').getByRole('link', { name: 'Vehicle Report' }).click();
  await page.getByLabel('Odometer').fill('12345');

  page.once('dialog', (dialog) => dialog.dismiss());
  await page.goBack();
  await expect(page).toHaveURL('/vehicle');
  await expect(page.getByLabel('Odometer')).toHaveValue('12345');

  page.once('dialog', (dialog) => dialog.accept());
  await page.goBack();
  await expect(page).toHaveURL('/punsite');
});
