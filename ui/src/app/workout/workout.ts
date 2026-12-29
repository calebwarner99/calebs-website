import { HttpClient, HttpErrorResponse, httpResource } from '@angular/common/http';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { LoadStatus } from '../load-status/load-status';
import { WorkoutEditor } from './workout-editor/workout-editor';
import { WorkoutRun } from './workout-run/workout-run';
import {
  formatTime,
  MY_WORKOUTS_URL,
  WorkoutDetail,
  WORKOUTS_URL,
  WorkoutSummary,
} from './workouts';

/** What is on screen: the list of Workouts, one to run, or the editor. */
type View = { kind: 'list' | 'new' } | { kind: 'start' | 'edit' | 'copy'; id: number };

const isNotFound = (error: unknown) => error instanceof HttpErrorResponse && error.status === 404;

@Component({
  imports: [LoadStatus, WorkoutEditor, WorkoutRun],
  selector: 'app-workout',
  styleUrl: './workout.scss',
  templateUrl: './workout.html',
})
export class Workout {
  private readonly http = inject(HttpClient);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly run = viewChild(WorkoutRun);

  protected readonly savingAvailable = environment.savingAvailable;
  protected readonly formatTime = formatTime;

  /** True too while there is no Workout to run yet, so that the visitor is never stuck. */
  protected readonly onStartScreen = computed(() => this.run()?.onStartScreen() ?? true);

  protected readonly list = httpResource<WorkoutSummary[]>(() => WORKOUTS_URL);

  /** Undefined until the list has loaded. */
  private readonly workouts = computed(() => {
    if (!this.list.hasValue()) return undefined;
    return this.list
      .value()
      .filter((workout) => this.savingAvailable || !this.isOwn(workout))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
  });

  protected readonly groups = computed(() => {
    const workouts = this.workouts() ?? [];
    if (workouts.length === 0) return [];
    const own = {
      title: 'My Workouts',
      own: true,
      workouts: workouts.filter((workout) => this.isOwn(workout)),
    };
    const builtIn = {
      title: 'Built-in',
      own: false,
      workouts: workouts.filter((workout) => !this.isOwn(workout)),
    };
    return [...(this.savingAvailable ? [own] : []), ...(builtIn.workouts.length ? [builtIn] : [])];
  });

  /** The only Workout is chosen for the visitor when the list loads. Later changes to it move nobody. */
  protected readonly view = linkedSignal<WorkoutSummary[] | undefined, View | undefined>({
    source: this.workouts,
    computation: (workouts, previous) => {
      if (previous?.value) return previous.value;
      if (!workouts) return undefined;
      return workouts.length === 1 ? { kind: 'start', id: workouts[0].id } : { kind: 'list' };
    },
  });

  private readonly openedId = computed(() => {
    const view = this.view();
    return view && 'id' in view ? view.id : undefined;
  });

  protected readonly workout = httpResource<WorkoutDetail>(() => {
    const id = this.openedId();
    return id === undefined ? undefined : `${WORKOUTS_URL}/${id}`;
  });

  protected readonly missing = computed(() => isNotFound(this.workout.error()));

  /** What the editor starts from, once it is there. */
  protected readonly draft = computed<WorkoutDetail | undefined>(() => {
    const kind = this.view()?.kind;
    if (kind === 'new') return { name: '', exercises: [] };
    if ((kind !== 'edit' && kind !== 'copy') || !this.workout.hasValue()) return undefined;
    const { name, exercises } = this.workout.value();
    return { name: kind === 'copy' ? `${name} (copy)` : name, exercises };
  });

  protected readonly editedId = computed(() =>
    this.view()?.kind === 'edit' ? this.openedId() : undefined,
  );

  /** The Workout being deleted. Nothing else is changed meanwhile. */
  protected readonly deletingId = signal<number | undefined>(undefined);
  /** The Workout that could not be deleted. */
  protected readonly failedId = signal<number | undefined>(undefined);
  protected readonly notice = signal('');

  private isOwn(workout: WorkoutSummary) {
    return workout.builtIn === false;
  }

  protected start(id: number) {
    this.open({ kind: 'start', id });
  }

  protected edit(view: View) {
    // The buttons are not disabled meanwhile, as that would lose their focus.
    if (this.deletingId() === undefined) this.open(view);
  }

  private open(view: View) {
    this.failedId.set(undefined);
    this.notice.set('');
    this.view.set(view);
  }

  /** Goes back to the list, with the focus on the button that led away from it. */
  protected showList() {
    const view = this.view()!;
    const id = this.openedId();
    if (id !== undefined && this.missing()) this.forget(id);
    this.view.set({ kind: 'list' });
    this.focusOn(`${view.kind}-${id}`);
  }

  protected keep(workout: WorkoutSummary) {
    this.list.value.update((list) => [
      ...(list ?? []).filter(({ id }) => id !== workout.id),
      workout,
    ]);
    this.view.set({ kind: 'list' });
    this.notice.set(`Saved “${workout.name}”.`);
    this.focusOn(`edit-${workout.id}`);
  }

  protected forget(id: number) {
    this.list.value.update((list) => list?.filter((workout) => workout.id !== id));
  }

  protected async delete({ id, name }: WorkoutSummary) {
    if (this.deletingId() !== undefined) return;
    if (!confirm(`Delete the Workout “${name}”? This cannot be undone.`)) return;

    this.failedId.set(undefined);
    this.notice.set('');
    this.deletingId.set(id);
    try {
      await firstValueFrom(this.http.delete(`${MY_WORKOUTS_URL}/${id}`));
      this.dropDeleted(id, name);
    } catch (error) {
      // Already deleted somewhere else is no failure.
      if (isNotFound(error)) this.dropDeleted(id, name);
      else this.showFailure(id);
    } finally {
      this.deletingId.set(undefined);
    }
  }

  private showFailure(id: number) {
    this.failedId.set(id);
    if (this.destroyRef.destroyed) return;
    // Below the button, so it may be out of view.
    afterNextRender(
      {
        write: () =>
          this.element.querySelector('[role=alert]')?.scrollIntoView({ block: 'nearest' }),
      },
      { injector: this.injector },
    );
  }

  private dropDeleted(id: number, name: string) {
    if (this.destroyRef.destroyed) return;
    const own = this.groups().find((group) => group.own)?.workouts ?? [];
    const index = own.findIndex((workout) => workout.id === id);
    const neighbor = own[index + 1] ?? own[index - 1];
    const hadFocus = this.button(`delete-${id}`) === document.activeElement;
    this.forget(id);
    if (this.view()?.kind === 'list') this.notice.set(`Deleted “${name}”.`);
    if (hadFocus) this.focusOn(`delete-${neighbor?.id}`);
  }

  private button(id: string) {
    return this.element.querySelector<HTMLElement>(`#${id}`);
  }

  /** Focuses a button of the list once it is there, or else "New Workout". */
  private focusOn(id: string) {
    afterNextRender(
      { write: () => (this.button(id) ?? this.button('new-workout'))?.focus() },
      { injector: this.injector },
    );
  }
}
