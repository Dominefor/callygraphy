import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, RotateCw, X } from 'lucide-react';
import { TRADITION_META, TRADITIONS_ORDER } from '../data/catalog';
import type { JournalEntry, MasterProfile, Tradition } from '../types/models';
import { formatDateRu } from '../utils/analytics';
import { getMedia, saveEntry, saveMediaGeometryAtomic } from '../utils/db';
import { bakeGeometryToBlobs, DEFAULT_EDIT_STATE } from '../utils/image';
import { mediaFieldToBlob } from '../utils/mediaStorage';
import { useBackStackEntry } from '../hooks/useBackStack';
import { triggerHaptic } from '../utils/haptics';
import { useEdgeSwipeBack } from '../hooks/useEdgeSwipeBack';
import { MediaThumb } from './MediaThumb';

interface TriageModalProps {
  entries: JournalEntry[];
  masters: MasterProfile[];
  onClose: () => void;
  onEntryUpdated: (next: JournalEntry) => void;
}

export function TriageModal({ entries, masters, onClose, onEntryUpdated }: TriageModalProps) {
  const [queueIds, setQueueIds] = useState<string[]>(() => entries.map((e) => e.id));
  const [index, setIndex] = useState(0);
  const [rotating, setRotating] = useState(false);
  const [rotateTick, setRotateTick] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);
  const rotateQueueRef = useRef<Promise<void>>(Promise.resolve());

  const panelRef = useRef<HTMLDivElement | null>(null);
  useEdgeSwipeBack({ enabled: true, onBack: onClose, panelRef });
  useBackStackEntry(true, onClose);

  // Keep queue aligned if entries were deleted externally
  useEffect(() => {
    setQueueIds((prev) => prev.filter((id) => entries.some((e) => e.id === id)));
  }, [entries]);

  const currentId = queueIds[index];
  const currentEntry = entries.find((e) => e.id === currentId) ?? null;
  const remaining = Math.max(0, queueIds.length - index);

  const goPrev = useCallback(() => {
    setErrorText(null);
    setIndex((i) => Math.max(0, i - 1));
  }, []);

  const goNext = useCallback(() => {
    setErrorText(null);
    setIndex((i) => {
      if (i + 1 >= queueIds.length) {
        onClose();
        return i;
      }
      return i + 1;
    });
  }, [queueIds.length, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'ArrowRight') goNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, goPrev, goNext]);

  const handleSetTradition = async (tradition: Tradition) => {
    if (!currentEntry) return;
    setErrorText(null);
    const keepMasters = currentEntry.masterIds.filter((id) => {
      const m = masters.find((x) => x.id === id);
      return m && m.tradition === tradition;
    });
    const next: JournalEntry = {
      ...currentEntry,
      tradition,
      masterIds: keepMasters,
      updatedAt: Date.now(),
    };
    try {
      await saveEntry(next);
      onEntryUpdated(next);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Не удалось сохранить традицию');
    }
  };

  const handleToggleMaster = async (master: MasterProfile) => {
    if (!currentEntry) return;
    setErrorText(null);
    const exists = currentEntry.masterIds.includes(master.id);
    const nextMasterIds = exists
      ? currentEntry.masterIds.filter((id) => id !== master.id)
      : [...currentEntry.masterIds, master.id];
    const next: JournalEntry = {
      ...currentEntry,
      tradition: currentEntry.tradition ?? master.tradition,
      masterIds: nextMasterIds,
      updatedAt: Date.now(),
    };
    try {
      await saveEntry(next);
      onEntryUpdated(next);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Не удалось сохранить мастера');
    }
  };

  const handleRotate = () => {
    if (!currentEntry) return;
    const coverPhoto =
      currentEntry.photos.find((p) => p.id === currentEntry.coverPhotoId) ?? currentEntry.photos[0];
    if (!coverPhoto) return;

    setErrorText(null);
    triggerHaptic(8);
    setRotating(true);
    const targetMediaId = coverPhoto.mediaId;

    rotateQueueRef.current = rotateQueueRef.current
      .then(async () => {
        const rec = await getMedia(targetMediaId);
        if (!rec) throw new Error('Файл фотографии не найден');
        const srcBlob = mediaFieldToBlob(
          rec.fullBuffer ?? rec.fullBlob,
          rec.meta.mimeType || 'image/jpeg'
        );
        if (!srcBlob) throw new Error('Не удалось прочитать байты фото');
        const rotated = await bakeGeometryToBlobs(srcBlob, {
          ...DEFAULT_EDIT_STATE,
          ...rec.meta.editState,
          rotate: 90,
        });
        const [thumbBuffer, fullBuffer] = await Promise.all([
          rotated.thumbBlob.arrayBuffer(),
          rotated.fullBlob.arrayBuffer(),
        ]);
        await saveMediaGeometryAtomic(
          {
            id: rec.id,
            thumbBuffer,
            fullBuffer,
            originalFullBuffer: rec.originalFullBuffer,
            meta: {
              ...rec.meta,
              width: rotated.width,
              height: rotated.height,
              editState: {
                ...DEFAULT_EDIT_STATE,
                ...rec.meta.editState,
                rotate: 0,
              },
              geometryBaked: true,
            },
          },
          currentEntry.id,
          { rotate: 0 }
        );
        setRotateTick((t) => t + 1);
      })
      .catch((err) => {
        setErrorText(err instanceof Error ? err.message : 'Ошибка поворота');
      })
      .finally(() => {
        setRotating(false);
      });
  };

  if (!currentEntry) {
    return (
      <div
        className="fixed inset-0 z-50 bg-[var(--bg)] flex flex-col items-center justify-center p-6 text-center gap-4"
        role="dialog"
        aria-modal="true"
        aria-label="Быстрая сортировка завершена"
      >
        <div className="w-14 h-14 rounded-full bg-[#2E9E5B]/15 text-[#2E9E5B] flex items-center justify-center">
          <Check size={28} strokeWidth={2.5} />
        </div>
        <h2 className="text-xl font-semibold">Все листы разобраны</h2>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[48px] px-6 rounded-xl bg-[#FF4D4D] text-white text-sm font-semibold"
        >
          Вернуться в журнал
        </button>
      </div>
    );
  }

  const coverPhoto =
    currentEntry.photos.find((p) => p.id === currentEntry.coverPhotoId) ?? currentEntry.photos[0];
  const filteredMasters = currentEntry.tradition
    ? masters.filter((m) => m.tradition === currentEntry.tradition)
    : masters;

  return (
    <div
      ref={panelRef}
      className="fixed inset-0 z-50 bg-[var(--bg)] text-[var(--text)] flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="Быстрая сортировка работ"
    >
      {/* Top Bar */}
      <header
        data-swipe-back-header="true"
        className="shrink-0 px-4 pt-[calc(var(--safe-top)+0.75rem)] pb-3 border-b border-[var(--divider)] flex items-center justify-between gap-3"
      >
        <div className="min-w-0">
          <div className="text-base font-semibold tabular-nums">Осталось: {remaining}</div>
          <div className="text-xs text-[var(--text-muted)] tabular-nums truncate">
            {formatDateRu(currentEntry.date)}
            {currentEntry.monument ? ` · ${currentEntry.monument}` : ''}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть сортировку"
          className="min-w-[44px] min-h-[44px] rounded-xl bg-[var(--surface)] flex items-center justify-center shrink-0"
        >
          <X size={20} />
        </button>
      </header>

      {/* Large Photo Stage */}
      <div className="flex-1 min-h-0 relative bg-[#110E0F] flex items-center justify-center overflow-hidden p-3">
        <MediaThumb
          key={`${coverPhoto?.mediaId ?? currentEntry.id}-${rotateTick}`}
          mediaId={coverPhoto?.mediaId}
          variant="full"
          overrideEditState={coverPhoto?.editState}
          alt={currentEntry.monument || `Лист от ${currentEntry.date}`}
          className="max-w-full max-h-full w-auto h-auto object-contain rounded-xl"
        />
        {errorText && (
          <div className="absolute bottom-3 left-3 right-3 p-2.5 rounded-xl bg-[#C82E2E] text-white text-xs font-medium text-center">
            {errorText}
          </div>
        )}
      </div>

      {/* Bottom 3-row Quick Controls */}
      <div className="shrink-0 px-4 pt-3 pb-[calc(var(--safe-bottom)+1rem)] border-t border-[var(--divider)] bg-[var(--bg)] space-y-2.5">
        {/* Row 1: Китай · Япония · Корея */}
        <div className="grid grid-cols-3 gap-2">
          {TRADITIONS_ORDER.map((t) => {
            const active = currentEntry.tradition === t;
            const meta = TRADITION_META[t];
            return (
              <button
                key={t}
                type="button"
                aria-pressed={active}
                onClick={() => void handleSetTradition(t)}
                style={active ? { backgroundColor: meta.color, color: '#070102' } : undefined}
                className={`min-h-[44px] rounded-xl text-xs font-semibold transition-colors ${
                  active ? 'shadow-sm' : 'bg-[var(--surface)] text-[var(--text)]'
                }`}
              >
                {meta.label}
              </button>
            );
          })}
        </div>

        {/* Row 2: Filtered Masters + Rotate */}
        <div className="flex items-center gap-2">
          <div data-hscroll="true" className="flex-1 min-w-0 flex gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            {filteredMasters.map((m) => {
              const active = currentEntry.masterIds.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void handleToggleMaster(m)}
                  className={`shrink-0 min-h-[42px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--text)] text-[var(--bg)]'
                      : 'bg-[var(--surface)] text-[var(--text)]'
                  }`}
                >
                  {m.name}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            disabled={rotating}
            onClick={handleRotate}
            aria-label="Повернуть лист на 90 градусов"
            className="shrink-0 min-h-[42px] px-3 rounded-xl bg-[var(--surface)] border border-[var(--divider-strong)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <RotateCw size={15} className={rotating ? 'animate-spin' : ''} />
            <span>Повернуть</span>
          </button>
        </div>

        {/* Row 3: Назад ‹ · Пропустить › · Готово */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={index === 0}
            onClick={goPrev}
            className="min-h-[46px] px-3 rounded-xl bg-[var(--surface)] disabled:opacity-40 text-xs font-semibold inline-flex items-center justify-center gap-1"
          >
            <ChevronLeft size={16} />
            Назад
          </button>
          <button
            type="button"
            onClick={goNext}
            className="min-h-[46px] px-3 rounded-xl bg-[var(--surface)] text-xs font-semibold inline-flex items-center justify-center gap-1"
          >
            Пропустить
            <ChevronRight size={16} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[46px] px-3 rounded-xl bg-[#FF4D4D] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <Check size={16} strokeWidth={2.5} />
            Готово
          </button>
        </div>
      </div>
    </div>
  );
}
