import { expect, Page, test } from '@playwright/test';
import { getDocument, OPS, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { generate, LETTER } from './report.js';
import {
  animatedGif,
  animatedPng,
  image,
  jpgWithOrientation,
  pdf,
  pngWithOrientation,
  QUADRANTS,
  webpWithOrientation,
} from './sample-files.js';

const MEGABYTE = 1024 * 1024;

test.beforeEach(async ({ page }) => {
  await page.goto('/vehicle');
  await expect(page.getByRole('heading', { name: 'Attachments' })).toBeVisible();
});

/** Picks files. Their type is left out, as their content is what counts. */
async function attach(page: Page, files: Record<string, Buffer>) {
  await page
    .getByLabel('Choose files')
    .setInputFiles(Object.entries(files).map(([name, buffer]) => ({ name, mimeType: '', buffer })));
}

const listed = (page: Page) =>
  page.getByRole('list', { name: 'Attachments' }).getByRole('listitem');

/** Generates the Report with one more Attachment, and gives the pages that came from it. */
async function attachedPages(page: Page, file: Buffer) {
  await attach(page, { sample: file });
  await expect(listed(page)).toHaveCount(1);
  const { pages, report } = await generate(page);
  await page.getByRole('button', { name: 'Remove sample' }).click();
  await expect(listed(page)).toHaveCount(0);
  return { pages: pages.slice(1), report };
}

/** Draws the page as a viewer would. Gives the color at a point, in fractions from the top left. */
async function render(pdf: PDFDocumentProxy, number: number) {
  const pdfPage = await pdf.getPage(number);
  const viewport = pdfPage.getViewport({ scale: 1 });
  // Its type is not declared.
  const factory = pdf.canvasFactory as {
    create(
      width: number,
      height: number,
    ): {
      canvas: HTMLCanvasElement;
      context: CanvasRenderingContext2D;
    };
  };
  const { canvas, context } = factory.create(viewport.width, viewport.height);
  await pdfPage.render({ canvas, viewport }).promise;
  return (x: number, y: number): string => {
    const at = [Math.floor(x * viewport.width), Math.floor(y * viewport.height)] as const;
    return colorName([...context.getImageData(...at, 1, 1).data]);
  };
}

/** The nearest color of those used here, as JPG changes them a little. */
function colorName([red, green, blue]: number[]): string {
  const colors: Record<string, number[]> = {
    red: [255, 0, 0],
    green: [0, 128, 0],
    blue: [0, 0, 255],
    yellow: [255, 255, 0],
    white: [255, 255, 255],
    black: [0, 0, 0],
  };
  const distance = (name: string) =>
    Math.hypot(...[red, green, blue].map((value, i) => value - colors[name][i]));
  return Object.keys(colors).sort((a, b) => distance(a) - distance(b))[0];
}

const imagesOn = async (pdfPage: PDFPageProxy) => {
  const { fnArray, argsArray } = await pdfPage.getOperatorList();
  return argsArray
    .filter((_, i) => fnArray[i] === OPS.paintImageXObject)
    .map(([, width, height]) => ({ width, height }));
};

test('adds Attachments after the Report, in order', async ({ page }) => {
  await attach(page, {
    'first.pdf': pdf([
      { content: 'BT /F1 12 Tf 50 700 Td (First, page 1) Tj ET' },
      { content: 'BT /F1 12 Tf 50 700 Td (First, page 2) Tj ET' },
    ]),
    'photo.jpg': await image(page, 'jpeg'),
  });
  await expect(listed(page)).toHaveCount(2);
  await attach(page, {
    'last.pdf': pdf([{ content: 'BT /F1 12 Tf 50 700 Td (Last) Tj ET' }]),
  });
  await expect(listed(page)).toContainText(['first.pdf', 'photo.jpg', 'last.pdf']);

  const { pages } = await generate(page);

  expect(pages.map(({ lines }) => lines[0])).toEqual([
    'Vehicle Maintenance Report',
    'First, page 1',
    'First, page 2',
    '',
    'Last',
  ]);
  for (const { size } of pages) expect(size).toEqual(LETTER);
});

test('gives each image a page, centered within margins', async ({ page }) => {
  const [jpg, png, webp] = [
    await image(page, 'jpeg'),
    await image(page, 'png'),
    await image(page, 'webp'),
  ];
  for (const file of [jpg, png, webp]) {
    const { pages, report } = await attachedPages(page, file);
    expect(pages).toHaveLength(1);
    expect(pages[0].size).toEqual(LETTER);
    // Every pixel is kept.
    expect(await imagesOn(pages[0].pdfPage)).toEqual([{ width: 160, height: 80 }]);
    // 540 by 270 points, as the margins are 36.
    const color = await render(report, 2);
    const [left, right] = [38 / 612, 574 / 612];
    const [top, bottom] = [263 / 792, 529 / 792];
    expect([
      color(left, top),
      color(right, top),
      color(left, bottom),
      color(right, bottom),
    ]).toEqual(QUADRANTS);
    expect([color(34 / 612, 0.45), color(578 / 612, 0.45)]).toEqual(['white', 'white']);
    expect([color(0.4, 259 / 792), color(0.4, 533 / 792)]).toEqual(['white', 'white']);
  }
});

test('uses the first frame of an animation', async ({ page }) => {
  const still = await image(page, 'png', Array(4).fill('red'));
  const other = await image(page, 'png', Array(4).fill('blue'));
  for (const file of [animatedGif, animatedPng(still, other)]) {
    const { pages, report } = await attachedPages(page, file);
    expect(pages).toHaveLength(1);
    expect((await render(report, 2))(0.5, 0.5)).toBe('red');
  }
});

test('shows images the right way up', async ({ page }) => {
  test.slow();
  const [jpg, png, webp] = [
    await image(page, 'jpeg'),
    await image(page, 'png'),
    await image(page, 'webp'),
  ];
  const seen = new Set<string>();
  for (const orientation of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const turnedJpg = jpgWithOrientation(jpg, orientation, orientation % 2 === 0);
    // How the browser shows it, which follows the orientation.
    const shown = await page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes]));
      const { width, height } = bitmap;
      const context = new OffscreenCanvas(width, height).getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      const colors = [0.25, 0.75].flatMap((y) =>
        [0.25, 0.75].map((x) => [...context.getImageData(x * width, y * height, 1, 1).data]),
      );
      return { portrait: height > width, colors };
    }, turnedJpg.toString('base64'));
    const expected = shown.colors.map(colorName);
    seen.add(expected.join());

    for (const file of [
      turnedJpg,
      pngWithOrientation(png, orientation),
      webpWithOrientation(webp, orientation),
    ]) {
      const { report } = await attachedPages(page, file);
      const color = await render(report, 2);
      // Within the image, which is 360 by 720 points or 540 by 270.
      const [x, y] = shown.portrait ? [0.15, 0.2] : [0.2, 0.1];
      expect([
        color(0.5 - x, 0.5 - y),
        color(0.5 + x, 0.5 - y),
        color(0.5 - x, 0.5 + y),
        color(0.5 + x, 0.5 + y),
      ]).toEqual(expected);
      // Only a tall image reaches this far up.
      expect(color(0.4, 0.1) === 'white').toBe(!shown.portrait);
    }
  }
  // Or the browser ignored the orientation too.
  expect(seen.size).toBe(8);
});

