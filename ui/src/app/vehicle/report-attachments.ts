import {
  concatTransformationMatrix,
  drawObject,
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFHeader,
  PDFImage,
  PDFInvalidObject,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFObject,
  PDFObjectCopier,
  PDFPage,
  PDFPageLeaf,
  PDFPageTree,
  PDFRef,
  popGraphicsState,
  pushGraphicsState,
  scale,
} from 'pdf-lib';
import { AttachmentKind, kindOf, UnreadableAttachments } from './attachment-file';
import { Orientation, orientationOf } from './image-orientation';

// Only `ReportPdf` may import this file, lazily: it brings in a PDF library.

/** The Report's page, US Letter, in points. */
const PAGE = { width: 612, height: 792 };
const IMAGE_MARGIN = 36;

/** Places an image, a unit square to PDF, on the unit square so that it is the right way up. */
const ORIENTATION_MATRIX: Record<
  Orientation,
  [a: number, b: number, c: number, d: number, e: number, f: number]
> = {
  1: [1, 0, 0, 1, 0, 0],
  2: [-1, 0, 0, 1, 1, 0],
  3: [-1, 0, 0, -1, 1, 1],
  4: [1, 0, 0, -1, 0, 1],
  5: [0, -1, -1, 0, 1, 1],
  6: [0, -1, 1, 0, 0, 1],
  7: [0, 1, 1, 0, 0, 0],
  8: [0, 1, -1, 0, 1, 0],
};

async function convertToPng(bitmap: ImageBitmap): Promise<ArrayBuffer> {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('The browser could not convert the image');
  return png.arrayBuffer();
}

async function embedImage(
  report: PDFDocument,
  kind: Exclude<AttachmentKind, 'pdf'>,
  file: ArrayBuffer,
): Promise<{ image: PDFImage; orientation: Orientation }> {
  // Browsers don't agree on whether to turn a WEBP.
  const webpOrientation = kind === 'webp' ? orientationOf(kind, file, { clear: true }) : 1;
  // Fails for a damaged image, which the PDF library would let through.
  const bitmap = await createImageBitmap(new Blob([file]));
  try {
    if (kind === 'jpg' || kind === 'png') {
      try {
        const image = await (kind === 'jpg' ? report.embedJpg(file) : report.embedPng(file));
        return { image, orientation: orientationOf(kind, file) };
      } catch (error) {
        // Such as an animated PNG. The browser can read it, so it can be converted.
        console.warn(error);
      }
    }
    // The browser has already turned any other kind. Of an animation it takes the first frame.
    const image = await report.embedPng(await convertToPng(bitmap));
    return { image, orientation: webpOrientation };
  } finally {
    bitmap.close();
  }
}

async function appendImage(
  report: PDFDocument,
  kind: Exclude<AttachmentKind, 'pdf'>,
  file: ArrayBuffer,
) {
  const { image, orientation } = await embedImage(report, kind, file);
  const onItsSide = orientation >= 5;
  const imageWidth = onItsSide ? image.height : image.width;
  const imageHeight = onItsSide ? image.width : image.height;
  const factor = Math.min(
    (PAGE.width - 2 * IMAGE_MARGIN) / imageWidth,
    (PAGE.height - 2 * IMAGE_MARGIN) / imageHeight,
  );
  const width = imageWidth * factor;
  const height = imageHeight * factor;

  const page = report.addPage([PAGE.width, PAGE.height]);
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(
      width,
      0,
      0,
      height,
      (PAGE.width - width) / 2,
      (PAGE.height - height) / 2,
    ),
    concatTransformationMatrix(...ORIENTATION_MATRIX[orientation]),
    drawObject(page.node.newXObject('Image', image.ref)),
    popGraphicsState(),
  );
}

/** Its corners can be given in any order. */
function readBox(box: PDFArray) {
  const [x1, y1, x2, y2] = [0, 1, 2, 3].map((i) => box.lookup(i, PDFNumber).asNumber());
  return {
    left: Math.min(x1, x2),
    bottom: Math.min(y1, y2),
    right: Math.max(x1, x2),
    top: Math.max(y1, y2),
  };
}

/** The part of the page that viewers show, before rotation. */
function visibleSize(page: PDFPageLeaf) {
  const media = readBox(page.MediaBox());
  const cropBox = page.CropBox();
  const crop = cropBox ? readBox(cropBox) : media;
  const width = Math.min(media.right, crop.right) - Math.max(media.left, crop.left);
  const height = Math.min(media.top, crop.top) - Math.max(media.bottom, crop.bottom);
  return width > 0 && height > 0
    ? { width, height }
    : { width: media.right - media.left, height: media.top - media.bottom };
}

