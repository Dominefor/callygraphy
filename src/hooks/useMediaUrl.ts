import { useEffect, useState } from 'react';
import {
  acquireMediaUrl,
  getCachedMediaUrlSnapshot,
  subscribeMediaChange,
  type MediaVariant,
} from '../services/mediaUrlCache';
import type { MediaRecord } from '../types/models';
import { getMedia } from '../utils/db';
import { invalidateThumbCache } from './thumbCache';

export { invalidateThumbCache };

export interface MediaUrlState {
  url: string | null;
  meta: MediaRecord['meta'] | null;
  resolvedVariant: MediaVariant;
  status: 'idle' | 'loading' | 'ready' | 'error';
  errorReason: string | null;
}

export function useMediaUrlState(
  mediaId: string | undefined,
  variant: MediaVariant = 'thumb',
  rev = 0
): MediaUrlState {
  const [changeTick, setChangeTick] = useState(0);
  const [state, setState] = useState<MediaUrlState>(() => {
    if (!mediaId) {
      return {
        url: null,
        meta: null,
        resolvedVariant: variant,
        status: 'idle',
        errorReason: null,
      };
    }
    const cached = getCachedMediaUrlSnapshot(mediaId, variant, rev);
    if (cached) {
      return {
        url: cached.url,
        meta: cached.meta,
        resolvedVariant: cached.resolvedVariant,
        status: 'ready',
        errorReason: null,
      };
    }
    return {
      url: null,
      meta: null,
      resolvedVariant: variant,
      status: 'loading',
      errorReason: null,
    };
  });

  useEffect(() => {
    if (!mediaId) return;
    return subscribeMediaChange(mediaId, () => {
      setChangeTick((t) => t + 1);
    });
  }, [mediaId]);

  useEffect(() => {
    if (!mediaId) {
      setState({
        url: null,
        meta: null,
        resolvedVariant: variant,
        status: 'idle',
        errorReason: null,
      });
      return;
    }

    const cached = getCachedMediaUrlSnapshot(mediaId, variant, rev);
    if (cached) {
      setState({
        url: cached.url,
        meta: cached.meta,
        resolvedVariant: cached.resolvedVariant,
        status: 'ready',
        errorReason: null,
      });
      return;
    }

    let cancelled = false;
    setState((prev) => ({
      ...prev,
      status: prev.url ? 'ready' : 'loading',
      errorReason: null,
    }));

    acquireMediaUrl(mediaId, variant, { rev })
      .then((snap) => {
        if (cancelled) return;
        setState({
          url: snap.url,
          meta: snap.meta,
          resolvedVariant: snap.resolvedVariant,
          status: 'ready',
          errorReason: null,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setState({
          url: null,
          meta: null,
          resolvedVariant: variant,
          status: 'error',
          errorReason: err instanceof Error ? err.message : 'Ошибка чтения файла',
        });
      });

    // ВАЖНО: Никогда не вызываем URL.revokeObjectURL здесь в cleanup!
    // Жизненным циклом URL управляет единый кэш src/services/mediaUrlCache.ts.
    return () => {
      cancelled = true;
    };
  }, [mediaId, variant, rev, changeTick]);

  return state;
}

/**
 * Загружает миниатюру или полное изображение из IndexedDB через единый кэш ObjectURL.
 */
export function useMediaUrl(
  mediaId: string | undefined,
  variant: MediaVariant = 'thumb',
  rev = 0
): string | null {
  return useMediaUrlState(mediaId, variant, rev).url;
}

export function useMediaRecord(mediaId: string | undefined, rev = 0): MediaRecord | null {
  const [record, setRecord] = useState<MediaRecord | null>(null);
  const [changeTick, setChangeTick] = useState(0);

  useEffect(() => {
    if (!mediaId) return;
    return subscribeMediaChange(mediaId, () => {
      setChangeTick((t) => t + 1);
    });
  }, [mediaId]);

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
  }, [mediaId, rev, changeTick]);

  return record;
}
