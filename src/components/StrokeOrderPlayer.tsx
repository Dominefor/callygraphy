import { useCallback, useEffect, useRef, useState } from 'react';
import HanziWriter, { type CharacterJson } from 'hanzi-writer';
import {
  Brush,
  ChevronLeft,
  ChevronRight,
  Eraser,
  PenTool,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  PRACTICE_STYLES,
  type CalligraphyPracticeStyle,
} from '../data/strokeCollections';
import { getCachedStrokeDataWithLang, saveCachedStrokeData } from '../utils/db';
import { isJpPackInstalled } from '../services/strokePacks';
import { PressureBrushPad } from './PressureBrushPad';

interface StrokeOrderPlayerProps {
  char: string;
  size?: number;
  label?: string;
  packsVersion?: number;
  onCacheUpdated?: () => void;
  onEntrySaved?: () => void;
}

const memoryStrokeCache = new Map<string, { data: CharacterJson; source: 'local' | 'cache' | 'jp-pack' | 'cn-cdn' | 'ja-cdn' }>();

/**
 * 4-уровневая загрузка данных порядка черт с учётом предпочтительной традиции (Китай / Япония):
 * 1) при предпочтении 'jp' — сначала проверяет локальный пакет jp-extra в IndexedDB
 * 2) локальный офлайн-бандл ./strokes/<char>.json
 * 3) кэш в IndexedDB (strokeCache)
 * 4) онлайн: китайская база hanzi-writer-data@2.0.1 или японская hanzi-writer-data-ja → сохраняет в IndexedDB
 */
async function loadCharDataOfflineFirst(
  ch: string,
  preferLang: 'cn' | 'jp',
  onCached?: () => void
): Promise<{ data: CharacterJson; source: 'local' | 'cache' | 'jp-pack' | 'cn-cdn' | 'ja-cdn' }> {
  const memKey = `${preferLang}:${ch}`;
  if (memoryStrokeCache.has(memKey)) {
    return memoryStrokeCache.get(memKey)!;
  }

  // If user explicitly chose Japanese stroke order, check IndexedDB JP pack first
  if (preferLang === 'jp') {
    const jpHit = await getCachedStrokeDataWithLang(ch, 'jp');
    if (jpHit && jpHit.lang === 'jp') {
      const data = jpHit.data as CharacterJson;
      if (data && Array.isArray(data.strokes)) {
        const res = { data, source: 'jp-pack' as const };
        memoryStrokeCache.set(memKey, res);
        return res;
      }
    }
  }

  // 1. Локальный бандл ./strokes/<char>.json
  try {
    const localRes = await fetch(`./strokes/${encodeURIComponent(ch)}.json`);
    if (localRes.ok) {
      const data = (await localRes.json()) as CharacterJson;
      if (data && Array.isArray(data.strokes)) {
        const res = { data, source: 'local' as const };
        memoryStrokeCache.set(memKey, res);
        return res;
      }
    }
  } catch {
    // fallback next
  }

  // 2. Кэш IndexedDB (пакеты и одиночно сохранённые знаки)
  const cached = await getCachedStrokeDataWithLang(ch, preferLang);
  if (cached) {
    const data = cached.data as CharacterJson;
    if (data && Array.isArray(data.strokes)) {
      const res = {
        data,
        source: (cached.lang === 'jp' ? 'jp-pack' : 'cache') as 'jp-pack' | 'cache',
      };
      memoryStrokeCache.set(memKey, res);
      return res;
    }
  }

  // 3 & 4. Онлайн CDN с автосохранением в IndexedDB
  if (typeof navigator !== 'undefined' && navigator.onLine !== false) {
    const cnCandidate = {
      url: `https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0.1/${encodeURIComponent(ch)}.json`,
      source: 'cn-cdn' as const,
      lang: 'cn' as const,
    };
    const jaCandidate = {
      url: `https://cdn.jsdelivr.net/gh/mnako/hanzi-writer-data-ja@master/data/${encodeURIComponent(ch)}.json`,
      source: 'ja-cdn' as const,
      lang: 'jp' as const,
    };
    const candidates = preferLang === 'jp' ? [jaCandidate, cnCandidate] : [cnCandidate, jaCandidate];

    for (const c of candidates) {
      try {
        const res = await fetch(c.url, { signal: AbortSignal.timeout(9000) });
        if (!res.ok) continue;
        const data = (await res.json()) as CharacterJson;
        if (data && Array.isArray(data.strokes) && data.strokes.length > 0) {
          const out = { data, source: c.source };
          memoryStrokeCache.set(memKey, out);
          await saveCachedStrokeData(ch, data, { lang: c.lang });
          onCached?.();
          return out;
        }
      } catch {
        // try next source
      }
    }
  }

  throw new Error('Данные для этого иероглифа недоступны офлайн');
}

