import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, Check, FolderInput, Images, Square, X } from 'lucide-react';
import { TRADITION_META, TRADITIONS_ORDER } from '../data/catalog';
import type {
  AddEntryPrefill,
  AppSettings,
  ImportLogError,
  JournalEntry,
  MasterProfile,
  MediaRecord,
  PhotoItem,
  StyleProfile,
  Tradition,
} from '../types/models';
import {
  addImportLog,
  getMaterialOptions,
  saveEntryAndMediaAtomic,
} from '../utils/db';
import { readPhotoDate, todayYMD } from '../utils/exif';
import {
  compressImageFile,
  createId,
  DEFAULT_EDIT_STATE,
} from '../utils/image';
import { formatBytes, formatDateRu } from '../utils/analytics';
import { TraditionFlowerBadge } from './brand/TraditionFlowerBadge';

export interface AddEntryResultSummary {
  entries: JournalEntry[];
  savedPhotos: number;
  failedCount: number;
  cancelled: boolean;
  errors: ImportLogError[];
}

interface AddEntrySheetProps {
  open: boolean;
  masters: MasterProfile[];
  styles: StyleProfile[];
  settings: AppSettings;
  prefill?: AddEntryPrefill | null;
  onClose: () => void;
  onCreated: (summary: AddEntryResultSummary) => void;
}

interface BulkDraftItem {
  id: string;
  file: File;
  previewUrl: string;
  date: string;
  uncertain: boolean;
  source: 'exif' | 'lastModified' | 'today';
  selected: boolean;
  tradition: Tradition;
  masterId: string;
  styleId: string;
}

