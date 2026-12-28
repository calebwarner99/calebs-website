import { Injectable } from '@angular/core';
import { ReportEntries } from './report-entries';

/** Turns entries into the PDF. The PDF libraries are large, so they load on first use. */
@Injectable({ providedIn: 'root' })
export class ReportPdf {
  async create(entries: ReportEntries): Promise<Blob> {
    const { createReportPdf } = await import('./report-document');
    return createReportPdf(entries);
  }
}
