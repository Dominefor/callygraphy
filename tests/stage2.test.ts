import test from 'node:test';
import assert from 'node:assert/strict';
import type { JournalEntry } from '../src/types/models';
import {
  computeEvolutionTriplet,
  computeYearlyHeatmap,
  findOnThisPeriodEntry,
} from '../src/utils/progressInsights';
import {
  MASTER_LINEAGE,
  searchReferenceAll,
  tokenizeTextWithTerms,
} from '../src/utils/referenceLinks';
import { normalizeStudioDrafts } from '../src/utils/studioDrafts';
import { GLOSSARY_TERMS, INITIAL_STYLES } from '../src/data/catalog';
import { INITIAL_MASTERS } from '../src/data/mastersData';
import { ATLAS_METAPHORS } from '../src/data/strokeAtlas';

function makeEntry(overrides: Partial<JournalEntry>): JournalEntry {
  const id = overrides.id ?? `entry-${Math.random()}`;
  return {
    id,
    date: overrides.date ?? '2026-12-20',
    createdAt: overrides.createdAt ?? 1000,
    updatedAt: overrides.updatedAt ?? 1000,
    tradition: overrides.tradition ?? 'china',
    masterIds: overrides.masterIds ?? ['wang-xizhi'],
    styleId: overrides.styleId ?? 'xingshu',
    monument: overrides.monument ?? 'Ланьтинсюй',
    note: overrides.note ?? '',
    materials: overrides.materials ?? {},
    favorite: overrides.favorite ?? false,
    needsReview: overrides.needsReview ?? false,
    coverPhotoId: overrides.coverPhotoId ?? 'p1',
    photos: overrides.photos ?? [{ id: 'p1', mediaId: 'm1', addedAt: 1000 }],
  };
}

test('computeYearlyHeatmap aggregates 12 months, sheets, and unique days without negative levels', () => {
  const entries: JournalEntry[] = [
    makeEntry({ id: 'a', date: '2026-01-05', photos: [{ id: 'p1', mediaId: 'm1', addedAt: 1 }] }),
    makeEntry({
      id: 'b',
      date: '2026-01-05',
      photos: [
        { id: 'p2', mediaId: 'm2', addedAt: 1 },
        { id: 'p3', mediaId: 'm3', addedAt: 2 },
      ],
    }),
    makeEntry({
      id: 'c',
      date: '2026-06-10',
      photos: [
        { id: 'p4', mediaId: 'm4', addedAt: 1 },
        { id: 'p5', mediaId: 'm5', addedAt: 2 },
        { id: 'p6', mediaId: 'm6', addedAt: 3 },
        { id: 'p7', mediaId: 'm7', addedAt: 4 },
        { id: 'p8', mediaId: 'm8', addedAt: 5 },
        { id: 'p9', mediaId: 'm9', addedAt: 6 },
      ],
    }),
    makeEntry({ id: 'old', date: '2025-12-20' }),
  ];

  const heat = computeYearlyHeatmap(entries, 2026);
  assert.equal(heat.year, 2026);
  assert.deepEqual(heat.availableYears, [2026, 2025]);
  assert.equal(heat.months.length, 12);
  assert.equal(heat.totalEntries, 3);
  assert.equal(heat.totalSheets, 9);
  assert.equal(heat.totalDays, 2);
  assert.equal(heat.months[0].sheetCount, 3);
  assert.equal(heat.months[0].activeDays, 1);
  assert.equal(heat.months[5].level, 4);
  assert.equal(heat.months[1].level, 0);
});

test('computeEvolutionTriplet returns first, middle, and latest chronologically', () => {
  const entries = [
    makeEntry({ id: 'e3', date: '2026-12-01' }),
    makeEntry({ id: 'e1', date: '2026-01-01' }),
    makeEntry({ id: 'e2', date: '2026-06-01' }),
    makeEntry({ id: 'e4', date: '2026-12-20' }),
  ];
  const triplet = computeEvolutionTriplet(entries);
  assert.ok(triplet);
  assert.equal(triplet.first.id, 'e1');
  assert.equal(triplet.middle?.id, 'e2');
  assert.equal(triplet.latest?.id, 'e4');
  assert.equal(triplet.totalCount, 4);
  assert.ok(triplet.spanDays > 300);

  const single = computeEvolutionTriplet([makeEntry({ id: 'only', date: '2026-05-01' })]);
  assert.equal(single?.first.id, 'only');
  assert.equal(single?.middle, null);
  assert.equal(single?.latest, null);
});

