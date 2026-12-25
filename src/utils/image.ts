import type { PhotoEditState, PhotoQualityPreset, Point2D } from '../types/models';
import { formatDetailedError, type BufferedFileData } from './fileInspect';

export const DEFAULT_EDIT_STATE: PhotoEditState = {
  rotate: 0,
  tiltDeg: 0,
  cleanInk: false,
  autoPaper: false,
  contrast: 1,
  brightness: 1,
};

/**
 * Computes the minimal scale factor so a rectangle of size (w × h) rotated by `angleDeg`
 * still completely fills the axis-aligned viewport with zero black corners.
 */
export function computeTiltCoverScale(w: number, h: number, angleDeg: number): number {
  const safeW = Math.max(1, w);
  const safeH = Math.max(1, h);
  const rad = Math.abs((angleDeg * Math.PI) / 180);
  if (rad < 0.0005) return 1;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const scaleX = cos + (safeH / safeW) * sin;
  const scaleY = cos + (safeW / safeH) * sin;
  return Number(Math.max(scaleX, scaleY).toFixed(4));
}

export const PHOTO_QUALITY_PRESETS: Record<
  PhotoQualityPreset,
  { label: string; desc: string; maxSide: number; quality: number }
> = {
  economy: { label: 'Экономное', desc: '1280px · q 0.80', maxSide: 1280, quality: 0.8 },
  sharp: { label: 'Чёткое', desc: '1600px · q 0.88', maxSide: 1600, quality: 0.88 },
  max: { label: 'Максимальное', desc: '2048px · q 0.92', maxSide: 2048, quality: 0.92 },
};

/** Безопасный предел площади холста для iOS Safari WebKit (~6 Мп) */
export const MAX_IOS_CANVAS_AREA = 6_000_000;
export const FULL_IMAGE_MAX_SIDE = PHOTO_QUALITY_PRESETS.sharp.maxSide;
export const THUMB_IMAGE_MAX_SIDE = 720;
export const THUMB_IMAGE_QUALITY = 0.84;

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Вычисляет целевые размеры для canvas с соблюдением обоих ограничений:
 * 1) длинная сторона <= maxSide
 * 2) площадь width * height <= maxArea (критично для iOS Safari WebKit).
 */
export function computeConstrainedDimensions(
  srcW: number,
  srcH: number,
  maxSide: number,
  maxArea = MAX_IOS_CANVAS_AREA
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(srcW));
  const safeH = Math.max(1, Math.round(srcH));
  const sideScale = Math.min(1, maxSide / Math.max(safeW, safeH));
  const area = safeW * safeH;
  const areaScale = area > maxArea ? Math.sqrt(maxArea / area) : 1;
  const ratio = Math.min(sideScale, areaScale);
  return {
    width: Math.max(1, Math.round(safeW * ratio)),
    height: Math.max(1, Math.round(safeH * ratio)),
  };
}

function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Некорректный формат dataURL при кодировании JPEG');
  }
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/data:([^;]+)/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Надёжно кодирует canvas строго в JPEG (с резервом через canvas.toDataURL,
 * если в Safari/WebKit canvas.toBlob вернул null или пустой Blob).
 */
export async function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const blobFromToBlob = await new Promise<Blob | null>((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality);
    } catch {
      resolve(null);
    }
  });
  if (blobFromToBlob && blobFromToBlob.size > 0) {
    return blobFromToBlob;
  }

  // Fallback через toDataURL -> Uint8Array -> Blob
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const fallbackBlob = dataUrlToBlob(dataUrl);
  if (!fallbackBlob || fallbackBlob.size <= 0) {
    throw new Error('Не удалось закодировать изображение в JPEG');
  }
  return fallbackBlob;
}

export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // Ignore
  }
}

export function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.length > 0) {
        resolve(reader.result);
      } else {
        reject(new Error('FileReader вернул пустой результат'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader не смог прочитать файл'));
    reader.readAsDataURL(blob);
  });
}

