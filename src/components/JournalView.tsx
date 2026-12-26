import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
  Check,
  CheckSquare,
  ChevronRight,
  Download,
  Film,
  Flag,
  Heart,
  Image as ImageIcon,
  LayoutGrid,
  ListChecks,
  Loader2,
  Maximize2,
  MoreHorizontal,
  NotebookPen,
  Plus,
  RotateCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { getTraditionMetaOrNull, TRADITION_META, TRADITIONS_ORDER } from '../data/catalog';
import type {
  JournalEntry,
  LessonNote,
  MasterProfile,
  PeekTarget,
  StudioCompareTarget,
  StudioPrefill,
  StyleProfile,
  Tradition,
} from '../types/models';
import {
  computeMasterProgress,
  type EntryFilter,
  filterEntries,
  formatDateRu,
  formatMasterDateRange,
  formatMonthTitle,
  formatShortDateRu,
  getMonthKeys,
  groupEntriesByDate,
  isUnsortedEntry,
  pluralize,
} from '../utils/analytics';
import { saveEntry } from '../utils/db';
import { rotateMedia90 } from '../utils/rotateMedia';
import { isDemoEntry } from '../utils/demoDetector';
import { shouldShowBackupReminder } from '../utils/backupReminder';
import { getLessonNotesCountByDate } from '../utils/lessonNotes';
import {
  computeCommemorativeSeals,
  computeEvolutionTriplet,
  findOnThisPeriodEntry,
} from '../utils/progressInsights';
import type { AppSettings } from '../types/models';
import type { KindNoteItem } from '../data/kindNotes';
import {
  getDailyKindNote,
  getFeedKindNote,
  shouldShowKindNote,
} from '../services/kindNotesService';
import { useBackStackEntry } from '../hooks/useBackStack';
import { triggerHaptic } from '../utils/haptics';
import { TraditionFlowerBadge } from './brand/TraditionFlowerBadge';
import { YumePatternStrip } from './brand/YumePatternStrip';
import { CommemorativeSealsShelf } from './CommemorativeSealsShelf';
import { ExhibitionModal } from './ExhibitionModal';
import { MediaThumb } from './MediaThumb';
import { TriageModal } from './TriageModal';
import { YearHeatmap } from './YearHeatmap';

