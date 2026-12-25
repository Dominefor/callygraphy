import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, RefObject, TouchEvent as ReactTouchEvent } from 'react';

interface UseEdgeSwipeBackOptions {
  enabled: boolean;
  onBack: () => void;
  edgeWidth?: number;
  dismissDistance?: number;
  dismissVelocity?: number;
  panelRef?: RefObject<HTMLElement | null>;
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

const EXCLUDED_SELECTOR =
  '[data-hscroll="true"], input, textarea, canvas, [data-no-swipe-back="true"]';
const HEADER_SELECTOR = '[data-swipe-back-header="true"]';

function canStartSwipe(target: EventTarget | null, clientX: number, edgeWidth: number): boolean {
  const el = target instanceof Element ? target : null;
  if (el?.closest(EXCLUDED_SELECTOR)) {
    return false;
  }
  if (clientX <= edgeWidth) {
    return true;
  }
  if (el?.closest(HEADER_SELECTOR)) {
    // Allow dragging back from anywhere on the header except right-edge action buttons
    if (el.closest('button, a, select')) return false;
    return true;
  }
  return false;
}

/**
 * Native-feeling iOS edge & header swipe-back gesture handler.
 * - Start zone: `clientX <= 64px` OR header `[data-swipe-back-header="true"]`.
 * - Exclusions: `[data-hscroll="true"]`, `<input>`, `<textarea>`, `canvas`, `[data-no-swipe-back="true"]`.
 * - When `panelRef` is provided, attaches native `touchmove` with `{ passive: false }`,
 *   calls `e.preventDefault()`, and updates `panelRef.current.style.transform` directly at 60fps.
 * - Threshold: `dx >= 80 || vx >= 0.4 px/ms`. Always resets on `touchcancel`.
 */
export function useEdgeSwipeBack({
  enabled,
  onBack,
  edgeWidth = 64,
  dismissDistance = 80,
  dismissVelocity = 0.4,
  panelRef,
}: UseEdgeSwipeBackOptions) {
  const swipeRef = useRef<SwipeState>(INITIAL_SWIPE);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const resetDirect = useCallback((el: HTMLElement | null) => {
    swipeRef.current = INITIAL_SWIPE;
    if (el) {
      el.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = 'translate3d(0, 0, 0)';
      window.setTimeout(() => {
        if (!swipeRef.current.dragging && el) {
          el.style.transform = '';
          el.style.willChange = '';
        }
      }, 230);
    }
    setIsDragging(false);
    setDragX(0);
  }, []);

  const reset = useCallback(() => {
    resetDirect(panelRef?.current ?? null);
  }, [panelRef, resetDirect]);

  // Native non-passive listeners when panelRef is attached
  useEffect(() => {
    const el = panelRef?.current;
    if (!el || !enabled) return;

    const handleStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        swipeRef.current = INITIAL_SWIPE;
        return;
      }
      const touch = e.touches[0];
      if (!canStartSwipe(e.target, touch.clientX, edgeWidth)) {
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
    };

    const handleMove = (e: TouchEvent) => {
      const s = swipeRef.current;
      if (!s.active || e.touches.length !== 1) {
        if (s.dragging) resetDirect(el);
        return;
      }
      const touch = e.touches[0];
      const deltaX = touch.clientX - s.startX;
      const deltaY = touch.clientY - s.startY;

      if (!s.dragging) {
        if (Math.abs(deltaY) > 10 && Math.abs(deltaY) > Math.abs(deltaX)) {
          s.active = false;
          return;
        }
        if (deltaX > 10 && deltaX > Math.abs(deltaY) * 1.25) {
          s.dragging = true;
          el.style.transition = 'none';
          el.style.willChange = 'transform';
          setIsDragging(true);
        } else {
          return;
        }
      }

      if (e.cancelable) {
        e.preventDefault();
      }
      const clampedX = Math.max(0, deltaX);
      s.lastX = touch.clientX;
      el.style.transform = `translate3d(${clampedX}px, 0, 0)`;
    };

    const handleEnd = () => {
      const s = swipeRef.current;
      if (!s.active || !s.dragging) {
        swipeRef.current = INITIAL_SWIPE;
        return;
      }
      const elapsed = Math.max(1, Date.now() - s.startTime);
      const dx = Math.max(0, s.lastX - s.startX);
      const velocity = dx / elapsed;

      if (dx >= dismissDistance || velocity >= dismissVelocity) {
        swipeRef.current = INITIAL_SWIPE;
        setIsDragging(false);
        setDragX(0);
        el.style.transition = 'transform 160ms ease-out';
        el.style.transform = 'translate3d(100%, 0, 0)';
        window.setTimeout(() => {
          onBackRef.current();
        }, 40);
      } else {
        resetDirect(el);
      }
    };

    const handleCancel = () => {
      if (swipeRef.current.dragging) {
        resetDirect(el);
      } else {
        swipeRef.current = INITIAL_SWIPE;
      }
    };

    el.addEventListener('touchstart', handleStart, { passive: true });
    el.addEventListener('touchmove', handleMove, { passive: false });
    el.addEventListener('touchend', handleEnd, { passive: true });
    el.addEventListener('touchcancel', handleCancel, { passive: true });

    return () => {
      el.removeEventListener('touchstart', handleStart);
      el.removeEventListener('touchmove', handleMove);
      el.removeEventListener('touchend', handleEnd);
      el.removeEventListener('touchcancel', handleCancel);
      el.style.transform = '';
      el.style.transition = '';
      el.style.willChange = '';
    };
  }, [enabled, edgeWidth, dismissDistance, dismissVelocity, panelRef, resetDirect]);