export function loadImageSafe(
  src: string,
  label: string,
  timeoutMs = 6000
): Promise<HTMLImageElement> {
  const loadPromise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };
    img.onload = () => finish(() => resolve(img));
    img.onerror = () =>
      finish(() => reject(new Error(`Не удалось декодировать изображение (${label})`)));
    img.src = src;
    if (img.complete && img.naturalWidth > 0) {
      finish(() => resolve(img));
    }
  });

  const timeoutPromise = new Promise<never>((_, reject) => {
    const timer = setTimeout(() => {
      reject(
        new Error(
          `Таймаут загрузки изображения (${Math.round(timeoutMs / 1000)} сек, ${label})`
        )
      );
    }, timeoutMs);
    loadPromise.finally(() => clearTimeout(timer));
  });

  return Promise.race([loadPromise, timeoutPromise]);
}

export async function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  const label = blob.type || 'неизвестный формат';
  const url = URL.createObjectURL(blob);
  try {
    return await loadImageSafe(url, label, 6000);
  } catch (objectUrlErr) {
    // Второй резервный путь для iOS Safari WebKit: чтение через FileReader.readAsDataURL
    try {
      const dataUrl = await readBlobAsDataUrl(blob);
      return await loadImageSafe(dataUrl, label, 6000);
    } catch {
      throw objectUrlErr;
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawResizedSource(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maxSide: number
): HTMLCanvasElement {
  const { width: w, height: h } = computeConstrainedDimensions(
    srcW,
    srcH,
    maxSide,
    MAX_IOS_CANVAS_AREA
  );
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    releaseCanvas(canvas);
    throw new Error('Не удалось инициализировать 2D-контекст Canvas');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);
  return canvas;
}

function describeDecodeError(nameRaw: string, typeRaw: string, err: unknown): Error {
  const name = nameRaw || 'фото';
  const type = typeRaw || 'без MIME-типа';
  const lower = `${name} ${type}`.toLowerCase();
  if (lower.includes('heic') || lower.includes('heif')) {
    return new Error(
      `Файл «${name}» в формате HEIC/HEIF не декодировался браузером (${formatDetailedError(err)}). Выберите JPEG/PNG или «Наиболее совместимый» в Настройках камеры iPhone.`
    );
  }
  if (lower.includes('dng') || lower.includes('raw')) {
    return new Error(`Файл «${name}» (${type}) в формате RAW не поддерживается для сжатия в браузере.`);
  }
  return new Error(`Файл «${name}» (${type}): ${formatDetailedError(err)}`);
}

/**
 * Сжимает одно изображение строго последовательно (без параллельных canvas в памяти):
 * 1) принимает File или уже буферизованный в памяти BufferedFileData
 * 2) пробует createImageBitmap(blob), при сбое — откат на <img> (ObjectURL -> FileReader DataURL)
 * 3) рендерит и кодирует full по пресету качества (по умолчанию «Чёткое»: <=1600px, JPEG 0.88)
 * 4) рендерит и кодирует thumb (<=720px, JPEG 0.84), затем очищает canvas
 * 5) проверяет ненулевой размер обоих Blob и закрывает ImageBitmap.
 */
export async function compressImageFile(
  input: File | BufferedFileData,
  qualityPreset: PhotoQualityPreset = 'sharp'
): Promise<{
  thumbBlob: Blob;
  fullBlob: Blob;
  width: number;
  height: number;
}> {
  const isBuffered = 'buffer' in input && 'blob' in input;
  const blob: Blob = isBuffered ? input.blob : input;
  const fileName = input.name || 'фото';
  const fileMime = (isBuffered ? input.type || input.inferredMime : input.type) || '';

  if (!blob || blob.size <= 0) {
    throw new Error(`Файл «${fileName}» пустой (0 байт).`);
  }

  const preset = PHOTO_QUALITY_PRESETS[qualityPreset] ?? PHOTO_QUALITY_PRESETS.sharp;

  let bitmap: ImageBitmap | null = null;
  let imgEl: HTMLImageElement | null = null;
  let source: CanvasImageSource;
  let srcW = 0;
  let srcH = 0;

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(blob);
        srcW = bitmap.width;
        srcH = bitmap.height;
        source = bitmap;
      } catch {
        bitmap = null;
        imgEl = await loadImageFromBlob(blob);
        srcW = imgEl.naturalWidth || imgEl.width;
        srcH = imgEl.naturalHeight || imgEl.height;
        source = imgEl;
      }
    } else {
      imgEl = await loadImageFromBlob(blob);
      srcW = imgEl.naturalWidth || imgEl.width;
      srcH = imgEl.naturalHeight || imgEl.height;
      source = imgEl;
    }

    if (srcW <= 0 || srcH <= 0) {
      throw new Error('Нулевые размеры изображения');
    }
  } catch (err) {
    (bitmap as ImageBitmap | null)?.close();
    throw describeDecodeError(fileName, fileMime, err);
  }

  let fullCanvas: HTMLCanvasElement | null = null;
  let thumbCanvas: HTMLCanvasElement | null = null;

  try {
    // Шаг 1: Full canvas по выбранному пресету -> немедленное освобождение памяти
    fullCanvas = drawResizedSource(source, srcW, srcH, preset.maxSide);
    const outW = fullCanvas.width;
    const outH = fullCanvas.height;
    const fullBlob = await canvasToJpegBlob(fullCanvas, preset.quality);
    releaseCanvas(fullCanvas);
    fullCanvas = null;

    // Шаг 2: Retina-чёткий Thumb canvas (<=720px, JPEG 0.84) -> немедленное освобождение памяти
    thumbCanvas = drawResizedSource(source, srcW, srcH, THUMB_IMAGE_MAX_SIDE);
    const thumbBlob = await canvasToJpegBlob(thumbCanvas, THUMB_IMAGE_QUALITY);
    releaseCanvas(thumbCanvas);
    thumbCanvas = null;

    if (fullBlob.size <= 0 || thumbBlob.size <= 0) {
      throw new Error('Получен пустой JPEG после сжатия');
    }

    return {
      thumbBlob,
      fullBlob,
      width: outW,
      height: outH,
    };
  } finally {
    releaseCanvas(fullCanvas);
    releaseCanvas(thumbCanvas);
    if (bitmap) {
      try {
        bitmap.close();
      } catch {
        // Ignore
      }
    }
    if (imgEl) {
      imgEl.src = '';
    }
  }
}