type Edges = [left: number, bottom: number, right: number, top: number];

const box = (name: string, edges: Edges) => `/${name} [${edges.join(' ')}]`;

/** Fills the quarters of an area with red, green, blue and yellow, in reading order. */
function quadrants([left, bottom, right, top]: Edges): string {
  const [width, height] = [(right - left) / 2, (top - bottom) / 2];
  const fill = (color: string, x: number, y: number) =>
    `${color} rg ${x} ${y} ${width} ${height} re f`;
  return [
    fill('1 0 0', left, bottom + height),
    fill('0 0.5 0', left + width, bottom + height),
    fill('0 0 1', left, bottom),
    fill('1 1 0', left + width, bottom),
  ].join('\n');
}

test('scales only PDF pages that are too large, by how they are displayed', async ({ page }) => {
  const media = (...edges: Edges) => box('MediaBox', edges);
  const crop = (...edges: Edges) => box('CropBox', edges);
  const landscapeLetter = [612, 612 * (612 / 792)] as const;
  type Case = [attributes: string, visible: Edges, width: number, height: number];
  const own: Case[] = [
    // These fit, so they stay as they are.
    [media(0, 0, 612, 792), [0, 0, 612, 792], 612, 792],
    [media(0, 0, 200, 300), [0, 0, 200, 300], 200, 300],
    [media(-100, 50, 512, 842), [-100, 50, 512, 842], 612, 792],
    [`${media(0, 0, 792, 612)} /Rotate 90`, [0, 0, 792, 612], 612, 792],
    [`${media(0, 0, 792, 612)} /Rotate -90`, [0, 0, 792, 612], 612, 792],
    [media(0, 0, 2000, 2000) + crop(500, 500, 900, 1200), [500, 500, 900, 1200], 400, 700],
    [`${media(0, 0, 306, 396)} /UserUnit 2`, [0, 0, 306, 396], 612, 792],
    // Too wide or too tall.
    [media(0, 0, 792, 612), [0, 0, 792, 612], ...landscapeLetter],
    [media(0, 0, 1224, 1584), [0, 0, 1224, 1584], 612, 792],
    [media(0, 0, 300, 1584), [0, 0, 300, 1584], 150, 792],
    [media(1224, 1584, 0, 0), [0, 0, 1224, 1584], 612, 792],
    [media(1000, -500, 2224, 1084), [1000, -500, 2224, 1084], 612, 792],
    [`${media(0, 0, 612, 792)} /Rotate 90`, [0, 0, 612, 792], ...landscapeLetter],
    [`${media(0, 0, 612, 792)} /Rotate 270`, [0, 0, 612, 792], ...landscapeLetter],
    [`${media(0, 0, 1224, 1584)} /Rotate 180`, [0, 0, 1224, 1584], 612, 792],
    [media(0, 0, 2000, 2000) + crop(100, 100, 1324, 1684), [100, 100, 1324, 1684], 612, 792],
    // Outside the media box a crop box does not show.
    [media(0, 0, 1224, 1584) + crop(-500, -500, 3000, 3000), [0, 0, 1224, 1584], 612, 792],
    [`${media(0, 0, 612, 792)} /UserUnit 2`, [0, 0, 612, 792], 612, 792],
  ];
  // 800 by 400 shows, on its side.
  const inherited = `${media(0, 0, 1000, 1000)} ${crop(100, 100, 900, 500)} /Rotate 90`;
  const inheriting: Case[] = [
    ['', [100, 100, 900, 500], 396, 792],
    ['/Rotate 0', [100, 100, 900, 500], 612, 306],
  ];
  for (const [cases, options] of [
    [own, {}],
    [inheriting, { inherited }],
  ] as const) {
    const file = pdf(
      cases.map(([attributes, visible]) => ({ attributes, content: quadrants(visible) })),
      options,
    );
    const { pages, report } = await attachedPages(page, file);
    const original = await getDocument({ data: new Uint8Array(file) }).promise;

    expect(pages).toHaveLength(cases.length);
    for (const [i, [attributes, , width, height]] of cases.entries()) {
      expect(pages[i].size.width, attributes).toBeCloseTo(width, 1);
      expect(pages[i].size.height, attributes).toBeCloseTo(height, 1);
      const [before, after] = [await render(original, i + 1), await render(report, i + 2)];
      for (const [x, y] of [
        [0.02, 0.02],
        [0.98, 0.02],
        [0.02, 0.98],
        [0.98, 0.98],
        [0.48, 0.48],
        [0.52, 0.52],
      ]) {
        expect(after(x, y), attributes).toBe(before(x, y));
        expect(after(x, y), attributes).not.toBe('white');
      }
    }
  }
});

