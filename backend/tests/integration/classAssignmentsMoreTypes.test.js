// Homework types added so every section of the student site can be assigned:
// "opened = done" (Tips lessons, Vocab/Paraphrase units; shadowing until 2026-12-06) and
// the score-based Task 2 Templates / writing practice / Task 1 practice skill.
const request = require('supertest');
const app = require('../../app');
const { createPremiumStudent, createTeacher, signTokenFor } = require('../factories/userFactory');
const { createClassGroup, enrollStudent } = require('../factories/classFactory');
const ShadowingLesson = require('../../models/ShadowingLesson');
const ListeningTip = require('../../models/ListeningTip');
const VocabUnit = require('../../models/VocabUnit');
const Task2Template = require('../../models/Task2Template');
const Task2TemplateAttempt = require('../../models/Task2TemplateAttempt');
const Task2TemplateProgress = require('../../models/Task2TemplateProgress');
const WPTopic = require('../../models/WPTopic');
const WritingPracticeAttempt = require('../../models/WritingPracticeAttempt');
const Task1Attempt = require('../../models/Task1Attempt');
const rcs = require('../../services/resourceCompletionService');

const authH = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
// Views are recorded fire-and-forget: poll (a fixed 50 ms wait flaked on CI)
async function eventually(read, ok, ms = 3000) {
  const end = Date.now() + ms;
  let v = await read();
  while (!ok(v) && Date.now() < end) {
    await new Promise((res) => setTimeout(res, 25));
    v = await read();
  }
  return v;
}

async function setup() {
  const t = await createTeacher();
  const s = await createPremiumStudent();
  const cls = await createClassGroup({ teacher: t });
  await enrollStudent(cls, s);
  return { t, s, cls };
}

async function assign(t, cls, resources) {
  const res = await request(app).post(`/api/classes/${cls._id}/assignments`).set(authH(t))
    .send({ title: 'HW', resources });
  expect(res.status).toBe(201);
  return res.body.assignment;
}

async function itemOf(s, asgId) {
  const mine = await request(app).get('/api/assignments/mine').set(authH(s));
  return mine.body.assignments.find((a) => a._id === String(asgId)).resources[0];
}

// Shadowing (Video) — owner 2026-12-06: ticks at a Shadowing score >= 70% of
// the whole lesson; opening it no longer counts (tests/integration/shadowingHomework.test.js).
test('shadowing: catalog lists the video with its chủ đề; opening alone does not tick', async () => {
  const { t, s, cls } = await setup();
  const lesson = await ShadowingLesson.create({ slug: 'sh-1', title: 'Clip 1', youtubeId: 'abc', category: 'ielts-part1', clipStart: 0, clipEnd: 30,
    segments: [{ start: 0, end: 3, text: 'I live in a big city.' }] });
  const cat = await request(app).get('/api/classes/resources/catalog?type=shadowing').set(authH(t));
  expect(cat.body.items.find((i) => i.label === 'Clip 1')).toMatchObject({ category: 'ielts-part1', resourceCode: 'sh-1' });

  const asg = await assign(t, cls, [{ kind: 'internal', resourceType: 'shadowing', resourceId: lesson._id }]);
  expect((await request(app).get('/api/shadowing/lessons/sh-1').set(authH(s))).status).toBe(200);
  await new Promise((r) => setTimeout(r, 150)); // the view is recorded fire-and-forget
  const item = await itemOf(s, asg._id);
  expect(item.resourceCode).toBe('sh-1');
  expect(item.completed).toBe(false);
});

