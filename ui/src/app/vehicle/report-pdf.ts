import { Injectable } from '@angular/core';
import { ReportEntries } from './report-entries';

/** Turns entries into the PDF. The PDF libraries are large, so they load on first use. */
@Injectable({ providedIn: 'root' })
export class ReportPdf {
  /** Fails with `UnreadableAttachments` if any Attachment can't be added. */
  async create(entries: ReportEntries, attachments: readonly File[]): Promise<Blob> {
    const { createReportPdf } = await import('./report-document');
    const report = await createReportPdf(entries);
    if (!attachments.length) return report;
    const { appendAttachments } = await import('./report-attachments');
    return appendAttachments(report, attachments);
  }
}
