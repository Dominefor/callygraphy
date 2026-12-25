import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  CheckSquare,
  Film,
  Flag,
  Heart,
  Image as ImageIcon,
  LayoutGrid,
  ListChecks,
  Maximize2,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { getTraditionMetaOrNull, TRADITION_META, TRADITIONS_ORDER } from '../data/catalog';
import type {
  JournalEntry,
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
  formatMonthTitle,
  formatShortDateRu,
  getMonthKeys,
  groupEntriesByDate,
  isUnsortedEntry,
  pluralize,
} from '../utils/analytics';
import { isDemoEntry } from '../utils/demoDetector';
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
}: JournalViewProps) {
  const [viewMode, setViewMode] = useState<'calendar' | 'feed' | 'favorites'>('feed');
  const [compareCombined, setCompareCombined] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [selectedDayEntries, setSelectedDayEntries] = useState<{ date: string; list: JournalEntry[] } | null>(null);

  // Режим массового выбора и удаления записей прямо в Журнале
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const [deletingBatch, setDeletingBatch] = useState(false);
  const [confirmDeleteDemo, setConfirmDeleteDemo] = useState(false);
  const [deletingDemo, setDeletingDemo] = useState(false);
  const [triageOpen, setTriageOpen] = useState(false);
  const [exhibitionOpen, setExhibitionOpen] = useState(false);
  const [dailyNoteOpen, setDailyNoteOpen] = useState(false);
  const [feedNoteOffset, setFeedNoteOffset] = useState(0);

  const showAmbientNotes = settings ? shouldShowKindNote(settings, 'ambient') : true;
  const favNoteIds = settings?.kindNotesFavorites ?? [];
  const dailyNote = useMemo(() => getDailyKindNote(), []);
  const commemorativeSeals = useMemo(() => computeCommemorativeSeals(entries), [entries]);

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
    () => filterEntries(entries, effectiveFilter),
    [entries, effectiveFilter]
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
  const monthKeys = useMemo(() => getMonthKeys(filtered), [filtered]);

  const activeFilterCount =
    filter.traditions.length +
    filter.masterIds.length +
    (filter.styleId !== 'all' ? 1 : 0) +
    (filter.monumentQuery.trim() ? 1 : 0) +
    (filter.onlyNeedsReview ? 1 : 0) +
    (filter.onlyUnsorted ? 1 : 0);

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
      onlyFavorites: false,
      onlyNeedsReview: false,
      onlyUnsorted: false,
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
                  ? 'bg-[#FF4D4D] border-[#FF4D4D] text-white'
                  : 'bg-black/55 border-white/70 text-transparent'
              }`}
              aria-hidden="true"
            >
              <Check size={15} strokeWidth={3} />
            </span>
          )}

          {!selectMode && isCompareA && (
            <span className="absolute top-2.5 left-2.5 w-7 h-7 rounded-lg bg-[#FF4D4D] text-white text-xs font-bold flex items-center justify-center shadow-sm">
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
                <span className="w-7 h-7 rounded-full bg-[#FF4D4D] text-white flex items-center justify-center">
                  <Heart size={13} fill="currentColor" />
                </span>
              )}
              {entry.needsReview && (
                <span className="w-7 h-7 rounded-full bg-[#F5BC2D] text-[#070102] flex items-center justify-center">
                  <Flag size={13} fill="currentColor" />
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

          {onSelectForCompare && !selectMode && (
            <div className="pt-1 flex items-center justify-end">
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
                    ? 'bg-[#FF4D4D] text-white'
                    : 'bg-[var(--bg)] border border-[var(--divider)] text-[var(--text)] hover:border-[var(--divider-strong)]'
                }`}
              >
                <ArrowLeftRight size={13} />
                {isCompareA ? 'Выбран А · Снять' : compareCandidate ? 'Сравнить как Б' : 'Сравнить'}
              </button>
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
            const totalPhotos = dayList.reduce((s, e) => s + Math.max(1, e.photos.length), 0);
            const hasReview = dayList.some((e) => e.needsReview);
            const coverPhoto = hasEntries ? getCoverPhoto(dayList[0]) : undefined;
            const cover = coverPhoto?.mediaId;

            return (
              <button
                key={ymd}
                type="button"
                disabled={!hasEntries}
                onClick={() => {
                  if (dayList.length === 1) onOpenEntry(dayList[0]);
                  else setSelectedDayEntries({ date: ymd, list: dayList });
                }}
                aria-label={
                  hasEntries
                    ? `${formatDateRu(ymd)}: ${dayList.length} ${pluralize(dayList.length, 'запись', 'записи', 'записей')}`
                    : `${formatDateRu(ymd)}: нет записей`
                }
                className={`relative aspect-square rounded-xl overflow-hidden flex items-center justify-center tabular-nums text-xs font-medium transition-transform ${
                  hasEntries
                    ? 'bg-[var(--surface-2)] active:scale-95 ring-1 ring-[var(--divider-strong)]'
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
    <div className="space-y-5 pb-4 sm:pb-6">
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

      {/* Segmented switcher + review + filter + multi-select toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div
          className="w-full sm:w-auto grid grid-cols-3 gap-1 p-1 bg-[var(--surface)] rounded-xl"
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
              className={`min-h-[40px] px-2 sm:px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap text-center ${
                viewMode === t.id
                  ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {viewMode !== 'calendar' && filtered.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSelectMode((v) => !v);
                setSelectedIds([]);
                setConfirmBatchDelete(false);
              }}
              aria-pressed={selectMode}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                selectMode
                  ? 'bg-[#FF4D4D] text-white'
                  : 'bg-[var(--surface)] text-[var(--text)]'
              }`}
            >
              <CheckSquare size={14} />
              {selectMode ? 'Готово' : 'Выбрать'}
            </button>
          )}

          {unsortedEntries.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => onChangeFilter({ ...filter, onlyUnsorted: !filter.onlyUnsorted })}
                aria-pressed={Boolean(filter.onlyUnsorted)}
                className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors tabular-nums ${
                  filter.onlyUnsorted
                    ? 'bg-[#FF4D4D] text-white'
                    : 'bg-[var(--surface)] text-[var(--text)] border border-[var(--divider-strong)]'
                }`}
              >
                Не разобрано ({unsortedEntries.length})
              </button>
              <button
                type="button"
                onClick={() => setTriageOpen(true)}
                className="min-h-[40px] px-3 rounded-xl bg-[var(--text)] text-[var(--bg)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <ListChecks size={14} />
                Разобрать по одной
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onChangeFilter({ ...filter, onlyNeedsReview: !filter.onlyNeedsReview })}
            aria-pressed={filter.onlyNeedsReview}
            className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              filter.onlyNeedsReview
                ? 'bg-[#F5BC2D] text-[#070102]'
                : 'bg-[var(--surface)] text-[var(--text)]'
            }`}
          >
            <Flag size={14} />
            К разбору
          </button>

          {filtered.length > 0 && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(8);
                setExhibitionOpen(true);
              }}
              className="min-h-[40px] px-3 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Maximize2 size={14} />
              Выставка
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              showFilters || activeFilterCount > 0
                ? 'bg-[var(--text)] text-[var(--bg)]'
                : 'bg-[var(--surface)] text-[var(--text)]'
            }`}
          >
            Фильтр{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>
        </div>
      </div>

      {entries.length > 0 && !selectMode && (
        <CommemorativeSealsShelf seals={commemorativeSeals} />
      )}

      {/* Multi-select action bar */}
      {selectMode && viewMode !== 'calendar' && (
        <div className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider-strong)] flex flex-wrap items-center justify-between gap-2 text-xs">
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

          <div className="flex items-center gap-2">
            {selectedIds.length > 0 && !confirmBatchDelete && (
              <button
                type="button"
                onClick={() => setConfirmBatchDelete(true)}
                className="min-h-[36px] px-3 rounded-xl bg-[#C82E2E] text-white font-semibold inline-flex items-center gap-1.5"
              >
                <Trash2 size={14} />
                Удалить выбранные ({selectedIds.length})
              </button>
            )}
            {selectedIds.length > 0 && confirmBatchDelete && (
              <>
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
              </>
            )}
          </div>
        </div>
      )}

      {/* Quick tradition switcher rail */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        <button
          type="button"
          onClick={() => onChangeFilter({ ...filter, traditions: [], masterIds: [], styleId: 'all' })}
          className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
            filter.traditions.length === 0
              ? 'bg-[#FF4D4D] text-white'
              : 'bg-[var(--surface)] text-[var(--text)]'
          }`}
        >
          Все традиции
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
              className={`min-h-[40px] pl-2 pr-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                active ? '' : 'bg-[var(--surface)] text-[var(--text)]'
              }`}
            >
              <TraditionFlowerBadge tradition={t} size={22} />
              {meta.label}
            </button>
          );
        })}
      </div>

      {/* Quick master pills */}
      <div className="relative">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 pr-8 rail-fade-mask">
          <button
            type="button"
            onClick={() => onChangeFilter({ ...filter, masterIds: [] })}
            aria-pressed={filter.masterIds.length === 0}
            className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors border ${
              filter.masterIds.length === 0
                ? 'bg-[var(--text)] text-[var(--bg)] border-transparent'
                : 'bg-[var(--surface)] text-[var(--text)] border-transparent'
            }`}
          >
            Все мастера{filter.masterIds.length > 0 ? ` (${filter.masterIds.length})` : ''}
          </button>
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
                className={`min-h-[38px] px-3 rounded-xl text-xs whitespace-nowrap shrink-0 transition-colors border ${
                  active
                    ? 'border-transparent font-semibold'
                    : 'bg-[var(--bg)] text-[var(--text)] border-[var(--divider-strong)] hover:bg-[var(--surface)] font-medium'
                }`}
              >
                {m.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Expanded style + monument filter panel */}
      {showFilters && (
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] space-y-3 animate-fade">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs text-[var(--text-muted)]">Стиль / почерк</span>
              <select
                value={filter.styleId}
                onChange={(e) => onChangeFilter({ ...filter, styleId: e.target.value })}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-sm text-[var(--text)]"
              >
                <option value="all">Все стили</option>
                {availableStyles.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.nativeName})
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-xs text-[var(--text-muted)]">Памятник / иероглиф / заметка</span>
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="search"
                  value={filter.monumentQuery}
                  onChange={(e) => onChangeFilter({ ...filter, monumentQuery: e.target.value })}
                  placeholder="Поиск, например Ланьтин или 永"
                  className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-sm text-[var(--text)]"
                />
              </div>
            </label>
          </div>

          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={clearFilters}
              className="min-h-[38px] px-3 rounded-xl bg-[var(--bg)] text-xs font-medium inline-flex items-center gap-1.5"
            >
              <X size={14} />
              Сбросить все фильтры
            </button>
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
                  {singleMasterProgress.firstDate && singleMasterProgress.lastDate && (
                    <>
                      {' '}
                      · {formatShortDateRu(singleMasterProgress.firstDate)} —{' '}
                      {formatShortDateRu(singleMasterProgress.lastDate)}
                    </>
                  )}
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
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1 rail-fade-mask pr-6">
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
                className="min-h-[40px] px-3 rounded-xl bg-[#FF4D4D] text-white text-xs font-semibold"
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
      {entries.length === 0 ? (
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
            className="min-h-[48px] px-6 rounded-xl bg-[#FF4D4D] text-white text-sm font-semibold inline-flex items-center gap-2"
          >
            <Plus size={18} />
            Добавить первую работу
          </button>
        </div>
      ) : filtered.length === 0 ? (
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
                            ? 'bg-[#FF4D4D] text-white'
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
                                ? 'bg-[#FF4D4D] text-white'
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
                            ? 'bg-[#FF4D4D] text-white'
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
    </div>
  );
}
