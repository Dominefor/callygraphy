import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Compass, Package, Play, Plus, Search, Trash2, X } from 'lucide-react';
import {
  COPYING_PATH_STEPS,
  GLOSSARY_TERMS,
  MATERIAL_PRESETS,
  REFERENCE_SOURCES,
  TRADITION_META,
  TRADITIONS_ORDER,
} from '../data/catalog';
import {
  EPOCH_TIMELINE,
  EXTRA_BASIC_STROKES,
  STYLE_SPECIMEN_PATHS,
  YONG_EIGHT_STROKES,
  YONG_VIEWBOX,
} from '../data/calligraphyStrokes';
import { extractHanChars, STROKE_COLLECTIONS } from '../data/strokeCollections';
import { getMasterAsset, REFERENCE_ASSETS } from '../data/referenceAssets';
import type { MasterProfile, PeekTarget, StyleProfile, Tradition } from '../types/models';
import { deleteCustomMaster, getCachedStrokeChars, saveCustomMaster } from '../utils/db';
import { createId } from '../utils/image';
import { TraditionFlowerBadge } from './brand/TraditionFlowerBadge';
import { prefetchCommonsAssets, ReferenceImage } from './ReferenceImage';
import { StrokeOrderPlayer } from './StrokeOrderPlayer';
import { StrokePacksManager } from './StrokePacksManager';
import { MasterComparator } from './MasterComparator';
import { StrokeAtlasBasics } from './StrokeAtlasBasics';

interface ReferenceViewProps {
  masters: MasterProfile[];
  styles: StyleProfile[];
  traditionFilter: Tradition | 'all';
  onChangeTradition: (t: Tradition | 'all') => void;
  onPeek: (target: PeekTarget) => void;
  onViewMasterProgress: (masterId: string) => void;
  onMastersChanged: () => Promise<void>;
  onEntrySaved?: () => void;
  onOpenOfflinePacks?: () => void;
}

/**
 * Выразительный каллиграфический векторный образец стиля (переменной толщины, 100% офлайн).
 */
function StyleSpecimen({ kind }: { kind: string }) {
  const paths = STYLE_SPECIMEN_PATHS[kind] ?? STYLE_SPECIMEN_PATHS.kaishu;
  return (
    <svg
      width="68"
      height="68"
      viewBox="0 0 100 100"
      aria-hidden="true"
      className="shrink-0 text-[var(--text)]"
    >
      {paths.map((d, i) => (
        <path key={i} d={d} fill="currentColor" />
      ))}
    </svg>
  );
}

