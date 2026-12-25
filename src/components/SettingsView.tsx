import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { ChevronLeft } from 'lucide-react';
import { INITIAL_MASTERS } from '../data/catalog';
import type { AppSettings, ImportLogEntry, MasterProfile } from '../types/models';
import {
  getDetailedStorageBreakdown,
  getImportLogs,
  getInstalledPacksMeta,
  type DetailedStorageBreakdown,
} from '../utils/db';
import {
  countCustomLibraryItems,
  formatLibrarySubtitle,
  formatPacksSubtitle,
  formatSealSubtitle,
  formatStorageAlertBadge,
  formatStorageSubtitle,
  formatThemeTraditionsSubtitle,
  SETTINGS_SUBPAGE_TITLES,
  type SettingsSubpageId,
} from '../utils/settingsSummary';
import { AboutSettingsPage } from './settings/AboutSettingsPage';
import { AppearanceSettingsPage } from './settings/AppearanceSettingsPage';
import { LibrarySettingsPage } from './settings/LibrarySettingsPage';
import { PacksSettingsPage } from './settings/PacksSettingsPage';
import { SealSettingsPage } from './settings/SealSettingsPage';
import { SettingsHub } from './settings/SettingsHub';
import { StorageSettingsPage } from './settings/StorageSettingsPage';
import { UpdatesSettingsPage } from './settings/UpdatesSettingsPage';
import { useBackStackEntry } from '../hooks/useBackStack';
import { useEdgeSwipeBack } from '../hooks/useEdgeSwipeBack';

interface SettingsViewProps {
  settings: AppSettings;
  masters: MasterProfile[];
  subpage: SettingsSubpageId | null;
  onChangeSubpage: (next: SettingsSubpageId | null) => void;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onMastersChanged: () => Promise<void>;
  onOpenInstallGuide: () => void;
  onDataImported: () => Promise<void>;
  onShowAllEntries: () => void;
}

export function SettingsView({
  settings,
  masters,
  subpage,
  onChangeSubpage,
  onUpdateSettings,
  onMastersChanged,
  onOpenInstallGuide,
  onDataImported,
  onShowAllEntries,
}: SettingsViewProps) {
  const [breakdown, setBreakdown] = useState<DetailedStorageBreakdown | null>(null);
  const [importLogs, setImportLogs] = useState<ImportLogEntry[]>([]);
  const [installedPacksCount, setInstalledPacksCount] = useState(0);

  const isNative = Capacitor.isNativePlatform();

  const refreshDiagnostics = useCallback(async () => {
    const [b, logs, packs] = await Promise.all([
      getDetailedStorageBreakdown(),
      getImportLogs(),
      getInstalledPacksMeta(),
    ]);
    setBreakdown(b);
    setImportLogs(logs);
    setInstalledPacksCount(packs.length);
  }, []);

  useEffect(() => {
    void refreshDiagnostics();
  }, [refreshDiagnostics, settings.lastBackupAt, masters.length]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [subpage]);

  const updateSeal = (patch: Partial<AppSettings['seal']>) => {
    void onUpdateSettings({
      ...settings,
      seal: { ...settings.seal, ...patch },
    });
  };

  const closeSubpage = useCallback(() => {
    onChangeSubpage(null);
  }, [onChangeSubpage]);

  useBackStackEntry(subpage !== null, closeSubpage);
  const swipeBack = useEdgeSwipeBack({
    enabled: subpage !== null,
    onBack: closeSubpage,
  });

  if (subpage !== null) {
    return (
      <div className="space-y-4" {...swipeBack.handlers} style={swipeBack.dragStyle}>
        <div className="sticky top-14 lg:top-16 z-20 -mx-4 px-4 sm:-mx-6 sm:px-6 py-2 bg-[var(--bg)]/95 backdrop-blur-md border-b border-[var(--divider)] flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeSubpage(null)}
            className="min-h-[44px] -ml-1.5 pl-1 pr-2.5 rounded-xl text-sm font-semibold text-[#C82E2E] dark:text-[#FF8E8E] inline-flex items-center gap-0.5 active:bg-[var(--surface)] transition-colors shrink-0"
          >
            <ChevronLeft size={20} strokeWidth={2.25} />
            <span>Настройки</span>
          </button>
          <span className="text-[var(--divider-strong)]" aria-hidden="true">
            ·
          </span>
          <h1 className="text-base sm:text-lg font-semibold tracking-tight truncate">
            {SETTINGS_SUBPAGE_TITLES[subpage]}
          </h1>
        </div>

        {subpage === 'seal' && (
          <SealSettingsPage seal={settings.seal} onUpdateSeal={updateSeal} />
        )}

        {subpage === 'appearance' && (
          <AppearanceSettingsPage settings={settings} onUpdateSettings={onUpdateSettings} />
        )}

        {subpage === 'library' && (
          <LibrarySettingsPage
            settings={settings}
            masters={masters}
            onUpdateSettings={onUpdateSettings}
            onMastersChanged={onMastersChanged}
          />
        )}

        {subpage === 'packs' && (
          <PacksSettingsPage
            strokeCharsCount={breakdown?.strokeCharsCount ?? 0}
            strokeApproxBytes={breakdown?.strokeApproxBytes ?? 0}
            installedPacksCount={installedPacksCount}
            onPacksChanged={async () => {
              await refreshDiagnostics();
            }}
          />
        )}

        {subpage === 'storage' && (
          <StorageSettingsPage
            settings={settings}
            breakdown={breakdown}
            importLogs={importLogs}
            onUpdateSettings={onUpdateSettings}
            onRefreshDiagnostics={refreshDiagnostics}
            onDataImported={onDataImported}
            onShowAllEntries={onShowAllEntries}
            onClearLogsState={() => setImportLogs([])}
          />
        )}

        {subpage === 'updates' && (
          <UpdatesSettingsPage
            pwaCacheBytes={breakdown?.pwaCacheBytes ?? 0}
            onOpenInstallGuide={onOpenInstallGuide}
            onRefreshDiagnostics={refreshDiagnostics}
          />
        )}

        {subpage === 'about' && <AboutSettingsPage />}
      </div>
    );
  }

  return (
    <SettingsHub
      seal={settings.seal}
      sealSubtitle={formatSealSubtitle(settings.seal)}
      appearanceSubtitle={formatThemeTraditionsSubtitle(settings)}
      librarySubtitle={formatLibrarySubtitle(
        countCustomLibraryItems(
          settings,
          masters,
          new Set(INITIAL_MASTERS.map((m) => m.id))
        )
      )}
      packsSubtitle={formatPacksSubtitle(breakdown?.strokeCharsCount ?? 0, installedPacksCount)}
      storageSubtitle={formatStorageSubtitle(
        breakdown?.estimatedUsageBytes ?? 0,
        settings.lastBackupAt
      )}
      storageBadge={
        breakdown
          ? formatStorageAlertBadge(breakdown.demoEntriesCount, breakdown.orphanedMediaCount)
          : null
      }
      updatesSubtitle={isNative ? 'Android APK' : 'PWA · Web'}
      onOpenSubpage={onChangeSubpage}
    />
  );
}
