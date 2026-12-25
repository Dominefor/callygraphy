import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Filter,
  RotateCcw,
  Shuffle,
  X,
} from 'lucide-react';
import { TRADITION_META, TRADITIONS_ORDER } from '../data/catalog';
import type { JournalEntry, MasterProfile, StyleProfile, Tradition } from '../types/models';
import { formatShortDateRu } from '../utils/analytics';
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

const PERIOD_CHIPS: Array<{ id: StudioPeriodPreset; label: string }> = [
  { id: 'thisMonth', label: 'Этот месяц' },
  { id: 'lastMonth', label: 'Прошлый месяц' },
  { id: '3months', label: '3 месяца' },
  { id: '6months', label: 'Полгода' },
  { id: 'thisYear', label: 'Этот год' },
  { id: 'all', label: 'Всё время' },
  { id: 'custom', label: 'Свои даты' },
];

const SELECTION_PRESETS: Array<{ id: StudioSelectionPresetId; label: string }> = [
  { id: 'onePerMonth', label: 'По 1 в месяц' },
  { id: 'onePerWeek', label: 'По 1 в неделю' },
  { id: 'milestones', label: 'Начало · середина · конец' },
  { id: 'first4vsLast4', label: 'Первые 4 vs Последние 4' },
  { id: 'last4', label: '4 последних' },
  { id: 'last6', label: '6 последних' },
  { id: 'last9', label: '9 последних' },
  { id: 'all', label: 'Выбрать все отфильтрованные' },
];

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

  const isSingleMode = Boolean(onPickSingle);

  const allCandidates = useMemo(
    () => buildFrameCandidates(entries, filter.scope),
    [entries, filter.scope]
  );

  const candidateByKey = useMemo(() => {
    const map = new Map<string, StudioFrameCandidate>();
    for (const c of allCandidates) map.set(c.key, c);
    return map;
  }, [allCandidates]);

  // На случай если ключ из selectedKeys пришёл из противоположного режима scope (covers <-> allSheets),
  // подстраховываемся картой всех листов.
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
    // Детерминированный LCG при shuffleSeed > 0, чтобы порядок не прыгал на каждый рендер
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

  const availableMasters = useMemo(
    () =>
      filter.tradition === 'all'
        ? masters
        : masters.filter((m) => m.tradition === filter.tradition),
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
    if (selectedKeys.includes(key)) {
      onChangeSelectedKeys(selectedKeys.filter((k) => k !== key));
    } else {
      onChangeSelectedKeys([...selectedKeys, key]);
    }
  };

  const applyPreset = (presetId: StudioSelectionPresetId) => {
    if (!onChangeSelectedKeys) return;
    const basePool =
      filter.sortOrder === 'shuffle' ? visibleGridItems : filteredUnsorted;
    const picked =
      presetId === 'all'
        ? sortFrameCandidates(basePool, filter.sortOrder === 'desc' ? 'desc' : 'asc')
        : selectStudioPreset(basePool, presetId);
    onChangeSelectedKeys(picked.map((p) => p.key));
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

  return (
    <div className="space-y-3.5">
      {/* 1. Период */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-muted)] inline-flex items-center gap-1.5">
            <Calendar size={13} />
            Период
          </span>
          {!isSingleMode && (
            <span className="text-xs font-semibold tabular-nums text-[var(--text)]">
              Выбрано: {selectedKeys.length} из {filteredUnsorted.length}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {PERIOD_CHIPS.map((p) => {
            const active = filter.period === p.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeFilter({ ...filter, period: p.id })}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#FF4D4D] text-white'
                    : 'bg-[var(--surface)] text-[var(--text)]'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {filter.period === 'custom' && (
          <div className="grid grid-cols-2 gap-2 pt-1">
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--text-muted)]">С даты</span>
              <input
                type="date"
                value={filter.dateFrom}
                onChange={(e) => onChangeFilter({ ...filter, dateFrom: e.target.value })}
                className="w-full min-h-[40px] px-2.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-xs tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--text-muted)]">По дату</span>
              <input
                type="date"
                value={filter.dateTo}
                onChange={(e) => onChangeFilter({ ...filter, dateTo: e.target.value })}
                className="w-full min-h-[40px] px-2.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-xs tabular-nums"
              />
            </label>
          </div>
        )}
      </div>

      {/* 2. Традиция, фильтры содержания и охват */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => {
              onChangeFilter({ ...filter, tradition: 'all', masterIds: [], styleId: 'all' });
              onTraditionChange?.('all');
            }}
            className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
              filter.tradition === 'all'
                ? 'bg-[var(--text)] text-[var(--bg)]'
                : 'bg-[var(--surface)] text-[var(--text)]'
            }`}
          >
            Все традиции
          </button>
          {TRADITIONS_ORDER.map((t) => {
            const active = filter.tradition === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => {
                  onChangeFilter({ ...filter, tradition: t, masterIds: [], styleId: 'all' });
                  onTraditionChange?.(t);
                }}
                style={active ? { backgroundColor: TRADITION_META[t].color, color: '#070102' } : undefined}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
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
            className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border ${
              filtersExpanded || activeExtraFiltersCount > 0
                ? 'bg-[#FF4D4D]/12 border-[#FF4D4D]/45 text-[#C82E2E] dark:text-[#FF8E8E]'
                : 'bg-[var(--surface)] border-transparent text-[var(--text)]'
            }`}
          >
            <Filter size={13} />
            Фильтры{activeExtraFiltersCount > 0 ? ` (${activeExtraFiltersCount})` : ''}
          </button>
        </div>

        {/* Мастера (быстрая полоса) */}
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {availableMasters.map((m) => {
            const active = filter.masterIds.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() =>
                  onChangeFilter({
                    ...filter,
                    masterIds: active
                      ? filter.masterIds.filter((x) => x !== m.id)
                      : [...filter.masterIds, m.id],
                  })
                }
                className={`min-h-[34px] px-2.5 rounded-lg text-xs whitespace-nowrap shrink-0 border ${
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

        {/* Расширенные фильтры (почерк, памятник, флаги, охват, порядок) */}
        {filtersExpanded && (
          <div className="p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] space-y-3 animate-fade">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-muted)]">Почерк / стиль</span>
                <select
                  value={filter.styleId}
                  onChange={(e) => onChangeFilter({ ...filter, styleId: e.target.value })}
                  className="w-full min-h-[40px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs"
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
                  className="w-full min-h-[40px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs"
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
                className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium ${
                  filter.onlyFavorites
                    ? 'bg-[#FF4D4D] text-white'
                    : 'bg-[var(--bg)] text-[var(--text)]'
                }`}
              >
                Только избранное
              </button>
              <button
                type="button"
                onClick={() => onChangeFilter({ ...filter, onlyNeedsReview: !filter.onlyNeedsReview })}
                className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium ${
                  filter.onlyNeedsReview
                    ? 'bg-[#F5BC2D] text-[#070102]'
                    : 'bg-[var(--bg)] text-[var(--text)]'
                }`}
              >
                К разбору
              </button>
              <button
                type="button"
                onClick={() => onChangeFilter({ ...filter, onlyWithReference: !filter.onlyWithReference })}
                className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium ${
                  filter.onlyWithReference
                    ? 'bg-[var(--text)] text-[var(--bg)]'
                    : 'bg-[var(--bg)] text-[var(--text)]'
                }`}
              >
                С образцом
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-[var(--divider)]">
              <div className="space-y-1">
                <span className="text-[11px] text-[var(--text-muted)]">Охват серий</span>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg)]">
                  <button
                    type="button"
                    onClick={() => onChangeFilter({ ...filter, scope: 'covers' })}
                    className={`min-h-[34px] rounded-lg text-xs font-semibold ${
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
                    className={`min-h-[34px] rounded-lg text-xs font-semibold ${
                      filter.scope === 'allSheets'
                        ? 'bg-[var(--text)] text-[var(--bg)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    Все листы серий
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] text-[var(--text-muted)]">Порядок</span>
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
                      className={`min-h-[34px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1 ${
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
            </div>

            <button
              type="button"
              onClick={() => {
                onChangeFilter(DEFAULT_STUDIO_FILTER);
                onTraditionChange?.('all');
              }}
              className="min-h-[34px] px-3 rounded-lg bg-[var(--bg)] border border-[var(--divider)] text-xs font-medium inline-flex items-center gap-1.5"
            >
              <RotateCcw size={12} />
              Сбросить фильтры
            </button>
          </div>
        )}
      </div>

      {/* 3. Пресеты в 1 тап (только для множественного выбора) */}
      {!isSingleMode && (
        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-[var(--text-muted)]">Быстрый отбор</span>
          <div className="flex flex-wrap gap-1.5">
            {SELECTION_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className="min-h-[34px] px-2.5 rounded-lg bg-[var(--surface)] hover:bg-[var(--surface-2)] border border-[var(--divider)] text-xs font-medium transition-colors"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 4. Фильм-лента выбранных кадров с перестановкой */}
      {!isSingleMode && selectedKeys.length > 0 && (
        <div className="p-2.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold tabular-nums">
              Порядок в результате ({selectedKeys.length})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowOnlySelected((v) => !v)}
                className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold ${
                  showOnlySelected
                    ? 'bg-[#FF4D4D] text-white'
                    : 'bg-[var(--bg)] border border-[var(--divider)] text-[var(--text)]'
                }`}
              >
                {showOnlySelected ? 'Показать все' : 'Только выбранные'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeSelectedKeys?.([]);
                  setShowOnlySelected(false);
                }}
                className="min-h-[30px] px-2.5 rounded-lg bg-[var(--bg)] border border-[var(--divider)] text-[11px] font-medium text-[var(--text-muted)]"
              >
                Снять все
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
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
                  className="shrink-0 w-20 rounded-xl bg-[var(--bg)] border border-[var(--divider)] p-1 space-y-1"
                >
                  <div className="relative w-full aspect-[4/5] rounded-lg overflow-hidden bg-[var(--surface-2)]">
                    <MediaImage
                      mediaId={cand.mediaId}
                      alt=""
                      compactError
                      lazy
                      className="w-full h-full"
                    />
                    <span className="absolute top-1 left-1 w-5 h-5 rounded-full bg-[#FF4D4D] text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-sm">
                      {idx + 1}
                    </span>
                    <button
                      type="button"
                      aria-label={`Убрать кадр ${idx + 1}`}
                      onClick={() => toggleKey(key)}
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center"
                    >
                      <X size={11} />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-0.5 text-[10px] tabular-nums text-[var(--text-muted)]">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSelected(idx, -1)}
                      aria-label="Сдвинуть влево"
                      className="w-6 h-6 rounded-md bg-[var(--surface)] disabled:opacity-30 flex items-center justify-center"
                    >
                      <ArrowLeft size={11} />
                    </button>
                    <span>{formatShortDateRu(cand.date).slice(0, 5)}</span>
                    <button
                      type="button"
                      disabled={idx === selectedKeys.length - 1}
                      onClick={() => moveSelected(idx, 1)}
                      aria-label="Сдвинуть вправо"
                      className="w-6 h-6 rounded-md bg-[var(--surface)] disabled:opacity-30 flex items-center justify-center"
                    >
                      <ArrowRight size={11} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 5. Визуальная 3-колоночная фотогалерея */}
      {visibleGridItems.length === 0 ? (
        <div className="py-8 px-4 rounded-2xl bg-[var(--surface)] text-center text-xs text-[var(--text-muted)] space-y-2">
          <div>По заданным фильтрам фотографий не найдено.</div>
          <button
            type="button"
            onClick={() => {
              setShowOnlySelected(false);
              onChangeFilter(DEFAULT_STUDIO_FILTER);
              onTraditionChange?.('all');
            }}
            className="min-h-[36px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] font-semibold text-[var(--text)]"
          >
            Сбросить фильтры
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-1.5 max-h-[380px] overflow-y-auto p-0.5">
          {visibleGridItems.map((item) => {
            const orderIdx = isSingleMode ? -1 : selectedKeys.indexOf(item.key);
            const isActive = isSingleMode ? singleSelectKey === item.key : orderIdx !== -1;

            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  if (onPickSingle) {
                    onPickSingle(item);
                  } else {
                    toggleKey(item.key);
                  }
                }}
                className={`relative aspect-[4/5] rounded-xl overflow-hidden border-2 transition-all bg-[var(--surface-2)] text-left ${
                  isActive
                    ? 'border-[#FF4D4D] ring-1 ring-[#FF4D4D]/40'
                    : 'border-transparent opacity-85 hover:opacity-100'
                }`}
              >
                <MediaImage
                  mediaId={item.mediaId}
                  alt={item.monument || formatShortDateRu(item.date)}
                  lazy
                  className="w-full h-full object-cover"
                />

                {!isSingleMode && isActive && (
                  <span className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-[#FF4D4D] text-white text-[11px] font-bold flex items-center justify-center tabular-nums shadow-md">
                    {orderIdx + 1}
                  </span>
                )}
                {isSingleMode && isActive && (
                  <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-[#FF4D4D] text-white text-[10px] font-bold shadow-md">
                    Выбрано
                  </span>
                )}

                <div className="absolute inset-x-0 bottom-0 px-1.5 py-1 bg-gradient-to-t from-black/75 via-black/45 to-transparent flex items-center justify-between gap-1 text-[10px] text-white tabular-nums">
                  <span className="font-semibold">{formatShortDateRu(item.date).slice(0, 8)}</span>
                  {item.sheetCount > 1 && (
                    <span className="px-1 rounded bg-black/55 font-medium">
                      {filter.scope === 'allSheets'
                        ? `#${item.sheetIndex + 1}`
                        : `${item.sheetCount}л`}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
