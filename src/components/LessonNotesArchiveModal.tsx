import { useMemo, useState } from 'react';
import {
  Check,
  Link2,
  NotebookPen,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { getTraditionMetaOrNull } from '../data/catalog';
import { useBackStackEntry } from '../hooks/useBackStack';
import type { JournalEntry, LessonNote } from '../types/models';
import { formatShortDateRu, pluralize } from '../utils/analytics';
import { triggerHaptic } from '../utils/haptics';
import {
  filterLessonNotes,
  formatLessonDateLabel,
  formatNoteTime,
  getEntriesForLessonNote,
  groupLessonNotesByDate,
  LESSON_NOTE_TAGS,
} from '../utils/lessonNotes';
import { MediaThumb } from './MediaThumb';

interface LessonNotesArchiveModalProps {
  open: boolean;
  notes: LessonNote[];
  entries: JournalEntry[];
  onClose: () => void;
  onNewNote: (dateKey?: string) => void;
  onEditNote: (note: LessonNote) => void;
  onRequestDeleteNote: (note: LessonNote) => void;
  onUpdateNote: (note: LessonNote) => Promise<void> | void;
  onOpenEntry?: (entry: JournalEntry) => void;
}

export function LessonNotesArchiveModal({
  open,
  notes,
  entries,
  onClose,
  onNewNote,
  onEditNote,
  onRequestDeleteNote,
  onUpdateNote,
  onOpenEntry,
}: LessonNotesArchiveModalProps) {
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [status, setStatus] = useState<'all' | 'unlinked' | 'linked'>('all');
  const [linkingNote, setLinkingNote] = useState<LessonNote | null>(null);

  useBackStackEntry(open && !linkingNote, onClose);
  useBackStackEntry(Boolean(linkingNote), () => setLinkingNote(null));

  const filteredNotes = useMemo(
    () => filterLessonNotes(notes, entries, { query, tag: activeTag, status }),
    [notes, entries, query, activeTag, status]
  );

  const groups = useMemo(() => groupLessonNotesByDate(filteredNotes), [filteredNotes]);

  const entriesByDate = useMemo(() => {
    const map = new Map<string, JournalEntry[]>();
    for (const e of entries) {
      const list = map.get(e.date);
      if (list) list.push(e);
      else map.set(e.date, [e]);
    }
    return map;
  }, [entries]);

  const sortedEntriesForPicker = useMemo(
    () => [...entries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt),
    [entries]
  );

  const counts = useMemo(() => {
    let linked = 0;
    let unlinked = 0;
    for (const n of notes) {
      if (getEntriesForLessonNote(n, entries).length > 0) linked++;
      else unlinked++;
    }
    return { all: notes.length, linked, unlinked };
  }, [notes, entries]);

  if (!open) return null;

  const handleToggleEntryLink = async (note: LessonNote, entry: JournalEntry) => {
    triggerHaptic(6);
    const current = new Set(note.linkedEntryIds ?? []);
    if (current.has(entry.id)) {
      current.delete(entry.id);
    } else {
      current.add(entry.id);
    }
    const nextLinks = Array.from(current);
    const updated: LessonNote = {
      ...note,
      updatedAt: Date.now(),
      linkedEntryIds: nextLinks.length > 0 ? nextLinks : undefined,
    };
    setLinkingNote(updated);
    await onUpdateNote(updated);
  };

  return (
    <div
      className="fixed inset-0 z-[54] bg-[var(--bg)] flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="Заметки с занятий"
      data-testid="lesson-notes-archive-modal"
    >
      {/* Top Bar */}
      <header className="sticky top-0 z-10 bg-[var(--bg)]/95 backdrop-blur-md border-b border-[var(--divider)] pt-safe shrink-0">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <NotebookPen size={19} className="text-[var(--yume-red-text)] shrink-0" />
            <h1 className="text-base sm:text-lg font-semibold truncate">
              Заметки с занятий{' '}
              <span className="text-[var(--text-muted)] font-normal tabular-nums">
                ({notes.length})
              </span>
            </h1>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNewNote()}
              data-testid="archive-new-note-btn"
              className="min-h-[38px] px-3 rounded-xl bg-[#D93232] text-white text-xs font-semibold inline-flex items-center gap-1"
            >
              <Plus size={15} strokeWidth={2.5} />
              Новая
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть заметки"
              className="min-w-[38px] min-h-[38px] rounded-xl bg-[var(--surface)] flex items-center justify-center"
            >
              <X size={18} />
            </button>
          </div>
        </div>
      </header>

      {/* Filters */}
      <div className="border-b border-[var(--divider)] bg-[var(--bg)] shrink-0">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-3 space-y-2.5">
          {/* Search */}
          <div className="relative">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск по тексту или метке…"
              aria-label="Поиск по заметкам"
              data-testid="archive-search-input"
              className="w-full min-h-[42px] pl-9 pr-9 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-[16px] text-[var(--text)] outline-none focus:border-[var(--divider-strong)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Очистить поиск"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg bg-[var(--bg)] flex items-center justify-center"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* Status segmented control */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--surface)] border border-[var(--divider)]">
            {(
              [
                { id: 'all', label: `Все (${counts.all})` },
                { id: 'unlinked', label: `Без фото (${counts.unlinked})` },
                { id: 'linked', label: `Привязанные (${counts.linked})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  triggerHaptic(4);
                  setStatus(opt.id);
                }}
                data-testid={`archive-status-${opt.id}`}
                className={`min-h-[34px] px-2 rounded-lg text-xs font-semibold tabular-nums transition-colors ${
                  status === opt.id
                    ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Tag chips */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setActiveTag(null)}
              className={`shrink-0 min-h-[32px] px-2.5 rounded-xl text-xs font-medium ${
                activeTag === null
                  ? 'bg-[var(--text)] text-[var(--bg)]'
                  : 'bg-[var(--surface)] border border-[var(--divider)] text-[var(--text)]'
              }`}
            >
              Все метки
            </button>
            {LESSON_NOTE_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setActiveTag((prev) => (prev === tag ? null : tag))}
                className={`shrink-0 min-h-[32px] px-2.5 rounded-xl text-xs font-medium ${
                  activeTag === tag
                    ? 'bg-[#D93232] text-white'
                    : 'bg-[var(--surface)] border border-[var(--divider)] text-[var(--text)]'
                }`}
              >
                {tag}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 min-h-0 overflow-y-auto pb-nav-safe">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 space-y-6">
          {groups.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <NotebookPen size={32} className="mx-auto text-[var(--text-muted)] opacity-60" />
              <p className="text-sm font-medium text-[var(--text)]">
                {notes.length === 0
                  ? 'Пока нет заметок с занятий'
                  : 'По этим фильтрам ничего не нашлось'}
              </p>
              <p className="text-xs text-[var(--text-muted)] max-w-xs mx-auto">
                {notes.length === 0
                  ? 'Записывайте комментарии сэнсея прямо во время урока — они автоматически подтянутся к фотографиям этого дня.'
                  : 'Попробуйте сбросить поиск, метку или фильтр статуса.'}
              </p>
              {notes.length === 0 && (
                <button
                  type="button"
                  onClick={() => onNewNote()}
                  className="min-h-[42px] px-4 rounded-xl bg-[#D93232] text-white text-sm font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus size={16} />
                  Записать первую мысль
                </button>
              )}
            </div>
          ) : (
            groups.map((group) => {
              const sameDayEntries = entriesByDate.get(group.date) ?? [];
              return (
                <section key={group.date} className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <h2 className="text-sm font-semibold text-[var(--text)]">
                        {formatLessonDateLabel(group.date)}
                      </h2>
                      <span className="text-xs text-[var(--text-muted)] tabular-nums">
                        {group.date}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNewNote(group.date)}
                      className="min-h-[30px] px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--divider)] text-[11px] font-semibold text-[var(--text)] inline-flex items-center gap-1 shrink-0"
                    >
                      <Plus size={12} />
                      Добавить
                    </button>
                  </div>

                  {/* Same-day photo thumbnails */}
                  {sameDayEntries.length > 0 && (
                    <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5">
                      {sameDayEntries.map((entry) => {
                        const cover =
                          entry.photos.find((p) => p.id === entry.coverPhotoId) ?? entry.photos[0];
                        return (
                          <button
                            key={entry.id}
                            type="button"
                            onClick={() => {
                              if (onOpenEntry) {
                                onClose();
                                onOpenEntry(entry);
                              }
                            }}
                            className="shrink-0 flex items-center gap-2 p-1.5 pr-2.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-left"
                          >
                            <MediaThumb
                              mediaId={cover?.mediaId}
                              overrideEditState={cover?.editState}
                              alt=""
                              className="w-9 h-11 rounded-lg shrink-0"
                            />
                            <span className="min-w-0 max-w-[140px]">
                              <span className="block text-xs font-semibold truncate text-[var(--text)]">
                                {entry.monument || getTraditionMetaOrNull(entry.tradition).label}
                              </span>
                              <span className="block text-[10px] text-[var(--text-muted)]">
                                {entry.photos.length}{' '}
                                {pluralize(entry.photos.length, 'лист', 'листа', 'листов')}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Chronological notes */}
                  <div className="space-y-2">
                    {group.notes.map((note) => {
                      const linkedEntries = getEntriesForLessonNote(note, entries);
                      const manualOtherCount = linkedEntries.filter((e) => e.date !== note.date).length;
                      return (
                        <article
                          key={note.id}
                          data-testid="archive-note-card"
                          className="p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center flex-wrap gap-1.5">
                              <span className="text-xs font-semibold tabular-nums text-[var(--text-muted)]">
                                {formatNoteTime(note.createdAt)}
                              </span>
                              {note.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="px-2 py-0.5 rounded-md bg-[var(--bg)] border border-[var(--divider)] text-[11px] font-medium text-[var(--text)]"
                                >
                                  {tag}
                                </span>
                              ))}
                              {linkedEntries.length === 0 && (
                                <span className="px-2 py-0.5 rounded-md bg-[#FFF8E6] dark:bg-[#2D2514] text-[#6B4A00] dark:text-[#F5BC2D] text-[10px] font-semibold">
                                  Без фото
                                </span>
                              )}
                              {manualOtherCount > 0 && (
                                <span className="px-2 py-0.5 rounded-md bg-[var(--bg)] border border-[var(--divider)] text-[10px] font-medium text-[var(--text-muted)]">
                                  + привязано: {manualOtherCount}
                                </span>
                              )}
                            </div>
                          </div>

                          <p className="text-sm text-[var(--text)] leading-relaxed whitespace-pre-wrap break-words">
                            {note.text}
                          </p>

                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => onEditNote(note)}
                              className="min-h-[34px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-medium inline-flex items-center gap-1"
                            >
                              <Pencil size={12} />
                              Редактировать
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic(5);
                                setLinkingNote(note);
                              }}
                              data-testid="archive-link-note-btn"
                              className="min-h-[34px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-medium inline-flex items-center gap-1"
                            >
                              <Link2 size={13} />
                              Привязать к работе
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic(8);
                                onRequestDeleteNote(note);
                              }}
                              data-testid="archive-delete-note-btn"
                              className="min-h-[34px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-medium text-[#C82E2E] dark:text-[#FF8E8E] inline-flex items-center gap-1 ml-auto"
                            >
                              <Trash2 size={12} />
                              Удалить
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </div>
      </div>

      {/* Picker modal: Link note to any entry */}
      {linkingNote && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setLinkingNote(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Привязать заметку к работе"
        >
          <div
            className="w-full sm:max-w-md max-h-[82dvh] flex flex-col bg-[var(--bg)] rounded-t-3xl sm:rounded-3xl border border-[var(--divider)] overflow-hidden sheet-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[var(--divider)] flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-base font-semibold">Привязать к работе</h2>
                <p className="text-xs text-[var(--text-muted)] line-clamp-1">
                  {linkingNote.text}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLinkingNote(null)}
                aria-label="Закрыть выбор работы"
                className="min-w-[38px] min-h-[38px] rounded-xl bg-[var(--surface)] flex items-center justify-center shrink-0"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2 pb-nav-safe">
              {sortedEntriesForPicker.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)] text-center py-8">
                  В журнале пока нет фотографий для привязки.
                </p>
              ) : (
                sortedEntriesForPicker.map((entry) => {
                  const isSameDay = entry.date === linkingNote.date;
                  const isManuallyLinked = Boolean(linkingNote.linkedEntryIds?.includes(entry.id));
                  const cover =
                    entry.photos.find((p) => p.id === entry.coverPhotoId) ?? entry.photos[0];
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      disabled={isSameDay}
                      onClick={() => void handleToggleEntryLink(linkingNote, entry)}
                      className={`w-full p-2.5 rounded-2xl border flex items-center gap-3 text-left transition-colors ${
                        isSameDay
                          ? 'bg-[var(--surface)]/70 border-[var(--divider)] opacity-80 cursor-default'
                          : isManuallyLinked
                          ? 'bg-[#FCF8F1] dark:bg-[#23201C] border-[#D93232]/60'
                          : 'bg-[var(--surface)] border-[var(--divider)]'
                      }`}
                    >
                      <MediaThumb
                        mediaId={cover?.mediaId}
                        overrideEditState={cover?.editState}
                        alt=""
                        className="w-11 h-14 rounded-lg shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold truncate text-[var(--text)]">
                          {entry.monument || getTraditionMetaOrNull(entry.tradition).label}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] tabular-nums">
                          {formatShortDateRu(entry.date)}
                          {isSameDay ? ' · автопривязка по дате' : ''}
                        </div>
                      </div>
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                          isSameDay || isManuallyLinked
                            ? 'bg-[#D93232] text-white'
                            : 'border border-[var(--divider-strong)]'
                        }`}
                      >
                        {(isSameDay || isManuallyLinked) && <Check size={13} strokeWidth={2.5} />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
