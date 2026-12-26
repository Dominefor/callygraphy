import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { ChevronLeft } from 'lucide-react';
import { INITIAL_MASTERS } from '../data/catalog';
import type { AppSettings, ImportLogEntry, JournalEntry, MasterProfile } from '../types/models';
import {
  getDetailedStorageBreakdown,
  getImportLogs,
  getInstalledPacksMeta,
  type DetailedStorageBreakdown,
} from '../utils/db';
import {
  countCustomLibraryItems,
  formatKindNotesSubtitle,
  formatLibrarySubtitle,
  formatMyMastersSubtitle,
  formatPacksSubtitle,
  formatSealSubtitle,
  formatStorageAlertBadge,
  formatStorageSubtitle,
  formatThemeTraditionsSubtitle,
  SETTINGS_SUBPAGE_TITLES,
  type SettingsSubpageId,
} from '../utils/settingsSummary';
import type { KindNoteItem } from '../data/kindNotes';
import { AboutSettingsPage } from './settings/AboutSettingsPage';
import { AppearanceSettingsPage } from './settings/AppearanceSettingsPage';
import { KindNotesSettingsPage } from './settings/KindNotesSettingsPage';
import { LibrarySettingsPage } from './settings/LibrarySettingsPage';
import { MyMastersSettingsPage } from './settings/MyMastersSettingsPage';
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
  entries?: JournalEntry[];
  subpage: SettingsSubpageId | null;
  onChangeSubpage: (next: SettingsSubpageId | null) => void;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onMastersChanged: () => Promise<void>;
  onViewMasterProgress?: (masterId: string) => void;
  onOpenInstallGuide: () => void;
  onDataImported: () => Promise<void>;
  onShowAllEntries: () => void;
  onToggleFavoriteNote?: (noteId: string) => void;
  onOpenPostcard?: (note: KindNoteItem) => void;
}

export function SettingsView({
  settings,
  masters,
  entries = [],
  subpage,
  onChangeSubpage,
  onUpdateSettings,
  onMastersChanged,
  onViewMasterProgress,
  onOpenInstallGuide,
  onDataImported,
  onShowAllEntries,
  onToggleFavoriteNote,
  onOpenPostcard,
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

  const panelRef = useRef<HTMLDivElement | null>(null);
  useBackStackEntry(subpage !== null, closeSubpage);
  useEdgeSwipeBack({
    enabled: subpage !== null,
    onBack: closeSubpage,
    panelRef,
  });

  if (subpage !== null) {
    return (
      <div ref={panelRef} className="space-y-4">
        <div
          data-swipe-back-header="true"
          className="sticky top-[calc(3.5rem+var(--sat))] lg:top-16 z-20 -mx-4 px-4 sm:-mx-6 sm:px-6 py-2 bg-[var(--bg)]/95 backdrop-blur-md border-b border-[var(--divider)] flex items-center gap-2"
        >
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

        {subpage === 'kindNotes' && (
          <KindNotesSettingsPage
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            onToggleFavoriteNote={onToggleFavoriteNote ?? (() => {})}
            onOpenPostcard={onOpenPostcard ?? (() => {})}
          />
        )}

        {subpage === 'masters' && (
          <MyMastersSettingsPage
            masters={masters}
            entries={entries}
            onMastersChanged={onMastersChanged}
            onViewMasterProgress={onViewMasterProgress}
          />
        )}

        {subpage === 'library' && (
          <LibrarySettingsPage
            settings={settings}
            onUpdateSettings={onUpdateSettings}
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
      kindNotesSubtitle={formatKindNotesSubtitle(settings)}
      myMastersSubtitle={formatMyMastersSubtitle(
        masters,
        new Set(INITIAL_MASTERS.map((m) => m.id))
      )}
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
