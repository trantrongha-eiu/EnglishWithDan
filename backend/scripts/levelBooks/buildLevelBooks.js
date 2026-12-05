'use strict';
// Builds the word lists of the 3 fixed level notebooks every student gets
// (utils/levelVocabBooks.js) into backend/data/levelBooks/<key>.json. The
// server reads those files; re-run this, commit the JSON and bump
// LEVEL_BOOKS[].version so existing students' books are re-laid (only when
// the word LIST changed: content-only fixes — examples, IPA — go through
// enrichLevelBooks.js, run at the end of --write, and need no bump).
//
//   node scripts/levelBooks/buildLevelBooks.js            # dry run: counts + samples
//   node scripts/levelBooks/buildLevelBooks.js --write
//
// A word sits in ONE book only (the first that takes it), easy → harder:
// IELTS 0–4.0 (ielts4): ~800 high-frequency words + common phrases
//   (scripts/levelBooks/basic/*.txt, hand-written), then Mindset 0 → 1
//   lesson vocab (scripts/data/mindset*/lessons-*.json vocabSave).
// IELTS 4–6+ (ielts6, ~2300): Mindset 2, ~300 common IELTS academic words
//   (basic/academic6.txt, Academic Word List 1–6, hand-written), the "IELTS Speaking – <topic>"
//   Vocab Topics (idioms excluded), then the Cambridge 15–21 paraphrase
//   units (VocabUnit) until it passes TARGET.
// IELTS 6–7+ (ielts7, ~2300): ~275 common band 7+ words (basic/academic7.txt:
//   aspiration, detrimental, alleviate…, hand-written), then Task 2 "Luyện đề tuần" vocabulary (Task2Topic,
//   active topics first), the idioms list ("IELTS Speaking – Idioms thông
//   dụng"), then the writing collocation Vocab Topics (Task 2 → Task 1) and
//   paraphrase units 4–6+ did not take, until it passes TARGET + the
//   academic words added (so those never push the other sources out).
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const WRITE = process.argv.includes('--write');
const TARGET = 2000;
const OUT = path.join(__dirname, '..', '..', 'data', 'levelBooks');
const BASIC_FILES = ['hf1.txt', 'hf2.txt', 'hf3.txt', 'phrases.txt'];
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

// basic/*.txt: "word | part of speech | meaning | example", # = comment
function basicWords(file) {
  const text = fs.readFileSync(path.join(__dirname, 'basic', file), 'utf8');
  return text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#')).map((l) => {
    const [word, partOfSpeech, meaning, example] = l.split('|').map((x) => clean(x));
    return { word, partOfSpeech, meaning, example };
  });
}

// basic/too-easy.txt: words everyone knows, comma- or line-separated
function tooEasyWords() {
  const text = fs.readFileSync(path.join(__dirname, 'basic', 'too-easy.txt'), 'utf8');
  return text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#'))
    .flatMap((l) => l.split(',')).map(key).filter(Boolean);
}

const lessonWord = (w) => ({ word: w.word, meaning: w.meaning, example: w.example, phonetic: w.ipa, partOfSpeech: w.partOfSpeech });

(async () => {
  await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const lessons = await db.collection('vocabularylessons')
    .find({ published: true }, { projection: { title: 1, order: 1, words: 1 } }).sort({ order: 1, _id: 1 }).toArray();
  const topics = await db.collection('task2topics')
    .find({}, { projection: { week: 1, orderIndex: 1, isActive: 1, vocabularyList: 1 } }).sort({ week: 1, orderIndex: 1, _id: 1 }).toArray();
  const units = await db.collection('vocabunits')
    .find({ isActive: { $ne: false } }, { projection: { title: 1, unitNumber: 1, words: 1 } }).sort({ unitNumber: 1 }).toArray();
  await mongoose.disconnect();

  // basic/too-easy.txt (hi, hello, yes, no…) are in no book: marked seen
  // up front, so every source skips them
  const seen = new Set(tooEasyWords());
  const report = { 'bỏ (too-easy.txt)': seen.size };

  // ── IELTS 0–4.0 ──
  const four = [];
  const add4 = makeAdder(four, seen);
  for (const f of BASIC_FILES) report[`4.0 ${f}`] = basicWords(f).filter(add4).length;
  for (const d of ['mindset0', 'mindset1']) report[`4.0 ${d}`] = mindsetWords(d).filter(add4).length;

  // ── IELTS 4–6+ ──
  const six = [];
  const add6 = makeAdder(six, seen);
  report['6+ mindset2'] = mindsetWords('mindset2').filter(add6).length;
  report['6+ academic6.txt'] = basicWords('academic6.txt').filter(add6).length;
  const target6 = TARGET + report['6+ academic6.txt'];
  const speakingTopics = lessons.filter((l) => /^IELTS Speaking – /.test(l.title) && l.title !== IDIOMS_TITLE);
  for (const l of speakingTopics) report[`6+ ${l.title}`] = (l.words || []).filter((w) => add6(lessonWord(w))).length;
  const unitWord = (w) => ({ word: w.word, meaning: w.meaning, example: w.example, phonetic: w.phonetic, partOfSpeech: w.partOfSpeech });
  const usedUnits = new Set();
  for (const u of units) {
    if (six.length >= target6) break;
    usedUnits.add(String(u._id));
    report[`6+ ${u.title}`] = (u.words || []).filter((w) => add6(unitWord(w))).length;
  }

  // ── IELTS 6–7+ ──
  const seven = [];
  const add7 = makeAdder(seven, seen);
  report['7+ academic7.txt'] = basicWords('academic7.txt').filter(add7).length;
  const target7 = TARGET + report['7+ academic7.txt'];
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
  ];
  for (const l of writingTopics) {
    if (seven.length >= target7) break;
    report[`7+ ${l.title}`] = (l.words || []).filter((w) => add7(lessonWord(w))).length;
  }
  for (const u of units.filter((x) => !usedUnits.has(String(x._id)))) {
    if (seven.length >= target7) break;
    report[`7+ ${u.title}`] = (u.words || []).filter((w) => add7(unitWord(w))).length;
  }

  console.table(report);
  console.log('IELTS 0–4.0:', four.length, '· IELTS 4–6+:', six.length, '· IELTS 6–7+:', seven.length, 'từ');
  console.log('4.0 mẫu:', four.slice(0, 2), four.slice(-2));
  console.log('6+ mẫu:', six.slice(0, 2), six.slice(-2));
  console.log('7+ mẫu:', seven.slice(0, 2), seven.slice(-2));
  const noEx = (l) => l.filter((w) => !w.example).length;
  console.log('thiếu ví dụ: 4.0', noEx(four), '· 6+', noEx(six), '· 7+', noEx(seven));

  if (WRITE) {
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'ielts4.json'), JSON.stringify(four, null, 0).replace(/},{/g, '},\n{'));
    fs.writeFileSync(path.join(OUT, 'ielts6.json'), JSON.stringify(six, null, 0).replace(/},{/g, '},\n{'));
    fs.writeFileSync(path.join(OUT, 'ielts7.json'), JSON.stringify(seven, null, 0).replace(/},{/g, '},\n{'));
    console.log('→ đã ghi', OUT);
    // hand fixes (basic/fixes.txt) + IPA from basic/ipa-cache.tsv
    require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'enrichLevelBooks.js'), '--write'], { stdio: 'inherit' });
  } else {
    console.log('(dry run — thêm --write để ghi file)');
  }
})().catch((e) => { console.error(e); process.exit(1); });
