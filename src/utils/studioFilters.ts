import type { JournalEntry, PhotoEditState, Tradition } from '../types/models';

export type StudioPeriodPreset =
  | 'thisMonth'
  | 'lastMonth'
  | '3months'
  | '6months'
  | 'thisYear'
  | 'all'
  | 'custom';

export type StudioFrameScope = 'covers' | 'allSheets';
export type StudioSortOrder = 'asc' | 'desc' | 'shuffle';

export type StudioSelectionPresetId =
  | 'onePerMonth'
  | 'onePerWeek'
  | 'milestones'
  | 'first4vsLast4'
  | 'last4'
  | 'last6'
  | 'last9'
  | 'all';

export interface StudioFilterState {
  period: StudioPeriodPreset;
  dateFrom: string; // YYYY-MM-DD
  dateTo: string; // YYYY-MM-DD
  tradition: Tradition | 'all';
  masterIds: string[]; // empty = all
  styleId: string | 'all';
  monument: string; // exact trimmed monument or '' = all
  onlyFavorites: boolean;
  onlyNeedsReview: boolean;
  onlyWithReference: boolean;
  scope: StudioFrameScope;
  sortOrder: StudioSortOrder;
}

export const DEFAULT_STUDIO_FILTER: StudioFilterState = {
  period: 'all',
  dateFrom: '',
  dateTo: '',
  tradition: 'all',
  masterIds: [],
  styleId: 'all',
  monument: '',
  onlyFavorites: false,
  onlyNeedsReview: false,
  onlyWithReference: false,
  scope: 'covers',
  sortOrder: 'asc',
};

