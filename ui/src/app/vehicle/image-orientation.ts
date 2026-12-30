/**
 * How to turn an image so that it is the right way up, as an EXIF orientation: 1 is as stored, 2 to 8
 * are the other turns and mirrorings.
 */
export type Orientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

const ORIENTATION_TAG = 0x0112;

/** Finds the orientation in EXIF data, which is laid out as a TIFF file. */
function findOrientation(exif: DataView) {
  const littleEndian = exif.getUint16(0) === 0x4949;
  const directory = exif.getUint32(4, littleEndian);
  const count = exif.getUint16(directory, littleEndian);
  for (let i = 0; i < count; i++) {
    const entry = directory + 2 + i * 12;
    if (exif.getUint16(entry, littleEndian) === ORIENTATION_TAG) {
      return {
        value: exif.getUint16(entry + 8, littleEndian),
        clear: () => exif.setUint16(entry + 8, 1, littleEndian),
      };
    }
  }
  return undefined;
}

function findJpgExif(jpg: DataView): DataView | undefined {
  let position = 2;
  while (jpg.getUint8(position) === 0xff) {
    const marker = jpg.getUint8(position + 1);
    // The image itself starts here.
    if (marker === 0xda) return undefined;
    // Any number of these can fill the space before a marker.
    if (marker === 0xff) {
      position++;
      continue;
    }
    const length = jpg.getUint16(position + 2);
    // "Exif", followed by two zeros.
    if (marker === 0xe1 && jpg.getUint32(position + 4) === 0x45786966) {
      return new DataView(jpg.buffer, position + 10, length - 8);
    }
    position += 2 + length;
  }
  return undefined;
}

function findPngExif(png: DataView): DataView | undefined {
  let position = 8;
  while (position < png.byteLength) {
    const length = png.getUint32(position);
    // "eXIf"
    if (png.getUint32(position + 4) === 0x65584966) {
      return new DataView(png.buffer, position + 8, length);
    }
    // The length, name and checksum take 4 bytes each.
    position += 12 + length;
  }
  return undefined;
}

function findWebpExif(webp: DataView): DataView | undefined {
  let position = 12;
  while (position < webp.byteLength) {
    const length = webp.getUint32(position + 4, true);
    // "EXIF"
    if (webp.getUint32(position) === 0x45584946) {
      return new DataView(webp.buffer, position + 8, length);
    }
    // The name and length take 4 bytes each, and an odd length is followed by an empty byte.
    position += 8 + length + (length % 2);
  }
  return undefined;
}

const FIND_EXIF = { jpg: findJpgExif, png: findPngExif, webp: findWebpExif };

/**
 * Reads an image's orientation. With `clear`, also sets it to 1 in the image, as not every browser
 * follows it.
 */
export function orientationOf(
  kind: keyof typeof FIND_EXIF,
  image: ArrayBuffer,
  { clear = false } = {},
): Orientation {
  try {
    const exif = FIND_EXIF[kind](new DataView(image));
    const orientation = exif && findOrientation(exif);
    if (!orientation || orientation.value < 1 || orientation.value > 8) return 1;
    if (clear) orientation.clear();
    return orientation.value as Orientation;
  } catch {
    // Damaged EXIF data, read past its end. Browsers ignore it too.
    return 1;
  }
}
