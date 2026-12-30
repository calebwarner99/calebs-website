// Only `ReviewExcel` may import this, lazily, as few visitors import a file.
import { isVisibleName } from '../visible-name';
import { Amount, parseAmount } from './amounts';
import { addressOf, Cell, CellSheet, isProblem, openWorkbook } from './excel-cells';
import { FORMAT_VERSION, HEADERS, LABELS, MAX_TEXT, SHEETS, TICKED } from './excel-format';
import { DamagedFile, TooMuchData, Unzip } from './excel-zip';
import { isMonth } from './months';
import type { ExcelContents } from './review-excel';
import { Balance, Bucket, ChecklistItem, emptyStep, Step, StepKind } from './reviews';
import { UnusableFile } from './unusable-file';

/** So that reading a file, and showing what is in it, takes a moment at most. */
const MAX_MEGABYTES = 5;
const MAX_UNPACKED_MEGABYTES = 10;
const MAX_STEPS = 200;
const MAX_ENTRIES = 2000;
/** PostgreSQL can't make sure that a longer name is there only once. */
const MAX_BUCKET_NAME_BYTES = 2600;
/** Problems beyond this are only counted, and so are notices. */
const MAX_PROBLEMS = 50;

const KINDS: StepKind[] = [
  'ASSETS',
  'LIABILITIES',
  'NET_WORTH',
  'BUCKETS',
  'CHECKLIST',
  'NOTES',
  'SUMMARY',
];

const EXPORT_AGAIN = 'Export the Review again, and make your changes in that file.';

const textOf = (cell: Cell | undefined) => {
  const value = cell?.value;
  return value === undefined || isProblem(value) ? '' : String(value);
};

const isLabel = (cell: Cell | undefined, label: string) =>
  textOf(cell).trim().toLowerCase() === label.toLowerCase();

/** Whether nothing can be seen in it. */
const isBlank = (cell: Cell | undefined) =>
  !cell || (typeof cell.value === 'string' && !isVisibleName(cell.value));

const shorten = (text: string) => (text.length > 50 ? `${text.slice(0, 50)}…` : text);

