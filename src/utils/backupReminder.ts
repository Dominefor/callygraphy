import type { AppSettings, JournalEntry } from '../types/models';
import { isDemoEntry } from './demoDetector';

export const BACKUP_REMINDER_THRESHOLD = 25;
export const BACKUP_REMINDER_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

export function getRealEntriesCount(entries: JournalEntry[]): number {
  let count = 0;
  for (const e of entries) {
    if (!isDemoEntry(e)) count++;
  }
  return count;
}

export function getNewWorksSinceBackupCount(
  entries: JournalEntry[],
  settings: Pick<AppSettings, 'entriesCountAtLastBackup'>
): number {
  const realCount = getRealEntriesCount(entries);
  const baseline = Math.max(0, settings.entriesCountAtLastBackup ?? 0);
  return Math.max(0, realCount - baseline);
}

export function shouldShowBackupReminder(
  entries: JournalEntry[],
  settings: Pick<AppSettings, 'entriesCountAtLastBackup' | 'backupReminderDismissedAt'>,
  now = Date.now()
): { show: boolean; newWorksCount: number } {
  const newWorksCount = getNewWorksSinceBackupCount(entries, settings);
  if (newWorksCount < BACKUP_REMINDER_THRESHOLD) {
    return { show: false, newWorksCount };
  }
  const dismissedAt = settings.backupReminderDismissedAt ?? 0;
  if (dismissedAt > 0 && now - dismissedAt < BACKUP_REMINDER_SNOOZE_MS) {
    return { show: false, newWorksCount };
  }
  return { show: true, newWorksCount };
}
