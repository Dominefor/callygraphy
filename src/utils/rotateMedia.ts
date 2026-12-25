import type { PhotoEditState, PhotoQualityPreset } from '../types/models';
import { getMedia, saveMediaGeometryAtomic } from './db';
import { bakeGeometryToBlobs, DEFAULT_EDIT_STATE } from './image';
import { mediaFieldToBlob, mediaFieldToBuffer } from './mediaStorage';

const perMediaQueue = new Map<string, Promise<void>>();

export interface RotateMediaResult {
  mediaId: string;
  rotate: 0 | 90 | 180 | 270;
  rev: number;
  width: number;
  height: number;
}

/**
 * Сериализованный поворот кадра на ±90° строго через ArrayBuffer в IndexedDB
 * (защита от гонок и WebKit Bug #188438).
 */
export function rotateMedia90(
  mediaId: string,
  delta: -90 | 90,
  options?: {
    qualityPreset?: PhotoQualityPreset;
    entryId?: string;
    photoEditState?: Partial<PhotoEditState>;
  }
): Promise<RotateMediaResult> {
  const qualityPreset = options?.qualityPreset ?? 'sharp';
  const prev = perMediaQueue.get(mediaId) ?? Promise.resolve();

  const task = prev
    .catch(() => undefined)
    .then(async (): Promise<RotateMediaResult> => {
      const rec = await getMedia(mediaId);
      if (!rec) {
        throw new Error('Файл изображения не найден в IndexedDB');
      }

      const originalRaw = rec.originalFullBuffer ?? rec.originalFullBlob;
      const fallbackRaw = rec.fullBuffer ?? rec.fullBlob;
      const hasOriginal = Boolean(originalRaw);
      const sourceRaw = originalRaw ?? fallbackRaw;
      const mime = rec.meta.mimeType || 'image/jpeg';
      const sourceBlob = mediaFieldToBlob(sourceRaw, mime);

      if (!sourceBlob || sourceBlob.size <= 0) {
        throw new Error('Не удалось прочитать исходный кадр для поворота');
      }

      const normalizedDelta = (((delta % 360) + 360) % 360) as 0 | 90 | 180 | 270;
      const baseEdit: PhotoEditState = {
        ...DEFAULT_EDIT_STATE,
        ...rec.meta.editState,
        ...(options?.photoEditState ?? {}),
      };

      const nextRotate = hasOriginal
        ? ((((baseEdit.rotate ?? 0) + delta) % 360 + 360) % 360 as 0 | 90 | 180 | 270)
        : normalizedDelta;

      const renderEdit: PhotoEditState = hasOriginal
        ? { ...baseEdit, rotate: nextRotate }
        : {
            ...baseEdit,
            rotate: normalizedDelta,
            tiltDeg: 0,
            crop: undefined,
            perspective: undefined,
          };

      const baked = await bakeGeometryToBlobs(sourceBlob, renderEdit, qualityPreset);
      const [fullBuffer, thumbBuffer, originalFullBuffer] = await Promise.all([
        baked.fullBlob.arrayBuffer(),
        baked.thumbBlob.arrayBuffer(),
        mediaFieldToBuffer(sourceRaw),
      ]);

      const saved = await saveMediaGeometryAtomic(
        {
          id: rec.id,
          fullBuffer,
          thumbBuffer,
          originalFullBuffer,
          meta: {
            ...rec.meta,
            width: baked.width,
            height: baked.height,
            editState: renderEdit,
            geometryBaked: true,
          },
        },
        options?.entryId,
        {
          rotate: nextRotate,
          ...(hasOriginal
            ? {}
            : { tiltDeg: 0, crop: undefined, perspective: undefined }),
        }
      );

      return {
        mediaId: rec.id,
        rotate: nextRotate,
        rev: saved.meta.rev ?? Date.now(),
        width: baked.width,
        height: baked.height,
      };
    });

  const settled = task.then(
    () => undefined,
    () => undefined
  );
  perMediaQueue.set(mediaId, settled);
  settled.finally(() => {
    if (perMediaQueue.get(mediaId) === settled) {
      perMediaQueue.delete(mediaId);
    }
  });

  return task;
}
