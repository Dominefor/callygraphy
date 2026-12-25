export interface LegacyAwareMediaRecord {
  id: string;
  mimeType: string;
  fullBuffer?: ArrayBuffer;
  thumbBuffer?: ArrayBuffer;
  originalFullBuffer?: ArrayBuffer;
  fullBlob?: Blob;
  thumbBlob?: Blob;
  originalFullBlob?: Blob;
  meta?: Record<string, unknown>;
  createdAt?: number;
  rev?: number;
  [key: string]: unknown;
}

export interface NormalizedMediaRecord {
  id: string;
  mimeType: string;
  fullBuffer: ArrayBuffer;
  thumbBuffer: ArrayBuffer;
  originalFullBuffer?: ArrayBuffer;
  meta?: Record<string, unknown>;
  createdAt?: number;
  rev?: number;
}

function isArrayBufferLike(value: unknown): value is ArrayBuffer {
  if (!value) return false;
  if (value instanceof ArrayBuffer) return true;
  if (typeof SharedArrayBuffer !== 'undefined' && value instanceof SharedArrayBuffer) {
    return false;
  }
  return Object.prototype.toString.call(value) === '[object ArrayBuffer]';
}

function isBlobLike(value: unknown): value is Blob {
  if (!value || typeof value !== 'object') return false;
  if (typeof Blob !== 'undefined' && value instanceof Blob) return true;
  return (
    typeof (value as Blob).arrayBuffer === 'function' &&
    typeof (value as Blob).size === 'number'
  );
}

/**
 * Safely clones an ArrayBuffer so WebKit never holds a detached or stale buffer reference.
 */
export function cloneArrayBuffer(buffer: ArrayBuffer): ArrayBuffer {
  return buffer.slice(0);
}

/**
 * Converts a media field (ArrayBuffer, TypedArray view, or legacy Blob) into a fresh ArrayBuffer.
 */
export async function mediaFieldToBuffer(
  field: ArrayBuffer | Blob | Uint8Array | undefined | null
): Promise<ArrayBuffer | undefined> {
  if (!field) return undefined;
  if (isArrayBufferLike(field)) {
    return field.byteLength > 0 ? cloneArrayBuffer(field) : undefined;
  }
  if (ArrayBuffer.isView(field)) {
    const view = new Uint8Array(field.buffer, field.byteOffset, field.byteLength);
    if (view.byteLength === 0) return undefined;
    const copy = new Uint8Array(view.byteLength);
    copy.set(view);
    return copy.buffer;
  }
  if (isBlobLike(field)) {
    const ab = await field.arrayBuffer();
    return ab.byteLength > 0 ? ab : undefined;
  }
  return undefined;
}

/**
 * Converts a media field (ArrayBuffer or legacy Blob) into a fresh in-memory Blob
 * suitable for URL.createObjectURL / Canvas / ZIP export.
 * Never store the returned Blob inside IndexedDB (WebKit Bug #188438).
 */
export function mediaFieldToBlob(
  field: ArrayBuffer | Blob | Uint8Array | undefined | null,
  mimeType = 'image/jpeg'
): Blob | undefined {
  if (!field) return undefined;
  if (isArrayBufferLike(field)) {
    if (field.byteLength === 0) return undefined;
    return new Blob([field], { type: mimeType || 'image/jpeg' });
  }
  if (ArrayBuffer.isView(field)) {
    if (field.byteLength === 0) return undefined;
    const copy = new Uint8Array(field.byteLength);
    copy.set(new Uint8Array(field.buffer, field.byteOffset, field.byteLength));
    return new Blob([copy], { type: mimeType || 'image/jpeg' });
  }
  if (isBlobLike(field)) {
    if (field.size === 0) return undefined;
    // Wrap into a fresh Blob slice in case WebKit gave us a stale handle
    return field.slice(0, field.size, field.type || mimeType || 'image/jpeg');
  }
  return undefined;
}

export function getFieldByteLength(
  field: ArrayBuffer | Blob | Uint8Array | undefined | null
): number {
  if (!field) return 0;
  if (isArrayBufferLike(field)) return field.byteLength;
  if (ArrayBuffer.isView(field)) return field.byteLength;
  if (isBlobLike(field)) return field.size;
  return 0;
}

export function getMediaByteSize(record: LegacyAwareMediaRecord | null | undefined): number {
  if (!record) return 0;
  const fullBytes =
    getFieldByteLength(record.fullBuffer) || getFieldByteLength(record.fullBlob);
  const thumbBytes =
    getFieldByteLength(record.thumbBuffer) || getFieldByteLength(record.thumbBlob);
  const origBytes =
    getFieldByteLength(record.originalFullBuffer) ||
    getFieldByteLength(record.originalFullBlob);
  return fullBytes + thumbBytes + origBytes;
}

export function isLegacyBlobRecord(record: LegacyAwareMediaRecord | null | undefined): boolean {
  if (!record) return false;
  const hasLegacyBlob = Boolean(
    record.fullBlob || record.thumbBlob || record.originalFullBlob
  );
  const missingBuffers = !record.fullBuffer || !record.thumbBuffer;
  return hasLegacyBlob || missingBuffers;
}

/**
 * Normalizes a media record so ONLY ArrayBuffer fields are written to IndexedDB.
 * Explicitly strips fullBlob, thumbBlob, and originalFullBlob to prevent WebKit Bug #188438.
 */
export async function normalizeMediaRecordForWrite(
  record: LegacyAwareMediaRecord
): Promise<NormalizedMediaRecord> {
  const mimeType =
    record.mimeType ||
    (isBlobLike(record.fullBlob) && record.fullBlob.type) ||
    (isBlobLike(record.thumbBlob) && record.thumbBlob.type) ||
    'image/jpeg';

  let fullBuffer =
    (await mediaFieldToBuffer(record.fullBuffer)) ||
    (await mediaFieldToBuffer(record.fullBlob));
  let thumbBuffer =
    (await mediaFieldToBuffer(record.thumbBuffer)) ||
    (await mediaFieldToBuffer(record.thumbBlob));
  const originalFullBuffer =
    (await mediaFieldToBuffer(record.originalFullBuffer)) ||
    (await mediaFieldToBuffer(record.originalFullBlob));

  // Fallback so a single-variant record never writes an empty primary buffer
  if (!fullBuffer && thumbBuffer) {
    fullBuffer = cloneArrayBuffer(thumbBuffer);
  }
  if (!thumbBuffer && fullBuffer) {
    thumbBuffer = cloneArrayBuffer(fullBuffer);
  }
  if (!fullBuffer || fullBuffer.byteLength === 0) {
    throw new Error('Пустые бинарные данные изображения (fullBuffer = 0 байт)');
  }
  if (!thumbBuffer || thumbBuffer.byteLength === 0) {
    throw new Error('Пустые бинарные данные миниатюры (thumbBuffer = 0 байт)');
  }

  const normalized: NormalizedMediaRecord = {
    id: record.id,
    mimeType,
    fullBuffer,
    thumbBuffer,
    ...(originalFullBuffer ? { originalFullBuffer } : {}),
    ...(record.meta !== undefined ? { meta: record.meta } : {}),
    ...(record.createdAt !== undefined ? { createdAt: record.createdAt } : {}),
    ...(record.rev !== undefined ? { rev: record.rev } : {}),
  };

  return normalized;
}
