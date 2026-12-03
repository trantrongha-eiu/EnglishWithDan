'use strict';
// Builds the word lists of the two fixed level notebooks every student gets
// ("IELTS 6+" / "IELTS 7+", utils/levelVocabBooks.js) into
// backend/data/levelBooks/ielts6.json + ielts7.json. The server reads those
// files; re-run this, commit the JSON and bump LEVEL_BOOKS[].version so
// existing students' books get the new words appended.
//
//   node scripts/levelBooks/buildLevelBooks.js            # dry run: counts + samples
//   node scripts/levelBooks/buildLevelBooks.js --write
//
// IELTS 6+ (~2000, easy → harder): Mindset 0 → 1 → 2 lesson vocab
//   (scripts/data/mindset*/lessons-*.json vocabSave), then the basic
//   "IELTS Speaking – <topic>" Vocab Topics until the book passes TARGET.
// IELTS 7+ (~2000): Task 2 "Luyện đề tuần" vocabulary (Task2Topic, active
//   topics first), the site's idioms list ("IELTS Speaking – Idioms thông
//   dụng"), then the writing collocation Vocab Topics (Task 2 → Task 1) and
//   the Speaking topics 6+ did not use, until it passes TARGET. A word already in 6+ is not repeated in 7+.
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const WRITE = process.argv.includes('--write');
const TARGET = 2000;
const OUT = path.join(__dirname, '..', '..', 'data', 'levelBooks');
const MINDSET = ['mindset0', 'mindset1', 'mindset2'];
const IDIOMS_TITLE = 'IELTS Speaking – Idioms thông dụng';

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const key = (s) => clean(s).toLowerCase().replace(/[’']/g, "'");
// Mindset 2 examples keep the book's paragraph letter ("D The Ambani…").
const cleanExample = (s) => clean(s).replace(/^[B-H]\s+(?=[A-Z])/, '');

function makeAdder(list, seen) {
  return (w) => {
    const word = clean(w.word);
    const meaning = clean(w.meaning);
    if (!word || !meaning || word.length > 80) return false;
    const k = key(word);
    if (seen.has(k)) return false;
    seen.add(k);
    const item = { word, meaning };
    const ex = cleanExample(w.example);
    if (ex) item.example = ex;
    if (clean(w.phonetic)) item.phonetic = clean(w.phonetic);
    if (clean(w.partOfSpeech)) item.partOfSpeech = clean(w.partOfSpeech);
    list.push(item);
    return true;
  };
}

function mindsetWords(dir) {
  const base = path.join(__dirname, '..', 'data', dir);
  const files = fs.readdirSync(base).filter((f) => /^lessons-u\d+\.json$/.test(f)).sort();
  const out = [];
  for (const f of files) {
    const j = JSON.parse(fs.readFileSync(path.join(base, f), 'utf8'));
    const lessons = Array.isArray(j) ? j : (j.lessons || []);
    for (const l of lessons) for (const w of (l.vocabSave && l.vocabSave.words) || []) out.push(w);
  }
  return out;
}

const lessonWord = (w) => ({ word: w.word, meaning: w.meaning, example: w.example, phonetic: w.ipa, partOfSpeech: w.partOfSpeech });

(async () => {
  await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const lessons = await db.collection('vocabularylessons')
    .find({ published: true }, { projection: { title: 1, order: 1, words: 1 } }).sort({ order: 1, _id: 1 }).toArray();
  const topics = await db.collection('task2topics')
    .find({}, { projection: { week: 1, orderIndex: 1, isActive: 1, vocabularyList: 1 } }).sort({ week: 1, orderIndex: 1, _id: 1 }).toArray();
  await mongoose.disconnect();

  const seen = new Set();
  const report = {};

  // ── IELTS 6+ ──
  const six = [];
  const add6 = makeAdder(six, seen);
  for (const d of MINDSET) {
    let n = 0;
    for (const w of mindsetWords(d)) if (add6(w)) n++;
    report[`6+ ${d}`] = n;
  }
  const speakingTopics = lessons.filter((l) => /^IELTS Speaking – /.test(l.title) && l.title !== IDIOMS_TITLE);
  const usedBy6 = new Set();
  for (const l of speakingTopics) {
    if (six.length >= TARGET) break;
    usedBy6.add(l.title);
    let n = 0;
    for (const w of l.words || []) if (add6(lessonWord(w))) n++;
    report[`6+ ${l.title}`] = n;
  }

  // ── IELTS 7+ ──
  const seven = [];
  const add7 = makeAdder(seven, seen);
  const t2 = (active) => {
    let n = 0;
    for (const t of topics.filter((x) => !!x.isActive === active)) {
      for (const v of t.vocabularyList || []) if (add7({ word: v.term, meaning: v.definitionVi, example: v.example })) n++;
    }
    return n;
  };
  report['7+ Task 2 tuần (active)'] = t2(true);
  const idioms = lessons.find((l) => l.title === IDIOMS_TITLE);
  if (!idioms) throw new Error(`Không thấy Vocab Topic "${IDIOMS_TITLE}"`);
  report['7+ idioms'] = (idioms.words || []).filter((w) => add7(lessonWord(w))).length;
  report['7+ Task 2 tuần (ẩn)'] = t2(false);
  const writingTopics = [
    ...lessons.filter((l) => /^Task 2 - .*\(Collocations\)/.test(l.title)),
    ...lessons.filter((l) => /^Task 1 - .*\(Collocations\)/.test(l.title)),
    // then the Speaking topics 6+ did not take (Describing People/Places…)
    ...speakingTopics.filter((l) => !usedBy6.has(l.title)),
  ];
  for (const l of writingTopics) {
    if (seven.length >= TARGET) break;
    let n = 0;
    for (const w of l.words || []) if (add7(lessonWord(w))) n++;
    report[`7+ ${l.title}`] = n;
  }

  console.table(report);
  console.log('IELTS 6+:', six.length, 'từ · IELTS 7+:', seven.length, 'từ');
  console.log('6+ mẫu:', six.slice(0, 3), six.slice(-2));
  console.log('7+ mẫu:', seven.slice(0, 3), seven.slice(-2));
  const noEx = (l) => l.filter((w) => !w.example).length;
  console.log('thiếu ví dụ: 6+', noEx(six), '· 7+', noEx(seven));

  if (WRITE) {
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'ielts6.json'), JSON.stringify(six, null, 0).replace(/},{/g, '},\n{'));
    fs.writeFileSync(path.join(OUT, 'ielts7.json'), JSON.stringify(seven, null, 0).replace(/},{/g, '},\n{'));
    console.log('→ đã ghi', OUT);
  } else {
    console.log('(dry run — thêm --write để ghi file)');
  }
})().catch((e) => { console.error(e); process.exit(1); });