test('keeps the detail of scaled PDF pages', async ({ page }) => {
  const { pages, report } = await attachedPages(
    page,
    pdf(
      [
        { content: 'BT /F1 24 Tf 100 1000 Td (Still text) Tj ET' },
        // Shaded from red on the left to blue on the right.
        {
          attributes: '/Resources << /Pattern << /P1 10 0 R >> >>',
          content: '/Pattern cs /P1 scn 0 0 1224 1584 re f',
        },
        // Without any content.
        { attributes: '/Contents null' },
      ],
      {
        inherited: '/MediaBox [0 0 1224 1584]',
        objects: [
          '<< /PatternType 2 /Shading << /ShadingType 2 /ColorSpace /DeviceRGB ' +
            '/Coords [0 0 1224 0] /Function << /FunctionType 2 /Domain [0 1] ' +
            '/C0 [1 0 0] /C1 [0 0 1] /N 1 >> >> >>',
        ],
      },
    ),
  );

  expect(pages.map(({ size }) => size)).toEqual([LETTER, LETTER, LETTER]);
  expect(pages[0].lines).toContain('Still text');
  const [text] = (await pages[0].pdfPage.getTextContent()).items;
  // The size and position are halved.
  expect('transform' in text && text.transform).toEqual([12, 0, 0, 12, 50, 500]);
  for (const { pdfPage } of pages) expect(await imagesOn(pdfPage)).toEqual([]);
  const color = await render(report, 3);
  expect([color(0.02, 0.5), color(0.98, 0.5)]).toEqual(['red', 'blue']);
});

