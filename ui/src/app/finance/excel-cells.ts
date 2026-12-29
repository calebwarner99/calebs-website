import { DamagedFile, Unzip } from './excel-zip';

/**
 * Reads the cells of an Excel file as they are saved in it. Not with SheetJS, which reads a formula without a
 * saved result as 0 or as a blank cell, and has no limit on what comes out of the file.
 */

export interface Cell {
  /** A problem is what it has that is no text or number, such as "the error #REF!". */
  value: string | number | { problem: string };
  isFormula: boolean;
}

/** Cells by their column, from 1. A cell without a value, or with empty text, is missing. */
export type CellRow = Map<number, Cell>;

/** Rows by their number, from 1, in order. A row without cells may be missing. */
export type CellSheet = Map<number, CellRow>;

const problem = (text: string) => ({ problem: text });

export const isProblem = (value: Cell['value'] | undefined): value is { problem: string } =>
  typeof value === 'object';

/** As in "AB12". */
export function addressOf(row: number, column: number): string {
  let letters = '';
  for (let rest = column; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    letters = String.fromCharCode(65 + ((rest - 1) % 26)) + letters;
  }
  return letters + row;
}

function positionOf(address: string) {
  const match = /^([A-Z]{1,3})(\d{1,7})$/.exec(address);
  if (!match) throw new DamagedFile(`${address} is no cell`);
  const column = [...match[1]].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);
  return { row: Number(match[2]), column };
}

/** Whatever the namespace, as that differs between programs. */
const childrenOf = (parent: Element, name: string) =>
  [...parent.children].filter(({ localName }) => localName === name);

const childOf = (parent: Element, name: string): Element | undefined => childrenOf(parent, name)[0];

function parseXml(xml: string, rootName: string): Element {
  // Excel writes none, and entities in one could expand to an enormous text.
  if (xml.includes('<!DOCTYPE')) throw new DamagedFile('Unexpected document type');
  const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
  if (root?.localName !== rootName || childOf(root, 'parsererror')) {
    throw new DamagedFile(`No valid ${rootName}`);
  }
  return root;
}

/** Excel writes characters that XML can't hold as "_x000B_". PostgreSQL can't hold the null character. */
const unescapeText = (text: string) =>
  text
    .replaceAll(/_x([\dA-F]{4})_/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16)))
    .replaceAll('\0', '');

/** The text of a string item, which can be in parts that look different. */
function textOf(item: Element): string {
  const parts = [item, ...childrenOf(item, 'r')].flatMap((run) => childrenOf(run, 't'));
  return parts.map((part) => unescapeText(part.textContent)).join('');
}

/** The numbers of the formats that Excel itself has for dates and times, and for percentages. */
const isBuiltInDate = (id: number) =>
  (id >= 14 && id <= 22) ||
  (id >= 27 && id <= 36) ||
  (id >= 45 && id <= 47) ||
  (id >= 50 && id <= 58);
const isBuiltInPercent = (id: number) => id === 9 || id === 10;

/** What a number with this format is, if it is not an ordinary one. */
function describeFormat(id: number, code = ''): string | undefined {
  // Excel allows 255 characters.
  const short = code.slice(0, 300);
  // Without text in quotes, characters after a backslash, underscore or asterisk, and colors.
  const symbols = short.replaceAll(/"[^"]*"|[\\_*].|\[[^\]]*\]/g, '');
  if (isBuiltInDate(id) || /[dmyhs]/i.test(symbols) || /\[[hms]+\]/i.test(short)) {
    return 'a date or time';
  }
  return isBuiltInPercent(id) || symbols.includes('%') ? 'a percentage' : undefined;
}

interface Shared {
  strings: Element[];
  /** For each cell style, what its numbers are if they are not ordinary ones. */
  formats: (string | undefined)[];
}

function readFormats(styles: Element): Shared['formats'] {
  const codes = new Map(
    childrenOf(childOf(styles, 'numFmts') ?? styles, 'numFmt').map((format) => [
      Number(format.getAttribute('numFmtId')),
      format.getAttribute('formatCode') ?? '',
    ]),
  );
  return childrenOf(childOf(styles, 'cellXfs') ?? styles, 'xf').map((style) => {
    const id = Number(style.getAttribute('numFmtId'));
    return describeFormat(id, codes.get(id));
  });
}

