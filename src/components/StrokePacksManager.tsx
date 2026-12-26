import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Info,
  Package,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { InstalledStrokePackMeta } from '../utils/db';
import {
  checkStorageAndConnection,
  downloadAndInstallPack,
  fetchBuiltInStrokeCount,
  fetchStrokePacksManifest,
  formatPackBytes,
  getStrokePacksBaseUrl,
  listInstalledStrokePacks,
  removeStrokePack,
  setStrokePacksBaseUrl,
  type PackDownloadProgress,
  type StrokePackManifestEntry,
  type StrokePacksManifest,
  type StoragePreflight,
} from '../services/strokePacks';

interface StrokePacksManagerProps {
  mode: 'modal' | 'embedded';
  onClose?: () => void;
  onPacksChanged?: () => void;
}

const DEFAULT_FALLBACK_PACKS: Array<{
  id: string;
  title: string;
  approx: string;
  description: string;
  license: string;
}> = [
  {
    id: 'classic-calligraphy',
    title: 'Классика каллиграфии',
    approx: '~500–650 знаков',
    description: 'Знаки из Ланьтинсюй, Красной скалы, Чхонджамуна, сутр, поэзии и карточек справочника.',
    license: 'Arphic Public License',
  },
  {
    id: 'common-2500',
    title: 'Частые знаки (2 500)',
    approx: '2 500 знаков',
    description: 'Оптимальный набор для ежедневной практики уставного письма кайшу без интернета.',
    license: 'Arphic Public License',
  },
  {
    id: 'cn-full',
    title: 'Полная китайская база',
    approx: '~9 574 знака',
    description: 'Вся база hanzi-writer-data, включая редкие иероглифы классических стел и свитков.',
    license: 'Arphic Public License',
  },
  {
    id: 'jp-extra',
    title: 'Японский набор (синдзитай и кана)',
    approx: '~2 300+ знаков',
    description: 'Японский порядок черт кандзи, хирагана и катакана. Включает переключатель Китай / Япония.',
    license: 'Arphic / LGPL (animCJK)',
  },
];

