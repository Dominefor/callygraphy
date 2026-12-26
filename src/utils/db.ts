import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import JSZip from 'jszip';
import { DEFAULT_MATERIALS_OPTIONS, INITIAL_MASTERS } from '../data/catalog';
import { invalidateThumbCache } from '../hooks/thumbCache';
import { invalidateMediaUrlCache, updateMediaMetaInCache } from '../services/mediaUrlCache';
import type {
  AppSettings,
  ImportLogEntry,
  JournalEntry,
  LessonNote,
  MasterProfile,
  MediaRecord,
  PhotoEditState,
  PhotoItem,
  TempFrameRecord,
  Tradition,
} from '../types/models';
import { formatBytes } from './analytics';
import { getRealEntriesCount } from './backupReminder';
import { createId, DEFAULT_EDIT_STATE } from './image';
import {
  getMediaByteSize,
  isLegacyBlobRecord,
  type LegacyAwareMediaRecord,
  mediaFieldToBlob,
  mediaFieldToBuffer,
  normalizeMediaRecordForWrite,
} from './mediaStorage';
import {
  classifyStorageContents,
  type ClassifiedStorageSummary,
  computeMediaIdsToDeleteForEntries,
} from './storageDiagnostics';
import {
  loadStudioDrafts,
  normalizeStudioDrafts,
  saveStudioDrafts,
  type StudioDrafts,
} from './studioDrafts';
import { isTempFrameExpired } from './tempFrames';
import { getLocalDateKey, sanitizeImportedLessonNotes } from './lessonNotes';

const DB_NAME = 'yume-calligraphy-db';
const DB_VERSION = 6;
const MAX_IMPORT_LOGS = 20;

export interface StrokeCacheRow {
  char: string;
  data: unknown;
  savedAt: number;
  packId?: string;
  lang?: 'cn' | 'jp';
}

export interface InstalledStrokePackMeta {
  id: string;
  title: string;
  lang: 'cn' | 'jp';
  count: number;
  downloadBytes: number;
  uncompressedBytes: number;
  source: string;
  license: string;
  installedAt: number;
}

interface YumeDB extends DBSchema {
  entries: {
    key: string;
    value: JournalEntry;
    indexes: { 'by-date': string };
  };
  media: {
    key: string;
    value: MediaRecord;
  };
  masters: {
    key: string;
    value: MasterProfile;
  };
  settings: {
    key: string;
    value: { id: string; data: AppSettings };
  };
  strokeCache: {
    key: string;
    value: StrokeCacheRow;
    indexes: { 'by-pack': string };
  };
  strokePacksMeta: {
    key: string;
    value: InstalledStrokePackMeta;
  };
  importLogs: {
    key: string;
    value: ImportLogEntry;
    indexes: { 'by-createdAt': number };
  };
  tempFrames: {
    key: string;
    value: TempFrameRecord;
    indexes: { 'by-order': number; 'by-createdAt': number };
  };
  lessonNotes: {
    key: string;
    value: LessonNote;
    indexes: { 'by-date': string; 'by-createdAt': number };
  };
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  defaultTraditions: ['china', 'japan', 'korea'],
  seal: {
    text: '夢',
    shape: 'square',
    style: 'baiwen',
    enabledByDefault: true,
    color: '#A82424',
    borderStyle: 'thin',
    layout: 'vertical',
    textured: true,
  },
  onboardingDone: false,
  photoQuality: 'sharp',
  customMonuments: [],
  customMaterials: {
    paper: [],
    brush: [],
    ink: [],
  },
  showSealsInJournal: false,
};

let dbPromise: Promise<IDBPDatabase<YumeDB>> | null = null;