test('tips + vocab unit: the page beacon / unit open ticks them; bogus ids are refused', async () => {
  const { t, s, cls } = await setup();
  const tip = await ListeningTip.create({ category: 'Nền tảng', lessonKey: 'kw', title: 'Keywords', blocks: [] });
  const unit = await VocabUnit.create({ unitNumber: 901, title: 'Travel', words: [] });
  const asg = await assign(t, cls, [
    { kind: 'internal', resourceType: 'listening_tip', resourceId: tip._id },
    { kind: 'internal', resourceType: 'vocab_unit', resourceId: unit._id },
  ]);
  const bad = await request(app).post('/api/assignments/viewed').set(authH(s)).send({ resourceType: 'listening_tip', resourceId: unit._id });
  expect(bad.status).toBe(404);
  expect((await request(app).post('/api/assignments/viewed').set(authH(s)).send({ resourceType: 'listening_tip', resourceId: tip._id })).status).toBe(200);
  expect((await request(app).get('/api/vocab/unit/901').set(authH(s))).status).toBe(200);
  const rowOf = async () => (await request(app).get('/api/assignments/mine').set(authH(s))).body.assignments.find((a) => a._id === String(asg._id));
  const row = await eventually(rowOf, (rw) => rw.resources.every((x) => x.completed));
  expect(row.resources.map((r) => r.completed)).toEqual([true, true]);
  expect(row.resources[0].resourceCode).toBe('kw||Nền tảng');
  expect(row.status).toBe('completed');
});

test('task2_template catalog: Band 6+ and Band 7+ are separate items, filterable by level', async () => {
  const { t } = await setup();
  await Task2Template.create([
    { typeId: 'type01', level: 'band6', label: 'Type 01', sub: 'x', name: 'Adv', orderIndex: 0, sections: [] },
    { typeId: 'type01', level: 'band7', label: 'Type 01', sub: 'x', name: 'Adv', orderIndex: 0, sections: [] },
  ]);
  const all = await request(app).get('/api/classes/resources/catalog?type=task2_template').set(authH(t));
  expect(all.body.items.map((i) => i.label).sort()).toEqual(['Type 01 – Adv (Band 6+)', 'Type 01 – Adv (Band 7+)']);
  const b6 = await request(app).get('/api/classes/resources/catalog?type=task2_template&level=band6').set(authH(t));
  expect(b6.body.items.map((i) => [i.label, i.resourceCode])).toEqual([['Type 01 – Adv (Band 6+)', 'type01||band6']]);
  const b7 = await request(app).get('/api/classes/resources/catalog?type=task2_template&level=band7').set(authH(t));
  expect(b7.body.items.map((i) => i.resourceCode)).toEqual(['type01||band7']);
});

test('task2_template (legacy modes): one old-mode run with >= 70% of ALL the items still counts', async () => {
  const { t, s, cls } = await setup();
  const items = Array.from({ length: 10 }, (_, i) => ({ en: `s${i}` }));
  const tpl = await Task2Template.create({ typeId: 'type01', level: 'band7', label: 'Type 01', sub: 'x', name: 'Opinion', sections: [{ title: 'Intro', items }] });
  const asg = await assign(t, cls, [{ kind: 'internal', resourceType: 'task2_template', resourceId: tpl._id }]);
  // exam run with only 3 attempted items, all right → 3/10, not done
  await Task2TemplateAttempt.create({ userId: s._id, templateType: 'type01', level: 'band7', totalItems: 3, correctItems: 3, isExam: true });
  // other level doesn't count
  await Task2TemplateAttempt.create({ userId: s._id, templateType: 'type01', level: 'band6', totalItems: 10, correctItems: 10 });
  expect((await itemOf(s, asg._id)).completed).toBe(false);
  await Task2TemplateAttempt.create({ userId: s._id, templateType: 'type01', level: 'band7', totalItems: 10, correctItems: 7, mode: 'translation' });
  expect((await itemOf(s, asg._id)).completed).toBe(true);
});

