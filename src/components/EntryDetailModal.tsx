import { useEffect, useRef, useState } from 'react';
import {
  ArrowRightToLine,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Flag,
  Heart,
  ImagePlus,
  Link2,
  Maximize2,
  MoreHorizontal,
  NotebookPen,
  Pencil,
  Plus,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { getTraditionMetaOrNull, TRADITION_META, TRADITIONS_ORDER } from '../data/catalog';
import { useBackStackEntry } from '../hooks/useBackStack';
import { useEdgeSwipeBack } from '../hooks/useEdgeSwipeBack';
import { useMediaRecord } from '../hooks/useMediaUrl';
import { triggerHaptic } from '../utils/haptics';
import type {
  AppSettings,
  ImportLogError,
  JournalEntry,
  LessonNote,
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
  getMedia,
  saveEntry,
  saveMediaGeometryAtomic,
  savePhotoEditStateOnEntry,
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
import { mediaFieldToBlob, mediaFieldToBuffer } from '../utils/mediaStorage';
import { rotateMedia90 } from '../utils/rotateMedia';
import { formatDateRu } from '../utils/analytics';
import {
  appendNoteTextToEntryNote,
  formatNoteTime,
  getLessonNotesForEntry,
} from '../utils/lessonNotes';
import { TraditionFlowerBadge } from './brand/TraditionFlowerBadge';
import { FrameEditorModal } from './FrameEditorModal';
import { ImageViewerModal } from './ImageViewerModal';
import { MediaThumb } from './MediaThumb';

type ToneMode = 'original' | 'autoPaper' | 'cleanInk';

function getToneMode(edit?: Partial<PhotoEditState> | null): ToneMode {
  if (edit?.cleanInk) return 'cleanInk';
  if (edit?.autoPaper) return 'autoPaper';
  return 'original';
}

function geometryStatesEqual(a: PhotoEditState, b: PhotoEditState): boolean {
  if ((a.rotate ?? 0) !== (b.rotate ?? 0)) return false;
  if (Math.abs((a.tiltDeg ?? 0) - (b.tiltDeg ?? 0)) > 0.05) return false;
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
  hasPrevEntry?: boolean;
  hasNextEntry?: boolean;
  onNavigateEntry?: (dir: 'prev' | 'next') => void;
  onClose: () => void;
  onUpdated: (entry: JournalEntry) => void;
  onDeleted: (entryId: string) => void;
  onRequestDelete?: (entryId: string) => void;
  onPeek: (target: PeekTarget) => void;
  onComparePair: (entryId: string, photoId?: string) => void;
  onSelectForCompare?: (target: StudioCompareTarget) => void;
  onCompareWithReference?: (entryId: string, photoId?: string) => void;
  lessonNotes?: LessonNote[];
  onAddLessonNote?: (dateKey: string) => void;
  onEditLessonNote?: (note: LessonNote) => void;
  onUpdateLessonNote?: (note: LessonNote) => Promise<void> | void;
  onDeleteLessonNote?: (note: LessonNote) => void;
}

export function EntryDetailModal({
  entry,
  masters,
  styles,
  settings,
  compareCandidateKey,
  hasPrevEntry = false,
  hasNextEntry = false,
  onNavigateEntry,
  onClose,
  onUpdated,
  onDeleted,
  onRequestDelete,
  onPeek,
  onComparePair,
  onSelectForCompare,
  onCompareWithReference,
  onMarkedNeedsReview,
  lessonNotes = [],
  onAddLessonNote,
  onEditLessonNote,
  onUpdateLessonNote,
  onDeleteLessonNote,
}: EntryDetailModalProps & { onMarkedNeedsReview?: () => void }) {
  const [photoIdx, setPhotoIdx] = useState(() =>
    Math.max(0, entry.photos.findIndex((p) => p.id === entry.coverPhotoId))
  );
  const [viewMode, setViewMode] = useState<'work' | 'ref' | 'slider'>('work');
  const [splitPos, setSplitPos] = useState(50);
  const [refreshKey, setRefreshKey] = useState(0);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorOpenSeq, setEditorOpenSeq] = useState(0);
  const [toneUpdating, setToneUpdating] = useState(false);
  const [rotating, setRotating] = useState(false);
  const rotateQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [viewerTarget, setViewerTarget] = useState<{
    mediaId: string;
    title: string;
    subtitle?: string;
    overrideEditState?: Partial<PhotoEditState>;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState(entry.note);
  const [lessonNotesExpanded, setLessonNotesExpanded] = useState(() =>
    getLessonNotesForEntry(lessonNotes, entry).length > 0
  );
  const [openNoteMenuId, setOpenNoteMenuId] = useState<string | null>(null);
  const [movingNoteId, setMovingNoteId] = useState<string | null>(null);

  useEffect(() => {
    setNoteDraft(entry.note);
  }, [entry.id, entry.note]);

  const panelRef = useRef<HTMLDivElement | null>(null);
  useBackStackEntry(true, onClose);
  useEdgeSwipeBack({
    enabled: !editorOpen && !viewerTarget,
    onBack: onClose,
    panelRef,
  });

  const entrySwipeRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  useEffect(() => {
    if (editorOpen || viewerTarget || !onNavigateEntry) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowLeft' && hasPrevEntry) {
        triggerHaptic(6);
        onNavigateEntry('prev');
      } else if (e.key === 'ArrowRight' && hasNextEntry) {
        triggerHaptic(6);
        onNavigateEntry('next');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editorOpen, viewerTarget, onNavigateEntry, hasPrevEntry, hasNextEntry]);

  const activePhoto = entry.photos[photoIdx] ?? entry.photos[0];
  const activeMedia = useMediaRecord(activePhoto?.mediaId, refreshKey);
  const materials = getMaterialOptions(settings);
  const meta = getTraditionMetaOrNull(entry.tradition);
  const visibleMasters =
    entry.tradition === null
      ? masters
      : masters.filter((m) => m.tradition === entry.tradition);
  const visibleStyles =
    entry.tradition === null
      ? styles
      : styles.filter((s) => s.tradition === entry.tradition);
  const qualityPreset = settings.photoQuality ?? 'sharp';

  const mergedActiveEdit: PhotoEditState = {
    ...DEFAULT_EDIT_STATE,
    ...(activeMedia?.meta.editState ?? {}),
    ...(activePhoto?.editState ?? {}),
  };
  const currentToneMode = getToneMode(mergedActiveEdit);

  const patchEntry = async (patch: Partial<JournalEntry>) => {
    const next: JournalEntry = { ...entry, ...patch, updatedAt: Date.now() };
    await saveEntry(next);
    onUpdated(next);
  };

  /**
   * Неразрушающее переключение «Оригинал | Авто-бумага | Чистая тушь».
   * Пишет СТРОГО в таблицу entries (editState на PhotoItem), НЕ трогает objectStore('media').
   */
  const handleSelectToneMode = async (nextMode: ToneMode) => {
    if (!activePhoto || toneUpdating) return;
    setToneUpdating(true);
    setUploadError(null);
    try {
      const nextState: PhotoEditState = {
        ...mergedActiveEdit,
        cleanInk: nextMode === 'cleanInk',
        autoPaper: nextMode === 'autoPaper',
      };
      const updated = await savePhotoEditStateOnEntry(
        entry.id,
        activePhoto.id,
        activePhoto.mediaId,
        nextState
      );
      onUpdated(updated);
    } catch (err) {
      setUploadError(formatDetailedError(err));
    } finally {
      setToneUpdating(false);
    }
  };

  /**
   * Мгновенный поворот на ±90° с сериализованной очередью промисов (без гонок при быстрых тапах).
   * Хранит результат строго в ArrayBuffer.
   */
  const handleQuickRotate = (delta: -90 | 90) => {
    if (!activePhoto) return;
    const mediaId = activePhoto.mediaId;
    const photoId = activePhoto.id;
    setUploadError(null);
    setRotating(true);

    rotateQueueRef.current = rotateQueueRef.current
      .then(async () => {
        const res = await rotateMedia90(mediaId, delta, {
          qualityPreset,
          entryId: entry.id,
          photoEditState: activePhoto.editState,
        });

        onUpdated({
          ...entry,
          updatedAt: Date.now(),
          photos: entry.photos.map((p) =>
            p.id === photoId
              ? { ...p, editState: { ...(p.editState ?? {}), rotate: res.rotate } }
              : p
          ),
        });
        setRefreshKey((k) => k + 1);
      })
      .catch((err) => {
        setUploadError(formatDetailedError(err));
      })
      .finally(() => {
        setRotating(false);
      });
  };

  const handleSaveFrameEdit = async (nextState: PhotoEditState) => {
    if (!activeMedia || !activePhoto) return;
    const prevState: PhotoEditState = {
      ...DEFAULT_EDIT_STATE,
      ...activeMedia.meta.editState,
      ...(activePhoto.editState ?? {}),
    };
    const hasOriginal = Boolean(activeMedia.originalFullBuffer || activeMedia.originalFullBlob);
    const sameGeometry =
      Boolean(activeMedia.meta.geometryBaked || !hasOriginal) &&
      geometryStatesEqual(prevState, nextState);

    if (sameGeometry) {
      // Strictly never touch media store for non-destructive tone/filter edits
      const updated = await savePhotoEditStateOnEntry(
        entry.id,
        activePhoto.id,
        activePhoto.mediaId,
        nextState
      );
      onUpdated(updated);
      return;
    }

    const sourceRaw =
      activeMedia.originalFullBuffer ??
      activeMedia.originalFullBlob ??
      activeMedia.fullBuffer ??
      activeMedia.fullBlob;
    const sourceBlob = mediaFieldToBlob(sourceRaw, activeMedia.meta.mimeType || 'image/jpeg');
    if (!sourceBlob) {
      throw new Error('Исходный файл изображения недоступен');
    }

    const baked = await bakeGeometryToBlobs(sourceBlob, nextState, qualityPreset);
    const [fullBuffer, thumbBuffer, originalFullBuffer] = await Promise.all([
      baked.fullBlob.arrayBuffer(),
      baked.thumbBlob.arrayBuffer(),
      mediaFieldToBuffer(sourceRaw),
    ]);

    await saveMediaGeometryAtomic(
      {
        id: activeMedia.id,
        fullBuffer,
        thumbBuffer,
        originalFullBuffer,
        meta: {
          ...activeMedia.meta,
          width: baked.width,
          height: baked.height,
          editState: nextState,
          geometryBaked: true,
        },
      },
      entry.id,
      nextState
    );
    onUpdated({
      ...entry,
      updatedAt: Date.now(),
      photos: entry.photos.map((p) =>
        p.id === activePhoto.id ? { ...p, editState: { ...nextState } } : p
      ),
    });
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
      const [fullBuffer, thumbBuffer] = await Promise.all([
        compressed.fullBlob.arrayBuffer(),
        compressed.thumbBlob.arrayBuffer(),
      ]);
      const mediaId = createId('ref');
      const mediaRec: MediaRecord = {
        id: mediaId,
        thumbBuffer,
        fullBuffer,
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
          const [fullBuffer, thumbBuffer] = await Promise.all([
            compressed.fullBlob.arrayBuffer(),
            compressed.thumbBlob.arrayBuffer(),
          ]);
          const mediaId = createId('media');
          mediaRecords.push({
            id: mediaId,
            thumbBuffer,
            fullBuffer,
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
    if (onRequestDelete) {
      onRequestDelete(entry.id);
      onClose();
      return;
    }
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
      ref={panelRef}
      className="fixed inset-0 z-50 bg-[var(--bg)] text-[var(--text)] overflow-y-auto pt-safe pb-nav-safe shadow-2xl"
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
      <div
        data-swipe-back-header="true"
        className="sticky top-0 z-20 flex items-center justify-between gap-2 px-4 py-3 bg-[var(--bg)]/95 backdrop-blur-md border-b border-[var(--divider)]"
      >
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
            onClick={() => {
              triggerHaptic(8);
              void patchEntry({ favorite: !entry.favorite });
            }}
            aria-label={entry.favorite ? 'Убрать из избранного' : 'В избранное'}
            aria-pressed={entry.favorite}
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors ${
              entry.favorite
                ? 'bg-[#D93232] text-white'
                : 'bg-[var(--surface)] text-[var(--text)]'
            }`}
          >
            <Heart size={19} fill={entry.favorite ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              const nextReview = !entry.needsReview;
              void patchEntry({ needsReview: nextReview });
              if (nextReview && onMarkedNeedsReview) {
                onMarkedNeedsReview();
              }
            }}
            aria-label={entry.needsReview ? 'Снять отметку «На урок»' : 'Отметить «На урок»'}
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
            <div className="p-2.5 rounded-xl bg-[#FFF1F1] dark:bg-[#2C1B1C] text-[#C82E2E] dark:text-[#FF8E8E] text-xs font-medium break-words">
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

          {/* Image canvas area (supports left/right swipe between adjacent entries) */}
          <div
            className="relative rounded-2xl overflow-hidden bg-[var(--surface)] aspect-[4/5] max-h-[65vh] mx-auto w-full flex items-center justify-center"
            onTouchStart={(e) => {
              if (viewMode === 'slider' || editorOpen || viewerTarget) return;
              if (e.touches.length !== 1) return;
              const t = e.touches[0];
              // Leave the left 64px edge free for useEdgeSwipeBack
              if (t.clientX <= 64) return;
              entrySwipeRef.current = { x: t.clientX, y: t.clientY, active: true };
            }}
            onTouchEnd={(e) => {
              if (!entrySwipeRef.current.active) return;
              entrySwipeRef.current.active = false;
              if (e.changedTouches.length !== 1) return;
              const t = e.changedTouches[0];
              const dx = t.clientX - entrySwipeRef.current.x;
              const dy = t.clientY - entrySwipeRef.current.y;
              if (Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx) * 0.7) return;

              if (dx < 0) {
                // Swipe left -> next photo or next entry at edge
                if (entry.photos.length > 1 && photoIdx < entry.photos.length - 1) {
                  triggerHaptic(6);
                  setPhotoIdx((i) => i + 1);
                } else if (hasNextEntry && onNavigateEntry) {
                  triggerHaptic(8);
                  onNavigateEntry('next');
                }
              } else {
                // Swipe right -> prev photo or prev entry at edge
                if (entry.photos.length > 1 && photoIdx > 0) {
                  triggerHaptic(6);
                  setPhotoIdx((i) => i - 1);
                } else if (hasPrevEntry && onNavigateEntry) {
                  triggerHaptic(8);
                  onNavigateEntry('prev');
                }
              }
            }}
          >
            {viewMode === 'work' && activePhoto && (
              <button
                type="button"
                onClick={() =>
                  setViewerTarget({
                    mediaId: activePhoto.mediaId,
                    title: entry.monument || 'Лист каллиграфии',
                    subtitle: `${formatDateRu(entry.date)} · ${meta.label}`,
                    overrideEditState: activePhoto.editState,
                  })
                }
                aria-label="Открыть фото на весь экран с масштабированием"
                className="relative w-full h-full cursor-zoom-in"
              >
                <MediaThumb
                  mediaId={activePhoto.mediaId}
                  variant="full"
                  refreshKey={refreshKey}
                  overrideEditState={activePhoto.editState}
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
                    overrideEditState={activePhoto.editState}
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
                  overrideEditState={p.editState}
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

          {/* Instant 1-tap Rotate + 3-mode Non-destructive Tone Switcher */}
          {viewMode === 'work' && activePhoto && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--surface)] border border-[var(--divider)]">
                {(
                  [
                    { id: 'original', label: 'Оригинал' },
                    { id: 'autoPaper', label: 'Авто-бумага' },
                    { id: 'cleanInk', label: 'Чистая тушь' },
                  ] as Array<{ id: ToneMode; label: string }>
                ).map((modeBtn) => {
                  const active = currentToneMode === modeBtn.id;
                  return (
                    <button
                      key={modeBtn.id}
                      type="button"
                      disabled={toneUpdating}
                      aria-pressed={active}
                      onClick={() => void handleSelectToneMode(modeBtn.id)}
                      className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap disabled:opacity-60 ${
                        active
                          ? modeBtn.id === 'cleanInk'
                            ? 'bg-[#070102] text-white dark:bg-[#D93232] dark:text-white shadow-sm'
                            : 'bg-[#D93232] text-white shadow-sm'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {modeBtn.id === 'cleanInk' && <Sparkles size={13} />}
                      {modeBtn.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={rotating}
                  onClick={() => handleQuickRotate(-90)}
                  aria-label="Повернуть влево на 90°"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-[var(--text)] flex items-center justify-center disabled:opacity-50"
                >
                  <RotateCcw size={18} />
                </button>
                <button
                  type="button"
                  disabled={rotating}
                  onClick={() => handleQuickRotate(90)}
                  aria-label="Повернуть вправо на 90°"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-[var(--text)] flex items-center justify-center disabled:opacity-50"
                >
                  <RotateCw size={18} />
                </button>
              </div>
            </div>
          )}

          {/* Secondary image actions */}
          <div className="flex flex-wrap gap-2">
            {viewMode === 'work' && activePhoto && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setEditorOpenSeq((n) => n + 1);
                    setEditorOpen(true);
                  }}
                  className="min-h-[44px] px-3.5 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <SlidersHorizontal size={16} />
                  Наклон и перспектива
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
                  ? 'bg-[#D93232] text-white'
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
            {entry.tradition ? (
              <TraditionFlowerBadge tradition={entry.tradition} size={44} />
            ) : (
              <div className="w-11 h-11 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] flex items-center justify-center shrink-0">
                <span className="text-lg font-serif text-[var(--text)]">書</span>
              </div>
            )}
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-semibold text-[var(--text)]">
                {entry.monument || 'Лист без названия'}
              </h2>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--text-muted)] mt-1">
                {entry.tradition === null && (
                  <span className="px-2 py-0.5 rounded-md bg-[var(--surface)] border border-[var(--divider)] text-[11px] font-medium text-[var(--text)]">
                    Без традиции
                  </span>
                )}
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
                <div className="grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() => void patchEntry({ tradition: null })}
                    className={`min-h-[40px] rounded-xl text-[11px] font-semibold ${
                      entry.tradition === null
                        ? 'bg-[#070102] text-white dark:bg-white dark:text-[#070102]'
                        : 'bg-[var(--bg)] text-[var(--text-muted)]'
                    }`}
                  >
                    Без стр.
                  </button>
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
                            tradition: entry.tradition ?? m.tradition,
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

          {/* Auto-linked Lesson Notes (non-destructive, never overwrites entry.note) */}
          {(() => {
            const linkedLessonNotes = getLessonNotesForEntry(lessonNotes, entry);
            if (linkedLessonNotes.length === 0 && !onAddLessonNote) return null;
            return (
              <div
                data-testid="entry-lesson-notes-block"
                className="rounded-2xl bg-[#FCF8F1] dark:bg-[#23201C] border border-[#E5DACB] dark:border-white/[0.14] overflow-hidden"
              >
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setLessonNotesExpanded((v) => !v)}
                    aria-expanded={lessonNotesExpanded}
                    className="flex items-center gap-2 text-left min-w-0 flex-1"
                  >
                    <NotebookPen size={15} className="text-[var(--yume-red-text)] shrink-0" />
                    <span className="text-xs font-semibold text-[#1D1816] dark:text-[#F4EFEF] truncate tabular-nums">
                      Заметки с занятия ({linkedLessonNotes.length})
                    </span>
                    {lessonNotesExpanded ? (
                      <ChevronUp size={15} className="text-[var(--text-muted)] shrink-0" />
                    ) : (
                      <ChevronDown size={15} className="text-[var(--text-muted)] shrink-0" />
                    )}
                  </button>
                  {onAddLessonNote && (
                    <button
                      type="button"
                      onClick={() => onAddLessonNote(entry.date)}
                      data-testid="entry-add-lesson-note-btn"
                      className="min-h-[30px] px-2.5 rounded-lg bg-white dark:bg-white/10 border border-[#E5DACB] dark:border-white/15 text-[11px] font-semibold text-[#1D1816] dark:text-[#F4EFEF] inline-flex items-center gap-1 shrink-0"
                    >
                      <Plus size={12} />
                      Добавить
                    </button>
                  )}
                </div>

                {lessonNotesExpanded && (
                  <div className="px-3.5 pb-3.5 space-y-2 border-t border-[#E5DACB]/70 dark:border-white/[0.08] pt-2.5">
                    {linkedLessonNotes.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)]">
                        К этой дате пока нет заметок с занятия.
                      </p>
                    ) : (
                      linkedLessonNotes.map((ln) => {
                        const isManualLink =
                          ln.date !== entry.date && Boolean(ln.linkedEntryIds?.includes(entry.id));
                        const menuOpen = openNoteMenuId === ln.id;
                        const isMoving = movingNoteId === ln.id;
                        return (
                          <div
                            key={ln.id}
                            data-testid="entry-lesson-note-item"
                            className="p-2.5 rounded-xl bg-white/80 dark:bg-black/25 border border-[#E5DACB]/80 dark:border-white/10 space-y-1.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                                <span className="text-[11px] font-semibold tabular-nums text-[var(--text-muted)]">
                                  {formatNoteTime(ln.createdAt)}
                                </span>
                                {ln.date !== entry.date && (
                                  <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                                    · {ln.date}
                                  </span>
                                )}
                                {ln.tags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="px-1.5 py-0.5 rounded bg-[var(--surface)] text-[10px] font-medium text-[var(--text)]"
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                              <button
                                type="button"
                                onClick={() => setOpenNoteMenuId(menuOpen ? null : ln.id)}
                                aria-label="Действия с заметкой"
                                className="w-7 h-7 rounded-lg bg-[var(--surface)] flex items-center justify-center shrink-0"
                              >
                                <MoreHorizontal size={14} />
                              </button>
                            </div>
                            <p className="text-xs sm:text-[13px] text-[#1D1816] dark:text-[#F4EFEF] leading-relaxed whitespace-pre-wrap break-words">
                              {ln.text}
                            </p>

                            {menuOpen && (
                              <div className="pt-1.5 border-t border-[var(--divider)] flex flex-wrap gap-1.5">
                                {onEditLessonNote && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenNoteMenuId(null);
                                      onEditLessonNote(ln);
                                    }}
                                    className="min-h-[30px] px-2 rounded-lg bg-[var(--surface)] text-[11px] font-medium inline-flex items-center gap-1"
                                  >
                                    <Pencil size={11} />
                                    Редактировать
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    const appended = appendNoteTextToEntryNote(noteDraft, ln);
                                    setNoteDraft(appended);
                                    setOpenNoteMenuId(null);
                                    void patchEntry({ note: appended });
                                  }}
                                  data-testid="entry-lesson-note-append-btn"
                                  className="min-h-[30px] px-2 rounded-lg bg-[var(--surface)] text-[11px] font-medium inline-flex items-center gap-1"
                                >
                                  <ArrowRightToLine size={11} />
                                  Перенести в описание записи
                                </button>
                                {onUpdateLessonNote && isManualLink && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenNoteMenuId(null);
                                      const nextLinks = (ln.linkedEntryIds ?? []).filter(
                                        (id) => id !== entry.id
                                      );
                                      void onUpdateLessonNote({
                                        ...ln,
                                        updatedAt: Date.now(),
                                        linkedEntryIds: nextLinks.length > 0 ? nextLinks : undefined,
                                      });
                                    }}
                                    className="min-h-[30px] px-2 rounded-lg bg-[var(--surface)] text-[11px] font-medium inline-flex items-center gap-1"
                                  >
                                    <Link2 size={11} />
                                    Отвязать
                                  </button>
                                )}
                                {onUpdateLessonNote && (
                                  <button
                                    type="button"
                                    onClick={() => setMovingNoteId(isMoving ? null : ln.id)}
                                    className="min-h-[30px] px-2 rounded-lg bg-[var(--surface)] text-[11px] font-medium inline-flex items-center gap-1"
                                  >
                                    <Link2 size={11} />
                                    К другой дате
                                  </button>
                                )}
                                {onDeleteLessonNote && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenNoteMenuId(null);
                                      onDeleteLessonNote(ln);
                                    }}
                                    className="min-h-[30px] px-2 rounded-lg bg-[var(--surface)] text-[11px] font-medium text-[#C82E2E] dark:text-[#FF8E8E] inline-flex items-center gap-1"
                                  >
                                    <Trash2 size={11} />
                                    Удалить
                                  </button>
                                )}
                              </div>
                            )}

                            {isMoving && onUpdateLessonNote && (
                              <div className="pt-1.5 flex items-center gap-2">
                                <input
                                  type="date"
                                  defaultValue={ln.date}
                                  aria-label="Новая дата заметки"
                                  onChange={(e) => {
                                    if (!e.target.value) return;
                                    setMovingNoteId(null);
                                    setOpenNoteMenuId(null);
                                    void onUpdateLessonNote({
                                      ...ln,
                                      date: e.target.value,
                                      updatedAt: Date.now(),
                                    });
                                  }}
                                  className="min-h-[32px] px-2 rounded-lg bg-[var(--bg)] border border-[var(--divider)] text-xs tabular-nums"
                                />
                                <button
                                  type="button"
                                  onClick={() => setMovingNoteId(null)}
                                  className="min-h-[32px] px-2 rounded-lg bg-[var(--surface)] text-xs"
                                >
                                  Отмена
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Lesson notes */}
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[var(--text-muted)]">
              Заметка урока и выводы
            </span>
            <textarea
              rows={4}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              onBlur={() => {
                if (noteDraft !== entry.note) {
                  void patchEntry({ note: noteDraft });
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
          key={`${entry.id}:${activePhoto?.id ?? activeMedia.id}:${editorOpenSeq}`}
          media={activeMedia}
          initialEditOverride={activePhoto?.editState}
          onSave={handleSaveFrameEdit}
          onClose={() => setEditorOpen(false)}
        />
      )}

      {viewerTarget && (
        <ImageViewerModal
          mediaId={viewerTarget.mediaId}
          overrideEditState={viewerTarget.overrideEditState}
          refreshKey={refreshKey}
          title={viewerTarget.title}
          subtitle={viewerTarget.subtitle}
          onClose={() => setViewerTarget(null)}
        />
      )}
    </div>
  );
}

