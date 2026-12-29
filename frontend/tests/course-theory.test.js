/**
 * Lesson theory cards ("📘 Lý thuyết", student-src/src/pages/course/engine.js
 * renderTheory; was js/shared/course-engine.js). Task 1 / Task 2 / Speaking lessons carry cards copied from
 * the printed books (backend/scripts/bookTheory/buildBookTheory.js) as ordered
 * blocks — headings, boxes, tables, pictures; Mindset / Task 2 Phần C keep the
 * hand-written formula / usage / examples / notes cards.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { loadEsm } = require('./helpers/esm');

const DATA = path.join(__dirname, '..', '..', 'backend', 'scripts', 'data');
const lessonsOf = (dir) => fs.readdirSync(path.join(DATA, dir))
  .filter((f) => /^lessons.*\.json$/.test(f))
  .flatMap((f) => JSON.parse(fs.readFileSync(path.join(DATA, dir, f), 'utf8')).lessons || []);

let renderTheory;
beforeAll(() => {
  renderTheory = loadEsm('student-src/src/pages/course/engine.js').renderTheory;
});

const dom = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d; };

describe('book cards render in book order', () => {
  test('boxes, tables, examples, translations and pictures', () => {
    const html = renderTheory([{
      src: 'book', title: '2.1. Ba loại dữ liệu chính', titleEn: '',
      blocks: [
        { k: 'h', t: '**1. Dữ liệu đếm được**' },
        { k: 'box', tone: 'formula', t: '🧩 Cấu trúc', lines: ['**The number of + plural noun + verb**'] },
        { k: 'p', lines: ['▸ The number of users was 5 million.', '→ Số lượng người dùng là 5 triệu.', '• một ý', '✘ the number of water', '✔ the amount of water'] },
        { k: 'table', rows: [['**A**', 'B'], ['x\ny', '<script>']] },
        { k: 'img', url: 'https://media.example/x.png', caption: 'Hình 1' },
        { k: 'box', tone: 'warn', t: 'LỖI THƯỜNG GẶP', lines: ['đừng'] },
      ],
    }]);
    const d = dom(html);
    expect(d.querySelector('.t1-theory-src')).not.toBeNull();
    const body = d.querySelector('.bk');
    const kinds = [...body.children].map((c) => c.className.split(' ')[0]);
    expect(kinds).toEqual(['bk-h', 'bk-box', 'bk-p', 'bk-tbl', 'bk-img', 'bk-box']);
    expect(body.querySelector('.bk-formula .bk-box-t').textContent).toBe('🧩 Cấu trúc');
    expect(body.querySelector('.bk-warn .bk-box-t').textContent).toBe('⚠️ LỖI THƯỜNG GẶP');
    expect(body.querySelector('.bk-ex').textContent).toContain('The number of users');
    expect(body.querySelector('.bk-tr').textContent).toContain('Số lượng');
    expect(body.querySelector('.bk-li').textContent).toBe('một ý');
    expect(body.querySelector('.bk-bad')).not.toBeNull();
    expect(body.querySelector('.bk-ok')).not.toBeNull();
    expect(body.querySelectorAll('th')).toHaveLength(2);
    expect(body.querySelector('td').innerHTML).toBe('x<br>y');
    expect(body.querySelector('script')).toBeNull(); // escaped
    expect(body.querySelector('.bk-img img').getAttribute('src')).toBe('https://media.example/x.png');
    expect(body.querySelector('figcaption').textContent).toBe('Hình 1');
  });

  test('hand-written cards keep the formula / usage / examples / notes layout', () => {
    const d = dom(renderTheory([{ title: 'Câu phức', formula: ['**Although** + S + V'], usage: ['u'], examples: [{ en: 'e', vi: 'v' }], notes: ['n'] }]));
    expect(d.querySelector('.bk')).toBeNull();
    expect(d.querySelector('.t1-th-formula b').textContent).toBe('Although');
    expect(d.querySelectorAll('.t1-th-sec')).toHaveLength(4);
    expect(d.querySelector('.t1-theory-src')).toBeNull();
  });

  test('"Nghĩa & cách dùng từng từ" rows: word, meaning, usage, example + translation', () => {
    const d = dom(renderTheory([{ title: 'Câu phức', formula: ['f'], usage: ['u'],
      words: [{ w: 'unless', vi: 'trừ khi', use: '= **if … not**', ex: '**Unless** they act, …', exVi: 'Trừ khi …' }] }]));
    const secs = [...d.querySelectorAll('.t1-th-lbl')].map((x) => x.textContent);
    expect(secs).toEqual(['🧮 Công thức', '📖 Nghĩa & cách dùng từng từ', '🎯 Dùng trong bài viết']);
    const row = d.querySelector('.t1-th-w');
    expect(row.querySelector('.w').textContent).toBe('unless');
    expect(row.querySelector('.vi').textContent).toBe('trừ khi');
    expect(row.querySelector('.use b').textContent).toBe('if … not');
    expect(row.querySelector('.ex b').textContent).toBe('Unless');
    expect(row.querySelector('.exvi').textContent).toBe('Trừ khi …');
  });

  test('Task 2 Buổi 5–10: each of the 12 structures explains its words (meaning + usage + example)', () => {
    const cards = lessonsOf('writingTask2').filter((l) => /^T2-L1[2-7]$/.test(l.code)).flatMap((l) => l.theory.filter((t) => !t.src));
    expect(cards).toHaveLength(12);
    for (const c of cards) {
      expect(c.words.length).toBeGreaterThanOrEqual(5);
      for (const w of c.words) for (const k of ['w', 'vi', 'use', 'ex', 'exVi']) expect(w[k]).toBeTruthy();
    }
    const words = cards.flatMap((c) => c.words.map((w) => w.w)).join(' | ');
    for (const w of ['unless', 'although', 'despite', 'however', 'whereas']) expect(words).toContain(w);
  });
});

describe('course data (Task 1, Task 2, Speaking) has the book theory', () => {
  const courses = {
    writingTask1: /^T1-L\d\d[A-Z]?$/,
    writingTask2: /^T2-L(0[1-9]|1[0-8])$/,
    speaking1: /^SP1-L\d\d$/,
    speaking2: /^SP2-L\d\d$/,
    speaking3: /^SP3-L\d\d$/,
  };
  for (const [dir, re] of Object.entries(courses)) {
    test(`${dir}: every taught lesson has theory cards that render`, () => {
      const lessons = lessonsOf(dir).filter((l) => re.test(l.code) && !l.isTest);
      expect(lessons.length).toBeGreaterThan(10);
      for (const l of lessons) {
        const cards = l.theory || [];
        expect([l.code, cards.length > 0]).toEqual([l.code, true]);
        const d = dom(renderTheory(cards));
        expect(d.querySelectorAll('.t1-th')).toHaveLength(cards.length);
        for (const c of cards.filter((x) => x.src === 'book')) {
          expect(c.blocks.length).toBeGreaterThan(0);
          for (const b of c.blocks) {
            expect(['h', 'p', 'box', 'table', 'img']).toContain(b.k);
            if (b.k === 'img') expect(b.url).toMatch(/^https:\/\//);
            // no unbalanced bold markers left in the text
            for (const line of [b.t || '', ...(b.lines || []), ...(b.rows || []).flat()]) {
              expect([l.code, (String(line).match(/\*\*/g) || []).length % 2]).toEqual([l.code, 0]);
            }
          }
        }
      }
    });
  }
});
