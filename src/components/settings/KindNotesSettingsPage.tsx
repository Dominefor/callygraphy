import { useState } from 'react';
import { Heart, Image as ImageIcon } from 'lucide-react';
import {
  KIND_NOTE_CATEGORIES,
  KIND_NOTE_CATEGORY_META,
  KIND_NOTES,
  type KindNoteCategory,
  type KindNoteItem,
} from '../../data/kindNotes';
import { getKindNotesMode, type KindNotesMode } from '../../services/kindNotesService';
import type { AppSettings } from '../../types/models';
import { triggerHaptic } from '../../utils/haptics';

interface KindNotesSettingsPageProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onToggleFavoriteNote: (noteId: string) => void;
  onOpenPostcard: (note: KindNoteItem) => void;
}

const MODE_OPTIONS: Array<{ id: KindNotesMode; title: string; subtitle: string }> = [
  {
    id: 'all',
    title: 'Все записки',
    subtitle: 'После загрузки, в ленте, календаре и сравнении',
  },
  {
    id: 'afterUploadOnly',
    title: 'Только после загрузки',
    subtitle: 'Тихий листок при сохранении работы и разборе',
  },
  {
    id: 'off',
    title: 'Выключено',
    subtitle: 'Не показывать подсказки в интерфейсе',
  },
];

export function KindNotesSettingsPage({
  settings,
  onUpdateSettings,
  onToggleFavoriteNote,
  onOpenPostcard,
}: KindNotesSettingsPageProps) {
  const mode = getKindNotesMode(settings);
  const favorites = settings.kindNotesFavorites ?? [];
  const [section, setSection] = useState<'favorites' | KindNoteCategory>('afterUpload');

  const visibleNotes =
    section === 'favorites'
      ? KIND_NOTES.filter((n) => favorites.includes(n.id))
      : KIND_NOTES.filter((n) => n.category === section);

  return (
    <div className="space-y-4 max-w-2xl pb-page-safe lg:pb-10">
      <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3">
        <div>
          <h2 className="text-base sm:text-lg font-semibold">Когда показывать</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
            В коллекции 100 уникальных спокойных записок — они чередуются без повторов
          </p>
        </div>
        <div className="space-y-2">
          {MODE_OPTIONS.map((opt) => {
            const active = mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  triggerHaptic(6);
                  void onUpdateSettings({ ...settings, kindNotesMode: opt.id });
                }}
                className={`w-full p-3 rounded-2xl border text-left transition-colors ${
                  active
                    ? 'bg-[var(--bg)] border-[#FF4D4D]'
                    : 'bg-[var(--bg)]/60 border-[var(--divider)]'
                }`}
              >
                <div className="text-sm font-semibold">{opt.title}</div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">{opt.subtitle}</div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">Все записки</h2>
          <span className="text-xs text-[var(--text-muted)] tabular-nums">
            Любимых: {favorites.length} · Всего: {KIND_NOTES.length}
          </span>
        </div>

        <div data-hscroll="true" className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            aria-pressed={section === 'favorites'}
            onClick={() => setSection('favorites')}
            className={`shrink-0 min-h-[38px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${
              section === 'favorites'
                ? 'bg-[#D93232] text-white'
                : 'bg-[var(--bg)] text-[var(--text)] border border-[var(--divider)]'
            }`}
          >
            <Heart size={13} fill={section === 'favorites' ? 'currentColor' : 'none'} />
            Любимые ({favorites.length})
          </button>
          {KIND_NOTE_CATEGORIES.map((cat) => {
            const active = section === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => setSection(cat)}
                className={`shrink-0 min-h-[38px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap ${
                  active
                    ? 'bg-[var(--text)] text-[var(--bg)]'
                    : 'bg-[var(--bg)] text-[var(--text)] border border-[var(--divider)]'
                }`}
              >
                {KIND_NOTE_CATEGORY_META[cat].shortLabel}
              </button>
            );
          })}
        </div>

        {section !== 'favorites' && (
          <p className="text-xs text-[var(--text-muted)] leading-snug">
            {KIND_NOTE_CATEGORY_META[section].description}
          </p>
        )}

        {visibleNotes.length === 0 ? (
          <div className="p-5 rounded-2xl bg-[var(--bg)] text-center text-xs text-[var(--text-muted)]">
            Пока нет любимых записок. Нажмите ♥ рядом с понравившейся строкой.
          </div>
        ) : (
          <div className="space-y-2">
            {visibleNotes.map((note) => {
              const fav = favorites.includes(note.id);
              return (
                <article
                  key={note.id}
                  className="p-3.5 rounded-2xl bg-[#FBF8F3] dark:bg-[#23201C] border border-[#E5DACB] dark:border-white/[0.08] flex items-start gap-3"
                >
                  <p className="flex-1 text-sm leading-relaxed text-[var(--text)]">
                    «{note.text}»
                  </p>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(6);
                        onToggleFavoriteNote(note.id);
                      }}
                      aria-label={fav ? 'Убрать из любимых' : 'В любимые'}
                      aria-pressed={fav}
                      className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                        fav
                          ? 'bg-[#D93232] text-white'
                          : 'bg-[var(--bg)] text-[var(--text-muted)] border border-[var(--divider)]'
                      }`}
                    >
                      <Heart size={15} fill={fav ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenPostcard(note)}
                      aria-label="Сделать открытку из записки"
                      className="w-9 h-9 rounded-xl bg-[var(--bg)] text-[var(--text)] border border-[var(--divider)] flex items-center justify-center"
                    >
                      <ImageIcon size={15} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
