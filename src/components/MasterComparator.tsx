import { useState } from 'react';
import { Columns2 } from 'lucide-react';
import { TRADITION_META } from '../data/catalog';
import { MASTER_STROKE_PROFILES, type CorpusGeometry } from '../data/strokeAtlas';
import type { MasterProfile } from '../types/models';
import { TraditionFlowerBadge } from './brand/TraditionFlowerBadge';

interface MasterComparatorProps {
  masters: MasterProfile[];
  initialLeftId?: string;
  initialRightId?: string;
  compact?: boolean;
}

const QUICK_PAIRS: Array<{ label: string; a: string; b: string }> = [
  { label: 'Ван Сичжи vs Чжао Мэнфу', a: 'wang-xizhi', b: 'zhao-mengfu' },
  { label: 'Оуян Сюнь vs Янь Чжэньцин', a: 'ouyang-xun', b: 'yan-zhenqing' },
  { label: 'Ми Фу vs Рёкан', a: 'mi-fu', b: 'ryokan' },
  { label: 'Ким Чон Хи vs Хан Хо', a: 'kim-jeong-hui', b: 'han-ho' },
];

/**
 * Схематичный «силуэт корпуса знака» (коробка пропорций и наклонов плеча,
 * кривизна боковых стен нэйе/вайто и характер углов — без фоновых сеток).
 */
function CorpusSilhouetteSvg({
  corpus,
  accentColor,
  label,
}: {
  corpus: CorpusGeometry;
  accentColor: string;
  label: string;
}) {
  const cx = 90;
  const cy = 46;
  const halfW = 36 * corpus.widthRatio;
  const halfH = 29 * corpus.heightRatio;
  const tilt = corpus.shoulderTilt * 0.6;
  const skewX = corpus.flare === 'skew' ? 7 : 0;

  const tlX = cx - halfW + skewX * 0.5;
  const tlY = cy - halfH + tilt;
  const trX = cx + halfW + skewX * 0.5;
  const trY = cy - halfH - tilt;
  const blX = cx - halfW - skewX * 0.5;
  const blY = cy + halfH + tilt * 0.45;
  const brX = cx + halfW - skewX * 0.5;
  const brY = cy + halfH - tilt * 0.45;

  const sideCurve =
    corpus.flare === 'in'
      ? 6.5
      : corpus.flare === 'out'
      ? -7.5
      : corpus.flare === 'skew'
      ? -3.5
      : 0;

  const horizW = Math.max(2.6, corpus.strokeWeight * corpus.horizRatio);
  const vertW = Math.max(3.2, corpus.strokeWeight);
  const lineCap = corpus.cornerStyle === 'sharp' ? 'square' : 'round';
  const lineJoin = corpus.cornerStyle === 'sharp' ? 'miter' : 'round';

  // Левая и правая стены (демонстрируют нэйе / вайто)
  const leftWall = `M ${tlX} ${tlY} Q ${tlX + sideCurve} ${(tlY + blY) / 2} ${blX} ${blY}`;
  const rightWall = `M ${trX} ${trY} Q ${trX - sideCurve} ${(trY + brY) / 2} ${brX} ${brY}`;
  // Верхняя и нижняя перекладины (показывают подъём плеча и толщину горизонталей)
  const topBar = `M ${tlX - 2} ${tlY} L ${trX + 2} ${trY}`;
  const midBar = `M ${tlX + 4} ${(tlY + blY) / 2 + tilt * 0.5} L ${trX - 4} ${(trY + brY) / 2 - tilt * 0.5}`;
  const botBar = `M ${blX} ${blY} L ${brX} ${brY}`;
  const frameFill = `${topBar} Q ${trX - sideCurve} ${(trY + brY) / 2} ${brX} ${brY} L ${blX} ${blY} Q ${tlX + sideCurve} ${(tlY + blY) / 2} ${tlX} ${tlY} Z`;

  return (
    <svg
      viewBox="0 0 180 92"
      className="w-full h-24 text-[#181210] dark:text-[#F4EFEA]"
      aria-label={`Силуэт корпуса: ${label}`}
    >
      {/* Лёгкий тон корпуса без сетки */}
      <path d={frameFill} fill={accentColor} fillOpacity="0.16" />
      <path
        d={leftWall}
        fill="none"
        stroke="currentColor"
        strokeWidth={vertW}
        strokeLinecap={lineCap}
      />
      <path
        d={rightWall}
        fill="none"
        stroke="currentColor"
        strokeWidth={vertW}
        strokeLinecap={lineCap}
        strokeLinejoin={lineJoin}
      />
      <path
        d={topBar}
        fill="none"
        stroke="currentColor"
        strokeWidth={horizW}
        strokeLinecap={lineCap}
      />
      <path
        d={midBar}
        fill="none"
        stroke="currentColor"
        strokeWidth={Math.max(2, horizW * 0.78)}
        strokeLinecap={lineCap}
      />
      <path
        d={botBar}
        fill="none"
        stroke="currentColor"
        strokeWidth={Math.max(2.4, horizW * 0.9)}
        strokeLinecap={lineCap}
      />
    </svg>
  );
}

