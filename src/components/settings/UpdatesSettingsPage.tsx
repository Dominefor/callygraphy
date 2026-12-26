import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  RefreshCw,
  Smartphone,
  Trash2,
} from 'lucide-react';
import {
  APP_VERSION,
  GITHUB_RELEASES_URL,
  GITHUB_REPO,
  GITHUB_REPO_URL,
  normalizeAppVersion,
} from '../../config/appMeta';
import {
  fetchLatestApkRelease,
  isAndroidBrowser,
  type ApkReleaseLookupResult,
} from '../../utils/apkRelease';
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
  const isAndroidWeb = isAndroidBrowser(
    typeof navigator !== 'undefined' ? navigator.userAgent : '',
    isNative
  );

  const [webStatus, setWebStatus] = useState<string | null>(null);
  const [nativeApkStatus, setNativeApkStatus] = useState<string | null>(null);
  const [apkChecking, setApkChecking] = useState(false);
  const [apkLookup, setApkLookup] = useState<ApkReleaseLookupResult | null>(null);
  const [copiedApkLink, setCopiedApkLink] = useState(false);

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

  const loadLatestApk = useCallback(async () => {
    setApkChecking(true);
    const result = await fetchLatestApkRelease({ repo: GITHUB_REPO, timeoutMs: 6000 });
    setApkLookup(result);
    setApkChecking(false);
  }, []);

  useEffect(() => {
    if (isNative) return;
    let active = true;
    setApkChecking(true);
    fetchLatestApkRelease({ repo: GITHUB_REPO, timeoutMs: 6000 })
      .then((result) => {
        if (active) {
          setApkLookup(result);
          setApkChecking(false);
        }
      })
      .catch(() => {
        if (active) {
          setApkLookup({ status: 'offline' });
          setApkChecking(false);
        }
      });
    return () => {
      active = false;
    };
  }, [isNative]);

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

  const handleCopyApkLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      triggerHaptic(8);
      setCopiedApkLink(true);
      window.setTimeout(() => setCopiedApkLink(false), 2200);
    } catch {
      setCopiedApkLink(false);
    }
  };

  const handleCheckWebUpdate = async () => {
    setWebStatus('Проверяю обновление PWA...');
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg) {
          setWebStatus(
            `Текущая веб-версия ${APP_VERSION} (офлайн-воркер активируется в продакшен-сборке).`
          );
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
      setWebStatus('Проверка обновлений PWA доступна при наличии интернета.');
    }
  };

  const handleCheckNativeApkUpdate = async () => {
    setNativeApkStatus('Проверяю релизы Android APK...');
    const res = await fetchLatestApkRelease({ repo: GITHUB_REPO, timeoutMs: 6000 });
    if (res.status === 'offline') {
      setNativeApkStatus('Недоступно офлайн.');
      return;
    }
    if (res.status === 'not_published') {
      setNativeApkStatus('Релиз Android APK ещё не опубликован на GitHub.');
      return;
    }
    const { tagName, sizeLabel } = res.release;
    if (normalizeAppVersion(tagName) !== APP_VERSION) {
      setNativeApkStatus(
        `Доступна новая версия APK: ${tagName}${sizeLabel ? ` (${sizeLabel})` : ''}. Откройте релизы GitHub для обновления.`
      );
    } else {
      setNativeApkStatus(`Установлена актуальная версия APK (${APP_VERSION}).`);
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

  const renderAndroidApkCard = (prominent: boolean) => (
    <section
      data-testid="android-apk-download-card"
      data-prominent={prominent ? 'true' : 'false'}
      className={
        prominent
          ? 'p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[#FF4D4D]/35 space-y-3'
          : 'p-4 rounded-3xl bg-[var(--surface)]/75 border border-[var(--divider)] space-y-2.5'
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className={prominent ? 'text-base sm:text-lg font-semibold' : 'text-sm font-semibold'}>
            Приложение для Android (APK)
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
            {prominent
              ? 'Отдельный установочный файл Android из официального релиза GitHub'
              : 'Если хотите поделиться файлом установки с другом на Android'}
          </p>
        </div>
        <button
          type="button"
          disabled={apkChecking}
          onClick={() => void loadLatestApk()}
          className="min-h-[34px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
        >
          <RefreshCw size={12} className={apkChecking ? 'animate-spin' : ''} />
          <span>Проверить APK</span>
        </button>
      </div>

      {apkChecking && !apkLookup && (
        <p className="text-xs text-[var(--text-muted)]">Проверяю доступность APK…</p>
      )}

      {apkLookup?.status === 'available' && (
        <div className="space-y-2.5 pt-0.5">
          <div className="text-xs text-[var(--text-muted)] tabular-nums">
            Версия <span className="font-semibold text-[var(--text)]">{apkLookup.release.tagName}</span>
            {apkLookup.release.sizeLabel ? ` · ${apkLookup.release.sizeLabel}` : ''}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={apkLookup.release.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              download={apkLookup.release.assetName}
              className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                prominent
                  ? 'bg-[#D93232] text-white'
                  : 'bg-[var(--text)] text-[var(--bg)]'
              }`}
            >
              <Download size={15} />
              <span>Скачать Android APK</span>
            </a>
            <button
              type="button"
              onClick={() => void handleCopyApkLink(apkLookup.release.downloadUrl)}
              className="min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              {copiedApkLink ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedApkLink ? 'Ссылка скопирована' : 'Скопировать ссылку'}</span>
            </button>
          </div>
        </div>
      )}

      {apkLookup?.status === 'not_published' && (
        <div className="space-y-2">
          <p className="text-xs text-[var(--text-muted)] leading-snug">
            APK ещё не опубликован — пока на Android можно установить PWA прямо из браузера
          </p>
          <a
            href={apkLookup.releasesUrl || GITHUB_RELEASES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <ExternalLink size={13} />
            <span>Открыть страницу релизов</span>
          </a>
        </div>
      )}

      {apkLookup?.status === 'offline' && (
        <p className="text-xs text-[var(--text-muted)]">Недоступно офлайн</p>
      )}
    </section>
  );

  return (
    <div className="space-y-4 max-w-2xl pb-page-safe lg:pb-10">
      {!isNative && (
        <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3">
          <div>
            <h2 className="text-base sm:text-lg font-semibold">Установка на устройство</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
              Откройте пошаговую инструкцию, чтобы закрепить «Мечту и тушь» на экране «Домой» как офлайн-приложение
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenInstallGuide}
            className="w-full min-h-[46px] px-4 rounded-xl bg-[#D93232] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            <Smartphone size={17} className="shrink-0" />
            <span>Добавить на экран Домой</span>
          </button>
        </section>
      )}

      {/* На Android в браузере карточка APK заметна сразу под установкой PWA */}
      {!isNative && isAndroidWeb && renderAndroidApkCard(true)}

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
          {!isNative && (
            <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-2">
              <button
                type="button"
                onClick={() => void handleCheckWebUpdate()}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm font-medium inline-flex items-center justify-center gap-2"
              >
                <Globe size={16} className="shrink-0" />
                <span>Проверить обновление PWA</span>
              </button>
              {webStatus && <p className="text-xs text-[var(--text-muted)] leading-snug">{webStatus}</p>}
            </div>
          )}

          {isNative && (
            <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-2">
              <button
                type="button"
                onClick={() => void handleCheckNativeApkUpdate()}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm font-medium inline-flex items-center justify-center gap-2"
              >
                <RefreshCw size={16} className="shrink-0" />
                <span>Проверить обновление Android APK</span>
              </button>
              {nativeApkStatus && (
                <p className="text-xs text-[var(--text-muted)] leading-snug">{nativeApkStatus}</p>
              )}
            </div>
          )}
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

      {/* На iPhone и десктопе карточка APK сдержанно располагается внизу */}
      {!isNative && !isAndroidWeb && renderAndroidApkCard(false)}
    </div>
  );
}
