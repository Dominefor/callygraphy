import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Filter,
  Grid3x3,
  RotateCcw,
  Shuffle,
  X,
} from 'lucide-react';
import { TRADITION_META, TRADITIONS_ORDER } from '../data/catalog';
import { useBackStackEntry } from '../hooks/useBackStack';
import { useEdgeSwipeBack } from '../hooks/useEdgeSwipeBack';
import type { JournalEntry, MasterProfile, StyleProfile, Tradition } from '../types/models';
import { formatMonthTitle, formatShortDateRu, pluralize } from '../utils/analytics';
import {
  buildFrameCandidates,
  DEFAULT_STUDIO_FILTER,
  extractUniqueMonuments,
  filterFrameCandidates,
  selectStudioPreset,
  sortFrameCandidates,
  type StudioFilterState,
  type StudioFrameCandidate,
  type StudioPeriodPreset,
  type StudioSelectionPresetId,
  type StudioSortOrder,
} from '../utils/studioFilters';
import { MediaImage } from './MediaImage';
import { triggerHaptic } from '../utils/haptics';

const PERIOD_CHIPS: Array<{ id: StudioPeriodPreset; label: string }> = [
  { id: 'thisMonth', label: 'Этот месяц' },
  { id: 'lastMonth', label: 'Прошлый месяц' },
  { id: '3months', label: '3 месяца' },
  { id: '6months', label: 'Полгода' },
  { id: 'thisYear', label: 'Этот год' },
  { id: 'all', label: 'Всё время' },
  { id: 'custom', label: 'Свои даты' },
];

const SELECTION_PRESETS: Array<{ id: StudioSelectionPresetId; label: string; requested?: number }> = [
  { id: 'onePerMonth', label: 'По 1 в месяц' },
  { id: 'onePerWeek', label: 'По 1 в неделю' },
  { id: 'milestones', label: 'Начало · середина · конец', requested: 3 },
  { id: 'first4vsLast4', label: 'Первые 4 vs Последние 4', requested: 8 },
  { id: 'last4', label: '4 последних', requested: 4 },
  { id: 'last6', label: '6 последних', requested: 6 },
  { id: 'last9', label: '9 последних', requested: 9 },
  { id: 'all', label: 'Выбрать все отфильтрованные' },
];

const PAGE_SIZE = 30;
const MONTH_GROUP_THRESHOLD = 40;

export interface FramePickerGridProps {
  entries: JournalEntry[];
  masters: MasterProfile[];
  styles: StyleProfile[];
  filter: StudioFilterState;
  onChangeFilter: (next: StudioFilterState) => void;
  onTraditionChange?: (tradition: Tradition | 'all') => void;
  /** Режим множественного выбора (Коллаж и Анимация) */
  selectedKeys?: string[];
  onChangeSelectedKeys?: (next: string[]) => void;
  /** Режим одиночного выбора (модальная галерея Сравнения) */
  singleSelectKey?: string;
  onPickSingle?: (candidate: StudioFrameCandidate) => void;
  maxSelectionHint?: number;
}

