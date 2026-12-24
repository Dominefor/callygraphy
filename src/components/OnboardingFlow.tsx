import { useState } from 'react';
import { ArrowRight, Check, Download, Share, Smartphone } from 'lucide-react';
import { TRADITION_META, TRADITIONS_ORDER } from '../data/catalog';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { SealProfile, SealShape, SealStyle, Tradition } from '../types/models';
import { SealStamp } from './brand/SealStamp';
import { TraditionFlowerBadge } from './brand/TraditionFlowerBadge';
import { YumeLogo } from './brand/YumeLogo';
import { YumePatternStrip } from './brand/YumePatternStrip';

interface OnboardingFlowProps {
  initialTraditions: Tradition[];
  initialSeal: SealProfile;
  onComplete: (traditions: Tradition[], seal: SealProfile) => void;
  installOnly?: boolean;
  onClose?: () => void;
}

export function OnboardingFlow({
  initialTraditions,
  initialSeal,
  onComplete,
  installOnly = false,
  onClose,
}: OnboardingFlowProps) {
  const [step, setStep] = useState<0 | 1 | 2>(installOnly ? 2 : 0);
  const [traditions, setTraditions] = useState<Tradition[]>(
    initialTraditions.length > 0 ? initialTraditions : ['china', 'japan', 'korea']
  );
  const [seal, setSeal] = useState<SealProfile>(initialSeal);
  const { isInstallable, isInstalled, isIOS, isNative, install } = usePWAInstall();

  const toggleTradition = (t: Tradition) => {
    setTraditions((prev) => {
      if (prev.includes(t)) {
        return prev.length > 1 ? prev.filter((x) => x !== t) : prev;
      }
      return [...prev, t];
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-[var(--bg)] text-[var(--text)] overflow-y-auto pt-safe pb-nav-safe">
      <div className="min-h-full max-w-2xl mx-auto px-5 py-8 flex flex-col justify-between gap-8">
        {/* Top modular accent */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2">
            {!installOnly && (
              <div className="flex items-center gap-1.5" aria-label={`Шаг ${step + 1} из 3`}>
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className={`h-1.5 rounded-full transition-all ${
                      i === step ? 'w-7 bg-[#FF4D4D]' : 'w-2 bg-[var(--surface-2)]'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
          {installOnly && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl bg-[var(--surface)] text-sm font-medium text-[var(--text)]"
            >
              Закрыть
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 flex flex-col justify-center">
          {step === 0 && (
            <div className="space-y-7 animate-fade">
              <div className="flex flex-col sm:flex-row sm:items-center gap-6">
                <YumeLogo size={96} />
                <div className="space-y-2">
                  <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--text)]">
                    Мечта и тушь
                  </h1>
                  <p className="text-base text-[var(--text-muted)]">
                    Юмэ (夢) · Каллиграфический дневник
                  </p>
                </div>
              </div>

              <YumePatternStrip tradition="all" />

              <div className="space-y-3 max-w-lg text-[15px] text-[var(--text-muted)] leading-relaxed">
                <p>
                  Личный дневник вашей практики по восточной каллиграфии — Китай, Япония и Корея.
                  Храните листы с занятий, отслеживайте рост по каждому мастеру, собирайте коллажи,
                  анимации и сравнения «Было / Стало».
                </p>
                <p className="text-[var(--text)] font-medium">
                  100% локально и офлайн: все фото и заметки остаются только на вашем устройстве.
                  Без аккаунтов, серверов и уведомлений.
                </p>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-7 animate-fade">
              <div className="space-y-2">
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                  Направления и печать
                </h1>
                <p className="text-sm text-[var(--text-muted)]">
                  Выберите традиции, которые практикуете чаще всего (можно изменить в настройках).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {TRADITIONS_ORDER.map((t) => {
                  const meta = TRADITION_META[t];
                  const active = traditions.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => toggleTradition(t)}
                      aria-pressed={active}
                      className={`min-h-[84px] p-4 rounded-2xl border text-left transition-all flex items-center justify-between gap-3 ${
                        active
                          ? 'border-[var(--text)] bg-[var(--surface)]'
                          : 'border-[var(--divider-strong)] bg-[var(--bg)] opacity-75 hover:opacity-100'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <TraditionFlowerBadge tradition={t} size={42} />
                        <div>
                          <div className="text-base font-semibold text-[var(--text)]">{meta.label}</div>
                          <div className="text-sm text-[var(--text-muted)]" lang={meta.lang}>
                            {meta.nativeName}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                          active ? 'bg-[#FF4D4D] text-white' : 'bg-[var(--surface-2)] text-transparent'
                        }`}
                      >
                        <Check size={14} strokeWidth={3} />
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="p-5 rounded-2xl bg-[var(--surface)] space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold">Личная красная печать</h2>
                    <p className="text-xs text-[var(--text-muted)] mt-1">
                      1–4 символа или инициалы для коллажей и анимаций
                    </p>
                  </div>
                  <SealStamp seal={seal} size={54} />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1.5">
                    <span className="text-xs text-[var(--text-muted)]">Символы печати</span>
                    <input
                      type="text"
                      maxLength={4}
                      value={seal.text}
                      onChange={(e) => setSeal((prev) => ({ ...prev, text: e.target.value.slice(0, 4) }))}
                      placeholder="夢"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider-strong)] text-base text-[var(--text)]"
                    />
                  </label>
                  <div className="space-y-1.5">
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
                          onClick={() => setSeal((prev) => ({ ...prev, shape: sh.id }))}
                          className={`min-h-[44px] rounded-xl text-xs font-medium transition-colors ${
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

                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'zhuwen', label: 'Чжувэнь (朱文)' },
                      { id: 'baiwen', label: 'Байвэнь (白文)' },
                    ] as Array<{ id: SealStyle; label: string }>
                  ).map((st) => {
                    const active = (seal.style ?? 'baiwen') === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setSeal((prev) => ({ ...prev, style: st.id }))}
                        className={`min-h-[42px] rounded-xl text-xs font-semibold transition-colors border ${
                          active
                            ? 'bg-[#A82424] text-white border-[#A82424]'
                            : 'bg-[var(--bg)] text-[var(--text-muted)] border-[var(--divider)]'
                        }`}
                      >
                        {st.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-7 animate-fade">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-[var(--surface)] border border-[var(--divider)] flex items-center justify-center shrink-0">
                  <Smartphone size={26} className="text-[var(--yume-red-text)]" />
                </div>
                <div className="space-y-1">
                  <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                    Добавить на экран Домой
                  </h1>
                  <p className="text-sm text-[var(--text-muted)]">
                    Чтобы открывать дневник как приложение и работать без интернета
                  </p>
                </div>
              </div>

              {isInstalled || isNative ? (
                <div className="p-5 rounded-2xl bg-[var(--surface)] space-y-2">
                  <div className="text-base font-semibold">Приложение уже установлено</div>
                  <p className="text-sm text-[var(--text-muted)]">
                    Вы можете пользоваться дневником полностью офлайн. Не забывайте время от времени сохранять резервную копию .zip в разделе «Настройки».
                  </p>
                </div>
              ) : isInstallable ? (
                <div className="p-5 rounded-2xl bg-[var(--surface)] space-y-4">
                  <p className="text-sm text-[var(--text-muted)]">
                    Ваш браузер поддерживает быструю установку приложения на главный экран.
                  </p>
                  <button
                    type="button"
                    onClick={install}
                    className="min-h-[48px] px-5 rounded-xl bg-[#FF4D4D] text-white text-base font-semibold inline-flex items-center gap-2"
                  >
                    <Download size={18} />
                    Установить «Мечта и тушь»
                  </button>
                </div>
              ) : isIOS ? (
                <div className="p-5 rounded-2xl bg-[var(--surface)] space-y-4">
                  <div className="text-base font-semibold">Памятка для iPhone Safari</div>
                  <ol className="space-y-3 text-sm text-[var(--text-muted)]">
                    <li className="flex items-start gap-3">
                      <span className="w-7 h-7 rounded-lg bg-[var(--bg)] text-[var(--text)] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                        1
                      </span>
                      <span className="pt-1">
                        Нажмите кнопку <strong className="text-[var(--text)]">«Поделиться»</strong>{' '}
                        <Share size={15} className="inline -mt-0.5 text-[var(--text)]" /> внизу Safari.
                      </span>
                    </li>
                    <li className="flex items-start gap-3">
                      <span className="w-7 h-7 rounded-lg bg-[var(--bg)] text-[var(--text)] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                        2
                      </span>
                      <span className="pt-1">
                        Прокрутите список и выберите{' '}
                        <strong className="text-[var(--text)]">«На экран Домой»</strong>.
                      </span>
                    </li>
                    <li className="flex items-start gap-3">
                      <span className="w-7 h-7 rounded-lg bg-[var(--bg)] text-[var(--text)] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                        3
                      </span>
                      <span className="pt-1">
                        Подтвердите — появится иконка <strong className="text-[var(--text)]">«Мечта и тушь»</strong> с цветком умэ.
                      </span>
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-5 rounded-2xl bg-[var(--surface)] space-y-2">
                    <div className="text-sm font-semibold">iPhone (Safari)</div>
                    <p className="text-sm text-[var(--text-muted)]">
                      Нажмите «Поделиться» → «На экран Домой» → «Добавить».
                    </p>
                  </div>
                  <div className="p-5 rounded-2xl bg-[var(--surface)] space-y-2">
                    <div className="text-sm font-semibold">Android / Компьютер</div>
                    <p className="text-sm text-[var(--text-muted)]">
                      В меню браузера выберите «Установить приложение» или «Добавить на главный экран».
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer controls */}
        <div className="flex items-center justify-between gap-3 pt-4 border-t border-[var(--divider)]">
          {!installOnly && step > 0 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s - 1) as 0 | 1 | 2)}
              className="min-h-[48px] px-5 rounded-xl bg-[var(--surface)] text-sm font-medium text-[var(--text)]"
            >
              Назад
            </button>
          ) : (
            <div />
          )}

          {installOnly ? (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] px-6 rounded-xl bg-[#FF4D4D] text-white text-base font-semibold"
            >
              Понятно
            </button>
          ) : step < 2 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s + 1) as 0 | 1 | 2)}
              className="min-h-[48px] px-6 rounded-xl bg-[#FF4D4D] text-white text-base font-semibold inline-flex items-center gap-2"
            >
              Далее
              <ArrowRight size={18} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onComplete(traditions, seal)}
              className="min-h-[48px] px-7 rounded-xl bg-[#FF4D4D] text-white text-base font-semibold inline-flex items-center gap-2"
            >
              Начать
              <ArrowRight size={18} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
