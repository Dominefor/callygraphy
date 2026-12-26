import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Trash2, X } from 'lucide-react';
import { INITIAL_STYLES, TRADITION_META, TRADITIONS_ORDER } from '../data/catalog';
import { useBackStackEntry } from '../hooks/useBackStack';
import type { MasterProfile, MediaRecord, Tradition } from '../types/models';
import { saveCustomMaster, saveMedia } from '../utils/db';
import { readFileToBufferedSource } from '../utils/fileInspect';
import { triggerHaptic } from '../utils/haptics';
import { compressImageFile, createId, DEFAULT_EDIT_STATE } from '../utils/image';
import { mediaFieldToBuffer } from '../utils/mediaStorage';
import { MediaThumb } from './MediaThumb';

interface CustomMasterFormModalProps {
  open: boolean;
  editingMaster?: MasterProfile | null;
  defaultTradition?: Tradition | null;
  onClose: () => void;
  onSaved: (master: MasterProfile) => Promise<void> | void;
}

export function CustomMasterFormModal({
  open,
  editingMaster = null,
  defaultTradition = null,
  onClose,
  onSaved,
}: CustomMasterFormModalProps) {
  const [name, setName] = useState('');
  const [nativeName, setNativeName] = useState('');
  const [traditionChoice, setTraditionChoice] = useState<Tradition | 'none'>('none');
  const [era, setEra] = useState('');
  const [selectedStyles, setSelectedStyles] = useState<string[]>([]);
  const [summary, setSummary] = useState('');
  const [showInQuickPick, setShowInQuickPick] = useState(true);
  const [photoMediaId, setPhotoMediaId] = useState<string | undefined>(undefined);
  const [photoPending, setPhotoPending] = useState<{
    fullBuffer: ArrayBuffer;
    thumbBuffer: ArrayBuffer;
    width: number;
    height: number;
    mimeType: string;
    previewUrl: string;
  } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  useBackStackEntry(open, onClose);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPhotoPending(null);

    if (editingMaster) {
      setName(editingMaster.name);
      setNativeName(editingMaster.nativeName === editingMaster.name ? '' : editingMaster.nativeName);
      setTraditionChoice(
        editingMaster.traditionUnspecified ? 'none' : editingMaster.tradition
      );
      setEra(editingMaster.era === 'Авторский справочник' ? '' : editingMaster.era);
      setSelectedStyles([...(editingMaster.recommendedStyles ?? [])]);
      setSummary(
        editingMaster.summary === 'Личный ориентир или современный наставник.'
          ? ''
          : editingMaster.summary
      );
      setShowInQuickPick(editingMaster.showInQuickPick !== false);
      setPhotoMediaId(editingMaster.referencePhotoId);
    } else {
      setName('');
      setNativeName('');
      setTraditionChoice(defaultTradition ?? 'none');
      setEra('');
      setSelectedStyles([]);
      setSummary('');
      setShowInQuickPick(true);
      setPhotoMediaId(undefined);
    }

    const t = window.setTimeout(() => {
      nameInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(t);
  }, [open, editingMaster, defaultTradition]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  // Deduplicated script styles (показываем основные почерки понятными чипами)
  const scriptOptions = useMemo(() => {
    const seen = new Set<string>();
    const pool =
      traditionChoice === 'none'
        ? INITIAL_STYLES
        : INITIAL_STYLES.filter((s) => s.tradition === traditionChoice);
    return pool.filter((s) => {
      if (seen.has(s.id)) return false;
      seen.add(s.id);
      return true;
    });
  }, [traditionChoice]);

  if (!open) return null;

  const handleToggleStyle = (styleId: string) => {
    triggerHaptic(4);
    setSelectedStyles((prev) =>
      prev.includes(styleId) ? prev.filter((id) => id !== styleId) : [...prev, styleId]
    );
  };

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    setErrorMsg(null);
    try {
      const buffered = await readFileToBufferedSource(file);
      const compressed = await compressImageFile(buffered, 'sharp');
      const [fullBuffer, thumbBuffer] = await Promise.all([
        mediaFieldToBuffer(compressed.fullBlob),
        mediaFieldToBuffer(compressed.thumbBlob),
      ]);
      if (!fullBuffer || !thumbBuffer) {
        throw new Error('Не удалось подготовить изображение.');
      }
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      const previewUrl = URL.createObjectURL(compressed.thumbBlob);
      previewUrlRef.current = previewUrl;
      setPhotoPending({
        fullBuffer,
        thumbBuffer,
        width: compressed.width,
        height: compressed.height,
        mimeType: 'image/jpeg',
        previewUrl,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось прочитать фото.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleRemovePhoto = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPhotoPending(null);
    setPhotoMediaId(undefined);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg('Введите имя мастера на русском.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      let nextPhotoId = photoMediaId;
      if (photoPending) {
        const mediaId = createId('master_media');
        const mediaRecord: MediaRecord = {
          id: mediaId,
          fullBuffer: photoPending.fullBuffer,
          thumbBuffer: photoPending.thumbBuffer,
          meta: {
            width: photoPending.width,
            height: photoPending.height,
            editState: { ...DEFAULT_EDIT_STATE },
            mimeType: photoPending.mimeType,
          },
        };
        await saveMedia(mediaRecord);
        nextPhotoId = mediaId;
      }

      const traditionUnspecified = traditionChoice === 'none';
      const resolvedTradition: Tradition =
        traditionChoice === 'none' ? editingMaster?.tradition ?? 'china' : traditionChoice;

      const profile: MasterProfile = {
        ...(editingMaster ?? {}),
        id:
          editingMaster?.id ??
          `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: trimmedName,
        nativeName: nativeName.trim() || trimmedName,
        lang: TRADITION_META[resolvedTradition].lang,
        tradition: resolvedTradition,
        traditionUnspecified: traditionUnspecified || undefined,
        era: era.trim() || 'Авторский справочник',
        summary: summary.trim() || 'Личный ориентир или современный наставник.',
        features: editingMaster?.features ?? [],
        keyWorks: editingMaster?.keyWorks ?? [],
        recommendedStyles: selectedStyles,
        isCustom: true,
        showInQuickPick,
        referencePhotoId: nextPhotoId,
      };

      await saveCustomMaster(profile);
      await onSaved(profile);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось сохранить мастера.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/55 flex items-end sm:items-center justify-center p-0 pt-safe sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={editingMaster ? 'Редактировать мастера' : 'Добавить своего мастера'}
      data-testid="custom-master-form-modal"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col bg-[var(--bg)] rounded-t-3xl sm:rounded-3xl border border-[var(--divider)] overflow-hidden shadow-2xl sheet-enter"
      >
        <div className="px-4 sm:px-5 pt-3 pb-3 border-b border-[var(--divider)] flex items-center justify-between shrink-0">
          <div>
            <div className="w-10 h-1 bg-[var(--surface-2)] rounded-full mx-auto mb-2 sm:hidden" />
            <h2 className="text-base sm:text-lg font-semibold text-[var(--text)]">
              {editingMaster ? 'Редактировать мастера' : 'Добавить своего мастера'}
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Обязательно только имя — остальное по желанию
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть форму"
            className="min-w-[38px] min-h-[38px] rounded-xl bg-[var(--surface)] flex items-center justify-center shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-4 sm:px-5 py-4 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-[#FFF1F1] dark:bg-[#3A2022] text-[#C82E2E] dark:text-[#FF8E8E] text-xs font-medium">
              {errorMsg}
            </div>
          )}

          {/* Имя на русском * */}
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[var(--text)]">
              Имя на русском <span className="text-[#C82E2E] dark:text-[#FF8E8E]">*</span>
            </span>
            <input
              ref={nameInputRef}
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="например, Су Ши, Хуайсу, Вэнь Чжэнмин, Лю Гунцюань"
              data-testid="custom-master-name-input"
              className="w-full min-h-[46px] px-3.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-[16px] text-[var(--text)]"
            />
          </label>

          {/* Имя в оригинале */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs text-[var(--text-muted)]">
                Имя в оригинале (необязательно)
              </span>
              <input
                type="text"
                value={nativeName}
                onChange={(e) => setNativeName(e.target.value)}
                placeholder="например, 蘇軾"
                data-testid="custom-master-native-input"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-[16px] text-[var(--text)]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-[var(--text-muted)]">
                Эпоха / годы жизни (необязательно)
              </span>
              <input
                type="text"
                value={era}
                onChange={(e) => setEra(e.target.value)}
                placeholder="например, Сун, 1037–1101"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-[16px] text-[var(--text)]"
              />
            </label>
          </div>

          {/* Традиция: Не указана | Китай | Япония | Корея */}
          <div className="space-y-1.5">
            <span className="text-xs text-[var(--text-muted)]">Традиция</span>
            <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Традиция мастера">
              <button
                type="button"
                aria-pressed={traditionChoice === 'none'}
                onClick={() => setTraditionChoice('none')}
                className={`min-h-[42px] px-1.5 rounded-xl text-[11px] font-semibold transition-colors ${
                  traditionChoice === 'none'
                    ? 'bg-[var(--text)] text-[var(--bg)]'
                    : 'bg-[var(--surface)] text-[var(--text-muted)]'
                }`}
              >
                Не указана
              </button>
              {TRADITIONS_ORDER.map((t) => {
                const active = traditionChoice === t;
                const meta = TRADITION_META[t];
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTraditionChoice(t)}
                    style={active ? { backgroundColor: meta.color, color: '#070102' } : undefined}
                    className={`min-h-[42px] px-1.5 rounded-xl text-xs font-semibold transition-colors ${
                      active ? '' : 'bg-[var(--surface)] text-[var(--text)]'
                    }`}
                  >
                    {meta.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Основные почерки (мульти-выбор) */}
          <div className="space-y-1.5">
            <span className="text-xs text-[var(--text-muted)]">
              Основные почерки (необязательно)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {scriptOptions.map((s) => {
                const active = selectedStyles.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleToggleStyle(s.id)}
                    className={`min-h-[34px] px-2.5 rounded-xl text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[var(--text)] text-[var(--bg)]'
                        : 'bg-[var(--surface)] border border-[var(--divider)] text-[var(--text)]'
                    }`}
                  >
                    {s.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Краткая заметка */}
          <label className="block space-y-1">
            <span className="text-xs text-[var(--text-muted)]">
              Краткая заметка об особенностях (необязательно)
            </span>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="На что обращать внимание при копировании работ мастера…"
              className="w-full p-3 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-[16px] text-[var(--text)] resize-none"
            />
          </label>

          {/* Портрет или фото образца (ArrayBuffer only!) */}
          <div className="space-y-1.5">
            <span className="text-xs text-[var(--text-muted)]">
              Портрет или фото образца (необязательно)
            </span>
            <div className="flex items-center gap-3">
              {photoPending ? (
                <img
                  src={photoPending.previewUrl}
                  alt="Предпросмотр портрета"
                  className="w-16 h-16 rounded-2xl object-cover border border-[var(--divider)] shrink-0"
                />
              ) : photoMediaId ? (
                <MediaThumb
                  mediaId={photoMediaId}
                  variant="thumb"
                  alt=""
                  className="w-16 h-16 rounded-2xl shrink-0 border border-[var(--divider)]"
                />
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <label className="min-h-[40px] px-3.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Camera size={15} />
                  {photoBusy ? 'Сжимаю…' : photoPending || photoMediaId ? 'Заменить фото' : 'Загрузить фото'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handlePickPhoto(e)}
                    className="sr-only"
                  />
                </label>
                {(photoPending || photoMediaId) && (
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    className="min-h-[40px] px-3 rounded-xl bg-[var(--surface)] text-xs font-medium text-[#C82E2E] dark:text-[#FF8E8E] inline-flex items-center gap-1"
                  >
                    <Trash2 size={13} />
                    Убрать
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Тумблер показа в быстром выборе */}
          <label className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-xs sm:text-sm font-medium text-[var(--text)] leading-snug">
              Показывать в быстром выборе при добавлении фото
            </span>
            <input
              type="checkbox"
              checked={showInQuickPick}
              onChange={(e) => setShowInQuickPick(e.target.checked)}
              className="w-5 h-5 accent-[#D93232] shrink-0"
            />
          </label>
        </div>

        {/* Sticky opaque footer */}
        <div className="shrink-0 px-4 sm:px-5 pt-3 pb-nav-safe sm:pb-4 border-t border-[var(--divider)] bg-[var(--bg)] flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[46px] px-4 rounded-xl bg-[var(--surface)] text-sm font-medium"
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={saving || photoBusy || !name.trim()}
            data-testid="custom-master-save-btn"
            className="flex-1 min-h-[46px] px-5 rounded-xl bg-[#D93232] disabled:opacity-45 text-white text-sm font-semibold"
          >
            {saving ? 'Сохраняю…' : editingMaster ? 'Сохранить изменения' : 'Добавить мастера'}
          </button>
        </div>
      </form>
    </div>
  );
}