/** Scales a page down to fit the Report's page, if it is wider or taller. Its content stays as it is. */
async function fitPage(report: PDFDocument, page: PDFPage) {
  const { node } = page;
  const { context } = report;
  const userUnit = PDFName.of('UserUnit');
  // Points for each of the page's units.
  const unit = node.lookupMaybe(userUnit, PDFNumber)?.asNumber() ?? 1;
  const visible = visibleSize(node);
  const onItsSide = Math.round((node.Rotate()?.asNumber() ?? 0) / 90) % 2 !== 0;
  const width = (onItsSide ? visible.height : visible.width) * unit;
  const height = (onItsSide ? visible.width : visible.height) * unit;
  const fit = Math.min(PAGE.width / width, PAGE.height / height);
  // Sizes are rarely exact: too large by less than this can't be seen.
  if (fit > 0.9999) return;

  const factor = fit * unit;
  if (node.Contents()) {
    // Wrapped as one object, as patterns ignore a scale set within the page itself.
    const content = await report.embedPage(page, readBox(node.MediaBox()), [1, 0, 0, 1, 0, 0]);
    await content.embed();
    const name = 'Page';
    const draw = [pushGraphicsState(), scale(factor, factor), drawObject(name), popGraphicsState()];
    node.set(PDFName.Contents, context.register(context.contentStream(draw)));
    node.set(PDFName.Resources, context.obj({ XObject: { [name]: content.ref } }));
  }
  for (const box of ['MediaBox', 'CropBox', 'BleedBox', 'TrimBox', 'ArtBox']) {
    const array = node.lookupMaybe(PDFName.of(box), PDFArray);
    if (!array) continue;
    const { left, bottom, right, top } = readBox(array);
    // A new one, as pages can share theirs.
    node.set(PDFName.of(box), context.obj([left, bottom, right, top].map((edge) => edge * factor)));
  }
  page.scaleAnnotations(factor, factor);
  node.delete(userUnit);
}

/** Where the text last starts, or -1. */
function lastIndexOf(bytes: Uint8Array, text: string): number {
  const codes = [...text].map((character) => character.charCodeAt(0));
  let start = bytes.length - codes.length;
  while (start >= 0 && !codes.every((code, i) => bytes[start + i] === code)) start--;
  return Math.max(start, -1);
}

/** A whole PDF ends with where to find its objects. The PDF library reads a cut off one regardless. */
function isCutOff(file: ArrayBuffer): boolean {
  const bytes = new Uint8Array(file);
  return lastIndexOf(bytes, 'startxref') < lastIndexOf(bytes, 'endobj');
}

/** Whether objects were lost because the stream holding them can't be read. */
function hasLostObjects(pdf: PDFDocument): boolean {
  return pdf.context.enumerateIndirectObjects().some(([, object]) => {
    if (!(object instanceof PDFInvalidObject)) return false;
    const bytes = new Uint8Array(object.sizeInBytes());
    object.copyBytesInto(bytes, 0);
    return ['/ObjStm', '/XRef'].some((type) => lastIndexOf(bytes, type) >= 0);
  });
}

/** A page's content can be in several parts. Viewers skip a missing one, unless it is all there is. */
function skipMissingContent(page: PDFPageLeaf) {
  if (!page.has(PDFName.Contents)) return;
  const contents = page.Contents();
  if (!contents) throw new Error("A page's content is missing");
  if (!(contents instanceof PDFArray)) return;
  const parts = contents.asArray();
  const present = parts.filter((part) => {
    const content = page.context.lookup(part);
    return content && content !== PDFNull;
  });
  if (parts.length && !present.length) throw new Error("A page's content is missing");
  page.set(PDFName.Contents, page.context.obj(present));
}

/** The pages in order. The PDF library's own list leaves out the ones it can't read. */
function pagesOf(pdf: PDFDocument): PDFRef[] {
  const pages: PDFRef[] = [];
  pdf.catalog.Pages().traverse((node, ref) => {
    if (node instanceof PDFPageTree) return;
    if (!(node instanceof PDFPageLeaf)) throw new Error('A page is missing');
    skipMissingContent(node);
    pages.push(ref);
  });
  if (!pages.length) throw new Error('There are no pages');
  return pages;
}