test('keeps links on PDF pages, in place', async ({ page }) => {
  const link = (action: string) =>
    `<< /Type /Annot /Subtype /Link /Rect [100 200 300 400] /Border [0 0 0] ${action} >>`;
  const { pages, report } = await attachedPages(
    page,
    pdf([{ attributes: '/Annots [10 0 R 11 0 R]' }, {}], {
      inherited: '/MediaBox [0 0 1224 1584]',
      objects: [link('/A << /S /URI /URI (https://example.com/) >>'), link('/Dest [102 0 R /Fit]')],
    }),
  );

  const links = await pages[0].pdfPage.getAnnotations();
  expect(links).toMatchObject([
    { url: 'https://example.com/', rect: [50, 100, 150, 200] },
    { dest: [{}, { name: 'Fit' }], rect: [50, 100, 150, 200] },
  ]);
  // The Report's own page comes first.
  expect(await report.getPageIndex(links[1].dest[0])).toBe(2);
});

test('keeps hidden layers of PDFs hidden', async ({ page }) => {
  const halves =
    '/OC /Left BDC 1 0 0 rg 0 0 306 792 re f EMC /OC /Right BDC 0 0 1 rg 306 0 306 792 re f EMC';
  const layered = (settings: string, mediaBox = '[0 0 612 792]') =>
    pdf([{ content: halves }], {
      inherited:
        `/MediaBox ${mediaBox} /Resources ` + '<< /Properties << /Left 10 0 R /Right 11 0 R >> >>',
      catalog: `/OCProperties << /OCGs [10 0 R 11 0 R] /D << ${settings} >> >>`,
      objects: ['<< /Type /OCG /Name (Left) >>', '<< /Type /OCG /Name (Right) >>'],
    });
  await attach(page, {
    'left off.pdf': layered('/OFF [10 0 R] /Order [10 0 R 11 0 R]'),
    'only left on.pdf': layered('/BaseState /OFF /ON [10 0 R]'),
    'no layers.pdf': pdf([{ content: '0 0 1 rg 0 0 612 792 re f' }]),
    // Scaled down.
    'right off.pdf': layered('/OFF [11 0 R]', '[0 0 612 1584]'),
    'all on.pdf': layered(''),
  });
  await expect(listed(page)).toHaveCount(5);

  const { report } = await generate(page);

  const colors = [];
  for (let number = 2; number <= 6; number++) {
    const color = await render(report, number);
    // The scaled page is half as wide, and its lower half is filled.
    colors.push([color(0.25, 0.75), color(0.75, 0.75)]);
  }
  expect(colors).toEqual([
    ['white', 'blue'],
    ['red', 'white'],
    ['blue', 'blue'],
    ['red', 'white'],
    ['red', 'blue'],
  ]);
});

