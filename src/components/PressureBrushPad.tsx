import { useCallback, useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Check, Eraser, Undo2 } from 'lucide-react';
import type { CalligraphyPracticeStyle } from '../data/strokeCollections';
import { PRACTICE_STYLES, resolveDemoGlyph } from '../data/strokeCollections';
import { saveEntry, saveMedia } from '../utils/db';
import { createId, DEFAULT_EDIT_STATE } from '../utils/image';

interface BrushPoint {
  x: number;
  y: number;
  t: number;
  width: number;
}

interface BrushStroke {
  points: BrushPoint[];
  baseWidth: number;
}

interface PressureBrushPadProps {
  char: string;
  style: CalligraphyPracticeStyle;
  size?: number;
  onSaved?: () => void;
}

const BRUSH_SIZES: Array<{ id: 'S' | 'M' | 'L'; label: string; px: number }> = [
  { id: 'S', label: 'S', px: 9 },
  { id: 'M', label: 'M', px: 16 },
  { id: 'L', label: 'L', px: 24 },
];

const OPACITY_STEPS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Выкл' },
  { value: 0.15, label: '15%' },
  { value: 0.3, label: '30%' },
  { value: 0.5, label: '50%' },
];

function isDarkTheme(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

/**
 * Интерактивный холст «Обводка живой кистью» с симуляцией нажима от скорости:
 * медленное ведение → широкий сочный штрих, быстрый рывок → тонкое заострение
 * и деликатный «сухой» хвост (фэйбай).
 */
export function PressureBrushPad({
  char,
  style,
  size = 256,
  onSaved,
}: PressureBrushPadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<BrushStroke[]>([]);
  const activeStrokeRef = useRef<BrushStroke | null>(null);
  const isDrawingRef = useRef(false);

  const [brushSize, setBrushSize] = useState<'S' | 'M' | 'L'>('M');
  const [traceOpacity, setTraceOpacity] = useState<number>(0.3);
  const [strokeCount, setStrokeCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const styleMeta = PRACTICE_STYLES.find((s) => s.id === style) ?? PRACTICE_STYLES[0];
  const cleanChar = Array.from(char.trim())[0] ?? '永';
  const usesDemoFont = style !== 'kaishu';
  const demoResolved = usesDemoFont
    ? resolveDemoGlyph(cleanChar)
    : { glyph: cleanChar, simplified: false };
  const baseWidthPx = BRUSH_SIZES.find((b) => b.id === brushSize)?.px ?? 16;

  const paintStrokeOnCtx = useCallback(
    (ctx: CanvasRenderingContext2D, stroke: BrushStroke, inkColor: string) => {
      const pts = stroke.points;
      if (pts.length === 0) return;

      ctx.save();
      ctx.fillStyle = inkColor;
      ctx.strokeStyle = inkColor;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (pts.length === 1) {
        const p = pts[0];
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.width * 0.55, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1];
        const curr = pts[i];
        const dx = curr.x - prev.x;
        const dy = curr.y - prev.y;
        const dist = Math.hypot(dx, dy);
        const dt = Math.max(1, curr.t - prev.t);
        const velocity = dist / dt; // px / ms

        // Основной штрих (переменная толщина через плотные диски)
        const steps = Math.max(1, Math.ceil(dist / Math.max(1.2, curr.width * 0.14)));
        const isDryFeibai = velocity > 1.25;

        for (let s = 1; s <= steps; s++) {
          const frac = s / steps;
          const ix = prev.x + dx * frac;
          const iy = prev.y + dy * frac;
          const iw = prev.width + (curr.width - prev.width) * frac;

          if (isDryFeibai) {
            // Деликатный эффект сухой кисти (фэйбай) на быстром взмахе
            const perpX = dist > 0.01 ? -dy / dist : 0;
            const perpY = dist > 0.01 ? dx / dist : 0;
            ctx.globalAlpha = 0.42;
            ctx.beginPath();
            ctx.arc(ix, iy, Math.max(0.7, iw * 0.36), 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 0.28;
            ctx.beginPath();
            ctx.arc(ix + perpX * iw * 0.22, iy + perpY * iw * 0.22, Math.max(0.5, iw * 0.18), 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(ix - perpX * iw * 0.22, iy - perpY * iw * 0.22, Math.max(0.5, iw * 0.16), 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.globalAlpha = 0.92;
            ctx.beginPath();
            ctx.arc(ix, iy, Math.max(0.8, iw * 0.5), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      ctx.restore();
    },
    []
  );

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const logical = size;

    if (canvas.width !== Math.round(logical * dpr) || canvas.height !== Math.round(logical * dpr)) {
      canvas.width = Math.round(logical * dpr);
      canvas.height = Math.round(logical * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, logical, logical);

    const inkColor = isDarkTheme() ? '#F3ECE6' : '#181210';
    for (const st of strokesRef.current) {
      paintStrokeOnCtx(ctx, st, inkColor);
    }
    if (activeStrokeRef.current) {
      paintStrokeOnCtx(ctx, activeStrokeRef.current, inkColor);
    }
  }, [size, paintStrokeOnCtx]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  // При смене знака очищаем лист, чтобы не смешивать разные тренировки
  useEffect(() => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    setSavedNotice(null);
    redraw();
  }, [cleanChar, style, redraw]);

  // Подхватываем смену светлой / тёмной темы
  useEffect(() => {
    const observer = new MutationObserver(() => redraw());
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, [redraw]);

  const getPointerPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * size,
      y: ((e.clientY - rect.top) / rect.height) * size,
      t: performance.now(),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = getPointerPos(e);
    const startW = baseWidthPx * 0.88;
    const stroke: BrushStroke = {
      baseWidth: baseWidthPx,
      points: [{ ...p, width: startW }],
    };
    activeStrokeRef.current = stroke;
    isDrawingRef.current = true;
    setSavedNotice(null);
    redraw();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    e.preventDefault();
    const p = getPointerPos(e);
    const pts = activeStrokeRef.current.points;
    const prev = pts[pts.length - 1];
    const dist = Math.hypot(p.x - prev.x, p.y - prev.y);
    if (dist < 1.2) return;

    const dt = Math.max(1, p.t - prev.t);
    const speed = dist / dt; // px/ms

    // Медленно → 1.38x ширины; быстро → 0.28x ширины (плавное сглаживание)
    const targetFactor = Math.max(0.28, Math.min(1.38, 1.35 - speed * 0.72));
    const targetW = activeStrokeRef.current.baseWidth * targetFactor;
    const smoothedW = prev.width * 0.62 + targetW * 0.38;

    pts.push({ ...p, width: smoothedW });
    redraw();
  };

  const finishStroke = () => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    const finished = activeStrokeRef.current;
    // Лёгкое заострение кончика, если штрих был длинным
    if (finished.points.length > 3) {
      const last = finished.points[finished.points.length - 1];
      last.width = Math.max(1.8, last.width * 0.68);
    }
    strokesRef.current = [...strokesRef.current, finished];
    activeStrokeRef.current = null;
    isDrawingRef.current = false;
    setStrokeCount(strokesRef.current.length);
    redraw();
  };

  const handleUndo = () => {
    if (strokesRef.current.length === 0) return;
    strokesRef.current = strokesRef.current.slice(0, -1);
    setStrokeCount(strokesRef.current.length);
    setSavedNotice(null);
    redraw();
  };

  const handleClear = () => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    setSavedNotice(null);
    redraw();
  };

  const handleSaveToJournal = async () => {
    if (strokesRef.current.length === 0 || saving) return;
    setSaving(true);
    setSavedNotice(null);
    try {
      const outSize = 1024;
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = outSize;
      exportCanvas.height = outSize;
      const ctx = exportCanvas.getContext('2d')!;

      // Тёплая рисовая бумага
      ctx.fillStyle = '#FCF7EC';
      ctx.fillRect(0, 0, outSize, outSize);
      const grad = ctx.createRadialGradient(
        outSize * 0.3,
        outSize * 0.25,
        outSize * 0.05,
        outSize * 0.5,
        outSize * 0.5,
        outSize * 0.8
      );
      grad.addColorStop(0, 'rgba(255,255,255,0.45)');
      grad.addColorStop(1, 'rgba(218,200,168,0.16)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, outSize, outSize);

      // Масштабируем нарисованные штрихи живой чёрной тушью
      const scale = outSize / size;
      ctx.save();
      ctx.scale(scale, scale);
      for (const st of strokesRef.current) {
        paintStrokeOnCtx(ctx, st, '#181210');
      }
      ctx.restore();

      const fullBlob = await new Promise<Blob>((resolve, reject) => {
        exportCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Не удалось сохранить JPEG'))),
          'image/jpeg',
          0.92
        );
      });

      const thumbCanvas = document.createElement('canvas');
      thumbCanvas.width = 480;
      thumbCanvas.height = 480;
      thumbCanvas.getContext('2d')!.drawImage(exportCanvas, 0, 0, 480, 480);
      const thumbBlob = await new Promise<Blob>((resolve, reject) => {
        thumbCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Не удалось создать миниатюру'))),
          'image/jpeg',
          0.85
        );
      });

      const mediaId = createId('media');
      const entryId = createId('entry');
      const today = new Date().toISOString().slice(0, 10);

      await saveMedia({
        id: mediaId,
        fullBlob,
        thumbBlob,
        meta: {
          width: outSize,
          height: outSize,
          editState: { ...DEFAULT_EDIT_STATE },
          mimeType: 'image/jpeg',
        },
      });

      await saveEntry({
        id: entryId,
        date: today,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        tradition: 'china',
        masterIds: [],
        styleId: styleMeta.journalStyleId,
        monument: `Тренировка знака «${cleanChar}»`,
        note: `Обводка живой кистью · стиль: ${styleMeta.label} (${styleMeta.native}). Штрихов: ${strokesRef.current.length}.`,
        materials: { paper: 'Рисовая бумага (цифр.)', brush: `Кисть ${brushSize}`, ink: 'Тушь' },
        favorite: false,
        needsReview: false,
        coverPhotoId: mediaId,
        photos: [{ id: createId('photo'), mediaId, addedAt: Date.now() }],
      });

      setSavedNotice(`Лист «${cleanChar}» сохранён в Журнал!`);
      onSaved?.();
    } catch {
      setSavedNotice('Не удалось сохранить лист. Попробуйте ещё раз.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Чистый лист рисовой бумаги + подложка-силуэт + холст кисти */}
      <div className="flex flex-col items-center">
        <div
          className="relative rounded-3xl border border-[#8A6D46]/25 dark:border-[#E5D3B3]/20 bg-[#FCF7EC] dark:bg-[#211B15] flex items-center justify-center overflow-hidden select-none touch-none"
          style={{ width: size + 16, height: size + 16 }}
        >
          {/* Подложка-силуэт в выбранном каллиграфическом шрифте */}
          {traceOpacity > 0 && (
            <span
              aria-hidden="true"
              lang={demoResolved.simplified ? 'zh-Hans' : 'zh-Hant'}
              className="pointer-events-none select-none absolute inset-0 flex items-center justify-center leading-none text-[#181210] dark:text-[#F3ECE6]"
              style={{
                fontFamily: styleMeta.fontFamily,
                fontSize: Math.round(size * 0.78),
                opacity: traceOpacity,
              }}
            >
              {demoResolved.glyph}
            </span>
          )}

          {/* Интерактивный слой живой кисти */}
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
            onPointerLeave={finishStroke}
            aria-label={`Холст для обводки знака ${cleanChar} в стиле ${styleMeta.label}`}
            className="relative z-10 cursor-crosshair touch-none"
            style={{ width: size, height: size }}
          />
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
          <span className="font-semibold text-[var(--text)]">{cleanChar}</span>
          <span>·</span>
          <span>{styleMeta.label}</span>
          <span>·</span>
          <span className="tabular-nums">Штрихов: {strokeCount}</span>
        </div>

        {demoResolved.simplified && (
          <div className="mt-1.5 text-[11px] text-[var(--text-muted)] text-center leading-snug max-w-[300px]">
            Для демонстрации стиля показана упрощённая форма «{demoResolved.glyph}» вместо «{cleanChar}».
          </div>
        )}
      </div>

      {/* Настройки прозрачности образца и толщины кисти */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex items-center gap-1 p-1 rounded-xl bg-[var(--surface)] border border-[var(--divider)]"
          role="group"
          aria-label="Прозрачность образца"
        >
          {OPACITY_STEPS.map((st) => (
            <button
              key={st.value}
              type="button"
              onClick={() => setTraceOpacity(st.value)}
              className={`min-h-[30px] px-2 rounded-lg text-[11px] font-semibold tabular-nums transition-colors ${
                traceOpacity === st.value
                  ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>

        <div
          className="flex items-center gap-1 p-1 rounded-xl bg-[var(--surface)] border border-[var(--divider)]"
          role="group"
          aria-label="Толщина кисти"
        >
          {BRUSH_SIZES.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setBrushSize(b.id)}
              className={`min-w-[32px] min-h-[30px] px-2 rounded-lg text-[11px] font-semibold transition-colors ${
                brushSize === b.id
                  ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>

      {/* Кнопки управления */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={strokeCount === 0}
          onClick={handleUndo}
          className="min-h-[42px] px-3 rounded-xl bg-[var(--surface)] border border-[var(--divider)] disabled:opacity-45 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
        >
          <Undo2 size={14} />
          Отменить штрих
        </button>
        <button
          type="button"
          disabled={strokeCount === 0}
          onClick={handleClear}
          className="min-h-[42px] px-3 rounded-xl bg-[var(--surface)] border border-[var(--divider)] disabled:opacity-45 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
        >
          <Eraser size={14} />
          Очистить
        </button>
      </div>

      <button
        type="button"
        disabled={strokeCount === 0 || saving}
        onClick={() => void handleSaveToJournal()}
        className="w-full min-h-[44px] px-4 rounded-xl bg-[#FF4D4D] disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
      >
        {savedNotice ? <Check size={15} /> : <BookmarkPlus size={15} />}
        {saving ? 'Сохраняю лист...' : 'Сохранить лист в Журнал'}
      </button>

      {savedNotice && (
        <div className="p-2.5 rounded-xl bg-[#FFF8E6] dark:bg-[#2D2514] border border-[#F5BC2D]/45 text-xs text-[var(--text)] text-center">
          {savedNotice}
        </div>
      )}
    </div>
  );
}