function valueOf(cell: Element, { strings, formats }: Shared): Cell['value'] | undefined {
  const type = cell.getAttribute('t') ?? 'n';
  const inline = childOf(cell, 'is');
  if (type === 'inlineStr') return inline && textOf(inline);
  const result = childOf(cell, 'v');
  const saved = result?.textContent ?? '';
  // The result of a formula can also be empty text.
  const isEmptyText = result && type === 'str';
  if (childOf(cell, 'f') && !saved && !isEmptyText) {
    return problem('a formula without a saved result. Open the file in Excel, and save it there');
  }
  if (!saved) return undefined;
  switch (type) {
    case 's': {
      const item = strings[Number(saved)];
      if (!item) throw new DamagedFile('A text is missing');
      return textOf(item);
    }
    case 'str':
      return unescapeText(saved);
    case 'b':
      return problem(saved === '1' || saved === 'true' ? 'TRUE' : 'FALSE');
    case 'e':
      return problem(`the error ${saved}`);
    case 'd':
      return problem('a date or time');
    default: {
      const number = Number(saved);
      if (type !== 'n' || !Number.isFinite(number)) throw new DamagedFile(`${saved} is no number`);
      const special = formats[Number(cell.getAttribute('s'))];
      return special ? problem(special) : number;
    }
  }
}

function readCells(worksheet: Element, shared: Shared): CellSheet {
  const rows: [number, CellRow][] = [];
  let row = 0;
  for (const rowElement of childrenOf(childOf(worksheet, 'sheetData') ?? worksheet, 'row')) {
    row = Number(rowElement.getAttribute('r') ?? row + 1);
    if (!Number.isInteger(row)) throw new DamagedFile('A row has no number');
    const cells: CellRow = new Map();
    let column = 0;
    for (const cell of childrenOf(rowElement, 'c')) {
      const address = cell.getAttribute('r');
      column = address ? positionOf(address).column : column + 1;
      const value = valueOf(cell, shared);
      if (value !== undefined && value !== '') {
        cells.set(column, { value, isFormula: !!childOf(cell, 'f') });
      }
    }
    if (cells.size) rows.push([row, cells]);
  }
  return new Map(rows.sort(([a], [b]) => a - b));
}

interface Relation {
  id: string;
  type: string;
  path: string;
}

/** Which files belong to the one at the path. The empty path stands for the Excel file itself. */
async function relationsOf(zip: Unzip, path: string): Promise<Relation[]> {
  const folder = path.slice(0, path.lastIndexOf('/') + 1);
  const xml = await zip.text(`${folder}_rels/${path.slice(folder.length)}.rels`);
  return childrenOf(parseXml(xml, 'Relationships'), 'Relationship').map((relation) => ({
    id: relation.getAttribute('Id') ?? '',
    type: relation.getAttribute('Type')?.split('/').at(-1) ?? '',
    path: resolvePath(folder, relation.getAttribute('Target') ?? ''),
  }));
}

/** The target is from the folder, or from the top if it starts with a slash. */
function resolvePath(folder: string, target: string): string {
  const parts: string[] = [];
  for (const part of (target.startsWith('/') ? target : folder + target).split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

/** Opens an Excel file, to read only those sheets that are asked for, by name in any case. */
export async function openWorkbook(
  zip: Unzip,
): Promise<(name: string) => Promise<CellSheet | undefined>> {
  const top = await relationsOf(zip, '');
  const path = top.find(({ type }) => type === 'officeDocument')?.path;
  if (path === undefined) throw new DamagedFile('No workbook');
  const workbook = parseXml(await zip.text(path), 'workbook');
  const relations = await relationsOf(zip, path);
  const parse = async (type: string, root: string) => {
    const relation = relations.find((one) => one.type === type);
    return relation && zip.has(relation.path)
      ? parseXml(await zip.text(relation.path), root)
      : undefined;
  };
  const strings = await parse('sharedStrings', 'sst');
  const styles = await parse('styles', 'styleSheet');
  const shared: Shared = {
    strings: strings ? childrenOf(strings, 'si') : [],
    formats: styles ? readFormats(styles) : [],
  };
  const sheets = childrenOf(childOf(workbook, 'sheets') ?? workbook, 'sheet');
  return async (name) => {
    const sheet = sheets.find(
      (one) => one.getAttribute('name')?.trim().toLowerCase() === name.toLowerCase(),
    );
    if (!sheet) return undefined;
    const id = [...sheet.attributes].find(({ localName, prefix }) => prefix && localName === 'id');
    const relation = relations.find((one) => one.id === id?.value);
    if (!relation) throw new DamagedFile(`The sheet ${name} is missing`);
    return readCells(parseXml(await zip.text(relation.path), 'worksheet'), shared);
  };
}
