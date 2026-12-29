import { HttpClient, HttpErrorResponse, httpResource } from '@angular/common/http';
import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { firstValueFrom, Subject, takeUntil } from 'rxjs';
import { environment } from '../../../environments/environment';
import { LoadStatus } from '../../load-status/load-status';
import { emptyEntries, ReportEntries } from '../report-entries';

/** The entries that a Vehicle profile holds. */
export type ProfileFields = Pick<ReportEntries, 'owner' | 'vehicle'>;

interface ProfileSummary {
  id: number;
  name: string;
}

type VehicleProfile = ProfileSummary & ProfileFields;

const PROFILES_URL = `${environment.apiBaseUrl}/vehicle/profiles`;

const values = ({ owner, vehicle }: ProfileFields): string[] => [
  owner.name,
  owner.address1,
  owner.address2,
  owner.phone,
  owner.email,
  vehicle.make,
  vehicle.model,
  vehicle.year,
  vehicle.licensePlate,
  vehicle.vin,
];

/** Picks a saved Vehicle profile to fill in the form, and saves the form's entries to one. */
@Component({
  imports: [LoadStatus],
  selector: 'app-vehicle-profiles',
  styleUrl: './vehicle-profiles.scss',
  templateUrl: './vehicle-profiles.html',
})
export class VehicleProfiles {
  private readonly http = inject(HttpClient);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly picker = viewChild<ElementRef<HTMLSelectElement>>('picker');

  readonly entries = input.required<ProfileFields>();
  /** What the picked Vehicle profile puts in the form. */
  readonly fill = output<ProfileFields>();

