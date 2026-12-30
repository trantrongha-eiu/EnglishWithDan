// /api/shadowing — YouTube-clip Shadowing / Dictation (frontend/shadowing.html).
const request = require('supertest');
const app = require('../../app');
const { createStudent, createPremiumStudent, signTokenFor } = require('../factories/userFactory');
const ShadowingLesson = require('../../models/ShadowingLesson');
const ShadowingAttempt = require('../../models/ShadowingAttempt');
const { runSeed, lessons: seedLessons } = require('../../scripts/seedShadowingLessons');

const bearer = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const pastTrial = () => createStudent({ extra: { createdAt: new Date(Date.now() - 4 * 864e5) } });

function createLesson(overrides = {}) {
  return ShadowingLesson.create({
    slug: `lesson-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: 'Part 1: Hometown',
    youtubeId: 'abcdefghijk',
    category: 'ielts-part1',
    clipStart: 10, clipEnd: 150,
    segments: [
      { start: 10, end: 14, text: 'I live in a pretty big city.' },
      { start: 14, end: 19, text: 'There is an awful lot of traffic.' },
      { start: 19, end: 24, text: 'For me, it is far too noisy.' },
    ],
    ...overrides,
  });
}

describe('GET /api/shadowing/lessons', () => {
  test('lists published lessons without segments, open to a past-trial free student', async () => {
    await createLesson({ title: 'Visible', order: 1 });
    await createLesson({ title: 'Hidden draft', isPublished: false });
    const res = await request(app).get('/api/shadowing/lessons').set(bearer(await pastTrial()));

    expect(res.status).toBe(200);
    expect(res.body.lessons.map((l) => l.title)).toEqual(['Visible']);
    expect(res.body.lessons[0].segments).toBeUndefined();
    expect(res.body.lessons[0].segmentCount).toBe(3);
    expect(res.body.lessons[0].duration).toBe(14); // first sentence → last, not the whole clip
  });

  test('duration leaves out the parts the player jumps (a silence of 6 s or more)', async () => {
    await createLesson({ segments: [
      { start: 10, end: 14, text: 'Describe a journey that was delayed.' },
      { start: 14.5, end: 18, text: 'You have one minute to prepare.' },   // 0.5 s pause: kept
      { start: 78, end: 82, text: 'Your preparation time is over.' },      // 60 s prep: cut to 1 + 0.4
    ] });
    const res = await request(app).get('/api/shadowing/lessons').set(bearer(await pastTrial()));
    expect(res.body.lessons[0].duration).toBe(Math.round(4 + 0.5 + 3.5 + 1.4 + 4));
  });

  test('progress is over the WHOLE lesson, best score per sentence across sessions', async () => {
    const segments = Array.from({ length: 20 }, (_, i) => ({ start: i * 5, end: i * 5 + 4, text: `Sentence number ${i}.` }));
    const lesson = await createLesson({ segments });
    const me = await createPremiumStudent();
    const post = (rows) => request(app).post(`/api/shadowing/lessons/${lesson.slug}/attempt`).set(bearer(me))
      .send({ mode: 'dictation', answers: rows.map(([i, m]) => ({ segmentIndex: i, matchedWords: m, totalWords: 4 })) });

    // 5 easy sentences of 20, all perfect: 25% of the lesson, not 100%.
    const first = await post([[0, 4], [1, 4], [2, 4], [3, 4], [4, 4]]);
    expect(first.body).toMatchObject({ avgScore: 25, accuracy: 100, answered: 5, totalSegments: 20 });
    // A later session adds 5 more (and a worse try at sentence 0 doesn't lower it).
    await post([[0, 0], [5, 4], [6, 4], [7, 4], [8, 4], [9, 2]]);

    const res = await request(app).get('/api/shadowing/lessons').set(bearer(me));
    expect(res.body.lessons[0].progress).toEqual({ dictation: Math.round((9 * 100 + 50) / 20) });
    expect(res.body.lessons[0].answered).toEqual({ dictation: 10 });
  });

  test('includes this student\'s best score per mode — and only theirs', async () => {
    const lesson = await createLesson();
    const me = await createPremiumStudent();
    const other = await createPremiumStudent();
    const post = (u, mode, matched) => request(app).post(`/api/shadowing/lessons/${lesson.slug}/attempt`).set(bearer(u))
      .send({ mode, answers: [{ segmentIndex: 0, matchedWords: matched, totalWords: 7 }] });
    await post(me, 'shadowing', 3);
    await post(me, 'shadowing', 7);
    await post(other, 'dictation', 7);

    const res = await request(app).get('/api/shadowing/lessons').set(bearer(me));
    expect(res.body.lessons[0].progress).toEqual({ shadowing: 33 }); // 1 sentence of 3 at 100%
  });

  test('requires login', async () => {
    const res = await request(app).get('/api/shadowing/lessons');
    expect(res.status).toBe(401);
  });
});

describe('GET /api/shadowing/lessons/:slug', () => {
  test('premium student gets the full lesson with segments', async () => {
    const lesson = await createLesson();
    const res = await request(app).get(`/api/shadowing/lessons/${lesson.slug}`).set(bearer(await createPremiumStudent()));
    expect(res.status).toBe(200);
    expect(res.body.lesson.youtubeId).toBe('abcdefghijk');
    expect(res.body.lesson.segments).toHaveLength(3);
  });

  test('past-trial free student → 403 PLAN_REQUIRED', async () => {
    const lesson = await createLesson();
    const res = await request(app).get(`/api/shadowing/lessons/${lesson.slug}`).set(bearer(await pastTrial()));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PLAN_REQUIRED');
  });

  test('unknown or unpublished slug → 404', async () => {
    const draft = await createLesson({ isPublished: false });
    const u = await createPremiumStudent();
    expect((await request(app).get('/api/shadowing/lessons/nope').set(bearer(u))).status).toBe(404);
    expect((await request(app).get(`/api/shadowing/lessons/${draft.slug}`).set(bearer(u))).status).toBe(404);
  });
});

describe('POST /api/shadowing/lessons/:slug/attempt', () => {
  test('saves a session, re-deriving scores server-side and dropping invalid rows', async () => {
    const lesson = await createLesson();
    const u = await createPremiumStudent();
    const res = await request(app).post(`/api/shadowing/lessons/${lesson.slug}/attempt`).set(bearer(u)).send({
      mode: 'dictation',
      answers: [
        { segmentIndex: 0, matchedWords: 7, totalWords: 7, score: 5 },   // client score ignored → 100
        { segmentIndex: 1, matchedWords: 99, totalWords: 8 },            // clamped → 8/8
        { segmentIndex: 0, matchedWords: 0, totalWords: 7 },             // duplicate index → dropped
        { segmentIndex: 7, matchedWords: 1, totalWords: 1 },             // out of range → dropped
        { segmentIndex: 2, matchedWords: 2, totalWords: 0 },             // no words → dropped
      ],
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, avgScore: 67, accuracy: 100, answered: 2 }); // 2 of 3 sentences
    const saved = await ShadowingAttempt.findOne({ userId: u._id }).lean();
    expect(saved.mode).toBe('dictation');
    expect(saved.totalSegments).toBe(3);
    expect(saved.answers.map((a) => [a.segmentIndex, a.matchedWords, a.score])).toEqual([[0, 7, 100], [1, 8, 100]]);
  });

  test('Điền từ (gapfill) saves on its own: progress, myBest and history — not the Shadowing score', async () => {
    const lesson = await createLesson();
    const u = await createPremiumStudent();
    const res = await request(app).post(`/api/shadowing/lessons/${lesson.slug}/attempt`).set(bearer(u)).send({
      mode: 'gapfill', answers: [{ segmentIndex: 0, matchedWords: 2, totalWords: 2 }, { segmentIndex: 1, matchedWords: 1, totalWords: 2 }],
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ avgScore: 50, accuracy: 75, answered: 2 });
    const list = await request(app).get('/api/shadowing/lessons').set(bearer(u));
    expect(list.body.lessons[0].progress).toEqual({ gapfill: 50 });
    const one = await request(app).get(`/api/shadowing/lessons/${lesson.slug}`).set(bearer(u));
    expect(one.body.lesson.myBest).toEqual({ shadowing: {}, gapfill: { 0: 100, 1: 50 }, dictation: {} });
    const hist = await request(app).get('/api/shadowing/history').set(bearer(u));
    expect(hist.body.items[0]).toMatchObject({ mode: 'gapfill', accuracy: 75 });
  });

  test('rejects a bad mode or an empty session with 400', async () => {
    const lesson = await createLesson();
    const u = await createPremiumStudent();
    const url = `/api/shadowing/lessons/${lesson.slug}/attempt`;
    expect((await request(app).post(url).set(bearer(u)).send({ mode: 'karaoke', answers: [{ segmentIndex: 0, matchedWords: 1, totalWords: 1 }] })).status).toBe(400);
    expect((await request(app).post(url).set(bearer(u)).send({ mode: 'shadowing', answers: [] })).status).toBe(400);
  });

  test('past-trial free student cannot save', async () => {
    const lesson = await createLesson();
    const res = await request(app).post(`/api/shadowing/lessons/${lesson.slug}/attempt`).set(bearer(await pastTrial()))
      .send({ mode: 'shadowing', answers: [{ segmentIndex: 0, matchedWords: 1, totalWords: 1 }] });
    expect(res.status).toBe(403);
    expect(await ShadowingAttempt.countDocuments()).toBe(0);
  });
});

describe('GET /api/shadowing/history', () => {
  test('lists only my sessions, newest first, with the lesson to reopen; paged', async () => {
    const a = await createLesson({ title: 'Lesson A' });
    const b = await createLesson({ title: 'Lesson B', category: 'ted-shorts' });
    const gone = await createLesson({ title: 'Gone lesson' });
    const me = await createPremiumStudent();
    const other = await createPremiumStudent();
    const day = 864e5;
    await ShadowingAttempt.create([
      { userId: me._id, lessonId: a._id, lessonTitle: 'Lesson A', mode: 'dictation', totalSegments: 3, avgScore: 33, accuracy: 100,
        answers: [{ segmentIndex: 0, matchedWords: 7, totalWords: 7, score: 100 }], submittedAt: new Date(Date.now() - 3 * day) },
      { userId: me._id, lessonId: b._id, lessonTitle: 'Lesson B', mode: 'shadowing', totalSegments: 3, avgScore: 50, accuracy: 75,
        answers: [{ segmentIndex: 0, matchedWords: 3, totalWords: 4, score: 75 }, { segmentIndex: 1, matchedWords: 3, totalWords: 4, score: 75 }],
        submittedAt: new Date(Date.now() - day) },
      { userId: me._id, lessonId: gone._id, lessonTitle: 'Gone lesson', mode: 'shadowing', totalSegments: 3, avgScore: 10, accuracy: 30,
        answers: [{ segmentIndex: 0, matchedWords: 1, totalWords: 3, score: 33 }], submittedAt: new Date(Date.now() - 2 * day) },
      { userId: other._id, lessonId: a._id, lessonTitle: 'Lesson A', mode: 'dictation', totalSegments: 3, avgScore: 0, accuracy: 0,
        answers: [{ segmentIndex: 0, matchedWords: 0, totalWords: 7, score: 0 }] },
    ]);
    await ShadowingLesson.updateOne({ _id: gone._id }, { isPublished: false });

    const res = await request(app).get('/api/shadowing/history').set(bearer(me));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 3, hasMore: false });
    expect(res.body.items.map((r) => r.title)).toEqual(['Lesson B', 'Gone lesson', 'Lesson A']);
    expect(res.body.items[0]).toMatchObject({ slug: b.slug, mode: 'shadowing', category: 'ted-shorts', answered: 2, totalSegments: 3, accuracy: 75, avgScore: 50 });
    expect(res.body.items[1].slug).toBeNull(); // unpublished: listed, not reopenable

    const page = await request(app).get('/api/shadowing/history?skip=1&limit=1').set(bearer(me));
    expect(page.body.items.map((r) => r.title)).toEqual(['Gone lesson']);
    expect(page.body.hasMore).toBe(true);
  });

  test('requires login', async () => {
    const res = await request(app).get('/api/shadowing/history');
    expect(res.status).toBe(401);
  });
});

describe('seedShadowingLessons', () => {
  // 450+ lessons seeded twice: past Jest's 20 s on a busy CI runner (2026-12)
  test('seed data is well-formed and the seed is idempotent', async () => {
    // Shorts are ~1 minute and Listening spelling drills leave long pauses
    // for writing between items, so the limits are per sentence, not per clip.
    // Problems are collected (one expect at the end): thousands of per-segment
    // expect() calls made this test slow, and a list names every bad lesson.
    const bad = [];
    const LEVELS = ['A2', 'B1', 'B2', 'C1', 'C2'];
    for (const l of seedLessons) {
      if (!ShadowingLesson.CATEGORIES.includes(l.category)) bad.push(`${l.slug}: category ${l.category}`);
      if (!LEVELS.includes(l.level)) bad.push(`${l.slug}: level ${l.level}`);
      if (l.segments.length < 8) bad.push(`${l.slug}: ${l.segments.length} segments`);
      // Whole-video categories: 6 Minute English / Grammar (~6.5 min) and
      // Past Tense animations (up to ~8.5 min), full Speaking mock tests
      // (Part 1 → 3, up to ~14 min); the rest are clips.
      const maxClip = { '6-minute-english': 450, '6-minute-grammar': 450, animated: 540, 'ielts-mock-test': 900 }[l.category] || 360;
      if (l.clipEnd - l.clipStart > maxClip) bad.push(`${l.slug}: clip ${l.clipEnd - l.clipStart}s > ${maxClip}s`);
      l.segments.forEach((s, i) => {
        if (!(s.end > s.start)) bad.push(`${l.slug} #${i}: end <= start`);
        if (s.end - s.start > 30) bad.push(`${l.slug} #${i}: ${s.end - s.start}s > 30s`); // one practisable sentence
        if (i && s.start < l.segments[i - 1].end) bad.push(`${l.slug} #${i}: overlaps the previous segment`);
        if (s.answer !== undefined && !String(s.answer).trim()) bad.push(`${l.slug} #${i}: empty answer`);
      });
    }
    expect(bad).toEqual([]);
    await runSeed();
    await runSeed();
    expect(await ShadowingLesson.countDocuments()).toBe(seedLessons.length);
    // Dictation grades `answer` when a segment has one — it must survive the seed.
    const withAnswer = seedLessons.find((l) => l.segments.some((s) => s.answer));
    const seeded = await ShadowingLesson.findOne({ slug: withAnswer.slug }).lean();
    expect(seeded.segments.find((s) => s.answer).answer).toBe(withAnswer.segments.find((s) => s.answer).answer);
    // The picker reads these instead of loading every lesson's segments.
    expect(seeded.segmentCount).toBe(withAnswer.segments.length);
    expect(seeded.playDuration).toBeGreaterThan(0);
  }, 90 * 1000);
});
