import { useMemo, useState } from 'react';
import { ArrowRight, Pencil, Plus, Trash2, UserPlus } from 'lucide-react';
import { INITIAL_MASTERS, TRADITION_META } from '../../data/catalog';
import type { JournalEntry, MasterProfile } from '../../types/models';
import { pluralize } from '../../utils/analytics';
import { deleteCustomMaster } from '../../utils/db';
import { TraditionFlowerBadge } from '../brand/TraditionFlowerBadge';
import { CustomMasterFormModal } from '../CustomMasterFormModal';
import { MediaThumb } from '../MediaThumb';

interface MyMastersSettingsPageProps {
  masters: MasterProfile[];
  entries: JournalEntry[];
  onMastersChanged: () => Promise<void>;
  onViewMasterProgress?: (masterId: string) => void;
}

const BUILTIN_MASTER_IDS = new Set(INITIAL_MASTERS.map((m) => m.id));

export function MyMastersSettingsPage({
  masters,
  entries,
  onMastersChanged,
  onViewMasterProgress,
}: MyMastersSettingsPageProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingMaster, setEditingMaster] = useState<MasterProfile | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const customMasters = useMemo(
    () => masters.filter((m) => m.isCustom && !BUILTIN_MASTER_IDS.has(m.id)),
    [masters]
  );

  const entryCountByMaster = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of entries) {
      for (const mid of entry.masterIds ?? []) {
        map.set(mid, (map.get(mid) ?? 0) + 1);
      }
    }
    return map;
  }, [entries]);

  const handleConfirmDelete = async (master: MasterProfile) => {
    setDeletingId(master.id);
    try {
      await deleteCustomMaster(master.id);
      await onMastersChanged();
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4 max-w-2xl pb-page-safe lg:pb-10" data-testid="my-masters-settings-page">
      <div className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <h2 className="text-base sm:text-lg font-semibold text-[var(--text)]">
              Мои мастера ({customMasters.length})
            </h2>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Добавляйте своих учителей или классиков, которых нет в базовом каталоге. Они сразу появятся в быстром выборе при загрузке фото, в фильтрах и в Справочнике.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingMaster(null);
            setFormOpen(true);
          }}
          data-testid="my-masters-add-btn"
          className="w-full min-h-[48px] px-4 rounded-xl bg-[#D93232] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
        >
          <Plus size={18} strokeWidth={2.5} />
          Добавить мастера
        </button>
      </div>

      {customMasters.length === 0 ? (
        <div className="py-12 px-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] text-center space-y-2.5">
          <UserPlus size={28} className="mx-auto text-[var(--text-muted)] opacity-60" />
          <p className="text-sm font-semibold text-[var(--text)]">
            Своих мастеров пока нет
          </p>
          <p className="text-xs text-[var(--text-muted)] max-w-xs mx-auto leading-relaxed">
            Нажмите «Добавить мастера», чтобы за 10 секунд внести Су Ши, Хуайсу, Вэнь Чжэнмина или своего наставника.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {customMasters.map((m) => {
            const linkedCount = entryCountByMaster.get(m.id) ?? 0;
            const traditionLabel = m.traditionUnspecified
              ? 'Традиция не указана'
              : TRADITION_META[m.tradition].label;
            const isConfirming = confirmDeleteId === m.id;

            return (
              <article
                key={m.id}
                data-testid="my-masters-card"
                className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] space-y-3"
              >
                <div className="flex items-start gap-3">
                  {m.referencePhotoId ? (
                    <MediaThumb
                      mediaId={m.referencePhotoId}
                      variant="thumb"
                      alt=""
                      className="w-12 h-12 rounded-xl shrink-0 border border-[var(--divider)]"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center shrink-0">
                      {m.traditionUnspecified ? (
                        <span className="text-base font-semibold text-[var(--text-muted)]">
                          {m.name.slice(0, 1)}
                        </span>
                      ) : (
                        <TraditionFlowerBadge tradition={m.tradition} size={28} />
                      )}
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <h3 className="text-sm sm:text-base font-semibold text-[var(--text)] break-words">
                        {m.name}
                      </h3>
                      {m.nativeName && m.nativeName !== m.name && (
                        <span className="text-xs text-[var(--text-muted)]" lang={m.lang}>
                          {m.nativeName}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] tabular-nums">
                      {traditionLabel} · {linkedCount}{' '}
                      {pluralize(linkedCount, 'запись', 'записи', 'записей')} в Журнале
                    </div>
                    {m.showInQuickPick === false && (
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Скрыт из быстрого выбора при загрузке фото
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMaster(m);
                      setFormOpen(true);
                    }}
                    className="min-h-[36px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Pencil size={13} />
                    Редактировать
                  </button>
                  {onViewMasterProgress && (
                    <button
                      type="button"
                      onClick={() => onViewMasterProgress(m.id)}
                      className="min-h-[36px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-semibold inline-flex items-center gap-1"
                    >
                      Прогресс
                      <ArrowRight size={13} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(isConfirming ? null : m.id)}
                    data-testid={`my-masters-delete-btn-${m.id}`}
                    className="min-h-[36px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-medium text-[#C82E2E] dark:text-[#FF8E8E] inline-flex items-center gap-1 ml-auto"
                  >
                    <Trash2 size={13} />
                    Удалить
                  </button>
                </div>

                {isConfirming && (
                  <div className="p-3 rounded-xl bg-[#FFF1F1] dark:bg-[#3A2022] border border-[#D93232]/30 space-y-2.5">
                    <p className="text-xs text-[#1D1816] dark:text-[#F4EFEF] leading-relaxed">
                      {linkedCount > 0
                        ? `К мастеру привязано записей: ${linkedCount}. Сами записи и фотографии в Журнале НЕ удаляются — снимается только метка мастера.`
                        : 'Удалить этого мастера из вашего списка?'}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={deletingId === m.id}
                        onClick={() => void handleConfirmDelete(m)}
                        data-testid="my-masters-confirm-delete-btn"
                        className="min-h-[36px] px-3.5 rounded-xl bg-[#D93232] text-white text-xs font-semibold"
                      >
                        {deletingId === m.id ? 'Удаляю…' : 'Подтвердить удаление'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[36px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-medium"
                      >
                        Отмена
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <CustomMasterFormModal
        open={formOpen}
        editingMaster={editingMaster}
        onClose={() => {
          setFormOpen(false);
          setEditingMaster(null);
        }}
        onSaved={async () => {
          await onMastersChanged();
        }}
      />
    </div>
  );
}
