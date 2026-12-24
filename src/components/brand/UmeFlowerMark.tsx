import type { SVGProps } from 'react';

interface UmeFlowerMarkProps extends SVGProps<SVGSVGElement> {
  size?: number;
  color?: string;
  centerColor?: string;
}

/**
 * Фирменный изобразительный знак центра «Юмэ»:
 * красный цветок сливы умэ с белым 7-лучевым центром.
 */
export function UmeFlowerMark({
  size = 40,
  color = '#FF4D4D',
  centerColor = '#FFFFFF',
  className = '',
  ...rest
}: UmeFlowerMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
      {...rest}
    >
      <g transform="translate(50, 52)">
        <circle cx="0" cy="-21.5" r="18" fill={color} />
        <circle cx="20.45" cy="-6.64" r="18" fill={color} />
        <circle cx="12.64" cy="17.4" r="18" fill={color} />
        <circle cx="-12.64" cy="17.4" r="18" fill={color} />
        <circle cx="-20.45" cy="-6.64" r="18" fill={color} />
        <circle cx="0" cy="0" r="16.5" fill={color} />
        <g stroke={centerColor} strokeWidth="4.2" strokeLinecap="round">
          <line x1="0" y1="0" x2="0" y2="14.5" />
          <line x1="0" y1="0" x2="11.8" y2="5.6" />
          <line x1="0" y1="0" x2="12.5" y2="-4.8" />
          <line x1="0" y1="0" x2="6.2" y2="-13.4" />
          <line x1="0" y1="0" x2="-6.2" y2="-13.4" />
          <line x1="0" y1="0" x2="-12.5" y2="-4.8" />
          <line x1="0" y1="0" x2="-11.8" y2="5.6" />
        </g>
        <circle cx="0" cy="0" r="5" fill={centerColor} />
      </g>
    </svg>
  );
}
