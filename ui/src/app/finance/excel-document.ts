// Only `ReviewExcel` may import this, lazily: it brings in the Excel libraries.
import JSZip from 'jszip';
import { CellObject, utils, WorkBook, write } from 'xlsx';
import { Amount, formatRounded, inCents, toAmount } from './amounts';
import { FORMAT_VERSION, HEADERS, LABELS, MAX_TEXT, SHEETS, TICKED } from './excel-format';
import type { ReviewFile } from './review-excel';
import { hasStep, netWorthOf, Review, reviewTarget, statusOf } from './reviews';

interface Style {
  bold?: boolean;
  dollars?: boolean;
  /** Keeps text such as "=1+1" from becoming a formula when its cell is edited in Excel. */
  literal?: boolean;
}

/** The position of a style here is its number in the file. */
const STYLES = {
  text: {},
  literal: { literal: true },
  bold: { bold: true },
  boldLiteral: { bold: true, literal: true },
  dollars: { dollars: true },
  boldDollars: { bold: true, dollars: true },
} satisfies Record<string, Style>;

const STYLE_NAMES = Object.keys(STYLES);

interface Cell {
  content: CellObject;
  style: keyof typeof STYLES;
  /** How many characters wide it is. */
  width: number;
}

/** Undefined is a blank cell. */
type Row = (Cell | undefined)[];

interface Sheet {
  name: string;
  rows: Row[];
  widest?: number;
}

const NARROWEST = 10;
const WIDEST = 60;
const WIDEST_NOTES = 100;

/** Excel takes "_x0041_" for "A". */
const escapeText = (text: string) => text.replaceAll(/_(?=x[\dA-F]{4}_)/gi, '_x005F_');

/** The text in as many parts as it takes for each to fit in a cell. */
function split(text: string): string[] {
  // Escaping can make text up to twice as long.
  const limit = escapeText(text).length === text.length ? MAX_TEXT : Math.floor(MAX_TEXT / 2);
  const parts: string[] = [];
  let start = 0;
  do {
    let end = Math.min(start + limit, text.length);
    // An emoji is two characters, which must stay together.
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    parts.push(text.slice(start, end));
    start = end;
  } while (start < text.length);
  return parts;
}

function text(value: string, bold = false): Cell {
  const [part] = split(value);
  const isLiteral = /^[=+\-@]/.test(part);
  const kinds = bold ? (['boldLiteral', 'bold'] as const) : (['literal', 'text'] as const);
  return {
    content: { t: 's', v: escapeText(part) },
    style: kinds[isLiteral ? 0 : 1],
    width: part.split('\n').reduce((widest, line) => Math.max(widest, line.length), 0),
  };
}

const bold = (value: string) => text(value, true);
const header = (titles: string[]): Row => titles.map((title) => bold(title));

/** Up to 15 digits, which every amount that can be entered has, the number is exact. */
function dollars(cents: bigint, formula?: string): Cell {
  return {
    content: { t: 'n', v: Number(toAmount(cents)), f: formula },
    style: formula ? 'boldDollars' : 'dollars',
    width: formatRounded(cents).length,
  };
}

const amount = (value: Amount) => (value === null ? undefined : dollars(inCents(value)));

function netWorthRows(review: Review): Row[] {
  const tables = [
    { kind: 'ASSETS', titles: HEADERS.assets, balances: review.assets, sign: '' },
    { kind: 'LIABILITIES', titles: HEADERS.liabilities, balances: review.liabilities, sign: '-' },
  ] as const;
  const rows: Row[] = [];
  let sums = '';
  for (const { kind, titles, balances, sign } of tables) {
    if (!hasStep(review, kind)) continue;
    rows.push(header(titles));
    const first = rows.length + 1;
    rows.push(...balances.map((balance) => [text(balance.name), amount(balance.amount)]), []);
    // With the blank row, so that an entry added there counts, and a table without entries has a range too.
    sums += `${sign}SUM(B${first}:B${rows.length})`;
  }
  if (!sums) return [];
  // Rounded, as adding cents in floating point can be off by a tiny fraction of one.
  return [...rows, [bold('Net Worth'), dollars(netWorthOf(review).netWorth, `ROUND(${sums},2)`)]];
}

function budgetRows(review: Review): Row[] {
  if (!hasStep(review, 'BUCKETS')) return [];
  return [
    header(HEADERS.buckets),
    ...review.buckets.map((bucket) => {
      const target = reviewTarget(bucket, review);
      const status = statusOf(bucket, review);
      return [
        text(bucket.name),
        amount(bucket.target),
        target === undefined ? undefined : dollars(target),
        amount(bucket.actual),
        status ? text(status) : undefined,
      ];
    }),
  ];
}

function checklistRows({ steps }: Review): Row[] {
  return steps
    .filter(({ kind }) => kind === 'CHECKLIST')
    .flatMap(({ title, items }, i) => [
      ...(i ? [[]] : []),
      [bold(title)],
      header(HEADERS.checklist),
      ...items.map(({ name, ticked }) => [text(name), text(ticked ? TICKED.yes : TICKED.no)]),
    ]);
}