test('findOnThisPeriodEntry ignores entries newer than 60 days and finds past-year match', () => {
  const recentOnly = [
    makeEntry({ id: 'r1', date: '2026-12-20' }),
    makeEntry({ id: 'r2', date: '2026-11-10' }),
  ];
  assert.equal(findOnThisPeriodEntry(recentOnly, new Date('2026-12-25T12:00:00Z')), null);

  const withPastYear = [
    makeEntry({ id: 'now', date: '2026-12-22', masterIds: ['wang-xizhi'] }),
    makeEntry({ id: 'old', date: '2025-12-20', masterIds: ['wang-xizhi'] }),
  ];
  const match = findOnThisPeriodEntry(withPastYear, new Date('2026-12-25T12:00:00Z'));
  assert.ok(match);
  assert.equal(match.memoryEntry.id, 'old');
  assert.equal(match.recentEntry.id, 'now');
  assert.equal(match.yearsAgo, 1);
  assert.equal(match.matchType, 'week');
});

test('tokenizeTextWithTerms highlights calligraphy terms including Russian inflections', () => {
  const tokens = tokenizeTextWithTerms(
    'Сила чжунфэна и мягкий цанфэн сочетаются с улоухэнем и вайто.'
  );
  const matchedKeys = tokens.filter((t) => t.type === 'term').map((t) => t.termKey);
  assert.deepEqual(matchedKeys, ['чжунфэн', 'цанфэн', 'улоухэнь', 'вайто']);
});

test('MASTER_LINEAGE references only existing built-in master IDs', () => {
  const validIds = new Set(INITIAL_MASTERS.map((m) => m.id));
  for (const [masterId, lineage] of Object.entries(MASTER_LINEAGE)) {
    assert.ok(validIds.has(masterId), `Unknown masterId: ${masterId}`);
    for (const p of lineage.precursors) {
      assert.ok(validIds.has(p.id), `Unknown precursor ${p.id} in ${masterId}`);
    }
    for (const f of lineage.followers) {
      assert.ok(validIds.has(f.id), `Unknown follower ${f.id} in ${masterId}`);
    }
  }
});

test('searchReferenceAll finds metaphors, glossary terms, and hanzi characters', () => {
  const data = {
    masters: INITIAL_MASTERS,
    styles: INITIAL_STYLES,
    glossary: GLOSSARY_TERMS,
    metaphors: ATLAS_METAPHORS,
  };

  const swallow = searchReferenceAll('хвост ласточки', data);
  assert.ok(swallow.metaphors.length >= 1);

  const cloud = searchReferenceAll('облако', data);
  assert.ok(cloud.metaphors.length >= 1);

  const waito = searchReferenceAll('вайто', data);
  assert.ok(waito.glossary.length >= 1);

  const lan = searchReferenceAll('蘭', data);
  assert.ok(lan.chars.length >= 1);
  assert.equal(lan.chars[0].char, '蘭');

  const yong = searchReferenceAll('永', data);
  assert.ok(yong.chars.length >= 1);
  assert.equal(yong.chars[0].char, '永');
});

test('normalizeStudioDrafts clamps invalid values safely', () => {
  const norm = normalizeStudioDrafts({
    format: 'invalid',
    collage: { bgMode: 'bad', padding: 999, layoutVariant: 1, showSeal: false },
    animation: { speedMs: 10, transitionStyle: 'pageFlip', gifQuality: 'medium' },
    compare: {
      compareMode: 'overlay',
      overlayAlpha: 250,
      overlayTransform: { offsetX: 5, offsetY: -2, scale: 99 },
    },
  });
  assert.equal(norm.format, '4:5');
  assert.equal(norm.collage.bgMode, 'yume');
  assert.equal(norm.collage.padding, 120);
  assert.equal(norm.collage.layoutVariant, 1);
  assert.equal(norm.collage.showSeal, false);
  assert.equal(norm.animation.speedMs, 200);
  assert.equal(norm.animation.transitionStyle, 'pageFlip');
  assert.equal(norm.animation.gifQuality, 'medium');
  assert.equal(norm.compare.compareMode, 'overlay');
  assert.equal(norm.compare.overlayAlpha, 95);
  assert.equal(norm.compare.overlayTransform.offsetX, 0.6);
  assert.equal(norm.compare.overlayTransform.offsetY, -0.6);
  assert.equal(norm.compare.overlayTransform.scale, 1.8);
});
