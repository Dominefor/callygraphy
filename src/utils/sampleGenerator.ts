import type { JournalEntry, MediaRecord, Tradition } from '../types/models';
import { saveEntry, saveMedia } from './db';
import { createId, DEFAULT_EDIT_STATE } from './image';

interface SampleSpec {
  date: string;
  tradition: Tradition;
  masterId: string;
  styleId: string;
  monument: string;
  char: string;
  note: string;
  paper: string;
  brush: string;
  ink: string;
  favorite: boolean;
  needsReview: boolean;
  warmTint: string;
  inkTone: string;
  strokeWeight: number;
  withSeal: boolean;
  lang: 'zh-Hant' | 'ja' | 'ko';
}

const SAMPLE_SPECS: SampleSpec[] = [
  {
    date: '2026-10-12',
    tradition: 'china',
    masterId: 'wang-xizhi',
    styleId: 'cn-xingshu',
    monument: 'Ланьтин сюй — 永 (Вечность)',
    char: '永',
    note: 'Первая проба с кистью коза. Горизонталь пока уходит вниз, нужно поднять правый край и мягче войти в крюк.',
    paper: 'Баньшэн',
    brush: 'Коза',
    ink: 'Жидкая',
    favorite: false,
    needsReview: true,
    warmTint: '#F4ECDC',
    inkTone: '#2B2625',
    strokeWeight: 0.92,
    withSeal: false,
    lang: 'zh-Hant',
  },
  {
    date: '2026-11-04',
    tradition: 'china',
    masterId: 'wang-xizhi',
    styleId: 'cn-kaishu',
    monument: 'Шэнцзяо сюй — 和 (Гармония)',
    char: '和',
    note: 'Увереннее держится центральный кончик. Отработали ритм левой и правой части знака.',
    paper: 'Шэн',
    brush: 'Смешанная',
    ink: 'Тёртая',
    favorite: true,
    needsReview: false,
    warmTint: '#F7F1E4',
    inkTone: '#191616',
    strokeWeight: 1,
    withSeal: true,
    lang: 'zh-Hant',
  },
  {
    date: '2026-11-19',
    tradition: 'china',
    masterId: 'ouyang-xun',
    styleId: 'cn-kaishu',
    monument: 'Цзючэнгун лицюань мин — 道 (Путь)',
    char: '道',
    note: 'Строгая вертикальная ось по Оуян Сюню. На уроке уточнить угол поворота в правом плече.',
    paper: 'Шу',
    brush: 'Волк',
    ink: 'Тёртая',
    favorite: true,
    needsReview: true,
    warmTint: '#F6F2EA',
    inkTone: '#141212',
    strokeWeight: 1.04,
    withSeal: true,
    lang: 'zh-Hant',
  },
  {
    date: '2026-11-28',
    tradition: 'japan',
    masterId: 'ryokan',
    styleId: 'jp-kana',
    monument: 'Свободный лист — 夢 (Мечта)',
    char: '夢',
    note: 'Попробовал лёгкое дыхание кисти на васи, больше белого пространства сверху и снизу.',
    paper: 'Васи',
    brush: 'Коза',
    ink: 'Тёртая',
    favorite: true,
    needsReview: false,
    warmTint: '#F3ECE2',
    inkTone: '#232020',
    strokeWeight: 0.96,
    withSeal: true,
    lang: 'ja',
  },
  {
    date: '2026-12-08',
    tradition: 'korea',
    masterId: 'han-ho',
    styleId: 'kr-gungche',
    monument: 'Упражнение кунчхе — 꿈 (Мечта)',
    char: '꿈',
    note: 'Спокойная вертикаль и мягкое закругление кругов в стиле дворцового письма.',
    paper: 'Ханчжи',
    brush: 'Смешанная',
    ink: 'Жидкая',
    favorite: true,
    needsReview: false,
    warmTint: '#F5EFE3',
    inkTone: '#1A1818',
    strokeWeight: 1.02,
    withSeal: true,
    lang: 'ko',
  },
  {
    date: '2026-12-18',
    tradition: 'china',
    masterId: 'wang-xizhi',
    styleId: 'cn-xingshu',
    monument: 'Ланьтин сюй — 永 (повторный лист)',
    char: '永',
    note: 'Заметно свободнее работает запястье! Крюк пружинит, нижние откидные стали сбалансированы.',
    paper: 'Баньшэн',
    brush: 'Смешанная',
    ink: 'Тёртая',
    favorite: true,
    needsReview: false,
    warmTint: '#F8F4EC',
    inkTone: '#110F10',
    strokeWeight: 1.08,
    withSeal: true,
    lang: 'zh-Hant',
  },
];

