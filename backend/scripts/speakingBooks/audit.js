// Is everything the Student's Book prints also in the course? Lists every line
// and table cell of the book that is found nowhere in its lesson's data:
//
//   node backend/scripts/speakingBooks/build.js && node backend/scripts/speakingBooks/audit.js [1 2 3]
//
// Boxes that became exercises are listed under "bài tập" (their Vietnamese
// how-to lines are for paper, the questions must be there); the rest should be 0.
'use strict';

const fs = require('fs');
const path = require('path');

const PAPER = [
  /^(Lộ trình|Time)\b|^Warm-up \d+/i, // the lesson's timetable
  /^(Mục tiêu|Target language|Target output|Lỗi thường gặp)|^SAMPLE ANSWERS|^Chỉ đọc SAU/, // headings the page words itself
  /^(LANGUAGE|PHỤ LỤC \d+) —|items( \(không hơn\))?$|^In ra, dán|in ra, dán|^Chúc mừng|SĐT\/Zalo/, // section titles without their number, book closing
  /^Part \d question:|☐ .*\bB2\b|bảng B2?\b|cụm B2\b|ở Practice 2|phần D\b|Phụ lục \d|Dùng prompt .* ở trên/, // reworded for the web (build.js forWeb)
  /BUỔI \d\d$/,
  /(^|\s)(giơ tay|gấp sách|bấm giờ|đổi sách|gạch chân|khoanh tròn)/i, // classroom handling
];
const plain = (s) => String(s || '').replace(/\*\*/g, '').trim();
const norm = (t) => String(t || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const texts = (b) => (b.k === 'table' ? b.rows.flat().flatMap((c) => c.split('\n')) : b.k === 'box' ? b.blocks.flatMap(texts) : [b.t]);

for (const n of process.argv.slice(2).length ? process.argv.slice(2) : ['1', '2', '3']) {
  const dir = path.join(__dirname, '..', 'data', `speaking${n}`);
  const { lessons } = require(path.join(dir, 'lessons.json'));
  const { exercises } = require(path.join(dir, 'exercises-all.json'));
  const book = JSON.parse(fs.readFileSync(path.join(__dirname, `../../../speaking/extract/book${n}.json`), 'utf8'));
  const index = {};
  const allOf = (code) => {
    if (index[code]) return index[code];
    const strings = [];
    const walk = (v) => { if (typeof v === 'string') strings.push(norm(v)); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    walk(lessons.find((l) => l.code === code));
    exercises.filter((e) => e.lessonCode === code).forEach(walk);
    return (index[code] = strings.join('|') + strings.join(''));
  };
  let code = null;
  const count = { sách: 0, 'bài tập': 0 };
  for (const b of book) {
    const m = b.k === 'p' && /BUỔI (\d\d)\*\*$/.exec(b.t);
    if (m) code = `SP${n}-L${m[1]}`;
    else if (/^h[12]$/.test(b.k) && /^PHỤ LỤC/.test(b.t)) code = `SP${n}-L17`;
    else if (b.k === 'h1' && /^PHASE/.test(b.t)) code = null;
    if (!code) continue;
    const all = allOf(code);
    const kind = /^(PRACTICE|MINI-DRILL)/.test(plain(b.title)) ? 'bài tập' : 'sách';
    for (const raw of texts(b)) {
      const t = plain(raw).replace(/^(\d+|[A-Ha-h])\.\s+/, '');
      if (!t || PAPER.some((re) => re.test(t))) continue;
      // gaps, brackets and arrows split a line: every piece must be there
      const lost = t.split(/_{2,}|\.{4,}|…|\([^()]*\)|\s[/·|]\s|→|;|:|☐|[.?!]\s/).map(norm).filter((x) => x.length > 5).filter((x) => !all.includes(x));
      if (!lost.length) continue;
      count[kind]++;
      console.log(`${code} tr.${b.page} [${kind}] ${plain(b.title).slice(0, 34)} · ${t.slice(0, 190)}`);
    }
  }
  console.log(`== Quyển ${n}: ${count['sách']} dòng của sách + ${count['bài tập']} dòng khung bài tập không thấy trên web`);
}
