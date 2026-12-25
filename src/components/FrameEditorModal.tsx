import { useEffect, useRef, useState } from 'react';
import { Check, RotateCw, RotateCcw, Sparkles, Crop, Move, X } from 'lucide-react';
import { buildImageCssFilter } from '../services/mediaUrlCache';
import type { MediaRecord, PhotoEditState, Point2D } from '../types/models';
import {
  canvasToJpegBlob,
  DEFAULT_EDIT_STATE,
  releaseCanvas,
  renderEditedCanvas,
} from '../utils/image';

interface FrameEditorModalProps {
  media: MediaRecord;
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
 * Редактор кадра: поворот 90°, кадрирование, выравнивание перспективы
 * по 4 уголкам и неразрушающий фильтр «Чистая тушь».
 * Использует originalFullBlob (при наличии) для сохранения без потерь.
 */
export function FrameEditorModal({ media, onSave, onClose }: FrameEditorModalProps) {
  const [editState, setEditState] = useState<PhotoEditState>(() => ({
    ...DEFAULT_EDIT_STATE,
    ...media.meta.editState,
  }));
  const [mode, setMode] = useState<'adjust' | 'perspective' | 'crop'>('adjust');
  const [quad, setQuad] = useState<[Point2D, Point2D, Point2D, Point2D]>(
    media.meta.editState.perspective ?? DEFAULT_QUAD
  );
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const sourceBlob = media.originalFullBlob ?? media.fullBlob;
  const geomAlreadyBaked = !media.originalFullBlob && Boolean(media.meta.geometryBaked);
  const filterCss = buildImageCssFilter(editState);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    const previewEdit: PhotoEditState =
      mode === 'perspective' || mode === 'crop'
        ? { ...editState, perspective: undefined, crop: undefined }
        : editState;

    renderEditedCanvas(sourceBlob, previewEdit, {
      maxSide: 900,
      geometryBaked: geomAlreadyBaked,
      skipFilters: true,
    })
      .then(async (canvas) => {
        try {
          if (cancelled) return;
          const b = await canvasToJpegBlob(canvas, 0.88);
          if (cancelled) return;
          url = URL.createObjectURL(b);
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
        } finally {
          releaseCanvas(canvas);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [
    sourceBlob,
    geomAlreadyBaked,
    editState.rotate,
    editState.crop,
    editState.perspective,
    mode,
  ]);

  // Освобождаем последний локальный ObjectURL при закрытии редактора
  const latestPreviewRef = useRef<string | null>(null);
  latestPreviewRef.current = previewUrl;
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
    setSaveError(null);
    try {
      const finalState: PhotoEditState =
        mode === 'perspective' ? { ...editState, perspective: quad, crop: undefined } : editState;
      await onSave(finalState);
      onClose();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Не удалось сохранить изменения');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-[#110E0F] text-[#F4EFEF] flex flex-col pt-safe pb-nav-safe"
      role="dialog"
      aria-modal="true"
      aria-label="Редактор кадра"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 flex items-center justify-center disabled:opacity-50"
          aria-label="Закрыть редактор"
        >
          <X size={20} />
        </button>
        <div className="text-sm font-semibold">Редактор кадра</div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="min-h-[44px] px-4 rounded-xl bg-[#FF4D4D] text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
        >
          <Check size={16} />
          {saving ? 'Сохраняю...' : 'Готово'}
        </button>
      </div>

      {saveError && (
        <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-[#3A1B1D] text-[#FF9B9B] text-xs font-medium">
          {saveError}
        </div>
      )}

      {/* Preview stage */}
      <div className="flex-1 flex items-center justify-center p-4 overflow-hidden select-none">
        <div
          ref={stageRef}
          onPointerMove={handlePointerMove}
          onPointerUp={() => setDraggingIdx(null)}
          onPointerLeave={() => setDraggingIdx(null)}
          className="relative max-w-full max-h-full flex items-center justify-center touch-none"
        >
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Предпросмотр редактируемого фото"
              style={filterCss ? { filter: filterCss } : undefined}
              className="max-h-[56vh] max-w-[90vw] rounded-lg object-contain block"
              draggable={false}
            />
          ) : (
            <div className="w-64 h-64 rounded-xl bg-white/5 flex items-center justify-center text-sm text-white/60">
              Обработка...
            </div>
          )}

          {mode === 'perspective' && previewUrl && (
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
      </div>

      {/* Controls */}
      <div className="px-4 py-4 bg-[#1B1718] border-t border-white/10 space-y-4">
        <div className="flex items-center justify-center gap-2 overflow-x-auto no-scrollbar">
          <button
            type="button"
            disabled={saving}
            onClick={handleRotate}
            className="min-h-[44px] px-3.5 rounded-xl bg-white/10 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          >
            <RotateCw size={16} />
            Поворот ({editState.rotate}°)
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => setMode(mode === 'perspective' ? 'adjust' : 'perspective')}
            className={`min-h-[44px] px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 ${
              mode === 'perspective' ? 'bg-[#FF4D4D] text-white' : 'bg-white/10 text-white'
            }`}
          >
            <Move size={16} />
            Перспектива
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => setMode(mode === 'crop' ? 'adjust' : 'crop')}
            className={`min-h-[44px] px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 ${
              mode === 'crop' ? 'bg-[#FF4D4D] text-white' : 'bg-white/10 text-white'
            }`}
          >
            <Crop size={16} />
            Кадр
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => setEditState((p) => ({ ...p, cleanInk: !p.cleanInk }))}
            className={`min-h-[44px] px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 ${
              editState.cleanInk ? 'bg-[#F5BC2D] text-[#070102]' : 'bg-white/10 text-white'
            }`}
          >
            <Sparkles size={16} />
            Чистая тушь
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleReset}
            className="min-h-[44px] px-3.5 rounded-xl bg-white/5 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap text-white/80 disabled:opacity-50"
          >
            <RotateCcw size={15} />
            Сброс
          </button>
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl mx-auto">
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
