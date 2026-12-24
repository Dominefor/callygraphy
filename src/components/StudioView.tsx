import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Download,
  Film,
  Grid2x2,
  Pause,
  Play,
  Share2,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { TRADITION_META, TRADITIONS_ORDER } from '../data/catalog';
import type {
  AppSettings,
  AspectFormat,
  JournalEntry,
  MasterProfile,
  StudioPrefill,
  StudioSubTab,
  Tradition,
} from '../types/models';
import { formatShortDateRu, selectPresetEntries } from '../utils/analytics';
import { getMedia } from '../utils/db';
import { renderEditedCanvas } from '../utils/image';
import {
  canvasToPngBlob,
  type CollageBgMode,
  drawAnimationScene,
  exportAnimationGif,
  exportAnimationMp4,
  renderCollageToCanvas,
  renderComparisonToCanvas,
  shareOrDownloadBlob,
} from '../utils/studioExport';
import { MediaThumb } from './MediaThumb';

interface StudioViewProps {
  entries: JournalEntry[];
  masters: MasterProfile[];
  settings: AppSettings;
  prefill: StudioPrefill | null;
  onConsumePrefill: () => void;
  onChangeTraditionTheme: (tradition: Tradition | 'all') => void;
}

const FORMATS: AspectFormat[] = ['1:1', '4:5', '9:16', '16:9'];
const SPEEDS = [
  { ms: 300, label: '0.3 с' },
  { ms: 600, label: '0.6 с' },
  { ms: 1000, label: '1.0 с' },
  { ms: 1500, label: '1.5 с' },
];

