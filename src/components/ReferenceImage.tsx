import { useEffect, useRef, useState } from 'react';
import { Maximize2, RefreshCw, Upload } from 'lucide-react';
import type { ReferenceAsset } from '../data/referenceAssets';
import { TRADITION_META } from '../data/catalog';
import { useMediaUrl } from '../hooks/useMediaUrl';
import { TraditionFlowerBadge } from './brand/TraditionFlowerBadge';
import { ImageViewerModal } from './ImageViewerModal';

const COMMONS_CACHE_KEY = 'yume_commons_thumb_cache_v2';
const COMMONS_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 дней
const COMMONS_BATCH_LIMIT = 20;

interface CachedCommonsEntry {
  url: string | null;
  ts: number;
}

const memoryCache = new Map<string, CachedCommonsEntry>();
const inflightResolvers = new Map<string, Promise<string | null>>();
let storageHydrated = false;

function hydrateCacheFromStorage() {
  if (storageHydrated) return;
  storageHydrated = true;
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(COMMONS_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedCommonsEntry>;
    const now = Date.now();
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.ts === 'number' && now - v.ts < COMMONS_CACHE_TTL_MS) {
        memoryCache.set(k, v);
      }
    }
  } catch {
    // Ignore corrupted storage
  }
}

function persistCacheToStorage() {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const out: Record<string, CachedCommonsEntry> = {};
    for (const [k, v] of memoryCache.entries()) {
      if (now - v.ts < COMMONS_CACHE_TTL_MS) {
        out[k] = v;
      }
    }
    window.localStorage.setItem(COMMONS_CACHE_KEY, JSON.stringify(out));
  } catch {
    // Ignore quota errors
  }
}

function normalizeCommonsKey(name: string): string {
  return name.replace(/^File:/i, '').replace(/_/g, ' ').trim();
}

function getCachedThumb(commonsFile: string): CachedCommonsEntry | undefined {
  hydrateCacheFromStorage();
  const entry = memoryCache.get(normalizeCommonsKey(commonsFile));
  if (!entry) return undefined;
  if (Date.now() - entry.ts >= COMMONS_CACHE_TTL_MS) {
    memoryCache.delete(normalizeCommonsKey(commonsFile));
    return undefined;
  }
  return entry;
}

// Батч-очередь запросов к Wikimedia Commons API (защита от 429)
interface PendingBatchItem {
  key: string;
  original: string;
  resolve: (url: string | null) => void;
}

const pendingBatch: PendingBatchItem[] = [];
let batchTimer: ReturnType<typeof setTimeout> | null = null;

