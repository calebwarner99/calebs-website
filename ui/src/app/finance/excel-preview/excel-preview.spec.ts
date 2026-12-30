import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import JSZip from 'jszip';
import { read as readWorkbook, utils, WorkBook, write } from 'xlsx';
import { environment } from '../../../environments/environment';
import { routes } from '../../app.routes';
import { ReviewExcel } from '../review-excel';
import { emptyStep, newReview, Review, savedForm, Step, StepKind } from '../reviews';

const REVIEWS = `${environment.apiBaseUrl}/finance/reviews`;
const SPRING = { name: 'Spring', startMonth: '2026-03', endMonth: '2026-05' };
const JANUARY = { name: 'Review 2026-01 to 2026-01', startMonth: '2026-01', endMonth: '2026-01' };

const step = (kind: StepKind, title: string, change: Partial<Step> = {}): Step => ({
  ...emptyStep(kind, title),
  ...change,
});

/** With something in every Step. */
function sample(): Review {
  const review = newReview(SPRING);
  review.assets = [
    { name: 'Checking', amount: '1234.56' },
    { name: 'Savings', amount: null },
    { name: 'Investments', amount: '-0.10' },
  ];
  review.liabilities = [
    { name: 'Loans', amount: '0.20' },
    { name: 'Credit cards', amount: '0.00' },
  ];
  review.buckets = [
    { name: 'Groceries', target: '100.10', actual: '300.31' },
    { name: 'Gas', target: null, actual: '5.00' },
    { name: 'Gifts', target: '0.00', actual: null },
  ];
  review.steps[4].items[1].ticked = true;
  review.steps[5].notes = 'Two\nlines';
  return review;
}

