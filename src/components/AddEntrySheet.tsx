import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  FileImage,
  FolderInput,
  Images,
  LayoutGrid,
  NotebookPen,
  Plus,
  RotateCw,
  Square,
  X,
} from 'lucide-react';
import { getTraditionMetaOrNull, TRADITION_META, TRADITIONS_ORDER } from '../data/catalog';
import type {
  AddEntryPrefill,
  AppSettings,
  ImportLogError,
  JournalEntry,
  LessonNote,
  MasterProfile,
  MediaRecord,
  PhotoItem,
  StyleProfile,
  Tradition,
} from '../types/models';
import {
  addImportLog,
  getAllMedia,
  getMaterialOptions,
  saveEntryAndMediaAtomic,
} from '../utils/db';
import { readPhotoDateFromBuffered, todayYMD } from '../utils/exif';
import {
  computeSourceSignature,
  formatDetailedError,
  type BufferedFileData,
} from '../utils/fileInspect';
import {
  compressImageFile,
  createId,
  DEFAULT_EDIT_STATE,
} from '../utils/image';
import { formatBytes, formatDateRu } from '../utils/analytics';
import { formatNoteTime, getLessonNotesForDate } from '../utils/lessonNotes';
import { TraditionFlowerBadge } from './brand/TraditionFlowerBadge';
import { CustomMasterFormModal } from './CustomMasterFormModal';

export interface AddEntryResultSummary {
  entries: JournalEntry[];
  savedPhotos: number;
  failedCount: number;
  cancelled: boolean;
  errors: ImportLogError[];
}

export interface RootPickedBatch {
  nonce: number;
  kind: 'single' | 'bulk';
  phase: 'reading' | 'ready' | 'error';
  statusText: string;
  totalPicked: number;
  currentIndex: number;
  bufferedItems: BufferedFileData[];
  errors: ImportLogError[];
}

interface AddEntrySheetProps {
  open: boolean;
  masters: MasterProfile[];
  styles: StyleProfile[];
  settings: AppSettings;
  prefill?: AddEntryPrefill | null;
  pickedBatch: RootPickedBatch | null;
  onConsumePickedBatch: () => void;
  onClose: () => void;
  onCreated: (summary: AddEntryResultSummary) => void;
  onOpenJournalFeed: () => void;
  onOpenExpressStudio?: () => void;
  lessonNotes?: LessonNote[];
  onOpenQuickNote?: (dateKey?: string) => void;
  onMastersChanged?: () => Promise<void> | void;
}

interface BulkDraftItem {
  id: string;
  fileData: BufferedFileData;
  previewUrl: string;
  date: string;
  uncertain: boolean;
  source: 'exif' | 'lastModified' | 'today';
  selected: boolean;
  tradition: Tradition | null;
  masterId: string;
  styleId: string;
  pendingRotate: 0 | 90 | 180 | 270;
  sourceSignature: string;
  isDuplicate?: boolean;
}

interface ImportProgressState {
  current: number;
  total: number;
  saved: number;
  errors: number;
  currentName: string;
  stageLabel: string;
}

interface SavedCompletionState {
  savedEntriesCount: number;
  savedPhotosCount: number;
  totalCompressedBytes: number;
  failedCount: number;
  errors: ImportLogError[];
}

