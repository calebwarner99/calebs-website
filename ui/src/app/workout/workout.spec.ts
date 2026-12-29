import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { environment } from '../../environments/environment';
import { Cue, Tone, Tones } from './tones';
import { Workout } from './workout';

const LIST_URL = `${environment.apiBaseUrl}/workout/workouts`;
const ABS = { id: 1, name: 'Abs' };
const LEGS = { id: 2, name: 'Legs' };

/** Stands in for the sound output, noting what would be heard as the fake clock reaches it. */
class FakeTones {
  heard: Tone[] = [];
  private waiting: ReturnType<typeof setTimeout>[] = [];
  private scheduledAt = 0;

  private cues: Cue[] = [];
  private suspendedAt?: number;
  private resumed = () => {};

  schedule(cues: Cue[]) {
    this.waiting.forEach(clearTimeout);
    this.cues = cues;
    this.waiting = cues.map(({ tone, inMs }) => setTimeout(() => this.heard.push(tone), inMs));
    this.scheduledAt = Date.now();
  }

  onResume(listener: () => void) {
    this.resumed = listener;
    return () => (this.resumed = () => {});
  }

  /** The audio clock stops, as for a phone call, and the cues wait with it. */
  suspend() {
    this.waiting.forEach(clearTimeout);
    this.suspendedAt = Date.now();
  }

  /** The audio clock carries on from where it stopped, so that waiting cues are late. */
  resume() {
    const ranMs = this.suspendedAt! - this.scheduledAt;
    const late = this.cues
      .filter(({ inMs }) => inMs > ranMs)
      .map(({ tone, inMs }) => ({ tone, inMs: inMs - ranMs }));
    this.schedule(late);
    this.resumed();
  }
}

