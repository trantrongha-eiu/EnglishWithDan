'use strict';

// 🗺️ Lộ trình của tôi (/app/lo-trinh) — the six study categories a student
// plans their week around, and the "track" (which page / course a block
// opens) each category offers. Single source: the student page reads these
// from GET /api/roadmap, never keeps its own copy.

const CATEGORIES = ['reading', 'listening', 'writing', 'speaking', 'vocabulary', 'grammar'];
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

const CATEGORY_META = {
  reading:    { label: 'Reading',   icon: '📖', color: '#2563eb' },
  listening:  { label: 'Listening', icon: '🎧', color: '#7c3aed' },
  writing:    { label: 'Writing',   icon: '✍️', color: '#ea580c' },
  speaking:   { label: 'Speaking',  icon: '🗣️', color: '#db2777' },
  vocabulary: { label: 'Từ vựng',   icon: '📚', color: '#059669' },
  grammar:    { label: 'Ngữ pháp',  icon: '🧩', color: '#0891b2' },
};

// First track of each category = its default. Names match the student menu
// (frontend/js/nav.js) so a block reads like the page it opens.
const TRACKS = {
  reading: [
    { key: 'practice',  label: 'Luyện đề Reading (Full đề · Bài lẻ)', href: '/app/reading' },
    { key: 'mindset-0', label: 'Mindset Foundation', href: '/app/mindset-0' },
    { key: 'mindset-1', label: 'Mindset Level 1', href: '/app/mindset-1' },
    { key: 'mindset-2', label: 'Mindset Level 2', href: '/app/mindset-2' },
    { key: 'strategy',  label: 'Chiến lược luyện đề', href: '/app/reading-listening-strategy' },
  ],
  listening: [
    { key: 'practice',  label: 'Luyện đề Listening (Full đề · Bài lẻ)', href: '/app/listening' },
    { key: 'dictation', label: 'Dictation', href: '/app/dictation' },
    { key: 'mindset-0', label: 'Mindset Foundation', href: '/app/mindset-0' },
    { key: 'mindset-1', label: 'Mindset Level 1', href: '/app/mindset-1' },
    { key: 'mindset-2', label: 'Mindset Level 2', href: '/app/mindset-2' },
  ],
  writing: [
    { key: 'practice',      label: 'Luyện đề Writing', href: '/app/writing' },
    { key: 'book-1',        label: 'Khóa Writing Quyển 1 (Band 4 → 5)', href: '/app/writing-1' },
    { key: 'book-2',        label: 'Khóa Writing Quyển 2 (Band 5 → 6)', href: '/app/writing-2' },
    { key: 'book-3',        label: 'Khóa Writing Quyển 3 (Band 6 → 7+)', href: '/app/writing-3' },
    { key: 'task1-course',  label: 'Khóa Task 1 Writing', href: '/app/writing-task1' },
    { key: 'task2-course',  label: 'Khóa Task 2 Writing', href: '/app/writing-task2-course' },
    { key: 'task2-weekly',  label: 'Task 2 Luyện đề tuần', href: '/app/task2-practice' },
    { key: 'task2-template', label: 'Task 2 Templates', href: '/app/task2-template' },
  ],
  speaking: [
    { key: 'practice',  label: 'Speaking forecast', href: '/app/speaking' },
    { key: 'course',    label: 'Khóa học Speaking', href: '/app/speaking-1' },
    { key: 'part2',     label: 'Part 2 · 7 câu chuyện gốc', href: '/app/speaking-part2' },
    { key: 'shadowing', label: 'Shadowing (Video)', href: '/app/shadowing' },
  ],
  vocabulary: [
    { key: 'daily',      label: 'Học từ vựng mỗi ngày', href: '/app/vocab-daily' },
    { key: 'notebook',   label: 'Sổ từ vựng', href: '/app/dashboard' },
    { key: 'paraphrase', label: 'Học Paraphrase', href: '/app/dashboard/paraphrase' },
    { key: 'topics',     label: 'Học Vocab Topics', href: '/app/dashboard/topics' },
  ],
  grammar: [
    { key: 'essential', label: 'Essential Grammar', href: '/app/essential-grammar' },
    { key: 'task1',     label: 'Task 1 Grammar', href: '/app/task1-practice' },
    { key: 'sentences', label: 'Viết câu giao tiếp', href: '/app/writing-practice' },
  ],
};

const LIMITS = {
  maxBlocks: 60,
  minBlockMinutes: 5,
  maxBlockMinutes: 240,
  maxDayMinutes: 600,
  maxNote: 80,
  keepWeeks: 12,
};

function trackOf(category, key) {
  const list = TRACKS[category] || [];
  return list.find((t) => t.key === key) || list[0] || null;
}

module.exports = { CATEGORIES, DAYS, CATEGORY_META, TRACKS, LIMITS, trackOf };
