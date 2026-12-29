import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  afterNextRender,
  ChangeDetectorRef,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { applyEach, form, readonly, SchemaPath, validate } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';
import { warnBeforeLeaving } from '../../leave-warning';
import { formatTime, MY_WORKOUTS_URL, WorkoutDetail, WorkoutSummary } from '../workouts';
import { EntryField } from './entry-field/entry-field';

/** The seconds are kept as typed: see `secondsIn`. */
interface ExerciseEntries {
  name: string;
  seconds: string;
}

interface WorkoutEntries {
  name: string;
  exercises: ExerciseEntries[];
}

/** The most that the database can hold, which is 68 years. */
const MAX_SECONDS = 2 ** 31 - 1;

const emptyExercise = (): ExerciseEntries => ({ name: '', seconds: '' });

/** A whole number of seconds above zero, or undefined for any other text. */
function secondsIn(text: string): number | undefined {
  const seconds = /^\d+$/.test(text.trim()) ? Number(text) : 0;
  return seconds > 0 ? seconds : undefined;
}

function mustBeName(field: SchemaPath<string>) {
  // The same rule as the backend's, for which spaces that take no width are blank too.
  validate(field, ({ value }) =>
    /[^\p{Z}\p{Cc}\p{Cf}]/u.test(value()) ? undefined : { kind: 'name', message: 'Enter a name.' },
  );
}

function mustBeSeconds(field: SchemaPath<string>) {
  validate(field, ({ value }) => {
    const seconds = secondsIn(value());
    if (!seconds) {
      return { kind: 'seconds', message: 'Enter a whole number of seconds above zero.' };
    }
    return seconds > MAX_SECONDS
      ? { kind: 'seconds', message: `Enter ${MAX_SECONDS} seconds or less.` }
      : undefined;
  });
}

/** Creates a Workout, or changes the one with the given id. Nothing is saved before "Save". */
@Component({
  imports: [EntryField],
  selector: 'app-workout-editor',
  styleUrl: './workout-editor.scss',
  templateUrl: './workout-editor.html',
})
export class WorkoutEditor {
  private readonly http = inject(HttpClient);
  private readonly injector = inject(Injector);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** What the editor starts from. */
  readonly workout = input.required<WorkoutDetail>();
  /** The Workout to change, or undefined to create one. */
  readonly id = input<number>();

  readonly saved = output<WorkoutSummary>();
  /** The id of a Workout that turned out to be deleted. */
  readonly gone = output<number>();
  readonly cancelled = output<void>();

  private readonly untouched = computed<WorkoutEntries>(() => {
    const { name, exercises } = this.workout();
    const rows = exercises.map((exercise) => ({
      name: exercise.name,
      seconds: String(exercise.durationSeconds),
    }));
    return { name, exercises: rows.length ? rows : [emptyExercise()] };
  });
  private readonly entries = linkedSignal(() => this.untouched());

  protected readonly saving = signal(false);
  protected readonly failure = signal('');
  /** Whether the Workout was deleted while it was being edited, so that saving creates it again. */
  protected readonly deleted = signal(false);
  /** From the first attempt to save: errors do not get in the way of filling in the fields. */
  protected readonly showErrors = signal(false);

  protected readonly form = form(this.entries, (entries) => {
    readonly(entries, () => this.saving());
    mustBeName(entries.name);
    validate(entries.exercises, ({ value }) =>
      value().length ? undefined : { kind: 'exercises', message: 'Add at least one Exercise.' },
    );
    applyEach(entries.exercises, (exercise) => {
      mustBeName(exercise.name);
      mustBeSeconds(exercise.seconds);
    });
  });

  protected readonly title = computed(() =>
    this.targetId() === undefined ? 'New Workout' : 'Edit Workout',
  );

  /** Leaves out Exercises without a valid duration. */
  protected readonly totalTime = computed(() =>
    formatTime(
      this.entries().exercises.reduce((total, { seconds }) => total + (secondsIn(seconds) ?? 0), 0),
    ),
  );

  protected readonly lastIndex = computed(() => this.entries().exercises.length - 1);

  protected readonly noExercises = computed(() => this.entries().exercises.length === 0);

  constructor() {
    warnBeforeLeaving(
      () => this.saving() || this.hasChanges(),
      () =>
        this.saving()
          ? 'Your Workout is still being saved, and you will not see whether that worked.'
          : 'What you entered will be lost.',
    );
    // The button that opened the editor is gone, and the focus with it.
    this.afterRender(() => this.form.name().focusBoundControl());
  }

  private targetId() {
    return this.deleted() ? undefined : this.id();
  }

