import { orientationOf } from './image-orientation';

// Reading real images is tested with Playwright.
describe('orientationOf', () => {
  const buffer = (...bytes: number[]) => new Uint8Array(bytes).buffer;
  const start = [0xff, 0xd8];
  const exif = (...tiff: number[]) => [
    ...[0xff, 0xe1, 0, tiff.length + 8, 0x45, 0x78, 0x69, 0x66, 0, 0],
    ...tiff,
  ];
  const tiff = (tag: number, value: number) => [
    ...[0x4d, 0x4d, 0, 42, 0, 0, 0, 8],
    ...[0, 1, 1, tag, 0, 3, 0, 0, 0, 1, 0, value, 0, 0],
  ];
  const image = [0xff, 0xda, 0, 2];

  it('finds the orientation after other data and padding', () => {
    const other = [0xff, 0xe0, 0, 4, 1, 2];
    const xmp = [0xff, 0xe1, 0, 6, 0x68, 0x74, 0x74, 0x70];
    const jpg = buffer(...start, ...other, ...xmp, 0xff, 0xff, ...exif(...tiff(0x12, 6)), ...image);
    expect(orientationOf('jpg', jpg)).toBe(6);
  });

  it.each([
    ['there is no EXIF data', image],
    ['there is nothing but the start', []],
    ['the markers are damaged', [0, 0]],
    ['the EXIF data has no orientation', [...exif(...tiff(0x13, 6)), ...image]],
    ['the orientation is unknown', [...exif(...tiff(0x12, 9)), ...image]],
    ['the EXIF data is cut off', exif(...tiff(0x12, 6).slice(0, 12))],
  ])('leaves a JPG as it is when %s', (_, rest) => {
    expect(orientationOf('jpg', buffer(...start, ...rest))).toBe(1);
  });

  it('clears the orientation only when asked', () => {
    const jpg = buffer(...start, ...exif(...tiff(0x12, 6)), ...image);
    expect(orientationOf('jpg', jpg)).toBe(6);
    expect(orientationOf('jpg', jpg, { clear: true })).toBe(6);
    expect(orientationOf('jpg', jpg)).toBe(1);
  });

  it('finds the orientation of a WEBP after a chunk of odd length', () => {
    const other = [0x56, 0x50, 0x38, 0x20, 1, 0, 0, 0, 9, 0];
    const data = tiff(0x12, 3);
    const chunk = [0x45, 0x58, 0x49, 0x46, data.length, 0, 0, 0, ...data];
    expect(orientationOf('webp', buffer(...Array(12).fill(0), ...other, ...chunk))).toBe(3);
    expect(orientationOf('webp', buffer(...Array(12).fill(0), ...other))).toBe(1);
  });

  it('leaves a PNG without EXIF data as it is', () => {
    const chunk = [0, 0, 0, 1, 0x49, 0x44, 0x41, 0x54, 0, 0, 0, 0, 0];
    expect(orientationOf('png', buffer(...Array(8).fill(0), ...chunk))).toBe(1);
  });
});