test('task2_template (practice path): all 5 steps done AND a whole-template recall >= 70% since assigned', async () => {
  const { t, s, cls } = await setup();
  const items = Array.from({ length: 10 }, (_, i) => ({ en: `s${i}` }));
  const tpl = await Task2Template.create({ typeId: 'type02', level: 'band6', label: 'Type 02', sub: 'x', name: 'Discuss', sections: [{ title: 'Intro', items }] });
  // A passing run BEFORE the assignment doesn't count.
  await Task2TemplateAttempt.create({ userId: s._id, templateType: 'type02', level: 'band6', totalItems: 10, correctItems: 10, mode: 'path', createdAt: new Date(Date.now() - 60000) });
  const asg = await assign(t, cls, [{ kind: 'internal', resourceType: 'task2_template', resourceId: tpl._id }]);

  // 70% memorised, but the path isn't finished yet (step ⑤ missing) → not done.
  const now = new Date();
  await Task2TemplateProgress.create({ userId: s._id, level: 'band6', typeId: 'type02',
    steps: { warmup: now, read: now, drill: now, assemble: now } });
  await Task2TemplateAttempt.create({ userId: s._id, templateType: 'type02', level: 'band6', totalItems: 10, correctItems: 7, mode: 'path' });
  expect((await itemOf(s, asg._id)).completed).toBe(false);

  // A quick review with every answer right is only a few sentences → never enough.
  await Task2TemplateProgress.updateOne({ userId: s._id, level: 'band6', typeId: 'type02' }, { $set: { 'steps.apply': new Date() } });
  await Task2TemplateAttempt.deleteMany({ userId: s._id, mode: 'path', correctItems: 7 });
  await Task2TemplateAttempt.create({ userId: s._id, templateType: 'type02', level: 'band6', totalItems: 6, correctItems: 6, mode: 'review' });
  expect((await itemOf(s, asg._id)).completed).toBe(false);

  // Below 70% of the sentences → not done; a mock test submitted early is
  // measured against the whole template.
  await Task2TemplateAttempt.create({ userId: s._id, templateType: 'type02', level: 'band6', totalItems: 10, correctItems: 6, mode: 'path' });
  await Task2TemplateAttempt.create({ userId: s._id, templateType: 'type02', level: 'band6', totalItems: 10, correctItems: 5, mode: 'path', isExam: true });
  expect((await itemOf(s, asg._id)).completed).toBe(false);

  // Path finished + 7/10 memorised → done.
  await Task2TemplateAttempt.create({ userId: s._id, templateType: 'type02', level: 'band6', totalItems: 10, correctItems: 7, mode: 'path', isExam: true });
  const item = await itemOf(s, asg._id);
  expect(item.completed).toBe(true);
  expect(item.resourceCode).toBe('type02||band6');
});

test('writing_practice / task1_skill: >= 10 answers since assigned, >= 70% correct', async () => {
  const { t, s, cls } = await setup();
  const topic = await WPTopic.create({ key: 'travel-x', title: 'Travel', titleVi: 'Du lịch' });
  const skill = rcs.REGISTRY.task1_skill.catalog.static.find((x) => x.code === 'overview');
  const asg = await assign(t, cls, [
    { kind: 'internal', resourceType: 'writing_practice', resourceId: topic._id },
    { kind: 'internal', resourceType: 'task1_skill', resourceId: skill._id },
  ]);
  await WritingPracticeAttempt.create({ studentId: s._id, level: 'beginner', topic: 'travel-x', totalItems: 6, correctItems: 6 });
  for (let i = 0; i < 9; i++) {
    await Task1Attempt.create({ userId: s._id, exerciseId: skill._id, userAnswer: 'x', isCorrect: i < 7, skillType: 'overview' });
  }
  let row = (await request(app).get('/api/assignments/mine').set(authH(s))).body.assignments.find((a) => a._id === String(asg._id));
  expect(row.resources.map((r) => r.completed)).toEqual([false, false]); // 6 and 9 answers — too few
  await WritingPracticeAttempt.create({ studentId: s._id, level: 'beginner', topic: 'travel-x', totalItems: 4, correctItems: 2 });
  await Task1Attempt.create({ userId: s._id, exerciseId: skill._id, userAnswer: 'x', isCorrect: true, skillType: 'overview' });
  row = (await request(app).get('/api/assignments/mine').set(authH(s))).body.assignments.find((a) => a._id === String(asg._id));
  expect(row.resources.map((r) => r.completed)).toEqual([true, true]); // 8/10 and 8/10
  expect(row.resources[1].resourceCode).toBe('overview');
});

