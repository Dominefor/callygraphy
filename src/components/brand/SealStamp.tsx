import { useId, useMemo } from 'react';
import type { SealProfile } from '../../types/models';

interface SealStampProps {
  seal: SealProfile;
  size?: number;
  className?: string;
}

export interface SealSpeckle {
  x: number;
  y: number;
  r: number;
  alpha: number;
}

/**
 * Детерминированный PRNG на основе текста печати (Mulberry32).
 * Гарантирует, что фактура оттиска не «дёргается» при перерендерах
 * и совпадает между SVG-превью и экспортом на Canvas.
 */
export function hashSealSeed(text: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1337;
}

export function createSealPrng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Генерирует редкие, деликатные органические микропробелы красной пасты
 * (покрытие ~4–8% площади, размер точки 0.45–1.25px в базовом масштабе 68px,
 * чуть чаще у внешнего края резного камня и изредка внутри линий).
 */
export function generateSealSpeckles(
  text: string,
  width: number,
  height: number,
  shape: SealProfile['shape']
): SealSpeckle[] {
  const rand = createSealPrng(hashSealSeed(text || '夢'));
  const scale = Math.max(0.55, height / 68);
  // Примерно 38–58 деликатных точек при size=68 → покрытие ~4–7% площади без «наждачки»
  const totalCount = Math.round(Math.max(24, Math.min(110, 44 * scale)));
  const cx = width / 2;
  const cy = height / 2;
  const rx = width / 2;
  const ry = height / 2;
  const isRound = shape === 'circle' || shape === 'oval';

  const specks: SealSpeckle[] = [];
  for (let i = 0; i < totalCount; i++) {
    // 60% точек мягко тяготеют к краю печати, 40% — редкие внутри
    const nearEdge = rand() < 0.6;
    let px = 0;
    let py = 0;

    if (isRound) {
      const angle = rand() * Math.PI * 2;
      const distFactor = nearEdge ? 0.72 + rand() * 0.25 : Math.sqrt(rand()) * 0.78;
      px = cx + Math.cos(angle) * rx * distFactor;
      py = cy + Math.sin(angle) * ry * distFactor;
    } else if (nearEdge) {
      const side = Math.floor(rand() * 4);
      const band = rand() * (height * 0.14);
      const pos = rand();
      if (side === 0) {
        px = pos * width;
        py = band;
      } else if (side === 1) {
        px = pos * width;
        py = height - band;
      } else if (side === 2) {
        px = band;
        py = pos * height;
      } else {
        px = width - band;
        py = pos * height;
      }
    } else {
      px = width * (0.1 + rand() * 0.8);
      py = height * (0.1 + rand() * 0.8);
    }

    const r = (0.45 + rand() * 0.9) * Math.min(1.5, scale * 0.95);
    const alpha = 0.25 + rand() * 0.3; // 0.25–0.55
    specks.push({ x: px, y: py, r, alpha });
  }
  return specks;
}

/**
 * Личная красная печать каллиграфа (инкан / чжан).
 * - ВСЕГДА один единый цвет пасты (без двух оттенков красного).
 * - Строгие каменные углы (rx 2–4px для квадрата, как резной камень шоушань).
 * - Аутентичная «Фактура живого оттиска»: плотная насыщенная паста (92–96%)
 *   с редкими деликатными микропробелами цвета бумаги и едва заметной
 *   неровностью только по контуру рамки (знаки остаются резкими).
 */
