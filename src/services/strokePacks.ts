import {
  deletePackById,
  getInstalledPacksMeta,
  requestPersistentStorage,
  savePackMeta,
  saveStrokeBatch,
  type InstalledStrokePackMeta,
  type StrokeCacheRow,
} from '../utils/db';

export interface StrokePackManifestEntry {
  id: string;
  title: string;
  description: string;
  lang: 'cn' | 'jp';
  count: number;
  downloadBytes: number;
  uncompressedBytes: number;
  file: string;
  source: string;
  license: string;
}

export interface StrokePacksManifest {
  version: number;
  generatedAt: string;
  packs: StrokePackManifestEntry[];
}

export interface PackDownloadProgress {
  phase: 'downloading' | 'decompressing' | 'saving';
  receivedBytes: number;
  totalBytes: number;
  savedChars: number;
  totalChars: number;
  percent: number;
}

export interface StoragePreflight {
  enoughSpace: boolean;
  freeBytes: number | null;
  quotaBytes: number | null;
  isCellular: boolean;
}

const CUSTOM_BASE_URL_KEY = 'yume_stroke_packs_base_url_v1';
const BATCH_SIZE = 250;

export function getStrokePacksBaseUrl(): string {
  try {
    const saved = localStorage.getItem(CUSTOM_BASE_URL_KEY)?.trim();
    if (saved) return saved.replace(/\/+$/, '');
  } catch {
    // Ignore storage access errors
  }
  const envUrl = import.meta.env?.VITE_STROKE_PACKS_URL as string | undefined;
  if (envUrl && envUrl.trim()) {
    return envUrl.trim().replace(/\/+$/, '');
  }
  return './stroke-packs';
}

