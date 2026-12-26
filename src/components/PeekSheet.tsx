import { ArrowRight, Bookmark, X } from 'lucide-react';
import { TRADITION_META } from '../data/catalog';
import { STYLE_SPECIMEN_PATHS } from '../data/calligraphyStrokes';
import type { AddEntryPrefill, MasterProfile, PeekTarget, StyleProfile, Tradition } from '../types/models';
import { TraditionFlowerBadge } from './brand/TraditionFlowerBadge';
import { MasterDetailModal } from './MasterDetailModal';
import { GlossaryTermText } from './GlossaryTermText';
import { triggerHaptic } from '../utils/haptics';

interface BookmarkState {
  masters: string[];
  works: string[];
  styles: string[];
}

interface PeekSheetProps {
  target: PeekTarget | null;
  masters: MasterProfile[];
  styles: StyleProfile[];
  readerFontSize?: 14 | 16 | 18;
  onChangeReaderFontSize?: (size: 14 | 16 | 18) => void;
  bookmarks?: BookmarkState;
  onToggleBookmark?: (kind: 'masters' | 'works' | 'styles', id: string) => void;
  onClose: () => void;
  onViewMasterProgress: (masterId: string) => void;
  onOpenMasterInStudio: (masterId: string) => void;
  onFilterByStyle: (styleId: string, tradition: Tradition) => void;
  onCopyWork?: (prefill: AddEntryPrefill) => void;
  onMasterUpdated?: () => void;
  onSwitchTarget?: (target: PeekTarget) => void;
}

/**
 * Контекстная карточка (Peek Sheet):
 * - для мастера открывает полноценный 4-вкладочный альбом MasterDetailModal
 * - для стиля показывает выразительный каллиграфический образец и переход к работам
 */