  protected readonly list = httpResource<ProfileSummary[]>(() => PROFILES_URL);
  protected readonly profiles = computed(() =>
    [...(this.list.value() ?? [])].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id),
  );

  protected readonly picked = signal<VehicleProfile | undefined>(undefined);
  /** The Owner and Vehicle as last saved or filled in: those of the picked profile, or blank. */
  readonly saved = computed<ProfileFields>(() => {
    const { owner, vehicle } = this.picked() ?? emptyEntries();
    return { owner, vehicle };
  });

  protected readonly busy = signal<'pick' | 'create' | 'update' | 'delete' | undefined>(undefined);
  protected readonly failure = signal('');
  private readonly justSaved = signal(false);
  protected readonly showsSaved = computed(() => {
    const entries = values(this.entries());
    return this.justSaved() && values(this.saved()).every((value, i) => value === entries[i]);
  });

  /** For the same status while a profile loads as while the list does. */
  protected readonly loadingProfile = {
    isLoading: computed(() => this.busy() === 'pick'),
    error: signal(undefined),
    reload: () => false,
  };

  /** The latest request. One from before the form was cleared or left no longer changes the form. */
  private latest = 0;
  private readonly cancelPick = new Subject<void>();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.abandon());
  }

  /** Stops a pick. A write goes on, as it may have gone through already, but only the list hears of it. */
  private abandon() {
    this.latest++;
    this.cancelPick.next();
    this.busy.set(undefined);
  }

  /** Unpicks the profile, for when the form is cleared. */
  reset() {
    this.abandon();
    this.picked.set(undefined);
    this.showPicked();
    this.failure.set('');
    this.justSaved.set(false);
  }

  protected async pick(picker: HTMLSelectElement) {
    const id = Number(picker.value);
    if (this.busy() && this.busy() !== 'pick') return this.showPicked();
    // The latest choice wins.
    this.abandon();
    if (id === (this.picked()?.id ?? 0)) return;
    if (!id) {
      if (this.mayReplaceWith(emptyEntries())) this.fillWith(undefined);
      return this.showPicked();
    }

    await this.run(
      'pick',
      id,
      'Could not load the Vehicle profile. Try again.',
      async (isLatest) => {
        const profile = await firstValueFrom(
          this.http.get<VehicleProfile>(`${PROFILES_URL}/${id}`).pipe(takeUntil(this.cancelPick)),
          { defaultValue: undefined },
        );
        if (!profile || !isLatest()) return;
        // It may have been renamed in another tab.
        this.listAs(profile);
        if (this.mayReplaceWith(profile)) this.fillWith(profile);
      },
    );
  }

  protected async saveAsNew() {
    if (this.busy()) return;
    const { year, make, model } = this.entries().vehicle;
    const suggestion = [year, make, model]
      .map((text) => text.trim())
      .filter((text) => text)
      .join(' ');
    const profile = this.withName(suggestion);
    if (!profile) return;

    await this.run('create', undefined, this.couldNotSave(profile.name), async (isLatest) => {
      const { id } = await firstValueFrom(this.http.post<ProfileSummary>(PROFILES_URL, profile));
      this.keep({ id, ...profile }, isLatest());
    });
  }

  protected async update() {
    const picked = this.picked();
    if (this.busy() || !picked) return;
    const profile = this.withName(picked.name);
    if (!profile) return;

    await this.run('update', picked.id, this.couldNotSave(profile.name), async (isLatest) => {
      await firstValueFrom(this.http.put(`${PROFILES_URL}/${picked.id}`, profile));
      this.keep({ id: picked.id, ...profile }, isLatest());
    });
  }

  protected async delete() {
    const picked = this.picked();
    if (this.busy() || !picked) return;
    if (!confirm(`Delete the Vehicle profile “${picked.name}”? The form keeps its entries.`))
      return;

    const failure = `Could not delete “${picked.name}”. Try again.`;
    await this.run('delete', picked.id, failure, async () => {
      await firstValueFrom(this.http.delete(`${PROFILES_URL}/${picked.id}`));
      this.forget(picked.id);
    });
  }

  /** Runs one request at a time. The buttons are not disabled meanwhile, as that would lose their focus. */
  private async run(
    action: 'pick' | 'create' | 'update' | 'delete',
    id: number | undefined,
    failure: string,
    request: (isLatest: () => boolean) => Promise<void>,
  ) {
    const number = ++this.latest;
    const isLatest = () => number === this.latest;
    this.busy.set(action);
    this.failure.set('');
    this.justSaved.set(false);
    try {
      await request(isLatest);
    } catch (error) {
      const gone = error instanceof HttpErrorResponse && error.status === 404;
      const deleted = gone && id !== undefined;
      if (deleted) this.forget(id);
      if (!isLatest()) return;
      if (!deleted) {
        this.failure.set(failure);
      } else if (action === 'pick') {
        this.failure.set('That Vehicle profile no longer exists. It was deleted somewhere else.');
      } else if (action === 'update') {
        this.failure.set(
          'That Vehicle profile no longer exists. It was deleted somewhere else. ' +
            'Your entries are still here: choose “Save as new” to save them.',
        );
      }
      // Deleting it again is no failure.
    } finally {
      if (isLatest()) {
        this.busy.set(undefined);
        if (action === 'pick') this.showPicked();
      }
    }
  }

  private couldNotSave(name: string) {
    return `Could not save “${name}”. Your entries are still here. Try again.`;
  }

  /** The entries as they are now, with the name the user gives them, if any. */
  private withName(suggestion: string) {
    const name = prompt('Name of the Vehicle profile:', suggestion)?.trim();
    if (name === undefined) return undefined;
    if (!name) {
      this.justSaved.set(false);
      this.failure.set('Not saved: a Vehicle profile needs a name.');
      return undefined;
    }
    const { owner, vehicle } = this.entries();
    return { name, owner, vehicle };
  }

  /** Asks first if entries that are saved nowhere would be lost. */
  private mayReplaceWith(fields: ProfileFields) {
    const saved = values(this.saved());
    const next = values(fields);
    const losesEntries = values(this.entries()).some(
      (entry, i) => entry.trim() && entry !== saved[i] && entry !== next[i],
    );
    return !losesEntries || confirm('Replace what you entered under Owner and Vehicle?');
  }

  private fillWith(profile: VehicleProfile | undefined) {
    this.failure.set('');
    this.justSaved.set(false);
    this.picked.set(profile);
    this.fill.emit(this.saved());
  }

  /** Undoes a choice that did not end up in the form. */
  private showPicked() {
    const picker = this.picker()?.nativeElement;
    if (picker) picker.value = String(this.picked()?.id ?? '');
  }

  private listAs({ id, name }: ProfileSummary) {
    this.list.value.update((list) => [...(list ?? []).filter((p) => p.id !== id), { id, name }]);
  }

  private keep(profile: VehicleProfile, isLatest: boolean) {
    this.listAs(profile);
    if (!isLatest) return;
    this.picked.set(profile);
    this.justSaved.set(true);
  }

  private forget(id: number) {
    this.list.value.update((list) => list?.filter((profile) => profile.id !== id));
    if (this.picked()?.id !== id) return;
    this.picked.set(undefined);
    // "Update" and "Delete" are about to be disabled, which would lose their focus.
    if (this.element.querySelector('.needs-picked:focus')) this.picker()?.nativeElement.focus();
  }
}
