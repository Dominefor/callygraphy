import type { JournalEntry, MasterProfile, StyleProfile, Tradition } from '../types/models';

export interface EntryFilter {
  traditions: Tradition[]; // empty = all
  masterIds: string[]; // empty = all
  styleId: string | 'all';
  monumentQuery: string;
  searchQuery?: string;
  onlyFavorites: boolean;
  onlyNeedsReview: boolean;
  onlyUnsorted?: boolean;
  onlyWithReference?: boolean;
}

export const EMPTY_FILTER: EntryFilter = {
  traditions: [],
  masterIds: [],
  styleId: 'all',
  monumentQuery: '',
  searchQuery: '',
  onlyFavorites: false,
  onlyNeedsReview: false,
  onlyUnsorted: false,
  onlyWithReference: false,
};

export function isUnsortedEntry(entry: Pick<JournalEntry, 'tradition' | 'masterIds'>): boolean {
  return entry.tradition === null || entry.masterIds.length === 0;
}

export function getActiveTraditionTheme(traditions: Tradition[]): Tradition | 'all' {
  return traditions.length === 1 ? traditions[0] : 'all';
}

export function matchesJournalSearch(
  entry: JournalEntry,
  rawQuery: string,
  masters: MasterProfile[] = [],
  styles: StyleProfile[] = []
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  const masterParts = entry.masterIds
    .map((id) => masters.find((m) => m.id === id))
    .filter((m): m is MasterProfile => Boolean(m))
    .flatMap((m) => [m.name, m.nativeName]);

  const styleObj = styles.find((s) => s.id === entry.styleId);
  const styleParts = styleObj ? [styleObj.name, styleObj.nativeName] : [];

  const dateParts = entry.date
    ? [entry.date, formatShortDateRu(entry.date), formatDateRu(entry.date)]
    : [];

  const hay = [
    entry.monument,
    entry.note,
    entry.materials?.paper ?? '',
    entry.materials?.brush ?? '',
    entry.materials?.ink ?? '',
    ...masterParts,
    ...styleParts,
    ...dateParts,
  ]
    .join(' ')
    .toLowerCase();

  return hay.includes(q);
}

