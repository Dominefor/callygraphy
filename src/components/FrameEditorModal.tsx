import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Crop,
  Eye,
  Move,
  RotateCcw,
  RotateCw,
  Sparkles,
  X,
} from 'lucide-react';
import { useBackStackEntry } from '../hooks/useBackStack';
import { useEdgeSwipeBack } from '../hooks/useEdgeSwipeBack';
import { buildImageCssFilter } from '../services/mediaUrlCache';
import type { MediaRecord, PhotoEditState, Point2D } from '../types/models';
import { getMedia } from '../utils/db';
import { triggerHaptic } from '../utils/haptics';
import {
  canvasToJpegBlob,
  computeTiltCoverScale,
  DEFAULT_EDIT_STATE,
  releaseCanvas,
  renderEditedCanvas,
} from '../utils/image';
import { mediaFieldToBlob } from '../utils/mediaStorage';

type ToneMode = 'original' | 'autoPaper' | 'cleanInk';

function getToneMode(edit: PhotoEditState): ToneMode {
  if (edit.cleanInk) return 'cleanInk';
  if (edit.autoPaper) return 'autoPaper';
  return 'original';
}

function formatErr(err: unknown): string {
  if (err instanceof Error) {
    return `${err.name}: ${err.message}`;
  }
  return String(err || 'Неизвестная ошибка');
}

interface FrameEditorModalProps {
  media: MediaRecord;
  initialEditOverride?: Partial<PhotoEditState>;
  onSave: (nextState: PhotoEditState) => Promise<void>;
  onClose: () => void;
}

const DEFAULT_QUAD: [Point2D, Point2D, Point2D, Point2D] = [
  { x: 0.08, y: 0.08 },
  { x: 0.92, y: 0.08 },
  { x: 0.92, y: 0.92 },
  { x: 0.08, y: 0.92 },
];

/**
 * Редактор кадра:
 * - При каждом открытии монтируется заново и читает свежие байты прямо из IndexedDB (не из ObjectURL-кэша).
 * - Шаговый статус: «Чтение…» → «Подготовка…» → «Сохранение…» + таймаут 6с и кнопка «Закрыть» всегда кликабельна.
 * - Левый первый инструмент в панели — «Поворот», со сбросом scrollLeft = 0 при монтировании.
 * - Неразрушающие режимы бумаги: «Оригинал | Авто-бумага | Чистая тушь».
 */
