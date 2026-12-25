import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, canEncodeVideo } from 'mediabunny';
import type { AnimationTransitionStyle, AspectFormat, SealProfile, Tradition } from '../types/models';
import { createSealPrng, generateSealSpeckles, hashSealSeed } from '../components/brand/SealStamp';
import { computeCollageLayout, formatShortDateRu, getCollageAspectSize } from './analytics';

export type CollageBgMode = 'white' | 'yume' | 'dark' | 'tradition';

export interface CollageFrameInput {
  canvas: HTMLCanvasElement;
  date: string;
  masterLabel: string;
}

export interface CollageOptions {
  format: AspectFormat;
  padding: number; // 0..64 px at 1080 scale
  bgMode: CollageBgMode;
  tradition: Tradition | 'all';
  showDates: boolean;
  headerTitle: string;
  headerSubtitle: string;
  showSeal: boolean;
  seal: SealProfile;
  sealCorner: 'br' | 'bl' | 'tr' | 'tl';
  variant: 0 | 1;
}

export function drawSealOnCanvas(
  ctx: CanvasRenderingContext2D,
  seal: SealProfile,
  x: number,
  y: number,
  size: number
): void {
  const text = (seal.text || '夢').trim().slice(0, 4);
  const w = seal.shape === 'oval' ? Math.round(size * 0.74) : size;
  const h = size;
  const isZhuwen = seal.style === 'zhuwen';
  const borderStyle = seal.borderStyle ?? 'thin';
  const layout = seal.layout ?? 'vertical';
  const textured = seal.textured ?? true;
  // Строго единый цвет пасты для фона, рамки и знаков
  const pasteColor = seal.color ?? '#A82424';

  const pad = Math.ceil(size * 0.1);
  const off = document.createElement('canvas');
  off.width = Math.ceil(w + pad * 2);
  off.height = Math.ceil(h + pad * 2);
  const sctx = off.getContext('2d')!;

  const ox = pad;
  const oy = pad;
  const strokeW =
    borderStyle === 'bold'
      ? Math.max(2.6, size * 0.075)
      : borderStyle === 'double'
      ? Math.max(1.5, size * 0.036)
      : isZhuwen
      ? Math.max(1.8, size * 0.048)
      : Math.max(1.1, size * 0.022);
  // Строгие каменные углы (как настоящий резной камень шоушань)
  const r = Math.max(2, Math.min(Math.round(size * 0.048), Math.round(size * 0.06)));

  sctx.save();
  if (textured) sctx.globalAlpha = 0.95;
  sctx.fillStyle = isZhuwen ? '#FFFFFF' : pasteColor;
  sctx.strokeStyle = pasteColor;
  sctx.lineWidth = strokeW;

  sctx.beginPath();
  if (seal.shape === 'circle' || seal.shape === 'oval') {
    sctx.ellipse(ox + w / 2, oy + h / 2, (w - strokeW) / 2, (h - strokeW) / 2, 0, 0, Math.PI * 2);
  } else {
    sctx.roundRect(ox + strokeW / 2, oy + strokeW / 2, w - strokeW, h - strokeW, r);
  }
  sctx.fill();
  sctx.stroke();
  sctx.restore();

  if (borderStyle === 'double') {
    const doubleGap = Math.max(1.8, strokeW * 1.15);
    const innerInset = strokeW + doubleGap;
    sctx.save();
    sctx.strokeStyle = isZhuwen ? pasteColor : 'rgba(255,255,255,0.92)';
    sctx.lineWidth = Math.max(0.85, size * 0.018);
    sctx.beginPath();
    if (seal.shape === 'circle' || seal.shape === 'oval') {
      sctx.ellipse(
        ox + w / 2,
        oy + h / 2,
        Math.max(2, (w - innerInset * 2) / 2),
        Math.max(2, (h - innerInset * 2) / 2),
        0,
        0,
        Math.PI * 2
      );
    } else {
      sctx.roundRect(
        ox + innerInset,
        oy + innerInset,
        Math.max(4, w - innerInset * 2),
        Math.max(4, h - innerInset * 2),
        Math.max(1, r - 1)
      );
    }
    sctx.stroke();
    sctx.restore();
  }

  sctx.fillStyle = isZhuwen ? pasteColor : '#FFFFFF';
  sctx.textAlign = 'center';
  sctx.textBaseline = 'middle';
  const font = "'Noto Serif TC', 'Songti TC', 'STSong', 'Hiragino Mincho ProN', 'Ma Shan Zheng', serif";

  if (text.length <= 1) {
    sctx.font = `600 ${Math.round(size * 0.54)}px ${font}`;
    sctx.fillText(text, ox + w / 2, oy + h / 2 + size * 0.02);
  } else if (text.length === 2 && layout === 'horizontal') {
    sctx.font = `600 ${Math.round(size * 0.33)}px ${font}`;
    sctx.fillText(text[0], ox + w * 0.31, oy + h / 2 + size * 0.01);
    sctx.fillText(text[1], ox + w * 0.69, oy + h / 2 + size * 0.01);
  } else if (text.length === 2) {
    sctx.font = `600 ${Math.round(size * 0.33)}px ${font}`;
    sctx.fillText(text[0], ox + w / 2, oy + h * 0.32);
    sctx.fillText(text[1], ox + w / 2, oy + h * 0.68);
  } else if (text.length === 3) {
    sctx.font = `600 ${Math.round(size * 0.27)}px ${font}`;
    sctx.fillText(text[0], ox + w * 0.66, oy + h * 0.32);
    sctx.fillText(text[1], ox + w * 0.34, oy + h * 0.32);
    sctx.fillText(text[2], ox + w * 0.5, oy + h * 0.69);
  } else {
    // Классический порядок: справа налево, сверху вниз
    sctx.font = `600 ${Math.round(size * 0.26)}px ${font}`;
    sctx.fillText(text[0], ox + w * 0.66, oy + h * 0.32);
    sctx.fillText(text[1], ox + w * 0.66, oy + h * 0.68);
    sctx.fillText(text[2], ox + w * 0.34, oy + h * 0.32);
    sctx.fillText(text[3], ox + w * 0.34, oy + h * 0.68);
  }

  // Деликатные органические микропробелы живого оттиска (~4–7% площади, без «наждачки»)
  if (textured) {
    sctx.save();
    sctx.globalCompositeOperation = 'destination-out';
    const speckles = generateSealSpeckles(text, w, h, seal.shape);
    for (const sp of speckles) {
      sctx.globalAlpha = sp.alpha;
      sctx.beginPath();
      sctx.arc(ox + sp.x, oy + sp.y, sp.r, 0, Math.PI * 2);
      sctx.fill();
    }
    // Едва заметные микро-сколы по внешнему контуру резного камня
    const edgeRand = createSealPrng(hashSealSeed(text) ^ 0x9e3779b9);
    const nicks = Math.max(8, Math.round(size * 0.16));
    for (let i = 0; i < nicks; i++) {
      const side = Math.floor(edgeRand() * 4);
      let nx = ox;
      let ny = oy;
      if (seal.shape === 'circle' || seal.shape === 'oval') {
        const a = edgeRand() * Math.PI * 2;
        nx = ox + w / 2 + Math.cos(a) * (w / 2);
        ny = oy + h / 2 + Math.sin(a) * (h / 2);
      } else if (side === 0) {
        nx = ox + edgeRand() * w;
        ny = oy;
      } else if (side === 1) {
        nx = ox + edgeRand() * w;
        ny = oy + h;
      } else if (side === 2) {
        nx = ox;
        ny = oy + edgeRand() * h;
      } else {
        nx = ox + w;
        ny = oy + edgeRand() * h;
      }
      sctx.globalAlpha = 0.25 + edgeRand() * 0.3;
      sctx.beginPath();
      sctx.arc(nx, ny, 0.55 + edgeRand() * 0.85, 0, Math.PI * 2);
      sctx.fill();
    }
    sctx.restore();
  }

  ctx.drawImage(off, x - pad, y - pad);
}