test('draws form entries that the PDF leaves to the viewer', async ({ page }) => {
  const form = (value: string) =>
    pdf([{ attributes: '/Annots [10 0 R 11 0 R]' }], {
      catalog:
        '/AcroForm << /NeedAppearances true /Fields [10 0 R 11 0 R] /DA (/F1 0 Tf 0 g) ' +
        '/DR << /Font << /F1 3 0 R >> >> >>',
      objects: [
        `<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V ${value} /F 4 /P 100 0 R ` +
          '/Rect [100 600 400 640] >>',
        '<< /Type /Annot /Subtype /Widget /FT /Tx /T (blank) /F 4 /Rect [100 500 400 540] >>',
      ],
    });
  const { pages } = await attachedPages(page, form('(Filled in)'));
  const { fnArray, argsArray } = await pages[0].pdfPage.getOperatorList();
  const drawn = argsArray
    .filter((_, i) => fnArray[i] === OPS.showText)
    .map(([glyphs]) => glyphs.map((glyph: { unicode?: string }) => glyph.unicode ?? '').join(''));
  expect(drawn.join('')).toContain('Filled in');

  // Letters that the PDF library's font does not have.
  await attach(page, { 'other letters.pdf': form('<FEFF0416>') });
  await page.getByRole('button', { name: 'Generate Report' }).click();
  await expect(page.getByRole('alert').locator('strong')).toHaveText(['other letters.pdf']);
});

test('keeps the look of form entries, unless it does not show their value', async ({ page }) => {
  const look = (content: string) =>
    `<< /Type /XObject /Subtype /Form /BBox [0 0 100 100] /Resources << /Font << /F1 3 0 R >> >> ` +
    `/Length ${content.length} >>\nstream\n${content}\nendstream`;
  // From the bottom of the page up, 100 points each.
  const widget = (row: number, rest: string) =>
    `<< /Type /Annot /Subtype /Widget /F 4 /Rect [0 ${row * 100} 100 ${row * 100 + 100}] ${rest} >>`;
  const RED = 20;
  const BLANK = 21;
  const TEXT = 22;
  const file = pdf(
    [
      {
        attributes: `/Annots [${[10, 11, 13, 14, 15, 16, 17, 18].map((n) => `${n} 0 R`).join(' ')}]`,
      },
    ],
    {
      // 97 does not exist.
      catalog:
        '/AcroForm << /NeedAppearances true /DA (/F1 20 Tf 0 g) ' +
        '/Fields [97 0 R 10 0 R 11 0 R 12 0 R 15 0 R 16 0 R 17 0 R 19 0 R] >>',
      objects: [
        // Check boxes, of which only the ticked look is stored.
        widget(0, `/FT /Btn /T (unticked) /V /Off /AS /Off /AP << /N << /Yes ${RED} 0 R >> >>`),
        widget(1, `/FT /Btn /T (ticked) /V /Yes /AS /Yes /AP << /N << /Yes ${RED} 0 R >> >>`),
        // Radio buttons.
        '<< /FT /Btn /Ff 32768 /T (radio) /V /a /Kids [13 0 R 14 0 R 97 0 R] >>',
        widget(2, `/Parent 12 0 R /AS /a /AP << /N << /a ${RED} 0 R >> >>`),
        widget(3, `/Parent 12 0 R /AS /Off /AP << /N << /b ${RED} 0 R >> >>`),
        // Text whose stored look is out of date.
        widget(4, `/FT /Tx /T (old) /V (Redrawn) /AP << /N ${BLANK} 0 R >>`),
        // Letters that the PDF library can't draw, with a good look.
        widget(5, `/FT /Tx /T (other) /V <FEFF0416> /AP << /N ${TEXT} 0 R >>`),
        // No type.
        widget(6, `/T (untyped) /V (x) /AP << /N ${RED} 0 R >>`),
        // In a group.
        widget(7, '/Parent 19 0 R /FT /Tx /T (name) /V (Grouped)'),
        '<< /T (group) /Kids [18 0 R 97 0 R] >>',
        look('1 0 0 rg 0 0 100 100 re f'),
        look('/Tx BMC EMC'),
        look('0 0 1 rg 0 0 100 100 re f BT /F1 20 Tf 1 g 5 40 Td (Kept) Tj ET'),
      ],
    },
  );

  const { pages, report } = await attachedPages(page, file);

  const color = await render(report, 2);
  const corners = Array.from({ length: 7 }, (_, row) => color(5 / 612, (787 - row * 100) / 792));
  expect(corners).toEqual(['white', 'red', 'red', 'white', 'white', 'blue', 'red']);
  const { fnArray, argsArray } = await pages[0].pdfPage.getOperatorList();
  const texts = argsArray
    .filter((_, i) => fnArray[i] === OPS.showText)
    .map(([glyphs]) => glyphs.map((glyph: { unicode?: string }) => glyph.unicode ?? '').join(''));
  expect(texts).toEqual(['Redrawn', 'Kept', 'Grouped']);
});

