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
import { firstValueFrom } from 'rxjs';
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

  /** Goes up when the form is cleared or left, so that a request still running no longer changes it. */
  private resets = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.resets++);
  }

  /** Unpicks the profile, for when the form is cleared. */
  reset() {
    this.resets++;
    this.picked.set(undefined);
    this.failure.set('');
    this.justSaved.set(false);
  }

  protected async pick(picker: HTMLSelectElement) {
    const id = Number(picker.value);
    // The choice only shows once it is in the form.
    picker.value = String(this.picked()?.id ?? '');
    if (this.busy()) return;
    if (!id) {
      if (this.mayReplaceWith(emptyEntries())) this.fillWith(undefined);
      return;
    }

    const resets = this.resets;
    await this.run('pick', id, 'Could not load the Vehicle profile. Try again.', async () => {
      const profile = await firstValueFrom(this.http.get<VehicleProfile>(`${PROFILES_URL}/${id}`));
      if (resets === this.resets && this.mayReplaceWith(profile)) this.fillWith(profile);
    });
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

    const resets = this.resets;
    await this.run('create', undefined, this.couldNotSave(profile.name), async () => {
      const { id } = await firstValueFrom(this.http.post<ProfileSummary>(PROFILES_URL, profile));
      this.keep({ id, ...profile }, resets);
    });
  }

  protected async update() {
    const picked = this.picked();
    if (this.busy() || !picked) return;
    const profile = this.withName(picked.name);
    if (!profile) return;

    const resets = this.resets;
    await this.run('update', picked.id, this.couldNotSave(profile.name), async () => {
      await firstValueFrom(this.http.put(`${PROFILES_URL}/${picked.id}`, profile));
      this.keep({ id: picked.id, ...profile }, resets);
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
    request: () => Promise<void>,
  ) {
    this.busy.set(action);
    this.failure.set('');
    this.justSaved.set(false);
    try {
      await request();
    } catch (error) {
      const gone = error instanceof HttpErrorResponse && error.status === 404;
      if (!gone || id === undefined) {
        this.failure.set(failure);
        return;
      }
      this.forget(id);
      // Deleting it again is no failure.
      if (action === 'pick') {
        this.failure.set('That Vehicle profile no longer exists. It was deleted somewhere else.');
      } else if (action === 'update') {
        this.failure.set(
          'That Vehicle profile no longer exists. It was deleted somewhere else. ' +
            'Your entries are still here: choose “Save as new” to save them.',
        );
      }
    } finally {
      this.busy.set(undefined);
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

  private keep(profile: VehicleProfile, resets: number) {
    const { id, name } = profile;
    this.list.value.update((list) => [...(list ?? []).filter((p) => p.id !== id), { id, name }]);
    if (resets !== this.resets) return;
    this.picked.set(profile);
    this.justSaved.set(true);
  }

  private forget(id: number) {
    this.list.value.update((list) => list?.filter((profile) => profile.id !== id));
    if (this.picked()?.id !== id) return;
    this.picked.set(undefined);
    // The focused button is about to be disabled.
    this.picker()?.nativeElement.focus();
  }
}
