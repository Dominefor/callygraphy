export interface ImageSignatureInfo {
  detectedFormat: 'jpeg' | 'png' | 'gif' | 'webp' | 'heic' | 'unknown';
  inferredMime: string;
  magicHex: string;
  extension: string;
  looksLikeImage: boolean;
}

export interface BufferedFileData {
  name: string;
  type: string;
  size: number;
  lastModified: number;
  buffer: ArrayBuffer;
  bytes: Uint8Array;
  magicHex: string;
  detectedFormat: ImageSignatureInfo['detectedFormat'];
  inferredMime: string;
  blob: Blob;
}

const IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'heic',
  'heif',
  'gif',
  'bmp',
  'avif',
]);

export function formatMagicBytesHex(bytes: Uint8Array, limit = 12): string {
  const len = Math.min(bytes.length, limit);
  const parts: string[] = [];
  for (let i = 0; i < len; i++) {
    parts.push(bytes[i].toString(16).padStart(2, '0'));
  }
  return parts.join(' ');
}

export function extractFileExtension(fileName: string): string {
  const base = (fileName || '').trim().toLowerCase();
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return '';
  return base.slice(dot + 1);
}

/**
 * Определяет формат файла по магическим байтам и расширению (НЕ доверяя пустому file.type на iOS Safari).
 */
export function inspectImageSignature(
  bytes: Uint8Array,
  fileName: string,
  mimeType: string
): ImageSignatureInfo {
  const magicHex = formatMagicBytesHex(bytes, 12);
  const ext = extractFileExtension(fileName);
  const mime = (mimeType || '').trim().toLowerCase();

  let detectedFormat: ImageSignatureInfo['detectedFormat'] = 'unknown';

  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    detectedFormat = 'jpeg';
  }
  // PNG: 89 50 4E 47
  else if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    detectedFormat = 'png';
  }
  // GIF: 47 49 46 38 ("GIF8")
  else if (
    bytes.length >= 4 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    detectedFormat = 'gif';
  }
  // WEBP: "RIFF" + "WEBP"
  else if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    detectedFormat = 'webp';
  }
  // ISO BMFF (HEIC / HEIF / AVIF): bytes[4..7] === 'ftyp'
  else if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (
      brand.startsWith('hei') ||
      brand.startsWith('hev') ||
      brand === 'mif1' ||
      brand === 'msf1' ||
      brand === 'avif'
    ) {
      detectedFormat = 'heic';
    }
  }

  let inferredMime = mime;
  if (!inferredMime) {
    if (detectedFormat === 'jpeg' || ext === 'jpg' || ext === 'jpeg') inferredMime = 'image/jpeg';
    else if (detectedFormat === 'png' || ext === 'png') inferredMime = 'image/png';
    else if (detectedFormat === 'webp' || ext === 'webp') inferredMime = 'image/webp';
    else if (detectedFormat === 'gif' || ext === 'gif') inferredMime = 'image/gif';
    else if (detectedFormat === 'heic' || ext === 'heic' || ext === 'heif') inferredMime = 'image/heic';
  }

  const looksLikeImage =
    detectedFormat !== 'unknown' ||
    mime.startsWith('image/') ||
    IMAGE_EXTENSIONS.has(ext) ||
    mime === '';

  return {
    detectedFormat,
    inferredMime: inferredMime || 'application/octet-stream',
    magicHex,
    extension: ext,
    looksLikeImage,
  };
}

export function formatDetailedError(err: unknown): string {
  if (err instanceof Error) {
    return err.name && err.name !== 'Error' ? `${err.name}: ${err.message}` : err.message;
  }
  return String(err || 'Неизвестная ошибка');
}

/**
 * Немедленно считывает File.arrayBuffer() внутри обработчика onChange
 * (защита от NotReadableError на iOS Standalone PWA, если системный handle протухает).
 */
export async function readFileToBufferedSource(file: File): Promise<BufferedFileData> {
  if (!file) {
    throw new Error('Файл не передан браузером');
  }
  if (file.size <= 0) {
    throw new Error(`Файл «${file.name || 'фото'}» пустой (0 байт)`);
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength <= 0) {
    throw new Error(`Не удалось прочитать байты файла «${file.name || 'фото'}» (0 байт)`);
  }

  const sig = inspectImageSignature(bytes, file.name, file.type);
  const blob = new Blob([buffer], { type: sig.inferredMime });

  return {
    name: file.name || 'photo.jpg',
    type: file.type || '',
    size: file.size,
    lastModified: file.lastModified || Date.now(),
    buffer,
    bytes,
    magicHex: sig.magicHex,
    detectedFormat: sig.detectedFormat,
    inferredMime: sig.inferredMime,
    blob,
  };
}

/**
 * Fast FNV-1a 32-bit hash over the first 4KB and last 4KB of an image buffer
 * so re-importing the same photo archive reliably detects duplicates without reading full RAM copies.
 */
export function computeBytesQuickHash(bytes: Uint8Array): string {
  const CHUNK = 4096;
  let hash = 0x811c9dc5;
  const len = bytes.byteLength;
  const headEnd = Math.min(len, CHUNK);
  for (let i = 0; i < headEnd; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  if (len > CHUNK) {
    const tailStart = Math.max(headEnd, len - CHUNK);
    for (let i = tailStart; i < len; i++) {
      hash ^= bytes[i];
      hash = Math.imul(hash, 0x01000193);
    }
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Builds a stable duplicate-detection signature for an imported photo:
 * normalized file name + byte size + (EXIF date or quick 4KB head/tail hash).
 */
export function computeSourceSignature(params: {
  fileName: string;
  fileSize: number;
  exifDate?: string;
  bytes?: Uint8Array;
}): string {
  const cleanName = (params.fileName || 'photo').trim().toLowerCase().replace(/\s+/g, '_');
  const sizePart = String(Math.max(0, Math.round(params.fileSize || 0)));
  const tailPart = params.exifDate?.trim()
    ? `d:${params.exifDate.trim()}`
    : params.bytes
      ? `h:${computeBytesQuickHash(params.bytes)}`
      : 'h:00000000';
  return `${cleanName}|${sizePart}|${tailPart}`;
}

