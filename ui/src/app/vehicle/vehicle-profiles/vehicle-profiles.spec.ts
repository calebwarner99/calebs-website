import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { environment } from '../../../environments/environment';
import { routes } from '../../app.routes';

const URL = `${environment.apiBaseUrl}/vehicle/profiles`;

const SEDAN = {
  id: 1,
  name: 'Sample sedan',
  owner: {
    name: 'Sample Owner',
    address1: '1 Example Street',
    address2: 'Example City',
    phone: '555-0100',
    email: 'owner@example.com',
  },
  vehicle: {
    make: 'Sample Make',
    model: 'Sedan',
    year: '2020',
    licensePlate: 'SAMPLE1',
    vin: 'SAMPLEVIN1',
  },
};

const TRUCK = {
  id: 2,
  name: 'Sample truck',
  owner: { ...SEDAN.owner, phone: '555-0101' },
  vehicle: {
    make: 'Other Make',
    model: 'Truck',
    year: '2021',
    licensePlate: 'SAMPLE2',
    vin: 'SAMPLEVIN2',
  },
};

const summaries = [TRUCK, SEDAN].map(({ id, name }) => ({ id, name }));

/** The label of each field, with what a profile puts in it. */
const fieldsOf = ({ owner, vehicle }: Pick<typeof SEDAN, 'owner' | 'vehicle'>) => ({
  Name: owner.name,
  'Address line 1': owner.address1,
  'Address line 2': owner.address2,
  'Phone number': owner.phone,
  Email: owner.email,
  Make: vehicle.make,
  Model: vehicle.model,
  Year: vehicle.year,
  'License plate number': vehicle.licensePlate,
  VIN: vehicle.vin,
});

const LABELS = Object.keys(fieldsOf(SEDAN));
const BLANK = Object.fromEntries(LABELS.map((label) => [label, '']));

