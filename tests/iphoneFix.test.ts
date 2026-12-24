import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_SAMPLE_SIGNATURES, isDemoEntry } from '../src/utils/demoDetector';
import {
  computeConstrainedDimensions,
  FULL_IMAGE_MAX_SIDE,
  MAX_IOS_CANVAS_AREA,
  THUMB_IMAGE_MAX_SIDE,
} from '../src/utils/image';
import {
  classifyStorageContents,
  computeMediaIdsToDeleteForEntries,
} from '../src/utils/storageDiagnostics';
import type { JournalEntry } from '../src/types/models';

function makeEntry(overrides: Partial<JournalEntry>): JournalEntry {
  return {
    id: 'entry_user_1',
    date: '2026-12-20',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    tradition: 'china',
    masterIds: ['wang-xizhi'],
    styleId: 'cn-xingshu',
    monument: 'Моя практика',
    note: '',
    materials: {},
    favorite: false,
    needsReview: false,
    coverPhotoId: 'photo_1',
    photos: [{ id: 'photo_1', mediaId: 'media_1', addedAt: 1700000000000 }],
    ...overrides,
  };
}

test('isDemoEntry detects explicit isDemo, demo-* IDs, and all 6 historical sample signatures', () => {
  assert.equal(isDemoEntry(makeEntry({ id: 'e1', isDemo: true })), true);
  assert.equal(isDemoEntry(makeEntry({ id: 'demo-123' })), true);

  for (const sig of DEMO_SAMPLE_SIGNATURES) {
    assert.equal(
      isDemoEntry(
        makeEntry({
          id: 'entry_legacy_random',
          date: sig.date,
          masterIds: [sig.masterId],
          monument: sig.monument,
        })
      ),
      true,
      `Expected signature ${sig.monument} to be detected`
    );
  }

  // Real user entries must NEVER be falsely flagged as demo
  assert.equal(isDemoEntry(makeEntry({ id: 'entry_real_1' })), false);
  assert.equal(
    isDemoEntry(
      makeEntry({
        id: 'entry_real_2',
        date: '2026-10-12',
        masterIds: ['wang-xizhi'],
        monument: '',
      })
    ),
    false
  );
  assert.equal(
    isDemoEntry(
      makeEntry({
        id: 'entry_real_3',
        date: '2026-12-24',
        masterIds: ['wang-xizhi'],
        monument: 'Ланьтин сюй — 永 (Вечность)',
      })
    ),
    false
  );
});

test('computeConstrainedDimensions respects maxSide and 6MP iOS canvas area limit', () => {
  const full = computeConstrainedDimensions(4032, 3024, FULL_IMAGE_MAX_SIDE);
  assert.equal(full.width, 1440);
  assert.equal(full.height, 1080);
  assert.ok(full.width * full.height <= MAX_IOS_CANVAS_AREA);

  const thumb = computeConstrainedDimensions(4032, 3024, THUMB_IMAGE_MAX_SIDE);
  assert.equal(thumb.width, 380);
  assert.equal(thumb.height, 285);

  const giantSquare = computeConstrainedDimensions(4000, 4000, 4000);
  assert.ok(giantSquare.width * giantSquare.height <= MAX_IOS_CANVAS_AREA);
  assert.ok(giantSquare.width <= 2450 && giantSquare.height <= 2450);

  const small = computeConstrainedDimensions(600, 400, FULL_IMAGE_MAX_SIDE);
  assert.deepEqual(small, { width: 600, height: 400 });
});

test('classifyStorageContents and safe deletion isolate demo, own, master, and orphaned media', () => {
  const demoEntry = makeEntry({
    id: 'entry_demo_1',
    date: '2026-10-12',
    masterIds: ['wang-xizhi'],
    monument: 'Ланьтин сюй — 永 (Вечность)',
    photos: [{ id: 'p_demo', mediaId: 'm_demo', addedAt: 1 }],
  });
  const ownEntry = makeEntry({
    id: 'entry_own_1',
    date: '2026-12-22',
    monument: 'Свой лист',
    photos: [
      { id: 'p_own', mediaId: 'm_own', addedAt: 2 },
      { id: 'p_shared', mediaId: 'm_shared', addedAt: 2 },
    ],
    referencePhotoId: 'm_own_ref',
  });
  const demoWithShared = makeEntry({
    id: 'demo-shared',
    photos: [{ id: 'p_d2', mediaId: 'm_shared', addedAt: 3 }],
  });

  const media = [
    { id: 'm_demo', bytes: 1000 },
    { id: 'm_own', bytes: 2000 },
    { id: 'm_own_ref', bytes: 500 },
    { id: 'm_shared', bytes: 700 },
    { id: 'm_master', bytes: 300 },
    { id: 'm_orphan_1', bytes: 4000 },
    { id: 'm_orphan_2', bytes: 3000 },
  ];
  const masters = [{ referencePhotoId: 'm_master' }];

  const summary = classifyStorageContents(
    [demoEntry, ownEntry, demoWithShared],
    media,
    masters
  );

  assert.equal(summary.totalEntriesCount, 3);
  assert.equal(summary.demoEntriesCount, 2);
  assert.equal(summary.ownEntriesCount, 1);
  assert.equal(summary.minDate, '2026-10-12');
  assert.equal(summary.maxDate, '2026-12-22');
  assert.equal(summary.orphanedMediaCount, 2);
  assert.equal(summary.orphanedMediaBytes, 7000);
  assert.deepEqual(summary.orphanedMediaIds, ['m_orphan_1', 'm_orphan_2']);
  assert.equal(summary.masterPhotoCount, 1);
  assert.equal(summary.masterPhotoBytes, 300);
  assert.equal(summary.demoMediaCount, 1);
  assert.equal(summary.demoMediaBytes, 1000);

  // Deleting both demo entries must delete m_demo, but NOT m_shared (used by ownEntry)
  const toDelete = computeMediaIdsToDeleteForEntries(
    [demoEntry, ownEntry, demoWithShared],
    ['entry_demo_1', 'demo-shared'],
    masters
  );
  assert.deepEqual(toDelete, ['m_demo']);
});
