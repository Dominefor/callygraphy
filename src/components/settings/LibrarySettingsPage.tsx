import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { DEFAULT_MATERIALS_OPTIONS, INITIAL_MASTERS, TRADITION_META, TRADITIONS_ORDER } from '../../data/catalog';
import type { AppSettings, MasterProfile, Tradition } from '../../types/models';
import { deleteCustomMaster, saveCustomMaster } from '../../utils/db';
import { TraditionFlowerBadge } from '../brand/TraditionFlowerBadge';

interface LibrarySettingsPageProps {
  settings: AppSettings;
  masters: MasterProfile[];
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onMastersChanged: () => Promise<void>;
}

type LibrarySegment = 'masters' | 'monuments' | 'materials';

const BUILTIN_MASTER_IDS = new Set(INITIAL_MASTERS.map((m) => m.id));

const MATERIAL_KIND_LABEL: Record<'paper' | 'brush' | 'ink', string> = {
  paper: 'Бумага',
  brush: 'Кисть',
  ink: 'Тушь',
};

export function LibrarySettingsPage({
  settings,
  masters,
  onUpdateSettings,
  onMastersChanged,
}: LibrarySettingsPageProps) {
  const [segment, setSegment] = useState<LibrarySegment>('masters');

  // Памятники
  const [newMonument, setNewMonument] = useState('');

  // Материалы
  const [newMaterialKind, setNewMaterialKind] = useState<'paper' | 'brush' | 'ink'>('paper');
  const [newMaterial, setNewMaterial] = useState('');

  // Свои мастера
  const [mTradition, setMTradition] = useState<Tradition>(settings.defaultTraditions[0] ?? 'china');
  const [mName, setMName] = useState('');
  const [mNative, setMNative] = useState('');
  const [mEra, setMEra] = useState('');
  const [mSummary, setMSummary] = useState('');
  const [savingMaster, setSavingMaster] = useState(false);

  const customAddedMasters = useMemo(
    () => masters.filter((m) => m.isCustom && !BUILTIN_MASTER_IDS.has(m.id)),
    [masters]
  );

  const addCustomMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = mName.trim();
    if (!name) return;
    setSavingMaster(true);
    try {
      const profile: MasterProfile = {
        id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        nativeName: mNative.trim() || name,
        lang: TRADITION_META[mTradition].lang,
        tradition: mTradition,
        era: mEra.trim() || 'Авторский справочник',
        summary: mSummary.trim() || 'Личный ориентир или современный наставник.',
        features: [],
        keyWorks: [],
        recommendedStyles: [],
        isCustom: true,
      };
      await saveCustomMaster(profile);
      await onMastersChanged();
      setMName('');
      setMNative('');
      setMEra('');
      setMSummary('');
    } finally {
      setSavingMaster(false);
    }
  };

  const handleDeleteMaster = async (id: string) => {
    await deleteCustomMaster(id);
    await onMastersChanged();
  };

  const addMonument = async () => {
    const val = newMonument.trim();
    if (!val) return;
    await onUpdateSettings({
      ...settings,
      customMonuments: Array.from(new Set([...settings.customMonuments, val])),
    });
    setNewMonument('');
  };

  const removeMonument = async (val: string) => {
    await onUpdateSettings({
      ...settings,
      customMonuments: settings.customMonuments.filter((m) => m !== val),
    });
  };

  const addMaterial = async () => {
    const val = newMaterial.trim();
    if (!val) return;
    await onUpdateSettings({
      ...settings,
      customMaterials: {
        ...settings.customMaterials,
        [newMaterialKind]: Array.from(
          new Set([...settings.customMaterials[newMaterialKind], val])
        ),
      },
    });
    setNewMaterial('');
  };

  const removeMaterial = async (kind: 'paper' | 'brush' | 'ink', val: string) => {
    await onUpdateSettings({
      ...settings,
      customMaterials: {
        ...settings.customMaterials,
        [kind]: settings.customMaterials[kind].filter((item) => item !== val),
      },
    });
  };

  return (
    <div className="space-y-4 max-w-2xl pb-28 lg:pb-10">
      {/* 3-segment switcher */}
      <div
        className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[var(--surface)] border border-[var(--divider)]"
        role="tablist"
        aria-label="Разделы личной библиотеки"
      >
        {(
          [
            { id: 'masters', label: 'Мастера' },
            { id: 'monuments', label: 'Памятники' },
            { id: 'materials', label: 'Материалы' },
          ] as Array<{ id: LibrarySegment; label: string }>
        ).map((tab) => {
          const active = segment === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSegment(tab.id)}
              className={`min-h-[40px] px-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {segment === 'masters' && (
        <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-4">
          <div>
            <h2 className="text-base sm:text-lg font-semibold">Мои мастера ({customAddedMasters.length})</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
              Добавляйте своих учителей или каллиграфов, которых нет в базовом каталоге
            </p>
          </div>

          <form onSubmit={(e) => void addCustomMaster(e)} className="space-y-2.5">
            <div className="grid grid-cols-3 gap-1.5">
              {TRADITIONS_ORDER.map((t) => {
                const active = mTradition === t;
                const meta = TRADITION_META[t];
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setMTradition(t)}
                    style={active ? { backgroundColor: meta.color, color: '#070102' } : undefined}
                    className={`min-h-[40px] rounded-xl text-xs font-semibold transition-colors ${
                      active
                        ? ''
                        : 'bg-[var(--bg)] text-[var(--text-muted)] border border-[var(--divider)]'
                    }`}
                  >
                    {meta.shortLabel}
                  </button>
                );
              })}
            </div>

            <input
              type="text"
              value={mName}
              onChange={(e) => setMName(e.target.value)}
              placeholder="Имя мастера (например: Су Ши)"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-sm"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={mNative}
                onChange={(e) => setMNative(e.target.value)}
                placeholder="Оригинальное написание (蘇軾)"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-sm"
              />
              <input
                type="text"
                value={mEra}
                onChange={(e) => setMEra(e.target.value)}
                placeholder="Эпоха или век"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-sm"
              />
            </div>
            <textarea
              rows={2}
              value={mSummary}
              onChange={(e) => setMSummary(e.target.value)}
              placeholder="Краткая заметка об особенностях письма"
              className="w-full p-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-sm resize-none"
            />
            <button
              type="submit"
              disabled={savingMaster || !mName.trim()}
              className="w-full min-h-[44px] rounded-xl bg-[#D93232] disabled:opacity-45 text-white text-xs font-semibold"
            >
              {savingMaster ? 'Сохраняю...' : 'Добавить мастера'}
            </button>
          </form>

          {customAddedMasters.length > 0 ? (
            <div className="space-y-2 pt-2 border-t border-[var(--divider)]">
              {customAddedMasters.map((m) => (
                <div
                  key={m.id}
                  className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <TraditionFlowerBadge tradition={m.tradition} size={24} />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{m.name}</div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {m.nativeName} · {m.era}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteMaster(m.id)}
                    aria-label={`Удалить мастера ${m.name}`}
                    className="shrink-0 min-w-[38px] min-h-[38px] rounded-xl bg-[var(--surface)] text-[#C82E2E] dark:text-[#FF8E8E] flex items-center justify-center"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)] pt-1">
              Своих мастеров пока нет. Базовые 10+ мастеров доступны в Справочнике.
            </p>
          )}
        </section>
      )}

      {segment === 'monuments' && (
        <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-4">
          <div>
            <h2 className="text-base sm:text-lg font-semibold">
              Мои памятники ({settings.customMonuments.length})
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
              Личные прописи и тексты для быстрой подстановки при добавлении занятия
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newMonument}
              onChange={(e) => setNewMonument(e.target.value)}
              placeholder="Добавить памятник / текст"
              className="min-w-0 flex-1 min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF4D4D]/35 focus:border-[#FF4D4D]"
            />
            <button
              type="button"
              disabled={!newMonument.trim()}
              onClick={() => void addMonument()}
              className="shrink-0 min-h-[44px] px-4 rounded-xl bg-[var(--text)] disabled:opacity-45 text-[var(--bg)] text-xs font-semibold whitespace-nowrap"
            >
              Добавить
            </button>
          </div>

          {settings.customMonuments.length > 0 ? (
            <div className="space-y-1.5 pt-1">
              {settings.customMonuments.map((m) => (
                <div
                  key={m}
                  className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-between gap-2"
                >
                  <span className="text-sm font-medium min-w-0 break-words">{m}</span>
                  <button
                    type="button"
                    onClick={() => void removeMonument(m)}
                    aria-label={`Удалить памятник ${m}`}
                    className="shrink-0 min-w-[36px] min-h-[36px] rounded-xl bg-[var(--surface)] text-[#C82E2E] dark:text-[#FF8E8E] flex items-center justify-center"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              Вы ещё не добавили свои памятники или тексты.
            </p>
          )}
        </section>
      )}

      {segment === 'materials' && (
        <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-4">
          <div>
            <h2 className="text-base sm:text-lg font-semibold">Мои материалы</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
              Сорта бумаги, кисти и тушь, которые появятся в списках выбора
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <select
              value={newMaterialKind}
              onChange={(e) => setNewMaterialKind(e.target.value as 'paper' | 'brush' | 'ink')}
              aria-label="Тип материала"
              className="shrink-0 min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs"
            >
              <option value="paper">Бумага</option>
              <option value="brush">Кисть</option>
              <option value="ink">Тушь</option>
            </select>
            <input
              type="text"
              value={newMaterial}
              onChange={(e) => setNewMaterial(e.target.value)}
              placeholder="Название материала"
              className="min-w-0 flex-1 min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF4D4D]/35 focus:border-[#FF4D4D]"
            />
            <button
              type="button"
              disabled={!newMaterial.trim()}
              onClick={() => void addMaterial()}
              className="shrink-0 min-h-[44px] px-4 rounded-xl bg-[var(--text)] disabled:opacity-45 text-[var(--bg)] text-xs font-semibold whitespace-nowrap"
            >
              Добавить
            </button>
          </div>

          <div className="space-y-3 pt-1">
            {(['paper', 'brush', 'ink'] as const).map((kind) => {
              const customList = settings.customMaterials[kind];
              const defaultsList = DEFAULT_MATERIALS_OPTIONS[kind];
              return (
                <div
                  key={kind}
                  className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-2"
                >
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {MATERIAL_KIND_LABEL[kind]}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Встроенные: {defaultsList.join(' · ')}
                  </div>
                  {customList.length > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-[var(--divider)]">
                      {customList.map((item) => (
                        <div key={item} className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium min-w-0 break-words">{item}</span>
                          <button
                            type="button"
                            onClick={() => void removeMaterial(kind, item)}
                            aria-label={`Удалить ${item}`}
                            className="shrink-0 min-w-[32px] min-h-[32px] rounded-lg bg-[var(--surface)] text-[#C82E2E] dark:text-[#FF8E8E] flex items-center justify-center"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
