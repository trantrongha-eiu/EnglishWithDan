/**
 * Task 2 Luyện đề tuần — the rules behind /app/task2-practice
 * (student-src/src/utils/task2Practice.js).
 *
 * Golden part: fixtures/task2-practice-golden.json holds what the retired
 * static page (js/task2-practice.js, removed 2026-12-04) answered for every
 * seeded topic: the "Dịch câu" format of each sentence, its blanks and
 * options, the phrase chunks, the fixed vocab quiz, the conclusion checklist,
 * the guide helpers and the translate gate. Students' saved progress and the
 * class's shared quizzes depend on these staying the same; if a rule changes
 * on purpose, regenerate the hash in the fixture in the same commit.
 *
 * The rest are the old page's rule tests (task2-practice-{conclusion,formats,
 * order}.test.js, task2-translate-gate.test.js), now run on the React utils.
 * Their screens are covered by e2e/student-app-task2practice.spec.js.
 */
'use strict';

const path = require('path');
const { loadEsm, ROOT } = require('./helpers/esm');
const { sha256 } = require('./helpers/canonical');
const GOLD = require('./fixtures/task2-practice-golden.json');

const { topics: SEED } = require(path.join(ROOT, 'backend', 'scripts', 'seedTask2Exercises.js'));
const GUIDES = require(path.join(ROOT, 'backend', 'scripts', 'data', 'task2', 'typeGuides.js'));

let t2;
beforeAll(() => {
  t2 = loadEsm('student-src/src/utils/task2Practice.js', { apiFetch: () => Promise.reject(new Error('offline')) });
});

// Same shape the server sends for a topic's practice run
function questionsOf(t) {
  return (t.questions || []).filter((q) => q.isActive !== false).map((q) => {
    const { correctAnswer, modelAnswer, ...rest } = q;
    if (['translation', 'paraphrase'].includes(q.type) && (correctAnswer || modelAnswer)) rest.translationAnswer = correctAnswer || modelAnswer;
    return rest;
  });
}

describe('every seeded topic is drilled exactly as before (golden)', () => {
  test('the fixture covers every seeded topic', () => {
    expect(GOLD.topics.map((t) => t.name)).toEqual(SEED.map((t) => t.topicName));
  });

  it.each(SEED.map((t, i) => [i, t.topicName]))('topic %i — %s', (i) => {
    const t = { ...SEED[i], _id: 'topic' + i };
    const qs = questionsOf(t);
    const pool = t2.assignDrillModes(qs, t.vocabularyList);
    const got = {
      pool,
      questions: qs.map((q) => ({
        mode: [q._mode, q._key === undefined ? null : q._key],
        drillMode: t2.drillMode(q),
        gfBlanks: t2.gfBlanks(q),
        gfOptions: q._mode === 'mcq' && q._key ? t2.gfOptions(q, pool) : null,
        ordChunks: q.translationAnswer ? t2.ordChunks(q.translationAnswer) : null,
        wbwTokenize: q.translationAnswer ? t2.wbwTokenize(q.translationAnswer) : null,
        sentenceParts: t2.sentenceParts(q.questionText),
        sentencePartsFull: t2.sentenceParts(q.questionText, true),
      })),
      vocabQuiz: t2.buildVocabQuiz(t.vocabularyList, t._id),
      vquizPossible: t2.vquizPossible(t.vocabularyList),
      markedExamples: t.vocabularyList.map((v) => {
        const p = t2.termSplit(v.example || '', v.term);
        return p ? `${p[0]}<mark class="t2-key">${p[1]}</mark>${p[2]}` : (v.example || '');
      }),
      conclAsksOpinion: t2.conclAsksOpinion(t),
    };
    expect(sha256(got)).toBe(GOLD.topics[i].sha256);
  });

  it.each(GOLD.conclusion.map((c) => [c.text, c]))('conclusion checklist: %s', (text, c) => {
    expect(t2.conclChecks(text, { essayType: 'agree_disagree', prompt: 'To what extent do you agree?' })).toEqual(c.agree);
    expect(t2.conclChecks(text, { essayType: 'cause_solution', prompt: '' })).toEqual(c.causeSolution);
  });

  it.each(GUIDES.map((g, i) => [g.typeId, g, GOLD.guides[i]]))('guided writing: %s', (id, g, want) => {
    expect(want.typeId).toBe(id);
    expect(t2.perBodyChains(g.outline?.perBody)).toEqual(want.chains);
    const body1 = g.modelEssay?.sections?.[1];
    if (body1) {
      const html = t2.roleSentences(body1.text).map((s) => `<span class="t2-role r-${s.role}"><sup class="t2-role-n">${t2.ROLE_NUM[s.role]}</sup>${s.text}</span> `).join('');
      expect(html).toBe(want.body1Html);
    }
  });

  it.each(GOLD.gate.map((g) => [g.total, g.right, g]))('translate gate: %i sentences, %i right', (total, right, g) => {
    const sentences = Array.from({ length: total }, (_, i) => ({ questionId: 'q' + i, en: 'x', isCorrect: i < right }));
    const lesson = { topicId: 't', status: 'ready', sentences, legacyPassed: g.legacy };
    expect(t2.translateProgress(lesson)).toEqual(g.progress);
    expect(t2.translateGateMessage(lesson)).toBe(g.message);
  });
});

