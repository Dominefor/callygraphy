import { useEffect, useRef } from 'react';

interface BackStackItem {
  id: number;
  close: () => void;
}

let nextStackId = 1;
const stack: BackStackItem[] = [];
let popstateBound = false;
let suppressNextPopCount = 0;

function handlePopState() {
  if (suppressNextPopCount > 0) {
    suppressNextPopCount -= 1;
    return;
  }
  const top = stack.pop();
  if (top) {
    top.close();
  }
}

function ensurePopStateListener() {
  if (popstateBound || typeof window === 'undefined') return;
  window.addEventListener('popstate', handlePopState);
  popstateBound = true;
}

/**
 * Registers an open modal / fullscreen view / subpage on the browser history back stack
 * so Android hardware Back, browser Back, and iOS edge-swipe close only the topmost layer.
 */
export function useBackStackEntry(active: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    ensurePopStateListener();

    const id = nextStackId++;
    const item: BackStackItem = {
      id,
      close: () => onCloseRef.current(),
    };
    stack.push(item);

    try {
      window.history.pushState({ __yumeBackId: id }, '');
    } catch {
      // Ignore restricted history contexts
    }

    return () => {
      const idx = stack.findIndex((entry) => entry.id === id);
      if (idx !== -1) {
        stack.splice(idx, 1);
        // Only pop history if this entry is the current topmost history marker
        const state = window.history.state as { __yumeBackId?: number } | null;
        if (state && state.__yumeBackId === id) {
          suppressNextPopCount += 1;
          try {
            window.history.back();
          } catch {
            suppressNextPopCount = Math.max(0, suppressNextPopCount - 1);
          }
        }
      }
    };
  }, [active]);
}
