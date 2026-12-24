/**
 * Лёгкий парсер JPEG/TIFF EXIF для чтения даты съёмки (DateTimeOriginal / DateTime)
 * напрямую из сырых байтов файла ДО декодирования и сжатия на Canvas.
 */

export interface ExifDateResult {
  date: string; // YYYY-MM-DD
  uncertain: boolean;
  source: 'exif' | 'lastModified' | 'today';
}

function formatDateYMD(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseExifDateString(raw: string): string | null {
  // Format: "YYYY:MM:DD HH:MM:SS" or "YYYY-MM-DD..."
  const match = raw.trim().match(/^(\d{4})[:\-](\d{2})[:\-](\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  return formatDateYMD(year, month, day);
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  const end = Math.min(view.byteLength, offset + length);
  for (let i = offset; i < end; i++) {
    const code = view.getUint8(i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function parseIfd(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean
): { dateTimeOriginal?: string; dateTime?: string; exifIfdOffset?: number } {
  const absOffset = tiffStart + ifdOffset;
  if (absOffset + 2 > view.byteLength) return {};

  const count = view.getUint16(absOffset, littleEndian);
  const result: { dateTimeOriginal?: string; dateTime?: string; exifIfdOffset?: number } = {};

  for (let i = 0; i < count; i++) {
    const entryOffset = absOffset + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;

    const tag = view.getUint16(entryOffset, littleEndian);
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const numValues = view.getUint32(entryOffset + 4, littleEndian);

    // ExifIFDPointer (0x8769)
    if (tag === 0x8769 && type === 4) {
      result.exifIfdOffset = view.getUint32(entryOffset + 8, littleEndian);
      continue;
    }

    // ASCII string tags: DateTime (0x0132), DateTimeOriginal (0x9003), DateTimeDigitized (0x9004)
    if ((tag === 0x9003 || tag === 0x9004 || tag === 0x0132) && type === 2 && numValues >= 10) {
      const valueOffset = numValues > 4 ? tiffStart + view.getUint32(entryOffset + 8, littleEndian) : entryOffset + 8;
      if (valueOffset + Math.min(numValues, 20) <= view.byteLength) {
        const str = readAscii(view, valueOffset, numValues);
        const parsed = parseExifDateString(str);
        if (parsed) {
          if (tag === 0x9003 || tag === 0x9004) {
            result.dateTimeOriginal = result.dateTimeOriginal ?? parsed;
          } else {
            result.dateTime = result.dateTime ?? parsed;
          }
        }
      }
    }
  }

  return result;
}

export function extractExifDateFromBuffer(buffer: ArrayBuffer): string | null {
  const view = new DataView(buffer);
  if (view.byteLength < 12) return null;

  // Check JPEG SOI marker 0xFFD8
  if (view.getUint16(0, false) !== 0xffd8) {
    // Also support raw TIFF (II / MM)
    return parseTiffHeader(view, 0);
  }

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset, false);
    if (marker === 0xffda || marker === 0xffd9) break; // SOS or EOI

    const size = view.getUint16(offset + 2, false);
    if (size < 2 || offset + 2 + size > view.byteLength) break;

    if (marker === 0xffe1) {
      // APP1 segment: check "Exif\0\0"
      const headerStart = offset + 4;
      if (
        headerStart + 6 <= view.byteLength &&
        readAscii(view, headerStart, 4) === 'Exif' &&
        view.getUint16(headerStart + 4, false) === 0
      ) {
        return parseTiffHeader(view, headerStart + 6);
      }
    }

    offset += 2 + size;
  }

  return null;
}

function parseTiffHeader(view: DataView, tiffStart: number): string | null {
  if (tiffStart + 8 > view.byteLength) return null;
  const endian = view.getUint16(tiffStart, false);
  let littleEndian: boolean;
  if (endian === 0x4949) {
    littleEndian = true;
  } else if (endian === 0x4d4d) {
    littleEndian = false;
  } else {
    return null;
  }

  const magic = view.getUint16(tiffStart + 2, littleEndian);
  if (magic !== 42) return null;

  const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
  const ifd0 = parseIfd(view, tiffStart, firstIfdOffset, littleEndian);

  if (ifd0.exifIfdOffset) {
    const exifIfd = parseIfd(view, tiffStart, ifd0.exifIfdOffset, littleEndian);
    if (exifIfd.dateTimeOriginal) return exifIfd.dateTimeOriginal;
  }

  return ifd0.dateTimeOriginal ?? ifd0.dateTime ?? null;
}

export function todayYMD(): string {
  const now = new Date();
  return formatDateYMD(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function readPhotoDateFromBuffered(buffered: {
  buffer: ArrayBuffer;
  lastModified?: number;
}): ExifDateResult {
  try {
    const slice = buffered.buffer.slice(0, Math.min(buffered.buffer.byteLength, 131072));
    const exifDate = extractExifDateFromBuffer(slice);
    if (exifDate) {
      return { date: exifDate, uncertain: false, source: 'exif' };
    }
  } catch {
    // Fall through to lastModified
  }

  if (buffered.lastModified && buffered.lastModified > 0) {
    const dt = new Date(buffered.lastModified);
    if (!Number.isNaN(dt.getTime()) && dt.getFullYear() >= 1995) {
      return {
        date: formatDateYMD(dt.getFullYear(), dt.getMonth() + 1, dt.getDate()),
        uncertain: true,
        source: 'lastModified',
      };
    }
  }

  return { date: todayYMD(), uncertain: true, source: 'today' };
}

export async function readPhotoDate(file: File): Promise<ExifDateResult> {
  try {
    // Only need the first 128 KB where EXIF APP1 resides
    const slice = file.slice(0, Math.min(file.size, 131072));
    const buffer = await slice.arrayBuffer();
    const exifDate = extractExifDateFromBuffer(buffer);
    if (exifDate) {
      return { date: exifDate, uncertain: false, source: 'exif' };
    }
  } catch {
    // Fall through to lastModified
  }

  if (file.lastModified && file.lastModified > 0) {
    const dt = new Date(file.lastModified);
    if (!Number.isNaN(dt.getTime()) && dt.getFullYear() >= 1995) {
      return {
        date: formatDateYMD(dt.getFullYear(), dt.getMonth() + 1, dt.getDate()),
        uncertain: true,
        source: 'lastModified',
      };
    }
  }

  return { date: todayYMD(), uncertain: true, source: 'today' };
}