export function SealStamp({ seal, size = 44, className = '' }: SealStampProps) {
  const uid = useId().replace(/:/g, '');
  const chars = (seal.text || '夢').trim().slice(0, 4);
  const len = chars.length;

  const isCircle = seal.shape === 'circle';
  const isOval = seal.shape === 'oval';
  const isZhuwen = seal.style === 'zhuwen';
  const borderStyle = seal.borderStyle ?? 'thin';
  const layout = seal.layout ?? 'vertical';
  const textured = seal.textured ?? true;

  // Строго единый цвет пасты для фона, рамки и знаков
  const pasteColor = seal.color ?? '#A82424';

  const width = isOval ? Math.round(size * 0.74) : size;
  const height = size;

  // Строгие каменные углы: 2–4px для квадрата (не огромные 16px)
  const rx = isCircle || isOval ? 999 : Math.max(2, Math.min(4, Math.round(size * 0.048)));
  const strokeW =
    borderStyle === 'bold'
      ? Math.max(2.6, size * 0.075)
      : borderStyle === 'double'
      ? Math.max(1.5, size * 0.036)
      : isZhuwen
      ? Math.max(1.8, size * 0.048)
      : Math.max(1.1, size * 0.022);

  const fontFamily = "'Noto Serif TC', 'Songti TC', 'STSong', 'Hiragino Mincho ProN', 'Ma Shan Zheng', serif";
  const fg = isZhuwen ? pasteColor : '#FFFFFF';
  const bg = isZhuwen ? '#FFFFFF' : pasteColor;
  const seed = hashSealSeed(chars);

  const speckles = useMemo(
    () => (textured ? generateSealSpeckles(chars, width, height, seal.shape) : []),
    [textured, chars, width, height, seal.shape]
  );

  // Для двойной рамки:
  // - zhuwen: внешняя рамка pasteColor + узкий белый зазор + тонкая внутренняя рамка pasteColor
  // - baiwen: сплошная паста pasteColor + узкая белая резная канавка внутри
  const doubleGap = Math.max(1.8, strokeW * 1.15);
  const innerInset = strokeW + doubleGap;
  const innerStrokeW = Math.max(0.85, size * 0.018);

  return (
    <span
      className={`inline-flex items-center justify-center select-none shrink-0 relative ${className}`}
      style={{ width, height }}
      aria-label={`Красная печать (${isZhuwen ? 'чжувэнь' : 'байвэнь'}): ${chars}`}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="block overflow-visible"
      >
        <defs>
          {/* Лёгкая неровность резного камня ТОЛЬКО для контура рамки (не для текста!) */}
          {textured && (
            <filter id={`edge-${uid}`} x="-6%" y="-6%" width="112%" height="112%">
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.18"
                numOctaves="2"
                seed={seed % 997}
                result="edgeNoise"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="edgeNoise"
                scale="0.95"
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
          )}

          {/* Маска с деликатными микропробелами цвета бумаги (плотная ровная паста ~93–96%) */}
          {textured && (
            <mask id={`speck-${uid}`}>
              <rect x="-2" y="-2" width={width + 4} height={height + 4} fill="white" />
              {speckles.map((sp, i) => (
                <circle
                  key={i}
                  cx={sp.x}
                  cy={sp.y}
                  r={sp.r}
                  fill="black"
                  fillOpacity={sp.alpha}
                />
              ))}
            </mask>
          )}
        </defs>

        <g mask={textured ? `url(#speck-${uid})` : undefined}>
          {/* 1. Внешний контур / сплошной камень — ЕДИНЫЙ цвет пасты */}
          <g filter={textured ? `url(#edge-${uid})` : undefined}>
            {isCircle || isOval ? (
              <ellipse
                cx={width / 2}
                cy={height / 2}
                rx={(width - strokeW) / 2}
                ry={(height - strokeW) / 2}
                fill={bg}
                fillOpacity={textured ? 0.95 : 1}
                stroke={pasteColor}
                strokeWidth={strokeW}
              />
            ) : (
              <rect
                x={strokeW / 2}
                y={strokeW / 2}
                width={width - strokeW}
                height={height - strokeW}
                rx={rx}
                ry={rx}
                fill={bg}
                fillOpacity={textured ? 0.95 : 1}
                stroke={pasteColor}
                strokeWidth={strokeW}
              />
            )}
          </g>

          {/* 2. Тонкая внутренняя линия для двойной рамки (строго тем же цветом / белым зазором) */}
          {borderStyle === 'double' &&
            (isCircle || isOval ? (
              <ellipse
                cx={width / 2}
                cy={height / 2}
                rx={Math.max(2, (width - innerInset * 2) / 2)}
                ry={Math.max(2, (height - innerInset * 2) / 2)}
                fill="none"
                stroke={isZhuwen ? pasteColor : '#FFFFFF'}
                strokeOpacity={isZhuwen ? 0.96 : 0.92}
                strokeWidth={innerStrokeW}
              />
            ) : (
              <rect
                x={innerInset}
                y={innerInset}
                width={Math.max(4, width - innerInset * 2)}
                height={Math.max(4, height - innerInset * 2)}
                rx={Math.max(1, rx - 1)}
                ry={Math.max(1, rx - 1)}
                fill="none"
                stroke={isZhuwen ? pasteColor : '#FFFFFF'}
                strokeOpacity={isZhuwen ? 0.96 : 0.92}
                strokeWidth={innerStrokeW}
              />
            ))}

          {/* 3. Резные иероглифы (без displacement-искажения, идеально читаемые) */}
          {len <= 1 && (
            <text
              x={width / 2}
              y={height / 2 + size * 0.02}
              textAnchor="middle"
              dominantBaseline="central"
              fill={fg}
              fontWeight="600"
              fontSize={size * 0.54}
              style={{ fontFamily }}
            >
              {chars}
            </text>
          )}

          {len === 2 && layout === 'vertical' && (
            <>
              <text
                x={width / 2}
                y={height * 0.32}
                textAnchor="middle"
                dominantBaseline="central"
                fill={fg}
                fontWeight="600"
                fontSize={size * 0.33}
                style={{ fontFamily }}
              >
                {chars[0]}
              </text>
              <text
                x={width / 2}
                y={height * 0.68}
                textAnchor="middle"
                dominantBaseline="central"
                fill={fg}
                fontWeight="600"
                fontSize={size * 0.33}
                style={{ fontFamily }}
              >
                {chars[1]}
              </text>
            </>
          )}

          {len === 2 && layout === 'horizontal' && (
            <>
              <text
                x={width * 0.31}
                y={height / 2 + size * 0.01}
                textAnchor="middle"
                dominantBaseline="central"
                fill={fg}
                fontWeight="600"
                fontSize={size * 0.33}
                style={{ fontFamily }}
              >
                {chars[0]}
              </text>
              <text
                x={width * 0.69}
                y={height / 2 + size * 0.01}
                textAnchor="middle"
                dominantBaseline="central"
                fill={fg}
                fontWeight="600"
                fontSize={size * 0.33}
                style={{ fontFamily }}
              >
                {chars[1]}
              </text>
            </>
          )}

          {len === 3 && (
            <>
              <text
                x={width * 0.66}
                y={height * 0.32}
                textAnchor="middle"
                dominantBaseline="central"
                fill={fg}
                fontWeight="600"
                fontSize={size * 0.27}
                style={{ fontFamily }}
              >
                {chars[0]}
              </text>
              <text
                x={width * 0.34}
                y={height * 0.32}
                textAnchor="middle"
                dominantBaseline="central"
                fill={fg}
                fontWeight="600"
                fontSize={size * 0.27}
                style={{ fontFamily }}
              >
                {chars[1]}
              </text>
              <text
                x={width * 0.5}
                y={height * 0.69}
                textAnchor="middle"
                dominantBaseline="central"
                fill={fg}
                fontWeight="600"
                fontSize={size * 0.27}
                style={{ fontFamily }}
              >
                {chars[2]}
              </text>
            </>
          )}

          {len >= 4 && (
            <>
              {/* Классический порядок: справа налево, сверху вниз: [2][0] / [3][1] */}
              <text
                x={width * 0.66}
                y={height * 0.32}
                textAnchor="middle"
                dominantBaseline="central"
                fill={fg}
                fontWeight="600"
                fontSize={size * 0.26}
                style={{ fontFamily }}
              >
                {chars[0]}
              </text>
              <text
                x={width * 0.66}
                y={height * 0.68}
                textAnchor="middle"
                dominantBaseline="central"
                fill={fg}
                fontWeight="600"
                fontSize={size * 0.26}
                style={{ fontFamily }}
              >
                {chars[1]}
              </text>
              <text
                x={width * 0.34}
                y={height * 0.32}
                textAnchor="middle"
                dominantBaseline="central"
                fill={fg}
                fontWeight="600"
                fontSize={size * 0.26}
                style={{ fontFamily }}
              >
                {chars[2]}
              </text>
              <text
                x={width * 0.34}
                y={height * 0.68}
                textAnchor="middle"
                dominantBaseline="central"
                fill={fg}
                fontWeight="600"
                fontSize={size * 0.26}
                style={{ fontFamily }}
              >
                {chars[3]}
              </text>
            </>
          )}
        </g>
      </svg>
    </span>
  );
}
