import { useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { useMediaUrlState } from '../hooks/useMediaUrl';
import {
  acquireMediaUrl,
  buildImageCssFilter,
  type MediaVariant,
} from '../services/mediaUrlCache';
import type { PhotoEditState } from '../types/models';
import { getMedia } from '../utils/db';
import { canvasToJpegBlob, releaseCanvas, renderEditedCanvas } from '../utils/image';
import { mediaFieldToBlob } from '../utils/mediaStorage';
import { UmeFlowerMark } from './brand/UmeFlowerMark';

export interface MediaImageProps {
  mediaId?: string;
  alt: string;
  variant?: MediaVariant;
  overrideCleanInk?: boolean;
  overrideEditState?: Partial<PhotoEditState>;
  className?: string;
  refreshKey?: number;
  compactError?: boolean;
  lazy?: boolean;
  draggable?: boolean;
}

/**
 * Единый компонент отображения фото из IndexedDB с защитой от гонок ObjectURL:
 * - Не пересжимает Blob при переключении «Чистая тушь» (применяет неразрушающий CSS-фильтр);
 * - Сбрасывает состояние ошибки при изменении mediaId / variant / rev;
 * - При сбое декодирования пытается материализовать Blob через arrayBuffer и переключиться full <-> thumb;
 * - На узких миниатюрах (< 100px) при ошибке показывает только аккуратную иконку без текста.
 */
export function MediaImage({
  mediaId,
  alt,
  variant = 'thumb',
  overrideCleanInk,
  overrideEditState,
  className = '',
  refreshKey = 0,
  compactError,
  lazy = false,
  draggable = false,
}: MediaImageProps) {
  const urlState = useMediaUrlState(mediaId, variant, refreshKey);
  const [recoveryUrl, setRecoveryUrl] = useState<string | null>(null);
  const [legacyGeomUrl, setLegacyGeomUrl] = useState<string | null>(null);
  const [decodeFailed, setDecodeFailed] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const recoveryTriedRef = useRef<string | null>(null);
  const errBoxRef = useRef<HTMLDivElement | null>(null);
  const [isNarrowBox, setIsNarrowBox] = useState(false);

  const rev = urlState.meta?.rev ?? 0;

  // Сброс состояний ошибки и резервного URL при смене источника/версии
  useEffect(() => {
    setDecodeFailed(false);
    setRecoveryUrl(null);
    setRecovering(false);
    recoveryTriedRef.current = null;
  }, [mediaId, variant, refreshKey, urlState.url, rev]);

  // Совместимость со старыми записями, где поворот/перспектива/кроп не были запечены в Blob
  const editState = urlState.meta?.editState;
  const needsLegacyGeom = Boolean(
    mediaId &&
      urlState.meta &&
      !urlState.meta.geometryBaked &&
      editState &&
      (editState.rotate !== 0 || Boolean(editState.perspective) || Boolean(editState.crop))
  );

  useEffect(() => {
    if (!needsLegacyGeom || !mediaId) {
      setLegacyGeomUrl(null);
      return;
    }
    let cancelled = false;
    let outUrl: string | null = null;
    getMedia(mediaId)
      .then(async (rec) => {
        if (!rec || cancelled) return;
        const raw =
          variant === 'full'
            ? rec.fullBuffer ?? rec.fullBlob
            : rec.thumbBuffer ?? rec.thumbBlob;
        const blob = mediaFieldToBlob(raw, rec.meta.mimeType || 'image/jpeg');
        if (!blob || blob.size <= 0) return;
        const canvas = await renderEditedCanvas(blob, rec.meta.editState, {
          maxSide: variant === 'full' ? 1600 : 720,
          geometryBaked: false,
          skipFilters: true,
        });
        try {
          if (cancelled) return;
          const outBlob = await canvasToJpegBlob(canvas, variant === 'full' ? 0.88 : 0.84);
          if (cancelled) return;
          outUrl = URL.createObjectURL(outBlob);
          setLegacyGeomUrl(outUrl);
        } finally {
          releaseCanvas(canvas);
        }
      })
      .catch(() => {
        if (!cancelled) setLegacyGeomUrl(null);
      });

    return () => {
      cancelled = true;
      if (outUrl) {
        try {
          URL.revokeObjectURL(outUrl);
        } catch {
          // Ignore
        }
      }
    };
  }, [needsLegacyGeom, mediaId, variant, rev, refreshKey]);

  const activeSrc = legacyGeomUrl ?? recoveryUrl ?? urlState.url;
  const effectiveEditState: Partial<PhotoEditState> | undefined =
    urlState.meta?.editState || overrideEditState
      ? { ...(urlState.meta?.editState ?? {}), ...(overrideEditState ?? {}) }
      : undefined;
  const filterCss = buildImageCssFilter(effectiveEditState, overrideCleanInk);
  const hasReadError = Boolean(
    mediaId && !recovering && (decodeFailed || (urlState.status === 'error' && !recoveryUrl))
  );

  useEffect(() => {
    if (!hasReadError || compactError !== undefined) return;
    const el = errBoxRef.current;
    if (!el) return;
    const updateWidth = () => {
      setIsNarrowBox(el.getBoundingClientRect().width < 100);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasReadError, compactError]);

  const handleImgError = () => {
    if (!mediaId) {
      setDecodeFailed(true);
      return;
    }
    const attemptKey = `${mediaId}:${variant}:${rev}:${refreshKey}`;
    if (recoveryTriedRef.current === attemptKey) {
      setRecovering(false);
      setDecodeFailed(true);
      return;
    }
    recoveryTriedRef.current = attemptKey;
    setRecovering(true);

    const fallbackVar: MediaVariant = variant === 'full' ? 'thumb' : 'full';
    acquireMediaUrl(mediaId, variant, { rev, forceMaterialize: true })
      .then((snap) => {
        setRecoveryUrl(snap.url);
        setDecodeFailed(false);
        setRecovering(false);
      })
      .catch(() =>
        acquireMediaUrl(mediaId, fallbackVar, { rev, forceMaterialize: true })
          .then((snap) => {
            setRecoveryUrl(snap.url);
            setDecodeFailed(false);
            setRecovering(false);
          })
          .catch(() => {
            setRecovering(false);
            setDecodeFailed(true);
          })
      );
  };

  if (hasReadError) {
    const showCompact = compactError ?? isNarrowBox;
    return (
      <div
        ref={errBoxRef}
        className={`flex flex-col items-center justify-center gap-1 p-1.5 text-center bg-[var(--surface-2)] text-[#C82E2E] dark:text-[#FF8E8E] ${className}`}
        role="img"
        aria-label={`${alt}: ошибка чтения файла`}
      >
        <AlertCircle size={18} className="shrink-0" />
        {!showCompact && (
          <span className="text-[11px] font-semibold leading-tight">Ошибка чтения файла</span>
        )}
      </div>
    );
  }

  if (!activeSrc) {
    return (
      <div
        className={`flex items-center justify-center bg-[var(--surface-2)] text-[var(--text-muted)] ${className}`}
        role="img"
        aria-label={alt}
      >
        <UmeFlowerMark size={28} color="rgba(255, 77, 77, 0.35)" centerColor="var(--surface-2)" />
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      loading={lazy ? 'lazy' : 'eager'}
      decoding="async"
      draggable={draggable}
      referrerPolicy="no-referrer"
      onError={handleImgError}
      style={filterCss ? { filter: filterCss } : undefined}
      className={`object-cover select-none ${className}`}
    />
  );
}
