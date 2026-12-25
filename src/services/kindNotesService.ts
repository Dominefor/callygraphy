import { KIND_NOTES, type KindNoteCategory, type KindNoteItem } from '../data/kindNotes';
import type { AppSettings } from '../types/models';

export type KindNotesMode = 'all' | 'afterUploadOnly' | 'off';

const NOTE_BY_ID = new Map<string, KindNoteItem>(KIND_NOTES.map((n) => [n.id, n]));

export function getKindNoteById(id: string): KindNoteItem | undefined {
  return NOTE_BY_ID.get(id);
}

export function getKindNotesByCategory(category: KindNoteCategory): KindNoteItem[] {
  return KIND_NOTES.filter((n) => n.category === category);
}

export function getKindNotesMode(settings: Pick<AppSettings, 'kindNotesMode'>): KindNotesMode {
  return settings.kindNotesMode ?? 'all';
}

export function shouldShowKindNote(
  settings: Pick<AppSettings, 'kindNotesMode'>,
  placement: 'afterUpload' | 'ambient'
): boolean {
  const mode = getKindNotesMode(settings);
  if (mode === 'off') return false;
  if (mode === 'afterUploadOnly') return placement === 'afterUpload';
  return true;
}

function shuffleIds(ids: string[], rng: () => number = Math.random): string[] {
  const copy = [...ids];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Pure per-category shuffle bag draw without repeats until all 20 notes in the category
 * have been seen. Returns the chosen note plus the updated bags dictionary to persist.
 */
export function drawKindNoteFromBag(
  category: KindNoteCategory,
  bags: Record<string, string[]> = {},
  options?: { avoidId?: string; rng?: () => number }
): { note: KindNoteItem; nextBags: Record<string, string[]> } {
  const pool = getKindNotesByCategory(category).map((n) => n.id);
  const rng = options?.rng ?? Math.random;
  const existing = (bags[category] ?? []).filter((id) => NOTE_BY_ID.has(id));
  let bag = existing.length > 0 ? [...existing] : shuffleIds(pool, rng);

  // Avoid immediately repeating the last shown note when refilling
  if (options?.avoidId && bag.length > 1 && bag[0] === options.avoidId) {
    const swapIdx = 1 + Math.floor(rng() * (bag.length - 1));
    [bag[0], bag[swapIdx]] = [bag[swapIdx], bag[0]];
  }

  const chosenId = bag.shift() ?? pool[0];
  const note = NOTE_BY_ID.get(chosenId) ?? KIND_NOTES[0];

  return {
    note,
    nextBags: {
      ...bags,
      [category]: bag,
    },
  };
}

/**
 * Deterministic daily note based on YYYY-MM-DD so the Calendar header stays calm and steady all day.
 */
export function getDailyKindNote(dateYmd?: string): KindNoteItem {
  const key = dateYmd ?? new Date().toISOString().slice(0, 10);
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const idx = (hash >>> 0) % KIND_NOTES.length;
  return KIND_NOTES[idx];
}

/**
 * Deterministic ambient note for a specific feed divider index so scrolling does not flicker.
 */
export function getFeedKindNote(slotIndex: number, totalEntries: number): KindNoteItem {
  const candidates = KIND_NOTES.filter(
    (n) => n.category === 'mindful' || n.category === 'tradition' || n.category === 'progress'
  );
  const idx = Math.abs(slotIndex * 7 + totalEntries) % candidates.length;
  return candidates[idx];
}

export function toggleFavoriteKindNoteId(current: string[] = [], noteId: string): string[] {
  if (!NOTE_BY_ID.has(noteId)) return current;
  return current.includes(noteId)
    ? current.filter((id) => id !== noteId)
    : [...current, noteId];
}