export interface StudioFrameCandidate {
  /** Стабильный ключ выбора: `${entry.id}:${photo.id}` */
  key: string;
  entryId: string;
  photoId: string;
  mediaId: string;
  date: string;
  createdAt: number;
  tradition: Tradition | null;
  masterIds: string[];
  styleId: string;
  monument: string;
  favorite: boolean;
  needsReview: boolean;
  hasReference: boolean;
  sheetIndex: number;
  sheetCount: number;
  isCover: boolean;
  caption?: string;
  editState?: Partial<PhotoEditState>;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatYmd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function resolvePeriodRange(
  period: StudioPeriodPreset,
  customFrom: string,
  customTo: string,
  now: Date = new Date()
): { from: string; to: string } {
  const y = now.getFullYear();
  const m = now.getMonth(); // 0-11
  const todayStr = formatYmd(now);

  switch (period) {
    case 'thisMonth': {
      return { from: `${y}-${pad2(m + 1)}-01`, to: todayStr };
    }
    case 'lastMonth': {
      const firstLastMonth = new Date(y, m - 1, 1);
      const lastLastMonth = new Date(y, m, 0);
      return { from: formatYmd(firstLastMonth), to: formatYmd(lastLastMonth) };
    }
    case '3months': {
      const d = new Date(y, m - 3, now.getDate());
      return { from: formatYmd(d), to: todayStr };
    }
    case '6months': {
      const d = new Date(y, m - 6, now.getDate());
      return { from: formatYmd(d), to: todayStr };
    }
    case 'thisYear': {
      return { from: `${y}-01-01`, to: todayStr };
    }
    case 'custom': {
      return { from: customFrom.trim(), to: customTo.trim() };
    }
    case 'all':
    default:
      return { from: '', to: '' };
  }
}

export function getEntryCoverPhoto(entry: JournalEntry) {
  return entry.photos.find((p) => p.id === entry.coverPhotoId) ?? entry.photos[0];
}

/**
 * Формирует список кадров-кандидатов из записей журнала:
 * либо 1 обложка на запись ('covers'), либо все листы серий ('allSheets').
 */
export function buildFrameCandidates(
  entries: JournalEntry[],
  scope: StudioFrameScope = 'covers'
): StudioFrameCandidate[] {
  const out: StudioFrameCandidate[] = [];
  for (const entry of entries) {
    if (!entry.photos || entry.photos.length === 0) continue;
    const cover = getEntryCoverPhoto(entry);
    if (scope === 'covers') {
      if (!cover) continue;
      out.push({
        key: `${entry.id}:${cover.id}`,
        entryId: entry.id,
        photoId: cover.id,
        mediaId: cover.mediaId,
        date: entry.date,
        createdAt: entry.createdAt,
        tradition: entry.tradition,
        masterIds: entry.masterIds,
        styleId: entry.styleId,
        monument: entry.monument,
        favorite: entry.favorite,
        needsReview: entry.needsReview,
        hasReference: Boolean(entry.referencePhotoId),
        sheetIndex: Math.max(0, entry.photos.findIndex((p) => p.id === cover.id)),
        sheetCount: entry.photos.length,
        isCover: true,
        caption: cover.caption,
        editState: cover.editState,
      });
    } else {
      entry.photos.forEach((photo, idx) => {
        out.push({
          key: `${entry.id}:${photo.id}`,
          entryId: entry.id,
          photoId: photo.id,
          mediaId: photo.mediaId,
          date: entry.date,
          createdAt: entry.createdAt + idx,
          tradition: entry.tradition,
          masterIds: entry.masterIds,
          styleId: entry.styleId,
          monument: entry.monument,
          favorite: entry.favorite,
          needsReview: entry.needsReview,
          hasReference: Boolean(entry.referencePhotoId),
          sheetIndex: idx,
          sheetCount: entry.photos.length,
          isCover: photo.id === cover?.id,
          caption: photo.caption,
          editState: photo.editState,
        });
      });
    }
  }
  return out;
}

/**
 * Собирает отсортированный список уникальных памятников / иероглифов из дневника.
 */
export function extractUniqueMonuments(entries: JournalEntry[]): string[] {
  const counts = new Map<string, number>();
  for (const e of entries) {
    const val = (e.monument ?? '').trim();
    if (!val) continue;
    counts.set(val, (counts.get(val) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru'))
    .map(([name]) => name);
}

export function filterFrameCandidates(
  candidates: StudioFrameCandidate[],
  filter: StudioFilterState,
  now: Date = new Date()
): StudioFrameCandidate[] {
  const { from, to } = resolvePeriodRange(filter.period, filter.dateFrom, filter.dateTo, now);
  const monQuery = filter.monument.trim().toLowerCase();

  return candidates.filter((item) => {
    if (from && item.date < from) return false;
    if (to && item.date > to) return false;
    if (filter.tradition !== 'all' && item.tradition !== filter.tradition) return false;
    if (filter.masterIds.length > 0) {
      if (!item.masterIds.some((id) => filter.masterIds.includes(id))) return false;
    }
    if (filter.styleId !== 'all' && item.styleId !== filter.styleId) return false;
    if (monQuery && !item.monument.trim().toLowerCase().includes(monQuery)) return false;
    if (filter.onlyFavorites && !item.favorite) return false;
    if (filter.onlyNeedsReview && !item.needsReview) return false;
    if (filter.onlyWithReference && !item.hasReference) return false;
    return true;
  });
}

export function sortFrameCandidates(
  candidates: StudioFrameCandidate[],
  order: StudioSortOrder,
  rng: () => number = Math.random
): StudioFrameCandidate[] {
  const list = candidates.slice();
  if (order === 'asc') {
    return list.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.createdAt - b.createdAt ||
        a.sheetIndex - b.sheetIndex
    );
  }
  if (order === 'desc') {
    return list.sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        b.createdAt - a.createdAt ||
        a.sheetIndex - b.sheetIndex
    );
  }
  // Fisher-Yates shuffle
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** ISO week key YYYY-Www */
function getIsoWeekKey(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd.slice(0, 7);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((dt.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function pickPreferredBucketItem(
  prev: StudioFrameCandidate | undefined,
  cand: StudioFrameCandidate
): StudioFrameCandidate {
  if (!prev) return cand;
  if (cand.favorite && !prev.favorite) return cand;
  if (prev.favorite && !cand.favorite) return prev;
  if (cand.date > prev.date) return cand;
  if (cand.date === prev.date && cand.createdAt > prev.createdAt) return cand;
  return prev;
}

/**
 * Применяет один из быстрых пресетов отбора кадров поверх уже отфильтрованного пула.
 */
export function selectStudioPreset(
  filteredPool: StudioFrameCandidate[],
  preset: StudioSelectionPresetId,
  maxItems?: number
): StudioFrameCandidate[] {
  const asc = sortFrameCandidates(filteredPool, 'asc');
  if (asc.length === 0) return [];

  let result: StudioFrameCandidate[];

  switch (preset) {
    case 'all': {
      result = asc;
      break;
    }
    case 'onePerMonth': {
      const byMonth = new Map<string, StudioFrameCandidate>();
      for (const item of asc) {
        const key = item.date.slice(0, 7);
        byMonth.set(key, pickPreferredBucketItem(byMonth.get(key), item));
      }
      result = sortFrameCandidates(Array.from(byMonth.values()), 'asc');
      break;
    }
    case 'onePerWeek': {
      const byWeek = new Map<string, StudioFrameCandidate>();
      for (const item of asc) {
        const key = getIsoWeekKey(item.date);
        byWeek.set(key, pickPreferredBucketItem(byWeek.get(key), item));
      }
      result = sortFrameCandidates(Array.from(byWeek.values()), 'asc');
      break;
    }
    case 'milestones': {
      if (asc.length <= 3) {
        result = asc;
      } else {
        const mid = Math.floor((asc.length - 1) / 2);
        result = [asc[0], asc[mid], asc[asc.length - 1]];
      }
      break;
    }
    case 'first4vsLast4': {
      if (asc.length <= 8) {
        result = asc;
      } else {
        result = [...asc.slice(0, 4), ...asc.slice(-4)];
      }
      break;
    }
    case 'last4': {
      result = asc.slice(-4);
      break;
    }
    case 'last6': {
      result = asc.slice(-6);
      break;
    }
    case 'last9': {
      result = asc.slice(-9);
      break;
    }
    default:
      result = asc;
  }

  return typeof maxItems === 'number' && maxItems > 0 ? result.slice(0, maxItems) : result;
}

/**
 * Упорядочивает пару работ для сравнения так, чтобы более ранняя дата была слева (Было),
 * а более поздняя — справа (Стало).
 */
export function orderComparePairByDate<T extends { date: string; createdAt?: number }>(
  first: T,
  second: T
): [T, T] {
  const cmp = first.date.localeCompare(second.date);
  if (cmp < 0) return [first, second];
  if (cmp > 0) return [second, first];
  if ((first.createdAt ?? 0) <= (second.createdAt ?? 0)) return [first, second];
  return [second, first];
}
