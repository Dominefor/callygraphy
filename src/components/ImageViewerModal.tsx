import { useCallback, useEffect, useRef, useState } from 'react';
import { Brush, Minus, Plus, RotateCcw, X } from 'lucide-react';
import type { ReferenceAsset } from '../data/referenceAssets';
import { TRADITION_META } from '../data/catalog';
import { useBackStackEntry } from '../hooks/useBackStack';
import { useEdgeSwipeBack } from '../hooks/useEdgeSwipeBack';
import { useMediaUrlState } from '../hooks/useMediaUrl';
import { buildImageCssFilter } from '../services/mediaUrlCache';
import type { PhotoEditState } from '../types/models';
import { TraditionFlowerBadge } from './brand/TraditionFlowerBadge';

export interface ImageViewerModalProps {
  /** Заголовок просмотрщика */
  title: string;
  /** Подзаголовок (дата / музей / стиль) */
  subtitle?: string;
  /** Прямой URL изображения (blob/data/https) */
  src?: string | null;
  /** Или mediaId из IndexedDB */
  mediaId?: string;
  /** Опциональное переопределение фильтров фото (из PhotoItem.editState) */
  overrideEditState?: Partial<PhotoEditState>;
  /** Опциональный ключ обновления */
  refreshKey?: number;
  /** Или кастомный React-контент (например, ReferenceImage с fallback-заглушкой) */
  children?: React.ReactNode;
  /** Если передан эталон — показывает бейдж традиции и лицензию */
  asset?: ReferenceAsset;
  onClose: () => void;
  onCopyWork?: () => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.5;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getTouchDistance(t1: React.Touch, t2: React.Touch): number {
  return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
}

function getTouchMidpoint(t1: React.Touch, t2: React.Touch) {
  return {
    x: (t1.clientX + t2.clientX) / 2,
    y: (t1.clientY + t2.clientY) / 2,
  };
}

/**
 * Полноценный просмотрщик изображений с плавным нативным зумом без сторонних библиотек:
 * - щипок двумя пальцами (1× → 5×) с сохранением точки под пальцами;
 * - двойной тап (1× ↔ 2.5×);
 * - панорамирование одним пальцем / мышью при scale > 1;
 * - колёсико мышки на десктопе;
 * - свайп вниз для закрытия при scale === 1;
 * - компактные кнопки − / 100% / + и закрытие ×.
 */
export function ImageViewerModal({
  title,
  subtitle,
  src,
  mediaId,
  overrideEditState,
  refreshKey = 0,
  children,
  asset,
  onClose,
  onCopyWork,
}: ImageViewerModalProps) {
  useBackStackEntry(true, onClose);
  const mediaState = useMediaUrlState(mediaId, 'full', refreshKey);
  const resolvedSrc = src ?? mediaState.url ?? null;
  const effectiveEdit =
    mediaState.meta?.editState || overrideEditState
      ? { ...(mediaState.meta?.editState ?? {}), ...(overrideEditState ?? {}) }
      : undefined;
  const mediaFilter = !src && mediaId ? buildImageCssFilter(effectiveEdit) : undefined;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const edgeSwipe = useEdgeSwipeBack({
    enabled: scale <= 1.02,
    onBack: onClose,
  });
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dismissOffsetY, setDismissOffsetY] = useState(0);

  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const offsetRef = useRef(offset);
  offsetRef.current = offset;

  // Refs для мультитач-жестов и двойного тапа
  const pinchRef = useRef<{
    startDist: number;
    startScale: number;
    startOffset: { x: number; y: number };
    startMid: { x: number; y: number };
  } | null>(null);

  const panRef = useRef<{
    startX: number;
    startY: number;
    startOffset: { x: number; y: number };
    dismissing: boolean;
  } | null>(null);