/**
 * Вычисляет матрицу гомографии для преобразования 4 углов (выравнивание перспективы).
 */
function solveHomography(src: Point2D[], dst: Point2D[]): number[] {
  const a: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const sx = src[i].x;
    const sy = src[i].y;
    const dx = dst[i].x;
    const dy = dst[i].y;
    a.push([dx, dy, 1, 0, 0, 0, -dx * sx, -dy * sx]);
    b.push(sx);
    a.push([0, 0, 0, dx, dy, 1, -dx * sy, -dy * sy]);
    b.push(sy);
  }

  // Gaussian elimination
  const n = 8;
  for (let i = 0; i < n; i++) {
    let maxRow = i;
    for (let k = i + 1; k < n; k++) {
      if (Math.abs(a[k][i]) > Math.abs(a[maxRow][i])) maxRow = k;
    }
    [a[i], a[maxRow]] = [a[maxRow], a[i]];
    [b[i], b[maxRow]] = [b[maxRow], b[i]];

    const pivot = a[i][i] || 1e-12;
    for (let k = i + 1; k < n; k++) {
      const factor = a[k][i] / pivot;
      for (let j = i; j < n; j++) {
        a[k][j] -= factor * a[i][j];
      }
      b[k] -= factor * b[i];
    }
  }

  const h = new Array<number>(9).fill(1);
  for (let i = n - 1; i >= 0; i--) {
    let sum = b[i];
    for (let j = i + 1; j < n; j++) {
      sum -= a[i][j] * h[j];
    }
    h[i] = sum / (a[i][i] || 1e-12);
  }
  return h;
}