// ── step ③ "Tự viết kết bài" ─────────────────────────────────────────────
const TOPIC_CS = { _id: 't1', essayType: 'cause_solution', prompt: 'What are the causes of this issue, and what solutions can be implemented?' };

describe('conclusion: conditional sentences', () => {
  test.each([
    ['If governments invest in counselling, stress levels will fall.', [1]],
    ['Unless action is taken, the problem can only get worse.', [1]],
    ['If more people were aware of the risks, they would change their habits.', [2]],
    ['Were schools to teach coping skills, students could manage stress better.', [2]],
    ['If they had acted earlier, it would have been avoided.', []],
    ['Stress is rising because of work pressure.', []],
  ])('%s → %j', (s, types) => {
    expect([...t2.conditionalTypes(s)].sort()).toEqual(types);
  });
});

describe('conclusion: asks for an opinion', () => {
  test('opinion essay types always ask', () => {
    expect(t2.conclAsksOpinion({ essayType: 'agree_disagree', prompt: '' })).toBe(true);
    expect(t2.conclAsksOpinion({ essayType: 'discuss_both_views', prompt: '' })).toBe(true);
  });
  test('other types only when the prompt asks', () => {
    expect(t2.conclAsksOpinion(TOPIC_CS)).toBe(false);
    expect(t2.conclAsksOpinion({ essayType: 'advantages_disadvantages', prompt: 'Do the advantages outweigh the disadvantages?' })).toBe(true);
  });
});

describe('conclusion: checklist', () => {
  test('a good conclusion ticks start, length and the conditional bonus', () => {
    const text = 'In conclusion, work pressure and social media are the main causes of rising stress. However, if schools and employers provide accessible counselling, public mental well-being will improve significantly over time.';
    const checks = t2.conclChecks(text, TOPIC_CS);
    expect(checks.map((c) => c.ok)).toEqual([true, true, true]);
    expect(checks[2].label).toBe('Câu điều kiện loại 1');
  });
  test('an opinion check is added when the prompt asks for a view', () => {
    const checks = t2.conclChecks('To sum up, it is good.', { essayType: 'agree_disagree', prompt: '' });
    expect(checks.map((c) => c.label)).toContain('Nêu ý kiến của bạn');
    expect(checks.find((c) => c.label === 'Nêu ý kiến của bạn').ok).toBe(false);
  });
  test('the conclusion question is written freely, never ordered', () => {
    expect(t2.drillMode({ type: 'short_writing', translationAnswer: 'SECRET MODEL' })).toBe('write');
  });
});

// ── "Dịch câu" formats ───────────────────────────────────────────────────
const tr = (i, kw, en, extra = {}) => ({
  _id: 'q' + i, questionId: 'q' + i, type: 'translation', orderIndex: i,
  questionText: `Dịch sang tiếng Anh (dùng từ "${kw}"):\n\n"câu ${i}"`,
  translationAnswer: en, ...extra,
});
const VOCAB = [{ term: 'distance education' }, { term: 'blended learning' }, { term: 'virtual classroom' }, { term: 'keep pace with' }];
function topicQuestions() {
  return [
    tr(1, 'online learning', 'Many universities now offer online learning courses.'),
    tr(2, 'flexible schedule', 'Online study provides a flexible schedule for working adults.'),
    tr(3, 'face-to-face interaction', 'Students may miss face-to-face interaction with their teachers.'),
    tr(4, 'learning outcomes', 'Some studies suggest that learning outcomes tend to be lower.'),
    tr(5, 'digital literacy', 'Students need strong digital literacy skills today.'),
    { _id: 'q6', questionId: 'q6', type: 'translation', orderIndex: 6, questionText: 'Dịch câu VÍ DỤ:\n\n"ví dụ"',
      translationAnswer: 'For example, UNESCO reported that at the peak of the pandemic school closures affected more than one and a half billion students around the world.' },
    { _id: 'q7', questionId: 'q7', type: 'short_writing', orderIndex: 7, questionText: 'Viết kết bài', translationAnswer: 'In conclusion, it helps.' },
    { _id: 'q8', questionId: 'q8', type: 'fill_blank', orderIndex: 8, questionText: 'Fill', correctAnswer: 'x' },
  ];
}