export function filterEntries(
  entries: JournalEntry[],
  filter: EntryFilter,
  ctx?: { masters?: MasterProfile[]; styles?: StyleProfile[] }
): JournalEntry[] {
  const q = filter.monumentQuery.trim().toLowerCase();
  const searchQ = (filter.searchQuery ?? '').trim();
  return entries.filter((entry) => {
    if (filter.onlyFavorites && !entry.favorite) return false;
    if (filter.onlyNeedsReview && !entry.needsReview) return false;
    if (filter.onlyUnsorted && !isUnsortedEntry(entry)) return false;
    if (filter.onlyWithReference && !entry.referencePhotoId) return false;
    if (filter.traditions.length > 0) {
      if (entry.tradition === null || !filter.traditions.includes(entry.tradition)) {
        return false;
      }
    }
    if (filter.masterIds.length > 0) {
      const hasMatch = entry.masterIds.some((id) => filter.masterIds.includes(id));
      if (!hasMatch) return false;
    }
    if (filter.styleId !== 'all' && entry.styleId !== filter.styleId) return false;
    if (q) {
      const hay = `${entry.monument} ${entry.note}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (searchQ && !matchesJournalSearch(entry, searchQ, ctx?.masters, ctx?.styles)) {
      return false;
    }
    return true;
  });
}

export interface MasterProgressSummary {
  masterId: string;
  entryCount: number;
  photoCount: number;
  firstDate: string | null;
  lastDate: string | null;
  styleBreakdown: Array<{ styleId: string; styleName: string; count: number; percent: number }>;
  chronologicalEntries: JournalEntry[];
}

export function computeMasterProgress(
  entries: JournalEntry[],
  masterId: string,
  styles: StyleProfile[]
): MasterProgressSummary {
  const matched = entries
    .filter((e) => e.masterIds.includes(masterId))
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);

  const photoCount = matched.reduce((sum, e) => sum + Math.max(1, e.photos.length), 0);
  const firstDate = matched.length > 0 ? matched[0].date : null;
  const lastDate = matched.length > 0 ? matched[matched.length - 1].date : null;

  const counts = new Map<string, number>();
  for (const e of matched) {
    if (e.styleId) {
      counts.set(e.styleId, (counts.get(e.styleId) ?? 0) + 1);
    }
  }

  const total = matched.length || 1;
  const styleBreakdown = Array.from(counts.entries())
    .map(([styleId, count]) => ({
      styleId,
      styleName: styles.find((s) => s.id === styleId)?.name ?? 'Свободный стиль',
      count,
      percent: Math.round((count / total) * 100),
    }))
    .sort((a, b) => b.count - a.count);

  return {
    masterId,
    entryCount: matched.length,
    photoCount,
    firstDate,
    lastDate,
    styleBreakdown,
    chronologicalEntries: matched,
  };
}

export function groupEntriesByDate(entries: JournalEntry[]): Map<string, JournalEntry[]> {
  const map = new Map<string, JournalEntry[]>();
  for (const e of entries) {
    const arr = map.get(e.date);
    if (arr) {
      arr.push(e);
    } else {
      map.set(e.date, [e]);
    }
  }
  return map;
}

export function getMonthKeys(entries: JournalEntry[]): string[] {
  const set = new Set<string>();
  const now = new Date();
  const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  set.add(currentKey);
  for (const e of entries) {
    if (e.date.length >= 7) {
      set.add(e.date.slice(0, 7));
    }
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

const RU_MONTHS = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
];

const RU_MONTHS_GEN = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
];

export function formatMonthTitle(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return ym;
  return `${RU_MONTHS[m - 1]} ${y}`;
}

export function formatDateRu(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return ymd;
  return `${d} ${RU_MONTHS_GEN[m - 1]} ${y}`;
}

export function formatShortDateRu(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return ymd;
  return `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.${y}`;
}

export function formatMasterDateRange(
  firstDate: string | null,
  lastDate: string | null
): string {
  if (!firstDate && !lastDate) return '';
  if (firstDate && lastDate) {
    if (firstDate === lastDate) return formatShortDateRu(firstDate);
    return `${formatShortDateRu(firstDate)} — ${formatShortDateRu(lastDate)}`;
  }
  return formatShortDateRu((firstDate ?? lastDate)!);
}

export function selectPresetEntries(
  entries: JournalEntry[],
  preset: 'best4' | 'onePerMonth' | 'covers' | 'all'
): JournalEntry[] {
  const sorted = entries.slice().sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
  if (preset === 'all' || preset === 'covers') return sorted;
  if (preset === 'best4') {
    const favs = sorted.filter((e) => e.favorite);
    const pool = favs.length >= 2 ? favs : sorted;
    if (pool.length <= 4) return pool;
    // Evenly sampled 4 works from earliest to latest
    return [0, 1, 2, 3].map((i) => pool[Math.round((i * (pool.length - 1)) / 3)]);
  }
  // onePerMonth: pick favorite or latest entry per YYYY-MM
  const byMonth = new Map<string, JournalEntry>();
  for (const e of sorted) {
    const key = e.date.slice(0, 7);
    const prev = byMonth.get(key);
    if (!prev || (!prev.favorite && e.favorite) || (prev.favorite === e.favorite && e.date >= prev.date)) {
      byMonth.set(key, e);
    }
  }
  return Array.from(byMonth.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} ГБ`;
}

export function pluralize(n: number, one: string, few: string, many: string): string {
  const mod10 = Math.abs(n) % 10;
  const mod100 = Math.abs(n) % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export function getCollageAspectSize(format: '1:1' | '4:5' | '9:16' | '16:9', base = 1080): { w: number; h: number } {
  switch (format) {
    case '1:1':
      return { w: base, h: base };
    case '4:5':
      return { w: base, h: Math.round((base * 5) / 4) };
    case '9:16':
      return { w: base, h: Math.round((base * 16) / 9) };
    case '16:9':
      return { w: Math.round((base * 16) / 9), h: base };
  }
}

export interface GridCell {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function computeCollageLayout(
  count: number,
  format: '1:1' | '4:5' | '9:16' | '16:9',
  variant: 0 | 1 = 0
): GridCell[] {
  const n = Math.max(1, count);
  if (n === 1) return [{ x: 0, y: 0, w: 1, h: 1 }];
  if (n === 2) {
    const vertical = format === '9:16' || format === '4:5' ? variant === 0 : variant === 1;
    return vertical
      ? [
          { x: 0, y: 0, w: 1, h: 0.5 },
          { x: 0, y: 0.5, w: 1, h: 0.5 },
        ]
      : [
          { x: 0, y: 0, w: 0.5, h: 1 },
          { x: 0.5, y: 0, w: 0.5, h: 1 },
        ];
  }
  if (n === 3) {
    if (format === '16:9') {
      return variant === 0
        ? [
            { x: 0, y: 0, w: 1 / 3, h: 1 },
            { x: 1 / 3, y: 0, w: 1 / 3, h: 1 },
            { x: 2 / 3, y: 0, w: 1 / 3, h: 1 },
          ]
        : [
            { x: 0, y: 0, w: 0.58, h: 1 },
            { x: 0.58, y: 0, w: 0.42, h: 0.5 },
            { x: 0.58, y: 0.5, w: 0.42, h: 0.5 },
          ];
    }
    return variant === 0
      ? [
          { x: 0, y: 0, w: 1, h: 0.55 },
          { x: 0, y: 0.55, w: 0.5, h: 0.45 },
          { x: 0.5, y: 0.55, w: 0.5, h: 0.45 },
        ]
      : [
          { x: 0, y: 0, w: 1, h: 1 / 3 },
          { x: 0, y: 1 / 3, w: 1, h: 1 / 3 },
          { x: 0, y: 2 / 3, w: 1, h: 1 / 3 },
        ];
  }

  let cols = Math.ceil(Math.sqrt(n));
  if (format === '16:9') cols = Math.ceil(Math.sqrt(n * 1.6));
  if (format === '9:16') cols = Math.max(1, Math.floor(Math.sqrt(n * 0.7)));
  if (n === 4 && variant === 1 && format === '1:1') cols = 4;
  if (n === 4 && variant === 0) cols = format === '16:9' ? 4 : format === '9:16' ? 2 : 2;
  const rows = Math.ceil(n / cols);
  const cells: GridCell[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const itemsInRow = r === rows - 1 ? n - r * cols : cols;
    const cellW = 1 / itemsInRow;
    const cellH = 1 / rows;
    cells.push({
      x: c * cellW,
      y: r * cellH,
      w: cellW,
      h: cellH,
    });
  }
  return cells;
}
