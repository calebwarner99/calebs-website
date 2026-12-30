import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { read as readExcel } from 'xlsx';
import { environment } from '../../../environments/environment';
import { routes } from '../../app.routes';
import { CsvMapping } from '../review-storage';
import { newReview, Review } from '../reviews';

const FINANCE = `${environment.apiBaseUrl}/finance`;
const JANUARY = { name: 'Review 2026-01 to 2026-01', startMonth: '2026-01', endMonth: '2026-01' };
const SPRING = { name: 'Spring', startMonth: '2026-03', endMonth: '2026-05' };

const HEADERS = 'Amount,Bucket';
const csv = (content: BlobPart | string[], name = 'spending.csv') =>
  new File([Array.isArray(content) ? content.join('\n') : content], name);

describe('CSV import', () => {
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
    page.remove();
    vi.useRealTimers();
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

  const request = (method: string, path: string) =>
    backend.expectOne({ method, url: `${FINANCE}/${path}` });
  const requests = () => backend.match(() => true).length;

  async function visit() {
    const harness = await RouterTestingHarness.create('/finance');
    page = harness.fixture.nativeElement as HTMLElement;
    // Focusing needs the page to be in the document.
    document.body.append(page);
    await settle();
  }

  /** Opens the Buckets Step of the first. Ids count down to 1. */
  async function open(...reviews: Review[]) {
    await visit();
    const summaries = reviews.map(({ name, startMonth, endMonth }, i) => ({
      id: reviews.length - i,
      name,
      startMonth,
      endMonth,
    }));
    await reply(request('GET', 'reviews'), summaries);
    await reply(request('GET', `reviews/${reviews.length}`), reviews[0]);
    await click('Buckets');
  }

  function sample(actuals: (string | null)[] = []) {
    const review = newReview(JANUARY);
    review.buckets.forEach((bucket, i) => (bucket.actual = actuals[i] ?? null));
    return review;
  }

  const button = (label: string) =>
    [...page.querySelectorAll('button')].find(
      (b) => (b.ariaLabel ?? b.textContent!.trim()).replace(', done', '') === label,
    )!;

  async function click(label: string) {
    button(label).focus();
    button(label).click();
    await settle();
  }

  const picker = () => page.querySelector<HTMLInputElement>('input[type=file]')!;

  /** Chooses files, without an answer for the earlier choices yet. */
  async function choose(...files: File[]) {
    // Only a browser can put files in the input.
    Object.defineProperty(picker(), 'files', { value: files, configurable: true });
    picker().dispatchEvent(new Event('change'));
    await settle();
  }

  async function read(content: BlobPart | string[], earlier: CsvMapping[] = []) {
    await choose(csv(content));
    await reply(request('GET', 'csv-mappings'), earlier);
  }

  /** Whether the page took the event, rather than the browser. */
  async function drag(type: string, target: Element, files: File[] = [], types = ['Files']) {
    // jsdom has no DragEvent.
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer: { files, types }, relatedTarget: document.body });
    target.dispatchEvent(event);
    await settle();
    return event.defaultPrevented;
  }

  const textOf = (element: Element | null) => element?.textContent!.replaceAll(/\s+/g, ' ').trim();
  const heading = () => textOf(page.querySelector('h2'));
  const alert = () => textOf(page.querySelector('[role=alert]'));
  const status = () => textOf(page.querySelector('.save-status [role=status]:not(#export-status)'));
  const totals = () =>
    Object.fromEntries(
      [...page.querySelectorAll('app-csv-preview dl > div')].map((row) => [
        textOf(row.querySelector('dt')),
        textOf(row.querySelector('dd')),
      ]),
    );
  /** The totals of the Buckets that are not at zero. */
  const nonzero = () =>
    Object.fromEntries(Object.entries(totals()).filter(([, total]) => total !== '$0'));
  /** What the file has under names without a Bucket. */
  const unknown = () =>
    [...page.querySelectorAll('app-csv-preview label')].map((label) => textOf(label));
  const skipped = () =>
    [...page.querySelectorAll('app-csv-preview li')].map((row) =>
      [...row.querySelectorAll('p')].map((p) => textOf(p)),
    );
  const canAccept = () => button('Accept')?.ariaDisabled === 'false';
  const actuals = () =>
    [...page.querySelectorAll<HTMLInputElement>('app-buckets-table input')].map((i) => i.value);

  const select = (name: string) => {
    const label = [...page.querySelectorAll('label')].find((l) =>
      l.textContent!.startsWith(`${name} (`),
    )!;
    return page.querySelector<HTMLSelectElement>(`#${label.htmlFor}`)!;
  };
  const chosen = (name: string) => select(name).selectedOptions[0].textContent!.trim();
  async function decide(name: string, option: string) {
    const field = select(name);
    field.value = [...field.options].find((o) => o.textContent!.trim() === option)!.value;
    field.dispatchEvent(new Event('change'));
    await settle();
  }

  const savedBuckets = (put: TestRequest) =>
    (put.request.body as Review).buckets.map(({ name, actual }) => `${name} ${actual}`);

  async function type(id: string, text: string) {
    const field = page.querySelector<HTMLInputElement>(`#${id}`)!;
    field.focus();
    field.value = text;
    field.dispatchEvent(new Event('input'));
    await settle();
  }

  function warnsOnClose() {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  describe('reading', () => {
    beforeEach(() => open(sample()));

    it('finds the columns by their headers, in any case and order', async () => {
      await read(['Date,CATEGORY,Shop, amount ', '2026-01-02,Gas,Sample shop,5.25']);
      expect(nonzero()).toEqual({ Gas: '$5' });
      expect(page.textContent).toContain('from the column “amount”');
      await click('Go back');
      await read(['Category,Bucket,Amount', 'Fuel,Gas,7']);
      expect(nonzero()).toEqual({ Gas: '$7' });
    });

    it('uses columns 3 and 4 without headers, or 1 and 2 when there are fewer than four', async () => {
      await read(['2026-01-02,Sample shop,5,Gas', '2026-01-03,Sample shop,6,Gas']);
      expect(nonzero()).toEqual({ Gas: '$11' });
      expect(page.textContent).toContain('from column 3, and the Buckets from column 4');
      await click('Go back');
      await read(['5,Gas,Sample shop', '6,Gas,Sample shop']);
      expect(nonzero()).toEqual({ Gas: '$11' });
      expect(skipped()).toEqual([]);
    });

    it('takes a first row for data if it has neither header', async () => {
      await read(['Spent,Groceries', '5,Gas']);
      expect(nonzero()).toEqual({ Gas: '$5' });
      expect(skipped()).toEqual([
        ['Row 1: “Spent” is not a usable amount, such as 1234.56 or -20.', 'Spent,Groceries'],
      ]);
    });

    it('understands quotes, with commas, quotes and line breaks in them', async () => {
      await read(
        'Note,Amount,Bucket\r\n' +
          '"One, two","1,234.50",Gas\r\n' +
          '"A ""quoted"" word\r\nand, a line",1, "Gas" \r\n' +
          '"",2,"Mom ""&"" Pop, etc."\r\n' +
          '5" pipe,3,Gas',
      );
      expect(nonzero()).toEqual({ Gas: '$1,239' });
      expect(unknown()).toEqual(['Mom "&" Pop, etc. ($2)']);
      expect(skipped()).toEqual([]);
    });

    it('skips empty rows, but counts them', async () => {
      await read(['', HEADERS, '5,Gas', '', ' , ', 'x,Gas', '6,Gas', '', '']);
      expect(nonzero()).toEqual({ Gas: '$11' });
      expect(skipped()).toEqual([[expect.stringContaining('Row 6:'), 'x,Gas']]);
    });

    it('adds up exact cents by name, ignoring case, and subtracts negative amounts', async () => {
      const cents = Array.from({ length: 100 }, () => '0.10,gas');
      await read([
        HEADERS,
        ...cents,
        '90071992547409.93,GAS',
        '-90071992547409.93,Gas',
        '0.49,Gas',
      ]);
      expect(skipped().length).toBe(2);
      await click('Go back');
      await read([HEADERS, ...cents, '9007199254740.93, GAS ', '-9007199254740.44,Gas']);
      await click('Accept');
      const put = request('PUT', 'reviews/1');
      expect(savedBuckets(put)[1]).toBe('Gas 10.49');
      await reply(put);
    });

    it.each([
      ['$1,234.50', '1234.50'],
      ['1234.5', '1234.50'],
      ['-$5', '-5.00'],
      ['$-5', '-5.00'],
      ['- $5', '-5.00'],
      ['(5.00)', '-5.00'],
      ['($1,005.00)', '-1005.00'],
      [' $ (5.00) ', '-5.00'],
      [' $ 5.00 ', '5.00'],
      ['.05', '0.05'],
      ['-0', '0.00'],
    ])('reads the amount %s', async (text, amount) => {
      await read([HEADERS, `"${text}",Gas`]);
      expect(skipped()).toEqual([]);
      await click('Accept');
      const put = request('PUT', 'reviews/1');
      expect(savedBuckets(put)[1]).toBe(`Gas ${amount}`);
      await reply(put);
    });

    it.each([
      ['1.234,50'],
      ['1,50'],
      ['1 000'],
      ['5.005'],
      ['1e3'],
      ['(5'],
      ['5)'],
      ['(-5)'],
      ['--5'],
      ['5-'],
      ['€5'],
      ['five'],
      ['.'],
      ['$'],
    ])('skips the amount %s, rather than guess', async (text) => {
      await read([HEADERS, `"${text}",Gas`, '1,Gas']);
      expect(nonzero()).toEqual({ Gas: '$1' });
      expect(skipped()).toEqual([
        [`Row 2: “${text}” is not a usable amount, such as 1234.56 or -20.`, `"${text}",Gas`],
      ]);
    });

    it('says that an amount is too large', async () => {
      await read([HEADERS, '99999999999999999,Gas', '($10000000000000),Gas', '1,Gas']);
      expect(nonzero()).toEqual({ Gas: '$1' });
      expect(skipped().map(([reason]) => reason)).toEqual([
        'Row 2: “99999999999999999” is too large.',
        'Row 3: “($10000000000000)” is too large.',
      ]);
    });

    it('lists every other row that it skips, with the reason', async () => {
      await read([
        'Amount,Bucket,Note',
        '1,234.50,Gas,Without quotes',
        ',Gas,x',
        '5',
        '5,\u200b,x',
        `5,${'x'.repeat(201)}`,
        '5,"Gas"oline,x',
        '5,"Gas,x',
        '6,"Gas,x',
        '7,Gas,More commas are fine,,',
      ]);
      expect(nonzero()).toEqual({ Gas: '$7' });
      expect(textOf(page.querySelector('.is-warning'))).toContain('7 rows are skipped');
      expect(skipped().map(([reason]) => reason)).toEqual([
        'Row 2: It has 4 columns instead of 3. A comma may need quotes around it.',
        'Row 3: It has no amount.',
        'Row 4: It has no Bucket.',
        'Row 5: It has no Bucket.',
        'Row 6: The name of its Bucket is over 200 characters long.',
        'Row 7: Its quotes don’t match up.',
        'Row 8: The quotes in these 2 lines don’t match up.',
      ]);
    });

    const bytes = (...values: number[]) => new Uint8Array(values);
    const utf16 = (text: string, littleEndian: boolean) => {
      const view = new DataView(new ArrayBuffer(text.length * 2));
      [...text].forEach((c, i) => view.setUint16(i * 2, c.charCodeAt(0), littleEndian));
      return view.buffer;
    };
    const CAFE = 'Amount,Bucket\n5,Café’s';
    it.each<[string, BlobPart[]]>([
      ['UTF-8', [CAFE]],
      ['UTF-8 with a byte order mark', [bytes(0xef, 0xbb, 0xbf), CAFE]],
      ['UTF-16, little-endian', [bytes(0xff, 0xfe), utf16(CAFE, true)]],
      ['UTF-16, big-endian', [bytes(0xfe, 0xff), utf16(CAFE, false)]],
      ['Windows-1252', ['Amount,Bucket\n5,Caf', bytes(0xe9, 0x92), 's']],
    ])('reads %s', async (_, parts) => {
      await choose(new File(parts, 'spending.csv'));
      await reply(request('GET', 'csv-mappings'), []);
      expect(unknown()).toEqual(['Café’s ($5)']);
      expect(page.textContent).toContain('the column “Amount”');
    });

    it.each<[string, BlobPart | string[], string]>([
      ['an empty file', '', 'This file is empty.'],
      ['only empty lines', '\ufeff\r\n \r\n', 'This file is empty.'],
      ['only commas', ',,\n,,', 'This file is empty.'],
      ['only headers', [HEADERS], 'no rows below them'],
      ['something else', 'PK\u0003\u0004\0\0', 'This is not a CSV.'],
      ['an open quote', [HEADERS, '5,Gas', '6,"Gas', '7,Gas'], 'A quote in row 3 is never closed'],
      ['semicolons', ['Date;Amount;Bucket', 'x;1,50;Gas'], 'has semicolons between its columns'],
      ['semicolons without headers', ['1,50;Gas', '2;Gas'], 'has semicolons between'],
      ['quoted semicolons', ['"Amount";"Bucket"', '"1";"Gas"'], 'has semicolons between'],
      ['tabs', ['Amount\tBucket', '5\tGas'], 'has tabs between its columns'],
      [
        'only an Amount header',
        ['Date,Amount,Balance,Description', 'x,-20.00,980.00,Shop', 'x,-30.00,950.00,Shop'],
        'an Amount column, but none for the Bucket',
      ],
      [
        'only a Category header',
        ['Date,Shop,Price, Category', 'x,Shop,5,Gas'],
        'a column “Category”, but none for the amounts',
      ],
      [
        'a broken first row',
        ['Date,"Amo"unt,Bucket', 'x,5,Gas'],
        'The quotes in row 1 don’t match up',
      ],
      ['a large file', 'x'.repeat(2 * 1024 * 1024 + 1), 'This file is over 2 MB.'],
      ['many rows', [HEADERS, ...new Array<string>(20_000).fill('1,Gas')], 'over 20,000 rows'],
      [
        'another column',
        [HEADERS, ...Array.from({ length: 201 }, (_, i) => `1,Shop ${i}`)],
        'over 200 different names in the column “Bucket”',
      ],
    ])('explains why it cannot use %s', async (_, content, reason) => {
      await choose(csv(content));
      expect(alert()).toContain('Could not import “spending.csv”.');
      expect(alert()).toContain(reason);
      expect(heading()).toBe('Buckets');
      expect(requests()).toBe(0);
      // The message goes away with the next file.
      await read([HEADERS, '5,Gas']);
      expect(alert()).toBeUndefined();
    });

    it('is not misled by a semicolon in a file with commas', async () => {
      await read(['2026-01-02,One; two,5,Gas']);
      expect(nonzero()).toEqual({ Gas: '$5' });
    });

    it('lists many skipped rows a part at a time, down to the last', async () => {
      await read([HEADERS, '5,Gas', ...new Array<string>(450).fill('x,Gas')]);
      expect(skipped().length).toBe(200);
      await click('Show more skipped rows (250 left)');
      expect(textOf(document.activeElement)).toContain('Row 203:');
      await click('Show more skipped rows (50 left)');
      expect(skipped().length).toBe(450);
      expect(textOf(document.activeElement)).toContain('Row 403:');
      expect(page.querySelector('.more')).toBeNull();
    });

    it('shows why no row can be used, without a way to accept', async () => {
      await read([HEADERS, 'x,Gas', '5,']);
      expect(alert()).toContain('None of the rows in this file can be used');
      expect(skipped().length).toBe(2);
      expect(button('Accept')).toBeUndefined();
      await click('Go back');
      expect(heading()).toBe('Buckets');
    });
  });

  describe('choosing a file', () => {
    beforeEach(() => open(sample()));

    it('takes one that is dropped anywhere on the Step', async () => {
      const table = page.querySelector('app-buckets-table')!;
      expect(await drag('dragover', table)).toBe(true);
      expect(page.querySelector('.dragging')).not.toBeNull();
      expect(await drag('drop', table, [csv([HEADERS, '5,Gas'])])).toBe(true);
      await reply(request('GET', 'csv-mappings'), []);
      expect(nonzero()).toEqual({ Gas: '$5' });
      expect(document.activeElement).toBe(page.querySelector('#csv-title'));
    });

    it('takes one that is dropped on the title or beside the buttons, but not on another Step', async () => {
      const file = csv([HEADERS, '5,Gas']);
      for (const place of ['#step-title', '.column:not(nav) > .buttons']) {
        await drag('drop', page.querySelector(place)!, [file]);
        await reply(request('GET', 'csv-mappings'), []);
        expect(heading()).toBe('Import “spending.csv”');
        await click('Go back');
      }
      await click('Notes');
      expect(await drag('dragover', page.querySelector('#step-title')!)).toBe(true);
      expect(page.querySelector('.dragging')).toBeNull();
      expect(await drag('drop', page.querySelector('#step-title')!, [file])).toBe(true);
      expect(heading()).toBe('Notes');
      expect(requests()).toBe(0);
    });

    it('takes no more than one', async () => {
      const table = page.querySelector('app-buckets-table')!;
      const shown: Element[] = [];
      Element.prototype.scrollIntoView = function (this: Element) {
        shown.push(this);
      };
      await drag('drop', table, [csv([HEADERS, '5,Gas']), csv([HEADERS, '6,Gas'])]);
      expect(alert()).toContain('Choose one file at a time.');
      expect(shown).toEqual([page.querySelector('[role=alert]')]);
    });

    it('does not let the browser open one dropped elsewhere, on any screen', async () => {
      const dropElsewhere = async () => {
        const title = page.querySelector('h1')!;
        const file = csv([HEADERS, '5,Gas']);
        return (await drag('dragover', title)) && (await drag('drop', title, [file]));
      };
      expect(await dropElsewhere()).toBe(true);
      await click('Notes');
      expect(await dropElsewhere()).toBe(true);
      await click('Buckets');
      await read([HEADERS, '5,Gas']);
      expect(await dropElsewhere()).toBe(true);
      expect(await drag('dragover', page.querySelector('h1')!, [], ['text/plain'])).toBe(false);
      expect(heading()).toBe('Import “spending.csv”');
    });

    it('shows only the last one', async () => {
      await choose(csv([HEADERS, '5,Gas'], 'first.csv'));
      const late = request('GET', 'csv-mappings');
      await choose(csv([HEADERS, '6,Gas'], 'second.csv'));
      await reply(late, []);
      expect(heading()).toBe('Buckets');
      expect(page.textContent).toContain('Reading the file…');
      await reply(request('GET', 'csv-mappings'), []);
      expect(heading()).toBe('Import “second.csv”');
    });

    it('shows nothing once the visitor went to another Step', async () => {
      await choose(csv([HEADERS, '5,Gas']));
      await click('Notes');
      await reply(request('GET', 'csv-mappings'), []);
      expect(heading()).toBe('Notes');
      expect(requests()).toBe(0);
    });
  });

  describe('the preview', () => {
    it('asks about each unknown name before it can be accepted', async () => {
      await open(sample());
      await read([HEADERS, '5,Gas', '6,Pets', '7,PETS', '8,Transfers', '9,Fuel', '10,Petrol']);
      expect(unknown()).toEqual(['Pets ($13)', 'Transfers ($8)', 'Fuel ($9)', 'Petrol ($10)']);
      expect([...select('Pets').options].map((o) => o.textContent!.trim())).toEqual([
        'Choose…',
        'Add as new',
        'Ignore',
        'Groceries',
        'Gas',
        'Restaurants',
        'Merchandise',
      ]);
      await decide('Pets', 'Add as new');
      await decide('Fuel', 'Gas');
      await decide('Petrol', 'Gas');
      expect(canAccept()).toBe(false);
      expect(page.textContent).toContain('Choose what to do with 1 name first.');
      await click('Accept');
      expect(document.activeElement).toBe(select('Transfers'));
      expect(requests()).toBe(0);

      await decide('Transfers', 'Ignore');
      expect(canAccept()).toBe(true);
      expect(totals()).toEqual({
        Groceries: '$0',
        Gas: '$24',
        Restaurants: '$0',
        Merchandise: '$0',
        'Pets (new)': '$13',
      });
      await click('Accept');
      const put = request('PUT', 'reviews/1');
      expect(savedBuckets(put)).toEqual([
        'Groceries 0.00',
        'Gas 24.00',
        'Restaurants 0.00',
        'Merchandise 0.00',
        'Pets 13.00',
      ]);
      await reply(put);
      await reply(request('PUT', 'csv-mappings'));
    });

    it('changes nothing when going back', async () => {
      await open(sample(['1.00', '2.00']));
      await read([HEADERS, '5,Gas', '6,Pets']);
      expect(page.textContent).toContain('replaces every Actual');
      expect(page.textContent).toContain('A Bucket that is not in the file becomes $0.');
      await decide('Pets', 'Add as new');
      await click('Go back');
      expect(actuals()).toEqual(['$1', '$2', '', '']);
      expect(document.activeElement).toBe(picker());
      expect(status()).toBe('Saved');
      expect(warnsOnClose()).toBe(false);
      expect(requests()).toBe(0);
    });

    it('does not accept a total that cannot be saved', async () => {
      await open(sample());
      await read(
        [HEADERS, '9999999999999.99,Gas', '0.01,Fuel'],
        [{ csvName: 'fuel', bucket: 'gas' }],
      );
      expect(page.textContent).toContain('The total for “Gas” is too large to be saved.');
      expect(canAccept()).toBe(false);
      await decide('Fuel', 'Ignore');
      expect(canAccept()).toBe(true);
    });

    it('works for a Review without Buckets', async () => {
      const review = sample();
      review.buckets = [];
      await open(review);
      await read([HEADERS, '5,Gas']);
      expect(select('Gas').options.length).toBe(3);
      await decide('Gas', 'Add as new');
      await click('Accept');
      const put = request('PUT', 'reviews/1');
      expect(savedBuckets(put)).toEqual(['Gas 5.00']);
      await reply(put);
      await reply(request('PUT', 'csv-mappings'));
    });
  });

  describe('accepting', () => {
    it('replaces every Actual in one save, and lets them be corrected', async () => {
      await open(sample(['1.00', '2.00']));
      await read([HEADERS, '5.25,Gas']);
      await click('Accept');
      expect(heading()).toBe('Buckets');
      expect(document.activeElement).toBe(page.querySelector('#step-title'));
      expect(actuals()).toEqual(['$0', '$5', '$0', '$0']);
      expect(page.textContent).toContain(
        'Replaced the Actuals with the totals from “spending.csv”.',
      );
      expect(status()).toBe('Saving…');
      expect(warnsOnClose()).toBe(true);
      await reply(request('PUT', 'reviews/1'));
      expect(status()).toBe('Saved');
      await click('Notes');
      expect(page.textContent).not.toContain('Replaced the Actuals');
      await click('Buckets');
      // Nothing was chosen, so there is nothing to remember.
      expect(requests()).toBe(0);

      await type('actual-0', '3');
      page.querySelector<HTMLInputElement>('#actual-0')!.blur();
      await settle();
      const put = request('PUT', 'reviews/1');
      expect(savedBuckets(put).slice(0, 2)).toEqual(['Groceries 3.00', 'Gas 5.25']);
      await reply(put);
    });

    it('also replaces what is typed but not valid', async () => {
      await open(sample(['1.00']));
      await type('actual-0', 'x');
      await type('actual-2', 'y');
      expect(page.textContent).toContain('Not valid, so not used');
      await read([HEADERS, '5,Restaurants']);
      await click('Accept');
      expect(actuals()).toEqual(['$0', '$0', '$5', '$0']);
      expect(page.textContent).not.toContain('Not valid, so not used');
      await reply(request('PUT', 'reviews/1'));
    });

    it('waits for a save that is under way', async () => {
      await open(sample());
      await type('actual-0', '1');
      page.querySelector<HTMLInputElement>('#actual-0')!.blur();
      await settle();
      const first = request('PUT', 'reviews/1');
      // Reading the earlier choices waits for the save too.
      await choose(csv([HEADERS, '5,Gas']));
      expect(requests()).toBe(0);
      await reply(first);
      await reply(request('GET', 'csv-mappings'), []);
      await click('Accept');
      const second = request('PUT', 'reviews/1');
      expect(savedBuckets(second).slice(0, 2)).toEqual(['Groceries 0.00', 'Gas 5.00']);
      await reply(second);
      expect(status()).toBe('Saved');
    });

    it('leaves a new Bucket without a name alone', async () => {
      await open(sample());
      await click('Edit Steps');
      await click('Add Bucket');
      await click('Done');
      await click('Buckets');
      await read([HEADERS, '5,Gas']);
      expect(Object.keys(totals()).length).toBe(4);
      await click('Accept');
      expect(page.textContent).not.toContain('Not valid');
      const put = request('PUT', 'reviews/1');
      expect(savedBuckets(put).length).toBe(4);
      await reply(put);
    });

    it('keeps the totals when they cannot be saved, for Retry', async () => {
      await open(sample());
      await read([HEADERS, '5,Gas']);
      await click('Accept');
      await fail(request('PUT', 'reviews/1'));
      expect(alert()).toContain('Couldn’t save your last changes');
      expect(actuals()[1]).toBe('$5');
      await click('Retry');
      const put = request('PUT', 'reviews/1');
      expect(savedBuckets(put)[1]).toBe('Gas 5.00');
      await reply(put);
      expect(status()).toBe('Saved');
    });
  });

  describe('while another Review loads', () => {
    async function pickOther() {
      const reviews = page.querySelector<HTMLSelectElement>('#review')!;
      reviews.value = '1';
      reviews.dispatchEvent(new Event('change'));
      await settle();
      return request('GET', 'reviews/1');
    }
    const picked = () =>
      textOf(page.querySelector<HTMLSelectElement>('#review')!.selectedOptions[0]);

    beforeEach(() => open(sample(['1.00']), newReview(SPRING)));

    it('stays with the open one once the preview shows', async () => {
      const other = await pickOther();
      await read([HEADERS, '5,Gas']);
      await reply(other, newReview(SPRING));
      expect(heading()).toBe('Import “spending.csv”');
      await click('Go back');
      expect(picked()).toBe(JANUARY.name);
      expect(actuals()[0]).toBe('$1');
      await reply(await pickOther(), newReview(SPRING));
      expect(picked()).toContain('Spring');
    });

    it('does not keep the message about the import for the other one', async () => {
      await read([HEADERS, '5,Gas']);
      await click('Accept');
      const put = request('PUT', 'reviews/2');
      const reviews = page.querySelector<HTMLSelectElement>('#review')!;
      reviews.value = '1';
      reviews.dispatchEvent(new Event('change'));
      await settle();
      await reply(put);
      await reply(request('GET', 'reviews/1'), newReview(SPRING));
      expect(picked()).toContain('Spring');
      expect(page.textContent).not.toContain('Replaced the Actuals');
    });
  });

  describe('remembering choices', () => {
    const EARLIER = [
      { csvName: 'dining out', bucket: 'restaurants' },
      { csvName: 'transfers', bucket: null },
      { csvName: 'fuel', bucket: 'Vehicle' },
    ];
    const FILE = [HEADERS, '5,Dining Out', '6,TRANSFERS', '7,Fuel'];

    beforeEach(() => open(sample()));

    it('fills them in, except a Bucket that is not in this Review', async () => {
      await read(FILE, EARLIER);
      expect(chosen('Dining Out')).toBe('Restaurants');
      expect(chosen('TRANSFERS')).toBe('Ignore');
      expect(chosen('Fuel')).toBe('Choose…');
      expect(canAccept()).toBe(false);
      await decide('Fuel', 'Gas');
      await decide('TRANSFERS', 'Merchandise');
      await click('Accept');

      const put = request('PUT', 'reviews/1');
      expect(savedBuckets(put).slice(1)).toEqual([
        'Gas 7.00',
        'Restaurants 5.00',
        'Merchandise 6.00',
      ]);
      await reply(put);
      expect(status()).toBe('Saving…');
      // Only what changed. The backend keeps the others.
      const mappings = request('PUT', 'csv-mappings');
      expect(mappings.request.body).toEqual([
        { csvName: 'dining out', bucket: 'Restaurants' },
        { csvName: 'transfers', bucket: 'Merchandise' },
        { csvName: 'fuel', bucket: 'Gas' },
      ]);
      await reply(mappings);
      expect(status()).toBe('Saved');
    });

    it('replaces an earlier choice by "Add as new"', async () => {
      await read([HEADERS, '6,Transfers'], EARLIER);
      await decide('Transfers', 'Add as new');
      await click('Accept');
      await reply(request('PUT', 'reviews/1'));
      const mappings = request('PUT', 'csv-mappings');
      expect(mappings.request.body).toEqual([{ csvName: 'transfers', bucket: 'Transfers' }]);
      await reply(mappings);
    });

    it('goes on without them when they cannot be loaded, and says so', async () => {
      await choose(csv(FILE));
      await fail(request('GET', 'csv-mappings'));
      expect(page.textContent).toContain('Your earlier choices could not be loaded');
      expect(chosen('Dining Out')).toBe('Choose…');
    });

    it('does not wait for them for long', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      await choose(csv(FILE));
      const late = request('GET', 'csv-mappings');
      await vi.advanceTimersByTimeAsync(5000);
      await settle();
      expect(page.textContent).toContain('Your earlier choices could not be loaded');
      await decide('Dining Out', 'Gas');
      await reply(late, EARLIER);
      expect(chosen('Dining Out')).toBe('Gas');
      expect(chosen('TRANSFERS')).toBe('Choose…');
    });

    it('keeps those that cannot be saved, for Retry and the next file', async () => {
      await read([HEADERS, '6,Transfers']);
      await decide('Transfers', 'Ignore');
      await click('Accept');
      await reply(request('PUT', 'reviews/1'));
      await fail(request('PUT', 'csv-mappings'));
      expect(alert()).toContain('Couldn’t save your choices for the names in the CSV');
      expect(actuals()).toEqual(['$0', '$0', '$0', '$0']);
      expect(status()).toBeUndefined();
      expect(warnsOnClose()).toBe(true);
      confirm.mockReturnValue(false);
      await TestBed.inject(Router).navigateByUrl('/punsite');
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Your choices for the names'));

      await read([HEADERS, '6,Transfers']);
      expect(chosen('Transfers')).toBe('Ignore');
      await click('Go back');
      await click('Retry');
      const again = request('PUT', 'csv-mappings');
      expect(again.request.body).toEqual([{ csvName: 'transfers', bucket: null }]);
      await reply(again);
      expect(status()).toBe('Saved');
      expect(document.activeElement).toBe(page.querySelector('#step-title'));
      expect(warnsOnClose()).toBe(false);
    });

    it('saves what is accepted while the choices from before are being saved', async () => {
      await read([HEADERS, '6,Transfers']);
      await decide('Transfers', 'Ignore');
      await click('Accept');
      await reply(request('PUT', 'reviews/1'));
      const first = request('PUT', 'csv-mappings');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      await choose(csv([HEADERS, '6,Transfers']));
      // Reading waits for the save, which takes too long here.
      await vi.advanceTimersByTimeAsync(5000);
      await settle();
      await decide('Transfers', 'Gas');
      await click('Accept');
      await reply(first);
      for (const late of backend.match(({ method }) => method === 'GET')) await reply(late, []);
      await reply(request('PUT', 'reviews/1'));
      const second = request('PUT', 'csv-mappings');
      expect(second.request.body).toEqual([{ csvName: 'transfers', bucket: 'Gas' }]);
      await reply(second);
      expect(status()).toBe('Saved');
    });
  });

  it('is saved with its choices before an export backs up, also those made during that save', async () => {
    await open(sample());
    await read([HEADERS, '5,Fuel']);
    await decide('Fuel', 'Ignore');
    await click('Accept');
    await reply(request('PUT', 'reviews/1'));
    const first = request('PUT', 'csv-mappings');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await choose(csv([HEADERS, '6,Transfers']));
    // Reading waits for the save, which takes too long here.
    await vi.advanceTimersByTimeAsync(5000);
    await settle();
    await decide('Transfers', 'Ignore');
    await click('Accept');
    vi.useRealTimers();
    URL.createObjectURL = () => 'blob:review';
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();

    await click('Summary');
    await click('Export to Excel');
    expect(backend.match(({ url }) => url.endsWith('/backups'))).toEqual([]);
    await reply(first);
    for (const late of backend.match(({ method }) => method === 'GET')) await reply(late, []);
    const second = request('PUT', 'csv-mappings');
    expect(second.request.body).toEqual([{ csvName: 'transfers', bucket: null }]);
    expect(requests()).toBe(0);
    await reply(second);
    await reply(backend.expectOne({ method: 'POST', url: `${environment.apiBaseUrl}/backups` }));
    await vi.waitFor(() => expect(download).toHaveBeenCalled(), { timeout: 10_000 });
    await settle();
    await reply(request('PUT', 'reviews/1'));
    expect(page.querySelector('#export-status')!.textContent).toContain('Downloaded');
    expect(page.querySelector('#failure')).toBeNull();
  });

  describe('exporting while the choices are being saved', () => {
    let files: Blob[];
    let choices: TestRequest;

    beforeEach(async () => {
      files = [];
      URL.createObjectURL = (file) => `blob:${files.push(file as Blob)}`;
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();
      await open(sample());
      await read([HEADERS, '5,Fuel']);
      await decide('Fuel', 'Ignore');
      await click('Accept');
      await reply(request('PUT', 'reviews/1'));
      choices = request('PUT', 'csv-mappings');
      await click('Summary');
      await click('Export to Excel');
    });

    const backup = () =>
      backend.expectOne({ method: 'POST', url: `${environment.apiBaseUrl}/backups` });
    const exportStatus = () => textOf(page.querySelector('#export-status'));

    async function downloaded() {
      await vi.waitFor(
        async () => {
          await settle();
          expect(files.length).toBe(1);
        },
        { timeout: 10_000 },
      );
    }

    it('does not take what is typed meanwhile for a failed save', async () => {
      await click('Assets');
      const field = page.querySelector<HTMLInputElement>('#balance-0')!;
      field.focus();
      field.value = '12.34';
      field.dispatchEvent(new Event('input'));
      await settle();
      // Still in the field, so not being saved yet.
      expect(status()).toBe('Saving…');
      await reply(choices);
      await reply(backup());
      await downloaded();
      expect(page.querySelector('#failure')).toBeNull();
      expect(exportStatus()).toContain('Downloaded');

      const save = request('PUT', 'reviews/1');
      expect((save.request.body as Review).assets[0].amount).toBe('12.34');
      await reply(save);
      expect(status()).toBe('Saved');
      const bytes = await new Promise<ArrayBuffer>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.readAsArrayBuffer(files[0]);
      });
      expect(readExcel(bytes).Sheets['Net Worth']['B2'].v).toBe(12.34);
    });

    it('says so when the choices could not be saved', async () => {
      await fail(choices);
      await reply(backup());
      await downloaded();
      await reply(request('PUT', 'reviews/1'));
      expect(textOf(page.querySelector('#failure'))).toContain(
        'Your last changes could not be saved.',
      );
    });
  });

  it('sends nothing with saving off, and remembers choices until the visitor leaves', async () => {
    environment.savingAvailable = false;
    const start = async (label = 'Create Review') => {
      await click(label);
      await click('Buckets');
    };
    const importAgain = () => choose(csv([HEADERS, '5,Gas', '6,Transfers', '7,Fuel']));
    await visit();
    await start();
    await importAgain();
    await decide('Transfers', 'Ignore');
    await decide('Fuel', 'Gas');
    await click('Accept');
    expect(actuals()).toEqual(['$0', '$12', '$0', '$0']);
    expect(status()).toBeUndefined();

    // Also in another Review.
    await click('New Review');
    await start();
    expect(actuals()).toEqual(['', '', '', '']);
    await importAgain();
    expect(chosen('Transfers')).toBe('Ignore');
    expect(chosen('Fuel')).toBe('Gas');
    expect(canAccept()).toBe(true);

    const router = TestBed.inject(Router);
    await router.navigateByUrl('/punsite');
    await router.navigateByUrl('/finance');
    await settle();
    await start();
    await importAgain();
    expect(chosen('Transfers')).toBe('Choose…');
    expect(requests()).toBe(0);
  });
});
