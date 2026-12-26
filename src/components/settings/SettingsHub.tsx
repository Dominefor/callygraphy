import type { ReactNode } from 'react';
import {
  BookMarked,
  ChevronRight,
  Feather,
  HardDrive,
  Info,
  Package,
  Palette,
  RefreshCw,
  Stamp,
  UserPlus,
} from 'lucide-react';
import { APP_VERSION } from '../../data/catalog';
import type { AppSettings } from '../../types/models';
import type { SettingsSubpageId } from '../../utils/settingsSummary';
import { SealStamp } from '../brand/SealStamp';

interface SettingsHubProps {
  seal: AppSettings['seal'];
  sealSubtitle: string;
  appearanceSubtitle: string;
  kindNotesSubtitle: string;
  myMastersSubtitle: string;
  librarySubtitle: string;
  packsSubtitle: string;
  storageSubtitle: string;
  storageBadge: string | null;
  updatesSubtitle: string;
  onOpenSubpage: (id: SettingsSubpageId) => void;
}

interface HubRowProps {
  icon: ReactNode;
  iconBgClass: string;
  title: string;
  subtitle: string;
  trailing?: ReactNode;
  onClick: () => void;
}

function HubRow({ icon, iconBgClass, title, subtitle, trailing, onClick }: HubRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full min-h-[58px] px-3.5 py-2 flex items-center gap-3 text-left hover:bg-[var(--surface-2)]/65 active:bg-[var(--surface-2)] transition-colors"
    >
      <span
        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconBgClass}`}
        aria-hidden="true"
      >
        {icon}
      </span>

      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold leading-tight text-[var(--text)] truncate">
          {title}
        </span>
        <span className="block text-[11px] leading-snug text-[var(--text-muted)] truncate mt-0.5 tabular-nums">
          {subtitle}
        </span>
      </span>

      <span className="flex items-center gap-2 shrink-0">
        {trailing}
        <ChevronRight size={17} className="text-[var(--text-muted)]" aria-hidden="true" />
      </span>
    </button>
  );
}

function HubGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-1.5">
      <h2 className="px-1 text-[11px] font-semibold tracking-wide text-[var(--text-muted)]">
        {title}
      </h2>
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--divider)] divide-y divide-[var(--divider)] overflow-hidden">
        {children}
      </div>
    </section>
  );
}

export function SettingsHub({
  seal,
  sealSubtitle,
  appearanceSubtitle,
  kindNotesSubtitle,
  myMastersSubtitle,
  librarySubtitle,
  packsSubtitle,
  storageSubtitle,
  storageBadge,
  updatesSubtitle,
  onOpenSubpage,
}: SettingsHubProps) {
  return (
    <div className="space-y-3 max-w-2xl pb-4 sm:pb-6">
      <HubGroup title="Личное">
        <HubRow
          icon={<Stamp size={18} />}
          iconBgClass="bg-[#FFF1F1] dark:bg-[#3A2022] text-[#C82E2E] dark:text-[#FF8E8E]"
          title="Личная печать"
          subtitle={sealSubtitle}
          trailing={
            <span className="w-7 h-7 rounded-md bg-[#FAF4E8] dark:bg-[#231D17] border border-[#8A6D46]/25 flex items-center justify-center overflow-hidden">
              <SealStamp seal={seal} size={26} />
            </span>
          }
          onClick={() => onOpenSubpage('seal')}
        />
        <HubRow
          icon={<Palette size={18} />}
          iconBgClass="bg-[#FDF2F4] dark:bg-[#362228] text-[#9C3B50] dark:text-[#F0B4BF]"
          title="Тема и традиции"
          subtitle={appearanceSubtitle}
          onClick={() => onOpenSubpage('appearance')}
        />
        <HubRow
          icon={<Feather size={18} />}
          iconBgClass="bg-[#FAF4E8] dark:bg-[#2E251B] text-[#8A6D46] dark:text-[#E5C9A3]"
          title="Записки поддержки"
          subtitle={kindNotesSubtitle}
          onClick={() => onOpenSubpage('kindNotes')}
        />
      </HubGroup>

      <HubGroup title="Библиотека">
        <HubRow
          icon={<UserPlus size={18} />}
          iconBgClass="bg-[#FFF1F1] dark:bg-[#3A2022] text-[#C82E2E] dark:text-[#FF8E8E]"
          title="Мои мастера каллиграфии"
          subtitle={myMastersSubtitle}
          onClick={() => onOpenSubpage('masters')}
        />
        <HubRow
          icon={<BookMarked size={18} />}
          iconBgClass="bg-[#FFF8E6] dark:bg-[#332914] text-[#8A6100] dark:text-[#F5C74B]"
          title="Памятники и материалы"
          subtitle={librarySubtitle}
          onClick={() => onOpenSubpage('library')}
        />
        <HubRow
          icon={<Package size={18} />}
          iconBgClass="bg-[#EEF6FF] dark:bg-[#18293D] text-[#1464B8] dark:text-[#5BB0FF]"
          title="Офлайн-знаки и пакеты черт"
          subtitle={packsSubtitle}
          onClick={() => onOpenSubpage('packs')}
        />
      </HubGroup>

      <HubGroup title="Данные">
        <HubRow
          icon={<HardDrive size={18} />}
          iconBgClass="bg-[var(--bg)] text-[var(--text)] border border-[var(--divider)]"
          title="Хранилище и резервные копии"
          subtitle={storageSubtitle}
          trailing={
            storageBadge ? (
              <span className="px-2 py-0.5 rounded-lg bg-[#FFF1F1] dark:bg-[#3A2022] text-[#C82E2E] dark:text-[#FF8E8E] text-[11px] font-semibold tabular-nums whitespace-nowrap">
                {storageBadge}
              </span>
            ) : undefined
          }
          onClick={() => onOpenSubpage('storage')}
        />
      </HubGroup>

      <HubGroup title="Приложение">
        <HubRow
          icon={<RefreshCw size={17} />}
          iconBgClass="bg-[#EEF6FF] dark:bg-[#18293D] text-[#1464B8] dark:text-[#5BB0FF]"
          title="Установка и обновления"
          subtitle={updatesSubtitle}
          onClick={() => onOpenSubpage('updates')}
        />
        <HubRow
          icon={<Info size={18} />}
          iconBgClass="bg-[var(--bg)] text-[var(--text-muted)] border border-[var(--divider)]"
          title="О приложении и источники"
          subtitle="Юмэ (夢) · Каллиграфический дневник"
          onClick={() => onOpenSubpage('about')}
        />
      </HubGroup>

      <p className="pt-1 text-center text-[11px] text-[var(--text-muted)] tabular-nums">
        Мечта и тушь · v{APP_VERSION} · 100% локально
      </p>
    </div>
  );
}