export function StudioView({
  entries,
  masters,
  settings,
  prefill,
  onConsumePrefill,
  onChangeTraditionTheme,
}: StudioViewProps) {
  const [subTab, setSubTab] = useState<StudioSubTab>('collage');
  const [format, setFormat] = useState<AspectFormat>('4:5');
  const [filterTradition, setFilterTradition] = useState<Tradition | 'all'>('all');
  const [filterMasterIds, setFilterMasterIds] = useState<string[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Collage settings
  const [bgMode, setBgMode] = useState<CollageBgMode>('yume');
  const [padding, setPadding] = useState(28);
  const [showDates, setShowDates] = useState(true);
  const [headerTitle, setHeaderTitle] = useState('Мой путь каллиграфии');
  const [headerSubtitle, setHeaderSubtitle] = useState('');
  const [showSeal, setShowSeal] = useState(settings.seal.enabledByDefault);
  const [sealCorner, setSealCorner] = useState<'br' | 'bl' | 'tr' | 'tl'>('br');
  const [layoutVariant, setLayoutVariant] = useState<0 | 1>(0);

  // Animation settings
  const [speedMs, setSpeedMs] = useState(1000);
  const [crossfade, setCrossfade] = useState(true);
  const [animPlaying, setAnimPlaying] = useState(true);
  const [animShowLabel, setAnimShowLabel] = useState(true);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Comparison settings
  const [compareSource, setCompareSource] = useState<'twoEntries' | 'workVsRef'>('twoEntries');
  const [compareLeftId, setCompareLeftId] = useState<string>('');
  const [compareRightId, setCompareRightId] = useState<string>('');
  const [compareMode, setCompareMode] = useState<'slider' | 'sideBySide' | 'overlay'>('slider');
  const [splitPos, setSplitPos] = useState(50);
  const [overlayAlpha, setOverlayAlpha] = useState(50);
  const [cleanLeft, setCleanLeft] = useState(false);
  const [cleanRight, setCleanRight] = useState(false);

  const collageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const animCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedFramesRef = useRef<Array<{ id: string; canvas: HTMLCanvasElement; date: string; label: string }>>([]);
  const [framesVersion, setFramesVersion] = useState(0);

  const compareRefLeftCanvas = useRef<HTMLCanvasElement | null>(null);
  const compareRefRightCanvas = useRef<HTMLCanvasElement | null>(null);
  const comparePreviewRef = useRef<HTMLCanvasElement | null>(null);
  const [compareVersion, setCompareVersion] = useState(0);

  // Apply prefill from Journal / Reference
  useEffect(() => {
    if (!prefill) return;
    setSubTab(prefill.tab);
    if (prefill.tradition) {
      setFilterTradition(prefill.tradition);
      onChangeTraditionTheme(prefill.tradition);
    }
    if (prefill.masterIds) {
      setFilterMasterIds(prefill.masterIds);
      const firstMaster = masters.find((m) => m.id === prefill.masterIds?.[0]);
      if (firstMaster) setHeaderTitle(firstMaster.name);
    }
    if (prefill.comparePair) {
      setCompareSource('twoEntries');
      setCompareLeftId(prefill.comparePair[0]);
      setCompareRightId(prefill.comparePair[1]);
    }
    if (prefill.entryIds) {
      setSelectedIds(prefill.entryIds);
    }
    onConsumePrefill();
  }, [prefill, masters, onConsumePrefill, onChangeTraditionTheme]);

  const poolEntries = useMemo(() => {
    const sorted = entries
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
    return sorted.filter((e) => {
      if (filterTradition !== 'all' && e.tradition !== filterTradition) return false;
      if (filterMasterIds.length > 0 && !e.masterIds.some((id) => filterMasterIds.includes(id))) {
        return false;
      }
      return true;
    });
  }, [entries, filterTradition, filterMasterIds]);

  // Keep valid selection defaulting to chronological pool (up to 4 for collage)
  useEffect(() => {
    const valid = selectedIds.filter((id) => poolEntries.some((e) => e.id === id));
    if (valid.length === 0 && poolEntries.length > 0) {
      setSelectedIds(selectPresetEntries(poolEntries, 'best4').map((e) => e.id));
    } else if (valid.length !== selectedIds.length) {
      setSelectedIds(valid);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poolEntries]);

  // Default compare entries
  useEffect(() => {
    if (entries.length === 0) return;
    const chrono = entries.slice().sort((a, b) => a.date.localeCompare(b.date));
    if (!compareLeftId || !entries.some((e) => e.id === compareLeftId)) {
      setCompareLeftId(chrono[0].id);
    }
    if (!compareRightId || !entries.some((e) => e.id === compareRightId)) {
      setCompareRightId(chrono[chrono.length - 1].id);
    }
  }, [entries, compareLeftId, compareRightId]);

  const selectedEntries = useMemo(
    () =>
      selectedIds
        .map((id) => entries.find((e) => e.id === id))
        .filter((x): x is JournalEntry => Boolean(x)),
    [selectedIds, entries]
  );

  // Decode selected frames once whenever selection changes
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const decoded: Array<{ id: string; canvas: HTMLCanvasElement; date: string; label: string }> = [];
      for (const e of selectedEntries) {
        const cover = e.photos.find((p) => p.id === e.coverPhotoId) ?? e.photos[0];
        if (!cover) continue;
        const media = await getMedia(cover.mediaId);
        if (!media) continue;
        const canvas = await renderEditedCanvas(media.fullBlob, media.meta.editState, { maxSide: 720 });
        const mName = masters.find((m) => e.masterIds.includes(m.id))?.name ?? TRADITION_META[e.tradition].label;
        decoded.push({ id: e.id, canvas, date: e.date, label: mName });
      }
      if (!cancelled) {
        loadedFramesRef.current = decoded;
        setFramesVersion((v) => v + 1);
      }
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedEntries, masters]);

  // Render collage preview canvas
  useEffect(() => {
    if (subTab !== 'collage' || !collageCanvasRef.current) return;
    const frames = loadedFramesRef.current.map((f) => ({
      canvas: f.canvas,
      date: f.date,
      masterLabel: f.label,
    }));
    const rendered = renderCollageToCanvas(
      frames,
      {
        format,
        padding,
        bgMode,
        tradition: filterTradition,
        showDates,
        headerTitle,
        headerSubtitle,
        showSeal,
        seal: settings.seal,
        sealCorner,
        variant: layoutVariant,
      },
      720
    );
    const dst = collageCanvasRef.current;
    dst.width = rendered.width;
    dst.height = rendered.height;
    dst.getContext('2d')!.drawImage(rendered, 0, 0);
  }, [
    subTab,
    framesVersion,
    format,
    padding,
    bgMode,
    filterTradition,
    showDates,
    headerTitle,
    headerSubtitle,
    showSeal,
    settings.seal,
    sealCorner,
    layoutVariant,
  ]);

  // Animated canvas preview loop
  useEffect(() => {
    if (subTab !== 'animation' || !animCanvasRef.current) return;
    const frames = loadedFramesRef.current;
    const dst = animCanvasRef.current;
    const w = format === '16:9' ? 640 : 480;
    const h =
      format === '1:1'
        ? 480
        : format === '4:5'
        ? 600
        : format === '9:16'
        ? 852
        : 360;
    dst.width = w;
    dst.height = h;
    const ctx = dst.getContext('2d')!;

    if (frames.length === 0) {
      ctx.fillStyle = '#F6F4F4';
      ctx.fillRect(0, 0, w, h);
      return;
    }

    const cfg = {
      format,
      showDate: showDates,
      showLabel: animShowLabel,
      showSeal,
      seal: settings.seal,
      bgDark: settings.theme === 'dark',
    };

    if (!animPlaying || frames.length === 1) {
      drawAnimationScene(ctx, w, h, frames[0], null, 0, cfg);
      return;
    }

    let raf = 0;
    const start = performance.now();
    const fadeDur = crossfade ? Math.min(300, speedMs * 0.38) : 0;
    const tick = (now: number) => {
      const liveFrames = loadedFramesRef.current;
      if (liveFrames.length === 0) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const elapsed = Math.max(0, now - start);
      const totalDuration = liveFrames.length * speedMs;
      const cycle = elapsed % totalDuration;
      const idx = Math.min(liveFrames.length - 1, Math.floor(cycle / speedMs));
      const local = cycle - idx * speedMs;
      const cur = liveFrames[idx];
      const nxt = liveFrames[(idx + 1) % liveFrames.length];
      let blend = 0;
      if (liveFrames.length > 1 && fadeDur > 0 && local > speedMs - fadeDur) {
        blend = (local - (speedMs - fadeDur)) / fadeDur;
      }
      if (cur?.canvas) {
        drawAnimationScene(ctx, w, h, cur, blend > 0 && nxt?.canvas ? nxt : null, blend, cfg);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [
    subTab,
    framesVersion,
    format,
    speedMs,
    crossfade,
    animPlaying,
    showDates,
    animShowLabel,
    showSeal,
    settings.seal,
    settings.theme,
  ]);

  // Load comparison images
  useEffect(() => {
    if (subTab !== 'compare') return;
    let cancelled = false;
    (async () => {
      const leftEntry = entries.find((e) => e.id === compareLeftId);
      const rightEntry = entries.find((e) => e.id === compareRightId);
      if (!leftEntry) return;

      const leftCover = leftEntry.photos.find((p) => p.id === leftEntry.coverPhotoId) ?? leftEntry.photos[0];
      if (!leftCover) return;
      const leftMedia = await getMedia(leftCover.mediaId);
      if (!leftMedia) return;

      let rightMedia = null;
      if (compareSource === 'workVsRef' && leftEntry.referencePhotoId) {
        rightMedia = await getMedia(leftEntry.referencePhotoId);
      } else if (rightEntry) {
        const rightCover =
          rightEntry.photos.find((p) => p.id === rightEntry.coverPhotoId) ?? rightEntry.photos[0];
        if (rightCover) rightMedia = await getMedia(rightCover.mediaId);
      }

      const lCanvas = await renderEditedCanvas(leftMedia.fullBlob, leftMedia.meta.editState, {
        overrideCleanInk: cleanLeft || leftMedia.meta.editState.cleanInk,
        maxSide: 900,
      });
      const rCanvas = rightMedia
        ? await renderEditedCanvas(rightMedia.fullBlob, rightMedia.meta.editState, {
            overrideCleanInk: cleanRight || rightMedia.meta.editState.cleanInk,
            maxSide: 900,
          })
        : lCanvas;

      if (!cancelled) {
        compareRefLeftCanvas.current = lCanvas;
        compareRefRightCanvas.current = rCanvas;
        setCompareVersion((v) => v + 1);
      }
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [subTab, compareLeftId, compareRightId, compareSource, cleanLeft, cleanRight, entries]);

  // Draw comparison preview
  useEffect(() => {
    if (subTab !== 'compare' || !comparePreviewRef.current) return;
    const left = compareRefLeftCanvas.current;
    const right = compareRefRightCanvas.current;
    if (!left || !right) return;
    const leftEntry = entries.find((e) => e.id === compareLeftId);
    const rightEntry = entries.find((e) => e.id === compareRightId);
    const lLabel = leftEntry ? formatShortDateRu(leftEntry.date) : 'Было';
    const rLabel =
      compareSource === 'workVsRef' && leftEntry?.referencePhotoId
        ? 'Образец'
        : rightEntry
        ? formatShortDateRu(rightEntry.date)
        : 'Стало';

    const out = renderComparisonToCanvas(
      left,
      right,
      compareMode,
      splitPos / 100,
      overlayAlpha / 100,
      lLabel,
      rLabel,
      showSeal ? settings.seal : undefined
    );
    const dst = comparePreviewRef.current;
    dst.width = out.width;
    dst.height = out.height;
    dst.getContext('2d')!.drawImage(out, 0, 0);
  }, [
    subTab,
    compareVersion,
    compareMode,
    splitPos,
    overlayAlpha,
    compareLeftId,
    compareRightId,
    compareSource,
    entries,
    showSeal,
    settings.seal,
  ]);

  const moveSelected = (idx: number, dir: -1 | 1) => {
    setSelectedIds((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const handleExportCollage = async () => {
    if (loadedFramesRef.current.length === 0) return;
    setStatusMessage('Формирую коллаж PNG...');
    try {
      const full = renderCollageToCanvas(
        loadedFramesRef.current.map((f) => ({ canvas: f.canvas, date: f.date, masterLabel: f.label })),
        {
          format,
          padding,
          bgMode,
          tradition: filterTradition,
          showDates,
          headerTitle,
          headerSubtitle,
          showSeal,
          seal: settings.seal,
          sealCorner,
          variant: layoutVariant,
        },
        1080
      );
      const blob = await canvasToPngBlob(full);
      const res = await shareOrDownloadBlob(blob, `yume-collage-${Date.now()}.png`);
      setStatusMessage(res === 'shared' ? 'Открыто меню сохранения' : 'Коллаж сохранён (PNG)');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Ошибка экспорта коллажа');
    }
  };

  const handleExportGif = async () => {
    if (loadedFramesRef.current.length === 0) return;
    setExportProgress(0);
    setStatusMessage('Создаю GIF-анимацию...');
    try {
      const blob = await exportAnimationGif(
        loadedFramesRef.current,
        {
          format,
          showDate: showDates,
          showLabel: animShowLabel,
          showSeal,
          seal: settings.seal,
          bgDark: settings.theme === 'dark',
        },
        speedMs,
        crossfade,
        setExportProgress
      );
      const res = await shareOrDownloadBlob(blob, `yume-progress-${Date.now()}.gif`);
      setStatusMessage(res === 'shared' ? 'GIF отправлен в меню сохранения' : 'GIF сохранён');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Не удалось создать GIF');
    } finally {
      setExportProgress(null);
    }
  };

  const handleExportMp4 = async () => {
    if (loadedFramesRef.current.length === 0) return;
    setExportProgress(0);
    setStatusMessage('Кодирую видео...');
    try {
      const { blob, ext, usedFallback } = await exportAnimationMp4(
        loadedFramesRef.current,
        {
          format,
          showDate: showDates,
          showLabel: animShowLabel,
          showSeal,
          seal: settings.seal,
          bgDark: settings.theme === 'dark',
        },
        speedMs,
        crossfade,
        setExportProgress
      );
      await shareOrDownloadBlob(blob, `yume-progress-${Date.now()}.${ext}`);
      setStatusMessage(
        usedFallback
          ? `Видео сохранено в .${ext} (резервный кодер). Для iPhone лучше использовать GIF.`
          : 'MP4-видео успешно сохранено'
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Ошибка кодирования видео. Попробуйте GIF.');
    } finally {
      setExportProgress(null);
    }
  };

  const handleExportCompare = async () => {
    if (!comparePreviewRef.current) return;
    const blob = await canvasToPngBlob(comparePreviewRef.current);
    const res = await shareOrDownloadBlob(blob, `yume-compare-${Date.now()}.png`);
    setStatusMessage(res === 'shared' ? 'Открыто меню сохранения' : 'Сравнение сохранено (PNG)');
  };

  const renderFormatAndFilters = () => (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <span className="text-xs font-semibold text-[var(--text-muted)]">1. Формат</span>
        <div className="grid grid-cols-4 gap-1.5">
          {FORMATS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFormat(f)}
              className={`min-h-[42px] rounded-xl text-xs font-semibold tabular-nums transition-colors ${
                format === f
                  ? 'bg-[#FF4D4D] text-white'
                  : 'bg-[var(--surface)] text-[var(--text)]'
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <span className="text-xs font-semibold text-[var(--text-muted)]">2. Традиция и мастер</span>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setFilterTradition('all');
              setFilterMasterIds([]);
              onChangeTraditionTheme('all');
            }}
            className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold ${
              filterTradition === 'all' ? 'bg-[var(--text)] text-[var(--bg)]' : 'bg-[var(--surface)]'
            }`}
          >
            Все
          </button>
          {TRADITIONS_ORDER.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setFilterTradition(t);
                setFilterMasterIds([]);
                onChangeTraditionTheme(t);
              }}
              style={
                filterTradition === t
                  ? { backgroundColor: TRADITION_META[t].color, color: '#070102' }
                  : undefined
              }
              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold ${
                filterTradition === t ? '' : 'bg-[var(--surface)]'
              }`}
            >
              {TRADITION_META[t].label}
            </button>
          ))}
        </div>

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pt-1">
          {masters
            .filter((m) => filterTradition === 'all' || m.tradition === filterTradition)
            .map((m) => {
              const active = filterMasterIds.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() =>
                    setFilterMasterIds((prev) =>
                      prev.includes(m.id) ? prev.filter((x) => x !== m.id) : [...prev, m.id]
                    )
                  }
                  className={`min-h-[36px] px-2.5 rounded-lg text-xs whitespace-nowrap shrink-0 border ${
                    active
                      ? 'bg-[var(--dir-accent)] text-[var(--dir-on-accent)] border-transparent font-semibold'
                      : 'border-[var(--divider-strong)] text-[var(--text-muted)]'
                  }`}
                >
                  {m.name}
                </button>
              );
            })}
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--text-muted)]">
            3. Кадры ({selectedIds.length} из {poolEntries.length})
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'best4', label: '4 лучших' },
              { id: 'onePerMonth', label: 'По 1 в месяц' },
              { id: 'covers', label: 'Только обложки' },
              { id: 'all', label: 'Все кадры' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelectedIds(selectPresetEntries(poolEntries, p.id).map((e) => e.id))}
              className="min-h-[36px] px-2.5 rounded-lg bg-[var(--surface)] text-xs font-medium hover:bg-[var(--surface-2)]"
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-4 sm:grid-cols-5 gap-2 max-h-48 overflow-y-auto p-1">
          {poolEntries.map((e) => {
            const orderIdx = selectedIds.indexOf(e.id);
            const selected = orderIdx !== -1;
            const cover = e.photos.find((p) => p.id === e.coverPhotoId) ?? e.photos[0];
            return (
              <button
                key={e.id}
                type="button"
                onClick={() =>
                  setSelectedIds((prev) =>
                    prev.includes(e.id) ? prev.filter((id) => id !== e.id) : [...prev, e.id]
                  )
                }
                className={`relative aspect-[4/5] rounded-xl overflow-hidden border-2 transition-all ${
                  selected ? 'border-[#FF4D4D]' : 'border-transparent opacity-65'
                }`}
              >
                <MediaThumb mediaId={cover?.mediaId} alt="" className="w-full h-full object-cover" />
                {selected && (
                  <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#FF4D4D] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {orderIdx + 1}
                  </span>
                )}
                <span className="absolute inset-x-0 bottom-0 text-[9px] font-medium text-white bg-black/55 py-0.5 tabular-nums">
                  {formatShortDateRu(e.date).slice(0, 5)}
                </span>
              </button>
            );
          })}
        </div>

        {selectedIds.length > 1 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {selectedIds.map((id, i) => {
              const e = entries.find((x) => x.id === id);
              if (!e) return null;
              return (
                <div
                  key={id}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--surface)] text-[11px] tabular-nums"
                >
                  <span>
                    {i + 1}. {formatShortDateRu(e.date).slice(0, 5)}
                  </span>
                  <button
                    type="button"
                    aria-label="Передвинуть раньше"
                    onClick={() => moveSelected(i, -1)}
                    className="p-0.5 hover:text-[#FF4D4D]"
                  >
                    <ArrowUp size={12} />
                  </button>
                  <button
                    type="button"
                    aria-label="Передвинуть позже"
                    onClick={() => moveSelected(i, 1)}
                    className="p-0.5 hover:text-[#FF4D4D]"
                  >
                    <ArrowDown size={12} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  if (entries.length === 0) {
    return (
      <div className="py-12 px-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] text-center space-y-2">
        <h2 className="text-xl font-semibold">Студия ждёт ваши работы</h2>
        <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
          Добавьте хотя бы одну фотографию в Журнал (или загрузите учебный пример), чтобы собирать коллажи, анимации и сравнения.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Sub-tabs */}
      <div
        className="flex items-center gap-1 p-1 bg-[var(--surface)] rounded-xl max-w-md"
        role="tablist"
        aria-label="Инструменты Студии"
      >
        {(
          [
            { id: 'collage', label: 'Коллаж', icon: Grid2x2 },
            { id: 'animation', label: 'Анимация', icon: Film },
            { id: 'compare', label: 'Сравнение', icon: SlidersHorizontal },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={subTab === t.id}
              onClick={() => {
                setSubTab(t.id);
                setStatusMessage(null);
              }}
              className={`flex-1 min-h-[42px] px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                subTab === t.id
                  ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              <Icon size={15} />
              {t.label}
            </button>
          );
        })}
      </div>

      {statusMessage && (
        <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--divider-strong)] text-xs font-medium text-[var(--text)]">
          {statusMessage}
          {exportProgress !== null && ` · ${exportProgress}%`}
        </div>
      )}

      {/* COLLAGE TAB */}
      {subTab === 'collage' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 space-y-3">
            <div className="p-3 rounded-2xl bg-[var(--surface)] flex items-center justify-center min-h-[320px]">
              <canvas
                ref={collageCanvasRef}
                data-testid="collage-canvas"
                className="max-w-full max-h-[60vh] rounded-xl shadow-sm bg-white"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleExportCollage()}
                disabled={selectedEntries.length === 0}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#FF4D4D] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                <Share2 size={17} />
                Сохранить коллаж (PNG)
              </button>
              <button
                type="button"
                onClick={() => setLayoutVariant((v) => (v === 0 ? 1 : 0))}
                className="min-h-[48px] px-4 rounded-xl bg-[var(--surface)] text-sm font-medium"
              >
                Вариант сетки
              </button>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-5">
            {renderFormatAndFilters()}

            <div className="p-4 rounded-2xl bg-[var(--surface)] space-y-4">
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-[var(--text-muted)]">Фон коллажа</span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'white', label: 'Белый' },
                      { id: 'yume', label: 'Модуль Юмэ' },
                      { id: 'dark', label: 'Тёмная тушь' },
                      { id: 'tradition', label: 'Традиция' },
                    ] as const
                  ).map((bg) => (
                    <button
                      key={bg.id}
                      type="button"
                      onClick={() => setBgMode(bg.id)}
                      className={`min-h-[40px] px-2 rounded-xl text-xs font-semibold ${
                        bgMode === bg.id
                          ? 'bg-[var(--text)] text-[var(--bg)]'
                          : 'bg-[var(--bg)] text-[var(--text-muted)]'
                      }`}
                    >
                      {bg.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs text-[var(--text-muted)] tabular-nums">
                  <span>Отступы</span>
                  <span>{padding} px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={64}
                  value={padding}
                  onChange={(e) => setPadding(Number(e.target.value))}
                  className="w-full accent-[#FF4D4D]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={headerTitle}
                  onChange={(e) => setHeaderTitle(e.target.value)}
                  placeholder="Заголовок (например: Ван Сичжи)"
                  className="min-h-[42px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs"
                />
                <input
                  type="text"
                  value={headerSubtitle}
                  onChange={(e) => setHeaderSubtitle(e.target.value)}
                  placeholder="Подпись (например: Осень–зима 2026)"
                  className="min-h-[42px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowDates((v) => !v)}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                    showDates ? 'bg-[var(--text)] text-[var(--bg)]' : 'bg-[var(--bg)] text-[var(--text-muted)]'
                  }`}
                >
                  {showDates && <Check size={14} />}
                  Даты
                </button>
                <button
                  type="button"
                  onClick={() => setShowSeal((v) => !v)}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                    showSeal ? 'bg-[#C92A2A] text-white' : 'bg-[var(--bg)] text-[var(--text-muted)]'
                  }`}
                >
                  {showSeal && <Check size={14} />}
                  Красная печать
                </button>
                {showSeal && (
                  <select
                    value={sealCorner}
                    onChange={(e) => setSealCorner(e.target.value as 'br' | 'bl' | 'tr' | 'tl')}
                    className="min-h-[40px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs"
                  >
                    <option value="br">Справа внизу</option>
                    <option value="bl">Слева внизу</option>
                    <option value="tr">Справа вверху</option>
                    <option value="tl">Слева вверху</option>
                  </select>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ANIMATION TAB */}
      {subTab === 'animation' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 space-y-3">
            <div className="p-3 rounded-2xl bg-[var(--surface)] flex flex-col items-center gap-3">
              <canvas
                ref={animCanvasRef}
                data-testid="animation-canvas"
                className="max-w-full max-h-[55vh] rounded-xl bg-white"
              />
              <button
                type="button"
                onClick={() => setAnimPlaying((p) => !p)}
                className="min-h-[42px] px-4 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-semibold inline-flex items-center gap-2"
              >
                {animPlaying ? <Pause size={15} /> : <Play size={15} />}
                {animPlaying ? 'Пауза' : 'Воспроизвести'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={exportProgress !== null || selectedEntries.length === 0}
                onClick={() => void handleExportGif()}
                className="min-h-[48px] px-4 rounded-xl bg-[#FF4D4D] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                <Download size={17} />
                Экспорт GIF
              </button>
              <button
                type="button"
                disabled={exportProgress !== null || selectedEntries.length === 0}
                onClick={() => void handleExportMp4()}
                className="min-h-[48px] px-4 rounded-xl bg-[var(--text)] text-[var(--bg)] text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                <Film size={17} />
                Экспорт MP4
              </button>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-5">
            {renderFormatAndFilters()}

            <div className="p-4 rounded-2xl bg-[var(--surface)] space-y-4">
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-[var(--text-muted)]">Темп смены кадров</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {SPEEDS.map((sp) => (
                    <button
                      key={sp.ms}
                      type="button"
                      onClick={() => setSpeedMs(sp.ms)}
                      className={`min-h-[40px] rounded-xl text-xs font-semibold tabular-nums ${
                        speedMs === sp.ms
                          ? 'bg-[var(--text)] text-[var(--bg)]'
                          : 'bg-[var(--bg)] text-[var(--text-muted)]'
                      }`}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setCrossfade((v) => !v)}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold ${
                    crossfade ? 'bg-[var(--text)] text-[var(--bg)]' : 'bg-[var(--bg)] text-[var(--text-muted)]'
                  }`}
                >
                  Плавный кроссфейд
                </button>
                <button
                  type="button"
                  onClick={() => setShowDates((v) => !v)}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold ${
                    showDates ? 'bg-[var(--text)] text-[var(--bg)]' : 'bg-[var(--bg)] text-[var(--text-muted)]'
                  }`}
                >
                  Дата на кадре
                </button>
                <button
                  type="button"
                  onClick={() => setAnimShowLabel((v) => !v)}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold ${
                    animShowLabel ? 'bg-[var(--text)] text-[var(--bg)]' : 'bg-[var(--bg)] text-[var(--text-muted)]'
                  }`}
                >
                  Мастер / стиль
                </button>
                <button
                  type="button"
                  onClick={() => setShowSeal((v) => !v)}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold ${
                    showSeal ? 'bg-[#C92A2A] text-white' : 'bg-[var(--bg)] text-[var(--text-muted)]'
                  }`}
                >
                  Печать
                </button>
              </div>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                GIF кодируется полностью офлайн прямо в браузере (gifenc). MP4 использует WebCodecs / mediabunny; если устройство не поддерживает H.264, сработает резервный кодер или подсказка выбрать GIF.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* COMPARE TAB */}
      {subTab === 'compare' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-3">
            <div className="p-3 rounded-2xl bg-[var(--surface)] flex items-center justify-center min-h-[320px]">
              <canvas
                ref={comparePreviewRef}
                data-testid="compare-canvas"
                className="max-w-full max-h-[60vh] rounded-xl bg-white"
              />
            </div>

            {compareMode === 'slider' && (
              <label className="block space-y-1">
                <div className="flex justify-between text-xs text-[var(--text-muted)] tabular-nums">
                  <span>Положение шторки</span>
                  <span>{splitPos}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={splitPos}
                  onChange={(e) => setSplitPos(Number(e.target.value))}
                  className="w-full accent-[#FF4D4D]"
                />
              </label>
            )}

            {compareMode === 'overlay' && (
              <label className="block space-y-1">
                <div className="flex justify-between text-xs text-[var(--text-muted)] tabular-nums">
                  <span>Прозрачность наложения</span>
                  <span>{overlayAlpha}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={overlayAlpha}
                  onChange={(e) => setOverlayAlpha(Number(e.target.value))}
                  className="w-full accent-[#FF4D4D]"
                />
              </label>
            )}

            <button
              type="button"
              onClick={() => void handleExportCompare()}
              className="w-full min-h-[48px] px-4 rounded-xl bg-[#FF4D4D] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <Share2 size={17} />
              Сохранить сравнение (PNG)
            </button>
          </div>

          <div className="lg:col-span-5 p-4 rounded-2xl bg-[var(--surface)] space-y-4">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setCompareSource('twoEntries')}
                className={`min-h-[40px] rounded-xl text-xs font-semibold ${
                  compareSource === 'twoEntries'
                    ? 'bg-[var(--text)] text-[var(--bg)]'
                    : 'bg-[var(--bg)] text-[var(--text-muted)]'
                }`}
              >
                Было / Стало
              </button>
              <button
                type="button"
                onClick={() => setCompareSource('workVsRef')}
                className={`min-h-[40px] rounded-xl text-xs font-semibold ${
                  compareSource === 'workVsRef'
                    ? 'bg-[var(--text)] text-[var(--bg)]'
                    : 'bg-[var(--bg)] text-[var(--text-muted)]'
                }`}
              >
                Работа / Образец
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'slider', label: 'Шторка' },
                  { id: 'sideBySide', label: 'Рядом' },
                  { id: 'overlay', label: 'Наложение' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setCompareMode(m.id)}
                  className={`min-h-[40px] rounded-xl text-xs font-semibold ${
                    compareMode === m.id
                      ? 'bg-[#FF4D4D] text-white'
                      : 'bg-[var(--bg)] text-[var(--text-muted)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="space-y-2.5">
              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-muted)]">
                  {compareSource === 'workVsRef' ? 'Моя работа' : 'Левый лист (Было)'}
                </span>
                <select
                  value={compareLeftId}
                  onChange={(e) => setCompareLeftId(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs"
                >
                  {entries.map((e) => (
                    <option key={e.id} value={e.id}>
                      {formatShortDateRu(e.date)} — {e.monument || TRADITION_META[e.tradition].label}
                    </option>
                  ))}
                </select>
              </label>

              {compareSource === 'twoEntries' && (
                <label className="block space-y-1">
                  <span className="text-xs text-[var(--text-muted)]">Правый лист (Стало)</span>
                  <select
                    value={compareRightId}
                    onChange={(e) => setCompareRightId(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs"
                  >
                    {entries.map((e) => (
                      <option key={e.id} value={e.id}>
                        {formatShortDateRu(e.date)} — {e.monument || TRADITION_META[e.tradition].label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setCleanLeft((v) => !v)}
                className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                  cleanLeft ? 'bg-[#F5BC2D] text-[#070102]' : 'bg-[var(--bg)]'
                }`}
              >
                <Sparkles size={14} />
                Чистая тушь (левый)
              </button>
              <button
                type="button"
                onClick={() => setCleanRight((v) => !v)}
                className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                  cleanRight ? 'bg-[#F5BC2D] text-[#070102]' : 'bg-[var(--bg)]'
                }`}
              >
                <Sparkles size={14} />
                Чистая тушь (правый)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
