import type { JournalEntry } from '../types/models';

export interface HeatmapMonthBucket {
  ym: string; // YYYY-MM
  monthIdx: number; // 0..11
  label: string;
  shortLabel: string;
  entryCount: number;
  sheetCount: number;
  activeDays: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface YearlyHeatmapResult {
  year: number;
  availableYears: number[];
  months: HeatmapMonthBucket[];
  totalEntries: number;
  totalSheets: number;
  totalDays: number;
  maxMonthSheets: number;
}

const MONTH_LABELS = [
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

const MONTH_SHORT_LABELS = [
  'Янв',
  'Фев',
  'Мар',
  'Апр',
  'Май',
  'Июн',
  'Июл',
  'Авг',
  'Сен',
  'Окт',
  'Ноя',
  'Дек',
];

function parseDateParts(dateStr: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function getSheetCount(entry: JournalEntry): number {
  return Math.max(1, Array.isArray(entry.photos) ? entry.photos.length : 1);
}

export function getEntryAvailableYears(entries: JournalEntry[], fallbackYear = new Date().getFullYear()): number[] {
  const years = new Set<number>();
  for (const e of entries) {
    const p = parseDateParts(e.date);
    if (p) years.add(p.year);
  }
  if (years.size === 0) years.add(fallbackYear);
  return Array.from(years).sort((a, b) => b - a);
}

export function computeYearlyHeatmap(
  entries: JournalEntry[],
  selectedYear?: number
): YearlyHeatmapResult {
  const availableYears = getEntryAvailableYears(entries);
  const year =
    selectedYear && availableYears.includes(selectedYear)
      ? selectedYear
      : availableYears[0];

  const monthEntryCounts = new Array<number>(12).fill(0);
  const monthSheetCounts = new Array<number>(12).fill(0);
  const monthDaySets: Array<Set<string>> = Array.from({ length: 12 }, () => new Set<string>());
  const yearDaySet = new Set<string>();

  let totalEntries = 0;
  let totalSheets = 0;

  for (const entry of entries) {
    const p = parseDateParts(entry.date);
    if (!p || p.year !== year) continue;
    const mIdx = p.month - 1;
    const sheets = getSheetCount(entry);
    monthEntryCounts[mIdx] += 1;
    monthSheetCounts[mIdx] += sheets;
    monthDaySets[mIdx].add(entry.date);
    yearDaySet.add(entry.date);
    totalEntries += 1;
    totalSheets += sheets;
  }

  const maxMonthSheets = Math.max(0, ...monthSheetCounts);

  const months: HeatmapMonthBucket[] = MONTH_LABELS.map((label, monthIdx) => {
    const sheetCount = monthSheetCounts[monthIdx];
    const entryCount = monthEntryCounts[monthIdx];
    const activeDays = monthDaySets[monthIdx].size;
    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (sheetCount > 0 && maxMonthSheets > 0) {
      const ratio = sheetCount / maxMonthSheets;
      if (ratio <= 0.25) level = 1;
      else if (ratio <= 0.5) level = 2;
      else if (ratio <= 0.75) level = 3;
      else level = 4;
    }
    const mm = String(monthIdx + 1).padStart(2, '0');
    return {
      ym: `${year}-${mm}`,
      monthIdx,
      label,
      shortLabel: MONTH_SHORT_LABELS[monthIdx],
      entryCount,
      sheetCount,
      activeDays,
      level,
    };
  });

  return {
    year,
    availableYears,
    months,
    totalEntries,
    totalSheets,
    totalDays: yearDaySet.size,
    maxMonthSheets,
  };
}

export interface EvolutionTriplet {
  first: JournalEntry;
  middle: JournalEntry | null;
  latest: JournalEntry | null;
  totalCount: number;
  spanDays: number;
}

function toUtcMs(dateStr: string): number {
  const p = parseDateParts(dateStr);
  if (!p) return 0;
  return Date.UTC(p.year, p.month - 1, p.day);
}

export function sortEntriesChronologically(entries: JournalEntry[]): JournalEntry[] {
  return [...entries].sort((a, b) => {
    const dc = a.date.localeCompare(b.date);
    if (dc !== 0) return dc;
    return a.createdAt - b.createdAt;
  });
}

export function computeEvolutionTriplet(entries: JournalEntry[]): EvolutionTriplet | null {
  if (!entries.length) return null;
  const sorted = sortEntriesChronologically(entries);
  const first = sorted[0];
  const latest = sorted.length >= 2 ? sorted[sorted.length - 1] : null;
  const middle =
    sorted.length >= 3 ? sorted[Math.floor((sorted.length - 1) / 2)] : null;

  const spanDays = latest
    ? Math.max(0, Math.round((toUtcMs(latest.date) - toUtcMs(first.date)) / 86_400_000))
    : 0;

  return {
    first,
    middle,
    latest,
    totalCount: sorted.length,
    spanDays,
  };
}

export interface OnThisPeriodResult {
  memoryEntry: JournalEntry;
  recentEntry: JournalEntry;
  label: string;
  daysAgo: number;
  yearsAgo: number;
  matchType: 'week' | 'month';
}

function dayOfYearApprox(month: number, day: number): number {
  const daysInMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let sum = day;
  for (let i = 0; i < month - 1; i++) sum += daysInMonth[i];
  return sum;
}

function circularDayDiff(d1: number, d2: number): number {
  const diff = Math.abs(d1 - d2);
  return Math.min(diff, 366 - diff);
}

function formatAgoLabel(daysAgo: number, yearsAgo: number, matchType: 'week' | 'month'): string {
  if (yearsAgo >= 2) {
    return `${yearsAgo} г. назад в это время`;
  }
  if (yearsAgo === 1) {
    return matchType === 'week' ? 'Год назад в эту неделю' : 'Год назад в этом месяце';
  }
  const monthsAgo = Math.max(2, Math.round(daysAgo / 30.4));
  if (monthsAgo >= 12) return 'Год назад в это время';
  return `${monthsAgo} мес. назад`;
}

/**
 * Finds a calm "On this period previously" memory entry older than 60 days
 * matching the same calendar week or month of previous years (or >= 2 months ago).
 */
export function findOnThisPeriodEntry(
  entries: JournalEntry[],
  nowDate: Date = new Date()
): OnThisPeriodResult | null {
  if (entries.length < 2) return null;

  const sortedDesc = [...entries].sort((a, b) => {
    const dc = b.date.localeCompare(a.date);
    if (dc !== 0) return dc;
    return b.createdAt - a.createdAt;
  });

  const nowYear = nowDate.getFullYear();
  const nowMonth = nowDate.getMonth() + 1;
  const nowDay = nowDate.getDate();
  const nowUtc = Date.UTC(nowYear, nowMonth - 1, nowDay);
  const nowDoy = dayOfYearApprox(nowMonth, nowDay);

  const candidates: Array<{
    entry: JournalEntry;
    daysAgo: number;
    yearsAgo: number;
    matchType: 'week' | 'month';
    score: number;
  }> = [];

  for (const entry of sortedDesc) {
    const p = parseDateParts(entry.date);
    if (!p) continue;
    const entryUtc = Date.UTC(p.year, p.month - 1, p.day);
    const daysAgo = Math.round((nowUtc - entryUtc) / 86_400_000);
    // Strict rule: older than 2 months (>= 60 days)
    if (daysAgo < 60) continue;

    const doyDiff = circularDayDiff(nowDoy, dayOfYearApprox(p.month, p.day));
    const sameMonth = p.month === nowMonth;
    const yearsAgo = Math.max(0, nowYear - p.year);

    if (doyDiff <= 10 || sameMonth) {
      const matchType: 'week' | 'month' = doyDiff <= 10 ? 'week' : 'month';
      const score =
        (matchType === 'week' ? 100 : 60) +
        (entry.favorite ? 20 : 0) +
        (yearsAgo >= 1 ? 15 : 0) -
        doyDiff;
      candidates.push({ entry, daysAgo, yearsAgo, matchType, score });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.daysAgo - a.daysAgo;
  });

  const best = candidates[0];
  // Prefer a recent entry that shares the same master or monument, otherwise latest distinct entry
  const recentCandidates = sortedDesc.filter((e) => e.id !== best.entry.id);
  if (recentCandidates.length === 0) return null;

  const matchingMaster = recentCandidates.find(
    (e) =>
      best.entry.masterIds.length > 0 &&
      e.masterIds.some((m) => best.entry.masterIds.includes(m))
  );
  const matchingMonument =
    best.entry.monument.trim().length > 0
      ? recentCandidates.find(
          (e) =>
            e.monument.trim().toLowerCase() ===
            best.entry.monument.trim().toLowerCase()
        )
      : undefined;

  const recentEntry = matchingMonument ?? matchingMaster ?? recentCandidates[0];

  return {
    memoryEntry: best.entry,
    recentEntry,
    label: formatAgoLabel(best.daysAgo, best.yearsAgo, best.matchType),
    daysAgo: best.daysAgo,
    yearsAgo: best.yearsAgo,
    matchType: best.matchType,
  };
}
