import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import '@fontsource/montserrat/cyrillic-500.css';
import '@fontsource/montserrat/cyrillic-600.css';
import '@fontsource/montserrat/latin-500.css';
import '@fontsource/montserrat/latin-600.css';
import './index.css';
import App from './App.tsx';

// Глобальная защита от случайного щипка-зума интерфейса (особенно в iOS Safari),
// ПРИ ПОЛНОМ разрешении зума внутри элементов с data-allow-zoom="true".
function installViewportZoomLock() {
  if (typeof document === 'undefined') return;

  const isInsideZoomable = (target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return false;
    return Boolean(target.closest('[data-allow-zoom="true"]'));
  };

  const preventGesture = (e: Event) => {
    if (!isInsideZoomable(e.target)) {
      e.preventDefault();
    }
  };

  const preventMultiTouchMove = (e: TouchEvent) => {
    if (e.touches.length > 1 && !isInsideZoomable(e.target)) {
      e.preventDefault();
    }
  };

  document.addEventListener('gesturestart', preventGesture, { passive: false });
  document.addEventListener('gesturechange', preventGesture, { passive: false });
  document.addEventListener('touchmove', preventMultiTouchMove, { passive: false });
}

installViewportZoomLock();

if (!Capacitor.isNativePlatform() && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  import('virtual:pwa-register')
    .then(({ registerSW }) => {
      registerSW({ immediate: true });
    })
    .catch(() => {});
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