export function ReferenceView({
  masters,
  styles,
  traditionFilter,
  onChangeTradition,
  onPeek,
  onViewMasterProgress,
  onMastersChanged,
  onEntrySaved,
  onOpenOfflinePacks,
}: ReferenceViewProps) {
  const [section, setSection] = useState<'masters' | 'styles' | 'basics' | 'strokes'>('masters');
  const [showAddMaster, setShowAddMaster] = useState(false);
  const [mName, setMName] = useState('');
  const [mNative, setMNative] = useState('');
  const [mTradition, setMTradition] = useState<Tradition>('china');
  const [mEra, setMEra] = useState('');
  const [mSummary, setMSummary] = useState('');

  // Порядок черт (hanzi-writer + живая кисть)
  const [strokeChar, setStrokeChar] = useState('永');
  const [customCharInput, setCustomCharInput] = useState('');
  const [parsedQueue, setParsedQueue] = useState<string[]>([]);
  const [collectionId, setCollectionId] = useState<string>('basic');
  const [offlineCount, setOfflineCount] = useState<number>(0);
  const [showPacksManager, setShowPacksManager] = useState(false);
  const [packsVersion, setPacksVersion] = useState(0);

  // Поиск по словарю
  const [glossaryQuery, setGlossaryQuery] = useState('');

  const refreshOfflineCount = useCallback(async () => {
    try {
      const [manifestChars, cachedChars] = await Promise.all([
        fetch('./strokes/manifest.json')
          .then((r) => (r.ok ? (r.json() as Promise<{ chars?: string[] }>) : { chars: [] }))
          .then((d) => d.chars ?? [])
          .catch(() => [] as string[]),
        getCachedStrokeChars(),
      ]);
      const union = new Set<string>([...manifestChars, ...cachedChars]);
      setOfflineCount(union.size);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (section === 'strokes') {
      void refreshOfflineCount();
    }
  }, [section, refreshOfflineCount]);

  // Предзагрузка URL музейных изображений батчами (до 20 файлов в одном запросе, кэш 7 дней)
  useEffect(() => {
    prefetchCommonsAssets(Object.values(REFERENCE_ASSETS));
  }, []);

  const activeCollection =
    STROKE_COLLECTIONS.find((c) => c.id === collectionId) ?? STROKE_COLLECTIONS[0];

  // Интерактивное изучение «Восьми правил иероглифа 永»
  const [activeYongIdx, setActiveYongIdx] = useState<number>(0);
  const [animSeq, setAnimSeq] = useState<number>(0);
  const [isAnimating, setIsAnimating] = useState<boolean>(false);

  const activeYong = YONG_EIGHT_STROKES[activeYongIdx] ?? YONG_EIGHT_STROKES[0];

  const normalizedQuery = glossaryQuery.trim().toLowerCase();
  const filteredGlossary = normalizedQuery
    ? GLOSSARY_TERMS.filter(
        (g) =>
          g.term.toLowerCase().includes(normalizedQuery) ||
          g.def.toLowerCase().includes(normalizedQuery)
      )
    : GLOSSARY_TERMS;

  const filteredMasters = masters.filter(
    (m) => traditionFilter === 'all' || m.tradition === traditionFilter
  );
  const filteredStyles = styles.filter(
    (s) => traditionFilter === 'all' || s.tradition === traditionFilter
  );

  const handlePlayStroke = () => {
    setAnimSeq((n) => n + 1);
    setIsAnimating(true);
    setTimeout(() => setIsAnimating(false), 1200);
  };

  const handleSelectYong = (idx: number) => {
    setActiveYongIdx(idx);
    setAnimSeq((n) => n + 1);
    setIsAnimating(true);
    setTimeout(() => setIsAnimating(false), 1200);
  };

  const handleAddMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mName.trim()) return;
    const profile: MasterProfile = {
      id: createId('master'),
      name: mName.trim(),
      nativeName: mNative.trim() || mName.trim(),
      lang: TRADITION_META[mTradition].lang,
      tradition: mTradition,
      era: mEra.trim() || 'Личная подборка',
      summary: mSummary.trim() || 'Добавленный пользовательский мастер или современный каллиграф.',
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
    setShowAddMaster(false);
  };

  const handleDeleteMaster = async (id: string) => {
    await deleteCustomMaster(id);
    await onMastersChanged();
  };

  return (
    <div className="space-y-5 pb-4 sm:pb-6">
      {/* 4 кнопки традиций — строго в одну строку без обрезки даже на 360px */}
      <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Фильтр по традиции">
        <button
          type="button"
          onClick={() => onChangeTradition('all')}
          className={`min-h-[42px] px-1 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-colors ${
            traditionFilter === 'all'
              ? 'bg-[#FF4D4D] text-white'
              : 'bg-[var(--surface)] text-[var(--text)]'
          }`}
        >
          Все
        </button>
        {TRADITIONS_ORDER.map((t) => {
          const active = traditionFilter === t;
          const meta = TRADITION_META[t];
          return (
            <button
              key={t}
              type="button"
              onClick={() => onChangeTradition(t)}
              style={active ? { backgroundColor: meta.color, color: '#070102' } : undefined}
              className={`min-h-[42px] px-1 sm:px-2.5 rounded-xl text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors min-w-0 ${
                active ? '' : 'bg-[var(--surface)] text-[var(--text)]'
              }`}
            >
              <TraditionFlowerBadge tradition={t} size={16} className="shrink-0" />
              <span>{meta.label}</span>
            </button>
          );
        })}
      </div>

      {/* Разделы Справочника */}
      <div
        className="w-full sm:max-w-lg grid grid-cols-4 gap-1 p-1 bg-[var(--surface)] rounded-xl"
        role="tablist"
      >
        {(
          [
            { id: 'masters', label: 'Мастера' },
            { id: 'styles', label: 'Стили' },
            { id: 'basics', label: 'Основы' },
            { id: 'strokes', label: 'Черты' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={section === tab.id}
            onClick={() => setSection(tab.id)}
            className={`min-h-[40px] px-1 sm:px-2 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-colors ${
              section === tab.id
                ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                : 'text-[var(--text-muted)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ===== КАЛЛИГРАФЫ ===== */}
      {section === 'masters' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base sm:text-lg font-semibold tabular-nums">
              Каллиграфы <span className="text-[var(--text-muted)] font-medium">· {filteredMasters.length}</span>
            </h2>
            <button
              type="button"
              onClick={() => setShowAddMaster(true)}
              className="min-h-[38px] px-3 rounded-xl bg-[#FF4D4D] text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Plus size={14} strokeWidth={2.5} />
              Свой
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredMasters.map((m) => {
              const meta = TRADITION_META[m.tradition];
              const portraitAsset = getMasterAsset(m.id);
              return (
                <article
                  key={m.id}
                  className="p-4 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] flex flex-col justify-between gap-3.5"
                >
                  <div className="flex gap-3.5 items-start">
                    <button
                      type="button"
                      onClick={() => onPeek({ type: 'master', id: m.id })}
                      className="w-20 h-24 shrink-0 rounded-2xl overflow-hidden focus-visible:outline-2 focus-visible:outline-[#FF4D4D]"
                      aria-label={`Открыть альбом: ${m.name}`}
                    >
                      <ReferenceImage
                        asset={portraitAsset}
                        userMediaId={m.referencePhotoId}
                        fallbackGlyph={m.nativeName.slice(0, 1)}
                        fallbackTradition={m.tradition}
                        fallbackTitle={m.name}
                        size="card"
                      />
                    </button>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="inline-flex items-center gap-1 pl-1 pr-2 py-0.5 rounded-full text-[10px] font-semibold leading-tight"
                          style={{ backgroundColor: meta.color, color: '#070102' }}
                        >
                          <TraditionFlowerBadge tradition={m.tradition} size={13} />
                          {meta.label}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onPeek({ type: 'master', id: m.id })}
                        className="text-base sm:text-lg font-semibold text-[var(--text)] text-left leading-snug hover:underline block"
                      >
                        {m.name}
                      </button>
                      <div className="text-xs text-[var(--text-muted)]" lang={m.lang}>
                        {m.nativeName}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] leading-snug">
                        {m.era}
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-[var(--text-muted)] leading-relaxed line-clamp-3">
                    {m.summary}
                  </p>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--divider)]">
                    <button
                      type="button"
                      onClick={() => onPeek({ type: 'master', id: m.id })}
                      className="min-h-[38px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-semibold"
                    >
                      Альбом
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onViewMasterProgress(m.id)}
                        className="min-h-[38px] px-3 rounded-xl bg-[var(--bg)] text-xs font-semibold inline-flex items-center gap-1"
                      >
                        Прогресс
                        <ArrowRight size={13} />
                      </button>
                      {m.isCustom && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteMaster(m.id)}
                          aria-label={`Удалить ${m.name}`}
                          className="min-w-[38px] min-h-[38px] rounded-xl bg-[var(--bg)] text-[#C82E2E] flex items-center justify-center"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="pt-2">
            <MasterComparator
              masters={masters}
              initialLeftId="wang-xizhi"
              initialRightId="zhao-mengfu"
            />
          </div>
        </div>
      )}

      {/* ===== ПОЧЕРКИ И СТИЛИ ===== */}
      {section === 'styles' && (
        <div className="space-y-5">
          {/* Подсказка для начинающих */}
          <div className="p-4 rounded-2xl bg-[#FFF8E6] dark:bg-[#2D2514] border border-[#F5BC2D]/50 dark:border-[#F5BC2D]/30 flex gap-3 items-start">
            <span className="w-9 h-9 rounded-xl bg-[#F5BC2D] text-[#070102] flex items-center justify-center shrink-0">
              <Compass size={18} />
            </span>
            <div className="space-y-1">
              <div className="text-sm font-semibold text-[var(--text)]">
                С какого почерка лучше начать
              </div>
              <p className="text-xs text-[var(--text)]/80 leading-relaxed">
                Для уверенного фундамента начните с уставного <strong>кайшу</strong> (или
                геометричного <strong>пханбончхе</strong> в хангыле): они ставят посадку кисти и
                чувство внутренних просветов. Затем переходите к живому ритму <strong>синшу</strong>,
                лишу или каны.
              </p>
            </div>
          </div>

          {/* Компактная хронология эпох */}
          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-[var(--text-muted)]">
              Хронология и связь эпох
            </h2>
            <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1 pr-6 rail-fade-mask">
              {EPOCH_TIMELINE.map((ep) => {
                const eMeta = TRADITION_META[ep.tradition];
                return (
                  <div
                    key={ep.period}
                    className="shrink-0 w-48 p-3 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] space-y-1.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <TraditionFlowerBadge tradition={ep.tradition} size={18} />
                      <span className="text-[10px] font-semibold text-[var(--text-muted)] tabular-nums">
                        {ep.period}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-[var(--text)] leading-snug">
                      {ep.title}
                    </div>
                    <div
                      className="inline-flex px-2 py-0.5 rounded-md text-[10px] font-semibold"
                      style={{ backgroundColor: eMeta.color, color: '#070102' }}
                    >
                      {ep.styleTag}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Карточки стилей с выразительными каллиграфическими векторными образцами */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredStyles.map((s) => {
              const meta = TRADITION_META[s.tradition];
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onPeek({ type: 'style', id: s.id })}
                  className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] text-left flex flex-col justify-between gap-3.5 hover:border-[var(--divider-strong)] transition-colors"
                >
                  <div className="w-full flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <TraditionFlowerBadge tradition={s.tradition} size={34} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <div className="text-base sm:text-lg font-semibold truncate">{s.name}</div>
                          {s.difficulty && (
                            <span
                              className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold leading-tight"
                              style={{ backgroundColor: meta.color, color: '#070102' }}
                            >
                              {s.difficulty}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] leading-snug">
                          {meta.label} · {s.era}
                        </div>
                      </div>
                    </div>
                    <span className="text-3xl font-medium shrink-0 leading-none" lang={s.lang}>
                      {s.nativeName.slice(0, 1)}
                    </span>
                  </div>

                  <div className="w-full flex items-center justify-between gap-3 p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)]">
                    <span className="text-xs text-[var(--text-muted)] leading-snug flex-1">
                      {s.strokeCharacter}
                    </span>
                    <StyleSpecimen kind={s.svgPathKey} />
                  </div>

                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">{s.summary}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ===== ОСНОВЫ И ИНТЕРАКТИВНЫЕ 8 ПРИНЦИПОВ 永 ===== */}
      {section === 'basics' && (
        <div className="space-y-6">
          <section className="p-4 sm:p-6 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-5">
            <div>
              <h2 className="text-xl font-semibold">Восемь правил иероглифа 永</h2>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Нажмите на любую черту прямо внутри иероглифа или в списке ниже — увидите
                траекторию входа, нажима и завершения кисти.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Большой интерактивный иероглиф 永 из 8 отдельных кликабельных черт */}
              <div className="lg:col-span-5 flex flex-col items-center">
                <div className="relative w-full max-w-[260px] aspect-square rounded-3xl bg-[var(--bg)] border border-[var(--divider-strong)] p-3">
                  {/* Сетка мицзыгэ */}
                  <svg
                    viewBox={YONG_VIEWBOX}
                    className="w-full h-full"
                    role="group"
                    aria-label="Интерактивный иероглиф 永 с восемью чертами"
                  >
                    <g stroke="#A82424" strokeOpacity="0.22" strokeWidth="1" fill="none">
                      <rect x="10" y="10" width="220" height="220" rx="10" />
                      <line x1="120" y1="10" x2="120" y2="230" strokeDasharray="4 4" />
                      <line x1="10" y1="120" x2="230" y2="120" strokeDasharray="4 4" />
                      <line x1="10" y1="10" x2="230" y2="230" strokeDasharray="3 5" strokeOpacity="0.14" />
                      <line x1="230" y1="10" x2="10" y2="230" strokeDasharray="3 5" strokeOpacity="0.14" />
                    </g>

                    {[...YONG_EIGHT_STROKES.map((st, idx) => ({ st, idx }))]
                      .sort((a, b) => Number(a.idx === activeYongIdx) - Number(b.idx === activeYongIdx))
                      .map(({ st, idx }) => {
                        const isActive = idx === activeYongIdx;
                        return (
                          <path
                            key={st.id}
                            d={st.pathInYong}
                            onClick={() => handleSelectYong(idx)}
                            role="button"
                            tabIndex={0}
                            aria-label={`Черта ${st.number}: ${st.chinese} ${st.ruName}`}
                            aria-pressed={isActive}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleSelectYong(idx);
                              }
                            }}
                            style={{
                              fill: isActive ? '#FF4D4D' : 'currentColor',
                              cursor: 'pointer',
                              transition: 'fill 160ms ease',
                            }}
                            className="text-[var(--text)] focus-visible:outline-none"
                          />
                        );
                      })}
                  </svg>
                </div>

                {/* Список 1–8 компактных кнопок */}
                <div className="mt-3 w-full max-w-[300px] grid grid-cols-4 gap-1.5">
                  {YONG_EIGHT_STROKES.map((st, idx) => {
                    const isActive = idx === activeYongIdx;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => handleSelectYong(idx)}
                        className={`min-h-[42px] px-1 rounded-xl text-xs font-semibold flex flex-col items-center justify-center transition-colors border ${
                          isActive
                            ? 'bg-[#FF4D4D] text-white border-[#FF4D4D]'
                            : 'bg-[var(--bg)] text-[var(--text)] border-[var(--divider)]'
                        }`}
                      >
                        <span className="tabular-nums text-[10px] leading-none opacity-85">
                          {st.number}. {st.chinese}
                        </span>
                        <span className="text-[10px] leading-tight mt-0.5 truncate max-w-full px-1">
                          {st.pinyin}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Карточка выбранной черты с траекторией и анимацией */}
              <div className="lg:col-span-7 p-4 sm:p-5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[#C82E2E] dark:text-[#FF8E8E]">
                      Черта {activeYong.number} из 8 · {activeYong.metaphor}
                    </div>
                    <h3 className="text-lg sm:text-xl font-semibold mt-0.5">
                      <span lang="zh-Hant" className="mr-1.5">
                        {activeYong.chinese}
                      </span>
                      {activeYong.ruName}
                    </h3>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5">
                      яп. <em>{activeYong.jaName}</em> · пиньинь: {activeYong.pinyin}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handlePlayStroke}
                    className="min-h-[40px] px-3 rounded-xl bg-[#FF4D4D] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                  >
                    <Play size={14} fill="currentColor" />
                    Ход кисти
                  </button>
                </div>

                {/* Иллюстрация отдельной черты + полупрозрачная траектория и 3 точки */}
                <div className="rounded-2xl bg-[var(--surface)] border border-[var(--divider)] p-3">
                  <svg
                    viewBox="0 0 220 150"
                    className="w-full h-36 sm:h-40 text-[var(--text)]"
                    aria-label={`Траектория черты ${activeYong.ruName}`}
                  >
                    <defs>
                      <marker
                        id="brushArrow"
                        viewBox="0 0 10 10"
                        refX="6"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1 L 10 5 L 0 9 z" fill="#FF4D4D" />
                      </marker>
                    </defs>

                    {/* Силуэт черты */}
                    <path d={activeYong.detailPath} fill="currentColor" opacity="0.22" />

                    {/* Анимированная центральная траектория */}
                    <path
                      key={`${activeYong.id}-${animSeq}`}
                      d={activeYong.centerlinePath}
                      fill="none"
                      stroke="#FF4D4D"
                      strokeWidth="4.5"
                      strokeLinecap="round"
                      markerEnd="url(#brushArrow)"
                      style={{ '--brush-len': activeYong.centerlineLength } as React.CSSProperties}
                      className={isAnimating || animSeq > 0 ? 'animate-brush-draw' : ''}
                    />

                    {/* Точка ① Вход */}
                    <circle
                      cx={activeYong.points.start.x}
                      cy={activeYong.points.start.y}
                      r="9"
                      fill="#070102"
                    />
                    <text
                      x={activeYong.points.start.x}
                      y={activeYong.points.start.y + 3.5}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="700"
                      fill="#FFFFFF"
                    >
                      1
                    </text>

                    {/* Точка ② Ведение и нажим */}
                    <circle
                      cx={activeYong.points.mid.x}
                      cy={activeYong.points.mid.y}
                      r="9"
                      fill="#F5BC2D"
                    />
                    <text
                      x={activeYong.points.mid.x}
                      y={activeYong.points.mid.y + 3.5}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="700"
                      fill="#070102"
                    >
                      2
                    </text>

                    {/* Точка ③ Завершение */}
                    <circle
                      cx={activeYong.points.end.x}
                      cy={activeYong.points.end.y}
                      r="9"
                      fill="#FF4D4D"
                    />
                    <text
                      x={activeYong.points.end.x}
                      y={activeYong.points.end.y + 3.5}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="700"
                      fill="#FFFFFF"
                    >
                      3
                    </text>
                  </svg>
                </div>

                {/* Подписи трёх фаз */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-[var(--surface)] space-y-0.5">
                    <div className="font-semibold text-[var(--text)]">① Вход (циби)</div>
                    <div className="text-[var(--text-muted)] leading-snug">
                      {activeYong.points.start.label}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--surface)] space-y-0.5">
                    <div className="font-semibold text-[var(--text)]">② Нажим (синби)</div>
                    <div className="text-[var(--text-muted)] leading-snug">
                      {activeYong.points.mid.label}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--surface)] space-y-0.5">
                    <div className="font-semibold text-[var(--text)]">③ Выход (шоуби)</div>
                    <div className="text-[var(--text-muted)] leading-snug">
                      {activeYong.points.end.label}
                    </div>
                  </div>
                </div>

                <p className="text-sm text-[var(--text)] leading-relaxed">{activeYong.desc}</p>
                <div className="p-3 rounded-xl bg-[#FFF8E6] dark:bg-[#2D2514] border border-[#F5BC2D]/40 text-xs text-[var(--text)] leading-relaxed">
                  {activeYong.tip}
                </div>
              </div>
            </div>
          </section>

          {/* Интерактивный Атлас приёмов и типов линий */}
          <StrokeAtlasBasics />

          {/* Галерея дополнительных базовых штрихов */}
          <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3.5">
            <h2 className="text-lg font-semibold">Дополнительные базовые приёмы кисти</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {EXTRA_BASIC_STROKES.map((st) => (
                <div
                  key={st.id}
                  className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-semibold text-[var(--text-muted)]">
                        {st.group}
                      </div>
                      <div className="text-sm font-semibold truncate">{st.name}</div>
                    </div>
                    <span className="text-base text-[var(--text-muted)] shrink-0" lang="zh-Hant">
                      {st.native}
                    </span>
                  </div>
                  <div className="h-20 rounded-xl bg-[var(--surface)] flex items-center justify-center p-2">
                    <svg viewBox="0 0 200 100" className="w-full h-full text-[var(--text)]" aria-hidden="true">
                      <path d={st.path} fill="currentColor" />
                    </svg>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">{st.desc}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-5 rounded-3xl bg-[var(--surface)] space-y-2.5">
              <h3 className="text-base font-semibold">Бумага</h3>
              <ul className="space-y-2 text-xs text-[var(--text-muted)] leading-relaxed">
                {MATERIAL_PRESETS.paper.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
            <div className="p-5 rounded-3xl bg-[var(--surface)] space-y-2.5">
              <h3 className="text-base font-semibold">Кисти</h3>
              <ul className="space-y-2 text-xs text-[var(--text-muted)] leading-relaxed">
                {MATERIAL_PRESETS.brush.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
            <div className="p-5 rounded-3xl bg-[var(--surface)] space-y-2.5">
              <h3 className="text-base font-semibold">Тушь</h3>
              <ul className="space-y-2 text-xs text-[var(--text-muted)] leading-relaxed">
                {MATERIAL_PRESETS.ink.map((ik) => (
                  <li key={ik}>{ik}</li>
                ))}
              </ul>
            </div>
          </section>

          <section className="p-4 sm:p-6 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-4">
            <div>
              <h2 className="text-lg sm:text-xl font-semibold">Путь ученика: как копировать памятник</h2>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Четыре классических шага (линьмо), которые ведут от внимательного взгляда к свободному письму по памяти.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {COPYING_PATH_STEPS.map((st) => (
                <div
                  key={st.step}
                  className="p-4 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C82E2E] dark:text-[#FF8E8E]">
                      <span className="w-5 h-5 rounded-md bg-[#FF4D4D] text-white inline-flex items-center justify-center text-[11px] tabular-nums">
                        {st.step}
                      </span>
                      {st.pinyin}
                    </span>
                    <span className="text-base font-medium text-[var(--text-muted)]" lang="zh-Hant">
                      {st.native}
                    </span>
                  </div>
                  <div className="text-sm font-semibold">{st.title}</div>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">{st.summary}</p>
                  <div className="text-[11px] text-[var(--text)]/80 pt-1 border-t border-[var(--divider)] leading-snug">
                    {st.tip}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <h2 className="text-lg font-semibold tabular-nums">
                Словарь терминов <span className="text-[var(--text-muted)] font-medium">· {filteredGlossary.length}</span>
              </h2>
              <label className="relative flex items-center w-full sm:w-64">
                <Search size={15} className="absolute left-3 text-[var(--text-muted)] pointer-events-none" />
                <input
                  type="search"
                  value={glossaryQuery}
                  onChange={(e) => setGlossaryQuery(e.target.value)}
                  placeholder="Найти термин..."
                  aria-label="Поиск по словарю терминов"
                  className="w-full min-h-[38px] pl-9 pr-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs focus:outline-none focus:ring-2 focus:ring-[#FF4D4D]/35 focus:border-[#FF4D4D]"
                />
              </label>
            </div>
            {filteredGlossary.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredGlossary.map((g) => (
                  <div key={g.term} className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-1">
                    <div className="text-sm font-semibold">{g.term}</div>
                    <p className="text-xs text-[var(--text-muted)] leading-relaxed">{g.def}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)] py-2">
                По запросу «{glossaryQuery}» терминов не найдено.
              </p>
            )}
          </section>

          <section className="p-5 rounded-3xl bg-[var(--surface)] space-y-2">
            <h2 className="text-base font-semibold">Источники и опора</h2>
            {REFERENCE_SOURCES.map((src) => (
              <div key={src.title} className="text-xs text-[var(--text-muted)] leading-relaxed">
                <strong className="text-[var(--text)]">{src.title}</strong> — {src.note}
              </div>
            ))}
          </section>
        </div>
      )}

      {/* ===== ПОРЯДОК ЧЕРТ И ЖИВАЯ КИСТЬ ===== */}
      {section === 'strokes' && (
        <div className="space-y-5">
          <section className="p-4 sm:p-6 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div className="space-y-1">
                <h2 className="text-xl font-semibold">Порядок черт и живая кисть</h2>
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  В режиме «Кайшу» доступна пошаговая анимация и квиз, а в «Синшу», «Цаошу» и
                  «Кисть» — обводка с нажимом от скорости и сохранением листа в Журнал.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
                {offlineCount > 0 && (
                  <div className="inline-flex items-center px-2.5 py-1.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-[11px] font-medium text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                    В памяти офлайн: {offlineCount} зн.
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenOfflinePacks) onOpenOfflinePacks();
                    else setShowPacksManager(true);
                  }}
                  className="min-h-[34px] px-3 rounded-xl bg-[#FF4D4D] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Package size={14} />
                  Скачать офлайн-пакеты
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-6">
                <StrokeOrderPlayer
                  char={strokeChar}
                  size={248}
                  packsVersion={packsVersion}
                  onCacheUpdated={() => void refreshOfflineCount()}
                  onEntrySaved={onEntrySaved}
                />
              </div>

              <div className="lg:col-span-6 space-y-4">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const chars = extractHanChars(customCharInput);
                    if (chars.length > 0) {
                      setStrokeChar(chars[0]);
                      setParsedQueue(chars.length > 1 ? chars : []);
                    } else {
                      const first = Array.from(customCharInput.trim())[0];
                      if (first) {
                        setStrokeChar(first);
                        setParsedQueue([]);
                      }
                    }
                  }}
                  className="space-y-2"
                >
                  <label
                    htmlFor="custom-stroke-char"
                    className="text-xs font-semibold text-[var(--text-muted)] block"
                  >
                    Ввести иероглиф или название памятника
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="custom-stroke-char"
                      type="text"
                      value={customCharInput}
                      onChange={(e) => setCustomCharInput(e.target.value)}
                      placeholder="Например: 蘭亭序 или 春風"
                      maxLength={24}
                      className="min-w-0 flex-1 min-h-[42px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF4D4D]/35 focus:border-[#FF4D4D]"
                    />
                    <button
                      type="submit"
                      className="shrink-0 min-h-[42px] px-4 rounded-xl bg-[#FF4D4D] text-white text-xs font-semibold whitespace-nowrap"
                    >
                      Показать
                    </button>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                    Любой из 9 500+ китайских и японских иероглифов (синдзитай) подгружается онлайн и
                    навсегда сохраняется в локальной памяти офлайн.
                  </p>
                </form>

                {/* Разбор строки знак за знаком (если введено несколько иероглифов) */}
                {parsedQueue.length > 1 && (
                  <div className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                        Разбор строки ({parsedQueue.length} зн.)
                      </span>
                      <button
                        type="button"
                        onClick={() => setParsedQueue([])}
                        className="text-[10px] font-semibold text-[var(--text-muted)] hover:text-[var(--text)]"
                      >
                        Убрать
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {parsedQueue.map((ch) => {
                        const active = strokeChar === ch;
                        return (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => setStrokeChar(ch)}
                            lang="zh-Hant"
                            className={`min-w-[40px] min-h-[40px] px-2 rounded-xl text-lg font-medium border transition-colors ${
                              active
                                ? 'bg-[#FF4D4D] text-white border-[#FF4D4D]'
                                : 'bg-[var(--surface)] text-[var(--text)] border-[var(--divider)]'
                            }`}
                          >
                            {ch}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Тематические наборы */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {STROKE_COLLECTIONS.map((col) => {
                      const active = collectionId === col.id;
                      return (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() => setCollectionId(col.id)}
                          className={`shrink-0 min-h-[34px] px-3 rounded-xl text-[11px] font-semibold whitespace-nowrap border transition-colors ${
                            active
                              ? 'bg-[var(--text)] text-[var(--bg)] border-[var(--text)]'
                              : 'bg-[var(--bg)] text-[var(--text-muted)] border-[var(--divider)] hover:text-[var(--text)]'
                          }`}
                        >
                          {col.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="text-[11px] text-[var(--text-muted)]">
                    {activeCollection.subtitle} · {activeCollection.chars.length} зн.
                  </div>

                  <div className="grid grid-cols-5 gap-1.5">
                    {activeCollection.chars.map((ch) => {
                      const active = strokeChar === ch;
                      return (
                        <button
                          key={`${activeCollection.id}-${ch}`}
                          type="button"
                          onClick={() => setStrokeChar(ch)}
                          lang="zh-Hant"
                          aria-pressed={active}
                          className={`min-h-[44px] rounded-xl text-xl font-medium border transition-colors ${
                            active
                              ? 'bg-[#FF4D4D] text-white border-[#FF4D4D]'
                              : 'bg-[var(--bg)] text-[var(--text)] border-[var(--divider)] hover:border-[var(--divider-strong)]'
                          }`}
                        >
                          {ch}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Модальное окно добавления своего мастера */}
      {showAddMaster && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowAddMaster(false)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleAddMaster}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain bg-[var(--bg)] rounded-t-3xl sm:rounded-3xl p-5 pb-28 sm:pb-6 space-y-3.5 sheet-enter"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">Добавить своего мастера</h3>
              <button
                type="button"
                onClick={() => setShowAddMaster(false)}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-[var(--surface)] flex items-center justify-center"
                aria-label="Закрыть"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {TRADITIONS_ORDER.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setMTradition(t)}
                  style={
                    mTradition === t
                      ? { backgroundColor: TRADITION_META[t].color, color: '#070102' }
                      : undefined
                  }
                  className={`min-h-[42px] rounded-xl text-xs font-semibold ${
                    mTradition === t ? '' : 'bg-[var(--surface)] text-[var(--text-muted)]'
                  }`}
                >
                  {TRADITION_META[t].label}
                </button>
              ))}
            </div>

            <input
              type="text"
              required
              value={mName}
              onChange={(e) => setMName(e.target.value)}
              placeholder="Имя мастера (например: Су Ши)"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm"
            />
            <input
              type="text"
              value={mNative}
              onChange={(e) => setMNative(e.target.value)}
              placeholder="Оригинальное написание (например: 蘇軾)"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm"
            />
            <input
              type="text"
              value={mEra}
              onChange={(e) => setMEra(e.target.value)}
              placeholder="Эпоха или век"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm"
            />
            <textarea
              rows={2}
              value={mSummary}
              onChange={(e) => setMSummary(e.target.value)}
              placeholder="Краткая заметка об особенностях письма"
              className="w-full p-3 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm resize-none"
            />
            <button
              type="submit"
              className="w-full min-h-[48px] rounded-xl bg-[#FF4D4D] text-white text-sm font-semibold"
            >
              Сохранить мастера
            </button>
          </form>
        </div>
      )}
      {showPacksManager && (
        <StrokePacksManager
          mode="modal"
          onClose={() => setShowPacksManager(false)}
          onPacksChanged={() => {
            setPacksVersion((v) => v + 1);
            void refreshOfflineCount();
          }}
        />
      )}
    </div>
  );
}
