import {
  afterNextRender,
  Component,
  computed,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { applyEach, form, FormField, SchemaPath, validate } from '@angular/forms/signals';
import { environment } from '../../environments/environment';
import { warnBeforeLeaving } from '../leave-warning';
import { AmountField } from './amount-field/amount-field';
import { UnreadableAttachments } from './attachment-file';
import { Attachments } from './attachments/attachments';
import { DateField } from './date-field/date-field';
import { GrowingText } from './growing-text/growing-text';
import { formatCents, isAmount, lineTotal, partsTotals } from './money';
import {
  emptyEntries,
  emptyPart,
  emptyService,
  noTaxes,
  ReportEntries,
  today,
  withoutEmptyRows,
} from './report-entries';
import { ReportPdf } from './report-pdf';
import { ProfileFields, VehicleProfiles } from './vehicle-profiles/vehicle-profiles';

function download(file: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  // Some browsers are still reading the file after the click.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

function mustBeAmount(field: SchemaPath<string>) {
  validate(field, ({ value }) =>
    isAmount(value())
      ? undefined
      : { kind: 'amount', message: 'Enter a number of zero or more, such as 2 or 12.50.' },
  );
}

@Component({
  imports: [AmountField, Attachments, DateField, FormField, GrowingText, VehicleProfiles],
  selector: 'app-vehicle',
  styleUrl: './vehicle.scss',
  templateUrl: './vehicle.html',
})
export class Vehicle {
  private readonly reportPdf = inject(ReportPdf);
  private readonly injector = inject(Injector);

  /** What the form held before anything was entered. */
  private readonly untouched = signal(emptyEntries());
  private readonly entries = signal<ReportEntries>(this.untouched());

  protected readonly savingAvailable = environment.savingAvailable;
  private readonly profiles = viewChild(VehicleProfiles);

  protected readonly form = form(this.entries, (entries) => {
    applyEach(entries.parts, (part) => {
      mustBeAmount(part.quantity);
      mustBeAmount(part.unitCost);
    });
    mustBeAmount(entries.taxes.rate);
  });

  protected readonly attachments = signal<readonly File[]>([]);
  protected readonly rejections = signal<readonly string[]>([]);

  protected readonly ownerFields = [
    { key: 'name', label: 'Name', type: 'text', autocomplete: 'name' },
    { key: 'address1', label: 'Address line 1', type: 'text', autocomplete: 'address-line1' },
    { key: 'address2', label: 'Address line 2', type: 'text', autocomplete: 'address-line2' },
    { key: 'phone', label: 'Phone number', type: 'tel', autocomplete: 'tel' },
    { key: 'email', label: 'Email', type: 'email', autocomplete: 'email' },
  ] as const;

  protected readonly vehicleFields = [
    { key: 'make', label: 'Make' },
    { key: 'model', label: 'Model' },
    { key: 'year', label: 'Year' },
    { key: 'licensePlate', label: 'License plate number' },
    { key: 'vin', label: 'VIN' },
  ] as const;

  protected readonly amountFields = [
    { key: 'quantity', label: 'Quantity' },
    { key: 'unitCost', label: 'Unit cost ($)' },
  ] as const;

  protected readonly lineTotal = lineTotal;
  protected readonly formatCents = formatCents;
  protected readonly totals = computed(() =>
    partsTotals(this.entries().parts, this.entries().taxes),
  );

  protected readonly generating = signal(false);
  protected readonly failed = signal(false);
  /** Whether invalid fields stopped the last attempt to generate. */
  protected readonly blocked = signal(false);
  private readonly foundUnreadable = signal<readonly File[]>([]);
  /** Attachments that stopped the last attempt to generate, and are still there. */
  protected readonly unreadable = computed(() =>
    this.attachments().filter((file) => this.foundUnreadable().includes(file)),
  );

  constructor() {
    warnBeforeLeaving(() => {
      const [entered, untouched] = [
        this.entries(),
        // Nor is what a Vehicle profile holds lost by leaving.
        { ...this.untouched(), ...this.profiles()?.saved() },
      ].map((entries) =>
        // Taxes without a rate are like an empty row.
        JSON.stringify({ ...withoutEmptyRows(entries), taxes: entries.taxes.rate.trim() }),
      );
      // A partly filled date is an entry too, but only the field itself knows of it.
      return entered !== untouched || this.form().invalid() || this.attachments().length > 0;
    });
  }

  protected fill(fields: ProfileFields) {
    this.entries.update((entries) => ({ ...entries, ...fields }));
  }

  protected addService() {
    this.form.services().value.update((services) => [...services, emptyService()]);
  }

  protected addPart() {
    this.form.parts().value.update((parts) => [...parts, emptyPart()]);
  }

  protected remove(rows: 'services' | 'parts', index: number, section: HTMLElement) {
    this.entries.update((entries) => ({
      ...entries,
      [rows]: entries[rows].filter((_, i) => i !== index),
    }));
    // The focused button is gone: the next row's takes over, or "Add another" after the last row.
    this.afterRender(() => {
      const next = section.querySelectorAll<HTMLElement>('.remove button')[index];
      (next ?? section.querySelector<HTMLElement>('.add')).focus();
    });
  }

  protected addTaxes() {
    this.form.taxes().value.set({ added: true, rate: '' });
    // The rate takes the place of the focused button.
    this.afterRender(() => this.form.taxes.rate().focusBoundControl());
  }

  protected removeTaxes(section: HTMLElement) {
    this.form.taxes().value.set(noTaxes());
    this.afterRender(() => section.querySelector<HTMLElement>('.add-taxes')!.focus());
  }

  private afterRender(write: () => void) {
    afterNextRender({ write }, { injector: this.injector });
  }

  protected clear() {
    if (!confirm('Clear the form? Everything you entered will be lost.')) return;
    this.untouched.set(emptyEntries());
    this.form().reset(this.untouched());
    this.profiles()?.reset();
    this.attachments.set([]);
    this.rejections.set([]);
    this.failed.set(false);
    this.blocked.set(false);
  }

  protected async generate() {
    // The button is not disabled meanwhile, as that would lose its focus.
    if (this.generating()) return;
    this.failed.set(false);
    this.foundUnreadable.set([]);
    const [firstError] = this.form().errorSummary();
    this.blocked.set(!!firstError);
    if (firstError) return firstError.fieldTree().focusBoundControl();

    const entries = this.entries();
    this.generating.set(true);
    try {
      const pdf = await this.reportPdf.create(entries, this.attachments());
      // "Record" matches Reports already on file.
      download(pdf, `${entries.maintenance.date || today()} Maintenance Record.pdf`);
      this.rejections.set([]);
    } catch (error) {
      if (error instanceof UnreadableAttachments) {
        this.foundUnreadable.set(error.files);
      } else {
        console.error(error);
        this.failed.set(true);
      }
    } finally {
      this.generating.set(false);
    }
  }
}
