import { useState } from 'react';
import {
  ATLAS_DOT_TYPES,
  ATLAS_METAPHORS,
  ATLAS_RHYTHM_CARDS,
  ATLAS_TECHNIQUE_PAIRS,
} from '../data/strokeAtlas';

type AtlasTab = 'tip' | 'ending' | 'turn' | 'dots' | 'metaphors';

const ATLAS_TABS: Array<{ id: AtlasTab; label: string }> = [
  { id: 'tip', label: 'Кончик и вход' },
  { id: 'ending', label: 'Вертикаль' },
  { id: 'turn', label: 'Повороты и ритм' },
  { id: 'dots', label: 'Точки (點)' },
  { id: 'metaphors', label: 'Образы штриха' },
];

/**
 * Интерактивный подраздел «Атлас приёмов и типов линий» в Справочник → Основы.
 * Все мазки нарисованы как живые заполненные SVG-силуэты переменной толщины
 * на чистой тёплой бумаге без каких-либо фоновых сеток.
 */
export function StrokeAtlasBasics() {
  const [activeTab, setActiveTab] = useState<AtlasTab>('tip');

  const pairsForTab = ATLAS_TECHNIQUE_PAIRS.filter((p) => p.category === activeTab);

  return (
    <section className="p-4 sm:p-6 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-5">
      <div className="space-y-1">
        <h2 className="text-lg sm:text-xl font-semibold">Атлас приёмов и типов линий</h2>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          Наглядная шпаргалка с живыми мазками переменной толщины: как работает кончик кисти, чем
          различаются окончания, классификация точек и знаменитые образы классики.
        </p>
      </div>

      {/* Переключатель разделов атласа */}
      <div
        className="flex flex-wrap gap-1.5"
        role="tablist"
        aria-label="Разделы атласа приёмов кисти"
      >
        {ATLAS_TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border transition-colors ${
                active
                  ? 'bg-[#D93232] text-white border-[#D93232]'
                  : 'bg-[var(--bg)] text-[var(--text-muted)] border-[var(--divider)] hover:text-[var(--text)]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Пары техник: Кончик и вход / Вертикаль / Повороты */}
      {(activeTab === 'tip' || activeTab === 'ending' || activeTab === 'turn') && (
        <div className="space-y-4">
          {pairsForTab.map((pair) => (
            <div key={pair.id} className="space-y-2">
              <h3 className="text-xs sm:text-sm font-semibold text-[var(--text-muted)]">
                {pair.title}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[pair.left, pair.right].map((side) => (
                  <article
                    key={side.native}
                    className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-2"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <span className="text-sm font-semibold text-[var(--text)]">
                          {side.name}
                        </span>
                        <span className="ml-1.5 text-[11px] text-[var(--text-muted)]">
                          {side.reading}
                        </span>
                      </div>
                      <span
                        className="text-lg font-medium text-[#C82E2E] dark:text-[#FF8E8E] shrink-0"
                        lang="zh-Hant"
                        style={{
                          fontFamily:
                            "'Noto Serif TC', 'Songti TC', 'STSong', 'Hiragino Mincho ProN', 'Ma Shan Zheng', serif",
                        }}
                      >
                        {side.native}
                      </span>
                    </div>

                    <div className="h-[82px] rounded-xl bg-[#FCF9F2] dark:bg-[#1E1915] border border-[#E6D9C2]/75 dark:border-[#3A3128] flex items-center justify-center px-2">
                      <svg
                        viewBox="0 0 180 76"
                        className="w-full h-full text-[#181210] dark:text-[#F4EFEA]"
                        aria-label={`${side.name} (${side.native})`}
                      >
                        <path d={side.path} fill="currentColor" />
                        {side.guidePath && (
                          <path
                            d={side.guidePath}
                            fill="none"
                            stroke="#FF4D4D"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                            strokeOpacity="0.72"
                          />
                        )}
                      </svg>
                    </div>

                    <p className="text-xs text-[var(--text-muted)] leading-relaxed">{side.desc}</p>
                  </article>
                ))}
              </div>
            </div>
          ))}

          {/* Дополнительно во вкладке «Повороты и ритм»: 提按 и 疾澀 */}
          {activeTab === 'turn' && (
            <div className="space-y-2 pt-1">
              <h3 className="text-xs sm:text-sm font-semibold text-[var(--text-muted)]">
                Ритм ведения кисти: подъём, нажим и сопротивление
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {ATLAS_RHYTHM_CARDS.map((card) => (
                  <article
                    key={card.native}
                    className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-2"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <span className="text-sm font-semibold text-[var(--text)]">
                          {card.name}
                        </span>
                        <span className="ml-1.5 text-[11px] text-[var(--text-muted)]">
                          {card.reading}
                        </span>
                      </div>
                      <span
                        className="text-lg font-medium text-[#C82E2E] dark:text-[#FF8E8E] shrink-0"
                        lang="zh-Hant"
                      >
                        {card.native}
                      </span>
                    </div>
                    <div className="h-[82px] rounded-xl bg-[#FCF9F2] dark:bg-[#1E1915] border border-[#E6D9C2]/75 dark:border-[#3A3128] flex items-center justify-center px-2">
                      <svg
                        viewBox="0 0 180 76"
                        className="w-full h-full text-[#181210] dark:text-[#F4EFEA]"
                        aria-label={`${card.name} (${card.native})`}
                      >
                        <path d={card.path} fill="currentColor" />
                        {card.accentPath && (
                          <path
                            d={card.accentPath}
                            fill="none"
                            stroke="#FCF9F2"
                            strokeWidth="1.2"
                            strokeLinecap="round"
                            strokeOpacity="0.5"
                          />
                        )}
                      </svg>
                    </div>
                    <p className="text-xs text-[var(--text-muted)] leading-relaxed">{card.desc}</p>
                  </article>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Классификация точек (9 видов) */}
      {activeTab === 'dots' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {ATLAS_DOT_TYPES.map((dot) => (
            <article
              key={dot.id}
              className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--text)] leading-snug">
                    {dot.name}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">{dot.reading}</div>
                </div>
                <span
                  className="text-base font-medium text-[#C82E2E] dark:text-[#FF8E8E] shrink-0"
                  lang="zh-Hant"
                >
                  {dot.native}
                </span>
              </div>

              <div className="h-[78px] rounded-xl bg-[#FCF9F2] dark:bg-[#1E1915] border border-[#E6D9C2]/75 dark:border-[#3A3128] flex items-center justify-center px-2">
                <svg
                  viewBox="0 0 180 76"
                  className="w-full h-full text-[#181210] dark:text-[#F4EFEA]"
                  aria-label={`${dot.name}: ${dot.native}`}
                >
                  {dot.paths.map((d, i) => (
                    <path key={i} d={d} fill="currentColor" />
                  ))}
                </svg>
              </div>

              <p className="text-xs text-[var(--text-muted)] leading-relaxed">{dot.desc}</p>
              <div className="pt-1 border-t border-[var(--divider)] flex items-center justify-between text-[11px]">
                <span className="text-[var(--text-muted)]">Примеры:</span>
                <span
                  className="font-medium text-[var(--text)] tracking-wide"
                  lang="zh-Hant"
                >
                  {dot.examples}
                </span>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Знаменитые художественные образы штриха */}
      {activeTab === 'metaphors' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {ATLAS_METAPHORS.map((m) => (
            <article
              key={m.original}
              className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-2 flex flex-col"
            >
              <div>
                <div
                  className="text-base font-medium text-[var(--text)] leading-snug"
                  lang="zh-Hant"
                  style={{
                    fontFamily:
                      "'Noto Serif TC', 'Songti TC', 'STSong', 'Hiragino Mincho ProN', 'Ma Shan Zheng', serif",
                  }}
                >
                  {m.original}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{m.reading}</div>
              </div>

              <div className="h-[72px] rounded-xl bg-[#FCF9F2] dark:bg-[#1E1915] border border-[#E6D9C2]/75 dark:border-[#3A3128] flex items-center justify-center px-2">
                <svg
                  viewBox="0 0 180 76"
                  className="w-full h-full text-[#181210] dark:text-[#F4EFEA]"
                  aria-hidden="true"
                >
                  <path d={m.path} fill="currentColor" />
                </svg>
              </div>

              <div className="text-xs font-semibold text-[var(--text)] leading-snug">
                {m.translation}
              </div>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed flex-1">{m.desc}</p>
              <div className="pt-1.5 border-t border-[var(--divider)] text-[10px] font-semibold text-[#C82E2E] dark:text-[#FF8E8E]">
                Мастер: {m.masterLink}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
