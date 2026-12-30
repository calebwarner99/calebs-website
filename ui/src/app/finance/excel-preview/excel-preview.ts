import { Component, computed, input, output } from '@angular/core';
import { withKeys } from '../entries';
import { ExcelContents } from '../review-excel';
import { ReviewOverview } from '../review-overview/review-overview';

/** Shows the Review in an Excel file before it is created, or what is wrong with the file. */
@Component({
  imports: [ReviewOverview],
  selector: 'app-excel-preview',
  styleUrl: './excel-preview.scss',
  templateUrl: './excel-preview.html',
})
export class ExcelPreview {
  readonly contents = input.required<ExcelContents>();
  /** While the Review is being created. */
  readonly busy = input(false);
  readonly accepted = output<void>();
  readonly cancelled = output<void>();

  protected readonly review = computed(() => withKeys(this.contents().review));
}