const listed = (words: string[]) => `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

/** As the export writes the total. Excel changes only the cells it refers to, when rows come and go. */
const hasTotalFormula = (cell: Cell | undefined) => /^ROUND\(-?SUM\(/i.test(cell?.formula ?? '');

/** Where the headers of a table are. */
interface Table {
  headers: string[];
  row: number;
  /** In the order of the headers that were looked for. */
  columns: number[];
}

/** A sheet of the file, and what was used of it. */
class Sheet {
  private readonly used = new Set<number>();
  private readonly tables: Table[] = [];
  /** The rows that end a table above them, if it has one of these columns. */
  private readonly ends = new Map<number, number[]>();

  constructor(
    readonly name: string,
    private readonly rows: CellSheet,
  ) {}

  cell(row: number, column: number): Cell | undefined {
    return this.rows.get(row)?.get(column);
  }

  /** As in “Budget” B4. */
  place(row: number, column: number): string {
    return `“${this.name}” ${addressOf(row, column)}`;
  }

  /** Finds the tables with these headers, up to a number, whatever is around or between their columns. */
  find(headers: string[], limit = Infinity): Table[] {
    const found: Table[] = [];
    for (const [row, cells] of this.rows) {
      const filled = [...cells];
      const [names, ...others] = headers.map((header) =>
        filled.filter(([, cell]) => isLabel(cell, header)).map(([column]) => column),
      );
      if (others.some((columns) => !columns.length)) continue;
      for (const name of names) {
        if (found.length === limit) break;
        found.push({ headers, row, columns: [name, ...others.map((one) => nearest(one, name))] });
        if (found.length > MAX_STEPS) {
          throw new UnusableFile(`Its sheet “${this.name}” has over ${MAX_STEPS} tables.`);
        }
      }
    }
    for (const { row, columns } of found) this.end(row, columns);
    this.tables.push(...found);
    return found;
  }

  /** Makes a row that is no entry of any table with these columns, as it is a header, title or total. */
  end(row: number, columns: number[]) {
    this.used.add(row);
    this.ends.set(row, [...(this.ends.get(row) ?? []), ...columns]);
  }

  /** The rows in which the cell of this column fits. */
  rowsWith(column: number, fits: (cell: Cell | undefined) => boolean): number[] {
    return [...this.rows].filter(([, cells]) => fits(cells.get(column))).map(([row]) => row);
  }

  /** The headers that two tables would share, or that no table has though it has one with the same text. */
  unclearHeaders(): [row: number, column: number][] {
    const unclear: [number, number][] = [];
    for (const row of new Set(this.tables.map((table) => table.row))) {
      const tables = this.tables.filter((table) => table.row === row);
      const labels = [...new Set(tables.flatMap(({ headers }) => headers))];
      const claims = new Map<number, number>();
      for (const column of tables.flatMap(({ columns }) => columns)) {
        claims.set(column, (claims.get(column) ?? 0) + 1);
      }
      for (const [column, cell] of this.rows.get(row)!) {
        const isHeader = labels.some((label) => isLabel(cell, label));
        if (isHeader && claims.get(column) !== 1) unclear.push([row, column]);
      }
    }
    return unclear;
  }

  /** The rows of the table, up to one in which `isEmpty` is true for all of its cells. */
  entries({ row, columns }: Table, isEmpty = isBlank): number[] {
    const found: number[] = [];
    for (let at = row + 1; ; at++) {
      if (this.ends.get(at)?.some((column) => columns.includes(column))) break;
      if (columns.every((column) => isEmpty(this.cell(at, column)))) break;
      found.push(at);
      this.used.add(at);
    }
    return found;
  }

  /** The rows with something in the columns of a table that nothing has used. */
  leftOver(): number[] {
    const columns = new Set(this.tables.flatMap((table) => table.columns));
    return [...this.rows]
      .filter(([row, cells]) => {
        return (
          !this.used.has(row) &&
          [...cells].some(([column, cell]) => columns.has(column) && !isBlank(cell))
        );
      })
      .map(([row]) => row);
  }
}

/** The first of the columns after the one given, or else the last before it. */
function nearest(columns: number[], from: number): number {
  const after = columns.filter((column) => column > from);
  return after.length ? Math.min(...after) : Math.max(...columns);
}

interface TitledTable<T> {
  title: string;
  content: T;
}

/** Reads the Review from the sheets, and gathers everything that is wrong with them. */
class ReviewReader {
  readonly problems: string[] = [];
  readonly notices: string[] = [];
  private entryCount = 0;

  constructor(
    private readonly sheetNamed: (name: string) => Promise<CellSheet | undefined>,
    private readonly fileName: string,
  ) {}

  async read(): Promise<ExcelContents> {
    const hidden = await this.hiddenSheet();
    const labels = this.requireVersion(hidden);
    const table = this.findOnly(hidden, HEADERS.steps);
    const details = this.readDetails(hidden, labels, table?.row);
    let steps = table ? this.readSteps(hidden, table) : [];
    this.noteLeftOver(hidden);
    const has = (kind: StepKind) => steps.some((step) => step.kind === kind);
    const balances = await this.readNetWorth(has('ASSETS'), has('LIABILITIES'));
    const buckets = has('BUCKETS') ? await this.readBudget() : [];
    if (has('CHECKLIST')) {
      const checklists = await this.readChecklists();
      const fill = (step: Step, items: ChecklistItem[]) => ({ ...step, items });
      steps = this.merge(steps, 'CHECKLIST', SHEETS.checklist, checklists, fill);
    }
    if (has('NOTES')) {
      const texts = await this.readNotes();
      const fill = (step: Step, notes: string) => ({ ...step, notes });
      steps = this.merge(steps, 'NOTES', SHEETS.notes, texts, fill);
    }
    return {
      fileName: this.fileName,
      review: { ...details, steps, ...balances, buckets },
      problems: this.problems.slice(0, MAX_PROBLEMS),
      moreProblems: Math.max(0, this.problems.length - MAX_PROBLEMS),
      notices: this.notices.slice(0, MAX_PROBLEMS),
      moreNotices: Math.max(0, this.notices.length - MAX_PROBLEMS),
    };
  }

  private async hiddenSheet(): Promise<Sheet> {
    const cells = await this.sheetNamed(SHEETS.hidden);
    if (!cells) {
      throw new UnusableFile(
        `It has no sheet “${SHEETS.hidden}”, which is hidden in every file that is exported here. ` +
          `Only those files can be imported. ${EXPORT_AGAIN}`,
      );
    }
    return new Sheet(SHEETS.hidden, cells);
  }

  /** Returns the column of the labels. */
  private requireVersion(sheet: Sheet): number {
    const [version] = sheet.find([LABELS.version], 1);
    if (!version) {
      throw new UnusableFile(
        `It has no format version on its hidden sheet “${SHEETS.hidden}”, so it is not clear how to read it. ` +
          EXPORT_AGAIN,
      );
    }
    const [column] = version.columns;
    const found = sheet.cell(version.row, column + 1);
    if (textOf(found).trim() !== String(FORMAT_VERSION)) {
      const shown = shorten(textOf(found)) || 'unknown';
      throw new UnusableFile(
        `Its format version is ${shown}, and only version ${FORMAT_VERSION} can be imported. ${EXPORT_AGAIN}`,
      );
    }
    return column;
  }

  /** Reads what is above the table of Steps. */
  private readDetails(sheet: Sheet, column: number, end = Infinity) {
    const row = (label: string) => {
      const at = sheet.rowsWith(column, (cell) => isLabel(cell, label)).at(0);
      if (at === undefined || at > end) {
        this.problems.push(`“${sheet.name}” has no row “${label}”.`);
        return undefined;
      }
      sheet.end(at, [column]);
      return at;
    };
    const readMonth = (label: string) => {
      const at = row(label);
      if (at === undefined) return '';
      const month = textOf(sheet.cell(at, column + 1)).trim();
      if (isMonth(month)) return month;
      this.problems.push(
        `${sheet.place(at, column + 1)} needs a month as text, such as '2026-01 with the apostrophe.`,
      );
      return '';
    };
    const nameRow = row(LABELS.name);
    const name = nameRow === undefined ? '' : this.readName(sheet, nameRow, column + 1);
    const startMonth = readMonth(LABELS.startMonth);
    const endMonth = readMonth(LABELS.endMonth);
    if (startMonth && endMonth && endMonth < startMonth) {
      this.problems.push(`“${sheet.name}” has an end month before the start month.`);
    }
    return { name, startMonth, endMonth };
  }

  private readSteps(sheet: Sheet, table: Table): Step[] {
    const [, kindColumn, titleColumn] = table.columns;
    const steps: Step[] = [];
    for (const row of sheet.entries(table)) {
      const kind = KINDS.find((one) => isLabel(sheet.cell(row, kindColumn), one));
      const title = this.readName(sheet, row, titleColumn);
      const place = sheet.place(row, kindColumn);
      if (!kind) this.problems.push(`${place} has no kind of Step, such as ${KINDS[0]}.`);
      else if (!isRepeatable(kind) && steps.some((step) => step.kind === kind)) {
        this.problems.push(`${place} has ${kind} a second time. Only one such Step is possible.`);
      } else steps.push(emptyStep(kind, title));
      this.requireFewSteps(steps.length);
    }
    return steps;
  }

  private async readNetWorth(hasAssets: boolean, hasLiabilities: boolean) {
    const none: { assets: Balance[]; liabilities: Balance[] } = { assets: [], liabilities: [] };
    if (!hasAssets && !hasLiabilities) return none;
    const sheet = await this.sheet(SHEETS.netWorth);
    if (!sheet) return none;
    // Both are looked for in any case, as each ends the other.
    const assets = this.findOnly(sheet, HEADERS.assets, hasAssets);
    const liabilities = this.findOnly(sheet, HEADERS.liabilities, hasLiabilities);
    const tables = [assets, liabilities].filter((table) => table !== undefined);
    // Someone may have put them beside each other.
    for (const column of new Set(tables.map(({ columns }) => columns[0]))) {
      const below = tables.filter(({ columns }) => columns[0] === column);
      this.findTotal(
        sheet,
        below.sort((a, b) => a.row - b.row),
      );
    }
    const read = (table: Table | undefined) =>
      this.readEntries(sheet, table, ([name, amount]): Balance => {
        return {
          name: this.nameWith(sheet, name, [amount]),
          amount: this.readAmount(sheet, amount),
        };
      });
    const result = {
      assets: hasAssets ? read(assets) : [],
      liabilities: hasLiabilities ? read(liabilities) : [],
    };
    this.noteLeftOver(sheet);
    return result;
  }

  /**
   * Finds the total below these tables, which is no entry, also if there is no blank row above it any more. It is
   * the row named so with the formula of the export, or else the only one named so, if it is after a blank row.
   * An entry can have the same name or formula, and the total may have been renamed, so anything else is unclear.
   */
  private findTotal(sheet: Sheet, tables: Table[]) {
    const [first, last] = [tables[0], tables.at(-1)!];
    const [name, amount] = last.columns;
    const isNamed = (cell: Cell | undefined) => isLabel(cell, SHEETS.netWorth);
    const calculated = sheet.rowsWith(amount, hasTotalFormula).filter((row) => row > first.row);
    const certain = calculated.filter((row) => isNamed(sheet.cell(row, name)));
    const isAfterBlank = (row: number) =>
      [name, amount].every((column) => isBlank(sheet.cell(row - 1, column)));
    const isLowest = (row: number) => row > last.row && row === calculated.at(-1);
    if (certain.length === 1 && (isAfterBlank(certain[0]) || isLowest(certain[0]))) {
      return sheet.end(certain[0], last.columns);
    }
    const below = sheet.rowsWith(name, isNamed).filter((row) => row > last.row);
    // Below a blank row, it is no entry anyway.
    const renamed = calculated.filter(
      (row) => !isNamed(sheet.cell(row, name)) && !isAfterBlank(row),
    );
    if (!certain.length && !renamed.length && below.length === 1 && isAfterBlank(below[0])) {
      return sheet.end(below[0], last.columns);
    }
    for (const row of new Set([...(certain.length ? certain : below), ...renamed])) {
      this.problems.push(
        `${sheet.place(row, name)} could be the total, or an entry. Name only the total ` +
          `“${SHEETS.netWorth}”, with the formula it was exported with and a blank row above it.`,
      );
      sheet.end(row, last.columns);
    }
  }

  private async readBudget(): Promise<Bucket[]> {
    const sheet = await this.sheet(SHEETS.budget);
    if (!sheet) return [];
    const [name, target, , actual] = HEADERS.buckets;
    const table = this.findOnly(sheet, [name, target, actual]);
    const firstWith = new Map<string, string>();
    const buckets = this.readEntries(sheet, table, ([nameAt, targetAt, actualAt]): Bucket => {
      const bucket = {
        name: this.nameWith(sheet, nameAt, [targetAt, actualAt]),
        target: this.readAmount(sheet, targetAt, true),
        actual: this.readAmount(sheet, actualAt),
      };
      const key = bucket.name.trim().toLowerCase();
      const place = sheet.place(...nameAt);
      const before = firstWith.get(key);
      if (before && key) {
        this.problems.push(
          `${place} has the same name as ${before}: “${shorten(bucket.name)}”. Each Bucket needs its own.`,
        );
      } else firstWith.set(key, place);
      if (new TextEncoder().encode(bucket.name).length > MAX_BUCKET_NAME_BYTES) {
        this.problems.push(`${place} has a name that is too long for a Bucket.`);
      }
      return bucket;
    });
    this.noteLeftOver(sheet);
    return buckets;
  }

  private async readChecklists(): Promise<TitledTable<ChecklistItem[]>[] | undefined> {
    const sheet = await this.sheet(SHEETS.checklist);
    if (!sheet) return undefined;
    const tables = sheet.find(HEADERS.checklist);
    for (const { row, columns } of tables) sheet.end(row - 1, columns);
    const checklists = tables.map((table) => {
      const [column] = table.columns;
      const title = this.readTitleAbove(sheet, table.row, column);
      const content = this.readEntries(sheet, table, ([name, done]): ChecklistItem => {
        return { name: this.nameWith(sheet, name, [done]), ticked: this.readTick(sheet, done) };
      });
      return { title, content };
    });
    this.noteLeftOver(sheet);
    return checklists;
  }

  private readTitleAbove(sheet: Sheet, row: number, column: number): string {
    if (row > 1) return this.readName(sheet, row - 1, column);
    this.problems.push(`${sheet.place(row, column)} needs a row above it, with the title.`);
    return '';
  }

  private async readNotes(): Promise<TitledTable<string>[] | undefined> {
    const sheet = await this.sheet(SHEETS.notes);
    if (!sheet) return undefined;
    // A Notes Step can have the headers as its title and text, so not every one that is found is a table.
    const [table] = sheet.find(HEADERS.notes, 1);
    if (!table) {
      this.reportMissing(sheet, HEADERS.notes);
      return undefined;
    }
    const [titleColumn, textColumn] = table.columns;
    const notes: TitledTable<string>[] = [];
    let isCellFull = false;
    // Text of only spaces or line breaks can be a part of a long one.
    for (const row of sheet.entries(table, (cell) => !cell)) {
      const text = this.readText(sheet, row, textColumn);
      const previous = notes.at(-1);
      if (previous && !sheet.cell(row, titleColumn)) {
        previous.content += text;
        if (!isCellFull) {
          this.notices.push(
            `${sheet.place(row, textColumn)} goes on with “${shorten(previous.title)}” above it, as it has ` +
              'no title of its own.',
          );
        }
      } else notes.push({ title: this.readName(sheet, row, titleColumn), content: text });
      // With text that needs escaping, the export fills only half of a cell. It keeps an emoji together.
      isCellFull = text.length >= Math.floor(MAX_TEXT / 2) - 1;
    }
    this.noteLeftOver(sheet);
    return notes;
  }

  /**
   * Puts what is on the sheet in the Steps of its kind: first those with the same title, then the others in their
   * order, which were renamed. What is left is new, and comes after the Step of what is above it.
   */
  private merge<T>(
    steps: Step[],
    kind: StepKind,
    sheetName: string,
    found: TitledTable<T>[] | undefined,
    fill: (step: Step, content: T) => Step,
  ): Step[] {
    if (!found) return steps;
    this.requireFewSteps(found.length);
    const wanted = steps.filter((step) => step.kind === kind);
    const matches = new Map<TitledTable<T>, Step>();
    /** Returns the Steps that there is no table for. */
    const match = (open: Step[], fits: (table: TitledTable<T>, step: Step) => boolean) =>
      open.filter((step) => {
        const table = found.find((one) => !matches.has(one) && fits(one, step));
        if (table) matches.set(table, step);
        return !table;
      });
    const renamed = match(wanted, (table, step) => table.title === step.title);
    const missing = match(renamed, () => true);
    for (const { title } of missing) {
      const what = kind === 'NOTES' ? 'row' : 'table';
      this.problems.push(
        `“${sheetName}” has no ${what} for the Step “${shorten(title)}”. Put it back, even if it is empty. ` +
          'You can remove the Step after importing.',
      );
    }
    const result = [...steps];
    let at = result.findIndex((step) => step.kind === kind) - 1;
    for (const table of found) {
      const step = matches.get(table);
      const filled = { ...fill(step ?? emptyStep(kind, ''), table.content), title: table.title };
      if (step) {
        at = result.indexOf(step);
        result[at] = filled;
      } else result.splice(++at, 0, filled);
    }
    this.requireFewSteps(result.length);
    return result;
  }

  private async sheet(name: string): Promise<Sheet | undefined> {
    const cells = await this.sheetNamed(name);
    if (cells) return new Sheet(name, cells);
    this.problems.push(
      `There is no sheet “${name}”. If you renamed it, give it that name again. If you deleted it, ` +
        'export the Review again.',
    );
    return undefined;
  }

  /** The table with the headers, of which there must be one, unless it is not required. */
  private findOnly(sheet: Sheet, headers: string[], isRequired = true): Table | undefined {
    const [table, second] = sheet.find(headers);
    if (second && isRequired) {
      this.problems.push(
        `${sheet.place(second.row, second.columns[0])} starts a second table with the headers ` +
          `${listed(headers)}. Keep only one.`,
      );
    }
    if (!table && isRequired) this.reportMissing(sheet, headers);
    return table;
  }

  private reportMissing(sheet: Sheet, headers: string[]) {
    this.problems.push(
      `“${sheet.name}” has no table with the headers ${listed(headers)}, next to each other in one row.`,
    );
  }

  /** Calls `read` for each entry, with the row and column of each of its cells. */
  private readEntries<T>(
    sheet: Sheet,
    table: Table | undefined,
    read: (cells: [row: number, column: number][]) => T,
  ): T[] {
    if (!table) return [];
    const rows = sheet.entries(table);
    this.entryCount += rows.length;
    if (this.entryCount > MAX_ENTRIES) {
      throw new UnusableFile(
        `It has over ${MAX_ENTRIES.toLocaleString('en-US')} Assets, Liabilities, Buckets and Checklist items.`,
      );
    }
    return rows.map((row) => read(table.columns.map((column) => [row, column])));
  }

  private requireFewSteps(count: number) {
    if (count > MAX_STEPS) throw new UnusableFile(`It has over ${MAX_STEPS} Steps.`);
  }

  /** The name of an entry. If it has none, that is due to one of its other cells. */
  private nameWith(sheet: Sheet, [row, column]: [number, number], others: [number, number][]) {
    if (!isBlank(sheet.cell(row, column))) return this.readName(sheet, row, column);
    const filled = others.find(([, other]) => !isBlank(sheet.cell(row, other)))!;
    this.problems.push(
      `${sheet.place(row, column)} needs a name, as ${addressOf(...filled)} beside it is filled in.`,
    );
    return '';
  }

  private readName(sheet: Sheet, row: number, column: number): string {
    if (isBlank(sheet.cell(row, column))) {
      this.problems.push(`${sheet.place(row, column)} needs a name or title.`);
    }
    return this.readText(sheet, row, column);
  }

  private readText(sheet: Sheet, row: number, column: number): string {
    const cell = sheet.cell(row, column);
    if (isProblem(cell?.value)) {
      this.problems.push(
        `${sheet.place(row, column)} should have text, but has ${cell.value.problem}. ` +
          'To enter something as text, put an apostrophe before it.',
      );
    }
    return textOf(cell);
  }

  private readTick(sheet: Sheet, [row, column]: [number, number]): boolean {
    const cell = sheet.cell(row, column);
    if (isLabel(cell, TICKED.yes)) return true;
    if (!isBlank(cell) && !isLabel(cell, TICKED.no)) {
      this.problems.push(
        `${sheet.place(row, column)} should have ${TICKED.yes} or ${TICKED.no}, but has ${describe(cell!)}.`,
      );
    }
    return false;
  }

  /** The exact amount, which is never rounded. */
  private readAmount(sheet: Sheet, [row, column]: [number, number], minZero = false): Amount {
    const cell = sheet.cell(row, column);
    if (!cell || isBlank(cell)) return null;
    const report = (problem: string) => {
      this.problems.push(`${sheet.place(row, column)} ${problem}`);
      return null;
    };
    if (typeof cell.value !== 'number') {
      return report(`should have an amount, but has ${describe(cell)}.`);
    }
    const isFormula = cell.formula !== undefined;
    const text = cell.value.toFixed(2);
    const amount = parseAmount(text);
    if (!amount)
      return report('has an amount that is too large. Use at most 13 digits before the cents.');
    if (!isWholeCents(cell.value, Number(text), isFormula)) {
      const fix = isFormula ? 'Use ROUND(…, 2) in its formula.' : 'Use at most two decimals.';
      return report(`has a fraction of a cent: ${cell.value}. ${fix}`);
    }
    return minZero && amount.startsWith('-')
      ? report(`has a negative Target: ${amount}. A Target is zero or more.`)
      : amount;
  }

  /** To be called when the sheet is read. */
  private noteLeftOver(sheet: Sheet) {
    for (const [row, column] of sheet.unclearHeaders()) {
      this.problems.push(
        `${sheet.place(row, column)}: it is not clear which column “${textOf(sheet.cell(row, column)).trim()}” ` +
          'belongs to. Give columns of your own other headers, and put each amount to the right of its name.',
      );
    }
    const rows = sheet.leftOver();
    if (!rows.length) return;
    const shown = rows.slice(0, 5).join(', ') + (rows.length > 5 ? '…' : '');
    this.notices.push(
      `“${sheet.name}”: what is in ${rows.length === 1 ? 'row' : 'rows'} ${shown} is not part of a table, ` +
        'so it is not imported. A table ends at its first blank row.',
    );
  }
}

