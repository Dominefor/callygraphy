import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import JSZip from 'jszip';
import { DEFAULT_MATERIALS_OPTIONS, INITIAL_MASTERS } from '../data/catalog';
import { invalidateThumbCache } from '../hooks/thumbCache';
import { invalidateMediaUrlCache, updateMediaMetaInCache } from '../services/mediaUrlCache';
import type {
  AppSettings,
  ImportLogEntry,
  JournalEntry,
  MasterProfile,
  MediaRecord,
  PhotoEditState,
} from '../types/models';
import { formatBytes } from './analytics';
import {
  classifyStorageContents,
  type ClassifiedStorageSummary,
  computeMediaIdsToDeleteForEntries,
} from './storageDiagnostics';

const DB_NAME = 'yume-calligraphy-db';
const DB_VERSION = 4;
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

function assertValidMediaRecord(rec: MediaRecord): void {
  if (!(rec.fullBlob instanceof Blob) || rec.fullBlob.size <= 0) {
    throw new Error(`Пустой fullBlob для ${rec.id}`);
  }
  if (!(rec.thumbBlob instanceof Blob) || rec.thumbBlob.size <= 0) {
    throw new Error(`Пустой thumbBlob для ${rec.id}`);
  }
}

/**
 * Атомарно сохраняет запись и все её сжатые MediaRecord в ОДНОЙ короткой транзакции IndexedDB
 * (никаких await compress/fetch внутри транзакции — исключает TransactionInactiveError на iOS и осиротевшие media).
 */
