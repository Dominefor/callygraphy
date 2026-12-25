import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getMediaByteSize,
  isLegacyBlobRecord,
  normalizeMediaRecordForWrite,
} from '../src/utils/mediaStorage';
import { computeTiltCoverScale } from '../src/utils/image';
import { filterEntries, isUnsortedEntry } from '../src/utils/analytics';
import { buildImageCssFilter } from '../src/services/mediaUrlCache';
import { selectStudioPreset, type StudioFrameCandidate } from '../src/utils/studioFilters';
import type { JournalEntry } from '../src/types/models';

function makeEntry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id: overrides.id ?? 'e1',
    date: overrides.date ?? '2025-05-01',
    dateUncertain: false,
    createdAt: overrides.createdAt ?? 1000,
    updatedAt: overrides.updatedAt ?? 1000,
    tradition: overrides.tradition === undefined ? 'china' : overrides.tradition,
    masterIds: overrides.masterIds ?? ['wang-xizhi'],
    styleId: overrides.styleId ?? 'xingshu',
    monument: overrides.monument ?? '',
    note: overrides.note ?? '',
    materials: {},
    favorite: overrides.favorite ?? false,
    needsReview: overrides.needsReview ?? false,
    coverPhotoId: 'p1',
    photos: overrides.photos ?? [{ id: 'p1', mediaId: 'm1', addedAt: 1000 }],
  };
}

describe('mediaStorage (WebKit Bug #188438 ArrayBuffer hardening)', () => {
  it('strips legacy Blob fields and converts them to ArrayBuffer on write', async () => {
    const rawBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const legacyBlob = new Blob([rawBytes], { type: 'image/jpeg' });
    const legacyRecord = {
      id: 'm-legacy',
      mimeType: 'image/jpeg',
      fullBlob: legacyBlob,
      thumbBlob: legacyBlob,
      originalFullBlob: legacyBlob,
      meta: { width: 100, height: 100, mimeType: 'image/jpeg' },
    };

    assert.equal(isLegacyBlobRecord(legacyRecord), true);

    const normalized = await normalizeMediaRecordForWrite(legacyRecord);
    assert.equal('fullBlob' in normalized, false);
    assert.equal('thumbBlob' in normalized, false);
    assert.equal('originalFullBlob' in normalized, false);
    assert.ok(normalized.fullBuffer instanceof ArrayBuffer);
    assert.ok(normalized.thumbBuffer instanceof ArrayBuffer);
    assert.ok(normalized.originalFullBuffer instanceof ArrayBuffer);
    assert.equal(normalized.fullBuffer.byteLength, rawBytes.byteLength);
    assert.equal(isLegacyBlobRecord(normalized as never), false);
  });

  it('computes byte size accurately for ArrayBuffer records', () => {
    const fullBuffer = new ArrayBuffer(2048);
    const thumbBuffer = new ArrayBuffer(512);
    const originalFullBuffer = new ArrayBuffer(4096);
    assert.equal(
      getMediaByteSize({ id: 'm1', mimeType: 'image/jpeg', fullBuffer, thumbBuffer, originalFullBuffer }),
      2048 + 512 + 4096
    );
  });
});

describe('computeTiltCoverScale', () => {
  it('returns 1 for 0 degree tilt and scales up smoothly for angled tilt', () => {
    assert.equal(computeTiltCoverScale(1000, 1000, 0), 1);
    const s5 = computeTiltCoverScale(1000, 1250, 5);
    const s15 = computeTiltCoverScale(1000, 1250, 15);
    assert.ok(s5 > 1.05 && s5 < 1.25);
    assert.ok(s15 > s5);
  });
});

describe('Unsorted tradition & triage filtering', () => {
  it('identifies entries with null tradition or no masters as unsorted', () => {
    assert.equal(isUnsortedEntry(makeEntry({ tradition: null, masterIds: [] })), true);
    assert.equal(isUnsortedEntry(makeEntry({ tradition: 'japan', masterIds: [] })), true);
    assert.equal(isUnsortedEntry(makeEntry({ tradition: null, masterIds: ['kukai'] })), true);
    assert.equal(isUnsortedEntry(makeEntry({ tradition: 'china', masterIds: ['wang-xizhi'] })), false);
  });

  it('filters entries with onlyUnsorted cleanly', () => {
    const list = [
      makeEntry({ id: 'a', tradition: null, masterIds: [] }),
      makeEntry({ id: 'b', tradition: 'china', masterIds: ['wang-xizhi'] }),
      makeEntry({ id: 'c', tradition: 'korea', masterIds: [] }),
    ];
    const unsorted = filterEntries(list, {
      traditions: [],
      masterIds: [],
      styleId: 'all',
      monumentQuery: '',
      onlyFavorites: false,
      onlyNeedsReview: false,
      onlyUnsorted: true,
    });
    assert.deepEqual(
      unsorted.map((e) => e.id).sort(),
      ['a', 'c']
    );
  });
});

describe('buildImageCssFilter & studio presets', () => {
  it('builds distinct CSS filters for autoPaper and cleanInk', () => {
    const base = buildImageCssFilter({
      rotate: 0,
      contrast: 1,
      brightness: 1,
      cleanInk: false,
      autoPaper: false,
    });
    const autoPaper = buildImageCssFilter({
      rotate: 0,
      contrast: 1,
      brightness: 1,
      cleanInk: false,
      autoPaper: true,
    });
    const cleanInk = buildImageCssFilter({
      rotate: 0,
      contrast: 1,
      brightness: 1,
      cleanInk: true,
      autoPaper: false,
    });
    assert.equal(base, undefined);
    assert.ok(autoPaper && /contrast\(/.test(autoPaper));
    assert.ok(cleanInk && /grayscale\(/.test(cleanInk));
    assert.notEqual(autoPaper, cleanInk);
  });

  it('selects requested count in studio quick presets including null traditions', () => {
    const candidates: StudioFrameCandidate[] = Array.from({ length: 6 }, (_, i) => ({
      key: `e${i}:p${i}`,
      entryId: `e${i}`,
      photoId: `p${i}`,
      mediaId: `m${i}`,
      date: `2025-05-0${i + 1}`,
      createdAt: i,
      tradition: i % 2 === 0 ? null : 'china',
      masterIds: [],
      styleId: '',
      monument: '',
      favorite: i >= 4,
      needsReview: false,
      hasReference: false,
      sheetIndex: 0,
      sheetCount: 1,
      isCover: true,
    }));
    const last4 = selectStudioPreset(candidates, 'last4');
    assert.equal(last4.length, 4);
    const last6 = selectStudioPreset(candidates, 'last6');
    assert.equal(last6.length, 6);
  });
});
