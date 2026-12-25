import type { TempFrameRecord } from '../types/models';

export const TEMP_FRAME_TTL_MS = 24 * 60 * 60 * 1000;

export function isTempFrameExpired(createdAt: number, now = Date.now()): boolean {
  return now - createdAt > TEMP_FRAME_TTL_MS;
}

export function reorderTempFrames<T extends { id: string; order: number }>(
  frames: T[],
  fromIndex: number,
  toIndex: number
): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= frames.length ||
    toIndex >= frames.length ||
    fromIndex === toIndex
  ) {
    return frames;
  }
  const copy = frames.slice();
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy.map((item, idx) => ({ ...item, order: idx }));
}

export function normalizeTempFrameOrder<T extends { order: number }>(frames: T[]): T[] {
  return frames.map((item, idx) => ({ ...item, order: idx }));
}

export function rotateTempFrameState(
  current: 0 | 90 | 180 | 270,
  deltaDeg: 90 | -90 = 90
): 0 | 90 | 180 | 270 {
  const next = (((current + deltaDeg) % 360) + 360) % 360;
  return (next === 90 || next === 180 || next === 270 ? next : 0) as 0 | 90 | 180 | 270;
}

export function makeTempFrameRecord(params: {
  id: string;
  order: number;
  fullBuffer: ArrayBuffer;
  thumbBuffer: ArrayBuffer;
  mimeType?: string;
  width: number;
  height: number;
  createdAt?: number;
}): TempFrameRecord {
  return {
    id: params.id,
    order: params.order,
    createdAt: params.createdAt ?? Date.now(),
    fullBuffer: params.fullBuffer,
    thumbBuffer: params.thumbBuffer,
    mimeType: params.mimeType || 'image/jpeg',
    width: params.width,
    height: params.height,
    rotate: 0,
    toneMode: 'original',
  };
}
