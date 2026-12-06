// 2026-12-06 debug pass — the rest of the Speaking menu (Speaking Tips,
// Khóa học Speaking, Part 2 · 7 câu chuyện, Shadowing) + their admin pages:
// a malformed sentence row 500'd the admin Shadowing editor, a broken Part 2
// upload was reported as "too long", and the admin Part 2 table had no
// username to search by.
const request = require('supertest');
const app = require('../../app');
const ShadowingLesson = require('../../models/ShadowingLesson');
const SpeakingPart2Progress = require('../../models/SpeakingPart2Progress');
const { createPremiumStudent, createAdmin, signTokenFor } = require('../factories/userFactory');

const H = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });

function createLesson() {
  return ShadowingLesson.create({
    slug: `lesson-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: 'Part 1: Hometown',
    youtubeId: 'abcdefghijk',
    category: 'ielts-part1',
    clipStart: 10, clipEnd: 30,
    segments: [
      { start: 10, end: 14, text: 'I live in a pretty big city.' },
      { start: 14, end: 19, text: 'There is an awful lot of traffic.' },
    ],
  });
}

describe('admin Shadowing — sentence edits', () => {
  test('a null / string sentence row is a 400, nothing changes', async () => {
    const admin = await createAdmin();
    const lesson = await createLesson();
    for (const segments of [[null, { text: 'x' }], ['oops', { text: 'x' }], [[1], { text: 'x' }]]) {
      const res = await request(app).put(`/api/admin/shadowing/lessons/${lesson._id}`).set(H(admin)).send({ segments });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Dữ liệu câu không hợp lệ');
    }
    const after = await ShadowingLesson.findById(lesson._id).lean();
    expect(after.segments.map((s) => s.text)).toEqual(['I live in a pretty big city.', 'There is an awful lot of traffic.']);
  });

  test('a normal edit still saves the wording', async () => {
    const admin = await createAdmin();
    const lesson = await createLesson();
    const res = await request(app).put(`/api/admin/shadowing/lessons/${lesson._id}`).set(H(admin))
      .send({ segments: [{ text: 'I live in a big city.', vi: 'Tôi sống ở thành phố lớn.' }, { text: 'There is a lot of traffic.' }] });
    expect(res.status).toBe(200);
    expect(res.body.lesson.segments[0]).toMatchObject({ text: 'I live in a big city.', vi: 'Tôi sống ở thành phố lớn.', start: 10, end: 14 });
  });
});

describe('Part 2 🎙️ Nhại upload', () => {
  test('an audio sent under the wrong field is a 400 "không đọc được", not 413 "quá dài"', async () => {
    const u = await createPremiumStudent();
    const res = await request(app).post('/api/speaking-part2/transcribe').set(H(u))
      .attach('file', Buffer.alloc(4000, 1), { filename: 'take.webm', contentType: 'audio/webm' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Không đọc được/);
  });

  test('a take over 2 MB is still "quá dài" (413)', async () => {
    const u = await createPremiumStudent();
    const res = await request(app).post('/api/speaking-part2/transcribe').set(H(u))
      .attach('audio', Buffer.alloc(2 * 1024 * 1024 + 10, 1), { filename: 'take.webm', contentType: 'audio/webm' });
    expect(res.status).toBe(413);
  });
});

test('admin Part 2 overview rows carry the username (search by tên đăng nhập)', async () => {
  const admin = await createAdmin();
  const u = await createPremiumStudent({ firstName: 'Lan', lastName: 'Nguyễn' });
  await SpeakingPart2Progress.create({ userId: u._id, storyId: 'people', read: true });
  const res = await request(app).get('/api/admin/speaking-part2/overview').set(H(admin));
  expect(res.status).toBe(200);
  const row = res.body.rows.find((r) => String(r.userId) === String(u._id));
  expect(row).toMatchObject({ name: 'Lan Nguyễn', username: u.username, storyId: 'people' });
});
