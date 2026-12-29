import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { environment } from '../../environments/environment';
import { routes } from '../app.routes';
import { newReview, Review } from './reviews';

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
  const status = () => page.querySelector('.save-status [role=status]')?.textContent;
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