async function executeCommonsBatch(items: PendingBatchItem[]) {
  if (items.length === 0) return;

  const uniqueKeys = Array.from(new Set(items.map((i) => i.key)));
  const resolvedUrls = new Map<string, string | null>();

  try {
    const api = new URL('https://commons.wikimedia.org/w/api.php');
    api.searchParams.set('action', 'query');
    api.searchParams.set('titles', uniqueKeys.map((k) => `File:${k}`).join('|'));
    api.searchParams.set('redirects', '1');
    api.searchParams.set('prop', 'imageinfo');
    api.searchParams.set('iiprop', 'url|mime');
    api.searchParams.set('iiurlwidth', '640');
    api.searchParams.set('format', 'json');
    api.searchParams.set('origin', '*');

    const res = await fetch(api.toString(), {
      signal: AbortSignal.timeout(12000),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        query?: {
          normalized?: Array<{ from: string; to: string }>;
          redirects?: Array<{ from: string; to: string }>;
          pages?: Record<
            string,
            {
              title?: string;
              missing?: boolean;
              imageinfo?: Array<{ thumburl?: string; url?: string; mime?: string }>;
            }
          >;
        };
      };

      const normMap = new Map<string, string>();
      for (const n of data.query?.normalized ?? []) {
        normMap.set(n.from, n.to);
      }
      const redirMap = new Map<string, string>();
      for (const r of data.query?.redirects ?? []) {
        redirMap.set(r.from, r.to);
      }

      const pageUrlByTitle = new Map<string, string | null>();
      for (const p of Object.values(data.query?.pages ?? {})) {
        if (!p.title) continue;
        const info = p.imageinfo?.[0];
        if (info && !p.missing) {
          const mime = info.mime ?? '';
          // Не подставляем PDF-документы в <img>
          if (mime === 'application/pdf') {
            pageUrlByTitle.set(p.title, null);
          } else {
            pageUrlByTitle.set(p.title, info.thumburl || info.url || null);
          }
        } else {
          pageUrlByTitle.set(p.title, null);
        }
      }

      const ts = Date.now();
      for (const key of uniqueKeys) {
        let cur = `File:${key}`;
        cur = normMap.get(cur) ?? cur;
        cur = redirMap.get(cur) ?? cur;
        const url = pageUrlByTitle.get(cur) ?? pageUrlByTitle.get(`File:${key}`) ?? null;
        resolvedUrls.set(key, url);
        memoryCache.set(key, { url, ts });
      }
      persistCacheToStorage();
    } else {
      // При временной ошибке (например, 429) НЕ кладём null на 7 дней, только возвращаем null сейчас
      for (const key of uniqueKeys) resolvedUrls.set(key, null);
    }
  } catch {
    for (const key of uniqueKeys) resolvedUrls.set(key, null);
  }

  for (const item of items) {
    inflightResolvers.delete(item.key);
    item.resolve(resolvedUrls.get(item.key) ?? null);
  }
}

function flushCommonsQueue() {
  batchTimer = null;
  while (pendingBatch.length > 0) {
    const chunk = pendingBatch.splice(0, COMMONS_BATCH_LIMIT);
    void executeCommonsBatch(chunk);
  }
}

function resolveCommonsThumb(commonsFile: string, bypassCache = false): Promise<string | null> {
  const key = normalizeCommonsKey(commonsFile);
  if (!key) return Promise.resolve(null);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(null);

  if (bypassCache) {
    memoryCache.delete(key);
    persistCacheToStorage();
  } else {
    const cached = getCachedThumb(key);
    if (cached !== undefined) return Promise.resolve(cached.url);
  }

  const inflight = inflightResolvers.get(key);
  if (inflight) return inflight;

  const promise = new Promise<string | null>((resolve) => {
    pendingBatch.push({ key, original: commonsFile, resolve });
    if (batchTimer === null) {
      batchTimer = setTimeout(flushCommonsQueue, 40);
    }
  });

  inflightResolvers.set(key, promise);
  return promise;
}

async function resolveAssetWithFallbacks(
  asset: ReferenceAsset,
  bypassCache = false
): Promise<string | null> {
  const candidates = [asset.commonsFile, ...(asset.altCommonsFiles ?? [])].filter(Boolean);
  for (const candidate of candidates) {
    const url = await resolveCommonsThumb(candidate, bypassCache);
    if (url) return url;
  }
  return null;
}

/**
 * Прогревает батч-кэш для списка эталонов одним-двумя запросами к Wikimedia Commons API.
 */
export function prefetchCommonsAssets(assets: ReferenceAsset[]): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  for (const asset of assets) {
    if (!asset.commonsFile) continue;
    const cached = getCachedThumb(asset.commonsFile);
    if (cached === undefined) {
      void resolveCommonsThumb(asset.commonsFile);
    }
  }
}

interface ReferenceImageProps {
  asset?: ReferenceAsset;
  /** Пользовательское фото из IndexedDB (высший приоритет) */
  userMediaId?: string;
  /** Символ для fallback-постера, если asset не передан */
  fallbackGlyph?: string;
  fallbackTradition?: 'china' | 'japan' | 'korea';
  fallbackTitle?: string;
  className?: string;
  /** Показывать крупный музейный постер или компактный портрет */
  size?: 'thumb' | 'card' | 'portrait' | 'work';
  onOpenLightbox?: () => void;
  /** Предпочтительный нативный триггер через <label htmlFor={uploadInputId}> для iOS Safari */
  uploadInputId?: string;
  /** Необязательный обработчик ручной загрузки фото пользователем */
  onRequestUpload?: () => void;
  alt?: string;
}