describe('Vehicle profiles', () => {
  let page: HTMLElement;
  let backend: HttpTestingController;
  let confirm: ReturnType<typeof vi.spyOn>;
  let prompt: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    // Accepts the suggested name.
    prompt = vi
      .spyOn(window, 'prompt')
      .mockImplementation((_, suggestion?: string) => suggestion ?? '');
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
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  };

  async function openForm() {
    const harness = await RouterTestingHarness.create('/vehicle');
    page = harness.fixture.nativeElement as HTMLElement;
    // Focusing needs the page to be in the document.
    document.body.append(page);
    await settle();
  }

  async function open(list = summaries) {
    await openForm();
    await reply(backend.expectOne(URL), list);
  }

  async function reply(request: TestRequest, body: object | null = null) {
    request.flush(body);
    await settle();
  }

  async function fail(request: TestRequest, status = 500) {
    request.flush(null, { status, statusText: 'Failed' });
    await settle();
  }

  const picker = () => page.querySelector<HTMLSelectElement>('select')!;
  const pickedName = () => picker().selectedOptions[0].textContent!.trim();
  const options = () => [...picker().options].map((option) => option.textContent!.trim());

  async function choose(name: string) {
    picker().value = [...picker().options].find((o) => o.textContent!.trim() === name)!.value;
    picker().dispatchEvent(new Event('change'));
    await settle();
  }

  async function pick(profile: typeof SEDAN) {
    await choose(profile.name);
    await reply(backend.expectOne(`${URL}/${profile.id}`), profile);
  }

  function field(label: string) {
    const found = [...page.querySelectorAll('label')].find((l) => l.textContent === label)!;
    return page.querySelector<HTMLInputElement>(`[id="${found.htmlFor}"]`)!;
  }

  const entered = () =>
    Object.fromEntries(LABELS.map((label): [string, string] => [label, field(label).value]));

  async function type(label: string, text: string) {
    field(label).value = text;
    field(label).dispatchEvent(new Event('input'));
    await settle();
  }

  const button = (label: string) =>
    [...page.querySelectorAll('button')].find((b) => b.textContent!.trim() === label)!;

  async function click(label: string) {
    button(label).click();
    await settle();
  }

  const failure = () => page.querySelector('.notification')?.textContent?.trim();
  const status = () => page.querySelector('[role=status]')!.textContent!.trim();

  function warnsOnClose() {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it('is at the top of the form, listing the profiles by name', async () => {
    await open();
    expect(page.querySelector('form label')!.textContent).toBe('Vehicle profile');
    expect(options()).toEqual(['None', 'Sample sedan', 'Sample truck']);
    expect(pickedName()).toBe('None');
    expect(button('Save as new').disabled).toBe(false);
    expect(button('Update').disabled).toBe(true);
    expect(button('Delete').disabled).toBe(true);
  });

  it('is hidden with saving off, and sends nothing', async () => {
    environment.savingAvailable = false;
    await openForm();
    expect(page.textContent).not.toContain('Vehicle profile');
    expect(page.querySelector('select')).toBeNull();
    expect(button('Save as new')).toBeUndefined();

    await type('Name', 'Sample Owner');
    expect(warnsOnClose()).toBe(true);
    await click('Clear form');
    expect(entered()).toEqual(BLANK);
    expect(warnsOnClose()).toBe(false);
    backend.expectNone(() => true);
  });

  it('says so when the profiles cannot be loaded, and retries', async () => {
    await openForm();
    await fail(backend.expectOne(URL));
    expect(failure()).toContain('Could not load the Vehicle profiles.');
    // The form works without them.
    await type('Name', 'Sample Owner');

    await click('Retry');
    await reply(backend.expectOne(URL), summaries);
    expect(options()).toHaveLength(3);
    expect(field('Name').value).toBe('Sample Owner');
  });

  describe('picking', () => {
    it('fills in the Owner and Vehicle, and nothing else', async () => {
      await open();
      await type('Odometer', '12345');
      await type('Service description', 'Oil change');
      await type('Signature text', 'Sample Signature');
      await type('Maintenance date', '2026-01-31');

      await pick(SEDAN);

      expect(entered()).toEqual(fieldsOf(SEDAN));
      expect(pickedName()).toBe('Sample sedan');
      expect(field('Odometer').value).toBe('12345');
      expect(field('Service description').value).toBe('Oil change');
      expect(field('Signature text').value).toBe('Sample Signature');
      expect(field('Maintenance date').value).toBe('2026-01-31');
      expect(confirm).not.toHaveBeenCalled();
      expect(button('Update').disabled).toBe(false);
      expect(button('Delete').disabled).toBe(false);
    });

    it('asks before replacing typed entries', async () => {
      await open();
      await type('VIN', 'TYPED');

      confirm.mockReturnValue(false);
      await pick(SEDAN);
      expect(confirm).toHaveBeenCalledOnce();
      expect(entered()).toEqual({ ...BLANK, VIN: 'TYPED' });
      expect(pickedName()).toBe('None');

      confirm.mockReturnValue(true);
      await pick(SEDAN);
      expect(entered()).toEqual(fieldsOf(SEDAN));
    });

    it('does not ask when nothing typed would be lost', async () => {
      await open();
      await type('Name', SEDAN.owner.name);
      await type('Make', '  ');
      await pick(SEDAN);
      await pick(TRUCK);
      expect(entered()).toEqual(fieldsOf(TRUCK));
      expect(confirm).not.toHaveBeenCalled();
    });

    it('asks before replacing changes to the picked profile', async () => {
      await open();
      await pick(SEDAN);
      await type('Phone number', '555-0199');

      confirm.mockReturnValue(false);
      await pick(TRUCK);
      expect(confirm).toHaveBeenCalledOnce();
      expect(entered()).toEqual({ ...fieldsOf(SEDAN), 'Phone number': '555-0199' });
      expect(pickedName()).toBe('Sample sedan');
    });

    it('blanks the Owner and Vehicle for None, asking only if entries would be lost', async () => {
      await open();
      await pick(SEDAN);
      await type('Odometer', '12345');
      await choose('None');
      expect(confirm).not.toHaveBeenCalled();
      expect(entered()).toEqual(BLANK);
      expect(field('Odometer').value).toBe('12345');
      expect(button('Update').disabled).toBe(true);

      await pick(SEDAN);
      await type('VIN', 'TYPED');
      confirm.mockReturnValue(false);
      await choose('None');
      expect(field('VIN').value).toBe('TYPED');
      expect(pickedName()).toBe('Sample sedan');
    });

    it('keeps the entries when the profile cannot be loaded', async () => {
      await open();
      await type('Name', 'Typed');
      await choose(SEDAN.name);
      await fail(backend.expectOne(`${URL}/1`));
      expect(failure()).toContain('Could not load the Vehicle profile.');
      expect(field('Name').value).toBe('Typed');
      expect(pickedName()).toBe('None');
    });

    it('drops a profile that was deleted in another tab', async () => {
      await open();
      await pick(TRUCK);
      await choose(SEDAN.name);
      await fail(backend.expectOne(`${URL}/1`), 404);
      expect(failure()).toContain('no longer exists');
      expect(options()).toEqual(['None', 'Sample truck']);
      expect(pickedName()).toBe('Sample truck');
      expect(entered()).toEqual(fieldsOf(TRUCK));
    });

    it('does not fill a form that was cleared or left meanwhile', async () => {
      await open();
      await choose(SEDAN.name);
      const cleared = backend.expectOne(`${URL}/1`);
      await click('Clear form');
      expect(cleared.cancelled).toBe(true);
      expect(button('Save as new').getAttribute('aria-disabled')).toBe('false');
      expect(entered()).toEqual(BLANK);
      expect(pickedName()).toBe('None');

      await type('Name', 'Typed');
      await choose(SEDAN.name);
      const left = backend.expectOne(`${URL}/1`);
      await TestBed.inject(Router).navigateByUrl('/punsite');
      expect(left.cancelled).toBe(true);
    });

    it('says that the server is waking up while it waits, with the buttons unavailable', async () => {
      await open();
      await pick(TRUCK);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms).then(() => TestBed.tick());
      picker().value = '1';
      picker().dispatchEvent(new Event('change'));
      await wait(100);
      expect(page.querySelector('.picker')!.textContent).toContain('Loading…');
      expect(picker().getAttribute('aria-disabled')).toBe('false');
      for (const label of ['Save as new', 'Update', 'Delete']) {
        expect(button(label).getAttribute('aria-disabled')).toBe('true');
      }
      await wait(3000);
      expect(page.querySelector('.picker')!.textContent).toContain('Waking the server up');
      vi.useRealTimers();

      await reply(backend.expectOne(`${URL}/1`), SEDAN);
      expect(page.querySelector('.picker')!.textContent).not.toContain('Waking');
      expect(button('Update').getAttribute('aria-disabled')).toBe('false');
    });

    it('lets the latest pick win', async () => {
      await open();
      await choose(SEDAN.name);
      const first = backend.expectOne(`${URL}/1`);
      // Still shown, so that the next arrow key goes on from it.
      expect(pickedName()).toBe('Sample sedan');
      await choose(TRUCK.name);
      expect(first.cancelled).toBe(true);
      await reply(backend.expectOne(`${URL}/2`), TRUCK);
      expect(entered()).toEqual(fieldsOf(TRUCK));

      await type('VIN', 'TYPED');
      await choose(SEDAN.name);
      const second = backend.expectOne(`${URL}/1`);
      await choose(TRUCK.name);
      expect(second.cancelled).toBe(true);
      expect(field('VIN').value).toBe('TYPED');
      expect(button('Update').getAttribute('aria-disabled')).toBe('false');
      expect(confirm).not.toHaveBeenCalled();
    });

    it('lists the name that a profile was given in another tab', async () => {
      await open();
      await choose(SEDAN.name);
      await reply(backend.expectOne(`${URL}/1`), { ...SEDAN, name: 'Zebra sedan' });
      expect(options()).toEqual(['None', 'Sample truck', 'Zebra sedan']);
      expect(pickedName()).toBe('Zebra sedan');
    });
  });

  describe('Save as new', () => {
    it('saves the Owner and Vehicle only, named after the Vehicle', async () => {
      await open();
      for (const [label, text] of Object.entries(fieldsOf(SEDAN))) await type(label, text);
      await type('Odometer', '12345');

      await click('Save as new');

      expect(prompt).toHaveBeenCalledWith(expect.any(String), '2020 Sample Make Sedan');
      const request = backend.expectOne({ method: 'POST', url: URL });
      expect(request.request.body).toEqual({
        name: '2020 Sample Make Sedan',
        owner: SEDAN.owner,
        vehicle: SEDAN.vehicle,
      });
      await reply(request, { ...SEDAN, id: 3 });
      expect(options()).toEqual(['None', '2020 Sample Make Sedan', 'Sample sedan', 'Sample truck']);
      expect(pickedName()).toBe('2020 Sample Make Sedan');
      expect(status()).toBe('Saved “2020 Sample Make Sedan”.');
      expect(entered()).toEqual(fieldsOf(SEDAN));

      await type('VIN', 'TYPED');
      expect(status()).toBe('');
    });

    it('leaves blanks out of the suggested name, and trims the given one', async () => {
      await open([]);
      await type('Make', ' Sample Make ');
      prompt.mockReturnValue('  My sedan ');
      await click('Save as new');
      expect(prompt).toHaveBeenCalledWith(expect.any(String), 'Sample Make');
      const request = backend.expectOne({ method: 'POST', url: URL });
      expect(request.request.body.name).toBe('My sedan');
      await reply(request, { id: 3 });
    });

    it('saves nothing when cancelled or without a name', async () => {
      await open();
      prompt.mockReturnValue(null);
      await click('Save as new');
      expect(failure()).toBeUndefined();
      prompt.mockReturnValue('  ');
      await click('Save as new');
      expect(failure()).toContain('needs a name');
    });

    it('adds a profile beside the picked one', async () => {
      await open();
      await pick(SEDAN);
      prompt.mockReturnValue('Copy');
      await click('Save as new');
      await reply(backend.expectOne({ method: 'POST', url: URL }), { id: 3 });
      expect(options()).toEqual(['None', 'Copy', 'Sample sedan', 'Sample truck']);
      expect(pickedName()).toBe('Copy');
    });

    it.each([0, 400, 404, 500])('keeps the entries when saving fails with %i', async (code) => {
      await open();
      await type('Make', 'Sample Make');
      await click('Save as new');
      const request = backend.expectOne({ method: 'POST', url: URL });
      if (code) await fail(request, code);
      else {
        request.error(new ProgressEvent('error'));
        await settle();
      }
      expect(failure()).toContain('Could not save “Sample Make”. Your entries are still here.');
      expect(entered()).toEqual({ ...BLANK, Make: 'Sample Make' });
      expect(pickedName()).toBe('None');
      expect(warnsOnClose()).toBe(true);

      await click('Save as new');
      expect(failure()).toBeUndefined();
      await reply(backend.expectOne({ method: 'POST', url: URL }), { id: 3 });
      expect(pickedName()).toBe('Sample Make');
    });

    it('saves once however often it is pressed, keeping focus', async () => {
      await open();
      await pick(SEDAN);
      button('Save as new').focus();
      await click('Save as new');
      expect(button('Save as new').getAttribute('aria-disabled')).toBe('true');
      for (const label of ['Save as new', 'Update', 'Delete']) await click(label);
      await choose(TRUCK.name);
      expect(pickedName()).toBe('Sample sedan');
      expect(prompt).toHaveBeenCalledOnce();

      // Fails if there was more than one.
      await reply(
        backend.expectOne(() => true),
        { id: 3 },
      );
      expect(document.activeElement).toBe(button('Save as new'));
      expect(button('Save as new').getAttribute('aria-disabled')).toBe('false');
    });

    it('stays unpicked when the form was cleared while saving', async () => {
      await open([]);
      await type('Make', 'Sample Make');
      await click('Save as new');
      await click('Clear form');
      await reply(backend.expectOne({ method: 'POST', url: URL }), { id: 3 });
      expect(options()).toEqual(['None', 'Sample Make']);
      expect(pickedName()).toBe('None');
      expect(warnsOnClose()).toBe(false);
    });
  });

  it.each([500, 404])(
    'says nothing of a write that fails with %i after Clear form',
    async (code) => {
      await open();
      await pick(SEDAN);
      await click('Update');
      const update = backend.expectOne(`${URL}/1`);
      await click('Clear form');
      expect(button('Save as new').getAttribute('aria-disabled')).toBe('false');

      // It neither ends nor changes what is started meanwhile.
      await click('Save as new');
      expect(failure()).toContain('needs a name');
      await type('Make', 'Sample Make');
      await click('Save as new');
      const create = backend.expectOne({ method: 'POST', url: URL });
      await fail(update, code);
      expect(failure()).toBeUndefined();
      expect(button('Save as new').getAttribute('aria-disabled')).toBe('true');
      expect(options().includes('Sample sedan')).toBe(code !== 404);

      await reply(create, { id: 3 });
      expect(pickedName()).toBe('Sample Make');
    },
  );

  describe('Update', () => {
    it('saves the entries and the name, and nothing before it is pressed', async () => {
      await open();
      await pick(SEDAN);
      await type('VIN', 'CHANGED');
      // Nothing is sent, or this would find it.
      backend.expectNone(() => true);

      prompt.mockReturnValue('Zebra sedan');
      await click('Update');
      expect(prompt).toHaveBeenCalledWith(expect.any(String), 'Sample sedan');
      const request = backend.expectOne({ method: 'PUT', url: `${URL}/1` });
      expect(request.request.body).toEqual({
        name: 'Zebra sedan',
        owner: SEDAN.owner,
        vehicle: { ...SEDAN.vehicle, vin: 'CHANGED' },
      });
      await reply(request);
      expect(options()).toEqual(['None', 'Sample truck', 'Zebra sedan']);
      expect(pickedName()).toBe('Zebra sedan');
      expect(status()).toBe('Saved “Zebra sedan”.');
    });

    it('sends nothing when cancelled', async () => {
      await open();
      await pick(SEDAN);
      await type('VIN', 'CHANGED');
      prompt.mockReturnValue(null);
      await click('Update');
      expect(prompt).toHaveBeenCalledOnce();
      expect(backend.match(() => true)).toEqual([]);
      expect(field('VIN').value).toBe('CHANGED');
      expect(status()).toBe('');
    });

    it('keeps the entries when it fails', async () => {
      await open();
      await pick(SEDAN);
      await type('VIN', 'CHANGED');
      prompt.mockReturnValue('New name');
      await click('Update');
      await fail(backend.expectOne(`${URL}/1`));
      expect(failure()).toContain('Could not save “New name”. Your entries are still here.');
      expect(field('VIN').value).toBe('CHANGED');
      expect(pickedName()).toBe('Sample sedan');
      expect(warnsOnClose()).toBe(true);
    });

    it('offers to save as new when the profile was deleted in another tab', async () => {
      await open();
      await pick(SEDAN);
      button('Update').focus();
      await click('Update');
      await fail(backend.expectOne(`${URL}/1`), 404);
      expect(failure()).toContain('choose “Save as new”');
      expect(options()).toEqual(['None', 'Sample truck']);
      expect(pickedName()).toBe('None');
      expect(entered()).toEqual(fieldsOf(SEDAN));
      expect(warnsOnClose()).toBe(true);
      expect(document.activeElement).toBe(picker());
    });
  });

  describe('Delete', () => {
    it('deletes once confirmed, and keeps the entries', async () => {
      await open();
      await pick(SEDAN);

      confirm.mockReturnValue(false);
      await click('Delete');
      backend.expectNone(() => true);

      confirm.mockReturnValue(true);
      button('Delete').focus();
      await click('Delete');
      expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('“Sample sedan”'));
      await reply(backend.expectOne({ method: 'DELETE', url: `${URL}/1` }));
      expect(options()).toEqual(['None', 'Sample truck']);
      expect(pickedName()).toBe('None');
      expect(entered()).toEqual(fieldsOf(SEDAN));
      expect(document.activeElement).toBe(picker());
      // They are saved nowhere now.
      expect(warnsOnClose()).toBe(true);
    });

    it('leaves the focus where the user moved it meanwhile', async () => {
      await open();
      await pick(SEDAN);
      button('Delete').focus();
      await click('Delete');
      field('Odometer').focus();
      await reply(backend.expectOne(`${URL}/1`));
      expect(document.activeElement).toBe(field('Odometer'));
    });

    it('says so when it fails', async () => {
      await open();
      await pick(SEDAN);
      await click('Delete');
      await fail(backend.expectOne(`${URL}/1`));
      expect(failure()).toContain('Could not delete “Sample sedan”.');
      expect(pickedName()).toBe('Sample sedan');
      expect(options()).toHaveLength(3);
    });

    it('is done when the profile was already deleted in another tab', async () => {
      await open();
      await pick(SEDAN);
      await click('Delete');
      await fail(backend.expectOne(`${URL}/1`), 404);
      expect(failure()).toBeUndefined();
      expect(options()).toEqual(['None', 'Sample truck']);
    });
  });

  it('is unpicked by Clear form, but not deleted', async () => {
    await open();
    await pick(SEDAN);
    await click('Clear form');
    expect(entered()).toEqual(BLANK);
    expect(pickedName()).toBe('None');
    expect(options()).toHaveLength(3);
    expect(button('Update').disabled).toBe(true);
    expect(warnsOnClose()).toBe(false);
    backend.expectNone(() => true);
  });

  it('warns before leaving only while there are entries saved nowhere', async () => {
    await open();
    await pick(SEDAN);
    expect(warnsOnClose()).toBe(false);
    await type('VIN', 'CHANGED');
    expect(warnsOnClose()).toBe(true);
    await click('Update');
    await reply(backend.expectOne(`${URL}/1`));
    expect(warnsOnClose()).toBe(false);
    await type('Odometer', '1');
    expect(warnsOnClose()).toBe(true);
    await type('Odometer', '');
    expect(warnsOnClose()).toBe(false);
  });
});
