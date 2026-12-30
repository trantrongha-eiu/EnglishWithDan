// Build the three IELTS Writing courses (one per printed book) from the
// Student's Books + Teacher's Books (writing/IELTS_Writing_Book*.docx):
//
//   node backend/scripts/writingBooks/build.js [1 2 3]        (needs Python + PyMuPDF)
//     → data/writing1|2|3/{lessons.json, exercises-all.json}, media list in need.json
//   node backend/scripts/writingBooks/uploadImages.js         (new pictures → R2, media.json)
//   node backend/scripts/seedCourse.js writing1 [--dry]       (also writing2, writing3)
//
// Everything a lesson shows comes from the Student's Book (theory, tables, the
// questions, homework); the keys and the sample paragraphs from the Teacher's
// Book. Both books number their exercises the same way, so they are paired by
// lesson + exercise number. Exercises that need another shape on the web, and
// the Vietnamese explanations, are in practice.js.
//
// A FULL ESSAY is never written inside the course: it becomes a practiceLinks
// card (kind 'writing') that opens the prompt on the normal "Đề lẻ" writing
// screen. The ref is the question itself — seedCourse.js looks it up in the
// bank (WritingTask1 / WritingTask2) and fails when it is not there.
//
// `page`/`pageEnd` on lessons, theory cards, exercises and essay cards = where it
// is printed in the Student's Book (.pdf), shown so the student can open the book.
//
// Exercise code = WR<book>-L<lesson>-<stage><n>, stage = part of the lesson:
//   W warm-up / homework review · N new lesson · P practice in class
//   H homework · T final test
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { EX, NOTES, ALSO, SENT, PARA, IDEAS } = require('./practice');
const META = require('./meta');
const { shuffled } = require('../speakingBooks/dsl');

const ROOT = path.join(__dirname, '..', '..', '..');
const BOOK_FILES = { 1: 'Book1_Band4-5', 2: 'Book2_Band5-6', 3: 'Book3_Band6-7' };
const EXTRACT = path.join(__dirname, '..', 'speakingBook', 'extractDocx.py');

function extract(n, who) {
  const src = path.join(ROOT, 'writing', `IELTS_Writing_${BOOK_FILES[n]}_${who}.docx`);
  const out = path.join(os.tmpdir(), `ewd-writing-${n}-${who}-${process.pid}.json`);
  execFileSync(process.platform === 'win32' ? 'python' : 'python3', [EXTRACT, src, out, '--images'], { stdio: ['ignore', 'ignore', 'inherit'] });
  const blocks = JSON.parse(fs.readFileSync(out, 'utf8'));
  fs.unlinkSync(out);
  // a picture printed inside a box (chart under its question) → its own block
  return blocks.flatMap((b) => (b.imgs ? [b, ...b.imgs.map((name) => ({ k: 'img', name }))] : [b]));
}

