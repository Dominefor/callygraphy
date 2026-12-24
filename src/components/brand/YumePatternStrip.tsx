import type { Tradition } from '../../types/models';
import { TraditionFlowerBadge } from './TraditionFlowerBadge';

interface YumePatternStripProps {
  tradition?: Tradition | 'all';
  compact?: boolean;
  className?: string;
}

/**
 * Деликатный модульный паттерн из квадратов, четверть-кругов и цветков направлений.
 * Строго следует правилу брендбука: цветки не ставятся подряд по вертикали/горизонтали,
 * и при фильтре по одному направлению цвета других направлений не смешиваются.
 */
export function YumePatternStrip({
  tradition = 'all',
  compact = false,
  className = '',
}: YumePatternStripProps) {
  const dirColor =
    tradition === 'japan'
      ? '#F0B4BF'
      : tradition === 'korea'
      ? '#43A0FF'
      : tradition === 'china'
      ? '#F5BC2D'
      : '#FF4D4D';

  const cellSize = compact ? 'w-10 h-10 sm:w-12 sm:h-12' : 'w-14 h-14 sm:w-16 sm:h-16';
  const badgePx = compact ? 40 : 56;

  if (tradition !== 'all') {
    return (
      <div
        className={`grid grid-cols-4 gap-0 w-fit select-none pointer-events-none ${className}`}
        aria-hidden="true"
      >
        <div className={`${cellSize}`} style={{ backgroundColor: '#F87777' }} />
        <div className={`${cellSize}`} style={{ backgroundColor: 'transparent' }} />
        <div className={`${cellSize}`} style={{ backgroundColor: dirColor }} />
        <div className={`${cellSize} flex items-center justify-center`}>
          <TraditionFlowerBadge tradition={tradition} size={badgePx} className="w-full h-full" />
        </div>
        <div className={`${cellSize} flex items-center justify-center`}>
          <TraditionFlowerBadge
            tradition={tradition}
            variant={tradition === 'korea' ? 'alt' : 'default'}
            size={badgePx}
            className="w-full h-full"
          />
        </div>
        <div
          className={`${cellSize}`}
          style={{
            backgroundColor: '#FF4D4D',
            borderBottomRightRadius: '100%',
          }}
        />
        <div className={`${cellSize}`} style={{ backgroundColor: 'transparent' }} />
        <div
          className={`${cellSize}`}
          style={{
            backgroundColor: dirColor,
            borderTopLeftRadius: '100%',
          }}
        />
      </div>
    );
  }

  return (
    <div
      className={`grid grid-cols-4 gap-0 w-fit select-none pointer-events-none ${className}`}
      aria-hidden="true"
    >
      <div className={`${cellSize}`} style={{ backgroundColor: '#F87777' }} />
      <div className={`${cellSize}`} style={{ backgroundColor: 'transparent' }} />
      <div className={`${cellSize}`} style={{ backgroundColor: '#F87777' }} />
      <div className={`${cellSize}`} style={{ backgroundColor: '#FF4D4D' }} />

      <div className={`${cellSize} flex items-center justify-center`}>
        <TraditionFlowerBadge tradition="china" size={badgePx} className="w-full h-full" />
      </div>
      <div className={`${cellSize}`} style={{ backgroundColor: '#F87777' }} />
      <div
        className={`${cellSize}`}
        style={{
          backgroundColor: '#FF4D4D',
          borderBottomRightRadius: '100%',
        }}
      />
      <div className={`${cellSize} flex items-center justify-center`}>
        <TraditionFlowerBadge tradition="japan" size={badgePx} className="w-full h-full" />
      </div>

      <div
        className={`${cellSize}`}
        style={{
          backgroundColor: '#FF4D4D',
          borderTopRightRadius: '100%',
        }}
      />
      <div className={`${cellSize} flex items-center justify-center`}>
        <TraditionFlowerBadge tradition="korea" size={badgePx} className="w-full h-full" />
      </div>
      <div className={`${cellSize}`} style={{ backgroundColor: 'transparent' }} />
      <div
        className={`${cellSize}`}
        style={{
          backgroundColor: '#FF4D4D',
          borderTopRightRadius: '100%',
        }}
      />
    </div>
  );
}
