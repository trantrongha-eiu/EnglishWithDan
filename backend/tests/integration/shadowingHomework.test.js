// Shadowing (Video) homework — owner 2026-12-06: "cho phép admin giao bài
// shadowing các video speaking, học sinh làm phải đạt 70% mới tick".
// Ticks once the lesson's Shadowing score (best score per sentence across
// sessions, over ALL its sentences) is >= 70%. Dictation does not count.
// Homework given before the rule keeps "opened = done".
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../../app');
const Assignment = require('../../models/Assignment');
const ContentView = require('../../models/ContentView');
const ShadowingLesson = require('../../models/ShadowingLesson');
const rcs = require('../../services/resourceCompletionService');
const { createPremiumStudent, createTeacher, signTokenFor } = require('../factories/userFactory');
const { createClassGroup, enrollStudent } = require('../factories/classFactory');

const H = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });

async function setup() {
  const t = await createTeacher();
  const s = await createPremiumStudent();
  const cls = await createClassGroup({ teacher: t });
  // joined before the "old homework" the last test backdates to the rule date
  // (the factory's "30 days ago" would pass that fixed date in Jan 2027)
  await enrollStudent(cls, s, { enrolledAt: new Date(rcs.SHADOWING_SCORE_RULE_FROM.getTime() - 7 * 86400000) });
  const lesson = await ShadowingLesson.create({
    slug: `sp-${Date.now()}`, title: 'Part 1: Hometown', youtubeId: 'abcdefghijk', category: 'ielts-part1', clipStart: 0, clipEnd: 40,
    segments: [
      { start: 0, end: 3, text: 'I live in a big city.' },
      { start: 3, end: 6, text: 'There is a lot of traffic.' },
      { start: 6, end: 9, text: 'It is far too noisy.' },
      { start: 9, end: 12, text: 'But I love the food.' },
    ],
  });
  const res = await request(app).post(`/api/classes/${cls._id}/assignments`).set(H(t))
    .send({ title: 'HW', resources: [{ kind: 'internal', resourceType: 'shadowing', resourceId: lesson._id }] });
  expect(res.status).toBe(201);
  return { t, s, cls, lesson, asg: res.body.assignment };
}

// score per sentence: [segmentIndex, matched, total]
const say = (s, lesson, mode, rows, sessionId) => request(app).post(`/api/shadowing/lessons/${lesson.slug}/attempt`).set(H(s))
  .send({ mode, sessionId, answers: rows.map(([segmentIndex, matchedWords, totalWords]) => ({ segmentIndex, matchedWords, totalWords })) });

async function item(s, asg) {
  const mine = await request(app).get('/api/assignments/mine').set(H(s));
  return mine.body.assignments.find((a) => a._id === String(asg._id)).resources[0];
}

test('ticks only at >= 70% of the WHOLE lesson; sessions add up (best per sentence)', async () => {
  const { s, lesson, asg } = await setup();
  // 2 perfect sentences of 4 = 50%
  expect((await say(s, lesson, 'shadowing', [[0, 6, 6], [1, 6, 6]], 'sessionAAAA')).status).toBe(200);
  expect((await item(s, asg)).completed).toBe(false);
  // dictation never counts
  await say(s, lesson, 'dictation', [[0, 6, 6], [1, 6, 6], [2, 5, 5], [3, 5, 5]], 'sessionBBBB');
  expect((await item(s, asg)).completed).toBe(false);
  // a later session: sentence 2 at 100%, sentence 3 at 40% → (100+100+100+40)/4 = 85%
  await say(s, lesson, 'shadowing', [[2, 5, 5], [3, 2, 5]], 'sessionCCCC');
  expect((await item(s, asg)).completed).toBe(true);
});

test('just under the bar stays open: (100+100+60+17)/4 = 69% does not tick', async () => {
  const { s, lesson, asg } = await setup();
  await say(s, lesson, 'shadowing', [[0, 5, 5], [1, 5, 5], [2, 3, 5], [3, 1, 6]], 'sessionDDDD'); // 100+100+60+17 = 69%
  expect((await item(s, asg)).completed).toBe(false);
  const map = await rcs.checkCompleted(s._id, [{ resourceType: 'shadowing', resourceId: lesson._id }]);
  expect([...map.values()][0]).toMatchObject({ completed: false, scorePercent: 69 });
});

test('opening the video is no longer enough — except for homework given before the rule', async () => {
  const { t, s, cls, lesson, asg } = await setup();
  expect((await request(app).get(`/api/shadowing/lessons/${lesson.slug}`).set(H(s))).status).toBe(200);
  await new Promise((r) => setTimeout(r, 150)); // recorded fire-and-forget
  expect(await ContentView.countDocuments({ userId: s._id, resourceType: 'shadowing' })).toBe(1);
  expect((await item(s, asg)).completed).toBe(false);

  // An old assignment (before 2026-12-06 08:45 +07) opened since it was given → still done
  const old = await request(app).post(`/api/classes/${cls._id}/assignments`).set(H(t))
    .send({ title: 'Old HW', resources: [{ kind: 'internal', resourceType: 'shadowing', resourceId: lesson._id }] });
  const before = new Date(rcs.SHADOWING_SCORE_RULE_FROM.getTime() - 86400000);
  // createdAt is immutable through Mongoose: straight to the collection
  await Assignment.collection.updateOne({ _id: new mongoose.Types.ObjectId(String(old.body.assignment._id)) }, { $set: { createdAt: before } });
  await ContentView.updateMany({ userId: s._id }, { $set: { createdAt: new Date(before.getTime() + 3600000) } });
  expect((await item(s, old.body.assignment)).completed).toBe(true);
  // …but a view from before that old assignment does not count
  await ContentView.updateMany({ userId: s._id }, { $set: { createdAt: new Date(before.getTime() - 3600000) } });
  expect(rcs.hitPasses({ completed: false, legacyCompleted: true, legacyUntil: rcs.SHADOWING_SCORE_RULE_FROM, completedAt: new Date(before.getTime() - 3600000) }, 'shadowing', before)).toBe(false);
});

test('the lesson comes with my best per sentence and the homework bar', async () => {
  const { s, lesson } = await setup();
  await say(s, lesson, 'shadowing', [[0, 3, 6], [1, 6, 6]], 'sessionEEEE');
  await say(s, lesson, 'shadowing', [[0, 6, 6]], 'sessionFFFF');
  await say(s, lesson, 'dictation', [[2, 1, 5]], 'sessionGGGG');
  const res = await request(app).get(`/api/shadowing/lessons/${lesson.slug}`).set(H(s));
  expect(res.body.lesson.homeworkPass).toBe(70);
  expect(res.body.lesson.myBest).toEqual({ shadowing: { 0: 100, 1: 100 }, gapfill: {}, dictation: { 2: 20 } });
});

test('/shadowing/transcribe: Whisper text back for a take (iPhone), Premium only', async () => {
  const groq = require('../../services/groqService');
  const spy = jest.spyOn(groq, 'transcribeSpeechGroq').mockResolvedValue('I live in a big city');
  try {
    const s = await createPremiumStudent();
    const ok = await request(app).post('/api/shadowing/transcribe').set(H(s))
      .attach('audio', Buffer.alloc(4000, 1), { filename: 'take.m4a', contentType: 'audio/mp4' });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ success: true, transcript: 'I live in a big city' });
    expect((await request(app).post('/api/shadowing/transcribe').set(H(s))).status).toBe(400);
  } finally { spy.mockRestore(); }
});