describe('assignDrillModes', () => {
  test('cycles mcq → gap → listen → type; long sentences are ordered; short_writing is written freely; other types untouched', () => {
    const qs = topicQuestions();
    t2.assignDrillModes(qs, VOCAB);
    expect(qs.map((q) => t2.drillMode(q))).toEqual(['mcq', 'gap', 'listen', 'type', 'mcq', 'order', 'write', null]);
    expect(qs[0]._key.text).toBe('online learning');
  });

  test('the key phrase is found through plural / -ed / -ing endings', () => {
    const q = tr(1, 'interactive platform', 'Interactive platforms such as Zoom make online classes more effective.');
    t2.assignDrillModes([q]);
    expect(q._key).toMatchObject({ start: 0, text: 'Interactive platforms' });
  });

  test('a sentence without a key phrase is listened to or typed, never mcq/gap', () => {
    const q = { _id: 'a', type: 'translation', orderIndex: 1, questionText: 'Dịch:\n\n"x"', translationAnswer: 'Governments should invest more money in public transport systems.' };
    t2.assignDrillModes([q]);
    expect(q._mode).toBe('listen');
    const blanks = t2.gfBlanks(q);
    expect(blanks.length).toBeGreaterThan(0);
    expect(blanks.length).toBeLessThanOrEqual(3);
  });

  test('listen blanks include the key phrase, at most 3, none touching another or the first word', () => {
    const q = tr(3, 'face-to-face interaction', 'Students may miss face-to-face interaction with their teachers and classmates.');
    t2.assignDrillModes([q]);
    q._mode = 'listen';
    const b = t2.gfBlanks(q);
    expect(b.map((x) => x.text)).toContain('face-to-face interaction');
    expect(b.length).toBeLessThanOrEqual(3);
    b.forEach((x) => expect(x.start).toBeGreaterThan(0));
    for (let i = 1; i < b.length; i++) expect(b[i].start).toBeGreaterThan(b[i - 1].end + 1);
  });

  test('a gap shows a first-letter hint', () => {
    expect(t2.gfHint('flexible schedule')).toBe('f_______ s_______');
    expect(t2.gfNorm('Flexible  Schedule!')).toBe(t2.gfNorm('flexible schedule'));
  });

  test('mcq: 4 options, the same for every student, one right, no preposition-ending fragments', () => {
    const qs = topicQuestions();
    const pool = t2.assignDrillModes(qs, VOCAB);
    const q = qs[0];
    expect(q._mode).toBe('mcq');
    const a = t2.gfOptions(q, pool).map((o) => o.text);
    expect(t2.gfOptions(q, pool).map((o) => o.text)).toEqual(a);
    expect(a).toHaveLength(4);
    expect(t2.gfOptions(q, pool).filter((o) => o.ok)).toHaveLength(1);
    expect(a).not.toContain('keep pace with');
  });
});

describe('ordChunks', () => {
  const MODEL = 'In conclusion, while online learning offers flexibility and access to a wide range of courses, it cannot fully replace the interaction and motivation that traditional classrooms provide.';
  test('splits the model into short phrases that join back to it exactly', () => {
    const chunks = t2.ordChunks(MODEL);
    expect(chunks[0]).toBe('In conclusion,');
    expect(chunks.join(' ')).toBe(MODEL);
    expect(chunks.length).toBeGreaterThanOrEqual(5);
    chunks.forEach((c) => expect(c.split(' ').length).toBeLessThanOrEqual(10));
  });

  test('never splits "such | as" or ends a phrase on an article', () => {
    const text = 'In conclusion, although online learning has drawbacks such as a lack of face-to-face interaction and a need for strong self-discipline, its benefits outweigh the disadvantages.';
    const chunks = t2.ordChunks(text);
    expect(chunks.join(' ')).toBe(text);
    chunks.forEach((c) => {
      expect(c).not.toMatch(/\bsuch$/);
      expect(c).not.toMatch(/\b(a|an|the)$/i);
    });
  });
});

