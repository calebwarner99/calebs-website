import { Component, computed, effect, input, signal } from '@angular/core';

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
  host: { '(document:keydown)': 'onKeydown($event)' },
  styleUrl: './workout-run.scss',
  templateUrl: './workout-run.html',
})
export class WorkoutRun {
  readonly name = input.required<string>();
  readonly exercises = input.required<Exercise[]>();

  /** Time run before the current stretch of running. */
  private readonly bankedMs = signal(0);
  /** When the current stretch of running began, unless not running. */
  private readonly runningSince = signal<number | undefined>(undefined);
  private readonly now = signal(0);
  private readonly started = signal(false);

  private readonly totalMs = computed(
    () => this.exercises().reduce((sum, e) => sum + e.durationSeconds, 0) * 1000,
  );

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

  private readonly position = computed(() => {
    const exercises = this.exercises();
    let endsAtMs = 0;
    let index = -1;
    do {
      endsAtMs += exercises[++index].durationSeconds * 1000;
    } while (index < exercises.length - 1 && this.elapsedMs() >= endsAtMs);
    return { index, leftMs: endsAtMs - this.elapsedMs() };
  });

  protected readonly current = computed(() => this.exercises()[this.position().index].name);

  protected readonly next = computed(
    () => this.exercises()[this.position().index + 1]?.name ?? '—',
  );

  protected readonly timeLeft = computed(() => {
    const seconds = Math.ceil(this.position().leftMs / 1000);
    if (seconds < 60) return `${seconds}s`;
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  });

  private readonly running = computed(() => this.status() === 'running');

  constructor() {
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
        break;
      case 'running':
        this.bankedMs.set(this.elapsedMs());
        this.runningSince.set(undefined);
        break;
      case 'paused':
        this.runningSince.set(this.now());
        break;
    }
  }

  /** Skips forward, or rewinds when negative, within the whole Workout. */
  protected seek(seconds: number) {
    this.now.set(Date.now());
    const status = this.status();
    if (status === 'ready') return;
    const soughtMs = this.elapsedMs() + seconds * 1000;
    this.bankedMs.set(Math.max(0, Math.min(this.totalMs(), soughtMs)));
    // Rewinding from "Workout Complete" resumes, however the end was reached.
    const resumes = status === 'done' && seconds < 0;
    if (resumes || this.runningSince() !== undefined) this.runningSince.set(this.now());
  }

  protected reset() {
    this.started.set(false);
    this.bankedMs.set(0);
    this.runningSince.set(undefined);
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
    // A focused button or link acts on the key itself.
    if ((event.target as Element).closest('button, a')) return;
    event.preventDefault();
    if (!event.repeat) this.toggle();
  }
}
