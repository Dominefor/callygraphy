import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { BookOpen, X } from 'lucide-react';
import { GLOSSARY_TERMS } from '../data/catalog';
import {
  resolveGlossaryEntry,
  tokenizeTextWithTerms,
  type GlossaryEntry,
} from '../utils/referenceLinks';
import { useBackStackEntry } from '../hooks/useBackStack';
import { triggerHaptic } from '../utils/haptics';

interface GlossaryPopoverContextValue {
  openTerm: (termKey: string) => void;
}

const GlossaryPopoverContext = createContext<GlossaryPopoverContextValue | null>(null);

function GlossaryMiniCard({
  entry,
  onClose,
}: {
  entry: GlossaryEntry;
  onClose: () => void;
}) {
  useBackStackEntry(true, onClose);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-4 pb-nav-safe sm:pb-4 bg-black/35 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Термин: ${entry.term}`}
      data-testid="glossary-popover"
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#1E1C1A] border border-black/10 dark:border-white/10 shadow-2xl p-5 space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#FF4D4D] mb-1">
              <BookOpen className="w-3 h-3" />
              Глоссарий
            </div>
            <h4 className="text-[17px] font-bold text-[#1A1615] dark:text-[#F4EFEA] leading-snug">
              {entry.term}
            </h4>
            {entry.native && (
              <div className="text-[15px] font-serif text-[#6D625E] dark:text-[#B9ACA4] mt-0.5">
                {entry.native}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть подсказку"
            className="w-8 h-8 rounded-full flex items-center justify-center bg-black/[0.05] dark:bg-white/[0.08] text-[#1A1615] dark:text-[#F4EFEA] hover:bg-black/10 dark:hover:bg-white/15 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[14px] leading-[1.6] text-[#352E2B] dark:text-[#DDD4CD]">
          {entry.def}
        </p>

        <div className="pt-1 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="text-[12px] font-semibold px-3.5 py-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-[#1A1615] dark:text-[#F4EFEA] hover:bg-black/10"
          >
            Понятно
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Provides a shared floating glossary popover so clicking any highlighted
 * term inside an article never loses scroll position or nests multiple dialogs.
 */
export function GlossaryPopoverProvider({ children }: { children: ReactNode }) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const entry = activeKey ? resolveGlossaryEntry(activeKey, GLOSSARY_TERMS) : null;

  return (
    <GlossaryPopoverContext.Provider
      value={{
        openTerm: (key: string) => {
          triggerHaptic(6);
          setActiveKey(key);
        },
      }}
    >
      {children}
      {entry && (
        <GlossaryMiniCard entry={entry} onClose={() => setActiveKey(null)} />
      )}
    </GlossaryPopoverContext.Provider>
  );
}

export function GlossaryTermText({
  text,
  className = '',
}: {
  text: string;
  className?: string;
}) {
  const ctx = useContext(GlossaryPopoverContext);
  const [localActiveKey, setLocalActiveKey] = useState<string | null>(null);
  const tokens = tokenizeTextWithTerms(text);

  if (tokens.length === 0) return null;

  const hasTerm = tokens.some((t) => t.type === 'term');
  if (!hasTerm) {
    return <span className={className}>{text}</span>;
  }

  const handleOpen = (termKey: string) => {
    if (ctx) {
      ctx.openTerm(termKey);
    } else {
      triggerHaptic(6);
      setLocalActiveKey(termKey);
    }
  };

  const localEntry =
    !ctx && localActiveKey
      ? resolveGlossaryEntry(localActiveKey, GLOSSARY_TERMS)
      : null;

  return (
    <>
      <span className={className}>
        {tokens.map((tok, idx) =>
          tok.type === 'term' && tok.termKey ? (
            <button
              key={`${tok.termKey}-${idx}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleOpen(tok.termKey!);
              }}
              className="inline p-0 m-0 bg-transparent border-0 border-b border-dotted border-[#FF4D4D]/80 text-inherit font-inherit leading-inherit cursor-pointer hover:text-[#FF4D4D] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#FF4D4D] rounded-[2px] transition-colors"
              title="Открыть определение термина"
            >
              {tok.value}
            </button>
          ) : (
            <span key={idx}>{tok.value}</span>
          )
        )}
      </span>
      {localEntry && (
        <GlossaryMiniCard
          entry={localEntry}
          onClose={() => setLocalActiveKey(null)}
        />
      )}
    </>
  );
}
