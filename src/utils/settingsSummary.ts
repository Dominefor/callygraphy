import { TRADITION_META, TRADITIONS_ORDER } from '../data/catalog';
import type { AppSettings, MasterProfile, SealPasteColor, Tradition } from '../types/models';
import { formatBytes, formatShortDateRu, pluralize } from './analytics';
import { SEAL_PASTE_COLORS } from './sealNames';

export type SettingsSubpageId =
  | 'seal'
  | 'appearance'
  | 'kindNotes'
  | 'masters'
  | 'library'
  | 'packs'
  | 'storage'
  | 'updates'
  | 'about';

export const SETTINGS_SUBPAGE_TITLES: Record<SettingsSubpageId, string> = {
  seal: 'Личная печать',
  appearance: 'Тема и традиции',
  kindNotes: 'Записки поддержки',
  masters: 'Мои мастера каллиграфии',
  library: 'Памятники и материалы',
  packs: 'Офлайн-знаки и пакеты черт',
  storage: 'Хранилище и резервные копии',
  updates: 'Установка и обновления',
  about: 'О приложении и источники',
};

const PASTE_NAME_MAP: Record<SealPasteColor, string> = SEAL_PASTE_COLORS.reduce(
  (acc, item) => {
    acc[item.id] = item.label;
    return acc;
  },
  {} as Record<SealPasteColor, string>
);

const THEME_LABELS: Record<AppSettings['theme'], string> = {
  light: 'Светлая',
  dark: 'Тёмная',
  system: 'Авто',
};

export function formatSealSubtitle(seal: AppSettings['seal']): string {
  const text = (seal.text || '夢').trim() || '夢';
  const styleLabel = (seal.style ?? 'baiwen') === 'zhuwen' ? 'Чжувэнь' : 'Байвэнь';
  const pasteLabel = PASTE_NAME_MAP[seal.color ?? '#A82424'] ?? 'Юмэ';
  return `${text} · ${styleLabel} · ${pasteLabel}`;
}

export function formatThemeTraditionsSubtitle(settings: AppSettings): string {
  const themeLabel = THEME_LABELS[settings.theme] ?? 'Светлая';
  const selected = TRADITIONS_ORDER.filter((t) => settings.defaultTraditions.includes(t));
  const traditionsText =
    selected.length > 0
      ? selected.map((t) => TRADITION_META[t].label).join(', ')
      : 'Все традиции';
  return `${themeLabel} · ${traditionsText}`;
}

export function countCustomLibraryItems(
  settings: AppSettings,
  masters: MasterProfile[],
  builtinMasterIds: ReadonlySet<string>
): { customMasters: number; monuments: number; materials: number } {
  const customMasters = masters.filter(
    (m) => m.isCustom && !builtinMasterIds.has(m.id)
  ).length;
  const monuments = settings.customMonuments.length;
  const materials =
    settings.customMaterials.paper.length +
    settings.customMaterials.brush.length +
    settings.customMaterials.ink.length;
  return { customMasters, monuments, materials };
}

export function formatMyMastersSubtitle(
  masters: MasterProfile[],
  builtinMasterIds: ReadonlySet<string>
): string {
  const custom = masters.filter((m) => m.isCustom && !builtinMasterIds.has(m.id));
  if (custom.length === 0) {
    return 'Добавить мастера, которого нет в списке';
  }
  const preview = custom
    .slice(0, 2)
    .map((m) => m.name)
    .join(', ');
  return `Добавлено: ${custom.length} · напр. ${preview}`;
}

export function formatLibrarySubtitle(counts: {
  customMasters: number;
  monuments: number;
  materials: number;
}): string {
  return `Памятников: ${counts.monuments} · Материалов: ${counts.materials}`;
}

export function formatPacksSubtitle(charsCount: number, packsCount: number): string {
  return `В памяти: ${charsCount.toLocaleString('ru-RU')} зн. · скачано пакетов: ${packsCount}`;
}

export function formatStorageSubtitle(estimatedBytes: number, lastBackupAt?: number): string {
  const sizeText = formatBytes(estimatedBytes);
  const backupText = lastBackupAt
    ? `Бэкап: ${formatShortDateRu(new Date(lastBackupAt).toISOString().slice(0, 10))}`
    : 'Бэкап: ещё не создавался';
  return `${sizeText} · ${backupText}`;
}

export function formatStorageAlertBadge(demoCount: number, orphanedCount: number): string | null {
  if (demoCount > 0 && orphanedCount > 0) {
    return `${demoCount} демо · ${orphanedCount} осир.`;
  }
  if (demoCount > 0) {
    return `${demoCount} демо`;
  }
  if (orphanedCount > 0) {
    return `${orphanedCount} ${pluralize(orphanedCount, 'осир.', 'осир.', 'осир.')}`;
  }
  return null;
}

export function toggleTraditionSelection(current: Tradition[], target: Tradition): Tradition[] {
  if (current.includes(target)) {
    if (current.length <= 1) return current;
    return current.filter((t) => t !== target);
  }
  const next = [...current, target];
  return TRADITIONS_ORDER.filter((t) => next.includes(t));
}

export function formatKindNotesSubtitle(settings: AppSettings): string {
  const mode = settings.kindNotesMode ?? 'all';
  const modeLabel =
    mode === 'all'
      ? 'Все показы'
      : mode === 'afterUploadOnly'
        ? 'После загрузки'
        : 'Выключены';
  const favCount = settings.kindNotesFavorites?.length ?? 0;
  return favCount > 0 ? `${modeLabel} · любимых: ${favCount}` : `${modeLabel} · 100 листков`;
}
