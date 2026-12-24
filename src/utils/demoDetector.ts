import type { JournalEntry } from '../types/models';

export interface DemoSignature {
  date: string;
  masterId: string;
  monument: string;
}

export const DEMO_SAMPLE_SIGNATURES: DemoSignature[] = [
  {
    date: '2026-10-12',
    masterId: 'wang-xizhi',
    monument: 'Ланьтин сюй — 永 (Вечность)',
  },
  {
    date: '2026-11-04',
    masterId: 'wang-xizhi',
    monument: 'Шэнцзяо сюй — 和 (Гармония)',
  },
  {
    date: '2026-11-19',
    masterId: 'ouyang-xun',
    monument: 'Цзючэнгун лицюань мин — 道 (Путь)',
  },
  {
    date: '2026-11-28',
    masterId: 'ryokan',
    monument: 'Свободный лист — 夢 (Мечта)',
  },
  {
    date: '2026-12-08',
    masterId: 'han-ho',
    monument: 'Упражнение кунчхе — 꿈 (Мечта)',
  },
  {
    date: '2026-12-18',
    masterId: 'wang-xizhi',
    monument: 'Ланьтин сюй — 永 (повторный лист)',
  },
];

/**
 * Надёжно распознаёт учебные/тестовые примеры, включая созданные до обновления
 * на реальном iPhone через старый генератор.
 */
export function isDemoEntry(entry: Pick<JournalEntry, 'id' | 'date' | 'masterIds' | 'monument' | 'isDemo'>): boolean {
  if (entry.isDemo === true) return true;
  if (entry.id.startsWith('demo-')) return true;
  const monument = (entry.monument ?? '').trim();
  if (!monument) return false;
  return DEMO_SAMPLE_SIGNATURES.some(
    (sig) =>
      sig.date === entry.date &&
      sig.monument === monument &&
      Array.isArray(entry.masterIds) &&
      entry.masterIds.includes(sig.masterId)
  );
}
