import { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AlertTriangle,
  Camera,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  HardDrive,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AppSettings, ImportLogEntry, PhotoQualityPreset } from '../../types/models';
import { formatBytes, formatDateRu, formatShortDateRu, pluralize } from '../../utils/analytics';
import {
  clearImportLogs,
  countLegacyBlobMediaRecords,
  type DetailedStorageBreakdown,
  exportBackupZip,
  formatImportLogsReport,
  getDetailedStorageBreakdown,
  importBackupZip,
  migrateLegacyBlobMediaRecords,
  performSelectiveStorageCleanup,
  type SelectiveCleanupOptions,
  testIndexedDbMediaRoundtrip,
} from '../../utils/db';
import { formatDetailedError, readFileToBufferedSource } from '../../utils/fileInspect';
import { compressImageFile, PHOTO_QUALITY_PRESETS } from '../../utils/image';
import { shareOrDownloadBlob } from '../../utils/studioExport';

interface StorageSettingsPageProps {
  settings: AppSettings;
  breakdown: DetailedStorageBreakdown | null;
  importLogs: ImportLogEntry[];
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onRefreshDiagnostics: () => Promise<void>;
  onDataImported: () => Promise<void>;
  onShowAllEntries: () => void;
  onClearLogsState: () => void;
}

const LOG_KIND_LABEL: Record<ImportLogEntry['kind'], string> = {
  single: 'Одиночная / серия',
  bulk: 'Массовый импорт',
  extra: 'Доп. листы в запись',
  reference: 'Образец в запись',
};

