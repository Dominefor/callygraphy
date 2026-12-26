import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { JournalEntry, LessonNote } from '../src/types/models';
import {
  appendNoteTextToEntryNote,
  filterLessonNotes,
  formatNoteTime,
  getEntriesForLessonNote,
  getLessonNotesForDate,
  getLessonNotesForEntry,
  getLocalDateKey,
  getNoteOnlyDates,
  getYesterdayDateKey,
  groupLessonNotesByDate,
  LESSON_NOTE_TAGS,
  sanitizeImportedLessonNotes,
} from '../src/utils/lessonNotes';

function makeEntry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id: overrides.id ?? 'e1',
    date: overrides.date ?? '2026-05-10',
    createdAt: overrides.createdAt ?? 1000,
    updatedAt: overrides.updatedAt ?? 1000,
    tradition: 'japan',
    masterIds: [],
    styleId: '',
    monument: '永',
    note: '',
    materials: {},
    favorite: false,
    needsReview: false,
    coverPhotoId: 'p1',
    photos: [{ id: 'p1', mediaId: 'm1', addedAt: 1000, editState: { rotate: 0, tiltDeg: 0, brightness: 0, contrast: 0, autoPaper: false, cleanInk: false } }],
    ...overrides,
  };
}

function makeNote(overrides: Partial<LessonNote> = {}): LessonNote {
  return {
    id: overrides.id ?? 'n1',
    date: overrides.date ?? '2026-05-10',
    createdAt: overrides.createdAt ?? new Date(2026, 4, 10, 19, 12).getTime(),
    updatedAt: overrides.updatedAt ?? new Date(2026, 4, 10, 19, 12).getTime(),
    text: overrides.text ?? 'Держать локоть выше',
    tags: overrides.tags ?? ['Постановка руки'],
    ...overrides,
  };
}

test('getLocalDateKey uses local calendar date without UTC drift', () => {
  const localLateNight = new Date(2026, 0, 5, 23, 55, 0);
  const localEarlyMorning = new Date(2026, 0, 5, 0, 5, 0);
  assert.equal(getLocalDateKey(localLateNight), '2026-01-05');
  assert.equal(getLocalDateKey(localEarlyMorning), '2026-01-05');
  assert.equal(getYesterdayDateKey(new Date(2026, 2, 1, 10, 0)), '2026-02-28');
});

test('formatNoteTime formats local HH:MM with zero padding', () => {
  const ts = new Date(2026, 4, 10, 9, 5).getTime();
  assert.equal(formatNoteTime(ts), '09:05');
});

test('dynamic auto-linking matches same local date and manual linkedEntryIds', () => {
  const entryA = makeEntry({ id: 'eA', date: '2026-05-10' });
  const entryB = makeEntry({ id: 'eB', date: '2026-05-12' });
  const notes: LessonNote[] = [
    makeNote({ id: 'n1', date: '2026-05-10', createdAt: 200, text: 'Первая' }),
    makeNote({ id: 'n2', date: '2026-05-10', createdAt: 100, text: 'Ранняя' }),
    makeNote({ id: 'n3', date: '2026-05-11', createdAt: 300, linkedEntryIds: ['eA'] }),
    makeNote({ id: 'n4', date: '2026-05-12', createdAt: 400 }),
  ];

  const forA = getLessonNotesForEntry(notes, entryA);
  assert.deepEqual(
    forA.map((n) => n.id),
    ['n2', 'n1', 'n3']
  );
  assert.deepEqual(
    getLessonNotesForDate(notes, '2026-05-10').map((n) => n.id),
    ['n2', 'n1']
  );
  assert.deepEqual(
    getEntriesForLessonNote(notes[2], [entryA, entryB]).map((e) => e.id),
    ['eA']
  );
});

test('getNoteOnlyDates finds dates with notes and no entries', () => {
  const entries = [makeEntry({ id: 'e1', date: '2026-05-10' })];
  const notes = [
    makeNote({ id: 'n1', date: '2026-05-10' }),
    makeNote({ id: 'n2', date: '2026-05-09' }),
    makeNote({ id: 'n3', date: '2026-05-08' }),
  ];
  const noteOnly = getNoteOnlyDates(notes, entries);
  assert.equal(noteOnly.has('2026-05-10'), false);
  assert.equal(noteOnly.has('2026-05-09'), true);
  assert.equal(noteOnly.has('2026-05-08'), true);
});

