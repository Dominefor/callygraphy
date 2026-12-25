import test from 'node:test';
import assert from 'node:assert/strict';
import type { JournalEntry } from '../src/types/models';
import {
  EMPTY_FILTER,
  filterEntries,
  formatMasterDateRange,
} from '../src/utils/analytics';
import { DEFAULT_SETTINGS } from '../src/utils/db';

function makeEntry(overrides: Partial<JournalEntry>): JournalEntry {
  return {
    id: overrides.id ?? 'e1',
    date: overrides.date ?? '2026-12-24',
    createdAt: overrides.createdAt ?? 1000,
    updatedAt: overrides.updatedAt ?? 1000,
    tradition: overrides.tradition ?? 'china',
    masterIds: overrides.masterIds ?? ['wang-xizhi'],
    styleId: overrides.styleId ?? 'xingshu',
    monument: overrides.monument ?? '',
    note: overrides.note ?? '',
    materials: overrides.materials ?? {},
    favorite: overrides.favorite ?? false,
    needsReview: overrides.needsReview ?? false,
    coverPhotoId: overrides.coverPhotoId ?? 'p1',
    photos: overrides.photos ?? [{ id: 'p1', mediaId: 'm1', addedAt: 1000 }],
    referencePhotoId: overrides.referencePhotoId,
  };
}

test('formatMasterDateRange returns a single date when firstDate equals lastDate', () => {
  assert.equal(formatMasterDateRange('2026-12-24', '2026-12-24'), '24.12.2026');
  assert.equal(
    formatMasterDateRange('2026-12-01', '2026-12-24'),
    '01.12.2026 — 24.12.2026'
  );
  assert.equal(formatMasterDateRange('2026-12-24', null), '24.12.2026');
  assert.equal(formatMasterDateRange(null, null), '');
});

test('filterEntries respects onlyWithReference status filter', () => {
  const entries: JournalEntry[] = [
    makeEntry({ id: 'with-ref', referencePhotoId: 'ref-1' }),
    makeEntry({ id: 'no-ref' }),
  ];
  const res = filterEntries(entries, { ...EMPTY_FILTER, onlyWithReference: true });
  assert.deepEqual(
    res.map((e) => e.id),
    ['with-ref']
  );
});

test('DEFAULT_SETTINGS hides commemorative seals shelf in Journal by default', () => {
  assert.equal(DEFAULT_SETTINGS.showSealsInJournal, false);
});