export async function saveEntryAndMediaAtomic(
  entry: JournalEntry,
  mediaRecords: MediaRecord[]
): Promise<void> {
  for (const rec of mediaRecords) {
    assertValidMediaRecord(rec);
  }
  const db = await getDB();
  const tx = db.transaction(['media', 'entries'], 'readwrite');
  const mediaStore = tx.objectStore('media');
  const entryStore = tx.objectStore('entries');
  for (const rec of mediaRecords) {
    void mediaStore.put(rec);
  }
  void entryStore.put(entry);
  await tx.done;

  // Проверяем, что запись и все медиафайлы реально доступны при чтении из IndexedDB
  const savedEntry = await db.get('entries', entry.id);
  if (!savedEntry) {
    throw new Error('Запись не подтверждена при контрольном чтении из IndexedDB');
  }
  for (const rec of mediaRecords) {
    const check = await db.get('media', rec.id);
    if (!check || !(check.fullBlob instanceof Blob) || check.fullBlob.size <= 0 || !(check.thumbBlob instanceof Blob) || check.thumbBlob.size <= 0) {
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
  assertValidMediaRecord(record);
  const nextRecord: MediaRecord = {
    ...record,
    meta: {
      ...record.meta,
      rev: Date.now(),
    },
  };
  const db = await getDB();
  await db.put('media', nextRecord);
  invalidateMediaUrlCache([record.id], { immediate: false });
  void requestPersistentStorage();
}

/**
 * Неразрушающее обновление фильтров/тонов (например, «Чистая тушь», яркость, контраст):
 * не трогает fullBlob/thumbBlob и не отзывает ObjectURL — обновляет только meta.editState
 * и синхронно уведомляет кэш/UI.
 */
export async function saveMediaEditStateOnly(
  mediaId: string,
  editState: PhotoEditState,
  entryId?: string
): Promise<MediaRecord['meta']> {
  const db = await getDB();
  const tx = db.transaction(entryId ? ['media', 'entries'] : ['media'], 'readwrite');
  const mediaStore = tx.objectStore('media');
  const existing = await mediaStore.get(mediaId);
  if (!existing) {
    throw new Error('Файл изображения не найден в IndexedDB');
  }
  const nextMeta: MediaRecord['meta'] = {
    ...existing.meta,
    editState: { ...editState },
  };
  await mediaStore.put({
    ...existing,
    meta: nextMeta,
  });

  if (entryId) {
    const entryStore = tx.objectStore('entries');
    const entry = await entryStore.get(entryId);
    if (entry) {
      await entryStore.put({ ...entry, updatedAt: Date.now() });
    }
  }

  await tx.done;
  updateMediaMetaInCache(mediaId, nextMeta);
  return nextMeta;
}

/**
 * Атомарно сохраняет запечённые геометрические правки (поворот, кадрирование, перспектива)
 * с проверкой размеров Blob, обновлением версии rev и отложенной инвалидацией старого ObjectURL.
 */
export async function saveMediaGeometryAtomic(
  record: MediaRecord,
  entryId?: string
): Promise<MediaRecord> {
  assertValidMediaRecord(record);
  const nextRev = Math.max(Date.now(), (record.meta.rev ?? 0) + 1);
  const nextRecord: MediaRecord = {
    ...record,
    meta: {
      ...record.meta,
      rev: nextRev,
      geometryBaked: true,
    },
  };

  const db = await getDB();
  const tx = db.transaction(entryId ? ['media', 'entries'] : ['media'], 'readwrite');
  const mediaStore = tx.objectStore('media');
  void mediaStore.put(nextRecord);

  if (entryId) {
    const entryStore = tx.objectStore('entries');
    const entry = await entryStore.get(entryId);
    if (entry) {
      void entryStore.put({ ...entry, updatedAt: Date.now() });
    }
  }
  await tx.done;

  const check = await db.get('media', nextRecord.id);
  if (
    !check ||
    !(check.fullBlob instanceof Blob) ||
    check.fullBlob.size <= 0 ||
    !(check.thumbBlob instanceof Blob) ||
    check.thumbBlob.size <= 0
  ) {
    throw new Error('Обновлённый файл не подтверждён при чтении из IndexedDB');
  }

  updateMediaMetaInCache(nextRecord.id, nextRecord.meta);
  invalidateMediaUrlCache([nextRecord.id], { immediate: false });
  void requestPersistentStorage();
  return check;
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

export async function deleteCustomMaster(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('masters', id);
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
  const rec: MediaRecord = {
    id: testId,
    thumbBlob,
    fullBlob,
    meta: {
      width: 1,
      height: 1,
      editState: { rotate: 0, cleanInk: false, contrast: 1, brightness: 1 },
      mimeType: fullBlob.type || 'image/jpeg',
    },
  };
  await db.put('media', rec);
  const readBack = await db.get('media', testId);
  await db.delete('media', testId);
  if (!readBack || readBack.fullBlob.size <= 0 || readBack.thumbBlob.size <= 0) {
    throw new Error('Контрольное чтение из IndexedDB вернуло пустой Blob');
  }
  return {
    thumbBytes: readBack.thumbBlob.size,
    fullBytes: readBack.fullBlob.size,
  };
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
    bytes: (m.fullBlob?.size ?? 0) + (m.thumbBlob?.size ?? 0),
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
      bytes: (m.fullBlob?.size ?? 0) + (m.thumbBlob?.size ?? 0),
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

/**
 * Экспорт полной резервной копии (JSON + все fullBlob/thumbBlob + метаданные) в .zip
 */
export async function exportBackupZip(): Promise<{ blob: Blob; filename: string }> {
  const [entries, media, customMasters, settings] = await Promise.all([
    getAllEntries(),
    getAllMedia(),
    getAllCustomMasters(),
    loadSettings(),
  ]);

  const zip = new JSZip();
  const manifest = {
    app: 'yume-calligraphy-diary',
    version: 1,
    exportedAt: new Date().toISOString(),
    entries,
    customMasters,
    settings,
    mediaMeta: media.map((m) => ({
      id: m.id,
      meta: m.meta,
    })),
  };

  zip.file('data.json', JSON.stringify(manifest, null, 2));
  const mediaFolder = zip.folder('media');
  if (mediaFolder) {
    for (const m of media) {
      mediaFolder.file(`${m.id}_full.jpg`, m.fullBlob);
      mediaFolder.file(`${m.id}_thumb.jpg`, m.thumbBlob);
    }
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  const dateStr = new Date().toISOString().slice(0, 10);
  const nextSettings: AppSettings = { ...settings, lastBackupAt: Date.now() };
  await saveSettings(nextSettings);

  return {
    blob,
    filename: `yume-calligraphy-backup-${dateStr}.zip`,
  };
}

/**
 * Импорт резервной копии .zip (режим слияния или полной замены).
 */
export async function importBackupZip(
  file: File,
  mode: 'merge' | 'replace'
): Promise<{ entriesImported: number; mediaImported: number; mastersImported: number }> {
  const zip = await JSZip.loadAsync(file);
  const dataFile = zip.file('data.json');
  if (!dataFile) {
    throw new Error('В архиве не найден файл data.json');
  }
  const text = await dataFile.async('string');
  const parsed = JSON.parse(text) as {
    app?: string;
    entries?: JournalEntry[];
    customMasters?: MasterProfile[];
    settings?: AppSettings;
    mediaMeta?: Array<{ id: string; meta: MediaRecord['meta'] }>;
  };

  if (!parsed || !Array.isArray(parsed.entries)) {
    throw new Error('Некорректный формат резервной копии');
  }

  const db = await getDB();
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
      const fullBlob = new Blob([fullArr], { type: mm.meta?.mimeType || 'image/jpeg' });
      const thumbBlob = new Blob([thumbArr], { type: 'image/jpeg' });
      await db.put('media', {
        id: mm.id,
        fullBlob,
        thumbBlob,
        meta: mm.meta,
      });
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

  if (parsed.settings && mode === 'replace') {
    await db.put('settings', {
      id: 'app',
      data: { ...DEFAULT_SETTINGS, ...parsed.settings, onboardingDone: true },
    });
  }

  return {
    entriesImported: parsed.entries.length,
    mediaImported,
    mastersImported,
  };
}
