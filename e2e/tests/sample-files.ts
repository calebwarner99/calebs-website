import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import type { Page } from '@playwright/test';

// Files to attach, made here so that every detail is known.

const latin1 = (text: string) => Buffer.from(text, 'latin1');

interface PdfPage {
  /** The page's own attributes, such as `/MediaBox [0 0 612 792]`. */
  attributes?: string;
  /** Drawing operators. `/F1` is a font. */
  content?: string;
}

interface PdfOptions {
  /** Attributes that pages inherit. */
  inherited?: string;
  /** More of the catalog, such as `/AcroForm 10 0 R`. */
  catalog?: string;
  /** More objects, numbered from 10. */
  objects?: string[];
  /** Encrypts the PDF. Opening it needs no password if this is empty. */
  password?: string;
}

/** Object numbers: pages are 100, 102 and so on, each followed by its content. */
export function pdf(pages: PdfPage[], options: PdfOptions = {}): Buffer {
  const { inherited = '/MediaBox [0 0 612 792]', catalog = '', objects = [], password } = options;
  const encryption = password === undefined ? undefined : encrypt(password);
  const kids = pages.map((_, i) => `${100 + 2 * i} 0 R`).join(' ');
  const all: [number: number, body: Buffer][] = [
    [1, latin1(`<< /Type /Catalog /Pages 2 0 R ${catalog} >>`)],
    [
      2,
      latin1(
        `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} ` +
          `/Resources << /Font << /F1 3 0 R >> >> ${inherited} >>`,
      ),
    ],
    [3, latin1('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')],
    ...objects.map((body, i): [number, Buffer] => [10 + i, latin1(body)]),
  ];
  pages.forEach(({ attributes = '', content = '' }, i) => {
    const number = 100 + 2 * i;
    const text = latin1(content);
    const data = encryption ? encryption.object(number + 1, text) : text;
    all.push(
      [number, latin1(`<< /Type /Page /Parent 2 0 R /Contents ${number + 1} 0 R ${attributes} >>`)],
      [
        number + 1,
        Buffer.concat([
          latin1(`<< /Length ${data.length} >>\nstream\n`),
          data,
          latin1('\nendstream'),
        ]),
      ],
    );
  });

  let file = latin1('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n');
  let xref = 'xref\n0 1\n0000000000 65535 f \n';
  for (const [number, body] of all) {
    xref += `${number} 1\n${String(file.length).padStart(10, '0')} 00000 n \n`;
    file = Buffer.concat([file, latin1(`${number} 0 obj\n`), body, latin1('\nendobj\n')]);
  }
  const trailer = `trailer\n<< /Size 1000 /Root 1 0 R ${encryption?.trailer ?? ''} >>\n`;
  return Buffer.concat([file, latin1(`${xref}${trailer}startxref\n${file.length}\n%%EOF\n`)]);
}

const md5 = (...parts: Buffer[]) => createHash('md5').update(Buffer.concat(parts)).digest();

/** Node no longer has this old cipher. */
function rc4(key: Buffer, data: Buffer): Buffer {
  const state = Array.from({ length: 256 }, (_, i) => i);
  const swap = (a: number, b: number) => ([state[a], state[b]] = [state[b], state[a]]);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + state[i] + key[i % key.length]) % 256;
    swap(i, j);
  }
  let i = 0;
  let j = 0;
  return data.map((byte) => {
    i = (i + 1) % 256;
    j = (j + state[i]) % 256;
    swap(i, j);
    return byte ^ state[(state[i] + state[j]) % 256];
  }) as Buffer;
}

/** The PDF standard's first encryption, with 40-bit keys. */
function encrypt(password: string) {
  const padding = Buffer.from(
    '28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a',
    'hex',
  );
  const padded = (text: string) => Buffer.concat([latin1(text), padding]).subarray(0, 32);
  const id = Buffer.alloc(16, 1);
  const permissions = Buffer.alloc(4);
  permissions.writeInt32LE(-4);
  const owner = rc4(md5(padded('owner')).subarray(0, 5), padded(password));
  const key = md5(padded(password), owner, permissions, id).subarray(0, 5);
  const user = rc4(key, padding);
  const hex = (bytes: Buffer) => `<${bytes.toString('hex')}>`;
  return {
    trailer:
      `/ID [${hex(id)} ${hex(id)}] /Encrypt << /Filter /Standard /V 1 /R 2 /P -4 ` +
      `/O ${hex(owner)} /U ${hex(user)} >>`,
    object: (number: number, data: Buffer) =>
      rc4(md5(key, Buffer.from([number, 0, 0, 0, 0])).subarray(0, 10), data),
  };
}

