import { computed, Signal, signal } from '@angular/core';
import { isNotFound, isRejected, ReviewStorage } from './review-storage';
import { Review, savedForm } from './reviews';

/** Long enough that typing a number is one save. */
const SAVE_AFTER_MS = 1000;

const contentOf = (review: Review | undefined) => review && JSON.stringify(savedForm(review));

/** Saves the open Review shortly after it changes. One request at a time, each with the whole Review. */
export class Autosave {
  /** Undefined while the Review has never been saved. */
  readonly id = signal<number | undefined>(undefined);
  /**
   * Why the last attempt failed. "gone" means that the Review was deleted somewhere else, and "rejected" that
   * trying again is of no use before something changes.
   */
  readonly problem = signal<'failed' | 'gone' | 'rejected' | undefined>(undefined);
  readonly saving = signal(false);

  /** What the storage holds for sure. Unknown from before a request until it is known to have worked. */
  private readonly saved = signal<string | undefined>(undefined);
  readonly upToDate = computed(() => contentOf(this.review()) === this.saved());

  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | undefined;
  /** Whether `running` still takes up changes. It resolves a little after that ends. */
  private active = false;
  private paused = false;
  private stopped = false;

  constructor(
    private readonly review: Signal<Review | undefined>,
    private readonly storage: ReviewStorage,
  ) {}

  /** Starts over with the Review that is open now: a saved one, or a new one without an id. */
  follow(id: number | undefined) {
    this.cancelTimer();
    this.id.set(id);
    this.problem.set(undefined);
    this.saved.set(id === undefined ? undefined : contentOf(this.review()));
    this.paused = false;
  }

  /** To be called after every change. */
  changed() {
    this.cancelTimer();
    if (this.stopped) return;
    this.timer = setTimeout(() => this.flush(), SAVE_AFTER_MS);
  }

  /** Saves now if a save is due. */
  hurry() {
    if (this.timer !== undefined) void this.flush();
  }

  /** Saves everything, also what changes meanwhile. Returns whether that worked. */
  async flush(): Promise<boolean> {
    this.cancelTimer();
    if (!this.stopped && !this.active) this.running = this.saveAll();
    await this.running;
    return this.upToDate();
  }

  /** Saves a Review that is gone as a new one. */
  saveAsNew() {
    this.id.set(undefined);
    this.saved.set(undefined);
    this.problem.set('failed');
    return this.flush();
  }

  /** Stops saving, once the request that is under way is done. */
  async pause() {
    this.paused = true;
    this.cancelTimer();
    await this.running;
  }

  /** For when deleting failed. That may have gone through all the same, which saving again finds out. */
  resume() {
    this.paused = false;
    this.saved.set(undefined);
    this.changed();
  }

  /**
   * For when the Applet is left. What is not saved yet is saved right away or never: later, the Review may
   * have been opened again and changed, and the copy here would overwrite that.
   */
  stop() {
    if (!this.problem()) void this.flush();
    this.cancelTimer();
    this.stopped = true;
  }

  private cancelTimer() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private async saveAll() {
    this.active = true;
    try {
      while (!this.paused && this.problem() !== 'gone' && !this.upToDate()) {
        const review = this.review()!;
        const id = this.id();
        this.saving.set(true);
        // Even a request that fails may have gone through.
        this.saved.set(undefined);
        try {
          if (id === undefined) this.id.set(await this.storage.create(review));
          else await this.storage.update(id, review);
          this.saved.set(contentOf(review));
          this.problem.set(undefined);
        } catch (error) {
          if (id !== undefined && isNotFound(error)) this.problem.set('gone');
          else this.problem.set(isRejected(error) ? 'rejected' : 'failed');
          // What was refused may have been corrected meanwhile. The same content is never sent again here.
          if (this.problem() !== 'rejected' || contentOf(this.review()) === contentOf(review))
            return;
        } finally {
          this.saving.set(false);
        }
      }
    } finally {
      this.active = false;
    }
  }
}
