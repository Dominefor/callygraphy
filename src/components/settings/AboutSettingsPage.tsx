import { APP_VERSION, REFERENCE_SOURCES } from '../../data/catalog';
import { YumeLogo } from '../brand/YumeLogo';

export function AboutSettingsPage() {
  return (
    <div className="space-y-4 max-w-2xl pb-page-safe lg:pb-10">
      <section className="p-5 sm:p-6 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-4">
        <div className="flex items-center gap-5">
          <YumeLogo size={68} />
          <div className="min-w-0">
            <h2 className="text-lg font-semibold leading-tight">
              Юмэ (夢) · Каллиграфический дневник
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-1 tabular-nums">
              «Мечта и тушь» · версия {APP_VERSION} · полностью офлайн
            </p>
          </div>
        </div>

        <p className="text-sm text-[var(--text)] leading-relaxed">
          Создано с уважением к центру восточных языков и культуры «Юмэ» (Екатеринбург).
        </p>
      </section>

      <section className="p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3">
        <h2 className="text-base font-semibold">Источники справочника</h2>
        <div className="space-y-2.5 text-xs text-[var(--text-muted)] leading-relaxed">
          {REFERENCE_SOURCES.map((s) => (
            <div key={s.title} className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)]">
              <div className="font-semibold text-[var(--text)]">{s.title}</div>
              <div className="mt-0.5">{s.note}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-2.5">
        <h2 className="text-base font-semibold">Лицензии открытых данных</h2>
        <div className="space-y-2 text-xs text-[var(--text-muted)] leading-relaxed">
          <div className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)]">
            <div className="font-semibold text-[var(--text)]">hanzi-writer-data</div>
            <div className="mt-0.5">
              Векторные данные порядка черт китайских иероглифов · Arphic Public License / Apache.
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)]">
            <div className="font-semibold text-[var(--text)]">
              hanzi-writer-data-ja / @k1low/hanzi-writer-data-jp (animCJK)
            </div>
            <div className="mt-0.5">
              Японские знаки кандзи, хирагана и катакана · Arphic Public License / LGPL.
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)]">
            <div className="font-semibold text-[var(--text)]">Wikimedia Commons · Public Domain</div>
            <div className="mt-0.5">
              Музейные портреты мастеров, стелы и архивные свитки Восточной Азии в общественном достоянии.
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