function yieldUiFrame(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function AddEntrySheet({
  open,
  masters,
  styles,
  settings,
  prefill,
  pickedBatch,
  onConsumePickedBatch,
  onClose,
  onCreated,
  onOpenJournalFeed,
  onOpenExpressStudio,
  lessonNotes = [],
  onOpenQuickNote,
  onMastersChanged,
}: AddEntrySheetProps) {
  const [mode, setMode] = useState<'menu' | 'single' | 'bulk' | 'done'>('menu');
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<ImportProgressState | null>(null);
  const [liveReadStatus, setLiveReadStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedDetails, setFailedDetails] = useState<ImportLogError[]>([]);
  const [savedSummary, setSavedSummary] = useState<SavedCompletionState | null>(null);

  // Single / series draft state
  const [bufferedFiles, setBufferedFiles] = useState<BufferedFileData[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [date, setDate] = useState(todayYMD());
  const [dateUncertain, setDateUncertain] = useState(false);
  const [tradition, setTradition] = useState<Tradition>(settings.defaultTraditions[0] ?? 'china');
  const [masterIds, setMasterIds] = useState<string[]>([]);
  const [styleId, setStyleId] = useState('');
  const [monument, setMonument] = useState('');
  const [note, setNote] = useState('');
  const [paper, setPaper] = useState('');
  const [brush, setBrush] = useState('');
  const [ink, setInk] = useState('');
  const [prefillRefPath, setPrefillRefPath] = useState<string | undefined>(undefined);
  const [prefillRefTitle, setPrefillRefTitle] = useState<string | undefined>(undefined);
  const [showMatchingNotes, setShowMatchingNotes] = useState(false);
  const [addMasterOpen, setAddMasterOpen] = useState(false);

  // Bulk import draft state (default tradition = null — «Не указана»)
  const [bulkItems, setBulkItems] = useState<BulkDraftItem[]>([]);
  const [batchTradition, setBatchTradition] = useState<Tradition | null>(null);
  const [batchMasterId, setBatchMasterId] = useState('');
  const [batchStyleId, setBatchStyleId] = useState('');
  const [includeDuplicates, setIncludeDuplicates] = useState(false);

  const cancelRequestedRef = useRef(false);
  const lastAppliedBatchNonceRef = useRef<number>(0);

  useEffect(() => {
    if (open && prefill) {
      setTradition(prefill.tradition ?? settings.defaultTraditions[0] ?? 'china');
      setMasterIds(prefill.masterId ? [prefill.masterId] : []);
      setStyleId(prefill.styleId ?? '');
      setMonument(prefill.monument ?? '');
      setPrefillRefPath(prefill.referenceAssetPath);
      setPrefillRefTitle(prefill.referenceWorkTitle);
      setBatchTradition(prefill.tradition);
      setBatchMasterId(prefill.masterId ?? '');
      setBatchStyleId(prefill.styleId ?? '');
    }
  }, [open, prefill, settings.defaultTraditions]);

  // Реагируем на файлы, выбранные через постоянные корневые <input className="sr-only">
  useEffect(() => {
    if (!pickedBatch) return;

    if (pickedBatch.phase === 'reading') {
      setLiveReadStatus(pickedBatch.statusText);
      setErrorMsg(null);
      setFailedDetails([]);
      setSavedSummary(null);
      return;
    }

    if (pickedBatch.nonce === lastAppliedBatchNonceRef.current) return;
    lastAppliedBatchNonceRef.current = pickedBatch.nonce;
    setLiveReadStatus(null);

    if (pickedBatch.phase === 'error' || pickedBatch.bufferedItems.length === 0) {
      setFailedDetails(pickedBatch.errors);
      setErrorMsg(
        pickedBatch.statusText ||
          pickedBatch.errors[0]?.message ||
          'Не удалось прочитать выбранные фотографии.'
      );
      onConsumePickedBatch();
      return;
    }

    if (pickedBatch.kind === 'single') {
      const list = pickedBatch.bufferedItems;
      setBufferedFiles(list);
      setPreviews((prev) => {
        prev.forEach((u) => URL.revokeObjectURL(u));
        return list.map((b) => URL.createObjectURL(b.blob));
      });
      const exif = readPhotoDateFromBuffered(list[0]);
      setDate(exif.date);
      setDateUncertain(exif.uncertain);
      setFailedDetails(pickedBatch.errors);
      setErrorMsg(
        pickedBatch.errors.length > 0
          ? `Часть файлов не прочиталась (${pickedBatch.errors.length} шт.). Остальные готовы к сохранению.`
          : null
      );
      setSavedSummary(null);
      setMode('single');
    } else {
      const items: BulkDraftItem[] = pickedBatch.bufferedItems.map((b) => {
        const exif = readPhotoDateFromBuffered(b);
        const sourceSignature = computeSourceSignature({
          fileName: b.name,
          fileSize: b.size,
          exifDate: exif.source === 'exif' ? exif.date : undefined,
          bytes: b.bytes,
        });
        return {
          id: createId('blk'),
          fileData: b,
          previewUrl: URL.createObjectURL(b.blob),
          date: exif.date,
          uncertain: exif.uncertain,
          source: exif.source,
          selected: true,
          tradition: null,
          masterId: '',
          styleId: '',
          pendingRotate: 0,
          sourceSignature,
          isDuplicate: false,
        };
      });
      items.sort((a, b) => a.date.localeCompare(b.date));
      setIncludeDuplicates(false);
      setBulkItems((prev) => {
        prev.forEach((it) => URL.revokeObjectURL(it.previewUrl));
        return items;
      });
      // Detect already-imported photos in IndexedDB asynchronously
      void getAllMedia()
        .then((allMedia) => {
          const existingSigs = new Set<string>();
          for (const rec of allMedia) {
            if (rec.meta?.sourceSignature) {
              existingSigs.add(rec.meta.sourceSignature);
            }
          }
          if (existingSigs.size === 0) return;
          setBulkItems((prev) =>
            prev.map((it) => {
              const dup = existingSigs.has(it.sourceSignature);
              return dup ? { ...it, isDuplicate: true, selected: false } : it;
            })
          );
        })
        .catch(() => {
          // Non-fatal
        });
      setFailedDetails(pickedBatch.errors);
      setErrorMsg(
        pickedBatch.errors.length > 0
          ? `Часть файлов не прочиталась (${pickedBatch.errors.length} шт.).`
          : null
      );
      setSavedSummary(null);
      setMode('bulk');
    }

    onConsumePickedBatch();
  }, [pickedBatch, settings.defaultTraditions, onConsumePickedBatch]);

  if (!open) return null;

  const materials = getMaterialOptions(settings);
  const visibleMasters = masters.filter(
    (m) =>
      m.showInQuickPick !== false &&
      (m.tradition === tradition || m.traditionUnspecified)
  );
  const visibleStyles = styles.filter((s) => s.tradition === tradition);
  const batchMasters = batchTradition ? masters.filter((m) => m.tradition === batchTradition) : masters;
  const batchStyles = batchTradition ? styles.filter((s) => s.tradition === batchTradition) : styles;

  const clearDraftMedia = () => {
    previews.forEach((u) => URL.revokeObjectURL(u));
    bulkItems.forEach((it) => URL.revokeObjectURL(it.previewUrl));
    setPreviews([]);
    setBufferedFiles([]);
    setBulkItems([]);
    setMasterIds([]);
    setStyleId('');
    setMonument('');
    setNote('');
    setPrefillRefPath(undefined);
    setPrefillRefTitle(undefined);
  };

  const resetAndClose = () => {
    if (saving) return;
    clearDraftMedia();
    setMode('menu');
    setErrorMsg(null);
    setFailedDetails([]);
    setLiveReadStatus(null);
    setProgress(null);
    setSavedSummary(null);
    onClose();
  };

  const saveSingleEntry = async () => {
    if (bufferedFiles.length === 0) {
      setErrorMsg('Выберите хотя бы одну фотографию.');
      return;
    }

    cancelRequestedRef.current = false;
    setSaving(true);
    setErrorMsg(null);
    setFailedDetails([]);

    const total = bufferedFiles.length;
    const photos: PhotoItem[] = [];
    const mediaRecords: MediaRecord[] = [];
    const errors: ImportLogError[] = [];
    const samples = bufferedFiles.slice(0, 5).map((f) => ({
      name: f.name || 'photo.jpg',
      type: f.type || f.inferredMime || 'unknown',
      size: f.size,
    }));

    let savedPhotos = 0;
    let totalCompressedBytes = 0;

    try {
      const now = Date.now();
      for (let i = 0; i < bufferedFiles.length; i++) {
        if (cancelRequestedRef.current) break;
        const b = bufferedFiles[i];
        setProgress({
          current: i + 1,
          total,
          saved: savedPhotos,
          errors: errors.length,
          currentName: b.name || `Фото ${i + 1}`,
          stageLabel: `Сжимаю ${i + 1}/${total}: ${b.name} (${formatBytes(b.size)}, ${b.type || b.inferredMime})`,
        });
        await yieldUiFrame();

        try {
          const compressed = await compressImageFile(b, settings.photoQuality ?? 'sharp');
          const [thumbBuffer, fullBuffer] = await Promise.all([
            compressed.thumbBlob.arrayBuffer(),
            compressed.fullBlob.arrayBuffer(),
          ]);
          totalCompressedBytes += fullBuffer.byteLength + thumbBuffer.byteLength;
          const mediaId = createId('media');
          const exif = readPhotoDateFromBuffered(b);
          const sourceSignature = computeSourceSignature({
            fileName: b.name,
            fileSize: b.size,
            exifDate: exif.source === 'exif' ? exif.date : undefined,
            bytes: b.bytes,
          });
          mediaRecords.push({
            id: mediaId,
            thumbBuffer,
            fullBuffer,
            meta: {
              width: compressed.width,
              height: compressed.height,
              originalExifDate: exif.source === 'exif' ? exif.date : undefined,
              dateUncertain: exif.uncertain,
              editState: { ...DEFAULT_EDIT_STATE },
              mimeType: 'image/jpeg',
              sourceSignature,
            },
          });
          photos.push({ id: createId('photo'), mediaId, addedAt: now });
          savedPhotos++;

          setProgress({
            current: i + 1,
            total,
            saved: savedPhotos,
            errors: errors.length,
            currentName: b.name || `Фото ${i + 1}`,
            stageLabel: `Сжато: ${formatBytes(compressed.fullBlob.size)} (${compressed.width}×${compressed.height})`,
          });
        } catch (err) {
          errors.push({ fileName: b.name || `Фото ${i + 1}`, message: formatDetailedError(err) });
        }
      }

      if (photos.length === 0) {
        await addImportLog({
          id: createId('log'),
          createdAt: Date.now(),
          kind: 'single',
          totalSelected: total,
          savedEntries: 0,
          savedPhotos: 0,
          failedCount: errors.length,
          cancelled: cancelRequestedRef.current,
          samples,
          errors,
        });
        setFailedDetails(errors);
        setErrorMsg(
          cancelRequestedRef.current
            ? 'Сохранение остановлено до записи фотографий.'
            : errors[0]?.message || 'Не удалось сжать ни одну фотографию.'
        );
        return;
      }

      let referencePhotoId: string | undefined;
      if (prefillRefPath) {
        try {
          const resp = await fetch(prefillRefPath);
          if (resp.ok && resp.headers.get('content-type')?.startsWith('image/')) {
            const refBlob = await resp.blob();
            const refFile = new File([refBlob], 'reference.jpg', {
              type: refBlob.type || 'image/jpeg',
            });
            const refCompressed = await compressImageFile(refFile, settings.photoQuality ?? 'sharp');
            const [refThumbBuf, refFullBuf] = await Promise.all([
              refCompressed.thumbBlob.arrayBuffer(),
              refCompressed.fullBlob.arrayBuffer(),
            ]);
            referencePhotoId = createId('ref');
            mediaRecords.push({
              id: referencePhotoId,
              thumbBuffer: refThumbBuf,
              fullBuffer: refFullBuf,
              meta: {
                width: refCompressed.width,
                height: refCompressed.height,
                editState: { ...DEFAULT_EDIT_STATE },
                mimeType: 'image/jpeg',
              },
            });
          }
        } catch {
          referencePhotoId = undefined;
        }
      }

      const entry: JournalEntry = {
        id: createId('entry'),
        date,
        dateUncertain,
        createdAt: now,
        updatedAt: now,
        tradition,
        masterIds,
        styleId,
        monument: monument.trim(),
        note: note.trim(),
        materials: {
          paper: paper || undefined,
          brush: brush || undefined,
          ink: ink || undefined,
        },
        favorite: false,
        needsReview: false,
        coverPhotoId: photos[0].id,
        photos,
        referencePhotoId,
      };

      setProgress({
        current: total,
        total,
        saved: savedPhotos,
        errors: errors.length,
        currentName: 'IndexedDB',
        stageLabel: 'Сохраняю в базу IndexedDB...',
      });
      await saveEntryAndMediaAtomic(entry, mediaRecords);

      await addImportLog({
        id: createId('log'),
        createdAt: Date.now(),
        kind: 'single',
        totalSelected: total,
        savedEntries: 1,
        savedPhotos: photos.length,
        failedCount: errors.length,
        cancelled: cancelRequestedRef.current,
        samples,
        errors,
      });

      const summary: AddEntryResultSummary = {
        entries: [entry],
        savedPhotos: photos.length,
        failedCount: errors.length,
        cancelled: cancelRequestedRef.current,
        errors,
      };
      onCreated(summary);

      clearDraftMedia();
      setSavedSummary({
        savedEntriesCount: 1,
        savedPhotosCount: photos.length,
        totalCompressedBytes,
        failedCount: errors.length,
        errors,
      });
      setMode('done');
    } catch (err) {
      const msg = formatDetailedError(err);
      const nextErrors = [...errors, { fileName: 'IndexedDB', message: msg }];
      await addImportLog({
        id: createId('log'),
        createdAt: Date.now(),
        kind: 'single',
        totalSelected: total,
        savedEntries: 0,
        savedPhotos: 0,
        failedCount: nextErrors.length,
        cancelled: cancelRequestedRef.current,
        samples,
        errors: nextErrors,
      });
      setFailedDetails(nextErrors);
      setErrorMsg(`Не удалось сохранить запись: ${msg}`);
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  const applyBatchTags = () => {
    setBulkItems((prev) =>
      prev.map((it) =>
        it.selected
          ? {
              ...it,
              tradition: batchTradition,
              masterId: batchMasterId,
              styleId: batchStyleId,
            }
          : it
      )
    );
  };

  const clearSelectedTags = () => {
    setBulkItems((prev) =>
      prev.map((it) =>
        it.selected
          ? {
              ...it,
              tradition: null,
              masterId: '',
              styleId: '',
            }
          : it
      )
    );
  };

  const rotateSelectedBulk = () => {
    setBulkItems((prev) =>
      prev.map((it) =>
        it.selected
          ? { ...it, pendingRotate: (((it.pendingRotate + 90) % 360) as 0 | 90 | 180 | 270) }
          : it
      )
    );
  };

  const selectByMonth = () => {
    const firstSelected = bulkItems.find((i) => i.selected) ?? bulkItems[0];
    if (!firstSelected) return;
    const ym = firstSelected.date.slice(0, 7);
    setBulkItems((prev) =>
      prev.map((it) => ({ ...it, selected: it.date.slice(0, 7) === ym }))
    );
  };

  const saveBulkEntries = async () => {
    const selected = bulkItems.filter((it) => it.selected);
    if (selected.length === 0) {
      setErrorMsg('Отметьте галочкой хотя бы одно фото для импорта.');
      return;
    }

    cancelRequestedRef.current = false;
    setSaving(true);
    setErrorMsg(null);
    setFailedDetails([]);

    const total = selected.length;
    const samples = selected.slice(0, 5).map((it) => ({
      name: it.fileData.name || 'photo.jpg',
      type: it.fileData.type || it.fileData.inferredMime || 'unknown',
      size: it.fileData.size,
    }));
    const errors: ImportLogError[] = [];
    const created: JournalEntry[] = [];
    let processedCount = 0;
    let savedPhotosCount = 0;
    let totalCompressedBytes = 0;

    try {
      const groups = new Map<string, BulkDraftItem[]>();
      for (const item of selected) {
        const key = `${item.date}|${item.tradition}|${item.masterId}|${item.styleId}`;
        const arr = groups.get(key);
        if (arr) arr.push(item);
        else groups.set(key, [item]);
      }

      for (const items of groups.values()) {
        if (cancelRequestedRef.current) break;

        const first = items[0];
        const photos: PhotoItem[] = [];
        const mediaRecords: MediaRecord[] = [];
        const now = Date.now();

        for (const it of items) {
          if (cancelRequestedRef.current) break;
          processedCount++;
          setProgress({
            current: processedCount,
            total,
            saved: savedPhotosCount,
            errors: errors.length,
            currentName: it.fileData.name || `Фото ${processedCount}`,
            stageLabel: `Сжимаю ${processedCount}/${total}: ${it.fileData.name}`,
          });
          await yieldUiFrame();

          try {
            const compressed = await compressImageFile(it.fileData, settings.photoQuality ?? 'sharp');
            const [thumbBuffer, fullBuffer] = await Promise.all([
              compressed.thumbBlob.arrayBuffer(),
              compressed.fullBlob.arrayBuffer(),
            ]);
            totalCompressedBytes += fullBuffer.byteLength + thumbBuffer.byteLength;
            const mediaId = createId('media');
            mediaRecords.push({
              id: mediaId,
              thumbBuffer,
              fullBuffer,
              meta: {
                width: compressed.width,
                height: compressed.height,
                originalExifDate: it.source === 'exif' ? it.date : undefined,
                dateUncertain: it.uncertain,
                editState: { ...DEFAULT_EDIT_STATE, rotate: it.pendingRotate },
                mimeType: 'image/jpeg',
                sourceSignature: it.sourceSignature,
              },
            });
            photos.push({
              id: createId('photo'),
              mediaId,
              addedAt: now,
              ...(it.pendingRotate ? { editState: { rotate: it.pendingRotate } } : {}),
            });
            savedPhotosCount++;
          } catch (err) {
            errors.push({
              fileName: it.fileData.name || `Фото ${processedCount}`,
              message: formatDetailedError(err),
            });
          }

          setProgress({
            current: processedCount,
            total,
            saved: savedPhotosCount,
            errors: errors.length,
            currentName: it.fileData.name || `Фото ${processedCount}`,
            stageLabel: `Сохраняю группу ${first.date}...`,
          });
        }

        if (photos.length > 0 && mediaRecords.length > 0) {
          const entry: JournalEntry = {
            id: createId('entry'),
            date: first.date,
            dateUncertain: first.uncertain,
            createdAt: now,
            updatedAt: now,
            tradition: first.tradition,
            masterIds: first.masterId ? [first.masterId] : [],
            styleId: first.styleId,
            monument: '',
            note: '',
            materials: {},
            favorite: false,
            needsReview: false,
            coverPhotoId: photos[0].id,
            photos,
          };
          try {
            await saveEntryAndMediaAtomic(entry, mediaRecords);
            created.push(entry);
          } catch (err) {
            errors.push({ fileName: `Группа ${first.date}`, message: formatDetailedError(err) });
          }
        }
      }

      await addImportLog({
        id: createId('log'),
        createdAt: Date.now(),
        kind: 'bulk',
        totalSelected: total,
        savedEntries: created.length,
        savedPhotos: savedPhotosCount,
        failedCount: errors.length,
        cancelled: cancelRequestedRef.current,
        samples,
        errors,
      });

      if (created.length > 0) {
        onCreated({
          entries: created,
          savedPhotos: savedPhotosCount,
          failedCount: errors.length,
          cancelled: cancelRequestedRef.current,
          errors,
        });
        clearDraftMedia();
        setSavedSummary({
          savedEntriesCount: created.length,
          savedPhotosCount,
          totalCompressedBytes,
          failedCount: errors.length,
          errors,
        });
        setMode('done');
      } else {
        setFailedDetails(errors);
        setErrorMsg(
          cancelRequestedRef.current
            ? 'Импорт остановлен до сохранения записей.'
            : errors[0]?.message || 'Не удалось импортировать выбранные файлы.'
        );
      }
    } catch (err) {
      const msg = formatDetailedError(err);
      const nextErrors = [...errors, { fileName: 'Импорт', message: msg }];
      await addImportLog({
        id: createId('log'),
        createdAt: Date.now(),
        kind: 'bulk',
        totalSelected: total,
        savedEntries: created.length,
        savedPhotos: savedPhotosCount,
        failedCount: nextErrors.length,
        cancelled: cancelRequestedRef.current,
        samples,
        errors: nextErrors,
      });
      if (created.length > 0) {
        onCreated({
          entries: created,
          savedPhotos: savedPhotosCount,
          failedCount: nextErrors.length,
          cancelled: cancelRequestedRef.current,
          errors: nextErrors,
        });
      }
      setFailedDetails(nextErrors);
      setErrorMsg(`Ошибка при импорте архива: ${msg}`);
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 pt-safe sm:p-4"
      onClick={resetAndClose}
      role="dialog"
      aria-modal="true"
      aria-label="Добавить занятие"
    >
      <div
        className="w-full sm:max-w-xl max-h-[90dvh] overflow-y-auto bg-[var(--bg)] text-[var(--text)] rounded-t-3xl sm:rounded-3xl border border-[var(--divider)] p-5 pb-nav-safe sheet-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 bg-[var(--surface-2)] rounded-full mx-auto mb-4 sm:hidden" />

        <div className="flex items-center justify-between gap-3 mb-5">
          <h2 className="text-xl font-semibold">
            {mode === 'menu'
              ? 'Добавить практику'
              : mode === 'single'
              ? 'Новая запись'
              : mode === 'bulk'
              ? 'Массовый импорт архива'
              : 'Сохранено в Журнал'}
          </h2>
          <button
            type="button"
            disabled={saving}
            onClick={resetAndClose}
            aria-label="Закрыть окно добавления"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-[var(--surface)] disabled:opacity-45 flex items-center justify-center"
          >
            <X size={20} />
          </button>
        </div>

        {/* Живая индикация чтения файлов сразу после возврата из системного picker iOS */}
        {liveReadStatus && (
          <div
            aria-live="polite"
            className="mb-4 p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider-strong)] text-xs font-medium text-[var(--text)]"
          >
            {liveReadStatus}
          </div>
        )}

        {/* Live progress bar during sequential iOS compression */}
        {saving && progress && (
          <div
            className="mb-4 p-4 rounded-2xl bg-[var(--surface)] border border-[var(--divider-strong)] space-y-2.5"
            aria-live="polite"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-semibold">
              <span className="tabular-nums">
                Обработка {progress.current} из {progress.total} · Сохранено: {progress.saved} · Ошибок: {progress.errors}
              </span>
              <button
                type="button"
                onClick={() => {
                  cancelRequestedRef.current = true;
                }}
                className="shrink-0 min-h-[32px] px-2.5 rounded-lg bg-[#FFF1F1] dark:bg-[#2C1B1C] text-[#C82E2E] dark:text-[#FF8E8E] text-xs font-semibold inline-flex items-center gap-1"
              >
                <Square size={11} fill="currentColor" />
                Остановить
              </button>
            </div>
            <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
              <div
                className="h-full bg-[#FF4D4D] transition-all duration-150"
                style={{
                  width: `${Math.round((progress.current / Math.max(1, progress.total)) * 100)}%`,
                }}
              />
            </div>
            <div className="text-[11px] text-[var(--text-muted)] truncate">
              {progress.stageLabel}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="mb-4 p-3.5 rounded-2xl bg-[#FFF1F1] dark:bg-[#2C1B1C] border border-[#FF4D4D]/35 text-[#C82E2E] dark:text-[#FF8E8E] text-xs space-y-1.5">
            <div className="font-semibold flex items-start gap-2">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
            {failedDetails.length > 0 && (
              <ul className="pl-5 list-disc space-y-0.5 text-[11px] opacity-90 max-h-28 overflow-y-auto">
                {failedDetails.slice(0, 6).map((err, i) => (
                  <li key={`${err.fileName}-${i}`}>
                    <strong>{err.fileName}:</strong> {err.message}
                  </li>
                ))}
                {failedDetails.length > 6 && (
                  <li>…и ещё {failedDetails.length - 6}. Подробности в Настройках → Хранилище.</li>
                )}
              </ul>
            )}
          </div>
        )}

        {prefillRefTitle && mode !== 'done' && (
          <div className="mb-4 p-3 rounded-xl bg-[var(--surface)] border border-[var(--divider)] flex items-center gap-2.5 text-xs">
            <TraditionFlowerBadge tradition={tradition} size={22} />
            <div className="min-w-0">
              <div className="font-semibold text-[var(--text)] truncate">
                Копирование памятника: {prefillRefTitle}
              </div>
              <div className="text-[var(--text-muted)]">
                Мастер, стиль и название подставлены автоматически
              </div>
            </div>
          </div>
        )}

        {mode === 'menu' && (
          <div className="space-y-3">
            {/* Нативные <label htmlFor> к постоянным root <input className="sr-only"> — без .click() и display:none! */}
            <label
              htmlFor="yume-root-camera-input"
              className="w-full min-h-[70px] p-4 rounded-2xl bg-[#D93232] text-white flex items-center gap-4 text-left active:scale-[0.99] transition-transform cursor-pointer"
            >
              <span className="w-11 h-11 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <Camera size={22} />
              </span>
              <span className="block">
                <span className="block text-base font-semibold">Сфотографировать занятие</span>
                <span className="block text-xs text-white/95 mt-0.5">
                  Сжатие и быстрое сохранение в 1 тап
                </span>
              </span>
            </label>

            <label
              htmlFor="yume-root-gallery-input"
              className="w-full min-h-[70px] p-4 rounded-2xl bg-[var(--surface)] text-[var(--text)] flex items-center gap-4 text-left hover:bg-[var(--surface-2)] transition-colors cursor-pointer"
            >
              <span className="w-11 h-11 rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center shrink-0">
                <Images size={22} className="text-[var(--yume-red-text)]" />
              </span>
              <span className="block">
                <span className="block text-base font-semibold">Выбрать из галереи</span>
                <span className="block text-xs text-[var(--text-muted)] mt-0.5">
                  1 фото или серия листов в одну запись · дата EXIF
                </span>
              </span>
            </label>

            <label
              htmlFor="yume-root-bulk-input"
              className="w-full min-h-[70px] p-4 rounded-2xl bg-[var(--surface)] text-[var(--text)] flex items-center gap-4 text-left hover:bg-[var(--surface-2)] transition-colors cursor-pointer"
            >
              <span className="w-11 h-11 rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center shrink-0">
                <FolderInput size={22} className="text-[var(--yume-red-text)]" />
              </span>
              <span className="block">
                <span className="block text-base font-semibold">Массовый импорт архива</span>
                <span className="block text-xs text-[var(--text-muted)] mt-0.5">
                  Десятки старых фото → поштучное сжатие → группировка по датам
                </span>
              </span>
            </label>

            {onOpenExpressStudio && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenExpressStudio();
                }}
                data-testid="menu-express-collage-btn"
                className="w-full min-h-[70px] p-4 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] text-[var(--text)] flex items-center gap-4 text-left hover:bg-[var(--surface-2)] transition-colors"
              >
                <span className="w-11 h-11 rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center shrink-0">
                  <LayoutGrid size={22} className="text-[var(--yume-red-text)]" />
                </span>
                <span className="block">
                  <span className="block text-base font-semibold">Экспресс-коллаж / видео</span>
                  <span className="block text-xs text-[var(--text-muted)] mt-0.5">
                    Сфоткать несколько работ → собрать и сохранить коллаж или анимацию без добавления в дневник
                  </span>
                </span>
              </button>
            )}

            {onOpenQuickNote && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenQuickNote();
                }}
                data-testid="menu-lesson-note-btn"
                className="w-full min-h-[66px] p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] text-[var(--text)] flex items-center gap-4 text-left hover:bg-[var(--surface-2)] transition-colors"
              >
                <span className="w-11 h-11 rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center shrink-0">
                  <NotebookPen size={21} className="text-[var(--yume-red-text)]" />
                </span>
                <span className="block">
                  <span className="block text-base font-semibold">Заметка с занятия</span>
                  <span className="block text-xs text-[var(--text-muted)] mt-0.5">
                    Записать комментарий прямо во время урока — привяжется к фото дня
                  </span>
                </span>
              </button>
            )}

            <label
              htmlFor="yume-root-files-any-input"
              className="w-full min-h-[58px] p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] text-[var(--text)] flex items-center gap-3.5 text-left hover:bg-[var(--surface)] transition-colors cursor-pointer"
            >
              <span className="w-10 h-10 rounded-xl bg-[var(--surface)] flex items-center justify-center shrink-0">
                <FileImage size={19} className="text-[var(--text-muted)]" />
              </span>
              <span className="block">
                <span className="block text-sm font-semibold">Выбрать файлы</span>
                <span className="block text-[11px] text-[var(--text-muted)] mt-0.5">
                  .jpg / .png / .heic из приложения «Файлы» (запасной способ для iOS)
                </span>
              </span>
            </label>
          </div>
        )}

        {mode === 'single' && (
          <div className="space-y-4">
            <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
              {previews.map((url, idx) => (
                <div key={idx} className="relative shrink-0">
                  <img
                    src={url}
                    alt={`Выбранный лист ${idx + 1}`}
                    className="w-24 h-28 rounded-xl object-cover border border-[var(--divider)]"
                  />
                  <span className="absolute bottom-1 left-1 px-1 rounded bg-black/60 text-white text-[10px] tabular-nums">
                    {formatBytes(bufferedFiles[idx]?.size ?? 0)}
                  </span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-xs text-[var(--text-muted)]">
                  Дата {dateUncertain ? '· можно уточнить' : '· из EXIF'}
                </span>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setDateUncertain(false);
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm text-[var(--text)] tabular-nums"
                />
              </label>

              <div className="space-y-1">
                <span className="text-xs text-[var(--text-muted)]">Традиция</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {TRADITIONS_ORDER.map((t) => {
                    const active = tradition === t;
                    const meta = TRADITION_META[t];
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setTradition(t);
                          setMasterIds([]);
                          setStyleId('');
                        }}
                        style={active ? { backgroundColor: meta.color, color: '#070102' } : undefined}
                        className={`min-h-[44px] rounded-xl text-xs font-semibold transition-colors ${
                          active ? '' : 'bg-[var(--surface)] text-[var(--text-muted)]'
                        }`}
                      >
                        {meta.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {(() => {
              const matchingNotes = getLessonNotesForDate(lessonNotes, date);
              if (matchingNotes.length === 0) return null;
              return (
                <div
                  data-testid="add-entry-matching-notes-banner"
                  className="rounded-xl bg-[#FCF8F1] dark:bg-[#23201C] border border-[#E5DACB] dark:border-white/[0.14] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setShowMatchingNotes((v) => !v)}
                    aria-expanded={showMatchingNotes}
                    className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left text-xs"
                  >
                    <span className="inline-flex items-center gap-2 font-medium text-[#1D1816] dark:text-[#F4EFEF]">
                      <NotebookPen size={14} className="text-[var(--yume-red-text)] shrink-0" />
                      Подтянется заметок с занятия: {matchingNotes.length}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                      {showMatchingNotes ? 'Скрыть' : 'Показать'}
                    </span>
                  </button>
                  {showMatchingNotes && (
                    <div className="px-3 pb-3 space-y-1.5 border-t border-[#E5DACB]/70 dark:border-white/[0.08] pt-2">
                      {matchingNotes.map((mn) => (
                        <div key={mn.id} className="text-xs text-[#1D1816] dark:text-[#F4EFEF] leading-relaxed">
                          <span className="font-semibold tabular-nums text-[var(--text-muted)] mr-1.5">
                            {formatNoteTime(mn.createdAt)}
                          </span>
                          {mn.text}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="space-y-1.5">
              <span className="text-xs text-[var(--text-muted)]">Мастер (необязательно)</span>
              <div className="flex flex-wrap gap-1.5">
                {visibleMasters.map((m) => {
                  const active = masterIds.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        setMasterIds((prev) =>
                          prev.includes(m.id) ? prev.filter((id) => id !== m.id) : [...prev, m.id]
                        )
                      }
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[var(--text)] text-[var(--bg)]'
                          : 'bg-[var(--surface)] text-[var(--text)]'
                      }`}
                    >
                      {m.name}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setAddMasterOpen(true)}
                  data-testid="add-entry-custom-master-btn"
                  className="min-h-[40px] px-3 rounded-xl text-xs font-semibold border border-dashed border-[var(--divider-strong)] text-[#C82E2E] dark:text-[#FF8E8E] inline-flex items-center gap-1"
                >
                  <Plus size={13} strokeWidth={2.5} />
                  Свой мастер
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-[var(--text-muted)]">Стиль / почерк</span>
              <div className="flex flex-wrap gap-1.5">
                {visibleStyles.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStyleId(styleId === s.id ? '' : s.id)}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-medium transition-colors ${
                      styleId === s.id
                        ? 'bg-[var(--text)] text-[var(--bg)]'
                        : 'bg-[var(--surface)] text-[var(--text)]'
                    }`}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-xs text-[var(--text-muted)]">Памятник / иероглиф</span>
              <input
                type="text"
                value={monument}
                onChange={(e) => setMonument(e.target.value)}
                placeholder="Например: Ланьтин сюй или 永"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm text-[var(--text)]"
              />
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-xs text-[var(--text-muted)]">Бумага</span>
                <select
                  value={paper}
                  onChange={(e) => setPaper(e.target.value)}
                  className="w-full min-h-[44px] px-2 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-xs text-[var(--text)]"
                >
                  <option value="">—</option>
                  {materials.paper.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-[var(--text-muted)]">Кисть</span>
                <select
                  value={brush}
                  onChange={(e) => setBrush(e.target.value)}
                  className="w-full min-h-[44px] px-2 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-xs text-[var(--text)]"
                >
                  <option value="">—</option>
                  {materials.brush.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-[var(--text-muted)]">Тушь</span>
                <select
                  value={ink}
                  onChange={(e) => setInk(e.target.value)}
                  className="w-full min-h-[44px] px-2 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-xs text-[var(--text)]"
                >
                  <option value="">—</option>
                  {materials.ink.map((ik) => (
                    <option key={ik} value={ik}>
                      {ik}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs text-[var(--text-muted)]">Заметка урока / выводы</span>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Что получилось, над чем поработать на следующем занятии..."
                className="w-full p-3 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm text-[var(--text)] resize-none"
              />
            </label>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setMode('menu')}
                className="min-h-[48px] px-4 rounded-xl bg-[var(--surface)] disabled:opacity-45 text-sm font-medium"
              >
                Назад
              </button>
              <button
                type="button"
                onClick={() => void saveSingleEntry()}
                disabled={saving}
                className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#D93232] disabled:opacity-60 text-white text-base font-semibold"
              >
                {saving ? 'Сохраняю...' : 'Сохранить запись'}
              </button>
            </div>
          </div>
        )}

        {mode === 'bulk' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-[var(--surface)] space-y-3">
              <div className="text-xs font-semibold text-[var(--text-muted)]">
                Пакетная разметка для отмеченных ({bulkItems.filter((i) => i.selected).length})
              </div>
              <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Традиция для пакета">
                <button
                  type="button"
                  aria-pressed={batchTradition === null}
                  onClick={() => {
                    setBatchTradition(null);
                    setBatchMasterId('');
                    setBatchStyleId('');
                  }}
                  className={`min-h-[40px] px-1.5 rounded-xl text-[11px] font-semibold transition-colors ${
                    batchTradition === null
                      ? 'bg-[var(--text)] text-[var(--bg)]'
                      : 'bg-[var(--bg)] border border-[var(--divider)] text-[var(--text-muted)]'
                  }`}
                >
                  Не указывать
                </button>
                {TRADITIONS_ORDER.map((t) => {
                  const active = batchTradition === t;
                  const meta = TRADITION_META[t];
                  return (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setBatchTradition(t);
                        setBatchMasterId('');
                        setBatchStyleId('');
                      }}
                      style={active ? { backgroundColor: meta.color, color: '#070102' } : undefined}
                      className={`min-h-[40px] px-1.5 rounded-xl text-[11px] font-semibold transition-colors ${
                        active
                          ? ''
                          : 'bg-[var(--bg)] border border-[var(--divider)] text-[var(--text)]'
                      }`}
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={batchMasterId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setBatchMasterId(nextId);
                    if (nextId) {
                      const picked = masters.find((m) => m.id === nextId);
                      if (picked) {
                        setBatchTradition(picked.tradition);
                      }
                    }
                  }}
                  className="min-h-[44px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs text-[var(--text)]"
                >
                  <option value="">Без мастера</option>
                  {batchMasters.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <select
                  value={batchStyleId}
                  onChange={(e) => setBatchStyleId(e.target.value)}
                  className="min-h-[44px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs text-[var(--text)]"
                >
                  <option value="">Без стиля</option>
                  {batchStyles.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={applyBatchTags}
                  className="min-h-[38px] px-3 rounded-xl bg-[var(--text)] text-[var(--bg)] text-xs font-semibold"
                >
                  Применить к отмеченным
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setBulkItems((prev) => {
                      const allSel = prev.every((i) => i.selected);
                      return prev.map((i) => ({ ...i, selected: !allSel }));
                    })
                  }
                  className="min-h-[38px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-medium"
                >
                  {bulkItems.every((i) => i.selected) ? 'Снять все' : 'Выбрать все'}
                </button>
                <button
                  type="button"
                  onClick={selectByMonth}
                  className="min-h-[38px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-medium"
                >
                  Выделить по месяцу
                </button>
                <button
                  type="button"
                  onClick={rotateSelectedBulk}
                  className="min-h-[38px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-medium inline-flex items-center gap-1"
                >
                  <RotateCw size={13} />
                  Повернуть выбранные ↻
                </button>
                <button
                  type="button"
                  onClick={clearSelectedTags}
                  className="min-h-[38px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-medium"
                >
                  Снять метки
                </button>
              </div>
            </div>

            {bulkItems.some((i) => i.isDuplicate) && (
              <div className="p-2.5 rounded-2xl bg-[#FFF8E6] dark:bg-[#2E2514] border border-[#E5C97B]/50 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[var(--text)]">
                  Найдены повторы:{' '}
                  <strong className="tabular-nums">
                    {bulkItems.filter((i) => i.isDuplicate).length}
                  </strong>{' '}
                  — отмечены как «Уже в дневнике — пропущено»
                </span>
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeDuplicates}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setIncludeDuplicates(checked);
                      setBulkItems((prev) =>
                        prev.map((it) => (it.isDuplicate ? { ...it, selected: checked } : it))
                      );
                    }}
                    className="w-4 h-4 accent-[#FF4D4D]"
                  />
                  <span>Всё равно добавить выбранные</span>
                </label>
              </div>
            )}

            <div className="space-y-2 max-h-[38vh] overflow-y-auto pr-1">
              {bulkItems.map((it) => {
                const mName = masters.find((m) => m.id === it.masterId)?.name;
                const tMeta = getTraditionMetaOrNull(it.tradition);
                return (
                  <button
                    key={it.id}
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      setBulkItems((prev) =>
                        prev.map((x) => (x.id === it.id ? { ...x, selected: !x.selected } : x))
                      )
                    }
                    className={`w-full p-2.5 rounded-2xl border flex items-center gap-3 text-left transition-colors ${
                      it.selected
                        ? 'border-[var(--text)] bg-[var(--surface)]'
                        : 'border-[var(--divider)] opacity-60'
                    }`}
                  >
                    <div className="w-12 h-14 rounded-lg overflow-hidden shrink-0 bg-[var(--surface-2)]">
                      <img
                        src={it.previewUrl}
                        alt={it.fileData.name}
                        style={
                          it.pendingRotate
                            ? { transform: `rotate(${it.pendingRotate}deg)` }
                            : undefined
                        }
                        className="w-full h-full object-cover transition-transform"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium tabular-nums truncate">
                        {formatDateRu(it.date)}
                        {it.uncertain && (
                          <span className="text-xs text-[var(--text-muted)]"> · можно уточнить</span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 mt-0.5 truncate">
                        {it.tradition ? (
                          <TraditionFlowerBadge tradition={it.tradition} size={14} />
                        ) : (
                          <span className="w-2.5 h-2.5 rounded-full bg-[var(--surface-2)] border border-[var(--divider-strong)] shrink-0" />
                        )}
                        <span>{tMeta.label}</span>
                        {mName && <span>· {mName}</span>}
                        {it.pendingRotate > 0 && <span>· {it.pendingRotate}°</span>}
                        <span className="opacity-70">· {formatBytes(it.fileData.size)}</span>
                      </div>
                      {it.isDuplicate && (
                        <div className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded bg-[#FFF8E6] dark:bg-[#3A2D14] text-[#8A6100] dark:text-[#F5C74B] text-[10px] font-semibold">
                          Уже в дневнике — пропущено
                        </div>
                      )}
                    </div>
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                        it.selected ? 'bg-[#D93232] text-white' : 'bg-[var(--surface-2)] text-transparent'
                      }`}
                    >
                      <Check size={14} strokeWidth={3} />
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setMode('menu')}
                className="min-h-[48px] px-4 rounded-xl bg-[var(--surface)] disabled:opacity-45 text-sm font-medium"
              >
                Назад
              </button>
              <button
                type="button"
                onClick={() => void saveBulkEntries()}
                disabled={saving}
                className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#D93232] disabled:opacity-60 text-white text-base font-semibold"
              >
                {saving
                  ? 'Импортирую...'
                  : `Импортировать (${bulkItems.filter((i) => i.selected).length})`}
              </button>
            </div>
          </div>
        )}

        {mode === 'done' && savedSummary && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-[#F0FAF3] dark:bg-[#15281C] border border-[#2E9E5B]/35 space-y-2">
              <div className="flex items-center gap-2 text-[#1B6E3D] dark:text-[#8EE6B0] font-semibold text-base">
                <CheckCircle2 size={20} />
                <span>Сохранено в базу: {savedSummary.savedEntriesCount}</span>
              </div>
              <p className="text-xs text-[var(--text)] leading-relaxed tabular-nums">
                Записано фотографий: {savedSummary.savedPhotosCount} · сжато в IndexedDB:{' '}
                {formatBytes(savedSummary.totalCompressedBytes)}
                {savedSummary.failedCount > 0 ? ` · пропущено: ${savedSummary.failedCount}` : ''}.
              </p>
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setSavedSummary(null);
                  setMode('menu');
                }}
                className="min-h-[48px] px-4 rounded-xl bg-[var(--surface)] text-sm font-medium"
              >
                Добавить ещё
              </button>
              <button
                type="button"
                onClick={() => {
                  setSavedSummary(null);
                  setMode('menu');
                  onOpenJournalFeed();
                  onClose();
                }}
                className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#D93232] text-white text-base font-semibold"
              >
                Открыть в Журнале
              </button>
            </div>
          </div>
        )}
      </div>
      <CustomMasterFormModal
        open={addMasterOpen}
        defaultTradition={tradition}
        onClose={() => setAddMasterOpen(false)}
        onSaved={async (created) => {
          await onMastersChanged?.();
          setMasterIds((prev) => (prev.includes(created.id) ? prev : [...prev, created.id]));
        }}
      />
    </div>
  );
}
