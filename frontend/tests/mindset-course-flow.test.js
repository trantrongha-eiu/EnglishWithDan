'use strict';

// A Mindset lesson in book order (student-src/src/pages/course/mindset.js,
// was js/mindset-course.js; debug pass 2026-11-16): Reading/Listening tests
// slotted between the exercises, each book picture next to the exercise that
// uses it, and "Bài tiếp theo" going to the test that comes next in the book
// instead of skipping it.
const { loadEsm } = require('./helpers/esm');

const { vocabSaver } = loadEsm('student-src/src/pages/course/vocabSave.js');
const { mindsetOverride } = loadEsm('student-src/src/pages/course/mindset.js', { hReplace() {}, goHref() {}, vocabSaver });

function loadCfg() {
  return mindsetOverride('1')({});
}

const exercises = [
  { code: 'M1-U01-L2-E01', title: 'Finding information (Ex. 4)' },
  { code: 'M1-U01-L2-E02', title: 'Identifying the key words (Ex. 5)' },
  { code: 'M1-U01-L2-E03', title: 'Scanning a text (Ex. 6)' },
  { code: 'M1-U01-L2-E04', title: 'Correct the answers (Ex. 8)' },
];
const reading = (title, step, result) => ({ kind: 'reading', title, step, url: '/reading.html?passageId=p1', result });
function lesson(links, images) {
  return { code: 'M1-U01-L2', practiceLinks: links, images: images || [] };
}
const cards = exercises.map((e) => '<div class="t1-ex-card" data-code="' + e.code + '"></div>');

function stepsOf(html) {
  const box = document.createElement('div');
  box.innerHTML = html;
  return [...box.children].filter((n) => n.matches('.ms-step, .ms-step-imgs')).map((n) => {
    if (n.matches('.ms-step-imgs')) return 'img:' + n.querySelector('figcaption').textContent;
    const card = n.querySelector('.t1-ex-card');
    return n.querySelector('.ms-step-n').textContent + ':' + (card ? card.dataset.code : 'task ' + n.querySelector('.ms-task-body b').textContent);
  });
}

test('tests sit at their book step; every lesson gets numbered steps', () => {
  const cfg = loadCfg();
  const l = lesson([reading('Blood is thicker than water (Ex. 5–8)', 2), reading('Exam skills (Ex. 12)', 4), { kind: 'grammar', title: 'G', url: '/g' }]);
  expect(stepsOf(cfg.lessonList(l, cards, exercises))).toEqual([
    '1:M1-U01-L2-E01', '2:M1-U01-L2-E02', '3:task Blood is thicker than water (Ex. 5–8)',
    '4:M1-U01-L2-E03', '5:M1-U01-L2-E04', '6:task Exam skills (Ex. 12)',
  ]);
  // no tests at all → still numbered, in order
  expect(stepsOf(cfg.lessonList(lesson([]), cards, exercises))).toEqual([
    '1:M1-U01-L2-E01', '2:M1-U01-L2-E02', '3:M1-U01-L2-E03', '4:M1-U01-L2-E04',
  ]);
});

test('an "Ex. N" picture goes right before exercise N; Lead-in pictures stay on top', () => {
  const cfg = loadCfg();
  const l = lesson([], [
    { url: 'a.jpg', caption: 'Lead-in (p. 8): pictures' },
    { url: 'b.jpg', caption: 'Ex. 4 (p. 9): first exercise' },
    { url: 'c.jpg', caption: 'Ex. 6 (p. 10): the map' },
  ]);
  E_STATE(cfg, exercises);
  expect(stepsOf(cfg.lessonList(l, cards, exercises))).toEqual([
    '1:M1-U01-L2-E01', '2:M1-U01-L2-E02', 'img:Ex. 6 (p. 10): the map', '3:M1-U01-L2-E03', '4:M1-U01-L2-E04',
  ]);
  const top = cfg.lessonExtra(l);
  expect(top).toContain('a.jpg');
  expect(top).toContain('b.jpg'); // its exercise is step 1 anyway
  expect(top).not.toContain('c.jpg');
});

// lessonExtra reads the engine's current exercises (set up in cfg.setup)
function E_STATE(cfg, exs) {
  cfg.setup({ state: { exercises: exs } });
}