export function getDB(): Promise<IDBPDatabase<YumeDB>> {
  if (!dbPromise) {
    dbPromise = openDB<YumeDB>(DB_NAME, DB_VERSION, {
      upgrade(db, _oldVersion, _newVersion, transaction) {
        // ВАЖНО: при обновлении схемы НИКОГДА не очищаем и не перезаписываем
        // существующие таблицы entries, media, masters, settings, strokeCache, strokePacksMeta.
        if (!db.objectStoreNames.contains('entries')) {
          const entryStore = db.createObjectStore('entries', { keyPath: 'id' });
          entryStore.createIndex('by-date', 'date');
        }
        if (!db.objectStoreNames.contains('media')) {
          db.createObjectStore('media', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('masters')) {
          db.createObjectStore('masters', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('strokeCache')) {
          const strokeStore = db.createObjectStore('strokeCache', { keyPath: 'char' });
          strokeStore.createIndex('by-pack', 'packId');
        } else {
          const strokeStore = transaction.objectStore('strokeCache');
          if (!strokeStore.indexNames.contains('by-pack')) {
            strokeStore.createIndex('by-pack', 'packId');
          }
        }
        if (!db.objectStoreNames.contains('strokePacksMeta')) {
          db.createObjectStore('strokePacksMeta', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('importLogs')) {
          const logStore = db.createObjectStore('importLogs', { keyPath: 'id' });
          logStore.createIndex('by-createdAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('tempFrames')) {
          const tempStore = db.createObjectStore('tempFrames', { keyPath: 'id' });
          tempStore.createIndex('by-order', 'order');
          tempStore.createIndex('by-createdAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('lessonNotes')) {
          const notesStore = db.createObjectStore('lessonNotes', { keyPath: 'id' });
          notesStore.createIndex('by-date', 'date');
          notesStore.createIndex('by-createdAt', 'createdAt');
        }
      },
    });
  }
  return dbPromise;
}

export async function getCachedStrokeData(char: string): Promise<unknown | undefined> {
  try {
    const db = await getDB();
    const row = await db.get('strokeCache', char);
    return row?.data;
  } catch {
    return undefined;
  }
}

export async function getCachedStrokeDataWithLang(
  glyph: string,
  preferLang: 'cn' | 'jp' = 'cn'
): Promise<{ data: unknown; lang: 'cn' | 'jp'; packId?: string } | undefined> {
  try {
    const db = await getDB();
    const order = preferLang === 'jp' ? [`jp:${glyph}`, glyph] : [glyph, `jp:${glyph}`];
    for (const key of order) {
      const row = await db.get('strokeCache', key);
      if (row?.data) {
        return {
          data: row.data,
          lang: row.lang ?? (key.startsWith('jp:') ? 'jp' : 'cn'),
          packId: row.packId,
        };
      }
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export async function saveCachedStrokeData(
  char: string,
  data: unknown,
  options?: { packId?: string; lang?: 'cn' | 'jp' }
): Promise<void> {
  try {
    const db = await getDB();
    const key = options?.lang === 'jp' && !char.startsWith('jp:') ? `jp:${char}` : char;
    await db.put('strokeCache', {
      char: key,
      data,
      savedAt: Date.now(),
      packId: options?.packId,
      lang: options?.lang ?? 'cn',
    });
  } catch {
    // Ignore storage failures
  }
}

export async function saveStrokeBatch(rows: StrokeCacheRow[]): Promise<void> {
  if (rows.length === 0) return;
  const db = await getDB();
  const tx = db.transaction('strokeCache', 'readwrite');
  const store = tx.objectStore('strokeCache');
  for (const row of rows) {
    void store.put(row);
  }
  await tx.done;
}

export async function getInstalledPacksMeta(): Promise<InstalledStrokePackMeta[]> {
  try {
    const db = await getDB();
    return await db.getAll('strokePacksMeta');
  } catch {
    return [];
  }
}

export async function savePackMeta(meta: InstalledStrokePackMeta): Promise<void> {
  const db = await getDB();
  await db.put('strokePacksMeta', meta);
}

export async function deletePackById(packId: string): Promise<number> {
  const db = await getDB();
  const tx = db.transaction(['strokeCache', 'strokePacksMeta'], 'readwrite');
  const store = tx.objectStore('strokeCache');
  const index = store.index('by-pack');
  let removed = 0;
  let cursor = await index.openKeyCursor(IDBKeyRange.only(packId));
  while (cursor) {
    await store.delete(cursor.primaryKey);
    removed++;
    cursor = await cursor.continue();
  }
  await tx.objectStore('strokePacksMeta').delete(packId);
  await tx.done;
  return removed;
}

export async function getCachedStrokeChars(): Promise<string[]> {
  try {
    const db = await getDB();
    const keys = await db.getAllKeys('strokeCache');
    const unique = new Set<string>();
    for (const k of keys) {
      const s = String(k);
      unique.add(s.startsWith('jp:') ? s.slice(3) : s);
    }
    return Array.from(unique);
  } catch {
    return [];
  }
}

export async function getCachedStrokeCount(): Promise<number> {
  try {
    const chars = await getCachedStrokeChars();
    return chars.length;
  } catch {
    return 0;
  }
}

export async function getSingleCachedStrokeCount(): Promise<number> {
  try {
    const db = await getDB();
    const all = await db.getAll('strokeCache');
    return all.filter((r) => !r.packId).length;
  } catch {
    return 0;
  }
}

export async function clearStrokeCache(options?: { includePacks?: boolean }): Promise<void> {
  try {
    const db = await getDB();
    if (options?.includePacks) {
      const tx = db.transaction(['strokeCache', 'strokePacksMeta'], 'readwrite');
      await tx.objectStore('strokeCache').clear();
      await tx.objectStore('strokePacksMeta').clear();
      await tx.done;
      return;
    }
    const tx = db.transaction('strokeCache', 'readwrite');
    const store = tx.objectStore('strokeCache');
    let cursor = await store.openCursor();
    while (cursor) {
      if (!cursor.value.packId) {
        await cursor.delete();
      }
      cursor = await cursor.continue();
    }
    await tx.done;
  } catch {
    // Ignore storage failures
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore unsupported browsers
  }
  return false;
}

export async function loadSettings(): Promise<AppSettings> {
  const db = await getDB();
  const row = await db.get('settings', 'app');
  if (!row) return { ...DEFAULT_SETTINGS };
  return {
    ...DEFAULT_SETTINGS,
    ...row.data,
    seal: { ...DEFAULT_SETTINGS.seal, ...(row.data.seal ?? {}) },
    customMaterials: {
      paper: row.data.customMaterials?.paper ?? [],
      brush: row.data.customMaterials?.brush ?? [],
      ink: row.data.customMaterials?.ink ?? [],
    },
    customMonuments: row.data.customMonuments ?? [],
  };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await getDB();
  await db.put('settings', { id: 'app', data: settings });
  void requestPersistentStorage();
}

export async function getAllEntries(): Promise<JournalEntry[]> {
  const db = await getDB();
  const list = await db.getAll('entries');
  return list.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
}

export async function saveEntry(entry: JournalEntry): Promise<void> {
  const db = await getDB();
  await db.put('entries', entry);
  void requestPersistentStorage();
}

async function prepareMediaRecordForIdb(rec: MediaRecord): Promise<MediaRecord> {
  const mimeType = rec.meta?.mimeType || 'image/jpeg';
  const normalized = await normalizeMediaRecordForWrite({
    id: rec.id,
    mimeType,
    fullBuffer: rec.fullBuffer,
    thumbBuffer: rec.thumbBuffer,
    originalFullBuffer: rec.originalFullBuffer,
    fullBlob: rec.fullBlob,
    thumbBlob: rec.thumbBlob,
    originalFullBlob: rec.originalFullBlob,
    meta: rec.meta as unknown as Record<string, unknown>,
  });
  return {
    id: normalized.id,
    fullBuffer: normalized.fullBuffer,
    thumbBuffer: normalized.thumbBuffer,
    ...(normalized.originalFullBuffer
      ? { originalFullBuffer: normalized.originalFullBuffer }
      : {}),
    meta: {
      ...rec.meta,
      mimeType: normalized.mimeType,
    },
  };
}

function isStoredMediaReadable(check: MediaRecord | undefined): boolean {
  if (!check) return false;
  const fullBytes = check.fullBuffer?.byteLength ?? check.fullBlob?.size ?? 0;
  const thumbBytes = check.thumbBuffer?.byteLength ?? check.thumbBlob?.size ?? 0;
  return fullBytes > 0 && thumbBytes > 0;
}

/**
 * Атомарно сохраняет запись и все её сжатые MediaRecord (строго в формате ArrayBuffer!)
 * в ОДНОЙ короткой транзакции IndexedDB — без Blob/File и без async внутри транзакции.
 */
export async function saveEntryAndMediaAtomic(
  entry: JournalEntry,
  mediaRecords: MediaRecord[]
): Promise<void> {
  const preparedRecords: MediaRecord[] = [];
  for (const rec of mediaRecords) {
    preparedRecords.push(await prepareMediaRecordForIdb(rec));
  }
  const db = await getDB();
  const tx = db.transaction(['media', 'entries'], 'readwrite');
  const mediaStore = tx.objectStore('media');
  const entryStore = tx.objectStore('entries');
  for (const rec of preparedRecords) {
    void mediaStore.put(rec);
  }
  void entryStore.put(entry);
  await tx.done;

  // Проверяем, что запись и все медиафайлы реально доступны при чтении из IndexedDB
  const savedEntry = await db.get('entries', entry.id);
  if (!savedEntry) {
    throw new Error('Запись не подтверждена при контрольном чтении из IndexedDB');
  }
  for (const rec of preparedRecords) {
    const check = await db.get('media', rec.id);
    if (!isStoredMediaReadable(check)) {
      throw new Error(`Файл ${rec.id} не подтверждён при контрольном чтении из IndexedDB`);
    }
  }

  void requestPersistentStorage();
}

/**
 * Атомарно обновляет существующую запись (добавляя фото или образец) и новые MediaRecord.
 */
export async function updateEntryAndMediaAtomic(
  entry: JournalEntry,
  newMediaRecords: MediaRecord[],
  replacedMediaIds: string[] = []
): Promise<void> {
  await saveEntryAndMediaAtomic(entry, newMediaRecords);
  if (replacedMediaIds.length > 0) {
    invalidateMediaUrlCache(replacedMediaIds, { immediate: true });
  }
}

export async function deleteEntriesAndMedia(
  entryIds: string[]
): Promise<{ deletedEntries: number; deletedMedia: number }> {
  if (entryIds.length === 0) return { deletedEntries: 0, deletedMedia: 0 };
  const db = await getDB();
  const [allEntries, customMasters] = await Promise.all([
    db.getAll('entries'),
    db.getAll('masters'),
  ]);

  const mediaIdsToDelete = computeMediaIdsToDeleteForEntries(
    allEntries,
    entryIds,
    customMasters
  );

  const tx = db.transaction(['entries', 'media'], 'readwrite');
  const entryStore = tx.objectStore('entries');
  const mediaStore = tx.objectStore('media');
  for (const id of entryIds) {
    void entryStore.delete(id);
  }
  for (const mid of mediaIdsToDelete) {
    void mediaStore.delete(mid);
  }
  await tx.done;

  invalidateThumbCache(mediaIdsToDelete, { immediate: true });
  return { deletedEntries: entryIds.length, deletedMedia: mediaIdsToDelete.length };
}

export async function deleteEntry(entryId: string): Promise<void> {
  await deleteEntriesAndMedia([entryId]);
}

export async function saveMedia(record: MediaRecord): Promise<void> {
  const prepared = await prepareMediaRecordForIdb({
    ...record,
    meta: {
      ...record.meta,
      rev: Date.now(),
    },
  });
  const db = await getDB();
  await db.put('media', prepared);
  updateMediaMetaInCache(prepared.id, prepared.meta);
  invalidateMediaUrlCache([prepared.id], { immediate: false });
  void requestPersistentStorage();
}

/**
 * Неразрушающее обновление фильтров/тонов (например, «Оригинал | Авто-бумага | Чистая тушь»):
 * СТРОГО НЕ трогает objectStore('media') — сохраняет editState прямо на PhotoItem в entries
 * и синхронно обновляет кэш метаданных для мгновенного переключения на iOS WebKit.
 */
export async function savePhotoEditStateOnEntry(
  entryId: string,
  photoId: string,
  mediaId: string,
  editState: PhotoEditState
): Promise<JournalEntry> {
  const db = await getDB();
  const tx = db.transaction('entries', 'readwrite');
  const entryStore = tx.objectStore('entries');
  const entry = await entryStore.get(entryId);
  if (!entry) {
    throw new Error('Запись не найдена в IndexedDB');
  }
  const updatedEntry: JournalEntry = {
    ...entry,
    updatedAt: Date.now(),
    photos: entry.photos.map((p) =>
      p.id === photoId || p.mediaId === mediaId
        ? { ...p, editState: { ...(p.editState ?? {}), ...editState } }
        : p
    ),
  };
  await entryStore.put(updatedEntry);
  await tx.done;

  const existingMeta = await db.get('media', mediaId).then((r) => r?.meta).catch(() => undefined);
  if (existingMeta) {
    updateMediaMetaInCache(mediaId, {
      ...existingMeta,
      editState: { ...existingMeta.editState, ...editState },
    });
  }
  return updatedEntry;
}

/**
 * Обратно совместимая обёртка: при наличии entryId — пишет только в entries, НЕ трогая media.
 * Без entryId (например, отдельный портрет/образец) — пересохраняет запись строго в ArrayBuffer.
 */
export async function saveMediaEditStateOnly(
  mediaId: string,
  editState: PhotoEditState,
  entryId?: string,
  photoId?: string
): Promise<MediaRecord['meta']> {
  if (entryId) {
    const db = await getDB();
    const entry = await db.get('entries', entryId);
    const resolvedPhotoId =
      photoId ?? entry?.photos.find((p) => p.mediaId === mediaId)?.id ?? '';
    await savePhotoEditStateOnEntry(entryId, resolvedPhotoId, mediaId, editState);
    const rec = await db.get('media', mediaId).catch(() => undefined);
    const nextMeta: MediaRecord['meta'] = {
      width: rec?.meta.width ?? 0,
      height: rec?.meta.height ?? 0,
      mimeType: rec?.meta.mimeType ?? 'image/jpeg',
      ...(rec?.meta ?? {}),
      editState: { ...editState },
    };
    updateMediaMetaInCache(mediaId, nextMeta);
    return nextMeta;
  }

  const db = await getDB();
  const existing = await db.get('media', mediaId);
  if (!existing) {
    throw new Error('Файл изображения не найден в IndexedDB');
  }
  const nextMeta: MediaRecord['meta'] = {
    ...existing.meta,
    editState: { ...editState },
  };
  const prepared = await prepareMediaRecordForIdb({
    ...existing,
    meta: nextMeta,
  });
  await db.put('media', prepared);
  updateMediaMetaInCache(mediaId, nextMeta);
  return nextMeta;
}

/**
 * Атомарно сохраняет запечённые геометрические правки (поворот, наклон, кадрирование, перспектива)
 * строго в ArrayBuffer с проверкой байт, обновлением rev и отложенной инвалидацией ObjectURL.
 */
export async function saveMediaGeometryAtomic(
  record: MediaRecord,
  entryId?: string,
  photoEditStateReset?: Partial<PhotoEditState>
): Promise<MediaRecord> {
  const nextRev = Math.max(Date.now(), (record.meta.rev ?? 0) + 1);
  const prepared = await prepareMediaRecordForIdb({
    ...record,
    meta: {
      ...record.meta,
      rev: nextRev,
      geometryBaked: true,
    },
  });

  const db = await getDB();
  const tx = db.transaction(entryId ? ['media', 'entries'] : ['media'], 'readwrite');
  const mediaStore = tx.objectStore('media');
  void mediaStore.put(prepared);

  if (entryId) {
    const entryStore = tx.objectStore('entries');
    const entry = await entryStore.get(entryId);
    if (entry) {
      void entryStore.put({
        ...entry,
        updatedAt: Date.now(),
        photos: photoEditStateReset
          ? entry.photos.map((p) =>
              p.mediaId === prepared.id
                ? {
                    ...p,
                    editState: {
                      ...(p.editState ?? {}),
                      ...photoEditStateReset,
                    },
                  }
                : p
            )
          : entry.photos,
      });
    }
  }
  await tx.done;

  const check = await db.get('media', prepared.id);
  if (!isStoredMediaReadable(check)) {
    throw new Error('Обновлённый файл не подтверждён при чтении из IndexedDB');
  }

  updateMediaMetaInCache(prepared.id, prepared.meta);
  invalidateMediaUrlCache([prepared.id], { immediate: false });
  void requestPersistentStorage();
  return check!;
}

/**
 * Мягкая миграция старых Blob-записей в безопасный формат ArrayBuffer.
 * Никогда не удаляет и не теряет данные; пропускает уже мигрированные записи.
 */
export async function migrateLegacyBlobMediaRecords(): Promise<{
  total: number;
  migrated: number;
  failed: number;
}> {
  const db = await getDB();
  const keys = await db.getAllKeys('media');
  let migrated = 0;
  let failed = 0;

  for (const key of keys) {
    try {
      const rec = await db.get('media', key);
      if (!rec) continue;
      if (!isLegacyBlobRecord(rec as unknown as LegacyAwareMediaRecord)) {
        continue;
      }
      const prepared = await prepareMediaRecordForIdb(rec);
      await db.put('media', prepared);
      migrated++;
    } catch {
      failed++;
    }
  }

  if (migrated > 0) {
    invalidateMediaUrlCache(undefined, { immediate: false });
  }
  return { total: keys.length, migrated, failed };
}

export async function countLegacyBlobMediaRecords(): Promise<number> {
  try {
    const db = await getDB();
    const all = await db.getAll('media');
    return all.filter((rec) =>
      isLegacyBlobRecord(rec as unknown as LegacyAwareMediaRecord)
    ).length;
  } catch {
    return 0;
  }
}

export async function getMedia(id: string): Promise<MediaRecord | undefined> {
  const db = await getDB();
  return db.get('media', id);
}

export async function deleteMedia(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('media', id);
  invalidateThumbCache([id]);
}

export async function getAllMedia(): Promise<MediaRecord[]> {
  const db = await getDB();
  return db.getAll('media');
}

export async function getAllCustomMasters(): Promise<MasterProfile[]> {
  const db = await getDB();
  return db.getAll('masters');
}

export async function saveCustomMaster(master: MasterProfile): Promise<void> {
  const db = await getDB();
  await db.put('masters', { ...master, isCustom: true });
}

export async function deleteCustomMaster(id: string): Promise<{ unlinkedEntries: number }> {
  const db = await getDB();
  const tx = db.transaction(['masters', 'entries'], 'readwrite');
  const mStore = tx.objectStore('masters');
  const eStore = tx.objectStore('entries');

  await mStore.delete(id);
  const allEntries = await eStore.getAll();
  let unlinkedEntries = 0;
  for (const entry of allEntries) {
    if (Array.isArray(entry.masterIds) && entry.masterIds.includes(id)) {
      const updated: JournalEntry = {
        ...entry,
        masterIds: entry.masterIds.filter((mid) => mid !== id),
        updatedAt: Date.now(),
      };
      await eStore.put(updated);
      unlinkedEntries++;
    }
  }
  await tx.done;
  return { unlinkedEntries };
}

export async function getMergedMasters(): Promise<MasterProfile[]> {
  const custom = await getAllCustomMasters();
  const customMap = new Map(custom.map((m) => [m.id, m]));
  const mergedBuiltin = INITIAL_MASTERS.map((m) => customMap.get(m.id) ?? m);
  const extraCustom = custom.filter((m) => !INITIAL_MASTERS.some((b) => b.id === m.id));
  return [...mergedBuiltin, ...extraCustom];
}

export function getMaterialOptions(settings: AppSettings) {
  return {
    paper: Array.from(new Set([...DEFAULT_MATERIALS_OPTIONS.paper, ...settings.customMaterials.paper])),
    brush: Array.from(new Set([...DEFAULT_MATERIALS_OPTIONS.brush, ...settings.customMaterials.brush])),
    ink: Array.from(new Set([...DEFAULT_MATERIALS_OPTIONS.ink, ...settings.customMaterials.ink])),
  };
}

// ---------- Журнал последних загрузок / ошибок ----------

export async function addImportLog(log: ImportLogEntry): Promise<void> {
  try {
    const db = await getDB();
    await db.put('importLogs', log);
    const all = await db.getAll('importLogs');
    if (all.length > MAX_IMPORT_LOGS) {
      all.sort((a, b) => b.createdAt - a.createdAt);
      const excess = all.slice(MAX_IMPORT_LOGS);
      const tx = db.transaction('importLogs', 'readwrite');
      for (const item of excess) {
        void tx.objectStore('importLogs').delete(item.id);
      }
      await tx.done;
    }
  } catch {
    // Ignore log persistence failure
  }
}

export async function getImportLogs(): Promise<ImportLogEntry[]> {
  try {
    const db = await getDB();
    const list = await db.getAll('importLogs');
    return list.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function clearImportLogs(): Promise<void> {
  try {
    const db = await getDB();
    await db.clear('importLogs');
  } catch {
    // Ignore
  }
}

export async function testIndexedDbMediaRoundtrip(
  thumbBlob: Blob,
  fullBlob: Blob
): Promise<{ thumbBytes: number; fullBytes: number }> {
  const db = await getDB();
  const testId = `__diag_test_${Date.now()}`;
  const rec = await prepareMediaRecordForIdb({
    id: testId,
    thumbBlob,
    fullBlob,
    meta: {
      width: 1,
      height: 1,
      editState: { rotate: 0, cleanInk: false, contrast: 1, brightness: 1 },
      mimeType: fullBlob.type || 'image/jpeg',
    },
  });
  await db.put('media', rec);
  const readBack = await db.get('media', testId);
  await db.delete('media', testId);
  const fullBytes = readBack?.fullBuffer?.byteLength ?? 0;
  const thumbBytes = readBack?.thumbBuffer?.byteLength ?? 0;
  if (!readBack || fullBytes <= 0 || thumbBytes <= 0) {
    throw new Error('Контрольное чтение из IndexedDB вернуло пустой ArrayBuffer');
  }
  return { thumbBytes, fullBytes };
}

export function formatImportLogsReport(
  logs: ImportLogEntry[],
  breakdown?: DetailedStorageBreakdown | null,
  liveDiagnosticText?: string | null
): string {
  const lines: string[] = [
    `Отчёт диагностики «Мечта и тушь» · ${new Date().toLocaleString('ru-RU')}`,
  ];
  if (typeof navigator !== 'undefined') {
    lines.push(`Устройство/UA: ${navigator.userAgent}`);
  }
  if (breakdown) {
    lines.push(
      `Записи: ${breakdown.totalEntriesCount} (свои: ${breakdown.ownEntriesCount}, примеры: ${breakdown.demoEntriesCount})`,
      `Файлы media: ${breakdown.totalMediaCount} шт. (${formatBytes(breakdown.totalMediaBytes)}), осиротевших: ${breakdown.orphanedMediaCount} шт. (${formatBytes(breakdown.orphanedMediaBytes)})`,
      `Мастера (фото): ${breakdown.masterPhotoCount} шт. (${formatBytes(breakdown.masterPhotoBytes)})`,
      `Кэш черт: ${breakdown.strokeCharsCount} зн. (${formatBytes(breakdown.strokeApproxBytes)})`,
      `Кэш PWA: ${formatBytes(breakdown.pwaCacheBytes)}`,
      `Оценка браузера: ${formatBytes(breakdown.estimatedUsageBytes)}${breakdown.estimatedQuotaBytes ? ` из ${formatBytes(breakdown.estimatedQuotaBytes)}` : ''}`
    );
  }
  if (liveDiagnosticText && liveDiagnosticText.trim()) {
    lines.push('', 'Последний тест «Диагностика загрузки фото»:', liveDiagnosticText.trim());
  }
  const recentLogs = logs.slice(0, 10);
  lines.push('', `Последние операции импорта (${recentLogs.length}):`);
  if (recentLogs.length === 0) {
    lines.push('— нет записей о загрузках —');
  } else {
    for (const log of recentLogs) {
      const dt = new Date(log.createdAt).toLocaleString('ru-RU');
      lines.push(
        `[${dt}] режим=${log.kind} выбрано=${log.totalSelected} сохр.записей=${log.savedEntries} сохр.фото=${log.savedPhotos} ошибок=${log.failedCount}${log.cancelled ? ' (остановлено)' : ''}`
      );
      if (log.samples.length > 0) {
        lines.push(
          `  файлы: ${log.samples.map((s) => `${s.name} (${s.type || 'unknown'}, ${formatBytes(s.size)})`).join('; ')}`
        );
      }
      if (log.errors.length > 0) {
        for (const err of log.errors) {
          lines.push(`  ОШИБКА [${err.fileName}]: ${err.message}`);
        }
      }
    }
  }
  return lines.join('\n');
}

// ---------- Диагностика и выборочная очистка хранилища ----------

export interface StorageStats {
  entryCount: number;
  mediaCount: number;
  estimatedUsageBytes: number;
  estimatedQuotaBytes: number;
  persisted: boolean;
}

export interface DetailedStorageBreakdown extends ClassifiedStorageSummary {
  strokeCharsCount: number;
  strokePacksCount: number;
  strokeApproxBytes: number;
  pwaCacheCount: number;
  pwaCacheBytes: number;
  estimatedUsageBytes: number;
  estimatedQuotaBytes: number;
  persisted: boolean;
}

async function estimatePwaCacheUsage(): Promise<{ cacheCount: number; bytes: number }> {
  if (typeof caches === 'undefined') return { cacheCount: 0, bytes: 0 };
  try {
    const keys = await caches.keys();
    let bytes = 0;
    for (const key of keys) {
      const cache = await caches.open(key);
      const requests = await cache.keys();
      for (const req of requests) {
        const res = await cache.match(req);
        if (!res) continue;
        const lenHeader = res.headers.get('content-length');
        if (lenHeader && Number(lenHeader) > 0) {
          bytes += Number(lenHeader);
        } else {
          try {
            const buf = await res.clone().arrayBuffer();
            bytes += buf.byteLength;
          } catch {
            // Opaque response without readable body
          }
        }
      }
    }
    return { cacheCount: keys.length, bytes };
  } catch {
    return { cacheCount: 0, bytes: 0 };
  }
}

export async function getDetailedStorageBreakdown(): Promise<DetailedStorageBreakdown> {
  const db = await getDB();
  const [entries, media, customMasters, strokeRows, packsMeta, pwaCache] = await Promise.all([
    db.getAll('entries'),
    db.getAll('media'),
    db.getAll('masters'),
    db.getAll('strokeCache'),
    db.getAll('strokePacksMeta'),
    estimatePwaCacheUsage(),
  ]);

  const mediaSummaries = media.map((m) => ({
    id: m.id,
    bytes: getMediaByteSize(m as unknown as LegacyAwareMediaRecord),
  }));

  const classified = classifyStorageContents(entries, mediaSummaries, customMasters);

  const uniqueChars = new Set<string>();
  let singleApprox = 0;
  for (const r of strokeRows) {
    const s = String(r.char);
    uniqueChars.add(s.startsWith('jp:') ? s.slice(3) : s);
    if (!r.packId) {
      try {
        singleApprox += JSON.stringify(r.data ?? '').length;
      } catch {
        singleApprox += 1500;
      }
    }
  }
  const packsBytes = packsMeta.reduce((acc, p) => acc + (p.uncompressedBytes ?? 0), 0);
  const strokeApproxBytes = packsBytes + singleApprox;

  let estimatedUsageBytes = classified.totalMediaBytes + strokeApproxBytes + pwaCache.bytes;
  let estimatedQuotaBytes = 0;
  let persisted = false;

  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      estimatedUsageBytes = Math.max(estimatedUsageBytes, est.usage ?? 0);
      estimatedQuotaBytes = est.quota ?? 0;
    }
    if (typeof navigator !== 'undefined' && navigator.storage?.persisted) {
      persisted = await navigator.storage.persisted();
    }
  } catch {
    // Ignore unsupported browsers
  }

  return {
    ...classified,
    strokeCharsCount: uniqueChars.size,
    strokePacksCount: packsMeta.length,
    strokeApproxBytes,
    pwaCacheCount: pwaCache.cacheCount,
    pwaCacheBytes: pwaCache.bytes,
    estimatedUsageBytes,
    estimatedQuotaBytes,
    persisted,
  };
}

export async function getStorageStats(): Promise<StorageStats> {
  const b = await getDetailedStorageBreakdown();
  return {
    entryCount: b.totalEntriesCount,
    mediaCount: b.totalMediaCount,
    estimatedUsageBytes: b.estimatedUsageBytes,
    estimatedQuotaBytes: b.estimatedQuotaBytes,
    persisted: b.persisted,
  };
}

export interface SelectiveCleanupOptions {
  deleteDemoEntries?: boolean;
  deleteOrphanedMedia?: boolean;
  deleteStrokeData?: boolean;
  deleteMasterPhotos?: boolean;
  deleteAllOwnEntries?: boolean;
  clearPwaCaches?: boolean;
}

export interface SelectiveCleanupResult {
  deletedEntries: number;
  deletedMedia: number;
  clearedStrokes: boolean;
  clearedMasterPhotos: number;
  clearedPwaCaches: boolean;
}

export async function performSelectiveStorageCleanup(
  options: SelectiveCleanupOptions
): Promise<SelectiveCleanupResult> {
  const db = await getDB();
  const [entries, media, customMasters] = await Promise.all([
    db.getAll('entries'),
    db.getAll('media'),
    db.getAll('masters'),
  ]);

  const classified = classifyStorageContents(
    entries,
    media.map((m) => ({
      id: m.id,
      bytes: getMediaByteSize(m as unknown as LegacyAwareMediaRecord),
    })),
    customMasters
  );

  let deletedEntries = 0;
  let deletedMedia = 0;
  let clearedMasterPhotos = 0;

  const entryIdsToDelete: string[] = [];
  if (options.deleteDemoEntries) {
    entryIdsToDelete.push(...classified.demoEntryIds);
  }
  if (options.deleteAllOwnEntries) {
    entryIdsToDelete.push(...classified.ownEntryIds);
  }

  // Вычисляем оставшихся мастеров (если чистим фото мастеров — сбрасываем referencePhotoId)
  const nextMasters = options.deleteMasterPhotos
    ? customMasters.map((m) => ({ ...m, referencePhotoId: undefined }))
    : customMasters;

  const mediaIdsToDelete = new Set<string>();
  if (entryIdsToDelete.length > 0) {
    for (const mid of computeMediaIdsToDeleteForEntries(entries, entryIdsToDelete, nextMasters)) {
      mediaIdsToDelete.add(mid);
    }
  }
  if (options.deleteOrphanedMedia) {
    for (const mid of classified.orphanedMediaIds) {
      mediaIdsToDelete.add(mid);
    }
  }
  if (options.deleteMasterPhotos) {
    for (const mid of classified.masterPhotoIds) {
      // Удаляем только если больше не используется оставшимися записями
      const entrySet = new Set(entryIdsToDelete);
      const usedByRemainingEntry = entries.some(
        (e) =>
          !entrySet.has(e.id) &&
          (e.referencePhotoId === mid || e.photos.some((p) => p.mediaId === mid))
      );
      if (!usedByRemainingEntry) {
        mediaIdsToDelete.add(mid);
      }
      clearedMasterPhotos++;
    }
  }

  if (entryIdsToDelete.length > 0 || mediaIdsToDelete.size > 0 || options.deleteMasterPhotos) {
    const tx = db.transaction(['entries', 'media', 'masters'], 'readwrite');
    const eStore = tx.objectStore('entries');
    const mStore = tx.objectStore('media');
    const masterStore = tx.objectStore('masters');

    for (const eid of entryIdsToDelete) {
      void eStore.delete(eid);
      deletedEntries++;
    }
    for (const mid of mediaIdsToDelete) {
      void mStore.delete(mid);
      deletedMedia++;
    }
    if (options.deleteMasterPhotos) {
      for (const m of customMasters) {
        if (m.referencePhotoId) {
          const updated: MasterProfile = { ...m, referencePhotoId: undefined };
          void masterStore.put(updated);
        }
      }
    }
    await tx.done;
    invalidateThumbCache(Array.from(mediaIdsToDelete));
  }

  let clearedStrokes = false;
  if (options.deleteStrokeData) {
    await clearStrokeCache({ includePacks: true });
    clearedStrokes = true;
  }

  let clearedPwaCaches = false;
  if (options.clearPwaCaches && typeof caches !== 'undefined') {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg?.update();
      } catch {
        // Ignore offline SW update error
      }
    }
    clearedPwaCaches = true;
  }

  return {
    deletedEntries,
    deletedMedia,
    clearedStrokes,
    clearedMasterPhotos,
    clearedPwaCaches,
  };
}

export interface BackupManifest {
  app: string;
  version: number;
  exportedAt: string;
  entries: JournalEntry[];
  customMasters: MasterProfile[];
  settings: AppSettings;
  mediaMeta: Array<{ id: string; meta: MediaRecord['meta'] }>;
  bookmarks?: AppSettings['bookmarks'];
  kindNotesFavorites?: string[];
  kindNotesMode?: AppSettings['kindNotesMode'];
  studioDrafts?: StudioDrafts;
  masterPortraitMediaIds?: string[];
}

/**
 * Нормализация настроек при восстановлении резервной копии (поддерживает старые и новые .zip).
 */
export function mergeImportedSettings(
  current: AppSettings,
  parsed: Partial<BackupManifest>,
  mode: 'merge' | 'replace'
): AppSettings {
  const incomingSettings = parsed.settings;
  const incomingBookmarks = parsed.bookmarks ?? incomingSettings?.bookmarks;
  const incomingFavNotes = parsed.kindNotesFavorites ?? incomingSettings?.kindNotesFavorites;
  const incomingNotesMode = parsed.kindNotesMode ?? incomingSettings?.kindNotesMode;

  if (mode === 'replace' && incomingSettings) {
    return {
      ...DEFAULT_SETTINGS,
      ...incomingSettings,
      seal: { ...DEFAULT_SETTINGS.seal, ...(incomingSettings.seal ?? {}) },
      bookmarks: incomingBookmarks ?? { masters: [], works: [], styles: [] },
      kindNotesFavorites: incomingFavNotes ?? [],
      kindNotesMode: incomingNotesMode ?? 'all',
      onboardingDone: true,
    };
  }

  // Merge mode: combine bookmarks and favorite kind notes without overwriting user theme/seal
  const curBm = current.bookmarks ?? { masters: [], works: [], styles: [] };
  const mergedBookmarks = incomingBookmarks
    ? {
        masters: Array.from(new Set([...curBm.masters, ...(incomingBookmarks.masters ?? [])])),
        works: Array.from(new Set([...curBm.works, ...(incomingBookmarks.works ?? [])])),
        styles: Array.from(new Set([...curBm.styles, ...(incomingBookmarks.styles ?? [])])),
      }
    : curBm;

  const mergedFavNotes = incomingFavNotes
    ? Array.from(new Set([...(current.kindNotesFavorites ?? []), ...incomingFavNotes]))
    : current.kindNotesFavorites ?? [];

  return {
    ...current,
    bookmarks: mergedBookmarks,
    kindNotesFavorites: mergedFavNotes,
    ...(incomingNotesMode && !current.kindNotesMode ? { kindNotesMode: incomingNotesMode } : {}),
  };
}

/**
 * Экспорт полной резервной копии (JSON + все media ArrayBuffer + закладки + любимые записки
 * + черновики студии + портреты/образцы мастеров) в .zip
 */
export async function exportBackupZip(): Promise<{ blob: Blob; filename: string }> {
  const [entries, media, customMasters, settings, lessonNotes] = await Promise.all([
    getAllEntries(),
    getAllMedia(),
    getAllCustomMasters(),
    loadSettings(),
    getAllLessonNotes(),
  ]);

  const masterPortraitMediaIds = customMasters
    .map((m) => m.referencePhotoId)
    .filter((id): id is string => Boolean(id));

  const studioDrafts = loadStudioDrafts(settings.seal.enabledByDefault);

  const zip = new JSZip();
  const manifest: BackupManifest = {
    app: 'yume-calligraphy-diary',
    version: 2,
    exportedAt: new Date().toISOString(),
    entries,
    customMasters,
    settings,
    mediaMeta: media.map((m) => ({
      id: m.id,
      meta: m.meta,
    })),
    bookmarks: settings.bookmarks ?? { masters: [], works: [], styles: [] },
    kindNotesFavorites: settings.kindNotesFavorites ?? [],
    kindNotesMode: settings.kindNotesMode ?? 'all',
    studioDrafts,
    masterPortraitMediaIds,
  };

  zip.file('data.json', JSON.stringify(manifest, null, 2));
  zip.file('lessonNotes.json', JSON.stringify(lessonNotes, null, 2));
  const mediaFolder = zip.folder('media');
  if (mediaFolder) {
    for (const m of media) {
      const mime = m.meta?.mimeType || 'image/jpeg';
      const full = mediaFieldToBlob(m.fullBuffer ?? m.fullBlob, mime);
      const thumb = mediaFieldToBlob(m.thumbBuffer ?? m.thumbBlob, 'image/jpeg');
      if (full) mediaFolder.file(`${m.id}_full.jpg`, full);
      if (thumb) mediaFolder.file(`${m.id}_thumb.jpg`, thumb);
    }
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  const dateStr = new Date().toISOString().slice(0, 10);
  const nextSettings: AppSettings = {
    ...settings,
    lastBackupAt: Date.now(),
    entriesCountAtLastBackup: getRealEntriesCount(entries),
  };
  await saveSettings(nextSettings);

  return {
    blob,
    filename: `yume-calligraphy-backup-${dateStr}.zip`,
  };
}

/**
 * Импорт резервной копии .zip (режим слияния или полной замены).
 * Полностью обратно совместим со старыми архивами version 1.
 */
export async function importBackupZip(
  file: File,
  mode: 'merge' | 'replace'
): Promise<{
  entriesImported: number;
  mediaImported: number;
  mastersImported: number;
  lessonNotesImported: number;
}> {
  const zip = await JSZip.loadAsync(file);
  const dataFile = zip.file('data.json');
  if (!dataFile) {
    throw new Error('В архиве не найден файл data.json');
  }
  const text = await dataFile.async('string');
  const parsed = JSON.parse(text) as Partial<BackupManifest>;

  if (!parsed || !Array.isArray(parsed.entries)) {
    throw new Error('Некорректный формат резервной копии');
  }

  const db = await getDB();
  const currentSettings = await loadSettings();
  if (mode === 'replace') {
    const clearTx = db.transaction(['entries', 'media', 'masters'], 'readwrite');
    await Promise.all([
      clearTx.objectStore('entries').clear(),
      clearTx.objectStore('media').clear(),
      clearTx.objectStore('masters').clear(),
    ]);
    await clearTx.done;
    invalidateThumbCache();
  }

  let mediaImported = 0;
  for (const mm of parsed.mediaMeta ?? []) {
    const fullEntry = zip.file(`media/${mm.id}_full.jpg`);
    const thumbEntry = zip.file(`media/${mm.id}_thumb.jpg`);
    if (fullEntry && thumbEntry) {
      const [fullArr, thumbArr] = await Promise.all([
        fullEntry.async('arraybuffer'),
        thumbEntry.async('arraybuffer'),
      ]);
      const prepared = await prepareMediaRecordForIdb({
        id: mm.id,
        fullBuffer: fullArr,
        thumbBuffer: thumbArr,
        meta: mm.meta,
      });
      await db.put('media', prepared);
      mediaImported++;
    }
  }

  for (const entry of parsed.entries) {
    await db.put('entries', entry);
  }

  let mastersImported = 0;
  for (const master of parsed.customMasters ?? []) {
    await db.put('masters', { ...master, isCustom: true });
    mastersImported++;
  }

  const nextSettings = mergeImportedSettings(currentSettings, parsed, mode);
  await db.put('settings', {
    id: 'app',
    data: nextSettings,
  });

  if (parsed.studioDrafts && (mode === 'replace' || typeof window !== 'undefined')) {
    saveStudioDrafts(
      normalizeStudioDrafts(parsed.studioDrafts, nextSettings.seal.enabledByDefault)
    );
  }

  let lessonNotesImported = 0;
  const lessonNotesFile = zip.file('lessonNotes.json');
  if (lessonNotesFile) {
    try {
      const notesRaw = JSON.parse(await lessonNotesFile.async('string')) as unknown;
      const sanitizedNotes = sanitizeImportedLessonNotes(notesRaw);
      if (mode === 'replace') {
        const clearNotesTx = db.transaction('lessonNotes', 'readwrite');
        await clearNotesTx.objectStore('lessonNotes').clear();
        await clearNotesTx.done;
      }
      if (sanitizedNotes.length > 0) {
        const notesTx = db.transaction('lessonNotes', 'readwrite');
        for (const note of sanitizedNotes) {
          await notesTx.objectStore('lessonNotes').put(note);
        }
        await notesTx.done;
        lessonNotesImported = sanitizedNotes.length;
      }
    } catch {
      // Старые или повреждённые lessonNotes.json не должны ломать импорт основного журнала
    }
  }

  return {
    entriesImported: parsed.entries.length,
    mediaImported,
    mastersImported,
    lessonNotesImported,
  };
}

// ---------- Временное хранилище кадров для Экспресс-коллажа / Анимации (ArrayBuffer only) ----------

async function prepareTempFrameForIdb(frame: TempFrameRecord): Promise<TempFrameRecord> {
  const fullBuffer = await mediaFieldToBuffer(frame.fullBuffer);
  const thumbBuffer = await mediaFieldToBuffer(frame.thumbBuffer);
  if (!fullBuffer || !thumbBuffer || fullBuffer.byteLength <= 0 || thumbBuffer.byteLength <= 0) {
    throw new Error('Временный кадр содержит пустой ArrayBuffer');
  }
  return {
    id: frame.id,
    order: frame.order,
    createdAt: frame.createdAt,
    fullBuffer,
    thumbBuffer,
    mimeType: frame.mimeType || 'image/jpeg',
    width: frame.width,
    height: frame.height,
    rotate: frame.rotate,
    toneMode: frame.toneMode,
  };
}

export async function getAllTempFrames(): Promise<TempFrameRecord[]> {
  try {
    const db = await getDB();
    const all = await db.getAll('tempFrames');
    return all.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

export async function putTempFrame(frame: TempFrameRecord): Promise<void> {
  const prepared = await prepareTempFrameForIdb(frame);
  const db = await getDB();
  await db.put('tempFrames', prepared);
}

export async function putTempFramesBatch(frames: TempFrameRecord[]): Promise<void> {
  if (frames.length === 0) return;
  const prepared: TempFrameRecord[] = [];
  for (const frame of frames) {
    prepared.push(await prepareTempFrameForIdb(frame));
  }
  const db = await getDB();
  const tx = db.transaction('tempFrames', 'readwrite');
  const store = tx.objectStore('tempFrames');
  for (const item of prepared) {
    void store.put(item);
  }
  await tx.done;
}

export async function deleteTempFrame(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('tempFrames', id);
}

export async function clearAllTempFrames(): Promise<void> {
  try {
    const db = await getDB();
    await db.clear('tempFrames');
  } catch {
    // Ignore storage cleanup errors
  }
}

export async function pruneExpiredTempFrames(now = Date.now()): Promise<number> {
  try {
    const db = await getDB();
    const all = await db.getAll('tempFrames');
    const expiredIds = all.filter((f) => isTempFrameExpired(f.createdAt, now)).map((f) => f.id);
    if (expiredIds.length === 0) return 0;
    const tx = db.transaction('tempFrames', 'readwrite');
    for (const id of expiredIds) {
      void tx.objectStore('tempFrames').delete(id);
    }
    await tx.done;
    return expiredIds.length;
  } catch {
    return 0;
  }
}

function editStateForTempTone(frame: TempFrameRecord): PhotoEditState {
  return {
    ...DEFAULT_EDIT_STATE,
    rotate: frame.rotate,
    cleanInk: frame.toneMode === 'cleanInk',
    autoPaper: frame.toneMode === 'autoPaper',
  };
}

export async function commitTempFramesToJournal(params: {
  frames: TempFrameRecord[];
  mode: 'series' | 'separate';
  tradition: Tradition | null;
  masterIds: string[];
  styleId: string;
  date: string;
  note?: string;
  monument?: string;
}): Promise<JournalEntry[]> {
  const { frames, mode, tradition, masterIds, styleId, date, note = '', monument = '' } = params;
  if (frames.length === 0) return [];

  const created: JournalEntry[] = [];
  const baseTime = Date.now();

  if (mode === 'series') {
    const mediaRecords: MediaRecord[] = [];
    const photos: PhotoItem[] = [];
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      const mediaId = createId('media');
      const photoId = createId('photo');
      const editState = editStateForTempTone(f);
      const fullBuf = f.fullBuffer.slice(0);
      const thumbBuf = f.thumbBuffer.slice(0);
      mediaRecords.push({
        id: mediaId,
        fullBuffer: fullBuf,
        thumbBuffer: thumbBuf,
        meta: {
          width: f.width,
          height: f.height,
          editState,
          mimeType: f.mimeType || 'image/jpeg',
        },
      });
      photos.push({
        id: photoId,
        mediaId,
        addedAt: baseTime + i,
        editState,
      });
    }
    const entry: JournalEntry = {
      id: createId('entry'),
      date,
      createdAt: baseTime,
      updatedAt: baseTime,
      tradition,
      masterIds,
      styleId,
      monument,
      note,
      materials: {},
      favorite: false,
      needsReview: false,
      coverPhotoId: photos[0].id,
      photos,
    };
    await saveEntryAndMediaAtomic(entry, mediaRecords);
    created.push(entry);
  } else {
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      const mediaId = createId('media');
      const photoId = createId('photo');
      const editState = editStateForTempTone(f);
      const mediaRec: MediaRecord = {
        id: mediaId,
        fullBuffer: f.fullBuffer.slice(0),
        thumbBuffer: f.thumbBuffer.slice(0),
        meta: {
          width: f.width,
          height: f.height,
          editState,
          mimeType: f.mimeType || 'image/jpeg',
        },
      };
      const entry: JournalEntry = {
        id: createId('entry'),
        date,
        createdAt: baseTime + i,
        updatedAt: baseTime + i,
        tradition,
        masterIds,
        styleId,
        monument,
        note,
        materials: {},
        favorite: false,
        needsReview: false,
        coverPhotoId: photoId,
        photos: [{ id: photoId, mediaId, addedAt: baseTime + i, editState }],
      };
      await saveEntryAndMediaAtomic(entry, [mediaRec]);
      created.push(entry);
    }
  }

  await clearAllTempFrames();
  return created;
}

// ---------- Заметки с занятия (lessonNotes — строго аддитивное хранилище) ----------

export async function getAllLessonNotes(): Promise<LessonNote[]> {
  try {
    const db = await getDB();
    const list = await db.getAll('lessonNotes');
    return list.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function getLessonNotesByDate(dateKey: string): Promise<LessonNote[]> {
  try {
    const db = await getDB();
    const list = await db.getAllFromIndex('lessonNotes', 'by-date', dateKey);
    return list.sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

export async function putLessonNote(note: LessonNote): Promise<LessonNote> {
  const db = await getDB();
  const normalized: LessonNote = {
    ...note,
    date: note.date || getLocalDateKey(),
    tags: Array.isArray(note.tags) ? Array.from(new Set(note.tags)) : [],
    updatedAt: note.updatedAt || Date.now(),
  };
  await db.put('lessonNotes', normalized);
  return normalized;
}

export async function deleteLessonNote(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('lessonNotes', id);
}

