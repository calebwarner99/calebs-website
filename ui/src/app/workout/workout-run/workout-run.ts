import { Component, computed, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { COUNTDOWN, Cue, Tone, Tones } from '../tones';

export interface Exercise {
  name: string;
  durationSeconds: number;
}

/** Stops the screen dimming, where the browser can, until the returned function is called. */
function keepScreenAwake(): () => void {
  let lock: Promise<WakeLockSentinel | undefined> | undefined;
  // Refused on low battery, for one; the Workout runs on regardless.
  const request = () => {
    lock = navigator.wakeLock?.request('screen').catch(() => undefined);
  };
  // The browser drops the lock when the tab is hidden.
  const requestAgain = () => {
    if (document.visibilityState === 'visible') request();
  };

  request();
  document.addEventListener('visibilitychange', requestAgain);
  return () => {
    document.removeEventListener('visibilitychange', requestAgain);
    void lock?.then((sentinel) => sentinel?.release());
  };
}

/** A Workout from its Start screen to "Workout Complete". */
@Component({
  selector: 'app-workout-run',
  host: {
    '(document:keydown)': 'onKeydown($event)',
    '(document:visibilitychange)': 'onVisibilityChange()',
  },
  styleUrl: './workout-run.scss',
  templateUrl: './workout-run.html',
})
export class WorkoutRun {
  readonly name = input.required<string>();
  readonly exercises = input.required<Exercise[]>();

  private readonly tones = inject(Tones);

  /** Time run before the current stretch of running. */
  private readonly bankedMs = signal(0);
  /** When the current stretch of running began, unless not running. */
  private readonly runningSince = signal<number | undefined>(undefined);
  private readonly now = signal(0);
  private readonly started = signal(false);
  /** Whether the Start screen is showing. */
  readonly onStartScreen = computed(() => !this.started());

  /** When each Exercise ends, as time into the whole Workout. */
  private readonly endsAtMs = computed(() => {
    let endsAtMs = 0;
    return this.exercises().map(({ durationSeconds }) => (endsAtMs += durationSeconds * 1000));
  });

  private readonly totalMs = computed(() => this.endsAtMs().at(-1)!);

  /** Time into the whole Workout: everything on screen follows from this. */
  private readonly elapsedMs = computed(() => {
    const since = this.runningSince();
    const stretch = since === undefined ? 0 : this.now() - since;
    return Math.min(this.totalMs(), this.bankedMs() + stretch);
  });

  protected readonly status = computed(() => {
    if (!this.started()) return 'ready';
    if (this.elapsedMs() >= this.totalMs()) return 'done';
    return this.runningSince() === undefined ? 'paused' : 'running';
  });

  private readonly currentExercise = computed(() => {
    const endsAtMs = this.endsAtMs();
    const unfinished = endsAtMs.findIndex((endMs) => this.elapsedMs() < endMs);
    // Once the Workout is complete, its last Exercise stays.
    const index = unfinished === -1 ? endsAtMs.length - 1 : unfinished;
    return { index, leftMs: endsAtMs[index] - this.elapsedMs() };
  });

  protected readonly current = computed(() => this.exercises()[this.currentExercise().index].name);

  protected readonly next = computed(
    () => this.exercises()[this.currentExercise().index + 1]?.name ?? '—',
  );

  protected readonly timeLeft = computed(() => {
    const seconds = Math.ceil(this.currentExercise().leftMs / 1000);
    if (seconds < 60) return `${seconds}s`;
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  });

  private readonly running = computed(() => this.status() === 'running');

  constructor() {
    const stopListening = this.tones.onResume(() => this.catchUpTones());
    inject(DestroyRef).onDestroy(() => {
      stopListening();
      this.silence();
    });

    effect((onCleanup) => {
      if (!this.running()) return;
      // Only redraws: the time itself is read from the clock, so late ticks lose nothing.
      const ticker = setInterval(() => this.now.set(Date.now()), 100);
      const letScreenSleep = keepScreenAwake();
      onCleanup(() => {
        clearInterval(ticker);
        letScreenSleep();
      });
    });
  }

  /** What a click on the timer, Space and Enter do. */
  protected toggle() {
    this.now.set(Date.now());
    switch (this.status()) {
      case 'ready':
        this.started.set(true);
        this.runningSince.set(this.now());
        this.scheduleTones(...this.countdownShown());
        break;
      case 'running':
        this.bankedMs.set(this.elapsedMs());
        this.runningSince.set(undefined);
        this.silence();
        break;
      case 'paused':
        this.runningSince.set(this.now());
        this.scheduleTones();
        break;
    }
  }

  /** Skips forward, or rewinds when negative, within the whole Workout. */
  protected seek(seconds: number) {
    this.now.set(Date.now());
    const status = this.status();
    // Nothing is left to skip, and the closing melody is not to be cut short or repeated.
    if (status === 'ready' || (status === 'done' && seconds > 0)) return;
    const { index } = this.currentExercise();
    const soughtMs = this.elapsedMs() + seconds * 1000;
    this.bankedMs.set(Math.max(0, Math.min(this.totalMs(), soughtMs)));
    // Rewinding from "Workout Complete" resumes, however the end was reached.
    const resumes = status === 'done' && seconds < 0;
    if (!resumes && this.runningSince() === undefined) return;
    this.runningSince.set(this.now());

    if (this.status() === 'done') return this.scheduleTones('workout-end');
    const skippedAnEnd = seconds > 0 && this.currentExercise().index > index;
    this.scheduleTones(
      ...(skippedAnEnd ? ['exercise-end' as const] : []),
      ...this.countdownShown(),
    );
  }

  /** The tone for the time now shown, for when it has just become 3, 2 or 1 by Start or a seek. */
  private countdownShown(): Tone[] {
    const seconds = Math.ceil(this.currentExercise().leftMs / 1000);
    return COUNTDOWN.filter((tone) => tone === seconds);
  }

  private silence() {
    this.tones.schedule([]);
  }

  /**
   * Hands every tone still to come to the sound output at once: its clock keeps time in a hidden
   * tab, where this page's timers are held back.
   */
  private scheduleTones(...atOnce: Tone[]) {
    const elapsedMs = this.elapsedMs();
    const cues: Cue[] = atOnce.map((tone) => ({ tone, inMs: 0 }));
    this.endsAtMs().forEach((endMs, index, endsAtMs) => {
      const leftMs = endMs - elapsedMs;
      const { durationSeconds } = this.exercises()[index];
      for (const tone of COUNTDOWN) {
        const inMs = leftMs - tone * 1000;
        if (tone <= durationSeconds && inMs > 0) cues.push({ tone, inMs });
      }
      const tone = index === endsAtMs.length - 1 ? 'workout-end' : 'exercise-end';
      if (leftMs > 0) cues.push({ tone, inMs: leftMs });
    });
    this.tones.schedule(cues);
  }

  protected onVisibilityChange() {
    if (document.visibilityState === 'visible') this.catchUpTones();
  }

  /**
   * Hands the tones over afresh, timed from now, for when the sound output's clock may have fallen
   * behind. Only tones still to come are handed over, so none is heard twice.
   */
  private catchUpTones() {
    this.now.set(Date.now());
    if (this.status() === 'running') this.scheduleTones();
    // Any still waiting are too late to sound.
    else if (this.status() === 'done') this.silence();
  }

  protected reset() {
    this.started.set(false);
    this.bankedMs.set(0);
    this.runningSince.set(undefined);
    this.silence();
  }

  protected onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') return this.reset();
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      // With a modifier it is the browser's, such as Alt+Left to go back.
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      return this.seek(event.key === 'ArrowLeft' ? -5 : 5);
    }
    if (event.key !== ' ' && event.key !== 'Enter') return;
    // A focused button acts on either key itself, and a focused link on Enter alone.
    const actsItself = event.key === ' ' ? 'button' : 'button, a';
    if ((event.target as Element).closest(actsItself)) return;
    event.preventDefault();
    if (!event.repeat) this.toggle();
  }
}