// Book-order navigation (c3612dfa / dbc6b254): "Bài tiếp theo" ALWAYS opens
// the book's next test (passed or not), and the test returns with
// &after=<its id> so the page continues with the step after it.
const P1 = 'aaaaaaaaaaaaaaaaaaaaaaa1', P2 = 'aaaaaaaaaaaaaaaaaaaaaaa2';
const readingAt = (title, step, id, result) => ({ kind: 'reading', title, step, url: '/reading.html?passageId=' + id, result });

test('"Bài tiếp theo" goes to the test between two exercises; it returns with &after=', () => {
  const cfg = loadCfg();
  const l = lesson([readingAt('Blood is thicker than water (Ex. 5–8)', 2, P1), readingAt('Exam skills (Ex. 12)', 4, P2)]);
  expect(cfg.nextStep(l, 0, exercises)).toBeNull();
  const nx = cfg.nextStep(l, 1, exercises);
  expect(nx.label).toBe('Tiếp theo: bài Reading “Blood is thicker than water”');
  const back = decodeURIComponent(nx.href.split('returnTo=')[1]);
  expect(back).toBe('/app/mindset-1?lesson=M1-U01-L2&after=' + P1);
  // the end-of-lesson screen leads to the Exam skills test
  expect(cfg.lessonDoneNext(l, exercises).label).toContain('Exam skills');
});

test('a passed test is still the next step; two tests in a row chain', () => {
  const cfg = loadCfg();
  const passed = lesson([readingAt('Blood (Ex. 5)', 2, P1, { total: 7, correct: 6, percent: 86 })]);
  expect(cfg.nextStep(passed, 1, exercises).label).toContain('Blood');
  const two = lesson([readingAt('One (Ex. 5)', 2, P1), readingAt('Two (Ex. 5)', 2, P2)]);
  const back = decodeURIComponent(cfg.nextStep(two, 1, exercises).href.split('returnTo=')[1]);
  expect(back).toBe('/app/mindset-1?lesson=M1-U01-L2&after=' + P1);
});

// 2026-12-03: "Lưu N từ" saves into the book the student picks — the
// lesson's slot is only pre-selected; IELTS 6+ / 7+ are never offered.
test('vocab save: student picks the book, slot book suggested, level books hidden', async () => {
  const cfg = loadCfg();
  const books = [
    { _id: 'L6', name: 'IELTS 6+', levelBook: 'ielts6', totalWords: 2027 },
    { _id: 'B1', name: 'Sổ Reading', defaultSlot: 1, isDefault: true, totalWords: 3 },
    { _id: 'B2', name: 'Sổ Listening', defaultSlot: 2, isDefault: true, totalWords: 0 },
    { _id: 'B9', name: 'Mine', totalWords: 1 },
  ];
  const calls = [];
  window.AuthService = { getToken: () => 't', API: '/api' };
  window.fetch = global.fetch = jest.fn(async (url, opts) => {
    calls.push([url, opts && opts.method, opts && opts.body]);
    const body = /words\/bulk$/.test(url) ? { success: true, message: 'Đã thêm 1 từ' } : { books };
    return { ok: true, json: async () => body };
  });
  const lessonDoc = { code: 'M1-U01-L1', vocabSave: { slot: 2, words: [{ word: 'get up', meaning: 'thức dậy' }] } };
  cfg.setup({ state: { exercises: [], lesson: lessonDoc } });
  document.body.innerHTML = cfg.lessonFooter(lessonDoc);
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  const sel = document.querySelector('.ms-vocab-book');
  const opts = [...sel.options].map((o) => o.value);
  expect(opts).toEqual(['B1', 'B2', 'B9', '__new__']);
  expect(sel.value).toBe('B2');
  expect(sel.selectedOptions[0].textContent).toContain('(gợi ý)');

  sel.value = 'B9';
  document.querySelector('.ms-vocab-save').click();
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  const post = calls.find((c) => c[1] === 'POST');
  expect(post[0]).toMatch(/\/vocabbook\/B9\/words\/bulk$/);
  expect(JSON.parse(post[2]).words[0].word).toBe('get up');
});