/** Draws form entries that the PDF leaves to viewers to draw, as the form itself is not copied. */
async function drawFormEntries(pdf: PDFDocument) {
  const form = pdf.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (form?.lookup(PDFName.of('NeedAppearances')) !== PDFBool.True) return;
  pdf.getForm().updateFieldAppearances();
  await pdf.flush();
}

/** Adds the PDF's layers to the Report's, so that the ones switched off stay hidden. */
function copyLayers(report: PDFDocument, pdf: PDFDocument, copier: PDFObjectCopier) {
  const properties = PDFName.of('OCProperties');
  const original = pdf.catalog.lookupMaybe(properties, PDFDict);
  if (!original) return;
  const { context, catalog } = report;
  if (!catalog.has(properties)) catalog.set(properties, context.obj({ OCGs: [], D: {} }));
  const all = catalog.lookup(properties, PDFDict);
  const settings = all.lookup(PDFName.of('D'), PDFDict);

  const copy = copier.copy(original);
  const copiedSettings = copy.lookupMaybe(PDFName.of('D'), PDFDict);
  const itemsOf = (dict: PDFDict | undefined, key: string) =>
    dict?.lookupMaybe(PDFName.of(key), PDFArray)?.asArray() ?? [];
  const add = (dict: PDFDict, key: string, items: PDFObject[]) => {
    if (items.length) dict.set(PDFName.of(key), context.obj([...itemsOf(dict, key), ...items]));
  };

  const layers = itemsOf(copy, 'OCGs');
  add(all, 'OCGs', layers);
  // Layers are on in the Report unless listed, but a PDF can have it the other way around.
  const offByDefault = copiedSettings?.lookup(PDFName.of('BaseState')) === PDFName.of('OFF');
  const on = new Set(itemsOf(copiedSettings, 'ON'));
  add(
    settings,
    'OFF',
    offByDefault ? layers.filter((layer) => !on.has(layer)) : itemsOf(copiedSettings, 'OFF'),
  );
  for (const key of ['Order', 'RBGroups', 'AS', 'Locked']) {
    add(settings, key, itemsOf(copiedSettings, key));
  }
}

async function appendPdf(report: PDFDocument, file: ArrayBuffer) {
  if (isCutOff(file)) throw new Error('The end of the PDF is missing');
  // Fails for an encrypted PDF.
  const pdf = await PDFDocument.load(file, { updateMetadata: false });
  if (hasLostObjects(pdf)) throw new Error('Part of the PDF is damaged');
  await drawFormEntries(pdf);
  const lastObject = report.context.largestObjectNumber;
  // Copying by reference, unlike the PDF library's `copyPages`, keeps links between the pages.
  const copier = PDFObjectCopier.for(pdf.context, report.context);
  for (const original of pagesOf(pdf)) {
    const ref = copier.copy(original);
    const page = PDFPage.of(report.context.lookup(ref) as PDFPageLeaf, ref, report);
    await fitPage(report, page);
    report.addPage(page);
  }
  copyLayers(report, pdf, copier);
  // Only what the pages use was copied, so damage elsewhere does no harm.
  const damaged = report.context
    .enumerateIndirectObjects()
    .some(
      ([{ objectNumber }, object]) =>
        objectNumber > lastObject && object instanceof PDFInvalidObject,
    );
  if (damaged) throw new Error('Something a page uses is damaged');
}

/** Adds the Attachments after the Report's own pages, in order. Fails with all the unreadable ones. */
export async function appendAttachments(pdf: Blob, attachments: readonly File[]): Promise<Blob> {
  const report = await PDFDocument.load(await pdf.arrayBuffer(), { updateMetadata: false });
  // Attached pages can use anything up to this version.
  report.context.header = PDFHeader.forVersion(1, 7);
  const unreadable: File[] = [];
  for (const attachment of attachments) {
    try {
      const kind = await kindOf(attachment);
      if (!kind) throw new Error('The file has changed since it was attached');
      const file = await attachment.arrayBuffer();
      await (kind === 'pdf' ? appendPdf(report, file) : appendImage(report, kind, file));
    } catch (error) {
      console.error(error);
      unreadable.push(attachment);
    }
  }
  if (unreadable.length) throw new UnreadableAttachments(unreadable);
  return new Blob([new Uint8Array(await report.save())], { type: 'application/pdf' });
}