export function StorageSettingsPage({
  settings,
  breakdown,
  importLogs,
  onUpdateSettings,
  onRefreshDiagnostics,
  onDataImported,
  onShowAllEntries,
  onClearLogsState,
}: StorageSettingsPageProps) {
  const [logsExpanded, setLogsExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');

  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [cleanupOpts, setCleanupOpts] = useState<SelectiveCleanupOptions>({});
  const [confirmOwnWipe, setConfirmOwnWipe] = useState(false);
  const [cleaning, setCleaning] = useState(false);

  // Живая диагностика загрузки фото (прямой нативный <input type="file"> без обёрток)
  const [diagLines, setDiagLines] = useState<string[]>([]);
  const [diagBusy, setDiagBusy] = useState(false);
  const [diagStatus, setDiagStatus] = useState<'idle' | 'ok' | 'error'>('idle');
  const [legacyBlobCount, setLegacyBlobCount] = useState<number>(0);
  const [migratingBlobs, setMigratingBlobs] = useState(false);

  const [safeInsets, setSafeInsets] = useState<{ top: number; bottom: number }>({
    top: 0,
    bottom: 0,
  });

  useEffect(() => {
    const measureSafeArea = () => {
      if (typeof document === 'undefined') return;
      const probe = document.createElement('div');
      probe.style.position = 'fixed';
      probe.style.visibility = 'hidden';
      probe.style.pointerEvents = 'none';
      probe.style.paddingTop = 'var(--sat)';
      probe.style.paddingBottom = 'var(--sab)';
      document.body.appendChild(probe);
      const cs = window.getComputedStyle(probe);
      const top = Math.round(parseFloat(cs.paddingTop) || 0);
      const bottom = Math.round(parseFloat(cs.paddingBottom) || 0);
      document.body.removeChild(probe);
      setSafeInsets({ top, bottom });
    };
    measureSafeArea();
    window.addEventListener('resize', measureSafeArea);
    window.addEventListener('orientationchange', measureSafeArea);
    return () => {
      window.removeEventListener('resize', measureSafeArea);
      window.removeEventListener('orientationchange', measureSafeArea);
    };
  }, []);

  useEffect(() => {
    let active = true;
    void countLegacyBlobMediaRecords().then((n) => {
      if (active) setLegacyBlobCount(n);
    });
    return () => {
      active = false;
    };
  }, [breakdown?.totalMediaCount]);

  const handleMigrateLegacyBlobs = async () => {
    setMigratingBlobs(true);
    setMessage(null);
    try {
      const res = await migrateLegacyBlobMediaRecords();
      const remaining = await countLegacyBlobMediaRecords();
      setLegacyBlobCount(remaining);
      await onRefreshDiagnostics();
      if (res.migrated === 0 && res.failed === 0) {
        setMessage('Все фотографии уже хранятся в безопасном формате ArrayBuffer.');
      } else {
        setMessage(
          `Конвертация завершена: переведено ${res.migrated} из ${res.total} записей` +
            (res.failed > 0 ? ` (ошибок: ${res.failed})` : '') +
            '.'
        );
      }
    } catch (err) {
      setMessage(`Ошибка конвертации: ${formatDetailedError(err)}`);
    } finally {
      setMigratingBlobs(false);
    }
  };

  const runtimeEnvLabel = useMemo(() => {
    if (Capacitor.isNativePlatform()) return 'Android APK';
    if (typeof window !== 'undefined') {
      const nav = window.navigator as Navigator & { standalone?: boolean };
      const isStandalone =
        window.matchMedia?.('(display-mode: standalone)').matches || nav.standalone === true;
      return isStandalone ? 'Standalone PWA' : 'Браузер (вкладка)';
    }
    return 'Web';
  }, []);

  const handleDiagnosticInputChange = async (
    sourceLabel: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const picked = Array.from(e.target.files ?? []);
    const lines: string[] = [
      `Режим: ${runtimeEnvLabel} · UA: ${typeof navigator !== 'undefined' ? navigator.userAgent : '—'}`,
      `Источник: ${sourceLabel}`,
      `onChange сработал: да · files.length = ${picked.length}`,
    ];
    setDiagBusy(true);
    setDiagStatus('idle');
    setDiagLines([...lines]);

    const file = picked[0];
    if (!file) {
      e.target.value = '';
      lines.push('ОШИБКА: Браузер вернул пустой список файлов (0 файлов).');
      setDiagLines([...lines]);
      setDiagStatus('error');
      setDiagBusy(false);
      return;
    }

    lines.push(
      `Файл 1: name="${file.name || '(без имени)'}", type="${file.type || '(пусто)'}", size=${file.size} байт (${formatBytes(file.size)})`
    );
    setDiagLines([...lines]);

    try {
      const buffered = await readFileToBufferedSource(file);
      e.target.value = '';
      lines.push(
        `arrayBuffer(): OK (${buffered.buffer.byteLength} байт)`,
        `magic bytes: ${buffered.magicHex || '—'} (формат: ${buffered.detectedFormat}, inferred: ${buffered.inferredMime})`
      );
      setDiagLines([...lines]);

      const compressed = await compressImageFile(buffered, settings.photoQuality ?? 'sharp');
      lines.push(
        `Декодирование + JPEG сжатие: OK (${compressed.width}×${compressed.height}, full=${formatBytes(compressed.fullBlob.size)}, thumb=${formatBytes(compressed.thumbBlob.size)})`
      );
      setDiagLines([...lines]);

      const idbCheck = await testIndexedDbMediaRoundtrip(compressed.thumbBlob, compressed.fullBlob);
      lines.push(
        `IndexedDB запись+чтение: OK (full=${formatBytes(idbCheck.fullBytes)}, thumb=${formatBytes(idbCheck.thumbBytes)})`
      );
      setDiagLines([...lines]);
      setDiagStatus('ok');
    } catch (err) {
      e.target.value = '';
      lines.push(`ОШИБКА: ${formatDetailedError(err)}`);
      setDiagLines([...lines]);
      setDiagStatus('error');
    } finally {
      setDiagBusy(false);
    }
  };

  const openCleanupModal = async () => {
    await onRefreshDiagnostics();
    const latest = await getDetailedStorageBreakdown();
    setCleanupOpts({
      deleteDemoEntries: latest.demoEntriesCount > 0,
      deleteOrphanedMedia: latest.orphanedMediaCount > 0,
      deleteStrokeData: false,
      deleteMasterPhotos: false,
      deleteAllOwnEntries: false,
      clearPwaCaches: false,
    });
    setConfirmOwnWipe(false);
    setCleanupOpen(true);
  };

  const cleanupPreview = useMemo(() => {
    if (!breakdown) return { items: 0, bytes: 0, anySelected: false };
    let items = 0;
    let bytes = 0;
    if (cleanupOpts.deleteDemoEntries) {
      items += breakdown.demoEntriesCount;
      bytes += breakdown.demoMediaBytes;
    }
    if (cleanupOpts.deleteOrphanedMedia) {
      items += breakdown.orphanedMediaCount;
      bytes += breakdown.orphanedMediaBytes;
    }
    if (cleanupOpts.deleteStrokeData) {
      items += breakdown.strokeCharsCount;
      bytes += breakdown.strokeApproxBytes;
    }
    if (cleanupOpts.deleteMasterPhotos) {
      items += breakdown.masterPhotoCount;
      bytes += breakdown.masterPhotoBytes;
    }
    if (cleanupOpts.deleteAllOwnEntries) {
      items += breakdown.ownEntriesCount;
      bytes += breakdown.ownMediaBytes;
    }
    if (cleanupOpts.clearPwaCaches) {
      bytes += breakdown.pwaCacheBytes;
    }
    const anySelected = Boolean(
      cleanupOpts.deleteDemoEntries ||
        cleanupOpts.deleteOrphanedMedia ||
        cleanupOpts.deleteStrokeData ||
        cleanupOpts.deleteMasterPhotos ||
        cleanupOpts.deleteAllOwnEntries ||
        cleanupOpts.clearPwaCaches
    );
    return { items, bytes, anySelected };
  }, [breakdown, cleanupOpts]);

  const executeSelectiveCleanup = async () => {
    if (!cleanupPreview.anySelected) return;
    if (cleanupOpts.deleteAllOwnEntries && !confirmOwnWipe) {
      setConfirmOwnWipe(true);
      return;
    }
    setCleaning(true);
    try {
      const res = await performSelectiveStorageCleanup(cleanupOpts);
      await onDataImported();
      await onRefreshDiagnostics();
      setCleanupOpen(false);
      setConfirmOwnWipe(false);

      const parts: string[] = [];
      if (res.deletedEntries > 0) parts.push(`записей: ${res.deletedEntries}`);
      if (res.deletedMedia > 0) parts.push(`файлов фото: ${res.deletedMedia}`);
      if (res.clearedStrokes) parts.push('кэш иероглифов очищен');
      if (res.clearedMasterPhotos > 0) parts.push(`фото мастеров: ${res.clearedMasterPhotos}`);
      if (res.clearedPwaCaches) parts.push('кэш PWA сброшен');
      setMessage(
        parts.length > 0
          ? `Очистка выполнена (${parts.join(', ')}).`
          : 'Выбранные разделы уже пусты.'
      );

      if (cleanupOpts.clearPwaCaches && res.clearedPwaCaches) {
        window.location.reload();
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Ошибка очистки хранилища');
    } finally {
      setCleaning(false);
    }
  };

  const handleCopyReport = async () => {
    const text = formatImportLogsReport(importLogs, breakdown, diagLines.join('\n'));
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setMessage('Отчёт диагностики скопирован в буфер обмена.');
        return;
      }
    } catch {
      // Fallback below
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try {
      document.execCommand('copy');
      setMessage('Отчёт диагностики скопирован в буфер обмена.');
    } catch {
      setMessage('Не удалось скопировать автоматически — разверните журнал и скопируйте вручную.');
    } finally {
      document.body.removeChild(ta);
    }
  };

  const handleExportZip = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const { blob, filename } = await exportBackupZip();
      await shareOrDownloadBlob(blob, filename);
      setMessage(`Резервная копия создана: ${filename}`);
      await onDataImported();
      await onRefreshDiagnostics();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Ошибка создания резервной копии');
    } finally {
      setBusy(false);
    }
  };

  const handleImportZip = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await importBackupZip(file, importMode);
      setMessage(
        `Импортировано: ${result.entriesImported} записей, ${result.mediaImported} фото.`
      );
      await onDataImported();
      await onRefreshDiagnostics();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Не удалось прочитать архив .zip');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 max-w-2xl pb-page-safe lg:pb-10">
      <input
        id="yume-zip-import-input"
        type="file"
        accept=".zip,application/zip"
        disabled={busy}
        className="sr-only"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? [])[0] ?? null;
          e.target.value = '';
          void handleImportZip(picked);
        }}
      />

      {message && (
        <div className="p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider-strong)] text-xs font-medium">
          {message}
        </div>
      )}

      <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <HardDrive size={20} className="text-[var(--yume-red-text)] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-semibold leading-tight">
                Диагностика устройства
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Прозрачная разбивка IndexedDB и кэша приложения
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onRefreshDiagnostics()}
            aria-label="Пересчитать статистику хранилища"
            className="shrink-0 min-w-[38px] min-h-[38px] rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center"
          >
            <RefreshCw size={15} />
          </button>
        </div>

        {breakdown && (
          <div className="space-y-2.5 text-xs">
            <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] flex flex-wrap items-center justify-between gap-2.5">
              <div className="space-y-0.5 min-w-0">
                <div className="text-[var(--text-muted)]">Записи в журнале</div>
                <div className="text-sm font-semibold tabular-nums">
                  Всего: {breakdown.totalEntriesCount}{' '}
                  <span className="font-normal text-[var(--text-muted)]">
                    (свои: {breakdown.ownEntriesCount}, тестовые примеры: {breakdown.demoEntriesCount})
                  </span>
                </div>
                {breakdown.minDate && breakdown.maxDate && (
                  <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    Даты: {formatShortDateRu(breakdown.minDate)} — {formatShortDateRu(breakdown.maxDate)}
                  </div>
                )}
              </div>
              {breakdown.totalEntriesCount > 0 && (
                <button
                  type="button"
                  onClick={onShowAllEntries}
                  className="shrink-0 min-h-[36px] px-3 rounded-xl bg-[var(--surface)] border border-[var(--divider-strong)] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Eye size={14} />
                  Показать все без фильтров
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)]">
                <div className="text-[var(--text-muted)]">Файлы фото в media</div>
                <div className="text-sm font-semibold tabular-nums mt-0.5">
                  {breakdown.totalMediaCount} шт. · {formatBytes(breakdown.totalMediaBytes)}
                </div>
              </div>

              <div
                className={`p-3 rounded-2xl border ${
                  breakdown.orphanedMediaCount > 0
                    ? 'bg-[#FFF8E6] dark:bg-[#2D2514] border-[#F5BC2D]/50'
                    : 'bg-[var(--bg)] border-[var(--divider)]'
                }`}
              >
                <div className="text-[var(--text-muted)]">Осиротевшие файлы (без записи)</div>
                <div className="text-sm font-semibold tabular-nums mt-0.5">
                  {breakdown.orphanedMediaCount} шт. · {formatBytes(breakdown.orphanedMediaBytes)}
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)]">
                <div className="text-[var(--text-muted)]">Образцы / портреты мастеров</div>
                <div className="text-sm font-semibold tabular-nums mt-0.5">
                  {breakdown.masterPhotoCount} шт. · {formatBytes(breakdown.masterPhotoBytes)}
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)]">
                <div className="text-[var(--text-muted)]">Кэш иероглифов и пакеты черт</div>
                <div className="text-sm font-semibold tabular-nums mt-0.5">
                  {breakdown.strokeCharsCount} зн. · {formatBytes(breakdown.strokeApproxBytes)}
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)]">
                <div className="text-[var(--text-muted)]">Кэш приложения (SW / шрифты)</div>
                <div className="text-sm font-semibold tabular-nums mt-0.5">
                  {formatBytes(breakdown.pwaCacheBytes)}
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)]">
                <div className="text-[var(--text-muted)]">Всего по оценке браузера</div>
                <div className="text-sm font-semibold tabular-nums mt-0.5">
                  {formatBytes(breakdown.estimatedUsageBytes)}
                  <span className="text-[11px] font-normal text-[var(--text-muted)]">
                    {' '}· {breakdown.persisted ? 'Защита активна' : 'Стандарт'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] tabular-nums">
          <span>
            Последняя резервная копия:{' '}
            {settings.lastBackupAt
              ? formatDateRu(new Date(settings.lastBackupAt).toISOString().slice(0, 10))
              : 'ещё не создавалась'}
          </span>
          <button
            type="button"
            onClick={() => void openCleanupModal()}
            className="min-h-[38px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider-strong)] text-xs font-semibold text-[#C82E2E] dark:text-[#FF8E8E] inline-flex items-center gap-1.5"
          >
            <Trash2 size={14} />
            Очистить хранилище…
          </button>
        </div>

        <div className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="min-w-0">
            <div className="font-semibold text-[var(--text)]">
              Формат хранения фото (iOS Safari Safe)
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
              {legacyBlobCount > 0
                ? `Найдено старых Blob-записей: ${legacyBlobCount}. Рекомендуем конвертировать в ArrayBuffer.`
                : 'Все фотографии хранятся в надёжном формате ArrayBuffer.'}
            </div>
          </div>
          <button
            type="button"
            disabled={migratingBlobs}
            onClick={() => void handleMigrateLegacyBlobs()}
            className={`shrink-0 min-h-[38px] px-3 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 ${
              legacyBlobCount > 0
                ? 'bg-[#F5BC2D] text-[#070102]'
                : 'bg-[var(--surface)] border border-[var(--divider-strong)] text-[var(--text)]'
            }`}
          >
            {migratingBlobs ? 'Конвертирую…' : 'Конвертировать старые Blob в безопасный формат'}
          </button>
        </div>

        <div className="flex flex-wrap gap-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExportZip()}
            className="min-h-[46px] px-4 rounded-xl bg-[#D93232] text-white text-sm font-semibold inline-flex items-center gap-2"
          >
            <Download size={17} />
            Экспорт копии .zip
          </button>

          <select
            value={importMode}
            onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
            aria-label="Режим импорта резервной копии"
            className="min-h-[46px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-medium"
          >
            <option value="merge">Слияние с текущими</option>
            <option value="replace">Полная замена</option>
          </select>

          <label
            htmlFor="yume-zip-import-input"
            className={`min-h-[46px] px-4 rounded-xl bg-[var(--bg)] border border-[var(--divider-strong)] text-sm font-medium inline-flex items-center gap-2 cursor-pointer ${
              busy ? 'opacity-50 pointer-events-none' : ''
            }`}
          >
            <Upload size={17} />
            Импорт .zip
          </label>
        </div>
      </section>

      {/* Качество новых фото */}
      <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3">
        <div>
          <h2 className="text-base font-semibold leading-tight">Качество новых фото</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
            Влияет на детализацию туши при добавлении новых листов; миниатюры сохраняются чёткими (720px).
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(['economy', 'sharp', 'max'] as PhotoQualityPreset[]).map((presetKey) => {
            const preset = PHOTO_QUALITY_PRESETS[presetKey];
            const active = (settings.photoQuality ?? 'sharp') === presetKey;
            return (
              <button
                key={presetKey}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  void onUpdateSettings({
                    ...settings,
                    photoQuality: presetKey,
                  })
                }
                className={`min-h-[56px] p-2.5 rounded-2xl text-left border transition-colors flex flex-col justify-between ${
                  active
                    ? 'bg-[#D93232] border-[#D93232] text-white'
                    : 'bg-[var(--bg)] border-[var(--divider)] text-[var(--text)]'
                }`}
              >
                <span className="text-xs font-semibold leading-tight">
                  {preset.label}
                  {presetKey === 'sharp' && !active ? ' · реком.' : ''}
                </span>
                <span
                  className={`text-[10px] tabular-nums mt-1 ${
                    active ? 'text-white/90' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {preset.desc}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Диагностика загрузки фото — видимые прямые нативные <input type="file"> без обёрток */}
      <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-semibold leading-tight">
              Диагностика загрузки фото
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
              Среда: <strong className="text-[var(--text)]">{runtimeEnvLabel}</strong> · прямой тест системного выбора, чтения байтов, сжатия и IndexedDB без всплывающих меню
            </p>
            <p
              className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums"
              data-testid="safe-area-diagnostics"
            >
              Безопасные отступы (safe area): верх {safeInsets.top} px · низ {safeInsets.bottom} px
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyReport()}
            className="shrink-0 min-h-[34px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-[11px] font-semibold inline-flex items-center gap-1"
          >
            <Copy size={12} />
            Скопировать отчёт
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-1.5">
            <div className="text-xs font-semibold">1. Тест из библиотеки / файлов</div>
            <input
              type="file"
              accept="image/*"
              aria-label="Диагностический выбор фото из галереи или файлов"
              disabled={diagBusy}
              onChange={(e) => void handleDiagnosticInputChange('Галерея / Файлы (accept="image/*")', e)}
              className="block w-full text-xs text-[var(--text)] file:mr-2.5 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-[#D93232] file:text-white cursor-pointer"
            />
          </div>

          <div className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-1.5">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              <Camera size={13} className="text-[var(--yume-red-text)]" />
              2. Тест с камеры
            </div>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              aria-label="Диагностическая съёмка с камеры"
              disabled={diagBusy}
              onChange={(e) => void handleDiagnosticInputChange('Камера (capture="environment")', e)}
              className="block w-full text-xs text-[var(--text)] file:mr-2.5 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-[var(--text)] file:text-[var(--bg)] cursor-pointer"
            />
          </div>
        </div>

        {diagLines.length > 0 && (
          <div
            aria-live="polite"
            className={`p-3 rounded-2xl border text-[11px] font-mono leading-relaxed break-words space-y-0.5 ${
              diagStatus === 'error'
                ? 'bg-[#FFF1F1] dark:bg-[#2C1B1C] border-[#FF4D4D]/40 text-[#C82E2E] dark:text-[#FF8E8E]'
                : diagStatus === 'ok'
                ? 'bg-[#F0FAF3] dark:bg-[#15281C] border-[#2E9E5B]/35 text-[#1B6E3D] dark:text-[#8EE6B0]'
                : 'bg-[var(--bg)] border-[var(--divider)] text-[var(--text)]'
            }`}
          >
            {diagLines.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        )}
      </section>

      {/* Раскрывающийся журнал последних загрузок и ошибок */}
      <section className="rounded-3xl bg-[var(--surface)] border border-[var(--divider)] overflow-hidden">
        <div className="flex items-center justify-between gap-2 p-3.5 sm:p-4">
          <button
            type="button"
            onClick={() => setLogsExpanded((v) => !v)}
            aria-expanded={logsExpanded}
            className="flex-1 text-left flex items-center gap-2 text-xs font-semibold min-h-[36px]"
          >
            {logsExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            <span>Журнал загрузок и ошибок ({importLogs.length})</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopyReport()}
            className="shrink-0 min-h-[34px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-[11px] font-semibold inline-flex items-center gap-1"
          >
            <Copy size={12} />
            Скопировать отчёт
          </button>
        </div>

        {logsExpanded && (
          <div className="px-3.5 sm:px-4 pb-4 pt-2 border-t border-[var(--divider)] space-y-2.5">
            {importLogs.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-1">
                Записей о загрузках пока нет. После выбора фотографий здесь появятся формат, размер и возможные ошибки декодирования.
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {importLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-[11px] space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
                      <span>{LOG_KIND_LABEL[log.kind]}</span>
                      <span className="text-[var(--text-muted)] tabular-nums font-normal">
                        {new Date(log.createdAt).toLocaleString('ru-RU')}
                      </span>
                    </div>
                    <div className="tabular-nums text-[var(--text)]">
                      Выбрано: {log.totalSelected} · Сохранено записей: {log.savedEntries} · Фото: {log.savedPhotos} · Ошибок: {log.failedCount}
                      {log.cancelled ? ' · Остановлено' : ''}
                    </div>
                    {log.samples.length > 0 && (
                      <div className="text-[var(--text-muted)] break-words">
                        Файлы: {log.samples.map((s) => `${s.name} (${s.type || '?'}, ${formatBytes(s.size)})`).join(', ')}
                      </div>
                    )}
                    {log.errors.length > 0 && (
                      <div className="text-[#C82E2E] dark:text-[#FF8E8E] space-y-0.5 break-words">
                        {log.errors.map((err, idx) => (
                          <div key={idx}>
                            <strong>{err.fileName}:</strong> {err.message}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {importLogs.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await clearImportLogs();
                  onClearLogsState();
                }}
                className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                Очистить журнал диагностики
              </button>
            )}
          </div>
        )}
      </section>

      {/* Модальное окно выборочной очистки хранилища */}
      {cleanupOpen && breakdown && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 pt-safe sm:p-4"
          onClick={() => {
            if (!cleaning) setCleanupOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-label="Выборочная очистка хранилища"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[88dvh] overflow-y-auto bg-[var(--bg)] text-[var(--text)] rounded-t-3xl sm:rounded-3xl border border-[var(--divider)] p-5 pb-nav-safe sm:pb-5 space-y-4 sheet-enter"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold">Очистка хранилища</h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Отметьте только те разделы, которые хотите удалить с устройства
                </p>
              </div>
              <button
                type="button"
                disabled={cleaning}
                onClick={() => setCleanupOpen(false)}
                aria-label="Закрыть окно очистки"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-[var(--surface)] flex items-center justify-center shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <label className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cleanupOpts.deleteDemoEntries)}
                  onChange={(e) =>
                    setCleanupOpts((prev) => ({ ...prev, deleteDemoEntries: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 accent-[#FF4D4D] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">Тестовые примеры</div>
                  <div className="text-[var(--text-muted)] tabular-nums">
                    {breakdown.demoEntriesCount}{' '}
                    {pluralize(breakdown.demoEntriesCount, 'запись', 'записи', 'записей')} ·{' '}
                    {formatBytes(breakdown.demoMediaBytes)}
                  </div>
                </div>
              </label>

              <label className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cleanupOpts.deleteOrphanedMedia)}
                  onChange={(e) =>
                    setCleanupOpts((prev) => ({ ...prev, deleteOrphanedMedia: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 accent-[#FF4D4D] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">Осиротевшие файлы фото</div>
                  <div className="text-[var(--text-muted)] tabular-nums">
                    {breakdown.orphanedMediaCount} шт. · {formatBytes(breakdown.orphanedMediaBytes)} (фото без привязки к записи)
                  </div>
                </div>
              </label>

              <label className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cleanupOpts.deleteStrokeData)}
                  onChange={(e) =>
                    setCleanupOpts((prev) => ({ ...prev, deleteStrokeData: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 accent-[#FF4D4D] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">Кэш иероглифов и скачанные пакеты черт</div>
                  <div className="text-[var(--text-muted)] tabular-nums">
                    {breakdown.strokeCharsCount} зн. · {formatBytes(breakdown.strokeApproxBytes)}
                  </div>
                </div>
              </label>

              <label className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cleanupOpts.deleteMasterPhotos)}
                  onChange={(e) =>
                    setCleanupOpts((prev) => ({ ...prev, deleteMasterPhotos: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 accent-[#FF4D4D] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">Загруженные мной портреты / образцы мастеров</div>
                  <div className="text-[var(--text-muted)] tabular-nums">
                    {breakdown.masterPhotoCount} шт. · {formatBytes(breakdown.masterPhotoBytes)}
                  </div>
                </div>
              </label>

              <label className="p-3 rounded-2xl bg-[#FFF1F1] dark:bg-[#2C1B1C] border border-[#FF4D4D]/40 flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cleanupOpts.deleteAllOwnEntries)}
                  onChange={(e) => {
                    setConfirmOwnWipe(false);
                    setCleanupOpts((prev) => ({
                      ...prev,
                      deleteAllOwnEntries: e.target.checked,
                    }));
                  }}
                  className="mt-0.5 w-4 h-4 accent-[#C82E2E] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-[#C82E2E] dark:text-[#FF8E8E]">
                    Все мои записи и фотографии
                  </div>
                  <div className="text-[var(--text-muted)] tabular-nums">
                    {breakdown.ownEntriesCount}{' '}
                    {pluralize(breakdown.ownEntriesCount, 'запись', 'записи', 'записей')} ·{' '}
                    {formatBytes(breakdown.ownMediaBytes)}
                  </div>
                  <div className="text-[11px] font-semibold text-[#C82E2E] dark:text-[#FF8E8E] mt-1 flex items-center gap-1">
                    <AlertTriangle size={12} />
                    Сначала сделайте экспорт .zip!
                  </div>
                </div>
              </label>

              <label className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cleanupOpts.clearPwaCaches)}
                  onChange={(e) =>
                    setCleanupOpts((prev) => ({ ...prev, clearPwaCaches: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 accent-[#FF4D4D] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">Сбросить кэш PWA и перезагрузить</div>
                  <div className="text-[var(--text-muted)] tabular-nums">
                    {formatBytes(breakdown.pwaCacheBytes)} · не удаляет записи и фото дневника
                  </div>
                </div>
              </label>
            </div>

            {confirmOwnWipe && cleanupOpts.deleteAllOwnEntries && (
              <div className="p-3 rounded-2xl bg-[#C82E2E] text-white text-xs font-medium space-y-1">
                <div>Подтвердите полное удаление всех ваших записей и фотографий из IndexedDB.</div>
                <div className="opacity-90">Это действие нельзя отменить без резервной копии .zip.</div>
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={cleaning}
                onClick={() => {
                  setCleanupOpen(false);
                  setConfirmOwnWipe(false);
                }}
                className="min-h-[46px] px-4 rounded-xl bg-[var(--surface)] text-sm font-medium"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={cleaning || !cleanupPreview.anySelected}
                onClick={() => void executeSelectiveCleanup()}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#C82E2E] disabled:opacity-45 text-white text-sm font-semibold leading-tight tabular-nums"
              >
                {cleaning
                  ? 'Очищаю...'
                  : confirmOwnWipe && cleanupOpts.deleteAllOwnEntries
                  ? 'Удалить все записи навсегда'
                  : cleanupPreview.anySelected
                  ? `Удалить выбранное (~${formatBytes(cleanupPreview.bytes)})`
                  : 'Выберите пункты'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