export const QUADRANTS = ['red', 'green', 'blue', 'yellow'];

/** An image of 160 by 80, whose quarters are red, green, blue and yellow, in reading order. */
export async function image(page: Page, type: 'jpeg' | 'png' | 'webp', colors = QUADRANTS) {
  const url = await page.evaluate(
    ({ type, colors }) => {
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 80;
      const context = canvas.getContext('2d')!;
      colors.forEach((color, i) => {
        context.fillStyle = color;
        context.fillRect((i % 2) * 80, Math.floor(i / 2) * 40, 80, 40);
      });
      return canvas.toDataURL(`image/${type}`);
    },
    { type, colors },
  );
  return Buffer.from(url.split(',')[1], 'base64');
}

function exif(orientation: number, littleEndian: boolean): Buffer {
  const tiff = Buffer.alloc(26);
  const write16 = (value: number, at: number) =>
    littleEndian ? tiff.writeUInt16LE(value, at) : tiff.writeUInt16BE(value, at);
  const write32 = (value: number, at: number) =>
    littleEndian ? tiff.writeUInt32LE(value, at) : tiff.writeUInt32BE(value, at);
  tiff.write(littleEndian ? 'II' : 'MM', 'latin1');
  write16(42, 2);
  write32(8, 4);
  write16(1, 8);
  write16(0x0112, 10);
  write16(3, 12);
  write32(1, 14);
  write16(orientation, 18);
  return tiff;
}

export function jpgWithOrientation(jpg: Buffer, orientation: number, littleEndian = true): Buffer {
  const data = Buffer.concat([latin1('Exif\0\0'), exif(orientation, littleEndian)]);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(data.length + 2);
  return Buffer.concat([jpg.subarray(0, 2), latin1('\xff\xe1'), length, data, jpg.subarray(2)]);
}

function pngChunk(name: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([latin1(name), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

/** Where the chunks after a PNG's first one start. */
const AFTER_HEADER = 33;

export const pngWithOrientation = (png: Buffer, orientation: number): Buffer =>
  Buffer.concat([
    png.subarray(0, AFTER_HEADER),
    pngChunk('eXIf', exif(orientation, false)),
    png.subarray(AFTER_HEADER),
  ]);

export function animatedPng(first: Buffer, second: Buffer): Buffer {
  const pixels = (png: Buffer) => {
    const parts: Buffer[] = [];
    for (let at = AFTER_HEADER; at < png.length;) {
      const length = png.readUInt32BE(at);
      if (png.toString('latin1', at + 4, at + 8) === 'IDAT') {
        parts.push(png.subarray(at + 8, at + 8 + length));
      }
      at += 12 + length;
    }
    return Buffer.concat(parts);
  };
  const numbers = (...values: number[]) => {
    const data = Buffer.alloc(values.length * 4);
    values.forEach((value, i) => data.writeUInt32BE(value, i * 4));
    return data;
  };
  const frame = (sequence: number) =>
    pngChunk(
      'fcTL',
      Buffer.concat([numbers(sequence, 160, 80, 0, 0), Buffer.from([0, 1, 0, 1, 0, 0])]),
    );
  return Buffer.concat([
    first.subarray(0, AFTER_HEADER),
    pngChunk('acTL', numbers(2, 0)),
    frame(0),
    pngChunk('IDAT', pixels(first)),
    frame(1),
    pngChunk('fdAT', Buffer.concat([numbers(2), pixels(second)])),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** For a WEBP in the extended format, which Chromium makes. */
export function webpWithOrientation(webp: Buffer, orientation: number): Buffer {
  const chunk = (name: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32LE(data.length);
    return Buffer.concat([latin1(name), length, data]);
  };
  const body = Buffer.concat([webp.subarray(8), chunk('EXIF', exif(orientation, true))]);
  // The flag for EXIF data, which follows "WEBP", "VP8X" and a length.
  body[12] |= 8;
  return chunk('RIFF', body);
}

/** One pixel, red and then blue. */
export const animatedGif = Buffer.concat([
  latin1('GIF89a\x01\0\x01\0\x80\0\0\xff\0\0\0\0\xff'),
  latin1('!\xf9\x04\0\x0a\0\0\0,\0\0\0\0\x01\0\x01\0\0\x02\x02\x44\x01\0'),
  latin1('!\xf9\x04\0\x0a\0\0\0,\0\0\0\0\x01\0\x01\0\0\x02\x02\x4c\x01\0'),
  latin1(';'),
]);
