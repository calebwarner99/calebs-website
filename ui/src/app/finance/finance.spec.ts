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
import { read, utils } from 'xlsx';
import { environment } from '../../environments/environment';
import { routes } from '../app.routes';
import { ReviewExcel } from './review-excel';
import { emptyStep, newReview, Review, Step, StepKind } from './reviews';

const REVIEWS = `${environment.apiBaseUrl}/finance/reviews`;

const JANUARY = { name: 'Review 2026-01 to 2026-01', startMonth: '2026-01', endMonth: '2026-01' };
const SPRING = { name: 'Spring', startMonth: '2026-03', endMonth: '2026-05' };

const bucket = (name: string, target: string | null, actual: string | null) => ({
  name,
  target,
  actual,
});

describe('Finance Review', () => {
  let page: HTMLElement;
  let backend: HttpTestingController;
  let confirm: ReturnType<typeof vi.spyOn>;
  let scrolledTo: Element[];

  beforeEach(() => {
    scrolledTo = [];
    // jsdom has none.
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolledTo.push(this);
    };
    confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.useFakeTimers({ now: new Date(2026, 6, 31, 23, 30), toFake: ['Date'] });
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
    await vi.advanceTimersByTimeAsync(0).catch(() => {});
    for (let i = 0; i < 30; i++) await Promise.resolve();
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

  /** Opens the Applet with these Reviews, the most recently edited first. Ids count down to 1. */
  async function open(...reviews: Review[]) {
    await visit();
    const list = reviews.map(({ name, startMonth, endMonth }, i) => ({
      id: reviews.length - i,
      name,
      startMonth,
      endMonth,
    }));
    await reply(request('GET'), list);
    if (reviews.length) {
      await reply(request('GET', `/${reviews.length}`), { id: reviews.length, ...reviews[0] });
    }
  }

  const labelOf = (button: HTMLButtonElement) => button.ariaLabel ?? button.textContent!.trim();
  const button = (label: string) =>
    [...page.querySelectorAll('button')].find((b) => labelOf(b) === label)!;

  async function click(label: string) {
    button(label).focus();
    button(label).click();
    await settle();
  }

  const input = (id: string) => page.querySelector<HTMLInputElement>(`#${id}`)!;
  const heading = () => page.querySelector('h2')!.textContent;
  const alert = () => page.querySelector('[role=alert]')?.textContent?.replaceAll(/\s+/g, ' ');
  const status = () =>
    page.querySelector('.save-status [role=status]:not(#export-status)')?.textContent;
  const errorOf = (id: string) => page.querySelector(`#${id}-error`)?.textContent;
  const stepLabels = () =>
    [...page.querySelectorAll<HTMLButtonElement>('nav button')].map((b) => labelOf(b));
  const picked = () =>
    page.querySelector<HTMLSelectElement>('#review')!.selectedOptions[0].textContent!.trim();
  /** Each Bucket's name, then its figures by their labels. */
  const rows = () =>
    [...page.querySelectorAll('app-buckets-table [role=group]')].map((row) => [
      row.querySelector('.name')!.textContent!.trim(),
      ...['Monthly Target', 'Target for the Review', 'Actual', 'Status'].map((label) => {
        const term = [...row.querySelectorAll('dt')].find((dt) => dt.textContent === label);
        const figure = term?.nextElementSibling;
        return figure?.querySelector('input')?.value ?? figure?.textContent!.trim() ?? '';
      }),
    ]);
  const figures = () => [...page.querySelectorAll('app-net-worth dd')].map((dd) => dd.textContent);

  async function type(id: string, text: string) {
    input(id).focus();
    input(id).value = text;
    input(id).dispatchEvent(new Event('input'));
    await settle();
  }

  /** Types it and leaves the field, which saves at once. */
  async function enter(id: string, text: string) {
    await type(id, text);
    input(id).blur();
    await settle();
  }

  /** Leaves the field or button that has the focus, which saves at once. */
  async function leaveField() {
    page.querySelector('nav button')!.dispatchEvent(new Event('focusout', { bubbles: true }));
    await settle();
  }

  async function pick(id: number) {
    const picker = page.querySelector<HTMLSelectElement>('#review')!;
    picker.focus();
    picker.value = String(id);
    picker.dispatchEvent(new Event('change'));
    await settle();
  }

  function warnsOnClose() {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  /** Saves in between are of no interest to what is tested. */
  async function acceptSaves() {
    for (const pending of backend.match(({ method }) => method === 'PUT')) await reply(pending);
  }

  describe('opening', () => {
    it('shows the most recently edited Review as it was left', async () => {
      const review = newReview(SPRING);
      review.assets[1].amount = '1234.50';
      review.steps[5].notes = 'Sample note';
      await open(review, newReview(JANUARY));
      expect(picked()).toBe('Spring (2026-03 to 2026-05)');
      expect(input('balance-1').value).toBe('$1,235');
      expect(status()).toBe('Saved');
      await click('Notes, done');
      expect(page.querySelector('textarea')!.value).toBe('Sample note');
      expect(warnsOnClose()).toBe(false);
    });

    it('shows the form when there is no Review, without a way to cancel', async () => {
      await open();
      expect(heading()).toBe('New Review');
      expect(button('Cancel')).toBeUndefined();
    });

    it('offers Retry when the Reviews cannot be loaded', async () => {
      await visit();
      await fail(request('GET'));
      expect(alert()).toContain('Could not load your Reviews.');
      await click('Retry');
      await reply(request('GET'), []);
      expect(heading()).toBe('New Review');
      expect(document.activeElement).toBe(page.querySelector('h1'));
    });

    it('moves the focus to the Step when Retry finds a Review', async () => {
      await visit();
      await fail(request('GET'));
      await click('Retry');
      await reply(request('GET'), [{ id: 1, ...JANUARY }]);
      await reply(request('GET', '/1'), { id: 1, ...newReview(JANUARY) });
      expect(document.activeElement).toBe(page.querySelector('#step-title'));
    });

    it('goes on to the next Review when one was just deleted', async () => {
      await visit();
      await reply(request('GET'), [
        { id: 2, ...SPRING },
        { id: 1, ...JANUARY },
      ]);
      await fail(request('GET', '/2'), 404);
      await reply(request('GET', '/1'), { id: 1, ...newReview(JANUARY) });
      expect(picked()).toBe(JANUARY.name);
      expect(page.querySelectorAll('#review option').length).toBe(1);
    });
  });

  describe('creating a Review', () => {
    it('starts the first with the starting Steps and names, and this month', async () => {
      await open();
      expect(input('start-month').value).toBe('2026-07');
      await type('start-month', '2026-01');
      await type('end-month', '2026-02');
      expect(input('review-name').value).toBe('Review 2026-01 to 2026-02');
      await click('Create Review');
      await reply(request('GET'), []);

      const post = request('POST');
      const { steps, assets, liabilities, buckets, ...details } = post.request.body as Review;
      expect(details).toEqual({
        name: 'Review 2026-01 to 2026-02',
        startMonth: '2026-01',
        endMonth: '2026-02',
      });
      expect(steps.map(({ kind, title }) => `${kind} ${title}`)).toEqual([
        'ASSETS Assets',
        'LIABILITIES Liabilities',
        'NET_WORTH Net Worth',
        'BUCKETS Buckets',
        'CHECKLIST Checklist',
        'NOTES Notes',
        'SUMMARY Summary',
      ]);
      expect(steps[4].items).toEqual([
        { name: 'Include bank statements', ticked: false },
        { name: 'Include credit card purchases', ticked: false },
      ]);
      expect(assets).toEqual(
        ['Checking', 'Savings', 'Investments'].map((name) => ({ name, amount: null })),
      );
      expect(liabilities).toEqual(
        ['Credit cards', 'Loans'].map((name) => ({ name, amount: null })),
      );
      expect(buckets).toEqual(
        ['Groceries', 'Gas', 'Restaurants', 'Merchandise'].map((name) => bucket(name, null, null)),
      );

      expect(status()).toBe('Saving…');
      await reply(post, { id: 1 });
      expect(status()).toBe('Saved');
      expect(heading()).toBe('Assets');
      expect(document.activeElement).toBe(page.querySelector('h2'));
    });

    it('keeps a name that was typed when the months change', async () => {
      await open();
      await type('review-name', ' Sample ');
      await type('start-month', '2026-01');
      await click('Create Review');
      await reply(request('GET'), []);
      const post = request('POST');
      expect((post.request.body as Review).name).toBe('Sample');
      await reply(post, { id: 1 });
    });

    it('shows an error for an end before the start, a missing month and a blank name', async () => {
      await open();
      await type('start-month', '2026-08');
      expect(errorOf('end-month')).toBeUndefined();
      await click('Create Review');
      expect(errorOf('end-month')).toBe('The end month can’t be before the start month.');
      expect(document.activeElement).toBe(input('end-month'));
      await type('end-month', '');
      expect(errorOf('end-month')).toBe('Enter a month, such as 2026-01.');
      await type('end-month', '2026-08');
      expect(errorOf('end-month')).toBeUndefined();
      await type('review-name', '\u200b');
      await click('Create Review');
      expect(errorOf('review-name')).toBe('Enter a name.');
      expect(requests()).toBe(0);
    });

    it('copies the most recently created Review, without what was filled in', async () => {
      const newest = newReview(JANUARY);
      newest.steps = [
        { ...newest.steps[5], title: 'Thoughts', notes: 'Sample note' },
        { ...newest.steps[2], viewed: true },
        { ...newest.steps[4], items: [{ name: 'Sample reminder', ticked: true }] },
        { ...newest.steps[0] },
        { ...newest.steps[3] },
        { ...newest.steps[6], exported: true },
      ];
      newest.assets = [{ name: 'Piggy bank', amount: '5.00' }];
      newest.liabilities = [];
      newest.buckets = [bucket('Pets', '20.50', '10.00')];
      await open(newReview(SPRING));
      await click('New Review');
      await click('Create Review');
      // Created in another tab.
      await reply(request('GET'), [
        { id: 1, ...SPRING },
        { id: 7, ...JANUARY },
      ]);
      await reply(request('GET', '/7'), { id: 7, ...newest });

      const post = request('POST');
      const { steps, assets, liabilities, buckets } = post.request.body as Review;
      expect(steps.map(({ title }) => title)).toEqual([
        'Thoughts',
        'Net Worth',
        'Checklist',
        'Assets',
        'Buckets',
        'Summary',
      ]);
      expect(steps.filter((step) => step.notes || step.viewed || step.exported)).toEqual([]);
      expect(steps[2].items).toEqual([{ name: 'Sample reminder', ticked: false }]);
      expect(assets).toEqual([{ name: 'Piggy bank', amount: null }]);
      expect(liabilities).toEqual([]);
      expect(buckets).toEqual([bucket('Pets', '20.50', null)]);
      await reply(post, { id: 8 });
    });

    it('keeps the form when it fails, and works the second time', async () => {
      await open(newReview(SPRING));
      await click('New Review');
      await type('review-name', 'Sample');
      await click('Create Review');
      await fail(request('GET'));
      expect(alert()).toContain('Could not create the Review. Try again.');
      expect(input('review-name').value).toBe('Sample');
      await click('Create Review');
      await reply(request('GET'), [{ id: 1, ...SPRING }]);
      await reply(request('POST'), { id: 2 });
      expect(picked()).toBe('Sample (2026-07 to 2026-07)');
    });

    it('goes back to where it was with Cancel', async () => {
      await open(newReview(SPRING));
      await click('New Review');
      expect(document.activeElement).toBe(input('start-month'));
      await type('review-name', 'Sample');
      expect(warnsOnClose()).toBe(true);
      await click('Cancel');
      expect(warnsOnClose()).toBe(false);
      expect(heading()).toBe('Assets');
      expect(document.activeElement).toBe(button('New Review'));
    });

    it('keeps the new Review when it cannot be saved, and creates it once with Retry', async () => {
      await open();
      await click('Create Review');
      await reply(request('GET'), []);
      await fail(request('POST'));
      expect(alert()).toContain('Couldn’t save');
      await enter('balance-0', '5');
      await fail(request('POST'));
      await click('Retry');
      const post = request('POST');
      expect((post.request.body as Review).assets[0].amount).toBe('5.00');
      await reply(post, { id: 1 });
      expect(status()).toBe('Saved');
      await enter('balance-0', '6');
      await reply(request('PUT', '/1'));
    });
  });

  it('changes the name and months, which changes the Target for the Review', async () => {
    const review = newReview(JANUARY);
    review.buckets = [bucket('Gas', '100.00', '150.00')];
    await open(review);
    await click('Change name or months');
    await type('end-month', '2025-12');
    await click('Change');
    expect(errorOf('end-month')).toContain('before the start month');
    await type('end-month', '2026-02');
    await click('Change');
    const put = request('PUT', '/1');
    expect(put.request.body).toMatchObject({
      name: 'Review 2026-01 to 2026-02',
      endMonth: '2026-02',
    });
    await reply(put);
    expect(document.activeElement).toBe(button('Change name or months'));
    await click('Buckets, done');
    expect(rows()).toEqual([['Gas', '$100', '$200', '$150', 'Within Target']]);
  });

  describe('the Steps', () => {
    it('are gone through with Previous, Next and the list', async () => {
      await open(newReview(JANUARY));
      const titles = ['Assets', 'Liabilities', 'Net Worth', 'Buckets', 'Checklist', 'Notes'];
      expect(stepLabels()).toEqual([...titles, 'Summary']);
      expect(button('Previous').getAttribute('aria-disabled')).toBe('true');
      await click('Previous');
      for (const title of titles) {
        expect(heading()).toBe(title);
        await click('Next');
        expect(document.activeElement).toBe(page.querySelector('h2'));
      }
      expect(heading()).toBe('Summary');
      expect(button('Next').getAttribute('aria-disabled')).toBe('true');
      await click('Next');
      await click('Previous');
      expect(heading()).toBe('Notes');
      await click('Liabilities');
      expect(heading()).toBe('Liabilities');
      expect(button('Liabilities').getAttribute('aria-current')).toBe('step');
      await acceptSaves();
    });

    it('are ticked when filled in, and no longer when cleared', async () => {
      await open(newReview(JANUARY));
      await enter('balance-2', '0');
      expect(stepLabels()[0]).toBe('Assets, done');
      await click('Liabilities');
      await enter('balance-0', 'x');
      expect(stepLabels()[1]).toBe('Liabilities');
      await enter('balance-0', '-5');
      expect(stepLabels()[1]).toBe('Liabilities, done');
      expect(stepLabels()[2]).toBe('Net Worth');
      await click('Net Worth');
      expect(stepLabels()[2]).toBe('Net Worth, done');
      await click('Buckets');
      await enter('actual-3', '0');
      expect(stepLabels()[3]).toBe('Buckets, done');
      await click('Checklist');
      const boxes = page.querySelectorAll<HTMLInputElement>('[type=checkbox]');
      boxes[0].click();
      await settle();
      expect(stepLabels()[4]).toBe('Checklist');
      boxes[1].click();
      await settle();
      expect(stepLabels()[4]).toBe('Checklist, done');
      await click('Notes');
      const notes = page.querySelector('textarea')!;
      notes.value = ' \n';
      notes.dispatchEvent(new Event('input'));
      await settle();
      expect(stepLabels()[5]).toBe('Notes');
      notes.value = 'Sample';
      notes.dispatchEvent(new Event('input'));
      await settle();
      expect(stepLabels()[5]).toBe('Notes, done');
      await click('Summary');
      expect(stepLabels()[6]).toBe('Summary');

      await click('Assets, done');
      await enter('balance-2', '');
      expect(stepLabels().slice(0, 3)).toEqual(['Assets', 'Liabilities, done', 'Net Worth, done']);
      await acceptSaves();
      await acceptSaves();
    });

    it('do not tick an empty Checklist, and may be missing', async () => {
      const review = newReview(JANUARY);
      review.steps = [{ ...review.steps[4], items: [] }];
      review.assets = review.liabilities = review.buckets = [];
      await open(review);
      expect(stepLabels()).toEqual(['Checklist']);
      expect(page.textContent).toContain('This Checklist has no items.');
      expect(button('Next').getAttribute('aria-disabled')).toBe('true');
    });

    it('may all be missing', async () => {
      await open({ ...newReview(JANUARY), steps: [], assets: [], liabilities: [], buckets: [] });
      expect(page.textContent).toContain('This Review has no Steps.');
    });
  });

  describe('amounts', () => {
    it('show whole dollars, and cents while they are edited', async () => {
      const review = newReview(JANUARY);
      review.assets[0].amount = '1234.50';
      await open(review);
      expect(input('balance-0').value).toBe('$1,235');
      input('balance-0').focus();
      // Before anything else runs, so that no typing goes into the rounded amount.
      expect(input('balance-0').value).toBe('1234.50');
      await enter('balance-0', '$2,000.49');
      expect(input('balance-0').value).toBe('$2,000');
      const put = request('PUT', '/1');
      expect((put.request.body as Review).assets[0].amount).toBe('2000.49');
      await reply(put);
    });

    it('show whole dollars again when passed faster than the screen follows', async () => {
      const review = newReview(JANUARY);
      review.assets[0].amount = '1250.00';
      review.assets[1].amount = '-0.50';
      await open(review);
      input('balance-0').focus();
      expect(input('balance-0').value).toBe('1250.00');
      input('balance-1').focus();
      input('balance-1').blur();
      await settle();
      expect(input('balance-0').value).toBe('$1,250');
      expect(input('balance-1').value).toBe('-$1');
      expect(requests()).toBe(0);

      // The same when something was typed.
      input('balance-0').focus();
      input('balance-0').value = '7.25';
      input('balance-0').dispatchEvent(new Event('input'));
      input('balance-0').blur();
      expect(input('balance-0').value).toBe('$7');
      await settle();
      const put = request('PUT', '/1');
      expect((put.request.body as Review).assets[0].amount).toBe('7.25');
      await reply(put);
    });

    it('add up exactly to the net worth', async () => {
      const review = newReview(JANUARY);
      review.assets.forEach((asset, i) => (asset.amount = ['0.10', '0.20', '-1000.00'][i]));
      review.liabilities[0].amount = '-0.80';
      review.steps[2].viewed = true;
      await open(review);
      await click('Net Worth, done');
      expect(figures()).toEqual(['-$1,000', '-$1', '-$999']);
    });

    it('keep the one from before while what is typed is not valid', async () => {
      const review = newReview(JANUARY);
      review.assets[0].amount = '500.00';
      await open(review);
      await type('balance-0', '12.34');
      await type('balance-0', '12.345');
      expect(errorOf('balance-0')).toBe(
        'Enter an amount such as 1234.56 or -20. Until then, $500.00 is kept.',
      );
      expect(input('balance-0').getAttribute('aria-invalid')).toBe('true');
      input('balance-0').blur();
      await settle();
      expect(input('balance-0').value).toBe('12.345');
      expect(requests()).toBe(0);

      // The rest is saved, and the text stays through other Steps.
      await enter('balance-1', '7');
      const put = request('PUT', '/1');
      expect((put.request.body as Review).assets).toEqual([
        { name: 'Checking', amount: '500.00' },
        { name: 'Savings', amount: '7.00' },
        { name: 'Investments', amount: null },
      ]);
      await reply(put);
      expect(page.querySelector('.save-status')!.textContent).toContain(
        'Not valid, so not used: an amount in Assets.',
      );
      expect(warnsOnClose()).toBe(true);
      await click('Notes');
      await click('Assets, done');
      expect(input('balance-0').value).toBe('12.345');
      await enter('balance-0', '');
      expect(errorOf('balance-0')).toBeUndefined();
      await reply(request('PUT', '/1'));
      expect(warnsOnClose()).toBe(false);
    });

    it('show no error while a minus sign waits for its number', async () => {
      await open(newReview(JANUARY));
      await type('balance-0', '-');
      expect(errorOf('balance-0')).toBeUndefined();
      input('balance-0').blur();
      await settle();
      expect(errorOf('balance-0')).toBe('Enter an amount such as 1234.56 or -20.');
    });

    it('take only characters that can be part of one, but let anything be pasted', async () => {
      await open(newReview(JANUARY));
      const allows = (data: string, inputType = 'insertText') =>
        input('balance-0').dispatchEvent(
          new InputEvent('beforeinput', { data, inputType, cancelable: true }),
        );
      expect([...'0123456789.,-$'].filter((key) => !allows(key))).toEqual([]);
      expect([...'eE+ x()'].filter((key) => allows(key))).toEqual([]);
      expect(allows('abc', 'insertFromPaste')).toBe(true);
    });
  });

  it('compares the same way in Buckets and Summary, for all the months', async () => {
    const review = newReview(SPRING);
    review.buckets = [
      bucket('Groceries', '100.10', '300.30'),
      bucket('Gas', '100.10', '300.31'),
      bucket('Pets', '0.00', '-5.00'),
      bucket('Travel', null, '5.00'),
      bucket('Gifts', '10.00', null),
    ];
    await open(review);
    const compared = [
      ['Groceries', '$100', '$300', '$300', 'Within Target'],
      ['Gas', '$100', '$300', '$300', 'Over Target'],
      ['Pets', '$0', '$0', '-$5', 'Within Target'],
      ['Travel', '—', '—', '$5', ''],
    ];
    await click('Buckets, done');
    expect(rows()).toEqual([...compared, ['Gifts', '$10', '$30', '', '']]);
    await click('Summary');
    expect(rows()).toEqual([...compared, ['Gifts', '$10', '$30', '—', '']]);
    expect(page.querySelectorAll('app-buckets-table input').length).toBe(0);
  });

  it('shows Net worth, Checklists and Notes in Summary', async () => {
    const review = newReview(JANUARY);
    review.assets[0].amount = '10.00';
    review.steps[4].items[1].ticked = true;
    review.steps[5].notes = 'Two\nlines';
    await open(review);
    await click('Summary');
    expect(figures()).toEqual(['$10', '$0', '$10']);
    const items = [...page.querySelectorAll('app-summary-step li')];
    expect(items.map((li) => li.textContent!.trim().replaceAll(/\s+/g, ' '))).toEqual([
      '○ Include bank statements',
      '✓ Include credit card purchases',
    ]);
    expect(page.querySelector('.notes')!.textContent).toBe('Two\nlines');
  });

  describe('saving', () => {
    it('waits until typing pauses', async () => {
      await open(newReview(JANUARY));
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      for (const text of ['1', '12', '123']) {
        await type('balance-0', text);
        await vi.advanceTimersByTimeAsync(900);
        expect(requests()).toBe(0);
      }
      expect(status()).toBe('Saving…');
      expect(warnsOnClose()).toBe(true);
      await vi.advanceTimersByTimeAsync(100);
      const put = request('PUT', '/1');
      expect((put.request.body as Review).assets[0].amount).toBe('123.00');
      await reply(put);
      expect(status()).toBe('Saved');
      expect(warnsOnClose()).toBe(false);
    });

    it('saves what changes during a save after it, never at the same time', async () => {
      await open(newReview(JANUARY));
      await enter('balance-0', '1');
      const first = request('PUT', '/1');
      await enter('balance-0', '2');
      await enter('balance-1', '3');
      expect(requests()).toBe(0);
      await reply(first);
      expect(status()).toBe('Saving…');
      const second = request('PUT', '/1');
      expect((second.request.body as Review).assets.map(({ amount }) => amount)).toEqual([
        '2.00',
        '3.00',
        null,
      ]);
      await reply(second);
      expect(status()).toBe('Saved');
    });

    it('keeps what is typed in one field and then the next, faster than the screen follows', async () => {
      const review = newReview(JANUARY);
      review.steps = [review.steps[0], review.steps[3], review.steps[4]];
      await open({ ...review, liabilities: [] });
      const typeAtOnce = (id: string, text: string) => {
        input(id).focus();
        input(id).value = text;
        input(id).dispatchEvent(new Event('input'));
      };
      typeAtOnce('balance-0', '1');
      typeAtOnce('balance-1', '2');
      input('balance-0').focus();
      expect(input('balance-0').value).toBe('1.00');
      await settle();
      await acceptSaves();
      await acceptSaves();
      await click('Buckets');
      typeAtOnce('actual-0', '3');
      typeAtOnce('actual-1', '4');
      await settle();
      await acceptSaves();
      await acceptSaves();
      await click('Checklist');
      const boxes = page.querySelectorAll<HTMLInputElement>('[type=checkbox]');
      boxes.forEach((box) => box.click());
      await leaveField();
      const { assets, buckets, steps } = request('PUT', '/1').request.body as Review;
      expect(assets.map(({ amount }) => amount)).toEqual(['1.00', '2.00', null]);
      expect(buckets.map(({ actual }) => actual)).toEqual(['3.00', '4.00', null, null]);
      expect(steps[2].items.map(({ ticked }) => ticked)).toEqual([true, true]);
    });

    it('sends nothing for a change that was undone', async () => {
      await open(newReview(JANUARY));
      await type('balance-0', '5');
      await enter('balance-0', '');
      expect(requests()).toBe(0);
      expect(status()).toBe('Saved');
    });

    describe('does not take the content from before for saved', () => {
      const amounts = (put: TestRequest) =>
        (put.request.body as Review).assets.map(({ amount }) => amount);

      beforeEach(async () => {
        const review = newReview(JANUARY);
        review.assets[0].amount = '100.00';
        await open(review);
        await enter('balance-0', '200');
      });

      it('when a save failed, as it may have gone through', async () => {
        await fail(request('PUT', '/1'), 0);
        await enter('balance-0', '100');
        expect(warnsOnClose()).toBe(true);
        const put = request('PUT', '/1');
        expect(amounts(put)).toEqual(['100.00', null, null]);
        await reply(put);
        expect(alert()).toBeUndefined();
        expect(status()).toBe('Saved');
      });

      it('while a save is under way', async () => {
        const first = request('PUT', '/1');
        await enter('balance-0', '100');
        expect(status()).toBe('Saving…');
        expect(warnsOnClose()).toBe(true);
        await reply(first);
        const second = request('PUT', '/1');
        expect(amounts(second)).toEqual(['100.00', null, null]);
        await reply(second);
        expect(status()).toBe('Saved');
        expect(warnsOnClose()).toBe(false);
      });

      it('when the Review was deleted somewhere else', async () => {
        await fail(request('PUT', '/1'), 404);
        await enter('balance-0', '100');
        expect(alert()).toContain('no longer exists');
        expect(warnsOnClose()).toBe(true);
        await click('Save as new');
        const post = request('POST');
        expect(amounts(post)).toEqual(['100.00', null, null]);
        await reply(post, { id: 9 });
        expect(status()).toBe('Saved');
      });

      it('when switching to another Review', async () => {
        await fail(request('PUT', '/1'), 0);
        await type('balance-0', '100');
        await click('New Review');
        await reply(request('PUT', '/1'));
        await click('Create Review');
        await reply(request('GET'), [{ id: 1, ...JANUARY }]);
        expect(confirm).not.toHaveBeenCalled();
        await reply(request('POST'), { id: 2 });
      });
    });

    it('keeps the field in view when the message about a failure comes up', async () => {
      await open(newReview(JANUARY));
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      await type('balance-2', '5');
      await vi.advanceTimersByTimeAsync(1000);
      expect(scrolledTo).toEqual([]);
      await fail(request('PUT', '/1'));
      expect(scrolledTo).toEqual([input('balance-2')]);
    });

    it('keeps the entries when it fails, and offers Retry', async () => {
      await open(newReview(JANUARY));
      await enter('balance-0', '5');
      await fail(request('PUT', '/1'));
      expect(alert()).toContain('Couldn’t save your last changes. They are still here.');
      expect(input('balance-0').value).toBe('$5');
      expect(warnsOnClose()).toBe(true);
      await click('Retry');
      expect(button('Retry').getAttribute('aria-disabled')).toBe('true');
      const put = request('PUT', '/1');
      expect((put.request.body as Review).assets[0].amount).toBe('5.00');
      await reply(put);
      expect(alert()).toBeUndefined();
      expect(status()).toBe('Saved');
      expect(document.activeElement).toBe(page.querySelector('h2'));
    });

    it('saves as new a Review that was deleted somewhere else', async () => {
      await open(newReview(JANUARY));
      await enter('balance-0', '5');
      await fail(request('PUT', '/1'), 404);
      expect(alert()).toContain('no longer exists');
      await enter('balance-0', '6');
      expect(requests()).toBe(0);
      await click('Save as new');
      const post = request('POST');
      expect((post.request.body as Review).assets[0].amount).toBe('6.00');
      await reply(post, { id: 9 });
      expect(status()).toBe('Saved');
      expect(page.querySelectorAll('#review option').length).toBe(1);
      await enter('balance-0', '7');
      await reply(request('PUT', '/9'));
    });

    it('goes on after the visitor left, and a new visit waits for it', async () => {
      await open(newReview(JANUARY));
      await type('balance-0', '5');
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/punsite');
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining('still being saved'));
      await settle();
      const put = request('PUT', '/1');
      await router.navigateByUrl('/finance');
      await settle();
      expect(requests()).toBe(0);
      await reply(put);
      await reply(request('GET'), []);
    });
  });

  describe('leaving and coming back', () => {
    beforeEach(async () => {
      await open(newReview(JANUARY));
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });

    async function leaveAndComeBack() {
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/punsite');
      await router.navigateByUrl('/finance');
      await settle();
    }

    /** Answers what the new visit asks for, then types there. Only that may be saved, however long it takes. */
    async function expectOnlyNewEntriesSaved() {
      await reply(request('GET'), [{ id: 1, ...JANUARY }]);
      await reply(request('GET', '/1'), { id: 1, ...newReview(JANUARY) });
      await enter('balance-0', '777');
      const put = request('PUT', '/1');
      expect((put.request.body as Review).assets[0].amount).toBe('777.00');
      await reply(put);
      await vi.advanceTimersByTimeAsync(5000);
      await settle();
      expect(requests()).toBe(0);
      expect(status()).toBe('Saved');
    }

    it('overwrites nothing after a delete that was refused meanwhile', async () => {
      await click('Delete');
      const refused = request('DELETE', '/1');
      await leaveAndComeBack();
      expect(requests()).toBe(0);
      await fail(refused);
      await expectOnlyNewEntriesSaved();
    });

    it('overwrites nothing when a save was about to be tried again', async () => {
      await enter('balance-0', '5');
      await fail(request('PUT', '/1'));
      await type('balance-0', '6');
      await leaveAndComeBack();
      await expectOnlyNewEntriesSaved();
    });

    it('overwrites nothing when a new Review was still being created', async () => {
      await enter('balance-0', '5');
      await fail(request('PUT', '/1'));
      await click('New Review');
      await click('Create Review');
      const late = request('GET');
      await leaveAndComeBack();
      const list = request('GET');
      await reply(late, [{ id: 1, ...JANUARY }]);
      expect(requests()).toBe(0);
      await reply(list, [{ id: 1, ...JANUARY }]);
      await reply(request('GET', '/1'), { id: 1, ...newReview(JANUARY) });
      expect(status()).toBe('Saved');
    });

    it('waits for all that was entered to be saved, also during a save', async () => {
      await enter('balance-0', '5');
      const first = request('PUT', '/1');
      await type('balance-0', '6');
      await leaveAndComeBack();
      await reply(first);
      const second = request('PUT', '/1');
      expect((second.request.body as Review).assets[0].amount).toBe('6.00');
      await reply(request('GET'), [{ id: 1, ...JANUARY }]);
      // The Review itself is read only after the last save.
      expect(requests()).toBe(0);
      await reply(second);
      await reply(request('GET', '/1'), { id: 1, ...newReview(JANUARY) });
      await vi.advanceTimersByTimeAsync(5000);
      expect(requests()).toBe(0);
    });
  });

  describe('switching', () => {
    it('saves what is pending first', async () => {
      await open(newReview(JANUARY), newReview(SPRING));
      await type('balance-0', '5');
      await pick(1);
      const put = request('PUT', '/2');
      await reply(put);
      await reply(request('GET', '/1'), { id: 1, ...newReview(SPRING) });
      expect(picked()).toBe('Spring (2026-03 to 2026-05)');
      expect(input('balance-0').value).toBe('');
      expect(confirm).not.toHaveBeenCalled();
      expect(page.querySelectorAll('#review option').length).toBe(2);
    });

    it('also saves what is entered while the other one loads', async () => {
      await open(newReview(JANUARY), newReview(SPRING));
      await pick(1);
      const get = request('GET', '/1');
      await type('balance-0', '5');
      await reply(get, { id: 1, ...newReview(SPRING) });
      const put = request('PUT', '/2');
      expect((put.request.body as Review).assets[0].amount).toBe('5.00');
      await reply(put);
      expect(picked()).toContain('Spring');
      expect(input('balance-0').value).toBe('');
      expect(document.activeElement).toBe(page.querySelector('h2'));
    });

    it('asks before losing changes that cannot be saved', async () => {
      await open(newReview(JANUARY), newReview(SPRING));
      await enter('balance-0', '5');
      await fail(request('PUT', '/2'));
      confirm.mockReturnValue(false);
      await pick(1);
      await reply(request('GET', '/1'), { id: 1, ...newReview(SPRING) });
      await fail(request('PUT', '/2'));
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining('will be lost'));
      expect(picked()).toBe(JANUARY.name);
      expect(input('balance-0').value).toBe('$5');

      confirm.mockReturnValue(true);
      await pick(1);
      await reply(request('GET', '/1'), { id: 1, ...newReview(SPRING) });
      await fail(request('PUT', '/2'));
      expect(picked()).toContain('Spring');
      expect(alert()).toBeUndefined();
    });

    it('asks before losing an amount that is not valid', async () => {
      await open(newReview(JANUARY), newReview(SPRING));
      await enter('balance-0', 'x');
      confirm.mockReturnValue(false);
      await pick(1);
      await reply(request('GET', '/1'), { id: 1, ...newReview(SPRING) });
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining('not valid'));
      expect(input('balance-0').value).toBe('x');
    });

    it('opens the last one chosen, however late the others arrive', async () => {
      await open(newReview(JANUARY), newReview(SPRING), newReview({ ...SPRING, name: 'Other' }));
      await pick(2);
      const late = request('GET', '/2');
      await pick(1);
      await reply(request('GET', '/1'), { id: 1, ...newReview({ ...SPRING, name: 'Other' }) });
      await reply(late, { id: 2, ...newReview(SPRING) });
      expect(picked()).toContain('Other');
    });

    it('stays where it is when the other one cannot be loaded or is gone', async () => {
      await open(newReview(JANUARY), newReview(SPRING));
      await pick(1);
      await fail(request('GET', '/1'));
      expect(alert()).toContain('Could not open “Spring”. Try again.');
      expect(picked()).toBe(JANUARY.name);
      await pick(1);
      await fail(request('GET', '/1'), 404);
      expect(alert()).toContain('“Spring” no longer exists.');
      expect(page.querySelectorAll('#review option').length).toBe(1);
    });
  });

  describe('deleting', () => {
    it('asks first, then opens the most recently edited of the rest', async () => {
      await open(newReview(JANUARY), newReview(SPRING));
      confirm.mockReturnValue(false);
      await click('Delete');
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining(`“${JANUARY.name}”`));
      expect(requests()).toBe(0);

      confirm.mockReturnValue(true);
      await click('Delete');
      await reply(request('DELETE', '/2'));
      expect(page.textContent).toContain(`Deleted “${JANUARY.name}”.`);
      expect(document.activeElement).toBe(page.querySelector('h1'));
      await reply(request('GET'), [{ id: 1, ...SPRING }]);
      await reply(request('GET', '/1'), { id: 1, ...newReview(SPRING) });
      expect(picked()).toContain('Spring');
    });

    it('waits for a save that is under way, and saves nothing after it', async () => {
      await open(newReview(JANUARY));
      await enter('balance-0', '5');
      const put = request('PUT', '/1');
      await enter('balance-0', '6');
      await click('Delete');
      expect(requests()).toBe(0);
      await reply(put);
      // Already deleted somewhere else is no failure.
      await fail(request('DELETE', '/1'), 404);
      await reply(request('GET'), []);
      expect(heading()).toBe('New Review');
      expect(warnsOnClose()).toBe(false);
    });

    it('goes on saving when it fails', async () => {
      await open(newReview(JANUARY));
      await type('balance-0', '5');
      confirm.mockImplementation(() => {
        // Safari and Firefox do not take the focus from the field when a button is clicked.
        return true;
      });
      button('Delete').click();
      await settle();
      await fail(request('DELETE', '/1'));
      expect(alert()).toContain(`Could not delete “${JANUARY.name}”. Try again.`);
      input('balance-0').blur();
      await settle();
      const put = request('PUT', '/1');
      expect((put.request.body as Review).assets[0].amount).toBe('5.00');
      await reply(put);
      await enter('balance-0', '6');
      expect(page.querySelector('#failure')).toBeNull();
      await reply(request('PUT', '/1'));
    });

    it('finds out whether a delete that failed went through', async () => {
      await open(newReview(JANUARY));
      await click('Delete');
      await fail(request('DELETE', '/1'), 0);
      expect(status()).toBe('Saving…');
      await leaveField();
      await fail(request('PUT', '/1'), 404);
      expect(page.querySelector('.save-status')!.textContent).toContain('no longer exists');
      await click('Save as new');
      expect(page.querySelector('#failure')).toBeNull();
      await reply(request('POST'), { id: 2 });
      expect(status()).toBe('Saved');
    });

    it('needs no request for a Review that was never saved', async () => {
      await open();
      await click('Create Review');
      await reply(request('GET'), []);
      await fail(request('POST'));
      await click('Delete');
      await reply(request('GET'), []);
      expect(heading()).toBe('New Review');
    });
  });

  describe('Edit Steps', () => {
    /** The Step or entry with this name. */
    const group = (name: string) =>
      [...page.querySelectorAll<HTMLElement>('app-edit-steps [role=group]')].find(
        (element) => element.ariaLabel === name,
      )!;
    const nameField = (name: string) => group(name).querySelector('input')!;
    const target = (name: string) =>
      group(name).querySelector<HTMLInputElement>('[id^=edit-target]')!;
    const within = (name: string, label: string) =>
      [...group(name).querySelectorAll('button')].find((b) => labelOf(b) === label)!;
    const errorIn = (name: string) =>
      group(name).querySelector('.help.is-danger')?.textContent?.trim();
    const stepNames = () =>
      [...page.querySelectorAll('app-edit-steps .step')].map((step) => step.ariaLabel);
    const entryNames = (step: string) =>
      [...group(step).querySelectorAll('.entry')].map((entry) => entry.ariaLabel);
    const invalid = () => page.querySelector('.save-status .invalid')?.textContent;

    async function press(name: string, label: string) {
      within(name, label).focus();
      within(name, label).click();
      await settle();
    }

    /** Types at once, before the screen follows. */
    function typeInto(field: HTMLInputElement, text: string) {
      field.focus();
      field.value = text;
      field.dispatchEvent(new Event('input'));
    }

    async function rename(name: string, to: string) {
      typeInto(nameField(name), to);
      await settle();
    }

    /** Leaves whatever has the focus, which saves at once. */
    async function leaveEditor() {
      (document.activeElement as HTMLElement).blur();
      page.querySelector('app-edit-steps')?.dispatchEvent(new Event('focusout', { bubbles: true }));
      await settle();
    }

    /** Returns what is saved after leaving whatever has the focus. */
    async function save() {
      await leaveEditor();
      let body: Review | undefined;
      for (;;) {
        const [put] = backend.match(({ method }) => method === 'PUT');
        if (!put) return body!;
        body = put.request.body as Review;
        await reply(put);
      }
    }

    function filled() {
      const review = newReview(JANUARY);
      review.assets[1].amount = '20.00';
      review.liabilities[0].amount = '3.00';
      review.buckets[0] = bucket('Groceries', '100.00', '50.00');
      review.steps[4].items[1].ticked = true;
      review.steps[5].notes = 'Sample note';
      return review;
    }

    async function openEditor(review = filled()) {
      await open(review);
      await click('Edit Steps');
    }

    it('moves, renames and removes Steps, with what is in them', async () => {
      await openEditor();
      expect(document.activeElement).toBe(page.querySelector('h2'));
      expect(stepNames()).toEqual([
        'Assets',
        'Liabilities',
        'Net Worth',
        'Buckets',
        'Checklist',
        'Notes',
        'Summary',
      ]);
      expect(within('Assets', 'Move up').getAttribute('aria-disabled')).toBe('true');
      expect(within('Summary', 'Move down').getAttribute('aria-disabled')).toBe('true');
      await press('Assets', 'Move up');
      await press('Checklist', 'Move up');
      expect(document.activeElement).toBe(within('Checklist', 'Move up'));
      await press('Checklist', 'Move up');
      await rename('Checklist', 'Before you start');
      await press('Net Worth', 'Remove');
      expect(document.activeElement).toBe(within('Buckets', 'Remove'));
      expect(confirm).not.toHaveBeenCalled();

      const { steps, assets } = await save();
      expect(steps.map(({ title }) => title)).toEqual([
        'Assets',
        'Liabilities',
        'Before you start',
        'Buckets',
        'Notes',
        'Summary',
      ]);
      expect(steps[2].items.map(({ ticked }) => ticked)).toEqual([false, true]);
      expect(steps[4].notes).toBe('Sample note');
      expect(assets[1]).toEqual({ name: 'Savings', amount: '20.00' });
      expect(status()).toBe('Saved');
      await click('Done');
      expect(document.activeElement).toBe(button('Edit Steps'));
      expect(stepLabels()[2]).toBe('Before you start');
    });

    it('adds Checklists and Notes, each with its own title and contents', async () => {
      await openEditor();
      expect(button('Add Assets')).toBeUndefined();
      await click('Add Checklist');
      expect(document.activeElement).toBe(nameField('Checklist 2'));
      await rename('Checklist 2', 'After');
      await press('After', 'Add Item');
      expect(document.activeElement).toBe(nameField('New Item'));
      await rename('New Item', 'Sample reminder');
      await click('Add Notes');
      await rename('Notes 2', 'Ideas');
      const { steps } = await save();
      expect(steps.slice(4).map(({ kind, title }) => `${kind} ${title}`)).toEqual([
        'CHECKLIST Checklist',
        'NOTES Notes',
        'CHECKLIST After',
        'NOTES Ideas',
        'SUMMARY Summary',
      ]);
      expect(steps[4].items.length).toBe(2);
      expect(steps[6].items).toEqual([{ name: 'Sample reminder', ticked: false }]);

      await click('Done');
      await click('Ideas');
      const notes = page.querySelector('textarea')!;
      notes.value = 'Another note';
      notes.dispatchEvent(new Event('input'));
      await click('After');
      page.querySelector<HTMLInputElement>('[type=checkbox]')!.click();
      const after = await save();
      expect(after.steps.map((step) => step.notes).filter(Boolean)).toEqual([
        'Sample note',
        'Another note',
      ]);
      expect(after.steps[6].items[0].ticked).toBe(true);
      await click('Summary');
      expect([...page.querySelectorAll('h3')].map((h3) => h3.textContent)).toEqual([
        'Net Worth',
        'Buckets',
        'Checklist',
        'Notes',
        'After',
        'Ideas',
      ]);
    });

    it('asks before removing a Step with contents, and adds it back empty in its place', async () => {
      await openEditor();
      confirm.mockReturnValue(false);
      await press('Liabilities', 'Remove');
      expect(confirm).toHaveBeenLastCalledWith(
        'Remove “Liabilities”? This also deletes “Credit cards”, “Loans”, with their amounts, ' +
          'from this Review only.',
      );
      await press('Notes', 'Remove');
      expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('the text in it'));
      expect(stepNames().length).toBe(7);

      confirm.mockReturnValue(true);
      await press('Liabilities', 'Remove');
      const removed = await save();
      expect(removed.liabilities).toEqual([]);
      expect(removed.assets.length).toBe(3);
      await click('Add Liabilities');
      expect(button('Add Liabilities')).toBeUndefined();
      expect(stepNames().slice(0, 3)).toEqual(['Assets', 'Liabilities', 'Net Worth']);
      const added = await save();
      expect(added.steps[1].kind).toBe('LIABILITIES');
      expect(added.liabilities).toEqual([]);
    });

    it('adds, renames, moves and removes entries, which keep their amounts and ticks', async () => {
      await openEditor();
      await press('Savings', 'Move up');
      expect(document.activeElement).toBe(within('Savings', 'Move up'));
      expect(within('Savings', 'Move up').getAttribute('aria-disabled')).toBe('true');
      await rename('Savings', ' Rainy day ');
      await press('Investments', 'Remove');
      expect(confirm).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(within('Assets', 'Add Asset'));
      await press('Assets', 'Add Asset');
      await rename('New Asset', 'Piggy bank');
      await press('Include bank statements', 'Move down');
      await rename('Include credit card purchases', 'Sample reminder');
      await press('Groceries', 'Move down');
      await rename('Groceries', 'Food');

      const { assets, steps, buckets } = await save();
      expect(assets).toEqual([
        { name: 'Rainy day', amount: '20.00' },
        { name: 'Checking', amount: null },
        { name: 'Piggy bank', amount: null },
      ]);
      expect(steps[4].items).toEqual([
        { name: 'Sample reminder', ticked: true },
        { name: 'Include bank statements', ticked: false },
      ]);
      expect(buckets.slice(0, 2)).toEqual([
        bucket('Gas', null, null),
        bucket('Food', '100.00', '50.00'),
      ]);
    });

    it('asks before removing an entry with an amount, a tick or a Target', async () => {
      await openEditor();
      confirm.mockReturnValue(false);
      const asked = async (name: string) => {
        await press(name, 'Remove');
        return confirm.mock.lastCall![0];
      };
      expect(await asked('Savings')).toBe(
        'Remove “Savings”? This also deletes its amount of $20.00, from this Review only.',
      );
      expect(await asked('Include credit card purchases')).toContain('its tick');
      expect(await asked('Groceries')).toContain(
        'its monthly Target of $100.00 and its Actual of $50.00',
      );
      expect(entryNames('Assets')).toContain('Savings');
      confirm.mockReturnValue(true);
      await press('Savings', 'Remove');
      const { assets } = await save();
      expect(assets.map(({ name }) => name)).toEqual(['Checking', 'Investments']);
    });

    it('keeps changes apart that follow each other faster than the screen, also in a save', async () => {
      await openEditor();
      typeInto(nameField('Checking'), 'First');
      within('Savings', 'Move up').click();
      typeInto(nameField('Investments'), 'Last');
      within('First', 'Remove').click();
      within('Savings', 'Move down').click();
      await settle();
      const early = request('PUT', '/1');
      await press('Last', 'Move down');
      await rename('Savings', 'Second');
      await press('Assets', 'Add Asset');
      await rename('New Asset', 'Third');
      await press('Last', 'Remove');
      await reply(early);
      const { assets } = await save();
      expect(assets).toEqual([
        { name: 'Second', amount: '20.00' },
        { name: 'Third', amount: null },
      ]);
    });

    it('does not save a blank name, but saves the rest', async () => {
      await openEditor();
      await rename('Savings', '\u200b ');
      expect(errorIn('Savings')).toBe('Enter a name. Until then, “Savings” is kept.');
      await press('Assets', 'Move down');
      await rename('Assets', '');
      const saved = await save();
      expect(saved.assets[1]).toEqual({ name: 'Savings', amount: '20.00' });
      expect(saved.steps[1].title).toBe('Assets');
      expect(invalid()).toBe('Not valid, so not used: the title of a Step, a name in Assets.');
      expect(warnsOnClose()).toBe(true);

      await click('Done');
      expect(stepLabels().slice(0, 2)).toEqual(['Liabilities, done', 'Assets, done']);
      expect(page.querySelector('label[for=balance-1]')!.textContent).toBe('Savings');
      await click('Edit Assets');
      const [title, broken] = ['Assets', 'Savings'].map((name) => nameField(name));
      typeInto(title, 'Owned');
      typeInto(broken, 'Reserve');
      await settle();
      expect(page.querySelector('.help.is-danger')).toBeNull();
      expect((await save()).assets[1].name).toBe('Reserve');
      expect(warnsOnClose()).toBe(false);
    });

    it('leaves out a new entry until it has a name', async () => {
      await openEditor();
      await press('Buckets', 'Add Bucket');
      expect(errorIn('New Bucket')).toBeUndefined();
      expect(group('New Bucket').textContent).toContain('Enter a name.');
      typeInto(target('New Bucket'), '5');
      await settle();
      expect(errorIn('New Bucket')).toBe('Enter a name.');
      expect(await save()).toBeUndefined();
      expect(warnsOnClose()).toBe(true);
      await click('Done');
      await click('Buckets, done');
      expect(rows().length).toBe(4);
      await click('Edit Buckets');
      await rename('New Bucket', 'Pets');
      expect((await save()).buckets[4]).toEqual(bucket('Pets', '5.00', null));
      expect(warnsOnClose()).toBe(false);
    });

    it('does not save two Buckets with the same name, ignoring case', async () => {
      await openEditor();
      // Not a part of what is typed, as in "Ga".
      await rename('Merchandise', 'ga');
      typeInto(nameField('ga'), 'gas');
      await settle();
      expect(errorIn('gas')).toBe(
        'Another Bucket has this name. Until then, “Merchandise” is kept.',
      );
      await rename('Restaurants', 'Eating out');
      expect((await save()).buckets.map(({ name }) => name)).toEqual([
        'Groceries',
        'Gas',
        'Eating out',
        'Merchandise',
      ]);
      expect(invalid()).toContain('a name in Buckets');
      // Correcting the other one is as good.
      await rename('Gas', 'Fuel');
      expect(errorIn('gas')).toBeUndefined();
      expect((await save()).buckets.map(({ name }) => name)).toEqual([
        'Groceries',
        'Fuel',
        'Eating out',
        'gas',
      ]);
      // The same name is fine elsewhere.
      await rename('Checking', 'Savings');
      expect((await save()).assets.map(({ name }) => name).slice(0, 2)).toEqual([
        'Savings',
        'Savings',
      ]);
    });

    it('lets two Buckets swap names, but not take one that is still kept', async () => {
      await openEditor();
      const [first, second] = ['Groceries', 'Gas'].map((name) => nameField(name));
      typeInto(first, 'Gas');
      await settle();
      expect(page.querySelectorAll('.help.is-danger').length).toBe(1);
      typeInto(second, '');
      await settle();
      expect(page.querySelectorAll('.help.is-danger').length).toBe(2);
      typeInto(second, 'Groceries');
      await settle();
      expect(page.querySelectorAll('.help.is-danger').length).toBe(0);
      expect((await save()).buckets.slice(0, 2)).toEqual([
        bucket('Gas', '100.00', '50.00'),
        bucket('Groceries', null, null),
      ]);
    });

    it('takes a Target of zero or more or none, and shows an error for a negative one', async () => {
      await openEditor();
      typeInto(target('Gas'), '0');
      typeInto(target('Groceries'), '-5');
      await settle();
      expect(errorIn('Groceries')).toBe('Enter zero or more. Until then, $100.00 is kept.');
      const { buckets } = await save();
      expect(buckets.map((b) => b.target)).toEqual(['100.00', '0.00', null, null]);
      expect(invalid()).toBe('Not valid, so not used: a Target in Buckets.');
      expect(warnsOnClose()).toBe(true);
      typeInto(target('Groceries'), '');
      await settle();
      expect(errorIn('Groceries')).toBeUndefined();
      expect((await save()).buckets[0]).toEqual(bucket('Groceries', null, '50.00'));
      expect(warnsOnClose()).toBe(false);
    });

    it('opens at the place of a Step, and goes back to that Step', async () => {
      await open(filled());
      for (const title of ['Assets', 'Liabilities', 'Buckets']) {
        await click(`${title}, done`);
        await click(`Edit ${title}`);
        expect(document.activeElement).toBe(group(title));
        expect(scrolledTo.at(-1)).toBe(group(title));
        await press(title, 'Move down');
        await click('Done');
        expect(heading()).toBe(title);
        expect(document.activeElement).toBe(button(`Edit ${title}`));
      }
      await click('Checklist');
      await click('Edit Checklist');
      await press('Checklist', 'Remove');
      await click('Done');
      // The one in its place.
      expect(heading()).toBe('Buckets');
      for (const title of ['Net Worth', 'Notes, done', 'Summary']) {
        await click(title);
        expect(page.querySelector('#edit-step')).toBeNull();
      }
      await save();
    });

    it('works with fewer and fewer Steps', async () => {
      await openEditor();
      await press('Assets', 'Remove');
      await click('Done');
      expect(heading()).toBe('Liabilities');
      await click('Net Worth');
      expect([...page.querySelectorAll('app-net-worth dt')].map((dt) => dt.textContent)).toEqual([
        'Total Liabilities',
        'Net worth',
      ]);
      expect(figures()).toEqual(['$3', '-$3']);
      await click('Edit Steps');
      for (const title of ['Liabilities', 'Buckets', 'Checklist', 'Notes']) {
        await press(title, 'Remove');
      }
      await click('Done');
      expect(page.textContent).toContain('This Review has no Assets or Liabilities.');
      await click('Edit Steps');
      await press('Net Worth', 'Remove');
      await click('Done');
      expect(heading()).toBe('Summary');
      expect(page.textContent).toContain('This Review has no other Steps to sum up.');
      await click('Edit Steps');
      await press('Summary', 'Remove');
      expect(document.activeElement).toBe(button('Add Checklist'));
      expect(await save()).toMatchObject({ steps: [], assets: [], liabilities: [], buckets: [] });
      await click('Done');
      expect(page.textContent).toContain('This Review has no Steps.');

      // A new Review copies that, and Steps can be added to it.
      await click('New Review');
      await click('Create Review');
      await reply(request('GET'), [{ id: 1, ...JANUARY }]);
      const post = request('POST');
      expect((post.request.body as Review).steps).toEqual([]);
      await reply(post, { id: 2 });
      await click('Edit Steps');
      await click('Add Net Worth');
      await click('Done');
      expect(stepLabels()).toEqual(['Net Worth, done']);
      await save();
    });

    it('copies changed Steps into a new Review, without what is not valid', async () => {
      await openEditor();
      await rename('Checklist', 'Before');
      typeInto(target('Gas'), '7.5');
      await press('Assets', 'Add Asset');
      await rename('Savings', '');
      await save();
      await click('Done');
      await click('New Review');
      await click('Create Review');
      await reply(request('GET'), [{ id: 1, ...JANUARY }]);
      const post = request('POST');
      const { steps, assets, buckets } = post.request.body as Review;
      expect(steps[4].title).toBe('Before');
      expect(steps[4].items.map(({ ticked }) => ticked)).toEqual([false, false]);
      expect(assets.map(({ name }) => name)).toEqual(['Checking', 'Savings', 'Investments']);
      expect(buckets.slice(0, 2)).toEqual([
        bucket('Groceries', '100.00', null),
        bucket('Gas', '7.50', null),
      ]);
      await reply(post, { id: 2 });
    });

    it('says what to do about names that only the database finds equal', async () => {
      await openEditor();
      await rename('Gas', 'İ');
      (document.activeElement as HTMLElement).blur();
      await settle();
      await fail(request('PUT', '/1'), 400);
      expect(alert()).toContain('can’t tell the names of two Buckets apart');
      expect(button('Retry')).toBeUndefined();
      expect(warnsOnClose()).toBe(true);
      await rename('İ', 'Fuel');
      expect((await save()).buckets[1].name).toBe('Fuel');
      expect(alert()).toBeUndefined();
      expect(status()).toBe('Saved');
    });

    it('saves a correction that is made while the names are being refused', async () => {
      await openEditor();
      await rename('Gas', 'İ');
      await rename('Restaurants', 'i');
      await leaveEditor();
      const refused = request('PUT', '/1');
      await rename('i', 'Food');
      await leaveEditor();
      await fail(refused, 400);
      const corrected = request('PUT', '/1');
      expect((corrected.request.body as Review).buckets[2].name).toBe('Food');
      // Refused again without a change, it is not sent again.
      await fail(corrected, 400);
      expect(requests()).toBe(0);
      expect(alert()).toContain('can’t tell the names of two Buckets apart');
      await rename('İ', 'Fuel');
      await save();
      expect(status()).toBe('Saved');
    });

    it('calls an entry with a cleared name by the one from before', async () => {
      await openEditor();
      confirm.mockReturnValue(false);
      const question = () => confirm.mock.lastCall![0];
      await rename('Savings', '');
      await press('Savings', 'Remove');
      expect(question()).toContain('Remove “Savings”?');
      await rename('Assets', ' ');
      await press('Assets', 'Remove');
      expect(question()).toContain('Remove “Assets”? This also deletes “Checking”, “Savings”,');
      await press('Buckets', 'Add Bucket');
      typeInto(target('New Bucket'), '5');
      await settle();
      await press('New Bucket', 'Remove');
      expect(question()).toContain('Remove “New Bucket”?');
      await press('Buckets', 'Remove');
      expect(question()).toContain('“Merchandise”, “New Bucket”, with');
      await save();
    });

    it('does not mind losing a new entry without anything in it', async () => {
      await openEditor();
      await press('Checklist', 'Add Item');
      await press('Buckets', 'Add Bucket');
      expect(await save()).toBeUndefined();
      expect(invalid()).toBeUndefined();
      expect(warnsOnClose()).toBe(false);
      typeInto(target('New Bucket'), '-5');
      await settle();
      expect(invalid()).toContain('a name in Buckets, a Target in Buckets');
      expect(warnsOnClose()).toBe(true);
    });

    it('selects the title of a new Step, for typing to replace', async () => {
      await openEditor();
      await click('Add Notes');
      const field = nameField('Notes 2');
      expect([field.selectionStart, field.selectionEnd]).toEqual([0, 'Notes 2'.length]);
      await save();
    });

    it('stays in place when Retry works', async () => {
      await openEditor();
      await rename('Gas', 'Fuel');
      await leaveEditor();
      await fail(request('PUT', '/1'));
      await click('Retry');
      await reply(request('PUT', '/1'));
      expect(document.activeElement).toBe(button('Done'));
    });

    it('works in memory with saving off, and warns before that is lost', async () => {
      environment.savingAvailable = false;
      await visit();
      await click('Create Review');
      await click('Edit Steps');
      await rename('Checking', 'Everyday');
      typeInto(target('Gas'), '5');
      await click('Add Notes');
      await click('Done');
      await click('New Review');
      await type('review-name', 'Second');
      await click('Create Review');
      expect(page.querySelector('label[for=balance-0]')!.textContent).toBe('Everyday');
      await click('Edit Steps');
      await press('Notes 2', 'Remove');
      await click('Done');
      await pick(1);
      expect(stepLabels()).toContain('Notes 2');
      expect(warnsOnClose()).toBe(true);
      expect(requests()).toBe(0);
    });
  });

  describe('exporting', () => {
    const BACKUPS = `${environment.apiBaseUrl}/backups`;
    const FILE = '2026-07-31 Finances.xlsx';
    let downloads: { name: string; file: Blob }[];

    beforeEach(() => {
      downloads = [];
      let latest: Blob;
      // jsdom has none.
      URL.createObjectURL = (file) => {
        latest = file as Blob;
        return 'blob:review';
      };
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        downloads.push({ name: this.download, file: latest });
      });
    });

    const backup = () => backend.expectOne({ method: 'POST', url: BACKUPS });
    const notice = () => page.querySelector('#export-status')!.textContent;
    const failure = () => page.querySelector('#failure')?.textContent;

    /** The libraries take a moment to load. */
    async function downloaded() {
      await vi.waitFor(
        async () => {
          await settle();
          expect(downloads.length).toBe(1);
        },
        { timeout: 10_000 },
      );
      return downloads[0];
    }

    async function startExport() {
      await click('Summary');
      await click('Export to Excel');
    }

    /** Exports with nothing left to save, and reads the file. */
    async function exportFile(review: Review, meanwhile = async () => {}) {
      await open(review);
      await startExport();
      await meanwhile();
      await reply(backup());
      const { file } = await downloaded();
      await acceptSaves();
      const bytes = await new Promise<ArrayBuffer>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.readAsArrayBuffer(file);
      });
      const workbook = read(bytes, { cellNF: true, cellStyles: true });
      const zip = await JSZip.loadAsync(bytes);
      const xmlOf = async (path: string) =>
        new DOMParser().parseFromString(await zip.file(path)!.async('string'), 'application/xml');
      const styles = await xmlOf('xl/styles.xml');
      const isBold = [...styles.querySelectorAll('font')].map((f) => !!f.querySelector('b'));
      const formats = [...styles.querySelectorAll('cellXfs xf')].map((xf) => ({
        bold: isBold[Number(xf.getAttribute('fontId'))],
        wrapped: xf.querySelector('alignment')!.getAttribute('wrapText') === '1',
      }));
      return {
        workbook,
        values: (sheet: string) =>
          utils.sheet_to_json<unknown[]>(workbook.Sheets[sheet], {
            header: 1,
            blankrows: true,
            defval: null,
          }),
        formatOf: async (sheet: string, cell: string) => {
          const number = workbook.SheetNames.indexOf(sheet) + 1;
          const xml = await xmlOf(`xl/worksheets/sheet${number}.xml`);
          return formats[Number(xml.querySelector(`c[r=${cell}]`)!.getAttribute('s'))];
        },
      };
    }

    describe('in order', () => {
      it('finishes the pending save, backs up, then downloads what is on screen', async () => {
        await open(newReview(JANUARY));
        await type('balance-0', '12.34');
        await startExport();
        const save = request('PUT', '/1');
        expect(notice()).toBe('Exporting…');
        expect(requests()).toBe(0);
        await reply(save);
        const running = backup();
        expect(downloads).toEqual([]);
        await reply(running);
        expect((await downloaded()).name).toBe(FILE);
        expect(notice()).toBe(`Downloaded “${FILE}”.`);
        expect(failure()).toBeUndefined();
        expect(stepLabels()[6]).toBe('Summary, done');
        expect(document.activeElement).toBe(button('Export to Excel'));

        const tick = request('PUT', '/1');
        expect((tick.request.body as Review).steps[6].exported).toBe(true);
        await reply(tick);
        expect(status()).toBe('Saved');
      });

      it('saves nothing for the tick when it is there already', async () => {
        const review = newReview(JANUARY);
        review.steps[6].exported = true;
        await open(review);
        await click('Summary, done');
        await click('Export to Excel');
        await reply(backup());
        await downloaded();
        expect(requests()).toBe(0);
        expect(notice()).toBe(`Downloaded “${FILE}”.`);
      });

      it('holds what is typed while it runs, and says so on every Step', async () => {
        const { values } = await exportFile(newReview(JANUARY), async () => {
          await click('Assets');
          expect(notice()).toBe('Exporting…');
          await enter('balance-0', '5');
          await reply(request('PUT', '/1'));
          await enter('balance-1', '1-2');
        });
        expect(values('Net Worth')[1]).toEqual(['Checking', 5]);
        expect(failure()).toContain('Not valid: an amount in Assets.');
      });

      it('ignores a second click, and switching, while it runs', async () => {
        await open(newReview(JANUARY), newReview(SPRING));
        await startExport();
        await click('Export to Excel');
        expect(button('Export to Excel').getAttribute('aria-disabled')).toBe('true');
        await pick(1);
        expect(picked()).toBe(JANUARY.name);
        await click('Delete');
        expect(confirm).not.toHaveBeenCalled();
        await reply(backup());
        await downloaded();
        await acceptSaves();
        await pick(1);
        await reply(request('GET', '/1'), { id: 1, ...newReview(SPRING) });
        expect(picked()).toContain('Spring');
        expect(downloads.length).toBe(1);
      });
    });

    describe('when something fails', () => {
      it('still downloads, and says that saving and the backup failed', async () => {
        await open(newReview(JANUARY));
        await type('balance-0', '12.34');
        await startExport();
        await fail(request('PUT', '/1'));
        const detail = 'The folder does not exist';
        backup().flush({ detail }, { status: 500, statusText: 'Failed' });
        await downloaded();
        // The tick is a change, so it tries again.
        await fail(request('PUT', '/1'));
        expect(failure()).toBe(
          `Downloaded “${FILE}”. Your last changes could not be saved. The backup failed: ${detail}`,
        );
        expect(notice()).toBe('');
        expect(scrolledTo).toContain(page.querySelector('#failure'));
        expect(stepLabels()[6]).toBe('Summary, done');
      });

      it.each([
        ['was deleted somewhere else', 404],
        ['has names that the database refuses', 400],
      ])('says that saving failed when the Review %s', async (_, code) => {
        await open(newReview(JANUARY));
        await enter('balance-0', '5');
        await fail(request('PUT', '/1'), code);
        await startExport();
        // Refused content is tried again on export, while a deleted Review is not.
        for (const put of backend.match(({ method }) => method === 'PUT')) await fail(put, code);
        await reply(backup());
        await downloaded();
        for (const put of backend.match(({ method }) => method === 'PUT')) await fail(put, code);
        expect(failure()).toBe(`Downloaded “${FILE}”. Your last changes could not be saved.`);
      });

      it('says so when the backend is gone', async () => {
        await open(newReview(JANUARY));
        await startExport();
        backup().error(new ProgressEvent('error'));
        await downloaded();
        await acceptSaves();
        expect(failure()).toContain('The backup failed: the backend did not say why.');
      });

      it('waits no more than 15 seconds for the backend', async () => {
        // Loaded ahead, as loading takes real time.
        await import('./excel-document');
        await open(newReview(JANUARY));
        vi.useFakeTimers({ now: new Date(), toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        await type('balance-0', '12.34');
        await startExport();
        const hanging = request('PUT', '/1');
        await vi.advanceTimersByTimeAsync(4999);
        expect(requests()).toBe(0);
        await vi.advanceTimersByTimeAsync(1);
        const slow = backup();
        await vi.advanceTimersByTimeAsync(9999);
        expect(downloads).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        await downloaded();
        expect(failure()).toBe(
          `Downloaded “${FILE}”. Your last changes are still being saved. ` +
            'The backup was not finished in time.',
        );
        await reply(slow);
        await reply(hanging);
        // The tick came after what that one saved.
        await acceptSaves();
        expect(status()).toBe('Saved');
      });

      it('says when something typed is not in the file', async () => {
        await open(newReview(JANUARY));
        await enter('balance-0', '5');
        await reply(request('PUT', '/1'));
        await enter('balance-0', 'about 6');
        await startExport();
        await reply(backup());
        const { file } = await downloaded();
        await acceptSaves();
        expect(file.size).toBeGreaterThan(0);
        expect(failure()).toBe(
          `Downloaded “${FILE}”. Not valid: an amount in Assets. The file has the last valid amount or ` +
            'name instead. Where there was none, an amount is blank, and an entry without a name is left out.',
        );
      });

      it('offers to try again when the file could not be created, without a tick', async () => {
        await open(newReview(JANUARY));
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const load = vi.spyOn(TestBed.inject(ReviewExcel), 'load');
        load.mockRejectedValueOnce(new Error('Not loaded'));
        await startExport();
        await fail(backup());
        expect(failure()).toBe(
          'Could not create the Excel file. Try again. The backup failed: the backend did not say why.',
        );
        expect(notice()).toBe('');
        expect(stepLabels()[6]).toBe('Summary');
        await click('Export to Excel');
        expect(failure()).toBeUndefined();
        await reply(backup());
        await downloaded();
        await acceptSaves();
      });
    });

    it('warns before leaving while it runs, and then downloads nothing', async () => {
      await open(newReview(JANUARY));
      await startExport();
      const running = backup();
      expect(warnsOnClose()).toBe(true);
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/punsite');
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining('will not get the file'));
      await reply(running);
      await new Promise((resolve) => setTimeout(resolve, 500));
      await settle();
      expect(downloads).toEqual([]);
      expect(requests()).toBe(0);
    });

    it('only downloads when saving is off', async () => {
      environment.savingAvailable = false;
      await visit();
      await click('Create Review');
      await enter('balance-0', '12.34');
      await startExport();
      expect((await downloaded()).name).toBe(FILE);
      expect(notice()).toBe(`Downloaded “${FILE}”.`);
      expect(stepLabels()[6]).toBe('Summary, done');
      expect(requests()).toBe(0);
    });

    describe('the file', () => {
      const step = (kind: StepKind, title: string, change: Partial<Step> = {}): Step => ({
        ...emptyStep(kind, title),
        ...change,
      });

      it('holds every Step on its sheet, and the rest on a hidden one', async () => {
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
          bucket('Groceries', '100.10', '300.30'),
          bucket('Gas', '100.10', '300.31'),
          bucket('Travel', null, '5.00'),
          bucket('Gifts', '10.00', null),
        ];
        review.steps[4].items[1].ticked = true;
        review.steps[5].notes = 'Two\nlines';
        const { workbook, values, formatOf } = await exportFile(review);

        expect(workbook.SheetNames).toEqual([
          'Net Worth',
          'Budget',
          'Checklist',
          'Notes',
          'Finance Review',
        ]);
        expect(workbook.Workbook!.Sheets!.map(({ Hidden }) => Hidden)).toEqual([0, 0, 0, 0, 1]);
        expect(values('Net Worth')).toEqual([
          ['Asset', 'Amount'],
          ['Checking', 1234.56],
          ['Savings', null],
          ['Investments', -0.1],
          [null, null],
          ['Liability', 'Amount'],
          ['Loans', 0.2],
          ['Credit cards', 0],
          [null, null],
          ['Net Worth', 1234.26],
        ]);
        const sheet = workbook.Sheets['Net Worth'];
        expect(sheet['B3']).toBeUndefined();
        expect(sheet['B10'].f).toBe('ROUND(SUM(B2:B5)-SUM(B7:B9),2)');
        for (const cell of ['B2', 'B8', 'B10']) expect(sheet[cell].z).toBe('"$"#,##0');
        expect(values('Budget')).toEqual([
          ['Bucket', 'Monthly Target', 'Target for the Review', 'Actual', 'Status'],
          ['Groceries', 100.1, 300.3, 300.3, 'Within Target'],
          ['Gas', 100.1, 300.3, 300.31, 'Over Target'],
          ['Travel', null, null, 5, null],
          ['Gifts', 10, 30, null, null],
        ]);
        expect(values('Checklist')).toEqual([
          ['Checklist', null],
          ['Item', 'Done'],
          ['Include bank statements', 'No'],
          ['Include credit card purchases', 'Yes'],
        ]);
        expect(values('Notes')).toEqual([
          ['Title', 'Notes'],
          ['Notes', 'Two\nlines'],
        ]);
        expect(values('Finance Review')).toEqual([
          ['Format version', 1, null],
          ['Review name', 'Spring', null],
          ['Start month', '2026-03', null],
          ['End month', '2026-05', null],
          [null, null, null],
          ['Order', 'Kind', 'Title'],
          [1, 'ASSETS', 'Assets'],
          [2, 'LIABILITIES', 'Liabilities'],
          [3, 'NET_WORTH', 'Net Worth'],
          [4, 'BUCKETS', 'Buckets'],
          [5, 'CHECKLIST', 'Checklist'],
          [6, 'NOTES', 'Notes'],
          [7, 'SUMMARY', 'Summary'],
        ]);

        const boldCells = {
          'Net Worth': ['A1', 'B1', 'A6', 'B6', 'A10', 'B10'],
          Budget: ['A1', 'E1'],
          Checklist: ['A1', 'A2', 'B2'],
          Notes: ['A1', 'B1', 'A2'],
        };
        for (const [name, cells] of Object.entries(boldCells)) {
          for (const cell of cells) {
            expect((await formatOf(name, cell)).bold, `${name} ${cell}`).toBe(true);
          }
        }
        expect(await formatOf('Net Worth', 'A2')).toEqual({ bold: false, wrapped: true });
        expect(await formatOf('Net Worth', 'B2')).toEqual({ bold: false, wrapped: false });
        expect(await formatOf('Notes', 'B2')).toEqual({ bold: false, wrapped: true });
      });

      it('keeps Checklists and Notes with the same title apart, in their order', async () => {
        const review = newReview(JANUARY);
        const items = (name: string) => ({ items: [{ name, ticked: true }] });
        review.steps = [
          step('NOTES', 'Same', { notes: 'First' }),
          step('CHECKLIST', 'Same', items('One')),
          step('CHECKLIST', 'Same', items('Two')),
          step('CHECKLIST', 'Empty'),
          step('NOTES', 'Same', { notes: 'Second' }),
          step('NOTES', 'Blank'),
          step('SUMMARY', 'Summary'),
        ];
        Object.assign(review, { assets: [], liabilities: [], buckets: [] });
        const { workbook, values } = await exportFile(review);
        expect(workbook.SheetNames).toEqual(['Checklist', 'Notes', 'Finance Review']);
        expect(values('Checklist')).toEqual([
          ['Same', null],
          ['Item', 'Done'],
          ['One', 'Yes'],
          [null, null],
          ['Same', null],
          ['Item', 'Done'],
          ['Two', 'Yes'],
          [null, null],
          ['Empty', null],
          ['Item', 'Done'],
        ]);
        expect(values('Notes')).toEqual([
          ['Title', 'Notes'],
          ['Same', 'First'],
          ['Same', 'Second'],
          ['Blank', null],
        ]);
      });

      it.each([
        [
          'without Liabilities',
          ['ASSETS'] as const,
          [
            ['Asset', 'Amount'],
            ['Checking', 5],
            [null, null],
            ['Net Worth', 5],
          ],
          'ROUND(SUM(B2:B3),2)',
        ],
        [
          'without Assets',
          ['LIABILITIES'] as const,
          [
            ['Liability', 'Amount'],
            [null, null],
            ['Net Worth', 0],
          ],
          'ROUND(-SUM(B2:B2),2)',
        ],
      ])('sums up the Net Worth sheet %s', async (_, kinds, expected, formula) => {
        const review = newReview(JANUARY);
        review.steps = [...kinds.map((kind) => step(kind, kind)), step('SUMMARY', 'Summary')];
        const hasAssets = review.steps[0].kind === 'ASSETS';
        review.assets = hasAssets ? [{ name: 'Checking', amount: '5.00' }] : [];
        review.liabilities = [];
        review.buckets = [];
        const { workbook, values } = await exportFile(review);
        expect(workbook.SheetNames).toEqual(['Net Worth', 'Finance Review']);
        expect(values('Net Worth')).toEqual(expected);
        expect(workbook.Sheets['Net Worth'][`B${expected.length}`].f).toBe(formula);
      });

      it('has a sheet to show, as Excel needs one, when the Review has nothing', async () => {
        const review = newReview(JANUARY);
        review.steps = [
          step('NET_WORTH', 'Net Worth', { viewed: true }),
          step('SUMMARY', 'Summary'),
        ];
        Object.assign(review, { assets: [], liabilities: [], buckets: [] });
        const { workbook } = await exportFile(review);
        expect(workbook.SheetNames).toEqual(['Nothing to show', 'Finance Review']);
      });

      it('holds the largest amounts exactly, in columns that are wide enough', async () => {
        const review = newReview(JANUARY);
        review.assets = [{ name: 'Most', amount: '9999999999999.99' }];
        review.liabilities = [{ name: 'Least', amount: '-9999999999999.98' }];
        const { workbook, values } = await exportFile(review);
        expect(values('Net Worth')[1]).toEqual(['Most', 9999999999999.99]);
        expect(values('Net Worth')[4]).toEqual(['Least', -9999999999999.98]);
        const [, amounts] = workbook.Sheets['Net Worth']['!cols']!;
        expect(amounts.wch!).toBeGreaterThan('-$10,000,000,000,000'.length);
      });

      it('keeps text as it is, whatever is in it', async () => {
        const texts = [
          '=1+1',
          '+1',
          '-1',
          '@SUM(A1)',
          ' spaces around ',
          '123',
          '2026-01',
          'TRUE',
          '_x0041_ and _x005F_',
          'a\u000bb\u0001c\uffffd',
          'tab\tand\nlines and\rmore',
          '<b>&amp;"\'</b>',
          '👩‍👩‍👧 é 漢字',
        ];
        const review = newReview(JANUARY);
        review.assets = texts.map((name) => ({ name, amount: null }));
        review.steps[5].notes = texts.join('\n');
        const { workbook, values } = await exportFile(review);
        const names = values('Net Worth').slice(1, texts.length + 1);
        expect(names.map(([name]) => name)).toEqual(texts);
        expect(values('Notes')[1][1]).toBe(texts.join('\n'));
        const { t, f } = workbook.Sheets['Net Worth']['A2'];
        expect([t, f]).toEqual(['s', undefined]);
      });

      it.each([
        ['plain', 'abcdefghi\n'.repeat(8000)],
        // Every part would end in the middle of an emoji.
        ['with emoji', 'x' + '😀'.repeat(40_000)],
        ['that needs escaping', '_x0041_'.repeat(9000)],
      ])('goes on in the next rows with Notes too long for a cell, %s', async (_, notes) => {
        const review = newReview(JANUARY);
        review.steps[5].notes = notes;
        const { values } = await exportFile(review);
        const [, first, ...rest] = values('Notes');
        expect(first[0]).toBe('Notes');
        expect(rest.length).toBeGreaterThan(1);
        expect(rest.filter(([title]) => title !== null)).toEqual([]);
        const parts = [first, ...rest].map(([, part]) => part as string);
        expect(parts.join('')).toBe(notes);
        expect(parts.filter((part) => /^[\uDC00-\uDFFF]/.test(part))).toEqual([]);
        expect(failure()).toBeUndefined();
      });

      it('says that a Review too large to import again is exported all the same', async () => {
        const review = newReview(JANUARY);
        review.assets = Array.from({ length: 2001 }, (_, i) => ({ name: `${i}`, amount: null }));
        const { values } = await exportFile(review);
        expect(values('Net Worth')[2001]).toEqual(['2000', null]);
        expect(failure()).toContain(
          'This file can’t be imported here again: It has over 2,000 Assets',
        );
      });

      it('says so when it could not check that the file can be imported again', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.stubGlobal('DecompressionStream', undefined);
        const { values } = await exportFile(newReview(JANUARY));
        vi.unstubAllGlobals();
        expect(values('Net Worth')[0]).toEqual(['Asset', 'Amount']);
        expect(failure()).toBe(
          `Downloaded “${FILE}”. It could not be checked whether this file can be imported here again.`,
        );
      });

      it('says that a name too long for Excel is cut off', async () => {
        const review = newReview(JANUARY);
        review.assets[0].name = 'x'.repeat(40_000);
        const { values } = await exportFile(review);
        expect(values('Net Worth')[1]).toEqual(['x'.repeat(32_767), null]);
        expect(failure()).toContain('A name is too long for Excel, and is cut off in the file.');
      });
    });
  });

  describe('with saving off', () => {
    beforeEach(() => (environment.savingAvailable = false));

    async function create(name: string) {
      await type('review-name', name);
      await click('Create Review');
    }

    it('says so, and never sends anything', async () => {
      await visit();
      expect(page.querySelector('.notification')!.textContent).toContain(
        'Nothing you enter here is saved or sent',
      );
      await create('First');
      await enter('balance-0', '12.34');
      await click('Net Worth');
      await click('Notes');
      expect(status()).toBeUndefined();

      await click('New Review');
      await create('Second');
      expect(stepLabels()[0]).toBe('Assets');
      await enter('balance-0', '5');

      // Everything is still there, until the visitor leaves.
      await pick(1);
      expect(picked()).toContain('First');
      expect(input('balance-0').value).toBe('$12');
      expect(stepLabels()[2]).toBe('Net Worth, done');
      await click('Delete');
      expect(picked()).toContain('Second');
      expect(input('balance-0').value).toBe('$5');
      expect(requests()).toBe(0);
    });

    it('warns before Reviews are lost, on closing and on going elsewhere', async () => {
      await visit();
      expect(warnsOnClose()).toBe(false);
      await create('First');
      expect(warnsOnClose()).toBe(true);
      confirm.mockReturnValue(false);
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/punsite');
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining('will be lost'));
      expect(router.url).toBe('/finance');
      confirm.mockReturnValue(true);
      await click('Delete');
      expect(warnsOnClose()).toBe(false);
      expect(requests()).toBe(0);
    });
  });
});