export function setStrokePacksBaseUrl(url: string): void {
  try {
    const cleaned = url.trim().replace(/\/+$/, '');
    if (cleaned) {
      localStorage.setItem(CUSTOM_BASE_URL_KEY, cleaned);
    } else {
      localStorage.removeItem(CUSTOM_BASE_URL_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function formatPackBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 КБ';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} МБ`;
}

export async function fetchBuiltInStrokeCount(): Promise<number> {
  try {
    const res = await fetch('./strokes/manifest.json');
    if (!res.ok) return 0;
    const data = (await res.json()) as { chars?: string[] };
    return Array.isArray(data.chars) ? data.chars.length : 0;
  } catch {
    return 0;
  }
}

export async function fetchStrokePacksManifest(): Promise<StrokePacksManifest | null> {
  const baseUrl = getStrokePacksBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/manifest.json`, { cache: 'no-cache' });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (contentType.includes('text/html')) return null;
    const parsed = (await res.json()) as StrokePacksManifest;
    if (!parsed || !Array.isArray(parsed.packs)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function listInstalledStrokePacks(): Promise<InstalledStrokePackMeta[]> {
  return getInstalledPacksMeta();
}

export async function isJpPackInstalled(): Promise<boolean> {
  const installed = await getInstalledPacksMeta();
  return installed.some((p) => p.id === 'jp-extra' || p.lang === 'jp');
}

export async function checkStorageAndConnection(requiredBytes: number): Promise<StoragePreflight> {
  let freeBytes: number | null = null;
  let quotaBytes: number | null = null;
  let enoughSpace = true;

  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number' && typeof est.usage === 'number') {
        quotaBytes = est.quota;
        freeBytes = Math.max(0, est.quota - est.usage);
        // Require a little headroom for IndexedDB overhead
        enoughSpace = freeBytes > requiredBytes * 1.4;
      }
    }
  } catch {
    // Ignore unsupported StorageManager API
  }

  let isCellular = false;
  try {
    const conn = (navigator as Navigator & {
      connection?: { type?: string; saveData?: boolean };
    }).connection;
    if (conn) {
      if (conn.type === 'cellular' || conn.saveData) {
        isCellular = true;
      }
    }
  } catch {
    // Ignore unsupported Network Information API
  }

  return { enoughSpace, freeBytes, quotaBytes, isCellular };
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

async function decompressGzipOrPlainJson(buffer: Uint8Array): Promise<string> {
  const isGzip = buffer.byteLength >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;
  if (!isGzip) {
    return new TextDecoder('utf-8').decode(buffer);
  }
  if (typeof DecompressionStream !== 'function') {
    throw new Error(
      'Ваш браузер не поддерживает распаковку gzip-пакетов (нужен Chrome 80+, Safari 16.4+ или Firefox 113+).'
    );
  }
  const copy = new Uint8Array(buffer.byteLength);
  copy.set(buffer);
  const blob = new Blob([copy]);
  const stream = blob.stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

export async function downloadAndInstallPack(
  entry: StrokePackManifestEntry,
  onProgress: (progress: PackDownloadProgress) => void,
  signal?: AbortSignal
): Promise<InstalledStrokePackMeta> {
  const baseUrl = getStrokePacksBaseUrl();
  const url = `${baseUrl}/${entry.file}`;

  const res = await fetch(url, { signal, cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Не удалось загрузить пакет «${entry.title}» (HTTP ${res.status}).`);
  }

  const contentEncoding = (res.headers.get('content-encoding') ?? '').toLowerCase();
  const isAutoDecompressed = contentEncoding.includes('gzip');
  const headerLen = Number(res.headers.get('content-length') ?? 0);
  const totalBytes = isAutoDecompressed
    ? entry.uncompressedBytes
    : headerLen > 0
    ? headerLen
    : entry.downloadBytes;

  let receivedBytes = 0;
  let combined: Uint8Array;

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        receivedBytes += value.byteLength;
        const pct = totalBytes > 0 ? Math.min(60, Math.round((receivedBytes / totalBytes) * 60)) : 30;
        onProgress({
          phase: 'downloading',
          receivedBytes,
          totalBytes: Math.max(totalBytes, receivedBytes),
          savedChars: 0,
          totalChars: entry.count,
          percent: pct,
        });
      }
    }
    combined = new Uint8Array(receivedBytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    const arr = await res.arrayBuffer();
    combined = new Uint8Array(arr);
    receivedBytes = combined.byteLength;
    onProgress({
      phase: 'downloading',
      receivedBytes,
      totalBytes: Math.max(totalBytes, receivedBytes),
      savedChars: 0,
      totalChars: entry.count,
      percent: 60,
    });
  }

  if (signal?.aborted) {
    throw new DOMException('Загрузка отменена', 'AbortError');
  }

  onProgress({
    phase: 'decompressing',
    receivedBytes,
    totalBytes: Math.max(totalBytes, receivedBytes),
    savedChars: 0,
    totalChars: entry.count,
    percent: 65,
  });

  const jsonText = await decompressGzipOrPlainJson(combined);

  if (signal?.aborted) {
    throw new DOMException('Загрузка отменена', 'AbortError');
  }

  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  const entries = Object.entries(parsed);
  const totalChars = entries.length;
  const now = Date.now();

  for (let i = 0; i < totalChars; i += BATCH_SIZE) {
    if (signal?.aborted) {
      throw new DOMException('Загрузка отменена', 'AbortError');
    }
    const slice = entries.slice(i, i + BATCH_SIZE);
    const rows: StrokeCacheRow[] = slice.map(([glyph, data]) => ({
      char: entry.lang === 'jp' ? `jp:${glyph}` : glyph,
      data,
      savedAt: now,
      packId: entry.id,
      lang: entry.lang,
    }));
    await saveStrokeBatch(rows);

    const savedChars = Math.min(totalChars, i + slice.length);
    const pct = totalChars > 0 ? 68 + Math.round((savedChars / totalChars) * 32) : 100;
    onProgress({
      phase: 'saving',
      receivedBytes,
      totalBytes,
      savedChars,
      totalChars,
      percent: pct,
    });
    await yieldFrame();
  }

  const meta: InstalledStrokePackMeta = {
    id: entry.id,
    title: entry.title,
    lang: entry.lang,
    count: totalChars,
    downloadBytes: entry.downloadBytes,
    uncompressedBytes: entry.uncompressedBytes,
    source: entry.source,
    license: entry.license,
    installedAt: Date.now(),
  };

  await savePackMeta(meta);
  void requestPersistentStorage();

  return meta;
}

export async function removeStrokePack(packId: string): Promise<number> {
  return deletePackById(packId);
}