interface JournalViewProps {
  entries: JournalEntry[];
  masters: MasterProfile[];
  styles: StyleProfile[];
  filter: EntryFilter;
  forceFeedNonce?: number;
  compareCandidate?: StudioCompareTarget | null;
  onChangeFilter: (next: EntryFilter) => void;
  onOpenEntry: (entry: JournalEntry) => void;
  onOpenAdd: () => void;
  onPeek: (target: PeekTarget) => void;
  onLaunchStudio: (prefill: StudioPrefill) => void;
  onSelectForCompare?: (target: StudioCompareTarget) => void;
  onDeleteEntries: (entryIds: string[]) => Promise<void>;
  onDeleteDemoEntries: () => Promise<void>;
  onEntryUpdated?: (next: JournalEntry) => void;
  settings?: AppSettings;
  onToggleFavoriteNote?: (noteId: string) => void;
  onOpenPostcard?: (note: KindNoteItem) => void;
  onExportBackup?: () => Promise<void> | void;
  onDismissBackupReminder?: () => void;
  backupExportBusy?: boolean;
  lessonNotes?: LessonNote[];
  onOpenNotesArchive?: () => void;
  onOpenQuickNoteForDate?: (dateKey: string) => void;
}

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export function JournalView({
  entries,
  masters,
  styles,
  filter,
  forceFeedNonce = 0,
  compareCandidate = null,
  onChangeFilter,
  onOpenEntry,
  onOpenAdd,
  onPeek,
  onLaunchStudio,
  onSelectForCompare,
  onDeleteEntries,
  onDeleteDemoEntries,
  onEntryUpdated,
  settings,
  onToggleFavoriteNote,
  onOpenPostcard,
  onExportBackup,
  onDismissBackupReminder,
  backupExportBusy = false,
  lessonNotes = [],
  onOpenNotesArchive,
  onOpenQuickNoteForDate,
}: JournalViewProps) {
  const [viewMode, setViewMode] = useState<'calendar' | 'feed' | 'favorites'>('feed');
  const [compareCombined, setCompareCombined] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [menuSheetOpen, setMenuSheetOpen] = useState(false);
  const [sealsSheetOpen, setSealsSheetOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(() => Boolean(filter.searchQuery?.trim()));
  const [unsortedStripDismissed, setUnsortedStripDismissed] = useState(false);
  const [selectedDayEntries, setSelectedDayEntries] = useState<{ date: string; list: JournalEntry[] } | null>(null);

  // Режим массового выбора и пакетных операций
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const [deletingBatch, setDeletingBatch] = useState(false);
  const [batchProcessing, setBatchProcessing] = useState(false);
  const [rotatingMediaIds, setRotatingMediaIds] = useState<Record<string, boolean>>({});
  const [mediaRevMap, setMediaRevMap] = useState<Record<string, number>>({});
  const [confirmDeleteDemo, setConfirmDeleteDemo] = useState(false);
  const [deletingDemo, setDeletingDemo] = useState(false);
  const [triageOpen, setTriageOpen] = useState(false);
  const [exhibitionOpen, setExhibitionOpen] = useState(false);
  const [dailyNoteOpen, setDailyNoteOpen] = useState(false);
  const [feedNoteOffset, setFeedNoteOffset] = useState(0);

  useBackStackEntry(filterSheetOpen, () => setFilterSheetOpen(false));
  useBackStackEntry(menuSheetOpen, () => setMenuSheetOpen(false));
  useBackStackEntry(sealsSheetOpen, () => setSealsSheetOpen(false));

  const showAmbientNotes = settings ? shouldShowKindNote(settings, 'ambient') : true;
  const favNoteIds = settings?.kindNotesFavorites ?? [];
  const dailyNote = useMemo(() => getDailyKindNote(), []);
  const commemorativeSeals = useMemo(() => computeCommemorativeSeals(entries), [entries]);
  const unlockedSealsCount = useMemo(
    () => commemorativeSeals.filter((s) => s.unlocked).length,
    [commemorativeSeals]
  );

  useEffect(() => {
    if (forceFeedNonce > 0) {
      setViewMode('feed');
      setSelectMode(false);
      setSelectedIds([]);
      setConfirmBatchDelete(false);
    }
  }, [forceFeedNonce]);

  const demoEntries = useMemo(() => entries.filter((e) => isDemoEntry(e)), [entries]);
  const unsortedEntries = useMemo(() => entries.filter((e) => isUnsortedEntry(e)), [entries]);
  const onThisPeriod = useMemo(() => findOnThisPeriodEntry(entries), [entries]);
  const monumentEvolution = useMemo(
    () =>
      filter.monumentQuery.trim().length > 0
        ? computeEvolutionTriplet(
            filterEntries(entries, { ...filter, onlyFavorites: false })
          )
        : null,
    [entries, filter]
  );

  const handleScrollToMonth = (ym: string) => {
    const el = document.getElementById(`cal-month-${ym}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const effectiveFilter: EntryFilter = useMemo(
    () => ({
      ...filter,
      onlyFavorites: viewMode === 'favorites' ? true : filter.onlyFavorites,
    }),
    [filter, viewMode]
  );

  const filtered = useMemo(
    () => filterEntries(entries, effectiveFilter, { masters, styles }),
    [entries, effectiveFilter, masters, styles]
  );

  const backupReminder = useMemo(
    () => (settings ? shouldShowBackupReminder(entries, settings) : { show: false, newWorksCount: 0 }),
    [entries, settings]
  );

  const availableMasters = useMemo(() => {
    if (filter.traditions.length === 0) return masters;
    return masters.filter((m) => filter.traditions.includes(m.tradition));
  }, [masters, filter.traditions]);

  const availableStyles = useMemo(() => {
    if (filter.traditions.length === 0) return styles;
    return styles.filter((s) => filter.traditions.includes(s.tradition));
  }, [styles, filter.traditions]);

  const singleMaster =
    filter.masterIds.length === 1 ? masters.find((m) => m.id === filter.masterIds[0]) : null;
  const singleMasterProgress = useMemo(
    () => (singleMaster ? computeMasterProgress(entries, singleMaster.id, styles) : null),
    [entries, singleMaster, styles]
  );

  const multiMasters = useMemo(
    () =>
      filter.masterIds.length >= 2
        ? filter.masterIds
            .map((id) => masters.find((m) => m.id === id))
            .filter((x): x is MasterProfile => Boolean(x))
        : [],
    [filter.masterIds, masters]
  );

  const byDate = useMemo(() => groupEntriesByDate(filtered), [filtered]);
  const noteCountByDate = useMemo(() => getLessonNotesCountByDate(lessonNotes), [lessonNotes]);
  const monthKeys = useMemo(() => {
    const keys = new Set(getMonthKeys(filtered));
    for (const dateKey of noteCountByDate.keys()) {
      const ym = dateKey.slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym)) keys.add(ym);
    }
    return Array.from(keys).sort((a, b) => b.localeCompare(a));
  }, [filtered, noteCountByDate]);

  const activeFilterCount =
    filter.traditions.length +
    filter.masterIds.length +
    (filter.styleId !== 'all' ? 1 : 0) +
    (filter.monumentQuery.trim() ? 1 : 0) +
    (filter.onlyNeedsReview ? 1 : 0) +
    (filter.onlyUnsorted ? 1 : 0) +
    (filter.onlyWithReference ? 1 : 0);

  const toggleTradition = (t: Tradition) => {
    const next = filter.traditions.includes(t)
      ? filter.traditions.filter((x) => x !== t)
      : [...filter.traditions, t];
    const nextMasters =
      next.length === 0
        ? filter.masterIds
        : filter.masterIds.filter((id) => {
            const m = masters.find((x) => x.id === id);
            return m && next.includes(m.tradition);
          });
    const nextStyle =
      filter.styleId === 'all' || next.length === 0
        ? filter.styleId
        : styles.find((s) => s.id === filter.styleId && next.includes(s.tradition))
        ? filter.styleId
        : 'all';
    onChangeFilter({ ...filter, traditions: next, masterIds: nextMasters, styleId: nextStyle });
  };

  const toggleMaster = (id: string) => {
    const next = filter.masterIds.includes(id)
      ? filter.masterIds.filter((x) => x !== id)
      : [...filter.masterIds, id];
    onChangeFilter({ ...filter, masterIds: next });
  };

  const clearFilters = () => {
    onChangeFilter({
      traditions: [],
      masterIds: [],
      styleId: 'all',
      monumentQuery: '',
      searchQuery: '',
      onlyFavorites: false,
      onlyNeedsReview: false,
      onlyUnsorted: false,
      onlyWithReference: false,
    });
  };

  const singleTradition = filter.traditions.length === 1 ? filter.traditions[0] : 'all';

  const getCoverPhoto = (entry: JournalEntry) =>
    entry.photos.find((p) => p.id === entry.coverPhotoId) ?? entry.photos[0];

  const getCoverMediaId = (entry: JournalEntry): string | undefined => {
    return getCoverPhoto(entry)?.mediaId;
  };

  const toggleCardSelection = (id: string) => {
    setConfirmBatchDelete(false);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCardToggleFavorite = async (entry: JournalEntry) => {
    triggerHaptic(8);
    const next: JournalEntry = {
      ...entry,
      favorite: !entry.favorite,
      updatedAt: Date.now(),
    };
    await saveEntry(next);
    onEntryUpdated?.(next);
  };

  const handleCardRotate = async (entry: JournalEntry) => {
    const coverPhoto = getCoverPhoto(entry);
    if (!coverPhoto?.mediaId || rotatingMediaIds[coverPhoto.mediaId]) return;
    const mediaId = coverPhoto.mediaId;
    triggerHaptic(8);
    setRotatingMediaIds((prev) => ({ ...prev, [mediaId]: true }));
    try {
      const res = await rotateMedia90(mediaId, 90, {
        qualityPreset: settings?.photoQuality ?? 'sharp',
        entryId: entry.id,
        photoEditState: coverPhoto.editState,
      });
      setMediaRevMap((prev) => ({ ...prev, [mediaId]: (prev[mediaId] ?? 0) + 1 }));
      onEntryUpdated?.({
        ...entry,
        updatedAt: Date.now(),
        photos: entry.photos.map((p) =>
          p.id === coverPhoto.id
            ? { ...p, editState: { ...(p.editState ?? {}), rotate: res.rotate } }
            : p
        ),
      });
    } catch {
      // Keep UI clean; entry can still be opened and retried
    } finally {
      setRotatingMediaIds((prev) => {
        const copy = { ...prev };
        delete copy[mediaId];
        return copy;
      });
    }
  };

  const handleBatchRotate = async () => {
    if (selectedIds.length === 0 || batchProcessing) return;
    triggerHaptic(10);
    setBatchProcessing(true);
    try {
      const byId = new Map(entries.map((e) => [e.id, e]));
      for (const id of selectedIds) {
        const entry = byId.get(id);
        if (!entry) continue;
        const cover = getCoverPhoto(entry);
        if (!cover?.mediaId) continue;
        const mediaId = cover.mediaId;
        setRotatingMediaIds((prev) => ({ ...prev, [mediaId]: true }));
        try {
          const res = await rotateMedia90(mediaId, 90, {
            qualityPreset: settings?.photoQuality ?? 'sharp',
            entryId: entry.id,
            photoEditState: cover.editState,
          });
          setMediaRevMap((prev) => ({ ...prev, [mediaId]: (prev[mediaId] ?? 0) + 1 }));
          onEntryUpdated?.({
            ...entry,
            updatedAt: Date.now(),
            photos: entry.photos.map((p) =>
              p.id === cover.id
                ? { ...p, editState: { ...(p.editState ?? {}), rotate: res.rotate } }
                : p
            ),
          });
        } finally {
          setRotatingMediaIds((prev) => {
            const copy = { ...prev };
            delete copy[mediaId];
            return copy;
          });
        }
      }
    } finally {
      setBatchProcessing(false);
    }
  };

  const handleBatchToggleFlag = async (field: 'needsReview' | 'favorite') => {
    if (selectedIds.length === 0 || batchProcessing) return;
    triggerHaptic(8);
    setBatchProcessing(true);
    try {
      const selectedEntries = entries.filter((e) => selectedIds.includes(e.id));
      const allMarked = selectedEntries.length > 0 && selectedEntries.every((e) => e[field]);
      const targetVal = !allMarked;
      for (const entry of selectedEntries) {
        const next: JournalEntry = {
          ...entry,
          [field]: targetVal,
          updatedAt: Date.now(),
        };
        await saveEntry(next);
        onEntryUpdated?.(next);
      }
    } finally {
      setBatchProcessing(false);
    }
  };

  const handleConfirmBatchDelete = async () => {
    if (selectedIds.length === 0) return;
    setDeletingBatch(true);
    try {
      await onDeleteEntries(selectedIds);
      setSelectedIds([]);
      setSelectMode(false);
      setConfirmBatchDelete(false);
    } finally {
      setDeletingBatch(false);
    }
  };

  const handleConfirmDeleteDemo = async () => {
    setDeletingDemo(true);
    try {
      await onDeleteDemoEntries();
      setConfirmDeleteDemo(false);
    } finally {
      setDeletingDemo(false);
    }
  };

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const renderEntryCard = (entry: JournalEntry) => {
    const coverPhoto = getCoverPhoto(entry);
    const coverMediaId = coverPhoto?.mediaId;
    const tMeta = getTraditionMetaOrNull(entry.tradition);
    const entryMasters = entry.masterIds
      .map((id) => masters.find((m) => m.id === id))
      .filter((x): x is MasterProfile => Boolean(x));
    const styleObj = styles.find((s) => s.id === entry.styleId);
    const isSelected = selectedSet.has(entry.id);
    const isDemo = isDemoEntry(entry);
    const isCompareA = Boolean(
      compareCandidate &&
        compareCandidate.entryId === entry.id &&
        (compareCandidate.photoId ?? '') === (coverPhoto?.id ?? '')
    );

    const isCoverRotating = Boolean(coverMediaId && rotatingMediaIds[coverMediaId]);
    const coverRefreshKey = coverMediaId ? (mediaRevMap[coverMediaId] ?? 0) : 0;

    return (
      <article
        key={entry.id}
        className={`group rounded-2xl bg-[var(--surface)] overflow-hidden border flex flex-col transition-all ${
          (selectMode && isSelected) || isCompareA
            ? 'border-[#FF4D4D] ring-2 ring-[#FF4D4D]/30'
            : 'border-[var(--divider)]'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            if (selectMode) toggleCardSelection(entry.id);
            else onOpenEntry(entry);
          }}
          aria-pressed={selectMode ? isSelected : undefined}
          className="relative aspect-[4/5] w-full overflow-hidden bg-[var(--surface-2)] text-left block"
        >
          <MediaThumb
            mediaId={coverMediaId}
            variant="full"
            refreshKey={coverRefreshKey}
            lazy
            overrideEditState={coverPhoto?.editState}
            alt={entry.monument || `Лист от ${entry.date}`}
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
          />
          <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/65 to-transparent pointer-events-none" />
          <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 text-white">
            <span className="text-xs font-semibold tabular-nums">{formatShortDateRu(entry.date)}</span>
            <div className="flex items-center gap-1.5 text-[11px] font-medium">
              {entry.photos.length > 1 && (
                <span className="px-1.5 py-0.5 rounded bg-black/55 tabular-nums">
                  {entry.photos.length} л.
                </span>
              )}
              {entry.referencePhotoId && (
                <span className="px-1.5 py-0.5 rounded bg-black/55">Образец</span>
              )}
            </div>
          </div>

          {selectMode && (
            <span
              className={`absolute top-2.5 left-2.5 w-7 h-7 rounded-lg flex items-center justify-center border shadow-sm ${
                isSelected
                  ? 'bg-[#D93232] border-[#D93232] text-white'
                  : 'bg-black/55 border-white/70 text-transparent'
              }`}
              aria-hidden="true"
            >
              <Check size={15} strokeWidth={3} />
            </span>
          )}

          {!selectMode && isCompareA && (
            <span className="absolute top-2.5 left-2.5 w-7 h-7 rounded-lg bg-[#D93232] text-white text-xs font-bold flex items-center justify-center shadow-sm">
              А
            </span>
          )}

          {!selectMode && !isCompareA && isDemo && (
            <span className="absolute top-2.5 left-2.5 px-1.5 py-0.5 rounded bg-black/60 text-white text-[10px] font-medium">
              Пример
            </span>
          )}

          {(entry.favorite || entry.needsReview) && (
            <div className="absolute top-2.5 right-2.5 flex items-center gap-1">
              {entry.favorite && (
                <span className="w-7 h-7 rounded-full bg-[#D93232] text-white flex items-center justify-center shadow-sm">
                  <Heart size={13} fill="currentColor" />
                </span>
              )}
              {entry.needsReview && (
                <span className="h-7 px-2 rounded-full bg-[#F5BC2D] text-[#070102] text-[10px] font-bold inline-flex items-center gap-1 shadow-sm">
                  <Flag size={11} fill="currentColor" />
                  <span>На урок</span>
                </span>
              )}
            </div>
          )}
        </button>

        <div className="p-3.5 space-y-2 flex-1 flex flex-col justify-between">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 min-w-0">
              {entry.tradition ? (
                <TraditionFlowerBadge tradition={entry.tradition} size={20} />
              ) : (
                <span className="px-1.5 py-0.5 rounded-md bg-[var(--surface-2)] text-[var(--text-muted)] text-[10px] font-semibold whitespace-nowrap shrink-0">
                  Без традиции
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  if (selectMode) toggleCardSelection(entry.id);
                  else onOpenEntry(entry);
                }}
                className="text-sm font-semibold text-[var(--text)] truncate text-left hover:underline"
              >
                {entry.monument ||
                  (entry.tradition
                    ? `${tMeta.label} · ${formatShortDateRu(entry.date)}`
                    : formatShortDateRu(entry.date))}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[var(--text-muted)]">
              {entryMasters.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onPeek({ type: 'master', id: m.id })}
                  className="text-[var(--dir-accent-text)] font-medium hover:underline"
                >
                  {m.name}
                </button>
              ))}
              {entryMasters.length > 0 && styleObj && <span aria-hidden="true">·</span>}
              {styleObj && (
                <button
                  type="button"
                  onClick={() => onPeek({ type: 'style', id: styleObj.id })}
                  className="hover:text-[var(--text)] hover:underline"
                >
                  {styleObj.name}
                </button>
              )}
              {entryMasters.length === 0 && !styleObj && entry.tradition && <span>{tMeta.label}</span>}
              {entryMasters.length === 0 && !styleObj && !entry.tradition && (
                <span>Мастер не указан</span>
              )}
            </div>
          </div>

          {entry.note && (
            <p className="text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">
              {entry.note}
            </p>
          )}

          {!selectMode && (
            <div className="pt-1.5 flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleCardToggleFavorite(entry)}
                  aria-pressed={entry.favorite}
                  aria-label={entry.favorite ? 'Убрать из избранного' : 'В избранное'}
                  className={`w-9 h-9 rounded-xl border inline-flex items-center justify-center transition-colors ${
                    entry.favorite
                      ? 'bg-[#D93232] border-[#D93232] text-white'
                      : 'bg-[var(--bg)] border-[var(--divider)] text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Heart size={14} fill={entry.favorite ? 'currentColor' : 'none'} />
                </button>
                {coverMediaId && (
                  <button
                    type="button"
                    disabled={isCoverRotating}
                    onClick={() => void handleCardRotate(entry)}
                    aria-label="Повернуть кадр на 90°"
                    className="w-9 h-9 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-[var(--text)] hover:border-[var(--divider-strong)] inline-flex items-center justify-center transition-colors disabled:opacity-60"
                  >
                    {isCoverRotating ? (
                      <Loader2 size={14} className="animate-spin text-[#FF4D4D]" />
                    ) : (
                      <RotateCw size={14} />
                    )}
                  </button>
                )}
              </div>

              {onSelectForCompare && (
                <button
                  type="button"
                  onClick={() => onSelectForCompare({ entryId: entry.id, photoId: coverPhoto?.id })}
                  aria-pressed={isCompareA}
                  aria-label={
                    isCompareA
                      ? `Снять выбор А: ${entry.monument || formatShortDateRu(entry.date)}`
                      : compareCandidate
                      ? `Сравнить как Б: ${entry.monument || formatShortDateRu(entry.date)}`
                      : `Сравнить: ${entry.monument || formatShortDateRu(entry.date)}`
                  }
                  className={`min-h-[36px] px-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                    isCompareA
                      ? 'bg-[#D93232] text-white'
                      : 'bg-[var(--bg)] border border-[var(--divider)] text-[var(--text)] hover:border-[var(--divider-strong)]'
                  }`}
                >
                  <ArrowLeftRight size={13} />
                  {isCompareA ? 'Выбран А · Снять' : compareCandidate ? 'Сравнить как Б' : 'Сравнить'}
                </button>
              )}
            </div>
          )}
        </div>
      </article>
    );
  };

  const renderCalendarMonth = (ym: string) => {
    const [year, month] = ym.split('-').map(Number);
    const firstDay = new Date(year, month - 1, 1);
    const offset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month, 0).getDate();
    const cells: Array<number | null> = [];
    for (let i = 0; i < offset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);

    return (
      <section key={ym} id={`cal-month-${ym}`} className="space-y-3 scroll-mt-24">
        <h2 className="text-lg font-semibold text-[var(--text)]">{formatMonthTitle(ym)}</h2>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-[var(--text-muted)]">
          {WEEKDAYS.map((w) => (
            <div key={w} className="py-1 font-medium">
              {w}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {cells.map((day, idx) => {
            if (day === null) return <div key={`empty-${idx}`} />;
            const ymd = `${ym}-${String(day).padStart(2, '0')}`;
            const dayList = byDate.get(ymd) ?? [];
            const hasEntries = dayList.length > 0;
            const dayNotesCount = noteCountByDate.get(ymd) ?? 0;
            const isNoteOnly = !hasEntries && dayNotesCount > 0;
            const totalPhotos = dayList.reduce((s, e) => s + Math.max(1, e.photos.length), 0);
            const hasReview = dayList.some((e) => e.needsReview);
            const coverPhoto = hasEntries ? getCoverPhoto(dayList[0]) : undefined;
            const cover = coverPhoto?.mediaId;

            return (
              <button
                key={ymd}
                type="button"
                disabled={!hasEntries && !isNoteOnly}
                data-testid={isNoteOnly ? `calendar-note-only-${ymd}` : undefined}
                onClick={() => {
                  if (hasEntries) {
                    if (dayList.length === 1) onOpenEntry(dayList[0]);
                    else setSelectedDayEntries({ date: ymd, list: dayList });
                  } else if (isNoteOnly) {
                    onOpenQuickNoteForDate?.(ymd);
                  }
                }}
                aria-label={
                  hasEntries
                    ? `${formatDateRu(ymd)}: ${dayList.length} ${pluralize(dayList.length, 'запись', 'записи', 'записей')}${dayNotesCount > 0 ? `, заметок: ${dayNotesCount}` : ''}`
                    : isNoteOnly
                    ? `${formatDateRu(ymd)}: заметок с занятия — ${dayNotesCount}`
                    : `${formatDateRu(ymd)}: нет записей`
                }
                className={`relative aspect-square rounded-xl overflow-hidden flex items-center justify-center tabular-nums text-xs font-medium transition-transform ${
                  hasEntries
                    ? 'bg-[var(--surface-2)] active:scale-95 ring-1 ring-[var(--divider-strong)]'
                    : isNoteOnly
                    ? 'bg-[#FCF8F1] dark:bg-[#23201C] text-[#1D1816] dark:text-[#F4EFEF] active:scale-95 ring-1 ring-[#D93232]/35'
                    : 'bg-[var(--surface)] text-[var(--text-muted)] cursor-default'
                }`}
              >
                {hasEntries ? (
                  <>
                    <MediaThumb
                      mediaId={cover}
                      overrideEditState={coverPhoto?.editState}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute inset-0 bg-black/22" />
                    <span className="absolute top-1 left-1 px-1 rounded bg-black/65 text-[10px] font-semibold text-white leading-tight">
                      {day}
                    </span>
                    {totalPhotos > 1 && (
                      <span className="absolute bottom-1 right-1 px-1 rounded bg-black/70 text-white text-[10px] font-semibold leading-tight">
                        {totalPhotos}
                      </span>
                    )}
                    {hasReview && (
                      <span
                        className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#F5BC2D] ring-1 ring-black/40"
                        aria-hidden="true"
                      />
                    )}
                    {!hasReview && dayNotesCount > 0 && (
                      <span
                        className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#D93232] ring-1 ring-white/70"
                        aria-hidden="true"
                      />
                    )}
                  </>
                ) : isNoteOnly ? (
                  <>
                    <span>{day}</span>
                    <span
                      className="absolute bottom-1.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-[#D93232]"
                      aria-hidden="true"
                    />
                  </>
                ) : (
                  day
                )}
              </button>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-3.5 sm:space-y-4 pb-4 sm:pb-6">
      {/* Компактная iOS-шапка Журнала */}
      <div className="space-y-2.5" data-testid="journal-compact-header">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--text)]">
            Журнал
          </h1>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(6);
                setSearchOpen((prev) => {
                  const next = !prev;
                  if (!next && (filter.searchQuery ?? '').trim()) {
                    onChangeFilter({ ...filter, searchQuery: '' });
                  }
                  return next;
                });
              }}
              aria-label="Поиск по журналу"
              aria-expanded={searchOpen}
              data-testid="journal-search-toggle"
              className={`min-w-[40px] min-h-[40px] rounded-xl inline-flex items-center justify-center transition-colors ${
                searchOpen || (filter.searchQuery ?? '').trim()
                  ? 'bg-[var(--text)] text-[var(--bg)]'
                  : 'bg-[var(--surface)] border border-[var(--divider)] text-[var(--text)] hover:border-[var(--divider-strong)]'
              }`}
            >
              <Search size={16} />
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(6);
                setFilterSheetOpen(true);
              }}
              aria-label={
                activeFilterCount > 0 ? `Фильтры (активно: ${activeFilterCount})` : 'Фильтры'
              }
              className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                activeFilterCount > 0
                  ? 'bg-[var(--text)] text-[var(--bg)]'
                  : 'bg-[var(--surface)] text-[var(--text)] border border-[var(--divider)]'
              }`}
            >
              <SlidersHorizontal size={14} />
              <span>Фильтры</span>
              {activeFilterCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#D93232] text-white text-[10px] font-bold inline-flex items-center justify-center tabular-nums">
                  {activeFilterCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(6);
                setMenuSheetOpen(true);
              }}
              aria-label="Действия журнала"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-[var(--text)] inline-flex items-center justify-center transition-colors hover:border-[var(--divider-strong)]"
            >
              <MoreHorizontal size={18} />
            </button>
          </div>
        </div>

        {/* Раскрываемая строка поиска по журналу */}
        {(searchOpen || Boolean(filter.searchQuery?.trim())) && (
          <div
            className="flex items-center gap-2 p-1.5 rounded-xl bg-[var(--surface)] border border-[var(--divider-strong)]"
            data-testid="journal-search-bar"
          >
            <Search size={15} className="ml-2 text-[var(--text-muted)] shrink-0" />
            <input
              type="search"
              value={filter.searchQuery ?? ''}
              onChange={(e) => onChangeFilter({ ...filter, searchQuery: e.target.value })}
              placeholder="Поиск: мастер, почерк, заметка, тушь, дата…"
              aria-label="Поиск по записям журнала"
              autoFocus={searchOpen && !(filter.searchQuery ?? '')}
              className="flex-1 min-w-0 min-h-[34px] bg-transparent text-xs sm:text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            {(filter.searchQuery ?? '').trim().length > 0 && (
              <span className="text-[11px] font-semibold text-[var(--text-muted)] tabular-nums shrink-0">
                {filtered.length}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                onChangeFilter({ ...filter, searchQuery: '' });
                setSearchOpen(false);
              }}
              aria-label="Очистить и закрыть поиск"
              className="w-8 h-8 rounded-lg bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] shrink-0"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Полноширинный segmented control */}
        <div
          className="w-full grid grid-cols-3 gap-1 p-1 bg-[var(--surface)] rounded-xl"
          role="tablist"
          aria-label="Режим просмотра журнала"
        >
          {(
            [
              { id: 'calendar', label: 'Календарь' },
              { id: 'feed', label: 'Лента' },
              { id: 'favorites', label: 'Избранное' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={viewMode === t.id}
              onClick={() => {
                setViewMode(t.id);
                if (t.id === 'calendar') {
                  setSelectMode(false);
                  setSelectedIds([]);
                  setConfirmBatchDelete(false);
                }
              }}
              className={`min-h-[38px] px-2 sm:px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap text-center ${
                viewMode === t.id
                  ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Не более одной тонкой полоски под табами: активные фильтры ИЛИ подсказка по неразмеченным */}
        {activeFilterCount > 0 ? (
          <div
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
            data-testid="active-filter-strip"
          >
            {filter.traditions.map((t) => {
              const tMeta = TRADITION_META[t];
              return (
                <button
                  key={`t-${t}`}
                  type="button"
                  onClick={() => toggleTradition(t)}
                  style={{ backgroundColor: tMeta.color, color: '#070102' }}
                  className="min-h-[30px] pl-1.5 pr-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <TraditionFlowerBadge tradition={t} size={16} />
                  <span>{tMeta.label}</span>
                  <X size={12} />
                </button>
              );
            })}
            {filter.masterIds.map((id) => {
              const m = masters.find((x) => x.id === id);
              if (!m) return null;
              return (
                <button
                  key={`m-${id}`}
                  type="button"
                  onClick={() => toggleMaster(id)}
                  className="min-h-[30px] px-2.5 rounded-lg bg-[var(--text)] text-[var(--bg)] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <span>{m.name}</span>
                  <X size={12} />
                </button>
              );
            })}
            {filter.styleId !== 'all' && (() => {
              const st = styles.find((s) => s.id === filter.styleId);
              if (!st) return null;
              return (
                <button
                  type="button"
                  onClick={() => onChangeFilter({ ...filter, styleId: 'all' })}
                  className="min-h-[30px] px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--divider-strong)] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <span>{st.name}</span>
                  <X size={12} />
                </button>
              );
            })()}
            {filter.monumentQuery.trim() && (
              <button
                type="button"
                onClick={() => onChangeFilter({ ...filter, monumentQuery: '' })}
                className="min-h-[30px] px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--divider-strong)] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <span>«{filter.monumentQuery.trim()}»</span>
                <X size={12} />
              </button>
            )}
            {filter.onlyNeedsReview && (
              <button
                type="button"
                onClick={() => onChangeFilter({ ...filter, onlyNeedsReview: false })}
                className="min-h-[30px] px-2.5 rounded-lg bg-[#F5BC2D] text-[#070102] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <span>На урок</span>
                <X size={12} />
              </button>
            )}
            {filter.onlyUnsorted && (
              <button
                type="button"
                onClick={() => onChangeFilter({ ...filter, onlyUnsorted: false })}
                className="min-h-[30px] px-2.5 rounded-lg bg-[#D93232] text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <span>Без метки</span>
                <X size={12} />
              </button>
            )}
            {filter.onlyWithReference && (
              <button
                type="button"
                onClick={() => onChangeFilter({ ...filter, onlyWithReference: false })}
                className="min-h-[30px] px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--divider-strong)] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <span>С образцом</span>
                <X size={12} />
              </button>
            )}
            {activeFilterCount >= 2 && (
              <button
                type="button"
                onClick={clearFilters}
                className="min-h-[30px] px-2.5 rounded-lg bg-[var(--bg)] border border-[var(--divider)] text-[11px] font-medium text-[var(--text-muted)] whitespace-nowrap shrink-0"
              >
                Сбросить всё
              </button>
            )}
          </div>
        ) : (
          unsortedEntries.length > 0 &&
          !unsortedStripDismissed &&
          !selectMode && (
            <div
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] flex items-center justify-between gap-2 text-xs"
              data-testid="unsorted-hint-strip"
            >
              <span className="text-[var(--text-muted)] truncate tabular-nums">
                <strong className="text-[var(--text)]">{unsortedEntries.length}</strong>{' '}
                {pluralize(unsortedEntries.length, 'лист', 'листа', 'листов')} без метки
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setTriageOpen(true)}
                  className="min-h-[28px] px-2.5 rounded-lg bg-[var(--text)] text-[var(--bg)] text-[11px] font-semibold inline-flex items-center gap-0.5 whitespace-nowrap"
                >
                  <span>Разобрать</span>
                  <ChevronRight size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => setUnsortedStripDismissed(true)}
                  aria-label="Скрыть подсказку"
                  className="w-7 h-7 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] inline-flex items-center justify-center"
                >
                  <X size={13} />
                </button>
              </div>
            </div>
          )
        )}
      </div>

      {/* Тихое напоминание о резервной копии .zip (+25 новых работ) */}
      {backupReminder.show && !selectMode && onExportBackup && (
        <div
          className="px-3.5 py-2.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider-strong)] flex flex-wrap items-center justify-between gap-2 text-xs"
          data-testid="backup-reminder-banner"
        >
          <span className="text-[var(--text)] tabular-nums">
            +{backupReminder.newWorksCount}{' '}
            {pluralize(
              backupReminder.newWorksCount,
              'новая работа',
              'новых работы',
              'новых работ'
            )}{' '}
            с последнего бэкапа · Сохранить архив .zip
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={backupExportBusy}
              onClick={() => void onExportBackup()}
              className="min-h-[34px] px-3 rounded-xl bg-[#D93232] text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {backupExportBusy ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Download size={13} />
              )}
              Создать .zip
            </button>
            {onDismissBackupReminder && (
              <button
                type="button"
                disabled={backupExportBusy}
                onClick={onDismissBackupReminder}
                className="min-h-[34px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-[var(--text-muted)] font-medium"
              >
                Позже
              </button>
            )}
          </div>
        </div>
      )}

      {/* Ненавязчивый баннер, если в дневнике найдены старые тестовые примеры */}
      {demoEntries.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider-strong)] flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <span className="text-[var(--text)]">
            В дневнике найдены{' '}
            <strong className="tabular-nums">
              {demoEntries.length}{' '}
              {pluralize(demoEntries.length, 'тестовый пример', 'тестовых примера', 'тестовых примеров')}
            </strong>
            . Ваши личные работы не будут затронуты.
          </span>
          {!confirmDeleteDemo ? (
            <button
              type="button"
              onClick={() => setConfirmDeleteDemo(true)}
              className="shrink-0 min-h-[34px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider-strong)] font-semibold text-[#C82E2E] dark:text-[#FF8E8E] hover:bg-[#FFF1F1] dark:hover:bg-[#2C1B1C] transition-colors"
            >
              Удалить примеры
            </button>
          ) : (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={deletingDemo}
                onClick={() => void handleConfirmDeleteDemo()}
                className="min-h-[34px] px-3 rounded-xl bg-[#C82E2E] text-white font-semibold disabled:opacity-50"
              >
                {deletingDemo ? 'Удаляю...' : `Удалить (${demoEntries.length})`}
              </button>
              <button
                type="button"
                disabled={deletingDemo}
                onClick={() => setConfirmDeleteDemo(false)}
                className="min-h-[34px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] font-medium"
              >
                Отмена
              </button>
            </div>
          )}
        </div>
      )}

      {/* Полка памятных оттисков показывается в Журнале только если включена в Настройках */}
      {entries.length > 0 && !selectMode && Boolean(settings?.showSealsInJournal) && (
        <CommemorativeSealsShelf seals={commemorativeSeals} />
      )}

      {/* Multi-select action bar */}
      {selectMode && viewMode !== 'calendar' && (
        <div className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider-strong)] space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-semibold tabular-nums">
                Выбрано: {selectedIds.length}
              </span>
              <button
                type="button"
                onClick={() => {
                  setConfirmBatchDelete(false);
                  if (selectedIds.length === filtered.length) {
                    setSelectedIds([]);
                  } else {
                    setSelectedIds(filtered.map((e) => e.id));
                  }
                }}
                className="min-h-[34px] px-2.5 rounded-lg bg-[var(--bg)] border border-[var(--divider)] font-medium"
              >
                {selectedIds.length === filtered.length ? 'Снять все' : 'Выбрать все'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectMode(false);
                setSelectedIds([]);
                setConfirmBatchDelete(false);
              }}
              className="min-h-[34px] px-3 rounded-lg bg-[var(--text)] text-[var(--bg)] font-semibold"
            >
              Готово
            </button>
          </div>

          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={batchProcessing || deletingBatch}
                onClick={() => void handleBatchRotate()}
                className="min-h-[36px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {batchProcessing ? (
                  <Loader2 size={14} className="animate-spin text-[#FF4D4D]" />
                ) : (
                  <RotateCw size={14} />
                )}
                ↻ 90°
              </button>
              <button
                type="button"
                disabled={batchProcessing || deletingBatch}
                onClick={() => void handleBatchToggleFlag('needsReview')}
                className="min-h-[36px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Flag size={14} />
                На урок
              </button>
              <button
                type="button"
                disabled={batchProcessing || deletingBatch}
                onClick={() => void handleBatchToggleFlag('favorite')}
                className="min-h-[36px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Heart size={14} />
                В избранное
              </button>

              {!confirmBatchDelete ? (
                <button
                  type="button"
                  disabled={batchProcessing}
                  onClick={() => setConfirmBatchDelete(true)}
                  className="min-h-[36px] px-3 rounded-xl bg-[#C82E2E] text-white font-semibold inline-flex items-center gap-1.5 ml-auto disabled:opacity-50"
                >
                  <Trash2 size={14} />
                  Удалить ({selectedIds.length})
                </button>
              ) : (
                <div className="flex items-center gap-1.5 ml-auto">
                  <button
                    type="button"
                    disabled={deletingBatch}
                    onClick={() => void handleConfirmBatchDelete()}
                    className="min-h-[36px] px-3 rounded-xl bg-[#C82E2E] text-white font-semibold disabled:opacity-50"
                  >
                    {deletingBatch ? 'Удаляю...' : `Точно удалить (${selectedIds.length})`}
                  </button>
                  <button
                    type="button"
                    disabled={deletingBatch}
                    onClick={() => setConfirmBatchDelete(false)}
                    className="min-h-[36px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] font-medium"
                  >
                    Отмена
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 1-Master Progress Card */}
      {singleMaster && singleMasterProgress && (() => {
        const mMeta = TRADITION_META[singleMaster.tradition];
        const cardTint =
          singleMaster.tradition === 'china'
            ? 'bg-[#FFF8E6] dark:bg-[#2D2514] border-[#F5BC2D]/50 dark:border-[#F5BC2D]/35'
            : singleMaster.tradition === 'japan'
            ? 'bg-[#FDF2F4] dark:bg-[#2E2124] border-[#F0B4BF]/60 dark:border-[#F0B4BF]/35'
            : 'bg-[#EEF6FF] dark:bg-[#182534] border-[#43A0FF]/50 dark:border-[#43A0FF]/35';
        const masterDateText = formatMasterDateRange(
          singleMasterProgress.firstDate,
          singleMasterProgress.lastDate
        );
        return (
          <section
            data-tradition={singleMaster.tradition}
            className={`p-5 rounded-3xl border space-y-4 animate-fade ${cardTint}`}
            aria-label={`Прогресс по мастеру ${singleMaster.name}`}
          >
            <div className="flex items-start gap-3.5">
              <TraditionFlowerBadge tradition={singleMaster.tradition} size={46} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold leading-tight"
                    style={{ backgroundColor: mMeta.color, color: '#070102' }}
                  >
                    {mMeta.label}
                  </span>
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    Прогресс по мастеру
                  </span>
                </div>
                <div className="flex items-baseline gap-2.5 flex-wrap mt-1">
                  <h2 className="text-xl font-semibold text-[var(--text)]">{singleMaster.name}</h2>
                  <span className="text-lg text-[var(--text-muted)]" lang={singleMaster.lang}>
                    {singleMaster.nativeName}
                  </span>
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                  {singleMasterProgress.photoCount}{' '}
                  {pluralize(singleMasterProgress.photoCount, 'лист', 'листа', 'листов')} ·{' '}
                  {singleMasterProgress.entryCount}{' '}
                  {pluralize(singleMasterProgress.entryCount, 'запись', 'записи', 'записей')}
                  {masterDateText && <> · {masterDateText}</>}
                </div>
              </div>
            </div>

            {singleMasterProgress.styleBreakdown.length > 0 && (
              <div className="space-y-1">
                <div className="text-xs text-[var(--text-muted)]">Почерки</div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium tabular-nums text-[var(--text)]">
                  {singleMasterProgress.styleBreakdown.map((sb) => (
                    <span key={sb.styleId}>
                      {sb.styleName} · {sb.count} ({sb.percent}%)
                    </span>
                  ))}
                </div>
              </div>
            )}

            {singleMasterProgress.chronologicalEntries.length >= 2 && (() => {
              const evo = computeEvolutionTriplet(singleMasterProgress.chronologicalEntries);
              if (!evo) return null;
              const stages = [
                { role: 'Первый лист', shortRole: 'Первый', entry: evo.first },
                ...(evo.middle ? [{ role: 'Середина пути', shortRole: 'Середина', entry: evo.middle }] : []),
                ...(evo.latest ? [{ role: 'Свежий лист', shortRole: 'Свежий', entry: evo.latest }] : []),
              ];
              return (
                <div
                  className="p-3.5 rounded-2xl bg-white/75 dark:bg-black/25 border border-black/[0.06] dark:border-white/[0.08] space-y-2.5"
                  data-testid="evolution-strip"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                      Эволюция
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(8);
                        onLaunchStudio({
                          tab: 'compare',
                          tradition: singleMaster.tradition,
                          masterIds: [singleMaster.id],
                          comparePair: [evo.first.id, (evo.latest ?? evo.first).id],
                        });
                      }}
                      className="text-[11px] font-semibold text-[#FF4D4D] hover:underline inline-flex items-center gap-1"
                    >
                      <ArrowLeftRight size={12} />
                      Открыть в Было / Стало
                    </button>
                  </div>
                  <div className={`grid gap-2.5 sm:max-w-md ${stages.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    {stages.map((st) => (
                      <button
                        key={st.role}
                        type="button"
                        onClick={() => onOpenEntry(st.entry)}
                        className="group text-left space-y-1 min-w-0"
                      >
                        <div className="aspect-[4/5] w-full rounded-xl overflow-hidden bg-[var(--bg)] border border-black/[0.06] dark:border-white/[0.08]">
                          <MediaThumb
                            mediaId={getCoverMediaId(st.entry)}
                            alt={st.role}
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform"
                          />
                        </div>
                        <div className="text-[11px] font-semibold text-[var(--text)] leading-tight whitespace-nowrap">
                          <span className="sm:hidden">{st.shortRole}</span>
                          <span className="hidden sm:inline">{st.role}</span>
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)] tabular-nums leading-tight">
                          {formatShortDateRu(st.entry.date)}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            {singleMasterProgress.chronologicalEntries.length > 0 && (
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                {singleMasterProgress.chronologicalEntries.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => onOpenEntry(e)}
                    className="shrink-0 w-20 space-y-1 text-left"
                  >
                    <div className="w-20 h-24 rounded-xl overflow-hidden bg-[var(--bg)]">
                      <MediaThumb mediaId={getCoverMediaId(e)} alt="" className="w-full h-full object-cover" />
                    </div>
                    <div className="text-[10px] font-medium text-[var(--text-muted)] tabular-nums text-center">
                      {formatShortDateRu(e.date)}
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onPeek({ type: 'master', id: singleMaster.id })}
                className="min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-[var(--text)] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                Справка
              </button>
              <button
                type="button"
                onClick={() =>
                  onLaunchStudio({
                    tab: 'collage',
                    tradition: singleMaster.tradition,
                    masterIds: [singleMaster.id],
                  })
                }
                className="min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-[var(--text)] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <LayoutGrid size={15} />
                Коллаж
              </button>
              <button
                type="button"
                onClick={() =>
                  onLaunchStudio({
                    tab: 'animation',
                    tradition: singleMaster.tradition,
                    masterIds: [singleMaster.id],
                  })
                }
                className="min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-[var(--text)] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Film size={15} />
                Анимация
              </button>
              <button
                type="button"
                onClick={() => {
                  const list = singleMasterProgress.chronologicalEntries;
                  onLaunchStudio({
                    tab: 'compare',
                    tradition: singleMaster.tradition,
                    masterIds: [singleMaster.id],
                    comparePair:
                      list.length >= 2 ? [list[0].id, list[list.length - 1].id] : undefined,
                  });
                }}
                className="min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-[var(--text)] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <ArrowLeftRight size={15} />
                Было / Стало
              </button>
            </div>
          </section>
        );
      })()}

      {/* 2+ Masters Comparison Card */}
      {multiMasters.length >= 2 && (
        <section
          className="p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-4 animate-fade"
          aria-label="Сравнение выбранных мастеров"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">
                Совместный прогресс ({multiMasters.length})
              </h2>
              <p className="text-xs text-[var(--text-muted)] tabular-nums mt-0.5">
                {filtered.length} {pluralize(filtered.length, 'запись', 'записи', 'записей')} по выбранным мастерам
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCompareCombined((v) => !v)}
                className="min-h-[40px] px-3 rounded-xl bg-[var(--bg)] text-xs font-semibold"
              >
                {compareCombined ? 'Раздельные дорожки' : 'Общий таймлайн'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onLaunchStudio({
                    tab: 'collage',
                    masterIds: filter.masterIds,
                    tradition: singleTradition,
                  })
                }
                className="min-h-[40px] px-3 rounded-xl bg-[#D93232] text-white text-xs font-semibold"
              >
                Коллаж
              </button>
            </div>
          </div>

          {!compareCombined && (
            <div className="space-y-4">
              {multiMasters.map((m) => {
                const summary = computeMasterProgress(entries, m.id, styles);
                return (
                  <div key={m.id} className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 font-semibold">
                        <TraditionFlowerBadge tradition={m.tradition} size={20} />
                        <span>{m.name}</span>
                      </div>
                      <span className="text-[var(--text-muted)] tabular-nums">
                        {summary.photoCount} {pluralize(summary.photoCount, 'лист', 'листа', 'листов')}
                      </span>
                    </div>
                    {summary.chronologicalEntries.length > 0 ? (
                      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                        {summary.chronologicalEntries.map((e) => (
                          <button
                            key={e.id}
                            type="button"
                            onClick={() => onOpenEntry(e)}
                            className="shrink-0 w-20 space-y-1 text-left"
                          >
                            <div className="w-20 h-24 rounded-xl overflow-hidden bg-[var(--bg)]">
                              <MediaThumb mediaId={getCoverMediaId(e)} alt="" className="w-full h-full object-cover" />
                            </div>
                            <div className="text-[10px] text-[var(--text-muted)] tabular-nums text-center">
                              {formatShortDateRu(e.date)}
                            </div>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-[var(--text-muted)] py-2">Пока нет работ</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Monument-only Evolution Card */}
      {!singleMaster && filter.monumentQuery.trim().length > 0 && monumentEvolution && monumentEvolution.totalCount >= 2 && (() => {
        const stages = [
          { role: 'Первый лист', shortRole: 'Первый', entry: monumentEvolution.first },
          ...(monumentEvolution.middle ? [{ role: 'Середина пути', shortRole: 'Середина', entry: monumentEvolution.middle }] : []),
          ...(monumentEvolution.latest ? [{ role: 'Свежий лист', shortRole: 'Свежий', entry: monumentEvolution.latest }] : []),
        ];
        return (
          <section
            className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3 animate-fade"
            data-testid="monument-evolution-strip"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                  Эволюция · {filter.monumentQuery.trim()}
                </div>
                <div className="text-xs text-[var(--text-muted)] tabular-nums mt-0.5">
                  {monumentEvolution.totalCount}{' '}
                  {pluralize(monumentEvolution.totalCount, 'запись', 'записи', 'записей')}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(8);
                  onLaunchStudio({
                    tab: 'compare',
                    comparePair: [
                      monumentEvolution.first.id,
                      (monumentEvolution.latest ?? monumentEvolution.first).id,
                    ],
                  });
                }}
                className="min-h-[38px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-[var(--text)] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <ArrowLeftRight size={14} />
                Открыть в Было / Стало
              </button>
            </div>
            <div className={`grid gap-2.5 sm:max-w-md ${stages.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
              {stages.map((st) => (
                <button
                  key={st.role}
                  type="button"
                  onClick={() => onOpenEntry(st.entry)}
                  className="text-left space-y-1 min-w-0"
                >
                  <div className="aspect-[4/5] w-full rounded-xl overflow-hidden bg-[var(--bg)] border border-[var(--divider)]">
                    <MediaThumb mediaId={getCoverMediaId(st.entry)} alt={st.role} className="w-full h-full object-cover" />
                  </div>
                  <div className="text-[11px] font-semibold leading-tight whitespace-nowrap">
                    <span className="sm:hidden">{st.shortRole}</span>
                    <span className="hidden sm:inline">{st.role}</span>
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)] tabular-nums">
                    {formatShortDateRu(st.entry.date)}
                  </div>
                </button>
              ))}
            </div>
          </section>
        );
      })()}

      {/* Main Content Area — БЕЗ кнопки «Попробовать на примере» */}
      {entries.length === 0 && !(viewMode === 'calendar' && lessonNotes.length > 0) ? (
        <div className="py-10 px-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] flex flex-col items-center text-center gap-5">
          <YumePatternStrip tradition={singleTradition} compact />
          <div className="space-y-2 max-w-md">
            <h2 className="text-xl font-semibold text-[var(--text)]">
              Дневник готов к первому листу
            </h2>
            <p className="text-sm text-[var(--text-muted)] leading-relaxed">
              Сфотографируйте сегодняшнее занятие, выберите серию из галереи или загрузите сразу весь архив прошлых практик. Всё хранится локально на устройстве.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAdd}
            className="min-h-[48px] px-6 rounded-xl bg-[#D93232] text-white text-sm font-semibold inline-flex items-center gap-2"
          >
            <Plus size={18} />
            Добавить первую работу
          </button>
        </div>
      ) : filtered.length === 0 && !(viewMode === 'calendar' && lessonNotes.length > 0) ? (
        <div className="py-12 px-5 rounded-3xl bg-[var(--surface)] text-center space-y-3">
          <div className="text-base font-semibold">По выбранным фильтрам записей нет</div>
          <p className="text-sm text-[var(--text-muted)]">
            Измените параметры фильтра или добавьте новое занятие.
          </p>
          <button
            type="button"
            onClick={clearFilters}
            className="min-h-[44px] px-4 rounded-xl bg-[var(--text)] text-[var(--bg)] text-sm font-medium"
          >
            Сбросить фильтры
          </button>
        </div>
      ) : viewMode === 'calendar' ? (
        <div className="space-y-6">
          {showAmbientNotes && (
            <section className="rounded-2xl bg-[#FBF8F3] dark:bg-[#23201C] border border-[#E5DACB] dark:border-white/[0.08] p-3.5">
              <button
                type="button"
                aria-expanded={dailyNoteOpen}
                onClick={() => setDailyNoteOpen((v) => !v)}
                className="w-full flex items-center justify-between gap-2 text-left"
              >
                <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8E7B6A] dark:text-[#BBA794]">
                  Записка дня
                </span>
                <span className="text-xs text-[var(--text-muted)]">
                  {dailyNoteOpen ? 'Свернуть' : 'Открыть'}
                </span>
              </button>
              {dailyNoteOpen && (
                <div className="mt-2.5 pt-2.5 border-t border-[#E5DACB]/70 dark:border-white/[0.08] flex items-start justify-between gap-3">
                  <p className="text-sm leading-relaxed text-[var(--text)]">«{dailyNote.text}»</p>
                  <div className="flex items-center gap-1 shrink-0">
                    {onToggleFavoriteNote && (
                      <button
                        type="button"
                        aria-label={
                          favNoteIds.includes(dailyNote.id)
                            ? 'Убрать записку из любимых'
                            : 'Сохранить записку в любимые'
                        }
                        aria-pressed={favNoteIds.includes(dailyNote.id)}
                        onClick={() => {
                          triggerHaptic(6);
                          onToggleFavoriteNote(dailyNote.id);
                        }}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                          favNoteIds.includes(dailyNote.id)
                            ? 'bg-[#D93232] text-white'
                            : 'bg-[var(--bg)] text-[var(--text-muted)] border border-[var(--divider)]'
                        }`}
                      >
                        <Heart
                          size={14}
                          fill={favNoteIds.includes(dailyNote.id) ? 'currentColor' : 'none'}
                        />
                      </button>
                    )}
                    {onOpenPostcard && (
                      <button
                        type="button"
                        aria-label="Сделать открытку из записки дня"
                        onClick={() => onOpenPostcard(dailyNote)}
                        className="w-8 h-8 rounded-lg bg-[var(--bg)] text-[var(--text)] border border-[var(--divider)] flex items-center justify-center"
                      >
                        <ImageIcon size={14} />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}
          <YearHeatmap entries={entries} onSelectMonth={handleScrollToMonth} />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {monthKeys.map((ym) => renderCalendarMonth(ym))}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {viewMode === 'feed' &&
            !selectMode &&
            !singleMaster &&
            !filter.monumentQuery.trim() &&
            onThisPeriod && (
              <section
                className="rounded-3xl bg-[#FBF8F3] dark:bg-[#23201C] border border-[#E5DACB] dark:border-white/[0.09] p-3.5 sm:p-4 flex items-center gap-3.5 shadow-sm"
                data-testid="on-this-period-card"
              >
                <button
                  type="button"
                  onClick={() => onOpenEntry(onThisPeriod.memoryEntry)}
                  className="w-16 h-20 rounded-xl overflow-hidden bg-[var(--bg)] border border-black/[0.06] dark:border-white/[0.08] shrink-0"
                  aria-label="Открыть прошлую работу"
                >
                  <MediaThumb
                    mediaId={getCoverMediaId(onThisPeriod.memoryEntry)}
                    alt="Прошлый лист"
                    className="w-full h-full object-cover"
                  />
                </button>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#8E7B6A] dark:text-[#BBA794]">
                    В этот период раньше
                  </div>
                  <div className="text-[14px] font-semibold text-[var(--text)] truncate">
                    {onThisPeriod.label} · {formatShortDateRu(onThisPeriod.memoryEntry.date)}
                  </div>
                  {onThisPeriod.memoryEntry.monument && (
                    <div className="text-[12px] text-[var(--text-muted)] truncate">
                      {onThisPeriod.memoryEntry.monument}
                    </div>
                  )}
                  <div className="pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(8);
                        onLaunchStudio({
                          tab: 'compare',
                          comparePair: [
                            onThisPeriod.memoryEntry.id,
                            onThisPeriod.recentEntry.id,
                          ],
                        });
                      }}
                      className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#FF4D4D] hover:underline"
                    >
                      <ArrowLeftRight size={13} />
                      Сравнить со свежим
                    </button>
                  </div>
                </div>
              </section>
            )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filtered.map((entry, idx) => {
              const showFeedNoteAfter =
                viewMode === 'feed' &&
                showAmbientNotes &&
                !selectMode &&
                (idx + 1) % 8 === 0 &&
                idx < filtered.length - 1;
              const feedNote = showFeedNoteAfter
                ? getFeedKindNote(Math.floor(idx / 8) + feedNoteOffset, filtered.length)
                : null;
              const isNoteFav = feedNote ? favNoteIds.includes(feedNote.id) : false;

              return (
                <div key={entry.id} className="contents">
                  {renderEntryCard(entry)}
                  {feedNote && (
                    <aside
                      className="col-span-full rounded-2xl bg-[#FBF8F3] dark:bg-[#23201C] border border-[#E5DACB] dark:border-white/[0.08] px-4 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                      data-testid="feed-kind-note"
                    >
                      <p className="text-sm text-[var(--text)] leading-relaxed flex-1 min-w-[200px]">
                        «{feedNote.text}»
                      </p>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setFeedNoteOffset((n) => n + 1)}
                          className="min-h-[32px] px-2.5 rounded-lg bg-[var(--bg)] border border-[var(--divider)] text-[11px] font-semibold text-[var(--text-muted)]"
                        >
                          Ещё ›
                        </button>
                        {onToggleFavoriteNote && (
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic(6);
                              onToggleFavoriteNote(feedNote.id);
                            }}
                            aria-label={isNoteFav ? 'Убрать из любимых' : 'Сохранить записку'}
                            aria-pressed={isNoteFav}
                            className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                              isNoteFav
                                ? 'bg-[#D93232] text-white'
                                : 'bg-[var(--bg)] text-[var(--text-muted)] border border-[var(--divider)]'
                            }`}
                          >
                            <Heart size={14} fill={isNoteFav ? 'currentColor' : 'none'} />
                          </button>
                        )}
                        {onOpenPostcard && (
                          <button
                            type="button"
                            onClick={() => onOpenPostcard(feedNote)}
                            aria-label="Сделать открытку"
                            className="w-8 h-8 rounded-lg bg-[var(--bg)] text-[var(--text)] border border-[var(--divider)] flex items-center justify-center"
                          >
                            <ImageIcon size={14} />
                          </button>
                        )}
                      </div>
                    </aside>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Multi-entry day picker modal */}
      {selectedDayEntries && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedDayEntries(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full sm:max-w-md bg-[var(--bg)] rounded-t-3xl sm:rounded-3xl p-5 pb-nav-safe space-y-3 sheet-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold tabular-nums">
                {formatDateRu(selectedDayEntries.date)}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedDayEntries(null)}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-[var(--surface)] flex items-center justify-center"
                aria-label="Закрыть список дня"
              >
                <X size={18} />
              </button>
            </div>
            <div className="space-y-2">
              {selectedDayEntries.list.map((e) => {
                const dayCover = getCoverPhoto(e);
                const isDayCompareA = Boolean(
                  compareCandidate &&
                    compareCandidate.entryId === e.id &&
                    (compareCandidate.photoId ?? '') === (dayCover?.id ?? '')
                );
                return (
                  <div
                    key={e.id}
                    className={`w-full p-2 rounded-2xl bg-[var(--surface)] border flex items-center gap-2 ${
                      isDayCompareA ? 'border-[#FF4D4D]' : 'border-transparent'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDayEntries(null);
                        onOpenEntry(e);
                      }}
                      className="flex-1 min-w-0 flex items-center gap-3 text-left p-0.5 rounded-xl"
                    >
                      <MediaThumb
                        mediaId={dayCover?.mediaId}
                        overrideEditState={dayCover?.editState}
                        alt=""
                        className="w-12 h-14 rounded-lg shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">
                          {e.monument || getTraditionMetaOrNull(e.tradition).label}
                        </div>
                        <div className="text-xs text-[var(--text-muted)]">
                          {e.photos.length} {pluralize(e.photos.length, 'лист', 'листа', 'листов')}
                        </div>
                      </div>
                    </button>
                    {onSelectForCompare && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDayEntries(null);
                          onSelectForCompare({ entryId: e.id, photoId: dayCover?.id });
                        }}
                        aria-pressed={isDayCompareA}
                        className={`shrink-0 min-h-[40px] px-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 ${
                          isDayCompareA
                            ? 'bg-[#D93232] text-white'
                            : 'bg-[var(--bg)] border border-[var(--divider)] text-[var(--text)]'
                        }`}
                      >
                        <ArrowLeftRight size={13} />
                        {isDayCompareA ? 'А · Снять' : compareCandidate ? 'Как Б' : 'Сравнить'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {triageOpen && (
        <TriageModal
          entries={unsortedEntries.length > 0 ? unsortedEntries : filtered}
          masters={masters}
          onClose={() => setTriageOpen(false)}
          onEntryUpdated={(next) => onEntryUpdated?.(next)}
        />
      )}
      {exhibitionOpen && (
        <ExhibitionModal
          entries={filtered.length > 0 ? filtered : entries}
          masters={masters}
          onClose={() => setExhibitionOpen(false)}
        />
      )}

      {/* Bottom Sheet: Действия «•••» */}
      {menuSheetOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setMenuSheetOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Действия журнала"
        >
          <div
            className="w-full sm:max-w-md bg-[var(--bg)] rounded-t-3xl sm:rounded-3xl border border-[var(--divider)] p-4 sm:p-5 pb-nav-safe space-y-2.5 sheet-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-[var(--surface-2)] rounded-full mx-auto mb-1 sm:hidden" />
            <div className="flex items-center justify-between px-1 pb-1">
              <h2 className="text-base font-semibold">Действия</h2>
              <button
                type="button"
                onClick={() => setMenuSheetOpen(false)}
                aria-label="Закрыть меню"
                className="min-w-[38px] min-h-[38px] rounded-xl bg-[var(--surface)] flex items-center justify-center"
              >
                <X size={18} />
              </button>
            </div>

            {onOpenNotesArchive && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(6);
                  setMenuSheetOpen(false);
                  onOpenNotesArchive();
                }}
                data-testid="menu-lesson-notes-archive-btn"
                className="w-full p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] hover:border-[var(--divider-strong)] flex items-center gap-3 text-left transition-colors"
              >
                <span className="w-9 h-9 rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center shrink-0">
                  <NotebookPen size={17} className="text-[var(--yume-red-text)]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-[var(--text)] tabular-nums">
                    Заметки с занятий ({lessonNotes.length})
                  </span>
                  <span className="block text-xs text-[var(--text-muted)] leading-snug">
                    Архив комментариев сэнсея, поиск и привязка к работам
                  </span>
                </span>
              </button>
            )}

            {filtered.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(6);
                  setMenuSheetOpen(false);
                  if (viewMode === 'calendar') setViewMode('feed');
                  setSelectMode(true);
                  setSelectedIds([]);
                  setConfirmBatchDelete(false);
                }}
                className="w-full p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] hover:border-[var(--divider-strong)] flex items-center gap-3 text-left transition-colors"
              >
                <span className="w-9 h-9 rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center shrink-0">
                  <CheckSquare size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-[var(--text)]">
                    Выбрать несколько…
                  </span>
                  <span className="block text-xs text-[var(--text-muted)] leading-snug">
                    Удалить, повернуть или пометить пачку записей
                  </span>
                </span>
              </button>
            )}

            {unsortedEntries.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(6);
                  setMenuSheetOpen(false);
                  setTriageOpen(true);
                }}
                className="w-full p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] hover:border-[var(--divider-strong)] flex items-center gap-3 text-left transition-colors"
              >
                <span className="w-9 h-9 rounded-xl bg-[#FF4D4D]/12 text-[#FF4D4D] flex items-center justify-center shrink-0">
                  <ListChecks size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-[var(--text)] tabular-nums">
                    Разобрать без метки ({unsortedEntries.length})
                  </span>
                  <span className="block text-xs text-[var(--text-muted)] leading-snug">
                    По одной карточке задать страну и мастера
                  </span>
                </span>
              </button>
            )}

            {entries.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(8);
                  setMenuSheetOpen(false);
                  setExhibitionOpen(true);
                }}
                className="w-full p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] hover:border-[var(--divider-strong)] flex items-center gap-3 text-left transition-colors"
              >
                <span className="w-9 h-9 rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center shrink-0">
                  <Maximize2 size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-[var(--text)]">
                    Слайдшоу работ
                  </span>
                  <span className="block text-xs text-[var(--text-muted)] leading-snug">
                    Полноэкранный просмотр любимых листов без лишнего интерфейса
                  </span>
                </span>
              </button>
            )}

            {entries.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(6);
                  setMenuSheetOpen(false);
                  setSealsSheetOpen(true);
                }}
                className="w-full p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] hover:border-[var(--divider-strong)] flex items-center gap-3 text-left transition-colors"
              >
                <span className="w-9 h-9 rounded-xl bg-[#A82424]/12 text-[#A82424] dark:text-[#FF8E8E] flex items-center justify-center shrink-0">
                  <Award size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-[var(--text)] tabular-nums">
                    Памятные оттиски ({unlockedSealsCount}/{commemorativeSeals.length})
                  </span>
                  <span className="block text-xs text-[var(--text-muted)] leading-snug">
                    Тихие вехи вашей практики
                  </span>
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                triggerHaptic(6);
                onChangeFilter({ ...filter, onlyNeedsReview: !filter.onlyNeedsReview });
                setMenuSheetOpen(false);
              }}
              aria-pressed={filter.onlyNeedsReview}
              className={`w-full p-3 rounded-2xl border flex items-center gap-3 text-left transition-colors ${
                filter.onlyNeedsReview
                  ? 'bg-[#FFF8E6] dark:bg-[#2D2514] border-[#F5BC2D]/60'
                  : 'bg-[var(--surface)] border-[var(--divider)] hover:border-[var(--divider-strong)]'
              }`}
            >
              <span className="w-9 h-9 rounded-xl bg-[#F5BC2D] text-[#070102] flex items-center justify-center shrink-0">
                <Flag size={16} fill="currentColor" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-[var(--text)]">
                  Показать только «На разбор с учителем»
                </span>
                <span className="block text-xs text-[var(--text-muted)] leading-snug">
                  Листы, отмеченные флагом «На урок»
                </span>
              </span>
              {filter.onlyNeedsReview && (
                <Check size={16} className="text-[#070102] dark:text-[#F5BC2D] shrink-0" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Bottom Sheet: Фильтры */}
      {filterSheetOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 pt-safe sm:p-4"
          onClick={() => setFilterSheetOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Фильтры журнала"
        >
          <div
            className="w-full sm:max-w-lg max-h-[86dvh] flex flex-col bg-[var(--bg)] rounded-t-3xl sm:rounded-3xl border border-[var(--divider)] overflow-hidden sheet-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 pt-3 pb-3 border-b border-[var(--divider)] flex items-center justify-between shrink-0">
              <div>
                <div className="w-10 h-1 bg-[var(--surface-2)] rounded-full mx-auto mb-2 sm:hidden" />
                <h2 className="text-base font-semibold">Фильтры</h2>
              </div>
              <button
                type="button"
                onClick={() => setFilterSheetOpen(false)}
                aria-label="Закрыть фильтры"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-[var(--surface)] flex items-center justify-center"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-4 space-y-5">
              {/* Традиция */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-[var(--text-muted)]">Традиция</span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeFilter({ ...filter, traditions: [], masterIds: [], styleId: 'all' })
                    }
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                      filter.traditions.length === 0
                        ? 'bg-[#D93232] text-white'
                        : 'bg-[var(--surface)] text-[var(--text)]'
                    }`}
                  >
                    Все
                  </button>
                  {TRADITIONS_ORDER.map((t) => {
                    const active = filter.traditions.includes(t);
                    const meta = TRADITION_META[t];
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => toggleTradition(t)}
                        aria-pressed={active}
                        style={active ? { backgroundColor: meta.color, color: '#070102' } : undefined}
                        className={`min-h-[38px] pl-2 pr-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                          active ? '' : 'bg-[var(--surface)] text-[var(--text)]'
                        }`}
                      >
                        <TraditionFlowerBadge tradition={t} size={20} />
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Статус */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-[var(--text-muted)]">Статус</span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeFilter({
                        ...filter,
                        onlyNeedsReview: false,
                        onlyUnsorted: false,
                        onlyWithReference: false,
                      })
                    }
                    className={`min-h-[38px] px-2.5 rounded-xl text-xs font-semibold ${
                      !filter.onlyNeedsReview && !filter.onlyUnsorted && !filter.onlyWithReference
                        ? 'bg-[var(--text)] text-[var(--bg)]'
                        : 'bg-[var(--surface)] text-[var(--text)]'
                    }`}
                  >
                    Все
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeFilter({ ...filter, onlyNeedsReview: !filter.onlyNeedsReview })
                    }
                    aria-pressed={filter.onlyNeedsReview}
                    className={`min-h-[38px] px-2.5 rounded-xl text-xs font-semibold ${
                      filter.onlyNeedsReview
                        ? 'bg-[#F5BC2D] text-[#070102]'
                        : 'bg-[var(--surface)] text-[var(--text)]'
                    }`}
                  >
                    На урок
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeFilter({ ...filter, onlyUnsorted: !filter.onlyUnsorted })
                    }
                    aria-pressed={Boolean(filter.onlyUnsorted)}
                    className={`min-h-[38px] px-2.5 rounded-xl text-xs font-semibold ${
                      filter.onlyUnsorted
                        ? 'bg-[#D93232] text-white'
                        : 'bg-[var(--surface)] text-[var(--text)]'
                    }`}
                  >
                    Без метки
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeFilter({ ...filter, onlyWithReference: !filter.onlyWithReference })
                    }
                    aria-pressed={Boolean(filter.onlyWithReference)}
                    className={`min-h-[38px] px-2.5 rounded-xl text-xs font-semibold ${
                      filter.onlyWithReference
                        ? 'bg-[var(--text)] text-[var(--bg)]'
                        : 'bg-[var(--surface)] text-[var(--text)]'
                    }`}
                  >
                    С образцом
                  </button>
                </div>
              </div>

              {/* Мастер */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-muted)]">Мастер</span>
                  {filter.masterIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onChangeFilter({ ...filter, masterIds: [] })}
                      className="text-[11px] font-semibold text-[#FF4D4D]"
                    >
                      Сбросить ({filter.masterIds.length})
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {availableMasters.map((m) => {
                    const active = filter.masterIds.includes(m.id);
                    const mMeta = TRADITION_META[m.tradition];
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => toggleMaster(m.id)}
                        aria-pressed={active}
                        style={active ? { backgroundColor: mMeta.color, color: '#070102' } : undefined}
                        className={`min-h-[36px] px-3 rounded-xl text-xs transition-colors border ${
                          active
                            ? 'border-transparent font-semibold'
                            : 'bg-[var(--surface)] text-[var(--text)] border-[var(--divider)] font-medium'
                        }`}
                      >
                        {m.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Почерк + Памятник */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs font-semibold text-[var(--text-muted)]">Почерк</span>
                  <select
                    value={filter.styleId}
                    onChange={(e) => onChangeFilter({ ...filter, styleId: e.target.value })}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm text-[var(--text)]"
                  >
                    <option value="all">Все почерки</option>
                    {availableStyles.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.nativeName})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-semibold text-[var(--text-muted)]">
                    Памятник / иероглиф
                  </span>
                  <div className="relative">
                    <Search
                      size={15}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                    />
                    <input
                      type="search"
                      value={filter.monumentQuery}
                      onChange={(e) => onChangeFilter({ ...filter, monumentQuery: e.target.value })}
                      placeholder="Ланьтин, 永..."
                      className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm text-[var(--text)]"
                    />
                  </div>
                </label>
              </div>
            </div>

            <div className="px-4 sm:px-5 pt-3 pb-nav-safe border-t border-[var(--divider)] flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={clearFilters}
                disabled={activeFilterCount === 0}
                className="min-h-[44px] px-4 rounded-xl bg-[var(--surface)] text-xs font-semibold disabled:opacity-40"
              >
                Сбросить всё
              </button>
              <button
                type="button"
                onClick={() => setFilterSheetOpen(false)}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#D93232] text-white text-sm font-semibold tabular-nums"
              >
                Показать {filtered.length}{' '}
                {pluralize(filtered.length, 'запись', 'записи', 'записей')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Sheet: Памятные оттиски */}
      {sealsSheetOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 pt-safe sm:p-4"
          onClick={() => setSealsSheetOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Памятные оттиски"
        >
          <div
            className="w-full sm:max-w-2xl max-h-[85dvh] flex flex-col bg-[var(--bg)] rounded-t-3xl sm:rounded-3xl border border-[var(--divider)] overflow-hidden sheet-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 pt-3 pb-3 border-b border-[var(--divider)] flex items-center justify-between shrink-0">
              <h2 className="text-base font-semibold">Памятные оттиски</h2>
              <button
                type="button"
                onClick={() => setSealsSheetOpen(false)}
                aria-label="Закрыть памятные оттиски"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-[var(--surface)] flex items-center justify-center"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 pb-nav-safe">
              <CommemorativeSealsShelf seals={commemorativeSeals} defaultExpanded />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
