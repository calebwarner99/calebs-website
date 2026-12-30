import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { UnreadableAttachments } from '../attachment-file';
import { ReportEntries } from '../report-entries';
import { ReportPdf } from '../report-pdf';

const MEGABYTE = 1024 * 1024;

/** The start of a file of each kind. */
const STARTS = {
  jpg: '\xff\xd8\xff\xe0',
  png: '\x89PNG\r\n\x1a\n',
  gif: 'GIF89a',
  webp: 'RIFF\0\0\0\0WEBPVP8 ',
  pdf: '%PDF-1.7',
};

function file(name: string, start: string = STARTS.pdf, size = start.length) {
  const bytes = new Uint8Array(size);
  bytes.set([...start].map((character) => character.charCodeAt(0)));
  return new File([bytes], name);
}

describe('Attachments', () => {
  let page: HTMLElement;
  let createPdf: ReturnType<
    typeof vi.fn<(entries: ReportEntries, attachments: readonly File[]) => Promise<Blob>>
  >;
  let downloads: number;

  beforeEach(async () => {
    createPdf = vi.fn(async () => new Blob(['a PDF']));
    downloads = 0;
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      downloads++;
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
    const harness = await RouterTestingHarness.create('/vehicle');
    page = harness.fixture.nativeElement as HTMLElement;
    // Focusing needs the page to be in the document.
    document.body.append(page);
  });

  afterEach(() => {
    page.remove();
    vi.restoreAllMocks();
  });

  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    TestBed.tick();
  };

  const picker = () => page.querySelector<HTMLInputElement>('input[type=file]')!;

  async function pick(...files: File[]) {
    // Only a browser can put files in the input.
    Object.defineProperty(picker(), 'files', { value: files, configurable: true });
    picker().dispatchEvent(new Event('change'));
    await settle();
  }

  /** Whether the page took the event, rather than the browser. */
  function drag(type: string, target: Element, files: File[], types = ['Files']) {
    // jsdom has no DragEvent.
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer: { files, types }, relatedTarget: document.body });
    target.dispatchEvent(event);
    TestBed.tick();
    return event.defaultPrevented;
  }

  const names = () =>
    [...page.querySelectorAll('app-attachments li')].map((item) =>
      item.querySelector('button')!.getAttribute('aria-label')!.replace('Remove ', ''),
    );

  const alerts = () => [...page.querySelectorAll('[role=alert]')].map((a) => a.textContent!.trim());

  async function click(name: string) {
    [...page.querySelectorAll('button')]
      .find((b) => (b.getAttribute('aria-label') ?? b.textContent!.trim()) === name)!
      .click();
    await settle();
  }

  function warnsOnClose() {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it('lists picked files, and passes them on in order', async () => {
    const files = [file('b.pdf'), file('a.jpg', STARTS.jpg, 1.5 * MEGABYTE)];
    const last = file('c.png', STARTS.png);
    await pick(...files);
    await pick(last);

    expect(names()).toEqual(['b.pdf', 'a.jpg', 'c.png']);
    expect(page.querySelectorAll('app-attachments li')[1].textContent).toContain('a.jpg (1.5 MB)');
    await click('Generate Report');
    expect(createPdf.mock.lastCall![1]).toEqual([...files, last]);
    expect(downloads).toBe(1);
  });

  it('takes files dropped on the drop area', async () => {
    const area = page.querySelector('.drop-area')!;
    const host = page.querySelector('app-attachments')!;
    expect(drag('dragover', area, [])).toBe(true);
    expect(host.classList).toContain('dragging');
    drag('dragleave', area, []);
    expect(host.classList).not.toContain('dragging');

    drag('dragover', area, []);
    expect(drag('drop', area, [file('a.pdf'), file('b.pdf')])).toBe(true);
    await settle();
    expect(host.classList).not.toContain('dragging');
    expect(names()).toEqual(['a.pdf', 'b.pdf']);
  });

  it('does not let the browser open a file dropped elsewhere', async () => {
    const heading = page.querySelector('h1')!;
    expect(drag('dragover', heading, [])).toBe(true);
    expect(drag('drop', heading, [file('a.pdf')])).toBe(true);
    await settle();
    expect(names()).toEqual([]);
  });

  it('leaves dragged text alone', () => {
    for (const target of [page.querySelector('h1')!, page.querySelector('.drop-area')!]) {
      expect(drag('dragover', target, [], ['text/plain'])).toBe(false);
      expect(drag('drop', target, [], ['text/plain'])).toBe(false);
    }
  });

  it('removes files, moving focus to the next Remove or the picker', async () => {
    const again = file('c.pdf');
    await pick(file('a.pdf'), file('b.pdf'), again);

    await click('Remove a.pdf');
    expect(names()).toEqual(['b.pdf', 'c.pdf']);
    expect(document.activeElement!.getAttribute('aria-label')).toBe('Remove b.pdf');
    await click('Remove c.pdf');
    expect(names()).toEqual(['b.pdf']);
    expect(document.activeElement).toBe(picker());

    // The browser only reports a change if the input no longer holds the file.
    expect(picker().value).toBe('');
    await pick(again);
    expect(names()).toEqual(['b.pdf', 'c.pdf']);
  });

  it.each(Object.entries(STARTS))('accepts a %s, whatever its name', async (_, start) => {
    await pick(file('sample.txt', start));
    expect(names()).toEqual(['sample.txt']);
    expect(alerts()).toEqual([]);
  });

  it('names each rejected file and the reason, and adds the others', async () => {
    const unreadable = file('gone.pdf');
    unreadable.slice = () => {
      throw new DOMException('gone', 'NotReadableError');
    };
    await pick(
      file('good.pdf'),
      file('renamed.pdf', 'Just text'),
      file('empty.jpg', ''),
      file('big.pdf', STARTS.pdf, 10 * MEGABYTE + 1),
      unreadable,
    );

    expect(names()).toEqual(['good.pdf']);
    expect([...page.querySelectorAll('[role=alert] p')].map((p) => p.textContent)).toEqual([
      '“renamed.pdf” was not added: it is not a JPG, PNG, WEBP, GIF or PDF.',
      '“empty.jpg” was not added: it is empty, or a folder.',
      '“big.pdf” was not added: it is over 10 MB.',
      '“gone.pdf” was not added: it could not be read.',
    ]);

    await pick(file('fine.pdf'));
    expect(alerts()).toEqual([]);
  });

  it('takes up to 10 MB each and 30 MB in total', async () => {
    const full = (name: string) => file(name, STARTS.pdf, 10 * MEGABYTE);
    await pick(full('1.pdf'), full('2.pdf'), full('3.pdf'));
    expect(names()).toEqual(['1.pdf', '2.pdf', '3.pdf']);

    await pick(file('4.pdf'));
    expect(names()).toHaveLength(3);
    expect(alerts()).toEqual(['“4.pdf” was not added: Attachments would be over 30 MB in total.']);

    await click('Remove 2.pdf');
    expect(alerts()).toEqual([]);
    await pick(file('4.pdf'));
    expect(names()).toEqual(['1.pdf', '3.pdf', '4.pdf']);
  });

  it.each([
    [66, 'less than 1 KB'],
    [1024, '1 KB'],
    [MEGABYTE - 1, '1023 KB'],
    [MEGABYTE, '1.0 MB'],
  ])('shows a size of %i bytes as %s', async (size, text) => {
    await pick(file('a.pdf', STARTS.pdf, size));
    expect(page.querySelector('app-attachments li')!.textContent).toContain(`a.pdf (${text})`);
  });

  it('forgets rejected files once the Report is generated', async () => {
    await pick(file('empty.pdf', ''));
    expect(alerts()).toHaveLength(1);
    await click('Generate Report');
    expect(alerts()).toEqual([]);
  });

  it('names the unreadable ones until they are removed, and downloads nothing', async () => {
    const [good, bad] = [file('good.pdf'), file('bad.pdf')];
    createPdf.mockRejectedValueOnce(new UnreadableAttachments([bad]));
    await pick(good, bad);

    await click('Generate Report');
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toMatch(/^Could not generate the Report\..*bad\.pdf$/s);
    expect(alerts()[0]).not.toContain('good.pdf');
    expect(downloads).toBe(0);

    await click('Remove bad.pdf');
    expect(alerts()).toEqual([]);
    await click('Generate Report');
    expect(createPdf.mock.lastCall![1]).toEqual([good]);
    expect(downloads).toBe(1);
  });

  it('are something to lose, until Clear form removes them', async () => {
    expect(warnsOnClose()).toBe(false);
    await pick(file('a.pdf'), file('empty.pdf', ''));
    expect(warnsOnClose()).toBe(true);
    expect(alerts()).toHaveLength(1);

    await click('Clear form');
    expect(names()).toEqual([]);
    expect(alerts()).toEqual([]);
    expect(warnsOnClose()).toBe(false);
  });
});
