import type { JournalEntry, MasterProfile } from '../types/models';
import { isDemoEntry } from './demoDetector';

export interface MediaSizeSummary {
  id: string;
  bytes: number;
}

export interface ClassifiedStorageSummary {
  totalEntriesCount: number;
  ownEntriesCount: number;
  demoEntriesCount: number;
  demoEntryIds: string[];
  ownEntryIds: string[];
  minDate: string | null;
  maxDate: string | null;
  totalEntryPhotosCount: number;

  totalMediaCount: number;
  totalMediaBytes: number;
  journalMediaCount: number;
  journalMediaBytes: number;
  demoMediaCount: number;
  demoMediaBytes: number;
  ownMediaCount: number;
  ownMediaBytes: number;
  orphanedMediaCount: number;
  orphanedMediaBytes: number;
  orphanedMediaIds: string[];
  masterPhotoCount: number;
  masterPhotoBytes: number;
  masterPhotoIds: string[];
}

export function collectEntryMediaIds(entry: Pick<JournalEntry, 'photos' | 'referencePhotoId'>): string[] {
  const ids: string[] = [];
  for (const p of entry.photos ?? []) {
    if (p?.mediaId) ids.push(p.mediaId);
  }
  if (entry.referencePhotoId) {
    ids.push(entry.referencePhotoId);
  }
  return ids;
}

/**
 * Возвращает список mediaId, которые можно безопасно удалить при удалении targetEntryIds
 * (не используются ни одной оставшейся записью и ни одним профилем мастера).
 */
export function computeMediaIdsToDeleteForEntries(
  allEntries: Array<Pick<JournalEntry, 'id' | 'photos' | 'referencePhotoId'>>,
  targetEntryIds: string[],
  masters: Array<Pick<MasterProfile, 'referencePhotoId'>> = []
): string[] {
  const targetSet = new Set(targetEntryIds);
  const candidateIds = new Set<string>();
  const stillUsedIds = new Set<string>();

  for (const m of masters) {
    if (m.referencePhotoId) stillUsedIds.add(m.referencePhotoId);
  }

  for (const entry of allEntries) {
    const ids = collectEntryMediaIds(entry);
    if (targetSet.has(entry.id)) {
      for (const id of ids) candidateIds.add(id);
    } else {
      for (const id of ids) stillUsedIds.add(id);
    }
  }

  return Array.from(candidateIds).filter((id) => !stillUsedIds.has(id));
}

export function classifyStorageContents(
  entries: JournalEntry[],
  mediaSummaries: MediaSizeSummary[],
  masters: Array<Pick<MasterProfile, 'referencePhotoId'>>
): ClassifiedStorageSummary {
  const demoEntries = entries.filter((e) => isDemoEntry(e));
  const ownEntries = entries.filter((e) => !isDemoEntry(e));

  const demoMediaRefSet = new Set<string>();
  const ownMediaRefSet = new Set<string>();
  const allEntryMediaRefSet = new Set<string>();
  const masterMediaRefSet = new Set<string>();

  for (const m of masters) {
    if (m.referencePhotoId) masterMediaRefSet.add(m.referencePhotoId);
  }

  let minDate: string | null = null;
  let maxDate: string | null = null;
  let totalEntryPhotosCount = 0;

  for (const e of entries) {
    totalEntryPhotosCount += e.photos?.length ?? 0;
    if (e.date) {
      if (!minDate || e.date < minDate) minDate = e.date;
      if (!maxDate || e.date > maxDate) maxDate = e.date;
    }
    const ids = collectEntryMediaIds(e);
    for (const id of ids) allEntryMediaRefSet.add(id);
  }

  for (const e of demoEntries) {
    for (const id of collectEntryMediaIds(e)) demoMediaRefSet.add(id);
  }
  for (const e of ownEntries) {
    for (const id of collectEntryMediaIds(e)) ownMediaRefSet.add(id);
  }

  let totalMediaBytes = 0;
  let journalMediaCount = 0;
  let journalMediaBytes = 0;
  let demoMediaCount = 0;
  let demoMediaBytes = 0;
  let ownMediaCount = 0;
  let ownMediaBytes = 0;
  let orphanedMediaCount = 0;
  let orphanedMediaBytes = 0;
  const orphanedMediaIds: string[] = [];
  let masterPhotoCount = 0;
  let masterPhotoBytes = 0;
  const masterPhotoIds: string[] = [];

  for (const m of mediaSummaries) {
    totalMediaBytes += m.bytes;
    const inEntry = allEntryMediaRefSet.has(m.id);
    const inMaster = masterMediaRefSet.has(m.id);

    if (inEntry) {
      journalMediaCount++;
      journalMediaBytes += m.bytes;
      const inOwn = ownMediaRefSet.has(m.id);
      const inDemo = demoMediaRefSet.has(m.id);
      if (inDemo && !inOwn && !inMaster) {
        demoMediaCount++;
        demoMediaBytes += m.bytes;
      }
      if (inOwn) {
        ownMediaCount++;
        ownMediaBytes += m.bytes;
      }
    }

    if (inMaster) {
      masterPhotoCount++;
      masterPhotoBytes += m.bytes;
      masterPhotoIds.push(m.id);
    }

    if (!inEntry && !inMaster) {
      orphanedMediaCount++;
      orphanedMediaBytes += m.bytes;
      orphanedMediaIds.push(m.id);
    }
  }

  return {
    totalEntriesCount: entries.length,
    ownEntriesCount: ownEntries.length,
    demoEntriesCount: demoEntries.length,
    demoEntryIds: demoEntries.map((e) => e.id),
    ownEntryIds: ownEntries.map((e) => e.id),
    minDate,
    maxDate,
    totalEntryPhotosCount,

    totalMediaCount: mediaSummaries.length,
    totalMediaBytes,
    journalMediaCount,
    journalMediaBytes,
    demoMediaCount,
    demoMediaBytes,
    ownMediaCount,
    ownMediaBytes,
    orphanedMediaCount,
    orphanedMediaBytes,
    orphanedMediaIds,
    masterPhotoCount,
    masterPhotoBytes,
    masterPhotoIds,
  };
}
