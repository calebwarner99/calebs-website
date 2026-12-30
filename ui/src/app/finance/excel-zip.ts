/** The file is damaged, or is not what it claims to be. */
export class DamagedFile extends Error {}

/** More comes out of the file than is allowed. */
export class TooMuchData extends Error {}

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const FILE_HEADER = 0x04034b50;

const STORED = 0;
const DEFLATED = 8;

interface Entry {
  method: number;
  checksum: number;
  compressedSize: number;
  headerStart: number;
}

const CHECKSUMS = Uint32Array.from({ length: 256 }, (_, byte) => {
  let rest = byte;
  for (let bit = 0; bit < 8; bit++) rest = rest & 1 ? (rest >>> 1) ^ 0xedb88320 : rest >>> 1;
  return rest;
});

/** CRC-32. Without it, a damaged file could give another amount unnoticed. */
function checksumOf(bytes: Uint8Array): number {
  let sum = 0xffffffff;
  for (const byte of bytes) sum = CHECKSUMS[(sum ^ byte) & 0xff] ^ (sum >>> 8);
  return ~sum >>> 0;
}

/**
 * Unpacks files from a zip file, which an Excel file is, up to a number of bytes in all. The sizes that the zip
 * file claims are not relied on, as a small one can hold an enormous amount. Throws DamagedFile and TooMuchData.
 */
export class Unzip {
  private readonly view: DataView;
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly bytes: Uint8Array<ArrayBuffer>,
    private bytesLeft: number,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.guard(() => this.readDirectory());
  }

  has(path: string): boolean {
    return this.entries.has(path);
  }

  async text(path: string): Promise<string> {
    const entry = this.entries.get(path);
    if (!entry) throw new DamagedFile(`${path} is missing`);
    const packed = this.guard(() => this.contentOf(entry));
    const content = entry.method === DEFLATED ? await this.inflate(packed) : packed;
    if (entry.method === STORED) this.take(content.length);
    if (checksumOf(content) !== entry.checksum) throw new DamagedFile(`${path} is damaged`);
    return new TextDecoder().decode(content);
  }

  /** Reading outside of the file means that it is damaged. */
  private guard<T>(read: () => T): T {
    try {
      return read();
    } catch (error) {
      throw new DamagedFile('This is no zip file', { cause: error });
    }
  }

  private readDirectory() {
    // Only a comment, of at most 65,535 bytes, can come after it.
    let end = this.bytes.length - 22;
    const first = Math.max(0, end - 0xffff);
    while (end > first && this.view.getUint32(end, true) !== END_OF_DIRECTORY) end--;
    this.expect(end, END_OF_DIRECTORY);
    const count = this.view.getUint16(end + 10, true);
    let at = this.view.getUint32(end + 16, true);
    for (let i = 0; i < count; i++) {
      this.expect(at, DIRECTORY_ENTRY);
      const [nameLength, extraLength, commentLength] = [28, 30, 32].map((offset) =>
        this.view.getUint16(at + offset, true),
      );
      const nameStart = at + 46;
      const name = new TextDecoder().decode(this.slice(nameStart, nameLength));
      this.entries.set(name, {
        method: this.view.getUint16(at + 10, true),
        checksum: this.view.getUint32(at + 16, true),
        compressedSize: this.view.getUint32(at + 20, true),
        headerStart: this.view.getUint32(at + 42, true),
      });
      at = nameStart + nameLength + extraLength + commentLength;
    }
  }

  private contentOf({ method, compressedSize, headerStart }: Entry) {
    this.expect(headerStart, FILE_HEADER);
    if (method !== STORED && method !== DEFLATED) throw new Error('Unknown compression');
    const nameLength = this.view.getUint16(headerStart + 26, true);
    const extraLength = this.view.getUint16(headerStart + 28, true);
    return this.slice(headerStart + 30 + nameLength + extraLength, compressedSize);
  }

  private expect(at: number, signature: number) {
    if (this.view.getUint32(at, true) !== signature) throw new Error('Wrong signature');
  }

  private slice(start: number, length: number) {
    if (start + length > this.bytes.length) throw new RangeError('Outside of the file');
    return this.bytes.subarray(start, start + length);
  }

  private async inflate(packed: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
    const stream = new DecompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    // What fails here also fails when reading, below.
    writer.write(packed).catch(() => {});
    writer.close().catch(() => {});
    const reader = stream.readable.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read().catch((error: unknown) => {
        throw new DamagedFile('The compressed data is damaged', { cause: error });
      });
      if (done) break;
      chunks.push(value);
      length += value.length;
      try {
        this.take(value.length);
      } catch (error) {
        void reader.cancel().catch(() => {});
        throw error;
      }
    }
    const content = new Uint8Array(length);
    let at = 0;
    for (const chunk of chunks) {
      content.set(chunk, at);
      at += chunk.length;
    }
    return content;
  }

  private take(count: number) {
    this.bytesLeft -= count;
    if (this.bytesLeft < 0) throw new TooMuchData('Too much data');
  }
}
