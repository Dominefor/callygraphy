import type { PhotoEditState, Point2D } from '../types/models';

export const DEFAULT_EDIT_STATE: PhotoEditState = {
  rotate: 0,
  cleanInk: false,
  contrast: 1,
  brightness: 1,
};

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Не удалось загрузить изображение'));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function canvasToCompressedBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Ошибка сжатия изображения'));
      },
      'image/jpeg',
      quality
    );
  });
}

function drawScaled(img: HTMLImageElement, maxSide: number): HTMLCanvasElement {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const ratio = Math.min(1, maxSide / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * ratio));
  const h = Math.max(1, Math.round(srcH * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

export async function compressImageFile(file: File): Promise<{
  thumbBlob: Blob;
  fullBlob: Blob;
  width: number;
  height: number;
}> {
  const img = await loadImageFromBlob(file);
  const fullCanvas = drawScaled(img, 1440);
  const thumbCanvas = drawScaled(img, 380);
  const [fullBlob, thumbBlob] = await Promise.all([
    canvasToCompressedBlob(fullCanvas, 0.84),
    canvasToCompressedBlob(thumbCanvas, 0.78),
  ]);
  return {
    thumbBlob,
    fullBlob,
    width: fullCanvas.width,
    height: fullCanvas.height,
  };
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

  let dw = Math.max(64, Math.round((topW + botW) / 2));
  let dh = Math.max(64, Math.round((leftH + rightH) / 2));
  const scale = Math.min(1, maxOutputSide / Math.max(dw, dh));
  dw = Math.max(1, Math.round(dw * scale));
  dh = Math.max(1, Math.round(dh * scale));

  const dstPts: Point2D[] = [
    { x: 0, y: 0 },
    { x: dw - 1, y: 0 },
    { x: dw - 1, y: dh - 1 },
    { x: 0, y: dh - 1 },
  ];

  // Map destination pixels back to source pixels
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
 * Обратимый фильтр «Чистая тушь»: отбеливает жёлтый/теневой фон бумаги
 * и усиливает глубину туши, сохраняя красные печати!
 */
export function applyCleanInkToCanvas(
  canvas: HTMLCanvasElement,
  cleanInk: boolean,
  contrast = 1,
  brightness = 1
): void {
  if (!cleanInk && contrast === 1 && brightness === 1) return;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;

  // Estimate paper white percentile if cleanInk enabled
  let paperWhite = 225;
  if (cleanInk) {
    const hist = new Uint32Array(256);
    const step = Math.max(1, Math.floor(data.length / (4 * 8000)));
    let total = 0;
    for (let i = 0; i < data.length; i += 4 * step) {
      const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      hist[lum]++;
      total++;
    }
    let acc = 0;
    const target = total * 0.85;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= target) {
        paperWhite = Math.max(150, Math.min(248, v));
        break;
      }
    }
  }

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    if (cleanInk) {
      // Detect red seal pigment to preserve its saturation
      const isRedSeal = r > 125 && r - g > 48 && r - b > 45;
      if (isRedSeal) {
        r = Math.min(255, r * 1.05);
        g = g * 0.86;
        b = b * 0.86;
      } else {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        // Stretch luminance so paper approaches crisp warm white while ink stays rich black
        const norm = lum / paperWhite;
        let mapped: number;
        if (norm >= 0.84) {
          mapped = 250 + Math.min(5, (norm - 0.84) * 28);
        } else if (norm <= 0.34) {
          mapped = Math.max(6, norm * 165);
        } else {
          const t = (norm - 0.34) / 0.5;
          mapped = 56 + Math.pow(t, 0.82) * 194;
        }
        r = mapped;
        g = Math.max(0, mapped - 1);
        b = Math.max(0, mapped - 2);
      }
    }

    // Apply brightness & contrast adjustments
    r = ((r * brightness - 128) * contrast + 128);
    g = ((g * brightness - 128) * contrast + 128);
    b = ((b * brightness - 128) * contrast + 128);

    data[i] = Math.max(0, Math.min(255, r));
    data[i + 1] = Math.max(0, Math.min(255, g));
    data[i + 2] = Math.max(0, Math.min(255, b));
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Полный обратимый рендер фото (поворот, перспектива, кроп, «Чистая тушь», яркость/контраст).
 * Исходник fullBlob никогда не перезаписывается!
 */
export async function renderEditedCanvas(
  blob: Blob,
  editState: PhotoEditState,
  options?: { overrideCleanInk?: boolean; maxSide?: number }
): Promise<HTMLCanvasElement> {
  const img = await loadImageFromBlob(blob);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  const rot = editState.rotate || 0;
  const swap = rot === 90 || rot === 270;
  const baseW = swap ? srcH : srcW;
  const baseH = swap ? srcW : srcH;

  const maxSide = options?.maxSide ?? 1440;
  const scale = Math.min(1, maxSide / Math.max(baseW, baseH));
  const rw = Math.max(1, Math.round(baseW * scale));
  const rh = Math.max(1, Math.round(baseH * scale));

  let canvas = document.createElement('canvas');
  canvas.width = rw;
  canvas.height = rh;
  const ctx = canvas.getContext('2d')!;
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

  if (editState.perspective) {
    canvas = applyPerspectiveWarp(canvas, editState.perspective, maxSide);
  } else if (editState.crop) {
    const { x, y, w, h } = editState.crop;
    const cx = Math.round(x * canvas.width);
    const cy = Math.round(y * canvas.height);
    const cw = Math.max(16, Math.round(w * canvas.width));
    const ch = Math.max(16, Math.round(h * canvas.height));
    const cropped = document.createElement('canvas');
    cropped.width = cw;
    cropped.height = ch;
    cropped.getContext('2d')!.drawImage(canvas, cx, cy, cw, ch, 0, 0, cw, ch);
    canvas = cropped;
  }

  const useCleanInk = options?.overrideCleanInk ?? editState.cleanInk;
  applyCleanInkToCanvas(canvas, useCleanInk, editState.contrast ?? 1, editState.brightness ?? 1);
  return canvas;
}