export function applyPerspectiveWarp(
  srcCanvas: HTMLCanvasElement,
  quad: [Point2D, Point2D, Point2D, Point2D],
  maxOutputSide = 1280
): HTMLCanvasElement {
  const sw = srcCanvas.width;
  const sh = srcCanvas.height;
  const pts = quad.map((p) => ({ x: p.x * sw, y: p.y * sh }));

  const topW = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  const botW = Math.hypot(pts[2].x - pts[3].x, pts[2].y - pts[3].y);
  const leftH = Math.hypot(pts[3].x - pts[0].x, pts[3].y - pts[0].y);
  const rightH = Math.hypot(pts[2].x - pts[1].x, pts[2].y - pts[1].y);

  const rawW = Math.max(64, Math.round((topW + botW) / 2));
  const rawH = Math.max(64, Math.round((leftH + rightH) / 2));
  const { width: dw, height: dh } = computeConstrainedDimensions(
    rawW,
    rawH,
    maxOutputSide,
    MAX_IOS_CANVAS_AREA
  );

  const dstPts: Point2D[] = [
    { x: 0, y: 0 },
    { x: dw - 1, y: 0 },
    { x: dw - 1, y: dh - 1 },
    { x: 0, y: dh - 1 },
  ];

  const H = solveHomography(pts, dstPts);

  const srcCtx = srcCanvas.getContext('2d')!;
  const srcData = srcCtx.getImageData(0, 0, sw, sh);
  const s = srcData.data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = dw;
  outCanvas.height = dh;
  const outCtx = outCanvas.getContext('2d')!;
  const outData = outCtx.createImageData(dw, dh);
  const d = outData.data;

  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const denom = H[6] * x + H[7] * y + 1;
      const sx = (H[0] * x + H[1] * y + H[2]) / denom;
      const sy = (H[3] * x + H[4] * y + H[5]) / denom;

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const oi = (y * dw + x) * 4;

      if (x0 >= 0 && y0 >= 0 && x0 < sw - 1 && y0 < sh - 1) {
        const fx = sx - x0;
        const fy = sy - y0;
        const i00 = (y0 * sw + x0) * 4;
        const i10 = i00 + 4;
        const i01 = i00 + sw * 4;
        const i11 = i01 + 4;

        for (let c = 0; c < 3; c++) {
          const top = s[i00 + c] * (1 - fx) + s[i10 + c] * fx;
          const bot = s[i01 + c] * (1 - fx) + s[i11 + c] * fx;
          d[oi + c] = Math.round(top * (1 - fy) + bot * fy);
        }
        d[oi + 3] = 255;
      } else {
        d[oi] = 255;
        d[oi + 1] = 255;
        d[oi + 2] = 255;
        d[oi + 3] = 255;
      }
    }
  }

  outCtx.putImageData(outData, 0, 0);
  return outCanvas;
}

/**
 * Неразрушающий фильтр «Авто-бумага» и «Чистая тушь» для Canvas-экспорта
 * (коллаж / анимация / сравнение), согласованный с CSS-фильтрами UI.
 */
