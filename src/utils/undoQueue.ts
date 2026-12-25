import type { JournalEntry } from '../types/models';

export const UNDO_DELETE_WINDOW_MS = 6000;

export interface PendingDeletionBatch {
  entryIds: string[];
  createdAt: number;
}

export function filterVisibleEntries(
  entries: JournalEntry[],
  pendingIds: string[]
): JournalEntry[] {
  if (pendingIds.length === 0) return entries;
  const hidden = new Set(pendingIds);
  return entries.filter((e) => !hidden.has(e.id));
}

export function formatUndoDeleteMessage(count: number): string {
  if (count <= 1) return 'Запись удалена';
  return `Удалено записей: ${count}`;
}

export function mergePendingDeletionIds(existingIds: string[], incomingIds: string[]): string[] {
  return Array.from(new Set([...existingIds, ...incomingIds]));
}
