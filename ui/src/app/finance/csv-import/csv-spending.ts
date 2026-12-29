import { isVisibleName } from '../../visible-name';
import { inCents, isOverLimit, parseAmount } from '../amounts';
import { CsvRow, splitCsv, UnclosedQuote } from './csv-rows';

/** So that reading a file, and showing what is in it, takes a moment at most. */
const MAX_MEGABYTES = 2;
const MAX_ROWS = 20_000;
/** More than this are no Buckets, but another column such as descriptions. */
const MAX_NAMES = 200;
const MAX_NAME_LENGTH = 200;

/** A CSV that can't be used at all. The message is for the visitor. */
export class UnusableCsv extends Error {}

export interface Spending {
  fileName: string;
  /** Where the amounts and the Buckets come from, such as "column 3" or "the column “Amount”". */
  amountColumn: string;
  bucketColumn: string;
  names: CsvName[];
  skipped: SkippedRow[];
}

/** What a CSV calls a Bucket, in any case. The same name in another case is one with it. */
export interface CsvName {
  /** In lower case. */
  key: string;
  /** As the CSV has it first. */
  name: string;
  cents: bigint;
}

export interface SkippedRow {
  number: number;
  text: string;
  reason: string;
}

/** Reads a CSV here in the browser, and totals its amounts by name. Throws UnusableCsv. */
export async function readSpending(file: File): Promise<Spending> {
  if (file.size > MAX_MEGABYTES * 1024 * 1024) {
    throw new UnusableCsv(
      `This file is over ${MAX_MEGABYTES} MB. Split it up, or remove what you don’t need from it.`,
    );
  }
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    // Browsers present a dropped folder as a file.
    throw new UnusableCsv('This could not be read. Choose a CSV file.');
  }
  const text = decode(bytes);
  // Text has no null characters, unless its encoding is not known.
  if (text.includes('\0')) {
    throw new UnusableCsv('This is not a CSV. If it is a spreadsheet, save it as a CSV first.');
  }
  return total(file.name, splitRows(text));
}

