import { Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import { form, FormField, readonly, SchemaPath, validate } from '@angular/forms/signals';
import { warnBeforeLeaving } from '../../leave-warning';
import { isVisibleName } from '../../visible-name';
import { defaultName, isMonth, MonthRange } from '../months';
import { ReviewDetails } from '../reviews';

const MONTH_ERROR = 'Enter a month, such as 2026-01.';

function mustBeMonth(field: SchemaPath<string>) {
  validate(field, ({ value }) =>
    isMonth(value()) ? undefined : { kind: 'month', message: MONTH_ERROR },
  );
}

/** Asks for the months and name of a Review. The name follows the months until another one is typed. */
@Component({
  imports: [FormField],
  selector: 'app-review-form',
  styleUrl: './review-form.scss',
  templateUrl: './review-form.html',
})
export class ReviewForm {
  readonly title = input.required<string>();
  readonly submitLabel = input.required<string>();
  /** What the form starts from. */
  readonly details = input.required<ReviewDetails>();
  readonly busy = input(false);
  readonly cancellable = input(true);

  readonly submitted = output<ReviewDetails>();
  readonly cancelled = output<void>();

  private readonly months = linkedSignal<MonthRange>(() => {
    const { startMonth, endMonth } = this.details();
    return { startMonth, endMonth };
  });

  /** For the last valid months, as a month being typed is not valid for a while. */
  private readonly suggestion = linkedSignal<MonthRange, string>({
    source: this.months,
    computation: (months, previous) =>
      isMonth(months.startMonth) && isMonth(months.endMonth)
        ? defaultName(months)
        : (previous?.value ?? ''),
  });

  private readonly name = linkedSignal<string, string>({
    source: this.suggestion,
    computation: (suggestion, previous) => {
      const name = previous ? previous.value : this.details().name;
      const old = previous ? previous.source : suggestion;
      return name === old ? suggestion : name;
    },
  });

  protected readonly monthsForm = form(this.months, (months) => {
    readonly(months, () => this.busy());
    mustBeMonth(months.startMonth);
    mustBeMonth(months.endMonth);
    validate(months.endMonth, ({ value, valueOf }) =>
      isMonth(value()) &&
      isMonth(valueOf(months.startMonth)) &&
      value() < valueOf(months.startMonth)
        ? { kind: 'order', message: 'The end month can’t be before the start month.' }
        : undefined,
    );
  });

  protected readonly nameForm = form(this.name, (name) => {
    readonly(name, () => this.busy());
    validate(name, ({ value }) =>
      isVisibleName(value()) ? undefined : { kind: 'name', message: 'Enter a name.' },
    );
  });

  protected readonly fields = computed(() => [
    { id: 'start-month', label: 'Start month', type: 'month', field: this.monthsForm.startMonth },
    { id: 'end-month', label: 'End month', type: 'month', field: this.monthsForm.endMonth },
    { id: 'review-name', label: 'Review name', type: 'text', field: this.nameForm },
  ]);

  /** From the first attempt to submit: errors do not get in the way of filling in the fields. */
  private readonly showErrors = signal(false);
  protected readonly errors = computed(() =>
    this.fields().map(({ field }) => {
      const [error] = this.showErrors() ? field().errors() : [];
      // The browser itself reports a month that is only partly filled in, without a message.
      return error && (error.message ?? MONTH_ERROR);
    }),
  );

  constructor() {
    warnBeforeLeaving(() => {
      const { startMonth, endMonth, name } = this.details();
      const months = this.months();
      return (
        startMonth !== months.startMonth || endMonth !== months.endMonth || name !== this.name()
      );
    });
  }

  focus() {
    this.monthsForm.startMonth().focusBoundControl();
  }

  protected submit() {
    // The button is not disabled meanwhile, as that would lose its focus.
    if (this.busy()) return;
    this.showErrors.set(true);
    const firstInvalid = this.fields().find(({ field }) => field().invalid());
    if (firstInvalid) return firstInvalid.field().focusBoundControl();
    this.submitted.emit({ ...this.months(), name: this.name().trim() });
  }

  protected cancel() {
    if (!this.busy()) this.cancelled.emit();
  }
}
