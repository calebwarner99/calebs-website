/**
 * How a Review is laid out in an exported Excel file, for whatever reads one back.
 *
 * Every table starts with its header row, and ends before a blank row or at the end of the sheet. Someone may
 * have filled in that blank row in Excel. Then Assets end before the header of Liabilities, a Checklist ends
 * before the title of the next one, which is the row directly above the next header, and the last table on "Net
 * Worth" ends before the total. An Asset or Liability can be named "Net Worth" too: only the last row with that
 * name, the one with the formula, is the total.
 *
 * "Net Worth": the table of Assets, the table of Liabilities, then a row "Net Worth" with a formula.
 * "Budget": the table of Buckets. The Target for the Review and the Status are worked out from the rest.
 * "Checklist": for each Checklist a row with its title, then its table.
 * "Notes": one table, with a row for each Notes Step. A row without a title goes on with the text of the row
 * above, in the middle of a word if need be, as a cell can't hold all of a very long text.
 * "Finance Review", which is hidden: rows with a label and its value, a blank row, then the table of Steps in
 * their order. The first Checklist there is the first on its sheet, and so on. The same goes for Notes, so
 * that titles can be the same.
 *
 * An amount that is blank has no cell. A sheet is missing if the Review has none of its Steps, and a table of
 * Assets or Liabilities if it does not have that Step. If no sheet is left to show, there is one that says so,
 * as Excel opens no file without. Whether Net Worth was viewed and the Review exported is not in the file.
 *
 * Text is exact, but for names above `MAX_TEXT`, which are cut off. Excel writes characters that XML can't
 * hold as "_x000B_", and an underscore that only looks like the start of that as "_x005F_". The import turns
 * both back. So does SheetJS, but that makes a line break of "\r\n" into one of "\n".
 *
 * Any change to this needs a new version.
 */
export const FORMAT_VERSION = 1;

export const SHEETS = {
  netWorth: 'Net Worth',
  budget: 'Budget',
  checklist: 'Checklist',
  notes: 'Notes',
  hidden: 'Finance Review',
  nothing: 'Nothing to show',
};

export const HEADERS = {
  assets: ['Asset', 'Amount'],
  liabilities: ['Liability', 'Amount'],
  buckets: ['Bucket', 'Monthly Target', 'Target for the Review', 'Actual', 'Status'],
  checklist: ['Item', 'Done'],
  notes: ['Title', 'Notes'],
  steps: ['Order', 'Kind', 'Title'],
};

/** On the hidden sheet. The kinds of Steps there are those of `StepKind`, and months are as in "2026-01". */
export const LABELS = {
  version: 'Format version',
  name: 'Review name',
  startMonth: 'Start month',
  endMonth: 'End month',
};

export const TICKED = { yes: 'Yes', no: 'No' };

/** How many characters fit in a cell. */
export const MAX_TEXT = 32_767;
