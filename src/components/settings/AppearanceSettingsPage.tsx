import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { TRADITION_META, TRADITIONS_ORDER } from '../../data/catalog';
import type { AppSettings, ThemeMode, Tradition } from '../../types/models';
import { toggleTraditionSelection } from '../../utils/settingsSummary';
import { TraditionFlowerBadge } from '../brand/TraditionFlowerBadge';

interface AppearanceSettingsPageProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
}

export function AppearanceSettingsPage({
  settings,
  onUpdateSettings,
}: AppearanceSettingsPageProps) {
  const handleToggleTradition = (tradition: Tradition) => {
    const next = toggleTraditionSelection(settings.defaultTraditions, tradition);
    if (next === settings.defaultTraditions) return;
    void onUpdateSettings({ ...settings, defaultTraditions: next });
  };

  return (
    <div className="space-y-4 max-w-2xl pb-page-safe lg:pb-10">
      <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3">
        <div>
          <h2 className="text-base sm:text-lg font-semibold">Тема оформления</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Спокойный дневной стиль «Юмэ» или тёмная палитра «Ночная тушь»
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'light', label: 'Светлая', icon: Sun },
              { id: 'dark', label: 'Тёмная', icon: Moon },
              { id: 'system', label: 'Авто', icon: Monitor },
            ] as Array<{ id: ThemeMode; label: string; icon: typeof Sun }>
          ).map((t) => {
            const Icon = t.icon;
            const active = settings.theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                onClick={() => void onUpdateSettings({ ...settings, theme: t.id })}
                className={`min-h-[60px] px-2 py-3 rounded-2xl flex flex-col items-center justify-center gap-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#D93232] text-white'
                    : 'bg-[var(--bg)] text-[var(--text-muted)] border border-[var(--divider)] hover:text-[var(--text)]'
                }`}
              >
                <Icon size={18} />
                <span className="whitespace-nowrap">{t.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3">
        <div>
          <h2 className="text-base sm:text-lg font-semibold">Основные традиции по умолчанию</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
            Первая выбранная традиция подставляется при создании новых записей
          </p>
        </div>

        <div className="space-y-2">
          {TRADITIONS_ORDER.map((t) => {
            const meta = TRADITION_META[t];
            const active = settings.defaultTraditions.includes(t);
            const isOnlySelected = active && settings.defaultTraditions.length === 1;
            return (
              <button
                key={t}
                type="button"
                aria-pressed={active}
                onClick={() => handleToggleTradition(t)}
                className={`w-full min-h-[58px] p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-left transition-colors ${
                  active
                    ? 'bg-[var(--bg)] border-[var(--text)]'
                    : 'bg-[var(--bg)]/60 border-[var(--divider)] opacity-75 hover:opacity-100'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <TraditionFlowerBadge tradition={t} size={28} />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold flex items-center gap-2">
                      <span>{meta.label}</span>
                      <span className="text-xs text-[var(--text-muted)] font-normal" lang={meta.lang}>
                        {meta.nativeName}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {meta.paperNote}
                    </div>
                  </div>
                </div>

                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    active
                      ? 'bg-[#D93232] text-white'
                      : 'bg-[var(--surface)] border border-[var(--divider)] text-transparent'
                  }`}
                >
                  <Check size={14} strokeWidth={2.75} />
                </span>
                {isOnlySelected && <span className="sr-only">Обязательно минимум одна традиция</span>}
              </button>
            );
          })}
        </div>
      </section>

      <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)]">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">Показывать памятные оттиски в Журнале</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
              Когда выключено, вехи практики остаются доступны в меню Журнала «•••»
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(settings.showSealsInJournal)}
            aria-label="Показывать памятные оттиски в Журнале"
            onClick={() =>
              void onUpdateSettings({
                ...settings,
                showSealsInJournal: !settings.showSealsInJournal,
              })
            }
            className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
              settings.showSealsInJournal
                ? 'bg-[#FF4D4D]'
                : 'bg-[var(--bg)] border border-[var(--divider-strong)]'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                settings.showSealsInJournal ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </section>
    </div>
  );
}
