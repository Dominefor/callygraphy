import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppSettings, JournalEntry } from '../src/types/models';
import {
  EMPTY_FILTER,
  filterEntries,
  matchesJournalSearch,
} from '../src/utils/analytics';
import {
  BACKUP_REMINDER_SNOOZE_MS,
  BACKUP_REMINDER_THRESHOLD,
  shouldShowBackupReminder,
} from '../src/utils/backupReminder';
import {
  isTempFrameExpired,
  makeTempFrameRecord,
  normalizeTempFrameOrder,
  reorderTempFrames,
  rotateTempFrameState,
  TEMP_FRAME_TTL_MS,
} from '../src/utils/tempFrames';
import {
  filterVisibleEntries,
  formatUndoDeleteMessage,
  mergePendingDeletionIds,
} from '../src/utils/undoQueue';
import { INITIAL_MASTERS } from '../src/data/mastersData';
import { INITIAL_STYLES, GLOSSARY_TERMS } from '../src/data/catalog';
import { ATLAS_METAPHORS, MASTER_STROKE_PROFILES } from '../src/data/strokeAtlas';
import { YONG_EIGHT_STROKES, YONG_PRINCIPLES_NOTE } from '../src/data/calligraphyStrokes';
import { REFERENCE_ASSETS } from '../src/data/referenceAssets';
import { KIND_NOTES } from '../src/data/kindNotes';

function makeEntry(overrides: Partial<JournalEntry>): JournalEntry {
  return {
    id: overrides.id ?? 'e1',
    date: overrides.date ?? '2026-12-24',
    createdAt: overrides.createdAt ?? 1000,
    updatedAt: overrides.updatedAt ?? 1000,
    tradition: overrides.tradition === undefined ? 'china' : overrides.tradition,
    masterIds: overrides.masterIds ?? ['wang-xizhi'],
    styleId: overrides.styleId ?? 'cn-xingshu',
    monument: overrides.monument ?? 'Ланьтин сюй',
    note: overrides.note ?? 'Отработка связок',
    materials: overrides.materials ?? { paper: 'Шэн', brush: 'Коза', ink: 'Тёртая' },
    favorite: overrides.favorite ?? false,
    needsReview: overrides.needsReview ?? false,
    coverPhotoId: overrides.coverPhotoId ?? 'p1',
    photos: overrides.photos ?? [{ id: 'p1', mediaId: 'm1', addedAt: 1000 }],
    referencePhotoId: overrides.referencePhotoId,
    isDemo: overrides.isDemo,
  };
}

// ===== 1. Journal Search =====
test('matchesJournalSearch finds entries across note, monument, master, style, materials, and dates', () => {
  const entry = makeEntry({
    id: 'search-1',
    date: '2026-11-05',
    masterIds: ['mi-fu'],
    styleId: 'cn-xingshu',
    monument: 'Шусу те',
    note: 'Сухой штрих боковой гранью',
    materials: { paper: 'Баньшэн', brush: 'Смешанная', ink: 'Жидкая' },
  });

  const ctx = { masters: INITIAL_MASTERS, styles: INITIAL_STYLES };

  assert.equal(matchesJournalSearch(entry, 'боковой гранью', ctx.masters, ctx.styles), true);
  assert.equal(matchesJournalSearch(entry, 'Шусу', ctx.masters, ctx.styles), true);
  assert.equal(matchesJournalSearch(entry, 'Ми Фу', ctx.masters, ctx.styles), true);
  assert.equal(matchesJournalSearch(entry, '米芾', ctx.masters, ctx.styles), true);
  assert.equal(matchesJournalSearch(entry, 'Синшу', ctx.masters, ctx.styles), true);
  assert.equal(matchesJournalSearch(entry, '行書', ctx.masters, ctx.styles), true);
  assert.equal(matchesJournalSearch(entry, 'баньшэн', ctx.masters, ctx.styles), true);
  assert.equal(matchesJournalSearch(entry, '05.11.2026', ctx.masters, ctx.styles), true);
  assert.equal(matchesJournalSearch(entry, '2026-11-05', ctx.masters, ctx.styles), true);
  assert.equal(matchesJournalSearch(entry, 'ноября', ctx.masters, ctx.styles), true);
  assert.equal(matchesJournalSearch(entry, 'Рёкан', ctx.masters, ctx.styles), false);

  const filtered = filterEntries(
    [entry, makeEntry({ id: 'other', masterIds: ['ryokan'], monument: 'Сингэцурин', note: 'Покой', materials: {} })],
    { ...EMPTY_FILTER, searchQuery: 'Ми Фу' },
    ctx
  );
  assert.deepEqual(
    filtered.map((e) => e.id),
    ['search-1']
  );
});

