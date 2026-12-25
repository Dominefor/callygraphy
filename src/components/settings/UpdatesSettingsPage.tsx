import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import QRCode from 'qrcode';
import { Check, Copy, Globe, RefreshCw, Smartphone, Trash2 } from 'lucide-react';
import { APP_VERSION, GITHUB_REPO_URL } from '../../data/catalog';
import { formatBytes } from '../../utils/analytics';
import { performSelectiveStorageCleanup } from '../../utils/db';
import { triggerHaptic } from '../../utils/haptics';

interface UpdatesSettingsPageProps {
  pwaCacheBytes: number;
  onOpenInstallGuide: () => void;
  onRefreshDiagnostics: () => Promise<void>;
}

export function UpdatesSettingsPage({
  pwaCacheBytes,
  onOpenInstallGuide,
  onRefreshDiagnostics,
}: UpdatesSettingsPageProps) {
  const isNative = Capacitor.isNativePlatform();
  const [webStatus, setWebStatus] = useState<string | null>(null);
  const [apkStatus, setApkStatus] = useState<string | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const shareUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : GITHUB_REPO_URL;

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(shareUrl, {
      width: 240,
      margin: 2,
      color: {
        dark: '#1D1816',
        light: '#FAF4E8',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [shareUrl]);

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      triggerHaptic(8);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleCheckWebUpdate = async () => {
    setWebStatus('Проверяю обновление Web SW...');
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg) {
          setWebStatus(`Текущая веб-версия ${APP_VERSION} (офлайн-воркер активируется в продакшен-сборке).`);
          return;
        }
        await reg.update();
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          window.location.reload();
        } else {
          setWebStatus(`Установлена актуальная веб-версия (${APP_VERSION}).`);
        }
      } else {
        setWebStatus(`Текущая версия ${APP_VERSION}.`);
      }
    } catch {
      setWebStatus('Проверка обновлений Web SW доступна при наличии интернета.');
    }
  };

  const handleCheckApkUpdate = async () => {
    setApkStatus('Проверяю релизы Android APK...');
    try {
      const api =
        GITHUB_REPO_URL.replace('https://github.com/', 'https://api.github.com/repos/') +
        '/releases/latest';
      const res = await fetch(api);
      if (!res.ok) throw new Error('Release API unavailable');
      const data = (await res.json()) as { tag_name?: string };
      setApkStatus(
        data.tag_name && data.tag_name !== `v${APP_VERSION}`
          ? `Доступна новая версия APK (${data.tag_name}). Откройте релизы GitHub для загрузки.`
          : `Установлена актуальная версия APK (${APP_VERSION}).`
      );
    } catch {
      setApkStatus('Не удалось проверить релиз Android APK. Проверьте интернет или репозиторий GitHub.');
    }
  };

  const handleResetPwaCacheOnly = async () => {
    setClearingCache(true);
    try {
      await performSelectiveStorageCleanup({ clearPwaCaches: true });
      await onRefreshDiagnostics();
      setWebStatus('Кэш приложения (SW и шрифты) сброшен. Страница перезагружается...');
      window.location.reload();
    } catch {
      setWebStatus('Не удалось сбросить кэш приложения.');
    } finally {
      setClearingCache(false);
    }
  };

  return (
    <div className="space-y-4 max-w-2xl pb-28 lg:pb-10">
      {!isNative && (
        <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3">
          <div>
            <h2 className="text-base sm:text-lg font-semibold">Установка на устройство</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
              Откройте пошаговую инструкцию, чтобы закрепить «Мечту и тушь» на экране «Домой» iPhone как офлайн-приложение
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenInstallGuide}
            className="w-full min-h-[46px] px-4 rounded-xl bg-[#FF4D4D] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            <Smartphone size={17} className="shrink-0" />
            <span>Добавить на экран Домой</span>
          </button>
        </section>
      )}

      {/* Offline QR code: Поделиться приложением */}
      <section
        className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3"
        data-testid="share-app-qr-section"
      >
        <div>
          <h2 className="text-base sm:text-lg font-semibold">Поделиться приложением</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
            Офлайн QR-код — покажите другу на экране, чтобы открыть «Мечту и тушь» без поиска ссылки
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-4 p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)]">
          <div className="w-36 h-36 rounded-2xl bg-[#FAF4E8] border border-[#8A6D46]/25 flex items-center justify-center overflow-hidden shrink-0">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="QR-код со ссылкой на приложение"
                data-testid="share-app-qr-img"
                className="w-full h-full object-contain"
              />
            ) : (
              <span className="text-[11px] text-[#8E7B6A]">QR…</span>
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-2.5 text-center sm:text-left w-full">
            <div className="text-xs text-[var(--text-muted)] break-all leading-relaxed">
              {shareUrl}
            </div>
            <button
              type="button"
              onClick={() => void handleCopyShareLink()}
              className="w-full sm:w-auto min-h-[42px] px-4 rounded-xl bg-[var(--text)] text-[var(--bg)] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              {copiedLink ? <Check size={15} /> : <Copy size={15} />}
              <span>{copiedLink ? 'Ссылка скопирована' : 'Скопировать ссылку'}</span>
            </button>
          </div>
        </div>
      </section>

      <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3">
        <div>
          <h2 className="text-base sm:text-lg font-semibold">Проверка обновлений</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
            Текущая среда: {isNative ? 'Android APK' : 'PWA · Web'} · версия {APP_VERSION}
          </p>
        </div>

        <div className="space-y-2.5">
          <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-2">
            <button
              type="button"
              onClick={() => void handleCheckWebUpdate()}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm font-medium inline-flex items-center justify-center gap-2"
            >
              <Globe size={16} className="shrink-0" />
              <span>Проверить обновление Web SW</span>
            </button>
            {webStatus && <p className="text-xs text-[var(--text-muted)] leading-snug">{webStatus}</p>}
          </div>

          <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-2">
            <button
              type="button"
              onClick={() => void handleCheckApkUpdate()}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm font-medium inline-flex items-center justify-center gap-2"
            >
              <RefreshCw size={16} className="shrink-0" />
              <span>Проверить обновление Android APK</span>
            </button>
            {apkStatus && <p className="text-xs text-[var(--text-muted)] leading-snug">{apkStatus}</p>}
          </div>
        </div>
      </section>

      <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3">
        <div>
          <h2 className="text-sm font-semibold">Сброс только кэша приложения (SW)</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug tabular-nums">
            Текущий кэш: {formatBytes(pwaCacheBytes)}. Удаляет только закэшированные файлы интерфейса и шрифтов — ваши записи и фотографии в журнале остаются нетронутыми.
          </p>
        </div>
        <button
          type="button"
          disabled={clearingCache}
          onClick={() => void handleResetPwaCacheOnly()}
          className="min-h-[44px] px-4 rounded-xl bg-[var(--bg)] border border-[var(--divider-strong)] disabled:opacity-45 text-xs font-semibold text-[#C82E2E] dark:text-[#FF8E8E] inline-flex items-center gap-1.5"
        >
          <Trash2 size={14} />
          {clearingCache ? 'Сбрасываю кэш...' : 'Сбросить кэш приложения (SW)'}
        </button>
      </section>
    </div>
  );
}
