import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  Brush,
  ChevronRight,
  Columns2,
  Quote,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { TRADITION_META } from '../data/catalog';
import { getAssetById, getMasterAsset, type ReferenceAsset } from '../data/referenceAssets';
import type { AddEntryPrefill, MasterProfile, StyleProfile } from '../types/models';
import { saveCustomMaster, saveMedia } from '../utils/db';
import { formatDetailedError, readFileToBufferedSource } from '../utils/fileInspect';
import { compressImageFile, createId, DEFAULT_EDIT_STATE } from '../utils/image';
import { TraditionFlowerBadge } from './brand/TraditionFlowerBadge';
import { ReferenceImage, WorkLightboxModal } from './ReferenceImage';
import { StrokeOrderPlayer } from './StrokeOrderPlayer';
import { MasterStrokeSection } from './MasterStrokeSection';
import { MasterComparator } from './MasterComparator';
import { useBackStackEntry } from '../hooks/useBackStack';
import { useEdgeSwipeBack } from '../hooks/useEdgeSwipeBack';
import { GlossaryTermText } from './GlossaryTermText';
import { MASTER_LINEAGE } from '../utils/referenceLinks';
import { triggerHaptic } from '../utils/haptics';

type AlbumTab = 'bio' | 'diff' | 'principles' | 'works';

interface MasterDetailModalProps {
  master: MasterProfile;
  allMasters: MasterProfile[];
  styles: StyleProfile[];
  readerFontSize?: 14 | 16 | 18;
  onChangeReaderFontSize?: (size: 14 | 16 | 18) => void;
  isMasterBookmarked?: boolean;
  onToggleMasterBookmark?: () => void;
  bookmarkedWorkIds?: string[];
  onToggleWorkBookmark?: (workId: string) => void;
  onClose: () => void;
  onViewMasterProgress: (masterId: string) => void;
  onOpenMasterInStudio: (masterId: string) => void;
  onCopyWork?: (prefill: AddEntryPrefill) => void;
  onMasterUpdated?: () => void;
  onSelectOtherMaster?: (masterId: string) => void;
}

const TAB_ITEMS: Array<{ id: AlbumTab; label: string }> = [
  { id: 'bio', label: 'Биография' },
  { id: 'diff', label: 'Отличия' },
  { id: 'principles', label: 'Принципы' },
  { id: 'works', label: 'Шедевры' },
];

/**
 * Полноэкранный / высокий альбом-карточка мастера с 4 вкладками:
 * Биография · Отличия · Принципы и высказывания · Шедевры.
 */