// ===== 2. Backup Reminder =====
test('shouldShowBackupReminder triggers at >= 25 non-demo entries, ignores demos, and respects snooze & baseline', () => {
  const baseSettings: Pick<AppSettings, 'entriesCountAtLastBackup' | 'backupReminderDismissedAt'> = {
    entriesCountAtLastBackup: 0,
    backupReminderDismissedAt: undefined,
  };

  // 24 real + 5 demo -> should NOT show
  const belowThreshold: JournalEntry[] = [
    ...Array.from({ length: BACKUP_REMINDER_THRESHOLD - 1 }, (_, i) =>
      makeEntry({ id: `real-${i}`, isDemo: false })
    ),
    ...Array.from({ length: 5 }, (_, i) => makeEntry({ id: `demo-${i}`, isDemo: true })),
  ];
  assert.deepEqual(shouldShowBackupReminder(belowThreshold, baseSettings, 10_000), {
    show: false,
    newWorksCount: 24,
  });

  // 25 real -> SHOULD show
  const atThreshold = [
    ...belowThreshold,
    makeEntry({ id: 'real-25', isDemo: false }),
  ];
  assert.deepEqual(shouldShowBackupReminder(atThreshold, baseSettings, 10_000), {
    show: true,
    newWorksCount: 25,
  });

  // Snoozed within 14 days -> suppressed
  const snoozed = shouldShowBackupReminder(
    atThreshold,
    { entriesCountAtLastBackup: 0, backupReminderDismissedAt: 10_000 },
    10_000 + BACKUP_REMINDER_SNOOZE_MS - 1000
  );
  assert.equal(snoozed.show, false);

  // Snooze expired (>= 14 days) -> shown again
  const afterSnooze = shouldShowBackupReminder(
    atThreshold,
    { entriesCountAtLastBackup: 0, backupReminderDismissedAt: 10_000 },
    10_000 + BACKUP_REMINDER_SNOOZE_MS + 1
  );
  assert.equal(afterSnooze.show, true);

  // After backup baseline updated to 25 -> suppressed
  const afterBackup = shouldShowBackupReminder(
    atThreshold,
    { entriesCountAtLastBackup: 25 },
    10_000
  );
  assert.deepEqual(afterBackup, { show: false, newWorksCount: 0 });
});

// ===== 3. Express Collage Temp Frames =====
test('tempFrames pure helpers manage 24h TTL, ordering, rotation, and ArrayBuffer metadata', () => {
  const now = 1_700_000_000_000;
  assert.equal(isTempFrameExpired(now - TEMP_FRAME_TTL_MS + 1000, now), false);
  assert.equal(isTempFrameExpired(now - TEMP_FRAME_TTL_MS - 1, now), true);

  const f1 = makeTempFrameRecord({
    id: 't1',
    order: 0,
    fullBuffer: new ArrayBuffer(8),
    thumbBuffer: new ArrayBuffer(4),
    width: 100,
    height: 100,
    createdAt: now,
  });
  const f2 = makeTempFrameRecord({
    id: 't2',
    order: 1,
    fullBuffer: new ArrayBuffer(8),
    thumbBuffer: new ArrayBuffer(4),
    width: 100,
    height: 100,
    createdAt: now,
  });
  const f3 = makeTempFrameRecord({
    id: 't3',
    order: 2,
    fullBuffer: new ArrayBuffer(8),
    thumbBuffer: new ArrayBuffer(4),
    width: 100,
    height: 100,
    createdAt: now,
  });

  assert.equal(f1.mimeType, 'image/jpeg');
  assert.ok(f1.fullBuffer instanceof ArrayBuffer);
  assert.ok(f1.thumbBuffer instanceof ArrayBuffer);

  const reordered = reorderTempFrames([f1, f2, f3], 2, 0);
  assert.deepEqual(
    reordered.map((x) => `${x.id}:${x.order}`),
    ['t3:0', 't1:1', 't2:2']
  );

  const normalized = normalizeTempFrameOrder([
    { id: 'a', order: 5 },
    { id: 'b', order: 9 },
  ]);
  assert.deepEqual(
    normalized.map((x) => x.order),
    [0, 1]
  );

  assert.equal(rotateTempFrameState(0, 90), 90);
  assert.equal(rotateTempFrameState(270, 90), 0);
  assert.equal(rotateTempFrameState(0, -90), 270);
});

