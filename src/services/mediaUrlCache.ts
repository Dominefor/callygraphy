import type { MediaRecord, PhotoEditState } from '../types/models';
import { getMedia } from '../utils/db';
import { mediaFieldToBlob } from '../utils/mediaStorage';

export type MediaVariant = 'thumb' | 'full';

export interface MediaUrlSnapshot {
  url: string;
  meta: MediaRecord['meta'];
  resolvedVariant: MediaVariant;
}

const DEFAULT_REVOKE_DELAY_MS = 2500;

const urlCache = new Map<string, MediaUrlSnapshot>();
const inflightReads = new Map<string, Promise<MediaUrlSnapshot>>();
const mediaMetaCache = new Map<string, MediaRecord['meta']>();
const pendingRevokeTimers = new Map<string, ReturnType<typeof setTimeout>>();
const mediaListeners = new Map<string, Set<() => void>>();

/**
 * Формирует стабильный ключ кэша вида `${mediaId}:${variant}:${rev}`.
 */
export function buildMediaUrlCacheKey(
  mediaId: string,
  variant: MediaVariant,
  rev = 0
): string {
  return `${mediaId}:${variant}:${rev}`;
}

/**
 * Вычисляет неразрушающий CSS-фильтр для мгновенного отображения «Чистой туши»,
 * яркости и контраста без перезаписи Blob в IndexedDB.
 */
export function buildImageCssFilter(
  editState?: Partial<PhotoEditState> | null,
  overrideCleanInk?: boolean
): string | undefined {
  if (!editState && overrideCleanInk === undefined) return undefined;
  const cleanInk = overrideCleanInk ?? Boolean(editState?.cleanInk);
  const autoPaper = !cleanInk && Boolean(editState?.autoPaper);
  const contrast = editState?.contrast ?? 1;
  const brightness = editState?.brightness ?? 1;

  if (cleanInk) {
    const c = Number((1.42 * contrast).toFixed(3));
    const b = Number((1.06 * brightness).toFixed(3));
    return `grayscale(1) contrast(${c}) brightness(${b})`;
  }

  if (autoPaper) {
    // Gently brighten warm/grey lamp paper while keeping ink deep and red seal vibrant
    const c = Number((1.16 * contrast).toFixed(3));
    const b = Number((1.1 * brightness).toFixed(3));
    return `contrast(${c}) brightness(${b}) saturate(1.06)`;
  }

  const parts: string[] = [];
  if (Math.abs(contrast - 1) > 0.001) {
    parts.push(`contrast(${Number(contrast.toFixed(3))})`);
  }
  if (Math.abs(brightness - 1) > 0.001) {
    parts.push(`brightness(${Number(brightness.toFixed(3))})`);
  }
  return parts.length > 0 ? parts.join(' ') : undefined;
}

function safeRevokeObjectUrl(url: string): void {
  try {
    URL.revokeObjectURL(url);
  } catch {
    // Ignore revoke failures
  }
}

function scheduleRevokeUrl(url: string, delayMs = DEFAULT_REVOKE_DELAY_MS): void {
  if (!url) return;
  const existing = pendingRevokeTimers.get(url);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    pendingRevokeTimers.delete(url);
    // Не отзываем URL, если он всё ещё активно числится в кэше
    for (const entry of urlCache.values()) {
      if (entry.url === url) return;
    }
    safeRevokeObjectUrl(url);
  }, delayMs);
  pendingRevokeTimers.set(url, timer);
}

/**
 * Безопасно превращает Blob из IndexedDB в пригодный для ObjectURL Blob,
 * включая резервный путь через arrayBuffer() для отсоединившихся хэндлов iOS WebKit.
 */
export async function ensureReadableMediaBlob(
  blob: Blob | undefined | null,
  fallbackMime = 'image/jpeg',
  forceMaterialize = false
): Promise<Blob> {
  if (!(blob instanceof Blob) || blob.size <= 0) {
    throw new Error('Пустой или отсутствующий Blob');
  }

  if (!forceMaterialize) {
    return blob;
  }

  const buf = await blob.arrayBuffer();
  if (!buf || buf.byteLength <= 0) {
    throw new Error('Не удалось прочитать байты Blob из IndexedDB');
  }
  return new Blob([buf], { type: blob.type || fallbackMime });
}

