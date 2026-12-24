import { useEffect, useState } from 'react';
import { useMediaRecord, useMediaUrl } from '../hooks/useMediaUrl';
import { renderEditedCanvas } from '../utils/image';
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
  const rawUrl = useMediaUrl(mediaId, variant);
  const record = useMediaRecord(mediaId, refreshKey);
  const [renderedUrl, setRenderedUrl] = useState<string | null>(null);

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
    if (!needsCanvas || !record) {
      setRenderedUrl(null);
      return;
    }

    let cancelled = false;
    let outUrl: string | null = null;
    const blob = variant === 'thumb' ? record.thumbBlob : record.fullBlob;
    const maxSide = variant === 'thumb' ? 420 : 1440;

    renderEditedCanvas(blob, record.meta.editState, {
      overrideCleanInk,
      maxSide,
    })
      .then((canvas) => {
        if (cancelled) return;
        canvas.toBlob(
          (b) => {
            if (cancelled || !b) return;
            outUrl = URL.createObjectURL(b);
            setRenderedUrl(outUrl);
          },
          'image/jpeg',
          variant === 'thumb' ? 0.8 : 0.88
        );
      })
      .catch(() => {
        if (!cancelled) setRenderedUrl(null);
      });

    return () => {
      cancelled = true;
      if (outUrl) URL.revokeObjectURL(outUrl);
    };
  }, [needsCanvas, record, overrideCleanInk, variant, refreshKey]);

  const src = renderedUrl ?? rawUrl;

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
      className={`object-cover select-none ${className}`}
    />
  );
}
