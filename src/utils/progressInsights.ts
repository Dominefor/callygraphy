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

export interface CommemorativeSeal {
  id: string;
  glyph: string;
  title: string;
  description: string;
  unlocked: boolean;
  progressLabel: string;
}

const FIVE_CHINESE_SCRIPTS = ['cn-kaishu', 'cn-xingshu', 'cn-caoshu', 'cn-lishu', 'cn-zhuanshu'];

/**
 * Pure calm milestones engine («Памятные оттиски») — 9 quiet red-ink seals celebrating
 * steady presence without streaks, fire, or guilt.
 */
export function computeCommemorativeSeals(entries: JournalEntry[]): CommemorativeSeal[] {
  const totalSheets = entries.reduce(
    (sum, e) => sum + Math.max(1, Array.isArray(e.photos) ? e.photos.length : 1),
    0
  );
  const hasSeries = entries.some((e) => (e.photos?.length ?? 0) >= 2);

  const uniqueStyles = new Set<string>();
  const uniqueTraditions = new Set<string>();
  const uniqueDays = new Set<string>();
  let minMs = Number.POSITIVE_INFINITY;
  let maxMs = 0;

  for (const e of entries) {
    if (e.styleId) uniqueStyles.add(e.styleId);
    if (e.tradition) uniqueTraditions.add(e.tradition);
    if (e.date) {
      uniqueDays.add(e.date);
      const ms = toUtcMs(e.date);
      if (ms > 0) {
        if (ms < minMs) minMs = ms;
        if (ms > maxMs) maxMs = ms;
      }
    }
  }

  const cnScriptsDone = FIVE_CHINESE_SCRIPTS.filter((id) => uniqueStyles.has(id)).length;
  const traditionsDone = ['china', 'japan', 'korea'].filter((t) => uniqueTraditions.has(t)).length;
  const spanDays =
    maxMs > 0 && Number.isFinite(minMs)
      ? Math.max(0, Math.round((maxMs - minMs) / 86_400_000))
      : 0;

  return [
    {
      id: 'first-sheet',
      glyph: '初',
      title: 'Первый лист',
      description: 'Первая работа сохранена в дневник',
      unlocked: totalSheets >= 1,
      progressLabel: `${Math.min(1, totalSheets)}/1`,
    },
    {
      id: 'sheets-10',
      glyph: '十',
      title: '10 листов',
      description: 'Десять сохранённых листов практики',
      unlocked: totalSheets >= 10,
      progressLabel: `${Math.min(10, totalSheets)}/10`,
    },
    {
      id: 'sheets-50',
      glyph: '半',
      title: '50 листов',
      description: 'Полсотни страниц живого пути',
      unlocked: totalSheets >= 50,
      progressLabel: `${Math.min(50, totalSheets)}/50`,
    },
    {
      id: 'sheets-100',
      glyph: '百',
      title: '100 листов',
      description: 'Сотня листов в тихом архиве',
      unlocked: totalSheets >= 100,
      progressLabel: `${Math.min(100, totalSheets)}/100`,
    },
    {
      id: 'first-series',
      glyph: '連',
      title: 'Первая серия занятия',
      description: 'Два и более листа в одной записи',
      unlocked: hasSeries,
      progressLabel: hasSeries ? 'готово' : '0/1',
    },
    {
      id: 'five-cn-scripts',
      glyph: '五',
      title: 'Все 5 китайских почерков',
      description: 'Кайшу, синшу, цаошу, лишу и чжуаньшу',
      unlocked: cnScriptsDone >= 5,
      progressLabel: `${cnScriptsDone}/5`,
    },
    {
      id: 'three-traditions',
      glyph: '三',
      title: 'Все 3 традиции',
      description: 'Китай, Япония и Корея в дневнике',
      unlocked: traditionsDone >= 3,
      progressLabel: `${traditionsDone}/3`,
    },
    {
      id: 'days-30',
      glyph: '月',
      title: '30 дней с кистью',
      description: 'Тридцать разных дней практики',
      unlocked: uniqueDays.size >= 30,
      progressLabel: `${Math.min(30, uniqueDays.size)}/30`,
    },
    {
      id: 'year-practice',
      glyph: '年',
      title: 'Год практики',
      description: 'Между первым и свежим листом прошёл год',
      unlocked: spanDays >= 365,
      progressLabel: `${Math.min(365, spanDays)}/365 дн.`,
    },
  ];
}

