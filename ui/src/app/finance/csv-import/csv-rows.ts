export interface CsvRow {
  /** As a spreadsheet counts them: from 1, with empty rows. */
  number: number;
  fields: string[];
  /** As it is in the file. */
  text: string;
  /** Whether the quotes make sense, and so whether the fields can be relied on. */
  wellFormed: boolean;
}

/** From a quote that is never closed, everything after it would be one field. */
export class UnclosedQuote extends Error {
  constructor(readonly row: number) {
    super(`The quote in row ${row} is never closed`);
  }
}

/** Where the text goes on after a field without quotes, or after a closing quote. */
function endOfField(text: string, from: number): number {
  const end = /[,\r\n]/g;
  end.lastIndex = from;
  return end.exec(text)?.index ?? text.length;
}

/** The end of a quoted field, just after its closing quote, or -1 without one. Two quotes stand for one. */
function endOfQuotes(text: string, open: number): number {
  let quote = text.indexOf('"', open + 1);
  while (quote >= 0 && text[quote + 1] === '"') quote = text.indexOf('"', quote + 2);
  return quote < 0 ? -1 : quote + 1;
}

/** Splits comma-separated values into rows. */
export function splitCsv(text: string): CsvRow[] {
  const rows: CsvRow[] = [];
  let at = 0;
  while (at < text.length) {
    const start = at;
    const row = { number: rows.length + 1, fields: [] as string[], text: '', wellFormed: true };
    for (;;) {
      let end = endOfField(text, at);
      const field = text.slice(at, end);
      // Elsewhere in a field, a quote is an ordinary character, as in 5" pipe.
      if (field.trimStart().startsWith('"')) {
        const open = at + field.indexOf('"');
        const close = endOfQuotes(text, open);
        if (close < 0) throw new UnclosedQuote(row.number);
        end = endOfField(text, close);
        if (text.slice(close, end).trim()) row.wellFormed = false;
        row.fields.push(text.slice(open + 1, close - 1).replaceAll('""', '"'));
      } else {
        row.fields.push(field);
      }
      at = end;
      if (text[at] !== ',') break;
      at++;
    }
    row.text = text.slice(start, at);
    rows.push(row);
    at += text.startsWith('\r\n', at) ? 2 : 1;
  }
  return rows;
}
