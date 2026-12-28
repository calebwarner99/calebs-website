import { afterNextRender, Component, computed, inject, Injector, signal } from '@angular/core';
import { applyEach, form, FormField, validate } from '@angular/forms/signals';
import { warnBeforeLeaving } from '../leave-warning';
import { DateField } from './date-field/date-field';
import { GrowingText } from './growing-text/growing-text';
import { formatCents, isAmount, lineTotal, partsTotal } from './money';
import {
  emptyEntries,
  emptyPart,
  emptyService,
  Part,
  ReportEntries,
  today,
  withoutEmptyRows,
} from './report-entries';
import { ReportPdf } from './report-pdf';

function download(file: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  // Some browsers are still reading the file after the click.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

@Component({
  imports: [DateField, FormField, GrowingText],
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

  protected readonly form = form(this.entries, (entries) => {
    applyEach(entries.parts, (part) => {
      for (const amount of [part.quantity, part.unitCost]) {
        validate(amount, ({ value }) =>
          isAmount(value())
            ? undefined
            : { kind: 'amount', message: 'Enter a number of zero or more, such as 2 or 12.50.' },
        );
      }
    });
  });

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

  protected readonly partsTotal = computed(() =>
    this.form.parts().valid() ? formatCents(partsTotal(this.entries().parts)) : '—',
  );

  protected readonly generating = signal(false);
  protected readonly failed = signal(false);
  /** Whether invalid fields stopped the last attempt to generate. */
  protected readonly blocked = signal(false);

  constructor() {
    warnBeforeLeaving(() => {
      const [entered, untouched] = [this.entries(), this.untouched()].map((entries) =>
        JSON.stringify(withoutEmptyRows(entries)),
      );
      // A partly filled date is an entry too, but only the field itself knows of it.
      return entered !== untouched || this.form().invalid();
    });
  }

  protected lineTotal(part: Part): string {
    return isAmount(part.quantity) && isAmount(part.unitCost) ? formatCents(lineTotal(part)) : '—';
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
    const moveFocus = () => {
      const next = section.querySelectorAll<HTMLElement>('.remove button')[index];
      (next ?? section.querySelector<HTMLElement>('.add')).focus();
    };
    afterNextRender({ write: moveFocus }, { injector: this.injector });
  }

  protected clear() {
    if (!confirm('Clear the form? Everything you entered will be lost.')) return;
    this.untouched.set(emptyEntries());
    this.form().reset(this.untouched());
    this.failed.set(false);
    this.blocked.set(false);
  }

  protected async generate() {
    this.failed.set(false);
    const [firstError] = this.form().errorSummary();
    this.blocked.set(!!firstError);
    if (firstError) return firstError.fieldTree().focusBoundControl();

    const entries = this.entries();
    this.generating.set(true);
    try {
      const pdf = await this.reportPdf.create(entries);
      // "Record" matches Reports already on file.
      download(pdf, `${entries.maintenance.date || today()} Maintenance Record.pdf`);
    } catch (error) {
      console.error(error);
      this.failed.set(true);
    } finally {
      this.generating.set(false);
    }
  }
}
