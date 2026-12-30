import { Component, input, output, viewChild } from '@angular/core';
import { CsvChoices, EarlierChoices } from '../csv-choices';
import { FileImport } from '../file-import/file-import';
import { readSpending, Spending } from './csv-spending';

/** What a CSV has, and what was chosen for its names before. */
export interface CsvContents {
  spending: Spending;
  earlier: EarlierChoices;
}

/** Reads a CSV that is chosen here, or dropped on the Step. The file never leaves the browser. */
@Component({
  imports: [FileImport],
  selector: 'app-csv-import',
  templateUrl: './csv-import.html',
})
export class CsvImport {
  private readonly fileImport = viewChild.required<FileImport<CsvContents>>(FileImport);

  readonly choices = input.required<CsvChoices>();
  /** Whether a file is being dragged above the Step. */
  readonly dragging = input(false);
  /** Never after the visitor went elsewhere. */
  readonly read = output<CsvContents>();

  protected readonly reader = async (file: File): Promise<CsvContents> => {
    const spending = await readSpending(file);
    return { spending, earlier: await this.choices().load() };
  };

  open(files: File[]) {
    return this.fileImport().open(files);
  }
}