/**
 * Интерактивный мини-сравнитель штрихов «Мастер А vs Мастер Б».
 * Сравнивает точку, горизонталь, поворот и общий силуэт корпуса знака.
 */
export function MasterComparator({
  masters,
  initialLeftId = 'wang-xizhi',
  initialRightId = 'zhao-mengfu',
  compact = false,
}: MasterComparatorProps) {
  const available = masters.filter((m) => Boolean(MASTER_STROKE_PROFILES[m.id]));
  const [leftId, setLeftId] = useState(
    MASTER_STROKE_PROFILES[initialLeftId] ? initialLeftId : available[0]?.id ?? 'wang-xizhi'
  );
  const [rightId, setRightId] = useState(
    MASTER_STROKE_PROFILES[initialRightId] ? initialRightId : available[1]?.id ?? 'zhao-mengfu'
  );

  if (available.length < 2) return null;

  const leftMaster = available.find((m) => m.id === leftId) ?? available[0];
  const rightMaster = available.find((m) => m.id === rightId) ?? available[1];
  const leftProfile = MASTER_STROKE_PROFILES[leftMaster.id];
  const rightProfile = MASTER_STROKE_PROFILES[rightMaster.id];

  const rows: Array<{
    key: 'dot' | 'horiz' | 'turn';
    label: string;
  }> = [
    { key: 'dot', label: 'Точка' },
    { key: 'horiz', label: 'Горизонталь' },
    { key: 'turn', label: 'Поворот и крюк' },
  ];

  return (
    <section
      className={`${
        compact ? 'p-3.5 sm:p-4' : 'p-4 sm:p-5'
      } rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-4`}
    >
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Columns2 size={17} className="text-[#C82E2E] dark:text-[#FF8E8E] shrink-0" />
          <h3 className="text-sm sm:text-base font-semibold">
            Сравнитель штрихов: Мастер А vs Мастер Б
          </h3>
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          Выберите любых двух каллиграфов, чтобы сопоставить их точку, горизонталь, поворот и силуэт корпуса знака.
        </p>
      </div>

      {/* Быстрые пары сравнения */}
      <div className="flex flex-wrap gap-1.5">
        {QUICK_PAIRS.map((pair) => {
          const active = leftId === pair.a && rightId === pair.b;
          return (
            <button
              key={pair.label}
              type="button"
              onClick={() => {
                setLeftId(pair.a);
                setRightId(pair.b);
              }}
              className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                active
                  ? 'bg-[#FF4D4D] text-white border-[#FF4D4D]'
                  : 'bg-[var(--bg)] text-[var(--text-muted)] border-[var(--divider)] hover:text-[var(--text)]'
              }`}
            >
              {pair.label}
            </button>
          );
        })}
      </div>

      {/* Селекторы Мастер А и Мастер Б */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <label className="space-y-1">
          <span className="text-[10px] font-semibold text-[var(--text-muted)]">Мастер А</span>
          <select
            value={leftId}
            onChange={(e) => setLeftId(e.target.value)}
            aria-label="Выбрать Мастера А"
            className="w-full min-h-[40px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs sm:text-sm font-medium text-[var(--text)]"
          >
            {available.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.nativeName})
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-[10px] font-semibold text-[var(--text-muted)]">Мастер Б</span>
          <select
            value={rightId}
            onChange={(e) => setRightId(e.target.value)}
            aria-label="Выбрать Мастера Б"
            className="w-full min-h-[40px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs sm:text-sm font-medium text-[var(--text)]"
          >
            {available.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.nativeName})
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Шапки выбранных мастеров + ключевые термины */}
      <div className="grid grid-cols-2 gap-2.5">
        {[
          { m: leftMaster, p: leftProfile },
          { m: rightMaster, p: rightProfile },
        ].map(({ m, p }, idx) => (
          <div
            key={`${m.id}-${idx}`}
            className="p-2.5 sm:p-3 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-1.5 min-w-0"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <TraditionFlowerBadge tradition={m.tradition} size={18} />
              <span className="text-xs font-semibold truncate">{m.name}</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {p.keyTerms.slice(0, 3).map((t) => (
                <span
                  key={t}
                  className="px-1.5 py-0.5 rounded bg-[var(--surface)] text-[10px] font-medium text-[var(--text-muted)] leading-tight"
                >
                  {t}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Ряды сравнения: Точка, Горизонталь, Поворот */}
      <div className="space-y-2.5">
        {rows.map((row) => {
          const leftStroke = leftProfile.strokes.find((s) => s.kind === row.key);
          const rightStroke = rightProfile.strokes.find((s) => s.kind === row.key);
          if (!leftStroke || !rightStroke) return null;

          return (
            <div key={row.key} className="space-y-1">
              <div className="text-[11px] font-semibold text-[var(--text-muted)]">{row.label}</div>
              <div className="grid grid-cols-2 gap-2.5">
                {[leftStroke, rightStroke].map((st, idx) => (
                  <div
                    key={idx}
                    className="p-2 rounded-2xl bg-[#FCF9F2] dark:bg-[#1E1915] border border-[#E6D9C2]/75 dark:border-[#3A3128] space-y-1"
                  >
                    <div className="h-[60px] flex items-center justify-center">
                      <svg
                        viewBox="0 0 180 76"
                        className="w-full h-full text-[#181210] dark:text-[#F4EFEA]"
                        aria-hidden="true"
                      >
                        {st.accentPath && (
                          <path
                            d={st.accentPath}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                            strokeOpacity={st.accentOpacity ?? 0.38}
                          />
                        )}
                        <path d={st.path} fill="currentColor" />
                      </svg>
                    </div>
                    <div className="text-[10px] font-medium text-center text-[#5A4E45] dark:text-[#C8C0B8] leading-tight">
                      {st.label}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}

        {/* Силуэт корпуса знака */}
        <div className="space-y-1">
          <div className="text-[11px] font-semibold text-[var(--text-muted)]">
            Общий силуэт корпуса знака
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {[
              { m: leftMaster, p: leftProfile },
              { m: rightMaster, p: rightProfile },
            ].map(({ m, p }, idx) => (
              <div
                key={`corpus-${m.id}-${idx}`}
                className="p-2.5 rounded-2xl bg-[#FCF9F2] dark:bg-[#1E1915] border border-[#E6D9C2]/75 dark:border-[#3A3128] space-y-1"
              >
                <CorpusSilhouetteSvg
                  corpus={p.corpus}
                  accentColor={TRADITION_META[m.tradition].color}
                  label={p.corpus.label}
                />
                <div className="text-[10px] font-semibold text-center text-[var(--text)] leading-tight">
                  {p.corpus.label}
                </div>
                <p className="text-[10px] text-center text-[#5A4E45] dark:text-[#C8C0B8] leading-snug">
                  {p.corpusSummary}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
