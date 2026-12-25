import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildImageCssFilter,
  buildMediaUrlCacheKey,
  clearMediaCacheForTests,
  invalidateMediaUrlCache,
} from '../src/services/mediaUrlCache';
import type { JournalEntry } from '../src/types/models';
import { PHOTO_QUALITY_PRESETS, THUMB_IMAGE_MAX_SIDE, THUMB_IMAGE_QUALITY } from '../src/utils/image';
import { resolveExportMimeType } from '../src/utils/studioExport';
import {
  DEFAULT_STUDIO_FILTER,
  buildFrameCandidates,
  extractUniqueMonuments,
  filterFrameCandidates,
  orderComparePairByDate,
  resolvePeriodRange,
  selectStudioPreset,
  sortFrameCandidates,
} from '../src/utils/studioFilters';

function makeEntry(
  id: string,
  date: string,
  opts?: Partial<JournalEntry>
): JournalEntry {
  return {
    id,
    date,
    createdAt: Date.parse(`${date}T10:00:00Z`) || 1000,
    updatedAt: Date.parse(`${date}T10:00:00Z`) || 1000,
    tradition: opts?.tradition ?? 'china',
    masterIds: opts?.masterIds ?? ['ouyang-xun'],
    styleId: opts?.styleId ?? 'cn-kaishu',
    monument: opts?.monument ?? 'Цзючэнгун',
    note: opts?.note ?? '',
    materials: {},
    favorite: opts?.favorite ?? false,
    needsReview: opts?.needsReview ?? false,
    coverPhotoId: opts?.coverPhotoId ?? `${id}_p1`,
    photos: opts?.photos ?? [
      { id: `${id}_p1`, mediaId: `${id}_m1`, addedAt: 1000 },
    ],
    referencePhotoId: opts?.referencePhotoId,
    isDemo: opts?.isDemo,
  };
}

test('mediaUrlCache keys and non-destructive Clean Ink CSS filter', () => {
  clearMediaCacheForTests();
  assert.equal(buildMediaUrlCacheKey('m1', 'thumb', 0), 'm1:thumb:0');
  assert.equal(buildMediaUrlCacheKey('m1', 'full', 1735000), 'm1:full:1735000');

  assert.equal(buildImageCssFilter({ cleanInk: false, contrast: 1, brightness: 1 }), undefined);
  assert.equal(
    buildImageCssFilter({ cleanInk: true, contrast: 1, brightness: 1 }),
    'grayscale(1) contrast(1.42) brightness(1.06)'
  );
  assert.equal(
    buildImageCssFilter({ cleanInk: false, contrast: 1.2, brightness: 1.1 }),
    'contrast(1.2) brightness(1.1)'
  );

  // Should not throw when invalidating unknown or empty keys
  invalidateMediaUrlCache(['missing'], { immediate: false });
  invalidateMediaUrlCache(undefined, { immediate: true });
});

test('Retina thumbnail & photo quality preset defaults', () => {
  assert.equal(THUMB_IMAGE_MAX_SIDE, 720);
  assert.equal(THUMB_IMAGE_QUALITY, 0.84);
  assert.deepEqual(
    {
      economy: PHOTO_QUALITY_PRESETS.economy.maxSide,
      sharp: PHOTO_QUALITY_PRESETS.sharp.maxSide,
      max: PHOTO_QUALITY_PRESETS.max.maxSide,
    },
    { economy: 1280, sharp: 1600, max: 2048 }
  );
});

test('resolveExportMimeType never returns empty or octet-stream for media exports', () => {
  assert.equal(resolveExportMimeType('yume-calligraphy-2025.gif', ''), 'image/gif');
  assert.equal(resolveExportMimeType('yume-calligraphy-2025.gif', 'application/octet-stream'), 'image/gif');
  assert.equal(resolveExportMimeType('yume-calligraphy-2025.mp4', ''), 'video/mp4');
  assert.equal(resolveExportMimeType('yume-collage-2025.png', ''), 'image/png');
});

test('buildFrameCandidates supports covers vs allSheets scopes', () => {
  const entries: JournalEntry[] = [
    makeEntry('e1', '2026-01-10', {
      coverPhotoId: 'e1_p2',
      photos: [
        { id: 'e1_p1', mediaId: 'm1', addedAt: 1 },
        { id: 'e1_p2', mediaId: 'm2', addedAt: 2 },
      ],
    }),
    makeEntry('e2', '2026-02-05'),
  ];

  const covers = buildFrameCandidates(entries, 'covers');
  assert.equal(covers.length, 2);
  assert.equal(covers[0].photoId, 'e1_p2');
  assert.equal(covers[0].sheetCount, 2);

  const allSheets = buildFrameCandidates(entries, 'allSheets');
  assert.equal(allSheets.length, 3);
  assert.deepEqual(
    allSheets.map((c) => c.key),
    ['e1:e1_p1', 'e1:e1_p2', 'e2:e2_p1']
  );
});