export function getCachedMediaUrlSnapshot(
  mediaId: string,
  variant: MediaVariant,
  rev?: number
): MediaUrlSnapshot | undefined {
  const effectiveRev = rev ?? mediaMetaCache.get(mediaId)?.rev ?? 0;
  return urlCache.get(buildMediaUrlCacheKey(mediaId, variant, effectiveRev));
}

export function getCachedMediaMeta(mediaId: string): MediaRecord['meta'] | undefined {
  return mediaMetaCache.get(mediaId);
}

export function subscribeMediaChange(mediaId: string, listener: () => void): () => void {
  let set = mediaListeners.get(mediaId);
  if (!set) {
    set = new Set();
    mediaListeners.set(mediaId, set);
  }
  set.add(listener);
  return () => {
    const current = mediaListeners.get(mediaId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      mediaListeners.delete(mediaId);
    }
  };
}

export function notifyMediaChange(mediaId: string): void {
  const set = mediaListeners.get(mediaId);
  if (!set) return;
  for (const fn of Array.from(set)) {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  }
}

/**
 * Обновляет метаданные (например, неразрушающий флаг cleanInk) в кэше
 * без пересоздания или отзыва ObjectURL.
 */
export function updateMediaMetaInCache(
  mediaId: string,
  nextMeta: MediaRecord['meta']
): void {
  mediaMetaCache.set(mediaId, nextMeta);
  const prefix = `${mediaId}:`;
  for (const [k, snap] of urlCache.entries()) {
    if (k.startsWith(prefix)) {
      urlCache.set(k, { ...snap, meta: nextMeta });
    }
  }
  notifyMediaChange(mediaId);
}

/**
 * Инвалидирует кэш URL для mediaId.
 * При обновлении (delayed) освобождает старый ObjectURL с задержкой,
 * чтобы соседние компоненты успели перерисовать новый URL без мигания ошибки.
 * При удалении (immediate) освобождает мгновенно.
 */
export function invalidateMediaUrlCache(
  mediaIds?: string[],
  options?: { immediate?: boolean; delayMs?: number }
): void {
  const immediate = options?.immediate ?? false;
  const delayMs = options?.delayMs ?? DEFAULT_REVOKE_DELAY_MS;

  if (!mediaIds) {
    for (const [key, entry] of urlCache.entries()) {
      if (immediate) {
        const t = pendingRevokeTimers.get(entry.url);
        if (t) {
          clearTimeout(t);
          pendingRevokeTimers.delete(entry.url);
        }
        safeRevokeObjectUrl(entry.url);
      } else {
        scheduleRevokeUrl(entry.url, delayMs);
      }
      urlCache.delete(key);
    }
    if (immediate) {
      mediaMetaCache.clear();
    }
    inflightReads.clear();
    return;
  }

  for (const id of mediaIds) {
    const prefix = `${id}:`;
    for (const [key, entry] of urlCache.entries()) {
      if (key.startsWith(prefix)) {
        if (immediate) {
          const t = pendingRevokeTimers.get(entry.url);
          if (t) {
            clearTimeout(t);
            pendingRevokeTimers.delete(entry.url);
          }
          safeRevokeObjectUrl(entry.url);
        } else {
          scheduleRevokeUrl(entry.url, delayMs);
        }
        urlCache.delete(key);
      }
    }
    for (const key of inflightReads.keys()) {
      if (key.startsWith(prefix)) {
        inflightReads.delete(key);
      }
    }
    if (immediate) {
      mediaMetaCache.delete(id);
    }
    notifyMediaChange(id);
  }
}

/**
 * Загружает и кэширует ObjectURL для mediaId + variant + rev,
 * с автоматическим откатом на материализацию arrayBuffer и запасной вариант (full <-> thumb).
 */
