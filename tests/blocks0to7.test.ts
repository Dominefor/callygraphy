import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KIND_NOTE_CATEGORIES,
  KIND_NOTES,
} from '../src/data/kindNotes';
import {
  drawKindNoteFromBag,
  getDailyKindNote,
  shouldShowKindNote,
  toggleFavoriteKindNoteId,
} from '../src/services/kindNotesService';
import { computeSourceSignature } from '../src/utils/fileInspect';
import { computeCommemorativeSeals } from '../src/utils/progressInsights';
import { buildImageCssFilter } from '../src/services/mediaUrlCache';
import { DEFAULT_SETTINGS, mergeImportedSettings } from '../src/utils/db';
import type { JournalEntry, Tradition } from '../src/types/models';

function makeEntry(overrides: Partial<JournalEntry> & { id: string; date: string }): JournalEntry {
  return {
    createdAt: Date.parse(`${overrides.date}T10:00:00Z`) || 1,
    updatedAt: Date.parse(`${overrides.date}T10:00:00Z`) || 1,
    tradition: 'china',
    masterIds: [],
    styleId: 'cn-kaishu',
    monument: '',
    note: '',
    materials: {},
    favorite: false,
    needsReview: false,
    coverPhotoId: 'p1',
    photos: [{ id: 'p1', mediaId: `m_${overrides.id}`, addedAt: 1 }],
    ...overrides,
  };
}

test('KIND_NOTES contains exactly 100 unique Russian notes (5 categories × 20)', () => {
  assert.equal(KIND_NOTES.length, 100);
  const ids = new Set(KIND_NOTES.map((n) => n.id));
  const texts = new Set(KIND_NOTES.map((n) => n.text.trim().toLowerCase()));
  assert.equal(ids.size, 100, 'Every note id must be unique');
  assert.equal(texts.size, 100, 'Every note text must be unique');

  for (const cat of KIND_NOTE_CATEGORIES) {
    const count = KIND_NOTES.filter((n) => n.category === cat).length;
    assert.equal(count, 20, `Category "${cat}" must contain exactly 20 notes`);
  }
});

test('drawKindNoteFromBag iterates all 20 notes without repeats before refilling', () => {
  let bags: Record<string, string[]> = {};
  const seen = new Set<string>();
  const rng = () => 0.37;

  for (let i = 0; i < 20; i++) {
    const res = drawKindNoteFromBag('afterUpload', bags, { rng });
    assert.equal(seen.has(res.note.id), false, `Note ${res.note.id} repeated inside single bag cycle`);
    seen.add(res.note.id);
    bags = res.nextBags;
  }
  assert.equal(seen.size, 20);
  assert.equal(bags.afterUpload.length, 0);

  // Next draw refills cleanly and avoids repeating the very last seen id
  const refill = drawKindNoteFromBag('afterUpload', bags, { rng });
  assert.equal(refill.note.category, 'afterUpload');
  assert.equal(refill.nextBags.afterUpload.length, 19);
});

test('kindNotes display mode gating & favorite toggling work cleanly', () => {
  assert.equal(shouldShowKindNote({ kindNotesMode: 'all' }, 'afterUpload'), true);
  assert.equal(shouldShowKindNote({ kindNotesMode: 'all' }, 'ambient'), true);
  assert.equal(shouldShowKindNote({ kindNotesMode: 'afterUploadOnly' }, 'afterUpload'), true);
  assert.equal(shouldShowKindNote({ kindNotesMode: 'afterUploadOnly' }, 'ambient'), false);
  assert.equal(shouldShowKindNote({ kindNotesMode: 'off' }, 'afterUpload'), false);
  assert.equal(shouldShowKindNote({ kindNotesMode: 'off' }, 'ambient'), false);

  const fav1 = toggleFavoriteKindNoteId([], 'au-01');
  assert.deepEqual(fav1, ['au-01']);
  const fav2 = toggleFavoriteKindNoteId(fav1, 'au-01');
  assert.deepEqual(fav2, []);
  // Unknown id ignored
  assert.deepEqual(toggleFavoriteKindNoteId([], 'missing-id'), []);

  // Deterministic daily note
  assert.equal(getDailyKindNote('2026-05-01').id, getDailyKindNote('2026-05-01').id);
});

test('computeSourceSignature is deterministic and differentiates files', () => {
  const bytesA = new Uint8Array([1, 2, 3, 4, 5]);
  const bytesB = new Uint8Array([1, 2, 3, 4, 6]);
  const sig1 = computeSourceSignature({ fileName: 'IMG_001.JPG', fileSize: 12345, bytes: bytesA });
  const sig2 = computeSourceSignature({ fileName: ' img_001.jpg ', fileSize: 12345, bytes: bytesA });
  const sig3 = computeSourceSignature({ fileName: 'IMG_001.JPG', fileSize: 12345, bytes: bytesB });
  const sigExif = computeSourceSignature({ fileName: 'IMG_001.JPG', fileSize: 12345, exifDate: '2025-09-12', bytes: bytesA });

  assert.equal(sig1, sig2);
  assert.notEqual(sig1, sig3);
  assert.ok(sigExif.includes('d:2025-09-12'));
});

