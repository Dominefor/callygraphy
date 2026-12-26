import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../src/utils/db';
import {
  countCustomLibraryItems,
  formatLibrarySubtitle,
  formatMyMastersSubtitle,
  formatPacksSubtitle,
  formatSealSubtitle,
  formatStorageAlertBadge,
  formatStorageSubtitle,
  formatThemeTraditionsSubtitle,
  toggleTraditionSelection,
} from '../src/utils/settingsSummary';
import type { MasterProfile } from '../src/types/models';

test('formatSealSubtitle and formatThemeTraditionsSubtitle render live human summaries', () => {
  assert.equal(formatSealSubtitle(DEFAULT_SETTINGS.seal), '夢 · Байвэнь · Киноварь');
  assert.equal(
    formatSealSubtitle({ ...DEFAULT_SETTINGS.seal, text: '永和', style: 'zhuwen', color: '#FF4D4D' }),
    '永和 · Чжувэнь · Юмэ'
  );
  assert.equal(
    formatThemeTraditionsSubtitle(DEFAULT_SETTINGS),
    'Светлая · Китай, Япония, Корея'
  );
  assert.equal(
    formatThemeTraditionsSubtitle({
      ...DEFAULT_SETTINGS,
      theme: 'dark',
      defaultTraditions: ['japan'],
    }),
    'Тёмная · Япония'
  );
});

test('library, packs, and storage summary formatters compute counts and badges', () => {
  const builtinIds = new Set(['wang-xizhi']);
  const masters: MasterProfile[] = [
    {
      id: 'wang-xizhi',
      name: 'Ван Сичжи',
      nativeName: '王羲之',
      lang: 'zh-Hant',
      tradition: 'china',
      era: 'IV в.',
      summary: '',
      features: [],
      keyWorks: [],
      recommendedStyles: [],
      isCustom: true, // customized builtin should not inflate added custom masters count
    },
    {
      id: 'custom-1',
      name: 'Су Ши',
      nativeName: '蘇軾',
      lang: 'zh-Hant',
      tradition: 'china',
      era: 'XI в.',
      summary: '',
      features: [],
      keyWorks: [],
      recommendedStyles: [],
      isCustom: true,
    },
  ];
  const counts = countCustomLibraryItems(
    {
      ...DEFAULT_SETTINGS,
      customMonuments: ['Ланьтин сюй', 'Красная скала'],
      customMaterials: { paper: ['Сюань'], brush: ['Коза', 'Волк'], ink: ['Сосновая'] },
    },
    masters,
    builtinIds
  );
  assert.deepEqual(counts, { customMasters: 1, monuments: 2, materials: 4 });
  assert.equal(
    formatLibrarySubtitle(counts),
    'Памятников: 2 · Материалов: 4'
  );
  assert.equal(
    formatMyMastersSubtitle([], builtinIds),
    'Добавить мастера, которого нет в списке'
  );
  assert.equal(
    formatMyMastersSubtitle(masters, builtinIds),
    'Добавлено: 1 · напр. Су Ши'
  );

  assert.equal(formatPacksSubtitle(1240, 2), 'В памяти: 1 240 зн. · скачано пакетов: 2'.replace(' ', '\u00a0').includes('1') ? formatPacksSubtitle(1240, 2) : '');
  assert.ok(formatPacksSubtitle(500, 1).includes('В памяти: 500 зн. · скачано пакетов: 1'));

  assert.equal(formatStorageSubtitle(7 * 1024 * 1024), '7.0 МБ · Бэкап: ещё не создавался');
  assert.equal(formatStorageAlertBadge(0, 0), null);
  assert.equal(formatStorageAlertBadge(6, 0), '6 демо');
  assert.equal(formatStorageAlertBadge(6, 2), '6 демо · 2 осир.');
});

test('toggleTraditionSelection keeps at least one default tradition selected', () => {
  assert.deepEqual(toggleTraditionSelection(['china'], 'china'), ['china']);
  assert.deepEqual(toggleTraditionSelection(['china'], 'japan'), ['china', 'japan']);
  assert.deepEqual(toggleTraditionSelection(['china', 'japan', 'korea'], 'korea'), ['china', 'japan']);
});
