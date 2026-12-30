'use strict';

// Regression tests for the 2026-11-16 course debug pass (T1 / T2 / Speaking):
// error_correction let a copied wrong sentence pass; sentence_writing's
// local grader could never spot targets like "their … counterparts".
const fs = require('fs');
const path = require('path');
const g = require('../../../services/wt1GradingService');

const ec = (it, a) => g.gradeObjective({ type: 'error_correction', items: [{ id: 'q', ...it }] }, { q: a }).score === 100;

describe('error_correction', () => {
  const it1 = { prompt: 'It help me relax.', answer: 'It helps me relax.' };
  test('copying the wrong sentence is wrong', () => expect(ec(it1, 'It help me relax.')).toBe(false));
  test('the fix passes, with or without the full stop / a typo elsewhere', () => {
    expect(ec(it1, 'it helps me relax')).toBe(true);
    expect(ec({ prompt: 'The number of water used in 2015 was very high.', answer: 'The amount of water used in 2015 was very high.' },
      'The amount of water used in 2015 was vey high.')).toBe(true);
  });
  test('punctuation-only fix needs the punctuation', () => {
    const it = { prompt: 'Well I usually go out with my friends.', answer: 'Well, I usually go out with my friends.' };
    expect(ec(it, 'Well I usually go out with my friends.')).toBe(false);
    expect(ec(it, 'Well, I usually go out with my friends')).toBe(true);
  });
  test('"already correct" items (key = prompt) still pass', () => {
    const s = 'Do you prefer to do your homework in your bedroom?';
    expect(ec({ prompt: s, answer: s }, s)).toBe(true);
  });
  test('a fragment accept is swapped in for errorSpan', () => {
    const it = { prompt: 'The school located in the centre of the map.', answer: 'The school was located in the centre of the map.',
      errorSpan: 'located', accept: ['was located', 'is located'] };
    expect(ec(it, 'The school is located in the centre of the map.')).toBe(true);
  });
});