function drawCalligraphySheet(spec: SampleSpec, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = Math.round(size * 1.25);
  const ctx = canvas.getContext('2d')!;

  // Organic textured rice paper background
  const grad = ctx.createRadialGradient(
    canvas.width * 0.45,
    canvas.height * 0.42,
    canvas.width * 0.08,
    canvas.width * 0.5,
    canvas.height * 0.5,
    canvas.height * 0.72
  );
  grad.addColorStop(0, spec.warmTint);
  grad.addColorStop(1, '#E6DCCA');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle paper fibers
  ctx.strokeStyle = 'rgba(120, 96, 70, 0.045)';
  ctx.lineWidth = Math.max(1, size * 0.0018);
  let seed = spec.date.split('').reduce((s, ch) => s + ch.charCodeAt(0) * 13, 17);
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 65; i++) {
    const x = rand() * canvas.width;
    const y = rand() * canvas.height;
    const len = (10 + rand() * 44) * (size / 720);
    const a = rand() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }

  // Subtle border line
  const pad = size * 0.08;
  ctx.strokeStyle = 'rgba(40, 30, 22, 0.1)';
  ctx.lineWidth = Math.max(1, size * 0.002);
  ctx.strokeRect(pad, pad, canvas.width - pad * 2, canvas.height - pad * 2);

  // Draw smooth expressive brush strokes (avoids blocky bitmap fallback fonts on Linux)
  ctx.save();
  ctx.strokeStyle = spec.inkTone;
  ctx.fillStyle = spec.inkTone;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const wScale = size * spec.strokeWeight;
  const drawBrush = (points: Array<[number, number, number]>) => {
    for (let i = 0; i < points.length - 1; i++) {
      const [x1, y1, r1] = points[i];
      const [x2, y2, r2] = points[i + 1];
      const steps = 48;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const x = (x1 + (x2 - x1) * t) * canvas.width;
        const y = (y1 + (y2 - y1) * t) * canvas.height;
        const r = (r1 + (r2 - r1) * t) * wScale;
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.92, -0.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  if (spec.char === '永') {
    drawBrush([[0.48, 0.21, 0.022], [0.53, 0.25, 0.030]]);
    drawBrush([[0.36, 0.31, 0.022], [0.52, 0.295, 0.026], [0.56, 0.30, 0.031]]);
    drawBrush([[0.54, 0.31, 0.029], [0.535, 0.50, 0.026], [0.525, 0.67, 0.028], [0.44, 0.62, 0.013]]);
    drawBrush([[0.23, 0.43, 0.020], [0.39, 0.41, 0.025], [0.31, 0.52, 0.019], [0.22, 0.61, 0.009]]);
    drawBrush([[0.71, 0.36, 0.023], [0.57, 0.45, 0.016]]);
    drawBrush([[0.56, 0.46, 0.018], [0.65, 0.55, 0.027], [0.78, 0.62, 0.011]]);
  } else if (spec.char === '和') {
    drawBrush([[0.41, 0.25, 0.023], [0.28, 0.30, 0.015]]);
    drawBrush([[0.21, 0.41, 0.022], [0.45, 0.38, 0.025]]);
    drawBrush([[0.35, 0.29, 0.025], [0.34, 0.65, 0.021]]);
    drawBrush([[0.33, 0.41, 0.020], [0.21, 0.57, 0.010]]);
    drawBrush([[0.36, 0.45, 0.016], [0.43, 0.52, 0.022]]);
    drawBrush([[0.54, 0.36, 0.022], [0.54, 0.58, 0.024]]);
    drawBrush([[0.54, 0.36, 0.020], [0.76, 0.345, 0.026], [0.74, 0.57, 0.022]]);
    drawBrush([[0.54, 0.575, 0.020], [0.75, 0.565, 0.022]]);
  } else if (spec.char === '道') {
    drawBrush([[0.46, 0.21, 0.020], [0.51, 0.26, 0.026]]);
    drawBrush([[0.67, 0.20, 0.022], [0.61, 0.27, 0.014]]);
    drawBrush([[0.42, 0.30, 0.021], [0.74, 0.275, 0.026]]);
    drawBrush([[0.57, 0.30, 0.018], [0.54, 0.35, 0.014]]);
    drawBrush([[0.46, 0.36, 0.021], [0.46, 0.56, 0.020]]);
    drawBrush([[0.46, 0.36, 0.020], [0.70, 0.345, 0.025], [0.69, 0.56, 0.021]]);
    drawBrush([[0.47, 0.425, 0.014], [0.68, 0.415, 0.015]]);
    drawBrush([[0.47, 0.49, 0.014], [0.68, 0.48, 0.015]]);
    drawBrush([[0.47, 0.555, 0.016], [0.69, 0.545, 0.018]]);
    drawBrush([[0.23, 0.25, 0.020], [0.29, 0.30, 0.024]]);
    drawBrush([[0.19, 0.44, 0.022], [0.31, 0.42, 0.020], [0.25, 0.52, 0.018], [0.32, 0.58, 0.021]]);
    drawBrush([[0.19, 0.62, 0.018], [0.34, 0.60, 0.024], [0.58, 0.65, 0.028], [0.80, 0.64, 0.012]]);
  } else if (spec.char === '꿈') {
    // Graceful Korean hangul 꿈 curves
    drawBrush([[0.28, 0.24, 0.020], [0.47, 0.23, 0.022], [0.45, 0.35, 0.016]]);
    drawBrush([[0.55, 0.24, 0.020], [0.74, 0.23, 0.022], [0.71, 0.35, 0.016]]);
    drawBrush([[0.21, 0.41, 0.024], [0.52, 0.395, 0.026], [0.80, 0.40, 0.024]]);
    drawBrush([[0.34, 0.50, 0.022], [0.68, 0.495, 0.024], [0.67, 0.66, 0.022], [0.34, 0.66, 0.022], [0.34, 0.50, 0.020]]);
  } else {
    // Flowing cursive 夢 inspired ink gesture
    drawBrush([[0.24, 0.26, 0.022], [0.52, 0.23, 0.026], [0.76, 0.24, 0.020]]);
    drawBrush([[0.39, 0.20, 0.022], [0.38, 0.31, 0.016]]);
    drawBrush([[0.61, 0.19, 0.022], [0.60, 0.30, 0.016]]);
    drawBrush([[0.28, 0.36, 0.019], [0.72, 0.34, 0.022], [0.69, 0.43, 0.017], [0.31, 0.44, 0.017], [0.28, 0.36, 0.016]]);
    drawBrush([[0.24, 0.49, 0.018], [0.76, 0.47, 0.020]]);
    drawBrush([[0.50, 0.49, 0.020], [0.34, 0.58, 0.014]]);
    drawBrush([[0.42, 0.54, 0.018], [0.64, 0.52, 0.022], [0.47, 0.65, 0.020], [0.33, 0.70, 0.008]]);
    drawBrush([[0.39, 0.59, 0.016], [0.49, 0.63, 0.020]]);
  }
  ctx.restore();

  // Quiet date colophon on the left
  ctx.save();
  ctx.fillStyle = 'rgba(28, 24, 24, 0.62)';
  ctx.font = `500 ${Math.round(size * 0.032)}px Montserrat, sans-serif`;
  ctx.textAlign = 'center';
  const dateLabel = spec.date.replace(/-/g, '.');
  ctx.fillText(dateLabel, canvas.width * 0.18, canvas.height * 0.74);
  ctx.restore();

  // Optional red seal stamp (drawn cleanly as geometric seal)
  if (spec.withSeal) {
    const ss = size * 0.078;
    const sx = canvas.width * 0.14;
    const sy = canvas.height * 0.77;
    ctx.fillStyle = '#C92A2A';
    ctx.beginPath();
    ctx.roundRect(sx, sy, ss, ss, ss * 0.14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,248,240,0.88)';
    ctx.lineWidth = Math.max(1.5, ss * 0.065);
    ctx.strokeRect(sx + ss * 0.2, sy + ss * 0.2, ss * 0.6, ss * 0.6);
    ctx.beginPath();
    ctx.moveTo(sx + ss * 0.5, sy + ss * 0.2);
    ctx.lineTo(sx + ss * 0.5, sy + ss * 0.8);
    ctx.moveTo(sx + ss * 0.2, sy + ss * 0.5);
    ctx.lineTo(sx + ss * 0.8, sy + ss * 0.5);
    ctx.stroke();
  }

  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Canvas encode failed'))),
      'image/jpeg',
      quality
    );
  });
}

