import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCollageLayout,
  computeMasterProgress,
  EMPTY_FILTER,
  filterEntries,
  getActiveTraditionTheme,
  selectPresetEntries,
} from './analytics';
import { parseExifDateString, extractExifDateFromBuffer } from './exif';
import { INITIAL_STYLES } from '../data/catalog';
import type { JournalEntry } from '../types/models';

const mkEntry = (overrides: Partial<JournalEntry> & { id: string; date: string }): JournalEntry => ({
  createdAt: 1,
  updatedAt: 1,
  tradition: 'china',
  masterIds: ['wang-xizhi'],
  styleId: 'cn-xingshu',
  monument: 'Ланьтин сюй',
  note: '',
  materials: {},
  favorite: false,
  needsReview: false,
  coverPhotoId: 'p1',
  photos: [{ id: 'p1', mediaId: 'm1', addedAt: 1 }],
  ...overrides,
});

test('getActiveTraditionTheme isolates single tradition and resets for multiple/all', () => {
  assert.equal(getActiveTraditionTheme([]), 'all');
  assert.equal(getActiveTraditionTheme(['japan']), 'japan');
  assert.equal(getActiveTraditionTheme(['korea']), 'korea');
  assert.equal(getActiveTraditionTheme(['china']), 'china');
  assert.equal(getActiveTraditionTheme(['china', 'japan']), 'all');
});

test('filterEntries supports multi-master, tradition, favorites and review', () => {
  const entries = [
    mkEntry({ id: 'e1', date: '2026-10-01', tradition: 'china', masterIds: ['wang-xizhi'], favorite: true }),
    mkEntry({ id: 'e2', date: '2026-11-01', tradition: 'japan', masterIds: ['ryokan'], styleId: 'jp-kana', needsReview: true }),
    mkEntry({ id: 'e3', date: '2026-12-01', tradition: 'korea', masterIds: ['han-ho'], styleId: 'kr-gungche' }),
  ];
  assert.equal(filterEntries(entries, { ...EMPTY_FILTER, traditions: ['korea'] }).length, 1);
  assert.equal(filterEntries(entries, { ...EMPTY_FILTER, masterIds: ['wang-xizhi', 'ryokan'] }).length, 2);
  assert.equal(filterEntries(entries, { ...EMPTY_FILTER, onlyFavorites: true })[0].id, 'e1');
  assert.equal(filterEntries(entries, { ...EMPTY_FILTER, onlyNeedsReview: true })[0].id, 'e2');
});

test('computeMasterProgress summarizes dates, photos and style breakdown', () => {
  const entries = [
    mkEntry({ id: 'e1', date: '2026-10-02', styleId: 'cn-xingshu', photos: [{ id: 'a', mediaId: 'ma', addedAt: 1 }, { id: 'b', mediaId: 'mb', addedAt: 1 }] }),
    mkEntry({ id: 'e2', date: '2026-12-10', styleId: 'cn-kaishu', photos: [{ id: 'c', mediaId: 'mc', addedAt: 1 }] }),
    mkEntry({ id: 'e3', date: '2026-12-15', masterIds: ['ryokan'], tradition: 'japan', styleId: 'jp-kana' }),
  ];
  const progress = computeMasterProgress(entries, 'wang-xizhi', INITIAL_STYLES);
  assert.equal(progress.entryCount, 2);
  assert.equal(progress.photoCount, 3);
  assert.equal(progress.firstDate, '2026-10-02');
  assert.equal(progress.lastDate, '2026-12-10');
  assert.equal(progress.styleBreakdown.length, 2);
});

test('selectPresetEntries handles onePerMonth and best4', () => {
  const entries = [
    mkEntry({ id: 'a', date: '2026-09-01' }),
    mkEntry({ id: 'b', date: '2026-09-20', favorite: true }),
    mkEntry({ id: 'c', date: '2026-10-05' }),
    mkEntry({ id: 'd', date: '2026-11-10', favorite: true }),
    mkEntry({ id: 'e', date: '2026-12-01' }),
  ];
  const monthly = selectPresetEntries(entries, 'onePerMonth');
  assert.equal(monthly.length, 4);
  assert.equal(monthly[0].id, 'b');
  const best4 = selectPresetEntries(entries, 'best4');
  assert.equal(best4.length, 2);
});

test('computeCollageLayout produces non-empty normalized cells inside [0,1]', () => {
  for (const format of ['1:1', '4:5', '9:16', '16:9'] as const) {
    for (const count of [1, 2, 3, 4, 6]) {
      const cells = computeCollageLayout(count, format, 0);
      assert.equal(cells.length, count);
      for (const c of cells) {
        assert.ok(c.w > 0 && c.h > 0);
        assert.ok(c.x >= 0 && c.y >= 0);
        assert.ok(c.x + c.w <= 1.001 && c.y + c.h <= 1.001);
      }
    }
  }
});

test('parseExifDateString parses valid EXIF timestamps and rejects garbage', () => {
  assert.equal(parseExifDateString('2026:12:24 14:30:05'), '2026-12-24');
  assert.equal(parseExifDateString('invalid'), null);
  assert.equal(parseExifDateString('1900:01:01 00:00:00'), null);
});

test('extractExifDateFromBuffer reads DateTimeOriginal from JPEG APP1 EXIF', () => {
  // Build minimal valid JPEG with APP1 Exif TIFF (little endian) containing DateTime tag 0x0132
  const dateBytes = Buffer.from('2026:11:15 09:42:10\0', 'ascii');
  const tiff = Buffer.alloc(8 + 2 + 12 + 4 + dateBytes.length);
  tiff.write('II', 0, 'ascii');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8); // 1 IFD entry
  tiff.writeUInt16LE(0x0132, 10); // DateTime
  tiff.writeUInt16LE(2, 12); // ASCII
  tiff.writeUInt32LE(dateBytes.length, 14);
  tiff.writeUInt32LE(26, 18); // offset from tiff start
  tiff.writeUInt32LE(0, 22); // next IFD
  dateBytes.copy(tiff, 26);

  const app1Header = Buffer.from('Exif\0\0', 'ascii');
  const segLen = 2 + app1Header.length + tiff.length;
  const jpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe1]),
    Buffer.from([(segLen >> 8) & 0xff, segLen & 0xff]),
    app1Header,
    tiff,
    Buffer.from([0xff, 0xd9]),
  ]);

  const parsed = extractExifDateFromBuffer(jpeg.buffer.slice(jpeg.byteOffset, jpeg.byteOffset + jpeg.byteLength));
  assert.equal(parsed, '2026-11-15');
});
