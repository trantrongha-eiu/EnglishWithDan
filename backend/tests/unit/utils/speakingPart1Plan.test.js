const { composePart1 } = require('../../../utils/speakingPart1Plan');

const bank = (topics) => topics.flatMap(([topic, qs]) => qs.map((question, i) => ({ _id: `${topic}-${i}`, topic, question })));

const BANK = bank([
  ['Food', ['F1', 'F2', 'F3', 'F4']],
  ['Hometown', ['H1', 'H2', 'H3']],
  ['Study / Subject', ['S1', 'S2', 'S3', 'S4']],
  ['Where you live now', ['W1', 'W2', 'W3', 'W4']],
  ['Work / Study', ['What kind of work do you do?', 'What do you study?', 'Do you like your work?', 'Why did you study it?', 'How do you study?']],
  ['Home / Accommodation', ['A1', 'A2', 'A3']],
  ['Music', ['M1', 'M2', 'M3']],
]);

test('every draw: Study → Accommodation → 2 others, 3-4 each (max 4), opener first, bank order', () => {
  for (let seed = 0; seed < 200; seed++) {
    let s = seed + 1;
    const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const p1 = composePart1(rand, BANK);
    const topics = [...new Set(p1.map(q => q.topic))];
    expect(topics).toHaveLength(4);
    expect(['Study / Subject', 'Work / Study']).toContain(topics[0]);
    expect(['Where you live now', 'Home / Accommodation']).toContain(topics[1]);
    expect([...topics.slice(2)].sort()).toEqual(['Food', 'Music']);
    for (const t of topics) {
      const qs = p1.filter(q => q.topic === t);
      const pool = BANK.filter(q => q.topic === t && (t !== 'Work / Study' || /stud/i.test(q.question)));
      expect(qs.length >= Math.min(3, pool.length) && qs.length <= 4).toBe(true);
      expect(qs[0]).toBe(pool[0]);
      const idx = qs.map(q => pool.indexOf(q));
      expect(idx.every(i => i >= 0)).toBe(true);
      expect(idx).toEqual([...idx].sort((a, b) => a - b));
    }
  }
});

test('bank without Study/Accommodation topics still gives 4 topics', () => {
  const p1 = composePart1(Math.random, bank([['Food', ['F1', 'F2']], ['Music', ['M1', 'M2']], ['Hometown', ['H1', 'H2']], ['Art', ['A1', 'A2']]]));
  expect(new Set(p1.map(q => q.topic)).size).toBe(4);
});
