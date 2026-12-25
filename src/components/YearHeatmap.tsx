import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { JournalEntry } from '../types/models';
import { computeYearlyHeatmap } from '../utils/progressInsights';
import { triggerHaptic } from '../utils/haptics';

interface YearHeatmapProps {
  entries: JournalEntry[];
  onSelectMonth: (ym: string) => void;
}

const LEVEL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-black/[0.04] dark:bg-white/[0.05] text-[#8B7F79] dark:text-[#8E837B] border-black/[0.06] dark:border-white/[0.06]',
  1: 'bg-[#FF4D4D]/12 dark:bg-[#FF4D4D]/18 text-[#7E2B2B] dark:text-[#FFD6D6] border-[#FF4D4D]/20',
  2: 'bg-[#FF4D4D]/26 dark:bg-[#FF4D4D]/32 text-[#6B1D1D] dark:text-[#FFE3E3] border-[#FF4D4D]/30',
  3: 'bg-[#FF4D4D]/36 dark:bg-[#FF4D4D]/45 text-[#4B1111] dark:text-white border-[#FF4D4D]/40',
  4: 'bg-[#D93232] dark:bg-[#D93232] text-white border-[#D93232]/80',
};

function pluralSheets(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} лист`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} листа`;
  return `${n} листов`;
}

function pluralDays(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} день`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} дня`;
  return `${n} дней`;
}

export function YearHeatmap({ entries, onSelectMonth }: YearHeatmapProps) {
  const [expanded, setExpanded] = useState(true);
  const [selectedYear, setSelectedYear] = useState<number | undefined>(undefined);

  const data = useMemo(
    () => computeYearlyHeatmap(entries, selectedYear),
    [entries, selectedYear]
  );

  if (entries.length === 0) return null;

  return (
    <section
      className="rounded-3xl bg-white/90 dark:bg-[#1E1C1A] border border-black/[0.07] dark:border-white/[0.08] p-4 shadow-sm"
      data-testid="year-heatmap"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            triggerHaptic(6);
            setExpanded((v) => !v);
          }}
          className="flex items-center gap-2 min-w-0 text-left group"
          aria-expanded={expanded}
        >
          <span className="text-[13px] font-bold text-[#1A1615] dark:text-[#F4EFEA]">
            Ритм {data.year}
          </span>
          <span className="text-[11px] font-medium text-[#6D625E] dark:text-[#B9ACA4] truncate">
            {pluralSheets(data.totalSheets)} · {pluralDays(data.totalDays)}
          </span>
          {expanded ? (
            <ChevronUp className="w-4 h-4 text-[#6D625E] shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#6D625E] shrink-0" />
          )}
        </button>

        {data.availableYears.length > 1 && expanded && (
          <div className="flex items-center gap-1 shrink-0">
            {data.availableYears.slice(0, 4).map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => {
                  triggerHaptic(6);
                  setSelectedYear(yr);
                }}
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold transition-colors ${
                  yr === data.year
                    ? 'bg-[#1A1615] text-white dark:bg-[#F4EFEA] dark:text-[#1A1615]'
                    : 'bg-black/[0.05] dark:bg-white/[0.07] text-[#6D625E] dark:text-[#B9ACA4]'
                }`}
              >
                {yr}
              </button>
            ))}
          </div>
        )}
      </div>

      {expanded && (
        <div className="mt-3 space-y-2.5">
          <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
            {data.months.map((m) => (
              <button
                key={m.ym}
                type="button"
                onClick={() => {
                  triggerHaptic(6);
                  if (m.entryCount > 0) onSelectMonth(m.ym);
                }}
                disabled={m.entryCount === 0}
                title={
                  m.entryCount > 0
                    ? `${m.label} ${data.year}: ${pluralSheets(m.sheetCount)}, ${pluralDays(m.activeDays)}`
                    : `${m.label} ${data.year}: без записей`
                }
                aria-label={`${m.label}: ${m.sheetCount}`}
                className={`h-11 rounded-xl border flex flex-col items-center justify-center transition-transform active:scale-95 ${
                  LEVEL_CLASSES[m.level]
                } ${m.entryCount > 0 ? 'cursor-pointer hover:ring-1 hover:ring-[#FF4D4D]/50' : 'cursor-default opacity-75'}`}
              >
                <span className="text-[10px] font-semibold leading-none">
                  {m.shortLabel}
                </span>
                <span className="text-[10px] font-medium leading-none mt-1 opacity-90">
                  {m.sheetCount > 0 ? m.sheetCount : '·'}
                </span>
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between text-[10px] text-[#6D625E] dark:text-[#9D9189]">
            <span>Нажмите на месяц, чтобы перейти к нему</span>
            <span className="inline-flex items-center gap-1">
              <span>Тише</span>
              <span className="w-2.5 h-2.5 rounded-[4px] bg-black/[0.06] dark:bg-white/[0.08]" />
              <span className="w-2.5 h-2.5 rounded-[4px] bg-[#FF4D4D]/18" />
              <span className="w-2.5 h-2.5 rounded-[4px] bg-[#FF4D4D]/45" />
              <span className="w-2.5 h-2.5 rounded-[4px] bg-[#D93B3B]" />
              <span>Чаще</span>
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
