import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Download,
  Film,
  Images,
  LayoutGrid,
  Loader2,
  RotateCw,
  Stamp,
  X,
} from 'lucide-react';
import { TRADITION_META, TRADITIONS_ORDER } from '../data/catalog';
import { useBackStackEntry } from '../hooks/useBackStack';
import type {
  AnimationTransitionStyle,
  AppSettings,
  AspectFormat,
  JournalEntry,
  MasterProfile,
  StyleProfile,
  TempFrameRecord,
  Tradition,
} from '../types/models';
import { formatShortDateRu, getCollageAspectSize, pluralize } from '../utils/analytics';
import {
  clearAllTempFrames,
  commitTempFramesToJournal,
  deleteTempFrame,
  getAllTempFrames,
  putTempFrame,
  putTempFramesBatch,
} from '../utils/db';
import { todayYMD } from '../utils/exif';
import { formatDetailedError, readFileToBufferedSource } from '../utils/fileInspect';
import { triggerHaptic } from '../utils/haptics';
import {
  compressImageFile,
  createId,
  DEFAULT_EDIT_STATE,
  releaseCanvas,
  renderEditedCanvas,
} from '../utils/image';
import { mediaFieldToBlob } from '../utils/mediaStorage';
import {
  ANIMATION_TRANSITION_META,
  type AnimationFrameInput,
  type AnimationRenderConfig,
  canvasToPngBlob,
  type CollageBgMode,
  type CollageFrameInput,
  type CollageOptions,
  drawAnimationScene,
  drawTitleCard,
  exportAnimationGif,
  exportAnimationMp4,
  renderCollageToCanvas,
  shareOrDownloadBlob,
} from '../utils/studioExport';
import {
  makeTempFrameRecord,
  normalizeTempFrameOrder,
  reorderTempFrames,
  rotateTempFrameState,
} from '../utils/tempFrames';

export const EXPRESS_OPEN_STORAGE_KEY = 'yume-express-open';

interface ExpressStudioModalProps {
  open: boolean;
  settings: AppSettings;
  masters: MasterProfile[];
  styles: StyleProfile[];
  onClose: () => void;
  onSavedToJournal: (entries: JournalEntry[]) => void;
  onToast?: (message: string) => void;
}

type StudioKind = 'collage' | 'animation';
type ToneMode = 'original' | 'autoPaper' | 'cleanInk';

const TONE_OPTIONS: Array<{ id: ToneMode; label: string }> = [
  { id: 'original', label: 'Оригинал' },
  { id: 'autoPaper', label: 'Авто-бумага' },
  { id: 'cleanInk', label: 'Чистая тушь' },
];

const FORMAT_OPTIONS: AspectFormat[] = ['1:1', '4:5', '9:16', '16:9'];

const BG_OPTIONS: Array<{ id: CollageBgMode; label: string }> = [
  { id: 'white', label: 'Белый' },
  { id: 'yume', label: 'Юмэ' },
  { id: 'dark', label: 'Тёмный' },
  { id: 'tradition', label: 'Бумага' },
];

