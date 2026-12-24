import { useEffect, useState } from 'react';
import { getMedia } from '../utils/db';
import type { MediaRecord } from '../types/models';

const thumbCache = new Map<string, string>();

/**
 * Загружает миниатюру или полное изображение из IndexedDB и безопасно освобождает ObjectURL.
 */
export function useMediaUrl(mediaId: string | undefined, variant: 'thumb' | 'full' = 'thumb'): string | null {
  const [url, setUrl] = useState<string | null>(() => {
    if (!mediaId) return null;
    if (variant === 'thumb') return thumbCache.get(mediaId) ?? null;
    return null;
  });

  useEffect(() => {
    if (!mediaId) {
      setUrl(null);
      return;
    }
    if (variant === 'thumb' && thumbCache.has(mediaId)) {
      setUrl(thumbCache.get(mediaId)!);
      return;
    }

    let cancelled = false;
    let localUrl: string | null = null;

    getMedia(mediaId)
      .then((rec) => {
        if (cancelled || !rec) return;
        const blob = variant === 'thumb' ? rec.thumbBlob : rec.fullBlob;
        localUrl = URL.createObjectURL(blob);
        if (variant === 'thumb') {
          thumbCache.set(mediaId, localUrl);
        }
        setUrl(localUrl);
      })
      .catch(() => {
        if (!cancelled) setUrl(null);
      });

    return () => {
      cancelled = true;
      if (localUrl && variant === 'full') {
        URL.revokeObjectURL(localUrl);
      }
    };
  }, [mediaId, variant]);

  return url;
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
