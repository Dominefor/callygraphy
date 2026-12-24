import { useEffect, useState } from 'react';
import { getMedia } from '../utils/db';
import type { MediaRecord } from '../types/models';
import { invalidateThumbCache, thumbUrlCache } from './thumbCache';

export { invalidateThumbCache };

export interface MediaUrlState {
  url: string | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
  errorReason: string | null;
}

export function useMediaUrlState(
  mediaId: string | undefined,
  variant: 'thumb' | 'full' = 'thumb',
  refreshKey = 0
): MediaUrlState {
  const [state, setState] = useState<MediaUrlState>(() => {
    if (!mediaId) return { url: null, status: 'idle', errorReason: null };
    if (variant === 'thumb' && thumbUrlCache.has(mediaId)) {
      return { url: thumbUrlCache.get(mediaId)!, status: 'ready', errorReason: null };
    }
    return { url: null, status: 'loading', errorReason: null };
  });

  useEffect(() => {
    if (!mediaId) {
      setState({ url: null, status: 'idle', errorReason: null });
      return;
    }
    if (variant === 'thumb' && refreshKey === 0 && thumbUrlCache.has(mediaId)) {
      setState({ url: thumbUrlCache.get(mediaId)!, status: 'ready', errorReason: null });
      return;
    }

    let cancelled = false;
    let localFullUrl: string | null = null;
    setState((prev) => ({ ...prev, status: 'loading', errorReason: null }));

    getMedia(mediaId)
      .then((rec) => {
        if (cancelled) return;
        if (!rec) {
          setState({ url: null, status: 'error', errorReason: 'Файл не найден в базе' });
          return;
        }
        const blob = variant === 'thumb' ? rec.thumbBlob : rec.fullBlob;
        if (!(blob instanceof Blob) || blob.size <= 0) {
          setState({ url: null, status: 'error', errorReason: 'Повреждённый или пустой файл' });
          return;
        }

        const nextUrl = URL.createObjectURL(blob);
        if (variant === 'thumb') {
          const prevCached = thumbUrlCache.get(mediaId);
          if (prevCached && prevCached !== nextUrl) {
            try {
              URL.revokeObjectURL(prevCached);
            } catch {
              // Ignore
            }
          }
          thumbUrlCache.set(mediaId, nextUrl);
        } else {
          localFullUrl = nextUrl;
        }

        setState({ url: nextUrl, status: 'ready', errorReason: null });
      })
      .catch(() => {
        if (!cancelled) {
          setState({ url: null, status: 'error', errorReason: 'Ошибка чтения из IndexedDB' });
        }
      });

    return () => {
      cancelled = true;
      // Никогда не отзываем активный thumb ObjectURL при размонтировании карточки;
      // отзываем только временный full-вариант или при явной инвалидации кэша.
      if (localFullUrl && variant === 'full') {
        try {
          URL.revokeObjectURL(localFullUrl);
        } catch {
          // Ignore
        }
      }
    };
  }, [mediaId, variant, refreshKey]);

  return state;
}

/**
 * Загружает миниатюру или полное изображение из IndexedDB и безопасно освобождает ObjectURL.
 */
export function useMediaUrl(
  mediaId: string | undefined,
  variant: 'thumb' | 'full' = 'thumb',
  refreshKey = 0
): string | null {
  return useMediaUrlState(mediaId, variant, refreshKey).url;
}

export function useMediaRecord(mediaId: string | undefined, refreshKey = 0): MediaRecord | null {
  const [record, setRecord] = useState<MediaRecord | null>(null);

  useEffect(() => {
    if (!mediaId) {
      setRecord(null);
      return;
    }
    let cancelled = false;
    getMedia(mediaId)
      .then((rec) => {
        if (!cancelled) setRecord(rec ?? null);
      })
      .catch(() => {
        if (!cancelled) setRecord(null);
      });
    return () => {
      cancelled = true;
    };
  }, [mediaId, refreshKey]);

  return record;
}
