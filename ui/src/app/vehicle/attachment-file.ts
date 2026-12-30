/** As file managers on Windows count it. */
const MEGABYTE = 1024 * 1024;
const MAX_FILE_MEGABYTES = 10;
const MAX_TOTAL_MEGABYTES = 30;

export type AttachmentKind = 'jpg' | 'png' | 'webp' | 'gif' | 'pdf';

/** Attachments that could not go into the Report, for example because they are damaged. */
export class UnreadableAttachments extends Error {
  constructor(readonly files: readonly File[]) {
    super(`${files.length} Attachments could not be read`);
  }
}

/** What a file is by its content, as its name and type can be wrong. */
export async function kindOf(file: Blob): Promise<AttachmentKind | undefined> {
  const start = String.fromCharCode(...new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
  if (start.startsWith('\xff\xd8\xff')) return 'jpg';
  if (start.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (start.startsWith('GIF87a') || start.startsWith('GIF89a')) return 'gif';
  if (start.startsWith('RIFF') && start.startsWith('WEBP', 8)) return 'webp';
  // Some PDFs have a few other bytes first.
  if (start.includes('%PDF-')) return 'pdf';
  return undefined;
}

/** Why a file can't be attached beside the ones already there, if so. */
export async function rejection(
  file: File,
  attached: readonly File[],
): Promise<string | undefined> {
  // Browsers present a dropped folder as a file.
  if (!file.size) return 'it is empty, or a folder';
  if (file.size > MAX_FILE_MEGABYTES * MEGABYTE) return `it is over ${MAX_FILE_MEGABYTES} MB`;
  try {
    if (!(await kindOf(file))) return 'it is not a JPG, PNG, WEBP, GIF or PDF';
  } catch {
    return 'it could not be read';
  }
  const total = attached.reduce((sum, { size }) => sum + size, file.size);
  if (total > MAX_TOTAL_MEGABYTES * MEGABYTE) {
    return `Attachments would be over ${MAX_TOTAL_MEGABYTES} MB in total`;
  }
  return undefined;
}

/** Such as `1.5 MB`. */
export function formatSize(bytes: number): string {
  if (bytes >= MEGABYTE) return `${(bytes / MEGABYTE).toFixed(1)} MB`;
  return bytes >= 1024 ? `${Math.floor(bytes / 1024)} KB` : 'less than 1 KB';
}