test('shows a ticked box without a stored look', async ({ page }) => {
  const { report } = await attachedPages(
    page,
    pdf([{ attributes: '/Annots [10 0 R]' }], {
      catalog: '/AcroForm << /NeedAppearances true /Fields [10 0 R] >>',
      objects: [
        '<< /Type /Annot /Subtype /Widget /F 4 /Rect [0 692 100 792] /FT /Btn /T (a) /V /Yes /AS /Yes >>',
      ],
    }),
  );
  const color = await render(report, 2);
  const seen = new Set<string>();
  for (let x = 1; x < 100; x += 3)
    for (let y = 1; y < 100; y += 3) seen.add(color(x / 612, y / 792));
  expect([...seen]).toContain('black');
});

test('accepts damage that no page needs', async ({ page }) => {
  for (const mediaBox of ['[0 0 612 792]', '[0 0 1224 1584]']) {
    const { pages } = await attachedPages(
      page,
      pdf(
        [
          {
            content: 'BT /F1 12 Tf 50 700 Td (Good) Tj ET',
            attributes: '/Contents [101 0 R 99 0 R]',
          },
        ],
        {
          inherited: `/MediaBox ${mediaBox}`,
          objects: ['<< /Broken'],
        },
      ),
    );
    expect(pages).toHaveLength(1);
    expect(pages[0].size).toEqual(LETTER);
    expect(pages[0].lines).toContain('Good');
  }
});