/** Excel saves a CSV as UTF-8, or as Windows-1252, which nothing in the file tells. Removes a byte order mark. */
function decode(bytes: ArrayBuffer): string {
  const [first, second] = new Uint8Array(bytes);
  if (first === 0xff && second === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (first === 0xfe && second === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

function splitRows(text: string): CsvRow[] {
  let rows: CsvRow[];
  try {
    rows = splitCsv(text);
  } catch (error) {
    if (!(error instanceof UnclosedQuote)) throw error;
    throw new UnusableCsv(
      `A quote in row ${error.row} is never closed, so the rest of the file can’t be read.`,
    );
  }
  // Rows of only commas, which spreadsheets add, are empty too.
  const filled = rows.filter(({ fields }) => fields.some((field) => field.trim()));
  if (!filled.length) throw new UnusableCsv('This file is empty.');
  if (filled.length > MAX_ROWS) {
    throw new UnusableCsv(
      `This file has over ${MAX_ROWS.toLocaleString('en-US')} rows. Split it up into smaller ones.`,
    );
  }
  return filled;
}

/** What separates the columns if that is not a comma. */
function otherSeparator({ text }: CsvRow): string | undefined {
  const unquoted = text.replaceAll(/"[^"]*"/g, '');
  const count = (separator: string) => unquoted.split(separator).length - 1;
  const found = [
    { name: 'semicolons', count: count(';') },
    { name: 'tabs', count: count('\t') },
  ].find((other) => other.count && other.count >= count(','));
  return found?.name;
}

interface Columns {
  amount: number;
  bucket: number;
  /** How many there are. */
  width: number;
  /** The row with the headers, if there is one. */
  header?: CsvRow;
}

function findColumns(rows: CsvRow[]): Columns {
  const first = rows[0];
  const headers = first.fields.map((field) => field.trim().toLowerCase());
  const width = headers.length;
  const amount = headers.indexOf('amount');
  const bucket = headers.includes('bucket')
    ? headers.indexOf('bucket')
    : headers.indexOf('category');
  const isReliable = first.wellFormed;
  if (isReliable && amount >= 0 && bucket >= 0) return { amount, bucket, width, header: first };
  const separator = otherSeparator(first);
  if (separator) {
    throw new UnusableCsv(
      `This file has ${separator} between its columns. Save it as a CSV with commas instead.`,
    );
  }
  if (!isReliable) {
    throw new UnusableCsv(
      `The quotes in row ${first.number} don’t match up, so it is not clear what the columns are.`,
    );
  }
  // One of the columns by position would be the wrong one, such as a balance.
  if (amount >= 0) {
    throw new UnusableCsv(
      'It has an Amount column, but none for the Bucket. Name that column Bucket or Category.',
    );
  }
  if (bucket >= 0) {
    throw new UnusableCsv(
      `It has a column “${first.fields[bucket].trim()}”, but none for the amounts. Name that column Amount.`,
    );
  }
  return width < 4 ? { amount: 0, bucket: 1, width } : { amount: 2, bucket: 3, width };
}

function total(fileName: string, rows: CsvRow[]): Spending {
  const columns = findColumns(rows);
  const names = new Map<string, CsvName>();
  const skipped: SkippedRow[] = [];
  for (const row of rows) {
    if (row === columns.header) continue;
    const purchase = readRow(row, columns);
    if (typeof purchase === 'string') {
      skipped.push({ number: row.number, text: shorten(row.text.trim(), 300), reason: purchase });
      continue;
    }
    const key = purchase.name.toLowerCase();
    const known = names.get(key);
    if (known) known.cents += purchase.cents;
    else names.set(key, { ...purchase, key });
  }
  const describe = (index: number) =>
    columns.header ? `the column “${columns.header.fields[index].trim()}”` : `column ${index + 1}`;
  const bucketColumn = describe(columns.bucket);
  if (names.size > MAX_NAMES) {
    throw new UnusableCsv(
      `There are over ${MAX_NAMES} different names in ${bucketColumn}, so those are probably not Buckets. ` +
        'Name the right columns Amount and Bucket.',
    );
  }
  if (!names.size && !skipped.length) {
    throw new UnusableCsv('This file has headers, but no rows below them.');
  }
  return {
    fileName,
    amountColumn: describe(columns.amount),
    bucketColumn,
    names: [...names.values()],
    skipped,
  };
}

const shorten = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length)}…` : text;

/** The Bucket's name and the amount in a row, or why the row can't be used. Never a guess. */
function readRow(
  { fields, text, wellFormed }: CsvRow,
  { amount, bucket, width }: Columns,
): { name: string; cents: bigint } | string {
  if (!wellFormed) {
    const lines = text.split(/\r\n|\r|\n/).length;
    return lines > 1
      ? `The quotes in these ${lines} lines don’t match up.`
      : 'Its quotes don’t match up.';
  }
  // As with 1,234.50 without quotes, which would be read as 1.
  if (fields.slice(width).some((field) => field.trim())) {
    return `It has ${fields.length} columns instead of ${width}. A comma may need quotes around it.`;
  }
  const typed = (fields[amount] ?? '').trim();
  if (!typed) return 'It has no amount.';
  const normalized = normalizeAmount(typed);
  const parsed = normalized && parseAmount(normalized);
  if (!parsed) {
    return normalized && isOverLimit(normalized)
      ? `“${shorten(typed, 50)}” is too large.`
      : `“${shorten(typed, 50)}” is not a usable amount, such as 1234.56 or -20.`;
  }
  const name = (fields[bucket] ?? '')
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .join(' ')
    .trim();
  if (!isVisibleName(name)) return 'It has no Bucket.';
  if (name.length > MAX_NAME_LENGTH) {
    return `The name of its Bucket is over ${MAX_NAME_LENGTH} characters long.`;
  }
  return { name, cents: inCents(parsed) };
}

const POSITIVE = ['', '$'];
const NEGATIVE = ['-', '-$', '$-'];
/** Accounting formats put negative amounts in parentheses. */
const OPENING = ['(', '($', '$('];

/** Puts the sign first, as in "-$5", also for "$-5", "(5)" and "$ (5)". Undefined if its sign is not clear. */
function normalizeAmount(text: string): string | undefined {
  const match = /^([-$( ]*)([\d.,]+)([ )]*)$/.exec(text);
  if (!match) return undefined;
  const [before, number, after] = [match[1].replaceAll(' ', ''), match[2], match[3].trim()];
  if (after ? after === ')' && OPENING.includes(before) : NEGATIVE.includes(before)) {
    return `-${number}`;
  }
  return !after && POSITIVE.includes(before) ? number : undefined;
}
