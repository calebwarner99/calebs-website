import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { FileDrop } from '../../file-drop';
import { CsvChoices, EarlierChoices } from '../csv-choices';
import { readSpending, Spending, UnusableCsv } from './csv-spending';

/** What a CSV has, and what was chosen for its names before. */
export interface CsvContents {
  spending: Spending;
  earlier: EarlierChoices;
}

/** Reads a CSV that is chosen, or dropped on anything in here. The file never leaves the browser. */
@Component({
  hostDirectives: [FileDrop],
  selector: 'app-csv-import',
  styleUrl: './csv-import.scss',
  templateUrl: './csv-import.html',
})
export class CsvImport {
  private readonly destroyRef = inject(DestroyRef);

  readonly choices = input.required<CsvChoices>();
  /** Never after the visitor went elsewhere. */
  readonly read = output<CsvContents>();

  protected readonly reading = signal(false);
  protected readonly problem = signal('');
  /** The latest file. One from before it is no longer of interest. */
  private latest = 0;

  constructor() {
    inject(FileDrop).filesDropped.subscribe((files) => this.open(files));
  }

  protected pick(input: HTMLInputElement) {
    void this.open([...input.files!]);
    // Or picking the same file again, after correcting it, would do nothing.
    input.value = '';
  }

  private async open(files: File[]) {
    if (!files.length) return;
    const number = ++this.latest;
    const isLatest = () => number === this.latest && !this.destroyRef.destroyed;
    this.problem.set('');
    this.reading.set(true);
    try {
      if (files.length > 1) throw new UnusableCsv('Choose one file at a time.');
      const spending = await readSpending(files[0]);
      const earlier = await this.choices().load();
      if (isLatest()) this.read.emit({ spending, earlier });
    } catch (error) {
      if (!(error instanceof UnusableCsv)) throw error;
      if (isLatest()) this.problem.set(`Could not import “${files[0].name}”. ${error.message}`);
    } finally {
      if (isLatest()) this.reading.set(false);
    }
  }
}