export function ExpressStudioModal({
  open,
  settings,
  masters,
  styles,
  onClose,
  onSavedToJournal,
  onToast,
}: ExpressStudioModalProps) {
  const [frames, setFrames] = useState<TempFrameRecord[]>([]);
  const [loadingFrames, setLoadingFrames] = useState(false);
  const [importingStatus, setImportingStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Studio styling state
  const [studioKind, setStudioKind] = useState<StudioKind>('collage');
  const [toneMode, setToneMode] = useState<ToneMode>('original');
  const [format, setFormat] = useState<AspectFormat>('4:5');
  const [variant, setVariant] = useState<0 | 1>(0);
  const [padding, setPadding] = useState<number>(18);
  const [bgMode, setBgMode] = useState<CollageBgMode>('yume');
  const [showHeader, setShowHeader] = useState<boolean>(true);
  const [headerText, setHeaderText] = useState<string>(
    () => `Клуб каллиграфии · ${formatShortDateRu(todayYMD())}`
  );
  // КРИТИЧНО: личная печать по умолчанию ВЫКЛЮЧЕНА в экспресс-режиме
  const [showSeal, setShowSeal] = useState<boolean>(false);

  // Animation options
  const [transition, setTransition] = useState<AnimationTransitionStyle>('inkFade');
  const [delayMs, setDelayMs] = useState<number>(800);
  const [animDark, setAnimDark] = useState<boolean>(false);
  const [animLivingBreath, setAnimLivingBreath] = useState<boolean>(true);
  const [animTitleCard, setAnimTitleCard] = useState<boolean>(false);
  const [animShowDate, setAnimShowDate] = useState<boolean>(false);

  // Export & source fate
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [exportingKind, setExportingKind] = useState<'png' | 'mp4' | 'gif' | null>(null);
  // КРИТИЧНО: чекбокс по умолчанию СНЯТ (без сохранения в дневник)
  const [saveToJournal, setSaveToJournal] = useState<boolean>(false);
  const [journalSaveMode, setJournalSaveMode] = useState<'series' | 'separate'>('series');
  const [journalTradition, setJournalTradition] = useState<Tradition | null>(null);
  const [journalMasterId, setJournalMasterId] = useState<string>('');
  const [committing, setCommitting] = useState<boolean>(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState<boolean>(false);

  // Thumb object URLs strictly managed in memory and revoked on cleanup
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderedCanvasesRef = useRef<Array<{ id: string; canvas: HTMLCanvasElement }>>([]);

  const handleRequestClose = useCallback(() => {
    if (exportingKind || committing) return;
    if (frames.length > 0) {
      setConfirmExitOpen(true);
    } else {
      try {
        localStorage.removeItem(EXPRESS_OPEN_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      onClose();
    }
  }, [exportingKind, committing, frames.length, onClose]);

  useBackStackEntry(open, handleRequestClose);

  // Mark open state in localStorage so iOS PWA reload during camera can resume cleanly
  useEffect(() => {
    if (!open) return;
    try {
      localStorage.setItem(EXPRESS_OPEN_STORAGE_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    setLoadingFrames(true);
    getAllTempFrames()
      .then((loaded) => {
        setFrames(loaded);
        if (loaded.length > 0) {
          setToneMode(loaded[0].toneMode);
        }
      })
      .finally(() => setLoadingFrames(false));
  }, [open]);

  // Build in-memory ObjectURLs for thumbnails
  useEffect(() => {
    const nextUrls: Record<string, string> = {};
    for (const f of frames) {
      const blob = mediaFieldToBlob(f.thumbBuffer, f.mimeType || 'image/jpeg');
      if (blob) {
        nextUrls[f.id] = URL.createObjectURL(blob);
      }
    }
    setThumbUrls(nextUrls);
    return () => {
      Object.values(nextUrls).forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // Ignore
        }
      });
    };
  }, [frames]);

  // Prepare preview-resolution canvases whenever frames, rotate, or toneMode change
  const [renderVersion, setRenderVersion] = useState(0);
  useEffect(() => {
    if (!open || frames.length === 0) {
      renderedCanvasesRef.current.forEach((item) => releaseCanvas(item.canvas));
      renderedCanvasesRef.current = [];
      setRenderVersion((v) => v + 1);
      return;
    }

    let cancelled = false;
    (async () => {
      const nextList: Array<{ id: string; canvas: HTMLCanvasElement }> = [];
      for (const f of frames) {
        if (cancelled) break;
        const blob = mediaFieldToBlob(f.thumbBuffer, f.mimeType || 'image/jpeg');
        if (!blob) continue;
        try {
          const canvas = await renderEditedCanvas(
            blob,
            {
              ...DEFAULT_EDIT_STATE,
              rotate: f.rotate,
              cleanInk: toneMode === 'cleanInk',
              autoPaper: toneMode === 'autoPaper',
            },
            { maxSide: 720 }
          );
          if (cancelled) {
            releaseCanvas(canvas);
          } else {
            nextList.push({ id: f.id, canvas });
          }
        } catch {
          // Skip broken frame preview safely
        }
      }
      if (cancelled) {
        nextList.forEach((item) => releaseCanvas(item.canvas));
        return;
      }
      const old = renderedCanvasesRef.current;
      renderedCanvasesRef.current = nextList;
      old.forEach((item) => releaseCanvas(item.canvas));
      setRenderVersion((v) => v + 1);
    })();

    return () => {
      cancelled = true;
    };
  }, [open, frames, toneMode]);

  // Release cached canvases when modal closes
  useEffect(() => {
    if (!open) {
      renderedCanvasesRef.current.forEach((item) => releaseCanvas(item.canvas));
      renderedCanvasesRef.current = [];
    }
  }, [open]);

  const collageOptions: CollageOptions = useMemo(
    () => ({
      format,
      variant,
      padding,
      bgMode,
      tradition: journalTradition ?? 'all',
      headerTitle: showHeader ? headerText : '',
      headerSubtitle: '',
      showDates: false,
      showSeal,
      sealCorner: 'br',
      seal: settings.seal,
    }),
    [format, variant, padding, bgMode, journalTradition, showHeader, headerText, showSeal, settings.seal]
  );

  const animConfig: AnimationRenderConfig = useMemo(
    () => ({
      format,
      showDate: animShowDate,
      showLabel: false,
      showSeal,
      seal: settings.seal,
      bgDark: animDark,
      transition,
      livingBreath: animLivingBreath,
      titleCard: animTitleCard,
      titleCardPeriod: showHeader ? headerText : undefined,
      titleCardCount: frames.length,
    }),
    [
      format,
      animShowDate,
      showSeal,
      settings.seal,
      animDark,
      transition,
      animLivingBreath,
      animTitleCard,
      showHeader,
      headerText,
      frames.length,
    ]
  );

  // Render live collage preview canvas
  useEffect(() => {
    if (!open || studioKind !== 'collage') return;
    const target = previewCanvasRef.current;
    const list = renderedCanvasesRef.current;
    if (!target || list.length === 0) return;

    const collageInputs: CollageFrameInput[] = list.map((item, idx) => ({
      canvas: item.canvas,
      date: todayYMD(),
      masterLabel: `Лист ${idx + 1}`,
    }));
    const rendered = renderCollageToCanvas(collageInputs, collageOptions, 640);
    target.width = rendered.width;
    target.height = rendered.height;
    const ctx = target.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, target.width, target.height);
      ctx.drawImage(rendered, 0, 0);
    }
    releaseCanvas(rendered);
  }, [open, studioKind, collageOptions, renderVersion]);

  // Render live looping animation preview canvas
  useEffect(() => {
    if (!open || studioKind !== 'animation') return;
    const target = previewCanvasRef.current;
    const list = renderedCanvasesRef.current;
    if (!target || list.length === 0) return;

    const animFrames: AnimationFrameInput[] = list.map((item, idx) => ({
      canvas: item.canvas,
      date: todayYMD(),
      label: `Лист ${idx + 1}`,
    }));
    const size = getCollageAspectSize(format, 520);
    target.width = size.w;
    target.height = size.h;
    const ctx = target.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const start = performance.now();
    const n = animFrames.length;
    const titleDuration = animConfig.titleCard ? 1200 : 0;
    const cycleMs = n * delayMs + titleDuration;
    const transMs = transition !== 'cut' && n > 1 ? Math.min(460, delayMs * 0.45) : 0;

    const tick = (now: number) => {
      const elapsed = cycleMs > 0 ? (now - start) % cycleMs : 0;
      if (animConfig.titleCard && elapsed >= n * delayMs) {
        drawTitleCard(ctx, target.width, target.height, animConfig);
      } else {
        const idx = Math.min(n - 1, Math.floor(elapsed / Math.max(1, delayMs)));
        const local = elapsed - idx * delayMs;
        const holdEnd = delayMs - transMs;
        const nextIdx = (idx + 1) % n;
        const canTransition = transMs > 0 && !(animConfig.titleCard && idx === n - 1);
        if (canTransition && local > holdEnd) {
          const blend = (local - holdEnd) / transMs;
          drawAnimationScene(
            ctx,
            target.width,
            target.height,
            animFrames[idx],
            animFrames[nextIdx],
            blend,
            animConfig,
            1
          );
        } else {
          const holdProgress = holdEnd > 0 ? Math.min(1, local / holdEnd) : 0;
          drawAnimationScene(
            ctx,
            target.width,
            target.height,
            animFrames[idx],
            null,
            0,
            animConfig,
            holdProgress
          );
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, studioKind, animConfig, format, delayMs, transition, renderVersion]);

  const handleFilesPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const picked = Array.from(inputEl.files ?? []);
    if (picked.length === 0) {
      inputEl.value = '';
      return;
    }

    setErrorMsg(null);
    const added: TempFrameRecord[] = [];
    const baseOrder = frames.length;
    const preset = settings.photoQuality ?? 'sharp';

    try {
      for (let i = 0; i < picked.length; i++) {
        const file = picked[i];
        setImportingStatus(`Читаю ${i + 1}/${picked.length}: ${file.name || 'фото'}…`);
        const buffered = await readFileToBufferedSource(file);
        setImportingStatus(`Сжимаю ${i + 1}/${picked.length}…`);
        const compressed = await compressImageFile(buffered, preset);
        const [fullBuffer, thumbBuffer] = await Promise.all([
          compressed.fullBlob.arrayBuffer(),
          compressed.thumbBlob.arrayBuffer(),
        ]);
        const rec = makeTempFrameRecord({
          id: createId('temp'),
          order: baseOrder + added.length,
          fullBuffer,
          thumbBuffer,
          mimeType: 'image/jpeg',
          width: compressed.width,
          height: compressed.height,
        });
        rec.toneMode = toneMode;
        added.push(rec);
      }
      inputEl.value = '';

      if (added.length > 0) {
        await putTempFramesBatch(added);
        const all = await getAllTempFrames();
        setFrames(all);
        triggerHaptic(8);
      }
    } catch (err) {
      inputEl.value = '';
      setErrorMsg(formatDetailedError(err));
    } finally {
      setImportingStatus(null);
    }
  };

  const handleRotateFrame = async (frame: TempFrameRecord) => {
    triggerHaptic(6);
    const updated: TempFrameRecord = {
      ...frame,
      rotate: rotateTempFrameState(frame.rotate, 90),
    };
    setFrames((prev) => prev.map((f) => (f.id === frame.id ? updated : f)));
    await putTempFrame(updated);
  };

  const handleMoveFrame = async (index: number, delta: -1 | 1) => {
    triggerHaptic(6);
    const reordered = reorderTempFrames(frames, index, index + delta);
    setFrames(reordered);
    await putTempFramesBatch(reordered);
  };

  const handleDeleteFrame = async (frameId: string) => {
    triggerHaptic(6);
    await deleteTempFrame(frameId);
    const remaining = normalizeTempFrameOrder(frames.filter((f) => f.id !== frameId));
    setFrames(remaining);
    if (remaining.length > 0) {
      await putTempFramesBatch(remaining);
    }
  };

  const handleChangeToneMode = async (nextTone: ToneMode) => {
    triggerHaptic(6);
    setToneMode(nextTone);
    if (frames.length === 0) return;
    const updated = frames.map((f) => ({ ...f, toneMode: nextTone }));
    setFrames(updated);
    await putTempFramesBatch(updated);
  };

  const buildFullResCanvases = async (maxSide: number): Promise<HTMLCanvasElement[]> => {
    const out: HTMLCanvasElement[] = [];
    for (const f of frames) {
      const blob = mediaFieldToBlob(f.fullBuffer, f.mimeType || 'image/jpeg');
      if (!blob) continue;
      const canvas = await renderEditedCanvas(
        blob,
        {
          ...DEFAULT_EDIT_STATE,
          rotate: f.rotate,
          cleanInk: toneMode === 'cleanInk',
          autoPaper: toneMode === 'autoPaper',
        },
        { maxSide }
      );
      out.push(canvas);
    }
    return out;
  };

  const handleExportCollage = async () => {
    if (frames.length === 0 || exportingKind) return;
    triggerHaptic(10);
    setErrorMsg(null);
    setExportingKind('png');
    setExportProgress(10);
    let fullCanvases: HTMLCanvasElement[] = [];
    let outCanvas: HTMLCanvasElement | null = null;
    try {
      fullCanvases = await buildFullResCanvases(1280);
      setExportProgress(60);
      const inputs: CollageFrameInput[] = fullCanvases.map((c, idx) => ({
        canvas: c,
        date: todayYMD(),
        masterLabel: `Лист ${idx + 1}`,
      }));
      outCanvas = renderCollageToCanvas(inputs, collageOptions, 1080);
      const blob = await canvasToPngBlob(outCanvas);
      setExportProgress(100);
      const outcome = await shareOrDownloadBlob(blob, `yume-express-collage-${todayYMD()}.png`);
      onToast?.(
        outcome === 'shared'
          ? 'Коллаж готов к сохранению / отправке.'
          : 'Коллаж сохранён на устройство.'
      );
    } catch (err) {
      setErrorMsg(formatDetailedError(err));
    } finally {
      fullCanvases.forEach((c) => releaseCanvas(c));
      releaseCanvas(outCanvas);
      setExportingKind(null);
      setExportProgress(null);
    }
  };

  const handleExportAnimation = async (kind: 'mp4' | 'gif') => {
    if (frames.length === 0 || exportingKind) return;
    triggerHaptic(10);
    setErrorMsg(null);
    setExportingKind(kind);
    setExportProgress(2);
    let fullCanvases: HTMLCanvasElement[] = [];
    try {
      fullCanvases = await buildFullResCanvases(kind === 'mp4' ? 960 : 720);
      const inputs: AnimationFrameInput[] = fullCanvases.map((c, idx) => ({
        canvas: c,
        date: todayYMD(),
        label: `Лист ${idx + 1}`,
      }));

      if (kind === 'mp4') {
        const res = await exportAnimationMp4(
          inputs,
          animConfig,
          delayMs,
          transition !== 'cut',
          (pct) => setExportProgress(pct)
        );
        const outcome = await shareOrDownloadBlob(
          res.blob,
          `yume-express-video-${todayYMD()}.${res.ext}`
        );
        onToast?.(outcome === 'shared' ? 'Видео готово к сохранению.' : 'Видео сохранено.');
      } else {
        const blob = await exportAnimationGif(
          inputs,
          animConfig,
          delayMs,
          transition !== 'cut',
          (pct) => setExportProgress(pct),
          'medium'
        );
        const outcome = await shareOrDownloadBlob(blob, `yume-express-anim-${todayYMD()}.gif`);
        onToast?.(outcome === 'shared' ? 'GIF готов к сохранению.' : 'GIF сохранён.');
      }
    } catch (err) {
      setErrorMsg(formatDetailedError(err));
    } finally {
      fullCanvases.forEach((c) => releaseCanvas(c));
      setExportingKind(null);
      setExportProgress(null);
    }
  };

  const finishAndCloseWithoutSaving = async () => {
    await clearAllTempFrames();
    try {
      localStorage.removeItem(EXPRESS_OPEN_STORAGE_KEY);
    } catch {
      // Ignore
    }
    setFrames([]);
    setConfirmExitOpen(false);
    onClose();
    onToast?.('Готово. Временные исходники удалены');
  };

  const commitFramesAndOpenJournal = async () => {
    if (frames.length === 0 || committing) return;
    setCommitting(true);
    setErrorMsg(null);
    try {
      const created = await commitTempFramesToJournal({
        frames,
        mode: journalSaveMode,
        tradition: journalTradition,
        masterIds: journalMasterId ? [journalMasterId] : [],
        styleId: styles.find((s) => s.tradition === (journalTradition ?? 'china'))?.id ?? 'cn-kaishu',
        date: todayYMD(),
      });
      try {
        localStorage.removeItem(EXPRESS_OPEN_STORAGE_KEY);
      } catch {
        // Ignore
      }
      setFrames([]);
      setConfirmExitOpen(false);
      onSavedToJournal(created);
    } catch (err) {
      setErrorMsg(formatDetailedError(err));
    } finally {
      setCommitting(false);
    }
  };

  const handleDoneClick = async () => {
    triggerHaptic(10);
    if (saveToJournal && frames.length > 0) {
      await commitFramesAndOpenJournal();
    } else {
      await finishAndCloseWithoutSaving();
    }
  };

  const filteredMasters = useMemo(() => {
    if (!journalTradition) return masters;
    return masters.filter((m) => m.tradition === journalTradition);
  }, [masters, journalTradition]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-[var(--bg)] text-[var(--text)] flex flex-col pt-safe"
      role="dialog"
      aria-modal="true"
      aria-label="Экспресс-коллаж и видео"
      data-testid="express-studio-modal"
    >
      {/* Постоянные sr-only file inputs — iOS Standalone PWA safe */}
      <input
        id="yume-express-camera-input"
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => void handleFilesPicked(e)}
      />
      <input
        id="yume-express-gallery-input"
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        multiple
        className="sr-only"
        onChange={(e) => void handleFilesPicked(e)}
      />

      {/* Sticky Header */}
      <header className="sticky top-0 z-20 px-4 py-3 bg-[var(--bg)]/95 backdrop-blur-md border-b border-[var(--divider)] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-semibold leading-tight truncate">
            Экспресс-коллаж / видео
          </h2>
          <p className="text-[11px] text-[var(--text-muted)] truncate">
            Быстрая сборка без добавления исходников в дневник
          </p>
        </div>
        <button
          type="button"
          onClick={handleRequestClose}
          aria-label="Закрыть экспресс-студию"
          className="min-w-[42px] min-h-[42px] rounded-xl bg-[var(--surface)] border border-[var(--divider)] flex items-center justify-center shrink-0"
        >
          <X size={20} />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 pb-nav-safe pt-3 space-y-4 max-w-2xl mx-auto w-full">
        {/* Honest storage disclaimer */}
        <div className="px-3.5 py-2.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] text-[11px] leading-snug text-[var(--text-muted)]">
          Фото из камеры нигде не сохраняются. Оригиналы, выбранные из галереи, остаются в Фото телефона.
        </div>

        {errorMsg && (
          <div className="p-3 rounded-2xl bg-[#FFF1F1] dark:bg-[#2C1B1C] border border-[#D93232]/35 text-[#B42323] dark:text-[#FF8E8E] text-xs flex items-start gap-2">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Шаг 2 (липкое живое превью сверху, когда есть >=1 фото) */}
        {frames.length > 0 && (
          <div
            className="sticky top-0 z-10 -mx-4 px-4 py-2.5 bg-[var(--bg)]/95 backdrop-blur-md border-b border-[var(--divider)] space-y-2.5"
            data-testid="express-sticky-preview"
          >
            <div className="flex justify-center">
              <div className="rounded-2xl overflow-hidden bg-[#F7F5F2] dark:bg-[#171314] border border-[var(--divider-strong)] shadow-sm max-h-[230px] flex items-center justify-center">
                <canvas
                  ref={previewCanvasRef}
                  className="max-h-[226px] w-auto h-auto object-contain block"
                />
              </div>
            </div>

            {/* Переключатель Коллаж / Анимация */}
            <div
              className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface)]"
              role="tablist"
              aria-label="Режим экспресс-сборки"
            >
              <button
                type="button"
                role="tab"
                aria-selected={studioKind === 'collage'}
                onClick={() => setStudioKind('collage')}
                className={`min-h-[36px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  studioKind === 'collage'
                    ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                <LayoutGrid size={14} />
                Коллаж
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={studioKind === 'animation'}
                onClick={() => setStudioKind('animation')}
                className={`min-h-[36px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  studioKind === 'animation'
                    ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                <Film size={14} />
                Анимация
              </button>
            </div>
          </div>
        )}

        {/* Шаг 1. Набор кадров */}
        <section className="space-y-3" aria-label="Кадры">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              1. Кадры {frames.length > 0 ? `(${frames.length})` : ''}
            </h3>
            {importingStatus && (
              <span className="text-xs text-[var(--yume-red-text)] font-medium inline-flex items-center gap-1.5">
                <Loader2 size={13} className="animate-spin" />
                {importingStatus}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label
              htmlFor="yume-express-camera-input"
              className="min-h-[48px] px-3.5 rounded-2xl bg-[#D93232] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform"
            >
              <Camera size={17} />
              + Снять камерой
            </label>
            <label
              htmlFor="yume-express-gallery-input"
              className="min-h-[48px] px-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider-strong)] text-[var(--text)] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer hover:bg-[var(--surface-2)] transition-colors"
            >
              <Images size={17} className="text-[var(--yume-red-text)]" />
              + Из галереи
            </label>
          </div>

          {loadingFrames ? (
            <div className="py-8 flex items-center justify-center text-xs text-[var(--text-muted)] gap-2">
              <Loader2 size={16} className="animate-spin" />
              Загружаю временные кадры…
            </div>
          ) : frames.length === 0 ? (
            <div className="py-8 px-4 rounded-2xl border border-dashed border-[var(--divider-strong)] text-center text-xs text-[var(--text-muted)]">
              Снимите или выберите 1–12 работ — здесь сразу появится коллаж или ролик.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2">
                {frames.map((frame, idx) => (
                  <div
                    key={frame.id}
                    className="relative aspect-square rounded-2xl overflow-hidden bg-[#F7F5F2] dark:bg-[#171314] border border-[var(--divider)]"
                  >
                    {thumbUrls[frame.id] && (
                      <img
                        src={thumbUrls[frame.id]}
                        alt={`Кадр ${idx + 1}`}
                        className={`w-full h-full object-cover ${
                          toneMode === 'cleanInk'
                            ? 'grayscale contrast-[1.42] brightness-[1.06]'
                            : toneMode === 'autoPaper'
                            ? 'contrast-[1.16] brightness-[1.1]'
                            : ''
                        }`}
                        style={{
                          transform: frame.rotate ? `rotate(${frame.rotate}deg)` : undefined,
                        }}
                      />
                    )}
                    <span className="absolute top-1.5 left-1.5 w-6 h-6 rounded-lg bg-[#D93232] text-white text-xs font-bold flex items-center justify-center shadow-sm tabular-nums">
                      {idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteFrame(frame.id)}
                      aria-label={`Удалить кадр ${idx + 1}`}
                      className="absolute top-1.5 right-1.5 w-7 h-7 rounded-lg bg-black/65 text-white flex items-center justify-center"
                    >
                      <X size={14} />
                    </button>

                    <div className="absolute inset-x-1 bottom-1 flex items-center justify-between gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => void handleMoveFrame(idx, -1)}
                        aria-label={`Сдвинуть кадр ${idx + 1} влево`}
                        className="w-7 h-7 rounded-lg bg-black/65 text-white flex items-center justify-center disabled:opacity-35"
                      >
                        <ArrowLeft size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRotateFrame(frame)}
                        aria-label={`Повернуть кадр ${idx + 1} на 90°`}
                        className="w-7 h-7 rounded-lg bg-black/65 text-white flex items-center justify-center"
                      >
                        <RotateCw size={13} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === frames.length - 1}
                        onClick={() => void handleMoveFrame(idx, 1)}
                        aria-label={`Сдвинуть кадр ${idx + 1} вправо`}
                        className="w-7 h-7 rounded-lg bg-black/65 text-white flex items-center justify-center disabled:opacity-35"
                      >
                        <ArrowRight size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Тональный режим */}
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-muted)]">Тон листов</div>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--surface)]">
                  {TONE_OPTIONS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={toneMode === t.id}
                      onClick={() => void handleChangeToneMode(t.id)}
                      className={`min-h-[36px] px-2 rounded-lg text-xs font-semibold transition-colors ${
                        toneMode === t.id
                          ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </section>

        {/* Шаг 2. Настройки оформления */}
        {frames.length > 0 && (
          <section className="p-4 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-4">
            <h3 className="text-sm font-semibold">2. Оформление</h3>

            {/* Формат */}
            <div className="space-y-1.5">
              <div className="text-xs text-[var(--text-muted)]">Формат кадра</div>
              <div className="grid grid-cols-4 gap-1.5">
                {FORMAT_OPTIONS.map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    aria-pressed={format === fmt}
                    onClick={() => setFormat(fmt)}
                    className={`min-h-[38px] rounded-xl text-xs font-semibold transition-colors tabular-nums ${
                      format === fmt
                        ? 'bg-[#D93232] text-white'
                        : 'bg-[var(--bg)] border border-[var(--divider)] text-[var(--text)]'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            {studioKind === 'collage' ? (
              <>
                {/* Вариант сетки и отступы */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <div className="text-xs text-[var(--text-muted)]">Сетка</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {([0, 1] as const).map((v) => (
                        <button
                          key={v}
                          type="button"
                          aria-pressed={variant === v}
                          onClick={() => setVariant(v)}
                          className={`min-h-[36px] rounded-xl text-xs font-semibold ${
                            variant === v
                              ? 'bg-[#D93232] text-white'
                              : 'bg-[var(--bg)] border border-[var(--divider)]'
                          }`}
                        >
                          Вид {v + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                      <span>Поля</span>
                      <span className="tabular-nums">{padding}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={36}
                      step={2}
                      value={padding}
                      onChange={(e) => setPadding(Number(e.target.value))}
                      className="w-full accent-[#FF4D4D]"
                    />
                  </div>
                </div>

                {/* Фон */}
                <div className="space-y-1.5">
                  <div className="text-xs text-[var(--text-muted)]">Фон</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {BG_OPTIONS.map((bg) => (
                      <button
                        key={bg.id}
                        type="button"
                        aria-pressed={bgMode === bg.id}
                        onClick={() => setBgMode(bg.id)}
                        className={`min-h-[36px] rounded-xl text-xs font-semibold ${
                          bgMode === bg.id
                            ? 'bg-[#D93232] text-white'
                            : 'bg-[var(--bg)] border border-[var(--divider)]'
                        }`}
                      >
                        {bg.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* Переход анимации */}
                <div className="space-y-1.5">
                  <div className="text-xs text-[var(--text-muted)]">Переход</div>
                  <div className="flex flex-wrap gap-1.5">
                    {ANIMATION_TRANSITION_META.map((tr) => (
                      <button
                        key={tr.id}
                        type="button"
                        aria-pressed={transition === tr.id}
                        onClick={() => setTransition(tr.id)}
                        className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold ${
                          transition === tr.id
                            ? 'bg-[#D93232] text-white'
                            : 'bg-[var(--bg)] border border-[var(--divider)]'
                        }`}
                      >
                        {tr.shortLabel}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Темп */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span>Длительность кадра</span>
                    <span className="tabular-nums">{(delayMs / 1000).toFixed(1)} сек</span>
                  </div>
                  <input
                    type="range"
                    min={400}
                    max={1800}
                    step={100}
                    value={delayMs}
                    onChange={(e) => setDelayMs(Number(e.target.value))}
                    className="w-full accent-[#FF4D4D]"
                  />
                </div>

                {/* Опции анимации */}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    aria-pressed={animLivingBreath}
                    onClick={() => setAnimLivingBreath((v) => !v)}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border ${
                      animLivingBreath
                        ? 'bg-[var(--text)] text-[var(--bg)] border-[var(--text)]'
                        : 'bg-[var(--bg)] border-[var(--divider)]'
                    }`}
                  >
                    Живое дыхание
                  </button>
                  <button
                    type="button"
                    aria-pressed={animTitleCard}
                    onClick={() => setAnimTitleCard((v) => !v)}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border ${
                      animTitleCard
                        ? 'bg-[var(--text)] text-[var(--bg)] border-[var(--text)]'
                        : 'bg-[var(--bg)] border-[var(--divider)]'
                    }`}
                  >
                    Титульный кадр
                  </button>
                  <button
                    type="button"
                    aria-pressed={animDark}
                    onClick={() => setAnimDark((v) => !v)}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border ${
                      animDark
                        ? 'bg-[var(--text)] text-[var(--bg)] border-[var(--text)]'
                        : 'bg-[var(--bg)] border-[var(--divider)]'
                    }`}
                  >
                    Тёмный фон
                  </button>
                  <button
                    type="button"
                    aria-pressed={animShowDate}
                    onClick={() => setAnimShowDate((v) => !v)}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border ${
                      animShowDate
                        ? 'bg-[var(--text)] text-[var(--bg)] border-[var(--text)]'
                        : 'bg-[var(--bg)] border-[var(--divider)]'
                    }`}
                  >
                    Дата на кадре
                  </button>
                </div>
              </>
            )}

            {/* Заголовок + Печать */}
            <div className="space-y-2.5 pt-1 border-t border-[var(--divider)]">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showHeader}
                    onChange={(e) => setShowHeader(e.target.checked)}
                    className="w-4 h-4 accent-[#D93232]"
                  />
                  Заголовок на работе
                </label>

                <button
                  type="button"
                  aria-pressed={showSeal}
                  onClick={() => setShowSeal((v) => !v)}
                  className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border ${
                    showSeal
                      ? 'bg-[#D93232] border-[#D93232] text-white'
                      : 'bg-[var(--bg)] border-[var(--divider)] text-[var(--text)]'
                  }`}
                >
                  <Stamp size={13} />
                  Печать Юмэ {showSeal ? 'вкл' : 'выкл'}
                </button>
              </div>

              {showHeader && (
                <input
                  type="text"
                  value={headerText}
                  onChange={(e) => setHeaderText(e.target.value)}
                  placeholder="Клуб каллиграфии · ДД.ММ.ГГГГ"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs sm:text-sm text-[var(--text)]"
                />
              )}
            </div>
          </section>
        )}

        {/* Шаг 3. Экспорт и судьба исходников */}
        {frames.length > 0 && (
          <section className="p-4 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-4">
            <h3 className="text-sm font-semibold">3. Экспорт и исходники</h3>

            {exportProgress !== null && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-medium tabular-nums">
                  <span>Формирую файл…</span>
                  <span>{exportProgress}%</span>
                </div>
                <div className="h-2 rounded-full bg-[var(--bg)] overflow-hidden">
                  <div
                    className="h-full bg-[#D93232] transition-all duration-150"
                    style={{ width: `${exportProgress}%` }}
                  />
                </div>
              </div>
            )}

            {studioKind === 'collage' ? (
              <button
                type="button"
                disabled={Boolean(exportingKind)}
                onClick={() => void handleExportCollage()}
                className="w-full min-h-[48px] px-4 rounded-2xl bg-[#D93232] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {exportingKind === 'png' ? (
                  <Loader2 size={18} className="animate-spin" />
                ) : (
                  <Download size={18} />
                )}
                Сохранить / поделиться коллажем (PNG)
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={Boolean(exportingKind)}
                  onClick={() => void handleExportAnimation('mp4')}
                  className="min-h-[48px] px-3 rounded-2xl bg-[#D93232] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {exportingKind === 'mp4' ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Download size={16} />
                  )}
                  Сохранить MP4
                </button>
                <button
                  type="button"
                  disabled={Boolean(exportingKind)}
                  onClick={() => void handleExportAnimation('gif')}
                  className="min-h-[48px] px-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider-strong)] text-[var(--text)] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {exportingKind === 'gif' ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Download size={16} />
                  )}
                  Сохранить GIF
                </button>
              </div>
            )}

            {/* Заметный чекбокс «Сохранить эти исходники в мой дневник» — СНЯТ по умолчанию */}
            <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider-strong)] space-y-3">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveToJournal}
                  onChange={(e) => setSaveToJournal(e.target.checked)}
                  className="mt-0.5 w-5 h-5 accent-[#D93232] shrink-0"
                  data-testid="express-save-to-journal-checkbox"
                />
                <span className="text-xs sm:text-sm font-semibold text-[var(--text)] leading-snug">
                  Сохранить эти исходники в мой дневник
                  <span className="block text-[11px] font-normal text-[var(--text-muted)] mt-0.5">
                    Если не отмечено — при нажатии «Готово» временные фото сразу удалятся.
                  </span>
                </span>
              </label>

              {saveToJournal && (
                <div className="space-y-2.5 pt-2 border-t border-[var(--divider)]">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      aria-pressed={journalSaveMode === 'series'}
                      onClick={() => setJournalSaveMode('series')}
                      className={`min-h-[36px] px-2 rounded-xl text-xs font-semibold ${
                        journalSaveMode === 'series'
                          ? 'bg-[var(--text)] text-[var(--bg)]'
                          : 'bg-[var(--surface)] text-[var(--text)]'
                      }`}
                    >
                      Одной серией
                    </button>
                    <button
                      type="button"
                      aria-pressed={journalSaveMode === 'separate'}
                      onClick={() => setJournalSaveMode('separate')}
                      className={`min-h-[36px] px-2 rounded-xl text-xs font-semibold ${
                        journalSaveMode === 'separate'
                          ? 'bg-[var(--text)] text-[var(--bg)]'
                          : 'bg-[var(--surface)] text-[var(--text)]'
                      }`}
                    >
                      Отдельными записями
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setJournalTradition(null);
                        setJournalMasterId('');
                      }}
                      className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold ${
                        journalTradition === null
                          ? 'bg-[var(--text)] text-[var(--bg)]'
                          : 'bg-[var(--surface)]'
                      }`}
                    >
                      Без традиции
                    </button>
                    {TRADITIONS_ORDER.map((t) => {
                      const meta = TRADITION_META[t];
                      const active = journalTradition === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            setJournalTradition(t);
                            setJournalMasterId('');
                          }}
                          style={active ? { backgroundColor: meta.color, color: '#070102' } : undefined}
                          className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold ${
                            active ? '' : 'bg-[var(--surface)]'
                          }`}
                        >
                          {meta.label}
                        </button>
                      );
                    })}
                  </div>

                  <select
                    value={journalMasterId}
                    onChange={(e) => setJournalMasterId(e.target.value)}
                    aria-label="Мастер для сохранения"
                    className="w-full min-h-[38px] px-3 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-xs"
                  >
                    <option value="">Мастер не выбран (можно разметить позже)</option>
                    {filteredMasters.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.nativeName})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={committing || Boolean(exportingKind)}
              onClick={() => void handleDoneClick()}
              className="w-full min-h-[48px] px-4 rounded-2xl bg-[var(--text)] text-[var(--bg)] text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {committing ? <Loader2 size={17} className="animate-spin" /> : <Check size={17} />}
              {saveToJournal ? 'Сохранить в дневник и готово' : 'Готово'}
            </button>
          </section>
        )}
      </div>

      {/* Подтверждение выхода с несохранёнными временными кадрами */}
      {confirmExitOpen && (
        <div
          className="fixed inset-0 z-[80] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Подтверждение выхода из экспресс-студии"
        >
          <div className="w-full max-w-sm p-5 rounded-3xl bg-[var(--bg)] border border-[var(--divider-strong)] shadow-2xl space-y-4">
            <h3 className="text-base font-semibold text-[var(--text)] leading-snug">
              Удалить {frames.length}{' '}
              {pluralize(frames.length, 'временное фото', 'временных фото', 'временных фото')} и выйти?
            </h3>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Исходники нигде не сохранены в дневнике. Вы можете сохранить их прямо сейчас или удалить и выйти.
            </p>
            <div className="space-y-2">
              <button
                type="button"
                disabled={committing}
                onClick={() => void commitFramesAndOpenJournal()}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#D93232] text-white text-xs sm:text-sm font-semibold disabled:opacity-50"
              >
                {committing ? 'Сохраняю…' : 'Сохранить в дневник'}
              </button>
              <button
                type="button"
                disabled={committing}
                onClick={() => void finishAndCloseWithoutSaving()}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[var(--surface)] border border-[var(--divider-strong)] text-[#B42323] dark:text-[#FF8E8E] text-xs sm:text-sm font-semibold"
              >
                Удалить и выйти
              </button>
              <button
                type="button"
                disabled={committing}
                onClick={() => setConfirmExitOpen(false)}
                className="w-full min-h-[42px] px-4 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs sm:text-sm font-medium"
              >
                Отмена
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
