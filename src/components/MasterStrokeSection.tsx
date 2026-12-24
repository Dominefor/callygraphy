import { Sparkles } from 'lucide-react';
import { TRADITION_META } from '../data/catalog';
import { MASTER_STROKE_PROFILES } from '../data/strokeAtlas';
import type { Tradition } from '../types/models';

interface MasterStrokeSectionProps {
  masterId: string;
  tradition: Tradition;
  onCompareWith?: (masterId: string) => void;
}

/**
 * Секция «Характер штрихов и фирменные приёмы» внутри карточки мастера (вкладка «Отличия»).
 * Показывает классические формулы/метафоры, ключевые технические термины и 5 живых
 * SVG-иллюстраций переменной толщины кисти (без сеток и пунктирного креста).
 */
export function MasterStrokeSection({
  masterId,
  tradition,
}: MasterStrokeSectionProps) {
  const profile = MASTER_STROKE_PROFILES[masterId];
  if (!profile) return null;

  const meta = TRADITION_META[tradition];

  return (
    <section className="space-y-4 pt-2 border-t border-[var(--divider)]">
      <div className="space-y-1">
        <h3 className="text-sm sm:text-base font-semibold">
          Характер штрихов и фирменные приёмы
        </h3>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">{profile.headline}</p>
      </div>

      {/* Ключевые технические термины */}
      <div className="flex flex-wrap gap-1.5">
        {profile.keyTerms.map((term) => (
          <span
            key={term}
            className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--divider)] text-[11px] font-medium text-[var(--text)]"
          >
            {term}
          </span>
        ))}
      </div>

      {/* Классические формулы и художественные метафоры */}
      <div className="space-y-2.5">
        {profile.formulas.map((f, idx) => (
          <div
            key={idx}
            className="p-3.5 rounded-2xl bg-[#FCF9F2] dark:bg-[#1E1915] border border-[var(--divider)] border-l-4 space-y-1"
            style={{ borderLeftColor: meta.color }}
          >
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span
                className="text-base sm:text-lg font-medium text-[var(--text)] leading-snug"
                lang={meta.lang}
                style={{
                  fontFamily:
                    "'Noto Serif TC', 'Songti TC', 'STSong', 'Hiragino Mincho ProN', 'Ma Shan Zheng', serif",
                }}
              >
                {f.original}
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">{f.reading}</span>
            </div>
            <p className="text-xs sm:text-sm text-[var(--text)] leading-relaxed">{f.translation}</p>
            <div className="text-[10px] text-[var(--text-muted)]">{f.source}</div>
          </div>
        ))}
      </div>

      {/* Особый факт (например, 21 разный «之» у Ван Сичжи) */}
      {profile.specialFact && (
        <div className="p-3.5 rounded-2xl bg-[#FFF8E6] dark:bg-[#2A2213] border border-[#F5BC2D]/45 flex gap-3 items-start">
          {profile.specialFact.glyph && (
            <div
              className="w-11 h-11 rounded-xl bg-[var(--bg)] border border-[#F5BC2D]/40 flex items-center justify-center text-2xl font-medium shrink-0 text-[var(--text)]"
              lang={meta.lang}
              style={{
                fontFamily:
                  "'Zhi Mang Xing', 'Noto Serif TC', 'Songti TC', 'Hiragino Mincho ProN', serif",
              }}
              aria-hidden="true"
            >
              {profile.specialFact.glyph}
            </div>
          )}
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-semibold text-[var(--text)] flex items-center gap-1.5">
              <Sparkles size={13} className="text-[#C88A00] shrink-0" />
              <span>{profile.specialFact.title}</span>
            </div>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              {profile.specialFact.text}
            </p>
          </div>
        </div>
      )}

      {/* 5 карточек живых штрихов переменной толщины */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {profile.strokes.map((st) => (
          <article
            key={st.kind}
            className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text)] leading-snug">
                  {st.title}
                </div>
                <div className="text-[11px] font-medium text-[#C82E2E] dark:text-[#FF8E8E] leading-tight">
                  {st.label}
                </div>
              </div>
            </div>

            {/* Тёплая рисовая карточка с живым SVG-мазком (без сеток!) */}
            <div className="h-[78px] rounded-xl bg-[#FCF9F2] dark:bg-[#1E1915] border border-[#E6D9C2]/75 dark:border-[#3A3128] flex items-center justify-center px-2">
              <svg
                viewBox="0 0 180 76"
                className="w-full h-full text-[#181210] dark:text-[#F4EFEA]"
                aria-label={`${st.title}: ${st.label}`}
              >
                {st.accentPath && (
                  <path
                    d={st.accentPath}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeOpacity={st.accentOpacity ?? 0.38}
                  />
                )}
                <path d={st.path} fill="currentColor" />
              </svg>
            </div>

            <p className="text-[11px] sm:text-xs text-[var(--text-muted)] leading-relaxed">
              {st.desc}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}
