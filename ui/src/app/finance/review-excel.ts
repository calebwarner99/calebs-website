import { Injectable } from '@angular/core';
import { Review } from './reviews';

export interface ReviewFile {
  file: Blob;
  /** Whether a name was cut off, as Excel can't hold all of it. */
  isCut: boolean;
}

/** Turns a Review into an Excel file. The Excel libraries are large, so they load on first use. */
@Injectable({ providedIn: 'root' })
export class ReviewExcel {
  /** Returns what creates the file. Loading can take a while, in which the Review may still change. */
  async load(): Promise<(review: Review) => Promise<ReviewFile>> {
    const { createExcelFile } = await import('./excel-document');
    return createExcelFile;
  }
}