  private hasChanges() {
    const [entered, untouched] = [this.entries(), this.untouched()].map(({ name, exercises }) =>
      // An Exercise that was only added is no loss.
      JSON.stringify([name, exercises.filter((e) => e.name.trim() || e.seconds.trim())]),
    );
    return this.deleted() || entered !== untouched;
  }

  protected add() {
    this.change((exercises) => {
      exercises.push(emptyExercise());
      return () => this.focusInRow(exercises.length - 1, 'input');
    });
  }

  protected duplicate(index: number) {
    this.change((exercises) => {
      // Not spread: the form marks each object as its own, and the copy would share the mark.
      const { name, seconds } = exercises[index];
      exercises.splice(index + 1, 0, { name, seconds });
      return () => this.focusInRow(index + 1, '.duplicate');
    });
  }

  protected remove(index: number) {
    this.change((exercises) => {
      exercises.splice(index, 1);
      // The next Exercise takes over, or "Add Exercise" after the last.
      return () => this.focusInRow(index, '.remove');
    });
  }

  /** Moves an Exercise, and the focus with it, so that pressing again moves it on. */
  protected move(index: number, by: -1 | 1) {
    const to = index + by;
    if (to < 0 || to > this.lastIndex()) return;
    this.change((exercises) => {
      exercises.splice(to, 0, ...exercises.splice(index, 1));
      return () => this.focusInRow(to, by < 0 ? '.move-up' : '.move-down');
    });
  }

  /**
   * Changes a copy of the Exercises, then runs what `edit` returns to move the focus. The change is
   * put on screen at once for that: keys pressed before the focus has moved would be lost.
   */
  private change(edit: (exercises: ExerciseEntries[]) => () => void) {
    if (this.saving()) return;
    const exercises = [...this.entries().exercises];
    const focus = edit(exercises);
    this.entries.update(({ name }) => ({ name, exercises }));
    this.changeDetector.detectChanges();
    focus();
  }

  private focusInRow(index: number, control: string) {
    const row = this.element.querySelectorAll('[role=group]')[index];
    const target = row?.querySelector<HTMLElement>(control);
    (target ?? this.element.querySelector<HTMLElement>('.add'))!.focus();
  }

  private afterRender(write: () => void) {
    afterNextRender({ write }, { injector: this.injector });
  }

  protected retry(save: HTMLElement) {
    // The focused button goes away with the message.
    save.focus();
    return this.save();
  }

  protected async save() {
    // The button is not disabled meanwhile, as that would lose its focus.
    if (this.saving()) return;
    this.failure.set('');
    this.showErrors.set(true);
    const [firstError] = this.form().errorSummary();
    if (firstError) {
      // Without Exercises, that is "Add Exercise".
      if (firstError.kind === 'exercises') this.focusInRow(0, '.remove');
      else firstError.fieldTree().focusBoundControl();
      return;
    }

    const { name, exercises } = this.entries();
    const workout: WorkoutDetail = {
      name: name.trim(),
      exercises: exercises.map((exercise) => ({
        name: exercise.name.trim(),
        durationSeconds: secondsIn(exercise.seconds)!,
      })),
    };
    const id = this.targetId();
    this.saving.set(true);
    try {
      const savedId = await this.send(id, workout);
      if (this.destroyRef.destroyed) return;
      const totalSeconds = workout.exercises.reduce((sum, e) => sum + e.durationSeconds, 0);
      this.saved.emit({ id: savedId, name: workout.name, totalSeconds, builtIn: false });
    } catch (error) {
      if (this.destroyRef.destroyed) return;
      if (id !== undefined && error instanceof HttpErrorResponse && error.status === 404) {
        this.deleted.set(true);
        this.gone.emit(id);
        this.failure.set(
          'This Workout no longer exists. It was deleted somewhere else. ' +
            'Your entries are still here: save them as a new Workout.',
        );
      } else {
        this.failure.set(`Could not save “${workout.name}”. Your entries are still here.`);
      }
      // It pushes itself and "Save" down, out of view on a small screen.
      this.afterRender(() =>
        this.element.querySelector('[role=alert]')?.scrollIntoView({ block: 'nearest' }),
      );
    } finally {
      this.saving.set(false);
    }
  }

  /** Returns the id of the saved Workout. */
  private async send(id: number | undefined, workout: WorkoutDetail): Promise<number> {
    if (id === undefined) {
      return (await firstValueFrom(this.http.post<{ id: number }>(MY_WORKOUTS_URL, workout))).id;
    }
    await firstValueFrom(this.http.put(`${MY_WORKOUTS_URL}/${id}`, workout));
    return id;
  }

  protected cancel() {
    // By now the Workout may have been saved, so there is no going back on it.
    if (this.saving()) return;
    if (this.hasChanges() && !confirm('Discard your changes? What you entered will be lost.')) {
      return;
    }
    this.cancelled.emit();
  }
}