test('task1_grammar_set2: every Bộ 2 exercise of the skill answered since assigned AND >= 70% correct', async () => {
  const { createTask1Exercise } = require('../factories/contentFactory');
  const { t, s, cls } = await setup();
  const set2 = [];
  for (let i = 0; i < 3; i++) set2.push(await createTask1Exercise({ skillType: 'comparison', orderIndex: 201 + i, extra: { tags: ['set2'] } }));
  const old = await createTask1Exercise({ skillType: 'comparison', orderIndex: 5 }); // not Bộ 2
  const other = await createTask1Exercise({ skillType: 'overview', orderIndex: 230, extra: { tags: ['set2'] } });
  const row = (code) => rcs.REGISTRY.task1_grammar_set2.catalog.static.find((x) => x.code === code);
  const asg = await assign(t, cls, [
    { kind: 'internal', resourceType: 'task1_grammar_set2', resourceId: row('comparison')._id },
    { kind: 'internal', resourceType: 'task1_grammar_set2', resourceId: row('all')._id },
  ]);
  const answer = (ex, ok) => Task1Attempt.create({ userId: s._id, exerciseId: ex._id, userAnswer: 'x', isCorrect: ok, skillType: ex.skillType });
  const done = async () => (await request(app).get('/api/assignments/mine').set(authH(s))).body.assignments
    .find((a) => a._id === String(asg._id)).resources.map((r) => r.completed);

  // Old-bank answers don't count; 2 of 3 Bộ 2 comparison exercises — not all answered yet.
  for (let i = 0; i < 5; i++) await answer(old, true);
  await answer(set2[0], true); await answer(set2[1], true);
  expect(await done()).toEqual([false, false]);

  // All 3 answered, but the latest answer of set2[2] is wrong → 2/3 = 67%, not passed.
  await answer(set2[2], true); await answer(set2[2], false);
  expect(await done()).toEqual([false, false]);

  // Redoing it right → 3/3 on latest answers → comparison passes, even though
  // re-tries make the all-answers ratio lower; the whole-set row still needs the overview one.
  // (all answers: 5/9 = 56% — the old rule failed this)
  for (let i = 0; i < 3; i++) await answer(set2[0], false);
  await answer(set2[0], true);
  await answer(set2[2], true);
  expect(await done()).toEqual([true, false]);
  await answer(other, true);
  expect(await done()).toEqual([true, true]);

  const mine = (await request(app).get('/api/assignments/mine').set(authH(s))).body.assignments.find((a) => a._id === String(asg._id));
  expect(mine.resources.map((r) => r.resourceCode)).toEqual(['comparison', 'all']);
});

test('task1 practice API: tag=set2 lists only Bộ 2 exercises; meta has Bộ 2 counts', async () => {
  const { createTask1Exercise } = require('../factories/contentFactory');
  const s = await createPremiumStudent();
  await createTask1Exercise({ skillType: 'comparison', orderIndex: 201, extra: { tags: ['set2'] } });
  await createTask1Exercise({ skillType: 'comparison', orderIndex: 3 });
  const list = await request(app).get('/api/task1/exercises?skillType=comparison&tag=set2').set(authH(s));
  expect(list.body.exercises).toHaveLength(1);
  const all = await request(app).get('/api/task1/exercises?skillType=comparison').set(authH(s));
  expect(all.body.exercises).toHaveLength(2);
  const meta = await request(app).get('/api/task1/meta');
  expect(meta.body.setCounts.set2).toMatchObject({ _total: 1, comparison: 1 });
});

test('task1_grammar: every Bộ 1 + Bộ 2 exercise of the skill answered since assigned AND >= 70% correct', async () => {
  const { createTask1Exercise } = require('../factories/contentFactory');
  const { t, s, cls } = await setup();
  const old = await createTask1Exercise({ skillType: 'comparison', orderIndex: 1 });
  const newer = await createTask1Exercise({ skillType: 'comparison', orderIndex: 201, extra: { tags: ['set2'] } });
  const other = await createTask1Exercise({ skillType: 'overview', orderIndex: 2 });
  const row = (code) => rcs.REGISTRY.task1_grammar.catalog.static.find((x) => x.code === code);
  const asg = await assign(t, cls, [
    { kind: 'internal', resourceType: 'task1_grammar', resourceId: row('comparison')._id },
    { kind: 'internal', resourceType: 'task1_grammar', resourceId: row('all')._id },
  ]);
  const answer = (ex, ok) => Task1Attempt.create({ userId: s._id, exerciseId: ex._id, userAnswer: 'x', isCorrect: ok, skillType: ex.skillType });
  const done = async () => (await request(app).get('/api/assignments/mine').set(authH(s))).body.assignments
    .find((a) => a._id === String(asg._id)).resources.map((r) => r.completed);

  // Only the Bộ 1 one answered — the Bộ 2 one is part of the row too.
  await answer(old, true);
  expect(await done()).toEqual([false, false]);
  await answer(newer, true);
  expect(await done()).toEqual([true, false]);
  await answer(other, true);
  expect(await done()).toEqual([true, true]);
  const mine = (await request(app).get('/api/assignments/mine').set(authH(s))).body.assignments.find((a) => a._id === String(asg._id));
  expect(mine.resources.map((r) => r.resourceCode)).toEqual(['comparison', 'all']);
});