function getTraditionBgColor(tradition: Tradition | 'all'): string {
  if (tradition === 'japan') return '#F0B4BF';
  if (tradition === 'korea') return '#43A0FF';
  if (tradition === 'china') return '#F5BC2D';
  return '#FF4D4D';
}

function drawYumePatternCorner(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tradition: Tradition | 'all'
): void {
  const m = Math.round(Math.min(w, h) * 0.085);
  const accent = getTraditionBgColor(tradition);

  ctx.save();
  ctx.globalAlpha = 0.22;
  // Top-left module
  ctx.fillStyle = '#F87777';
  ctx.fillRect(0, 0, m, m);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(m, 0);
  ctx.lineTo(m * 2, 0);
  ctx.arc(m, 0, m, 0, Math.PI / 2);
  ctx.closePath();
  ctx.fill();

  // Bottom-right module
  ctx.fillStyle = '#FF4D4D';
  ctx.beginPath();
  ctx.moveTo(w, h);
  ctx.lineTo(w - m, h);
  ctx.arc(w, h, m, Math.PI, Math.PI * 1.5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = tradition === 'all' ? '#F87777' : accent;
  ctx.fillRect(w - m * 2, h - m, m, m);
  ctx.restore();
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  radius: number
): void {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(dx, dy, dw, dh, radius);
  ctx.clip();

  const srcRatio = img.width / img.height;
  const dstRatio = dw / dh;
  let sx = 0, sy = 0, sw = img.width, sh = img.height;
  if (srcRatio > dstRatio) {
    sw = img.height * dstRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / dstRatio;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx.restore();
}

export function renderCollageToCanvas(
  frames: CollageFrameInput[],
  options: CollageOptions,
  targetBase = 1080
): HTMLCanvasElement {
  const { w, h } = getCollageAspectSize(options.format, targetBase);
  const scale = targetBase / 1080;
  const pad = Math.round(options.padding * scale);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const isDark = options.bgMode === 'dark';
  const isTradition = options.bgMode === 'tradition';
  let bg = '#FFFFFF';
  let textColor = '#070102';
  let mutedText = '#5B5455';

  if (isDark) {
    bg = '#141112';
    textColor = '#F4EFEF';
    mutedText = '#B5ACAE';
  } else if (isTradition) {
    bg = getTraditionBgColor(options.tradition);
    textColor = options.tradition === 'all' ? '#FFFFFF' : '#070102';
    mutedText = options.tradition === 'all' ? 'rgba(255,255,255,0.85)' : 'rgba(7,1,2,0.72)';
  }

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (options.bgMode === 'yume') {
    drawYumePatternCorner(ctx, w, h, options.tradition);
  }

  const hasHeader = Boolean(options.headerTitle.trim() || options.headerSubtitle.trim());
  const headerH = hasHeader ? Math.round(112 * scale) : 0;
  const outerPad = Math.max(Math.round(28 * scale), pad);

  if (hasHeader) {
    ctx.save();
    ctx.fillStyle = textColor;
    ctx.font = `600 ${Math.round(42 * scale)}px Montserrat, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(options.headerTitle.trim(), outerPad, outerPad);
    if (options.headerSubtitle.trim()) {
      ctx.fillStyle = mutedText;
      ctx.font = `500 ${Math.round(24 * scale)}px Montserrat, sans-serif`;
      ctx.fillText(options.headerSubtitle.trim(), outerPad, outerPad + Math.round(52 * scale));
    }
    ctx.restore();
  }

  const gridX = outerPad;
  const gridY = outerPad + headerH;
  const gridW = w - outerPad * 2;
  const gridH = h - outerPad * 2 - headerH;
  const gap = Math.max(Math.round(8 * scale), Math.round(pad * 0.65));

  if (frames.length > 0) {
    const cells = computeCollageLayout(frames.length, options.format, options.variant);
    const radius = Math.round(14 * scale);

    frames.forEach((frame, i) => {
      const cell = cells[i];
      if (!cell) return;
      const cx = gridX + cell.x * gridW + gap / 2;
      const cy = gridY + cell.y * gridH + gap / 2;
      const cw = Math.max(20, cell.w * gridW - gap);
      const ch = Math.max(20, cell.h * gridH - gap);

      drawImageCover(ctx, frame.canvas, cx, cy, cw, ch, radius);

      if (options.showDates) {
        const label = formatShortDateRu(frame.date);
        ctx.save();
        ctx.font = `600 ${Math.round(20 * scale)}px Montserrat, sans-serif`;
        const metrics = ctx.measureText(label);
        const bw = metrics.width + Math.round(22 * scale);
        const bh = Math.round(34 * scale);
        const bx = cx + Math.round(12 * scale);
        const by = cy + ch - bh - Math.round(12 * scale);
        ctx.fillStyle = 'rgba(7, 1, 2, 0.72)';
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, Math.round(8 * scale));
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx + Math.round(11 * scale), by + bh / 2 + 1);
        ctx.restore();
      }
    });
  }

  if (options.showSeal) {
    const sealSize = Math.round(74 * scale);
    const margin = Math.round(32 * scale);
    const sx = options.sealCorner.includes('r') ? w - margin - (options.seal.shape === 'oval' ? sealSize * 0.72 : sealSize) : margin;
    const sy = options.sealCorner.includes('b') ? h - margin - sealSize : margin;
    drawSealOnCanvas(ctx, options.seal, sx, sy, sealSize);
  }

  return canvas;
}

export interface AnimationFrameInput {
  canvas: HTMLCanvasElement;
  date: string;
  label: string;
}

export interface AnimationRenderConfig {
  format: AspectFormat;
  showDate: boolean;
  showLabel: boolean;
  showSeal: boolean;
  seal: SealProfile;
  bgDark?: boolean;
  transition?: AnimationTransitionStyle;
  livingBreath?: boolean;
  titleCard?: boolean;
  titleCardPeriod?: string;
  titleCardCount?: number;
}

export const ANIMATION_TRANSITION_META: Array<{
  id: AnimationTransitionStyle;
  label: string;
  shortLabel: string;
  desc: string;
}> = [
  { id: 'cut', label: 'Резко (Cut)', shortLabel: 'Резко', desc: 'Лёгкий вес для VK GIF' },
  { id: 'inkFade', label: 'Проявление тушью', shortLabel: 'Тушь', desc: 'Через рисовую бумагу' },
  { id: 'scroll', label: 'Разворот свитка', shortLabel: 'Свиток', desc: 'Справа налево с валиком' },
  { id: 'verticalRoll', label: 'Лента вверх', shortLabel: 'Лента', desc: 'Отлично для сторис 9:16' },
  { id: 'pageFlip', label: 'Перелистывание', shortLabel: 'Страница', desc: '2.5D изгиб с тенью' },
  { id: 'cardFlip', label: 'Поворот листа', shortLabel: 'Поворот', desc: '3D-разворот листа' },
  { id: 'brushWipe', label: 'Мазок-шторка', shortLabel: 'Мазок', desc: 'Органичный край кисти' },
];

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function computeFittedRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  zoom = 1
): { dx: number; dy: number; dw: number; dh: number } {
  const srcRatio = srcW / Math.max(1, srcH);
  const dstRatio = dstW / Math.max(1, dstH);
  let dw = dstW;
  let dh = dstH;
  if (srcRatio > dstRatio) {
    dh = dstW / srcRatio;
  } else {
    dw = dstH * srcRatio;
  }
  dw *= zoom;
  dh *= zoom;
  return {
    dx: (dstW - dw) / 2,
    dy: (dstH - dh) / 2,
    dw,
    dh,
  };
}

function drawFrameFitted(
  ctx: CanvasRenderingContext2D,
  frame: AnimationFrameInput,
  w: number,
  h: number,
  alpha = 1,
  zoom = 1,
  offsetX = 0,
  offsetY = 0
): void {
  if (!frame?.canvas) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const { dx, dy, dw, dh } = computeFittedRect(frame.canvas.width, frame.canvas.height, w, h, zoom);
  ctx.drawImage(frame.canvas, dx + offsetX, dy + offsetY, dw, dh);
  ctx.restore();
}

function drawBrushWipePath(ctx: CanvasRenderingContext2D, w: number, h: number, progress: number): void {
  const edgeX = w * (1 - progress);
  const amp = Math.max(12, w * 0.045);
  const steps = 20;
  ctx.beginPath();
  ctx.moveTo(w + amp, 0);
  ctx.lineTo(edgeX + Math.sin(0) * amp, 0);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const y = h * t;
    const wave =
      Math.sin(t * Math.PI * 5 + progress * 2.4) * amp * 0.65 +
      Math.sin(t * Math.PI * 11) * amp * 0.28 +
      Math.cos(t * Math.PI * 3) * amp * 0.2;
    ctx.lineTo(edgeX + wave, y);
  }
  ctx.lineTo(w + amp, h);
  ctx.closePath();
}

export function drawTitleCard(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  config: AnimationRenderConfig
): void {
  const scale = Math.min(w, h) / 720;
  const isDark = Boolean(config.bgDark);
  const bg = isDark ? '#141112' : '#F7F2E8';
  const fg = isDark ? '#F7F2E8' : '#1E1614';
  const muted = isDark ? 'rgba(247,242,232,0.68)' : 'rgba(30,22,20,0.62)';
  const ruleColor = isDark ? 'rgba(247,242,232,0.18)' : 'rgba(30,22,20,0.14)';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle inner frame border inspired by hanging scroll mount
  const inset = Math.round(34 * scale);
  ctx.save();
  ctx.strokeStyle = ruleColor;
  ctx.lineWidth = Math.max(1.5, 2 * scale);
  ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
  ctx.restore();

  const sealSize = Math.round(92 * scale);
  const sealW = config.seal.shape === 'oval' ? Math.round(sealSize * 0.74) : sealSize;
  const centerX = w / 2;
  const centerY = h / 2;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Brand name
  ctx.fillStyle = fg;
  ctx.font = `600 ${Math.round(46 * scale)}px "Noto Serif TC", "Songti TC", Georgia, serif`;
  ctx.fillText('Мечта и тушь', centerX, centerY - Math.round(86 * scale));

  // Decorative hairline
  ctx.strokeStyle = '#C92A2A';
  ctx.lineWidth = Math.max(1.5, 2.2 * scale);
  ctx.beginPath();
  ctx.moveTo(centerX - Math.round(44 * scale), centerY - Math.round(40 * scale));
  ctx.lineTo(centerX + Math.round(44 * scale), centerY - Math.round(40 * scale));
  ctx.stroke();

  // Period
  if (config.titleCardPeriod) {
    ctx.fillStyle = muted;
    ctx.font = `500 ${Math.round(25 * scale)}px Montserrat, sans-serif`;
    ctx.fillText(config.titleCardPeriod, centerX, centerY + Math.round(4 * scale));
  }

  // Sheet count
  if (typeof config.titleCardCount === 'number' && config.titleCardCount > 0) {
    const n = config.titleCardCount;
    const mod10 = n % 10;
    const mod100 = n % 100;
    const word =
      mod10 === 1 && mod100 !== 11
        ? 'лист'
        : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? 'листа'
        : 'листов';
    ctx.fillStyle = fg;
    ctx.font = `600 ${Math.round(28 * scale)}px Montserrat, sans-serif`;
    ctx.fillText(`${n} ${word}`, centerX, centerY + Math.round(46 * scale));
  }
  ctx.restore();

  // Personal red seal centered below
  drawSealOnCanvas(
    ctx,
    config.seal,
    centerX - sealW / 2,
    centerY + Math.round(92 * scale),
    sealSize
  );
}

export function drawAnimationScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  current: AnimationFrameInput,
  next: AnimationFrameInput | null,
  blend: number, // 0..1
  config: AnimationRenderConfig,
  holdProgress = 0 // 0..1 during hold phase for livingBreath
): void {
  const scale = Math.min(w, h) / 720;
  const bg = config.bgDark ? '#141112' : '#FFFFFF';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  if (!current?.canvas) return;

  const transition: AnimationTransitionStyle = config.transition ?? 'cut';
  const clampedBlend = Math.max(0, Math.min(1, blend));
  const eased = easeInOutCubic(clampedBlend);
  const currentZoom = config.livingBreath ? 1 + 0.05 * Math.max(0, Math.min(1, holdProgress)) : 1;
  const nextZoom = config.livingBreath ? 1.0 : 1;

  if (!next || clampedBlend <= 0 || transition === 'cut') {
    const targetFrame = next && clampedBlend >= 0.5 && transition === 'cut' ? next : current;
    drawFrameFitted(ctx, targetFrame, w, h, 1, currentZoom);
  } else if (transition === 'inkFade') {
    // Soft fade through warm rice paper (#F7F2E8) or dark ink wash
    const washColor = config.bgDark ? '#1B1617' : '#F7F2E8';
    drawFrameFitted(ctx, current, w, h, 1 - eased, currentZoom);
    ctx.save();
    ctx.fillStyle = washColor;
    ctx.globalAlpha = Math.sin(clampedBlend * Math.PI) * 0.85;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
    drawFrameFitted(ctx, next, w, h, eased, nextZoom);
  } else if (transition === 'scroll') {
    // Hanging scroll unrolling right-to-left with shadow & roller edge
    drawFrameFitted(ctx, current, w, h, 1, currentZoom);
    const revealX = w * (1 - eased);
    ctx.save();
    ctx.beginPath();
    ctx.rect(revealX, 0, w - revealX, h);
    ctx.clip();
    ctx.fillStyle = bg;
    ctx.fillRect(revealX, 0, w - revealX, h);
    drawFrameFitted(ctx, next, w, h, 1, nextZoom);
    ctx.restore();

    // Vertical cast shadow to the left of the unrolling edge
    const shadowW = Math.max(16, Math.round(38 * scale));
    const sGrad = ctx.createLinearGradient(revealX - shadowW, 0, revealX, 0);
    sGrad.addColorStop(0, 'rgba(7, 1, 2, 0)');
    sGrad.addColorStop(1, 'rgba(7, 1, 2, 0.36)');
    ctx.fillStyle = sGrad;
    ctx.fillRect(revealX - shadowW, 0, shadowW, h);

    // Subtle wooden scroll roller edge
    const rollerW = Math.max(6, Math.round(14 * scale));
    const rGrad = ctx.createLinearGradient(revealX - rollerW / 2, 0, revealX + rollerW / 2, 0);
    rGrad.addColorStop(0, '#6A4C38');
    rGrad.addColorStop(0.5, '#C8A582');
    rGrad.addColorStop(1, '#5A3E2D');
    ctx.fillStyle = rGrad;
    ctx.fillRect(revealX - rollerW / 2, 0, rollerW, h);
  } else if (transition === 'verticalRoll') {
    // Vertical silk feed: current glides up, next rises from bottom
    const shiftY = Math.round(h * eased);
    drawFrameFitted(ctx, current, w, h, 1, currentZoom, 0, -shiftY);
    drawFrameFitted(ctx, next, w, h, 1, nextZoom, 0, h - shiftY);
    const seamY = h - shiftY;
    const g = ctx.createLinearGradient(0, seamY - 22 * scale, 0, seamY + 10 * scale);
    g.addColorStop(0, 'rgba(7,1,2,0)');
    g.addColorStop(0.68, 'rgba(7,1,2,0.28)');
    g.addColorStop(1, 'rgba(7,1,2,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, seamY - 22 * scale, w, 32 * scale);
  } else if (transition === 'pageFlip') {
    // 2.5D curved page turn rendered with 18 vertical strips + folding shadow & highlight
    drawFrameFitted(ctx, next, w, h, 1, nextZoom);
    const strips = 18;
    const turnEdge = w * (1 - eased);
    const stripW = Math.ceil(w / strips);
    const curlHeight = Math.sin(eased * Math.PI) * h * 0.045;

    // Cast shadow onto the next sheet underneath
    const castW = Math.max(24, w * 0.14 * Math.sin(eased * Math.PI));
    const castGrad = ctx.createLinearGradient(turnEdge, 0, turnEdge + castW, 0);
    castGrad.addColorStop(0, 'rgba(7, 1, 2, 0.38)');
    castGrad.addColorStop(1, 'rgba(7, 1, 2, 0)');
    ctx.fillStyle = castGrad;
    ctx.fillRect(turnEdge, 0, castW, h);

    // Offscreen current sheet so strips respect fitted letterboxing
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const octx = off.getContext('2d')!;
    octx.fillStyle = config.bgDark ? '#1B1617' : '#F7F2E8';
    octx.fillRect(0, 0, w, h);
    drawFrameFitted(octx, current, w, h, 1, currentZoom);

    for (let i = 0; i < strips; i++) {
      const sx = i * stripW;
      const sw = Math.min(stripW, w - sx);
      if (sw <= 0) break;
      const rel = i / Math.max(1, strips - 1); // 0 = spine, 1 = outer edge
      const compressedX = sx * (1 - eased);
      const compressedW = Math.max(1, sw * (1 - eased));
      const sinWave = Math.sin(rel * Math.PI * 0.5);
      const topOffset = curlHeight * sinWave * (1 - Math.abs(eased - 0.5) * 0.6);
      const destH = h - topOffset * 2;
      ctx.drawImage(off, sx, 0, sw, h, compressedX, topOffset, compressedW + 0.6, destH);

      // Gentle ridge shading and edge highlight
      const shadeAlpha = Math.sin(eased * Math.PI) * (0.28 * rel);
      ctx.fillStyle = `rgba(7, 1, 2, ${shadeAlpha.toFixed(3)})`;
      ctx.fillRect(compressedX, topOffset, compressedW + 0.6, destH);
    }

    // Crisp paper edge highlight along turning fold
    const hlW = Math.max(2, Math.round(4 * scale));
    ctx.fillStyle = 'rgba(255, 250, 240, 0.72)';
    ctx.fillRect(Math.max(0, turnEdge - hlW), 0, hlW, h);
  } else if (transition === 'cardFlip') {
    // 3D card flip: scaleX = |cos(theta)| with depth shadow, swap frame at pi/2
    const theta = eased * Math.PI;
    const cosVal = Math.cos(theta);
    const scaleX = Math.max(0.02, Math.abs(cosVal));
    const showNext = theta >= Math.PI / 2;
    const activeFrame = showNext ? next : current;
    const zoom = showNext ? nextZoom : currentZoom;

    ctx.fillStyle = config.bgDark ? '#0B090A' : '#EDE6D8';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(scaleX, 1 - Math.sin(theta) * 0.04);
    ctx.translate(-w / 2, -h / 2);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    drawFrameFitted(ctx, activeFrame, w, h, 1, zoom);

    // Depth shadow peaking at 90deg edge-on
    const depth = (1 - scaleX) * 0.42;
    ctx.fillStyle = `rgba(7, 1, 2, ${depth.toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  } else if (transition === 'brushWipe') {
    // Organic wavy brush-edge vertical reveal
    drawFrameFitted(ctx, current, w, h, 1, currentZoom);
    ctx.save();
    drawBrushWipePath(ctx, w, h, eased);
    ctx.clip();
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    drawFrameFitted(ctx, next, w, h, 1, nextZoom);
    ctx.restore();

    // Soft ink hairline along the brush edge
    ctx.save();
    drawBrushWipePath(ctx, w, h, eased);
    ctx.strokeStyle = config.bgDark ? 'rgba(247,242,232,0.22)' : 'rgba(20,16,15,0.22)';
    ctx.lineWidth = Math.max(2, 5 * scale);
    ctx.stroke();
    ctx.restore();
  }

  const active = next && eased >= 0.5 ? next : current;

  if (config.showDate || config.showLabel) {
    const scrimH = Math.round(130 * scale);
    const grad = ctx.createLinearGradient(0, h - scrimH, 0, h);
    grad.addColorStop(0, 'rgba(7, 1, 2, 0)');
    grad.addColorStop(1, 'rgba(7, 1, 2, 0.78)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, h - scrimH, w, scrimH);

    const pad = Math.round(28 * scale);
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'bottom';
    let bottomY = h - pad;
    if (config.showLabel && active.label) {
      ctx.font = `500 ${Math.round(22 * scale)}px Montserrat, sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.fillText(active.label, pad, bottomY);
      bottomY -= Math.round(30 * scale);
    }
    if (config.showDate) {
      ctx.font = `600 ${Math.round(30 * scale)}px Montserrat, sans-serif`;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(formatShortDateRu(active.date), pad, bottomY);
    }
    ctx.restore();
  }

  if (config.showSeal) {
    const sealSize = Math.round(62 * scale);
    const pad = Math.round(24 * scale);
    const sw = config.seal.shape === 'oval' ? sealSize * 0.72 : sealSize;
    drawSealOnCanvas(ctx, config.seal, w - pad - sw, h - pad - sealSize, sealSize);
  }
}

export type GifQualityPreset = 'light' | 'medium' | 'high' | 'ultra';

export const GIF_QUALITY_PRESETS: Record<
  GifQualityPreset,
  {
    label: string;
    shortLabel: string;
    desc: string;
    baseSide: number;
    maxColors: number;
    quantFormat: 'rgb444' | 'rgb565';
  }
> = {
  light: {
    label: 'Лёгкий (для VK / Telegram)',
    shortLabel: 'Лёгкий (VK / TG)',
    desc: 'до 480px · 64 цвета · плавный автоплей',
    baseSide: 480,
    maxColors: 64,
    quantFormat: 'rgb444',
  },
  medium: {
    label: 'Средний',
    shortLabel: 'Средний',
    desc: 'до 640px · 128 цветов',
    baseSide: 640,
    maxColors: 128,
    quantFormat: 'rgb444',
  },
  high: {
    label: 'Высокий (архив)',
    shortLabel: 'Высокий (архив)',
    desc: 'до 800px · 256 цветов',
    baseSide: 800,
    maxColors: 256,
    quantFormat: 'rgb565',
  },
  ultra: {
    label: 'Сильное сжатие',
    shortLabel: 'До 400px / 48 цв.',
    desc: 'до 400px · 48 цветов · минимальный вес',
    baseSide: 400,
    maxColors: 48,
    quantFormat: 'rgb444',
  },
};

function makeEvenSize(rawW: number, rawH: number): { w: number; h: number } {
  const w = Math.max(2, rawW % 2 === 0 ? rawW : rawW - 1);
  const h = Math.max(2, rawH % 2 === 0 ? rawH : rawH - 1);
  return { w, h };
}

/**
 * 100% офлайн экспорт GIF с помощью gifenc.
 * Для плавных переходов использует ровно 5 промежуточных кадров ради баланса веса и плавности.
 */
export async function exportAnimationGif(
  frames: AnimationFrameInput[],
  config: AnimationRenderConfig,
  delayMs: number,
  crossfade: boolean,
  onProgress?: (pct: number) => void,
  qualityPreset: GifQualityPreset = 'light'
): Promise<Blob> {
  if (frames.length === 0) throw new Error('Выберите хотя бы 1 кадр');

  const preset = GIF_QUALITY_PRESETS[qualityPreset] ?? GIF_QUALITY_PRESETS.light;
  const mod = await import('gifenc');
  const api = typeof mod.GIFEncoder === 'function' ? mod : mod.default;
  const gif = api.GIFEncoder();

  const rawSize = getCollageAspectSize(config.format, preset.baseSide);
  const { w, h } = makeEvenSize(rawSize.w, rawSize.h);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  const resolvedTransition: AnimationTransitionStyle =
    config.transition ?? (crossfade ? 'inkFade' : 'cut');
  const effectiveConfig: AnimationRenderConfig = { ...config, transition: resolvedTransition };
  const isSmooth = resolvedTransition !== 'cut';

  const stepItems: Array<
    | { kind: 'scene'; a: AnimationFrameInput; b: AnimationFrameInput | null; blend: number; hold: number; delay: number }
    | { kind: 'title'; delay: number }
  > = [];

  const transitionSteps = isSmooth && frames.length > 1 ? 5 : 0;
  const transTotalMs = Math.min(480, Math.round(delayMs * 0.46));
  const holdMs = Math.max(120, delayMs - transTotalMs);

  for (let i = 0; i < frames.length; i++) {
    const cur = frames[i];
    const isLast = i === frames.length - 1;
    const nxt = frames[(i + 1) % frames.length];

    if (config.livingBreath) {
      const breathSlices = 2;
      const sliceDelay = Math.max(60, Math.round((transitionSteps > 0 ? holdMs : delayMs) / breathSlices));
      for (let b = 0; b < breathSlices; b++) {
        stepItems.push({
          kind: 'scene',
          a: cur,
          b: null,
          blend: 0,
          hold: breathSlices > 1 ? b / (breathSlices - 1) : 0,
          delay: sliceDelay,
        });
      }
    } else {
      stepItems.push({
        kind: 'scene',
        a: cur,
        b: null,
        blend: 0,
        hold: 0,
        delay: transitionSteps > 0 ? holdMs : delayMs,
      });
    }

    if (transitionSteps > 0 && !(config.titleCard && isLast)) {
      for (let s = 1; s <= transitionSteps; s++) {
        stepItems.push({
          kind: 'scene',
          a: cur,
          b: nxt,
          blend: s / (transitionSteps + 1),
          hold: config.livingBreath ? 1 : 0,
          delay: Math.round(transTotalMs / transitionSteps),
        });
      }
    }
  }

  if (config.titleCard) {
    stepItems.push({ kind: 'title', delay: 1200 });
  }

  for (let i = 0; i < stepItems.length; i++) {
    const item = stepItems[i];
    if (item.kind === 'title') {
      drawTitleCard(ctx, w, h, effectiveConfig);
    } else {
      drawAnimationScene(ctx, w, h, item.a, item.b, item.blend, effectiveConfig, item.hold);
    }
    const { data } = ctx.getImageData(0, 0, w, h);
    const palette = api.quantize(data, preset.maxColors, { format: preset.quantFormat });
    const index = api.applyPalette(data, palette, preset.quantFormat);
    gif.writeFrame(index, w, h, {
      palette,
      delay: Math.max(20, item.delay),
      dispose: 2,
      repeat: 0,
    });
    if (onProgress) onProgress(Math.round(((i + 1) / stepItems.length) * 100));
    await new Promise((r) => setTimeout(r, 0));
  }

  gif.finish();
  return new Blob([gif.bytes().slice().buffer as ArrayBuffer], { type: 'image/gif' });
}

/**
 * Экспорт MP4 через mediabunny + WebCodecs (CanvasSource / Mp4OutputFormat с fastStart).
 * Оптимальный битрейт ~1.1 Mbps даёт лёгкие файлы для VK, Telegram и сторис.
 */
export async function exportAnimationMp4(
  frames: AnimationFrameInput[],
  config: AnimationRenderConfig,
  delayMs: number,
  crossfade: boolean,
  onProgress?: (pct: number) => void
): Promise<{ blob: Blob; ext: 'mp4' | 'webm'; usedFallback: boolean }> {
  if (frames.length === 0) throw new Error('Выберите хотя бы 1 кадр');

  const rawSize = getCollageAspectSize(config.format, 720);
  const w = rawSize.w % 2 === 0 ? rawSize.w : rawSize.w + 1;
  const h = rawSize.h % 2 === 0 ? rawSize.h : rawSize.h + 1;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const resolvedTransition: AnimationTransitionStyle =
    config.transition ?? (crossfade ? 'inkFade' : 'cut');
  const effectiveConfig: AnimationRenderConfig = { ...config, transition: resolvedTransition };
  const isSmooth = resolvedTransition !== 'cut';

  let supportsWebCodecsAvc = false;
  try {
    supportsWebCodecsAvc =
      typeof VideoEncoder !== 'undefined' &&
      (await canEncodeVideo('avc', { width: w, height: h, bitrate: 1_100_000 }));
  } catch {
    supportsWebCodecsAvc = false;
  }

  if (supportsWebCodecsAvc) {
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      target: new BufferTarget(),
    });
    const source = new CanvasSource(canvas, {
      codec: 'avc',
      bitrate: 1_100_000,
    });
    output.addVideoTrack(source);
    await output.start();

    const frameSec = delayMs / 1000;
    const transSec = isSmooth && frames.length > 1 ? Math.min(0.48, frameSec * 0.42) : 0;
    const holdSec = Math.max(0.15, frameSec - transSec);
    const transSamples = transSec > 0 ? 10 : 0;
    const breathSamples = config.livingBreath ? Math.max(6, Math.round(holdSec * 12)) : 1;

    let time = 0;
    for (let i = 0; i < frames.length; i++) {
      const cur = frames[i];
      const isLast = i === frames.length - 1;
      const nxt = frames[(i + 1) % frames.length];

      const hdt = holdSec / breathSamples;
      for (let b = 0; b < breathSamples; b++) {
        const hp = breathSamples > 1 ? b / (breathSamples - 1) : 0;
        drawAnimationScene(ctx, w, h, cur, null, 0, effectiveConfig, hp);
        await source.add(time, hdt);
        time += hdt;
      }

      if (transSamples > 0 && !(config.titleCard && isLast)) {
        const dt = transSec / transSamples;
        for (let s = 1; s <= transSamples; s++) {
          drawAnimationScene(
            ctx,
            w,
            h,
            cur,
            nxt,
            s / (transSamples + 1),
            effectiveConfig,
            config.livingBreath ? 1 : 0
          );
          await source.add(time, dt);
          time += dt;
        }
      }
      if (onProgress) onProgress(Math.round(((i + 1) / frames.length) * 100));
    }

    if (config.titleCard) {
      drawTitleCard(ctx, w, h, effectiveConfig);
      await source.add(time, 1.2);
    }

    await output.finalize();
    const buffer = output.target.buffer;
    if (!buffer) throw new Error('Не удалось финализировать MP4');
    return {
      blob: new Blob([buffer], { type: 'video/mp4' }),
      ext: 'mp4',
      usedFallback: false,
    };
  }

  // Fallback: MediaRecorder (WebM/MP4 where supported)
  if (typeof MediaRecorder !== 'undefined' && typeof canvas.captureStream === 'function') {
    const mimeCandidates = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
    if (mimeType) {
      const stream = canvas.captureStream(15);
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      const done = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
        recorder.onerror = () => reject(new Error('Ошибка записи видео'));
      });
      recorder.start();

      for (let i = 0; i < frames.length; i++) {
        drawAnimationScene(ctx, w, h, frames[i], null, 0, config);
        if (onProgress) onProgress(Math.round(((i + 1) / frames.length) * 100));
        await new Promise((r) => setTimeout(r, delayMs));
      }
      recorder.stop();
      const blob = await done;
      return {
        blob,
        ext: mimeType.includes('mp4') ? 'mp4' : 'webm',
        usedFallback: true,
      };
    }
  }

  throw new Error(
    'Ваш браузер не поддерживает кодирование видео H.264 (WebCodecs). Пожалуйста, сохраните анимацию в формате GIF — он работает везде.'
  );
}

export interface ComparisonOverlayTransform {
  offsetX: number; // normalized relative to canvas width (-0.6..0.6)
  offsetY: number; // normalized relative to canvas height (-0.6..0.6)
  scale: number;   // 0.6..1.8
}

export function renderComparisonToCanvas(
  left: HTMLCanvasElement,
  right: HTMLCanvasElement,
  mode: 'slider' | 'sideBySide' | 'overlay',
  splitPos: number, // 0..1
  overlayAlpha: number, // 0..1
  leftLabel: string,
  rightLabel: string,
  seal?: SealProfile,
  overlayTransform?: ComparisonOverlayTransform
): HTMLCanvasElement {
  const targetH = 1080;
  const targetW = mode === 'sideBySide' ? 1440 : 1080;
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);

  const drawLabel = (text: string, x: number, y: number, align: CanvasTextAlign = 'left') => {
    if (!text) return;
    ctx.save();
    ctx.font = '600 22px Montserrat, sans-serif';
    const w = ctx.measureText(text).width + 26;
    const h = 40;
    const rx = align === 'right' ? x - w : x;
    ctx.fillStyle = 'rgba(7, 1, 2, 0.72)';
    ctx.beginPath();
    ctx.roundRect(rx, y, w, h, 8);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(text, rx + 13, y + h / 2 + 1);
    ctx.restore();
  };

  if (mode === 'sideBySide') {
    const gap = 16;
    const cellW = (targetW - gap * 3) / 2;
    const cellH = targetH - gap * 2;
    drawImageCover(ctx, left, gap, gap, cellW, cellH, 14);
    drawImageCover(ctx, right, gap * 2 + cellW, gap, cellW, cellH, 14);
    drawLabel(leftLabel, gap + 18, targetH - gap - 56);
    drawLabel(rightLabel, gap * 2 + cellW + 18, targetH - gap - 56);
  } else if (mode === 'slider') {
    drawImageCover(ctx, right, 0, 0, targetW, targetH, 0);
    const sx = Math.round(targetW * splitPos);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, sx, targetH);
    ctx.clip();
    drawImageCover(ctx, left, 0, 0, targetW, targetH, 0);
    ctx.restore();
    ctx.strokeStyle = '#FF4D4D';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, targetH);
    ctx.stroke();
    drawLabel(leftLabel, 24, targetH - 64);
    drawLabel(rightLabel, targetW - 24, targetH - 64, 'right');
  } else {
    drawImageCover(ctx, left, 0, 0, targetW, targetH, 0);
    ctx.save();
    ctx.globalAlpha = overlayAlpha;
    if (overlayTransform) {
      const tx = overlayTransform.offsetX * targetW;
      const ty = overlayTransform.offsetY * targetH;
      const sc = Math.max(0.6, Math.min(1.8, overlayTransform.scale));
      ctx.translate(targetW / 2 + tx, targetH / 2 + ty);
      ctx.scale(sc, sc);
      ctx.translate(-targetW / 2, -targetH / 2);
    }
    drawImageCover(ctx, right, 0, 0, targetW, targetH, 0);
    ctx.restore();
    drawLabel(`${leftLabel} / ${rightLabel}`, 24, targetH - 64);
  }

  if (seal) {
    const sz = 68;
    const sw = seal.shape === 'oval' ? sz * 0.72 : sz;
    drawSealOnCanvas(ctx, seal, targetW - 28 - sw, 28, sz);
  }

  return canvas;
}

export async function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Не удалось сформировать PNG'))),
      'image/png'
    );
  });
}

export function resolveExportMimeType(filename: string, rawType?: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (rawType && rawType !== 'application/octet-stream') return rawType;
  return 'image/png';
}

export async function shareOrDownloadBlob(blob: Blob, filename: string): Promise<'shared' | 'downloaded'> {
  const mime = resolveExportMimeType(filename, blob.type);
  const typedBlob = blob.type === mime ? blob : new Blob([blob], { type: mime });

  try {
    const file = new File([typedBlob], filename, { type: mime });
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] }) &&
      typeof navigator.share === 'function'
    ) {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    }
  } catch (err) {
    // User cancelled share dialog or share unsupported — fallback only if not AbortError
    if (err instanceof Error && err.name === 'AbortError') {
      return 'shared';
    }
  }

  const url = URL.createObjectURL(typedBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}
