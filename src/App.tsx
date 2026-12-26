import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { ArrowLeftRight, Heart, Image as ImageIcon, Plus, X } from 'lucide-react';
import { INITIAL_STYLES, TRADITION_META } from './data/catalog';
import type {
  AppSettings,
  AddEntryPrefill,
  ImportLogError,
  JournalEntry,
  LessonNote,
  MainTab,
  MasterProfile,
  PeekTarget,
  StudioCompareTarget,
  StudioPrefill,
  Tradition,
} from './types/models';
import {
  EMPTY_FILTER,
  type EntryFilter,
  formatBytes,
  formatShortDateRu,
  getActiveTraditionTheme,
  pluralize,
} from './utils/analytics';
import {
  addImportLog,
  DEFAULT_SETTINGS,
  deleteEntriesAndMedia,
  deleteLessonNote,
  exportBackupZip,
  getAllEntries,
  getAllLessonNotes,
  getAllTempFrames,
  getMergedMasters,
  loadSettings,
  migrateLegacyBlobMediaRecords,
  pruneExpiredTempFrames,
  putLessonNote,
  saveSettings,
} from './utils/db';
import {
  formatDetailedError,
  readFileToBufferedSource,
  type BufferedFileData,
} from './utils/fileInspect';
import { createId } from './utils/image';
import type { SettingsSubpageId } from './utils/settingsSummary';
import { orderComparePairByDate } from './utils/studioFilters';
import { shareOrDownloadBlob } from './utils/studioExport';
import {
  filterVisibleEntries,
  formatUndoDeleteMessage,
  UNDO_DELETE_WINDOW_MS,
} from './utils/undoQueue';
import { isDemoEntry } from './utils/demoDetector';
import { UmeFlowerMark } from './components/brand/UmeFlowerMark';
import { TraditionFlowerBadge } from './components/brand/TraditionFlowerBadge';
import { BottomNav } from './components/BottomNav';
import { MediaImage } from './components/MediaImage';
import { OnboardingFlow } from './components/OnboardingFlow';
import { JournalView } from './components/JournalView';
import { StudioView } from './components/StudioView';
import { ReferenceView } from './components/ReferenceView';
import { SettingsView } from './components/SettingsView';
import type { KindNoteItem } from './data/kindNotes';
import {
  drawKindNoteFromBag,
  shouldShowKindNote,
  toggleFavoriteKindNoteId,
} from './services/kindNotesService';
import { KindNotePostcardModal } from './components/KindNotePostcardModal';
import {
  AddEntrySheet,
  type AddEntryResultSummary,
  type RootPickedBatch,
} from './components/AddEntrySheet';
import { ExpressStudioModal, EXPRESS_OPEN_STORAGE_KEY } from './components/ExpressStudioModal';
import { EntryDetailModal } from './components/EntryDetailModal';
import { QuickLessonNoteSheet } from './components/QuickLessonNoteSheet';
import { LessonNotesArchiveModal } from './components/LessonNotesArchiveModal';
import { PeekSheet } from './components/PeekSheet';
import { GlossaryPopoverProvider } from './components/GlossaryTermText';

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
  const [lessonNotes, setLessonNotes] = useState<LessonNote[]>([]);
  const [masters, setMasters] = useState<MasterProfile[]>([]);
  const [activeTab, setActiveTab] = useState<MainTab>('journal');
  const [settingsSubpage, setSettingsSubpage] = useState<SettingsSubpageId | null>(null);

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
  const [expressOpen, setExpressOpen] = useState(false);
  const [quickNoteState, setQuickNoteState] = useState<{
    open: boolean;
    initialDate?: string;
    editingNote?: LessonNote | null;
  }>({ open: false });
  const [notesArchiveOpen, setNotesArchiveOpen] = useState(false);
  const [addPrefill, setAddPrefill] = useState<AddEntryPrefill | null>(null);
  const [rootPickedBatch, setRootPickedBatch] = useState<RootPickedBatch | null>(null);
  const batchNonceRef = useRef(0);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [peekTarget, setPeekTarget] = useState<PeekTarget | null>(null);
  const [compareCandidate, setCompareCandidate] = useState<StudioCompareTarget | null>(null);
  const [activeNoteToast, setActiveNoteToast] = useState<KindNoteItem | null>(null);
  const [postcardNote, setPostcardNote] = useState<KindNoteItem | null>(null);
  const noteToastTimerRef = useRef<number | null>(null);
  const [backupExportBusy, setBackupExportBusy] = useState(false);

  // Soft 6-second Undo deletion queue (entries)
  const [pendingDeletionIds, setPendingDeletionIds] = useState<string[]>([]);
  const [undoDeleteCount, setUndoDeleteCount] = useState<number>(0);
  const pendingDeletionRef = useRef<string[]>([]);
  const undoTimerRef = useRef<number | null>(null);

  // Soft 5-second Undo deletion queue (lessonNotes)
  const [pendingDeletedNote, setPendingDeletedNote] = useState<LessonNote | null>(null);
  const pendingDeletedNoteRef = useRef<LessonNote | null>(null);
  const noteUndoTimerRef = useRef<number | null>(null);

  const showKindNoteToast = useCallback(
    (category: 'afterUpload' | 'gentle') => {
      if (!shouldShowKindNote(settings, 'afterUpload')) return;
      const { note, nextBags } = drawKindNoteFromBag(
        category,
        settings.kindNotesBags ?? {}
      );
      setActiveNoteToast(note);
      if (noteToastTimerRef.current) {
        window.clearTimeout(noteToastTimerRef.current);
      }
      noteToastTimerRef.current = window.setTimeout(() => {
        setActiveNoteToast(null);
      }, 5500);
      const nextSettings: AppSettings = { ...settings, kindNotesBags: nextBags };
      setSettings(nextSettings);
      void saveSettings(nextSettings);
    },
    [settings]
  );

  const handleToggleFavoriteNote = useCallback(
    (noteId: string) => {
      const nextFavs = toggleFavoriteKindNoteId(settings.kindNotesFavorites ?? [], noteId);
      const nextSettings: AppSettings = { ...settings, kindNotesFavorites: nextFavs };
      setSettings(nextSettings);
      void saveSettings(nextSettings);
    },
    [settings]
  );

  const autostart = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  }, []);

  const refreshAll = useCallback(async () => {
    const [loadedSettings, loadedEntries, loadedMasters, loadedNotes] = await Promise.all([
      loadSettings(),
      getAllEntries(),
      getMergedMasters(),
      getAllLessonNotes(),
    ]);
    setSettings(loadedSettings);
    setEntries(loadedEntries);
    setMasters(loadedMasters);
    setLessonNotes(loadedNotes);
  }, []);

  useEffect(() => {
    refreshAll()
      .catch(() => {})
      .finally(() => setReady(true));
    // Silent non-blocking migration of legacy Blob records + prune tempFrames > 24h & resume Express Studio if interrupted by iOS camera
    const timer = window.setTimeout(() => {
      void migrateLegacyBlobMediaRecords().catch(() => {});
      void pruneExpiredTempFrames()
        .then(async () => {
          const expressFlag =
            typeof window !== 'undefined' &&
            window.localStorage.getItem(EXPRESS_OPEN_STORAGE_KEY) === '1';
          if (expressFlag) {
            await getAllTempFrames();
            setExpressOpen(true);
          }
        })
        .catch(() => {});
    }, 600);
    return () => window.clearTimeout(timer);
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

      if (Capacitor.isNativePlatform()) {
        try {
          void SystemBars.setStyle({
            style: isDark ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
          }).catch(() => {});
        } catch {
          // Ignore on web or older WebViews without SystemBars bridge
        }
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
    if (tab === 'settings' && activeTab === 'settings') {
      setSettingsSubpage(null);
    }
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleOpenOfflinePacks = useCallback(() => {
    setSettingsSubpage('packs');
    setActiveTab('settings');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const handleRootFileInputChange = async (
    kind: 'single' | 'bulk',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const inputEl = e.currentTarget;
    // КРИТИЧНО для iOS Safari Standalone PWA: копируем FileList и сразу читаем arrayBuffer() ДО сброса input.value
    const picked = Array.from(inputEl.files ?? []);
    const nonce = ++batchNonceRef.current;
    setAddOpen(true);

    if (picked.length === 0) {
      inputEl.value = '';
      const emptyErr: ImportLogError = {
        fileName: 'Системный выбор',
        message: 'Браузер не передал файлы (0 файлов). Попробуйте пункт «Выбрать файлы» или «Диагностику загрузки фото» в Настройках.',
      };
      await addImportLog({
        id: createId('log'),
        createdAt: Date.now(),
        kind,
        totalSelected: 0,
        savedEntries: 0,
        savedPhotos: 0,
        failedCount: 1,
        samples: [],
        errors: [emptyErr],
      });
      setRootPickedBatch({
        nonce,
        kind,
        phase: 'error',
        statusText: emptyErr.message,
        totalPicked: 0,
        currentIndex: 0,
        bufferedItems: [],
        errors: [emptyErr],
      });
      return;
    }

    const first = picked[0];
    setRootPickedBatch({
      nonce,
      kind,
      phase: 'reading',
      statusText: `Получено файлов: ${picked.length}. Читаю 1/${picked.length}: ${first.name || 'фото'} (${formatBytes(first.size)}, ${first.type || 'без MIME'})`,
      totalPicked: picked.length,
      currentIndex: 1,
      bufferedItems: [],
      errors: [],
    });

    const bufferedItems: BufferedFileData[] = [];
    const errors: ImportLogError[] = [];

    for (let i = 0; i < picked.length; i++) {
      const f = picked[i];
      setRootPickedBatch({
        nonce,
        kind,
        phase: 'reading',
        statusText: `Получено файлов: ${picked.length}. Читаю ${i + 1}/${picked.length}: ${f.name || 'фото'} (${formatBytes(f.size)}, ${f.type || 'без MIME'})`,
        totalPicked: picked.length,
        currentIndex: i + 1,
        bufferedItems: [],
        errors: [],
      });

      try {
        const buffered = await readFileToBufferedSource(f);
        bufferedItems.push(buffered);
      } catch (err) {
        errors.push({
          fileName: f.name || `Фото ${i + 1}`,
          message: formatDetailedError(err),
        });
      }
    }

    inputEl.value = '';

    if (bufferedItems.length === 0) {
      await addImportLog({
        id: createId('log'),
        createdAt: Date.now(),
        kind,
        totalSelected: picked.length,
        savedEntries: 0,
        savedPhotos: 0,
        failedCount: errors.length,
        samples: picked.slice(0, 5).map((f) => ({
          name: f.name || 'photo.jpg',
          type: f.type || 'unknown',
          size: f.size,
        })),
        errors,
      });
      setRootPickedBatch({
        nonce,
        kind,
        phase: 'error',
        statusText: errors[0]?.message || 'Не удалось прочитать выбранные файлы.',
        totalPicked: picked.length,
        currentIndex: picked.length,
        bufferedItems: [],
        errors,
      });
      return;
    }

    setRootPickedBatch({
      nonce,
      kind,
      phase: 'ready',
      statusText: `Прочитано: ${bufferedItems.length} из ${picked.length}`,
      totalPicked: picked.length,
      currentIndex: picked.length,
      bufferedItems,
      errors,
    });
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

  const handleChangeReaderFontSize = (size: 14 | 16 | 18) => {
    void handleUpdateSettings({ ...settings, readerFontSize: size });
  };

  const bookmarks = settings.bookmarks ?? { masters: [], works: [], styles: [] };

  const handleToggleBookmark = (kind: 'masters' | 'works' | 'styles', id: string) => {
    const current = settings.bookmarks ?? { masters: [], works: [], styles: [] };
    const list = current[kind];
    const nextList = list.includes(id)
      ? list.filter((item) => item !== id)
      : [...list, id];
    void handleUpdateSettings({
      ...settings,
      bookmarks: { ...current, [kind]: nextList },
    });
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

  const handleSelectForCompare = (target: StudioCompareTarget) => {
    if (
      compareCandidate &&
      compareCandidate.entryId === target.entryId &&
      (compareCandidate.photoId ?? '') === (target.photoId ?? '')
    ) {
      setCompareCandidate(null);
      return;
    }

    if (!compareCandidate) {
      setCompareCandidate(target);
      setSelectedEntryId(null);
      return;
    }

    const entryA = entries.find((e) => e.id === compareCandidate.entryId);
    const entryB = entries.find((e) => e.id === target.entryId);
    if (!entryA || !entryB) {
      setCompareCandidate(target);
      setSelectedEntryId(null);
      return;
    }

    const [earlier, later] = orderComparePairByDate(
      { date: entryA.date, createdAt: entryA.createdAt, target: compareCandidate },
      { date: entryB.date, createdAt: entryB.createdAt, target }
    );

    setCompareCandidate(null);
    setSelectedEntryId(null);
    handleLaunchStudio({
      tab: 'compare',
      compareTargets: [earlier.target, later.target],
      compareSource: 'twoEntries',
    });
  };

  const handleCompareWithReference = (entryId: string, photoId?: string) => {
    setCompareCandidate(null);
    setSelectedEntryId(null);
    handleLaunchStudio({
      tab: 'compare',
      compareTargets: [{ entryId, photoId }, { entryId, photoId }],
      compareSource: 'workVsRef',
    });
  };

  const handleCopyWork = (prefill: AddEntryPrefill) => {
    setAddPrefill(prefill);
    setAddOpen(true);
  };

  const handleEntriesCreated = async (summary: AddEntryResultSummary) => {
    await refreshAll();
    // Сбрасываем фильтры и переключаем на Журнал -> Лента, чтобы новые работы сразу были видны
    setFilter(EMPTY_FILTER);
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
    // Exactly 1 warm kind note per single upload OR per bulk import batch
    if (summary.entries.length > 0) {
      showKindNoteToast('afterUpload');
    }
  };

  const flushPendingDeletions = useCallback(async () => {
    const ids = pendingDeletionRef.current;
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    if (ids.length === 0) {
      setPendingDeletionIds([]);
      setUndoDeleteCount(0);
      return;
    }
    pendingDeletionRef.current = [];
    setPendingDeletionIds([]);
    setUndoDeleteCount(0);
    await deleteEntriesAndMedia(ids);
    await refreshAll();
  }, [refreshAll]);

  const handleRequestSoftDelete = useCallback(
    (entryIds: string[]) => {
      if (entryIds.length === 0) return;
      if (pendingDeletionRef.current.length > 0) {
        const prevIds = pendingDeletionRef.current;
        if (undoTimerRef.current) {
          window.clearTimeout(undoTimerRef.current);
          undoTimerRef.current = null;
        }
        pendingDeletionRef.current = [];
        void deleteEntriesAndMedia(prevIds).then(() => refreshAll());
      }
      pendingDeletionRef.current = entryIds;
      setPendingDeletionIds(entryIds);
      setUndoDeleteCount(entryIds.length);

      if (selectedEntryId && entryIds.includes(selectedEntryId)) {
        setSelectedEntryId(null);
      }
      if (compareCandidate && entryIds.includes(compareCandidate.entryId)) {
        setCompareCandidate(null);
      }

      undoTimerRef.current = window.setTimeout(() => {
        void flushPendingDeletions();
      }, UNDO_DELETE_WINDOW_MS);
    },
    [compareCandidate, flushPendingDeletions, refreshAll, selectedEntryId]
  );

  const handleUndoDelete = useCallback(() => {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    pendingDeletionRef.current = [];
    setPendingDeletionIds([]);
    setUndoDeleteCount(0);
  }, []);

  const handleSaveLessonNote = useCallback(async (note: LessonNote) => {
    const saved = await putLessonNote(note);
    setLessonNotes((prev) => {
      const exists = prev.some((n) => n.id === saved.id);
      const next = exists ? prev.map((n) => (n.id === saved.id ? saved : n)) : [saved, ...prev];
      return next.sort((a, b) => b.createdAt - a.createdAt);
    });
  }, []);

  const flushPendingDeletedNote = useCallback(async () => {
    const pending = pendingDeletedNoteRef.current;
    if (noteUndoTimerRef.current) {
      window.clearTimeout(noteUndoTimerRef.current);
      noteUndoTimerRef.current = null;
    }
    if (!pending) {
      setPendingDeletedNote(null);
      return;
    }
    pendingDeletedNoteRef.current = null;
    setPendingDeletedNote(null);
    await deleteLessonNote(pending.id);
  }, []);

  const handleRequestDeleteLessonNote = useCallback((note: LessonNote) => {
    if (pendingDeletedNoteRef.current && pendingDeletedNoteRef.current.id !== note.id) {
      const prev = pendingDeletedNoteRef.current;
      if (noteUndoTimerRef.current) {
        window.clearTimeout(noteUndoTimerRef.current);
        noteUndoTimerRef.current = null;
      }
      pendingDeletedNoteRef.current = null;
      void deleteLessonNote(prev.id);
    }
    pendingDeletedNoteRef.current = note;
    setPendingDeletedNote(note);
    noteUndoTimerRef.current = window.setTimeout(() => {
      void flushPendingDeletedNote();
    }, 5000);
  }, [flushPendingDeletedNote]);

  const handleUndoDeleteLessonNote = useCallback(() => {
    if (noteUndoTimerRef.current) {
      window.clearTimeout(noteUndoTimerRef.current);
      noteUndoTimerRef.current = null;
    }
    pendingDeletedNoteRef.current = null;
    setPendingDeletedNote(null);
  }, []);

  useEffect(() => {
    const flushOnLeave = () => {
      const ids = pendingDeletionRef.current;
      if (ids.length > 0) {
        pendingDeletionRef.current = [];
        void deleteEntriesAndMedia(ids);
      }
      const note = pendingDeletedNoteRef.current;
      if (note) {
        pendingDeletedNoteRef.current = null;
        void deleteLessonNote(note.id);
      }
    };
    window.addEventListener('pagehide', flushOnLeave);
    window.addEventListener('beforeunload', flushOnLeave);
    return () => {
      window.removeEventListener('pagehide', flushOnLeave);
      window.removeEventListener('beforeunload', flushOnLeave);
      if (undoTimerRef.current) {
        window.clearTimeout(undoTimerRef.current);
      }
      if (noteUndoTimerRef.current) {
        window.clearTimeout(noteUndoTimerRef.current);
      }
    };
  }, []);

  const handleDeleteDemoEntries = async () => {
    const demoIds = entries.filter((e) => isDemoEntry(e)).map((e) => e.id);
    if (demoIds.length === 0) return;
    const res = await deleteEntriesAndMedia(demoIds);
    await refreshAll();
    if (selectedEntryId && demoIds.includes(selectedEntryId)) {
      setSelectedEntryId(null);
    }
    if (compareCandidate && demoIds.includes(compareCandidate.entryId)) {
      setCompareCandidate(null);
    }
    setJournalToast({
      message: `Удалено записей: ${res.deletedEntries} (файлов фото: ${res.deletedMedia}).`,
    });
  };

  const handleExportBackupFromBanner = async () => {
    if (backupExportBusy) return;
    setBackupExportBusy(true);
    try {
      const { blob, filename } = await exportBackupZip();
      await shareOrDownloadBlob(blob, filename);
      await refreshAll();
      setJournalToast({ message: `Резервная копия ${filename} создана.` });
    } catch (err) {
      setJournalToast({ message: `Не удалось создать .zip: ${formatDetailedError(err)}` });
    } finally {
      setBackupExportBusy(false);
    }
  };

  const handleDismissBackupReminder = () => {
    void handleUpdateSettings({
      ...settings,
      backupReminderDismissedAt: Date.now(),
    });
  };

  const visibleEntries = useMemo(
    () => filterVisibleEntries(entries, pendingDeletionIds),
    [entries, pendingDeletionIds]
  );

  const visibleLessonNotes = useMemo(
    () =>
      pendingDeletedNote
        ? lessonNotes.filter((n) => n.id !== pendingDeletedNote.id)
        : lessonNotes,
    [lessonNotes, pendingDeletedNote]
  );

  const selectedEntryIndex = selectedEntryId
    ? visibleEntries.findIndex((e) => e.id === selectedEntryId)
    : -1;
  const selectedEntry = selectedEntryIndex >= 0 ? visibleEntries[selectedEntryIndex] : null;
  const hasPrevEntry = selectedEntryIndex > 0;
  const hasNextEntry = selectedEntryIndex >= 0 && selectedEntryIndex < visibleEntries.length - 1;
  const handleNavigateEntry = (dir: 'prev' | 'next') => {
    if (selectedEntryIndex < 0) return;
    const nextIdx = dir === 'prev' ? selectedEntryIndex - 1 : selectedEntryIndex + 1;
    const target = visibleEntries[nextIdx];
    if (target) setSelectedEntryId(target.id);
  };
  const compareCandidateEntry = compareCandidate
    ? visibleEntries.find((e) => e.id === compareCandidate.entryId) ?? null
    : null;
  const compareCandidatePhoto = compareCandidateEntry
    ? (compareCandidate?.photoId
        ? compareCandidateEntry.photos.find((p) => p.id === compareCandidate.photoId)
        : undefined) ??
      compareCandidateEntry.photos.find((p) => p.id === compareCandidateEntry.coverPhotoId) ??
      compareCandidateEntry.photos[0]
    : undefined;
  const compareCandidateKey = compareCandidate
    ? `${compareCandidate.entryId}:${compareCandidate.photoId ?? ''}`
    : null;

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
    <GlossaryPopoverProvider>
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
              className="hidden lg:inline-flex min-h-[40px] px-4 rounded-xl bg-[#D93232] text-white text-sm font-semibold items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus size={18} strokeWidth={2.5} />
              Добавить
            </button>
            <span className="lg:hidden inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] whitespace-nowrap">
              {activeTraditionTheme !== 'all' && (
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: TRADITION_META[activeTraditionTheme].color }}
                  aria-hidden="true"
                />
              )}
              <span>Юмэ (夢)</span>
            </span>
          </div>
        </div>
      </header>

      {/* Постоянные корневые input[type="file"] для iOS Safari Standalone PWA (всегда смонтированы, без display:none и .click()) */}
      <input
        id="yume-root-camera-input"
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => void handleRootFileInputChange('single', e)}
      />
      <input
        id="yume-root-gallery-input"
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        multiple
        className="sr-only"
        onChange={(e) => void handleRootFileInputChange('single', e)}
      />
      <input
        id="yume-root-bulk-input"
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        multiple
        className="sr-only"
        onChange={(e) => void handleRootFileInputChange('bulk', e)}
      />
      <input
        id="yume-root-files-any-input"
        type="file"
        multiple
        className="sr-only"
        onChange={(e) => void handleRootFileInputChange('single', e)}
      />

      {/* Main Workspace */}
      <main
        className={`flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pb-page-safe lg:pb-12 ${
          activeTab === 'journal' ? 'pt-3 sm:pt-5' : 'pt-5'
        }`}
      >
        {activeTab !== 'journal' && !(activeTab === 'settings' && settingsSubpage !== null) && (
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
        )}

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
                  className="min-h-[32px] px-3 rounded-xl bg-[#D93232] text-white font-semibold"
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
            entries={visibleEntries}
            masters={masters}
            styles={INITIAL_STYLES}
            filter={filter}
            forceFeedNonce={forceFeedNonce}
            compareCandidate={compareCandidate}
            onChangeFilter={setFilter}
            onOpenEntry={(entry) => setSelectedEntryId(entry.id)}
            onOpenAdd={() => setAddOpen(true)}
            onPeek={setPeekTarget}
            onLaunchStudio={handleLaunchStudio}
            onSelectForCompare={handleSelectForCompare}
            onDeleteEntries={async (ids) => handleRequestSoftDelete(ids)}
            onDeleteDemoEntries={handleDeleteDemoEntries}
            onEntryUpdated={(next) =>
              setEntries((prev) => prev.map((e) => (e.id === next.id ? next : e)))
            }
            settings={settings}
            onToggleFavoriteNote={handleToggleFavoriteNote}
            onOpenPostcard={setPostcardNote}
            onExportBackup={handleExportBackupFromBanner}
            onDismissBackupReminder={handleDismissBackupReminder}
            backupExportBusy={backupExportBusy}
            lessonNotes={visibleLessonNotes}
            onOpenNotesArchive={() => setNotesArchiveOpen(true)}
            onOpenQuickNoteForDate={(dateKey) =>
              setQuickNoteState({ open: true, initialDate: dateKey, editingNote: null })
            }
          />
        )}

        {activeTab === 'studio' && (
          <StudioView
            entries={visibleEntries}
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
            bookmarks={bookmarks}
            onToggleBookmark={handleToggleBookmark}
            onChangeTradition={setRefTradition}
            onPeek={setPeekTarget}
            onViewMasterProgress={handleViewMasterProgress}
            onMastersChanged={refreshAll}
            onEntrySaved={() => void refreshAll()}
            onOpenOfflinePacks={handleOpenOfflinePacks}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            masters={masters}
            entries={visibleEntries}
            subpage={settingsSubpage}
            onChangeSubpage={setSettingsSubpage}
            onUpdateSettings={handleUpdateSettings}
            onMastersChanged={refreshAll}
            onViewMasterProgress={handleViewMasterProgress}
            onOpenInstallGuide={() => setInstallGuideOpen(true)}
            onDataImported={refreshAll}
            onShowAllEntries={handleShowAllEntries}
            onToggleFavoriteNote={handleToggleFavoriteNote}
            onOpenPostcard={setPostcardNote}
          />
        )}
      </main>

      {compareCandidate && compareCandidateEntry && activeTab !== 'studio' && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-above-nav lg:bottom-6 left-3 right-3 sm:left-auto sm:right-6 sm:max-w-md z-40 p-2.5 rounded-2xl bg-[var(--bg)]/95 backdrop-blur-md border border-[#FF4D4D]/60 shadow-lg flex items-center gap-2.5 animate-fade"
        >
          <div className="relative w-9 h-11 rounded-lg overflow-hidden bg-[var(--surface)] shrink-0">
            <MediaImage
              mediaId={compareCandidatePhoto?.mediaId}
              alt=""
              compactError
              className="w-full h-full object-cover"
            />
            <span className="absolute top-0.5 left-0.5 px-1 rounded bg-[#D93232] text-white text-[9px] font-bold leading-tight">
              А
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-[var(--text)] flex items-center gap-1.5">
              <ArrowLeftRight size={13} className="text-[#FF4D4D] shrink-0" />
              <span className="truncate">
                Выбрана 1-я ({formatShortDateRu(compareCandidateEntry.date)})
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-muted)] truncate">
              Нажмите «Сравнить» на 2-й работе
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCompareCandidate(null)}
            className="shrink-0 min-h-[36px] px-2.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-xs font-semibold text-[var(--text)]"
          >
            Отмена
          </button>
        </div>
      )}

      {undoDeleteCount > 0 && (
        <div
          role="status"
          aria-live="polite"
          data-testid="undo-delete-toast"
          className="fixed bottom-above-nav lg:bottom-6 left-3 right-3 sm:left-1/2 sm:-translate-x-1/2 sm:max-w-md z-[62] px-4 py-3 rounded-2xl bg-[#1A1617] dark:bg-[#2A2425] text-white shadow-xl border border-white/15 flex items-center justify-between gap-3 animate-fade"
        >
          <span className="text-xs sm:text-sm font-medium tabular-nums">
            {formatUndoDeleteMessage(undoDeleteCount)}
          </span>
          <button
            type="button"
            onClick={handleUndoDelete}
            data-testid="undo-delete-btn"
            className="min-h-[34px] px-3 rounded-xl bg-[#D93232] text-white text-xs font-semibold shrink-0"
          >
            Отменить
          </button>
        </div>
      )}

      {pendingDeletedNote && (
        <div
          role="status"
          aria-live="polite"
          data-testid="undo-note-delete-toast"
          className="fixed bottom-above-nav lg:bottom-6 left-3 right-3 sm:left-1/2 sm:-translate-x-1/2 sm:max-w-md z-[63] px-4 py-3 rounded-2xl bg-[#1A1617] dark:bg-[#2A2425] text-white shadow-xl border border-white/15 flex items-center justify-between gap-3 animate-fade"
        >
          <span className="text-xs sm:text-sm font-medium">
            Заметка удалена
          </span>
          <button
            type="button"
            onClick={handleUndoDeleteLessonNote}
            data-testid="undo-note-delete-btn"
            className="min-h-[34px] px-3 rounded-xl bg-[#D93232] text-white text-xs font-semibold shrink-0"
          >
            Отменить
          </button>
        </div>
      )}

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
        pickedBatch={rootPickedBatch}
        onConsumePickedBatch={() => setRootPickedBatch(null)}
        onClose={() => {
          setAddOpen(false);
          setAddPrefill(null);
          setRootPickedBatch(null);
        }}
        onCreated={(summary) => void handleEntriesCreated(summary)}
        onOpenJournalFeed={handleShowAllEntries}
        onOpenExpressStudio={() => setExpressOpen(true)}
        lessonNotes={visibleLessonNotes}
        onOpenQuickNote={(dateKey) =>
          setQuickNoteState({ open: true, initialDate: dateKey, editingNote: null })
        }
        onMastersChanged={refreshAll}
      />

      <ExpressStudioModal
        open={expressOpen}
        settings={settings}
        masters={masters}
        styles={INITIAL_STYLES}
        onClose={() => setExpressOpen(false)}
        onSavedToJournal={(created) => {
          setExpressOpen(false);
          void refreshAll().then(() => {
            setFilter(EMPTY_FILTER);
            setActiveTab('journal');
            setForceFeedNonce((n) => n + 1);
            setJournalToast({
              message: `Сохранено из экспресс-студии: ${created.length} ${pluralize(
                created.length,
                'запись',
                'записи',
                'записей'
              )}.`,
            });
          });
        }}
        onToast={(msg) => setJournalToast({ message: msg })}
      />

      {selectedEntry && (
        <EntryDetailModal
          key={selectedEntry.id}
          entry={selectedEntry}
          masters={masters}
          styles={INITIAL_STYLES}
          settings={settings}
          compareCandidateKey={compareCandidateKey}
          hasPrevEntry={hasPrevEntry}
          hasNextEntry={hasNextEntry}
          onNavigateEntry={handleNavigateEntry}
          onClose={() => setSelectedEntryId(null)}
          onUpdated={(next) =>
            setEntries((prev) => prev.map((e) => (e.id === next.id ? next : e)))
          }
          onDeleted={(id) => {
            setEntries((prev) => prev.filter((e) => e.id !== id));
            if (compareCandidate?.entryId === id) setCompareCandidate(null);
            void refreshAll();
          }}
          onRequestDelete={(id) => handleRequestSoftDelete([id])}
          onPeek={setPeekTarget}
          onSelectForCompare={handleSelectForCompare}
          onCompareWithReference={handleCompareWithReference}
          onComparePair={(id, photoId) => handleSelectForCompare({ entryId: id, photoId })}
          onMarkedNeedsReview={() => showKindNoteToast('gentle')}
          lessonNotes={visibleLessonNotes}
          onAddLessonNote={(dateKey) =>
            setQuickNoteState({ open: true, initialDate: dateKey, editingNote: null })
          }
          onEditLessonNote={(note) =>
            setQuickNoteState({ open: true, initialDate: note.date, editingNote: note })
          }
          onUpdateLessonNote={handleSaveLessonNote}
          onDeleteLessonNote={handleRequestDeleteLessonNote}
        />
      )}

      <LessonNotesArchiveModal
        open={notesArchiveOpen}
        notes={visibleLessonNotes}
        entries={visibleEntries}
        onClose={() => setNotesArchiveOpen(false)}
        onNewNote={(dateKey) =>
          setQuickNoteState({ open: true, initialDate: dateKey, editingNote: null })
        }
        onEditNote={(note) =>
          setQuickNoteState({ open: true, initialDate: note.date, editingNote: note })
        }
        onRequestDeleteNote={handleRequestDeleteLessonNote}
        onUpdateNote={handleSaveLessonNote}
        onOpenEntry={(entry) => setSelectedEntryId(entry.id)}
      />

      <QuickLessonNoteSheet
        open={quickNoteState.open}
        initialDate={quickNoteState.initialDate}
        editingNote={quickNoteState.editingNote}
        allNotes={visibleLessonNotes}
        onSave={handleSaveLessonNote}
        onDelete={handleRequestDeleteLessonNote}
        onClose={() => setQuickNoteState({ open: false })}
      />

      {activeNoteToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="kind-note-toast"
          className="fixed bottom-above-nav lg:bottom-6 left-3 right-3 sm:left-1/2 sm:-translate-x-1/2 sm:max-w-md z-[65] p-3.5 rounded-2xl bg-[#FCF8F1] dark:bg-[#23201C] border border-[#E5DACB] dark:border-white/[0.14] shadow-xl flex items-start gap-2.5 animate-fade"
        >
          <p className="flex-1 text-xs sm:text-[13px] leading-relaxed text-[#1D1816] dark:text-[#F4EFEF]">
            «{activeNoteToast.text}»
          </p>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => handleToggleFavoriteNote(activeNoteToast.id)}
              aria-label="Сохранить записку в любимые"
              aria-pressed={(settings.kindNotesFavorites ?? []).includes(activeNoteToast.id)}
              className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                (settings.kindNotesFavorites ?? []).includes(activeNoteToast.id)
                  ? 'bg-[#D93232] text-white'
                  : 'bg-black/[0.05] dark:bg-white/10 text-[#6D625E] dark:text-[#E5DACB]'
              }`}
            >
              <Heart
                size={14}
                fill={
                  (settings.kindNotesFavorites ?? []).includes(activeNoteToast.id)
                    ? 'currentColor'
                    : 'none'
                }
              />
            </button>
            <button
              type="button"
              onClick={() => {
                setPostcardNote(activeNoteToast);
                setActiveNoteToast(null);
              }}
              aria-label="Открытка"
              className="w-8 h-8 rounded-lg bg-black/[0.05] dark:bg-white/10 text-[#1D1816] dark:text-[#F4EFEF] flex items-center justify-center"
            >
              <ImageIcon size={14} />
            </button>
            <button
              type="button"
              onClick={() => setActiveNoteToast(null)}
              aria-label="Закрыть записку"
              className="w-8 h-8 rounded-lg bg-black/[0.05] dark:bg-white/10 text-[#6D625E] dark:text-[#E5DACB] flex items-center justify-center"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {postcardNote && (
        <KindNotePostcardModal
          note={postcardNote}
          seal={settings.seal}
          isFavorite={(settings.kindNotesFavorites ?? []).includes(postcardNote.id)}
          onToggleFavorite={handleToggleFavoriteNote}
          latestEntry={selectedEntry ?? visibleEntries[0] ?? null}
          onClose={() => setPostcardNote(null)}
        />
      )}

      <PeekSheet
        target={peekTarget}
        masters={masters}
        styles={INITIAL_STYLES}
        readerFontSize={settings.readerFontSize ?? 16}
        onChangeReaderFontSize={handleChangeReaderFontSize}
        bookmarks={bookmarks}
        onToggleBookmark={handleToggleBookmark}
        onClose={() => setPeekTarget(null)}
        onViewMasterProgress={handleViewMasterProgress}
        onOpenMasterInStudio={handleOpenMasterInStudio}
        onFilterByStyle={handleFilterByStyle}
        onCopyWork={handleCopyWork}
        onMasterUpdated={() => void refreshAll()}
        onSwitchTarget={setPeekTarget}
      />
    </div>
    </GlossaryPopoverProvider>
  );
}
