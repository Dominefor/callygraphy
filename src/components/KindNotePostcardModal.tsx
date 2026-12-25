import { useEffect, useRef, useState } from 'react';
import { Heart, Share2, X } from 'lucide-react';
import type { KindNoteItem } from '../data/kindNotes';
import { useBackStackEntry } from '../hooks/useBackStack';
import { useEdgeSwipeBack } from '../hooks/useEdgeSwipeBack';
import type { JournalEntry, SealProfile } from '../types/models';
import { formatDateRu } from '../utils/analytics';
import { getMedia } from '../utils/db';
import { triggerHaptic } from '../utils/haptics';
import { loadImageFromBlob } from '../utils/image';
import { mediaFieldToBlob } from '../utils/mediaStorage';
import { drawSealOnCanvas, shareOrDownloadBlob } from '../utils/studioExport';

interface KindNotePostcardModalProps {
  note: KindNoteItem;
  seal: SealProfile;
  isFavorite: boolean;
  onToggleFavorite: (noteId: string) => void;
  latestEntry?: JournalEntry | null;
  onClose: () => void;
}

type PostcardFormat = '4:5' | '9:16';

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function KindNotePostcardModal({
  note,
  seal,
  isFavorite,
  onToggleFavorite,
  latestEntry,
  onClose,
}: KindNotePostcardModalProps) {
  const [format, setFormat] = useState<PostcardFormat>('4:5');
  const [includePhoto, setIncludePhoto] = useState(Boolean(latestEntry));
  const [includeSeal, setIncludeSeal] = useState(true);
  const [includeDate, setIncludeDate] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useBackStackEntry(true, onClose);
  useEdgeSwipeBack({ enabled: true, onBack: onClose, panelRef });

  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const w = 900;
      const h = format === '4:5' ? 1125 : 1600;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Warm Yume paper background
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#FCF8F1');
      grad.addColorStop(1, '#F3EADF');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Subtle inner frame
      const margin = 52;
      ctx.strokeStyle = 'rgba(138, 109, 70, 0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(margin, margin, w - margin * 2, h - margin * 2);

      // Delicate corner ornament lines
      ctx.strokeStyle = 'rgba(168, 36, 36, 0.28)';
      ctx.lineWidth = 2;
      const corner = 24;
      ctx.beginPath();
      ctx.moveTo(margin - 10, margin + corner);
      ctx.lineTo(margin - 10, margin - 10);
      ctx.lineTo(margin + corner, margin - 10);
      ctx.moveTo(w - margin - corner, h - margin + 10);
      ctx.lineTo(w - margin + 10, h - margin + 10);
      ctx.lineTo(w - margin + 10, h - margin - corner);
      ctx.stroke();

      let hasPhoto = false;
      let contentTopY = margin + 40;

      // Optional latest work photo
      if (includePhoto && latestEntry) {
        try {
          const cover =
            latestEntry.photos.find((p) => p.id === latestEntry.coverPhotoId) ??
            latestEntry.photos[0];
          if (cover) {
            const rec = await getMedia(cover.mediaId);
            const blob = rec
              ? mediaFieldToBlob(rec.fullBuffer ?? rec.fullBlob, rec.meta.mimeType || 'image/jpeg')
              : null;
            if (blob && !cancelled) {
              const img = await loadImageFromBlob(blob);
              const boxW = w - 210;
              const boxH = format === '4:5' ? 470 : 680;
              const boxX = (w - boxW) / 2;
              const boxY = 128;

              ctx.save();
              ctx.fillStyle = '#FFFFFF';
              ctx.shadowColor = 'rgba(7, 1, 2, 0.08)';
              ctx.shadowBlur = 24;
              ctx.shadowOffsetY = 8;
              ctx.fillRect(boxX - 14, boxY - 14, boxW + 28, boxH + 28);
              ctx.restore();

              const scale = Math.max(boxW / img.naturalWidth, boxH / img.naturalHeight);
              const dw = img.naturalWidth * scale;
              const dh = img.naturalHeight * scale;
              const dx = boxX + (boxW - dw) / 2;
              const dy = boxY + (boxH - dh) / 2;

              ctx.save();
              ctx.beginPath();
              ctx.rect(boxX, boxY, boxW, boxH);
              ctx.clip();
              ctx.drawImage(img, dx, dy, dw, dh);
              ctx.restore();

              hasPhoto = true;
              contentTopY = boxY + boxH + 42;
            }
          }
        } catch {
          // Gracefully fall back to text-only postcard
        }
      }

      if (cancelled) return;

      const footerY = h - 130;
      const contentBottomY = footerY - 82;

      // Measure quote first so the entire block sits at optical center
      const fontSize = hasPhoto ? 38 : 50;
      ctx.font = `400 ${fontSize}px Georgia, "Times New Roman", serif`;
      const lines = wrapText(ctx, `«${note.text}»`, w - 180);
      const lineHeight = Math.round(fontSize * 1.48);
      const quoteHeight = lines.length * lineHeight;
      const headerBlockGap = hasPhoto ? 56 : 74;
      const totalBlockHeight = headerBlockGap + quoteHeight;
      const opticalOffset = hasPhoto ? 0 : -24;
      const blockStartY =
        contentTopY + Math.max(24, (contentBottomY - contentTopY - totalBlockHeight) / 2) + opticalOffset;

      // Small heading label
      ctx.fillStyle = '#8E7B6A';
      ctx.font = '600 18px Montserrat, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('МЕЧТА И ТУШЬ · ЮМЭ (夢)', w / 2, blockStartY);

      // Subtle hairline divider between label and quote
      ctx.strokeStyle = 'rgba(168, 36, 36, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(w / 2 - 28, blockStartY + 24);
      ctx.lineTo(w / 2 + 28, blockStartY + 24);
      ctx.stroke();

      // Kind note main quote
      ctx.fillStyle = '#1D1816';
      ctx.font = `400 ${fontSize}px Georgia, "Times New Roman", serif`;
      const firstLineBaseline = blockStartY + headerBlockGap + Math.round(fontSize * 0.72);
      lines.forEach((line, i) => {
        ctx.fillText(line, w / 2, firstLineBaseline + i * lineHeight);
      });

      // Date & quiet footer
      if (includeDate) {
        const displayDate = latestEntry
          ? formatDateRu(latestEntry.date)
          : formatDateRu(new Date().toISOString().slice(0, 10));
        ctx.fillStyle = '#7A685A';
        ctx.font = '500 22px Montserrat, system-ui, sans-serif';
        ctx.textAlign = includeSeal ? 'left' : 'center';
        ctx.fillText(displayDate, includeSeal ? 110 : w / 2, footerY + 12);
      }

      // Personal red seal
      if (includeSeal) {
        drawSealOnCanvas(ctx, seal, w - 196, footerY - 48, 86);
      }
    };

    void render();
    return () => {
      cancelled = true;
    };
  }, [format, includePhoto, includeSeal, includeDate, latestEntry, note.text, seal]);

  const handleShare = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setExporting(true);
    setStatus(null);
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!blob) throw new Error('Не удалось создать изображение');
      triggerHaptic(10);
      const res = await shareOrDownloadBlob(blob, `yume-note-${note.id}.png`);
      setStatus(res === 'shared' ? 'Открыто меню сохранения' : 'Открытка сохранена в PNG');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Ошибка сохранения');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Открытка с записочкой"
    >
      <div
        ref={panelRef}
        className="w-full sm:max-w-md max-h-[92dvh] bg-[var(--bg)] text-[var(--text)] rounded-t-3xl sm:rounded-3xl border border-[var(--divider)] flex flex-col overflow-hidden sheet-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <header
          data-swipe-back-header="true"
          className="px-4 py-3 border-b border-[var(--divider)] flex items-center justify-between gap-2 shrink-0"
        >
          <div className="min-w-0">
            <h2 className="text-base font-semibold truncate">Открытка с записочкой</h2>
            <p className="text-[11px] text-[var(--text-muted)]">PNG с вашей личной печатью</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(8);
                onToggleFavorite(note.id);
              }}
              aria-label={isFavorite ? 'Убрать записку из любимых' : 'Сохранить записку в любимые'}
              aria-pressed={isFavorite}
              className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors ${
                isFavorite ? 'bg-[#D93232] text-white' : 'bg-[var(--surface)] text-[var(--text)]'
              }`}
            >
              <Heart size={17} fill={isFavorite ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть открытку"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-[var(--surface)] flex items-center justify-center"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          <div className="rounded-2xl bg-[var(--surface)] p-3 flex items-center justify-center">
            <canvas
              ref={canvasRef}
              data-testid="postcard-canvas"
              className="max-h-[46vh] max-w-full rounded-xl shadow-md"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(['4:5', '9:16'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                aria-pressed={format === fmt}
                onClick={() => setFormat(fmt)}
                className={`min-h-[40px] rounded-xl text-xs font-semibold transition-colors ${
                  format === fmt
                    ? 'bg-[var(--text)] text-[var(--bg)]'
                    : 'bg-[var(--surface)] text-[var(--text)]'
                }`}
              >
                {fmt === '4:5' ? 'Лента 4:5' : 'Сторис 9:16'}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {latestEntry && (
              <button
                type="button"
                aria-pressed={includePhoto}
                onClick={() => setIncludePhoto((v) => !v)}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold ${
                  includePhoto
                    ? 'bg-[var(--text)] text-[var(--bg)]'
                    : 'bg-[var(--surface)] text-[var(--text-muted)]'
                }`}
              >
                Фото работы
              </button>
            )}
            <button
              type="button"
              aria-pressed={includeDate}
              onClick={() => setIncludeDate((v) => !v)}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold ${
                includeDate
                  ? 'bg-[var(--text)] text-[var(--bg)]'
                  : 'bg-[var(--surface)] text-[var(--text-muted)]'
              }`}
            >
              Дата
            </button>
            <button
              type="button"
              aria-pressed={includeSeal}
              onClick={() => setIncludeSeal((v) => !v)}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold ${
                includeSeal
                  ? 'bg-[#A82424] text-white'
                  : 'bg-[var(--surface)] text-[var(--text-muted)]'
              }`}
            >
              Печать
            </button>
          </div>

          {status && (
            <p className="text-xs text-center text-[var(--text-muted)]">{status}</p>
          )}
        </div>

        <footer className="px-4 pt-2 pb-[calc(var(--safe-bottom)+1rem)] border-t border-[var(--divider)] shrink-0">
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleShare()}
            className="w-full min-h-[48px] px-4 rounded-xl bg-[#D93232] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Share2 size={16} />
            {exporting ? 'Создаю PNG…' : 'Сохранить / поделиться открыткой'}
          </button>
        </footer>
      </div>
    </div>
  );
}