describe('guided writing colours', () => {
  test('sentences are tagged Ý chính → Giải thích → Kết quả → Ví dụ', () => {
    const roles = t2.roleSentences('One major advantage is speed. This is mainly because trains are fast. As a result, people save time. For example, the Tokyo line is quick.').map((s) => s.role);
    expect(roles).toEqual(['main', 'why', 'result', 'ex']);
  });
});

// ── the 70% translate gate before writing ────────────────────────────────
function lessonOf(n, correct, wrong = 0) {
  const sentences = Array.from({ length: n }, (_, i) => ({
    questionId: 'q' + i,
    en: i < correct + wrong ? 'my answer' : '',
    isCorrect: i < correct ? true : i < correct + wrong ? false : null,
  }));
  return { topicId: 'T1', status: 'ready', sentences, sections: t2.emptySections(), submittedAt: null };
}

describe('translateProgress', () => {
  test('below 70% correct keeps writing locked and says how many more are needed', () => {
    const l = lessonOf(10, 6, 4);
    expect(t2.translateProgress(l)).toMatchObject({ total: 10, translated: 10, correct: 6, pct: 60, passed: false, need: 1 });
    expect(t2.translateGateMessage(l)).toContain('6/10');
  });
  test('exactly 70% correct unlocks writing', () => {
    expect(t2.translateProgress(lessonOf(10, 7, 3)).passed).toBe(true);
  });
  test('70% is rounded up to whole sentences (7 sentences → 5 correct needed)', () => {
    expect(t2.translateProgress(lessonOf(7, 4)).need).toBe(1);
    expect(t2.translateProgress(lessonOf(7, 5)).passed).toBe(true);
  });
  test('nothing is decided while the lesson is still loading', () => {
    expect(t2.translateProgress({ ...lessonOf(10, 10), status: 'loading' })).toBeNull();
  });
  test('a lesson with no translate sentences is not gated', () => {
    expect(t2.translateProgress(lessonOf(0, 0)).passed).toBe(true);
  });
  test('legacyPassed keeps writing open even with the new set unfinished', () => {
    const l = { topicId: 't1', status: 'ready', sections: {}, legacyPassed: true, sentences: [{ questionId: 'a', en: '' }, { questionId: 'b', en: '' }] };
    expect(t2.translateProgress(l)).toMatchObject({ passed: true, need: 0, legacy: true });
    l.legacyPassed = false;
    expect(t2.translateProgress(l)).toMatchObject({ passed: false, need: 2 });
  });
});

// ── vocab examples: the collocation is marked as the sentence writes it ──
describe('termSplit marks inflected / stretched collocations (display only)', () => {
  test.each([
    ['anxiety disorder', 'Anxiety disorders have become common.', 'Anxiety disorders'],
    ['erode traditional values', 'Mobile culture is eroding traditional family values.', 'eroding traditional family values'],
    ['set realistic goals', 'Setting realistic goals helps.', 'Setting realistic goals'],
    ['public library', 'Fund free local public libraries.', 'public libraries'],
    ['public services', 'Libraries are an essential public service.', 'public service'],
    ['work–life balance', 'It promotes a healthier work-life balance.', 'work-life balance'],
    ["recharge one's batteries", 'Time to recharge their batteries.', 'recharge their batteries'],
    ['put the nation on the map', 'Success can put a small nation on the map.', 'put a small nation on the map'],
    ['GDP (gross domestic product)', 'GDP is a common measure.', 'GDP'],
  ])('%s', (term, text, marked) => {
    expect(t2.termSplit(text, term)[1]).toBe(marked);
  });
  test('an exact match still wins, and an absent term stays unmarked', () => {
    expect(t2.termSplit('Social isolation can worsen health.', 'social isolation')).toEqual(['', 'Social isolation', ' can worsen health.']);
    expect(t2.termSplit('Students tend to procrastinate.', 'procrastination')).toBeNull();
  });
});