export function PeekSheet({
  target,
  masters,
  styles,
  readerFontSize = 16,
  onChangeReaderFontSize,
  bookmarks = { masters: [], works: [], styles: [] },
  onToggleBookmark,
  onClose,
  onViewMasterProgress,
  onOpenMasterInStudio,
  onFilterByStyle,
  onCopyWork,
  onMasterUpdated,
  onSwitchTarget,
}: PeekSheetProps) {
  if (!target) return null;

  const master = target.type === 'master' ? masters.find((m) => m.id === target.id) : null;
  if (master) {
    return (
      <MasterDetailModal
        key={master.id}
        master={master}
        allMasters={masters}
        styles={styles}
        readerFontSize={readerFontSize}
        onChangeReaderFontSize={onChangeReaderFontSize}
        isMasterBookmarked={bookmarks.masters.includes(master.id)}
        onToggleMasterBookmark={
          onToggleBookmark ? () => onToggleBookmark('masters', master.id) : undefined
        }
        bookmarkedWorkIds={bookmarks.works}
        onToggleWorkBookmark={
          onToggleBookmark ? (workId) => onToggleBookmark('works', workId) : undefined
        }
        onClose={onClose}
        onViewMasterProgress={onViewMasterProgress}
        onOpenMasterInStudio={onOpenMasterInStudio}
        onCopyWork={onCopyWork}
        onMasterUpdated={onMasterUpdated}
        onSelectOtherMaster={(id) => onSwitchTarget?.({ type: 'master', id })}
      />
    );
  }

  const style = target.type === 'style' ? styles.find((s) => s.id === target.id) : null;
  if (!style) return null;

  const meta = TRADITION_META[style.tradition];
  const specimenPaths = STYLE_SPECIMEN_PATHS[style.svgPathKey] ?? [];
  const isStyleBookmarked = bookmarks.styles.includes(style.id);
  const proseClass =
    readerFontSize === 14
      ? 'text-[14px] leading-[1.65]'
      : readerFontSize === 18
      ? 'text-[18px] leading-[1.65]'
      : 'text-[16px] leading-[1.65]';
  const stepFontSize = (dir: -1 | 1) => {
    const sizes: Array<14 | 16 | 18> = [14, 16, 18];
    const idx = sizes.indexOf(readerFontSize);
    const next = sizes[Math.max(0, Math.min(2, (idx === -1 ? 1 : idx) + dir))];
    if (next !== readerFontSize) {
      triggerHaptic(6);
      onChangeReaderFontSize?.(next);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 pt-safe sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={style.name}
    >
      <div
        className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain bg-[var(--bg)] text-[var(--text)] rounded-t-3xl sm:rounded-3xl border border-[var(--divider)] p-5 pb-page-safe sm:pb-6 sheet-enter thin-scroll"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 bg-[var(--surface-2)] rounded-full mx-auto mb-4 sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <TraditionFlowerBadge tradition={style.tradition} size={46} />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs text-[var(--text-muted)]">
                  {meta.label} · {style.era}
                </span>
                {style.difficulty && (
                  <span
                    className="inline-flex px-2 py-0.5 rounded-md text-[10px] font-semibold"
                    style={{ backgroundColor: meta.color, color: '#070102' }}
                  >
                    {style.difficulty}
                  </span>
                )}
              </div>
              <h2 className="text-xl font-semibold text-[var(--text)] mt-0.5 truncate">
                {style.name}
              </h2>
              <div className="text-2xl font-medium mt-1 leading-none" lang={meta.lang}>
                {style.nativeName}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onChangeReaderFontSize && (
              <div
                className="inline-flex items-center rounded-xl bg-[var(--surface)] border border-[var(--divider)] p-0.5"
                role="group"
                aria-label="Размер текста"
              >
                <button
                  type="button"
                  onClick={() => stepFontSize(-1)}
                  disabled={readerFontSize === 14}
                  aria-label="Уменьшить шрифт"
                  className="w-8 h-8 rounded-lg text-[12px] font-bold text-[var(--text)] disabled:opacity-35"
                >
                  A−
                </button>
                <button
                  type="button"
                  onClick={() => stepFontSize(1)}
                  disabled={readerFontSize === 18}
                  aria-label="Увеличить шрифт"
                  className="w-8 h-8 rounded-lg text-[12px] font-bold text-[var(--text)] disabled:opacity-35"
                >
                  A+
                </button>
              </div>
            )}
            {onToggleBookmark && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(8);
                  onToggleBookmark('styles', style.id);
                }}
                aria-pressed={isStyleBookmarked}
                aria-label={isStyleBookmarked ? 'Убрать стиль из закладок' : 'Добавить стиль в закладки'}
                className={`min-w-[40px] min-h-[40px] rounded-xl border flex items-center justify-center transition-colors ${
                  isStyleBookmarked
                    ? 'bg-[#D93232] border-[#D93232] text-white'
                    : 'bg-[var(--surface)] border-[var(--divider)] text-[var(--text)]'
                }`}
              >
                <Bookmark size={17} fill={isStyleBookmarked ? 'currentColor' : 'none'} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть карточку"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-[var(--surface)] flex items-center justify-center text-[var(--text)] shrink-0"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="mt-5 space-y-4">
          <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[var(--surface)]">
            <p className="text-sm text-[var(--text)] leading-relaxed">{style.strokeCharacter}</p>
            {specimenPaths.length > 0 ? (
              <svg
                width="76"
                height="76"
                viewBox="0 0 100 100"
                className="shrink-0"
                aria-hidden="true"
              >
                {specimenPaths.map((d, idx) => (
                  <path key={idx} d={d} fill="currentColor" />
                ))}
              </svg>
            ) : (
              <span
                className="text-5xl font-medium shrink-0 leading-none"
                lang={style.lang}
                style={{ color: 'var(--text)' }}
              >
                {style.sampleChar}
              </span>
            )}
          </div>

          <p className={`${proseClass} text-[var(--text)]`}>
            <GlossaryTermText text={style.summary} />
          </p>

          {style.origin && (
            <div className="p-3.5 rounded-2xl bg-[var(--surface)] space-y-1">
              <div className="text-xs font-semibold text-[var(--text)]">Происхождение</div>
              <p className={`${proseClass} text-[var(--text-muted)]`}>
                <GlossaryTermText text={style.origin} />
              </p>
            </div>
          )}

          {style.recognizeIn3s && style.recognizeIn3s.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[var(--text)]">Как узнать за 3 секунды</div>
              <ul className="space-y-1.5">
                {style.recognizeIn3s.map((sign, i) => (
                  <li
                    key={i}
                    className="p-2.5 rounded-xl bg-[var(--surface)] text-xs text-[var(--text)] leading-snug flex items-start gap-2"
                  >
                    <span
                      className="w-2 h-2 rounded-full mt-1 shrink-0"
                      style={{ backgroundColor: meta.color }}
                      aria-hidden="true"
                    />
                    <span>{sign}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {style.toolsNote && (
            <div className="p-3.5 rounded-2xl bg-[var(--surface)] space-y-1">
              <div className="text-xs font-semibold text-[var(--text)]">Инструменты и бумага</div>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">{style.toolsNote}</p>
            </div>
          )}

          {style.commonMistakes && style.commonMistakes.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-[#FFF5F5] dark:bg-[#2C1A1B] border border-[#FF4D4D]/25 space-y-1.5">
              <div className="text-xs font-semibold text-[#C82E2E] dark:text-[#FF8E8E]">
                Частые ошибки
              </div>
              <ul className="space-y-1 text-xs text-[var(--text)] leading-[1.6] list-disc pl-4">
                {style.commonMistakes.map((m, i) => (
                  <li key={i}>
                    <GlossaryTermText text={m} />
                  </li>
                ))}
              </ul>
            </div>
          )}

          {style.starterWorks && style.starterWorks.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-[var(--surface)] space-y-1.5">
              <div className="text-xs font-semibold text-[var(--text)]">С каких образцов начать</div>
              <ul className="space-y-1 text-xs text-[var(--text-muted)] leading-relaxed list-disc pl-4">
                {style.starterWorks.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              onClose();
              onFilterByStyle(style.id, style.tradition);
            }}
            className="w-full min-h-[46px] px-4 rounded-xl bg-[#D93232] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            Показать мои работы в этом стиле
            <ArrowRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