export function FramePickerGrid({
  entries,
  masters,
  styles,
  filter,
  onChangeFilter,
  onTraditionChange,
  selectedKeys = [],
  onChangeSelectedKeys,
  singleSelectKey,
  onPickSingle,
}: FramePickerGridProps) {
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [showOnlySelected, setShowOnlySelected] = useState(false);
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [activePresetId, setActivePresetId] = useState<StudioSelectionPresetId | null>(null);
  const [presetToast, setPresetToast] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null);
  const [pickerSheetOpen, setPickerSheetOpen] = useState(false);
  const [renderedCount, setRenderedCount] = useState(PAGE_SIZE);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sheetPanelRef = useRef<HTMLDivElement | null>(null);

  const isSingleMode = Boolean(onPickSingle);

  useBackStackEntry(pickerSheetOpen, () => setPickerSheetOpen(false));
  useEdgeSwipeBack({
    enabled: pickerSheetOpen,
    onBack: () => setPickerSheetOpen(false),
    panelRef: sheetPanelRef,
  });

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = (text: string, tone: 'ok' | 'warn' = 'ok') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setPresetToast({ text, tone });
    toastTimerRef.current = setTimeout(() => setPresetToast(null), 3200);
  };

  const allCandidates = useMemo(
    () => buildFrameCandidates(entries, filter.scope),
    [entries, filter.scope]
  );

  const candidateByKey = useMemo(() => {
    const map = new Map<string, StudioFrameCandidate>();
    for (const c of allCandidates) map.set(c.key, c);
    return map;
  }, [allCandidates]);

  const allSheetsMap = useMemo(() => {
    if (filter.scope === 'allSheets') return candidateByKey;
    const map = new Map<string, StudioFrameCandidate>();
    for (const c of buildFrameCandidates(entries, 'allSheets')) {
      map.set(c.key, c);
    }
    return map;
  }, [entries, filter.scope, candidateByKey]);

  const uniqueMonuments = useMemo(() => extractUniqueMonuments(entries), [entries]);

  const filteredUnsorted = useMemo(
    () => filterFrameCandidates(allCandidates, filter),
    [allCandidates, filter]
  );

  const visibleGridItems = useMemo(() => {
    let s = (shuffleSeed + 1) * 9301 + 49297;
    const rng = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
    const sorted = sortFrameCandidates(filteredUnsorted, filter.sortOrder, rng);
    if (!isSingleMode && showOnlySelected) {
      const selSet = new Set(selectedKeys);
      return sorted.filter((item) => selSet.has(item.key));
    }
    return sorted;
  }, [filteredUnsorted, filter.sortOrder, shuffleSeed, isSingleMode, showOnlySelected, selectedKeys]);

  // Reset pagination when filter/order/sheet changes
  useEffect(() => {
    setRenderedCount(PAGE_SIZE);
  }, [
    filter.period,
    filter.dateFrom,
    filter.dateTo,
    filter.tradition,
    filter.masterIds,
    filter.styleId,
    filter.monument,
    filter.onlyFavorites,
    filter.onlyNeedsReview,
    filter.onlyWithReference,
    filter.scope,
    filter.sortOrder,
    showOnlySelected,
    pickerSheetOpen,
  ]);

  // IntersectionObserver pagination: loads +30 tiles at 300px before end
  const gridActive = isSingleMode || pickerSheetOpen;
  const hasMore = renderedCount < visibleGridItems.length;

  useEffect(() => {
    if (!gridActive || !hasMore) return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (obsEntries) => {
        if (obsEntries.some((entry) => entry.isIntersecting)) {
          setRenderedCount((prev) => Math.min(visibleGridItems.length, prev + PAGE_SIZE));
        }
      },
      {
        root: isSingleMode ? null : scrollContainerRef.current,
        rootMargin: '300px',
      }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [gridActive, hasMore, isSingleMode, visibleGridItems.length, renderedCount]);

  const paginatedItems = useMemo(
    () => visibleGridItems.slice(0, renderedCount),
    [visibleGridItems, renderedCount]
  );

  // Month quick-jump chips & grouping when > 40 photos
  const shouldGroupByMonth =
    visibleGridItems.length > MONTH_GROUP_THRESHOLD && filter.sortOrder !== 'shuffle';

  const allMonthKeys = useMemo(() => {
    if (!shouldGroupByMonth) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of visibleGridItems) {
      const ym = item.date.slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym) && !seen.has(ym)) {
        seen.add(ym);
        out.push(ym);
      }
    }
    return out;
  }, [shouldGroupByMonth, visibleGridItems]);

  const monthGroups = useMemo(() => {
    if (!shouldGroupByMonth) return [];
    const map = new Map<string, StudioFrameCandidate[]>();
    const order: string[] = [];
    for (const item of paginatedItems) {
      const ym = item.date.slice(0, 7);
      if (!map.has(ym)) {
        map.set(ym, []);
        order.push(ym);
      }
      map.get(ym)!.push(item);
    }
    return order.map((ym) => ({ ym, items: map.get(ym)! }));
  }, [shouldGroupByMonth, paginatedItems]);

  const handleJumpToMonth = (ym: string) => {
    const firstIdx = visibleGridItems.findIndex((item) => item.date.startsWith(ym));
    if (firstIdx < 0) return;
    // Ensure enough tiles are mounted so the target month is present in DOM
    const needed = Math.ceil((firstIdx + PAGE_SIZE) / PAGE_SIZE) * PAGE_SIZE;
    setRenderedCount((prev) => Math.max(prev, Math.min(visibleGridItems.length, needed)));
    window.setTimeout(() => {
      const el = document.getElementById(`studio-month-${ym}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const availableMasters = useMemo(
    () =>
      filter.tradition === 'all'
        ? masters
        : masters.filter((m) => m.tradition === filter.tradition || m.traditionUnspecified),
    [masters, filter.tradition]
  );

  const availableStyles = useMemo(
    () =>
      filter.tradition === 'all'
        ? styles
        : styles.filter((s) => s.tradition === filter.tradition),
    [styles, filter.tradition]
  );

  const activeExtraFiltersCount =
    (filter.tradition !== 'all' ? 1 : 0) +
    filter.masterIds.length +
    (filter.styleId !== 'all' ? 1 : 0) +
    (filter.monument ? 1 : 0) +
    (filter.onlyFavorites ? 1 : 0) +
    (filter.onlyNeedsReview ? 1 : 0) +
    (filter.onlyWithReference ? 1 : 0);

  const toggleKey = (key: string) => {
    if (!onChangeSelectedKeys) return;
    triggerHaptic(8);
    setActivePresetId(null);
    if (selectedKeys.includes(key)) {
      onChangeSelectedKeys(selectedKeys.filter((k) => k !== key));
    } else {
      onChangeSelectedKeys([...selectedKeys, key]);
    }
  };

  // Presets ALWAYS operate on ALL filtered items from DB, never just the paginated 30
  const applyPreset = (presetId: StudioSelectionPresetId) => {
    if (!onChangeSelectedKeys) return;
    const presetMeta = SELECTION_PRESETS.find((p) => p.id === presetId);
    const basePool =
      filter.sortOrder === 'shuffle' ? visibleGridItems : filteredUnsorted;

    if (basePool.length === 0) {
      setActivePresetId(null);
      showToast('Нет фото под текущие фильтры — сбросьте фильтр', 'warn');
      return;
    }

    const picked =
      presetId === 'all'
        ? sortFrameCandidates(basePool, filter.sortOrder === 'desc' ? 'desc' : 'asc')
        : selectStudioPreset(basePool, presetId);

    setActivePresetId(presetId);
    setShowOnlySelected(false);
    onChangeSelectedKeys(picked.map((p) => p.key));

    const noun = pluralize(picked.length, 'кадр', 'кадра', 'кадров');
    if (presetMeta?.requested && picked.length < presetMeta.requested) {
      showToast(`Выбрано ${picked.length} из доступных ${picked.length}`, 'ok');
    } else if (presetId === 'onePerMonth') {
      showToast(`Выбрано ${picked.length} ${noun} (по 1 в месяц)`, 'ok');
    } else if (presetId === 'onePerWeek') {
      showToast(`Выбрано ${picked.length} ${noun} (по 1 в неделю)`, 'ok');
    } else {
      showToast(`Выбрано: ${picked.length} ${noun}`, 'ok');
    }
  };

  const moveSelected = (idx: number, dir: -1 | 1) => {
    if (!onChangeSelectedKeys) return;
    const target = idx + dir;
    if (target < 0 || target >= selectedKeys.length) return;
    const next = [...selectedKeys];
    [next[idx], next[target]] = [next[target], next[idx]];
    onChangeSelectedKeys(next);
  };

  const handleDropReorder = (toIdx: number) => {
    if (dragIdx === null || dragIdx === toIdx || !onChangeSelectedKeys) return;
    const next = [...selectedKeys];
    const [moved] = next.splice(dragIdx, 1);
    next.splice(toIdx, 0, moved);
    onChangeSelectedKeys(next);
    setDragIdx(null);
  };

  const renderTile = (item: StudioFrameCandidate) => {
    const orderIdx = isSingleMode ? -1 : selectedKeys.indexOf(item.key);
    const isActive = isSingleMode ? singleSelectKey === item.key : orderIdx !== -1;

    return (
      <button
        key={item.key}
        type="button"
        aria-pressed={isActive}
        data-testid="frame-picker-tile"
        onClick={() => {
          if (onPickSingle) {
            onPickSingle(item);
          } else {
            toggleKey(item.key);
          }
        }}
        className={`relative aspect-square w-full shrink-0 rounded-xl overflow-hidden border-2 transition-colors bg-[var(--surface-2)] text-left ${
          isActive
            ? 'border-[#D93232] ring-1 ring-[#D93232]/40'
            : 'border-transparent hover:border-[var(--divider-strong)]'
        }`}
      >
        <MediaImage
          mediaId={item.mediaId}
          variant="thumb"
          alt={item.monument || formatShortDateRu(item.date)}
          overrideEditState={item.editState}
          lazy
          compactError
          className="absolute inset-0 w-full h-full object-cover"
        />

        {!isSingleMode && isActive && (
          <span className="absolute top-1.5 right-1.5 z-10 w-6 h-6 rounded-full bg-[#D93232] text-white text-[11px] font-bold flex items-center justify-center tabular-nums shadow-md">
            {orderIdx + 1}
          </span>
        )}
        {isSingleMode && isActive && (
          <span className="absolute top-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded-md bg-[#D93232] text-white text-[10px] font-bold shadow-md">
            Выбрано
          </span>
        )}

        <div className="absolute inset-x-0 bottom-0 z-10 px-1.5 py-1 bg-gradient-to-t from-black/80 via-black/45 to-transparent flex items-center justify-between gap-1 text-[10px] text-white tabular-nums">
          <span className="font-semibold truncate">
            {formatShortDateRu(item.date).slice(0, 8)}
          </span>
          {item.sheetCount > 1 && (
            <span className="px-1 rounded bg-black/55 font-medium shrink-0">
              {filter.scope === 'allSheets' ? `#${item.sheetIndex + 1}` : `${item.sheetCount}л`}
            </span>
          )}
        </div>
      </button>
    );
  };

  const renderPaginatedGrid = () => {
    if (visibleGridItems.length === 0) {
      return (
        <div className="py-10 px-4 rounded-2xl bg-[var(--surface)] text-center text-xs text-[var(--text-muted)] space-y-2.5">
          <div>По заданным фильтрам фотографий не найдено.</div>
          <button
            type="button"
            onClick={() => {
              setShowOnlySelected(false);
              setActivePresetId(null);
              onChangeFilter(DEFAULT_STUDIO_FILTER);
              onTraditionChange?.('all');
            }}
            className="min-h-[38px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] font-semibold text-[var(--text)]"
          >
            Сбросить фильтры
          </button>
        </div>
      );
    }

    return (
      <div className="pb-8 space-y-4" data-testid="frame-picker-grid">
        {shouldGroupByMonth ? (
          monthGroups.map((group) => (
            <section
              key={group.ym}
              id={`studio-month-${group.ym}`}
              className="space-y-2 scroll-mt-2"
            >
              <h3 className="sticky top-0 z-20 py-1.5 bg-[var(--bg)] text-xs font-semibold text-[var(--text)] border-b border-[var(--divider)]">
                {formatMonthTitle(group.ym)}
              </h3>
              <div className="grid grid-cols-3 gap-2 auto-rows-max">
                {group.items.map(renderTile)}
              </div>
            </section>
          ))
        ) : (
          <div className="grid grid-cols-3 gap-2 auto-rows-max">
            {paginatedItems.map(renderTile)}
          </div>
        )}

        {hasMore && (
          <div ref={sentinelRef} className="pt-2 flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setRenderedCount((prev) => Math.min(visibleGridItems.length, prev + PAGE_SIZE))
              }
              data-testid="frame-picker-load-more"
              className="min-h-[38px] px-4 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-xs font-semibold text-[var(--text)] tabular-nums"
            >
              Показать ещё ({visibleGridItems.length - renderedCount})
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderFiltersBlock = () => (
    <div className="space-y-2.5">
      {/* Период */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5" data-hscroll="true">
        {PERIOD_CHIPS.map((p) => {
          const active = filter.period === p.id;
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setActivePresetId(null);
                onChangeFilter({ ...filter, period: p.id });
              }}
              className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                active ? 'bg-[#D93232] text-white' : 'bg-[var(--surface)] text-[var(--text)]'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {filter.period === 'custom' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-[11px] text-[var(--text-muted)]">С даты</span>
            <input
              type="date"
              value={filter.dateFrom}
              onChange={(e) => onChangeFilter({ ...filter, dateFrom: e.target.value })}
              className="w-full min-h-[38px] px-2.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-xs tabular-nums"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-[var(--text-muted)]">По дату</span>
            <input
              type="date"
              value={filter.dateTo}
              onChange={(e) => onChangeFilter({ ...filter, dateTo: e.target.value })}
              className="w-full min-h-[38px] px-2.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-xs tabular-nums"
            />
          </label>
        </div>
      )}

      {/* Традиция + кнопка расширенных фильтров */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5" data-hscroll="true">
        <button
          type="button"
          onClick={() => {
            setActivePresetId(null);
            onChangeFilter({ ...filter, tradition: 'all', masterIds: [], styleId: 'all' });
            onTraditionChange?.('all');
          }}
          className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
            filter.tradition === 'all'
              ? 'bg-[var(--text)] text-[var(--bg)]'
              : 'bg-[var(--surface)] text-[var(--text)]'
          }`}
        >
          Все
        </button>
        {TRADITIONS_ORDER.map((t) => {
          const active = filter.tradition === t;
          return (
            <button
              key={t}
              type="button"
              onClick={() => {
                setActivePresetId(null);
                onChangeFilter({ ...filter, tradition: t, masterIds: [], styleId: 'all' });
                onTraditionChange?.(t);
              }}
              style={active ? { backgroundColor: TRADITION_META[t].color, color: '#070102' } : undefined}
              className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                active ? '' : 'bg-[var(--surface)] text-[var(--text)]'
              }`}
            >
              {TRADITION_META[t].label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setFiltersExpanded((v) => !v)}
          aria-expanded={filtersExpanded}
          className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border ${
            filtersExpanded || activeExtraFiltersCount > 0
              ? 'bg-[#D93232]/10 border-[#D93232]/40 text-[#C82E2E] dark:text-[#FF8E8E]'
              : 'bg-[var(--surface)] border-transparent text-[var(--text)]'
          }`}
        >
          <Filter size={13} />
          Фильтры{activeExtraFiltersCount > 0 ? ` (${activeExtraFiltersCount})` : ''}
        </button>
      </div>

      {/* Мастера (быстрая полоса) */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5" data-hscroll="true">
        {availableMasters.map((m) => {
          const active = filter.masterIds.includes(m.id);
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setActivePresetId(null);
                onChangeFilter({
                  ...filter,
                  masterIds: active
                    ? filter.masterIds.filter((x) => x !== m.id)
                    : [...filter.masterIds, m.id],
                });
              }}
              className={`min-h-[32px] px-2.5 rounded-lg text-xs whitespace-nowrap shrink-0 border ${
                active
                  ? 'bg-[var(--text)] text-[var(--bg)] border-transparent font-semibold'
                  : 'bg-[var(--bg)] border-[var(--divider-strong)] text-[var(--text-muted)]'
              }`}
            >
              {m.name}
            </button>
          );
        })}
      </div>

      {/* Расширенные фильтры */}
      {filtersExpanded && (
        <div className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--text-muted)]">Почерк / стиль</span>
              <select
                value={filter.styleId}
                onChange={(e) => onChangeFilter({ ...filter, styleId: e.target.value })}
                className="w-full min-h-[38px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs"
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
              <span className="text-[11px] text-[var(--text-muted)]">Памятник / иероглиф</span>
              <select
                value={filter.monument}
                onChange={(e) => onChangeFilter({ ...filter, monument: e.target.value })}
                className="w-full min-h-[38px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs"
              >
                <option value="">Все памятники ({uniqueMonuments.length})</option>
                {uniqueMonuments.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onChangeFilter({ ...filter, onlyFavorites: !filter.onlyFavorites })}
              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium ${
                filter.onlyFavorites
                  ? 'bg-[#D93232] text-white'
                  : 'bg-[var(--bg)] text-[var(--text)]'
              }`}
            >
              Только избранное
            </button>
            <button
              type="button"
              onClick={() => onChangeFilter({ ...filter, onlyNeedsReview: !filter.onlyNeedsReview })}
              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium ${
                filter.onlyNeedsReview
                  ? 'bg-[#F5BC2D] text-[#070102]'
                  : 'bg-[var(--bg)] text-[var(--text)]'
              }`}
            >
              На урок
            </button>
            <button
              type="button"
              onClick={() => onChangeFilter({ ...filter, onlyWithReference: !filter.onlyWithReference })}
              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium ${
                filter.onlyWithReference
                  ? 'bg-[var(--text)] text-[var(--bg)]'
                  : 'bg-[var(--bg)] text-[var(--text)]'
              }`}
            >
              С образцом
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-[var(--divider)]">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg)]">
              <button
                type="button"
                onClick={() => onChangeFilter({ ...filter, scope: 'covers' })}
                className={`min-h-[32px] rounded-lg text-xs font-semibold ${
                  filter.scope === 'covers'
                    ? 'bg-[var(--text)] text-[var(--bg)]'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                Обложки дней
              </button>
              <button
                type="button"
                onClick={() => onChangeFilter({ ...filter, scope: 'allSheets' })}
                className={`min-h-[32px] rounded-lg text-xs font-semibold ${
                  filter.scope === 'allSheets'
                    ? 'bg-[var(--text)] text-[var(--bg)]'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                Все листы
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg)]">
              {(
                [
                  { id: 'asc', label: 'Старые ↑' },
                  { id: 'desc', label: 'Новые ↓' },
                  { id: 'shuffle', label: 'Микс' },
                ] as Array<{ id: StudioSortOrder; label: string }>
              ).map((ord) => (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => {
                    if (ord.id === 'shuffle') setShuffleSeed((n) => n + 1);
                    onChangeFilter({ ...filter, sortOrder: ord.id });
                  }}
                  className={`min-h-[32px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1 ${
                    filter.sortOrder === ord.id
                      ? 'bg-[var(--text)] text-[var(--bg)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {ord.id === 'shuffle' && <Shuffle size={11} />}
                  {ord.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setActivePresetId(null);
              onChangeFilter(DEFAULT_STUDIO_FILTER);
              onTraditionChange?.('all');
            }}
            className="min-h-[32px] px-3 rounded-lg bg-[var(--bg)] border border-[var(--divider)] text-xs font-medium inline-flex items-center gap-1.5"
          >
            <RotateCcw size={12} />
            Сбросить фильтры
          </button>
        </div>
      )}

      {/* Быстрый переход по месяцам, если > 40 фото */}
      {allMonthKeys.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5" data-hscroll="true">
          <Calendar size={12} className="text-[var(--text-muted)] shrink-0" />
          {allMonthKeys.map((ym) => (
            <button
              key={ym}
              type="button"
              onClick={() => handleJumpToMonth(ym)}
              className="min-h-[28px] px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--divider)] text-[11px] font-medium whitespace-nowrap shrink-0 tabular-nums"
            >
              {formatMonthTitle(ym)}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  // Режим одиночного выбора (внутри модалки Сравнения): единый скролл родителя без вложенных overflow
  if (isSingleMode) {
    return (
      <div className="space-y-3" data-no-swipe-back="true">
        {renderFiltersBlock()}
        {renderPaginatedGrid()}
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* 1. Пресеты быстрого отбора (работают по ВСЕМ фото из базы!) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-muted)]">Быстрый отбор</span>
          <span
            data-testid="studio-selected-count"
            className="px-2.5 py-0.5 rounded-lg bg-[#070102] text-white dark:bg-[#D93232] dark:text-white text-[11px] font-semibold tabular-nums"
          >
            Выбрано: {selectedKeys.length} {pluralize(selectedKeys.length, 'кадр', 'кадра', 'кадров')}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SELECTION_PRESETS.map((p) => {
            const isPresetActive = activePresetId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={isPresetActive}
                onClick={() => applyPreset(p.id)}
                className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-semibold transition-colors ${
                  isPresetActive
                    ? 'bg-[#070102] border-[#070102] text-white dark:bg-[#D93232] dark:border-[#D93232] dark:text-white shadow-sm'
                    : 'bg-[var(--surface)] hover:bg-[var(--surface-2)] border-[var(--divider)] text-[var(--text)]'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
        {presetToast && (
          <div
            role="status"
            data-testid="preset-feedback-toast"
            className={`px-3 py-2 rounded-xl text-xs font-semibold animate-fade ${
              presetToast.tone === 'warn'
                ? 'bg-[#FFF3CD] text-[#7D5300] dark:bg-[#3A2B14] dark:text-[#F8D46E]'
                : 'bg-[#070102] text-white dark:bg-[#D93232] dark:text-white'
            }`}
          >
            {presetToast.text}
          </div>
        )}
      </div>

      {/* 2. Компактная горизонтальная лента выбранных кадров (w-16 h-16 shrink-0, порядок и ×) */}
      {selectedKeys.length > 0 && (
        <div className="p-2.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold tabular-nums">
              Порядок в результате ({selectedKeys.length})
            </span>
            <button
              type="button"
              onClick={() => {
                setActivePresetId(null);
                onChangeSelectedKeys?.([]);
                setShowOnlySelected(false);
              }}
              className="min-h-[30px] px-2.5 rounded-lg bg-[var(--bg)] border border-[var(--divider)] text-[11px] font-medium text-[var(--text-muted)]"
            >
              Снять все
            </button>
          </div>

          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1" data-hscroll="true">
            {selectedKeys.map((key, idx) => {
              const cand = allSheetsMap.get(key) ?? candidateByKey.get(key);
              if (!cand) return null;
              return (
                <div
                  key={key}
                  draggable
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleDropReorder(idx)}
                  className="shrink-0 w-[76px] rounded-xl bg-[var(--bg)] border border-[var(--divider)] p-1 space-y-1"
                >
                  <div className="relative w-16 h-16 mx-auto shrink-0 rounded-lg overflow-hidden bg-[var(--surface-2)]">
                    <MediaImage
                      mediaId={cand.mediaId}
                      variant="thumb"
                      alt=""
                      overrideEditState={cand.editState}
                      compactError
                      lazy
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                    <span className="absolute top-0.5 left-0.5 z-10 w-4 h-4 rounded-full bg-[#D93232] text-white text-[9px] font-bold flex items-center justify-center tabular-nums shadow-sm">
                      {idx + 1}
                    </span>
                    <button
                      type="button"
                      aria-label={`Убрать кадр ${idx + 1}`}
                      onClick={() => toggleKey(key)}
                      className="absolute top-0.5 right-0.5 z-10 w-4 h-4 rounded-full bg-black/75 text-white flex items-center justify-center"
                    >
                      <X size={10} />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-0.5 text-[10px] tabular-nums text-[var(--text-muted)]">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSelected(idx, -1)}
                      aria-label="Сдвинуть влево"
                      className="w-7 h-5 rounded bg-[var(--surface)] disabled:opacity-30 flex items-center justify-center"
                    >
                      <ArrowLeft size={10} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === selectedKeys.length - 1}
                      onClick={() => moveSelected(idx, 1)}
                      aria-label="Сдвинуть вправо"
                      className="w-7 h-5 rounded bg-[var(--surface)] disabled:opacity-30 flex items-center justify-center"
                    >
                      <ArrowRight size={10} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. Заметная кнопка открытия полноэкранной шторки — БЕЗ вложенного скролла под sticky-превью! */}
      <button
        type="button"
        onClick={() => setPickerSheetOpen(true)}
        data-testid="open-frame-picker-sheet-btn"
        className="w-full min-h-[48px] px-4 rounded-xl bg-[var(--surface)] border border-[var(--divider-strong)] hover:bg-[var(--surface-2)] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
      >
        <Grid3x3 size={17} className="text-[var(--yume-red-text)] shrink-0" />
        <span className="tabular-nums">Выбрать кадры из архива ({filteredUnsorted.length})</span>
      </button>

      {/* Полноэкранная шторка h-[92dvh] с ЕДИНСТВЕННЫМ скролл-контейнером и непрозрачным футером */}
      {pickerSheetOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/55 flex items-end sm:items-center justify-center p-0 pt-safe sm:p-4"
          onClick={() => setPickerSheetOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Выбрать кадры из архива"
          data-testid="frame-picker-sheet"
        >
          <div
            ref={sheetPanelRef}
            className="w-full sm:max-w-2xl h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-[var(--bg)] text-[var(--text)] flex flex-col overflow-x-clip shadow-2xl sheet-enter"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Компактный header (за него можно свайпнуть назад) */}
            <div
              data-swipe-back-header="true"
              className="px-4 pt-3 pb-2.5 border-b border-[var(--divider)] shrink-0 space-y-2.5 bg-[var(--bg)] rounded-t-3xl sm:rounded-t-3xl"
            >
              <div className="w-10 h-1 bg-[var(--surface-2)] rounded-full mx-auto sm:hidden" />
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold truncate">Выбрать кадры из архива</h2>
                  <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    Показано {Math.min(renderedCount, visibleGridItems.length)} из {visibleGridItems.length}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {selectedKeys.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowOnlySelected((v) => !v)}
                      className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold ${
                        showOnlySelected
                          ? 'bg-[#D93232] text-white'
                          : 'bg-[var(--surface)] text-[var(--text)]'
                      }`}
                    >
                      {showOnlySelected ? 'Все' : 'Выбранные'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPickerSheetOpen(false)}
                    aria-label="Закрыть выбор кадров"
                    className="min-w-[36px] min-h-[36px] rounded-xl bg-[var(--surface)] flex items-center justify-center"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {renderFiltersBlock()}
            </div>

            {/* ЕДИНСТВЕННЫЙ скролл-контейнер; useEdgeSwipeBack НЕ перехватывает вертикальный скролл */}
            <div
              ref={scrollContainerRef}
              data-no-swipe-back="true"
              data-testid="frame-picker-scroll"
              className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-3 sm:px-4 pt-3"
            >
              {renderPaginatedGrid()}
            </div>

            {/* Фиксированный непрозрачный футер — последний ряд НИКОГДА не режется и не перекрывается */}
            <div
              data-testid="frame-picker-footer"
              className="shrink-0 bg-[var(--bg)] border-t border-[var(--divider)] px-4 pt-3 pb-nav-safe sm:pb-4 flex items-center justify-between gap-3 sm:rounded-b-3xl"
            >
              <span className="text-sm font-semibold tabular-nums text-[var(--text)]">
                Выбрано: {selectedKeys.length}
              </span>
              <button
                type="button"
                onClick={() => setPickerSheetOpen(false)}
                data-testid="frame-picker-done-btn"
                className="min-h-[44px] px-6 rounded-xl bg-[#D93232] text-white text-sm font-semibold"
              >
                Выбрано: {selectedKeys.length} · Готово
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