export function applyCleanInkToCanvas(
  canvas: HTMLCanvasElement,
  cleanInk: boolean,
  contrast = 1,
  brightness = 1,
  autoPaper = false
): void {
  const useAutoPaper = !cleanInk && autoPaper;
  if (
    !cleanInk &&
    !useAutoPaper &&
    Math.abs(contrast - 1) <= 0.001 &&
    Math.abs(brightness - 1) <= 0.001
  ) {
    return;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;

  const effContrast = cleanInk ? 1.42 * contrast : useAutoPaper ? 1.16 * contrast : contrast;
  const effBrightness = cleanInk
    ? 1.06 * brightness
    : useAutoPaper
      ? 1.1 * brightness
      : brightness;

  // For autoPaper, estimate warm paper tint from the top 20% brightest pixels
  let paperR = 255;
  let paperG = 255;
  let paperB = 255;
  if (useAutoPaper) {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;
    const step = Math.max(4, Math.floor(data.length / 4 / 2000) * 4);
    for (let i = 0; i < data.length; i += step) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum > 145) {
        sumR += r;
        sumG += g;
        sumB += b;
        count++;
      }
    }
    if (count > 20) {
      paperR = Math.max(170, Math.min(255, sumR / count));
      paperG = Math.max(170, Math.min(255, sumG / count));
      paperB = Math.max(170, Math.min(255, sumB / count));
    }
  }

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    if (cleanInk) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = lum;
      g = lum;
      b = lum;
    } else if (useAutoPaper) {
      // Detect strongly saturated red seals so their cinnabar hue is preserved untouched
      const isRedSeal = r > g * 1.32 && r > b * 1.32 && r > 90;
      if (!isRedSeal) {
        // Gentle partial white-balance toward warm rice paper (keeps natural paper tone)
        const target = 248;
        const mix = 0.55;
        r = r * (1 - mix) + Math.min(255, (r / paperR) * target) * mix;
        g = g * (1 - mix) + Math.min(255, (g / paperG) * target) * mix;
        b = b * (1 - mix) + Math.min(255, (b / paperB) * target) * mix;
      }
    }

    if (Math.abs(effContrast - 1) > 0.001) {
      r = Math.max(0, Math.min(255, (r - 128) * effContrast + 128));
      g = Math.max(0, Math.min(255, (g - 128) * effContrast + 128));
      b = Math.max(0, Math.min(255, (b - 128) * effContrast + 128));
    }

    if (Math.abs(effBrightness - 1) > 0.001) {
      r = Math.max(0, Math.min(255, r * effBrightness));
      g = Math.max(0, Math.min(255, g * effBrightness));
      b = Math.max(0, Math.min(255, b * effBrightness));
    }

    data[i] = Math.round(r);
    data[i + 1] = Math.round(g);
    data[i + 2] = Math.round(b);
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Полный обратимый рендер фото (поворот, перспектива, кроп, «Чистая тушь», яркость/контраст).
 * Если геометрия уже запечена в Blob (`geometryBaked: true`), применяет только цвет/тушь.
 */