export function FrameEditorModal({
  media,
  initialEditOverride,
  onSave,
  onClose,
}: FrameEditorModalProps) {
  const [freshMedia, setFreshMedia] = useState<MediaRecord | null>(null);
  const [editState, setEditState] = useState<PhotoEditState>(() => ({
    ...DEFAULT_EDIT_STATE,
    ...media.meta.editState,
    ...(initialEditOverride ?? {}),
  }));
  const [mode, setMode] = useState<'adjust' | 'perspective' | 'crop'>('adjust');
  const [quad, setQuad] = useState<[Point2D, Point2D, Point2D, Point2D]>(
    media.meta.editState.perspective ?? DEFAULT_QUAD
  );
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [stageStatus, setStageStatus] = useState<'reading' | 'preparing' | 'saving' | 'ready'>(
    'reading'
  );
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewRetry, setPreviewRetry] = useState(0);
  const [previewDims, setPreviewDims] = useState<{ w: number; h: number }>({ w: 4, h: 5 });
  const [comparingOriginal, setComparingOriginal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const latestPreviewRef = useRef<string | null>(null);
  latestPreviewRef.current = previewUrl;

  useBackStackEntry(true, onClose);
  useEdgeSwipeBack({
    enabled: mode !== 'perspective' && !saving,
    onBack: onClose,
    panelRef,
  });

  // Always guarantee «Поворот» is scrolled to the leftmost position on open
  useLayoutEffect(() => {
    if (toolbarRef.current) {
      toolbarRef.current.scrollLeft = 0;
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    return () => {
      const u = latestPreviewRef.current;
      if (u) {
        setTimeout(() => {
          try {
            URL.revokeObjectURL(u);
          } catch {
            // Ignore
          }
        }, 1500);
      }
    };
  }, []);

  // Load fresh bytes straight from IndexedDB on mount / retry (never trust stale ObjectURL)
  useEffect(() => {
    let cancelled = false;
    setStageStatus('reading');
    setPreviewError(null);

    getMedia(media.id)
      .then((rec) => {
        if (cancelled) return;
        const target = rec ?? media;
        setFreshMedia(target);
      })
      .catch(() => {
        if (cancelled) return;
        setFreshMedia(media);
      });

    return () => {
      cancelled = true;
    };
  }, [media, previewRetry]);

  const activeTilt = editState.tiltDeg ?? 0;
  const tiltCoverScale = computeTiltCoverScale(previewDims.w, previewDims.h, activeTilt);
  const filterCss = comparingOriginal ? undefined : buildImageCssFilter(editState);
  const currentToneMode = getToneMode(editState);

  const loadPreview = useCallback(async () => {
    if (!freshMedia) return;

    const raw =
      freshMedia.originalFullBuffer ??
      freshMedia.originalFullBlob ??
      freshMedia.fullBuffer ??
      freshMedia.fullBlob;
    const sourceBlob = mediaFieldToBlob(raw, freshMedia.meta.mimeType || 'image/jpeg') ?? null;

    if (!sourceBlob || sourceBlob.size <= 0) {
      setPreviewError('Error: Отсутствуют данные изображения в IndexedDB');
      setStageStatus('ready');
      return;
    }

    const hasOriginal = Boolean(freshMedia.originalFullBuffer || freshMedia.originalFullBlob);
    const geomAlreadyBaked = !hasOriginal && Boolean(freshMedia.meta.geometryBaked);

    setStageStatus('preparing');
    setPreviewError(null);

    const previewEdit: PhotoEditState =
      mode === 'perspective' || mode === 'crop'
        ? { ...editState, perspective: undefined, crop: undefined, tiltDeg: 0 }
        : { ...editState, tiltDeg: 0 }; // tilt is applied live via CSS for instant 60fps feedback

    let canvas: HTMLCanvasElement | null = null;
    try {
      canvas = await renderEditedCanvas(sourceBlob, previewEdit, {
        maxSide: 900,
        geometryBaked: geomAlreadyBaked,
        skipFilters: true,
      });
      setPreviewDims({ w: canvas.width, h: canvas.height });
      const b = await canvasToJpegBlob(canvas, 0.88);
      const url = URL.createObjectURL(b);
      setPreviewUrl((prev) => {
        if (prev) {
          setTimeout(() => {
            try {
              URL.revokeObjectURL(prev);
            } catch {
              // Ignore
            }
          }, 1500);
        }
        return url;
      });
      setStageStatus('ready');
    } catch (err) {
      setPreviewError(formatErr(err));
      setStageStatus('ready');
    } finally {
      releaseCanvas(canvas);
    }
  }, [
    freshMedia,
    editState.rotate,
    editState.crop,
    editState.perspective,
    mode,
  ]);

  useEffect(() => {
    if (!freshMedia) return;
    void loadPreview();
  }, [freshMedia, loadPreview]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingIdx === null || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const nx = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0.02, Math.min(0.98, (e.clientY - rect.top) / rect.height));
    setQuad((prev) => {
      const next = [...prev] as [Point2D, Point2D, Point2D, Point2D];
      next[draggingIdx] = { x: nx, y: ny };
      return next;
    });
  };

  const applyPerspective = () => {
    if (saving) return;
    setEditState((prev) => ({ ...prev, perspective: quad, crop: undefined }));
    setMode('adjust');
  };

  const handleRotate = () => {
    if (saving) return;
    triggerHaptic(8);
    setEditState((prev) => ({
      ...prev,
      rotate: (((prev.rotate ?? 0) + 90) % 360) as 0 | 90 | 180 | 270,
    }));
  };

  const handleReset = () => {
    if (saving) return;
    setEditState({ ...DEFAULT_EDIT_STATE });
    setQuad(DEFAULT_QUAD);
    setMode('adjust');
  };

  const handleApplyCropPreset = (preset: 'full' | 'center80' | 'center65' | 'tall') => {
    if (saving) return;
    if (preset === 'full') {
      setEditState((prev) => ({ ...prev, crop: undefined }));
    } else if (preset === 'center80') {
      setEditState((prev) => ({ ...prev, perspective: undefined, crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } }));
    } else if (preset === 'center65') {
      setEditState((prev) => ({ ...prev, perspective: undefined, crop: { x: 0.175, y: 0.175, w: 0.65, h: 0.65 } }));
    } else {
      setEditState((prev) => ({ ...prev, perspective: undefined, crop: { x: 0.18, y: 0.05, w: 0.64, h: 0.9 } }));
    }
    setMode('adjust');
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setStageStatus('saving');
    setSaveError(null);
    try {
      const finalState: PhotoEditState =
        mode === 'perspective' ? { ...editState, perspective: quad, crop: undefined } : editState;
      await onSave(finalState);
      triggerHaptic(10);
      onClose();
    } catch (err) {
      setSaveError(formatErr(err));
      setStageStatus('ready');
    } finally {
      setSaving(false);
    }
  };

  const statusText =
    stageStatus === 'reading'
      ? 'Чтение…'
      : stageStatus === 'preparing'
        ? 'Подготовка…'
        : stageStatus === 'saving'
          ? 'Сохранение…'
          : null;

  return (
    <div
      ref={panelRef}
      className="fixed inset-0 z-[60] bg-[#110E0F] text-[#F4EFEF] flex flex-col pt-safe pb-nav-safe shadow-2xl"
      role="dialog"
      aria-modal="true"
      aria-label="Редактор кадра"
    >
      {/* Header */}
      <div
        data-swipe-back-header="true"
        className="flex items-center justify-between px-4 py-3 border-b border-white/10 shrink-0"
      >
        <button
          type="button"
          onClick={onClose}
          className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-white/10 inline-flex items-center justify-center gap-1.5 text-xs font-semibold"
          aria-label="Закрыть редактор"
        >
          <X size={18} />
          <span className="hidden sm:inline">Закрыть</span>
        </button>
        <div className="text-center min-w-0">
          <div className="text-sm font-semibold">Редактор кадра</div>
          {statusText && (
            <div className="text-[11px] text-white/65 tabular-nums">{statusText}</div>
          )}
        </div>
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving}
          className="min-h-[44px] px-4 rounded-xl bg-[#FF4D4D] text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
        >
          <Check size={16} />
          {saving ? 'Сохранение…' : 'Готово'}
        </button>
      </div>

      {saveError && (
        <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-[#3A1B1D] text-[#FF9B9B] text-xs font-medium break-words">
          {saveError}
        </div>
      )}

      {/* Preview stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-4 overflow-hidden select-none relative">
        <div
          ref={stageRef}
          onPointerMove={handlePointerMove}
          onPointerUp={() => setDraggingIdx(null)}
          onPointerLeave={() => setDraggingIdx(null)}
          className="relative max-w-full max-h-full flex items-center justify-center overflow-hidden rounded-lg touch-none"
        >
          {previewError ? (
            <div className="max-w-sm w-full p-5 rounded-2xl bg-white/8 border border-white/15 text-center space-y-3">
              <AlertCircle size={28} className="mx-auto text-[#FF7878]" />
              <div className="text-sm font-semibold">Не удалось подготовить предпросмотр</div>
              <div className="text-xs text-white/75 break-words">{previewError}</div>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPreviewRetry((n) => n + 1)}
                  className="min-h-[42px] px-4 rounded-xl bg-[#FF4D4D] text-white text-xs font-semibold"
                >
                  Повторить
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] px-4 rounded-xl bg-white/12 text-white text-xs font-medium"
                >
                  Закрыть
                </button>
              </div>
            </div>
          ) : previewUrl ? (
            <img
              src={previewUrl}
              alt="Предпросмотр редактируемого фото"
              style={{
                filter: filterCss,
                transform:
                  !comparingOriginal && Math.abs(activeTilt) > 0.05 && mode === 'adjust'
                    ? `rotate(${activeTilt}deg) scale(${tiltCoverScale})`
                    : undefined,
                transition: comparingOriginal ? 'none' : 'transform 80ms linear',
              }}
              className="max-h-[52vh] max-w-[90vw] rounded-lg object-contain block"
              draggable={false}
            />
          ) : (
            <div className="w-64 h-64 rounded-xl bg-white/5 flex flex-col items-center justify-center gap-2 text-sm text-white/70">
              <span>{statusText ?? 'Нет данных'}</span>
              <span className="text-[11px] text-white/45">Чтение → Подготовка → Готово</span>
            </div>
          )}

          {mode === 'perspective' && previewUrl && !previewError && (
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              <polygon
                points={quad.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                fill="rgba(255, 77, 77, 0.14)"
                stroke="#FF4D4D"
                strokeWidth="0.9"
              />
            </svg>
          )}

          {mode === 'perspective' &&
            previewUrl &&
            !previewError &&
            quad.map((pt, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Угол ${idx + 1}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.currentTarget as HTMLButtonElement).setPointerCapture(e.pointerId);
                  setDraggingIdx(idx);
                }}
                style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full flex items-center justify-center cursor-move touch-none"
              >
                <span className="w-5 h-5 rounded-full bg-[#FF4D4D] border-2 border-white shadow-md block" />
              </button>
            ))}
        </div>

        {/* Hold to compare Before / After */}
        {previewUrl && !previewError && (
          <button
            type="button"
            data-no-swipe-back="true"
            onPointerDown={() => setComparingOriginal(true)}
            onPointerUp={() => setComparingOriginal(false)}
            onPointerLeave={() => setComparingOriginal(false)}
            onPointerCancel={() => setComparingOriginal(false)}
            className="absolute bottom-3 right-4 min-h-[38px] px-3 rounded-xl bg-black/65 border border-white/20 text-xs font-semibold inline-flex items-center gap-1.5 backdrop-blur-sm select-none active:bg-[#FF4D4D]"
          >
            <Eye size={14} />
            {comparingOriginal ? 'Оригинал' : 'До / После'}
          </button>
        )}
      </div>

      {/* Controls */}
      <div className="px-4 py-4 bg-[#1B1718] border-t border-white/10 space-y-3.5 shrink-0">
        {/* Geometry actions — «Поворот» is ALWAYS the leftmost first tab */}
        <div
          ref={toolbarRef}
          data-hscroll="true"
          className="flex items-center justify-start sm:justify-center gap-2 overflow-x-auto no-scrollbar"
        >
          <button
            type="button"
            disabled={saving}
            onClick={handleRotate}
            aria-pressed={mode === 'adjust'}
            className={`min-h-[42px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 shrink-0 ${
              mode === 'adjust' ? 'bg-[#FF4D4D] text-white' : 'bg-white/10 text-white'
            }`}
          >
            <RotateCw size={15} />
            Поворот ({editState.rotate}°)
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => setMode(mode === 'perspective' ? 'adjust' : 'perspective')}
            className={`min-h-[42px] px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 shrink-0 ${
              mode === 'perspective' ? 'bg-[#FF4D4D] text-white' : 'bg-white/10 text-white'
            }`}
          >
            <Move size={15} />
            Перспектива
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => setMode(mode === 'crop' ? 'adjust' : 'crop')}
            className={`min-h-[42px] px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 shrink-0 ${
              mode === 'crop' ? 'bg-[#FF4D4D] text-white' : 'bg-white/10 text-white'
            }`}
          >
            <Crop size={15} />
            Кадр
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleReset}
            className="min-h-[42px] px-3.5 rounded-xl bg-white/5 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap text-white/80 disabled:opacity-50 shrink-0"
          >
            <RotateCcw size={14} />
            Сброс
          </button>
        </div>

        {/* 3-mode non-destructive paper tone switcher */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white/8 max-w-md mx-auto">
          {(
            [
              { id: 'original', label: 'Оригинал' },
              { id: 'autoPaper', label: 'Авто-бумага' },
              { id: 'cleanInk', label: 'Чистая тушь' },
            ] as Array<{ id: ToneMode; label: string }>
          ).map((t) => {
            const active = currentToneMode === t.id;
            return (
              <button
                key={t.id}
                type="button"
                disabled={saving}
                aria-pressed={active}
                onClick={() =>
                  setEditState((p) => ({
                    ...p,
                    cleanInk: t.id === 'cleanInk',
                    autoPaper: t.id === 'autoPaper',
                  }))
                }
                className={`min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors disabled:opacity-50 ${
                  active
                    ? t.id === 'cleanInk'
                      ? 'bg-[#F5BC2D] text-[#070102]'
                      : 'bg-[#FF4D4D] text-white'
                    : 'text-white/75'
                }`}
              >
                {t.id === 'cleanInk' && <Sparkles size={13} />}
                {t.label}
              </button>
            );
          })}
        </div>

        {mode === 'perspective' && (
          <div className="flex items-center justify-between gap-3 max-w-md mx-auto">
            <span className="text-xs text-white/75">Перетащите 4 красных уголка по краям листа</span>
            <button
              type="button"
              disabled={saving}
              onClick={applyPerspective}
              className="min-h-[44px] px-4 rounded-xl bg-[#FF4D4D] text-white text-xs font-semibold shrink-0 disabled:opacity-50"
            >
              Выровнять
            </button>
          </div>
        )}

        {mode === 'crop' && (
          <div className="grid grid-cols-4 gap-2 max-w-md mx-auto">
            {[
              { id: 'full', label: 'Весь лист' },
              { id: 'center80', label: 'Края −20%' },
              { id: 'center65', label: 'Крупно' },
              { id: 'tall', label: 'Свиток' },
            ].map((c) => (
              <button
                key={c.id}
                type="button"
                disabled={saving}
                onClick={() => handleApplyCropPreset(c.id as 'full' | 'center80' | 'center65' | 'tall')}
                className="min-h-[44px] rounded-xl bg-white/10 text-xs font-medium disabled:opacity-50"
              >
                {c.label}
              </button>
            ))}
          </div>
        )}

        {mode === 'adjust' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl mx-auto">
            <label className="space-y-1">
              <div className="flex justify-between text-xs text-white/75 tabular-nums">
                <span>Наклон</span>
                <span>{activeTilt > 0 ? `+${activeTilt.toFixed(1)}°` : `${activeTilt.toFixed(1)}°`}</span>
              </div>
              <input
                type="range"
                min={-15}
                max={15}
                step={0.5}
                value={activeTilt}
                onChange={(e) => setEditState((p) => ({ ...p, tiltDeg: Number(e.target.value) }))}
                className="w-full accent-[#FF4D4D]"
              />
            </label>
            <label className="space-y-1">
              <div className="flex justify-between text-xs text-white/75 tabular-nums">
                <span>Контраст</span>
                <span>{Math.round(editState.contrast * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.7}
                max={1.7}
                step={0.05}
                value={editState.contrast}
                onChange={(e) => setEditState((p) => ({ ...p, contrast: Number(e.target.value) }))}
                className="w-full accent-[#FF4D4D]"
              />
            </label>
            <label className="space-y-1">
              <div className="flex justify-between text-xs text-white/75 tabular-nums">
                <span>Яркость</span>
                <span>{Math.round(editState.brightness * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.7}
                max={1.4}
                step={0.05}
                value={editState.brightness}
                onChange={(e) => setEditState((p) => ({ ...p, brightness: Number(e.target.value) }))}
                className="w-full accent-[#FF4D4D]"
              />
            </label>
          </div>
        )}
      </div>
    </div>
  );
}
