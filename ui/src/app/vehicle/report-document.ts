import pdfMake from 'pdfmake/build/pdfmake';
import type { Content, TableCell } from 'pdfmake/interfaces';
import { formatCents, formatUnitCost, lineTotal, partsTotals, Total } from './money';
import { Part, ReportEntries, Service, Taxes, withoutEmptyRows } from './report-entries';

// Only `ReportPdf` may import this file, lazily: it brings in the PDF libraries.

// Every width is fixed, as pdfmake lets a long unbroken word push a `*` or `auto` column off the page.

/**
 * The lowest a section's title may start, in points from the top of the page. Leaves room above the
 * bottom margin for the title, the table's header and the first line of its first row.
 */
const LOWEST_SECTION_TITLE = 692;

const fontUrl = (path: string) => new URL(`fonts/${path}`, document.baseURI).href;

/** `YYYY-MM-DD` as `MM/DD/YYYY`. */
function formatDate(date: string): string {
  const [year, month, day] = date.split('-');
  return date && `${month}/${day}/${year}`;
}

/** One line for each value. A blank one keeps its line. */
const lines = (...values: string[]): Content[] => values.map((value) => value.trim() || ' ');

const right = (text: string) => ({ text, alignment: 'right' as const });

const heading = (text: string) => ({ text, bold: true, fillColor: '#f5f5f5' });

const numberHeading = (text: string) => ({ ...heading(text), ...right(text) });

const sectionTitle = (text: string): Content => ({
  text,
  fontSize: 12,
  bold: true,
  margin: [0, 0, 0, 8],
  headlineLevel: 1,
});

function servicesSection(services: Service[]): Content[] {
  if (!services.length) return [];
  return [
    sectionTitle('Services'),
    {
      table: {
        headerRows: 1,
        widths: ['50%', '50%'],
        body: [
          [heading('Service description'), heading('Notes')],
          ...services.map(({ description, notes }) => [description, notes]),
        ],
      },
      layout: 'lightHorizontalLines',
      margin: [0, 0, 0, 30],
    },
  ];
}

function partsSection(parts: Part[], taxes: Taxes): Content[] {
  if (!parts.length) return [];
  const totalRow = ({ label, cents }: Total): TableCell[] => [
    { text: label, colSpan: 4, alignment: 'right', bold: true },
    '',
    '',
    '',
    { ...right(formatCents(cents)), bold: true },
  ];
  return [
    sectionTitle('Parts'),
    {
      table: {
        headerRows: 1,
        widths: ['30%', '27%', '12%', '14%', '17%'],
        body: [
          [
            heading('Part name/detail'),
            heading('Notes'),
            numberHeading('Quantity'),
            numberHeading('Unit cost'),
            numberHeading('Line total'),
          ],
          ...parts.map((part) => [
            part.name,
            part.notes,
            right(part.quantity.trim()),
            right(formatUnitCost(part.unitCost)),
            right(formatCents(lineTotal(part))),
          ]),
          ...partsTotals(parts, taxes).map(totalRow),
        ],
      },
      layout: 'lightHorizontalLines',
      margin: [0, 0, 0, 30],
    },
  ];
}

export function createReportPdf(entries: ReportEntries): Promise<Blob> {
  const { maintenance, owner, vehicle, services, parts, taxes, signature } =
    withoutEmptyRows(entries);

  pdfMake.setFonts({
    Roboto: {
      normal: fontUrl('roboto/Roboto-Regular.ttf'),
      bold: fontUrl('roboto/Roboto-Medium.ttf'),
    },
    DancingScript: { normal: fontUrl('dancing-script/DancingScript.ttf') },
  });

  return pdfMake
    .createPdf({
      pageSize: 'LETTER',
      info: { title: 'Vehicle Maintenance Report' },
      defaultStyle: { font: 'Roboto', fontSize: 10 },
      pageBreakBefore: (node) =>
        node.headlineLevel === 1 && node.startPosition.top > LOWEST_SECTION_TITLE,
      content: [
        {
          text: 'Vehicle Maintenance Report',
          fontSize: 16,
          bold: true,
          alignment: 'center',
          margin: [0, 0, 0, 16],
        },
        {
          columns: [
            {
              width: '48%',
              stack: lines(owner.name, owner.address1, owner.address2, owner.phone, owner.email),
            },
            {
              width: '52%',
              alignment: 'right',
              stack: lines(
                formatDate(maintenance.date),
                vehicle.make,
                vehicle.model,
                vehicle.year,
                `Odometer: ${maintenance.odometer}`,
                `License plate: ${vehicle.licensePlate}`,
                `VIN: ${vehicle.vin}`,
              ),
            },
          ],
          margin: [0, 0, 0, 30],
        },
        ...servicesSection(services),
        ...partsSection(parts, taxes),
        {
          unbreakable: true,
          stack: [
            {
              text: `I, ${owner.name.trim() || '_'.repeat(30)}, attest that I performed the above maintenance on the date listed.`,
              margin: [0, 0, 0, 16],
            },
            {
              columns: [
                {
                  width: '75%',
                  text: [
                    'Signature: ',
                    { text: signature.text || ' ', font: 'DancingScript', fontSize: 18 },
                  ],
                },
                {
                  width: '25%',
                  // Level with the larger signature.
                  margin: [0, 6, 0, 0],
                  ...right(`Date: ${formatDate(signature.date)}`),
                },
              ],
            },
          ],
        },
      ],
    })
    .getBlob();
}
