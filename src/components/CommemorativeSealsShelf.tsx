import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { CommemorativeSeal } from '../utils/progressInsights';
import { triggerHaptic } from '../utils/haptics';

interface CommemorativeSealsShelfProps {
  seals: CommemorativeSeal[];
  defaultExpanded?: boolean;
}

export function CommemorativeSealsShelf({
  seals,
  defaultExpanded = false,
}: CommemorativeSealsShelfProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const unlockedCount = seals.filter((s) => s.unlocked).length;

  return (
    <section
      className="rounded-3xl bg-[#FBF8F3] dark:bg-[#23201C] border border-[#E5DACB] dark:border-white/[0.08] p-3.5 sm:p-4"
      data-testid="commemorative-seals-shelf"
    >
      <button
        type="button"
        onClick={() => {
          triggerHaptic(6);
          setExpanded((v) => !v);
        }}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between gap-3 text-left"
      >
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8E7B6A] dark:text-[#BBA794]">
            Памятные оттиски
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
            Открыто {unlockedCount} из {seals.length} тихих вех практики
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex -space-x-1">
            {seals.slice(0, 5).map((s) => (
              <span
                key={s.id}
                className={`w-6 h-6 rounded-md text-[11px] font-bold flex items-center justify-center border ${
                  s.unlocked
                    ? 'bg-[#A82424] text-[#FAF4E8] border-[#FAF4E8] dark:border-[#23201C]'
                    : 'bg-[var(--surface)] text-[var(--text-muted)]/50 border-[var(--divider)]'
                }`}
                aria-hidden="true"
              >
                {s.glyph}
              </span>
            ))}
          </div>
          {expanded ? (
            <ChevronUp size={16} className="text-[var(--text-muted)]" />
          ) : (
            <ChevronDown size={16} className="text-[var(--text-muted)]" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-3 mt-3 border-t border-[#E5DACB]/70 dark:border-white/[0.08]">
          {seals.map((seal) => (
            <div
              key={seal.id}
              className={`p-2.5 rounded-2xl border flex items-center gap-2.5 ${
                seal.unlocked
                  ? 'bg-[#FFFDF9] dark:bg-[#2B2520] border-[#A82424]/30'
                  : 'bg-[var(--bg)]/50 border-[var(--divider)] opacity-70'
              }`}
            >
              <span
                className={`w-9 h-9 rounded-lg text-sm font-bold flex items-center justify-center shrink-0 border ${
                  seal.unlocked
                    ? 'bg-[#A82424] text-[#FAF4E8] border-[#8A1B1B]'
                    : 'bg-transparent text-[var(--text-muted)] border-[var(--divider-strong)] border-dashed'
                }`}
                aria-hidden="true"
              >
                {seal.glyph}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[var(--text)] truncate">
                  {seal.title}
                </div>
                <div className="text-[10px] text-[var(--text-muted)] leading-snug line-clamp-2">
                  {seal.description}
                </div>
                <div
                  className={`text-[10px] font-semibold mt-0.5 tabular-nums ${
                    seal.unlocked ? 'text-[#A82424] dark:text-[#FF8E8E]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {seal.unlocked ? 'Оттиск получен' : seal.progressLabel}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
