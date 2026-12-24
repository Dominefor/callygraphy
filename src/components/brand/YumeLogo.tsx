import { UmeFlowerMark } from './UmeFlowerMark';

interface YumeLogoProps {
  size?: number;
  className?: string;
}

/**
 * Основной логотип центра «Юмэ»: сетка 2×2 — Ю, цветок умэ, М, Э.
 */
export function YumeLogo({ size = 88, className = '' }: YumeLogoProps) {
  const cell = size / 2;
  return (
    <div
      className={`inline-grid grid-cols-2 grid-rows-2 items-center justify-items-center select-none ${className}`}
      style={{ width: size, height: size, lineHeight: 0.9 }}
      role="img"
      aria-label="Юмэ"
    >
      <span
        className="font-semibold text-[var(--text)] tracking-tight flex items-center justify-center w-full h-full"
        style={{ fontSize: cell * 0.92 }}
      >
        Ю
      </span>
      <span className="flex items-center justify-center w-full h-full">
        <UmeFlowerMark size={cell * 0.94} color="#FF4D4D" centerColor="var(--bg)" />
      </span>
      <span
        className="font-semibold text-[var(--text)] tracking-tight flex items-center justify-center w-full h-full"
        style={{ fontSize: cell * 0.92 }}
      >
        М
      </span>
      <span
        className="font-semibold text-[var(--text)] tracking-tight flex items-center justify-center w-full h-full"
        style={{ fontSize: cell * 0.92 }}
      >
        Э
      </span>
    </div>
  );
}