export async function renderEditedCanvas(
  blob: Blob,
  editState: PhotoEditState,
  options?: {
    overrideCleanInk?: boolean;
    maxSide?: number;
    geometryBaked?: boolean;
    skipFilters?: boolean;
  }
): Promise<HTMLCanvasElement> {
  const img = await loadImageFromBlob(blob);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (srcW <= 0 || srcH <= 0) {
    throw new Error('Нулевые размеры изображения при рендере');
  }

  const applyGeom = !options?.geometryBaked;
  const rot = applyGeom ? editState.rotate || 0 : 0;
  const swap = rot === 90 || rot === 270;
  const baseW = swap ? srcH : srcW;
  const baseH = swap ? srcW : srcH;

  const maxSide = options?.maxSide ?? FULL_IMAGE_MAX_SIDE;
  const { width: rw, height: rh } = computeConstrainedDimensions(
    baseW,
    baseH,
    maxSide,
    MAX_IOS_CANVAS_AREA
  );

  let canvas = document.createElement('canvas');
  canvas.width = rw;
  canvas.height = rh;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    releaseCanvas(canvas);
    throw new Error('Не удалось инициализировать 2D-контекст Canvas');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, rw, rh);
  ctx.save();
  ctx.translate(rw / 2, rh / 2);
  ctx.rotate((rot * Math.PI) / 180);
  if (swap) {
    ctx.drawImage(img, -rh / 2, -rw / 2, rh, rw);
  } else {
    ctx.drawImage(img, -rw / 2, -rh / 2, rw, rh);
  }
  ctx.restore();

  const tiltDeg = applyGeom ? editState.tiltDeg ?? 0 : 0;
  if (applyGeom && Math.abs(tiltDeg) > 0.05) {
    const coverScale = computeTiltCoverScale(canvas.width, canvas.height, tiltDeg);
    const tilted = document.createElement('canvas');
    tilted.width = canvas.width;
    tilted.height = canvas.height;
    const tctx = tilted.getContext('2d');
    if (tctx) {
      tctx.fillStyle = '#FFFFFF';
      tctx.fillRect(0, 0, tilted.width, tilted.height);
      tctx.translate(tilted.width / 2, tilted.height / 2);
      tctx.rotate((tiltDeg * Math.PI) / 180);
      tctx.scale(coverScale, coverScale);
      tctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
      releaseCanvas(canvas);
      canvas = tilted;
    } else {
      releaseCanvas(tilted);
    }
  }

  if (applyGeom && editState.perspective) {
    const warped = applyPerspectiveWarp(canvas, editState.perspective, maxSide);
    releaseCanvas(canvas);
    canvas = warped;
  } else if (applyGeom && editState.crop) {
    const { x, y, w, h } = editState.crop;
    const cx = Math.max(0, Math.min(canvas.width - 16, Math.round(x * canvas.width)));
    const cy = Math.max(0, Math.min(canvas.height - 16, Math.round(y * canvas.height)));
    const cw = Math.max(16, Math.min(canvas.width - cx, Math.round(w * canvas.width)));
    const ch = Math.max(16, Math.min(canvas.height - cy, Math.round(h * canvas.height)));
    const cropped = document.createElement('canvas');
    cropped.width = cw;
    cropped.height = ch;
    const cctx = cropped.getContext('2d');
    if (!cctx) {
      releaseCanvas(cropped);
      releaseCanvas(canvas);
      throw new Error('Не удалось инициализировать Canvas при кадрировании');
    }
    cctx.drawImage(canvas, cx, cy, cw, ch, 0, 0, cw, ch);
    releaseCanvas(canvas);
    canvas = cropped;
  }

  if (!options?.skipFilters) {
    const useCleanInk = options?.overrideCleanInk ?? editState.cleanInk;
    applyCleanInkToCanvas(
      canvas,
      useCleanInk,
      editState.contrast ?? 1,
      editState.brightness ?? 1,
      Boolean(editState.autoPaper)
    );
  }
  return canvas;
}

/**
 * Запекает геометрию (поворот, кадрирование, перспективу) в новые fullBlob и thumbBlob
 * без применения деструктивных фильтров туши/цвета (они остаются в editState).
 */
export async function bakeGeometryToBlobs(
  sourceBlob: Blob,
  editState: PhotoEditState,
  qualityPreset: PhotoQualityPreset = 'sharp'
): Promise<{ fullBlob: Blob; thumbBlob: Blob; width: number; height: number }> {
  const preset = PHOTO_QUALITY_PRESETS[qualityPreset] ?? PHOTO_QUALITY_PRESETS.sharp;
  let fullCanvas: HTMLCanvasElement | null = null;
  let thumbCanvas: HTMLCanvasElement | null = null;

  try {
    fullCanvas = await renderEditedCanvas(sourceBlob, editState, {
      maxSide: preset.maxSide,
      geometryBaked: false,
      skipFilters: true,
    });
    const width = fullCanvas.width;
    const height = fullCanvas.height;
    const fullBlob = await canvasToJpegBlob(fullCanvas, preset.quality);

    thumbCanvas = drawResizedSource(fullCanvas, width, height, THUMB_IMAGE_MAX_SIDE);
    const thumbBlob = await canvasToJpegBlob(thumbCanvas, THUMB_IMAGE_QUALITY);

    releaseCanvas(fullCanvas);
    fullCanvas = null;
    releaseCanvas(thumbCanvas);
    thumbCanvas = null;

    if (!(fullBlob instanceof Blob) || fullBlob.size <= 0) {
      throw new Error('Не удалось сохранить fullBlob (0 байт)');
    }
    if (!(thumbBlob instanceof Blob) || thumbBlob.size <= 0) {
      throw new Error('Не удалось сохранить thumbBlob (0 байт)');
    }

    return { fullBlob, thumbBlob, width, height };
  } finally {
    releaseCanvas(fullCanvas);
    releaseCanvas(thumbCanvas);
  }
}
