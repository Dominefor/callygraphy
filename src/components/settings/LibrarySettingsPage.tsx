import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { DEFAULT_MATERIALS_OPTIONS } from '../../data/catalog';
import type { AppSettings } from '../../types/models';

interface LibrarySettingsPageProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
}

type LibrarySegment = 'monuments' | 'materials';

const MATERIAL_KIND_LABEL: Record<'paper' | 'brush' | 'ink', string> = {
  paper: 'Бумага',
  brush: 'Кисть',
  ink: 'Тушь',
};

export function LibrarySettingsPage({
  settings,
  onUpdateSettings,
}: LibrarySettingsPageProps) {
  const [segment, setSegment] = useState<LibrarySegment>('monuments');
  const [newMonument, setNewMonument] = useState('');
  const [newMaterialKind, setNewMaterialKind] = useState<'paper' | 'brush' | 'ink'>('paper');
  const [newMaterial, setNewMaterial] = useState('');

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
    <div className="space-y-4 max-w-2xl pb-page-safe lg:pb-10">
      {/* 2-segment switcher: strictly Памятники and Материалы */}
      <div
        className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[var(--surface)] border border-[var(--divider)]"
        role="tablist"
        aria-label="Разделы памятников и материалов"
      >
        {(
          [
            { id: 'monuments', label: `Памятники (${settings.customMonuments.length})` },
            {
              id: 'materials',
              label: `Материалы (${
                settings.customMaterials.paper.length +
                settings.customMaterials.brush.length +
                settings.customMaterials.ink.length
              })`,
            },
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
              className={`min-h-[40px] px-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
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
              className="min-w-0 flex-1 min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-[16px] focus:outline-none focus:ring-2 focus:ring-[#D93232]/30 focus:border-[#D93232]"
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
              className="min-w-0 flex-1 min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-[16px] focus:outline-none focus:ring-2 focus:ring-[#D93232]/30 focus:border-[#D93232]"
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
