import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import { getTraditionMetaOrNull } from '../data/catalog';
import { useBackStackEntry } from '../hooks/useBackStack';
import { useEdgeSwipeBack } from '../hooks/useEdgeSwipeBack';
import type { JournalEntry, MasterProfile } from '../types/models';
import { formatDateRu } from '../utils/analytics';
import { triggerHaptic } from '../utils/haptics';
import { MediaThumb } from './MediaThumb';

interface ExhibitionModalProps {
  entries: JournalEntry[];
  masters: MasterProfile[];
  onClose: () => void;
}

const INTERVAL_OPTIONS = [
  { ms: 4000, label: '4с' },
  { ms: 5000, label: '5с' },
  { ms: 6000, label: '6с' },
] as const;

export function ExhibitionModal({ entries, masters, onClose }: ExhibitionModalProps) {
  const slides = useMemo(
    () =>
      entries
        .map((entry) => {
          const cover =
            entry.photos.find((p) => p.id === entry.coverPhotoId) ?? entry.photos[0];
          if (!cover) return null;
          return { entry, cover };
        })
        .filter((x): x is { entry: JournalEntry; cover: JournalEntry['photos'][number] } =>
          Boolean(x)
        ),
    [entries]
  );

  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [intervalMs, setIntervalMs] = useState<number>(5000);
  const [controlsVisible, setControlsVisible] = useState(true);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useBackStackEntry(true, onClose);
  useEdgeSwipeBack({ enabled: true, onBack: onClose, panelRef });

  const safeIndex = slides.length > 0 ? index % slides.length : 0;

  const goPrev = useCallback(() => {
    if (slides.length <= 1) return;
    triggerHaptic(6);
    setIndex((i) => (i - 1 + slides.length) % slides.length);
  }, [slides.length]);

  const goNext = useCallback(() => {
    if (slides.length <= 1) return;
    triggerHaptic(6);
    setIndex((i) => (i + 1) % slides.length);
  }, [slides.length]);

  useEffect(() => {
    if (!playing || slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((i) => (i + 1) % slides.length);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [playing, intervalMs, slides.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, goPrev, goNext]);

  if (slides.length === 0) {
    return (
      <div
        className="fixed inset-0 z-[75] bg-[#120F0E] text-[#F5EFE8] flex flex-col items-center justify-center p-6 text-center gap-4"
        role="dialog"
        aria-modal="true"
        aria-label="Режим слайдшоу работ"
      >
        <p className="text-sm text-white/75">Пока нет листов для слайдшоу.</p>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] px-5 rounded-xl bg-white/15 text-sm font-semibold"
        >
          Закрыть
        </button>
      </div>
    );
  }

  const current = slides[safeIndex];
  const masterNames = current.entry.masterIds
    .map((id) => masters.find((m) => m.id === id)?.name)
    .filter(Boolean)
    .join(', ');
  const tMeta = getTraditionMetaOrNull(current.entry.tradition);

  return (
    <div
      ref={panelRef}
      className="fixed inset-0 z-[75] bg-[#120F0E] text-[#F5EFE8] flex flex-col select-none overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Режим слайдшоу работ"
      onClick={() => setControlsVisible((v) => !v)}
      onTouchStart={(e) => {
        if (e.touches.length !== 1) return;
        const t = e.touches[0];
        if (t.clientX <= 64) return;
        touchStartRef.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchEnd={(e) => {
        const start = touchStartRef.current;
        touchStartRef.current = null;
        if (!start || e.changedTouches.length !== 1) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        if (Math.abs(dx) < 55 || Math.abs(dy) > Math.abs(dx) * 0.75) return;
        if (dx < 0) goNext();
        else goPrev();
      }}
    >
      {/* Top subtle bar */}
      <header
        data-swipe-back-header="true"
        onClick={(e) => e.stopPropagation()}
        className={`shrink-0 px-4 pt-[calc(var(--safe-top)+0.75rem)] pb-3 flex items-center justify-between gap-3 transition-opacity duration-300 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="min-w-0">
          <div className="text-xs font-semibold tracking-wider uppercase text-white/60">
            Слайдшоу работ
          </div>
          <div className="text-xs text-white/75 tabular-nums">
            {safeIndex + 1} из {slides.length}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть слайдшоу"
          className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
        >
          <X size={20} />
        </button>
      </header>

      {/* Main artwork frame */}
      <main className="flex-1 min-h-0 flex flex-col items-center justify-center px-5 py-2 gap-4">
        <div
          key={current.entry.id + ':' + current.cover.id}
          className="relative w-full h-full max-w-3xl max-h-[68vh] flex items-center justify-center animate-fade"
        >
          <MediaThumb
            mediaId={current.cover.mediaId}
            variant="full"
            overrideEditState={current.cover.editState}
            alt={current.entry.monument || `Лист от ${current.entry.date}`}
            className="max-w-full max-h-full w-auto h-auto object-contain rounded-lg shadow-2xl"
          />
        </div>

        {/* Minimal date & master caption */}
        <div className="text-center space-y-0.5 max-w-lg px-2">
          <div className="text-sm font-medium tracking-wide text-[#F5EFE8]/95 tabular-nums">
            {formatDateRu(current.entry.date)}
          </div>
          <div className="text-xs text-[#F5EFE8]/60 truncate">
            {[masterNames || null, current.entry.monument || null, tMeta.label]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
      </main>

      {/* Bottom calm controls */}
      <footer
        onClick={(e) => e.stopPropagation()}
        className={`shrink-0 px-4 pt-2 pb-[calc(var(--safe-bottom)+1rem)] flex items-center justify-center gap-2.5 transition-opacity duration-300 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <button
          type="button"
          onClick={goPrev}
          aria-label="Предыдущий лист"
          className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center"
        >
          <ChevronLeft size={20} />
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(6);
            setPlaying((p) => !p);
          }}
          aria-label={playing ? 'Пауза' : 'Воспроизвести'}
          aria-pressed={playing}
          className="min-h-[44px] px-5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold inline-flex items-center gap-2"
        >
          {playing ? <Pause size={15} /> : <Play size={15} />}
          <span>{playing ? 'Пауза' : 'Продолжить'}</span>
        </button>

        <button
          type="button"
          onClick={goNext}
          aria-label="Следующий лист"
          className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center"
        >
          <ChevronRight size={20} />
        </button>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-white/10 ml-1">
          {INTERVAL_OPTIONS.map((opt) => (
            <button
              key={opt.ms}
              type="button"
              aria-pressed={intervalMs === opt.ms}
              onClick={() => setIntervalMs(opt.ms)}
              className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold tabular-nums transition-colors ${
                intervalMs === opt.ms ? 'bg-[#F5EFE8] text-[#120F0E]' : 'text-white/70'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </footer>
    </div>
  );
}
