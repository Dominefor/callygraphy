import { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Flag,
  Heart,
  ImagePlus,
  Maximize2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { TRADITION_META, TRADITIONS_ORDER } from '../data/catalog';
import { useMediaRecord } from '../hooks/useMediaUrl';
import type {
  AppSettings,
  ImportLogError,
  JournalEntry,
  MasterProfile,
  MediaRecord,
  PeekTarget,
  PhotoEditState,
  PhotoItem,
  StudioCompareTarget,
  StyleProfile,
  Tradition,
} from '../types/models';
import {
  addImportLog,
  deleteEntry,
  getMaterialOptions,
  saveEntry,
  saveMediaEditStateOnly,
  saveMediaGeometryAtomic,
  updateEntryAndMediaAtomic,
} from '../utils/db';
import {
  formatDetailedError,
  readFileToBufferedSource,
  type BufferedFileData,
} from '../utils/fileInspect';
import {
  bakeGeometryToBlobs,
  compressImageFile,
  createId,
  DEFAULT_EDIT_STATE,
} from '../utils/image';
import { formatDateRu } from '../utils/analytics';
import { TraditionFlowerBadge } from './brand/TraditionFlowerBadge';
import { FrameEditorModal } from './FrameEditorModal';
import { ImageViewerModal } from './ImageViewerModal';
import { MediaThumb } from './MediaThumb';

function geometryStatesEqual(a: PhotoEditState, b: PhotoEditState): boolean {
  if ((a.rotate ?? 0) !== (b.rotate ?? 0)) return false;
  if (JSON.stringify(a.crop ?? null) !== JSON.stringify(b.crop ?? null)) return false;
  if (JSON.stringify(a.perspective ?? null) !== JSON.stringify(b.perspective ?? null)) return false;
  return true;
}

interface EntryDetailModalProps {
  entry: JournalEntry;
  masters: MasterProfile[];
  styles: StyleProfile[];
  settings: AppSettings;
  compareCandidateKey?: string | null;
  onClose: () => void;
  onUpdated: (entry: JournalEntry) => void;
  onDeleted: (entryId: string) => void;
  onPeek: (target: PeekTarget) => void;
  onComparePair: (entryId: string, photoId?: string) => void;
  onSelectForCompare?: (target: StudioCompareTarget) => void;
  onCompareWithReference?: (entryId: string, photoId?: string) => void;
}

export function EntryDetailModal({
  entry,
  masters,
  styles,
  settings,
  compareCandidateKey,
  onClose,
  onUpdated,
  onDeleted,
  onPeek,
  onComparePair,
  onSelectForCompare,
  onCompareWithReference,
}: EntryDetailModalProps) {
  const [photoIdx, setPhotoIdx] = useState(() =>
    Math.max(0, entry.photos.findIndex((p) => p.id === entry.coverPhotoId))
  );
  const [viewMode, setViewMode] = useState<'work' | 'ref' | 'slider'>('work');
  const [splitPos, setSplitPos] = useState(50);
  const [refreshKey, setRefreshKey] = useState(0);
  const [editorOpen, setEditorOpen] = useState(false);
  const [inkUpdating, setInkUpdating] = useState(false);
  const [viewerTarget, setViewerTarget] = useState<{
    mediaId: string;
    title: string;
    subtitle?: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const activePhoto = entry.photos[photoIdx] ?? entry.photos[0];
  const activeMedia = useMediaRecord(activePhoto?.mediaId, refreshKey);
  const materials = getMaterialOptions(settings);
  const meta = TRADITION_META[entry.tradition];
  const visibleMasters = masters.filter((m) => m.tradition === entry.tradition);
  const visibleStyles = styles.filter((s) => s.tradition === entry.tradition);
  const qualityPreset = settings.photoQuality ?? 'sharp';

  const patchEntry = async (patch: Partial<JournalEntry>) => {
    const next: JournalEntry = { ...entry, ...patch, updatedAt: Date.now() };
    await saveEntry(next);
    onUpdated(next);
  };

  const handleToggleCleanInk = async () => {
    if (!activeMedia || inkUpdating) return;
    setInkUpdating(true);
    try {
      const nextState: PhotoEditState = {
        ...DEFAULT_EDIT_STATE,
        ...activeMedia.meta.editState,
        cleanInk: !activeMedia.meta.editState.cleanInk,
      };
      await saveMediaEditStateOnly(activeMedia.id, nextState, entry.id);
      setRefreshKey((k) => k + 1);
    } finally {
      setInkUpdating(false);
    }
  };

  const handleSaveFrameEdit = async (nextState: PhotoEditState) => {
    if (!activeMedia) return;
    const prevState: PhotoEditState = {
      ...DEFAULT_EDIT_STATE,
      ...activeMedia.meta.editState,
    };
    const sameGeometry =
      Boolean(activeMedia.meta.geometryBaked || !activeMedia.originalFullBlob) &&
      geometryStatesEqual(prevState, nextState);

    if (sameGeometry) {
      await saveMediaEditStateOnly(activeMedia.id, nextState, entry.id);
      setRefreshKey((k) => k + 1);
      return;
    }

    const originalFullBlob = activeMedia.originalFullBlob ?? activeMedia.fullBlob;
    const baked = await bakeGeometryToBlobs(originalFullBlob, nextState, qualityPreset);
    await saveMediaGeometryAtomic(
      {
        ...activeMedia,
        originalFullBlob,
        fullBlob: baked.fullBlob,
        thumbBlob: baked.thumbBlob,
        meta: {
          ...activeMedia.meta,
          width: baked.width,
          height: baked.height,
          editState: nextState,
          geometryBaked: true,
        },
      },
      entry.id
    );
    onUpdated({ ...entry, updatedAt: Date.now() });
    setRefreshKey((k) => k + 1);
  };

  const handleUploadReference = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    const file = picked[0];
    if (!file) {
      e.target.value = '';
      setUploadError('Файл образца не был выбран.');
      return;
    }

    setUploadError(null);
    setUploadStatus(`Читаю образец: ${file.name}...`);
    try {
      const buffered = await readFileToBufferedSource(file);
      e.target.value = '';
      setUploadStatus(`Сжимаю образец (${buffered.detectedFormat})...`);
      const compressed = await compressImageFile(buffered, qualityPreset);
      const mediaId = createId('ref');
      const mediaRec: MediaRecord = {
        id: mediaId,
        thumbBlob: compressed.thumbBlob,
        fullBlob: compressed.fullBlob,
        meta: {
          width: compressed.width,
          height: compressed.height,
          editState: { ...DEFAULT_EDIT_STATE },
          mimeType: 'image/jpeg',
        },
      };
      const nextEntry: JournalEntry = {
        ...entry,
        referencePhotoId: mediaId,
        updatedAt: Date.now(),
      };
      await updateEntryAndMediaAtomic(
        nextEntry,
        [mediaRec],
        entry.referencePhotoId ? [entry.referencePhotoId] : []
      );
      await addImportLog({
        id: createId('log'),
        createdAt: Date.now(),
        kind: 'reference',
        totalSelected: 1,
        savedEntries: 1,
        savedPhotos: 1,
        failedCount: 0,
        samples: [{ name: file.name, type: file.type || buffered.inferredMime, size: file.size }],
        errors: [],
      });
      onUpdated(nextEntry);
      setViewMode('ref');
    } catch (err) {
      e.target.value = '';
      const msg = formatDetailedError(err);
      await addImportLog({
        id: createId('log'),
        createdAt: Date.now(),
        kind: 'reference',
        totalSelected: 1,
        savedEntries: 0,
        savedPhotos: 0,
        failedCount: 1,
        samples: [{ name: file.name, type: file.type || 'unknown', size: file.size }],
        errors: [{ fileName: file.name, message: msg }],
      });
      setUploadError(msg);
    } finally {
      setUploadStatus(null);
    }
  };

  const handleAddMorePhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    if (picked.length === 0) {
      e.target.value = '';
      setUploadError('Браузер не передал файлы (0 шт.).');
      return;
    }

    setUploadError(null);
    setUploadStatus(`Получено файлов: ${picked.length}. Читаю...`);

    const bufferedList: BufferedFileData[] = [];
    const errors: ImportLogError[] = [];
    for (let i = 0; i < picked.length; i++) {
      const f = picked[i];
      try {
        bufferedList.push(await readFileToBufferedSource(f));
      } catch (err) {
        errors.push({
          fileName: f.name || `Фото ${i + 1}`,
          message: formatDetailedError(err),
        });
      }
    }
    e.target.value = '';

    const added: PhotoItem[] = [];
    const mediaRecords: MediaRecord[] = [];
    const now = Date.now();

    try {
      for (let i = 0; i < bufferedList.length; i++) {
        const buffered = bufferedList[i];
        setUploadStatus(`Сжатие ${i + 1} из ${bufferedList.length}: ${buffered.name}...`);
        await new Promise((r) => setTimeout(r, 0));
        try {
          const compressed = await compressImageFile(buffered, qualityPreset);
          const mediaId = createId('media');
          mediaRecords.push({
            id: mediaId,
            thumbBlob: compressed.thumbBlob,
            fullBlob: compressed.fullBlob,
            meta: {
              width: compressed.width,
              height: compressed.height,
              editState: { ...DEFAULT_EDIT_STATE },
              mimeType: 'image/jpeg',
            },
          });
          added.push({ id: createId('photo'), mediaId, addedAt: now });
        } catch (err) {
          errors.push({
            fileName: buffered.name || `Фото ${i + 1}`,
            message: formatDetailedError(err),
          });
        }
      }

      if (added.length > 0) {
        setUploadStatus(`Сохраняю в базу (${added.length} шт.)...`);
        const nextPhotos = [...entry.photos, ...added];
        const nextEntry: JournalEntry = {
          ...entry,
          photos: nextPhotos,
          updatedAt: Date.now(),
        };
        await updateEntryAndMediaAtomic(nextEntry, mediaRecords);
        onUpdated(nextEntry);
        setPhotoIdx(nextPhotos.length - 1);
      }

      await addImportLog({
        id: createId('log'),
        createdAt: Date.now(),
        kind: 'extra',
        totalSelected: picked.length,
        savedEntries: added.length > 0 ? 1 : 0,
        savedPhotos: added.length,
        failedCount: errors.length,
        samples: picked.slice(0, 5).map((f) => ({
          name: f.name,
          type: f.type || 'unknown',
          size: f.size,
        })),
        errors,
      });

      if (errors.length > 0) {
        setUploadError(errors[0].message);
      }
    } catch (err) {
      setUploadError(formatDetailedError(err));
    } finally {
      setUploadStatus(null);
    }
  };

  const handleDelete = async () => {
    await deleteEntry(entry.id);
    onDeleted(entry.id);
    onClose();
  };

  const styleObj = styles.find((s) => s.id === entry.styleId);
  const entryMasters = entry.masterIds
    .map((id) => masters.find((m) => m.id === id))
    .filter((x): x is MasterProfile => Boolean(x));

  return (
    <div
      className="fixed inset-0 z-50 bg-[var(--bg)] text-[var(--text)] overflow-y-auto pt-safe pb-nav-safe"
      role="dialog"
      aria-modal="true"
      aria-label={`Запись от ${formatDateRu(entry.date)}`}
    >
      <input
        id="yume-entry-ref-input"
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        className="sr-only"
        onChange={(e) => void handleUploadReference(e)}
      />
      <input
        id="yume-entry-extra-input"
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        multiple
        className="sr-only"
        onChange={(e) => void handleAddMorePhotos(e)}
      />

      {/* Sticky header */}
      <div className="sticky top-0 z-20 flex items-center justify-between gap-2 px-4 py-3 bg-[var(--bg)]/95 backdrop-blur-md border-b border-[var(--divider)]">
        <button
          type="button"
          onClick={onClose}
          className="min-w-[44px] min-h-[44px] rounded-xl bg-[var(--surface)] flex items-center justify-center"
          aria-label="Вернуться в журнал"
        >
          <ChevronLeft size={22} />
        </button>

        <div className="min-w-0 text-center">
          <div className="text-sm font-semibold tabular-nums truncate">
            {formatDateRu(entry.date)}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {meta.label}
            {entry.photos.length > 1 ? ` · лист ${photoIdx + 1} из ${entry.photos.length}` : ''}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void patchEntry({ favorite: !entry.favorite })}
            aria-label={entry.favorite ? 'Убрать из избранного' : 'В избранное'}
            aria-pressed={entry.favorite}
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors ${
              entry.favorite
                ? 'bg-[#FF4D4D] text-white'
                : 'bg-[var(--surface)] text-[var(--text)]'
            }`}
          >
            <Heart size={19} fill={entry.favorite ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            onClick={() => void patchEntry({ needsReview: !entry.needsReview })}
            aria-label={entry.needsReview ? 'Снять отметку «К разбору»' : 'Разобрать на уроке'}
            aria-pressed={entry.needsReview}
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors ${
              entry.needsReview
                ? 'bg-[#F5BC2D] text-[#070102]'
                : 'bg-[var(--surface)] text-[var(--text)]'
            }`}
          >
            <Flag size={18} fill={entry.needsReview ? 'currentColor' : 'none'} />
          </button>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: photo viewer */}
        <div className="lg:col-span-7 space-y-3">
          {uploadStatus && (
            <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-xs font-medium">
              {uploadStatus}
            </div>
          )}
          {uploadError && (
            <div className="p-2.5 rounded-xl bg-[#FFF1F1] dark:bg-[#2C1B1C] text-[#C82E2E] dark:text-[#FF8E8E] text-xs font-medium">
              {uploadError}
            </div>
          )}
          {/* View mode tabs */}
          <div className="flex items-center gap-1 p-1 bg-[var(--surface)] rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('work')}
              className={`flex-1 min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                viewMode === 'work'
                  ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              Моя работа
            </button>
            {entry.referencePhotoId ? (
              <button
                type="button"
                onClick={() => setViewMode('ref')}
                className={`flex-1 min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  viewMode === 'ref'
                    ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                Образец
              </button>
            ) : (
              <label
                htmlFor="yume-entry-ref-input"
                className="flex-1 min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap text-[var(--text-muted)] flex items-center justify-center cursor-pointer"
              >
                + Образец
              </label>
            )}
            {entry.referencePhotoId && (
              <button
                type="button"
                onClick={() => setViewMode('slider')}
                className={`flex-1 min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  viewMode === 'slider'
                    ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                Шторка
              </button>
            )}
          </div>

          {/* Image canvas area */}
          <div className="relative rounded-2xl overflow-hidden bg-[var(--surface)] aspect-[4/5] max-h-[65vh] mx-auto w-full flex items-center justify-center">
            {viewMode === 'work' && activePhoto && (
              <button
                type="button"
                onClick={() =>
                  setViewerTarget({
                    mediaId: activePhoto.mediaId,
                    title: entry.monument || 'Лист каллиграфии',
                    subtitle: `${formatDateRu(entry.date)} · ${meta.label}`,
                  })
                }
                aria-label="Открыть фото на весь экран с масштабированием"
                className="relative w-full h-full cursor-zoom-in"
              >
                <MediaThumb
                  mediaId={activePhoto.mediaId}
                  variant="full"
                  refreshKey={refreshKey}
                  alt={entry.monument || 'Лист каллиграфии'}
                  className="w-full h-full object-contain bg-[var(--surface)]"
                />
                <span
                  className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-lg bg-black/55 text-white flex items-center justify-center backdrop-blur-[2px]"
                  aria-hidden="true"
                >
                  <Maximize2 size={14} />
                </span>
              </button>
            )}

            {viewMode === 'ref' && entry.referencePhotoId && (
              <button
                type="button"
                onClick={() =>
                  setViewerTarget({
                    mediaId: entry.referencePhotoId!,
                    title: entry.monument ? `Образец: ${entry.monument}` : 'Оригинальный образец',
                    subtitle: meta.label,
                  })
                }
                aria-label="Открыть образец на весь экран с масштабированием"
                className="relative w-full h-full cursor-zoom-in"
              >
                <MediaThumb
                  mediaId={entry.referencePhotoId}
                  variant="full"
                  alt="Оригинальный образец"
                  className="w-full h-full object-contain bg-[var(--surface)]"
                />
                <span
                  className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-lg bg-black/55 text-white flex items-center justify-center backdrop-blur-[2px]"
                  aria-hidden="true"
                >
                  <Maximize2 size={14} />
                </span>
              </button>
            )}

            {viewMode === 'slider' && activePhoto && entry.referencePhotoId && (
              <div className="relative w-full h-full select-none">
                <MediaThumb
                  mediaId={entry.referencePhotoId}
                  variant="full"
                  alt="Образец"
                  className="absolute inset-0 w-full h-full object-contain bg-[var(--surface)]"
                />
                <div
                  className="absolute inset-0 overflow-hidden"
                  style={{ clipPath: `inset(0 ${100 - splitPos}% 0 0)` }}
                >
                  <MediaThumb
                    mediaId={activePhoto.mediaId}
                    variant="full"
                    refreshKey={refreshKey}
                    alt="Моя работа"
                    className="w-full h-full object-contain bg-[var(--surface)]"
                  />
                </div>
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-[#FF4D4D] pointer-events-none"
                  style={{ left: `${splitPos}%` }}
                />
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={splitPos}
                  onChange={(e) => setSplitPos(Number(e.target.value))}
                  aria-label="Шторка сравнения работы и образца"
                  className="absolute inset-x-0 bottom-4 mx-auto w-[80%] accent-[#FF4D4D] touch-none"
                />
              </div>
            )}

            {viewMode === 'work' && entry.photos.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Предыдущий лист"
                  onClick={() => setPhotoIdx((i) => (i - 1 + entry.photos.length) % entry.photos.length)}
                  className="absolute left-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/45 text-white flex items-center justify-center"
                >
                  <ChevronLeft size={20} />
                </button>
                <button
                  type="button"
                  aria-label="Следующий лист"
                  onClick={() => setPhotoIdx((i) => (i + 1) % entry.photos.length)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/45 text-white flex items-center justify-center"
                >
                  <ChevronRight size={20} />
                </button>
              </>
            )}
          </div>

          {/* Series thumbnail strip */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {entry.photos.map((p, idx) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPhotoIdx(idx);
                  setViewMode('work');
                }}
                className={`relative w-14 h-16 rounded-xl overflow-hidden shrink-0 border-2 transition-colors ${
                  idx === photoIdx ? 'border-[#FF4D4D]' : 'border-transparent opacity-75'
                }`}
              >
                <MediaThumb
                  mediaId={p.mediaId}
                  alt={`Лист ${idx + 1}`}
                  refreshKey={refreshKey}
                  compactError
                  className="w-full h-full"
                />
                {entry.coverPhotoId === p.id && (
                  <span className="absolute bottom-0.5 inset-x-0.5 z-10 text-[9px] font-semibold text-center bg-black/75 backdrop-blur-[2px] text-white rounded px-1">
                    Обл.
                  </span>
                )}
              </button>
            ))}
            <label
              htmlFor="yume-entry-extra-input"
              className="w-14 h-16 rounded-xl bg-[var(--surface)] border border-dashed border-[var(--divider-strong)] flex flex-col items-center justify-center gap-0.5 text-[var(--text-muted)] shrink-0 cursor-pointer"
              aria-label="Добавить ещё лист в серию"
            >
              <ImagePlus size={18} />
              <span className="text-[10px]">Лист</span>
            </label>
          </div>

          {/* Image actions */}
          <div className="flex flex-wrap gap-2">
            {viewMode === 'work' && activePhoto && (
              <>
                <button
                  type="button"
                  disabled={inkUpdating}
                  onClick={() => void handleToggleCleanInk()}
                  className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 ${
                    activeMedia?.meta.editState.cleanInk
                      ? 'bg-[#F5BC2D] text-[#070102]'
                      : 'bg-[var(--surface)] text-[var(--text)]'
                  }`}
                >
                  <Sparkles size={16} />
                  Чистая тушь
                </button>
                <button
                  type="button"
                  onClick={() => setEditorOpen(true)}
                  className="min-h-[44px] px-3.5 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <SlidersHorizontal size={16} />
                  Поворот и перспектива
                </button>
                {entry.photos.length > 1 && entry.coverPhotoId !== activePhoto.id && (
                  <button
                    type="button"
                    onClick={() => void patchEntry({ coverPhotoId: activePhoto.id })}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs font-medium"
                  >
                    Сделать обложкой
                  </button>
                )}
              </>
            )}
            {entry.referencePhotoId && (
              <label
                htmlFor="yume-entry-ref-input"
                className="min-h-[44px] px-3.5 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs font-medium inline-flex items-center cursor-pointer"
              >
                Заменить образец
              </label>
            )}
            <button
              type="button"
              onClick={() => {
                if (onSelectForCompare && activePhoto) {
                  onSelectForCompare({ entryId: entry.id, photoId: activePhoto.id });
                } else {
                  onComparePair(entry.id, activePhoto?.id);
                }
              }}
              className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold transition-colors ${
                compareCandidateKey === `${entry.id}:${activePhoto?.id ?? ''}`
                  ? 'bg-[#FF4D4D] text-white'
                  : 'bg-[var(--surface)] text-[var(--text)]'
              }`}
            >
              {compareCandidateKey === `${entry.id}:${activePhoto?.id ?? ''}`
                ? 'Выбран А · Снять'
                : compareCandidateKey
                ? 'Сравнить как Б'
                : 'Сравнить в Студии'}
            </button>
            {entry.referencePhotoId && onCompareWithReference && (
              <button
                type="button"
                onClick={() => onCompareWithReference(entry.id, activePhoto?.id)}
                className="min-h-[44px] px-3.5 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs font-medium"
              >
                Сравнить с образцом
              </button>
            )}
          </div>
        </div>

        {/* Right: metadata & notes */}
        <div className="lg:col-span-5 space-y-5">
          <div className="flex items-start gap-3">
            <TraditionFlowerBadge tradition={entry.tradition} size={44} />
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-semibold text-[var(--text)]">
                {entry.monument || 'Лист без названия'}
              </h2>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--text-muted)] mt-1">
                {entryMasters.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onPeek({ type: 'master', id: m.id })}
                    className="text-[var(--dir-accent-text)] font-medium underline decoration-dotted underline-offset-4"
                  >
                    {m.name}
                  </button>
                ))}
                {styleObj && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => onPeek({ type: 'style', id: styleObj.id })}
                      className="text-[var(--text)] font-medium underline decoration-dotted underline-offset-4"
                    >
                      {styleObj.name}
                    </button>
                  </>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setEditingMeta((v) => !v)}
              className="min-h-[40px] px-3 rounded-xl bg-[var(--surface)] text-xs font-medium shrink-0"
            >
              {editingMeta ? 'Готово' : 'Изменить'}
            </button>
          </div>

          {editingMeta ? (
            <div className="p-4 rounded-2xl bg-[var(--surface)] space-y-3">
              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-muted)]">Дата</span>
                <input
                  type="date"
                  value={entry.date}
                  onChange={(e) => void patchEntry({ date: e.target.value, dateUncertain: false })}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-sm tabular-nums"
                />
              </label>

              <div className="space-y-1">
                <span className="text-xs text-[var(--text-muted)]">Традиция</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {TRADITIONS_ORDER.map((t: Tradition) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => void patchEntry({ tradition: t, masterIds: [], styleId: '' })}
                      style={
                        entry.tradition === t
                          ? { backgroundColor: TRADITION_META[t].color, color: '#070102' }
                          : undefined
                      }
                      className={`min-h-[40px] rounded-xl text-xs font-semibold ${
                        entry.tradition === t ? '' : 'bg-[var(--bg)] text-[var(--text-muted)]'
                      }`}
                    >
                      {TRADITION_META[t].label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-muted)]">Памятник / иероглиф</span>
                <input
                  type="text"
                  value={entry.monument}
                  onChange={(e) => void patchEntry({ monument: e.target.value })}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-sm"
                />
              </label>

              <div className="space-y-1">
                <span className="text-xs text-[var(--text-muted)]">Мастера</span>
                <div className="flex flex-wrap gap-1.5">
                  {visibleMasters.map((m) => {
                    const active = entry.masterIds.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          void patchEntry({
                            masterIds: active
                              ? entry.masterIds.filter((id) => id !== m.id)
                              : [...entry.masterIds, m.id],
                          })
                        }
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-medium ${
                          active ? 'bg-[var(--text)] text-[var(--bg)]' : 'bg-[var(--bg)] text-[var(--text)]'
                        }`}
                      >
                        {m.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-xs text-[var(--text-muted)]">Стиль</span>
                <div className="flex flex-wrap gap-1.5">
                  {visibleStyles.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => void patchEntry({ styleId: entry.styleId === s.id ? '' : s.id })}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-medium ${
                        entry.styleId === s.id
                          ? 'bg-[var(--text)] text-[var(--bg)]'
                          : 'bg-[var(--bg)] text-[var(--text)]'
                      }`}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <select
                  value={entry.materials.paper ?? ''}
                  onChange={(e) =>
                    void patchEntry({ materials: { ...entry.materials, paper: e.target.value || undefined } })
                  }
                  className="min-h-[40px] px-2 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs"
                >
                  <option value="">Бумага</option>
                  {materials.paper.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
                <select
                  value={entry.materials.brush ?? ''}
                  onChange={(e) =>
                    void patchEntry({ materials: { ...entry.materials, brush: e.target.value || undefined } })
                  }
                  className="min-h-[40px] px-2 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs"
                >
                  <option value="">Кисть</option>
                  {materials.brush.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
                <select
                  value={entry.materials.ink ?? ''}
                  onChange={(e) =>
                    void patchEntry({ materials: { ...entry.materials, ink: e.target.value || undefined } })
                  }
                  className="min-h-[40px] px-2 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs"
                >
                  <option value="">Тушь</option>
                  {materials.ink.map((ik) => (
                    <option key={ik} value={ik}>{ik}</option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="text-sm text-[var(--text-muted)] space-y-2">
              {(entry.materials.paper || entry.materials.brush || entry.materials.ink) && (
                <div>
                  <span className="text-xs font-semibold text-[var(--text)]">Материалы: </span>
                  {[entry.materials.paper, entry.materials.brush, entry.materials.ink]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
              {entry.dateUncertain && (
                <p className="text-xs">
                  Дата взята из метаданных файла — при необходимости нажмите «Изменить», чтобы уточнить.
                </p>
              )}
            </div>
          )}

          {/* Lesson notes */}
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[var(--text-muted)]">
              Заметка урока и выводы
            </span>
            <textarea
              rows={4}
              defaultValue={entry.note}
              onBlur={(e) => {
                if (e.target.value !== entry.note) {
                  void patchEntry({ note: e.target.value });
                }
              }}
              placeholder="Запишите замечание учителя, что удалось и что проверить на следующем занятии..."
              className="w-full p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] text-sm text-[var(--text)] leading-relaxed resize-y"
            />
          </label>

          {/* Delete */}
          <div className="pt-3 border-t border-[var(--divider)]">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-[#C82E2E] dark:text-[#FF8E8E] inline-flex items-center gap-2 hover:bg-[var(--surface)]"
              >
                <Trash2 size={16} />
                Удалить запись
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="min-h-[44px] px-4 rounded-xl bg-[#C82E2E] text-white text-sm font-semibold"
                >
                  Точно удалить
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--surface)] text-sm font-medium"
                >
                  Отмена
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {editorOpen && activeMedia && (
        <FrameEditorModal
          media={activeMedia}
          onSave={handleSaveFrameEdit}
          onClose={() => setEditorOpen(false)}
        />
      )}

      {viewerTarget && (
        <ImageViewerModal
          mediaId={viewerTarget.mediaId}
          refreshKey={refreshKey}
          title={viewerTarget.title}
          subtitle={viewerTarget.subtitle}
          onClose={() => setViewerTarget(null)}
        />
      )}
    </div>
  );
}
