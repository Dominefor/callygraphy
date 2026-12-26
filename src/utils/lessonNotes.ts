import type { JournalEntry, LessonNote } from '../types/models';

export const LESSON_NOTE_TAGS = [
  'Постановка руки',
  'Вход / выход',
  'Пропорции',
  'Тушь / вода',
  'Ритм',
  'На дом',
] as const;

export type LessonNoteTag = (typeof LESSON_NOTE_TAGS)[number];

/**
 * Локальный ключ даты YYYY-MM-DD (через getFullYear/getMonth/getDate, без UTC-сдвига toISOString).
 */
export function getLocalDateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getYesterdayDateKey(base: Date = new Date()): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  d.setDate(d.getDate() - 1);
  return getLocalDateKey(d);
}

export function formatNoteTime(timestamp: number): string {
  const d = new Date(timestamp);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function createLessonNoteId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `lnote_${Date.now().toString(36)}_${rand}`;
}

/**
 * Динамическая неразрушающая привязка:
 * заметка относится к записи, если совпадает локальная дата ИЛИ запись указана в linkedEntryIds.
 */
export function isLessonNoteLinkedToEntry(
  note: LessonNote,
  entry: Pick<JournalEntry, 'id' | 'date'>
): boolean {
  if (note.date === entry.date) return true;
  return Array.isArray(note.linkedEntryIds) && note.linkedEntryIds.includes(entry.id);
}

export function getLessonNotesForEntry(
  notes: LessonNote[],
  entry: Pick<JournalEntry, 'id' | 'date'>
): LessonNote[] {
  return notes
    .filter((n) => isLessonNoteLinkedToEntry(n, entry))
    .sort((a, b) => a.createdAt - b.createdAt);
}

export function getLessonNotesForDate(notes: LessonNote[], dateKey: string): LessonNote[] {
  return notes
    .filter((n) => n.date === dateKey)
    .sort((a, b) => a.createdAt - b.createdAt);
}

export function getEntriesForLessonNote(
  note: LessonNote,
  entries: JournalEntry[]
): JournalEntry[] {
  const linkedSet = new Set(note.linkedEntryIds ?? []);
  return entries
    .filter((e) => e.date === note.date || linkedSet.has(e.id))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
}

/**
 * Даты, на которые есть заметки с занятия, но нет ни одной фотографии/записи в Журнале.
 */
export function getNoteOnlyDates(notes: LessonNote[], entries: JournalEntry[]): Set<string> {
  const entryDates = new Set(entries.map((e) => e.date));
  const out = new Set<string>();
  for (const n of notes) {
    if (isValidDateKey(n.date) && !entryDates.has(n.date)) {
      out.add(n.date);
    }
  }
  return out;
}

export function getLessonNotesCountByDate(notes: LessonNote[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const n of notes) {
    if (!isValidDateKey(n.date)) continue;
    map.set(n.date, (map.get(n.date) ?? 0) + 1);
  }
  return map;
}

export interface LessonNotesFilterOptions {
  query?: string;
  tag?: string | null;
  status?: 'all' | 'unlinked' | 'linked';
}

export function filterLessonNotes(
  notes: LessonNote[],
  entries: JournalEntry[],
  opts: LessonNotesFilterOptions = {}
): LessonNote[] {
  const q = (opts.query ?? '').trim().toLowerCase();
  const tag = opts.tag ?? null;
  const status = opts.status ?? 'all';

  return notes.filter((note) => {
    if (tag && !note.tags.includes(tag)) return false;

    if (status !== 'all') {
      const hasLinked = getEntriesForLessonNote(note, entries).length > 0;
      if (status === 'unlinked' && hasLinked) return false;
      if (status === 'linked' && !hasLinked) return false;
    }

    if (q) {
      const haystack = `${note.text} ${note.tags.join(' ')} ${note.date}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

export interface LessonNotesDateGroup {
  date: string;
  notes: LessonNote[];
}

/**
 * Группировка заметок по дате: свежие даты сверху, внутри дня — по времени создания (хронологически).
 */
export function groupLessonNotesByDate(notes: LessonNote[]): LessonNotesDateGroup[] {
  const map = new Map<string, LessonNote[]>();
  for (const note of notes) {
    const arr = map.get(note.date);
    if (arr) {
      arr.push(note);
    } else {
      map.set(note.date, [note]);
    }
  }
  const dates = Array.from(map.keys()).sort((a, b) => b.localeCompare(a));
  return dates.map((date) => ({
    date,
    notes: (map.get(date) ?? []).slice().sort((a, b) => a.createdAt - b.createdAt),
  }));
}

/**
 * Безопасное добавление текста заметки с занятия в конец entry.note без затирания существующего текста.
 */
export function appendNoteTextToEntryNote(
  existingNote: string,
  lessonNote: Pick<LessonNote, 'text' | 'createdAt' | 'tags'>
): string {
  const trimmedBody = lessonNote.text.trim();
  if (!trimmedBody) return existingNote;
  const time = formatNoteTime(lessonNote.createdAt);
  const tagsSuffix = lessonNote.tags.length > 0 ? ` [${lessonNote.tags.join(', ')}]` : '';
  const line = `${time}${tagsSuffix}: ${trimmedBody}`;
  const current = existingNote.trim();
  return current ? `${current}\n\n${line}` : line;
}

/**
 * Валидация заметок при импорте .zip (полная совместимость со старыми архивами без lessonNotes.json).
 */
export function sanitizeImportedLessonNotes(raw: unknown): LessonNote[] {
  if (!Array.isArray(raw)) return [];
  const out: LessonNote[] = [];
  const now = Date.now();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const text = typeof rec.text === 'string' ? rec.text.trim() : '';
    if (!text) continue;
    const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : createLessonNoteId();
    const date = isValidDateKey(rec.date) ? rec.date : getLocalDateKey();
    const createdAt =
      typeof rec.createdAt === 'number' && Number.isFinite(rec.createdAt) ? rec.createdAt : now;
    const updatedAt =
      typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) ? rec.updatedAt : createdAt;
    const tags = Array.isArray(rec.tags)
      ? Array.from(new Set(rec.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)))
      : [];
    const linkedEntryIds = Array.isArray(rec.linkedEntryIds)
      ? Array.from(
          new Set(
            rec.linkedEntryIds.filter((eid): eid is string => typeof eid === 'string' && eid.trim().length > 0)
          )
        )
      : undefined;

    out.push({
      id,
      date,
      createdAt,
      updatedAt,
      text,
      tags,
      ...(linkedEntryIds && linkedEntryIds.length > 0 ? { linkedEntryIds } : {}),
    });
  }
  return out;
}

export function formatLessonDateLabel(dateKey: string): string {
  const today = getLocalDateKey();
  if (dateKey === today) return 'Сегодня';
  const yesterday = getYesterdayDateKey();
  if (dateKey === yesterday) return 'Вчера';
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateKey;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: parts[0] === new Date().getFullYear() ? undefined : 'numeric',
  });
}