/**
 * Компонент эталонных музейных изображений с 3-уровневым приоритетом:
 * 1. Пользовательское фото из IndexedDB (если загружено вручную)
 * 2. Локальный файл ./reference/... (из репозитория / CI, 100% офлайн)
 * 3. Онлайн-батч thumbnail (width=640) через Wikimedia Commons API с 7-дневным кэшем в localStorage
 *
 * Честная заглушка: когда реальный скан/портрет не загружен, ВСЕГДА явно помечает,
 * что показан титульный знак («Репродукция не загружена — показан титульный знак» /
 * «Портрет не загружен»), и НЕ смешивает историческую атрибуцию с карточкой-заглушкой.
 */
export function ReferenceImage({
  asset,
  userMediaId,
  fallbackGlyph,
  fallbackTradition,
  fallbackTitle,
  className = '',
  size = 'card',
  onOpenLightbox,
  uploadInputId,
  onRequestUpload,
  alt,
}: ReferenceImageProps) {
  const userUrl = useMediaUrl(userMediaId, size === 'thumb' || size === 'card' ? 'thumb' : 'full');
  const [localFailed, setLocalFailed] = useState(false);
  const [remoteUrl, setRemoteUrl] = useState<string | null>(null);
  const [remoteFailed, setRemoteFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retrySeq, setRetrySeq] = useState(0);
  const mountedRef = useRef(true);

  const localSrc = asset?.commonsFile ? asset.localPath : undefined;
  const commonsFile = asset?.commonsFile ?? '';
  const hasCandidates = Boolean(commonsFile || asset?.altCommonsFiles?.length);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setLocalFailed(false);
    setRemoteFailed(false);
    if (commonsFile) {
      const cached = getCachedThumb(commonsFile);
      setRemoteUrl(cached?.url ?? null);
      if (cached && cached.url === null && !(asset?.altCommonsFiles?.length)) {
        setRemoteFailed(true);
      }
    } else {
      setRemoteUrl(null);
    }
  }, [localSrc, commonsFile, asset?.altCommonsFiles]);

  // Уровень 3: если локального файла нет, а браузер онлайн — батч-запрос в Wikimedia Commons
  useEffect(() => {
    if (userUrl || !localFailed || !asset || !hasCandidates || remoteUrl || remoteFailed) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    let cancelled = false;
    void resolveAssetWithFallbacks(asset, retrySeq > 0).then((url) => {
      if (cancelled || !mountedRef.current) return;
      setRetrying(false);
      if (url) {
        setRemoteUrl(url);
        setRemoteFailed(false);
      } else {
        setRemoteFailed(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [userUrl, localFailed, asset, hasCandidates, remoteUrl, remoteFailed, retrySeq]);

  const handleRetry = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!asset || retrying) return;
    setRetrying(true);
    setLocalFailed(true);
    setRemoteUrl(null);
    setRemoteFailed(false);
    setRetrySeq((s) => s + 1);
  };

  const tradition = asset?.tradition ?? fallbackTradition ?? 'china';
  const meta = TRADITION_META[tradition];
  const glyph = asset?.fallbackGlyph ?? fallbackGlyph ?? '書';
  const title = alt ?? asset?.title ?? fallbackTitle ?? '';

  const isPortrait = asset?.kind === 'master' || size === 'portrait';
  const showUserImg = Boolean(userUrl);
  const showLocalImg = !showUserImg && Boolean(localSrc) && !localFailed;
  const showRemoteImg = !showUserImg && !showLocalImg && Boolean(remoteUrl) && !remoteFailed;
  const hasRealImage = showUserImg || showLocalImg || showRemoteImg;

  const glyphSizeClass =
    size === 'thumb'
      ? 'text-2xl'
      : size === 'card'
      ? 'text-3xl'
      : size === 'portrait'
      ? 'text-5xl'
      : 'text-6xl';

  // Чистая фактура шёлкового свитка / рисовой бумаги (без сеток и пунктирного креста)
  const posterBg =
    tradition === 'china'
      ? 'from-[#FBF4E1] via-[#F7ECCE] to-[#EED9A5] dark:from-[#2C2415] dark:via-[#241D11] dark:to-[#1C160C]'
      : tradition === 'japan'
      ? 'from-[#FCF3F5] via-[#F7E5E9] to-[#EED0D7] dark:from-[#2B1E21] dark:via-[#22171A] dark:to-[#1A1114]'
      : 'from-[#F1F6FD] via-[#E3EFFC] to-[#CEE2F9] dark:from-[#172330] dark:via-[#131D28] dark:to-[#0F1720]';

  const sealChar = tradition === 'china' ? '印' : tradition === 'japan' ? '書' : '藝';

  const honestNotice = isPortrait
    ? 'Портрет не загружен'
    : 'Репродукция не загружена — показан титульный знак';

  const innerPoster = (
    <div
      className={`w-full h-full flex flex-col items-center justify-center relative select-none text-center ${
        size === 'card' ? 'p-1.5' : 'p-2.5'
      }`}
      style={{
        backgroundImage:
          'radial-gradient(ellipse at 32% 24%, rgba(255,255,255,0.48), transparent 62%), repeating-linear-gradient(0deg, rgba(120,92,60,0.03) 0px, rgba(120,92,60,0.03) 1px, transparent 1px, transparent 7px)',
      }}
    >
      {/* Тонкая каёмка паспарту свитка (без креста и сеток) */}
      <div
        className={`absolute rounded-xl border border-[#8A6D46]/18 dark:border-[#E5D3B3]/14 pointer-events-none ${
          size === 'card' ? 'inset-1.5' : 'inset-2'
        }`}
        aria-hidden="true"
      />

      <span
        className={`${glyphSizeClass} font-semibold leading-none text-[#1D1614] dark:text-[#F4EFEF] relative z-10`}
        lang={meta.lang}
        style={{
          fontFamily: "'Noto Serif TC', 'Songti TC', 'STSong', 'Hiragino Mincho ProN', 'Ma Shan Zheng', serif",
        }}
      >
        {glyph}
      </span>

      {size !== 'thumb' && (
        <div className={`${size === 'card' ? 'mt-1 gap-1' : 'mt-2 gap-1.5'} flex items-center relative z-10`}>
          <span
            className="inline-flex items-center justify-center rounded-[3px] text-[9px] font-semibold leading-none text-white"
            style={{
              width: size === 'card' ? 14 : 18,
              height: size === 'card' ? 14 : 18,
              backgroundColor: '#A82424',
            }}
            aria-hidden="true"
          >
            {sealChar}
          </span>
          <TraditionFlowerBadge tradition={tradition} size={size === 'card' ? 14 : 18} />
        </div>
      )}

      {/* Честная плашка: НЕ выдаём карточку-заглушку за настоящий эстамп или портрет */}
      {(size === 'portrait' || size === 'work') && (
        <div className="mt-2.5 px-2.5 py-1 rounded-lg bg-[#1D1614]/8 dark:bg-white/10 border border-[#8A6D46]/20 dark:border-white/15 text-[10px] sm:text-[11px] font-medium text-[#4A3E35] dark:text-[#DDD4D0] leading-tight max-w-[92%] relative z-10">
          {honestNotice}
        </div>
      )}

      {size === 'card' && (
        <span className="mt-1 px-1 py-0.5 rounded bg-[#1D1614]/8 dark:bg-white/10 text-[8.5px] font-medium text-[#5A4E45] dark:text-[#CFC5C0] leading-none whitespace-nowrap relative z-10">
          {isPortrait ? 'Нет портрета' : 'Титульный знак'}
        </span>
      )}

      {/* Компактные кнопки «Повторить» и «Загрузить фото» на заглушке крупного размера */}
      {(size === 'portrait' || size === 'work') && (hasCandidates || uploadInputId || onRequestUpload) && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5 relative z-10">
          {hasCandidates && (
            <button
              type="button"
              onClick={handleRetry}
              disabled={retrying}
              className="min-h-[30px] px-2.5 rounded-lg bg-[var(--bg)]/90 hover:bg-[var(--bg)] border border-[var(--divider-strong)] text-[11px] font-semibold text-[var(--text)] inline-flex items-center gap-1 transition-colors"
            >
              <RefreshCw size={11} className={retrying ? 'animate-spin' : ''} />
              {retrying ? 'Загрузка...' : 'Повторить'}
            </button>
          )}
          {uploadInputId ? (
            <label
              htmlFor={uploadInputId}
              onClick={(e) => e.stopPropagation()}
              className="min-h-[30px] px-2.5 rounded-lg bg-[var(--bg)]/90 hover:bg-[var(--bg)] border border-[var(--divider-strong)] text-[11px] font-semibold text-[var(--text)] inline-flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Upload size={11} />
              Загрузить фото
            </label>
          ) : (
            onRequestUpload && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRequestUpload();
                }}
                className="min-h-[30px] px-2.5 rounded-lg bg-[var(--bg)]/90 hover:bg-[var(--bg)] border border-[var(--divider-strong)] text-[11px] font-semibold text-[var(--text)] inline-flex items-center gap-1 transition-colors"
              >
                <Upload size={11} />
                Загрузить фото
              </button>
            )
          )}
        </div>
      )}
    </div>
  );

  const content = (
    <div
      className={`relative w-full h-full overflow-hidden rounded-2xl border border-[var(--divider)] bg-gradient-to-br ${posterBg} ${className}`}
    >
      {showUserImg && (
        <img src={userUrl!} alt={title} className="w-full h-full object-cover" />
      )}

      {showLocalImg && (
        <img
          src={localSrc}
          alt={title}
          loading="lazy"
          onError={() => setLocalFailed(true)}
          className="w-full h-full object-cover"
        />
      )}

      {showRemoteImg && (
        <img
          src={remoteUrl!}
          alt={title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setRemoteFailed(true)}
          className="w-full h-full object-cover"
        />
      )}

      {!hasRealImage && innerPoster}

      {onOpenLightbox && hasRealImage && (
        <button
          type="button"
          onClick={onOpenLightbox}
          aria-label={`Открыть ${title} крупнее`}
          className="absolute inset-0 cursor-zoom-in focus-visible:outline-2 focus-visible:outline-[#FF4D4D]"
        >
          <span
            className="absolute bottom-2 right-2 w-8 h-8 rounded-lg bg-black/55 text-white flex items-center justify-center backdrop-blur-[2px]"
            aria-hidden="true"
          >
            <Maximize2 size={14} />
          </span>
        </button>
      )}
    </div>
  );

  return content;
}

interface WorkLightboxModalProps {
  asset: ReferenceAsset | null;
  title?: string;
  subtitle?: string;
  onClose: () => void;
  onCopyWork?: () => void;
}

/**
 * Полноэкранный просмотрщик фрагмента памятника или портрета через ImageViewerModal
 * (полный нативный щипок 1×–5×, двойной тап, панорамирование, колёсико мышки).
 */
export function WorkLightboxModal({
  asset,
  title,
  subtitle,
  onClose,
  onCopyWork,
}: WorkLightboxModalProps) {
  if (!asset) return null;

  return (
    <ImageViewerModal
      asset={asset}
      title={title ?? asset.title}
      subtitle={subtitle ?? `${asset.year ?? ''} · ${asset.museum}`}
      onClose={onClose}
      onCopyWork={onCopyWork}
    >
      <ReferenceImage asset={asset} size="work" />
    </ImageViewerModal>
  );
}