const isRepeatable = (kind: StepKind) => kind === 'CHECKLIST' || kind === 'NOTES';

const describe = ({ value }: Cell) =>
  isProblem(value) ? value.problem : `“${shorten(String(value))}”`;

/**
 * Excel holds 15 digits, so what differs only after those is the same amount. The result of a formula can be
 * off by a little more, as 0.3-0.2-0.1 is not quite 0.
 */
function isWholeCents(value: number, rounded: number, isFormula: boolean): boolean {
  if (Number(value.toPrecision(15)) === rounded) return true;
  return isFormula && Math.abs(value - rounded) < 1e-6;
}

/** Reads a file that `excel-format.ts` describes, here in the browser. Throws UnusableFile. */
export async function readExcelFile(file: File): Promise<ExcelContents> {
  if (file.size > MAX_MEGABYTES * 1024 * 1024) {
    throw new UnusableFile(
      `This file is over ${MAX_MEGABYTES} MB. What was added to it, such as pictures, counts too.`,
    );
  }
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    // Browsers present a dropped folder as a file.
    throw new UnusableFile('This could not be read. Choose an Excel file.');
  }
  try {
    const zip = new Unzip(new Uint8Array(bytes), MAX_UNPACKED_MEGABYTES * 1024 * 1024);
    const sheetNamed = await openWorkbook(zip, MAX_UNPACKED_MEGABYTES * 1024 * 1024);
    return await new ReviewReader(sheetNamed, file.name).read();
  } catch (error) {
    if (error instanceof TooMuchData) {
      throw new UnusableFile(
        `There is too much in this file: over ${MAX_UNPACKED_MEGABYTES} MB once it is unpacked. ` +
          'What was added to it counts too.',
      );
    }
    if (!(error instanceof DamagedFile)) throw error;
    throw new UnusableFile(
      'This is not an Excel file (.xlsx) that can be read. It may be damaged, protected with a password, or ' +
        'of another type.',
    );
  }
}
