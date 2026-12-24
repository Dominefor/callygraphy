import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { INITIAL_STYLES, TRADITION_META } from './data/catalog';
import type {
  AppSettings,
  AddEntryPrefill,
  JournalEntry,
  MainTab,
  MasterProfile,
  PeekTarget,
  StudioPrefill,
  Tradition,
} from './types/models';
import {
  EMPTY_FILTER,
  type EntryFilter,
  formatShortDateRu,
  getActiveTraditionTheme,
  pluralize,
} from './utils/analytics';
import {
  DEFAULT_SETTINGS,
  deleteEntriesAndMedia,
  getAllEntries,
  getMergedMasters,
  loadSettings,
  saveSettings,
} from './utils/db';
import { isDemoEntry } from './utils/demoDetector';
import { UmeFlowerMark } from './components/brand/UmeFlowerMark';
import { TraditionFlowerBadge } from './components/brand/TraditionFlowerBadge';
import { BottomNav } from './components/BottomNav';
import { OnboardingFlow } from './components/OnboardingFlow';
import { JournalView } from './components/JournalView';
import { StudioView } from './components/StudioView';
import { ReferenceView } from './components/ReferenceView';
import { SettingsView } from './components/SettingsView';
import { AddEntrySheet, type AddEntryResultSummary } from './components/AddEntrySheet';
import { EntryDetailModal } from './components/EntryDetailModal';
import { PeekSheet } from './components/PeekSheet';

const DESKTOP_TABS: Array<{ id: MainTab; label: string }> = [
  { id: 'journal', label: 'Журнал' },
  { id: 'studio', label: 'Студия' },
  { id: 'reference', label: 'Справочник' },
  { id: 'settings', label: 'Настройки' },
];