// ===== 4. Soft Undo Delete Queue =====
test('undoQueue hides pending entries, formats messages, and merges batches cleanly', () => {
  const entries = [makeEntry({ id: 'a' }), makeEntry({ id: 'b' }), makeEntry({ id: 'c' })];
  const visible = filterVisibleEntries(entries, ['b']);
  assert.deepEqual(
    visible.map((e) => e.id),
    ['a', 'c']
  );

  assert.equal(formatUndoDeleteMessage(1), 'Запись удалена');
  assert.equal(formatUndoDeleteMessage(4), 'Удалено записей: 4');
  assert.deepEqual(mergePendingDeletionIds(['a', 'b'], ['b', 'c']), ['a', 'b', 'c']);
});

// ===== 5. Historical & Terminological Audit Regression Checks =====
test('Historical audit fixes are preserved across all src/data files', () => {
  const allMastersJson = JSON.stringify(INITIAL_MASTERS);
  const allAtlasJson = JSON.stringify({ MASTER_STROKE_PROFILES, ATLAS_METAPHORS });
  const allCatalogJson = JSON.stringify({ INITIAL_STYLES, GLOSSARY_TERMS });
  const allRefsJson = JSON.stringify(REFERENCE_ASSETS);

  // Confirmed typos & errors stay fixed
  assert.equal(allMastersJson.includes('бамъян'), false);
  assert.equal(allAtlasJson.includes('бамъян'), false);
  assert.equal(allRefsJson.includes('Сёкпон'), false);
  assert.equal(allRefsJson.includes('Мульгокхон'), false);
  assert.equal(allCatalogJson.includes('инъчжан'), false);
  assert.equal(allCatalogJson.includes('инъдай'), false);

  // Confirmed positive citations & provenance markers
  assert.ok(allAtlasJson.includes('飄若浮雲'));
  assert.ok(allAtlasJson.includes('Сяо Сыхуа'));
  assert.ok(allAtlasJson.includes('Чу Суйлян → Лу Яньюань → Чжан Сюй → Янь Чжэньцин'));
  assert.ok(allMastersJson.includes('20 или 21 раз'));
  assert.ok(allMastersJson.includes('Квон Донъин'));
  assert.ok(allMastersJson.includes('Шовэнь цзецзы'));
  assert.ok(allCatalogJson.includes('малое письмо печатей'));
  assert.ok(allRefsJson.includes('Мурянсугак'));
  assert.ok(allRefsJson.includes('Сокпон сочхоп'));

  // Yong 5 vs 8 distinction & Japanese homophone note
  assert.ok(YONG_PRINCIPLES_NOTE.includes('5 конструктивных черт'));
  assert.ok(YONG_PRINCIPLES_NOTE.includes('8 приёмов кисти'));
  assert.ok(YONG_PRINCIPLES_NOTE.includes('таку'));
  assert.equal(YONG_EIGHT_STROKES.length, 8);

  // Kind note tr-02 updated to brush techniques
  const tr02 = KIND_NOTES.find((n) => n.id === 'tr-02');
  assert.ok(tr02);
  assert.ok(tr02.text.includes('приёмов кисти'));
});
