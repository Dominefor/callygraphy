import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ChevronsUpDown,
  Download,
  Film,
  Grid2x2,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { INITIAL_STYLES, getTraditionMetaOrNull } from '../data/catalog';
import { REFERENCE_ASSETS, type ReferenceAsset } from '../data/referenceAssets';
import type {
  AnimationTransitionStyle,
  AppSettings,
  AspectFormat,
  JournalEntry,
  MasterProfile,
  StudioPrefill,
  StudioSubTab,
  Tradition,
} from '../types/models';
import { formatBytes, formatShortDateRu } from '../utils/analytics';
import { getMedia } from '../utils/db';
import { mediaFieldToBlob } from '../utils/mediaStorage';
import {
  loadImageFromBlob,
  releaseCanvas,
  renderEditedCanvas,
} from '../utils/image';
import {
  ANIMATION_TRANSITION_META,
  canvasToPngBlob,
  type CollageBgMode,
  drawAnimationScene,
  drawTitleCard,
  exportAnimationGif,
  exportAnimationMp4,
  GIF_QUALITY_PRESETS,
  type GifQualityPreset,
  renderCollageToCanvas,
  renderComparisonToCanvas,
  shareOrDownloadBlob,
} from '../utils/studioExport';
import {
  buildFrameCandidates,
  DEFAULT_STUDIO_FILTER,
  filterFrameCandidates,
  selectStudioPreset,
  type StudioFilterState,
  type StudioFrameCandidate,
} from '../utils/studioFilters';
import { useBackStackEntry } from '../hooks/useBackStack';
import { useEdgeSwipeBack } from '../hooks/useEdgeSwipeBack';
import { FramePickerGrid } from './FramePickerGrid';
import { MediaImage } from './MediaImage';
import { ReferenceImage } from './ReferenceImage';
import {
  DEFAULT_OVERLAY_TRANSFORM,
  loadStudioDrafts,
  saveStudioDrafts,
  type OverlayTransform,
} from '../utils/studioDrafts';
import { getKindNotesByCategory, shouldShowKindNote } from '../services/kindNotesService';
import { triggerHaptic } from '../utils/haptics';
import { ExhibitionModal } from './ExhibitionModal';

const LAST_EXPORT_STYLE_KEY = 'yume_last_export_style_v1';

interface SavedExportStyle {
  format: AspectFormat;
  speedMs: number;
  transitionStyle: AnimationTransitionStyle;
  livingBreath: boolean;
  titleCard: boolean;
  gifQuality: GifQualityPreset;
  showDates: boolean;
  animShowLabel: boolean;
  showSeal: boolean;
}

function readLastExportStyle(): SavedExportStyle | null {
  try {
    const raw = localStorage.getItem(LAST_EXPORT_STYLE_KEY);
    return raw ? (JSON.parse(raw) as SavedExportStyle) : null;
  } catch {
    return null;
  }
}

function writeLastExportStyle(style: SavedExportStyle): void {
  try {
    localStorage.setItem(LAST_EXPORT_STYLE_KEY, JSON.stringify(style));
  } catch {
    // Ignore storage error
  }
}