/**
 * По явному нажатию пользователя добавляет учебную серию из 6 листов
 * напрямую в IndexedDB через тот же формат хранения, что и обычные фото.
 */
export async function loadSamplePracticeSet(): Promise<JournalEntry[]> {
  const created: JournalEntry[] = [];
  for (const spec of SAMPLE_SPECS) {
    const fullCanvas = drawCalligraphySheet(spec, 900);
    const thumbCanvas = drawCalligraphySheet(spec, 320);
    const [fullBlob, thumbBlob] = await Promise.all([
      canvasToBlob(fullCanvas, 0.86),
      canvasToBlob(thumbCanvas, 0.78),
    ]);
    const mediaId = createId('media');
    const photoId = createId('photo');
    const mediaRecord: MediaRecord = {
      id: mediaId,
      fullBlob,
      thumbBlob,
      meta: {
        width: fullCanvas.width,
        height: fullCanvas.height,
        originalExifDate: spec.date,
        dateUncertain: false,
        editState: { ...DEFAULT_EDIT_STATE },
        mimeType: 'image/jpeg',
      },
    };
    const now = Date.now();
    const entry: JournalEntry = {
      id: createId('entry'),
      date: spec.date,
      dateUncertain: false,
      createdAt: now,
      updatedAt: now,
      tradition: spec.tradition,
      masterIds: [spec.masterId],
      styleId: spec.styleId,
      monument: spec.monument,
      note: spec.note,
      materials: {
        paper: spec.paper,
        brush: spec.brush,
        ink: spec.ink,
      },
      favorite: spec.favorite,
      needsReview: spec.needsReview,
      coverPhotoId: photoId,
      photos: [{ id: photoId, mediaId, addedAt: now }],
    };
    await saveMedia(mediaRecord);
    await saveEntry(entry);
    created.push(entry);
  }
  return created;
}
