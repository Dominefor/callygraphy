import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  HardDrive,
  Monitor,
  Moon,
  RefreshCw,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { APP_VERSION, GITHUB_REPO_URL, REFERENCE_SOURCES } from '../data/catalog';
import type {
  AppSettings,
  ImportLogEntry,
  SealBorderStyle,
  SealLayout,
  SealShape,
  SealStyle,
  ThemeMode,
} from '../types/models';
import { formatBytes, formatDateRu, formatShortDateRu, pluralize } from '../utils/analytics';
import {
  clearImportLogs,
  type DetailedStorageBreakdown,
  exportBackupZip,
  formatImportLogsReport,
  getDetailedStorageBreakdown,
  getImportLogs,
  importBackupZip,
  performSelectiveStorageCleanup,
  type SelectiveCleanupOptions,
} from '../utils/db';
import {
  getSealTextForSystem,
  SEAL_PASTE_COLORS,
  XIANZHANG_PRESETS,
} from '../utils/sealNames';
import { shareOrDownloadBlob } from '../utils/studioExport';
import { SealStamp } from './brand/SealStamp';
import { YumeLogo } from './brand/YumeLogo';
import { StrokePacksManager } from './StrokePacksManager';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onOpenInstallGuide: () => void;
  onDataImported: () => Promise<void>;
  onShowAllEntries: () => void;
}

const LOG_KIND_LABEL: Record<ImportLogEntry['kind'], string> = {
  single: 'Одиночная / серия',
  bulk: 'Массовый импорт',
  extra: 'Доп. листы в запись',
  reference: 'Образец в запись',
};