export default function App() {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [masters, setMasters] = useState<MasterProfile[]>([]);
  const [activeTab, setActiveTab] = useState<MainTab>('journal');

  const [filter, setFilter] = useState<EntryFilter>(EMPTY_FILTER);
  const [forceFeedNonce, setForceFeedNonce] = useState(0);
  const [journalToast, setJournalToast] = useState<{
    message: string;
    showAllButton?: boolean;
  } | null>(null);

  const [refTradition, setRefTradition] = useState<Tradition | 'all'>('all');
  const [studioTradition, setStudioTradition] = useState<Tradition | 'all'>('all');
  const [studioPrefill, setStudioPrefill] = useState<StudioPrefill | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [addPrefill, setAddPrefill] = useState<AddEntryPrefill | null>(null);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [peekTarget, setPeekTarget] = useState<PeekTarget | null>(null);

  const autostart = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  }, []);

  const refreshAll = useCallback(async () => {
    const [loadedSettings, loadedEntries, loadedMasters] = await Promise.all([
      loadSettings(),
      getAllEntries(),
      getMergedMasters(),
    ]);
    setSettings(loadedSettings);
    setEntries(loadedEntries);
    setMasters(loadedMasters);
  }, []);

  useEffect(() => {
    refreshAll()
      .catch(() => {})
      .finally(() => setReady(true));
  }, [refreshAll]);

  // Apply light / dark («Ночная тушь») / system theme & dynamic meta theme-color
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const prefersDark =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-color-scheme: dark)').matches;
      const isDark = settings.theme === 'dark' || (settings.theme === 'system' && prefersDark);
      root.classList.toggle('dark', isDark);

      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute('content', isDark ? '#110E0F' : '#FFFFFF');
      }
    };
    apply();

    if (settings.theme === 'system' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
  }, [settings.theme]);

  // Dynamic brandbook accent theme for current screen's single selected tradition
  const activeTraditionTheme: Tradition | 'all' = useMemo(() => {
    if (activeTab === 'journal') return getActiveTraditionTheme(filter.traditions);
    if (activeTab === 'reference') return refTradition;
    if (activeTab === 'studio') return studioTradition;
    return 'all';
  }, [activeTab, filter.traditions, refTradition, studioTradition]);

  useEffect(() => {
    document.documentElement.setAttribute('data-tradition', activeTraditionTheme);
  }, [activeTraditionTheme]);

  const handleSelectTab = (tab: MainTab) => {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleShowAllEntries = useCallback(() => {
    setFilter(EMPTY_FILTER);
    setActiveTab('journal');
    setForceFeedNonce((n) => n + 1);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const handleUpdateSettings = async (next: AppSettings) => {
    setSettings(next);
    await saveSettings(next);
  };

  const handleCompleteOnboarding = async (traditions: Tradition[], seal: AppSettings['seal']) => {
    await handleUpdateSettings({
      ...settings,
      defaultTraditions: traditions,
      seal,
      onboardingDone: true,
    });
  };

  const handleViewMasterProgress = (masterId: string) => {
    const master = masters.find((m) => m.id === masterId);
    setFilter({
      ...EMPTY_FILTER,
      traditions: master ? [master.tradition] : [],
      masterIds: [masterId],
    });
    handleSelectTab('journal');
  };

  const handleOpenMasterInStudio = (masterId: string) => {
    const master = masters.find((m) => m.id === masterId);
    setStudioPrefill({
      tab: 'collage',
      tradition: master?.tradition ?? 'all',
      masterIds: [masterId],
    });
    handleSelectTab('studio');
  };

  const handleFilterByStyle = (styleId: string, tradition: Tradition) => {
    setFilter({
      ...EMPTY_FILTER,
      traditions: [tradition],
      styleId,
    });
    handleSelectTab('journal');
  };

  const handleLaunchStudio = (prefill: StudioPrefill) => {
    setStudioPrefill(prefill);
    handleSelectTab('studio');
  };

  const handleCopyWork = (prefill: AddEntryPrefill) => {
    setAddPrefill(prefill);
    setAddOpen(true);
  };

  const handleEntriesCreated = async (summary: AddEntryResultSummary) => {
    await refreshAll();
    // Сбрасываем фильтры и переключаем на Журнал -> Лента, чтобы новые работы сразу были видны
    setFilter(EMPTY_FILTER);
    setActiveTab('journal');
    setForceFeedNonce((n) => n + 1);

    const dates = summary.entries.map((e) => e.date).filter(Boolean).sort();
    const datesText =
      dates.length === 0
        ? ''
        : dates[0] === dates[dates.length - 1]
        ? formatShortDateRu(dates[0])
        : `${formatShortDateRu(dates[0])} — ${formatShortDateRu(dates[dates.length - 1])}`;

    const countWord = pluralize(summary.entries.length, 'работа', 'работы', 'работ');
    const errorSuffix =
      summary.failedCount > 0 ? ` · не декодировано: ${summary.failedCount}` : '';
    const cancelSuffix = summary.cancelled ? ' (остановлено)' : '';

    setJournalToast({
      message: `Сохранено ${summary.entries.length} ${countWord}${datesText ? ` (даты: ${datesText})` : ''}${cancelSuffix}${errorSuffix}.`,
      showAllButton: true,
    });
  };

  const handleDeleteEntries = async (entryIds: string[]) => {
    const res = await deleteEntriesAndMedia(entryIds);
    await refreshAll();
    if (selectedEntryId && entryIds.includes(selectedEntryId)) {
      setSelectedEntryId(null);
    }
    setJournalToast({
      message: `Удалено записей: ${res.deletedEntries} (файлов фото: ${res.deletedMedia}).`,
    });
  };

  const handleDeleteDemoEntries = async () => {
    const demoIds = entries.filter((e) => isDemoEntry(e)).map((e) => e.id);
    if (demoIds.length === 0) return;
    await handleDeleteEntries(demoIds);
  };

  const selectedEntry = entries.find((e) => e.id === selectedEntryId) ?? null;

  if (!ready) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex flex-col items-center justify-center gap-3">
        <UmeFlowerMark size={48} />
      </div>
    );
  }

  const showOnboarding = !settings.onboardingDone && !autostart;

  const pageTitle: Record<MainTab, string> = {
    journal: 'Журнал',
    studio: 'Студия',
    reference: 'Справочник',
    settings: 'Настройки',
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex flex-col">
      {showOnboarding && (
        <OnboardingFlow
          initialTraditions={settings.defaultTraditions}
          initialSeal={settings.seal}
          onComplete={(t, s) => void handleCompleteOnboarding(t, s)}
        />
      )}

      {installGuideOpen && (
        <OnboardingFlow
          installOnly
          initialTraditions={settings.defaultTraditions}
          initialSeal={settings.seal}
          onComplete={() => setInstallGuideOpen(false)}
          onClose={() => setInstallGuideOpen(false)}
        />
      )}

      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-[var(--bg)]/95 backdrop-blur-md border-b border-[var(--divider)] pt-safe">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 lg:h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => handleSelectTab('journal')}
            className="flex items-center gap-2.5 text-base lg:text-lg font-semibold tracking-tight text-[var(--text)] whitespace-nowrap shrink-0"
          >
            <UmeFlowerMark size={26} />
            <span>Мечта и тушь</span>
          </button>

          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium" aria-label="Навигация">
            {DESKTOP_TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleSelectTab(t.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                    active
                      ? 'text-[var(--text)] border-[#FF4D4D] font-semibold'
                      : 'text-[var(--text-muted)] border-transparent hover:text-[var(--text)]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="hidden lg:inline-flex min-h-[40px] px-4 rounded-xl bg-[#FF4D4D] text-white text-sm font-semibold items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus size={18} strokeWidth={2.5} />
              Добавить
            </button>
            <span className="lg:hidden text-xs font-medium text-[var(--text-muted)] whitespace-nowrap">
              {activeTraditionTheme !== 'all'
                ? TRADITION_META[activeTraditionTheme].label
                : 'Юмэ (夢)'}
            </span>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-content-safe lg:pb-12">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--text)]">
            {pageTitle[activeTab]}
          </h1>
          {activeTraditionTheme !== 'all' && (
            <span
              className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0"
              style={{
                backgroundColor: TRADITION_META[activeTraditionTheme].color,
                color: '#070102',
              }}
            >
              <TraditionFlowerBadge tradition={activeTraditionTheme} size={18} />
              <span>{TRADITION_META[activeTraditionTheme].label}</span>
              <span className="opacity-70" lang={TRADITION_META[activeTraditionTheme].lang}>
                {TRADITION_META[activeTraditionTheme].nativeName}
              </span>
            </span>
          )}
        </div>

        {journalToast && activeTab === 'journal' && (
          <div
            role="status"
            className="mb-4 p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider-strong)] flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <span className="font-medium text-[var(--text)]">{journalToast.message}</span>
            <div className="flex items-center gap-2 shrink-0">
              {journalToast.showAllButton && (
                <button
                  type="button"
                  onClick={handleShowAllEntries}
                  className="min-h-[32px] px-3 rounded-xl bg-[#FF4D4D] text-white font-semibold"
                >
                  Показать все
                </button>
              )}
              <button
                type="button"
                onClick={() => setJournalToast(null)}
                aria-label="Скрыть уведомление"
                className="min-w-[32px] min-h-[32px] rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {activeTab === 'journal' && (
          <JournalView
            entries={entries}
            masters={masters}
            styles={INITIAL_STYLES}
            filter={filter}
            forceFeedNonce={forceFeedNonce}
            onChangeFilter={setFilter}
            onOpenEntry={(entry) => setSelectedEntryId(entry.id)}
            onOpenAdd={() => setAddOpen(true)}
            onPeek={setPeekTarget}
            onLaunchStudio={handleLaunchStudio}
            onDeleteEntries={handleDeleteEntries}
            onDeleteDemoEntries={handleDeleteDemoEntries}
          />
        )}

        {activeTab === 'studio' && (
          <StudioView
            entries={entries}
            masters={masters}
            settings={settings}
            prefill={studioPrefill}
            onConsumePrefill={() => setStudioPrefill(null)}
            onChangeTraditionTheme={setStudioTradition}
          />
        )}

        {activeTab === 'reference' && (
          <ReferenceView
            masters={masters}
            styles={INITIAL_STYLES}
            traditionFilter={refTradition}
            onChangeTradition={setRefTradition}
            onPeek={setPeekTarget}
            onViewMasterProgress={handleViewMasterProgress}
            onMastersChanged={refreshAll}
            onEntrySaved={() => void refreshAll()}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onOpenInstallGuide={() => setInstallGuideOpen(true)}
            onDataImported={refreshAll}
            onShowAllEntries={handleShowAllEntries}
          />
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onOpenAdd={() => setAddOpen(true)}
      />

      <AddEntrySheet
        open={addOpen}
        masters={masters}
        styles={INITIAL_STYLES}
        settings={settings}
        prefill={addPrefill}
        onClose={() => {
          setAddOpen(false);
          setAddPrefill(null);
        }}
        onCreated={(summary) => void handleEntriesCreated(summary)}
      />

      {selectedEntry && (
        <EntryDetailModal
          entry={selectedEntry}
          masters={masters}
          styles={INITIAL_STYLES}
          settings={settings}
          onClose={() => setSelectedEntryId(null)}
          onUpdated={(next) =>
            setEntries((prev) => prev.map((e) => (e.id === next.id ? next : e)))
          }
          onDeleted={(id) => {
            setEntries((prev) => prev.filter((e) => e.id !== id));
            void refreshAll();
          }}
          onPeek={setPeekTarget}
          onComparePair={(id) => {
            setSelectedEntryId(null);
            const other = entries.find((e) => e.id !== id);
            handleLaunchStudio({
              tab: 'compare',
              comparePair: other ? [other.id, id] : [id, id],
            });
          }}
        />
      )}

      <PeekSheet
        target={peekTarget}
        masters={masters}
        styles={INITIAL_STYLES}
        onClose={() => setPeekTarget(null)}
        onViewMasterProgress={handleViewMasterProgress}
        onOpenMasterInStudio={handleOpenMasterInStudio}
        onFilterByStyle={handleFilterByStyle}
        onCopyWork={handleCopyWork}
        onMasterUpdated={() => void refreshAll()}
        onSwitchTarget={setPeekTarget}
      />
    </div>
  );
}