test('filterFrameCandidates filters by period, tradition, master, style, monument, and flags', () => {
  const fixedNow = new Date(2026, 5, 15); // 2026-06-15
  assert.deepEqual(resolvePeriodRange('thisMonth', '', '', fixedNow), {
    from: '2026-06-01',
    to: '2026-06-15',
  });
  assert.deepEqual(resolvePeriodRange('lastMonth', '', '', fixedNow), {
    from: '2026-05-01',
    to: '2026-05-31',
  });

  const entries: JournalEntry[] = [
    makeEntry('e1', '2026-05-12', {
      tradition: 'china',
      masterIds: ['ouyang-xun'],
      styleId: 'cn-kaishu',
      monument: 'Цзючэнгун',
      favorite: true,
    }),
    makeEntry('e2', '2026-06-02', {
      tradition: 'japan',
      masterIds: ['kukai'],
      styleId: 'jp-kana',
      monument: 'Фусин дзё',
      needsReview: true,
      referencePhotoId: 'ref1',
    }),
    makeEntry('e3', '2026-06-10', {
      tradition: 'china',
      masterIds: ['wang-xizhi'],
      styleId: 'cn-xingshu',
      monument: 'Ланьтин сюй',
      favorite: true,
      referencePhotoId: 'ref2',
    }),
  ];

  assert.deepEqual(extractUniqueMonuments(entries), ['Ланьтин сюй', 'Фусин дзё', 'Цзючэнгун']);

  const all = buildFrameCandidates(entries, 'covers');
  const thisMonthChinaFav = filterFrameCandidates(
    all,
    {
      ...DEFAULT_STUDIO_FILTER,
      period: 'thisMonth',
      tradition: 'china',
      onlyFavorites: true,
      onlyWithReference: true,
    },
    fixedNow
  );
  assert.deepEqual(
    thisMonthChinaFav.map((x) => x.entryId),
    ['e3']
  );

  const byMasterAndMon = filterFrameCandidates(
    all,
    {
      ...DEFAULT_STUDIO_FILTER,
      masterIds: ['ouyang-xun'],
      monument: 'Цзючэн',
    },
    fixedNow
  );
  assert.deepEqual(
    byMasterAndMon.map((x) => x.entryId),
    ['e1']
  );
});

test('selectStudioPreset & sortFrameCandidates & orderComparePairByDate', () => {
  const entries = [
    makeEntry('e1', '2026-01-03'),
    makeEntry('e2', '2026-01-04', { favorite: true }),
    makeEntry('e3', '2026-01-20'),
    makeEntry('e4', '2026-02-02'),
    makeEntry('e5', '2026-03-01'),
    makeEntry('e6', '2026-04-05'),
    makeEntry('e7', '2026-05-06'),
    makeEntry('e8', '2026-06-07'),
    makeEntry('e9', '2026-07-08'),
    makeEntry('e10', '2026-08-09'),
  ];
  const pool = buildFrameCandidates(entries, 'covers');

  const desc = sortFrameCandidates(pool, 'desc');
  assert.equal(desc[0].entryId, 'e10');
  assert.equal(desc[desc.length - 1].entryId, 'e1');

  const onePerMonth = selectStudioPreset(pool, 'onePerMonth');
  assert.equal(onePerMonth[0].entryId, 'e2'); // favorite picked for Jan
  assert.equal(onePerMonth.length, 8);

  const milestones = selectStudioPreset(pool, 'milestones');
  assert.deepEqual(
    milestones.map((x) => x.entryId),
    ['e1', 'e5', 'e10']
  );

  const first4vsLast4 = selectStudioPreset(pool, 'first4vsLast4');
  assert.deepEqual(
    first4vsLast4.map((x) => x.entryId),
    ['e1', 'e2', 'e3', 'e4', 'e7', 'e8', 'e9', 'e10']
  );

  const last4 = selectStudioPreset(pool, 'last4');
  assert.deepEqual(
    last4.map((x) => x.entryId),
    ['e7', 'e8', 'e9', 'e10']
  );

  const [left, right] = orderComparePairByDate(entries[8], entries[1]);
  assert.equal(left.id, 'e2');
  assert.equal(right.id, 'e9');
});