export function SettingsView({
  settings,
  onUpdateSettings,
  onOpenInstallGuide,
  onDataImported,
  onShowAllEntries,
}: SettingsViewProps) {
  const [breakdown, setBreakdown] = useState<DetailedStorageBreakdown | null>(null);
  const [importLogs, setImportLogs] = useState<ImportLogEntry[]>([]);
  const [logsExpanded, setLogsExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [newMonument, setNewMonument] = useState('');
  const [newMaterial, setNewMaterial] = useState('');
  const [newMaterialKind, setNewMaterialKind] = useState<'paper' | 'brush' | 'ink'>('paper');
  const [updateInfo, setUpdateInfo] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [nameSystem, setNameSystem] = useState<'hanzi' | 'katakana' | 'hangul'>('hanzi');

  // Модальное окно выборочной очистки хранилища
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [cleanupOpts, setCleanupOpts] = useState<SelectiveCleanupOptions>({});
  const [confirmOwnWipe, setConfirmOwnWipe] = useState(false);
  const [cleaning, setCleaning] = useState(false);

  const zipInputRef = useRef<HTMLInputElement | null>(null);

  const nameSuggestion = useMemo(
    () => getSealTextForSystem(nameInput, nameSystem),
    [nameInput, nameSystem]
  );

  const seal = settings.seal;
  const sealLen = (seal.text || '夢').trim().length;
  const isNative = Capacitor.isNativePlatform();

  const refreshDiagnostics = useCallback(async () => {
    const [b, logs] = await Promise.all([
      getDetailedStorageBreakdown(),
      getImportLogs(),
    ]);
    setBreakdown(b);
    setImportLogs(logs);
  }, []);

  useEffect(() => {
    void refreshDiagnostics();
  }, [refreshDiagnostics, settings.lastBackupAt]);

  const openCleanupModal = async () => {
    const latest = await getDetailedStorageBreakdown();
    setBreakdown(latest);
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
      await refreshDiagnostics();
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
    const text = formatImportLogsReport(importLogs, breakdown);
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
      await refreshDiagnostics();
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
      await refreshDiagnostics();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Не удалось прочитать архив .zip');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckUpdate = async () => {
    setUpdateInfo('Проверяю обновления...');
    if (isNative) {
      try {
        const api =
          GITHUB_REPO_URL.replace('https://github.com/', 'https://api.github.com/repos/') +
          '/releases/latest';
        const res = await fetch(api);
        if (!res.ok) throw new Error('Release API unavailable');
        const data = (await res.json()) as { tag_name?: string; html_url?: string };
        setUpdateInfo(
          data.tag_name && data.tag_name !== `v${APP_VERSION}`
            ? `Доступна новая версия APK (${data.tag_name}). Откройте страницу релизов GitHub для загрузки.`
            : `У вас установлена актуальная версия APK (${APP_VERSION}).`
        );
      } catch {
        setUpdateInfo('Не удалось связаться с GitHub Releases. Проверьте интернет-соединение.');
      }
      return;
    }

    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg) {
          setUpdateInfo(`Текущая версия ${APP_VERSION} (офлайн-воркер активируется после сборки).`);
          return;
        }
        await reg.update();
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          window.location.reload();
        } else {
          setUpdateInfo(`У вас установлена свежая веб-версия (${APP_VERSION}).`);
        }
      } else {
        setUpdateInfo(`Текущая версия ${APP_VERSION}.`);
      }
    } catch {
      setUpdateInfo('Проверка обновлений доступна при наличии интернета.');
    }
  };

  const updateSeal = (patch: Partial<AppSettings['seal']>) => {
    void onUpdateSettings({
      ...settings,
      seal: { ...settings.seal, ...patch },
    });
  };

  const addMonument = async () => {
    const val = newMonument.trim();
    if (!val) return;
    await onUpdateSettings({
      ...settings,
      customMonuments: Array.from(new Set([...settings.customMonuments, val])),
    });
    setNewMonument('');
  };

  const addMaterial = async () => {
    const val = newMaterial.trim();
    if (!val) return;
    await onUpdateSettings({
      ...settings,
      customMaterials: {
        ...settings.customMaterials,
        [newMaterialKind]: Array.from(
          new Set([...settings.customMaterials[newMaterialKind], val])
        ),
      },
    });
    setNewMaterial('');
  };

  return (
    <div className="space-y-5 max-w-4xl pb-4 sm:pb-6">
      <input
        ref={zipInputRef}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files?.[0] ?? null;
          e.target.value = '';
          void handleImportZip(picked);
        }}
      />

      {message && (
        <div className="p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider-strong)] text-sm">
          {message}
        </div>
      )}

      {/* Мастерская личной печати */}
      <section className="p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">Мастерская личной печати</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Живой оттиск для коллажей, анимаций и сравнений «Было / Стало»
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-[#FAF4E8] dark:bg-[#231D17] border border-[#8A6D46]/20 shadow-[0_1px_3px_rgba(0,0,0,0.06)] shrink-0">
            <SealStamp seal={seal} size={68} />
          </div>
        </div>

        {/* Генератор из русского имени */}
        <div className="p-4 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
            <Sparkles size={14} className="text-[#FF4D4D]" />
            Перевести имя в знаки (100% офлайн)
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--surface)]">
            {(
              [
                { id: 'hanzi', label: 'Китайские' },
                { id: 'katakana', label: 'Катакана' },
                { id: 'hangul', label: 'Хангыль' },
              ] as const
            ).map((sys) => (
              <button
                key={sys.id}
                type="button"
                onClick={() => setNameSystem(sys.id)}
                className={`min-h-[36px] px-1 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
                  nameSystem === sys.id
                    ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                {sys.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Например: Анна, Дмитрий, Екатерина"
              className="min-w-0 flex-1 min-h-[44px] px-3.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF4D4D]/35 focus:border-[#FF4D4D]"
            />
            <button
              type="button"
              disabled={!nameSuggestion.text}
              onClick={() => {
                if (nameSuggestion.text) updateSeal({ text: nameSuggestion.text });
              }}
              className="shrink-0 min-h-[44px] px-4 rounded-xl bg-[#FF4D4D] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap inline-flex items-center justify-center gap-1.5"
            >
              Применить{nameSuggestion.text ? ` · ${nameSuggestion.text}` : ''}
            </button>
          </div>

          {nameSuggestion.note && (
            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              {nameSuggestion.note}
            </p>
          )}
        </div>

        {/* Текст и форма */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-xs text-[var(--text-muted)]">Текст печати (1–4 знака)</span>
            <input
              type="text"
              maxLength={4}
              value={seal.text}
              onChange={(e) => updateSeal({ text: e.target.value.slice(0, 4) })}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-base focus:outline-none focus:ring-2 focus:ring-[#FF4D4D]/35 focus:border-[#FF4D4D]"
            />
            {sealLen >= 4 && (
              <span className="block text-[10px] text-[var(--text-muted)] pt-0.5 leading-snug">
                Порядок чтения 4 знаков: справа налево, сверху вниз (сначала правая колонка, затем левая).
              </span>
            )}
          </label>
          <div className="space-y-1">
            <span className="text-xs text-[var(--text-muted)]">Форма</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'square', label: 'Квадрат' },
                  { id: 'circle', label: 'Круг' },
                  { id: 'oval', label: 'Овал' },
                ] as Array<{ id: SealShape; label: string }>
              ).map((sh) => (
                <button
                  key={sh.id}
                  type="button"
                  onClick={() => updateSeal({ shape: sh.id })}
                  className={`min-h-[44px] rounded-xl text-xs font-semibold ${
                    seal.shape === sh.id
                      ? 'bg-[var(--text)] text-[var(--bg)]'
                      : 'bg-[var(--bg)] text-[var(--text-muted)] border border-[var(--divider)]'
                  }`}
                >
                  {sh.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {sealLen === 2 && (
          <div className="space-y-1.5">
            <span className="text-xs text-[var(--text-muted)]">Раскладка 2 знаков</span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'vertical', label: 'Вертикально (сверху вниз)' },
                  { id: 'horizontal', label: 'Горизонтально' },
                ] as Array<{ id: SealLayout; label: string }>
              ).map((ly) => {
                const active = (seal.layout ?? 'vertical') === ly.id;
                return (
                  <button
                    key={ly.id}
                    type="button"
                    onClick={() => updateSeal({ layout: ly.id })}
                    className={`min-h-[40px] px-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-[var(--text)] text-[var(--bg)] border-[var(--text)]'
                        : 'bg-[var(--bg)] text-[var(--text-muted)] border-[var(--divider)]'
                    }`}
                  >
                    {ly.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <span className="text-xs text-[var(--text-muted)]">Стиль резьбы</span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'zhuwen', label: 'Чжувэнь (朱文)', hint: 'красный знак' },
                  { id: 'baiwen', label: 'Байвэнь (白文)', hint: 'белый знак' },
                ] as Array<{ id: SealStyle; label: string; hint: string }>
              ).map((st) => {
                const active = (seal.style ?? 'baiwen') === st.id;
                const activeBg = seal.color ?? '#A82424';
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => updateSeal({ style: st.id })}
                    style={active ? { backgroundColor: activeBg, borderColor: activeBg } : undefined}
                    className={`min-h-[48px] px-2.5 py-1.5 rounded-xl text-left border transition-colors ${
                      active ? 'text-white' : 'bg-[var(--bg)] text-[var(--text)] border-[var(--divider)]'
                    }`}
                  >
                    <div className="text-[11px] font-semibold leading-tight">{st.label}</div>
                    <div className={`text-[10px] mt-0.5 ${active ? 'text-white/85' : 'text-[var(--text-muted)]'}`}>
                      {st.hint}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs text-[var(--text-muted)]">Оттенок пасты</span>
            <div className="grid grid-cols-3 gap-1.5">
              {SEAL_PASTE_COLORS.map((c) => {
                const active = (seal.color ?? '#A82424') === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => updateSeal({ color: c.id })}
                    className={`min-h-[48px] px-1.5 py-1.5 rounded-xl border flex flex-col items-center justify-center gap-1 transition-colors ${
                      active
                        ? 'border-[var(--text)] bg-[var(--bg)]'
                        : 'border-[var(--divider)] bg-[var(--bg)] opacity-80 hover:opacity-100'
                    }`}
                  >
                    <span
                      className="w-5 h-5 rounded-full border border-black/15"
                      style={{ backgroundColor: c.id }}
                    />
                    <span className="text-[10px] font-semibold leading-tight text-center">
                      {c.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div className="space-y-1.5">
            <span className="text-xs text-[var(--text-muted)]">Рамка</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'thin', label: 'Тонкая' },
                  { id: 'double', label: 'Двойная' },
                  { id: 'bold', label: 'Жирная' },
                ] as Array<{ id: SealBorderStyle; label: string }>
              ).map((b) => {
                const active = (seal.borderStyle ?? 'thin') === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => updateSeal({ borderStyle: b.id })}
                    className={`min-h-[42px] rounded-xl text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-[var(--text)] text-[var(--bg)] border-[var(--text)]'
                        : 'bg-[var(--bg)] text-[var(--text-muted)] border-[var(--divider)]'
                    }`}
                  >
                    {b.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={seal.textured ?? true}
            onClick={() => updateSeal({ textured: !(seal.textured ?? true) })}
            className="min-h-[42px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-between gap-2 text-xs font-semibold"
          >
            <span>Фактура живого оттиска</span>
            <span
              className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center ${
                seal.textured ?? true ? 'bg-[#A82424] justify-end' : 'bg-[var(--surface-2)] justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
            </span>
          </button>
        </div>

        <div className="space-y-2 pt-2 border-t border-[var(--divider)]">
          <div className="text-xs font-semibold text-[var(--text-muted)]">
            Досужие печати — сяньчжан <span lang="zh-Hant">閑章</span> (в 1 тап)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
            {XIANZHANG_PRESETS.map((p) => {
              const active = seal.text === p.text;
              return (
                <button
                  key={p.text}
                  type="button"
                  onClick={() => updateSeal({ text: p.text })}
                  className={`p-2 rounded-xl border text-left transition-colors ${
                    active
                      ? 'bg-[#A82424] text-white border-[#A82424]'
                      : 'bg-[var(--bg)] text-[var(--text)] border-[var(--divider)] hover:border-[var(--divider-strong)]'
                  }`}
                >
                  <div
                    className="text-base font-semibold leading-none"
                    lang="zh-Hant"
                    style={{ fontFamily: "'Noto Serif TC', 'Songti TC', serif" }}
                  >
                    {p.text}
                  </div>
                  <div
                    className={`text-[10px] mt-1 leading-tight line-clamp-2 ${
                      active ? 'text-white/90' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {p.meaning}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Theme switcher */}
      <section className="p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3">
        <h2 className="text-lg font-semibold">Тема оформления</h2>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'light', label: 'Светлая', icon: Sun },
              { id: 'dark', label: 'Тёмная', icon: Moon },
              { id: 'system', label: 'Авто', icon: Monitor },
            ] as Array<{ id: ThemeMode; label: string; icon: typeof Sun }>
          ).map((t) => {
            const Icon = t.icon;
            const active = settings.theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => void onUpdateSettings({ ...settings, theme: t.id })}
                className={`min-h-[56px] px-2 py-3 rounded-2xl flex flex-col items-center justify-center gap-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#FF4D4D] text-white'
                    : 'bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <Icon size={18} />
                <span className="whitespace-nowrap">{t.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Storage Diagnostics, Logs & Selective Cleanup */}
      <section className="p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <HardDrive size={22} className="text-[var(--yume-red-text)] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-lg font-semibold leading-tight">Хранилище и резервные копии</h2>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Прозрачная диагностика IndexedDB и кэша приложения на устройстве
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void refreshDiagnostics()}
            aria-label="Пересчитать статистику хранилища"
            className="shrink-0 min-w-[38px] min-h-[38px] rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center"
          >
            <RefreshCw size={15} />
          </button>
        </div>

        {breakdown && (
          <div className="space-y-2.5 text-xs">
            {/* Карточка записей + Показать все без фильтров */}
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

            {/* Подробная сетка категорий */}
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
            className="min-h-[36px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider-strong)] text-xs font-semibold text-[#C82E2E] dark:text-[#FF8E8E] inline-flex items-center gap-1.5"
          >
            <Trash2 size={14} />
            Очистить хранилище…
          </button>
        </div>

        {/* Резервные копии .zip */}
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExportZip()}
            className="min-h-[46px] px-4 rounded-xl bg-[#FF4D4D] text-white text-sm font-semibold inline-flex items-center gap-2"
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

          <button
            type="button"
            disabled={busy}
            onClick={() => zipInputRef.current?.click()}
            className="min-h-[46px] px-4 rounded-xl bg-[var(--bg)] border border-[var(--divider-strong)] text-sm font-medium inline-flex items-center gap-2"
          >
            <Upload size={17} />
            Импорт .zip
          </button>
        </div>

        {/* Раскрывающийся журнал последних загрузок и ошибок (iOS Safari диагностика) */}
        <div className="rounded-2xl bg-[var(--bg)] border border-[var(--divider)] overflow-hidden">
          <div className="flex items-center justify-between gap-2 p-3">
            <button
              type="button"
              onClick={() => setLogsExpanded((v) => !v)}
              aria-expanded={logsExpanded}
              className="flex-1 text-left flex items-center gap-2 text-xs font-semibold min-h-[32px]"
            >
              {logsExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              <span>
                Журнал последних загрузок / ошибок ({importLogs.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyReport()}
              className="shrink-0 min-h-[32px] px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--divider)] text-[11px] font-semibold inline-flex items-center gap-1"
            >
              <Copy size={12} />
              Скопировать отчёт
            </button>
          </div>

          {logsExpanded && (
            <div className="px-3 pb-3 pt-1 border-t border-[var(--divider)] space-y-2.5">
              {importLogs.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-2">
                  Записей о загрузках пока нет. После выбора фотографий здесь появятся формат, размер и возможные ошибки декодирования.
                </p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {importLogs.map((log) => (
                    <div
                      key={log.id}
                      className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-[11px] space-y-1"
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
                    setImportLogs([]);
                  }}
                  className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  Очистить журнал диагностики
                </button>
              )}
            </div>
          )}
        </div>

        <StrokePacksManager
          mode="embedded"
          onPacksChanged={() => {
            void refreshDiagnostics();
          }}
        />
      </section>

      {/* Custom monuments & materials */}
      <section className="p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-4 overflow-hidden">
        <h2 className="text-lg font-semibold">Мои памятники и материалы</h2>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={newMonument}
            onChange={(e) => setNewMonument(e.target.value)}
            placeholder="Добавить памятник / текст"
            className="min-w-0 flex-1 min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF4D4D]/35 focus:border-[#FF4D4D]"
          />
          <button
            type="button"
            onClick={() => void addMonument()}
            className="shrink-0 min-h-[44px] px-4 rounded-xl bg-[var(--text)] text-[var(--bg)] text-xs font-semibold whitespace-nowrap"
          >
            Добавить
          </button>
        </div>
        {settings.customMonuments.length > 0 && (
          <p className="text-xs text-[var(--text-muted)] break-words">{settings.customMonuments.join(' · ')}</p>
        )}

        <div className="flex flex-col sm:flex-row gap-2">
          <select
            value={newMaterialKind}
            onChange={(e) => setNewMaterialKind(e.target.value as 'paper' | 'brush' | 'ink')}
            aria-label="Тип материала"
            className="shrink-0 min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs"
          >
            <option value="paper">Бумага</option>
            <option value="brush">Кисть</option>
            <option value="ink">Тушь</option>
          </select>
          <input
            type="text"
            value={newMaterial}
            onChange={(e) => setNewMaterial(e.target.value)}
            placeholder="Название материала"
            className="min-w-0 flex-1 min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF4D4D]/35 focus:border-[#FF4D4D]"
          />
          <button
            type="button"
            onClick={() => void addMaterial()}
            className="shrink-0 min-h-[44px] px-4 rounded-xl bg-[var(--text)] text-[var(--bg)] text-xs font-semibold whitespace-nowrap"
          >
            Добавить
          </button>
        </div>
      </section>

      {/* Install & Updates */}
      <section className="p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3">
        <h2 className="text-lg font-semibold">Установка и обновления</h2>
        <div className="flex flex-col sm:flex-row gap-2.5">
          {!isNative && (
            <button
              type="button"
              onClick={onOpenInstallGuide}
              className="w-full min-h-[46px] px-4 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-sm font-medium inline-flex items-center justify-center gap-2"
            >
              <Smartphone size={17} className="shrink-0" />
              <span>Добавить на экран Домой</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCheckUpdate()}
            className="w-full min-h-[46px] px-4 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-sm font-medium inline-flex items-center justify-center gap-2"
          >
            <RefreshCw size={16} className="shrink-0" />
            <span>{isNative ? 'Проверить обновление APK' : 'Проверить обновление PWA'}</span>
          </button>
        </div>
        {updateInfo && <p className="text-xs text-[var(--text-muted)]">{updateInfo}</p>}
      </section>

      {/* About */}
      <section className="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-4">
        <div className="flex items-center gap-5">
          <YumeLogo size={68} />
          <div>
            <h2 className="text-lg font-semibold">Юмэ (夢) · Каллиграфический дневник</h2>
            <p className="text-xs text-[var(--text-muted)] mt-1 tabular-nums">
              «Мечта и тушь» · версия {APP_VERSION} · полностью офлайн
            </p>
          </div>
        </div>
        <p className="text-sm text-[var(--text)] leading-relaxed">
          Создано с уважением к центру восточных языков и культуры «Юмэ» (Екатеринбург).
        </p>
        <div className="space-y-1 text-xs text-[var(--text-muted)] leading-relaxed">
          {REFERENCE_SOURCES.map((s) => (
            <div key={s.title}>
              <strong className="text-[var(--text)]">{s.title}</strong> — {s.note}
            </div>
          ))}
        </div>
      </section>

      {/* Модальное окно выборочной очистки хранилища */}
      {cleanupOpen && breakdown && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (!cleaning) setCleanupOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-label="Выборочная очистка хранилища"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[88dvh] overflow-y-auto bg-[var(--bg)] text-[var(--text)] rounded-t-3xl sm:rounded-3xl border border-[var(--divider)] p-5 pb-[calc(var(--safe-bottom)+1.25rem)] sm:pb-5 space-y-4 sheet-enter"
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