describe('Workout Timer', () => {
  let fixture: ComponentFixture<Workout>;
  let page: HTMLElement;
  let backend: HttpTestingController;
  let tones: FakeTones;

  beforeEach(() => {
    tones = new FakeTones();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Tones, useValue: tones },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Workout);
    page = fixture.nativeElement as HTMLElement;
    TestBed.tick();
  });

  afterEach(() => backend.verify());

  async function respond(url: string, body: object) {
    backend.expectOne(url).flush(body);
    // Lets the response reach the page, and any request that follows from it go out.
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  }

  const respondWithList = (...workouts: object[]) => respond(LIST_URL, workouts);

  const respondWithWorkout = (
    workout: { id: number; name: string },
    exercises = [{ name: 'Plank', durationSeconds: 30 }],
  ) => respond(`${LIST_URL}/${workout.id}`, { ...workout, exercises });

  const button = (label: string) =>
    [...page.querySelectorAll('button')].find(
      (b) => (b.ariaLabel ?? b.textContent!.trim()) === label,
    );

  async function click(label: string) {
    button(label)!.click();
    TestBed.tick();
  }

  it('goes straight to the Start screen of the only Workout', async () => {
    await respondWithList(ABS);
    await respondWithWorkout(ABS);

    expect(page.querySelector('h1')!.textContent).toContain('Abs');
    expect(button('Start Workout')).toBeDefined();
    expect(page.textContent).toContain('Space or Enter to pause and resume');
  });

  it('leads from the only Workout back to the list, and stays there', async () => {
    await respondWithList(ABS);
    await respondWithWorkout(ABS);

    await click('All Workouts');
    expect(page.querySelector('h1')!.textContent).toBe('Workouts');
    expect(button('Start Workout')).toBeUndefined();

    await click('Start Abs');
    await respondWithWorkout(ABS);
    expect(button('Start Workout')).toBeDefined();
  });

  it('lets the visitor pick from several Workouts and get back to the list', async () => {
    await respondWithList(ABS, LEGS);
    expect(button('Start Abs')).toBeDefined();
    expect(button('Start Workout')).toBeUndefined();

    await click('Start Legs');
    await respondWithWorkout(LEGS);
    expect(page.querySelector('h1')!.textContent).toContain('Legs');
    expect(button('Start Workout')).toBeDefined();

    await click('All Workouts');
    expect(button('Start Abs')).toBeDefined();
    expect(button('Start Legs')).toBeDefined();
    expect(button('Start Workout')).toBeUndefined();
  });

  it('offers the way back to the list only from the Start screen', async () => {
    await respondWithList(ABS, LEGS);
    await click('Start Legs');
    await respondWithWorkout(LEGS);
    vi.useFakeTimers();
    const clickTimer = () => {
      page.querySelector<HTMLElement>('.current')!.click();
      TestBed.tick();
    };

    await click('Start Workout');
    expect(button('All Workouts')).toBeUndefined();
    clickTimer();
    expect(button('All Workouts')).toBeUndefined();
    clickTimer();
    vi.advanceTimersByTime(30_000);
    TestBed.tick();
    expect(button('All Workouts')).toBeUndefined();

    await click('Reset');
    expect(button('All Workouts')).toBeDefined();
    vi.useRealTimers();
  });

  const loading = () => page.querySelector('app-load-status [role="status"]')?.textContent;

  const fail = async (url: string) => {
    backend.expectOne(url).flush(null, { status: 500, statusText: 'Server Error' });
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  };

  it('shows a loading indicator until the Start screen is ready', async () => {
    expect(loading()).toContain('Loading');
    await respondWithList(ABS);
    expect(loading()).toContain('Loading');
    await respondWithWorkout(ABS);
    expect(loading()).toBeUndefined();
  });

  it('says so when there are no Workouts', async () => {
    await respondWithList();

    expect(page.textContent).toContain('There are no Workouts yet.');
    expect(loading()).toBeUndefined();
  });

  it('offers Retry when the list cannot be fetched', async () => {
    await fail(LIST_URL);
    expect(page.querySelector('[role="alert"]')!.textContent).toContain('Could not load');
    expect(loading()).toBeUndefined();

    await click('Retry');
    expect(loading()).toContain('Loading');
    await respondWithList(ABS);
    await respondWithWorkout(ABS);

    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(button('Start Workout')).toBeDefined();
  });

  it('offers Retry when a Workout cannot be fetched', async () => {
    await respondWithList(ABS);
    await fail(`${LIST_URL}/1`);

    await click('Retry');
    await respondWithWorkout(ABS);

    expect(button('Start Workout')).toBeDefined();
  });

  it('keeps the way back to the list when the chosen Workout cannot be fetched', async () => {
    await respondWithList(ABS, LEGS);
    await click('Start Legs');
    await fail(`${LIST_URL}/2`);

    await click('All Workouts');

    expect(button('Start Abs')).toBeDefined();
    expect(page.querySelector('[role="alert"]')).toBeNull();
  });

  describe('running a Workout', () => {
    afterEach(() => vi.useRealTimers());

    async function openStartScreen(
      exercises = [
        { name: 'Crunch', durationSeconds: 65 },
        { name: 'Plank', durationSeconds: 30 },
      ],
    ) {
      await respondWithList(ABS);
      await respondWithWorkout(ABS, exercises);
      // Only now: fetching the Workout needs the real clock.
      vi.useFakeTimers();
    }

    function wait(seconds: number) {
      vi.advanceTimersByTime(seconds * 1000);
      TestBed.tick();
    }

    const text = (selector: string) => page.querySelector(selector)?.textContent!.trim();
    const shown = () => [text('.time-left'), text('.current'), text('.next')];

    it('shows the first Exercise on the Start screen and waits for Start', async () => {
      await openStartScreen();
      wait(10);

      expect(shown()).toEqual(['1:05', 'Crunch', 'Next: Plank']);
    });

    it('advances from one Exercise to the next by itself', async () => {
      await openStartScreen();
      await click('Start Workout');
      expect(button('Start Workout')).toBeUndefined();

      wait(5);
      expect(shown()).toEqual(['1:00', 'Crunch', 'Next: Plank']);
      wait(1);
      expect(shown()).toEqual(['59s', 'Crunch', 'Next: Plank']);
      wait(59);
      expect(shown()).toEqual(['30s', 'Plank', 'Next: —']);
    });

    it('stays correct when the tab was held back and ticks were missed', async () => {
      await openStartScreen();
      await click('Start Workout');

      vi.setSystemTime(Date.now() + 70_000);
      wait(1);

      expect(shown()).toEqual(['24s', 'Plank', 'Next: —']);
    });

    async function clickTimer() {
      page.querySelector<HTMLElement>('.current')!.click();
      TestBed.tick();
    }

    function press(key: string, target: Element = document.body) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      TestBed.tick();
      return event;
    }

    const paused = () => page.querySelector('.overlay')?.textContent!.includes('Paused') ?? false;

    for (const [how, act] of [
      ['clicking the timer', clickTimer],
      ['pressing Space', async () => void press(' ')],
      ['pressing Enter', async () => void press('Enter')],
    ] as const) {
      it(`starts, pauses and resumes by ${how}`, async () => {
        await openStartScreen();

        await act();
        expect(button('Start Workout')).toBeUndefined();
        wait(10);

        await act();
        expect(paused()).toBe(true);
        wait(20);
        expect(text('.time-left')).toBe('55s');

        await act();
        expect(paused()).toBe(false);
        wait(5);
        expect(text('.time-left')).toBe('50s');
      });
    }

    it('keeps the page from scrolling when Space is used', async () => {
      await openStartScreen();

      expect(press(' ').defaultPrevented).toBe(true);
    });

    it('leaves Space and Enter on a focused button to that button', async () => {
      await openStartScreen();

      for (const key of [' ', 'Enter']) {
        const event = press(key, button('Start Workout')!);
        expect(event.defaultPrevented).toBe(false);
      }

      expect(button('Start Workout')).toBeDefined();
    });

    it('takes Space with a link focused, and leaves Enter to the link', async () => {
      await openStartScreen();
      const link = document.body.appendChild(document.createElement('a'));
      link.href = '/workout';

      expect(press('Enter', link).defaultPrevented).toBe(false);
      expect(button('Start Workout')).toBeDefined();

      expect(press(' ', link).defaultPrevented).toBe(true);
      expect(button('Start Workout')).toBeUndefined();
      link.remove();
    });

    it('says the Workout is complete at the end, and stays there', async () => {
      await openStartScreen();
      await click('Start Workout');

      wait(94);
      expect(page.textContent).not.toContain('Workout Complete');
      wait(1);
      expect(page.textContent).toContain('Workout Complete');

      await clickTimer();
      press(' ');
      wait(5);
      expect(page.textContent).toContain('Workout Complete');
      expect(shown()).toEqual(['0s', 'Plank', 'Next: —']);
    });

    for (const [how, reset] of [
      ['the Reset button', () => click('Reset')],
      ['Escape', async () => void press('Escape')],
    ] as const) {
      for (const [when, seconds] of [
        ['running', 70],
        ['paused', 70],
        ['complete', 95],
      ] as const) {
        it(`returns to the Start screen by ${how} when ${when}`, async () => {
          await openStartScreen();
          await click('Start Workout');
          wait(seconds);
          if (when === 'paused') await clickTimer();

          await reset();
          wait(10);
          expect(button('Start Workout')).toBeDefined();
          expect(shown()).toEqual(['1:05', 'Crunch', 'Next: Plank']);

          await click('Start Workout');
          wait(6);
          expect(text('.time-left')).toBe('59s');
        });
      }
    }

    it('skips five seconds forward with +5s, on into the next Exercise', async () => {
      await openStartScreen();
      await click('Start Workout');
      wait(3);

      await click('+5s');
      expect(shown()).toEqual(['57s', 'Crunch', 'Next: Plank']);

      wait(54);
      await click('+5s');
      expect(shown()).toEqual(['28s', 'Plank', 'Next: —']);
      wait(1);
      expect(text('.time-left')).toBe('27s');
    });

    it('rewinds five seconds with −5s, back into the previous Exercise', async () => {
      await openStartScreen();
      await click('Start Workout');
      wait(67);

      await click('−5s');
      expect(shown()).toEqual(['3s', 'Crunch', 'Next: Plank']);
      wait(1);
      expect(text('.time-left')).toBe('2s');
    });

    it('stops rewinding at the start of the Workout', async () => {
      await openStartScreen();
      await click('Start Workout');
      wait(2);

      await click('−5s');
      await click('−5s');
      expect(shown()).toEqual(['1:05', 'Crunch', 'Next: Plank']);
      wait(1);
      expect(text('.time-left')).toBe('1:04');
    });

    it('seeks with the Left and Right arrows, without scrolling the page', async () => {
      await openStartScreen();
      await click('Start Workout');
      wait(10);

      expect(press('ArrowRight').defaultPrevented).toBe(true);
      expect(text('.time-left')).toBe('50s');
      expect(press('ArrowLeft').defaultPrevented).toBe(true);
      expect(text('.time-left')).toBe('55s');
      // Focus stays on a clicked button, and arrows do nothing to a button.
      press('ArrowRight', button('Reset')!);
      expect(text('.time-left')).toBe('50s');
    });

    it('leaves arrows held with a modifier key to the browser', async () => {
      await openStartScreen();
      await click('Start Workout');
      wait(10);

      for (const modifier of ['altKey', 'ctrlKey', 'metaKey']) {
        const event = new KeyboardEvent('keydown', {
          key: 'ArrowLeft',
          [modifier]: true,
          cancelable: true,
        });
        document.dispatchEvent(event);
        TestBed.tick();
        expect(event.defaultPrevented).toBe(false);
      }

      expect(text('.time-left')).toBe('55s');
    });

    it('seeks while paused and stays paused', async () => {
      await openStartScreen();
      await click('Start Workout');
      wait(10);
      await clickTimer();

      await click('+5s');
      press('ArrowRight');
      await click('−5s');
      wait(20);
      expect(paused()).toBe(true);
      expect(text('.time-left')).toBe('50s');

      await clickTimer();
      wait(1);
      expect(text('.time-left')).toBe('49s');
    });

    for (const state of ['running', 'paused']) {
      it(`shows the Workout is complete when skipping past the end while ${state}`, async () => {
        await openStartScreen();
        await click('Start Workout');
        wait(92);
        if (state === 'paused') await clickTimer();

        await click('+5s');
        await click('+5s');
        wait(10);

        expect(page.textContent).toContain('Workout Complete');
        expect(page.textContent).toContain('−5s re-enters the last Exercise');
        expect(shown()).toEqual(['0s', 'Plank', 'Next: —']);
      });
    }

    for (const [how, finish] of [
      ['running out of time', async () => wait(95)],
      [
        'a skip while paused',
        async () => {
          wait(92);
          await clickTimer();
          await click('+5s');
        },
      ],
    ] as const) {
      it(`resumes five seconds before the end on a rewind, after ${how}`, async () => {
        await openStartScreen();
        await click('Start Workout');
        await finish();
        wait(10);

        await click('−5s');
        expect(page.querySelector('.overlay')).toBeNull();
        expect(shown()).toEqual(['5s', 'Plank', 'Next: —']);
        wait(1);
        expect(text('.time-left')).toBe('4s');
      });
    }

    it('ignores rewind and skip before Start', async () => {
      await openStartScreen();

      await click('+5s');
      press('ArrowRight');
      await click('−5s');
      press('ArrowLeft');
      wait(10);

      expect(button('Start Workout')).toBeDefined();
      expect(shown()).toEqual(['1:05', 'Crunch', 'Next: Plank']);
      await click('Start Workout');
      expect(text('.time-left')).toBe('1:05');
    });

    describe('tones', () => {
      /** The tones sounded over the next stretch of time. */
      function hear(seconds: number) {
        tones.heard = [];
        wait(seconds);
        return tones.heard;
      }

      it('counts down 3, 2, 1 and marks the end of an Exercise', async () => {
        await openStartScreen();
        await click('Start Workout');

        expect(hear(61)).toEqual([]);
        expect(hear(1)).toEqual([3]);
        expect(hear(1)).toEqual([2]);
        expect(hear(1)).toEqual([1]);
        expect(hear(1)).toEqual(['exercise-end']);
      });

      it('ends the Workout with its own melody', async () => {
        await openStartScreen();
        await click('Start Workout');
        wait(90);

        expect(hear(30)).toEqual([3, 2, 1, 'workout-end']);
      });

      it('is silent before Start', async () => {
        await openStartScreen();

        expect(hear(100)).toEqual([]);
      });

      it('hands the tones over ahead of time, so that a held-back tab stays on time', async () => {
        await openStartScreen();
        await click('Start Workout');
        tones.heard = [];

        // The sound output's clock moves on; the page's redraws are not needed.
        vi.advanceTimersByTime(95_000);

        expect(tones.heard).toEqual([3, 2, 1, 'exercise-end', 3, 2, 1, 'workout-end']);
      });

      it('is silent while paused, and carries on in time after', async () => {
        await openStartScreen();
        await click('Start Workout');
        wait(62);
        await clickTimer();

        expect(hear(100)).toEqual([]);

        await clickTimer();
        // The 3 had sounded before the pause, and the time shown has not changed.
        expect(hear(0)).toEqual([]);
        expect(hear(1)).toEqual([2]);
        expect(hear(2)).toEqual([1, 'exercise-end']);
      });

      for (const [how, act] of [
        ['on Reset', () => click('Reset')],
        ['on leaving', async () => fixture.destroy()],
      ] as const) {
        it(`falls silent ${how}`, async () => {
          await openStartScreen();
          await click('Start Workout');
          wait(10);

          await act();
          tones.heard = [];
          vi.advanceTimersByTime(100_000);

          expect(tones.heard).toEqual([]);
        });
      }

      it('plays the end of an Exercise when a skip ends it', async () => {
        await openStartScreen();
        await click('Start Workout');
        wait(62);

        await click('+5s');

        expect(hear(0)).toEqual(['exercise-end']);
      });

      it('plays the melody when a skip ends the Workout, and not again on more skips', async () => {
        await openStartScreen();
        await click('Start Workout');
        wait(92);

        await click('+5s');
        expect(hear(0)).toEqual(['workout-end']);
        await click('+5s');
        press('ArrowRight');
        expect(hear(10)).toEqual([]);
      });

      it('sounds the countdown when a skip lands on 3, 2 or 1', async () => {
        await openStartScreen();
        await click('Start Workout');
        wait(57);

        await click('+5s');

        expect(hear(0)).toEqual([3]);
        expect(hear(1)).toEqual([2]);
      });

      it('sounds the countdown, and no end of Exercise, when a rewind lands on it', async () => {
        await openStartScreen();
        await click('Start Workout');
        wait(67);

        await click('−5s');

        expect(hear(0)).toEqual([3]);
        expect(hear(3)).toEqual([2, 1, 'exercise-end']);
      });

      it('stays silent when seeking while paused', async () => {
        await openStartScreen();
        await click('Start Workout');
        wait(57);
        await clickTimer();

        await click('+5s');
        await click('+5s');
        await click('−5s');
        expect(hear(100)).toEqual([]);

        await click('+5s');
        await click('+5s');
        await click('+5s');
        await click('+5s');
        await click('+5s');
        await click('+5s');
        await click('+5s');
        expect(page.textContent).toContain('Workout Complete');
        expect(hear(10)).toEqual([]);
      });

      it('counts down again after a rewind from the completion overlay', async () => {
        await openStartScreen();
        await click('Start Workout');
        wait(95);

        await click('−5s');

        expect(hear(5)).toEqual([3, 2, 1, 'workout-end']);
      });

      it('keeps time after the audio was suspended, repeating nothing', async () => {
        await openStartScreen();
        await click('Start Workout');
        expect(hear(62)).toEqual([3]);

        tones.suspend();
        wait(0.5);
        tones.resume();

        expect(hear(0.5)).toEqual([2]);
        expect(hear(2)).toEqual([1, 'exercise-end']);
      });

      it('drops tones missed while suspended rather than playing them late', async () => {
        await openStartScreen();
        await click('Start Workout');
        wait(10);

        tones.suspend();
        wait(100);
        tones.resume();

        expect(hear(100)).toEqual([]);
      });

      it('hands the tones over again when the page becomes visible', async () => {
        await openStartScreen();
        await click('Start Workout');
        wait(10);
        // The sound output lost its place, with nothing to say that it has resumed.
        tones.suspend();
        wait(20);

        document.dispatchEvent(new Event('visibilitychange'));

        expect(hear(31)).toEqual([]);
        expect(hear(1)).toEqual([3]);
      });

      it('sounds the countdown of an Exercise too short for all of it', async () => {
        await openStartScreen([{ name: 'Hold', durationSeconds: 2 }]);
        await click('Start Workout');

        expect(hear(0)).toEqual([2]);
        expect(hear(2)).toEqual([1, 'workout-end']);
      });
    });

    describe('keeping the screen awake', () => {
      /** How many wake locks the browser is holding for the page. */
      let held: number;

      beforeEach(() => {
        held = 0;
        const request = async () => {
          held++;
          return { release: async () => void held-- };
        };
        Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
      });

      afterEach(() => {
        Reflect.deleteProperty(navigator, 'wakeLock');
        vi.restoreAllMocks();
      });

      async function settle() {
        await vi.advanceTimersByTimeAsync(0);
        TestBed.tick();
      }

      it('holds it only while the Workout is running', async () => {
        await openStartScreen();
        await settle();
        expect(held).toBe(0);

        await click('Start Workout');
        await settle();
        expect(held).toBe(1);

        await clickTimer();
        await settle();
        expect(held).toBe(0);

        await clickTimer();
        await settle();
        expect(held).toBe(1);

        wait(95);
        await settle();
        expect(held).toBe(0);
      });

      it('asks again when the visitor comes back to the tab', async () => {
        await openStartScreen();
        await click('Start Workout');
        await settle();
        const visibility = vi.spyOn(document, 'visibilityState', 'get');

        // The browser drops the lock of its own accord when the tab is hidden.
        visibility.mockReturnValue('hidden');
        held = 0;
        document.dispatchEvent(new Event('visibilitychange'));
        visibility.mockReturnValue('visible');
        document.dispatchEvent(new Event('visibilitychange'));
        await settle();

        expect(held).toBe(1);
      });

      it('lets go, and stops the Workout, when the visitor leaves', async () => {
        await openStartScreen();
        await click('Start Workout');
        await settle();

        fixture.destroy();
        await vi.advanceTimersByTimeAsync(0);

        expect(held).toBe(0);
        expect(vi.getTimerCount()).toBe(0);
      });
    });
  });
});