export function StrokePacksManager({
  mode,
  onClose,
  onPacksChanged,
}: StrokePacksManagerProps) {
  const [loading, setLoading] = useState(true);
  const [builtInCount, setBuiltInCount] = useState<number>(0);
  const [manifest, setManifest] = useState<StrokePacksManifest | null>(null);
  const [installed, setInstalled] = useState<InstalledStrokePackMeta[]>([]);
  const [activePackId, setActivePackId] = useState<string | null>(null);
  const [progress, setProgress] = useState<PackDownloadProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmQueue, setConfirmQueue] = useState<{
    packs: StrokePackManifestEntry[];
    preflight: StoragePreflight;
  } | null>(null);
  const [customUrl, setCustomUrl] = useState(() => {
    const cur = getStrokePacksBaseUrl();
    return cur === './stroke-packs' ? '' : cur;
  });
  const [showUrlEditor, setShowUrlEditor] = useState(() => Capacitor.isNativePlatform());

  const abortRef = useRef<AbortController | null>(null);

  const loadState = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const [bCount, mf, inst] = await Promise.all([
      fetchBuiltInStrokeCount(),
      fetchStrokePacksManifest(),
      listInstalledStrokePacks(),
    ]);
    setBuiltInCount(bCount);
    setManifest(mf);
    setInstalled(inst);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadState();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadState]);

  const installedMap = new Map(installed.map((p) => [p.id, p]));
  const missingPacks = manifest
    ? manifest.packs.filter((p) => !installedMap.has(p.id))
    : [];

  const runQueue = async (packs: StrokePackManifestEntry[]) => {
    setConfirmQueue(null);
    setErrorMsg(null);
    setStatusMsg(null);

    const controller = new AbortController();
    abortRef.current = controller;

    let installedCount = 0;
    try {
      for (const pack of packs) {
        if (controller.signal.aborted) break;
        setActivePackId(pack.id);
        setProgress({
          phase: 'downloading',
          receivedBytes: 0,
          totalBytes: pack.downloadBytes,
          savedChars: 0,
          totalChars: pack.count,
          percent: 0,
        });
        await downloadAndInstallPack(pack, (p) => setProgress(p), controller.signal);
        installedCount++;
        const nextInst = await listInstalledStrokePacks();
        setInstalled(nextInst);
        onPacksChanged?.();
      }
      if (!controller.signal.aborted) {
        setStatusMsg(
          installedCount === 1
            ? `Пакет «${packs[0].title}» установлен и доступен офлайн.`
            : `Установлено пакетов: ${installedCount}. Теперь иероглифы доступны без интернета.`
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatusMsg('Загрузка отменена.');
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Не удалось загрузить пакет. Проверьте подключение и повторите попытку.'
        );
      }
    } finally {
      abortRef.current = null;
      setActivePackId(null);
      setProgress(null);
    }
  };

  const requestDownload = async (packs: StrokePackManifestEntry[]) => {
    if (packs.length === 0 || activePackId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    const totalGz = packs.reduce((acc, p) => acc + p.downloadBytes, 0);
    const totalRaw = packs.reduce((acc, p) => acc + p.uncompressedBytes, 0);
    const preflight = await checkStorageAndConnection(totalRaw);
    if (packs.length > 1 || preflight.isCellular || !preflight.enoughSpace || totalGz >= 3 * 1024 * 1024) {
      setConfirmQueue({ packs, preflight });
    } else {
      await runQueue(packs);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleDelete = async (pack: InstalledStrokePackMeta) => {
    if (activePackId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await removeStrokePack(pack.id);
      const nextInst = await listInstalledStrokePacks();
      setInstalled(nextInst);
      setStatusMsg(`Пакет «${pack.title}» удалён из памяти устройства.`);
      onPacksChanged?.();
    } catch {
      setErrorMsg('Не удалось удалить пакет. Попробуйте ещё раз.');
    }
  };

  const handleSaveCustomUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setStrokePacksBaseUrl(customUrl);
    await loadState();
  };

  const totalInstalledBytes = installed.reduce((acc, p) => acc + p.uncompressedBytes, 0);
  const totalMissingGz = missingPacks.reduce((acc, p) => acc + p.downloadBytes, 0);
  const totalMissingRaw = missingPacks.reduce((acc, p) => acc + p.uncompressedBytes, 0);

  const bodyContent = (
    <div className="space-y-4">
      {/* Header row in embedded mode */}
      {mode === 'embedded' && (
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Package size={20} className="text-[var(--yume-red-text)] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h3 className="text-base font-semibold leading-tight">Офлайн-пакеты иероглифов</h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
                Порядок черт для работы без интернета (архивы хранятся в IndexedDB, не утяжеляют приложение)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadState()}
            disabled={loading || Boolean(activePackId)}
            aria-label="Обновить список пакетов"
            className="shrink-0 min-w-[36px] min-h-[36px] rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center disabled:opacity-45"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      )}

      {/* Summary bar */}
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)]">
          <div className="text-[var(--text-muted)]">Встроенный минимум</div>
          <div className="text-base font-semibold tabular-nums mt-0.5">
            {builtInCount > 0 ? `${builtInCount} зн.` : '—'}
          </div>
        </div>
        <div className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)]">
          <div className="text-[var(--text-muted)]">Скачано пакетами</div>
          <div className="text-base font-semibold tabular-nums mt-0.5">
            {installed.length > 0
              ? `${installed.length} · ~${formatPackBytes(totalInstalledBytes)}`
              : '0 пакетов'}
          </div>
        </div>
      </div>

      {/* Feedback messages */}
      {statusMsg && (
        <div className="p-3 rounded-xl bg-[#EEF6FF] dark:bg-[#182534] border border-[#43A0FF]/40 text-xs text-[var(--text)] leading-snug">
          {statusMsg}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-[#FFF1F1] dark:bg-[#2C1B1C] border border-[#FF4D4D]/45 text-xs text-[var(--text)] leading-snug flex items-start gap-2">
          <AlertTriangle size={15} className="text-[#C82E2E] dark:text-[#FF8E8E] shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Confirmation dialog/banner before large/batch/cellular download */}
      {confirmQueue && (
        <div className="p-3.5 rounded-2xl bg-[#FFF8E6] dark:bg-[#2D2514] border border-[#F5BC2D]/55 space-y-2.5">
          <div className="text-xs font-semibold text-[var(--text)]">
            Подтвердить загрузку ({confirmQueue.packs.length}{' '}
            {confirmQueue.packs.length === 1 ? 'пакет' : 'пакета'})
          </div>
          <p className="text-xs text-[var(--text)]/85 leading-relaxed tabular-nums">
            Скачивание:{' '}
            <strong>
              {formatPackBytes(confirmQueue.packs.reduce((s, p) => s + p.downloadBytes, 0))}
            </strong>{' '}
            · В памяти IndexedDB:{' '}
            <strong>
              ~{formatPackBytes(confirmQueue.packs.reduce((s, p) => s + p.uncompressedBytes, 0))}
            </strong>
          </p>
          {confirmQueue.preflight.isCellular && (
            <p className="text-[11px] font-medium text-[#8A6100] dark:text-[#F8D46E] flex items-start gap-1.5">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>Похоже, вы на мобильной сети или включена экономия трафика.</span>
            </p>
          )}
          {!confirmQueue.preflight.enoughSpace && (
            <p className="text-[11px] font-medium text-[#C82E2E] dark:text-[#FF8E8E] flex items-start gap-1.5">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>
                Недостаточно свободного места в хранилище браузера
                {confirmQueue.preflight.freeBytes !== null
                  ? ` (доступно ~${formatPackBytes(confirmQueue.preflight.freeBytes)})`
                  : ''}
                .
              </span>
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void runQueue(confirmQueue.packs)}
              className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#D93232] text-white text-xs font-semibold"
            >
              Начать загрузку
            </button>
            <button
              type="button"
              onClick={() => setConfirmQueue(null)}
              className="min-h-[38px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-semibold"
            >
              Отмена
            </button>
          </div>
        </div>
      )}

      {/* Built-in pack row */}
      <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-semibold">Базовый набор приложения</div>
          <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--surface)] text-[10px] font-semibold text-[var(--text-muted)] whitespace-nowrap">
            <CheckCircle2 size={11} className="text-[#2E7D32] dark:text-[#7CE083]" />
            Встроен
          </span>
        </div>
        <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
          {builtInCount > 0 ? `${builtInCount} зн.` : 'Базовые знаки каллиграфии'} · доступны сразу без скачивания
        </div>
      </div>

      {/* Manifest packs OR honest preview fallback */}
      {loading ? (
        <div className="p-5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] text-center text-xs text-[var(--text-muted)]">
          Проверяю доступные пакеты...
        </div>
      ) : manifest && manifest.packs.length > 0 ? (
        <div className="space-y-2.5">
          {missingPacks.length > 1 && (
            <button
              type="button"
              disabled={Boolean(activePackId)}
              onClick={() => void requestDownload(missingPacks)}
              className="w-full min-h-[42px] px-4 py-2.5 rounded-xl bg-[#D93232] disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 text-center leading-tight tabular-nums"
            >
              <Download size={14} className="shrink-0" />
              <span>
                Скачать все ({formatPackBytes(totalMissingGz)} · ~{formatPackBytes(totalMissingRaw)})
              </span>
            </button>
          )}

          {manifest.packs.map((pack) => {
            const inst = installedMap.get(pack.id);
            const isDownloading = activePackId === pack.id;
            return (
              <div
                key={pack.id}
                className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold leading-snug">{pack.title}</div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                      {pack.count.toLocaleString('ru-RU')} зн. · архив{' '}
                      {formatPackBytes(pack.downloadBytes)} · в памяти ~
                      {formatPackBytes(pack.uncompressedBytes)}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap ${
                      inst
                        ? 'bg-[#E9F7EC] dark:bg-[#19301E] text-[#1E6B2B] dark:text-[#7CE083]'
                        : 'bg-[var(--surface)] text-[var(--text-muted)]'
                    }`}
                  >
                    {inst ? 'Скачан' : 'Не загружен'}
                  </span>
                </div>

                <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                  {pack.description}
                </p>

                {isDownloading && progress && (
                  <div className="space-y-1.5">
                    <div className="h-2 rounded-full bg-[var(--surface)] overflow-hidden">
                      <div
                        className="h-full bg-[#FF4D4D] transition-all duration-150"
                        style={{ width: `${progress.percent}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                      <span>
                        {progress.phase === 'downloading'
                          ? `${formatPackBytes(progress.receivedBytes)} / ${formatPackBytes(progress.totalBytes)}`
                          : progress.phase === 'decompressing'
                          ? 'Распаковка архива...'
                          : `Запись в память: ${progress.savedChars.toLocaleString('ru-RU')} / ${progress.totalChars.toLocaleString('ru-RU')}`}
                      </span>
                      <span className="font-semibold text-[var(--text)]">{progress.percent}%</span>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[10px] text-[var(--text-muted)] truncate">
                    {pack.license}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isDownloading ? (
                      <button
                        type="button"
                        onClick={handleCancel}
                        className="min-h-[34px] px-3 rounded-xl bg-[var(--surface)] border border-[var(--divider-strong)] text-xs font-semibold"
                      >
                        Отмена
                      </button>
                    ) : inst ? (
                      <button
                        type="button"
                        disabled={Boolean(activePackId)}
                        onClick={() => void handleDelete(inst)}
                        className="min-h-[34px] px-3 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-[#C82E2E] dark:text-[#FF8E8E] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-45"
                      >
                        <Trash2 size={13} />
                        Удалить
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={Boolean(activePackId)}
                        onClick={() => void requestDownload([pack])}
                        className="min-h-[34px] px-3 rounded-xl bg-[#D93232] disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Download size={13} />
                        Скачать
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="p-3.5 rounded-2xl bg-[#FFF8E6] dark:bg-[#2D2514] border border-[#F5BC2D]/45 flex items-start gap-2.5">
            <Info size={16} className="text-[#8A6100] dark:text-[#F8D46E] shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs text-[var(--text)] leading-relaxed">
              <div className="font-semibold">Пакеты ещё не собраны в этой сборке</div>
              <p className="text-[11px] text-[var(--text)]/80">
                В локальном режиме Preview архивы <span className="font-mono">.json.gz</span> не
                прикреплены к сборке. При публикации на GitHub Pages они генерируются автоматически,
                а отдельные знаки уже сейчас подгружаются и сохраняются офлайн при открытии.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {DEFAULT_FALLBACK_PACKS.map((p) => {
              const inst = installedMap.get(p.id);
              return (
                <div
                  key={p.id}
                  className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-1 opacity-90"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">{p.title}</span>
                    <span className="shrink-0 px-2 py-0.5 rounded-md bg-[var(--surface)] text-[10px] font-semibold text-[var(--text-muted)] whitespace-nowrap">
                      {inst ? 'Скачан' : 'Ожидает сборку'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {p.approx} · {p.license}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                    {p.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Optional remote base URL override for Android APK */}
      <div className="pt-1 border-t border-[var(--divider)] space-y-2">
        <button
          type="button"
          onClick={() => setShowUrlEditor((v) => !v)}
          className="text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text)]"
        >
          {showUrlEditor ? 'Скрыть источник пакетов (для APK)' : 'Указать свой адрес пакетов (для APK)'}
        </button>

        {showUrlEditor && (
          <form onSubmit={(e) => void handleSaveCustomUrl(e)} className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://.../stroke-packs"
              className="min-w-0 flex-1 min-h-[40px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs"
            />
            <button
              type="submit"
              className="shrink-0 min-h-[40px] px-3.5 rounded-xl bg-[var(--text)] text-[var(--bg)] text-xs font-semibold whitespace-nowrap"
            >
              Применить
            </button>
          </form>
        )}
      </div>

      {/* Honest license attribution */}
      <p className="text-[10px] text-[var(--text-muted)] leading-relaxed">
        Источники данных порядка черт: <strong>hanzi-writer-data</strong> (Arphic Public License) и{' '}
        <strong>@k1low/hanzi-writer-data-jp / animCJK</strong> (Arphic / LGPL).
      </p>
    </div>
  );

  if (mode === 'embedded') {
    return (
      <div className="p-4 rounded-2xl bg-[var(--surface-elevated,var(--bg))] border border-[var(--divider)]">
        {bodyContent}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 pt-safe sm:p-4 animate-fade"
      onClick={() => {
        if (!activePackId) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Офлайн-пакеты иероглифов"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain bg-[var(--surface)] rounded-t-3xl sm:rounded-3xl p-5 pb-nav-safe sm:pb-6 space-y-4 sheet-enter"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold leading-tight">Офлайн-пакеты иероглифов</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Загружаются отдельно в IndexedDB и не перегружают приложение
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(activePackId)}
            onClick={() => onClose?.()}
            aria-label="Закрыть менеджер пакетов"
            className="shrink-0 min-w-[40px] min-h-[40px] rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center disabled:opacity-45"
          >
            <X size={18} />
          </button>
        </div>

        {bodyContent}
      </div>
    </div>
  );
}
