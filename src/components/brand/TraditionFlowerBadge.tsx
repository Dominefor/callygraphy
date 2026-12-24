import type { Tradition } from '../../types/models';

interface TraditionFlowerBadgeProps {
  tradition: Tradition;
  size?: number;
  variant?: 'default' | 'alt';
  className?: string;
}

/**
 * Фирменные круги с цветками направлений по брендбуку «Юмэ».
 * Поворот и изменение цветовых пар запрещены брендбуком.
 */
export function TraditionFlowerBadge({
  tradition,
  size = 36,
  variant = 'default',
  className = '',
}: TraditionFlowerBadgeProps) {
  if (tradition === 'china') {
    // Жёлтый 5-лепестковый цветок сливы умэ внутри красного #FF4D4D круга
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`shrink-0 ${className}`}
        aria-hidden="true"
      >
        <circle cx="50" cy="50" r="50" fill="#FF4D4D" />
        <g transform="translate(50, 51)">
          <circle cx="0" cy="-24" r="21" fill="#F5BC2D" />
          <circle cx="22.8" cy="-7.4" r="21" fill="#F5BC2D" />
          <circle cx="14.1" cy="19.4" r="21" fill="#F5BC2D" />
          <circle cx="-14.1" cy="19.4" r="21" fill="#F5BC2D" />
          <circle cx="-22.8" cy="-7.4" r="21" fill="#F5BC2D" />
          <circle cx="0" cy="0" r="22" fill="#F5BC2D" />
        </g>
      </svg>
    );
  }

  if (tradition === 'japan') {
    // Розовая сакура с вырезанными кончиками лепестков внутри чёрного #070102 круга
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`shrink-0 ${className}`}
        aria-hidden="true"
      >
        <circle cx="50" cy="50" r="50" fill="#070102" />
        <g transform="translate(50, 51)">
          {[0, 72, 144, 216, 288].map((deg) => (
            <path
              key={deg}
              transform={`rotate(${deg})`}
              d="M0 0 C -11 -12, -21 -27, -14 -40 C -9 -48, -3 -47, 0 -41 C 3 -47, 9 -48, 14 -40 C 21 -27, 11 -12, 0 0 Z"
              fill="#F0B4BF"
            />
          ))}
          <circle cx="0" cy="0" r="14" fill="#F0B4BF" />
        </g>
      </svg>
    );
  }

  // Корея: каркаде (голубой #43A0FF или красный #FF4D4D) внутри чёрного #070102 круга
  // Гладкие симметричные 5-лепестковые векторные контуры (мугунхва) без ступенек
  const koreaColor = variant === 'alt' ? '#FF4D4D' : '#43A0FF';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <circle cx="50" cy="50" r="50" fill="#070102" />
      <g transform="translate(50, 50.5)">
        {[0, 72, 144, 216, 288].map((deg) => (
          <path
            key={deg}
            transform={`rotate(${deg})`}
            d="M 0 0 C -11 -4 -19 -14 -20 -25 C -21 -34 -16 -41 -9.5 -40.5 C -6.5 -45 -3 -46.5 0 -46.5 C 3 -46.5 6.5 -45 9.5 -40.5 C 16 -41 21 -34 20 -25 C 19 -14 11 -4 0 0 Z"
            fill={koreaColor}
          />
        ))}
        <circle cx="0" cy="0" r="14" fill={koreaColor} />
        <circle cx="0" cy="0" r="2.2" fill="#070102" opacity="0.22" />
      </g>
    </svg>
  );
}