test('filterLessonNotes filters by search query, tag, and linked status', () => {
  const entries = [makeEntry({ id: 'e1', date: '2026-05-10' })];
  const notes = [
    makeNote({ id: 'n1', date: '2026-05-10', text: 'Больше воды в тушь', tags: ['Тушь / вода'] }),
    makeNote({ id: 'n2', date: '2026-05-09', text: 'Ритм дыхания', tags: ['Ритм'] }),
    makeNote({ id: 'n3', date: '2026-05-08', text: 'Угол входа', tags: ['Вход / выход'], linkedEntryIds: ['e1'] }),
  ];

  assert.deepEqual(
    filterLessonNotes(notes, entries, { status: 'unlinked' }).map((n) => n.id),
    ['n2']
  );
  assert.deepEqual(
    filterLessonNotes(notes, entries, { status: 'linked' }).map((n) => n.id),
    ['n1', 'n3']
  );
  assert.deepEqual(
    filterLessonNotes(notes, entries, { tag: 'Тушь / вода' }).map((n) => n.id),
    ['n1']
  );
  assert.deepEqual(
    filterLessonNotes(notes, entries, { query: 'дыхания' }).map((n) => n.id),
    ['n2']
  );
});

test('groupLessonNotesByDate sorts newest dates first and notes chronologically inside date', () => {
  const notes = [
    makeNote({ id: 'a', date: '2026-05-08', createdAt: 100 }),
    makeNote({ id: 'b', date: '2026-05-10', createdAt: 500 }),
    makeNote({ id: 'c', date: '2026-05-10', createdAt: 200 }),
  ];
  const grouped = groupLessonNotesByDate(notes);
  assert.deepEqual(
    grouped.map((g) => ({ date: g.date, ids: g.notes.map((n) => n.id) })),
    [
      { date: '2026-05-10', ids: ['c', 'b'] },
      { date: '2026-05-08', ids: ['a'] },
    ]
  );
});

test('appendNoteTextToEntryNote preserves existing entry.note text', () => {
  const note = makeNote({
    createdAt: new Date(2026, 4, 10, 19, 12).getTime(),
    text: 'Мягче выход на горизонтали',
    tags: ['Вход / выход'],
  });
  assert.equal(
    appendNoteTextToEntryNote('', note),
    '19:12 [Вход / выход]: Мягче выход на горизонтали'
  );
  assert.equal(
    appendNoteTextToEntryNote('Мои наблюдения', note),
    'Мои наблюдения\n\n19:12 [Вход / выход]: Мягче выход на горизонтали'
  );
});

test('sanitizeImportedLessonNotes safely handles valid, malformed, and missing archives', () => {
  assert.deepEqual(sanitizeImportedLessonNotes(undefined), []);
  assert.deepEqual(sanitizeImportedLessonNotes(null), []);
  assert.deepEqual(sanitizeImportedLessonNotes('not-an-array'), []);

  const sanitized = sanitizeImportedLessonNotes([
    { id: 'ok1', date: '2026-05-10', createdAt: 1000, updatedAt: 2000, text: '  Хороший темп  ', tags: ['Ритм', 'Ритм', 123], linkedEntryIds: ['e1', ''] },
    { id: 'empty', text: '   ' },
    'junk',
    { id: 'badDate', date: 'invalid', text: 'Текст' },
  ]);

  assert.equal(sanitized.length, 2);
  assert.equal(sanitized[0].id, 'ok1');
  assert.equal(sanitized[0].text, 'Хороший темп');
  assert.deepEqual(sanitized[0].tags, ['Ритм']);
  assert.deepEqual(sanitized[0].linkedEntryIds, ['e1']);
  assert.match(sanitized[1].date, /^\d{4}-\d{2}-\d{2}$/);
});

test('LESSON_NOTE_TAGS includes all required Russian lesson tags', () => {
  assert.deepEqual(LESSON_NOTE_TAGS, [
    'Постановка руки',
    'Вход / выход',
    'Пропорции',
    'Тушь / вода',
    'Ритм',
    'На дом',
  ]);
});

test('lessonNotes source files never use UTC toISOString().slice(0, 10)', () => {
  const files = [
    'src/utils/lessonNotes.ts',
    'src/components/QuickLessonNoteSheet.tsx',
    'src/components/LessonNotesArchiveModal.tsx',
  ];
  for (const rel of files) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.equal(
      content.includes('toISOString().slice(0, 10)'),
      false,
      `Found forbidden UTC date slice in ${rel}`
    );
  }
});