function notesRows({ steps }: Review): Row[] {
  const rows = steps
    .filter(({ kind }) => kind === 'NOTES')
    .flatMap(({ title, notes }) =>
      split(notes).map((part, i) => [i ? undefined : bold(title), part ? text(part) : undefined]),
    );
  return rows.length ? [header(HEADERS.notes), ...rows] : [];
}

function hiddenRows({ name, startMonth, endMonth, steps }: Review): Row[] {
  const version: Cell = { content: { t: 'n', v: FORMAT_VERSION }, style: 'text', width: 1 };
  return [
    [bold(LABELS.version), version],
    [bold(LABELS.name), text(name)],
    [bold(LABELS.startMonth), text(startMonth)],
    [bold(LABELS.endMonth), text(endMonth)],
    [],
    header(HEADERS.steps),
    ...steps.map(({ kind, title }, i): Row => [
      { content: { t: 'n', v: i + 1 }, style: 'text', width: 1 },
      text(kind),
      text(title),
    ]),
  ];
}

function sheetsOf(review: Review): Sheet[] {
  const visible: Sheet[] = [
    { name: SHEETS.netWorth, rows: netWorthRows(review) },
    { name: SHEETS.budget, rows: budgetRows(review) },
    { name: SHEETS.checklist, rows: checklistRows(review) },
    { name: SHEETS.notes, rows: notesRows(review), widest: WIDEST_NOTES },
  ].filter(({ rows }) => rows.length);
  if (!visible.length) {
    const explanation = 'This Review has no Steps with anything to show here.';
    visible.push({ name: SHEETS.nothing, rows: [[text(explanation)]] });
  }
  return [...visible, { name: SHEETS.hidden, rows: hiddenRows(review) }];
}

function columnsOf({ rows, widest = WIDEST }: Sheet) {
  const count = Math.max(...rows.map((row) => row.length));
  return Array.from({ length: count }, (_, column) => {
    const width = rows.reduce((max, row) => Math.max(max, row[column]?.width ?? 0), NARROWEST);
    // Bold text and the margins need a little more.
    return { wch: Math.min(width + 3, widest) };
  });
}

function toWorkbook(sheets: Sheet[]): WorkBook {
  const workbook = utils.book_new();
  for (const sheet of sheets) {
    const contents = sheet.rows.map((row) => row.map((cell) => cell?.content));
    const worksheet = utils.aoa_to_sheet(contents);
    worksheet['!cols'] = columnsOf(sheet);
    utils.book_append_sheet(workbook, worksheet, sheet.name);
  }
  workbook.Workbook = {
    Sheets: sheets.map(({ name }) => ({ Hidden: name === SHEETS.hidden ? 1 : 0 })),
  };
  return workbook;
}

function styleXml({ bold, dollars, literal }: Style): string {
  const quoted = literal ? ' quotePrefix="1"' : '';
  const wrapped = dollars ? '' : ' wrapText="1"';
  return (
    `<xf numFmtId="${dollars ? 164 : 0}" fontId="${bold ? 1 : 0}" fillId="0" borderId="0" xfId="0"` +
    ` applyNumberFormat="1" applyFont="1" applyAlignment="1"${quoted}>` +
    `<alignment vertical="top"${wrapped}/></xf>`
  );
}

const font = (weight: string) =>
  `<font>${weight}<sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/></font>`;

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0"/></numFmts>' +
  `<fonts count="2">${font('')}${font('<b/>')}</fonts>` +
  '<fills count="2"><fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  `<cellXfs count="${STYLE_NAMES.length}">` +
  Object.values(STYLES)
    .map((style) => styleXml(style))
    .join('') +
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>';

function addStyles(sheetXml: string, { rows }: Sheet): string {
  const sheet = new DOMParser().parseFromString(sheetXml, 'application/xml');
  for (const cell of sheet.getElementsByTagName('c')) {
    const { r, c } = utils.decode_cell(cell.getAttribute('r')!);
    cell.setAttribute('s', String(STYLE_NAMES.indexOf(rows[r][c]!.style)));
  }
  return new XMLSerializer().serializeToString(sheet);
}

/** Creates the file that `excel-format.ts` describes. */
export async function createExcelFile(review: Review): Promise<Omit<ReviewFile, 'importProblem'>> {
  const sheets = sheetsOf(review);
  // Shared strings, as text elsewhere in the file loses the spaces around it.
  const plain = write(toWorkbook(sheets), { bookType: 'xlsx', bookSST: true, type: 'array' });
  // The free version of SheetJS writes no bold or wrapped text.
  const zip = await JSZip.loadAsync(plain as ArrayBuffer);
  const put = (path: string, xml: string) => zip.file(path, xml, { createFolders: false });
  put('xl/styles.xml', STYLES_XML);
  for (const [i, sheet] of sheets.entries()) {
    const path = `xl/worksheets/sheet${i + 1}.xml`;
    put(path, addStyles(await zip.file(path)!.async('string'), sheet));
  }
  const file = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const { name, steps, assets, liabilities, buckets } = review;
  const names = [
    name,
    ...steps.flatMap(({ title, items }) => [title, ...items.map((item) => item.name)]),
    ...[...assets, ...liabilities, ...buckets].map((entry) => entry.name),
  ];
  return { file, isCut: names.some((one) => split(one).length > 1) };
}