  const lastTapRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });

  const resetZoom = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
    setDismissOffsetY(0);
  }, []);

  // Сбрасываем масштаб при смене фото
  useEffect(() => {
    resetZoom();
  }, [resolvedSrc, asset?.id, resetZoom]);

  // Закрытие по Escape + блокировка прокрутки фона
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const clampOffset = useCallback((ox: number, oy: number, nextScale: number) => {
    if (nextScale <= 1.01) return { x: 0, y: 0 };
    const rect = viewportRef.current?.getBoundingClientRect();
    const maxX = ((rect?.width ?? 360) * (nextScale - 1)) / 2 + 80;
    const maxY = ((rect?.height ?? 480) * (nextScale - 1)) / 2 + 80;
    return {
      x: clamp(ox, -maxX, maxX),
      y: clamp(oy, -maxY, maxY),
    };
  }, []);

  const zoomAroundPoint = useCallback(
    (nextScaleRaw: number, clientX?: number, clientY?: number) => {
      const prevScale = scaleRef.current;
      const nextScale = clamp(Number(nextScaleRaw.toFixed(2)), MIN_SCALE, MAX_SCALE);
      if (nextScale <= 1.01) {
        setScale(1);
        setOffset({ x: 0, y: 0 });
        return;
      }

      const rect = viewportRef.current?.getBoundingClientRect();
      if (rect && clientX !== undefined && clientY !== undefined) {
        const px = clientX - (rect.left + rect.width / 2);
        const py = clientY - (rect.top + rect.height / 2);
        const ratio = nextScale / prevScale;
        const nextX = px - (px - offsetRef.current.x) * ratio;
        const nextY = py - (py - offsetRef.current.y) * ratio;
        setScale(nextScale);
        setOffset(clampOffset(nextX, nextY, nextScale));
      } else {
        const ratio = nextScale / prevScale;
        setScale(nextScale);
        setOffset(
          clampOffset(offsetRef.current.x * ratio, offsetRef.current.y * ratio, nextScale)
        );
      }
    },
    [clampOffset]
  );

  // Колёсико мышки на десктопе (passive: false)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const delta = -e.deltaY * 0.0022;
      const factor = Math.exp(delta);
      zoomAroundPoint(scaleRef.current * factor, e.clientX, e.clientY);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [zoomAroundPoint]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      e.stopPropagation();
      panRef.current = null;
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      const mid = getTouchMidpoint(e.touches[0], e.touches[1]);
      pinchRef.current = {
        startDist: Math.max(10, dist),
        startScale: scaleRef.current,
        startOffset: { ...offsetRef.current },
        startMid: mid,
      };
      setIsDragging(true);
      setDismissOffsetY(0);
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      const now = Date.now();
      const last = lastTapRef.current;
      // Двойной тап (1× ↔ 2.5×)
      if (now - last.time < 290 && Math.hypot(t.clientX - last.x, t.clientY - last.y) < 32) {
        lastTapRef.current = { time: 0, x: 0, y: 0 };
        if (scaleRef.current > 1.1) {
          resetZoom();
        } else {
          zoomAroundPoint(DOUBLE_TAP_SCALE, t.clientX, t.clientY);
        }
        return;
      }
      lastTapRef.current = { time: now, x: t.clientX, y: t.clientY };

      panRef.current = {
        startX: t.clientX,
        startY: t.clientY,
        startOffset: { ...offsetRef.current },
        dismissing: scaleRef.current <= 1.02,
      };
      setIsDragging(true);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchRef.current) {
      e.preventDefault();
      e.stopPropagation();
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      const mid = getTouchMidpoint(e.touches[0], e.touches[1]);
      const nextScale = clamp(
        pinchRef.current.startScale * (dist / pinchRef.current.startDist),
        MIN_SCALE,
        MAX_SCALE
      );
      const rect = viewportRef.current?.getBoundingClientRect();
      const cx = rect ? rect.left + rect.width / 2 : 0;
      const cy = rect ? rect.top + rect.height / 2 : 0;
      const px = pinchRef.current.startMid.x - cx;
      const py = pinchRef.current.startMid.y - cy;
      const ratio = nextScale / pinchRef.current.startScale;
      const panDx = mid.x - pinchRef.current.startMid.x;
      const panDy = mid.y - pinchRef.current.startMid.y;

      const nextOffset = clampOffset(
        px - (px - pinchRef.current.startOffset.x) * ratio + panDx,
        py - (py - pinchRef.current.startOffset.y) * ratio + panDy,
        nextScale
      );
      setScale(nextScale);
      setOffset(nextOffset);
      return;
    }

    if (e.touches.length === 1 && panRef.current) {
      const t = e.touches[0];
      const dx = t.clientX - panRef.current.startX;
      const dy = t.clientY - panRef.current.startY;
      if (panRef.current.dismissing) {
        if (dy > 0 && Math.abs(dy) > Math.abs(dx)) {
          setDismissOffsetY(dy);
        }
      } else {
        setOffset(
          clampOffset(
            panRef.current.startOffset.x + dx,
            panRef.current.startOffset.y + dy,
            scaleRef.current
          )
        );
      }
    }
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
    pinchRef.current = null;
    if (panRef.current?.dismissing && dismissOffsetY > 110) {
      onClose();
      return;
    }
    setDismissOffsetY(0);
    panRef.current = null;
    if (scaleRef.current <= 1.03) {
      resetZoom();
    }
  };

  // Мышиное панорамирование на десктопе при scale > 1
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || scaleRef.current <= 1.02) return;
    e.preventDefault();
    panRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startOffset: { ...offsetRef.current },
      dismissing: false,
    };
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!panRef.current || panRef.current.dismissing) return;
    const dx = e.clientX - panRef.current.startX;
    const dy = e.clientY - panRef.current.startY;
    setOffset(
      clampOffset(
        panRef.current.startOffset.x + dx,
        panRef.current.startOffset.y + dy,
        scaleRef.current
      )
    );
  };

  const handleMouseUp = () => {
    if (!panRef.current) return;
    panRef.current = null;
    setIsDragging(false);
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    if (scaleRef.current > 1.1) {
      resetZoom();
    } else {
      zoomAroundPoint(DOUBLE_TAP_SCALE, e.clientX, e.clientY);
    }
  };

  const meta = asset ? TRADITION_META[asset.tradition] : null;
  const backdropOpacity = Math.max(0.45, 0.94 - dismissOffsetY / 420);

  return (
    <div
      className="fixed inset-0 z-[80] text-white flex flex-col animate-fade select-none"
      style={{
        backgroundColor: `rgba(0,0,0,${backdropOpacity * edgeSwipe.backdropOpacity})`,
        ...edgeSwipe.dragStyle,
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-allow-zoom="true"
      onClick={onClose}
      onTouchStart={edgeSwipe.handlers.onTouchStart}
      onTouchMove={edgeSwipe.handlers.onTouchMove}
      onTouchEnd={edgeSwipe.handlers.onTouchEnd}
      onTouchCancel={edgeSwipe.handlers.onTouchCancel}
    >
      {/* Шапка просмотрщика */}
      <div
        className="flex items-center justify-between gap-3 px-4 pt-[calc(var(--safe-top)+0.75rem)] pb-3 border-b border-white/15 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="text-sm font-semibold truncate">{title}</div>
          {subtitle && <div className="text-xs text-white/70 truncate">{subtitle}</div>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть просмотр"
          className="min-w-[44px] min-h-[44px] rounded-xl bg-white/14 hover:bg-white/22 flex items-center justify-center shrink-0 transition-colors"
        >
          <X size={20} />
        </button>
      </div>

      {/* Интерактивная область с data-allow-zoom="true" */}
      <div
        ref={viewportRef}
        data-allow-zoom="true"
        className={`flex-1 min-h-0 overflow-hidden flex items-center justify-center relative ${
          scale > 1.02 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
        }`}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={handleDoubleClick}
      >
        <div
          style={{
            transform: `translate3d(${offset.x}px, ${offset.y + dismissOffsetY}px, 0) scale(${scale})`,
            transition: isDragging ? 'none' : 'transform 160ms cubic-bezier(0.2, 0.8, 0.2, 1)',
            willChange: 'transform',
          }}
          className="max-w-[94vw] max-h-[72dvh] flex items-center justify-center"
        >
          {resolvedSrc ? (
            <img
              src={resolvedSrc}
              alt={title}
              draggable={false}
              style={mediaFilter ? { filter: mediaFilter } : undefined}
              className="max-w-[94vw] max-h-[72dvh] w-auto h-auto object-contain rounded-xl shadow-2xl"
            />
          ) : children ? (
            <div className="w-[min(92vw,720px)] h-[min(64dvh,520px)]">{children}</div>
          ) : (
            <div className="text-sm text-white/70">Изображение не загружено</div>
          )}
        </div>
      </div>

      {/* Нижняя панель зума */}
      <div
        className="px-4 pt-3 pb-[calc(var(--safe-bottom)+1rem)] border-t border-white/15 bg-black/82 space-y-2.5 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 text-xs text-white/75">
            {asset && meta ? (
              <>
                <TraditionFlowerBadge tradition={asset.tradition} size={18} />
                <span className="truncate">
                  {meta.label} · {asset.license}
                </span>
              </>
            ) : (
              <span className="truncate">Щипок 1×–5× · двойной тап · свайп вниз</span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => zoomAroundPoint(scale - 0.5)}
              disabled={scale <= MIN_SCALE}
              aria-label="Уменьшить"
              className="min-w-[38px] min-h-[38px] rounded-lg bg-white/14 disabled:opacity-40 flex items-center justify-center"
            >
              <Minus size={16} />
            </button>
            <button
              type="button"
              onClick={resetZoom}
              aria-label="Сбросить масштаб до 100%"
              className="min-w-[54px] min-h-[38px] px-2 rounded-lg bg-white/10 text-xs font-semibold tabular-nums text-center"
            >
              {Math.round(scale * 100)}%
            </button>
            <button
              type="button"
              onClick={() => zoomAroundPoint(scale + 0.5)}
              disabled={scale >= MAX_SCALE}
              aria-label="Увеличить"
              className="min-w-[38px] min-h-[38px] rounded-lg bg-white/14 disabled:opacity-40 flex items-center justify-center"
            >
              <Plus size={16} />
            </button>
            {scale > 1.05 && (
              <button
                type="button"
                onClick={resetZoom}
                aria-label="Сбросить масштаб"
                className="min-w-[38px] min-h-[38px] rounded-lg bg-white/14 flex items-center justify-center"
              >
                <RotateCcw size={15} />
              </button>
            )}
          </div>
        </div>

        {asset?.caption && (
          <p className="text-xs text-white/80 leading-relaxed">
            {asset.caption} — {asset.museum}.
          </p>
        )}

        {onCopyWork && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onCopyWork();
            }}
            className="w-full min-h-[44px] px-4 rounded-xl bg-[#FF4D4D] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            <Brush size={16} />
            Копировать этот памятник
          </button>
        )}
      </div>
    </div>
  );
}