// 2026-12-30: "it starts to rain" was marked right for "it started to rain"
// (0.96 similar). The Speaking courses now need the corrected words exactly.
describe('error_correction with exactMatch', () => {
  const strict = (it, a) => g.gradeObjective({ type: 'error_correction', exactMatch: true, items: [{ ...it, id: 'q' }] }, { q: a }).score === 100;
  const rain = { prompt: 'While we were waiting for the race, it was start to rain.', answer: 'While we were waiting for the race, it started to rain.' };
  test('a fix that is still wrong does not pass', () => {
    expect(strict(rain, 'While we were waiting for the race, it starts to rain.')).toBe(false);
    expect(strict({ prompt: 'In grade 9, I used to win a prize for my essay.', answer: 'In grade 9, I won a prize for my essay.' }, 'In grade 9, I win a prize for my essay.')).toBe(false);
    expect(strict(rain, rain.prompt)).toBe(false);
    expect(strict(rain, '')).toBe(false);
  });
  test('a typo in a word copied from the prompt is forgiven', () => {
    expect(strict(rain, 'while we were waitting for the race it started to rain')).toBe(true);
  });
  test('short and full forms are the same, "is" and "has" are not', () => {
    expect(strict({ prompt: 'It make from rice.', answer: 'It’s made from rice.' }, 'It is made from rice.')).toBe(true);
    const town = { prompt: 'My hometown is changed a lot.', answer: 'My hometown has changed a lot.' };
    expect(strict(town, "My hometown's changed a lot.")).toBe(true);
    expect(strict(town, 'My hometown is changed a lot.')).toBe(false);
    expect(strict({ prompt: 'If I would have stayed, I would have regretted it.', answer: 'If I had stayed, I would have regretted it.' }, "If I'd stayed, I'd have regretted it.")).toBe(true);
    expect(strict({ prompt: "My brother don't live with us.", answer: "My brother doesn't live with us." }, 'My brother does not live with us.')).toBe(true);
  });
  test('a comma between two sentences is still the mistake', () => {
    const it = { prompt: 'Many people work from home, it reduces traffic.', answer: 'Many people work from home, and it reduces traffic.', accept: ['Many people work from home. It reduces traffic.'] };
    expect(strict(it, it.prompt)).toBe(false);
    expect(strict(it, 'Many people work from home it reduces traffic')).toBe(false);
    expect(strict(it, 'Many people work from home. It reduces traffic')).toBe(true);
    expect(strict(it, 'Many people work from home; it reduces traffic.')).toBe(true);
    expect(strict(it, 'many people work from home and it reduces traffic')).toBe(true);
  });
  test('Writing books: every listed accept passes, no prompt passes', () => {
    const bad = [];
    for (const n of [1, 2, 3]) {
      const { exercises } = JSON.parse(fs.readFileSync(path.join(__dirname, `../../../scripts/data/writing${n}/exercises-all.json`), 'utf8'));
      for (const ex of exercises.filter((x) => x.type === 'error_correction' && x.exactMatch)) {
        for (const it of ex.items) {
          for (const a of [it.answer, ...(it.accept || [])]) if (!strict(it, a)) bad.push(`${ex.code} ${a}`);
          if (strict(it, it.prompt)) bad.push(`${ex.code} prompt passes: ${it.prompt}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
  test('every listed accept passes, no prompt passes (3 books)', () => {
    const bad = [];
    const more = require('../../../scripts/speakingBooks/accept');
    const used = new Set();
    for (const n of [1, 2, 3]) {
      const { exercises } = JSON.parse(fs.readFileSync(path.join(__dirname, `../../../scripts/data/speaking${n}/exercises-all.json`), 'utf8'));
      for (const ex of exercises.filter((x) => x.type === 'error_correction')) {
        if (!ex.exactMatch) bad.push(`${ex.code} exactMatch`);
        for (const it of ex.items) {
          used.add(it.prompt);
          for (const a of [it.answer, ...(it.accept || [])]) if (!strict(it, a)) bad.push(`${ex.code} ${a}`);
          if (strict(it, it.prompt)) bad.push(`${ex.code} prompt passes: ${it.prompt}`);
        }
      }
    }
    expect(bad).toEqual([]);
    expect(Object.keys(more).filter((k) => !used.has(k))).toEqual([]); // no stale key in accept.js
  });
});

describe('sentence_writing local grader', () => {
  test('targets with … / alternatives / [slots] are detected', () => {
    const ex = { rubric: { minWords: 5, mustUse: 3, targetStructures: ['their … counterparts', 'S + saw / witnessed / experienced + …', '[Số liệu] + people + V'] } };
    const r = g.gradeWritingLocal(ex, ['Teenagers spent more than their adult counterparts.', 'Sales witnessed a rise as 20 million people travelled.']);
    expect(r.score).toBe(100);
  });
  test('mustUse is capped at the number of targets', () => {
    const ex = { rubric: { minWords: 3, mustUse: 8, targetStructures: ['S + was/were + V3', 'S appeared / disappeared / remained unchanged'] } };
    expect(g.gradeWritingLocal(ex, ['The market was demolished.', 'The church remained unchanged.']).score).toBe(100);
  });
});

// Every course seed's own answer key must grade 100%, and a copied
// error_correction prompt must never pass.
describe('course seeds: answer keys', () => {
  const { sanitizeExercise } = require('../../../services/wt1Service');
  const DATA = path.join(__dirname, '../../../scripts/data');
  for (const [dir, cc] of [['writingTask1', 'IELTS-W-T1'], ['writingTask2', 'IELTS-W-T2'], ['speaking1', 'SPEAKING-1'], ['speaking2', 'SPEAKING-2'], ['speaking3', 'SPEAKING-3']]) {
    test(dir, () => {
      const bad = [];
      for (const f of fs.readdirSync(path.join(DATA, dir)).filter((x) => /^exercises-.*\.json$/.test(x))) {
        for (const ex of JSON.parse(fs.readFileSync(path.join(DATA, dir, f), 'utf8')).exercises) {
          if (!g.OBJECTIVE_TYPES.has(ex.type)) continue;
          const san = sanitizeExercise(ex, cc);
          const ans = {};
          for (const it of ex.items) {
            ans[it.id] = ex.type === 'mcq' ? it.answer
              : ex.type === 'gap_fill' ? it.blanks.map((b) => b.accept[0])
                : ex.type === 'categorize' ? it.category
                  : ex.type === 'matching' ? it.right
                    // freeWrite ships no translationAnswer — its key is the first sample
                    : ex.type === 'sentence_transform' ? (san.items.find((x) => x.id === it.id).translationAnswer || it.sampleAnswers[0])
                      : it.answer;
            if (ex.type === 'error_correction' && ec(it, it.prompt)) bad.push(`${ex.code}/${it.id} copy passes`);
          }
          if (g.gradeObjective(ex, ans).score !== 100) bad.push(`${ex.code} key < 100%`);
        }
      }
      expect(bad).toEqual([]);
    });
  }
});

describe('sentence_transform freeWrite (own sentences)', () => {
  const geminiService = require('../../../services/geminiService');
  const { sanitizeExercise } = require('../../../services/wt1Service');
  const ex = {
    code: 'X', type: 'sentence_transform', freeWrite: true, autoGrade: false,
    items: [
      { id: 'q1', free: true, prompt: 'Make your own sentence with "so that".', cue: 'so that', sampleAnswers: ['Schools should open longer so that students can study.'] },
      { id: 'q2', free: true, prompt: 'Make your own sentence with "It is … that".', cue: 'It is … that', useAny: ['it is … that'], sampleAnswers: ['It is education that matters.'] },
      { id: 'q3', prompt: 'If people do not recycle, landfills will be full.', cue: 'unless', starter: 'Unless', sampleAnswers: ['Unless people recycle, landfills will be full.'] },
    ],
  };
  afterEach(() => jest.restoreAllMocks());

  test('phraseUsed: whole words, "…" parts in order', () => {
    expect(g.phraseUsed('We left early so that we could rest.', 'so that')).toBe(true);
    expect(g.phraseUsed('It was so thatched.', 'so that')).toBe(false);
    expect(g.phraseUsed('It is money, not fame, that people want.', 'it is … that')).toBe(true);
    expect(g.phraseUsed('That is what it is.', 'it is … that')).toBe(false);
  });

  test('the model answer is not sent before checking; free flag is', () => {
    const san = sanitizeExercise(ex, 'IELTS-W-T2');
    expect(san.freeWrite).toBe(true);
    expect(san.items.every((it) => it.translationAnswer === undefined)).toBe(true);
    expect(san.items[0].free).toBe(true);
    expect(san.items[2].free).toBeUndefined();
  });

  test('own sentences always go to AI (as free), a right rewrite does not', async () => {
    const spy = jest.spyOn(geminiService, 'gradeSentenceBatch').mockImplementation(async (items) =>
      items.map((it) => ({ id: it.id, isCorrect: true, score: 100, feedbackVi: 'Tốt' })));
    const r = await g.gradeSentenceTransformBatch(ex, {
      q1: 'Cities need more buses so that people drive less.', q2: 'It is teachers that shape the future.',
      q3: 'Unless people recycle, landfills will be full.',
    });
    const sent = spy.mock.calls[0][0];
    expect(sent.map((x) => x.id)).toEqual(['q1', 'q2']);
    expect(sent.every((x) => x.free === true)).toBe(true);
    expect(r).toMatchObject({ score: 100, correctCount: 3, aiGraded: true });
  });

  test('a blank own sentence is wrong without an AI call', async () => {
    const spy = jest.spyOn(geminiService, 'gradeSentenceBatch');
    const r = await g.gradeSentenceTransformBatch(ex, { q1: '', q2: ' ', q3: 'Unless people recycle, landfills will be full.' });
    expect(spy).not.toHaveBeenCalled();
    expect(r.correctCount).toBe(1);
  });

  test('AI down: own sentences get the offline cue check', async () => {
    jest.spyOn(geminiService, 'gradeSentenceBatch').mockRejectedValue(new Error('quota'));
    const r = await g.gradeSentenceTransformBatch(ex, {
      q1: 'Cities need more buses so that people drive less.', q2: 'Teachers shape the future of every child.', q3: 'x',
    });
    expect(r.aiGraded).toBe(false);
    expect(r.items.map((x) => x.correct)).toEqual([true, false, false]);
    expect(r.items[1].explanation).toMatch(/it is … that/);
  });

  test('module 3 practice seed: 12 structures × 2 exercises × 10, every own sample passes offline', () => {
    const { exercises } = require('../../../scripts/data/writingTask2/exercises-module3-practice.json');
    expect(exercises).toHaveLength(24);
    for (const e of exercises) {
      expect(e).toMatchObject({ type: 'sentence_transform', freeWrite: true, autoGrade: false });
      expect(e.items).toHaveLength(10);
      for (const it of e.items) {
        if (it.free) expect([e.code, it.id, g.offlineFreeCheck(it, it.sampleAnswers[0]).correct]).toEqual([e.code, it.id, true]);
        else for (const s of it.sampleAnswers) expect(s.toLowerCase().startsWith(it.starter.toLowerCase())).toBe(true);
      }
    }
  });
});
