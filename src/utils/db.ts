import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import JSZip from 'jszip';
import { DEFAULT_MATERIALS_OPTIONS, INITIAL_MASTERS } from '../data/catalog';
import type { AppSettings, JournalEntry, MasterProfile, MediaRecord } from '../types/models';

const DB_NAME = 'yume-calligraphy-db';
const DB_VERSION = 3;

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

export async function deleteEntry(entryId: string): Promise<void> {
  const db = await getDB();
  const entry = await db.get('entries', entryId);
  const tx = db.transaction(['entries', 'media'], 'readwrite');
  await tx.objectStore('entries').delete(entryId);
  if (entry) {
    const mediaStore = tx.objectStore('media');
    for (const p of entry.photos) {
      await mediaStore.delete(p.mediaId);
    }
    if (entry.referencePhotoId) {
      await mediaStore.delete(entry.referencePhotoId);
    }
  }
  await tx.done;
}

export async function saveMedia(record: MediaRecord): Promise<void> {
  const db = await getDB();
  await db.put('media', record);
  void requestPersistentStorage();
}

export async function getMedia(id: string): Promise<MediaRecord | undefined> {
  const db = await getDB();
  return db.get('media', id);
}

export async function deleteMedia(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('media', id);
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
  return [...INITIAL_MASTERS, ...custom];
}

export function getMaterialOptions(settings: AppSettings) {
  return {
    paper: Array.from(new Set([...DEFAULT_MATERIALS_OPTIONS.paper, ...settings.customMaterials.paper])),
    brush: Array.from(new Set([...DEFAULT_MATERIALS_OPTIONS.brush, ...settings.customMaterials.brush])),
    ink: Array.from(new Set([...DEFAULT_MATERIALS_OPTIONS.ink, ...settings.customMaterials.ink])),
  };
}

export interface StorageStats {
  entryCount: number;
  mediaCount: number;
  estimatedUsageBytes: number;
  estimatedQuotaBytes: number;
  persisted: boolean;
}

export async function getStorageStats(): Promise<StorageStats> {
  const [entries, media] = await Promise.all([getAllEntries(), getAllMedia()]);
  let blobSum = 0;
  for (const m of media) {
    blobSum += (m.fullBlob?.size ?? 0) + (m.thumbBlob?.size ?? 0);
  }
  let usage = blobSum;
  let quota = 0;
  let persisted = false;
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      usage = Math.max(blobSum, est.usage ?? 0);
      quota = est.quota ?? 0;
    }
    if (navigator.storage?.persisted) {
      persisted = await navigator.storage.persisted();
    }
  } catch {
    // Ignore
  }
  return {
    entryCount: entries.length,
    mediaCount: media.length,
    estimatedUsageBytes: usage,
    estimatedQuotaBytes: quota,
    persisted,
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

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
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
