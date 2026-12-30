import { Injectable } from '@angular/core';
import { Review } from './reviews';
import { UnusableFile } from './unusable-file';

export interface ReviewFile {
  file: Blob;
  /** Whether a name was cut off, as Excel can't hold all of it. */
  isCut: boolean;
  /** What to tell the visitor if the file can't be imported again, or if that is not known. */
  importProblem?: string;
}

/** What an Excel file has. The messages are for the visitor. */
export interface ExcelContents {
  fileName: string;
  /** Only to be used if there are no problems. */
  review: Review;
  /** What must be corrected in the file first. */
  problems: string[];
  /** How many problems there are besides those. */
  moreProblems: number;
  /** What is in the file, but not in the Review. */
  notices: string[];
  /** How many notices there are besides those. */
  moreNotices: number;
}

/** Turns a Review into an Excel file, and back. The code for that is large, so it loads on first use. */
@Injectable({ providedIn: 'root' })
export class ReviewExcel {
  /** Returns what creates the file. Loading can take a while, in which the Review may still change. */
  async load(): Promise<(review: Review) => Promise<ReviewFile>> {
    const { createExcelFile } = await import('./excel-document');
    return async (review) => {
      const created = await createExcelFile(review);
      return { ...created, importProblem: await this.importProblemOf(created.file) };
    };
  }

  /** Tries it, as someone may rely on the file to get the Review back. */
  private async importProblemOf(file: Blob): Promise<string | undefined> {
    let problem: string | undefined;
    try {
      const { readExcelFile } = await import('./excel-reader');
      [problem] = (await readExcelFile(new File([file], ''))).problems;
    } catch (error) {
      if (!(error instanceof UnusableFile)) {
        console.error(error);
        return 'It could not be checked whether this file can be imported here again.';
      }
      problem = error.message;
    }
    return problem && `This file can’t be imported here again: ${problem}`;
  }

  /** Throws UnusableFile. */
  async read(file: File): Promise<ExcelContents> {
    try {
      const { readExcelFile } = await import('./excel-reader');
      return await readExcelFile(file);
    } catch (error) {
      if (error instanceof UnusableFile) throw error;
      console.error(error);
      throw new UnusableFile('Something went wrong. Refresh the page, and try again.');
    }
  }
}