test('grammar: a lesson homework ticks only once one attempt reaches 70% (60% does not)', async () => {
  const { createEssentialGrammarLesson } = require('../factories/contentFactory');
  const { t, s, cls } = await setup();
  const questions = Array.from({ length: 10 }, (_, i) => ({ question: `Q${i}`, options: ['a', 'b'], answerIndex: 0, explanation: '' }));
  const lesson = await createEssentialGrammarLesson({ title: 'Present Simple', blocks: [{ type: 'quiz', data: { questions } }] });
  const asg = await assign(t, cls, [{ kind: 'internal', resourceType: 'grammar', resourceId: lesson._id }]);
  const submit = (nRight) => request(app)
    .post(`/api/essential-grammar/${lesson._id}/attempt`).set(authH(s))
    .send({ answers: questions.map((_, i) => ({ ref: `q:0:${i}`, chosen: i < nRight ? 0 : 1 })) });

  expect((await submit(6)).status).toBe(200);
  expect((await itemOf(s, asg._id)).completed).toBe(false);

  expect((await submit(7)).status).toBe(200);
  expect((await itemOf(s, asg._id)).completed).toBe(true);

  // Both submissions are kept in the student's own history.
  const hist = await request(app).get(`/api/essential-grammar/${lesson._id}/attempt/history`).set(authH(s));
  expect(hist.body.history.map((h) => h.score)).toEqual([70, 60]);
});

test('grammar: answers are graded server-side — every question must be answered AND ≥ 70%', async () => {
  const { createEssentialGrammarLesson } = require('../factories/contentFactory');
  const { t, s, cls } = await setup();
  const questions = Array.from({ length: 10 }, (_, i) => ({ question: `Q${i}`, options: ['a', 'b'], answerIndex: 0, explanation: '' }));
  const lesson = await createEssentialGrammarLesson({ blocks: [{ type: 'quiz', data: { questions } }] });
  const asg = await assign(t, cls, [{ kind: 'internal', resourceType: 'grammar', resourceId: lesson._id }]);
  // nRight correct picks, the rest wrong, the last `blank` left out.
  const submit = (nRight, blank = 0) => request(app)
    .post(`/api/essential-grammar/${lesson._id}/attempt`).set(authH(s))
    .send({ answers: questions.slice(0, 10 - blank).map((_, i) => ({ ref: `q:0:${i}`, chosen: i < nRight ? 0 : 1 })), correctCount: 10, totalCount: 10 });

  expect((await submit(8, 2)).status).toBe(200); // 80% but 2 blanks — not finished
  let item = await itemOf(s, asg._id);
  expect(item.completed).toBe(false);

  expect((await submit(6)).status).toBe(200); // all answered, 60% (client's 10/10 claim ignored)
  expect((await itemOf(s, asg._id)).completed).toBe(false);

  expect((await submit(7)).status).toBe(200); // all answered, 70%
  item = await itemOf(s, asg._id);
  expect(item.completed).toBe(true);

  expect((await request(app).post(`/api/essential-grammar/${lesson._id}/attempt`).set(authH(s)).send({ answers: 'x' })).status).toBe(400);
});

test('grammar: the catalog lists each lesson with its group as meta (picker filter / "Chọn tất cả")', async () => {
  const { createEssentialGrammarLesson } = require('../factories/contentFactory');
  const { t } = await setup();
  await createEssentialGrammarLesson({ category: 'Writing Foundation', title: 'Structure 2' });
  const res = await request(app).get('/api/classes/resources/catalog?type=grammar&limit=2000').set(authH(t));
  expect(res.status).toBe(200);
  expect(res.body.items.find((i) => i.label === 'Structure 2').meta).toBe('Writing Foundation');
});