test('computeCommemorativeSeals unlocks all 9 calm milestones accurately', () => {
  const emptySeals = computeCommemorativeSeals([]);
  assert.equal(emptySeals.length, 9);
  assert.equal(emptySeals.filter((s) => s.unlocked).length, 0);

  const scripts = ['cn-kaishu', 'cn-xingshu', 'cn-caoshu', 'cn-lishu', 'cn-zhuanshu'];
  const traditions: Tradition[] = ['china', 'japan', 'korea'];
  const entries: JournalEntry[] = [];
  for (let i = 0; i < 30; i++) {
    const day = String((i % 28) + 1).padStart(2, '0');
    const month = i < 28 ? '01' : '02';
    const year = i === 0 ? '2024' : '2025';
    entries.push(
      makeEntry({
        id: `e${i}`,
        date: `${year}-${month}-${day}`,
        tradition: traditions[i % 3],
        styleId: scripts[i % 5],
        photos:
          i === 0
            ? [
                { id: 'p1', mediaId: 'm1', addedAt: 1 },
                { id: 'p2', mediaId: 'm2', addedAt: 2 },
                { id: 'p3', mediaId: 'm3', addedAt: 3 },
                { id: 'p4', mediaId: 'm4', addedAt: 4 },
              ]
            : [
                { id: `pa${i}`, mediaId: `ma${i}`, addedAt: 1 },
                { id: `pb${i}`, mediaId: `mb${i}`, addedAt: 2 },
                { id: `pc${i}`, mediaId: `mc${i}`, addedAt: 3 },
                { id: `pd${i}`, mediaId: `md${i}`, addedAt: 4 },
              ],
      })
    );
  }
  const unlocked = computeCommemorativeSeals(entries);
  assert.equal(unlocked.length, 9);
  for (const s of unlocked) {
    assert.equal(s.unlocked, true, `Expected seal "${s.id}" to be unlocked`);
  }
});

test('buildImageCssFilter returns distinct filters for original, autoPaper, and cleanInk', () => {
  const original = buildImageCssFilter({ rotate: 0, cleanInk: false, autoPaper: false, contrast: 1, brightness: 1 });
  const autoPaper = buildImageCssFilter({ rotate: 0, cleanInk: false, autoPaper: true, contrast: 1, brightness: 1 });
  const cleanInk = buildImageCssFilter({ rotate: 0, cleanInk: true, autoPaper: false, contrast: 1, brightness: 1 });

  assert.equal(original, undefined);
  assert.ok(autoPaper && autoPaper.length > 0);
  assert.ok(cleanInk && cleanInk.length > 0);
  assert.notEqual(autoPaper, cleanInk);
});

test('mergeImportedSettings handles both legacy v1 and expanded v2 backup manifests', () => {
  // Legacy v1 manifest without bookmarks or favorite notes
  const mergedLegacy = mergeImportedSettings(
    { ...DEFAULT_SETTINGS, bookmarks: { masters: ['wang-xizhi'], works: [], styles: [] }, kindNotesFavorites: ['au-01'] },
    { settings: { ...DEFAULT_SETTINGS, theme: 'dark' } },
    'merge'
  );
  assert.deepEqual(mergedLegacy.bookmarks?.masters, ['wang-xizhi']);
  assert.deepEqual(mergedLegacy.kindNotesFavorites, ['au-01']);

  // Expanded v2 manifest merge combines bookmarks & favorite notes
  const mergedV2 = mergeImportedSettings(
    { ...DEFAULT_SETTINGS, bookmarks: { masters: ['wang-xizhi'], works: [], styles: [] }, kindNotesFavorites: ['au-01'] },
    {
      bookmarks: { masters: ['yan-zhenqing'], works: ['lantingxu'], styles: ['cn-kaishu'] },
      kindNotesFavorites: ['au-01', 'pr-02'],
    },
    'merge'
  );
  assert.deepEqual(mergedV2.bookmarks?.masters.sort(), ['wang-xizhi', 'yan-zhenqing']);
  assert.deepEqual(mergedV2.bookmarks?.works, ['lantingxu']);
  assert.deepEqual(mergedV2.kindNotesFavorites?.sort(), ['au-01', 'pr-02']);

  // Replace mode restores incoming settings, bookmarks, and favorite notes
  const replaced = mergeImportedSettings(
    DEFAULT_SETTINGS,
    {
      settings: { ...DEFAULT_SETTINGS, theme: 'dark' },
      bookmarks: { masters: ['chu-suiliang'], works: [], styles: [] },
      kindNotesFavorites: ['mn-05'],
      kindNotesMode: 'afterUploadOnly',
    },
    'replace'
  );
  assert.equal(replaced.theme, 'dark');
  assert.deepEqual(replaced.bookmarks?.masters, ['chu-suiliang']);
  assert.deepEqual(replaced.kindNotesFavorites, ['mn-05']);
  assert.equal(replaced.kindNotesMode, 'afterUploadOnly');
});