function TransitionMiniIcon({ id, active }: { id: AnimationTransitionStyle; active: boolean }) {
  const stroke = active ? '#FFFFFF' : 'currentColor';
  const accent = active ? 'rgba(255,255,255,0.55)' : '#FF4D4D';
  switch (id) {
    case 'cut':
      return (
        <svg viewBox="0 0 36 22" className="w-8 h-5" aria-hidden="true">
          <rect x="2" y="3" width="13" height="16" rx="2" fill="none" stroke={stroke} strokeWidth="1.6" />
          <line x1="18" y1="2" x2="18" y2="20" stroke={accent} strokeWidth="1.8" strokeDasharray="2 2" />
          <rect x="21" y="3" width="13" height="16" rx="2" fill="none" stroke={stroke} strokeWidth="1.6" />
        </svg>
      );
    case 'inkFade':
      return (
        <svg viewBox="0 0 36 22" className="w-8 h-5" aria-hidden="true">
          <rect x="4" y="3" width="16" height="16" rx="2" fill="none" stroke={stroke} strokeWidth="1.5" opacity="0.55" />
          <rect x="16" y="3" width="16" height="16" rx="2" fill={accent} opacity="0.35" stroke={stroke} strokeWidth="1.5" />
        </svg>
      );
    case 'scroll':
      return (
        <svg viewBox="0 0 36 22" className="w-8 h-5" aria-hidden="true">
          <rect x="4" y="3" width="22" height="16" rx="1.5" fill="none" stroke={stroke} strokeWidth="1.5" />
          <rect x="26" y="1.5" width="4.5" height="19" rx="2" fill={accent} stroke={stroke} strokeWidth="1.3" />
          <path d="M22 11H12M15 8l-3 3 3 3" fill="none" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'verticalRoll':
      return (
        <svg viewBox="0 0 36 22" className="w-8 h-5" aria-hidden="true">
          <rect x="9" y="2" width="18" height="7" rx="1.5" fill="none" stroke={stroke} strokeWidth="1.4" opacity="0.55" />
          <rect x="9" y="12" width="18" height="8" rx="1.5" fill={accent} opacity="0.3" stroke={stroke} strokeWidth="1.5" />
          <path d="M18 17V6M15.5 8.5 18 6l2.5 2.5" fill="none" stroke={stroke} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'pageFlip':
      return (
        <svg viewBox="0 0 36 22" className="w-8 h-5" aria-hidden="true">
          <rect x="4" y="3" width="14" height="16" rx="1.5" fill="none" stroke={stroke} strokeWidth="1.4" />
          <path d="M18 3C24 2.5 29 5 32 7v12c-3-1.5-8-3-14 0V3z" fill={accent} opacity="0.35" stroke={stroke} strokeWidth="1.5" />
        </svg>
      );
    case 'cardFlip':
      return (
        <svg viewBox="0 0 36 22" className="w-8 h-5" aria-hidden="true">
          <polygon points="11,4 25,2 25,20 11,18" fill={accent} opacity="0.35" stroke={stroke} strokeWidth="1.6" />
          <path d="M6 11h3M27 11h3" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'brushWipe':
      return (
        <svg viewBox="0 0 36 22" className="w-8 h-5" aria-hidden="true">
          <rect x="4" y="3" width="28" height="16" rx="2" fill="none" stroke={stroke} strokeWidth="1.4" />
          <path d="M18 3c2 3-3 5 0 8s-2 5 0 8h12a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2H18z" fill={accent} opacity="0.45" />
        </svg>
      );
  }
}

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

const GIF_SIZE_OPTIONS: Array<{ id: GifQualityPreset; title: string; subtitle: string }> = [
  { id: 'light', title: 'Лёгкий (VK / TG)', subtitle: 'до 480px · 64 цв.' },
  { id: 'medium', title: 'Средний', subtitle: 'до 640px · 128 цв.' },
  { id: 'high', title: 'Высокий (архив)', subtitle: 'до 800px · 256 цв.' },
];

const LARGE_GIF_WARNING_BYTES = 1_800_000;

type CompareSlot =
  | { kind: 'sheet'; entryId: string; photoId?: string }
  | { kind: 'entryRef'; entryId: string; mediaId: string }
  | { kind: 'asset'; assetId: string };

interface LastAnimationExport {
  blob: Blob;
  filename: string;
  kind: 'gif' | 'mp4' | 'webm';
  sizeBytes: number;
  usedFallback?: boolean;
}

function getExportYear(): string {
  return String(new Date().getFullYear());
}

function renderAssetFallbackCanvas(asset: ReferenceAsset): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 720;
  c.height = 900;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#F7F2E8';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#2B2220';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 220px "Noto Serif TC", "Songti TC", serif';
  ctx.fillText(asset.fallbackGlyph || '書', c.width / 2, c.height * 0.44);
  ctx.font = '600 28px Montserrat, sans-serif';
  ctx.fillText(asset.title, c.width / 2, c.height * 0.72);
  ctx.fillStyle = '#6D625E';
  ctx.font = '500 20px Montserrat, sans-serif';
  ctx.fillText(asset.nativeTitle || asset.year || '', c.width / 2, c.height * 0.78);
  return c;
}

async function renderAssetToCanvas(asset: ReferenceAsset): Promise<HTMLCanvasElement> {
  try {
    const resp = await fetch(asset.localPath);
    if (resp.ok && resp.headers.get('content-type')?.startsWith('image/')) {
      const blob = await resp.blob();
      const img = await loadImageFromBlob(blob);
      const sw = img.naturalWidth || img.width || 720;
      const sh = img.naturalHeight || img.height || 900;
      const scale = Math.min(1, 900 / Math.max(sw, sh));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(sw * scale));
      c.height = Math.max(1, Math.round(sh * scale));
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      return c;
    }
  } catch {
    // Fallback to clean silk card canvas below
  }
  return renderAssetFallbackCanvas(asset);
}

export function StudioView({
  entries,
  masters,
  settings,
  prefill,
  onConsumePrefill,
  onChangeTraditionTheme,
}: StudioViewProps) {
  const initialDraftsRef = useRef<ReturnType<typeof loadStudioDrafts> | null>(null);
  if (!initialDraftsRef.current) {
    initialDraftsRef.current = loadStudioDrafts(settings.seal.enabledByDefault);
  }
  const initialDrafts = initialDraftsRef.current;

  const [subTab, setSubTab] = useState<StudioSubTab>('collage');
  const [format, setFormat] = useState<AspectFormat>(initialDrafts.format);
  const [studioFilter, setStudioFilter] = useState<StudioFilterState>(DEFAULT_STUDIO_FILTER);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  // Collage settings
  const [bgMode, setBgMode] = useState<CollageBgMode>(initialDrafts.collage.bgMode);
  const [padding, setPadding] = useState(initialDrafts.collage.padding);
  const [showDates, setShowDates] = useState(initialDrafts.collage.showDates);
  const [headerTitle, setHeaderTitle] = useState(initialDrafts.collage.headerTitle);
  const [headerSubtitle, setHeaderSubtitle] = useState(initialDrafts.collage.headerSubtitle);
  const [showSeal, setShowSeal] = useState(initialDrafts.collage.showSeal);
  const [sealCorner, setSealCorner] = useState<'br' | 'bl' | 'tr' | 'tl'>(initialDrafts.collage.sealCorner);
  const [layoutVariant, setLayoutVariant] = useState<0 | 1>(initialDrafts.collage.layoutVariant);

  // Animation settings (по умолчанию Лёгкий GIF и Резкий переход ради веса для VK / TG)
  const [speedMs, setSpeedMs] = useState(initialDrafts.animation.speedMs);
  const [transitionStyle, setTransitionStyle] = useState<AnimationTransitionStyle>(initialDrafts.animation.transitionStyle);
  const [livingBreath, setLivingBreath] = useState(initialDrafts.animation.livingBreath);
  const [titleCard, setTitleCard] = useState(initialDrafts.animation.titleCard);
  const [gifQuality, setGifQuality] = useState<GifQualityPreset>(initialDrafts.animation.gifQuality);
  const [animPlaying, setAnimPlaying] = useState(true);
  const [animShowLabel, setAnimShowLabel] = useState(initialDrafts.animation.animShowLabel);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [lastAnimExport, setLastAnimExport] = useState<LastAnimationExport | null>(null);
  const [lastExportStyle, setLastExportStyle] = useState<SavedExportStyle | null>(() =>
    readLastExportStyle()
  );
  const [exhibitionOpen, setExhibitionOpen] = useState(false);

  // Компактный sticky-предпросмотр и 4 вкладки в Анимации и Коллаже
  const [animTab, setAnimTab] = useState<'frames' | 'transition' | 'style' | 'export'>('frames');
  const [collageTab, setCollageTab] = useState<'frames' | 'layout' | 'style' | 'export'>('frames');
  const [animPreviewExpanded, setAnimPreviewExpanded] = useState(false);
  const [collagePreviewExpanded, setCollagePreviewExpanded] = useState(false);
  const [jumpToTransitionTick, setJumpToTransitionTick] = useState(0);
  const animPreviewFrameIdxRef = useRef<number>(0);
  const lastHandledJumpTickRef = useRef<number>(0);

  const quietProgressNote = useMemo(() => {
    const list = getKindNotesByCategory('progress');
    return list[entries.length % list.length] ?? list[0];
  }, [entries.length]);

  // Comparison settings
  const [compareSource, setCompareSource] = useState<'twoEntries' | 'workVsRef'>('twoEntries');
  const [leftSlot, setLeftSlot] = useState<CompareSlot | null>(null);
  const [rightSlot, setRightSlot] = useState<CompareSlot | null>(null);
  const [compareMode, setCompareMode] = useState<'slider' | 'sideBySide' | 'overlay'>(initialDrafts.compare.compareMode);
  const [splitPos, setSplitPos] = useState(50);
  const [overlayAlpha, setOverlayAlpha] = useState(initialDrafts.compare.overlayAlpha);
  const [overlayTransform, setOverlayTransform] = useState<OverlayTransform>(
    initialDrafts.compare.overlayTransform
  );
  const [aligningOverlay, setAligningOverlay] = useState(false);
  const [cleanLeft, setCleanLeft] = useState(false);
  const [cleanRight, setCleanRight] = useState(false);
  const overlayPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const overlayGestureRef = useRef<{
    lastX: number;
    lastY: number;
    lastDist: number | null;
  }>({ lastX: 0, lastY: 0, lastDist: null });

  // Persist Studio drafts cleanly across visits
  useEffect(() => {
    saveStudioDrafts({
      format,
      collage: {
        bgMode,
        padding,
        showDates,
        headerTitle,
        headerSubtitle,
        showSeal,
        sealCorner,
        layoutVariant,
      },
      animation: {
        speedMs,
        transitionStyle,
        livingBreath,
        titleCard,
        gifQuality,
        animShowLabel,
      },
      compare: {
        compareMode,
        overlayAlpha,
        overlayTransform,
      },
    });
  }, [
    format,
    bgMode,
    padding,
    showDates,
    headerTitle,
    headerSubtitle,
    showSeal,
    sealCorner,
    layoutVariant,
    speedMs,
    transitionStyle,
    livingBreath,
    titleCard,
    gifQuality,
    animShowLabel,
    compareMode,
    overlayAlpha,
    overlayTransform,
  ]);

  // Compare gallery picker modal state
  const [comparePickerSide, setComparePickerSide] = useState<'left' | 'right' | null>(null);
  const [comparePickerTab, setComparePickerTab] = useState<'works' | 'samples'>('works');
  const [comparePickerFilter, setComparePickerFilter] = useState<StudioFilterState>({
    ...DEFAULT_STUDIO_FILTER,
    scope: 'allSheets',
  });

  useBackStackEntry(comparePickerSide !== null, () => setComparePickerSide(null));
  const comparePickerSwipe = useEdgeSwipeBack({
    enabled: comparePickerSide !== null,
    onBack: () => setComparePickerSide(null),
  });

  const collageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const animCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedFramesRef = useRef<
    Array<{ key: string; canvas: HTMLCanvasElement; date: string; label: string }>
  >([]);
  const [framesVersion, setFramesVersion] = useState(0);

  const compareRefLeftCanvas = useRef<HTMLCanvasElement | null>(null);
  const compareRefRightCanvas = useRef<HTMLCanvasElement | null>(null);
  const comparePreviewRef = useRef<HTMLCanvasElement | null>(null);
  const [compareVersion, setCompareVersion] = useState(0);

  // Карта всех кадров по ключу `${entryId}:${photoId}` (работает и для обложек, и для отдельных листов серий)
  const allSheetCandidates = useMemo(
    () => buildFrameCandidates(entries, 'allSheets'),
    [entries]
  );

  const candidateByKey = useMemo(() => {
    const map = new Map<string, StudioFrameCandidate>();
    for (const c of allSheetCandidates) map.set(c.key, c);
    return map;
  }, [allSheetCandidates]);

  // Список записей с прикреплёнными пользовательскими образцами + классические работы ReferenceAssets
  const entryReferenceItems = useMemo(
    () => entries.filter((e) => Boolean(e.referencePhotoId)),
    [entries]
  );
  const museumWorkAssets = useMemo(
    () => Object.values(REFERENCE_ASSETS).filter((a) => a.kind === 'work'),
    []
  );

  // Apply prefill from Journal / Reference / EntryDetail
  useEffect(() => {
    if (!prefill) return;
    setSubTab(prefill.tab);
    setStatusMessage(null);
    setLastAnimExport(null);

    if (prefill.tradition || prefill.masterIds || prefill.styleId) {
      setStudioFilter((prev) => ({
        ...prev,
        tradition: prefill.tradition ?? prev.tradition,
        masterIds: prefill.masterIds ?? prev.masterIds,
        styleId: prefill.styleId ?? prev.styleId,
      }));
      if (prefill.tradition) {
        onChangeTraditionTheme(prefill.tradition);
      }
      if (prefill.masterIds?.length) {
        const firstMaster = masters.find((m) => m.id === prefill.masterIds?.[0]);
        if (firstMaster) setHeaderTitle(firstMaster.name);
      }
    }

    if (prefill.compareSource) {
      setCompareSource(prefill.compareSource);
    } else if (prefill.compareTargets || prefill.comparePair) {
      setCompareSource('twoEntries');
    }

    if (prefill.compareTargets) {
      const [tA, tB] = prefill.compareTargets;
      setLeftSlot({ kind: 'sheet', entryId: tA.entryId, photoId: tA.photoId });
      setRightSlot({ kind: 'sheet', entryId: tB.entryId, photoId: tB.photoId });
    } else if (prefill.comparePair) {
      setLeftSlot({ kind: 'sheet', entryId: prefill.comparePair[0] });
      setRightSlot({ kind: 'sheet', entryId: prefill.comparePair[1] });
    }

    if (prefill.entryIds && prefill.entryIds.length > 0) {
      const keys = prefill.entryIds
        .map((eid) => {
          const entry = entries.find((e) => e.id === eid);
          const cover = entry?.photos.find((p) => p.id === entry.coverPhotoId) ?? entry?.photos[0];
          return cover ? `${eid}:${cover.id}` : null;
        })
        .filter((x): x is string => Boolean(x));
      if (keys.length > 0) setSelectedKeys(keys);
    }

    onConsumePrefill();
  }, [prefill, masters, entries, onConsumePrefill, onChangeTraditionTheme]);

  // Инициализация выбранных кадров по умолчанию (или очистка несуществующих при удалении)
  useEffect(() => {
    const valid = selectedKeys.filter((k) => candidateByKey.has(k));
    if (valid.length !== selectedKeys.length) {
      setSelectedKeys(valid);
      return;
    }
    if (valid.length === 0 && entries.length > 0) {
      const scoped = buildFrameCandidates(entries, studioFilter.scope);
      const pool = filterFrameCandidates(scoped, studioFilter);
      const fallback = selectStudioPreset(pool.length > 0 ? pool : scoped, 'last4');
      if (fallback.length > 0) {
        setSelectedKeys(fallback.map((f) => f.key));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, candidateByKey]);

  // Инициализация слотов Сравнения по умолчанию (самый ранний слева, самый последний справа)
  useEffect(() => {
    if (entries.length === 0) return;
    const chrono = entries
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);

    const isSlotValid = (slot: CompareSlot | null): boolean => {
      if (!slot) return false;
      if (slot.kind === 'asset') return Boolean(REFERENCE_ASSETS[slot.assetId]);
      return entries.some((e) => e.id === slot.entryId);
    };

    if (!isSlotValid(leftSlot)) {
      setLeftSlot({ kind: 'sheet', entryId: chrono[0].id });
    }
    if (!isSlotValid(rightSlot)) {
      setRightSlot({ kind: 'sheet', entryId: chrono[chrono.length - 1].id });
    }
  }, [entries, leftSlot, rightSlot]);

  const selectedCandidates = useMemo(
    () =>
      selectedKeys
        .map((k) => candidateByKey.get(k))
        .filter((x): x is StudioFrameCandidate => Boolean(x)),
    [selectedKeys, candidateByKey]
  );

  // Decode selected frames once whenever selection changes
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const decoded: Array<{
        key: string;
        canvas: HTMLCanvasElement;
        date: string;
        label: string;
      }> = [];
      for (const cand of selectedCandidates) {
        const media = await getMedia(cand.mediaId);
        if (!media) continue;
        const fullBlob = mediaFieldToBlob(
          media.fullBuffer ?? media.fullBlob,
          media.meta.mimeType || 'image/jpeg'
        );
        if (!fullBlob) continue;
        const mergedEdit = { ...media.meta.editState, ...(cand.editState ?? {}) };
        const canvas = await renderEditedCanvas(fullBlob, mergedEdit, {
          maxSide: 840,
          geometryBaked: media.meta.geometryBaked,
        });
        const mName =
          masters.find((m) => cand.masterIds.includes(m.id))?.name ??
          getTraditionMetaOrNull(cand.tradition).label;
        decoded.push({ key: cand.key, canvas, date: cand.date, label: mName });
      }
      if (!cancelled) {
        const prev = loadedFramesRef.current;
        loadedFramesRef.current = decoded;
        prev.forEach((f) => releaseCanvas(f.canvas));
        setFramesVersion((v) => v + 1);
      } else {
        decoded.forEach((f) => releaseCanvas(f.canvas));
      }
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedCandidates, masters]);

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
        tradition: studioFilter.tradition,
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
    releaseCanvas(rendered);
  }, [
    subTab,
    framesVersion,
    format,
    padding,
    bgMode,
    studioFilter.tradition,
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
      ctx.fillStyle = settings.theme === 'dark' ? '#141112' : '#F6F4F4';
      ctx.fillRect(0, 0, w, h);
      return;
    }

    const sortedDates = frames.map((f) => f.date).filter(Boolean).sort();
    const titleCardPeriod =
      sortedDates.length === 0
        ? ''
        : sortedDates[0] === sortedDates[sortedDates.length - 1]
        ? formatShortDateRu(sortedDates[0])
        : `${formatShortDateRu(sortedDates[0])} — ${formatShortDateRu(sortedDates[sortedDates.length - 1])}`;

    const cfg = {
      format,
      showDate: showDates,
      showLabel: animShowLabel,
      showSeal,
      seal: settings.seal,
      bgDark: settings.theme === 'dark',
      transition: transitionStyle,
      livingBreath,
      titleCard,
      titleCardPeriod,
      titleCardCount: frames.length,
    };

    if (!animPlaying || (frames.length === 1 && !titleCard && !livingBreath)) {
      drawAnimationScene(ctx, w, h, frames[0], null, 0, cfg, 0);
      return;
    }

    let raf = 0;
    const start = performance.now();
    const isSmooth = transitionStyle !== 'cut';
    const transDur = isSmooth && frames.length > 1 ? Math.min(480, speedMs * 0.46) : 0;
    const titleDur = titleCard ? 1200 : 0;

    let initialOffsetMs = 0;
    if (jumpToTransitionTick !== lastHandledJumpTickRef.current) {
      lastHandledJumpTickRef.current = jumpToTransitionTick;
      const curIdx = Math.max(0, Math.min(frames.length - 1, animPreviewFrameIdxRef.current));
      const startIdx =
        frames.length > 1 && titleCard && curIdx === frames.length - 1 ? 0 : curIdx;
      if (frames.length > 1) {
        const jumpLocal = transDur > 0 ? Math.max(0, speedMs - transDur) : Math.round(speedMs * 0.72);
        initialOffsetMs = startIdx * speedMs + jumpLocal;
      }
    }

    const tick = (now: number) => {
      const liveFrames = loadedFramesRef.current;
      if (liveFrames.length === 0) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const elapsed = Math.max(0, now - start) + initialOffsetMs;
      const bodyDuration = liveFrames.length * speedMs;
      const totalDuration = bodyDuration + titleDur;
      const cycle = elapsed % totalDuration;

      if (titleCard && cycle >= bodyDuration) {
        drawTitleCard(ctx, w, h, cfg);
        raf = requestAnimationFrame(tick);
        return;
      }

      const idx = Math.min(liveFrames.length - 1, Math.floor(cycle / speedMs));
      animPreviewFrameIdxRef.current = idx;
      const local = cycle - idx * speedMs;
      const isLast = idx === liveFrames.length - 1;
      const cur = liveFrames[idx];
      const nxt = liveFrames[(idx + 1) % liveFrames.length];
      const holdDur = Math.max(1, speedMs - (transDur > 0 && !(titleCard && isLast) ? transDur : 0));
      const holdProgress = Math.max(0, Math.min(1, local / holdDur));
      let blend = 0;
      if (liveFrames.length > 1 && transDur > 0 && !(titleCard && isLast) && local > speedMs - transDur) {
        blend = (local - (speedMs - transDur)) / transDur;
      }
      if (cur?.canvas) {
        drawAnimationScene(
          ctx,
          w,
          h,
          cur,
          blend > 0 && nxt?.canvas ? nxt : null,
          blend,
          cfg,
          holdProgress
        );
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
    transitionStyle,
    livingBreath,
    titleCard,
    animPlaying,
    showDates,
    animShowLabel,
    showSeal,
    settings.seal,
    settings.theme,
    jumpToTransitionTick,
  ]);

  const describeCompareSlot = (slot: CompareSlot | null): {
    label: string;
    title: string;
    date?: string;
    mediaId?: string;
    asset?: ReferenceAsset;
  } => {
    if (!slot) {
      return { label: 'Не выбрано', title: 'Выбрать кадр' };
    }
    if (slot.kind === 'asset') {
      const asset = REFERENCE_ASSETS[slot.assetId];
      return {
        label: 'Образец',
        title: asset?.title ?? 'Классический образец',
        date: asset?.year,
        asset,
      };
    }
    if (slot.kind === 'entryRef') {
      const e = entries.find((x) => x.id === slot.entryId);
      return {
        label: 'Образец',
        title: e?.monument ? `Образец: ${e.monument}` : 'Прикреплённый образец',
        date: e ? formatShortDateRu(e.date) : undefined,
        mediaId: slot.mediaId,
      };
    }
    const e = entries.find((x) => x.id === slot.entryId);
    if (!e) return { label: 'Лист', title: 'Не найден' };
    const photo =
      (slot.photoId ? e.photos.find((p) => p.id === slot.photoId) : undefined) ??
      e.photos.find((p) => p.id === e.coverPhotoId) ??
      e.photos[0];
    return {
      label: formatShortDateRu(e.date),
      title: e.monument || getTraditionMetaOrNull(e.tradition).label,
      date: formatShortDateRu(e.date),
      mediaId: photo?.mediaId,
    };
  };

  // Load comparison images
  useEffect(() => {
    if (subTab !== 'compare' || !leftSlot) return;
    let cancelled = false;

    const resolveSlotCanvas = async (
      slot: CompareSlot,
      overrideClean: boolean
    ): Promise<HTMLCanvasElement | null> => {
      if (slot.kind === 'asset') {
        const asset = REFERENCE_ASSETS[slot.assetId];
        if (!asset) return null;
        return renderAssetToCanvas(asset);
      }
      if (slot.kind === 'entryRef') {
        const media = await getMedia(slot.mediaId);
        if (!media) return null;
        const fullBlob = mediaFieldToBlob(
          media.fullBuffer ?? media.fullBlob,
          media.meta.mimeType || 'image/jpeg'
        );
        if (!fullBlob) return null;
        return renderEditedCanvas(fullBlob, media.meta.editState, {
          overrideCleanInk: overrideClean || media.meta.editState.cleanInk,
          maxSide: 960,
          geometryBaked: media.meta.geometryBaked,
        });
      }
      const entry = entries.find((e) => e.id === slot.entryId);
      if (!entry) return null;
      const photo =
        (slot.photoId ? entry.photos.find((p) => p.id === slot.photoId) : undefined) ??
        entry.photos.find((p) => p.id === entry.coverPhotoId) ??
        entry.photos[0];
      if (!photo) return null;
      const media = await getMedia(photo.mediaId);
      if (!media) return null;
      const fullBlob = mediaFieldToBlob(
        media.fullBuffer ?? media.fullBlob,
        media.meta.mimeType || 'image/jpeg'
      );
      if (!fullBlob) return null;
      const mergedEdit = { ...media.meta.editState, ...(photo.editState ?? {}) };
      return renderEditedCanvas(fullBlob, mergedEdit, {
        overrideCleanInk: overrideClean || mergedEdit.cleanInk,
        maxSide: 960,
        geometryBaked: media.meta.geometryBaked,
      });
    };

    (async () => {
      const lCanvas = await resolveSlotCanvas(leftSlot, cleanLeft);
      if (!lCanvas) return;

      let effectiveRightSlot: CompareSlot = rightSlot ?? leftSlot;
      if (compareSource === 'workVsRef' && leftSlot.kind === 'sheet') {
        const leftEntry = entries.find((e) => e.id === leftSlot.entryId);
        if (leftEntry?.referencePhotoId) {
          effectiveRightSlot = {
            kind: 'entryRef',
            entryId: leftEntry.id,
            mediaId: leftEntry.referencePhotoId,
          };
        }
      }

      const rCanvas = (await resolveSlotCanvas(effectiveRightSlot, cleanRight)) ?? lCanvas;

      if (!cancelled) {
        const prevL = compareRefLeftCanvas.current;
        const prevR = compareRefRightCanvas.current;
        compareRefLeftCanvas.current = lCanvas;
        compareRefRightCanvas.current = rCanvas;
        if (prevL && prevL !== lCanvas) releaseCanvas(prevL);
        if (prevR && prevR !== rCanvas && prevR !== prevL) releaseCanvas(prevR);
        setCompareVersion((v) => v + 1);
      } else {
        releaseCanvas(lCanvas);
        if (rCanvas !== lCanvas) releaseCanvas(rCanvas);
      }
    })().catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [subTab, leftSlot, rightSlot, compareSource, cleanLeft, cleanRight, entries]);

  // Draw comparison preview
  useEffect(() => {
    if (subTab !== 'compare' || !comparePreviewRef.current) return;
    const left = compareRefLeftCanvas.current;
    const right = compareRefRightCanvas.current;
    if (!left || !right) return;

    const leftMeta = describeCompareSlot(leftSlot);
    let rightMeta = describeCompareSlot(rightSlot);
    if (compareSource === 'workVsRef' && leftSlot?.kind === 'sheet') {
      const le = entries.find((e) => e.id === leftSlot.entryId);
      if (le?.referencePhotoId) {
        rightMeta = { label: 'Образец', title: 'Образец' };
      }
    }

    const out = renderComparisonToCanvas(
      left,
      right,
      compareMode,
      splitPos / 100,
      overlayAlpha / 100,
      leftMeta.label || 'Было',
      rightMeta.label || 'Стало',
      showSeal ? settings.seal : undefined,
      compareMode === 'overlay' ? overlayTransform : undefined
    );
    const dst = comparePreviewRef.current;
    dst.width = out.width;
    dst.height = out.height;
    dst.getContext('2d')!.drawImage(out, 0, 0);
    releaseCanvas(out);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    subTab,
    compareVersion,
    compareMode,
    splitPos,
    overlayAlpha,
    overlayTransform,
    leftSlot,
    rightSlot,
    compareSource,
    entries,
    showSeal,
    settings.seal,
  ]);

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
          tradition: studioFilter.tradition,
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
      releaseCanvas(full);
      const filename = `yume-collage-${getExportYear()}.png`;
      const res = await shareOrDownloadBlob(blob, filename);
      setStatusMessage(
        res === 'shared'
          ? `Открыто меню сохранения (${formatBytes(blob.size)})`
          : `Коллаж сохранён (${formatBytes(blob.size)})`
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Ошибка экспорта коллажа');
    }
  };

  const buildTitleCardPeriod = () => {
    const sorted = loadedFramesRef.current.map((f) => f.date).filter(Boolean).sort();
    if (sorted.length === 0) return '';
    return sorted[0] === sorted[sorted.length - 1]
      ? formatShortDateRu(sorted[0])
      : `${formatShortDateRu(sorted[0])} — ${formatShortDateRu(sorted[sorted.length - 1])}`;
  };

  const handleExportGif = async (presetOverride?: GifQualityPreset) => {
    if (loadedFramesRef.current.length === 0) return;
    const presetToUse = presetOverride ?? gifQuality;
    setExportProgress(0);
    setStatusMessage(
      presetToUse === 'ultra'
        ? 'Сжимаю GIF (до 400px / 48 цветов)...'
        : `Создаю GIF (${GIF_QUALITY_PRESETS[presetToUse].shortLabel})...`
    );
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
          transition: transitionStyle,
          livingBreath: false, // MP4-only subtle zoom keeps GIF compact & smooth
          titleCard,
          titleCardPeriod: buildTitleCardPeriod(),
          titleCardCount: loadedFramesRef.current.length,
        },
        speedMs,
        transitionStyle !== 'cut',
        setExportProgress,
        presetToUse
      );
      const savedStyle: SavedExportStyle = {
        format,
        speedMs,
        transitionStyle,
        livingBreath,
        titleCard,
        gifQuality: presetToUse,
        showDates,
        animShowLabel,
        showSeal,
      };
      writeLastExportStyle(savedStyle);
      setLastExportStyle(savedStyle);
      const filename = `yume-calligraphy-${getExportYear()}.gif`;
      setLastAnimExport({
        blob,
        filename,
        kind: 'gif',
        sizeBytes: blob.size,
      });
      const res = await shareOrDownloadBlob(blob, filename);
      setStatusMessage(
        res === 'shared'
          ? `GIF готов: ${formatBytes(blob.size)} · открыто меню сохранения`
          : `GIF сохранён (${formatBytes(blob.size)})`
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Не удалось создать GIF');
    } finally {
      setExportProgress(null);
    }
  };

  const handleExportMp4 = async () => {
    if (loadedFramesRef.current.length === 0) return;
    setExportProgress(0);
    setStatusMessage('Кодирую лёгкое видео MP4...');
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
          transition: transitionStyle,
          livingBreath,
          titleCard,
          titleCardPeriod: buildTitleCardPeriod(),
          titleCardCount: loadedFramesRef.current.length,
        },
        speedMs,
        transitionStyle !== 'cut',
        setExportProgress
      );
      const savedStyle: SavedExportStyle = {
        format,
        speedMs,
        transitionStyle,
        livingBreath,
        titleCard,
        gifQuality,
        showDates,
        animShowLabel,
        showSeal,
      };
      writeLastExportStyle(savedStyle);
      setLastExportStyle(savedStyle);
      const filename = `yume-calligraphy-${getExportYear()}.${ext}`;
      setLastAnimExport({
        blob,
        filename,
        kind: ext,
        sizeBytes: blob.size,
        usedFallback,
      });
      await shareOrDownloadBlob(blob, filename);
      setStatusMessage(
        usedFallback
          ? `Видео .${ext} сохранено (${formatBytes(blob.size)}, резервный кодер).`
          : `MP4 готово: ${formatBytes(blob.size)} — удобно для VK, TG и сторис`
      );
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : 'Ошибка кодирования видео. Попробуйте GIF.'
      );
    } finally {
      setExportProgress(null);
    }
  };

  const handleExportCompare = async () => {
    if (!comparePreviewRef.current) return;
    const blob = await canvasToPngBlob(comparePreviewRef.current);
    const filename = `yume-compare-${getExportYear()}.png`;
    const res = await shareOrDownloadBlob(blob, filename);
    setStatusMessage(
      res === 'shared'
        ? `Открыто меню сохранения (${formatBytes(blob.size)})`
        : `Сравнение сохранено (${formatBytes(blob.size)})`
    );
  };

  const swapCompareSlots = () => {
    setCompareSource('twoEntries');
    setLeftSlot(rightSlot);
    setRightSlot(leftSlot);
    setCleanLeft(cleanRight);
    setCleanRight(cleanLeft);
  };

  const renderFormatAndPicker = () => (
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
                  ? 'bg-[#D93232] text-white'
                  : 'bg-[var(--surface)] text-[var(--text)]'
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <span className="text-xs font-semibold text-[var(--text-muted)]">
          2. Кадры и отбор
        </span>
        <FramePickerGrid
          entries={entries}
          masters={masters}
          styles={INITIAL_STYLES}
          filter={studioFilter}
          onChangeFilter={setStudioFilter}
          onTraditionChange={onChangeTraditionTheme}
          selectedKeys={selectedKeys}
          onChangeSelectedKeys={setSelectedKeys}
        />
      </div>
    </div>
  );

  if (entries.length === 0) {
    return (
      <div className="py-12 px-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] text-center space-y-2">
        <h2 className="text-xl font-semibold">Студия ждёт ваши работы</h2>
        <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
          Добавьте хотя бы одну фотографию в Журнал, чтобы собирать коллажи, анимации и сравнения.
        </p>
      </div>
    );
  }

  const leftDesc = describeCompareSlot(leftSlot);
  const rightDesc =
    compareSource === 'workVsRef' && leftSlot?.kind === 'sheet'
      ? (() => {
          const le = entries.find((e) => e.id === leftSlot.entryId);
          return le?.referencePhotoId
            ? {
                label: 'Образец',
                title: le.monument ? `Образец: ${le.monument}` : 'Прикреплённый образец',
                mediaId: le.referencePhotoId,
              }
            : describeCompareSlot(rightSlot);
        })()
      : describeCompareSlot(rightSlot);

  const singleCompareKey =
    comparePickerSide === 'left' && leftSlot?.kind === 'sheet'
      ? `${leftSlot.entryId}:${leftSlot.photoId ?? ''}`
      : comparePickerSide === 'right' && rightSlot?.kind === 'sheet'
      ? `${rightSlot.entryId}:${rightSlot.photoId ?? ''}`
      : undefined;

  return (
    <div className="space-y-5 pb-[calc(7rem+var(--safe-bottom))] lg:pb-12">
      {/* Sub-tabs + Exhibition */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          className="flex items-center gap-1 p-1 bg-[var(--surface)] rounded-xl max-w-md flex-1"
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

        {entries.length > 0 && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              setExhibitionOpen(true);
            }}
            className="min-h-[42px] px-3.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Maximize2 size={14} />
            Слайдшоу
          </button>
        )}
      </div>

      {statusMessage && (
        <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--divider-strong)] text-xs font-medium text-[var(--text)] tabular-nums">
          {statusMessage}
          {exportProgress !== null && ` · ${exportProgress}%`}
        </div>
      )}

      {/* COLLAGE TAB */}
      {subTab === 'collage' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
          {/* Закреплённый живой предпросмотр коллажа */}
          <div
            className="lg:col-span-6 sticky top-[calc(3.5rem+var(--safe-top))] lg:top-20 z-20 -mx-4 px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 py-2 lg:py-0 bg-[var(--bg)] border-b border-[var(--divider)] lg:border-b-0 space-y-2"
            data-testid="studio-sticky-preview"
          >
            <div className="p-2.5 sm:p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] flex flex-col items-center gap-2">
              <canvas
                ref={collageCanvasRef}
                data-testid="collage-canvas"
                className={`max-w-full w-auto h-auto rounded-xl shadow-sm bg-white transition-[max-height] ${
                  collagePreviewExpanded ? 'max-h-[52vh]' : 'max-h-[215px] lg:max-h-[56vh]'
                }`}
              />
              <div className="w-full flex items-center justify-between gap-2 pt-0.5 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-semibold tabular-nums text-[var(--text)]">
                    Кадров: {selectedCandidates.length}
                  </span>
                  <span className="text-[var(--text-muted)]">· {format}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setLayoutVariant((v) => (v === 0 ? 1 : 0))}
                    className="min-h-[34px] px-2.5 rounded-lg bg-[var(--bg)] border border-[var(--divider)] text-[11px] font-semibold"
                  >
                    Сетка {layoutVariant + 1}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollagePreviewExpanded((v) => !v)}
                    aria-expanded={collagePreviewExpanded}
                    aria-label={
                      collagePreviewExpanded ? 'Свернуть предпросмотр' : 'Развернуть предпросмотр'
                    }
                    className="lg:hidden w-[34px] h-[34px] rounded-lg bg-[var(--bg)] border border-[var(--divider)] inline-flex items-center justify-center"
                  >
                    <ChevronsUpDown size={15} />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 4 компактных раздела настроек коллажа */}
          <div className="lg:col-span-6 space-y-4">
            <div
              className="flex sm:grid sm:grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--surface)]"
              role="tablist"
              aria-label="Настройки коллажа"
            >
              {(
                [
                  { id: 'frames', label: 'Кадры' },
                  { id: 'layout', label: 'Макет' },
                  { id: 'style', label: 'Оформление' },
                  { id: 'export', label: 'Экспорт' },
                ] as const
              ).map((tabItem) => (
                <button
                  key={tabItem.id}
                  type="button"
                  role="tab"
                  aria-selected={collageTab === tabItem.id}
                  onClick={() => setCollageTab(tabItem.id)}
                  className={`${
                    tabItem.id === 'style' ? 'flex-[1.38]' : 'flex-1'
                  } sm:flex-initial min-h-[38px] px-1 sm:px-2 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-colors ${
                    collageTab === tabItem.id
                      ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {tabItem.label}
                </button>
              ))}
            </div>

            {collageTab === 'frames' && renderFormatAndPicker()}

            {collageTab === 'layout' && (
              <div className="p-4 rounded-2xl bg-[var(--surface)] space-y-4">
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-[var(--text-muted)]">Вариант сетки</span>
                  <div className="grid grid-cols-2 gap-2">
                    {([0, 1] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={layoutVariant === v}
                        onClick={() => setLayoutVariant(v)}
                        className={`min-h-[42px] rounded-xl text-xs font-semibold transition-colors ${
                          layoutVariant === v
                            ? 'bg-[var(--text)] text-[var(--bg)]'
                            : 'bg-[var(--bg)] text-[var(--text)] border border-[var(--divider)]'
                        }`}
                      >
                        Сетка {v + 1}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block space-y-1.5">
                  <div className="flex justify-between text-xs text-[var(--text-muted)] tabular-nums">
                    <span>Отступы между кадрами</span>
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
              </div>
            )}

            {collageTab === 'style' && (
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
            )}

            {collageTab === 'export' && (
              <div className="p-4 rounded-2xl bg-[var(--surface)] space-y-3">
                <div className="text-xs text-[var(--text-muted)] tabular-nums">
                  Формат {format} · Кадров: {selectedCandidates.length}
                </div>
                <button
                  type="button"
                  onClick={() => void handleExportCollage()}
                  disabled={selectedCandidates.length === 0}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#D93232] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
                >
                  <Share2 size={17} />
                  Сохранить коллаж (PNG)
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ANIMATION TAB */}
      {subTab === 'animation' && (() => {
        const currentTransitionMeta = ANIMATION_TRANSITION_META.find(
          (t) => t.id === transitionStyle
        );
        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
            {/* Закреплённый живой предпросмотр анимации */}
            <div
              className="lg:col-span-6 sticky top-[calc(3.5rem+var(--safe-top))] lg:top-20 z-20 -mx-4 px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 py-2 lg:py-0 bg-[var(--bg)] border-b border-[var(--divider)] lg:border-b-0 space-y-2"
              data-testid="studio-sticky-preview"
            >
              <div className="p-2.5 sm:p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] flex flex-col items-center gap-2">
                <canvas
                  ref={animCanvasRef}
                  data-testid="animation-canvas"
                  className={`max-w-full w-auto h-auto rounded-xl bg-white transition-[max-height] ${
                    animPreviewExpanded ? 'max-h-[52vh]' : 'max-h-[215px] lg:max-h-[54vh]'
                  }`}
                />
                <div className="w-full flex items-center justify-between gap-2 pt-0.5 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setAnimPlaying((p) => !p)}
                      aria-label={animPlaying ? 'Пауза' : 'Воспроизвести'}
                      aria-pressed={animPlaying}
                      className="min-h-[34px] px-3 rounded-lg bg-[var(--bg)] border border-[var(--divider)] font-semibold inline-flex items-center gap-1.5 shrink-0"
                    >
                      {animPlaying ? <Pause size={13} /> : <Play size={13} />}
                      <span>{animPlaying ? 'Пауза' : 'Играть'}</span>
                    </button>
                    <span className="text-[11px] font-semibold tabular-nums text-[var(--text)] shrink-0">
                      Кадров: {selectedCandidates.length}
                    </span>
                    {currentTransitionMeta && (
                      <span className="text-[11px] text-[var(--text-muted)] truncate">
                        · {currentTransitionMeta.shortLabel}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setAnimPreviewExpanded((v) => !v)}
                    aria-expanded={animPreviewExpanded}
                    aria-label={
                      animPreviewExpanded ? 'Свернуть предпросмотр' : 'Развернуть предпросмотр'
                    }
                    className="lg:hidden w-[34px] h-[34px] rounded-lg bg-[var(--bg)] border border-[var(--divider)] inline-flex items-center justify-center shrink-0"
                  >
                    <ChevronsUpDown size={15} />
                  </button>
                </div>
              </div>
            </div>

            {/* 4 компактные вкладки: Кадры · Переход · Оформление · Экспорт */}
            <div className="lg:col-span-6 space-y-4">
              <div
                className="flex sm:grid sm:grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--surface)]"
                role="tablist"
                aria-label="Настройки анимации"
              >
                {(
                  [
                    { id: 'frames', label: 'Кадры' },
                    { id: 'transition', label: 'Переход' },
                    { id: 'style', label: 'Оформление' },
                    { id: 'export', label: 'Экспорт' },
                  ] as const
                ).map((tabItem) => (
                  <button
                    key={tabItem.id}
                    type="button"
                    role="tab"
                    aria-selected={animTab === tabItem.id}
                    onClick={() => setAnimTab(tabItem.id)}
                    className={`${
                      tabItem.id === 'style' ? 'flex-[1.38]' : 'flex-1'
                    } sm:flex-initial min-h-[38px] px-1 sm:px-2 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-colors ${
                      animTab === tabItem.id
                        ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {tabItem.label}
                  </button>
                ))}
              </div>

              {animTab === 'frames' && renderFormatAndPicker()}

              {animTab === 'transition' && (
                <div className="p-4 rounded-2xl bg-[var(--surface)] space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-[var(--text-muted)]">
                        Стиль перехода
                      </span>
                      <div className="flex items-center gap-2 min-w-0">
                        {lastExportStyle && (
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic(6);
                              setFormat(lastExportStyle.format);
                              setSpeedMs(lastExportStyle.speedMs);
                              setTransitionStyle(lastExportStyle.transitionStyle);
                              setLivingBreath(lastExportStyle.livingBreath);
                              setTitleCard(lastExportStyle.titleCard);
                              setGifQuality(lastExportStyle.gifQuality);
                              setShowDates(lastExportStyle.showDates);
                              setAnimShowLabel(lastExportStyle.animShowLabel);
                              setShowSeal(lastExportStyle.showSeal);
                              setAnimPlaying(true);
                              setJumpToTransitionTick((t) => t + 1);
                              setStatusMessage('Применён прошлый стиль экспорта.');
                            }}
                            className="min-h-[28px] px-2.5 rounded-lg bg-[var(--bg)] border border-[var(--divider)] text-[11px] font-semibold text-[var(--text)] inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <RotateCcw size={11} />
                            Повторить прошлый
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                      {ANIMATION_TRANSITION_META.map((tr) => {
                        const active = transitionStyle === tr.id;
                        return (
                          <button
                            key={tr.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              triggerHaptic(6);
                              setTransitionStyle(tr.id);
                              setAnimPlaying(true);
                              setJumpToTransitionTick((t) => t + 1);
                            }}
                            className={`min-h-[60px] px-1 py-1.5 rounded-xl border flex flex-col items-center justify-center gap-1 transition-colors overflow-hidden ${
                              active
                                ? 'bg-[#D93232] border-[#FF4D4D] text-white shadow-sm'
                                : 'bg-[var(--bg)] border-[var(--divider)] text-[var(--text)] hover:border-[var(--divider-strong)]'
                            }`}
                          >
                            <TransitionMiniIcon id={tr.id} active={active} />
                            <span className="text-[10px] font-semibold leading-none whitespace-nowrap tracking-tight">
                              {tr.shortLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {currentTransitionMeta?.desc}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold text-[var(--text-muted)]">
                      Темп смены кадров
                    </span>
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

                  <button
                    type="button"
                    aria-pressed={livingBreath}
                    onClick={() => setLivingBreath((v) => !v)}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold ${
                      livingBreath
                        ? 'bg-[var(--text)] text-[var(--bg)]'
                        : 'bg-[var(--bg)] text-[var(--text-muted)]'
                    }`}
                  >
                    Живое дыхание (MP4)
                  </button>
                </div>
              )}

              {animTab === 'style' && (
                <div className="p-4 rounded-2xl bg-[var(--surface)] space-y-3">
                  <div className="text-xs font-semibold text-[var(--text-muted)]">
                    Элементы на кадре
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShowDates((v) => !v)}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                        showDates ? 'bg-[var(--text)] text-[var(--bg)]' : 'bg-[var(--bg)] text-[var(--text-muted)]'
                      }`}
                    >
                      {showDates && <Check size={14} />}
                      Дата на кадре
                    </button>
                    <button
                      type="button"
                      onClick={() => setAnimShowLabel((v) => !v)}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                        animShowLabel ? 'bg-[var(--text)] text-[var(--bg)]' : 'bg-[var(--bg)] text-[var(--text-muted)]'
                      }`}
                    >
                      {animShowLabel && <Check size={14} />}
                      Мастер / стиль
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSeal((v) => !v)}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                        showSeal ? 'bg-[#C92A2A] text-white' : 'bg-[var(--bg)] text-[var(--text-muted)]'
                      }`}
                    >
                      {showSeal && <Check size={14} />}
                      Печать
                    </button>
                    <button
                      type="button"
                      aria-pressed={titleCard}
                      onClick={() => setTitleCard((v) => !v)}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                        titleCard ? 'bg-[var(--text)] text-[var(--bg)]' : 'bg-[var(--bg)] text-[var(--text-muted)]'
                      }`}
                    >
                      {titleCard && <Check size={14} />}
                      Финальный титульный кадр
                    </button>
                  </div>
                </div>
              )}

              {animTab === 'export' && (
                <div className="p-4 rounded-2xl bg-[var(--surface)] space-y-4">
                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold text-[var(--text-muted)]">
                      Размер и вес GIF
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {GIF_SIZE_OPTIONS.map((opt) => {
                        const active = gifQuality === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setGifQuality(opt.id)}
                            className={`min-h-[52px] p-2 rounded-xl text-left border transition-colors ${
                              active
                                ? 'bg-[#D93232] border-[#FF4D4D] text-white'
                                : 'bg-[var(--bg)] border-[var(--divider)] text-[var(--text)]'
                            }`}
                          >
                            <div className="text-xs font-semibold leading-tight">{opt.title}</div>
                            <div
                              className={`text-[10px] tabular-nums mt-0.5 ${
                                active ? 'text-white/90' : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {opt.subtitle}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={exportProgress !== null || selectedCandidates.length === 0}
                      onClick={() => void handleExportGif()}
                      className="min-h-[50px] px-4 rounded-xl bg-[#D93232] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
                    >
                      <Download size={17} />
                      Экспорт GIF
                    </button>
                    <button
                      type="button"
                      disabled={exportProgress !== null || selectedCandidates.length === 0}
                      onClick={() => void handleExportMp4()}
                      className="min-h-[50px] px-4 py-1.5 rounded-xl bg-[var(--text)] disabled:opacity-50 text-[var(--bg)] text-left inline-flex items-center justify-center gap-2"
                    >
                      <Film size={17} className="shrink-0" />
                      <div className="leading-tight">
                        <div className="text-sm font-semibold">Экспорт MP4</div>
                        <div className="text-[10px] opacity-80">Рекомендуем для VK, TG и сторис</div>
                      </div>
                    </button>
                  </div>

                  <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                    Для автоплея в VK: нажмите «Сохранить изображение / видео» в Фото и прикрепите из галереи — прямая отправка GIF в VK прикрепляет его как документ.
                  </p>

                  {transitionStyle !== 'cut' && (
                    <p className="text-[11px] text-[#A66E00] dark:text-[#F8D46E] leading-relaxed">
                      Для плавных 3D-переходов и лёгкого веса лучше экспортировать в MP4. В GIF используется 5 промежуточных кадров.
                    </p>
                  )}

                  {lastAnimExport && (
                    <div
                      className={`p-3.5 rounded-2xl border space-y-2.5 text-xs ${
                        lastAnimExport.kind === 'gif' &&
                        lastAnimExport.sizeBytes > LARGE_GIF_WARNING_BYTES
                          ? 'bg-[#FFF8E6] dark:bg-[#2D2514] border-[#F5BC2D]/60'
                          : 'bg-[var(--bg)] border-[var(--divider)]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold tabular-nums">
                          Готово: {lastAnimExport.filename} ·{' '}
                          <span
                            className={
                              lastAnimExport.kind === 'gif' &&
                              lastAnimExport.sizeBytes > LARGE_GIF_WARNING_BYTES
                                ? 'text-[#A66E00] dark:text-[#F8D46E]'
                                : 'text-[var(--text)]'
                            }
                          >
                            {formatBytes(lastAnimExport.sizeBytes)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void shareOrDownloadBlob(lastAnimExport.blob, lastAnimExport.filename)
                          }
                          className="min-h-[34px] px-3 rounded-xl bg-[var(--surface)] border border-[var(--divider-strong)] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Share2 size={13} />
                          Сохранить / Поделиться
                        </button>
                      </div>

                      {lastAnimExport.kind === 'gif' &&
                        lastAnimExport.sizeBytes > LARGE_GIF_WARNING_BYTES && (
                          <div className="space-y-2 pt-1">
                            <div className="flex items-start gap-1.5 text-[11px] text-[#7D5300] dark:text-[#F8D46E] leading-snug">
                              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                              <span>
                                Для автоплея в VK и Telegram лучше ≤ 1.5–2 МБ. Сожмите сильнее или сохраните в MP4 (обычно в 5× легче).
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={exportProgress !== null}
                                onClick={() => void handleExportGif('ultra')}
                                className="min-h-[36px] px-3 rounded-xl bg-[#D93232] text-white text-xs font-semibold disabled:opacity-50"
                              >
                                Сжать сильнее (до 400px / 48 цветов)
                              </button>
                              <button
                                type="button"
                                disabled={exportProgress !== null}
                                onClick={() => void handleExportMp4()}
                                className="min-h-[36px] px-3 rounded-xl bg-[var(--text)] text-[var(--bg)] text-xs font-semibold disabled:opacity-50"
                              >
                                Сделать лёгкий MP4
                              </button>
                            </div>
                          </div>
                        )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* COMPARE TAB */}
      {subTab === 'compare' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-3">
            <div
              className={`relative p-3 rounded-2xl bg-[var(--surface)] flex items-center justify-center min-h-[320px] select-none ${
                compareMode === 'overlay' && aligningOverlay ? 'ring-2 ring-[#FF4D4D]' : ''
              }`}
            >
              <canvas
                ref={comparePreviewRef}
                data-testid="compare-canvas"
                className={`max-w-full max-h-[60vh] rounded-xl bg-white ${
                  compareMode === 'overlay' && aligningOverlay
                    ? 'cursor-grab active:cursor-grabbing touch-none'
                    : ''
                }`}
                onPointerDown={(e) => {
                  if (compareMode !== 'overlay' || !aligningOverlay) return;
                  (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
                  overlayPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                  const pts = Array.from(overlayPointersRef.current.values());
                  if (pts.length === 1) {
                    overlayGestureRef.current = { lastX: pts[0].x, lastY: pts[0].y, lastDist: null };
                  } else if (pts.length === 2) {
                    const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
                    overlayGestureRef.current = {
                      lastX: (pts[0].x + pts[1].x) / 2,
                      lastY: (pts[0].y + pts[1].y) / 2,
                      lastDist: dist,
                    };
                  }
                }}
                onPointerMove={(e) => {
                  if (compareMode !== 'overlay' || !aligningOverlay) return;
                  if (!overlayPointersRef.current.has(e.pointerId)) return;
                  overlayPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                  const rect = e.currentTarget.getBoundingClientRect();
                  const w = Math.max(1, rect.width);
                  const h = Math.max(1, rect.height);
                  const pts = Array.from(overlayPointersRef.current.values());

                  if (pts.length === 1) {
                    const dx = (pts[0].x - overlayGestureRef.current.lastX) / w;
                    const dy = (pts[0].y - overlayGestureRef.current.lastY) / h;
                    overlayGestureRef.current.lastX = pts[0].x;
                    overlayGestureRef.current.lastY = pts[0].y;
                    overlayGestureRef.current.lastDist = null;
                    setOverlayTransform((prev) => ({
                      ...prev,
                      offsetX: Math.max(-0.6, Math.min(0.6, prev.offsetX + dx)),
                      offsetY: Math.max(-0.6, Math.min(0.6, prev.offsetY + dy)),
                    }));
                  } else if (pts.length === 2) {
                    const cx = (pts[0].x + pts[1].x) / 2;
                    const cy = (pts[0].y + pts[1].y) / 2;
                    const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
                    const prevDist = overlayGestureRef.current.lastDist;
                    const dx = (cx - overlayGestureRef.current.lastX) / w;
                    const dy = (cy - overlayGestureRef.current.lastY) / h;
                    const ratio = prevDist && prevDist > 8 ? dist / prevDist : 1;
                    overlayGestureRef.current = { lastX: cx, lastY: cy, lastDist: dist };
                    setOverlayTransform((prev) => ({
                      offsetX: Math.max(-0.6, Math.min(0.6, prev.offsetX + dx)),
                      offsetY: Math.max(-0.6, Math.min(0.6, prev.offsetY + dy)),
                      scale: Math.max(0.6, Math.min(1.8, prev.scale * ratio)),
                    }));
                  }
                }}
                onPointerUp={(e) => {
                  overlayPointersRef.current.delete(e.pointerId);
                  if (overlayPointersRef.current.size < 2) {
                    overlayGestureRef.current.lastDist = null;
                  }
                  const rem = Array.from(overlayPointersRef.current.values());
                  if (rem.length === 1) {
                    overlayGestureRef.current.lastX = rem[0].x;
                    overlayGestureRef.current.lastY = rem[0].y;
                  }
                }}
                onPointerCancel={(e) => {
                  overlayPointersRef.current.delete(e.pointerId);
                  overlayGestureRef.current.lastDist = null;
                }}
              />
              {compareMode === 'overlay' && aligningOverlay && (
                <div className="pointer-events-none absolute top-5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/70 text-white text-[11px] font-semibold">
                  Двигайте и щипайте 2-й кадр
                </div>
              )}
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
              <div className="space-y-3 p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider)]">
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

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    data-testid="align-overlay-btn"
                    onClick={() => {
                      triggerHaptic(8);
                      setAligningOverlay((v) => !v);
                    }}
                    aria-pressed={aligningOverlay}
                    className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold transition-colors ${
                      aligningOverlay
                        ? 'bg-[#D93232] text-white'
                        : 'bg-[var(--bg)] border border-[var(--divider)] text-[var(--text)]'
                    }`}
                  >
                    {aligningOverlay ? 'Готово: выравнивание' : 'Выровнять 2-й кадр'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(8);
                      setOverlayTransform({ ...DEFAULT_OVERLAY_TRANSFORM });
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    Сброс
                  </button>
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums ml-auto">
                    {Math.round(overlayTransform.scale * 100)}%
                  </span>
                </div>

                {aligningOverlay && (
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                      <span>Масштаб 2-го кадра</span>
                      <span>{Math.round(overlayTransform.scale * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={60}
                      max={180}
                      value={Math.round(overlayTransform.scale * 100)}
                      onChange={(e) =>
                        setOverlayTransform((prev) => ({
                          ...prev,
                          scale: Number(e.target.value) / 100,
                        }))
                      }
                      className="w-full accent-[#FF4D4D]"
                    />
                  </label>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleExportCompare()}
              className="w-full min-h-[48px] px-4 rounded-xl bg-[#D93232] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <Share2 size={17} />
              Сохранить сравнение (PNG)
            </button>

            {shouldShowKindNote(settings, 'ambient') && quietProgressNote && (
              <p
                className="text-xs text-center text-[var(--text-muted)] italic px-2 leading-relaxed"
                data-testid="studio-compare-progress-note"
              >
                «{quietProgressNote.text}»
              </p>
            )}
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
                      ? 'bg-[#D93232] text-white'
                      : 'bg-[var(--bg)] text-[var(--text-muted)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Визуальные карточки выбора левого и правого листа + ⇄ Поменять местами */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-muted)]">
                  Выбор кадров (по фотогалерее)
                </span>
                <button
                  type="button"
                  onClick={swapCompareSlots}
                  className="min-h-[32px] px-2.5 rounded-lg bg-[var(--bg)] border border-[var(--divider)] text-xs font-semibold inline-flex items-center gap-1"
                >
                  <ArrowLeftRight size={13} />
                  Поменять местами
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setComparePickerTab('works');
                    setComparePickerSide('left');
                  }}
                  className="p-2 rounded-2xl bg-[var(--bg)] border border-[var(--divider-strong)] text-left space-y-2 hover:border-[#FF4D4D] transition-colors"
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-muted)]">
                    <span>{compareSource === 'workVsRef' ? 'Моя работа' : 'Левый (Было)'}</span>
                    <span className="text-[#FF4D4D]">Выбрать</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-12 h-14 rounded-lg overflow-hidden bg-[var(--surface-2)] shrink-0">
                      {leftDesc.mediaId ? (
                        <MediaImage mediaId={leftDesc.mediaId} alt="" compactError className="w-full h-full" />
                      ) : leftDesc.asset ? (
                        <ReferenceImage asset={leftDesc.asset} alt="" className="w-full h-full" />
                      ) : null}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{leftDesc.title}</div>
                      {leftDesc.date && (
                        <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          {leftDesc.date}
                        </div>
                      )}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setComparePickerTab(compareSource === 'workVsRef' ? 'samples' : 'works');
                    setComparePickerSide('right');
                  }}
                  className="p-2 rounded-2xl bg-[var(--bg)] border border-[var(--divider-strong)] text-left space-y-2 hover:border-[#FF4D4D] transition-colors"
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-muted)]">
                    <span>{compareSource === 'workVsRef' ? 'Образец' : 'Правый (Стало)'}</span>
                    <span className="text-[#FF4D4D]">Выбрать</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-12 h-14 rounded-lg overflow-hidden bg-[var(--surface-2)] shrink-0">
                      {rightDesc.mediaId ? (
                        <MediaImage mediaId={rightDesc.mediaId} alt="" compactError className="w-full h-full" />
                      ) : rightDesc.asset ? (
                        <ReferenceImage asset={rightDesc.asset} alt="" className="w-full h-full" />
                      ) : null}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{rightDesc.title}</div>
                      {rightDesc.date && (
                        <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          {rightDesc.date}
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              </div>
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

      {/* Модальная 3-колоночная фотогалерея выбора левого / правого листа (+ вкладка Образцы) */}
      {comparePickerSide && (
        <div
          className="fixed inset-0 z-[70] bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setComparePickerSide(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Выбор листа для сравнения"
        >
          <div
            {...comparePickerSwipe.handlers}
            style={comparePickerSwipe.dragStyle}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-xl h-[92dvh] flex flex-col overflow-x-clip bg-[var(--bg)] text-[var(--text)] rounded-t-3xl sm:rounded-3xl border border-[var(--divider)] shadow-2xl sheet-enter"
          >
            <div
              data-swipe-back-header="true"
              className="px-4 sm:px-5 pt-3 pb-3 border-b border-[var(--divider)] shrink-0 space-y-3 bg-[var(--bg)] rounded-t-3xl"
            >
              <div className="w-10 h-1 bg-[var(--surface-2)] rounded-full mx-auto sm:hidden" />
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold">
                  {comparePickerSide === 'left'
                    ? 'Выбор левого кадра'
                    : 'Выбор правого кадра'}
                </h3>
                <button
                  type="button"
                  onClick={() => setComparePickerSide(null)}
                  aria-label="Закрыть выбор"
                  className="min-w-[38px] min-h-[38px] rounded-xl bg-[var(--surface)] flex items-center justify-center"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1 p-1 bg-[var(--surface)] rounded-xl">
                <button
                  type="button"
                  onClick={() => setComparePickerTab('works')}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold ${
                    comparePickerTab === 'works'
                      ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  Мои листы
                </button>
                <button
                  type="button"
                  onClick={() => setComparePickerTab('samples')}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold ${
                    comparePickerTab === 'samples'
                      ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  Образцы
                </button>
              </div>
            </div>

            <div
              data-no-swipe-back="true"
              className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain p-4 sm:p-5 pb-nav-safe sm:pb-6"
            >
              {comparePickerTab === 'works' ? (
                <FramePickerGrid
                  entries={entries}
                  masters={masters}
                  styles={INITIAL_STYLES}
                  filter={comparePickerFilter}
                  onChangeFilter={setComparePickerFilter}
                  singleSelectKey={singleCompareKey}
                  onPickSingle={(cand) => {
                    const nextSlot: CompareSlot = {
                      kind: 'sheet',
                      entryId: cand.entryId,
                      photoId: cand.photoId,
                    };
                    if (comparePickerSide === 'left') {
                      setLeftSlot(nextSlot);
                    } else {
                      setCompareSource('twoEntries');
                      setRightSlot(nextSlot);
                    }
                    setComparePickerSide(null);
                  }}
                />
              ) : (
                <div className="space-y-4 pb-8">
                  {entryReferenceItems.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-[var(--text-muted)]">
                        Загруженные вами образцы ({entryReferenceItems.length})
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {entryReferenceItems.map((e) => (
                          <button
                            key={e.id}
                            type="button"
                            onClick={() => {
                              const refSlot: CompareSlot = {
                                kind: 'entryRef',
                                entryId: e.id,
                                mediaId: e.referencePhotoId!,
                              };
                              if (comparePickerSide === 'left') setLeftSlot(refSlot);
                              else setRightSlot(refSlot);
                              setComparePickerSide(null);
                            }}
                            className="relative aspect-square w-full shrink-0 rounded-xl overflow-hidden bg-[var(--surface-2)] border border-[var(--divider)] text-left"
                          >
                            <MediaImage
                              mediaId={e.referencePhotoId}
                              variant="thumb"
                              alt=""
                              lazy
                              compactError
                              className="w-full h-full object-cover"
                            />
                            <div className="absolute inset-x-0 bottom-0 px-1.5 py-1 bg-black/75 text-[10px] text-white truncate">
                              {e.monument || formatShortDateRu(e.date)}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-[var(--text-muted)]">
                      Классические памятники из справочника ({museumWorkAssets.length})
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {museumWorkAssets.map((asset) => (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => {
                          const assetSlot: CompareSlot = { kind: 'asset', assetId: asset.id };
                          if (comparePickerSide === 'left') setLeftSlot(assetSlot);
                          else setRightSlot(assetSlot);
                          setComparePickerSide(null);
                        }}
                        className="relative aspect-[4/5] rounded-xl overflow-hidden bg-[var(--surface-2)] border border-[var(--divider)] text-left"
                      >
                        <ReferenceImage asset={asset} alt={asset.title} className="w-full h-full" />
                        <div className="absolute inset-x-0 bottom-0 px-1.5 py-1 bg-black/75 text-[10px] text-white truncate">
                          {asset.title}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
            </div>
          </div>
        </div>
      )}

      {exhibitionOpen && (
        <ExhibitionModal
          entries={entries}
          masters={masters}
          onClose={() => setExhibitionOpen(false)}
        />
      )}
    </div>
  );
}
