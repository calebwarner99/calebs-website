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

const WORKOUTS = `${environment.apiBaseUrl}/workout/workouts`;
const MY_WORKOUTS = `${environment.apiBaseUrl}/workout/my-workouts`;

const ABS = { id: 1, name: 'Abs', totalSeconds: 600, builtIn: true };
const LEGS = { id: 2, name: 'Legs', totalSeconds: 40, builtIn: false };
const ARMS = { id: 3, name: 'Arms', totalSeconds: 3600, builtIn: false };

const SQUAT = { name: 'Squat', durationSeconds: 30 };
const REST = { name: 'Rest', durationSeconds: 10 };
const LUNGE = { name: 'Lunge', durationSeconds: 45 };

describe('My Workouts', () => {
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
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter(routes)],
    });
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    environment.savingAvailable = true;
    page.remove();
    vi.restoreAllMocks();
    backend.verify();
  });

  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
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

  async function open(list: object[] = [ABS, LEGS, ARMS]) {
    const harness = await RouterTestingHarness.create('/workout');
    page = harness.fixture.nativeElement as HTMLElement;
    // Focusing needs the page to be in the document.
    document.body.append(page);
    await settle();
    await reply(backend.expectOne(WORKOUTS), list);
  }

  const labelOf = (button: HTMLButtonElement) => button.ariaLabel ?? button.textContent!.trim();
  const buttons = (within: HTMLElement = page) => [...within.querySelectorAll('button')];
  const button = (label: string, within: HTMLElement = page) =>
    buttons(within).find((b) => labelOf(b) === label)!;

  async function click(label: string, within?: HTMLElement) {
    button(label, within).click();
    await settle();
  }

  /** Presses it from the keyboard, so to say: with the focus on it. */
  async function press(label: string, within?: HTMLElement) {
    button(label, within).focus();
    await click(label, within);
  }

  const heading = () => page.querySelector('h1')!.textContent;
  const alert = () => page.querySelector('[role=alert]')?.textContent?.trim();
  const status = () => page.querySelector('[role=status]')!.textContent;
  const group = (title: string) =>
    [...page.querySelectorAll('section')].find((s) => s.querySelector('h2')!.textContent === title);

  /** Each Workout in a group as its text and its buttons. */
  const listed = (title: string) =>
    [...group(title)!.querySelectorAll<HTMLElement>('.workout')].map((row) => [
      ...[...row.querySelectorAll('p')].map((p) => p.textContent!.trim()),
      buttons(row).map((b) => b.textContent!.trim()),
    ]);
  const names = (title: string) => listed(title).map(([name]) => name);

  const rows = () => [...page.querySelectorAll<HTMLElement>('app-workout-editor [role=group]')];
  const input = (id: string) => page.querySelector<HTMLInputElement>(`#${id}`)!;
  const entered = () => [
    input('workout-name').value,
    ...rows().map((_, i) => [
      input(`exercise-name-${i}`).value,
      input(`exercise-seconds-${i}`).value,
    ]),
  ];
  const errorOf = (id: string) => page.querySelector(`#${id}-error`)?.textContent;
  const totalTime = () => page.querySelector('app-workout-editor strong')!.textContent;

  async function type(id: string, text: string) {
    input(id).value = text;
    input(id).dispatchEvent(new Event('input'));
    await settle();
  }

  async function openEditor(exercises = [SQUAT, REST]) {
    await open();
    await click('Edit Legs');
    await reply(backend.expectOne(`${WORKOUTS}/2`), { id: 2, name: 'Legs', exercises });
  }

  async function fillInNew() {
    await click('New Workout');
    await type('workout-name', ' Core ');
    await type('exercise-name-0', ' Plank ');
    await type('exercise-seconds-0', ' 90 ');
  }

  function warnsOnClose() {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  describe('the list', () => {
    it('shows two groups, by name, with total times and what can be done', async () => {
      await open();
      expect(buttons()[0].textContent).toContain('New Workout');
      const own = ['Start', 'Edit', 'Copy', 'Delete'];
      expect(listed('My Workouts')).toEqual([
        ['Arms', '1 h', own],
        ['Legs', '40 s', own],
      ]);
      expect(listed('Built-in')).toEqual([['Abs', '10 min', ['Start', 'Copy']]]);
    });

    it('says so when the user has none', async () => {
      await open([ABS, { ...ABS, id: 4, name: 'Back' }]);
      expect(group('My Workouts')!.textContent).toContain('You have no Workouts of your own yet.');
      expect(names('Built-in')).toEqual(['Abs', 'Back']);
    });

    it('goes straight to the only Workout, also when it is one of the user', async () => {
      await open([LEGS]);
      await reply(backend.expectOne(`${WORKOUTS}/2`), { ...LEGS, exercises: [SQUAT] });
      expect(button('Start Workout')).toBeDefined();
      await click('All Workouts');
      expect(names('My Workouts')).toEqual(['Legs']);
      expect(group('Built-in')).toBeUndefined();
      expect(document.activeElement).toBe(button('Start Legs'));
    });

    it('can create the first Workout when there is none at all', async () => {
      await open([]);
      expect(page.textContent).toContain('There are no Workouts yet.');
      await fillInNew();
      await click('Save');
      await reply(backend.expectOne(MY_WORKOUTS), { id: 9 });
      expect(names('My Workouts')).toEqual(['Core']);
    });

    it('shows only built-in Workouts and Start with saving off', async () => {
      environment.savingAvailable = false;
      await open([ABS, { ...ABS, id: 4, name: 'Back' }, LEGS]);
      expect(group('My Workouts')).toBeUndefined();
      expect(buttons().map(labelOf)).toEqual(['Start Abs', 'Start Back']);
    });

    it('works with a backend that is older than the UI', async () => {
      environment.savingAvailable = false;
      await open([
        { id: 1, name: 'Abs' },
        { id: 4, name: 'Back' },
      ]);
      expect(listed('Built-in')).toEqual([
        ['Abs', ['Start']],
        ['Back', ['Start']],
      ]);
    });

    it('goes straight to the only built-in Workout with saving off', async () => {
      environment.savingAvailable = false;
      await open([ABS, LEGS]);
      await reply(backend.expectOne(`${WORKOUTS}/1`), { ...ABS, exercises: [SQUAT] });
      expect(heading()).toBe('Abs');
    });

    it.each(['Start Legs', 'Edit Legs', 'Copy Legs'])(
      'leads back, without the Workout, when %s finds it deleted',
      async (label) => {
        await open();
        await click(label);
        await fail(backend.expectOne(`${WORKOUTS}/2`), 404);
        expect(alert()).toContain('no longer exists');
        await click('All Workouts');
        expect(names('My Workouts')).toEqual(['Arms']);
        expect(document.activeElement).toBe(button('New Workout'));
      },
    );

    it('offers Retry when a Workout to edit cannot be fetched', async () => {
      await open();
      await click('Edit Legs');
      await fail(backend.expectOne(`${WORKOUTS}/2`));
      expect(button('All Workouts')).toBeDefined();
      await click('Retry');
      await reply(backend.expectOne(`${WORKOUTS}/2`), { ...LEGS, exercises: [SQUAT] });
      expect(entered()).toEqual(['Legs', ['Squat', '30']]);
    });
  });

  describe('Delete', () => {
    it('asks first, then moves the focus to the next Workout', async () => {
      await open();
      confirm.mockReturnValue(false);
      await press('Delete Arms');
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining('“Arms”'));
      expect(backend.match(() => true)).toEqual([]);

      confirm.mockReturnValue(true);
      await press('Delete Arms');
      await reply(backend.expectOne({ method: 'DELETE', url: `${MY_WORKOUTS}/3` }));
      expect(names('My Workouts')).toEqual(['Legs']);
      expect(status()).toBe('Deleted “Arms”.');
      expect(document.activeElement).toBe(button('Delete Legs'));

      // Leaves one Workout, which must not open by itself.
      await press('Delete Legs');
      await reply(backend.expectOne(`${MY_WORKOUTS}/2`));
      expect(heading()).toBe('Workouts');
      expect(document.activeElement).toBe(button('New Workout'));
    });

    it('leaves the focus where the user moved it meanwhile', async () => {
      await open();
      await press('Delete Arms');
      button('Start Abs').focus();
      await reply(backend.expectOne(`${MY_WORKOUTS}/3`));
      expect(document.activeElement).toBe(button('Start Abs'));
    });

    it('changes nothing else meanwhile, keeping the focus', async () => {
      await open();
      await press('Delete Arms');
      for (const label of ['Delete Arms', 'Delete Legs', 'Edit Legs', 'Copy Abs', 'New Workout']) {
        expect(button(label).getAttribute('aria-disabled')).toBe('true');
        await click(label);
      }
      expect(heading()).toBe('Workouts');
      expect(document.activeElement).toBe(button('Delete Arms'));
      // Fails if there was more than one.
      await reply(backend.expectOne(() => true));
      expect(button('Delete Legs').getAttribute('aria-disabled')).toBe('false');
    });

    it('says so when it fails, and can be tried again', async () => {
      await open();
      await press('Delete Legs');
      await fail(backend.expectOne(`${MY_WORKOUTS}/2`));
      expect(alert()).toContain('Could not delete “Legs”.');
      const shown = page.querySelector('[role=alert]')!;
      expect(shown.closest('.workout')!.textContent).toContain('Legs');
      expect(scrolledTo).toEqual([shown]);
      expect(names('My Workouts')).toEqual(['Arms', 'Legs']);

      await press('Delete Legs');
      expect(alert()).toBeUndefined();
      // Deleted in another tab by now, which is as good.
      await fail(backend.expectOne(`${MY_WORKOUTS}/2`), 404);
      expect(alert()).toBeUndefined();
      expect(names('My Workouts')).toEqual(['Arms']);
    });

    it('does not disturb a Workout that was started meanwhile', async () => {
      await open();
      await press('Delete Arms');
      const deletion = backend.expectOne(`${MY_WORKOUTS}/3`);
      await click('Start Legs');
      await reply(backend.expectOne(`${WORKOUTS}/2`), { ...LEGS, exercises: [SQUAT] });
      await reply(deletion);
      expect(heading()).toBe('Legs');
      await click('All Workouts');
      expect(names('My Workouts')).toEqual(['Legs']);
    });
  });

  describe('the editor', () => {
    it('creates a Workout, and returns to it in the list', async () => {
      await open();
      await click('New Workout');
      expect(heading()).toBe('New Workout');
      expect(entered()).toEqual(['', ['', '']]);
      expect(document.activeElement).toBe(input('workout-name'));

      await type('workout-name', ' Core ');
      await type('exercise-name-0', ' Plank ');
      await type('exercise-seconds-0', ' 90 ');
      await click('Add Exercise');
      expect(document.activeElement).toBe(input('exercise-name-1'));
      await type('exercise-name-1', 'Rest');
      await type('exercise-seconds-1', '10');
      expect(totalTime()).toBe('Total time: 1 min 40 s');
      expect(backend.match(() => true)).toEqual([]);

      await click('Save');
      const request = backend.expectOne({ method: 'POST', url: MY_WORKOUTS });
      expect(request.request.body).toEqual({
        name: 'Core',
        exercises: [{ name: 'Plank', durationSeconds: 90 }, REST],
      });
      await reply(request, { id: 9 });

      expect(listed('My Workouts')[1].slice(0, 2)).toEqual(['Core', '1 min 40 s']);
      expect(status()).toBe('Saved “Core”.');
      expect(document.activeElement).toBe(button('Edit Core'));
      expect(warnsOnClose()).toBe(false);
      expect(confirm).not.toHaveBeenCalled();
    });

    it('changes a Workout, and runs it as it is now', async () => {
      await openEditor();
      expect(heading()).toBe('Edit Workout');
      expect(entered()).toEqual(['Legs', ['Squat', '30'], ['Rest', '10']]);

      await type('workout-name', 'Zebra legs');
      await type('exercise-seconds-0', '60');
      await click('Save');
      const request = backend.expectOne({ method: 'PUT', url: `${MY_WORKOUTS}/2` });
      const changed = { name: 'Zebra legs', exercises: [{ ...SQUAT, durationSeconds: 60 }, REST] };
      expect(request.request.body).toEqual(changed);
      await reply(request);
      expect(listed('My Workouts').map((row) => row.slice(0, 2))).toEqual([
        ['Arms', '1 h'],
        ['Zebra legs', '1 min 10 s'],
      ]);

      await click('Start Zebra legs');
      await reply(backend.expectOne(`${WORKOUTS}/2`), { id: 2, ...changed });
      expect(heading()).toBe('Zebra legs');
    });

    it('copies a Workout, creating nothing before Save', async () => {
      await open();
      await click('Copy Abs');
      await reply(backend.expectOne(`${WORKOUTS}/1`), { ...ABS, exercises: [SQUAT, REST] });
      expect(heading()).toBe('New Workout');
      expect(entered()).toEqual(['Abs (copy)', ['Squat', '30'], ['Rest', '10']]);
      expect(backend.match(() => true)).toEqual([]);

      await click('Cancel');
      expect(confirm).not.toHaveBeenCalled();
      expect(names('My Workouts')).toEqual(['Arms', 'Legs']);
      expect(document.activeElement).toBe(button('Copy Abs'));

      await click('Copy Abs');
      await reply(backend.expectOne(`${WORKOUTS}/1`), { ...ABS, exercises: [SQUAT, REST] });
      await click('Save');
      const request = backend.expectOne({ method: 'POST', url: MY_WORKOUTS });
      expect(request.request.body).toEqual({ name: 'Abs (copy)', exercises: [SQUAT, REST] });
      await reply(request, { id: 9 });
      expect(names('My Workouts')).toEqual(['Abs (copy)', 'Arms', 'Legs']);
      expect(names('Built-in')).toEqual(['Abs']);
    });

    it('takes what is typed right after Add Exercise', async () => {
      await openEditor();
      button('Add Exercise').click();
      // No waiting for a render: keys pressed by then would go to the button.
      expect(document.activeElement).toBe(input('exercise-name-2'));
    });

    it('moves Exercises, with the focus staying on the button', async () => {
      await openEditor([SQUAT, REST, LUNGE]);
      const order = () =>
        entered()
          .slice(1)
          .map(([name]) => name);

      await press('Move down', rows()[0]);
      expect(order()).toEqual(['Rest', 'Squat', 'Lunge']);
      expect(document.activeElement).toBe(button('Move down', rows()[1]));
      await press('Move down', rows()[1]);
      expect(order()).toEqual(['Rest', 'Lunge', 'Squat']);

      const last = button('Move down', rows()[2]);
      expect(document.activeElement).toBe(last);
      expect(last.getAttribute('aria-disabled')).toBe('true');
      await click('Move down', rows()[2]);
      expect(order()).toEqual(['Rest', 'Lunge', 'Squat']);

      await press('Move up', rows()[1]);
      expect(entered().slice(1)).toEqual([
        ['Lunge', '45'],
        ['Rest', '10'],
        ['Squat', '30'],
      ]);
      const first = button('Move up', rows()[0]);
      expect(document.activeElement).toBe(first);
      expect(first.getAttribute('aria-disabled')).toBe('true');
      await click('Move up', rows()[0]);
      expect(order()).toEqual(['Lunge', 'Rest', 'Squat']);
    });

    it('duplicates an Exercise below itself, apart from the original', async () => {
      await openEditor();
      await press('Duplicate', rows()[0]);
      expect(entered().slice(1)).toEqual([
        ['Squat', '30'],
        ['Squat', '30'],
        ['Rest', '10'],
      ]);
      expect(document.activeElement).toBe(button('Duplicate', rows()[1]));

      await type('exercise-seconds-1', '5');
      await press('Move down', rows()[1]);
      expect(entered().slice(1)).toEqual([
        ['Squat', '30'],
        ['Rest', '10'],
        ['Squat', '5'],
      ]);
    });

    it('removes Exercises, moving the focus on', async () => {
      await openEditor();
      await press('Remove', rows()[0]);
      expect(entered().slice(1)).toEqual([['Rest', '10']]);
      expect(document.activeElement).toBe(button('Remove', rows()[0]));
      await press('Remove', rows()[0]);
      expect(rows()).toEqual([]);
      expect(document.activeElement).toBe(button('Add Exercise'));
    });

    it('shows what is wrong beside each field, and saves nothing', async () => {
      await open();
      await click('New Workout');
      expect(alert()).toBeUndefined();
      expect(errorOf('workout-name')).toBeUndefined();

      await click('Save');
      expect(errorOf('workout-name')).toBe('Enter a name.');
      expect(errorOf('exercise-name-0')).toBe('Enter a name.');
      expect(errorOf('exercise-seconds-0')).toContain('whole number of seconds above zero');
      expect(input('workout-name').getAttribute('aria-describedby')).toBe('workout-name-error');
      expect(document.activeElement).toBe(input('workout-name'));
      expect(alert()).toContain('Correct what is marked');

      await type('workout-name', 'Core');
      expect(errorOf('workout-name')).toBeUndefined();
      await type('exercise-name-0', 'Plank');
      await click('Save');
      expect(document.activeElement).toBe(input('exercise-seconds-0'));
      expect(backend.match(() => true)).toEqual([]);

      await type('exercise-seconds-0', '30');
      expect(alert()).toBeUndefined();
      await click('Save');
      await reply(backend.expectOne(MY_WORKOUTS), { id: 9 });
      expect(names('My Workouts')).toContain('Core');
    });

    it.each(['0', '-5', '1.5', '1e3', '1:30', 'ten', '2147483648', '9'.repeat(400)])(
      'refuses a duration of %s',
      async (text) => {
        await openEditor([SQUAT]);
        await type('exercise-seconds-0', text);
        await click('Save');
        expect(errorOf('exercise-seconds-0')).toContain('seconds');
        expect(backend.match(() => true)).toEqual([]);
      },
    );

    it.each(['  ', '\u00a0', '\u200b'])('refuses a name that cannot be seen', async (name) => {
      await openEditor([SQUAT]);
      await type('exercise-name-0', name);
      await click('Save');
      expect(errorOf('exercise-name-0')).toBe('Enter a name.');
    });

    it('needs at least one Exercise', async () => {
      await openEditor([SQUAT]);
      await click('Remove');
      await click('Save');
      expect(errorOf('exercises')).toBe('Add at least one Exercise.');
      expect(document.activeElement).toBe(button('Add Exercise'));
      expect(backend.match(() => true)).toEqual([]);
      await click('Add Exercise');
      expect(errorOf('exercises')).toBeUndefined();
    });

    it.each([0, 400, 404, 500])('keeps the entries and offers Retry on %i', async (code) => {
      await open();
      await fillInNew();
      await click('Save');
      const request = backend.expectOne(MY_WORKOUTS);
      if (code) await fail(request, code);
      else {
        request.error(new ProgressEvent('error'));
        await settle();
      }
      expect(alert()).toContain('Could not save “Core”. Your entries are still here.');
      expect(scrolledTo).toEqual([page.querySelector('[role=alert]')]);
      expect(entered()).toEqual([' Core ', [' Plank ', ' 90 ']]);
      expect(warnsOnClose()).toBe(true);

      await press('Retry');
      expect(alert()).toBeUndefined();
      expect(document.activeElement).toBe(button('Save'));
      await reply(backend.expectOne({ method: 'POST', url: MY_WORKOUTS }), { id: 9 });
      expect(names('My Workouts')).toContain('Core');
    });

    it('saves once however often it is pressed, and changes nothing meanwhile', async () => {
      await openEditor();
      await press('Save');
      expect(button('Save').getAttribute('aria-disabled')).toBe('true');
      expect(input('workout-name').readOnly).toBe(true);
      await click('Save');
      await click('Cancel');
      for (const label of ['Move down', 'Duplicate', 'Remove']) await click(label, rows()[0]);
      await click('Add Exercise');
      expect(entered()).toEqual(['Legs', ['Squat', '30'], ['Rest', '10']]);
      expect(document.activeElement).toBe(button('Save'));

      await fail(backend.expectOne(`${MY_WORKOUTS}/2`));
      expect(input('workout-name').readOnly).toBe(false);
      expect(button('Save').getAttribute('aria-disabled')).toBe('false');
    });

    it('saves as new a Workout that was deleted in another tab', async () => {
      await openEditor();
      await click('Save');
      await fail(backend.expectOne(`${MY_WORKOUTS}/2`), 404);
      expect(alert()).toContain('no longer exists');
      expect(heading()).toBe('New Workout');
      expect(entered()).toEqual(['Legs', ['Squat', '30'], ['Rest', '10']]);
      // Though nothing was changed, it is saved nowhere now.
      expect(warnsOnClose()).toBe(true);

      await press('Save as new');
      await reply(backend.expectOne({ method: 'POST', url: MY_WORKOUTS }), { id: 9 });
      expect(names('My Workouts')).toEqual(['Arms', 'Legs']);
      await click('Edit Legs');
      await reply(backend.expectOne(`${WORKOUTS}/9`), { ...LEGS, exercises: [SQUAT] });
    });

    it('drops the deleted Workout from the list when that is cancelled', async () => {
      await openEditor();
      await click('Save');
      await fail(backend.expectOne(`${MY_WORKOUTS}/2`), 404);
      await click('Cancel');
      expect(confirm).toHaveBeenCalledOnce();
      expect(names('My Workouts')).toEqual(['Arms']);
    });
  });

  describe('leaving the editor', () => {
    const goHome = () => TestBed.inject(Router).navigateByUrl('/punsite');

    it('asks nothing without changes', async () => {
      await openEditor();
      await click('Add Exercise');
      expect(warnsOnClose()).toBe(false);
      await click('Cancel');
      expect(confirm).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(button('Edit Legs'));
    });

    it('warns about changes on Cancel, on close and when going elsewhere', async () => {
      await openEditor();
      await type('exercise-seconds-0', '31');
      expect(warnsOnClose()).toBe(true);

      confirm.mockReturnValue(false);
      await click('Cancel');
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(await goHome()).toBe(false);
      expect(confirm).toHaveBeenCalledTimes(2);
      expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('will be lost'));
      expect(entered()[1]).toEqual(['Squat', '31']);

      confirm.mockReturnValue(true);
      await click('Cancel');
      expect(names('My Workouts')).toEqual(['Arms', 'Legs']);
      expect(warnsOnClose()).toBe(false);
      expect(await goHome()).toBe(true);
      expect(confirm).toHaveBeenCalledTimes(3);
    });

    it.each(['Remove', 'Move down', 'Duplicate'])('counts %s as a change', async (label) => {
      await openEditor();
      await click(label);
      expect(warnsOnClose()).toBe(true);
    });

    it.each([200, 404, 500])('ignores a save that ends with %i after leaving', async (code) => {
      await openEditor();
      await click('Save');
      const request = backend.expectOne(`${MY_WORKOUTS}/2`);
      expect(warnsOnClose()).toBe(true);
      expect(await goHome()).toBe(true);
      expect(confirm).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('still being saved, and you will not see whether that worked'),
      );
      if (code === 200) await reply(request);
      else await fail(request, code);
      expect(page.querySelector('app-punsite')).not.toBeNull();
      expect(page.querySelector('[role=alert]')).toBeNull();
    });

    it('ignores a deletion that ends after leaving', async () => {
      await open();
      await press('Delete Legs');
      const request = backend.expectOne(`${MY_WORKOUTS}/2`);
      expect(await goHome()).toBe(true);
      await reply(request);
      expect(page.querySelector('app-punsite')).not.toBeNull();
    });
  });
});