test('shows keyboard focus on the file picker', async ({ page }) => {
  const picker = page.getByLabel('Choose files');
  await page.getByLabel('Signature date', { exact: true }).focus();
  for (let i = 0; i < 6; i++) {
    if (await picker.evaluate((input) => input === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(picker).toBeFocused();
  const button = page.locator('.file-cta');
  await expect(button).toHaveCSS('outline-style', 'solid');
  // Or it would cut off the outline.
  await expect(page.locator('.file-label')).toHaveCSS('overflow', 'visible');
});

test('names the Attachments that can not be read, and downloads once they are removed', async ({
  page,
}) => {
  test.slow();
  let downloads = 0;
  page.on('download', () => downloads++);
  const good = pdf([{ content: 'BT /F1 12 Tf 50 700 Td (Good) Tj ET' }]);
  const [jpg, png] = [await image(page, 'jpeg'), await image(page, 'png')];
  const locked = pdf([{}], { password: 'secret' });
  // Or it would only test a broken file.
  await expect(getDocument({ data: new Uint8Array(locked) }).promise).rejects.toThrow(
    'No password given',
  );
  const restricted = pdf([{}], { password: '' });
  expect((await getDocument({ data: new Uint8Array(restricted) }).promise).numPages).toBe(1);

  const bad = {
    'locked.pdf': locked,
    'restricted.pdf': restricted,
    'only the header.pdf': Buffer.from('%PDF-1.7\n'),
    'cut off.pdf': good.subarray(0, good.indexOf('xref')),
    'no pages.pdf': pdf([]),
    'missing page.pdf': Buffer.from(
      good.toString('latin1').replace('100 0 obj', '900 0 obj'),
      'latin1',
    ),
    'missing text.pdf': Buffer.from(
      good.toString('latin1').replace('101 0 obj', '901 0 obj'),
      'latin1',
    ),
    'damaged resources.pdf': pdf([{ attributes: '/Resources 10 0 R' }], {
      objects: ['<< /Broken'],
    }),
    'lost objects.pdf': pdf([{}], {
      objects: ['<< /Type /ObjStm /N 1 /First 4 /Length 3 >>\nstream\nabc\nendstream'],
    }),
    // The damaged object takes the next one, which the page uses, with it.
    'swallowed object.pdf': Buffer.from(
      pdf([{ attributes: '/Resources << /XObject << /X 11 0 R >> >>' }], {
        objects: ['<< /Broken', '<< /Length 0 >>\nstream\n\nendstream'],
      })
        .toString('latin1')
        .replace('/Broken\nendobj', '/Broken'),
      'latin1',
    ),
    'missing parts.pdf': pdf([{ attributes: '/Contents [98 0 R 99 0 R]' }]),
    'only the start.jpg': jpg.subarray(0, 20),
    'half.jpg': jpg.subarray(0, jpg.length / 2),
    'half.png': png.subarray(0, png.length / 2),
    'only the start.webp': (await image(page, 'webp')).subarray(0, 40),
    'only the start.gif': animatedGif.subarray(0, 20),
  };
  await attach(page, { 'good.pdf': good, ...bad, 'also good.pdf': good });
  await expect(listed(page)).toHaveCount(2 + Object.keys(bad).length);
  await page.getByRole('button', { name: 'Generate Report' }).click();

  const error = page.getByRole('alert');
  await expect(error).toContainText('Could not generate the Report');
  await expect(error.locator('strong')).toHaveText(Object.keys(bad));
  await expect(page.getByText('Check your connection')).toBeHidden();

  for (const name of Object.keys(bad)) {
    expect(downloads).toBe(0);
    await page.getByRole('button', { name: `Remove ${name}` }).click();
  }
  await expect(error).toBeHidden();
  const { pages } = await generate(page);
  expect(pages).toHaveLength(3);
  expect(pages[1].lines).toContain('Good');
  expect(pages[2].lines).toContain('Good');
});

test('takes dropped files, and never opens one in place of the page', async ({ page }) => {
  const drag = async (selector: string) =>
    page.evaluate((selector) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['%PDF-1.7'], 'dropped.pdf'));
      const prevented = ['dragover', 'drop'].map((type) => {
        const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer });
        document.querySelector(selector)!.dispatchEvent(event);
        return event.defaultPrevented;
      });
      return prevented;
    }, selector);

  expect(await drag('h1')).toEqual([true, true]);
  expect(await drag('.drop-area')).toEqual([true, true]);
  await expect(listed(page)).toHaveText([/dropped\.pdf/]);
});

test('takes files of up to 10 MB', async ({ page }) => {
  const padded = (spaces: number) => pdf([{ content: ' '.repeat(spaces) }]);
  const almost = 10 * MEGABYTE - 2000;
  const largest = padded(almost + 10 * MEGABYTE - padded(almost).length);
  expect(largest).toHaveLength(10 * MEGABYTE);
  await attach(page, { 'largest.pdf': largest });
  await attach(page, { 'too large.pdf': Buffer.concat([largest, Buffer.from('\n')]) });
  await expect(page.getByRole('alert')).toHaveText(
    '“too large.pdf” was not added: it is over 10 MB.',
  );
  expect((await generate(page)).pages).toHaveLength(2);
});

test('works from the keyboard', async ({ page }) => {
  await attach(page, { 'one.pdf': pdf([{}]), 'two.pdf': pdf([{}]) });
  const picker = page.getByLabel('Choose files');
  await picker.focus();
  const choosing = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await choosing;

  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Remove one.pdf' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Remove two.pdf' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(picker).toBeFocused();
});