describe('Excel import', () => {
  let page: HTMLElement;
  let backend: HttpTestingController;
  let confirm: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // jsdom has none.
    Element.prototype.scrollIntoView = () => {};
    confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter(routes)],
    });
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    environment.savingAvailable = true;
    page?.remove();
    vi.restoreAllMocks();
    backend.verify();
  });

  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
    TestBed.tick();
  };

  async function reply(request: TestRequest, body: object | null = null) {
    request.flush(body);
    await settle();
  }

  async function fail(request: TestRequest, status = 500) {
    request.flush(null, { status, statusText: 'Failed' });
    await settle();
  }

  const request = (method: string, path = '') =>
    backend.expectOne({ method, url: `${REVIEWS}${path}` });
  const requests = () => backend.match(() => true).length;

  async function visit() {
    const harness = await RouterTestingHarness.create('/finance');
    page = harness.fixture.nativeElement as HTMLElement;
    // Focusing needs the page to be in the document.
    document.body.append(page);
    await settle();
  }

  /** Opens the form for a new Review, with this one open before if there is one. */
  async function open(review?: Review) {
    await visit();
    const { name, startMonth, endMonth } = review ?? SPRING;
    await reply(request('GET'), review ? [{ id: 1, name, startMonth, endMonth }] : []);
    if (!review) return;
    await reply(request('GET', '/1'), { id: 1, ...review });
    await click('New Review');
  }

  const button = (label: string) =>
    [...page.querySelectorAll('button')].find(
      (b) => (b.ariaLabel ?? b.textContent.trim()).replace(', done', '') === label,
    )!;

  async function click(label: string) {
    button(label).focus();
    button(label).click();
    await settle();
  }

  const textOf = (element: Element | null) => element?.textContent.replaceAll(/\s+/g, ' ').trim();
  const heading = () =>
    textOf(
      page.querySelector(
        'div:not([hidden]) > app-review-form h2, app-excel-preview h2, #step-title',
      ),
    );
  const alert = () => textOf(page.querySelector('[role=alert]'));
  const problems = () =>
    [...page.querySelectorAll('app-excel-preview [role=alert] li')].map(textOf);
  const warning = () => textOf(page.querySelector('app-excel-preview .is-warning'));
  const steps = () =>
    [...page.querySelectorAll('nav button')].map((b) => b.ariaLabel ?? b.textContent.trim());
  const picker = () => page.querySelector<HTMLInputElement>('#excel-file')!;

  /** Chooses files, and waits until they are read. */
  async function choose(...files: File[]) {
    // Only a browser can put files in the input.
    Object.defineProperty(picker(), 'files', { value: files, configurable: true });
    picker().dispatchEvent(new Event('change'));
    await vi.waitFor(
      async () => {
        await settle();
        expect(page.textContent).not.toContain('Reading the file…');
      },
      { timeout: 20_000 },
    );
  }

  async function type(id: string, text: string) {
    const input = page.querySelector<HTMLInputElement>(`#${id}`)!;
    input.focus();
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  const asFile = (content: BlobPart, name = 'sample.xlsx') => new File([content], name);

  async function bytesOf(review: Review): Promise<ArrayBuffer> {
    const create = await TestBed.inject(ReviewExcel).load();
    const { file } = await create(review);
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(file);
    });
  }

  /** Changes the exported Review with another program, which writes the file in its own way. */
  async function edited(change: (workbook: WorkBook) => void, review = sample()) {
    const workbook = readWorkbook(await bytesOf(review), { cellNF: true });
    change(workbook);
    return asFile(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
  }

  /** Changes the text of the files in the exported file, which are XML. */
  async function rewritten(changes: Record<string, (xml: string) => string>, review = sample()) {
    const zip = await JSZip.loadAsync(await bytesOf(review));
    for (const [path, change] of Object.entries(changes)) {
      const xml = await zip.file(path)!.async('string');
      const changed = change(xml);
      expect(changed).not.toBe(xml);
      zip.file(path, changed);
    }
    return asFile(await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' }));
  }

  /** Changes the sheet as rows of values. Formulas are lost. */
  function editRows(workbook: WorkBook, name: string, change: (rows: unknown[][]) => void) {
    const rows = utils.sheet_to_json<unknown[]>(workbook.Sheets[name], {
      header: 1,
      blankrows: true,
    });
    change(rows);
    workbook.Sheets[name] = utils.aoa_to_sheet(rows);
  }

  const withRows = (name: string, change: (rows: unknown[][]) => void, review = sample()) =>
    edited((workbook) => editRows(workbook, name, change), review);

  const setCell = (sheet: string, cell: string, content: object) =>
    edited((workbook) => (workbook.Sheets[sheet][cell] = content as never));

  /** Accepts what the preview shows, and returns the Review that is sent. */
  async function accept(): Promise<Review> {
    expect(problems()).toEqual([]);
    await click('Accept');
    const creating = request('POST');
    const sent = creating.request.body as Review;
    await reply(creating, { id: 9 });
    return sent;
  }

  async function importFile(file: File) {
    await open();
    await choose(file);
    return accept();
  }

  /** What is wrong with the file, according to the preview, which then can't be accepted. */
  async function problemsOf(file: File) {
    await open();
    await choose(file);
    expect(heading()).toBe('Import “sample.xlsx”');
    expect(button('Accept')).toBeUndefined();
    expect(requests()).toBe(0);
    return problems();
  }

  describe('the preview', () => {
    it('shows the name, months, Steps and amounts, and nothing is sent before accepting', async () => {
      await open();
      await choose(asFile(await bytesOf(sample())));
      expect(heading()).toBe('Import “sample.xlsx”');
      expect(document.activeElement).toBe(page.querySelector('#excel-title'));
      const preview = page.querySelector('app-excel-preview')!;
      expect(textOf(preview.querySelector('dl'))).toBe('NameSpringMonths2026-03 to 2026-05');
      const sections = [...preview.querySelectorAll('section')].map(textOf);
      expect(sections[0]).toBe('AssetsChecking$1,235Savings—Investments$0');
      expect(sections[1]).toBe('LiabilitiesLoans$0Credit cards$0');
      expect(sections[2]).toContain('$1,234');
      expect(sections[3]).toContain('Over Target');
      expect(sections[4]).toContain('○ Include bank statements ✓ Include credit card purchases');
      expect(sections[5]).toBe('NotesTwo lines');
      expect(sections[6]).toBe('SummarySums up the Review, with the Excel export.');
      expect(sections.length).toBe(7);
      expect(requests()).toBe(0);
    });

    it('creates and opens the Review on Accept, and leaves the one from before', async () => {
      await open(newReview(JANUARY));
      await choose(asFile(await bytesOf(sample())));
      expect(await accept()).toEqual(savedForm(sample()));
      expect(heading()).toBe('Assets');
      expect(document.activeElement).toBe(page.querySelector('#step-title'));
      expect(page.textContent).toContain('Imported “sample.xlsx” as a new Review.');
      const options = [...page.querySelectorAll('#review option')].map(textOf);
      expect(options).toEqual(['Spring (2026-03 to 2026-05)', JANUARY.name]);
      expect(requests()).toBe(0);
    });

    it('goes back to the form as it was, with the focus on the file picker', async () => {
      await open(newReview(JANUARY));
      await type('review-name', 'Half typed');
      await choose(asFile(await bytesOf(sample())));
      expect(
        page.querySelector<HTMLElement>('app-review-form')!.closest('[hidden]'),
      ).not.toBeNull();
      await click('Go back');
      expect(heading()).toBe('New Review');
      expect(page.querySelector<HTMLInputElement>('#review-name')!.value).toBe('Half typed');
      expect(document.activeElement).toBe(picker());
      expect(requests()).toBe(0);
    });

    it('creates one Review however often Accept is clicked, once the open one is saved', async () => {
      await open(newReview(JANUARY));
      await click('Cancel');
      await type('balance-0', '5');
      const file = asFile(await bytesOf(sample()));
      page.querySelector('#new-review')!.dispatchEvent(new Event('focusout', { bubbles: true }));
      await settle();
      const saving = request('PUT', '/1');
      await click('New Review');
      await choose(file);
      await click('Accept');
      await click('Accept');
      await click('Go back');
      expect(heading()).toBe('Import “sample.xlsx”');
      expect(requests()).toBe(0);
      await reply(saving);
      await reply(request('POST'), { id: 9 });
      expect(heading()).toBe('Assets');
    });

    it('asks before losing a change that cannot be saved, and stays when refused', async () => {
      await open(newReview(JANUARY));
      await click('Cancel');
      await type('balance-0', '5');
      const file = asFile(await bytesOf(sample()));
      await click('New Review');
      await fail(request('PUT', '/1'));
      await choose(file);
      confirm.mockReturnValue(false);
      await click('Accept');
      await fail(request('PUT', '/1'));
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining('will be lost'));
      expect(heading()).toBe('Import “sample.xlsx”');
      expect(requests()).toBe(0);
    });

    it('keeps the Review when creating it fails, and warns until Retry works', async () => {
      await open();
      await choose(asFile(await bytesOf(sample())));
      await click('Accept');
      await fail(request('POST'));
      expect(alert()).toContain('Couldn’t save');
      const closing = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(closing);
      expect(closing.defaultPrevented).toBe(true);
      await click('Retry');
      const again = request('POST');
      expect(again.request.body).toEqual(savedForm(sample()));
      await reply(again, { id: 9 });
      expect(textOf(page.querySelector('.save-status'))).toBe('Saved');
    });

    it('shows only the latest file, and none after leaving', async () => {
      await open();
      const [first, second] = [sample(), sample()];
      second.name = 'Second';
      const files = [asFile(await bytesOf(first)), asFile(await bytesOf(second), 'second.xlsx')];
      Object.defineProperty(picker(), 'files', { value: [files[0]], configurable: true });
      picker().dispatchEvent(new Event('change'));
      await choose(files[1]);
      expect(heading()).toBe('Import “second.xlsx”');
      await click('Go back');
      Object.defineProperty(picker(), 'files', { value: [files[0]], configurable: true });
      picker().dispatchEvent(new Event('change'));
      await TestBed.inject(Router).navigateByUrl('/punsite');
      await settle();
      expect(page.querySelector('app-excel-preview')).toBeNull();
    });

    it('takes one dropped file on the form, and not on the preview', async () => {
      await open();
      const file = asFile(await bytesOf(sample()));
      const drop = async (selector: string, files: File[]) => {
        // jsdom has no DragEvent.
        const event = new Event('drop', { bubbles: true, cancelable: true });
        Object.assign(event, { dataTransfer: { files, types: ['Files'] } });
        page.querySelector(selector)!.dispatchEvent(event);
        await settle();
        return event.defaultPrevented;
      };
      expect(await drop('#start-month', [file, file])).toBe(true);
      expect(alert()).toContain('Choose one file at a time.');
      expect(await drop('#start-month', [file])).toBe(true);
      await vi.waitFor(async () => {
        await settle();
        expect(heading()).toBe('Import “sample.xlsx”');
      });
      expect(await drop('app-excel-preview', [asFile('other', 'other.xlsx')])).toBe(true);
      expect(heading()).toBe('Import “sample.xlsx”');
    });

    it('sends nothing with saving off, and opens the Review', async () => {
      environment.savingAvailable = false;
      await visit();
      await choose(asFile(await bytesOf(sample())));
      await click('Accept');
      expect(page.querySelector<HTMLInputElement>('#balance-0')!.value).toBe('$1,235');
      expect(requests()).toBe(0);
    });
  });

  describe('gives the same Review back', () => {
    it('with Net Worth and Summary unticked', async () => {
      const review = sample();
      review.steps[2].viewed = true;
      review.steps[6].exported = true;
      expect(await importFile(asFile(await bytesOf(review)))).toEqual(savedForm(sample()));
      expect(steps()).toEqual([
        'Assets, done',
        'Liabilities, done',
        'Net Worth',
        'Buckets, done',
        'Checklist',
        'Notes, done',
        'Summary',
      ]);
    });

    it('with Steps moved, repeated, renamed, empty and with the same titles', async () => {
      const review = newReview(JANUARY);
      const items = (name: string) => ({ items: [{ name, ticked: true }] });
      review.steps = [
        step('NOTES', 'Same', { notes: 'First' }),
        step('SUMMARY', 'The end'),
        step('CHECKLIST', 'Same', items('One')),
        step('CHECKLIST', 'Empty'),
        step('CHECKLIST', 'Same', items('Item')),
        step('NOTES', 'Title', { notes: 'Notes' }),
        step('NOTES', 'Blank'),
        step('NOTES', 'Same', { notes: ' \n ' }),
        step('LIABILITIES', 'Owed'),
      ];
      Object.assign(review, { assets: [], liabilities: [], buckets: [] });
      expect(await importFile(asFile(await bytesOf(review)))).toEqual(savedForm(review));
    });

    it('without anything to show', async () => {
      const review = newReview(JANUARY);
      Object.assign(review, { steps: [], assets: [], liabilities: [], buckets: [] });
      expect(await importFile(asFile(await bytesOf(review)))).toEqual(savedForm(review));
    });

    it('with an Asset and a Liability named as the total', async () => {
      const review = sample();
      review.assets.push({ name: 'Net Worth', amount: '7.00' });
      review.liabilities.push({ name: 'Net Worth', amount: '8.00' });
      review.assets.push({ name: 'Liability', amount: null }, { name: 'Asset', amount: null });
      expect(await importFile(asFile(await bytesOf(review)))).toEqual(savedForm(review));
    });

    it('with the largest and smallest amounts', async () => {
      const amounts = ['9999999999999.99', '-9999999999999.98', '0.01', '-0.01', '1.10', '70.07'];
      const review = sample();
      review.assets = amounts.map((amount, i) => ({ name: `Asset ${i}`, amount }));
      expect((await importFile(asFile(await bytesOf(review)))).assets).toEqual(review.assets);
    });

    it('with any text exactly', async () => {
      const texts = [
        '=1+1',
        '+1',
        '-1',
        '@SUM(A1)',
        ' spaces around ',
        '123',
        '2026-01',
        'TRUE',
        '_x0041_ and _x005F_ and _x005f_x0041_',
        'a\u000bb\u0001c\uffff',
        'tab\tand\nlines and\rmore\r\n',
        '<b>&amp;"\'</b>]]>',
        '👩‍👩‍👧 é 漢字',
        '__proto__',
        'constructor',
      ];
      const review = sample();
      review.name = texts.join('');
      review.assets = texts.map((name) => ({ name, amount: null }));
      review.buckets = texts.map((name) => ({ name, target: null, actual: '1.00' }));
      review.steps[0].title = texts[4];
      review.steps[4] = step('CHECKLIST', texts[0], {
        items: texts.map((name) => ({ name, ticked: false })),
      });
      review.steps[5] = step('NOTES', texts[12], { notes: `\n ${texts.join('\n')} \n` });
      expect(await importFile(asFile(await bytesOf(review)))).toEqual(savedForm(review));
    });

    it.each([
      ['plain', 'abcdefghi\n'.repeat(8000)],
      ['only line breaks', '\n'.repeat(70_000)],
      ['with emoji', 'x' + '😀'.repeat(40_000)],
      ['that needs escaping', '_x0041_'.repeat(9000)],
    ])('with Notes too long for a cell, %s', async (_, notes) => {
      const review = sample();
      review.steps[5].notes = notes;
      review.steps.push(step('NOTES', 'After', { notes: 'Next' }));
      const sent = await importFile(asFile(await bytesOf(review)));
      expect(sent.steps[5].notes === notes).toBe(true);
      expect(sent.steps[7].notes).toBe('Next');
    });
  });

  describe('after changes in Excel', () => {
    it('uses the amounts, names and rows as they are now, in their order', async () => {
      const file = await edited((workbook) => {
        editRows(workbook, 'Net Worth', (rows) => {
          rows[1][1] = 99.95;
          rows[2] = ['Renamed', 1e3];
          // In the blank row before Liabilities, so that there is none.
          rows[4] = ['Added', 5];
          rows.splice(7, 0, ['Also added'], [2024, 0.1]);
        });
        editRows(workbook, 'Budget', (rows) => {
          rows.splice(1, 1);
          rows.push(['New', 10, 'x', -2.5]);
        });
        editRows(workbook, 'Checklist', (rows) => {
          rows.push(['Added'], ['Also added', 'YES']);
        });
      });
      const { assets, liabilities, buckets, steps: sent } = await importFile(file);
      expect(assets).toEqual([
        { name: 'Checking', amount: '99.95' },
        { name: 'Renamed', amount: '1000.00' },
        { name: 'Investments', amount: '-0.10' },
        { name: 'Added', amount: '5.00' },
      ]);
      expect(liabilities).toEqual([
        { name: 'Loans', amount: '0.20' },
        { name: 'Also added', amount: null },
        { name: '2024', amount: '0.10' },
        { name: 'Credit cards', amount: '0.00' },
      ]);
      expect(buckets.map(({ name }) => name)).toEqual(['Gas', 'Gifts', 'New']);
      expect(buckets[2]).toEqual({ name: 'New', target: '10.00', actual: '-2.50' });
      expect(sent[4].items.map(({ ticked }) => ticked)).toEqual([false, true, false, true]);
    });

    it('works net worth, the Target for the Review and Status out again', async () => {
      const file = await edited((workbook) => {
        workbook.Sheets['Net Worth']['B2'].v = 10;
        workbook.Sheets['Net Worth']['B10'].v = 123;
        workbook.Sheets['Budget']['D2'].v = 1;
        workbook.Sheets['Budget']['C2'].v = 777;
        workbook.Sheets['Budget']['E2'] = { t: 'e', v: 0x17 };
      });
      await open();
      await choose(file);
      const preview = textOf(page.querySelector('app-excel-preview'))!;
      expect(preview).toContain('Net worth$10');
      expect(preview).toContain('Within Target');
      expect(preview).toContain('$300');
      expect(preview).not.toContain('777');
    });

    it('uses the saved result of a formula, exact to the cent', async () => {
      const file = await edited((workbook) => {
        const sheet = workbook.Sheets['Net Worth'];
        sheet['B2'] = { t: 'n', f: '0.1+0.2', v: 0.1 + 0.2 };
        sheet['B3'] = { t: 'n', f: '1234567.8-1234567.7', v: 1234567.8 - 1234567.7 };
        sheet['B4'] = { t: 'n', f: '0.3-0.2-0.1', v: 0.3 - 0.2 - 0.1 };
        sheet['B7'] = { t: 's', f: 'IF(TRUE,"")', v: '' };
      });
      const { assets, liabilities } = await importFile(file);
      expect(assets.map(({ amount }) => amount)).toEqual(['0.30', '0.10', '0.00']);
      expect(liabilities[0].amount).toBeNull();
    });

    it('ignores other columns, other sheets and what is below a table, and lists the last', async () => {
      const file = await edited((workbook) => {
        editRows(workbook, 'Budget', (rows) => {
          rows[0][6] = 'My Actual';
          rows[1][6] = 'abc';
          rows[20] = ['Total', 5];
          rows[22] = [undefined, undefined, 5];
        });
        editRows(workbook, 'Notes', (rows) => (rows[1][4] = 'My own'));
        utils.book_append_sheet(
          workbook,
          utils.aoa_to_sheet([
            ['Asset', 'Amount'],
            [1, 'x'],
          ]),
          'My',
        );
      });
      await open();
      await choose(file);
      expect(warning()).toBe(
        '“Budget”: what is in row 21 is not part of a table, so it is not imported. ' +
          'A table ends at its first blank row.',
      );
      expect(await accept()).toEqual(savedForm(sample()));
    });

    it('finds tables that were moved, with their columns in another order', async () => {
      const file = await edited((workbook) => {
        editRows(workbook, 'Budget', (rows) => {
          for (const row of rows) row.splice(0, 5, 'mine', row[3], undefined, row[0], row[1]);
          rows.unshift([], ['A title']);
        });
        editRows(workbook, 'Net Worth', (rows) => {
          const liabilities = rows.splice(5, 3);
          liabilities.forEach(
            ([name, amount], i) => (rows[i] = [rows[i][0], rows[i][1], 0, name, amount]),
          );
        });
        workbook.SheetNames.reverse();
      });
      const { assets, liabilities, buckets } = await importFile(file);
      expect({ assets, liabilities, buckets }).toEqual({
        assets: sample().assets,
        liabilities: sample().liabilities,
        buckets: sample().buckets,
      });
    });

    it('takes the title of a Checklist or Notes from its sheet, wherever that moved', async () => {
      const review = sample();
      review.steps = [
        step('CHECKLIST', 'A', { items: [{ name: 'a', ticked: false }] }),
        step('NOTES', 'First', { notes: '1' }),
        step('CHECKLIST', 'B', { items: [{ name: 'b', ticked: false }] }),
        step('NOTES', 'Second', { notes: '2' }),
        step('SUMMARY', 'Summary'),
      ];
      Object.assign(review, { assets: [], liabilities: [], buckets: [] });
      const file = await edited((workbook) => {
        editRows(workbook, 'Checklist', (rows) => {
          const [a, b] = [rows.splice(0, 4), rows.splice(0)];
          rows.push(...b, [], ...a, ['New'], ['Item', 'Done'], ['c', 'Yes']);
        });
        editRows(workbook, 'Notes', (rows) => {
          rows[1][0] = 'Renamed';
          rows.push(['Third', '3']);
        });
      }, review);
      const sent = await importFile(file);
      expect(sent.steps.map(({ title, notes, items }) => [title, notes || items[0]?.name])).toEqual(
        [
          ['A', 'a'],
          ['New', 'c'],
          ['Renamed', '1'],
          ['B', 'b'],
          ['Second', '2'],
          ['Third', '3'],
          ['Summary', undefined],
        ],
      );
    });

    it('reads a file that is written in another way', async () => {
      const strings: string[] = [];
      const file = await rewritten({
        'xl/sharedStrings.xml': (xml) => {
          strings.push(...[...xml.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map(([, text]) => text));
          return xml.replace(
            /<si><t>Checking<\/t><\/si>/,
            '<si><r><rPr><b/></rPr><t xml:space="preserve">Check </t></r><r><t>&#x1F600;</t></r>' +
              '<rPh sb="0" eb="1"><t>no</t></rPh></si>',
          );
        },
        // Without addresses, with a prefix for the namespace, and with text in the cell itself.
        'xl/worksheets/sheet1.xml': (xml) =>
          xml
            .replaceAll(/ r="[A-Z]+\d+"/g, '')
            .replace(
              /<c([^>]*)t="s"([^>]*)><v>(\d+)<\/v><\/c>(<\/row><row[^>]*><c[^>]*t="s"[^>]*><v>\d+<\/v><\/c><c[^>]*><v>-0.1)/,
              '<c$1t="inlineStr"$2><is><t> In the cell </t></is></c>$4',
            )
            .replaceAll(/<(\/?)([a-zA-Z])/g, '<$1x:$2')
            .replace('xmlns=', 'xmlns:x='),
      });
      const { assets } = await importFile(file);
      expect(strings).toContain('Checking');
      expect(assets.map(({ name }) => name)).toEqual(['Check 😀', ' In the cell ', 'Investments']);
    });
  });

  describe('blocks accepting, and says where the problem is, for', () => {
    it.each([
      ['text', { t: 's', v: 'abc' }, 'B2 should have an amount, but has “abc”.'],
      ['an amount as text', { t: 's', v: '$5' }, 'B2 should have an amount, but has “$5”.'],
      ['a yes or no', { t: 'b', v: true }, 'B2 should have an amount, but has TRUE.'],
      ['a date', { t: 'n', v: 46000, z: 'd-mmm' }, 'but has a date or time.'],
      ['a built-in date', { t: 'n', v: 46000, z: 'm/d/yy' }, 'but has a date or time.'],
      ['a percentage', { t: 'n', v: 0.05, z: '0%' }, 'but has a percentage.'],
      ['an error', { t: 'e', v: 0x17, f: '#REF!+1' }, 'but has the error #REF!.'],
      ['a fraction of a cent', { t: 'n', v: 10.005 }, 'a fraction of a cent: 10.005. Use at most'],
      ['almost a cent', { t: 'n', v: 9.9999999 }, 'a fraction of a cent: 9.9999999.'],
      ['a third', { t: 'n', v: 100 / 3, f: '100/3' }, 'Use ROUND(…, 2) in its formula.'],
      ['too large', { t: 'n', v: 1e13 }, 'B2 has an amount that is too large.'],
      ['far too large', { t: 'n', v: 1e30 }, 'B2 has an amount that is too large.'],
    ])('an amount that is %s', async (_, cell, message) => {
      const [problem, ...others] = await problemsOf(await setCell('Net Worth', 'B2', cell));
      expect(problem).toContain('“Net Worth” ');
      expect(problem).toContain(message);
      expect(others).toEqual([]);
    });

    it.each(['', '<v></v>', '<v/>'])(
      'a formula with no saved result, as in "%s"',
      async (saved) => {
        const file = await rewritten({
          'xl/worksheets/sheet1.xml': (xml) =>
            xml.replace('<v>1234.56</v>', `<f>SUM(D1:D2)</f>${saved}`),
        });
        expect(await problemsOf(file)).toEqual([
          '“Net Worth” B2 should have an amount, but has a formula without a saved result. ' +
            'Open the file in Excel, and save it there.',
        ]);
      },
    );

    it('amounts without a name, a negative Target, and names that are the same', async () => {
      const file = await withRows('Budget', (rows) => {
        rows[1][1] = -0.01;
        rows.push(
          [undefined, 5],
          ['\u200b', undefined, undefined, 6],
          [' GAS'],
          ['x'.repeat(2601)],
        );
      });
      expect(await problemsOf(file)).toEqual([
        '“Budget” B2 has a negative Target: -0.01. A Target is zero or more.',
        '“Budget” A5 needs a name, as B5 beside it is filled in.',
        '“Budget” A6 needs a name, as D6 beside it is filled in.',
        '“Budget” A7 has the same name as “Budget” A3: “ GAS”. Each Bucket needs its own.',
        '“Budget” A8 has a name that is too long for a Bucket.',
      ]);
    });

    it('a tick that is no Yes or No, a title that is gone, and an item without a name', async () => {
      const file = await withRows('Checklist', (rows) => {
        rows[0] = [];
        rows[2][1] = 'maybe';
        rows.push([undefined, 'Yes']);
      });
      expect(await problemsOf(file)).toEqual([
        '“Checklist” A1 needs a name or title.',
        '“Checklist” B3 should have Yes or No, but has “maybe”.',
        '“Checklist” A5 needs a name, as B5 beside it is filled in.',
      ]);
      await click('Go back');
      await choose(await withRows('Checklist', (rows) => rows.shift()));
      expect(problems()).toEqual(['“Checklist” A1 needs a row above it, with the title.']);
    });

    it('a name that Excel changed into a date', async () => {
      const file = await setCell('Net Worth', 'A2', { t: 'n', v: 46000, z: 'd-mmm' });
      expect(await problemsOf(file)).toEqual([
        '“Net Worth” A2 should have text, but has a date or time. ' +
          'To enter something as text, put an apostrophe before it.',
      ]);
    });

    it('sheets that are renamed or deleted, and tables that are gone or there twice', async () => {
      const file = await edited((workbook) => {
        editRows(workbook, 'Net Worth', (rows) => {
          rows[5][1] = 'Balance';
          rows.push([], ['Asset', 'Amount'], ['Copy', 5]);
        });
        editRows(workbook, 'Notes', (rows) => rows.splice(0));
        workbook.SheetNames[1] = 'Spending';
        workbook.Sheets['Spending'] = workbook.Sheets['Budget'];
        utils.book_append_sheet(workbook, workbook.Sheets['Checklist'], 'Old');
        workbook.SheetNames.splice(2, 1);
      });
      const found = await problemsOf(file);
      expect(found[0]).toContain('“Net Worth” A12 starts a second table');
      expect(found[1]).toContain('“Net Worth” has no table with the headers Liability and Amount');
      expect(found[2]).toContain('There is no sheet “Budget”.');
      expect(found[3]).toContain('There is no sheet “Checklist”.');
      expect(found[4]).toContain('“Notes” has no table with the headers Title and Notes');
      expect(found.length).toBe(5);
    });

    it('a Checklist or Notes that the list of Steps has, but its sheet has not', async () => {
      const review = sample();
      review.steps.push(step('CHECKLIST', 'Second'), step('NOTES', 'More'));
      const file = await edited((workbook) => {
        editRows(workbook, 'Checklist', (rows) => rows.splice(0, 5));
        editRows(workbook, 'Notes', (rows) => rows.splice(1, 1));
      }, review);
      const found = await problemsOf(file);
      expect(found.length).toBe(2);
      expect(found[0]).toContain('“Checklist” has no table for the Step “Checklist”.');
      expect(found[1]).toContain('“Notes” has no row for the Step “Notes”.');
    });

    it('a total that could be an entry', async () => {
      const file = await withRows('Net Worth', (rows) => rows.splice(8, 1));
      const [problem] = await problemsOf(file);
      expect(problem).toContain('“Net Worth” A9 could be the total, or an entry.');
    });

    it('a hidden sheet that was changed by hand', async () => {
      const file = await withRows('Finance Review', (rows) => {
        rows[1][1] = ' ';
        rows[2][1] = 46000;
        rows.splice(3, 1);
        rows[5][1] = 'constructor';
        rows[6][1] = 'BUCKETS';
        rows[7][2] = undefined;
      });
      const found = await problemsOf(file);
      expect(found).toEqual([
        '“Finance Review” B2 needs a name or title.',
        "“Finance Review” B3 needs a month as text, such as '2026-01 with the apostrophe.",
        '“Finance Review” has no row “End month”.',
        '“Finance Review” B6 has no kind of Step, such as ASSETS.',
        '“Finance Review” C8 needs a name or title.',
        '“Finance Review” B9 has BUCKETS a second time. Only one such Step is possible.',
      ]);
    });

    it('a total that is there twice, or has another name', async () => {
      const formula = 'ROUND(SUM(B2:B5)-SUM(B7:B9),2)';
      const total = { t: 'n', v: 5, f: formula };
      const twice = await edited(({ Sheets }) => {
        utils.sheet_add_aoa(Sheets['Net Worth'], [['Net Worth'], ['Net Worth']], { origin: 'A9' });
        Sheets['Net Worth']['B9'] = Sheets['Net Worth']['B10'] = total;
      });
      expect((await problemsOf(twice)).map((one) => one!.slice(0, 40))).toEqual([
        '“Net Worth” A9 could be the total, or an',
        '“Net Worth” A10 could be the total, or a',
      ]);
      await click('Go back');
      const renamed = await edited(({ Sheets }) => {
        utils.sheet_add_aoa(Sheets['Net Worth'], [['Loan', 5], ['Total']], { origin: 'A9' });
        Sheets['Net Worth']['B10'] = total;
      });
      await choose(renamed);
      expect(problems()[0]).toContain('“Net Worth” A10 could be the total, or an entry.');
    });

    it('an entry with the name or formula of the total, when the total was renamed', async () => {
      const total = { t: 'n', v: 7, f: 'ROUND(SUM(B2:B5)-SUM(B7:B9),2)' };
      const place = (row: number) => `“Net Worth” A${row} could be the total, or an entry.`;
      const change = (cells: Record<string, object | string>) =>
        edited(({ Sheets }) => {
          for (const [address, cell] of Object.entries(cells)) {
            const content = typeof cell === 'string' ? { t: 's', v: cell } : cell;
            Sheets['Net Worth'][address] = content as never;
          }
          Sheets['Net Worth']['!ref'] = 'A1:B20';
        });
      const cases: { cells: Record<string, object | string>; rows: number[] }[] = [
        // An Asset with the name of the total.
        { cells: { A2: 'Net Worth', A9: 'Loan', A10: 'Total', B10: total }, rows: [10] },
        // The same, also with such a formula.
        {
          cells: { A3: 'Net Worth', B3: total, A9: 'Loan', A10: 'Total', B10: total },
          rows: [3, 10],
        },
        // A Liability like that.
        { cells: { A9: 'Net Worth', B9: total, A10: 'Total', B10: total }, rows: [9, 10] },
        // A row of someone's own below a blank row.
        {
          cells: { A9: 'Loan', A10: 'Total', B10: total, A13: 'Net Worth', B13: { t: 'n', v: 9 } },
          rows: [13, 10],
        },
      ];
      await open();
      for (const { cells, rows } of cases) {
        await choose(await change(cells));
        expect(problems().map((one) => one!.split(' Name only')[0])).toEqual(rows.map(place));
        await click('Go back');
      }
      // With the total as it was, an entry can have any formula.
      await choose(await change({ B2: total, A9: 'Loan', B9: total }));
      const { assets, liabilities } = await accept();
      expect(assets[0]).toEqual({ name: 'Checking', amount: '7.00' });
      expect(liabilities.at(-1)).toEqual({ name: 'Loan', amount: '7.00' });
    });

    it('an Amount that two tables could have, or that is there twice', async () => {
      const file = await withRows('Net Worth', (rows) => {
        rows.splice(
          0,
          Infinity,
          ['Amount', 'Asset', 'Amount', 'Liability'],
          [10, 'Checking', 20, 'Loan'],
        );
      });
      const found = await problemsOf(file);
      expect(found.length).toBe(2);
      expect(found[0]).toContain(
        '“Net Worth” A1: it is not clear which column “Amount” belongs to.',
      );
      expect(found[1]).toContain('“Net Worth” C1: it is not clear');
      await click('Go back');
      await choose(await withRows('Budget', (rows) => (rows[0][6] = 'Actual')));
      expect(problems().length).toBe(1);
      expect(problems()[0]).toContain(
        '“Budget” G1: it is not clear which column “Actual” belongs to.',
      );
    });

    it('months in the wrong order', async () => {
      const file = await setCell('Finance Review', 'B4', { t: 's', v: '2026-02' });
      expect(await problemsOf(file)).toEqual([
        '“Finance Review” has an end month before the start month.',
      ]);
    });

    it('many problems, of which it shows the first', async () => {
      const file = await withRows('Budget', (rows) => {
        for (let i = 0; i < 60; i++) rows.push([`Bucket ${i}`, 'x']);
      });
      const found = await problemsOf(file);
      expect(found.length).toBe(51);
      expect(found[50]).toBe('And 10 more.');
    });
  });

  describe('refuses', () => {
    async function refusal(file: File) {
      await open();
      await choose(file);
      expect(heading()).toBe('New Review');
      expect(requests()).toBe(0);
      return alert();
    }

    it('a file without a format version, or with another one', async () => {
      const other = await refusal(await setCell('Finance Review', 'B1', { t: 'n', v: 2 }));
      expect(other).toContain('Could not import “sample.xlsx”.');
      expect(other).toContain('Its format version is 2, and only version 1 can be imported.');
      await choose(await setCell('Finance Review', 'B1', { t: 's', v: '' }));
      expect(alert()).toContain('Its format version is unknown');
      await choose(await setCell('Finance Review', 'A1', { t: 's', v: 'Other' }));
      expect(alert()).toContain('It has no format version');
      await choose(
        await edited((workbook) => {
          workbook.SheetNames.pop();
        }),
      );
      expect(alert()).toContain('It has no sheet “Finance Review”');
    });

    it('what is no Excel file, or a damaged one', async () => {
      const bytes = new Uint8Array(await bytesOf(sample()));
      expect(await refusal(asFile('Amount,Bucket\n5,Gas'))).toContain('This is not an Excel file');
      const zip = new JSZip();
      zip.file('a.txt', 'text');
      const wrong = [
        asFile(''),
        asFile(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...Array(600)])),
        asFile(bytes.slice(0, bytes.length / 2)),
        asFile(await zip.generateAsync({ type: 'arraybuffer' })),
        await rewritten({ 'xl/worksheets/sheet1.xml': (xml) => xml.replace('</row>', '') }),
        await rewritten({ 'xl/worksheets/sheet1.xml': (xml) => xml.replace('1234.56', 'abc') }),
        await rewritten({ 'xl/sharedStrings.xml': (xml) => xml.replaceAll(/<si>.*<\/si>/g, '') }),
        await rewritten({
          'xl/workbook.xml': (xml) =>
            xml.replace(/^<\?xml[^>]*>/, '<!DOCTYPE a [<!ENTITY b "Net Worth">]>'),
        }),
      ];
      for (const file of wrong) {
        await choose(file);
        expect(alert(), String(wrong.indexOf(file))).toContain('This is not an Excel file');
      }
    });

    it('a file in which any byte of an amount is damaged', async () => {
      const zip = await JSZip.loadAsync(await bytesOf(sample()));
      const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
      const at = new TextDecoder('latin1').decode(bytes).indexOf('1234.56');
      expect(at).toBeGreaterThan(0);
      bytes[at] = '7'.charCodeAt(0);
      expect(await refusal(asFile(bytes as Uint8Array<ArrayBuffer>))).toContain('damaged');
    });

    it('a small file that unpacks to an enormous one', async () => {
      const file = await rewritten({
        'xl/worksheets/sheet1.xml': (xml) => xml + ' '.repeat(11_000_000),
      });
      expect(file.size).toBeLessThan(100_000);
      expect(await refusal(file)).toContain('over 10 MB once it is unpacked');
    });

    it('a file that is too large, or has too many Steps or entries', async () => {
      expect(await refusal(asFile(new Uint8Array(5 * 1024 * 1024 + 1)))).toContain('over 5 MB');
      const review = sample();
      review.assets = Array.from({ length: 2000 }, (_, i) => ({ name: `${i}`, amount: null }));
      await choose(asFile(await bytesOf(review)));
      expect(alert()).toContain('over 2,000 Assets, Liabilities, Buckets and Checklist items');
      const long = sample();
      long.steps.push(...Array.from({ length: 200 }, () => step('NOTES', 'Same')));
      await choose(asFile(await bytesOf(long)));
      expect(alert()).toContain('over 200 Steps');
    });
  });

  it('tells the total from an entry above it and a row of someone’s own below it', async () => {
    const file = await edited(({ Sheets }) => {
      const sheet = Sheets['Net Worth'];
      utils.sheet_add_aoa(sheet, [['New loan', 5]], { origin: 'A9' });
      utils.sheet_add_aoa(sheet, [['Net Worth', 999]], { origin: 'A13' });
      expect(sheet['B10'].f).toContain('ROUND(SUM(');
    });
    await open();
    await choose(file);
    expect(warning()).toContain('“Net Worth”: what is in row 13 is not part of a table');
    expect((await accept()).liabilities).toEqual([
      ...sample().liabilities,
      { name: 'New loan', amount: '5.00' },
    ]);
  });

  it('prefers the sheet with exactly the right name', async () => {
    const copy = (name: string) =>
      edited((workbook) => {
        const sheet = utils.aoa_to_sheet([
          ['Asset', 'Amount'],
          ['Copy', 1],
          [],
          ['Liability', 'Amount'],
        ]);
        utils.book_append_sheet(workbook, sheet, name);
        workbook.SheetNames.unshift(workbook.SheetNames.pop()!);
      });
    expect(await importFile(await copy('Net Worth '))).toEqual(savedForm(sample()));
    const both = await edited((workbook) => {
      workbook.Sheets['net worth '] = workbook.Sheets[' Net Worth'] = workbook.Sheets['Net Worth'];
      workbook.SheetNames.splice(0, 1, 'net worth ', ' Net Worth');
    });
    await click('New Review');
    await choose(both);
    expect(problems()[0]).toContain('There is no sheet “Net Worth”.');
  });

  it('says when Notes without a title go on with those above', async () => {
    const file = await withRows('Notes', (rows) => rows.push([undefined, 'More'], ['New', 'Text']));
    await open();
    await choose(file);
    expect(warning()).toContain(
      '“Notes” B3 goes on with “Notes” above it, as it has no title of its own.',
    );
    const sent = await accept();
    expect(sent.steps.filter(({ kind }) => kind === 'NOTES').map(({ notes }) => notes)).toEqual([
      'Two\nlinesMore',
      'Text',
    ]);
  });

  it('shows the first of many notices', async () => {
    const file = await withRows('Notes', (rows) => {
      for (let i = 0; i < 60; i++) rows.push([undefined, 'More']);
    });
    await open();
    await choose(file);
    const notices = page.querySelectorAll('app-excel-preview .is-warning p');
    expect(notices.length).toBe(51);
    expect(textOf(notices[50])).toBe('And 10 more.');
    expect((await accept()).steps[5].notes).toBe('Two\nlines' + 'More'.repeat(60));
  });

  it('reads no further than the most Steps there can be', async () => {
    const review = sample();
    review.steps.push(...Array.from({ length: 200 }, () => step('NOTES', 'Too many')));
    review.steps.push(step('NOTES', 'Not reached'));
    const file = asFile(await bytesOf(review));
    const read = new Set<string>();
    const { test } = RegExp.prototype;
    // Every title that is read is checked for something to see in it.
    vi.spyOn(RegExp.prototype, 'test').mockImplementation(function (this: RegExp, text) {
      read.add(text);
      return test.call(this, text);
    });
    await open();
    await choose(file);
    expect(alert()).toContain('over 200 Steps');
    expect(read).toContain('Too many');
    expect(read).not.toContain('Not reached');
  });

  it('claims to have imported only what is saved', async () => {
    await open();
    await choose(asFile(await bytesOf(sample())));
    await click('Accept');
    const creating = request('POST');
    expect(page.textContent).not.toContain('Imported “');
    await fail(creating);
    expect(alert()).toContain('Couldn’t save');
    expect(page.textContent).not.toContain('Imported “');
  });

  it('brings the reason for refusing a file into view', async () => {
    await open();
    const shown: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      shown.push(this);
    };
    await choose(asFile('no Excel file'));
    expect(shown).toEqual([page.querySelector('[role=alert]')]);
  });

  it('refuses at once what is small but takes long to go through', async () => {
    const sheet = 'xl/worksheets/sheet3.xml';
    const cells = (count: number, cell: string) => `<row r="1">${cell.repeat(count)}</row>`;
    const withData = (data: string) => ({
      [sheet]: (xml: string) =>
        xml.replace(/<sheetData>.*<\/sheetData>/, `<sheetData>${data}</sheetData>`),
    });
    const inline = (text: string) => `<c t="inlineStr"><is><t>${text}</t></is></c>`;
    const files = [
      await rewritten({
        'xl/sharedStrings.xml': (xml) =>
          xml.replace(/<si>.*?<\/si>/, `<si><t>${'x'.repeat(1_000_000)}</t></si>`),
        ...withData('<row><c t="s"><v>0</v></c></row>'.repeat(500)),
      }),
      await rewritten(
        withData(
          cells(8200, inline('Item')).replace('</row>', '') +
            inline('Done').repeat(8200) +
            '</row>',
        ),
      ),
      await rewritten(withData(cells(8000, inline('Item') + inline('Done')))),
      await rewritten(withData('<row><c r="XFE1"><v>1</v></c></row>')),
      await rewritten(withData('<row><c t="inlineStr"><v>12</v></c></row>')),
      await rewritten(withData('<row r="1"><c><v>1</v></c></row>'.repeat(2))),
    ];
    const reasons = [
      'over 10 MB',
      'not an Excel file',
      'over 200 tables',
      ...Array(3).fill('not an Excel file'),
    ];
    await open();
    for (const [i, file] of files.entries()) {
      const start = performance.now();
      await choose(file);
      expect(alert(), String(i)).toContain(reasons[i]);
      expect(performance.now() - start, String(i)).toBeLessThan(5000);
    }
  });

  it('ignores an enormous sheet that was added', async () => {
    const zip = await JSZip.loadAsync(await bytesOf(sample()));
    const change = async (path: string, from: string, to: string) => {
      const xml = await zip.file(path)!.async('string');
      expect(xml).toContain(from);
      zip.file(path, xml.replace(from, to + from));
    };
    await change('xl/workbook.xml', '</sheets>', '<sheet name="Mine" sheetId="9" r:id="mine"/>');
    const type = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet';
    await change(
      'xl/_rels/workbook.xml.rels',
      '</Relationships>',
      `<Relationship Id="mine" Type="${type}" Target="worksheets/mine.xml"/>`,
    );
    zip.file('xl/worksheets/mine.xml', '<row><c><v>1</v></c></row>'.repeat(420_000));
    const file = await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
    expect(await importFile(asFile(file))).toEqual(savedForm(sample()));
  });

  it('is not held up by a cell far away', async () => {
    const file = await rewritten({
      'xl/worksheets/sheet2.xml': (xml) =>
        xml
          .replace(/<dimension[^>]*>/, '<dimension ref="A1:XFD1048576"/>')
          .replace(
            '</sheetData>',
            '<row r="1048576"><c r="A1048576"><v>1</v></c><c r="XFD1048576"><v>1</v></c></row></sheetData>',
          ),
    });
    await open();
    await choose(file);
    expect(warning()).toContain('“Budget”: what is in row 1048576 is not part of a table');
    expect(await accept()).toEqual(savedForm(sample()));
  });
});