export function MasterDetailModal({
  master,
  allMasters,
  styles,
  readerFontSize = 16,
  onChangeReaderFontSize,
  isMasterBookmarked = false,
  onToggleMasterBookmark,
  bookmarkedWorkIds = [],
  onToggleWorkBookmark,
  onClose,
  onViewMasterProgress,
  onOpenMasterInStudio,
  onCopyWork,
  onMasterUpdated,
  onSelectOtherMaster,
}: MasterDetailModalProps) {
  const [tab, setTab] = useState<AlbumTab>('bio');
  const proseClass =
    readerFontSize === 14
      ? 'text-[14px] leading-[1.65]'
      : readerFontSize === 18
      ? 'text-[18px] leading-[1.65]'
      : 'text-[16px] leading-[1.65]';
  const stepFontSize = (dir: -1 | 1) => {
    const sizes: Array<14 | 16 | 18> = [14, 16, 18];
    const idx = sizes.indexOf(readerFontSize);
    const next = sizes[Math.max(0, Math.min(2, (idx === -1 ? 1 : idx) + dir))];
    if (next !== readerFontSize) {
      triggerHaptic(6);
      onChangeReaderFontSize?.(next);
    }
  };
  const [uploading, setUploading] = useState(false);
  const [localPhotoId, setLocalPhotoId] = useState<string | undefined>(master.referencePhotoId);
  const [lightboxAsset, setLightboxAsset] = useState<{
    asset: ReferenceAsset;
    title: string;
    subtitle: string;
    prefill?: AddEntryPrefill;
  } | null>(null);
  const [compareIdx, setCompareIdx] = useState(0);
  const [activeStrokePractice, setActiveStrokePractice] = useState<{
    workId: string;
    char: string;
  } | null>(null);

  const [uploadError, setUploadError] = useState<string | null>(null);

  const meta = TRADITION_META[master.tradition];
  const portraitAsset = getMasterAsset(master.id);
  const effectivePhotoId = localPhotoId ?? master.referencePhotoId;

  const comparisons = master.comparisons ?? [];

  const panelRef = useRef<HTMLDivElement | null>(null);
  useEdgeSwipeBack({
    enabled: !lightboxAsset && !uploading,
    onBack: onClose,
    panelRef,
  });
  useBackStackEntry(!lightboxAsset, onClose);

  useEffect(() => {
    if (lightboxAsset) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxAsset, onClose]);
  const activeComparison = comparisons[compareIdx] ?? comparisons[0];
  const otherMasterObj = activeComparison
    ? allMasters.find((m) => m.id === activeComparison.otherMasterId)
    : undefined;

  const handleUploadPortrait = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = Array.from(e.target.files ?? [])[0];
    if (!file) {
      e.target.value = '';
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      const buffered = await readFileToBufferedSource(file);
      e.target.value = '';
      const compressed = await compressImageFile(buffered);
      const mediaId = createId('mref');
      const [thumbBuffer, fullBuffer] = await Promise.all([
        compressed.thumbBlob.arrayBuffer(),
        compressed.fullBlob.arrayBuffer(),
      ]);
      await saveMedia({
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
      // Сохраняем запись мастера в store `masters` (переопределение / пользовательское фото)
      await saveCustomMaster({ ...master, referencePhotoId: mediaId });
      setLocalPhotoId(mediaId);
      onMasterUpdated?.();
    } catch (err) {
      e.target.value = '';
      setUploadError(formatDetailedError(err));
    } finally {
      setUploading(false);
    }
  };

  const handleCopyWork = (workTitle: string, styleId: string, asset?: ReferenceAsset) => {
    const prefill: AddEntryPrefill = {
      tradition: master.tradition,
      masterId: master.id,
      styleId: styleId || master.recommendedStyles[0] || '',
      monument: workTitle,
      referenceAssetPath: asset?.commonsFile ? asset.localPath : undefined,
      referenceWorkTitle: workTitle,
    };
    onClose();
    onCopyWork?.(prefill);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 pt-safe sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Альбом мастера: ${master.name}`}
    >
      <input
        id="yume-master-photo-input"
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        disabled={uploading}
        className="sr-only"
        onChange={(e) => void handleUploadPortrait(e)}
      />

      <div
        ref={panelRef}
        className="w-full sm:max-w-2xl max-h-[90dvh] flex flex-col bg-[var(--bg)] text-[var(--text)] rounded-t-3xl sm:rounded-3xl border border-[var(--divider)] overflow-hidden sheet-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Шапка альбома с фирменной полосой направления (без смешения цветов!) */}
        <div
          data-swipe-back-header="true"
          className="px-4 sm:px-6 pt-4 pb-3 border-b border-[var(--divider)] shrink-0"
          style={{ backgroundColor: 'var(--bg)' }}
        >
          <div className="w-10 h-1 bg-[var(--surface-2)] rounded-full mx-auto mb-3 sm:hidden" />

          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <TraditionFlowerBadge tradition={master.tradition} size={36} />
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <span
                  className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold leading-tight shrink-0"
                  style={{ backgroundColor: meta.color, color: '#070102' }}
                >
                  {meta.label}
                </span>
                <span className="text-xs text-[var(--text-muted)] leading-snug">
                  {master.era}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onToggleMasterBookmark && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(8);
                    onToggleMasterBookmark();
                  }}
                  aria-pressed={isMasterBookmarked}
                  aria-label={isMasterBookmarked ? 'Убрать из закладок' : 'Добавить в закладки'}
                  className={`min-w-[40px] min-h-[40px] rounded-xl border flex items-center justify-center transition-colors ${
                    isMasterBookmarked
                      ? 'bg-[#D93232] border-[#FF4D4D] text-white'
                      : 'bg-[var(--surface)] border-[var(--divider)] text-[var(--text)]'
                  }`}
                >
                  <Bookmark size={17} fill={isMasterBookmarked ? 'currentColor' : 'none'} />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть альбом"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-[var(--surface)] flex items-center justify-center shrink-0"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          <h2 className="text-xl sm:text-2xl font-semibold mt-2 leading-snug break-words">
            {master.name}{' '}
            <span className="font-medium text-[var(--text-muted)] text-base" lang={meta.lang}>
              {master.nativeName}
            </span>
          </h2>

          {/* 4 вкладки альбома */}
          <div
            className="mt-3 grid grid-cols-4 gap-1 p-1 rounded-2xl bg-[var(--surface)]"
            role="tablist"
            aria-label="Разделы альбома мастера"
          >
            {TAB_ITEMS.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(item.id)}
                  className={`min-h-[38px] px-1 rounded-xl text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap truncate ${
                    active
                      ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Прокручиваемое тело вкладки */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 pb-page-safe sm:pb-6 space-y-4 thin-scroll">
          {onChangeReaderFontSize && (
            <div className="flex items-center justify-end">
              <div
                className="inline-flex items-center rounded-xl bg-[var(--surface)] border border-[var(--divider)] p-0.5"
                role="group"
                aria-label="Размер текста"
              >
                <button
                  type="button"
                  onClick={() => stepFontSize(-1)}
                  disabled={readerFontSize === 14}
                  aria-label="Уменьшить шрифт"
                  className="w-8 h-7 rounded-lg text-[11px] font-bold text-[var(--text)] disabled:opacity-35 hover:bg-[var(--bg)]"
                >
                  A−
                </button>
                <button
                  type="button"
                  onClick={() => stepFontSize(1)}
                  disabled={readerFontSize === 18}
                  aria-label="Увеличить шрифт"
                  className="w-8 h-7 rounded-lg text-[11px] font-bold text-[var(--text)] disabled:opacity-35 hover:bg-[var(--bg)]"
                >
                  A+
                </button>
              </div>
            </div>
          )}

          {tab === 'bio' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row gap-4 items-start">
                <div className="w-full sm:w-44 h-52 sm:h-56 shrink-0">
                  <ReferenceImage
                    asset={portraitAsset}
                    userMediaId={effectivePhotoId}
                    fallbackGlyph={master.nativeName.slice(0, 1)}
                    fallbackTradition={master.tradition}
                    fallbackTitle={master.name}
                    size="portrait"
                    uploadInputId="yume-master-photo-input"
                    onOpenLightbox={
                      portraitAsset && !effectivePhotoId
                        ? () =>
                            setLightboxAsset({
                              asset: portraitAsset,
                              title: master.name,
                              subtitle: portraitAsset.caption,
                            })
                        : undefined
                    }
                  />
                </div>
                <div className="flex-1 min-w-0 space-y-2.5">
                  <p className={`${proseClass} text-[var(--text)]`}>
                    <GlossaryTermText text={master.summary} />
                  </p>
                  {master.yearsNote && (
                    <div className="p-2.5 rounded-xl bg-[var(--surface)] text-xs text-[var(--text-muted)] leading-relaxed">
                      {master.yearsNote}
                    </div>
                  )}
                  <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                    {effectivePhotoId
                      ? 'Показан ваш загруженный локальный портрет (хранится в IndexedDB).'
                      : portraitAsset?.caption ?? 'Изображение не загружено — показана музейная карточка.'}
                  </p>
                  {uploadError && (
                    <p className="text-[11px] text-[#C82E2E] dark:text-[#FF8E8E] font-medium">
                      {uploadError}
                    </p>
                  )}
                  <label
                    htmlFor="yume-master-photo-input"
                    className={`min-h-[42px] px-3.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-2)] border border-[var(--divider)] text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                      uploading ? 'opacity-50 pointer-events-none' : ''
                    }`}
                  >
                    <Upload size={14} />
                    {uploading ? 'Сохраняю...' : 'Загрузить свой портрет'}
                  </label>
                </div>
              </div>

              {master.biography && master.biography.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-[var(--text-muted)] flex items-center gap-1.5">
                    <BookOpen size={14} />
                    Исторический контекст
                  </h3>
                  {master.biography.map((para, idx) => (
                    <p key={idx} className={`${proseClass} text-[var(--text)]`}>
                      <GlossaryTermText text={para} />
                    </p>
                  ))}
                </div>
              )}

              {master.milestones && master.milestones.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[var(--text-muted)]">Ключевые вехи</h3>
                  <div className="space-y-2">
                    {master.milestones.map((ms, idx) => (
                      <div
                        key={idx}
                        className="flex gap-3 p-3 rounded-2xl bg-[var(--surface)] items-start"
                      >
                        <span
                          className="text-xs font-semibold px-2 py-0.5 rounded-md shrink-0 whitespace-nowrap"
                          style={{ backgroundColor: meta.color, color: '#070102' }}
                        >
                          {ms.label}
                        </span>
                        <span className="text-sm text-[var(--text)] leading-snug">{ms.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(() => {
                const lineage = MASTER_LINEAGE[master.id];
                if (
                  !lineage ||
                  (lineage.precursors.length === 0 && lineage.followers.length === 0)
                ) {
                  return null;
                }
                const renderChips = (items: typeof lineage.precursors) => (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {items.map((link) => {
                      const target = allMasters.find((m) => m.id === link.id);
                      if (!target) return null;
                      return (
                        <button
                          key={link.id}
                          type="button"
                          onClick={() => {
                            triggerHaptic(8);
                            onSelectOtherMaster?.(target.id);
                          }}
                          className="w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] hover:border-[#FF4D4D] text-left transition-colors"
                        >
                          <span className="flex items-start gap-2.5 min-w-0 flex-1">
                            <span className="mt-0.5 shrink-0">
                              <TraditionFlowerBadge tradition={target.tradition} size={20} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-xs font-semibold text-[var(--text)] leading-snug">
                                {target.name}
                              </span>
                              {link.note && (
                                <span className="block text-[11px] text-[var(--text-muted)] leading-snug mt-0.5 whitespace-normal break-words">
                                  {link.note}
                                </span>
                              )}
                            </span>
                          </span>
                          <ChevronRight
                            size={15}
                            className="text-[var(--text-muted)] shrink-0"
                            aria-hidden="true"
                          />
                        </button>
                      );
                    })}
                  </div>
                );
                return (
                  <section
                    className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] space-y-3"
                    data-testid="master-lineage-block"
                  >
                    <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                      Художественные связи (кто повлиял)
                    </h3>
                    {lineage.precursors.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                          Предшественники и ориентиры
                        </div>
                        {renderChips(lineage.precursors)}
                      </div>
                    )}
                    {lineage.followers.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                          Последователи и влияние
                        </div>
                        {renderChips(lineage.followers)}
                      </div>
                    )}
                  </section>
                );
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onViewMasterProgress(master.id);
                  }}
                  className="min-h-[46px] px-4 rounded-xl bg-[#D93232] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
                >
                  Смотреть мой прогресс
                  <ArrowRight size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenMasterInStudio(master.id);
                  }}
                  className="min-h-[46px] px-4 rounded-xl bg-[var(--surface)] text-[var(--text)] text-sm font-semibold"
                >
                  Коллаж в Студии
                </button>
              </div>
            </div>
          )}

          {tab === 'diff' && (
            <div className="space-y-5">
              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold">Чем отличается от других мастеров</h3>
                {master.differences && master.differences.length > 0 ? (
                  <div className="space-y-2">
                    {master.differences.map((d, i) => (
                      <div key={i} className="p-3.5 rounded-2xl bg-[var(--surface)] space-y-1">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: meta.color }}
                            aria-hidden="true"
                          />
                          <div className="text-sm font-semibold">{d.label}</div>
                        </div>
                        <p className={`${proseClass} text-[var(--text-muted)] pl-4`}>
                          <GlossaryTermText text={d.detail} />
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {master.features.map((f, i) => (
                      <li key={i} className="p-3 rounded-xl bg-[var(--surface)]">
                        {f}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {master.commonMistakes && master.commonMistakes.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Частые ошибки учеников</h3>
                  <ul className="space-y-2">
                    {master.commonMistakes.map((mistake, i) => (
                      <li
                        key={i}
                        className="p-3 rounded-2xl bg-[#FFF5F5] dark:bg-[#2C1A1B] border border-[#FF4D4D]/25 text-xs sm:text-sm text-[var(--text)] leading-relaxed flex gap-2.5 items-start"
                      >
                        <span className="text-[#C82E2E] dark:text-[#FF8E8E] font-semibold shrink-0 tabular-nums">
                          {i + 1}.
                        </span>
                        <span>{mistake}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {master.whatItDevelops && master.whatItDevelops.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Что особенно развивает</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {master.whatItDevelops.map((item, i) => (
                      <div
                        key={i}
                        className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] text-xs sm:text-sm text-[var(--text)] leading-snug flex items-start gap-2"
                      >
                        <span
                          className="w-2 h-2 rounded-full mt-1.5 shrink-0"
                          style={{ backgroundColor: meta.color }}
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {comparisons.length > 0 && activeComparison && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h3 className="text-sm font-semibold flex items-center gap-1.5">
                      <Columns2 size={16} />
                      Сравнить с...
                    </h3>
                    {comparisons.length > 1 && (
                      <div className="flex gap-1.5">
                        {comparisons.map((c, idx) => {
                          const targetName =
                            allMasters.find((m) => m.id === c.otherMasterId)?.name ?? 'Мастер';
                          const shortName = targetName.split(' ')[0];
                          return (
                            <button
                              key={c.otherMasterId}
                              type="button"
                              onClick={() => setCompareIdx(idx)}
                              className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold ${
                                compareIdx === idx
                                  ? 'bg-[var(--text)] text-[var(--bg)]'
                                  : 'bg-[var(--surface)] text-[var(--text-muted)]'
                              }`}
                            >
                              {shortName}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="rounded-2xl border border-[var(--divider)] overflow-hidden">
                    <div className="px-3.5 py-2 bg-[var(--surface)] text-xs font-semibold text-[var(--text-muted)]">
                      Ось сравнения: {activeComparison.axis}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[var(--divider)]">
                      <div className="p-3.5 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <TraditionFlowerBadge tradition={master.tradition} size={20} />
                          <span className="text-xs font-semibold">{master.name}</span>
                        </div>
                        <p className="text-xs sm:text-sm text-[var(--text)] leading-relaxed">
                          {activeComparison.thisMaster}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <TraditionFlowerBadge
                              tradition={otherMasterObj?.tradition ?? master.tradition}
                              size={20}
                            />
                            <span className="text-xs font-semibold truncate">
                              {otherMasterObj?.name ?? 'Другой мастер'}
                            </span>
                          </div>
                          {otherMasterObj && onSelectOtherMaster && (
                            <button
                              type="button"
                              onClick={() => onSelectOtherMaster(otherMasterObj.id)}
                              className="text-[11px] font-semibold text-[#C82E2E] dark:text-[#FF8E8E] shrink-0"
                            >
                              Открыть
                            </button>
                          )}
                        </div>
                        <p className="text-xs sm:text-sm text-[var(--text)] leading-relaxed">
                          {activeComparison.otherMaster}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Характер штрихов, метафоры и 5 живых SVG-иллюстраций мастера */}
              <MasterStrokeSection masterId={master.id} tradition={master.tradition} />

              {/* Интерактивный мини-сравнитель штрихов: Мастер А vs Мастер Б */}
              <MasterComparator
                masters={allMasters}
                initialLeftId={master.id}
                initialRightId={activeComparison?.otherMasterId}
                compact
              />
            </div>
          )}

          {tab === 'principles' && (
            <div className="space-y-3.5">
              <div className="text-xs text-[var(--text-muted)] leading-relaxed">
                Только проверенные формулировки: документально известные цитаты, методические
                принципы школы и народные предания подписаны раздельно.
              </div>

              {(master.principles ?? []).length > 0 ? (
                (master.principles ?? []).map((p, idx) => {
                  const badgeLabel =
                    p.kind === 'quote'
                      ? 'Известная цитата'
                      : p.kind === 'principle'
                      ? 'Принцип школы'
                      : 'Предание / традиция';
                  return (
                    <article
                      key={idx}
                      className="p-4 rounded-2xl bg-[var(--surface)] border-l-4 space-y-2"
                      style={{ borderLeftColor: meta.color }}
                    >
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
                        {p.kind === 'quote' ? <Quote size={13} /> : <Sparkles size={13} />}
                        <span>{badgeLabel}</span>
                      </div>

                      {p.originalText && (
                        <div
                          className="text-lg font-medium leading-snug text-[var(--text)]"
                          lang={meta.lang}
                          style={{
                            fontFamily:
                              "'Noto Serif TC', 'Songti TC', 'Hiragino Mincho ProN', serif",
                          }}
                        >
                          {p.originalText}
                        </div>
                      )}

                      <p className={`${proseClass} text-[var(--text)]`}>
                        <GlossaryTermText text={p.text} />
                      </p>
                      <div className="text-xs text-[var(--text-muted)]">Источник: {p.source}</div>
                      {p.note && (
                        <div className="text-[11px] text-[var(--text-muted)] pt-1 border-t border-[var(--divider)] leading-snug">
                          Примечание: {p.note}
                        </div>
                      )}
                    </article>
                  );
                })
              ) : (
                <div className="p-4 rounded-2xl bg-[var(--surface)] text-sm text-[var(--text-muted)]">
                  Для этого мастера вы можете добавить собственные выписки в заметках к записям.
                </div>
              )}
            </div>
          )}

          {tab === 'works' && (
            <div className="space-y-4">
              {master.works && master.works.length > 0 ? (
                master.works.map((work) => {
                  const asset = getAssetById(work.assetId);
                  const styleObj = styles.find((s) => s.id === work.styleId);
                  return (
                    <article
                      key={work.id}
                      className="rounded-2xl border border-[var(--divider)] bg-[var(--bg)] overflow-hidden"
                    >
                      <div className="h-44 sm:h-52 w-full">
                        <ReferenceImage
                          asset={asset}
                          fallbackGlyph={work.nativeTitle.slice(0, 1)}
                          fallbackTradition={master.tradition}
                          fallbackTitle={work.title}
                          size="work"
                          className="rounded-none border-0 border-b border-[var(--divider)]"
                          onOpenLightbox={
                            asset
                              ? () =>
                                  setLightboxAsset({
                                    asset,
                                    title: work.title,
                                    subtitle: `${work.year} · ${work.museum}`,
                                    prefill: {
                                      tradition: master.tradition,
                                      masterId: master.id,
                                      styleId: work.styleId,
                                      monument: work.title,
                                      referenceAssetPath: asset.commonsFile ? asset.localPath : undefined,
                                      referenceWorkTitle: work.title,
                                    },
                                  })
                              : undefined
                          }
                        />
                      </div>

                      <div className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="text-base font-semibold leading-snug">{work.title}</h3>
                            <div className="text-xs text-[var(--text-muted)] mt-0.5">
                              <span lang={meta.lang}>{work.nativeTitle}</span> · {work.year}
                              {styleObj ? ` · ${styleObj.name}` : ''}
                            </div>
                          </div>
                          {onToggleWorkBookmark && (
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic(8);
                                onToggleWorkBookmark(work.id);
                              }}
                              aria-pressed={bookmarkedWorkIds.includes(work.id)}
                              aria-label={
                                bookmarkedWorkIds.includes(work.id)
                                  ? `Убрать ${work.title} из закладок`
                                  : `Добавить ${work.title} в закладки`
                              }
                              className={`min-w-[36px] min-h-[36px] rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                                bookmarkedWorkIds.includes(work.id)
                                  ? 'bg-[#D93232] border-[#FF4D4D] text-white'
                                  : 'bg-[var(--surface)] border-[var(--divider)] text-[var(--text-muted)]'
                              }`}
                            >
                              <Bookmark
                                size={15}
                                fill={bookmarkedWorkIds.includes(work.id) ? 'currentColor' : 'none'}
                              />
                            </button>
                          )}
                        </div>

                        {work.authenticity && (
                          <div className="inline-flex px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--divider)] text-[11px] font-medium text-[var(--text-muted)] leading-snug">
                            {work.authenticity}
                          </div>
                        )}

                        <p className={`${proseClass} text-[var(--text)]`}>
                          <GlossaryTermText text={work.description} />
                        </p>

                        {work.history && (
                          <div className="p-3 rounded-xl bg-[var(--surface)] text-[var(--text-muted)] leading-[1.6] space-y-1 text-xs sm:text-sm">
                            <div className="font-semibold text-[var(--text)]">История памятника</div>
                            <p>
                              <GlossaryTermText text={work.history} />
                            </p>
                          </div>
                        )}

                        {work.excerpt && (
                          <div
                            className="p-3 rounded-xl border-l-4 bg-[var(--surface)] space-y-1"
                            style={{ borderLeftColor: meta.color }}
                          >
                            <div
                              className="text-base sm:text-lg leading-snug text-[var(--text)]"
                              lang={meta.lang}
                              style={{
                                fontFamily:
                                  "'Noto Serif TC', 'Songti TC', 'Hiragino Mincho ProN', serif",
                              }}
                            >
                              {work.excerpt.text}
                            </div>
                            <div className="text-xs text-[var(--text-muted)] leading-snug">
                              {work.excerpt.translation}
                            </div>
                          </div>
                        )}

                        {work.watchFor && work.watchFor.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-xs font-semibold text-[var(--text)]">
                              На что обратить внимание при копировании
                            </div>
                            <ul className="space-y-1 text-xs text-[var(--text-muted)] leading-relaxed list-disc pl-4">
                              {work.watchFor.map((pt, i) => (
                                <li key={i}>
                                  <GlossaryTermText text={pt} />
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {work.strokeChars && work.strokeChars.length > 0 && (
                          <div className="space-y-2.5 pt-1">
                            <div className="text-xs font-semibold text-[var(--text)]">
                              Разобрать порядок черт
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {work.strokeChars.map((ch) => {
                                const isSelected =
                                  activeStrokePractice?.workId === work.id &&
                                  activeStrokePractice.char === ch;
                                return (
                                  <button
                                    key={ch}
                                    type="button"
                                    onClick={() =>
                                      setActiveStrokePractice(
                                        isSelected ? null : { workId: work.id, char: ch }
                                      )
                                    }
                                    className={`min-w-[40px] min-h-[40px] px-2 rounded-xl text-lg font-medium border transition-colors ${
                                      isSelected
                                        ? 'bg-[#D93232] text-white border-[#FF4D4D]'
                                        : 'bg-[var(--surface)] text-[var(--text)] border-[var(--divider)] hover:border-[var(--divider-strong)]'
                                    }`}
                                    lang="zh-Hant"
                                    aria-label={`Порядок черт иероглифа ${ch}`}
                                  >
                                    {ch}
                                  </button>
                                );
                              })}
                            </div>

                            {activeStrokePractice?.workId === work.id && (
                              <div className="p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-semibold">
                                    Порядок черт: {activeStrokePractice.char}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setActiveStrokePractice(null)}
                                    className="text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text)] px-2 py-1"
                                  >
                                    Свернуть
                                  </button>
                                </div>
                                <StrokeOrderPlayer char={activeStrokePractice.char} size={210} />
                              </div>
                            )}
                          </div>
                        )}

                        <div className="text-[11px] text-[var(--text-muted)] pt-1">
                          Хранение: {work.museum}
                          {asset?.license ? ` · ${asset.license}` : ''}
                        </div>

                        {onCopyWork && (
                          <button
                            type="button"
                            onClick={() => handleCopyWork(work.title, work.styleId, asset)}
                            className="w-full min-h-[44px] px-4 rounded-xl bg-[#D93232] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
                          >
                            <Brush size={16} />
                            Копировать этот памятник
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })
              ) : (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Ключевые памятники</h3>
                  <div className="p-4 rounded-2xl bg-[var(--surface)] text-sm">
                    {master.keyWorks.length > 0
                      ? master.keyWorks.join(' · ')
                      : 'Список памятников пока не указан.'}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {lightboxAsset && (
        <WorkLightboxModal
          asset={lightboxAsset.asset}
          title={lightboxAsset.title}
          subtitle={lightboxAsset.subtitle}
          onClose={() => setLightboxAsset(null)}
          onCopyWork={
            lightboxAsset.prefill && onCopyWork
              ? () => {
                  onClose();
                  onCopyWork(lightboxAsset.prefill!);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
