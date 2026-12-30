import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../app.routes';
import { ReportEntries } from './report-entries';
import { ReportPdf } from './report-pdf';

describe('Vehicle Report', () => {
  let page: HTMLElement;
  let createPdf: ReturnType<typeof vi.fn<(entries: ReportEntries) => Promise<Blob>>>;
  let confirm: ReturnType<typeof vi.spyOn>;
  let downloads: string[];

  beforeEach(() => {
    createPdf = vi.fn(async () => new Blob(['a PDF']));
    confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    downloads = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.download);
    });
    // jsdom has neither.
    URL.createObjectURL = () => 'blob:report';
    URL.revokeObjectURL = () => {};
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(routes),
        { provide: ReportPdf, useValue: { create: createPdf } },
      ],
    });
  });

  afterEach(() => {
    page?.remove();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  async function open() {
    const harness = await RouterTestingHarness.create('/vehicle');
    page = harness.fixture.nativeElement as HTMLElement;
    // Focusing needs the page to be in the document.
    document.body.append(page);
  }

  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  };

  const section = (name: string) =>
    [...page.querySelectorAll('section')].find((s) => s.querySelector('h2')!.textContent === name)!;

  const rows = (name: string) => [...section(name).querySelectorAll<HTMLElement>('[role=group]')];

  function field(label: string, within: HTMLElement = page) {
    const found = [...within.querySelectorAll('label')].find((l) => l.textContent === label)!;
    return page.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[id="${found.htmlFor}"]`)!;
  }

  async function type(label: string, text: string, within?: HTMLElement) {
    const input = field(label, within);
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  async function click(label: string, within: HTMLElement = page) {
    [...within.querySelectorAll('button')].find((b) => b.textContent!.trim() === label)!.click();
    await settle();
  }

  async function fillPart(index: number, quantity: string, unitCost: string) {
    await type('Quantity', quantity, rows('Parts')[index]);
    await type('Unit cost ($)', unitCost, rows('Parts')[index]);
  }

  function warnsOnClose() {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it('shows every section in order, with its fields', async () => {
    await open();
    expect(page.querySelector('h1')!.textContent).toBe('Vehicle Report');
    const sections = [...page.querySelectorAll('section')].map((s) => [
      s.querySelector('h2')!.textContent,
      ...[...s.querySelectorAll('.label')].map((l) => l.textContent),
    ]);
    expect(sections).toEqual([
      ['Maintenance', 'Maintenance date', 'Odometer'],
      ['Owner', 'Name', 'Address line 1', 'Address line 2', 'Phone number', 'Email'],
      ['Vehicle', 'Make', 'Model', 'Year', 'License plate number', 'VIN'],
      ['Services', 'Service description', 'Notes'],
      ['Parts', 'Part name/detail', 'Notes', 'Quantity', 'Unit cost ($)', 'Line total'],
      ['Signature', 'Signature text', 'Signature date'],
      ['Attachments'],
    ]);
  });

  it.each([
    ['late in the evening behind UTC', 'America/New_York', '2026-02-01T04:30:00Z', '2026-01-31'],
    ['early in the morning ahead of UTC', 'Asia/Tokyo', '2026-01-31T15:30:00Z', '2026-02-01'],
  ])('dates default to today on the device %s', async (_, zone, now, expected) => {
    vi.stubEnv('TZ', zone);
    vi.useFakeTimers({ now: new Date(now), toFake: ['Date'] });
    // Or the test would pass whatever the time zone.
    expect(new Date().toISOString().slice(0, 10)).not.toBe(expected);

    await open();

    expect(field('Maintenance date').value).toBe(expected);
    expect(field('Signature date').value).toBe(expected);
  });

  it('opens the native picker with the calendar button', async () => {
    await open();
    const showPicker = vi.fn();
    (field('Signature date') as HTMLInputElement).showPicker = showPicker;
    page.querySelector<HTMLButtonElement>('button[aria-label="Pick the signature date"]')!.click();
    expect(showPicker).toHaveBeenCalledOnce();
  });

  it('takes line breaks in Service and Part text', async () => {
    await open();
    const [service, part] = [rows('Services')[0], rows('Parts')[0]];
    for (const [label, row] of [
      ['Service description', service],
      ['Notes', service],
      ['Part name/detail', part],
      ['Notes', part],
    ] as const) {
      await type(label, 'one\ntwo', row);
      expect(field(label, row).value).toBe('one\ntwo');
    }

    await click('Generate Report');

    const entries = createPdf.mock.lastCall![0];
    expect(entries.services).toMatchObject([{ description: 'one\ntwo', notes: 'one\ntwo' }]);
    expect(entries.parts[0]).toMatchObject({ name: 'one\ntwo', notes: 'one\ntwo' });
  });

  it.each([
    ['Services', 'Service description'],
    ['Parts', 'Part name/detail'],
  ])('adds and removes %s', async (name, label) => {
    await open();
    expect(rows(name)).toHaveLength(1);
    await type(label, 'first', rows(name)[0]);
    await click('Add another', section(name));
    await type(label, 'second', rows(name)[1]);
    await click('Add another', section(name));
    await type(label, 'third', rows(name)[2]);

    const button = (within: HTMLElement, text: string) =>
      [...within.querySelectorAll('button')].find((b) => b.textContent!.trim() === text);
    await click('Remove', rows(name)[1]);
    expect(document.activeElement).toBe(button(rows(name)[1], 'Remove'));

    expect(rows(name).map((row) => field(label, row).value)).toEqual(['first', 'third']);

    await click('Remove', rows(name)[1]);
    expect(document.activeElement).toBe(button(section(name), 'Add another'));
    await click('Remove', rows(name)[0]);
    expect(rows(name)).toHaveLength(0);
    expect(document.activeElement).toBe(button(section(name), 'Add another'));
    await click('Add another', section(name));
    expect(rows(name).map((row) => field(label, row).value)).toEqual(['']);
  });

  it('keeps an error with its Part when an earlier one is removed', async () => {
    await open();
    await click('Add another', section('Parts'));
    await fillPart(1, '-1', '2');

    await click('Remove', rows('Parts')[0]);
    await click('Generate Report');

    const quantity = field('Quantity', rows('Parts')[0]);
    expect(quantity.value).toBe('-1');
    expect(quantity.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(quantity);
    expect(createPdf).not.toHaveBeenCalled();
  });

  it('rounds each line total to the cent before adding', async () => {
    await open();
    expect(section('Parts').textContent).toContain('Total parts cost: $0.00');

    // Floating point makes this 1.00499…, which would round down.
    await fillPart(0, '1', '1.005');
    await click('Add another', section('Parts'));
    await fillPart(1, ' .5 ', '2.01');
    await click('Add another', section('Parts'));
    await fillPart(2, '1000', '1.5');
    await click('Add another', section('Parts'));
    await fillPart(3, '', '9');

    expect(rows('Parts').map((row) => row.querySelector('.line-total')!.textContent)).toEqual([
      '$1.01',
      '$1.01',
      '$1,500.00',
      '$0.00',
    ]);
    expect(section('Parts').textContent).toContain('Total parts cost: $1,502.02');
  });

  it.each(['Quantity', 'Unit cost ($)'])(
    'shows an error for an invalid %s and does not generate',
    async (label) => {
      await open();
      const error = () => field(label).closest('.field')!.querySelector('.help')?.textContent;

      for (const invalid of ['-1', 'two', '1,5', '1.2.3', '.', '1e3', 'NaN', '$5', '1 2']) {
        await type(label, invalid);
        expect(error(), invalid).toContain('Enter a number of zero or more');
        expect(field(label).getAttribute('aria-invalid')).toBe('true');
      }
      expect(section('Parts').textContent).toContain('Total parts cost: —');

      await click('Generate Report');
      expect(createPdf).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(field(label));
      expect(page.querySelector('.notification')!.textContent).toContain('Correct the fields');

      for (const valid of ['0', '2', '5.', '.5', ' 5 ', '10.125', '']) {
        await type(label, valid);
        expect(error(), valid).toBeUndefined();
        expect(field(label).getAttribute('aria-invalid')).toBe('false');
      }
      expect(page.querySelector('.notification')).toBeNull();
      await click('Generate Report');
      expect(createPdf).toHaveBeenCalledOnce();
    },
  );

  describe('taxes', () => {
    const totals = () =>
      [...section('Parts').querySelectorAll('.totals p')].map((line) => line.textContent!.trim());
    const taxes = () => section('Parts').querySelector<HTMLElement>('[aria-label="Taxes"]');

    it('adds an empty rate, and removes it again', async () => {
      await open();
      await fillPart(0, '2', '10');
      expect(taxes()).toBeNull();
      expect(totals()).toEqual(['Total parts cost: $20.00']);

      await click('Add taxes');
      const rate = field('Tax rate (%)', taxes()!);
      expect(rate.value).toBe('');
      expect(document.activeElement).toBe(rate);
      expect(section('Parts').textContent).not.toContain('Add taxes');
      expect(totals()).toEqual(['Subtotal: $20.00', 'Tax (0%): $0.00', 'Total: $20.00']);

      await type('Tax rate (%)', '10');
      expect(totals()).toEqual(['Subtotal: $20.00', 'Tax (10%): $2.00', 'Total: $22.00']);
      await click('Generate Report');
      expect(createPdf.mock.lastCall![0].taxes).toEqual({ added: true, rate: '10' });

      await click('Remove', taxes()!);
      expect(taxes()).toBeNull();
      expect(totals()).toEqual(['Total parts cost: $20.00']);
      expect(document.activeElement!.textContent!.trim()).toBe('Add taxes');
      await click('Generate Report');
      expect(createPdf.mock.lastCall![0].taxes).toEqual({ added: false, rate: '' });

      await click('Add taxes');
      expect(field('Tax rate (%)').value).toBe('');
    });

    it.each([
      ['8.875', '100', 'Tax (8.875%): $8.88', 'Total: $108.88'],
      ['8.875', '99.99', 'Tax (8.875%): $8.87', 'Total: $108.86'],
      // Floating point makes this 1.00499…, which would round down.
      ['1.005', '100', 'Tax (1.005%): $1.01', 'Total: $101.01'],
      [' .5 ', '1000', 'Tax (0.5%): $5.00', 'Total: $1,005.00'],
      ['7.', '1', 'Tax (7%): $0.07', 'Total: $1.07'],
      ['0', '1', 'Tax (0%): $0.00', 'Total: $1.00'],
    ])('rounds tax at %s%% on $%s to the cent', async (rate, cost, tax, total) => {
      await open();
      await fillPart(0, '1', cost);
      await click('Add taxes');
      await type('Tax rate (%)', rate);
      expect(totals().slice(1)).toEqual([tax, total]);
    });

    it('taxes the subtotal of all Parts, not each one', async () => {
      await open();
      await fillPart(0, '1', '0.05');
      await click('Add another', section('Parts'));
      await fillPart(1, '1', '0.05');
      await click('Add taxes');
      await type('Tax rate (%)', '10');
      expect(totals()).toEqual(['Subtotal: $0.10', 'Tax (10%): $0.01', 'Total: $0.11']);
    });

    it('shows an error for an invalid rate and does not generate', async () => {
      await open();
      await fillPart(0, '1', '5');
      await click('Add taxes');
      for (const invalid of ['-1', 'two', '8,5', '8%']) {
        await type('Tax rate (%)', invalid);
        const rate = field('Tax rate (%)');
        expect(rate.getAttribute('aria-invalid')).toBe('true');
        const error = page.querySelector(`[id="${rate.getAttribute('aria-describedby')}"]`)!;
        expect(error.textContent, invalid).toContain('Enter a number of zero or more');
      }
      expect(totals()).toEqual(['Subtotal: $5.00', 'Tax: —', 'Total: —']);

      await click('Generate Report');
      expect(createPdf).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(field('Tax rate (%)'));

      await click('Remove', taxes()!);
      await click('Generate Report');
      expect(createPdf).toHaveBeenCalledOnce();
    });

    it('shows no totals while a Part is invalid', async () => {
      await open();
      await click('Add taxes');
      await type('Tax rate (%)', '5');
      await fillPart(0, '1', 'x');
      expect(totals()).toEqual(['Subtotal: —', 'Tax (5%): —', 'Total: —']);
    });

    it('moves focus to "Add another", not the taxes, after removing the last Part', async () => {
      await open();
      await click('Add taxes');
      await click('Remove', rows('Parts')[0]);
      expect(document.activeElement!.textContent!.trim()).toBe('Add another');
      expect(totals()).toEqual(['Subtotal: $0.00', 'Tax (0%): $0.00', 'Total: $0.00']);
    });

    it('warns before leaving once a rate is entered', async () => {
      await open();
      await click('Add taxes');
      expect(warnsOnClose()).toBe(false);
      await type('Tax rate (%)', '0');
      expect(warnsOnClose()).toBe(true);
      await click('Remove', taxes()!);
      expect(warnsOnClose()).toBe(false);
    });

    it('are removed by Clear form', async () => {
      await open();
      await click('Add taxes');
      await type('Tax rate (%)', 'x');
      await click('Clear form');
      expect(taxes()).toBeNull();
      expect(totals()).toEqual(['Total parts cost: $0.00']);
      expect(warnsOnClose()).toBe(false);
      await click('Add taxes');
      expect(field('Tax rate (%)').value).toBe('');
    });
  });

  it('downloads the Report, named after the maintenance date', async () => {
    await open();
    await type('Maintenance date', '2026-01-31');
    await type('Name', 'Sample Owner');
    await type('Make', 'Sample Make');

    await click('Generate Report');

    expect(createPdf.mock.lastCall![0]).toMatchObject({
      maintenance: { date: '2026-01-31' },
      owner: { name: 'Sample Owner' },
      vehicle: { make: 'Sample Make' },
    });
    expect(downloads).toEqual(['2026-01-31 Maintenance Record.pdf']);
  });

  it('keeps focus on the button while generating, and generates once', async () => {
    let finish!: (pdf: Blob) => void;
    createPdf.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await open();
    const button = [...page.querySelectorAll('button')].find(
      (b) => b.textContent!.trim() === 'Generate Report',
    )!;
    button.focus();
    await click('Generate Report');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);
    await click('Generate Report');
    expect(createPdf).toHaveBeenCalledOnce();

    finish(new Blob(['a PDF']));
    await settle();
    expect(button.getAttribute('aria-disabled')).toBe('false');
    expect(downloads).toHaveLength(1);
  });

  it('names the Report after today without a maintenance date', async () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 31, 23, 30), toFake: ['Date'] });
    await open();
    await type('Maintenance date', '');
    await click('Generate Report');
    expect(downloads).toEqual(['2026-01-31 Maintenance Record.pdf']);
  });

  it('says so when the Report could not be generated, and lets the Owner try again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    createPdf.mockRejectedValueOnce(new Error('offline'));
    await open();

    await click('Generate Report');
    expect(page.querySelector('.notification')!.textContent).toContain('Could not generate');
    expect(downloads).toEqual([]);

    await click('Generate Report');
    expect(page.querySelector('.notification')).toBeNull();
    expect(downloads).toHaveLength(1);
  });

  it('clears everything, only once confirmed', async () => {
    await open();
    const initial = () => [...page.querySelectorAll('input, textarea')].map(valueOf);
    const valueOf = (input: Element) => (input as HTMLInputElement).value;
    const before = initial();
    for (const input of page.querySelectorAll<HTMLInputElement>('input, textarea')) {
      if (input.type === 'file') continue;
      input.value = input.type === 'date' ? '2020-01-01' : 'x';
      input.dispatchEvent(new Event('input'));
    }
    await click('Add another', section('Services'));
    await click('Add another', section('Parts'));
    await click('Generate Report');
    expect(page.querySelector('.notification')).not.toBeNull();

    confirm.mockReturnValue(false);
    await click('Clear form');
    expect(field('Name').value).toBe('x');
    expect(rows('Parts')).toHaveLength(2);

    confirm.mockReturnValue(true);
    await click('Clear form');
    expect(initial()).toEqual(before);
    expect(page.querySelector('.help, .notification')).toBeNull();
    expect(warnsOnClose()).toBe(false);
  });

  describe('leaving', () => {
    it('does not warn when nothing is entered', async () => {
      await open();
      await click('Add another', section('Services'));

      expect(warnsOnClose()).toBe(false);
      expect(await TestBed.inject(Router).navigateByUrl('/punsite')).toBe(true);
      expect(confirm).not.toHaveBeenCalled();
    });

    it.each([
      ['Odometer', '1'],
      ['Service description', 'x'],
      ['Quantity', '1'],
      ['Signature date', '2020-01-01'],
    ])('warns when only %s is entered', async (label, text) => {
      await open();
      await type(label, text);
      expect(warnsOnClose()).toBe(true);
    });

    it('goes elsewhere on the Site only once confirmed', async () => {
      await open();
      await type('Name', 'Sample Owner');
      const router = TestBed.inject(Router);

      confirm.mockReturnValue(false);
      expect(await router.navigateByUrl('/punsite')).toBe(false);
      expect(router.url).toBe('/vehicle');
      expect(field('Name').value).toBe('Sample Owner');

      confirm.mockReturnValue(true);
      expect(await router.navigateByUrl('/punsite')).toBe(true);
      expect(router.url).toBe('/punsite');
      expect(warnsOnClose()).toBe(false);
    });
  });
});
