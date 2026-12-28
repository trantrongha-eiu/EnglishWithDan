// "Bảng xếp hạng bài này" — shared by Vocabulary Lesson and Essential Grammar.
const grammar = require('../../../services/essentialGrammarService');
const EssentialGrammarAttempt = require('../../../models/EssentialGrammarAttempt');
const EssentialGrammarAttemptLog = require('../../../models/EssentialGrammarAttemptLog');
const User = require('../../../models/User');
const { createStudent, createAdmin } = require('../../factories/userFactory');
const { createEssentialGrammarLesson } = require('../../factories/contentFactory');

const run = (user, lesson, correctCount, timeSpent) => grammar.submitAttempt(user._id, lesson._id, { correctCount, totalCount: 10, timeSpent });
const board = (lesson, user, limit) => grammar.getLessonBoard(lesson._id, user?._id, limit);
const ids = (b) => b.leaderboard.map(r => String(r.userId));

describe('quiz board', () => {
  test('same score: the faster run ranks higher, even with more attempts', async () => {
    const [slow, fast, low] = [await createStudent(), await createStudent(), await createStudent()];
    const lesson = await createEssentialGrammarLesson();
    await run(slow, lesson, 9, 60);
    await run(fast, lesson, 9, 90);
    await run(fast, lesson, 9, 40);
    await run(low, lesson, 5, 3);
    const b = await board(lesson, low);
    expect(ids(b)).toEqual([fast, slow, low].map(u => String(u._id)));
    expect(b.leaderboard.map(r => r.bestTime)).toEqual([40, 60, 3]);
    expect(b.me).toMatchObject({ rank: 3, bestScore: 50 });
    expect(b.total).toBe(3);
  });

  test('bestTime belongs to the best score: lower runs never touch it, a higher one replaces it', async () => {
    const s = await createStudent();
    const lesson = await createEssentialGrammarLesson();
    await run(s, lesson, 8, 50);
    expect((await run(s, lesson, 4, 5)).bestTime).toBe(50);
    expect((await run(s, lesson, 8, 70)).bestTime).toBe(50);
    expect((await run(s, lesson, 10, 120)).bestTime).toBe(120);
  });

  test('rows saved before bestTime existed: time comes from the logs, unknown ranks last', async () => {
    const [old, expired, now] = [await createStudent(), await createStudent(), await createStudent()];
    const lesson = await createEssentialGrammarLesson();
    for (const u of [old, expired]) { await run(u, lesson, 6, 5); await run(u, lesson, 9, 30); await run(u, lesson, 9, 20); }
    await EssentialGrammarAttempt.updateMany({}, { $unset: { bestTime: 1 } });
    await EssentialGrammarAttemptLog.deleteMany({ userId: expired._id });
    await run(now, lesson, 9, 500);
    const b = await board(lesson);
    expect(ids(b)).toEqual([old, now, expired].map(u => String(u._id)));
    expect(b.leaderboard.map(r => r.bestTime)).toEqual([20, 500, null]);
    // a slower run at the same score keeps the logged time
    expect((await run(old, lesson, 9, 45)).bestTime).toBe(20);
  });

  test('banned + admin accounts stay out; the caller outside the top still gets their rank', async () => {
    const [a, b2, banned, admin] = [await createStudent(), await createStudent(), await createStudent(), await createAdmin()];
    const lesson = await createEssentialGrammarLesson();
    await run(a, lesson, 10, 10);
    await run(b2, lesson, 7, 10);
    await run(banned, lesson, 10, 1);
    await run(admin, lesson, 10, 1);
    await User.updateOne({ _id: banned._id }, { $set: { isBanned: true } });
    const b = await board(lesson, b2, 1);
    expect(ids(b)).toEqual([String(a._id)]);
    expect(b.me).toMatchObject({ rank: 2 });
    expect(b.total).toBe(2);
    expect((await board(lesson, admin)).me).toBeNull();
  });
});
