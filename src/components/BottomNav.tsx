import { BookOpen, CalendarDays, Layers, Plus, Settings } from 'lucide-react';
import type { MainTab } from '../types/models';

interface BottomNavProps {
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  onOpenAdd: () => void;
}

const NAV_ITEMS: Array<{ id: MainTab; label: string; icon: typeof CalendarDays }> = [
  { id: 'journal', label: 'Журнал', icon: CalendarDays },
  { id: 'studio', label: 'Студия', icon: Layers },
  { id: 'reference', label: 'Справочник', icon: BookOpen },
  { id: 'settings', label: 'Настройки', icon: Settings },
];

/**
 * Нижнее меню из 5 слотов для мобильного (большой палец, safe-area)
 * с центральной кнопкой-печатью «＋» в фирменном цвете #FF4D4D.
 */
export function BottomNav({ activeTab, onSelectTab, onOpenAdd }: BottomNavProps) {
  const renderTab = (item: (typeof NAV_ITEMS)[number]) => {
    const Icon = item.icon;
    const isActive = activeTab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onSelectTab(item.id)}
        aria-current={isActive ? 'page' : undefined}
        className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl px-0.5 transition-colors whitespace-nowrap ${
          isActive
            ? 'text-[var(--yume-red-text)]'
            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
        }`}
      >
        <Icon size={21} strokeWidth={isActive ? 2.3 : 1.9} />
        <span className="text-[10px] font-medium leading-none tracking-tight">{item.label}</span>
      </button>
    );
  };

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-40 lg:hidden bg-[var(--bg)]/95 backdrop-blur-md border-t border-[var(--divider)] pb-nav-safe px-nav-safe"
      aria-label="Основная навигация"
    >
      <div className="grid grid-cols-5 items-center gap-1 pt-1.5 max-w-xl mx-auto">
        {renderTab(NAV_ITEMS[0])}
        {renderTab(NAV_ITEMS[1])}

        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onOpenAdd}
            aria-label="Добавить занятие"
            className="w-12 h-12 rounded-[14px] bg-[#FF4D4D] text-white flex items-center justify-center active:scale-95 transition-transform shadow-sm"
          >
            <Plus size={26} strokeWidth={2.5} />
          </button>
        </div>

        {renderTab(NAV_ITEMS[2])}
        {renderTab(NAV_ITEMS[3])}
      </div>
    </nav>
  );
}
