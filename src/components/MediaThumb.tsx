import { useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { useMediaRecord, useMediaUrlState } from '../hooks/useMediaUrl';
import { canvasToJpegBlob, releaseCanvas, renderEditedCanvas } from '../utils/image';
import { UmeFlowerMark } from './brand/UmeFlowerMark';

interface MediaThumbProps {
  mediaId?: string;
  alt: string;
  variant?: 'thumb' | 'full';
  overrideCleanInk?: boolean;
  className?: string;
  refreshKey?: number;
}

/**
 * Показывает фото из IndexedDB. Для полного просмотра или обратимого фильтра
 * «Чистая тушь» рисует изображение через обратимый рендер-пайплайн без перезаписи оригинала.
 */
export function MediaThumb({
  mediaId,
  alt,
  variant = 'thumb',
  overrideCleanInk,
  className = '',
  refreshKey = 0,
}: MediaThumbProps) {
  const urlState = useMediaUrlState(mediaId, variant, refreshKey);
  const record = useMediaRecord(mediaId, refreshKey);
  const [renderedUrl, setRenderedUrl] = useState<string | null>(null);
  const [renderFailed, setRenderFailed] = useState(false);
  const [imgDecodeFailed, setImgDecodeFailed] = useState(false);

  const needsCanvas = Boolean(
    record &&
      (variant === 'full' ||
        record.meta.editState.rotate !== 0 ||
        record.meta.editState.perspective ||
        record.meta.editState.crop ||
        (overrideCleanInk ?? record.meta.editState.cleanInk) ||
        record.meta.editState.contrast !== 1 ||
        record.meta.editState.brightness !== 1)
  );

  useEffect(() => {
    setRenderFailed(false);
    if (!needsCanvas || !record) {
      setRenderedUrl(null);
      return;
    }

    let cancelled = false;
    let outUrl: string | null = null;
    const blob = variant === 'thumb' ? record.thumbBlob : record.fullBlob;
    const maxSide = variant === 'thumb' ? 380 : 1440;

    if (!(blob instanceof Blob) || blob.size <= 0) {
      setRenderedUrl(null);
      setRenderFailed(true);
      return;
    }

    renderEditedCanvas(blob, record.meta.editState, {
      overrideCleanInk,
      maxSide,
    })
      .then(async (canvas) => {
        try {
          if (cancelled) return;
          const outBlob = await canvasToJpegBlob(canvas, variant === 'thumb' ? 0.76 : 0.86);
          if (cancelled) return;
          outUrl = URL.createObjectURL(outBlob);
          setRenderedUrl(outUrl);
        } finally {
          releaseCanvas(canvas);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRenderedUrl(null);
          setRenderFailed(true);
        }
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
  }, [needsCanvas, record, overrideCleanInk, variant, refreshKey]);

  const src = renderedUrl ?? urlState.url;

  useEffect(() => {
    setImgDecodeFailed(false);
  }, [src, mediaId]);

  const hasReadError = Boolean(
    mediaId && (urlState.status === 'error' || renderFailed || imgDecodeFailed)
  );

  if (hasReadError) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1 p-2 text-center bg-[var(--surface-2)] text-[#C82E2E] dark:text-[#FF8E8E] ${className}`}
        role="img"
        aria-label={`${alt}: ошибка чтения файла`}
      >
        <AlertCircle size={18} className="shrink-0" />
        <span className="text-[11px] font-semibold leading-tight">Ошибка чтения файла</span>
      </div>
    );
  }

  if (!src) {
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
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setImgDecodeFailed(true)}
      className={`object-cover select-none ${className}`}
    />
  );
}