function isDarkMode(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

/**
 * Интерактивный проигрыватель порядка написания черт с переключателем стиля
 * (Кайшу / Синшу / Цаошу / Кисть) и встроенным холстом «Обводка живой кистью».
 */
export function StrokeOrderPlayer({
  char,
  size = 240,
  label,
  packsVersion = 0,
  onCacheUpdated,
  onEntrySaved,
}: StrokeOrderPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const writerRef = useRef<HanziWriter | null>(null);
  const onCacheUpdatedRef = useRef(onCacheUpdated);
  onCacheUpdatedRef.current = onCacheUpdated;

  const [practiceStyle, setPracticeStyle] = useState<CalligraphyPracticeStyle>('kaishu');
  const [freeBrushInKaishu, setFreeBrushInKaishu] = useState(false);
  const [hasJpPack, setHasJpPack] = useState(false);
  const [preferLang, setPreferLang] = useState<'cn' | 'jp'>('cn');

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [dataSourceLabel, setDataSourceLabel] = useState<string | null>(null);
  const [totalStrokes, setTotalStrokes] = useState(0);
  const [currentStroke, setCurrentStroke] = useState(0);
  const [speed, setSpeed] = useState<0.5 | 1 | 2>(1);
  const [highlightRadical, setHighlightRadical] = useState(false);
  const [hasRadical, setHasRadical] = useState(false);
  const [mode, setMode] = useState<'view' | 'quiz'>('view');
  const [quizMessage, setQuizMessage] = useState<string | null>(null);

  useEffect(() => {
    memoryStrokeCache.clear();
    isJpPackInstalled()
      .then((installed) => {
        setHasJpPack(installed);
        if (!installed) setPreferLang('cn');
      })
      .catch(() => setHasJpPack(false));
  }, [packsVersion]);

  const cleanChar = Array.from(char.trim())[0] ?? '永';
  const showBrushPad = practiceStyle !== 'kaishu' || freeBrushInKaishu;
  const activeStyleMeta =
    PRACTICE_STYLES.find((s) => s.id === practiceStyle) ?? PRACTICE_STYLES[0];

  const getColors = useCallback(() => {
    const dark = isDarkMode();
    return {
      strokeColor: dark ? '#F4EFEF' : '#181210',
      outlineColor: dark ? 'rgba(244,239,239,0.18)' : 'rgba(24,18,16,0.13)',
      highlightColor: '#FF4D4D',
      drawingColor: dark ? '#F5C74B' : '#A82424',
      radicalColor: highlightRadical ? (dark ? '#FF7575' : '#A82424') : null,
    };
  }, [highlightRadical]);

  useEffect(() => {
    if (showBrushPad) return;
    const el = containerRef.current;
    if (!el) return;

    el.innerHTML = '';
    writerRef.current = null;
    setStatus('loading');
    setDataSourceLabel(null);
    setTotalStrokes(0);
    setCurrentStroke(0);
    setMode('view');
    setQuizMessage(null);

    let cancelled = false;
    const colors = getColors();

    try {
      const writer = HanziWriter.create(el, cleanChar, {
        width: size,
        height: size,
        padding: 18,
        showOutline: true,
        showCharacter: true,
        strokeAnimationSpeed: speed,
        delayBetweenStrokes: Math.round(280 / speed),
        strokeColor: colors.strokeColor,
        outlineColor: colors.outlineColor,
        highlightColor: colors.highlightColor,
        drawingColor: colors.drawingColor,
        radicalColor: colors.radicalColor,
        charDataLoader: (ch, onLoad, onError) => {
          loadCharDataOfflineFirst(ch, preferLang, () => onCacheUpdatedRef.current?.())
            .then(({ data, source }) => {
              if (!cancelled) {
                setTotalStrokes(data.strokes.length);
                setHasRadical(Boolean(data.radStrokes && data.radStrokes.length > 0));
                setDataSourceLabel(
                  source === 'jp-pack'
                    ? 'Японский пакет (синдзитай / кана) · офлайн'
                    : source === 'ja-cdn'
                    ? 'Японская база (синдзитай) · сохранено офлайн'
                    : source === 'cn-cdn'
                    ? 'Загружено онлайн · сохранено офлайн'
                    : null
                );
                setStatus('ready');
              }
              onLoad(data);
            })
            .catch((err) => {
              if (!cancelled) {
                setStatus('error');
              }
              onError(err);
            });
        },
      });
      writerRef.current = writer;
    } catch {
      if (!cancelled) setStatus('error');
    }

    return () => {
      cancelled = true;
      writerRef.current?.cancelQuiz();
      writerRef.current = null;
      if (el) el.innerHTML = '';
    };
  }, [cleanChar, size, showBrushPad, preferLang, packsVersion]); // Do not recreate writer on speed/color tweaks

  useEffect(() => {
    const w = writerRef.current;
    if (!w || status !== 'ready' || showBrushPad) return;
    const dark = isDarkMode();
    void w.updateColor('radicalColor', highlightRadical ? (dark ? '#FF7575' : '#A82424') : null);
  }, [highlightRadical, status, showBrushPad]);

  useEffect(() => {
    const w = writerRef.current;
    if (!w || showBrushPad) return;
    w._options.strokeAnimationSpeed = speed;
    w._options.delayBetweenStrokes = Math.round(280 / speed);
  }, [speed, showBrushPad]);

  const handleSelectStyle = (next: CalligraphyPracticeStyle) => {
    setPracticeStyle(next);
    if (next !== 'kaishu') {
      setFreeBrushInKaishu(false);
    }
  };

  const handleAnimateAll = () => {
    const w = writerRef.current;
    if (!w || status !== 'ready') return;
    if (mode === 'quiz') {
      w.cancelQuiz();
      setMode('view');
    }
    setQuizMessage(null);
    setCurrentStroke(0);
    void w.showOutline();
    void w.animateCharacter({
      onComplete: (res) => {
        if (!res.canceled) setCurrentStroke(totalStrokes);
      },
    });
  };

  const handleStep = (delta: -1 | 1) => {
    const w = writerRef.current;
    if (!w || status !== 'ready' || totalStrokes === 0) return;
    if (mode === 'quiz') {
      w.cancelQuiz();
      setMode('view');
    }
    setQuizMessage(null);
    const next =
      currentStroke === 0
        ? delta > 0
          ? 1
          : totalStrokes
        : Math.max(1, Math.min(totalStrokes, currentStroke + delta));
    setCurrentStroke(next);
    void w.showOutline();
    void w.hideCharacter();
    void w.animateStroke(next - 1);
  };

  const handleToggleQuiz = () => {
    const w = writerRef.current;
    if (!w || status !== 'ready') return;
    if (mode === 'quiz') {
      w.cancelQuiz();
      setMode('view');
      setQuizMessage(null);
      void w.showCharacter();
      return;
    }
    setMode('quiz');
    setCurrentStroke(0);
    setQuizMessage('Проведите первую черту пальцем или мышкой прямо по листу.');
    void w.quiz({
      showHintAfterMisses: 2,
      highlightOnComplete: true,
      leniency: 1.25,
      onCorrectStroke: (data) => {
        const done = data.strokeNum + 1;
        setCurrentStroke(done);
        if (data.strokesRemaining > 0) {
          setQuizMessage(`Отлично! Черта ${done} из ${totalStrokes} верна.`);
        }
      },
      onMistake: (data) => {
        setQuizMessage(`Попробуйте снова: черта ${data.strokeNum + 1} (подсказка после 2 ошибок).`);
      },
      onComplete: (summary) => {
        setCurrentStroke(totalStrokes);
        setQuizMessage(
          summary.totalMistakes === 0
            ? `Безупречно! Все ${totalStrokes} черт выполнены без единой ошибки.`
            : `Готово! Иероглиф написан (ошибок: ${summary.totalMistakes}).`
        );
      },
    });
  };

  const handleResetQuiz = () => {
    const w = writerRef.current;
    if (!w || status !== 'ready') return;
    w.cancelQuiz();
    setMode('view');
    setCurrentStroke(0);
    setQuizMessage(null);
    void w.showOutline();
    void w.showCharacter();
  };

  return (
    <div className="space-y-3.5">
      {label && (
        <div className="text-xs text-[var(--text-muted)] text-center sm:text-left">{label}</div>
      )}

      {/* Компактный переключатель стиля: Кайшу | Синшу | Цаошу | Кисть */}
      <div
        className="w-full max-w-[340px] mx-auto grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--bg)] border border-[var(--divider)]"
        role="tablist"
        aria-label="Стиль написания"
      >
        {PRACTICE_STYLES.map((st) => {
          const active = practiceStyle === st.id;
          return (
            <button
              key={st.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleSelectStyle(st.id)}
              className={`min-h-[34px] px-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                active
                  ? 'bg-[#D93232] text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {st.label}
            </button>
          );
        })}
      </div>

      {/* Переключатель источника порядка черт (появляется после установки японского пакета) */}
      {hasJpPack && !showBrushPad && (
        <div
          className="w-full max-w-[340px] mx-auto grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg)] border border-[var(--divider)]"
          role="group"
          aria-label="Традиция порядка черт"
        >
          {(
            [
              { id: 'cn', label: 'Китай (кайшу)' },
              { id: 'jp', label: 'Япония (синдзитай / кана)' },
            ] as const
          ).map((opt) => {
            const active = preferLang === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setPreferLang(opt.id)}
                className={`min-h-[32px] px-1.5 rounded-lg text-[10px] sm:text-[11px] font-semibold leading-tight transition-colors ${
                  active
                    ? 'bg-[var(--text)] text-[var(--bg)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Честная методическая пометка для Синшу / Цаошу / Кисть */}
      {practiceStyle !== 'kaishu' && (
        <div className="p-2.5 rounded-xl bg-[#FFF8E6] dark:bg-[#2D2514] border border-[#F5BC2D]/40 text-[11px] text-[var(--text)] leading-snug">
          {activeStyleMeta.note}
        </div>
      )}

      {showBrushPad ? (
        <div className="space-y-2.5">
          {practiceStyle === 'kaishu' && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setFreeBrushInKaishu(false)}
                className="min-h-[34px] px-3 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-[11px] font-semibold text-[var(--text)]"
              >
                ← Вернуться к порядку черт
              </button>
            </div>
          )}
          <PressureBrushPad
            char={cleanChar}
            style={practiceStyle}
            size={size}
            onSaved={onEntrySaved}
          />
        </div>
      ) : (
        <>
          {/* Чистая карточка рисовой бумаги без сетки */}
          <div className="flex flex-col items-center">
            <div
              className="relative rounded-3xl border border-[#8A6D46]/25 dark:border-[#E5D3B3]/20 bg-[#FCF7EC] dark:bg-[#211B15] flex items-center justify-center overflow-hidden select-none touch-none"
              style={{
                width: size + 16,
                height: size + 16,
              }}
            >
              <div ref={containerRef} className="relative z-10" />

              {status === 'loading' && (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-[var(--text-muted)]">
                  Загружаю контур...
                </div>
              )}

              {status === 'error' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center gap-2">
                  <span
                    className="text-6xl leading-none text-[var(--text)]"
                    lang="zh-Hant"
                    style={{ fontFamily: "'Noto Serif TC', 'Songti TC', serif" }}
                  >
                    {cleanChar}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] leading-snug">
                    Нет данных порядка черт для «{cleanChar}» (проверьте интернет или попробуйте «Свободную кисть»).
                  </span>
                </div>
              )}
            </div>

            {status === 'ready' && (
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-xs text-[var(--text-muted)] tabular-nums">
                <span className="font-semibold text-[var(--text)]">{cleanChar}</span>
                <span>·</span>
                <span>
                  {currentStroke > 0
                    ? `Черта ${currentStroke} из ${totalStrokes}`
                    : `Всего черт: ${totalStrokes}`}
                </span>
                {mode === 'quiz' && (
                  <span className="px-1.5 py-0.5 rounded bg-[#A82424] text-white text-[10px] font-semibold">
                    Тренировка
                  </span>
                )}
              </div>
            )}

            {dataSourceLabel && (
              <div className="mt-1 text-[10px] text-[var(--text-muted)] text-center">
                {dataSourceLabel}
              </div>
            )}
          </div>

          {/* Основные кнопки */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              disabled={status !== 'ready'}
              onClick={handleAnimateAll}
              className="min-h-[42px] px-3 rounded-xl bg-[#D93232] disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Play size={14} fill="currentColor" />
              Старт
            </button>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={status !== 'ready'}
                onClick={() => handleStep(-1)}
                aria-label="Предыдущая черта"
                className="min-h-[42px] rounded-xl bg-[var(--surface)] border border-[var(--divider)] disabled:opacity-45 flex items-center justify-center"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                disabled={status !== 'ready'}
                onClick={() => handleStep(1)}
                aria-label="Следующая черта"
                className="min-h-[42px] rounded-xl bg-[var(--surface)] border border-[var(--divider)] disabled:opacity-45 flex items-center justify-center"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <button
              type="button"
              disabled={status !== 'ready'}
              onClick={handleToggleQuiz}
              className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition-colors disabled:opacity-45 ${
                mode === 'quiz'
                  ? 'bg-[#A82424] text-white border-[#A82424]'
                  : 'bg-[var(--surface)] text-[var(--text)] border-[var(--divider)]'
              }`}
            >
              {mode === 'quiz' ? <Eraser size={14} /> : <PenTool size={14} />}
              {mode === 'quiz' ? 'Стоп' : 'Тренировка'}
            </button>

            <button
              type="button"
              disabled={status !== 'ready'}
              onClick={handleResetQuiz}
              className="min-h-[42px] px-3 rounded-xl bg-[var(--surface)] border border-[var(--divider)] disabled:opacity-45 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <RotateCcw size={13} />
              Сброс
            </button>
          </div>

          {/* Скорость, подсветка ключа и переход к свободной кисти */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--surface)] border border-[var(--divider)]">
              {([0.5, 1, 2] as const).map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setSpeed(sp)}
                  className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold tabular-nums transition-colors ${
                    speed === sp
                      ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {sp}×
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!hasRadical || status !== 'ready'}
                onClick={() => setHighlightRadical((v) => !v)}
                className={`min-h-[36px] px-3 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 border transition-colors disabled:opacity-40 ${
                  highlightRadical
                    ? 'bg-[#A82424] text-white border-[#A82424]'
                    : 'bg-[var(--surface)] text-[var(--text)] border-[var(--divider)]'
                }`}
              >
                <Sparkles size={13} />
                Ключ
              </button>

              <button
                type="button"
                onClick={() => setFreeBrushInKaishu(true)}
                className="min-h-[36px] px-3 rounded-xl bg-[var(--surface)] text-[var(--text)] border border-[var(--divider)] hover:border-[var(--divider-strong)] text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <Brush size={13} />
                Свободная кисть
              </button>
            </div>
          </div>

          {quizMessage && (
            <div className="p-3 rounded-xl bg-[#FFF8E6] dark:bg-[#2D2514] border border-[#F5BC2D]/45 text-xs text-[var(--text)] leading-relaxed">
              {quizMessage}
            </div>
          )}
        </>
      )}
    </div>
  );
}
