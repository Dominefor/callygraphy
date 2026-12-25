import { useCallback, useRef, useState } from 'react';
import type { CSSProperties, TouchEvent as ReactTouchEvent } from 'react';

interface UseEdgeSwipeBackOptions {
  enabled: boolean;
  onBack: () => void;
  edgeWidth?: number;
  dismissDistance?: number;
  dismissVelocity?: number;
}

interface SwipeState {
  active: boolean;
  dragging: boolean;
  startX: number;
  startY: number;
  startTime: number;
  lastX: number;
}

const INITIAL_SWIPE: SwipeState = {
  active: false,
  dragging: false,
  startX: 0,
  startY: 0,
  startTime: 0,
  lastX: 0,
};

/**
 * Native-feeling iOS left-edge swipe-back gesture handler.
 * Starts only when touch begins within `edgeWidth` px of the left viewport edge,
 * with single touch only, and never hijacks vertical scrolling or pinch gestures.
 */
export function useEdgeSwipeBack({
  enabled,
  onBack,
  edgeWidth = 30,
  dismissDistance = 85,
  dismissVelocity = 0.45,
}: UseEdgeSwipeBackOptions) {
  const swipeRef = useRef<SwipeState>(INITIAL_SWIPE);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const reset = useCallback(() => {
    swipeRef.current = INITIAL_SWIPE;
    setIsDragging(false);
    setDragX(0);
  }, []);

  const onTouchStart = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      if (!enabled || e.touches.length !== 1) {
        swipeRef.current = INITIAL_SWIPE;
        return;
      }
      const touch = e.touches[0];
      if (touch.clientX > edgeWidth) {
        swipeRef.current = INITIAL_SWIPE;
        return;
      }
      swipeRef.current = {
        active: true,
        dragging: false,
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: Date.now(),
        lastX: touch.clientX,
      };
    },
    [enabled, edgeWidth]
  );

  const onTouchMove = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      const s = swipeRef.current;
      if (!enabled || !s.active || e.touches.length !== 1) {
        if (s.dragging) reset();
        return;
      }
      const touch = e.touches[0];
      const deltaX = touch.clientX - s.startX;
      const deltaY = touch.clientY - s.startY;

      if (!s.dragging) {
        // Cancel early if user is clearly scrolling vertically
        if (Math.abs(deltaY) > 12 && Math.abs(deltaY) > Math.abs(deltaX)) {
          s.active = false;
          return;
        }
        if (deltaX > 12 && deltaX > Math.abs(deltaY) * 1.4) {
          s.dragging = true;
          setIsDragging(true);
        } else {
          return;
        }
      }

      if (deltaX > 0) {
        s.lastX = touch.clientX;
        setDragX(deltaX);
      } else {
        setDragX(0);
      }
    },
    [enabled, reset]
  );

  const onTouchEnd = useCallback(() => {
    const s = swipeRef.current;
    if (!s.active || !s.dragging) {
      swipeRef.current = INITIAL_SWIPE;
      return;
    }
    const elapsed = Math.max(1, Date.now() - s.startTime);
    const dx = Math.max(0, s.lastX - s.startX);
    const velocity = dx / elapsed;

    reset();

    if (dx > dismissDistance || velocity > dismissVelocity) {
      onBack();
    }
  }, [dismissDistance, dismissVelocity, onBack, reset]);

  const onTouchCancel = useCallback(() => {
    if (swipeRef.current.dragging) {
      reset();
    } else {
      swipeRef.current = INITIAL_SWIPE;
    }
  }, [reset]);

  const viewportWidth =
    typeof window !== 'undefined' ? Math.max(320, window.innerWidth) : 390;
  const progress = Math.min(1, dragX / viewportWidth);
  const backdropOpacity = isDragging ? Math.max(0, 1 - progress * 0.9) : 1;

  const dragStyle: CSSProperties = isDragging
    ? {
        transform: `translate3d(${dragX}px, 0, 0)`,
        transition: 'none',
        willChange: 'transform',
      }
    : {
        transform: dragX > 0 ? `translate3d(${dragX}px, 0, 0)` : undefined,
        transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
      };

  return {
    handlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
    },
    isDragging,
    dragX,
    dragStyle,
    backdropOpacity,
  };
}