interface ImportProgressState {
  current: number;
  total: number;
  saved: number;
  errors: number;
  currentName: string;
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
  onClose,
  onCreated,
}: AddEntrySheetProps) {
  const [mode, setMode] = useState<'menu' | 'single' | 'bulk'>('menu');
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<ImportProgressState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedDetails, setFailedDetails] = useState<ImportLogError[]>([]);

  // Single / series draft state
  const [files, setFiles] = useState<File[]>([]);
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

  // Bulk import draft state
  const [bulkItems, setBulkItems] = useState<BulkDraftItem[]>([]);
  const [batchTradition, setBatchTradition] = useState<Tradition>('china');
  const [batchMasterId, setBatchMasterId] = useState('');
  const [batchStyleId, setBatchStyleId] = useState('');

  const cameraRef = useRef<HTMLInputElement | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const bulkRef = useRef<HTMLInputElement | null>(null);
  const cancelRequestedRef = useRef(false);

  useEffect(() => {
    if (open && prefill) {
      setTradition(prefill.tradition);
      setMasterIds(prefill.masterId ? [prefill.masterId] : []);
      setStyleId(prefill.styleId ?? '');
      setMonument(prefill.monument ?? '');
      setPrefillRefPath(prefill.referenceAssetPath);
      setPrefillRefTitle(prefill.referenceWorkTitle);
      setBatchTradition(prefill.tradition);
      setBatchMasterId(prefill.masterId ?? '');
      setBatchStyleId(prefill.styleId ?? '');
    }
  }, [open, prefill]);

  if (!open) return null;

  const materials = getMaterialOptions(settings);
  const visibleMasters = masters.filter((m) => m.tradition === tradition);
  const visibleStyles = styles.filter((s) => s.tradition === tradition);
  const batchMasters = masters.filter((m) => m.tradition === batchTradition);
  const batchStyles = styles.filter((s) => s.tradition === batchTradition);

  const resetAndClose = () => {
    if (saving) return;
    previews.forEach((u) => URL.revokeObjectURL(u));
    bulkItems.forEach((it) => URL.revokeObjectURL(it.previewUrl));
    setPreviews([]);
    setFiles([]);
    setBulkItems([]);
    setMode('menu');
    setErrorMsg(null);
    setFailedDetails([]);
    setProgress(null);
    setMasterIds([]);
    setStyleId('');
    setMonument('');
    setNote('');
    setPrefillRefPath(undefined);
    setPrefillRefTitle(undefined);
    onClose();
  };

  const handlePickSingle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    // КРИТИЧНО для iOS Safari: копируем FileList ДО сброса e.target.value
    const picked = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (picked.length === 0) return;

    setErrorMsg(null);
    setFailedDetails([]);
    setFiles(picked);
    previews.forEach((u) => URL.revokeObjectURL(u));
    setPreviews(picked.map((f) => URL.createObjectURL(f)));
    const exif = await readPhotoDate(picked[0]);
    setDate(exif.date);
    setDateUncertain(exif.uncertain);
    setMode('single');
  };

  const handlePickBulk = async (e: React.ChangeEvent<HTMLInputElement>) => {
    // КРИТИЧНО для iOS Safari: копируем FileList ДО сброса e.target.value
    const picked = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (picked.length === 0) return;

    setErrorMsg(null);
    setFailedDetails([]);
    const items: BulkDraftItem[] = [];
    for (const file of picked) {
      const exif = await readPhotoDate(file);
      items.push({
        id: createId('blk'),
        file,
        previewUrl: URL.createObjectURL(file),
        date: exif.date,
        uncertain: exif.uncertain,
        source: exif.source,
        selected: true,
        tradition: settings.defaultTraditions[0] ?? 'china',
        masterId: '',
        styleId: '',
      });
    }
    items.sort((a, b) => a.date.localeCompare(b.date));
    setBulkItems(items);
    setMode('bulk');
  };

  const saveSingleEntry = async () => {
    if (files.length === 0) {
      setErrorMsg('Выберите хотя бы одну фотографию.');
      return;
    }

    cancelRequestedRef.current = false;
    setSaving(true);
    setErrorMsg(null);
    setFailedDetails([]);

    const total = files.length;
    const photos: PhotoItem[] = [];
    const mediaRecords: MediaRecord[] = [];
    const errors: ImportLogError[] = [];
    const samples = files.slice(0, 5).map((f) => ({
      name: f.name || 'photo.jpg',
      type: f.type || 'unknown',
      size: f.size,
    }));

    let savedPhotos = 0;

    try {
      const now = Date.now();
      for (let i = 0; i < files.length; i++) {
        if (cancelRequestedRef.current) break;
        const f = files[i];
        setProgress({
          current: i + 1,
          total,
          saved: savedPhotos,
          errors: errors.length,
          currentName: f.name || `Фото ${i + 1}`,
        });
        await yieldUiFrame();

        try {
          const compressed = await compressImageFile(f);
          const mediaId = createId('media');
          const exif = await readPhotoDate(f);
          mediaRecords.push({
            id: mediaId,
            thumbBlob: compressed.thumbBlob,
            fullBlob: compressed.fullBlob,
            meta: {
              width: compressed.width,
              height: compressed.height,
              originalExifDate: exif.source === 'exif' ? exif.date : undefined,
              dateUncertain: exif.uncertain,
              editState: { ...DEFAULT_EDIT_STATE },
              mimeType: 'image/jpeg',
            },
          });
          photos.push({ id: createId('photo'), mediaId, addedAt: now });
          savedPhotos++;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Не удалось обработать изображение';
          errors.push({ fileName: f.name || `Фото ${i + 1}`, message: msg });
        }

        setProgress({
          current: i + 1,
          total,
          saved: savedPhotos,
          errors: errors.length,
          currentName: f.name || `Фото ${i + 1}`,
        });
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
            ? 'Сохранение остановлено до сохранения фотографий.'
            : errors[0]?.message || 'Не удалось сжать ни одну фотографию.'
        );
        return;
      }

      // Если открыто через «Копировать этот памятник», подготавливаем образец ДО транзакции IndexedDB
      let referencePhotoId: string | undefined;
      if (prefillRefPath) {
        try {
          const resp = await fetch(prefillRefPath);
          if (resp.ok && resp.headers.get('content-type')?.startsWith('image/')) {
            const refBlob = await resp.blob();
            const refFile = new File([refBlob], 'reference.jpg', {
              type: refBlob.type || 'image/jpeg',
            });
            const refCompressed = await compressImageFile(refFile);
            referencePhotoId = createId('ref');
            mediaRecords.push({
              id: referencePhotoId,
              thumbBlob: refCompressed.thumbBlob,
              fullBlob: refCompressed.fullBlob,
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

      // Атомарная короткая запись entry + media и контрольное чтение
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

      onCreated({
        entries: [entry],
        savedPhotos: photos.length,
        failedCount: errors.length,
        cancelled: cancelRequestedRef.current,
        errors,
      });

      setSaving(false);
      previews.forEach((u) => URL.revokeObjectURL(u));
      setPreviews([]);
      setFiles([]);
      setMode('menu');
      setErrorMsg(null);
      setFailedDetails([]);
      setProgress(null);
      setMasterIds([]);
      setStyleId('');
      setMonument('');
      setNote('');
      setPrefillRefPath(undefined);
      setPrefillRefTitle(undefined);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка записи в хранилище IndexedDB';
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
      name: it.file.name || 'photo.jpg',
      type: it.file.type || 'unknown',
      size: it.file.size,
    }));
    const errors: ImportLogError[] = [];
    const created: JournalEntry[] = [];
    let processedCount = 0;
    let savedPhotosCount = 0;

    try {
      // Группируем по дате + традиции + мастеру + стилю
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
            currentName: it.file.name || `Фото ${processedCount}`,
          });
          await yieldUiFrame();

          try {
            const compressed = await compressImageFile(it.file);
            const mediaId = createId('media');
            mediaRecords.push({
              id: mediaId,
              thumbBlob: compressed.thumbBlob,
              fullBlob: compressed.fullBlob,
              meta: {
                width: compressed.width,
                height: compressed.height,
                originalExifDate: it.source === 'exif' ? it.date : undefined,
                dateUncertain: it.uncertain,
                editState: { ...DEFAULT_EDIT_STATE },
                mimeType: 'image/jpeg',
              },
            });
            photos.push({ id: createId('photo'), mediaId, addedAt: now });
            savedPhotosCount++;
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Ошибка сжатия фото';
            errors.push({ fileName: it.file.name || `Фото ${processedCount}`, message: msg });
          }

          setProgress({
            current: processedCount,
            total,
            saved: savedPhotosCount,
            errors: errors.length,
            currentName: it.file.name || `Фото ${processedCount}`,
          });
        }

        // Сохраняем группу атомарно только если есть хотя бы 1 успешно сжатое фото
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
            const msg = err instanceof Error ? err.message : 'Ошибка записи группы в IndexedDB';
            errors.push({ fileName: `Группа ${first.date}`, message: msg });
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
        setSaving(false);
        bulkItems.forEach((it) => URL.revokeObjectURL(it.previewUrl));
        setBulkItems([]);
        setMode('menu');
        setErrorMsg(null);
        setFailedDetails([]);
        setProgress(null);
        onClose();
      } else {
        setFailedDetails(errors);
        setErrorMsg(
          cancelRequestedRef.current
            ? 'Импорт остановлен до сохранения записей.'
            : errors[0]?.message || 'Не удалось импортировать выбранные файлы.'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Неизвестная ошибка при импорте архива';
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={resetAndClose}
      role="dialog"
      aria-modal="true"
      aria-label="Добавить занятие"
    >
      {/* Hidden file inputs: capture ТОЛЬКО на камере, НИКОГДА на галерее и архиве */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => void handlePickSingle(e)}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => void handlePickSingle(e)}
      />
      <input
        ref={bulkRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => void handlePickBulk(e)}
      />

      <div
        className="w-full sm:max-w-xl max-h-[90vh] overflow-y-auto bg-[var(--bg)] text-[var(--text)] rounded-t-3xl sm:rounded-3xl border border-[var(--divider)] p-5 pb-nav-safe sheet-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 bg-[var(--surface-2)] rounded-full mx-auto mb-4 sm:hidden" />

        <div className="flex items-center justify-between gap-3 mb-5">
          <h2 className="text-xl font-semibold">
            {mode === 'menu'
              ? 'Добавить практику'
              : mode === 'single'
              ? 'Новая запись'
              : 'Массовый импорт архива'}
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
              Текущий файл: {progress.currentName}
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

        {prefillRefTitle && (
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
            <button
              type="button"
              onClick={() => cameraRef.current?.click()}
              className="w-full min-h-[72px] p-4 rounded-2xl bg-[#FF4D4D] text-white flex items-center gap-4 text-left active:scale-[0.99] transition-transform"
            >
              <span className="w-11 h-11 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <Camera size={22} />
              </span>
              <div>
                <div className="text-base font-semibold">Сфотографировать занятие</div>
                <div className="text-xs text-white/90 mt-0.5">
                  Сжатие и быстрое сохранение в 1 тап
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => galleryRef.current?.click()}
              className="w-full min-h-[72px] p-4 rounded-2xl bg-[var(--surface)] text-[var(--text)] flex items-center gap-4 text-left hover:bg-[var(--surface-2)] transition-colors"
            >
              <span className="w-11 h-11 rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center shrink-0">
                <Images size={22} className="text-[var(--yume-red-text)]" />
              </span>
              <div>
                <div className="text-base font-semibold">Выбрать из галереи</div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">
                  1 фото или серия листов в одну запись · дата EXIF
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => bulkRef.current?.click()}
              className="w-full min-h-[72px] p-4 rounded-2xl bg-[var(--surface)] text-[var(--text)] flex items-center gap-4 text-left hover:bg-[var(--surface-2)] transition-colors"
            >
              <span className="w-11 h-11 rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center shrink-0">
                <FolderInput size={22} className="text-[var(--yume-red-text)]" />
              </span>
              <div>
                <div className="text-base font-semibold">Массовый импорт архива</div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">
                  Десятки старых фото → поштучное сжатие → группировка по датам
                </div>
              </div>
            </button>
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
                    {formatBytes(files[idx]?.size ?? 0)}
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
                className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#FF4D4D] disabled:opacity-60 text-white text-base font-semibold"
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
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={batchTradition}
                  onChange={(e) => {
                    setBatchTradition(e.target.value as Tradition);
                    setBatchMasterId('');
                    setBatchStyleId('');
                  }}
                  className="min-h-[44px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs text-[var(--text)]"
                >
                  {TRADITIONS_ORDER.map((t) => (
                    <option key={t} value={t}>
                      {TRADITION_META[t].label}
                    </option>
                  ))}
                </select>
                <select
                  value={batchMasterId}
                  onChange={(e) => setBatchMasterId(e.target.value)}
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
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={applyBatchTags}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[var(--text)] text-[var(--bg)] text-xs font-semibold"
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
                  className="min-h-[40px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-medium"
                >
                  {bulkItems.every((i) => i.selected) ? 'Снять все' : 'Выбрать все'}
                </button>
              </div>
            </div>

            <div className="space-y-2 max-h-[38vh] overflow-y-auto pr-1">
              {bulkItems.map((it) => {
                const mName = masters.find((m) => m.id === it.masterId)?.name;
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
                    <img
                      src={it.previewUrl}
                      alt={it.file.name}
                      className="w-12 h-14 rounded-lg object-cover shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium tabular-nums truncate">
                        {formatDateRu(it.date)}
                        {it.uncertain && (
                          <span className="text-xs text-[var(--text-muted)]"> · можно уточнить</span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 mt-0.5 truncate">
                        <TraditionFlowerBadge tradition={it.tradition} size={14} />
                        <span>{TRADITION_META[it.tradition].label}</span>
                        {mName && <span>· {mName}</span>}
                        <span className="opacity-70">· {formatBytes(it.file.size)}</span>
                      </div>
                    </div>
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                        it.selected ? 'bg-[#FF4D4D] text-white' : 'bg-[var(--surface-2)] text-transparent'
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
                className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#FF4D4D] disabled:opacity-60 text-white text-base font-semibold"
              >
                {saving
                  ? 'Импортирую...'
                  : `Импортировать (${bulkItems.filter((i) => i.selected).length})`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
