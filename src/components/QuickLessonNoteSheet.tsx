import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useBackStackEntry } from '../hooks/useBackStack';
import type { LessonNote } from '../types/models';
import { triggerHaptic } from '../utils/haptics';
import {
  createLessonNoteId,
  formatLessonDateLabel,
  formatNoteTime,
  getLessonNotesForDate,
  getLocalDateKey,
  getYesterdayDateKey,
  LESSON_NOTE_TAGS,
} from '../utils/lessonNotes';

interface QuickLessonNoteSheetProps {
  open: boolean;
  initialDate?: string;
  editingNote?: LessonNote | null;
  allNotes: LessonNote[];
  onSave: (note: LessonNote) => Promise<void> | void;
  onDelete: (note: LessonNote) => Promise<void> | void;
  onClose: () => void;
}

const AUTOSAVE_MS = 400;

export function QuickLessonNoteSheet({
  open,
  initialDate,
  editingNote = null,
  allNotes,
  onSave,
  onDelete,
  onClose,
}: QuickLessonNoteSheetProps) {
  const todayKey = getLocalDateKey();
  const yesterdayKey = getYesterdayDateKey();

  const [date, setDate] = useState<string>(initialDate || todayKey);
  const [text, setText] = useState<string>('');
  const [tags, setTags] = useState<string[]>([]);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [activeCreatedAt, setActiveCreatedAt] = useState<number | null>(null);
  const [activeLinkedIds, setActiveLinkedIds] = useState<string[] | undefined>(undefined);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [localNotesById, setLocalNotesById] = useState<Record<string, LessonNote>>({});

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const latestDraftRef = useRef<{
    id: string | null;
    date: string;
    text: string;
    tags: string[];
    createdAt: number | null;
    linkedEntryIds?: string[];
  }>({
    id: null,
    date: initialDate || todayKey,
    text: '',
    tags: [],
    createdAt: null,
    linkedEntryIds: undefined,
  });
  const lastSavedKeyRef = useRef<string>('');
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  // Keep refs fresh synchronously for flush on blur / close / visibilitychange / pagehide
  useEffect(() => {
    latestDraftRef.current = {
      id: activeNoteId,
      date,
      text,
      tags,
      createdAt: activeCreatedAt,
      linkedEntryIds: activeLinkedIds,
    };
  }, [activeNoteId, activeCreatedAt, activeLinkedIds, date, tags, text]);

  const flushDraft = useCallback(
    async (override?: { forceNew?: boolean }) => {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      const d = latestDraftRef.current;
      const trimmed = d.text.trim();
      if (!trimmed) return null;

      const sortedTags = [...d.tags].sort();
      const draftKey = JSON.stringify({
        id: d.id,
        date: d.date,
        text: trimmed,
        tags: sortedTags,
      });
      if (!override?.forceNew && draftKey === lastSavedKeyRef.current) {
        return null;
      }

      const now = Date.now();
      const id = d.id || createLessonNoteId();
      const note: LessonNote = {
        id,
        date: d.date || getLocalDateKey(),
        createdAt: d.createdAt ?? now,
        updatedAt: now,
        text: trimmed,
        tags: sortedTags,
        ...(d.linkedEntryIds && d.linkedEntryIds.length > 0
          ? { linkedEntryIds: d.linkedEntryIds }
          : {}),
      };

      lastSavedKeyRef.current = draftKey;
      if (!d.id) {
        latestDraftRef.current.id = id;
        latestDraftRef.current.createdAt = note.createdAt;
        setActiveNoteId(id);
        setActiveCreatedAt(note.createdAt);
      }

      setLocalNotesById((prev) => ({ ...prev, [note.id]: note }));
      setSaveState('saving');
      await onSaveRef.current(note);
      setSaveState('saved');
      return note;
    },
    []
  );

  // Initialize state when opened
  useEffect(() => {
    if (!open) return;
    setLocalNotesById({});
    const nextDate = editingNote?.date || initialDate || getLocalDateKey();
    const nextText = editingNote?.text ?? '';
    const nextTags = editingNote?.tags ? [...editingNote.tags] : [];
    const nextId = editingNote?.id ?? null;
    const nextCreatedAt = editingNote?.createdAt ?? null;
    const nextLinked = editingNote?.linkedEntryIds;

    setDate(nextDate);
    setText(nextText);
    setTags(nextTags);
    setActiveNoteId(nextId);
    setActiveCreatedAt(nextCreatedAt);
    setActiveLinkedIds(nextLinked);
    setSaveState('idle');

    latestDraftRef.current = {
      id: nextId,
      date: nextDate,
      text: nextText,
      tags: nextTags,
      createdAt: nextCreatedAt,
      linkedEntryIds: nextLinked,
    };
    lastSavedKeyRef.current = nextId
      ? JSON.stringify({
          id: nextId,
          date: nextDate,
          text: nextText.trim(),
          tags: [...nextTags].sort(),
        })
      : '';

    const focusTimer = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(focusTimer);
  }, [open, editingNote, initialDate]);

  // Debounced autosave (400ms)
  useEffect(() => {
    if (!open) return;
    if (!text.trim()) {
      setSaveState('idle');
      return;
    }
    const currentKey = JSON.stringify({
      id: activeNoteId,
      date,
      text: text.trim(),
      tags: [...tags].sort(),
    });
    if (currentKey === lastSavedKeyRef.current) return;

    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      void flushDraft();
    }, AUTOSAVE_MS);

    return () => {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
    };
  }, [open, text, date, tags, activeNoteId, flushDraft]);

  // Flush on backgrounding / pagehide so nothing is lost when iOS switches apps
  useEffect(() => {
    if (!open) return;
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void flushDraft();
      }
    };
    const handlePageHide = () => {
      void flushDraft();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [open, flushDraft]);

  const handleRequestClose = useCallback(async () => {
    await flushDraft();
    onClose();
  }, [flushDraft, onClose]);

  useBackStackEntry(open, () => {
    void handleRequestClose();
  });

  const handleAddAnotherThought = async () => {
    triggerHaptic(8);
    if (text.trim()) {
      await flushDraft({ forceNew: true });
    }
    setActiveNoteId(null);
    setActiveCreatedAt(null);
    setActiveLinkedIds(undefined);
    setText('');
    setTags([]);
    setSaveState('idle');
    latestDraftRef.current = {
      id: null,
      date,
      text: '',
      tags: [],
      createdAt: null,
      linkedEntryIds: undefined,
    };
    lastSavedKeyRef.current = '';
    textareaRef.current?.focus();
  };

  const handleToggleTag = (tag: string) => {
    triggerHaptic(4);
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handleEditExisting = async (note: LessonNote) => {
    triggerHaptic(5);
    await flushDraft();
    setDate(note.date);
    setText(note.text);
    setTags([...note.tags]);
    setActiveNoteId(note.id);
    setActiveCreatedAt(note.createdAt);
    setActiveLinkedIds(note.linkedEntryIds);
    latestDraftRef.current = {
      id: note.id,
      date: note.date,
      text: note.text,
      tags: [...note.tags],
      createdAt: note.createdAt,
      linkedEntryIds: note.linkedEntryIds,
    };
    lastSavedKeyRef.current = JSON.stringify({
      id: note.id,
      date: note.date,
      text: note.text.trim(),
      tags: [...note.tags].sort(),
    });
    textareaRef.current?.focus();
  };

  const handleDeleteExisting = async (note: LessonNote) => {
    triggerHaptic(8);
    if (activeNoteId === note.id) {
      setActiveNoteId(null);
      setActiveCreatedAt(null);
      setActiveLinkedIds(undefined);
      setText('');
      setTags([]);
      lastSavedKeyRef.current = '';
    }
    setLocalNotesById((prev) => {
      const next = { ...prev };
      delete next[note.id];
      return next;
    });
    await onDelete(note);
  };

  // Merge prop notes with freshly autosaved local notes so UI updates instantaneously
  const notesForSelectedDate = useMemo(() => {
    const merged = new Map<string, LessonNote>();
    for (const n of allNotes) merged.set(n.id, n);
    for (const n of Object.values(localNotesById)) merged.set(n.id, n);
    return getLessonNotesForDate(Array.from(merged.values()), date);
  }, [allNotes, localNotesById, date]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[58] bg-black/50 flex items-end sm:items-center justify-center p-0 pt-safe sm:p-4"
      onClick={() => void handleRequestClose()}
      role="dialog"
      aria-modal="true"
      aria-label="Заметка с занятия"
      data-testid="quick-lesson-note-sheet"
    >
      <div
        className="w-full sm:max-w-lg max-h-[90dvh] flex flex-col bg-[var(--bg)] rounded-t-3xl sm:rounded-3xl border border-[var(--divider)] overflow-hidden sheet-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 pt-3 pb-3 border-b border-[var(--divider)] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="w-10 h-1 bg-[var(--surface-2)] rounded-full mx-auto mb-2 sm:hidden" />
            <h2 className="text-base sm:text-lg font-semibold text-[var(--text)]">
              {activeNoteId ? 'Заметка с занятия' : 'Новая заметка с занятия'}
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              {saveState === 'saving'
                ? 'Сохраняю…'
                : saveState === 'saved'
                ? 'Сохранено автоматически'
                : 'Автосохранение · привяжется к фото дня'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleRequestClose()}
            aria-label="Закрыть"
            data-testid="quick-note-close-btn"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-[var(--surface)] flex items-center justify-center shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-4 space-y-4 pb-nav-safe">
          {/* Date quick picker */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(4);
                setDate(todayKey);
              }}
              data-testid="quick-note-date-today"
              className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                date === todayKey
                  ? 'bg-[var(--text)] text-[var(--bg)]'
                  : 'bg-[var(--surface)] text-[var(--text)] border border-[var(--divider)]'
              }`}
            >
              Сегодня
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(4);
                setDate(yesterdayKey);
              }}
              data-testid="quick-note-date-yesterday"
              className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                date === yesterdayKey
                  ? 'bg-[var(--text)] text-[var(--bg)]'
                  : 'bg-[var(--surface)] text-[var(--text)] border border-[var(--divider)]'
              }`}
            >
              Вчера
            </button>
            <label className="relative inline-flex items-center min-h-[36px] px-2.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-xs font-medium text-[var(--text)] gap-1.5 tabular-nums cursor-pointer">
              <Calendar size={13} className="text-[var(--text-muted)] shrink-0" />
              <input
                type="date"
                value={date}
                onChange={(e) => {
                  if (e.target.value) setDate(e.target.value);
                }}
                aria-label="Дата заметки"
                data-testid="quick-note-date-input"
                className="bg-transparent text-xs text-[var(--text)] outline-none cursor-pointer tabular-nums"
              />
            </label>
          </div>

          {/* Large iOS-safe textarea (strictly 16px to prevent iPhone zoom) */}
          <div className="space-y-2">
            <textarea
              ref={textareaRef}
              rows={4}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onBlur={() => {
                void flushDraft();
              }}
              placeholder="Комментарий сэнсея, подсказка про кисть, тушь или ритм…"
              aria-label="Текст заметки с занятия"
              data-testid="quick-note-textarea"
              className="w-full p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] focus:border-[var(--divider-strong)] outline-none text-[16px] leading-relaxed text-[var(--text)] resize-y"
            />

            {/* Optional 1-tap tag chips */}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Метки заметки">
              {LESSON_NOTE_TAGS.map((tag) => {
                const active = tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleToggleTag(tag)}
                    data-testid={`quick-note-tag-${tag}`}
                    className={`min-h-[34px] px-2.5 rounded-xl text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[#D93232] text-white'
                        : 'bg-[var(--surface)] border border-[var(--divider)] text-[var(--text)] hover:border-[var(--divider-strong)]'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleAddAnotherThought()}
              disabled={!text.trim()}
              data-testid="quick-note-add-another-btn"
              className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#D93232] disabled:opacity-45 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Plus size={17} strokeWidth={2.5} />
              Добавить ещё мысль
            </button>
            <button
              type="button"
              onClick={() => void handleRequestClose()}
              data-testid="quick-note-done-btn"
              className="min-h-[46px] px-4 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm font-semibold text-[var(--text)] inline-flex items-center gap-1.5"
            >
              <Check size={16} />
              Готово
            </button>
          </div>

          {/* Saved notes for selected date */}
          {notesForSelectedDate.length > 0 && (
            <div className="pt-3 border-t border-[var(--divider)] space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[var(--text-muted)]">
                  Заметки за {formatLessonDateLabel(date)} ({notesForSelectedDate.length})
                </h3>
              </div>
              <div className="space-y-2">
                {notesForSelectedDate.map((note) => {
                  const isEditingThis = activeNoteId === note.id;
                  return (
                    <div
                      key={note.id}
                      data-testid="quick-note-saved-item"
                      className={`p-3 rounded-2xl border transition-colors ${
                        isEditingThis
                          ? 'bg-[#FCF8F1] dark:bg-[#23201C] border-[#D93232]/50'
                          : 'bg-[var(--surface)] border-[var(--divider)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => void handleEditExisting(note)}
                          className="min-w-0 flex-1 text-left space-y-1"
                        >
                          <div className="flex items-center flex-wrap gap-1.5">
                            <span className="text-[11px] font-semibold tabular-nums text-[var(--text-muted)]">
                              {formatNoteTime(note.createdAt)}
                            </span>
                            {note.tags.map((t) => (
                              <span
                                key={t}
                                className="px-1.5 py-0.5 rounded-md bg-[var(--bg)] border border-[var(--divider)] text-[10px] font-medium text-[var(--text)]"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                          <p className="text-sm text-[var(--text)] leading-relaxed whitespace-pre-wrap break-words">
                            {note.text}
                          </p>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleEditExisting(note)}
                            aria-label="Редактировать заметку"
                            className="w-8 h-8 rounded-lg bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center text-[var(--text-muted)]"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteExisting(note)}
                            aria-label="Удалить заметку"
                            className="w-8 h-8 rounded-lg bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center text-[#C82E2E] dark:text-[#FF8E8E]"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