export async function acquireMediaUrl(
  mediaId: string,
  variant: MediaVariant = 'thumb',
  options?: { rev?: number; forceMaterialize?: boolean }
): Promise<MediaUrlSnapshot> {
  const revHint = options?.rev ?? mediaMetaCache.get(mediaId)?.rev ?? 0;
  const cacheKey = buildMediaUrlCacheKey(mediaId, variant, revHint);

  if (!options?.forceMaterialize) {
    const cached = urlCache.get(cacheKey);
    if (cached) return cached;

    const inflight = inflightReads.get(cacheKey);
    if (inflight) return inflight;
  }

  const readPromise = (async (): Promise<MediaUrlSnapshot> => {
    const rec = await getMedia(mediaId);
    if (!rec) {
      throw new Error('Файл не найден в IndexedDB');
    }

    const actualRev = rec.meta.rev ?? 0;
    mediaMetaCache.set(mediaId, rec.meta);
    const actualKey = buildMediaUrlCacheKey(mediaId, variant, actualRev);

    if (!options?.forceMaterialize) {
      const exactCached = urlCache.get(actualKey);
      if (exactCached) return exactCached;
    } else {
      const stale = urlCache.get(actualKey);
      if (stale) {
        urlCache.delete(actualKey);
        scheduleRevokeUrl(stale.url);
      }
    }

    const fallbackVariant: MediaVariant = variant === 'full' ? 'thumb' : 'full';
    const mime = rec.meta.mimeType || 'image/jpeg';
    const getVariantRaw = (v: MediaVariant): ArrayBuffer | Blob | undefined =>
      v === 'full'
        ? rec.fullBuffer ?? rec.fullBlob
        : rec.thumbBuffer ?? rec.thumbBlob;

    const candidates: Array<{ variant: MediaVariant; raw: ArrayBuffer | Blob | undefined }> = [
      { variant, raw: getVariantRaw(variant) },
      { variant: fallbackVariant, raw: getVariantRaw(fallbackVariant) },
    ];

    let lastErr: unknown = null;
    for (const cand of candidates) {
      if (!cand.raw) continue;
      try {
        const directBlob = mediaFieldToBlob(cand.raw, cand.variant === 'thumb' ? 'image/jpeg' : mime);
        if (!directBlob || directBlob.size <= 0) continue;

        const isArrayBufferSource = !(cand.raw instanceof Blob);
        const attempts =
          isArrayBufferSource || !options?.forceMaterialize ? [false] : [true];
        for (const materialize of attempts) {
          const safeBlob = isArrayBufferSource
            ? directBlob
            : await ensureReadableMediaBlob(directBlob, mime, materialize);
          const url = URL.createObjectURL(safeBlob);
          const snapshot: MediaUrlSnapshot = {
            url,
            meta: rec.meta,
            resolvedVariant: cand.variant,
          };
          urlCache.set(actualKey, snapshot);
          if (cacheKey !== actualKey) {
            urlCache.set(cacheKey, snapshot);
          }
          return snapshot;
        }
      } catch (err) {
        lastErr = err;
        // Try materializing legacy Blob if direct slice failed
        if (cand.raw instanceof Blob) {
          try {
            const safeBlob = await ensureReadableMediaBlob(cand.raw, mime, true);
            const url = URL.createObjectURL(safeBlob);
            const snapshot: MediaUrlSnapshot = {
              url,
              meta: rec.meta,
              resolvedVariant: cand.variant,
            };
            urlCache.set(actualKey, snapshot);
            if (cacheKey !== actualKey) {
              urlCache.set(cacheKey, snapshot);
            }
            return snapshot;
          } catch (matErr) {
            lastErr = matErr;
          }
        }
      }
    }

    throw lastErr instanceof Error ? lastErr : new Error('Повреждённый или пустой файл');
  })();

  if (!options?.forceMaterialize) {
    inflightReads.set(cacheKey, readPromise);
  }
  try {
    return await readPromise;
  } finally {
    inflightReads.delete(cacheKey);
  }
}

export function clearMediaCacheForTests(): void {
  for (const timer of pendingRevokeTimers.values()) {
    clearTimeout(timer);
  }
  pendingRevokeTimers.clear();
  urlCache.clear();
  inflightReads.clear();
  mediaMetaCache.clear();
  mediaListeners.clear();
}