// Where everything is printed: walk the book's headings in order through the
// text of the PDF. Returns { of(key), section(sec) } → { page, pageEnd }.
function bookPages(n, lessons, warn) {
  const src = path.join(ROOT, 'writing', `IELTS_Writing_${BOOK_FILES[n]}_Student.pdf`);
  const out = path.join(os.tmpdir(), `ewd-writing-${n}-pages-${process.pid}.json`);
  execFileSync(process.platform === 'win32' ? 'python' : 'python3', [path.join(__dirname, 'pdfPages.py'), src, out], { stdio: ['ignore', 'ignore', 'inherit'] });
  const { lines, toc } = JSON.parse(fs.readFileSync(out, 'utf8'));
  fs.unlinkSync(out);
  const norm = (t) => String(t || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const L = lines.map((x) => norm(x[1]));
  // a heading may wrap over two or three lines
  const isAt = (i, want) => {
    let acc = '';
    for (let k = i; k < L.length && k < i + 4; k++) {
      acc += L[k];
      if (acc.startsWith(want)) return true;
      if (!acc || !want.startsWith(acc)) return false;
    }
    return false;
  };
  const find = (want, from, to) => { for (let i = from; i < to; i++) if (isAt(i, want)) return i; return -1; };
  const keys = Object.keys(lessons).sort((a, b) => (/\d/.test(a) === /\d/.test(b) ? (a < b ? -1 : 1) : /\d/.test(a) ? -1 : 1));
  const at = {};
  let pos = 0;
  for (const key of keys) {
    const want = /\d/.test(key) ? `lesson${+key}task${lessons[key].task}` : `appendix${key.toLowerCase()}`;
    // the "In this book" map also names the lessons: the opening line is followed by the title
    let i = pos - 1;
    do { i = find(want, i + 1, L.length); } while (i >= 0 && !isAt(i + 1, norm(lessons[key].title)));
    if (i < 0) throw new Error(`Quyển ${n}: không thấy trang đầu của ${key} "${lessons[key].title}" trong PDF`);
    at[key] = i; pos = i + 1;
    // the printed contents page must say the same
    const c = toc.findIndex((t) => norm(t).startsWith(want));
    const m = c >= 0 && /(\d+)$/.exec(toc.slice(c + 1).find((t) => /\.{4,}\s*\d+$/.test(t)) || '');
    if (!m || +m[1] !== lines[i][0]) warn.push(`${key}: mục lục ghi trang ${m && m[1]}, tìm thấy trang ${lines[i][0]}`);
  }
  const span = (a, b) => ({ page: lines[a][0], pageEnd: lines[Math.max(a, b - 1)][0] });
  const pages = new Map();
  const whole = {};
  keys.forEach((key, k) => {
    const end = k + 1 < keys.length ? at[keys[k + 1]] : L.length;
    whole[key] = span(at[key], end);
    const secs = lessons[key].sections;
    const start = [at[key]];
    for (let j = 1; j < secs.length; j++) {
      const i = find(norm(secs[j].head), start[j - 1] + 1, end);
      if (i < 0) warn.push(`${key}: không thấy "${secs[j].head}" trong PDF`);
      start[j] = i < 0 ? start[j - 1] : i;
    }
    secs.forEach((sec, j) => pages.set(sec, span(start[j], j + 1 < secs.length ? Math.max(start[j] + 1, start[j + 1]) : end)));
  });
  return { of: (key) => whole[key], section: (sec) => pages.get(sec) };
}

// ── text ─────────────────────────────────────────────────────────────
const unbold = (s) => String(s || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
const VI = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹáàãéèíìóòõúùýĩũ]/i;
// spaces out of the bold runs, no bold around bare symbols
function clean(s) {
  const parts = String(s || '').replace(/[\u00a0\t]/g, ' ').split('**');
  if (parts.length % 2 === 0) parts.push('');
  let t = '';
  parts.forEach((seg, i) => {
    if (i % 2 === 0) { t += seg; return; }
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(seg);
    t += !m[2] || !/[\p{L}\p{N}%✔✘]/u.test(m[2]) ? seg : `${m[1]}**${m[2]}**${m[3]}`;
  });
  return t.replace(/\*\*\*\*/g, '').replace(/ {2,}/g, ' ').trim();
}
// "**3. There are** many…" / "**1. **A bar…" → the item without its number
function numbered(s) {
  const raw = clean(s).replace(/^\*\*\s*/, '**');
  const m = /^(\*\*)?(\d+)\.\s*(\*\*)?\s*([\s\S]*)$/.exec(raw);
  if (!m) return null;
  const rest = m[1] && !m[3] ? `**${m[4]}` : m[4];
  return { n: +m[2], t: rest.trim() };
}
const BLANK = /\.{5,}/g;
const isBlankCell = (t) => !unbold(t) || /^\.{4,}$/.test(unbold(t));

// ── theory blocks (rendered by renderTheory in course/engine.js) ─────
const isBox = (b) => b.rows.every((r) => r.length === 1);
const boxParas = (b) => b.rows.flatMap((r) => r[0] || []).map(clean).filter(Boolean);
const bullet = (t) => t.replace(/^(\*\*)?[•●]\s*/, '• $1');
function toneOf(t) {
  if (/^⚠/.test(t)) return 'warn';
  if (/^(tip|notes?|word help|words)\b/i.test(t)) return 'tip';
  if (/goals/i.test(t)) return 'goal';
  if (/^(plan|before you write|introduction|body|conclusion|template|frame|sentence starters|structure)/i.test(t)) return 'formula';
  if (/[?.]$/.test(t) && t.length > 60) return 'task';
  return 'note';
}
function boxBlock(b) {
  const paras = boxParas(b).map(bullet);
  if (!paras.length) return null;
  const head = paras[0];
  if (/^(⚠\s*)?\*\*[^*]+\*\*:?$/.test(head)) {
    const t = unbold(head);
    if (paras.length === 1) return { k: 'box', tone: toneOf(t), t: '', lines: [head] };
    return { k: 'box', tone: toneOf(t), t, lines: paras.slice(1) };
  }
  return { k: 'box', tone: 'note', t: '', lines: paras };
}
function tableBlock(b) {
  const rows = b.rows.map((r) => r.map((c) => c.map(clean).map(bullet).filter((t) => !isBlankCell(t)).join('\n')));
  return rows.length > 1 ? { k: 'table', rows } : null;
}

function cardMaker() {
  const cards = [];
  let cur = null;
  const add = (block) => {
    if (!cur || !block) return;
    const last = cur.blocks[cur.blocks.length - 1];
    if (block.k === 'p' && last && last.k === 'p') last.lines.push(...block.lines);
    else cur.blocks.push(block);
  };
  return {
    cards,
    start(title, src = 'book', pages = {}) { cur = { src, title, titleEn: '', blocks: [], ...pages }; cards.push(cur); },
    // a sub-heading of the book that stays in the same card
    upTo(pages) { if (cur && pages) cur.pageEnd = Math.max(cur.pageEnd || 0, pages.pageEnd); },
    stop() { cur = null; },
    open: () => !!cur,
    add,
    done: () => cards.filter((c) => c.blocks.length),
  };
}

// ── book → lessons ───────────────────────────────────────────────────
// → { '01': { task, title, sections: [{ level, head, blocks }] }, 'A': … }
function lessonsOf(blocks) {
  const out = {};
  let cur = null;
  for (const b of blocks) {
    const t = b.k === 'p' ? unbold(b.t) : '';
    const toc = b.k === 'p' && /\t/.test(b.t); // the contents page
    const les = !toc && /^LESSON (\d+) · TASK (\d)/.exec(t);
    const app = !toc && /^APPENDIX ([A-Z])$/.exec(t);
    if (les || app) {
      const key = les ? les[1].padStart(2, '0') : app[1];
      cur = out[key] = { key, task: les ? +les[2] : 0, title: '', sections: [{ level: 0, head: '', blocks: [] }] };
      continue;
    }
    if (!cur) continue;
    const h = b.k === 'p' && /^Heading(\d)$/.exec(b.s || '');
    if (h && h[1] === '1') { cur.title = t; continue; }
    if (h) { cur.sections.push({ level: +h[1], head: t.replace(/\s+·\s+\d+ min$/, ''), blocks: [] }); continue; }
    cur.sections[cur.sections.length - 1].blocks.push(b);
  }
  return out;
}
const exNo = (head) => { const m = /^Exercise (\d+)\.\s*(.*)$/.exec(head); return m ? { n: m[1], name: m[2] } : null; };
const questionBox = (b) => {
  if (b.k !== 'tbl' || !isBox(b)) return null;
  const p = boxParas(b);
  if (!p.length || !/^\*\*[^*]+\*\*$/.test(p[0]) || /^\*\*Sample/.test(p[0])) return null;
  return p[0].length > 74 || /^\*\*The .*\.\*\*$/.test(p[0]) ? unbold(p[0]) : null;
};
// the Vietnamese translation printed under a question
const questionVi = (b) => boxParas(b).slice(1).filter((t) => VI.test(t) && !/^[•*]/.test(t)).map(unbold).join(' ');
const isTask1Q = (q) => /^(The|The following|The two|The three)\b.*\b(shows?|illustrates?|gives?|give information|compares?|below|maps?)\b/.test(q) && !/\?$/.test(q);

// ── exercises ────────────────────────────────────────────────────────
const range = (s) => { const m = /(\d+)\s*[–-]\s*(\d+) words/.exec(s); return m ? [+m[1], +m[2]] : null; };
const stripSample = (s) => clean(s)
  .replace(/^(Sample(?: second idea| sentences?| answers?| thesis| paragraph)?|Simplified sample)[^:]{0,60}:\s*/i, '').trim();

// The teacher's lines that are a model text (not a note to the teacher)
function sampleOf(blocks) {
  const lines = blocks.filter((b) => b.k === 'p').map((b) => clean(b.t))
    .filter((l) => !/^(Sample|Simplified sample|Mở bài gốc|Đáp án|Bài mẫu gốc|Dùng bài mẫu)[^]*:$/i.test(unbold(l)) && !/^(Câu trả lời tự do|So sánh hai bản|Chấm theo|Kiểm tra)/.test(l));
  return lines.map((l) => stripSample(l).replace(/^•\s*/, '')).filter((l) => l && !(VI.test(l) && !/[.!?]”?$/.test(l))).map(unbold).join('\n\n');
}

// "S. Chỉ có một năm…" / "… faster than before. (make + người…)" → answer + note
function answerParts(raw) {
  let a = unbold(raw);
  let note = '';
  const m = /^([\s\S]+?[.!?])\s*\(([^()]*)\)\s*$/.exec(a);
  if (m && (VI.test(m[2]) || /\+/.test(m[2]))) { a = m[1].trim(); note = m[2].trim(); }
  return { a, note };
}
// alternatives " / " only between whole sentences or whole phrases
const altSplit = (a) => a.split(/\s+\/\s+/).map((x) => x.trim()).filter(Boolean);

function stimulusOf(blocks, img) {
  const table = blocks.find((b) => b.k === 'tbl' && !isBox(b));
  const box = blocks.filter((b) => b.k === 'tbl' && isBox(b)).map(boxParas);
  const image = blocks.find((b) => b.k === 'img');
  if (table && table.rows.slice(1).some((r) => r.slice(1).some((c) => c.some((t) => !isBlankCell(t))))) {
    const rows = table.rows.map((r) => r.map((c) => unbold(c.join(' '))));
    return { kind: 'table', headers: rows[0], rows: rows.slice(1) };
  }
  const text = box.map((p) => p.join('\n')).join('\n\n');
  if (text) return { kind: 'passage', text, ...(image ? { imageUrl: img(image.name) } : {}) };
  if (image) return { kind: 'image', imageUrl: img(image.name) };
  return null;
}

function build(n) {
  const student = lessonsOf(extract(n, 'Student'));
  const teacher = lessonsOf(extract(n, 'Teacher'));
  const meta = META[n];
  const COURSE = `WRITING-${n}`;
  const need = new Set();
  const img = (name) => { const f = `wr${n}-${path.basename(name).replace(/\.jpeg$/i, '.jpg')}`; need.add(path.basename(name)); return `media:${f}`; };
  const warn = [];
  const printed = bookPages(n, student, warn);
  const viOf = {}; // question → its Vietnamese translation
  for (const l of Object.values(student)) for (const sec of l.sections) for (const b of sec.blocks) { const q = questionBox(b); if (q && questionVi(b)) viOf[q] = questionVi(b); }
  const asked = (q) => `**${q}**${viOf[q] ? `\n\n${viOf[q]}` : ''}`;
  const lessons = [];
  const exercises = [];
  const cfg = { points: 10 };

  // blocks → theory card content
  function fill(C, blocks) {
    blocks.forEach((b, i) => {
      if (b.k === 'p') {
        const t = bullet(clean(b.t));
        const prev = blocks[i - 1];
        const next = blocks[i + 1];
        // a bold line right above a picture is its caption
        if (next && next.k === 'img' && /^\*\*[^*]+\*\*$/.test(t)) return;
        if (b.c && prev && prev.k === 'img') return;
        if (t && !/^\*\*Name:\*\*/.test(t)) C.add({ k: 'p', lines: [t] }); // "Name … Class …" is for paper
      } else if (b.k === 'img') {
        const up = blocks[i - 1];
        const down = blocks[i + 1];
        const cap = down && down.k === 'p' && down.c ? down : up && up.k === 'p' && /^\*\*[^*]+\*\*$/.test(clean(up.t)) ? up : null;
        C.add({ k: 'img', url: img(b.name), caption: cap ? unbold(cap.t) : '' });
      } else C.add(isBox(b) ? boxBlock(b) : tableBlock(b));
    });
  }

  function vocabRows(blocks) {
    const out = [];
    for (const b of blocks) {
      if (b.k !== 'tbl' || isBox(b)) continue;
      const head = b.rows[0].map((c) => unbold(c.join(' ')));
      if (!/^WORD/i.test(head[0])) continue;
      const exCol = head.findIndex((h) => /^EXAMPLE/i.test(h));
      for (const r of b.rows.slice(1)) {
        for (let k = 0; k < r.length; k++) {
          if (!/^WORD/i.test(head[k] || '')) continue;
          const word = unbold((r[k] || []).join(' '));
          if (!word) continue;
          out.push({ word: word.replace(/^★\s*/, ''), star: /^★/.test(word), meaning: unbold((r[k + 1] || []).join(' ')), example: exCol > 0 ? unbold((r[exCol] || []).join(' ')) : '' });
        }
      }
    }
    return out;
  }
  const vocabMatch = (words, seed) => {
    const seen = new Set();
    const pick = shuffled(words.filter((w) => { const k = w.meaning.toLowerCase(); if (!w.meaning || seen.has(k)) return false; seen.add(k); return true; }), seed).slice(0, 10);
    return { type: 'matching', autoGrade: true, items: pick.map((w, i) => ({ id: `m${i + 1}`, left: `**${w.word}**`, right: w.meaning, explanation: w.example || '' })) };
  };

  for (const key of Object.keys(student).sort()) {
    const src = student[key];
    if (/progress record/i.test(src.title)) continue;
    const no = /^\d+$/.test(key) ? +key : 0;
    const lm = no ? null : meta.appendix[key];
    if (!no && !lm) { warn.push(`appendix ${key} "${src.title}" bỏ qua`); continue; }
    const code = `WR${n}-${no ? 'L' + key : lm.code}`;
    const T = {};
    const tExtra = [];
    for (const s of (teacher[key] || { sections: [] }).sections) {
      const e = exNo(s.head);
      if (e) T[e.n] = s; else if (/^Full essay/.test(s.head)) tExtra.push(s);
    }

    const before = cardMaker(); // theory
    const after = cardMaker(); // homework notes, essay checklist
    let part = no ? 'W' : 'P';
    const steps = []; // exercises and essay cards in book order
    const vocab = [];
    let objectives = [];
    let lastT1 = ''; let lastT2 = '';
    let essayQ = ''; // the question of the lesson's (or next lesson's) full essay
    let classEssay = null;
    const pool = [];

    let here = {}; // printed pages of the section being read
    const push = (ex, e, extra = {}) => steps.push({ ...ex, ...here, stage: part, title: e ? `Exercise ${e.n}. ${e.name}`.replace(/\s*\(\d+ points\)$/, '') : ex.title, ...extra });
    const link = (task, question, title, note, plan, more = {}) => {
      if (!question) { warn.push(`${code}: thiếu câu hỏi cho "${title}"`); return; }
      steps.push({ link: { kind: 'writing', taskType: task, title, note, question, ...(viOf[question] ? { questionVi: viOf[question] } : {}), plan, ...here, stage: part, ref: `writing${task}:${meta.bankId[question] ? `#${meta.bankId[question]}` : question}`, ...more } });
    };

    for (let si = 0; si < src.sections.length; si++) {
      const sec = src.sections[si];
      here = printed.section(sec);
      for (const b of sec.blocks) {
        const q = questionBox(b);
        if (q) { if (isTask1Q(q)) lastT1 = q; else lastT2 = q; }
      }
      if (sec.level === 0) {
        const goal = sec.blocks.find((b) => b.k === 'tbl' && isBox(b) && /^Learning goals/i.test(unbold(boxParas(b)[0] || '')));
        if (goal) objectives = boxParas(goal).slice(1).map((x) => unbold(x).replace(/^•\s*/, ''));
        if (!no && sec.blocks.some((b) => b.k !== 'tbl' || !isBox(b))) { before.start(src.title, 'book', here); fill(before, sec.blocks); }
        continue;
      }
      const ex = exNo(sec.head);
      if (!ex) {
        // lesson part / theory heading
        const p = /^([A-E])\.\s+(.*)$/.exec(sec.head);
        if (sec.level === 2 && p && no) {
          const name = p[2];
          if (/^(Warm-up|Homework review)/i.test(name)) part = 'W';
          else if (/^New lesson/i.test(name)) part = 'N';
          else if (/^(Practice|Write in class)/i.test(name)) part = 'P';
          else if (/^Check your essay/i.test(name)) part = 'C';
          else if (/^Homework/i.test(name)) part = 'H';
          if (part === 'H') { const q = sec.blocks.map(questionBox).filter(Boolean).pop(); if (q) essayQ = q; }
          if (!sec.blocks.length) { before.stop(); after.stop(); continue; }
          if (part === 'W') { before.start(`${sec.head}`, 'book', here); fill(before, sec.blocks); before.stop(); } else if (part === 'N') { before.start('Mở đầu bài mới', 'book', here); fill(before, sec.blocks); } else if (part === 'C') { after.start('Check your essay — tự kiểm tra trước khi nộp', 'homework', here); fill(after, sec.blocks); after.stop(); } else if (part === 'H') {
            const own = sec.blocks.filter((b) => !questionBox(b));
            if (own.length) { after.start('Homework — ghi chú', 'homework', here); fill(after, own); after.stop(); }
          }
          continue;
        }
        if (sec.level === 2) { part = no ? part : 'T'; if (sec.blocks.length) { before.start(sec.head, 'book', here); fill(before, sec.blocks); } continue; }
        if (part === 'P' && no && !/^\d+\.\d+/.test(sec.head)) continue; // answer lines ("Introduction", "Conclusion")
        if (sec.level === 4 && before.open()) { before.add({ k: 'h', t: sec.head }); before.upTo(here); fill(before, sec.blocks); } else { before.start(sec.head, 'book', here); fill(before, sec.blocks); }
        vocab.push(...vocabRows(sec.blocks));
        if (!no && /vocabulary bank/i.test(src.title)) {
          const words = vocabRows(sec.blocks);
          const fresh = words.filter((w) => !w.star);
          if (words.length) steps.push({ ...vocabMatch(fresh.length >= 8 ? fresh : words, code + sec.head), ...here, stage: 'V', title: sec.head, instruction: 'Match each word or phrase with its meaning.' });
        }
        continue;
      }

      before.stop();
      const id = `${n}-${key}-${ex.n}`;
      const T0 = T[ex.n];
      const paras = sec.blocks.filter((b) => b.k === 'p').map((b) => clean(b.t));
      const prepAt = paras.findIndex((t) => /^\*\*Prepare for the/.test(t));
      const own = prepAt < 0 ? sec.blocks : sec.blocks.slice(0, sec.blocks.findIndex((b) => b.k === 'p' && /^\*\*Prepare for the/.test(clean(b.t))));
      // a bold line right above a picture or a data table is its title
      const capB = own.find((b, i) => b.k === 'p' && /^\*\*[^*]+\*\*$/.test(clean(b.t)) && !numbered(b.t) && own[i + 1] && own[i + 1].k !== 'p' && !(own[i + 1].k === 'tbl' && isBox(own[i + 1])));
      const help = own.filter((b) => b.k === 'p').map((b) => clean(b.t)).find((t) => /^\*\*Ideas to help you/.test(t));
      const caption = capB ? unbold(capB.t) : '';
      const instrLines = own.filter((b) => b.k === 'p' && b !== capB).map((b) => clean(b.t)).filter((t) => !numbered(t));
      const instruction = instrLines.filter((t) => !/^\*\*(Hint|Ideas to help you)/.test(t) && !/^\.{4,}/.test(t) && !/\(\d\)\s*\.{4,}/.test(t) && !/^(•|[A-D]\. )/.test(t) && !/^\*\*Answers:/.test(t) && !/^\*\*Then do the final test/.test(t)).join(' ');
      if (prepAt >= 0) essayQ = lastT2;

      // ── full essays → the Đề lẻ writing screen ──
      const boxes = own.filter((b) => b.k === 'tbl' && isBox(b));
      const planOf = () => boxes.filter((b) => !questionBox(b)).flatMap((b) => boxParas(b).map((x) => x.replace(/^•\s*/, '')))
        .concat(own.filter((b) => b.k === 'p').map((b) => clean(b.t)).filter((t) => /^\*\*(Introduction|Overview|Body \d)/.test(t)));
      if (/^Body 1/.test(ex.name) || (/^(Body 2|Conclusion)/.test(ex.name) && classEssay)) {
        const line = `**${ex.name}** — ${instruction}`;
        if (!classEssay) {
          classEssay = { plan: [line] };
          link(2, meta.question[id] || lastT2, 'Write the full essay in class', 'Viết trọn bài trên màn hình làm bài Task 2: mở bài đã chuẩn bị ở nhà, hai thân bài và kết bài viết trên lớp.', classEssay.plan, { minutes: 40 });
          classEssay.link = steps[steps.length - 1].link || {};
        } else { classEssay.plan.push(line); classEssay.link.pageEnd = here.pageEnd; }
        continue;
      }
      if (/^(Write (a|the) full essay|Timed essay|Plan and write)/.test(ex.name)) {
        const qs = own.map(questionBox).filter(Boolean);
        if (meta.question[id]) qs.splice(0, qs.length, meta.question[id]);
        if (!qs.length) qs.push(src.task === 1 ? lastT1 : lastT2);
        const note = instruction.replace(/Question 1 Question 2/, '').replace(/\*\*(Introduction|Overview|Body \d):?\*\*[\s\S]*$/, '').replace(/\*\*Question \d\*\*/g, '').replace(/\s*Begin like this:\s*$/, '').trim();
        qs.forEach((q, qi) => {
          const task = isTask1Q(q) ? 1 : 2;
          link(task, q, `Exercise ${ex.n}. ${ex.name}${qs.length > 1 ? ` — Question ${qi + 1}` : ''}`, note, planOf(), { minutes: task === 1 ? 20 : 40, ...(qs.length > 1 ? { group: `${code}-${ex.n}` } : {}) });
        });
        continue;
      }
      // ── notes for the student, nothing to hand in ──
      if (/^(Final copy|Rewrite your essay|Improve your timed essay|Check a partner|Rewrite one body paragraph)/.test(ex.name) || meta.card.includes(id)) {
        after.start(`Exercise ${ex.n}. ${ex.name}`, 'homework', here);
        fill(after, own);
        if (/copy|Rewrite|Improve/.test(ex.name)) after.add({ k: 'p', lines: ['→ Mở lại bài đã nộp trong **Lịch sử làm bài Writing**, bấm **Viết lại** để viết bản mới.'] });
        after.stop();
        continue;
      }

      let out;
      const items = own.filter((b) => b.k === 'p').map((b) => numbered(b.t)).filter(Boolean);
      const keys = (T0 ? T0.blocks : []).filter((b) => b.k === 'p').map((b) => numbered(b.t)).filter(Boolean);
      const notes = NOTES[id] || [];
      const stim = stimulusOf(own.filter((b) => !(b.k === 'tbl' && isBox(b) && boxParas(b).some((x) => /^\*\*Plan/.test(x)) && SENT[id])), img);
      const imageStim = own.find((b) => b.k === 'img') || (meta.image[id] ? { name: meta.image[id] } : null);
      const base = { instruction };

      if (EX[id]) {
        const { stage, title, instruction: own2, ...rest } = EX[id];
        out = { ...rest, instruction: own2 || instruction };
        if (stim && stim.kind !== 'table') out.stimulus = stim;
        else if (id === '1-11-2') out.stimulus = stim;
        if (IDEAS[id] || /^Step 2/.test(ex.name)) out.instruction = ideasInstruction(instruction);
      } else if (/^Step 1/.test(ex.name)) {
        const words = vocabRows(own);
        vocab.push(...words);
        out = { ...vocabMatch(words, id), instruction: `${instruction} The list is in “Lưu từ vào sổ” at the bottom of the lesson. Here, match each word or phrase with its meaning.`.trim() };
      } else if (/^Step 2/.test(ex.name)) {
        out = ideas(id, T0, instruction);
      } else if (SENT[id]) {
        const s = SENT[id];
        const plan = own.find((b) => b.k === 'tbl' && !isBox(b));
        out = {
          type: 'sentence_writing', autoGrade: false, responseSlots: s.slots, instruction,
          ...(stim ? { stimulus: stim } : plan ? { stimulus: { kind: 'text', rows: plan.rows.slice(1).map((r) => [unbold(r[0].join(' '))]) } } : {}),
          rubric: { minWords: s.min, targetStructures: s.targets, mustUse: s.use || Math.min(3, s.targets.length), checklist: s.check, sampleAnswer: T0 ? sampleOf(T0.blocks) : '' },
        };
      } else if (own.some((b) => b.k === 'p' && /\(\d+\)\s*\.{4,}/.test(clean(b.t)))) {
        out = gapPassage(own, keys);
      } else if (items.length && items.length === keys.length && !PARA[id]) {
        out = itemExercise(id, ex, instruction, own, items, keys, notes);
        if (imageStim) out.stimulus = { kind: 'image', imageUrl: img(imageStim.name) };
        else if (stim) out.stimulus = stim;
      } else if (id === '1-04-4') {
        out = {
          type: 'sentence_transform', freeWrite: true, autoGrade: false, instruction: 'Use your own ideas. Write the whole sentence.',
          items: items.map((it, i) => ({ id: `q${i + 1}`, prompt: unbold(it.t), free: true, cue: ['because', 'although', 'if'][i], useAny: [['because'], ['although'], ['if']][i], sampleAnswers: [meta.samples[id][i]], explanation: 'Phần viết thêm phải có chủ ngữ và động từ.' })),
        };
      } else {
        const r = range(instruction);
        const min = PARA[id] || (r && r[0]);
        if (!min) { warn.push(`${id} ${ex.name}: chưa có cách chuyển`); continue; }
        let sample = T0 ? sampleOf(T0.blocks) : '';
        if (meta.samples[id]) sample = meta.samples[id];
        const intro = /^Step 4/.test(ex.name);
        out = {
          type: 'paragraph_writing', autoGrade: false, instruction: intro && essayQ ? `${instruction}` : instruction,
          rubric: { minWords: min, ...(r ? { maxWords: r[1] } : {}), checklist: meta.checklist(id, ex.name, n), sampleAnswer: sample, targetStructures: [], bandFocus: [] },
        };
        const st = id === '1-09-5' ? { kind: 'text', rows: pairRows(own) } : stim;
        if (intro && essayQ) {
          const extra = st && st.kind === 'passage' ? `\n\n${st.text}` : '';
          out.stimulus = { kind: 'passage', text: `${asked(essayQ)}${extra}` };
        } else if (st) out.stimulus = st;
        if (id === '1-09-5' || id === '1-12-4') out.responseSlots = 2;
        if (id === '1-12-4') vocab.push(...vocabRows(own));
        if (id === '1-12-4') out.stimulus = { kind: 'passage', text: boxes.map((b) => boxParas(b).join('\n')).join('\n\n') };
        const prev = meta.planFrom[id];
        if (prev) {
          const ps = src.sections.find((s) => (exNo(s.head) || {}).n === prev);
          const box = ps.blocks.filter((b) => b.k === 'tbl' && isBox(b)).map((b) => boxParas(b).join('\n')).join('\n\n');
          const txt = [box, meta.planText[id]].filter(Boolean).join('\n\n');
          out.stimulus = { kind: 'passage', text: txt };
        }
      }
      if (meta.image[id]) out.stimulus = { ...(out.stimulus && out.stimulus.kind === 'passage' ? out.stimulus : { kind: 'image' }), imageUrl: img(meta.image[id]) };
      if (!out.stimulus && meta.planText[id]) out.stimulus = { kind: 'passage', text: meta.planText[id] };
      if (!out.stimulus && /^Step 2/.test(ex.name) && essayQ) out.stimulus = { kind: 'passage', text: asked(essayQ) };
      if (help && out.stimulus && out.stimulus.kind === 'passage') out.stimulus = { ...out.stimulus, text: `${out.stimulus.text}\n\n${help}` };
      // questions about the model essay: the essay next to them
      if (!out.stimulus && (/^Learn from the model/.test(ex.name) || /sample essay/.test(instruction))) {
        const text = modelEssay(si);
        if (text) out.stimulus = { kind: 'passage', text }; else warn.push(`${id} ${ex.name}: không thấy bài mẫu`);
      }
      if (caption && out.stimulus && !out.stimulus.caption) out.stimulus.caption = caption;
      if (meta.rubric[id]) Object.assign(out.rubric, meta.rubric[id]);
      const pick = choicesOf(own);
      const picked = out.items && out.items.filter((it, i) => pick[i]);
      if (picked && picked.length && out.type === 'sentence_transform') {
        const mc = out.items.map((it, i) => pick[i] && {
          id: it.id, prompt: it.prompt, options: pick[i].map(([k, text]) => ({ id: k, text })), answer: (/^([A-D])\./.exec(keys[i] ? unbold(keys[i].t) : '') || [])[1], explanation: it.explanation || '',
        }).filter(Boolean);
        out.items = out.items.filter((it, i) => !pick[i]);
        push({ ...base, ...out }, ex);
        push({ type: 'mcq', autoGrade: true, instruction: 'Choose the best answer.', items: mc }, { n: ex.n, name: `${ex.name} — choose the best answer` });
        continue;
      }
      push({ ...base, ...out }, ex);
    }
    // numbered item index → [[letter, text]…] of the A. B. C. lines under it
    function choicesOf(own) {
      const at = [];
      let last = -1;
      for (const b of own) {
        if (b.k !== 'p') continue;
        const m = /^([A-D])\.\s+(.+)$/.exec(unbold(b.t));
        if (numbered(b.t)) last++;
        else if (m && last >= 0) (at[last] = at[last] || []).push([m[1], m[2]]);
      }
      return at;
    }

    // (its "Ideas to help you" go under the question)
    function ideasInstruction(task) {
      return `First sort these ideas. Then plan your essay in the table on page ${here.page} of your book. ${task}`;
    }
    function ideas(id, T0, task) {
      const lines = (T0 ? T0.blocks : []).filter((b) => b.k === 'p').map((b) => clean(b.t)).filter((l) => /^(\*\*)?•/.test(l) || /^•/.test(unbold(l)));
      const groups = lines.map((l) => { const m = /^•\s*([^:]+):\s*([\s\S]+)$/.exec(unbold(l)); return m ? [m[1], m[2].split(/\s*;\s*/)] : null; }).filter(Boolean);
      if (groups.length !== 2) { warn.push(`${id}: ý brainstorm không tách được`); return { type: 'mcq', autoGrade: true, items: [] }; }
      const labels = IDEAS[id] || groups.map((g) => g[0].replace(/\*\*/g, '').trim());
      const rows = groups.flatMap(([, xs], g) => xs.map((x) => [x.replace(/\.$/, ''), 'AB'[g]]));
      return {
        type: 'categorize', autoGrade: true, instruction: ideasInstruction(task),
        categories: labels.map((label, i) => ({ id: 'AB'[i], label })),
        items: shuffled(rows, id).map(([text, category], i) => ({ id: `c${i + 1}`, text, category, explanation: '' })),
        ...(essayQ ? { stimulus: { kind: 'passage', text: asked(essayQ) } } : {}),
      };
    }
    // the last long boxed text printed before section `at`
    function modelEssay(at) {
      for (let i = at - 1; i >= 0; i--) {
        const box = src.sections[i].blocks.filter((b) => b.k === 'tbl' && isBox(b)).map((b) => boxParas(b).join('\n\n')).filter((t) => t.length > 800).pop();
        if (box) return box;
      }
      return '';
    }
    function pairRows(own) {
      const rows = [];
      for (const b of own) {
        if (b.k !== 'p') continue;
        const it = numbered(b.t);
        if (it) rows.push([unbold(it.t), '']);
        else if (rows.length && /^•/.test(unbold(b.t))) rows[rows.length - 1][1] += (rows[rows.length - 1][1] ? ' ' : '') + unbold(b.t).replace(/^•\s*/, '');
      }
      return rows;
    }
    // "(1) ……" inside a paragraph → one item per sentence that has a gap
    function gapPassage(own, keys) {
      const imgB = own.find((b) => b.k === 'img');
      const box = own.find((b) => b.k === 'tbl' && isBox(b));
      const text = own.filter((b) => b.k === 'p' && /\(\d+\)\s*\.{4,}/.test(clean(b.t))).map((b) => unbold(b.t));
      const its = [];
      let k = 0;
      for (const p of text) {
        for (const s of p.split(/(?<=[.!?])\s+(?=[A-Z(])/)) {
          const c = (s.match(/\(\d+\)\s*\.{4,}/g) || []).length;
          const prompt = s.replace(/\(\d+\)\s*\.{4,}/g, '____').replace(/\s+([.,])/g, '$1');
          if (!c) { if (its.length) its[its.length - 1].tail = `${its[its.length - 1].tail || ''} ${prompt}`; else its.push({ head: prompt }); continue; }
          its.push({ prompt, blanks: keys.slice(k, k + c).map((x) => ({ accept: [unbold(x.t)] })) });
          k += c;
        }
      }
      const items = [];
      let lead = '';
      for (const it of its) {
        if (it.head) { lead = `${it.head} `; continue; }
        items.push({ id: `g${items.length + 1}`, prompt: `${lead}${it.prompt}${it.tail || ''}`, blanks: it.blanks, explanation: '' });
        lead = '';
      }
      if (k !== keys.length) warn.push(`${code}: đoạn điền từ có ${k}/${keys.length} chỗ trống`);
      return { type: 'gap_fill', autoGrade: true, items, ...(imgB ? { stimulus: { kind: 'image', imageUrl: img(imgB.name) } } : box ? { stimulus: { kind: 'passage', text: boxParas(box).join('\n') } } : {}) };
    }
    function itemExercise(id, ex, instruction, own, items, keys, notes) {
      const hints = [];
      let last = -1;
      for (const b of own) {
        if (b.k !== 'p') continue;
        if (numbered(b.t)) last++;
        else if (/^Hint:/.test(unbold(b.t)) && last >= 0) hints[last] = unbold(b.t).replace(/^Hint:\s*/, '');
      }
      const A = keys.map((k) => answerParts(k.t));
      // choose between two words
      if (items.every((it) => /\([^()]+ \/ [^()]+\)/.test(it.t) && !/\.{5,}/.test(it.t))) {
        return {
          type: 'mcq', autoGrade: true, instruction: 'Choose the correct word.',
          items: items.map((it, i) => {
            const opts = /\(([^()]+ \/ [^()]+)\)/.exec(it.t)[1].split(' / ').map((x) => unbold(x));
            const right = opts.findIndex((o) => o.toLowerCase() === A[i].a.toLowerCase());
            if (right < 0) warn.push(`${id}/${i + 1}: đáp án "${A[i].a}" không có trong ${opts.join('|')}`);
            return { id: `q${i + 1}`, prompt: unbold(it.t).replace(/\([^()]+ \/ [^()]+\)/, '____'), options: opts.map((text, k) => ({ id: 'ABCDEF'[k], text })), answer: 'ABCDEF'[right], explanation: notes[i] || A[i].note };
          }),
        };
      }
      if (/Put the words in order/.test(ex.name)) {
        return {
          type: 'ordering', autoGrade: true, instruction: 'Put the words in order to make a correct sentence.',
          items: items.map((it, i) => {
            const tokens = unbold(it.t).split(' / ');
            // the order in which the pieces appear in the key
            const k = A[i].a.toLowerCase();
            const answer = tokens.slice().sort((a, b) => k.indexOf(a.toLowerCase()) - k.indexOf(b.toLowerCase()));
            if (answer.join(' ').toLowerCase() !== k.replace(/[.]$/, '')) warn.push(`${id}/${i + 1}: thứ tự không khớp "${answer.join(' ')}"`);
            return { id: `o${i + 1}`, prompt: '', tokens, answer, explanation: A[i].a };
          }),
        };
      }
      if (items.every((it) => /\.{5}/.test(it.t))) {
        const bank = /^(Write|Use|Complete the phrases)/.test(instruction) && /number, amount|Use these words|Use each word once|by or to/i.test(`${ex.name} ${instruction}`);
        const its = items.map((it, i) => {
          const prompt = unbold(it.t).replace(BLANK, '____').replace(/____ ?\./g, '____.');
          const count = (prompt.match(/____/g) || []).length;
          const parts = count > 1 ? A[i].a.split(/\s*[;–]\s*/) : [A[i].a];
          if (parts.length !== count) warn.push(`${id}/${i + 1}: ${count} chỗ trống, ${parts.length} đáp án (${A[i].a})`);
          return { id: `g${i + 1}`, prompt, blanks: parts.map((p) => ({ accept: p === '–' || p === '' ? ['no article', '-', '–', 'x', 'none'] : altSplit(p) })), explanation: notes[i] || A[i].note };
        });
        if (id === '1-08-1') {
          return { type: 'mcq', autoGrade: true, instruction: 'Choose a, an, the or – (no article).', items: its.map((it, i) => ({ id: `q${i + 1}`, prompt: it.prompt, options: ['a', 'an', 'the', '– (no article)'].map((text, k) => ({ id: 'ABCD'[k], text })), answer: { a: 'A', an: 'B', the: 'C', '–': 'D' }[A[i].a.toLowerCase()], explanation: it.explanation })) };
        }
        return { type: 'gap_fill', autoGrade: true, ...(bank ? {} : { exactMatch: true }), items: its };
      }
      if (/Correct the mistakes/.test(ex.name)) {
        return {
          type: 'error_correction', autoGrade: true, exactMatch: true, instruction: 'Each sentence has one mistake. Write the correct sentence.',
          items: items.map((it, i) => {
            const alts = altSplit(A[i].a);
            const accept = [...alts.slice(1), ...((ALSO[id] || {})[i] || [])];
            return { id: `q${i + 1}`, prompt: unbold(it.t), answer: alts[0], ...(accept.length ? { accept } : {}), explanation: notes[i] || A[i].note };
          }),
        };
      }
      // rewrite / join / translate / describe: the student writes the sentence,
      // AI compares its meaning with the book's answer
      return {
        type: 'sentence_transform', freeWrite: true, autoGrade: false,
        items: items.map((it, i) => {
          let prompt = unbold(it.t).replace(/^★\s*/, '★ ');
          let cue = hints[i] || '';
          let starter = '';
          let m = /\s*\(use: ([^()]+)\)\s*$/.exec(prompt) || (!cue && /\s*\(([^()]{2,40})\)\s*$/.exec(prompt));
          if (m && !/^\d/.test(m[1]) && /brackets|words given|patterns|structure/i.test(instruction + (m[0].includes('use:') ? 'brackets' : ''))) { cue = m[1]; prompt = prompt.slice(0, m.index); }
          m = /^([\s\S]+?)\s*→\s*([^→]+?)\s*…$/.exec(prompt);
          if (m && /begin with|given/i.test(instruction)) { prompt = m[1]; starter = m[2]; }
          const three = /three sentences/.test(instruction);
          return {
            id: `q${i + 1}`, prompt, ...(cue ? { cue } : {}), ...(starter ? { starter } : {}),
            sampleAnswers: three ? [A[i].a.replace(/\s+\/\s+/g, ' ')] : altSplit(A[i].a.replace(/\(to\) /, '')), explanation: notes[i] || A[i].note || '',
          };
        }),
      };
    }

    // ── number the steps, split the long ones ──
    const list = [];
    for (const s of steps) {
      if (s.link || !s.items || s.items.length <= 12 || s.type === 'mcq') { list.push(s); continue; }
      const size = Math.ceil(s.items.length / Math.ceil(s.items.length / 10));
      for (let i = 0, p = 1; i < s.items.length; i += size, p++) list.push({ ...s, title: `${s.title} (${p})`, items: s.items.slice(i, i + size) });
    }
    const links = [];
    const count = {};
    let order = 0;
    for (const s of list) {
      if (s.link) { links.push({ ...s.link, step: order }); continue; }
      const { stage, ...ex } = s;
      count[stage] = (count[stage] || 0) + 1;
      order++;
      const size = (ex.items || []).length;
      const e = {
        code: `${code}-${stage}${count[stage]}`, lessonCode: code, order, ...ex,
        source: 'original', skillTags: [no ? `task${src.task}` : 'reference', ex.type.replace(/_/g, '-')], difficulty: n,
        estimatedMinutes: ex.type === 'paragraph_writing' ? 15 : ex.type === 'sentence_writing' ? 10 : Math.max(3, Math.round(size * (ex.freeWrite ? 1.5 : 0.7))),
        points: size || cfg.points,
      };
      if (!e.instruction) e.instruction = meta.defaultInstruction(ex);
      e.instruction = unbold(e.instruction) === '' ? e.title : e.instruction;
      if (e.items) e.items.forEach((it) => { if (!it.explanation) delete it.explanation; });
      if (e.items && !e.items.length) warn.push(`${e.code}: không có câu nào`);
      exercises.push(e);
      pool.push(e);
    }

    // the teacher's model essay of this lesson (shown once the essay is handed in)
    // — it answers the essay written in class, not the homework one printed after it
    const inClass = links.find((x) => x.taskType === 2 && x.stage === 'P');
    if (tExtra.length && !inClass) warn.push(`${code}: bài mẫu không có đề viết trên lớp`);
    const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    const bookModels = tExtra.map((s) => ({
      kind: 'sample', title: cap(s.head.replace(/\s*\([\s\S]*\)/, '').replace(/^Full essay: /, '')), question: inClass ? inClass.question : lastT2,
      lines: s.blocks.filter((b) => b.k === 'p').map((b) => clean(b.t)).filter((t) => !/Appendix|Học viên viết|Dưới đây/.test(t)),
    })).filter((m) => m.lines.length);

    const seen = new Set();
    const words = vocab.filter((w) => w.meaning && !seen.has(w.word.toLowerCase()) && seen.add(w.word.toLowerCase()));
    const bank = !no && /vocabulary bank/i.test(src.title);
    lessons.push({
      code, moduleCode: `WR${n}-M${no ? Math.ceil(no / 4) : 5}`, order: no || 20 + 'ABCDEFG'.indexOf(key),
      title: no ? `Buổi ${no} — ${src.title}` : lm.title, titleEn: no ? `Task ${src.task}` : lm.titleEn,
      durationMinutes: no ? 90 : lm.minutes || 30, ...printed.of(key),
      objectives: no ? objectives : lm.objectives || [], keyLanguage: [],
      theory: [...before.done(), ...after.done()],
      bookModels,
      ...(words.length && !bank ? { vocabSave: { slot: 3, title: no ? `Quyển ${n} · Buổi ${no}` : `Quyển ${n}`, words: words.map(({ word, meaning, example }) => ({ word, meaning, example })) } } : {}),
      ...(links.length ? { practiceLinks: links } : {}),
      totalPoints: pool.reduce((a, e) => a + e.points, 0), exerciseCount: pool.length, published: true,
    });
  }

  return { course: { ...meta.course, code: COURSE }, modules: meta.modules, lessons, exercises, need: [...need], warn };
}

if (require.main === module) {
  const books = process.argv.slice(2).filter((a) => /^[123]$/.test(a));
  for (const n of books.length ? books : ['1', '2', '3']) {
    const r = build(+n);
    const dir = path.join(__dirname, '..', 'data', `writing${n}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'lessons.json'), JSON.stringify({ course: r.course, modules: r.modules, lessons: r.lessons }, null, 1));
    fs.writeFileSync(path.join(dir, 'exercises-all.json'), JSON.stringify({ exercises: r.exercises }, null, 1));
    fs.writeFileSync(path.join(dir, 'images.json'), JSON.stringify(r.need.sort(), null, 1));
    console.log(`writing${n}: ${r.lessons.length} buổi · ${r.exercises.length} bài · ${r.lessons.reduce((a, l) => a + (l.practiceLinks || []).length, 0)} bài viết trọn · ${r.need.length} ảnh`);
    r.warn.forEach((w) => console.log('  ⚠ ' + w));
  }
}
module.exports = { build, extract, lessonsOf, unbold };