  // React synthetic fallback handlers (for components not passing panelRef yet)
  const onTouchStart = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      if (panelRef) return;
      if (!enabled || e.touches.length !== 1) {
        swipeRef.current = INITIAL_SWIPE;
        return;
      }
      const touch = e.touches[0];
      if (!canStartSwipe(e.target, touch.clientX, edgeWidth)) {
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
    [enabled, edgeWidth, panelRef]
  );

  const onTouchMove = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      if (panelRef) return;
      const s = swipeRef.current;
      if (!enabled || !s.active || e.touches.length !== 1) {
        if (s.dragging) reset();
        return;
      }
      const touch = e.touches[0];
      const deltaX = touch.clientX - s.startX;
      const deltaY = touch.clientY - s.startY;

      if (!s.dragging) {
        if (Math.abs(deltaY) > 10 && Math.abs(deltaY) > Math.abs(deltaX)) {
          s.active = false;
          return;
        }
        if (deltaX > 10 && deltaX > Math.abs(deltaY) * 1.25) {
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
    [enabled, panelRef, reset]
  );

  const onTouchEnd = useCallback(() => {
    if (panelRef) return;
    const s = swipeRef.current;
    if (!s.active || !s.dragging) {
      swipeRef.current = INITIAL_SWIPE;
      return;
    }
    const elapsed = Math.max(1, Date.now() - s.startTime);
    const dx = Math.max(0, s.lastX - s.startX);
    const velocity = dx / elapsed;

    reset();

    if (dx >= dismissDistance || velocity >= dismissVelocity) {
      onBack();
    }
  }, [dismissDistance, dismissVelocity, onBack, panelRef, reset]);

  const onTouchCancel = useCallback(() => {
    if (panelRef) return;
    if (swipeRef.current.dragging) {
      reset();
    } else {
      swipeRef.current = INITIAL_SWIPE;
    }
  }, [panelRef, reset]);

  const viewportWidth =
    typeof window !== 'undefined' ? Math.max(320, window.innerWidth) : 390;
  const progress = Math.min(1, dragX / viewportWidth);
  const backdropOpacity = isDragging ? Math.max(0, 1 - progress * 0.9) : 1;

  const dragStyle: CSSProperties = panelRef
    ? {}
    : isDragging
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
