import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Download,
  HardDrive,
  Monitor,
  Moon,
  RefreshCw,
  Smartphone,
  Sparkles,
  Sun,
  Upload,
} from 'lucide-react';
import { APP_VERSION, GITHUB_REPO_URL, REFERENCE_SOURCES } from '../data/catalog';
import type {
  AppSettings,
  SealBorderStyle,
  SealLayout,
  SealShape,
  SealStyle,
  ThemeMode,
} from '../types/models';
import { formatBytes, formatDateRu } from '../utils/analytics';
import {
  clearStrokeCache,
  exportBackupZip,
  getSingleCachedStrokeCount,
  getStorageStats,
  importBackupZip,
  type StorageStats,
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
}

export function SettingsView({
  settings,
  onUpdateSettings,
  onOpenInstallGuide,
  onDataImported,
}: SettingsViewProps) {
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [newMonument, setNewMonument] = useState('');
  const [newMaterial, setNewMaterial] = useState('');
  const [newMaterialKind, setNewMaterialKind] = useState<'paper' | 'brush' | 'ink'>('paper');
  const [updateInfo, setUpdateInfo] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [nameSystem, setNameSystem] = useState<'hanzi' | 'katakana' | 'hangul'>('hanzi');
  const [cachedStrokes, setCachedStrokes] = useState<number>(0);
  const zipInputRef = useRef<HTMLInputElement | null>(null);

  const nameSuggestion = useMemo(
    () => getSealTextForSystem(nameInput, nameSystem),
    [nameInput, nameSystem]
  );

  const seal = settings.seal;
  const sealLen = (seal.text || '夢').trim().length;

  const isNative = Capacitor.isNativePlatform();

  useEffect(() => {
    getStorageStats().then(setStats).catch(() => {});
    getSingleCachedStrokeCount().then(setCachedStrokes).catch(() => {});
  }, [settings.lastBackupAt]);

  const handleExportZip = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const { blob, filename } = await exportBackupZip();
      await shareOrDownloadBlob(blob, filename);
      setMessage(`Резервная копия создана: ${filename}`);
      await onDataImported();
      setStats(await getStorageStats());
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
      setStats(await getStorageStats());
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Не удалось прочитать архив .zip');
    } finally {
      setBusy(false);
      if (zipInputRef.current) zipInputRef.current.value = '';
    }
  };

  const handleCheckUpdate = async () => {
    setUpdateInfo('Проверяю обновления...');
    if (isNative) {
      try {
        const api = GITHUB_REPO_URL.replace('https://github.com/', 'https://api.github.com/repos/') + '/releases/latest';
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

    // Web / iPhone PWA: check Service Worker registration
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
        onChange={(e) => void handleImportZip(e.target.files?.[0] ?? null)}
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

        {/* Раскладка для 2 знаков */}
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

        {/* Стиль резки + Цвет пасты */}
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

        {/* Рамка + Фактура живого оттиска */}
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

        {/* Досужие печати — сяньчжан 閑章 */}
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

      {/* Storage & Backup */}
      <section className="p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-4">
        <div className="flex items-start gap-3">
          <HardDrive size={22} className="text-[var(--yume-red-text)] shrink-0 mt-0.5" />
          <div>
            <h2 className="text-lg font-semibold leading-tight">Хранилище и резервные копии</h2>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Все данные лежат локально в IndexedDB вашего устройства
            </p>
          </div>
        </div>

        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="p-3 rounded-2xl bg-[var(--bg)]">
              <div className="text-[var(--text-muted)]">Записей</div>
              <div className="text-lg font-semibold tabular-nums mt-0.5">{stats.entryCount}</div>
            </div>
            <div className="p-3 rounded-2xl bg-[var(--bg)]">
              <div className="text-[var(--text-muted)]">Файлов фото</div>
              <div className="text-lg font-semibold tabular-nums mt-0.5">{stats.mediaCount}</div>
            </div>
            <div className="p-3 rounded-2xl bg-[var(--bg)]">
              <div className="text-[var(--text-muted)]">Занято</div>
              <div className="text-lg font-semibold tabular-nums mt-0.5">
                {formatBytes(stats.estimatedUsageBytes)}
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-[var(--bg)]">
              <div className="text-[var(--text-muted)]">Защита от очистки</div>
              <div className="text-sm font-semibold mt-1">
                {stats.persisted ? 'Активна' : 'Стандарт'}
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
          {cachedStrokes > 0 && (
            <button
              type="button"
              onClick={async () => {
                await clearStrokeCache();
                setCachedStrokes(0);
                setMessage('Кэш одиночных онлайн-иероглифов очищен (скачанные пакеты сохранены).');
              }}
              className="min-h-[30px] px-2.5 rounded-lg bg-[var(--bg)] border border-[var(--divider)] text-[11px] font-semibold text-[var(--text)] hover:border-[var(--divider-strong)]"
            >
              Очистить кэш черт ({cachedStrokes})
            </button>
          )}
        </div>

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

        <StrokePacksManager
          mode="embedded"
          onPacksChanged={() => {
            getStorageStats().then(setStats).catch(() => {});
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
    </div>
  );
}
