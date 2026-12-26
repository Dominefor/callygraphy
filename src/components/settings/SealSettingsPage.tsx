import { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type {
  AppSettings,
  SealBorderStyle,
  SealLayout,
  SealShape,
  SealStyle,
} from '../../types/models';
import {
  getSealTextForSystem,
  SEAL_PASTE_COLORS,
  XIANZHANG_PRESETS,
} from '../../utils/sealNames';
import { SealStamp } from '../brand/SealStamp';
import { triggerHaptic } from '../../utils/haptics';

interface SealSettingsPageProps {
  seal: AppSettings['seal'];
  onUpdateSeal: (patch: Partial<AppSettings['seal']>) => void;
}

export function SealSettingsPage({ seal, onUpdateSeal }: SealSettingsPageProps) {
  const [nameInput, setNameInput] = useState('');
  const [nameSystem, setNameSystem] = useState<'hanzi' | 'katakana' | 'hangul'>('hanzi');

  const nameSuggestion = useMemo(
    () => getSealTextForSystem(nameInput, nameSystem),
    [nameInput, nameSystem]
  );

  const sealLen = (seal.text || '夢').trim().length;

  return (
    <div className="space-y-4 max-w-2xl pb-page-safe lg:pb-10">
      <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-semibold">Мастерская личной печати</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
              Живой оттиск для коллажей, анимаций и сравнений «Было / Стало»
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-[#FAF4E8] dark:bg-[#231D17] border border-[#8A6D46]/20 shadow-[0_1px_3px_rgba(0,0,0,0.06)] shrink-0">
            <SealStamp seal={seal} size={68} />
          </div>
        </div>

        {/* Генератор из русского имени */}
        <div className="p-4 rounded-2xl bg-[var(--bg)] border border-[var(--divider)] space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
            <Sparkles size={14} className="text-[#FF4D4D]" />
            Перевести имя в знаки (100% офлайн)
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--surface)]">
            {(
              [
                { id: 'hanzi', label: 'Китайские' },
                { id: 'katakana', label: 'Катакана' },
                { id: 'hangul', label: 'Хангыль' },
              ] as const
            ).map((sys) => (
              <button
                key={sys.id}
                type="button"
                onClick={() => setNameSystem(sys.id)}
                className={`min-h-[36px] px-1 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
                  nameSystem === sys.id
                    ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                {sys.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Например: Анна, Дмитрий, Екатерина"
              className="min-w-0 flex-1 min-h-[44px] px-3.5 rounded-xl bg-[var(--surface)] border border-[var(--divider)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF4D4D]/35 focus:border-[#FF4D4D]"
            />
            <button
              type="button"
              disabled={!nameSuggestion.text}
              onClick={() => {
                if (nameSuggestion.text) {
                  triggerHaptic(10);
                  onUpdateSeal({ text: nameSuggestion.text });
                }
              }}
              className="shrink-0 min-h-[44px] px-4 rounded-xl bg-[#D93232] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap inline-flex items-center justify-center gap-1.5"
            >
              Применить{nameSuggestion.text ? ` · ${nameSuggestion.text}` : ''}
            </button>
          </div>

          {nameSuggestion.note && (
            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              {nameSuggestion.note}
            </p>
          )}
        </div>

        {/* Текст и форма */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-xs text-[var(--text-muted)]">Текст печати (1–4 знака)</span>
            <input
              type="text"
              maxLength={4}
              value={seal.text}
              onChange={(e) => onUpdateSeal({ text: e.target.value.slice(0, 4) })}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-base focus:outline-none focus:ring-2 focus:ring-[#FF4D4D]/35 focus:border-[#FF4D4D]"
            />
            {sealLen >= 4 && (
              <span className="block text-[10px] text-[var(--text-muted)] pt-0.5 leading-snug">
                Порядок чтения 4 знаков: справа налево, сверху вниз (сначала правая колонка, затем левая).
              </span>
            )}
          </label>
          <div className="space-y-1">
            <span className="text-xs text-[var(--text-muted)]">Форма</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'square', label: 'Квадрат' },
                  { id: 'circle', label: 'Круг' },
                  { id: 'oval', label: 'Овал' },
                ] as Array<{ id: SealShape; label: string }>
              ).map((sh) => (
                <button
                  key={sh.id}
                  type="button"
                  onClick={() => onUpdateSeal({ shape: sh.id })}
                  className={`min-h-[44px] rounded-xl text-xs font-semibold ${
                    seal.shape === sh.id
                      ? 'bg-[var(--text)] text-[var(--bg)]'
                      : 'bg-[var(--bg)] text-[var(--text-muted)] border border-[var(--divider)]'
                  }`}
                >
                  {sh.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {sealLen === 2 && (
          <div className="space-y-1.5">
            <span className="text-xs text-[var(--text-muted)]">Раскладка 2 знаков</span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'vertical', label: 'Вертикально (сверху вниз)' },
                  { id: 'horizontal', label: 'Горизонтально' },
                ] as Array<{ id: SealLayout; label: string }>
              ).map((ly) => {
                const active = (seal.layout ?? 'vertical') === ly.id;
                return (
                  <button
                    key={ly.id}
                    type="button"
                    onClick={() => onUpdateSeal({ layout: ly.id })}
                    className={`min-h-[40px] px-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-[var(--text)] text-[var(--bg)] border-[var(--text)]'
                        : 'bg-[var(--bg)] text-[var(--text-muted)] border-[var(--divider)]'
                    }`}
                  >
                    {ly.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <span className="text-xs text-[var(--text-muted)]">Стиль резьбы</span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'zhuwen', label: 'Чжувэнь (朱文)', hint: 'красный знак' },
                  { id: 'baiwen', label: 'Байвэнь (白文)', hint: 'белый знак' },
                ] as Array<{ id: SealStyle; label: string; hint: string }>
              ).map((st) => {
                const active = (seal.style ?? 'baiwen') === st.id;
                const activeBg = seal.color ?? '#A82424';
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onUpdateSeal({ style: st.id })}
                    style={active ? { backgroundColor: activeBg, borderColor: activeBg } : undefined}
                    className={`min-h-[48px] px-2.5 py-1.5 rounded-xl text-left border transition-colors ${
                      active ? 'text-white' : 'bg-[var(--bg)] text-[var(--text)] border-[var(--divider)]'
                    }`}
                  >
                    <div className="text-[11px] font-semibold leading-tight">{st.label}</div>
                    <div className={`text-[10px] mt-0.5 ${active ? 'text-white/85' : 'text-[var(--text-muted)]'}`}>
                      {st.hint}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs text-[var(--text-muted)]">Оттенок пасты</span>
            <div className="grid grid-cols-3 gap-1.5">
              {SEAL_PASTE_COLORS.map((c) => {
                const active = (seal.color ?? '#A82424') === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onUpdateSeal({ color: c.id })}
                    className={`min-h-[48px] px-1.5 py-1.5 rounded-xl border flex flex-col items-center justify-center gap-1 transition-colors ${
                      active
                        ? 'border-[var(--text)] bg-[var(--bg)]'
                        : 'border-[var(--divider)] bg-[var(--bg)] opacity-80 hover:opacity-100'
                    }`}
                  >
                    <span
                      className="w-5 h-5 rounded-full border border-black/15"
                      style={{ backgroundColor: c.id }}
                    />
                    <span className="text-[10px] font-semibold leading-tight text-center">
                      {c.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div className="space-y-1.5">
            <span className="text-xs text-[var(--text-muted)]">Рамка</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'thin', label: 'Тонкая' },
                  { id: 'double', label: 'Двойная' },
                  { id: 'bold', label: 'Жирная' },
                ] as Array<{ id: SealBorderStyle; label: string }>
              ).map((b) => {
                const active = (seal.borderStyle ?? 'thin') === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onUpdateSeal({ borderStyle: b.id })}
                    className={`min-h-[42px] rounded-xl text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-[var(--text)] text-[var(--bg)] border-[var(--text)]'
                        : 'bg-[var(--bg)] text-[var(--text-muted)] border-[var(--divider)]'
                    }`}
                  >
                    {b.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={seal.textured ?? true}
            onClick={() => onUpdateSeal({ textured: !(seal.textured ?? true) })}
            className="min-h-[42px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-between gap-2 text-xs font-semibold"
          >
            <span>Фактура живого оттиска</span>
            <span
              className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center ${
                seal.textured ?? true ? 'bg-[#A82424] justify-end' : 'bg-[var(--surface-2)] justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
            </span>
          </button>
        </div>

        <div className="space-y-2 pt-2 border-t border-[var(--divider)]">
          <div className="text-xs font-semibold text-[var(--text-muted)]">
            Досужие печати — сяньчжан <span lang="zh-Hant">閑章</span> (в 1 тап)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
            {XIANZHANG_PRESETS.map((p) => {
              const active = seal.text === p.text;
              return (
                <button
                  key={p.text}
                  type="button"
                  onClick={() => onUpdateSeal({ text: p.text })}
                  className={`p-2 rounded-xl border text-left transition-colors ${
                    active
                      ? 'bg-[#A82424] text-white border-[#A82424]'
                      : 'bg-[var(--bg)] text-[var(--text)] border-[var(--divider)] hover:border-[var(--divider-strong)]'
                  }`}
                >
                  <div
                    className="text-base font-semibold leading-none"
                    lang="zh-Hant"
                    style={{ fontFamily: "'Noto Serif TC', 'Songti TC', serif" }}
                  >
                    {p.text}
                  </div>
                  <div
                    className={`text-[10px] mt-1 leading-tight line-clamp-2 ${
                      active ? 'text-white/90' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {p.meaning}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
