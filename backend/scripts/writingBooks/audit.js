// Is everything the Student's Book prints also in the course? Lists every line
// and table cell of the book that is found nowhere in its lesson's data:
//
//   node backend/scripts/writingBooks/build.js && node backend/scripts/writingBooks/audit.js [1 2 3]
//
// Expected leftovers (paper-only: answer lines, "Name/Class", partner work…) are
// in PAPER below; anything else printed here is content the web course has lost.
'use strict';

const path = require('path');
const { extract, lessonsOf, unbold } = require('./build');
const META = require('./meta');

const PAPER = [
  /^Name:|^Class|^\d+ min$/i, // paper header
  /^(Learning goals|Warm-up|New lesson|Practice|Write in class|Essay plan|Wrap-up & homework|Check & (homework|final test))$/, // timetable
  /^Prepare for the/i,
  /^Summari[sz]e the information by selecting/, // printed by the writing screen itself
  /^Exercise \d+\. (Body [12]|Conclusion)/, // the three parts of the essay written in class
  /^(Write [A-Z]{1,3} [(,o]|Circle the|Tick \(|Number the sentences|Correct (each|it)|Each sentence has one mistake|Answers:|(Learn these|Write two|Take each).*book)/, // how to answer on paper
  /^SO WHAT\?$|^(Advantage|Disadvantage|Reason|Cause|Solution|Effect|Positive|Negative|View|My|The other|SO)\b[\w ]{0,20}(\d|side|opinion|answer|effects|to stay|to leave)?(: [\w ]+)?$/, // empty rows of the planning table
];
const norm = (t) => String(t || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

for (const n of process.argv.slice(2).length ? process.argv.slice(2) : ['1', '2', '3']) {
  const dir = path.join(__dirname, '..', 'data', `writing${n}`);
  const { lessons } = require(path.join(dir, 'lessons.json'));
  const { exercises } = require(path.join(dir, 'exercises-all.json'));
  const book = lessonsOf(extract(+n, 'Student'));
  let bad = 0;
  for (const key of Object.keys(book)) {
    const lm = /\d/.test(key) ? { code: 'L' + key } : META[n].appendix[key];
    if (!lm) continue;
    const code = `WR${n}-${lm.code}`;
    const strings = [];
    const walk = (v) => { if (typeof v === 'string') strings.push(norm(v)); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    walk(lessons.find((l) => l.code === code));
    exercises.filter((e) => e.lessonCode === code).forEach(walk);
    const all = strings.join('|');
    const lost = (raw) => {
      const t = unbold(raw).replace(/^(\d+|[A-Ha-h])\.\s+/, '').replace(/^Hint:\s*/, '');
      if (!t || PAPER.some((re) => re.test(t))) return false;
      // a gap or a pair of brackets splits the line: every piece must be there
      return t.split(/\.{4,}|…|\([^()]*\)|\s\/\s|→|;|:/).map(norm).filter((x) => x.length > 3).some((x) => !all.includes(x));
    };
    for (const s of book[key].sections) {
      if (s.level && lost(s.head.replace(/^[A-E]\.\s.*/, '').replace(/\(\d+ points\)/, ''))) { bad++; console.log(`${code} · HEAD ${s.head}`); }
      for (const b of s.blocks) {
        const texts = b.k === 'p' ? [b.t] : b.k === 'tbl' ? b.rows.flat(2) : [];
        for (const t of texts) if (lost(t)) { bad++; console.log(`${code} · ${s.head.slice(0, 40)} · ${unbold(t).slice(0, 170)}`); }
      }
    }
  }
  console.log(`== Quyển ${n}: ${bad} dòng không thấy trên web`);
}
