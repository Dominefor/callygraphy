import type {
  AnimationTransitionStyle,
  AspectFormat,
} from '../types/models';
import type {
  CollageBgMode,
  GifQualityPreset,
} from './studioExport';

export type StudioSealCorner = 'br' | 'bl' | 'tr' | 'tl';
export type StudioCompareMode = 'slider' | 'sideBySide' | 'overlay';

export interface OverlayTransform {
  offsetX: number; // normalized relative to canvas width (-0.6..0.6)
  offsetY: number; // normalized relative to canvas height (-0.6..0.6)
  scale: number;   // 0.6..1.8
}

export interface StudioDrafts {
  format: AspectFormat;
  collage: {
    bgMode: CollageBgMode;
    padding: number;
    showDates: boolean;
    headerTitle: string;
    headerSubtitle: string;
    showSeal: boolean;
    sealCorner: StudioSealCorner;
    layoutVariant: 0 | 1;
  };
  animation: {
    speedMs: number;
    transitionStyle: AnimationTransitionStyle;
    livingBreath: boolean;
    titleCard: boolean;
    gifQuality: GifQualityPreset;
    animShowLabel: boolean;
  };
  compare: {
    compareMode: StudioCompareMode;
    overlayAlpha: number;
    overlayTransform: OverlayTransform;
  };
}

export const DEFAULT_OVERLAY_TRANSFORM: OverlayTransform = {
  offsetX: 0,
  offsetY: 0,
  scale: 1,
};

export const DEFAULT_STUDIO_DRAFTS: StudioDrafts = {
  format: '4:5',
  collage: {
    bgMode: 'yume',
    padding: 28,
    showDates: true,
    headerTitle: 'Мой путь каллиграфии',
    headerSubtitle: '',
    showSeal: true,
    sealCorner: 'br',
    layoutVariant: 0,
  },
  animation: {
    speedMs: 1000,
    transitionStyle: 'cut',
    livingBreath: false,
    titleCard: false,
    gifQuality: 'light',
    animShowLabel: true,
  },
  compare: {
    compareMode: 'slider',
    overlayAlpha: 50,
    overlayTransform: { ...DEFAULT_OVERLAY_TRANSFORM },
  },
};

const STORAGE_KEY = 'yume_studio_drafts_v1';

const VALID_FORMATS = new Set<string>(['1:1', '4:5', '9:16', '16:9']);
const VALID_BG_MODES = new Set<string>(['white', 'yume', 'dark', 'tradition']);
const VALID_SEAL_CORNERS = new Set<string>(['br', 'bl', 'tr', 'tl']);
const VALID_TRANSITIONS = new Set<string>([
  'cut',
  'inkFade',
  'scroll',
  'verticalRoll',
  'pageFlip',
  'cardFlip',
  'brushWipe',
]);
const VALID_GIF_QUALITY = new Set<string>(['light', 'medium', 'high', 'ultra']);
const VALID_COMPARE_MODES = new Set<string>(['slider', 'sideBySide', 'overlay']);

function clamp(n: number, min: number, max: number, fallback: number): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function normalizeOverlayTransform(input: unknown): OverlayTransform {
  if (!input || typeof input !== 'object') {
    return { ...DEFAULT_OVERLAY_TRANSFORM };
  }
  const obj = input as Record<string, unknown>;
  return {
    offsetX: clamp(obj.offsetX as number, -0.6, 0.6, 0),
    offsetY: clamp(obj.offsetY as number, -0.6, 0.6, 0),
    scale: clamp(obj.scale as number, 0.6, 1.8, 1),
  };
}

export function normalizeStudioDrafts(
  raw: unknown,
  defaultSealEnabled = true
): StudioDrafts {
  const def = DEFAULT_STUDIO_DRAFTS;
  if (!raw || typeof raw !== 'object') {
    return {
      format: def.format,
      collage: { ...def.collage, showSeal: defaultSealEnabled },
      animation: { ...def.animation },
      compare: {
        ...def.compare,
        overlayTransform: { ...DEFAULT_OVERLAY_TRANSFORM },
      },
    };
  }
  const root = raw as Record<string, unknown>;
  const c = (root.collage && typeof root.collage === 'object'
    ? root.collage
    : {}) as Record<string, unknown>;
  const a = (root.animation && typeof root.animation === 'object'
    ? root.animation
    : {}) as Record<string, unknown>;
  const cmp = (root.compare && typeof root.compare === 'object'
    ? root.compare
    : {}) as Record<string, unknown>;

  return {
    format: VALID_FORMATS.has(String(root.format))
      ? (root.format as AspectFormat)
      : def.format,
    collage: {
      bgMode: VALID_BG_MODES.has(String(c.bgMode))
        ? (c.bgMode as CollageBgMode)
        : def.collage.bgMode,
      padding: clamp(c.padding as number, 0, 120, def.collage.padding),
      showDates:
        typeof c.showDates === 'boolean' ? c.showDates : def.collage.showDates,
      headerTitle:
        typeof c.headerTitle === 'string'
          ? c.headerTitle.slice(0, 120)
          : def.collage.headerTitle,
      headerSubtitle:
        typeof c.headerSubtitle === 'string'
          ? c.headerSubtitle.slice(0, 120)
          : def.collage.headerSubtitle,
      showSeal:
        typeof c.showSeal === 'boolean' ? c.showSeal : defaultSealEnabled,
      sealCorner: VALID_SEAL_CORNERS.has(String(c.sealCorner))
        ? (c.sealCorner as StudioSealCorner)
        : def.collage.sealCorner,
      layoutVariant: c.layoutVariant === 1 ? 1 : 0,
    },
    animation: {
      speedMs: clamp(a.speedMs as number, 200, 3000, def.animation.speedMs),
      transitionStyle: VALID_TRANSITIONS.has(String(a.transitionStyle))
        ? (a.transitionStyle as AnimationTransitionStyle)
        : def.animation.transitionStyle,
      livingBreath:
        typeof a.livingBreath === 'boolean'
          ? a.livingBreath
          : def.animation.livingBreath,
      titleCard:
        typeof a.titleCard === 'boolean' ? a.titleCard : def.animation.titleCard,
      gifQuality: VALID_GIF_QUALITY.has(String(a.gifQuality))
        ? (a.gifQuality as GifQualityPreset)
        : def.animation.gifQuality,
      animShowLabel:
        typeof a.animShowLabel === 'boolean'
          ? a.animShowLabel
          : def.animation.animShowLabel,
    },
    compare: {
      compareMode: VALID_COMPARE_MODES.has(String(cmp.compareMode))
        ? (cmp.compareMode as StudioCompareMode)
        : def.compare.compareMode,
      overlayAlpha: clamp(
        cmp.overlayAlpha as number,
        5,
        95,
        def.compare.overlayAlpha
      ),
      overlayTransform: normalizeOverlayTransform(cmp.overlayTransform),
    },
  };
}

export function loadStudioDrafts(defaultSealEnabled = true): StudioDrafts {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return normalizeStudioDrafts(null, defaultSealEnabled);
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeStudioDrafts(null, defaultSealEnabled);
    return normalizeStudioDrafts(JSON.parse(raw), defaultSealEnabled);
  } catch {
    return normalizeStudioDrafts(null, defaultSealEnabled);
  }
}

export function saveStudioDrafts(drafts: StudioDrafts): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts));
  } catch {
    // Ignore storage quota or private mode failures
  }
}
