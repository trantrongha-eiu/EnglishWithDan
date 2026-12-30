/**
 * seedWritingBooksPrompts.js — the Writing prompts of the three IELTS Writing
 * books (Quyển 1 Band 4–5, Quyển 2 Band 5–6, Quyển 3 Band 6–7; 2026-12-30
 * edition) that the bank did not have: 23 Task 1 + 6 Task 2.
 *
 * Task 1: figure on R2, chartData for the AI grader, the book's model answer
 * with colour-coded sentence roles, a Vietnamese "Phân tích đề".
 * Task 2: the book's model essay, analysis, vocabulary, cover image.
 * Data: scripts/data/writingBooks2026/.
 *
 * Insert-only: a prompt already in the bank (same question, whatever the case
 * or spacing) is left untouched, so a rerun never overwrites an admin edit.
 *
 * Usage (from backend/):
 *   node scripts/seedWritingBooksPrompts.js             # dry run
 *   node scripts/seedWritingBooksPrompts.js --apply
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const WritingTask1 = require('../models/WritingTask1');
const WritingTask2 = require('../models/WritingTask2');
const mediaStore = require('../services/mediaStore');
const { highlightsFromSpec, splitSentences } = require('./data/task2SampleHighlights');

const APPLY = process.argv.includes('--apply');
const DATA = path.join(__dirname, 'data', 'writingBooks2026');
const IMG_DIR = path.join(__dirname, 'data', 'task1Images');
const TASK1 = require(path.join(DATA, 'task1.js'));
const TASK2 = require(path.join(DATA, 'task2.js'));
const SAMPLES1 = require(path.join(DATA, 'task1Samples.json'));
const SAMPLES2 = require(path.join(DATA, 'task2Samples.json'));

const ASK = 'Summarise the information by selecting and reporting the main features, and make comparisons where relevant.';
const L = (...xs) => xs.flat().join('\n');
const dash = xs => xs.map(x => `- ${x}`);
const dot = xs => xs.map(x => `• ${x}`);
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const question = s => norm(String(s).split(/\b(?:Summari[sz]e the information|Provide an overview)/i)[0]);
const NUM = ['①', '②', '③', '④', '⑤'];

function section(slug, title, content, spec) {
  const highlights = highlightsFromSpec(content, spec);
  const n = splitSentences(content).length;
  if (highlights.length !== n) throw new Error(`${slug} "${title}": spec "${spec}" tags ${highlights.length} of ${n} sentences`);
  return { title, content, highlights };
}

// Task 1 roles: Q paraphrase, O overview, T topic, D detail, C compare. A body
// opens with a topic sentence only when that sentence reports no figure (years
// and "Looking first at …" age ranges aside); every process sentence is a step.
const COMPARE = /\b(whereas|while|by contrast|in contrast|compared (with|to)|similarly|the same|opposite|than|twice as|unlike)\b/i;
function spec1(type, title, content) {
  const s = splitSentences(content);
  const all = c => `${c}0-${s.length - 1}`;
  if (title === 'Introduction') return all('Q');
  if (title === 'Overview') return all('O');
  if (type === 'process') return all('D');
  return s.map((x, i) => {
    const hasFigure = /\d/.test(x.replace(/\b(19|20)\d\d\b/g, ''));
    if (i === 0 && !hasFigure && !/^In \d{4}\b/.test(x)) return 'T0';
    return `${COMPARE.test(x) ? 'C' : 'D'}${i}`;
  }).join(' ');
}

function buildTask1(t) {
  const rows = SAMPLES1[t.slug];
  if (!rows || rows.length !== 4) throw new Error(`no sample for ${t.slug}`);
  const file = fs.readdirSync(IMG_DIR).find(f => f.replace(/\.[^.]+$/, '') === `book-${t.slug}`);
  if (!file) throw new Error(`no image for ${t.slug}`);
  const body = ([heading, lines, structures], i) => ({
    title: `${i + 2}. Body ${i + 1} – ${heading}`,
    content: L(dash(lines), '', 'Cấu trúc hay:', dash(structures)),
  });
  return {
    file,
    doc: {
      prompt: `${t.prompt} ${ASK}`,
      chartType: t.type,
      chartData: L(t.data),
      sampleSections: rows.map(([title, content]) => section(t.slug, title, content, spec1(t.type, title, content))),
      analysisSections: [
        { title: '1. Phân tích nhanh đề này', content: L(t.nhanh[0], '', 'Overview nên nói gì?', dash(t.nhanh[1]), '', 'Câu Overview mẫu:', rows[1][1]) },
        body(t.b1, 0),
        body(t.b2, 1),
        { title: '4. Checklist trước khi nộp', content: L(t.check.map((c, i) => `${NUM[i]} ${c}`)) },
        { title: '5. Nguồn bài mẫu', content: `Đề và bài mẫu lấy từ sách IELTS Writing – English with Dan, ${t.book}.${t.hypo ? ' Số liệu trong đề là số liệu giả định để luyện tập.' : ''}` },
      ],
      isActive: true,
    },
  };
}

function buildTask2(t) {
  const s = SAMPLES2[t.slug];
  if (!s || s.sample.length !== 4) throw new Error(`no sample for ${t.slug}`);
  const plan = (label, [heading, a, b]) => [`${label} — ${heading}:`, `• Ý 1: ${a}`, `• Ý 2: ${b}`];
  return {
    prompt: s.prompt,
    essayType: t.essayType,
    sampleSections: s.sample.map(([title, content], i) => section(t.slug, title, content, t.specs[i])),
    analysisSections: [
      { title: '1. Dạng bài & cách làm', content: L(`Dạng: ${t.dang}`, 'Bố cục 4 đoạn (~260–310 từ, ~40 phút): Mở bài → Thân bài 1 → Thân bài 2 → Kết bài (không thêm ý mới).') },
      { title: '2. Từ khóa trong đề cần paraphrase', content: L(t.kw, '→ Ở mở bài, viết lại các cụm này bằng cách diễn đạt khác; KHÔNG chép nguyên đề.') },
      { title: '3. Lập trường & dàn ý 2 thân bài', content: L(`Hướng bài: ${t.huong}`, '', plan('THÂN BÀI 1', t.b1), '', plan('THÂN BÀI 2', t.b2)) },
      { title: '4. Dẫn chứng & ngôn ngữ gợi ý', content: L('Ngôn ngữ Band 7+:', dot(t.lang), '', `Nguồn: sách IELTS Writing – English with Dan, Quyển 3 (Band 6–7), ${t.lesson}.`) },
    ],
    vocabularyList: t.vocab.map(([term, definitionVi, example]) => ({ term, definitionVi, example })),
    isActive: true,
  };
}

const dataUri = file => {
  const mime = file.endsWith('.png') ? 'image/png' : 'image/jpeg';
  return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
};

async function run() {
  // Validate everything before touching the database.
  const p1 = TASK1.map(t => ({ slug: t.slug, ...buildTask1(t) }));
  const p2 = TASK2.map(t => ({ t, doc: buildTask2(t) }));
  for (const p of p1) await new WritingTask1(p.doc).validate();
  for (const p of p2) await new WritingTask2(p.doc).validate();
  console.log(`[seedWritingBooksPrompts] ${APPLY ? 'APPLY' : 'DRY RUN'} — Task 1: ${p1.length}, Task 2: ${p2.length}`);

  if (APPLY && !mediaStore.useR2()) throw new Error('R2 is not configured — images must go to R2');

  await mongoose.connect(process.env.MONGO_URI);
  try {
    const bank1 = await WritingTask1.find({}).select('prompt').lean();
    const bank2 = await WritingTask2.find({}).select('prompt thumbnailUrl').lean();
    const has = (bank, prompt) => bank.find(x => question(x.prompt) === question(prompt));
    let created = 0;

    for (const { slug, file, doc } of p1) {
      const old = has(bank1, doc.prompt);
      const roles = doc.sampleSections.map(s => s.highlights.map(h => h.role[0]).join('')).join(' ');
      console.log(`${old ? `SKIP ${old._id}` : 'CREATE'}  T1 ${doc.chartType.padEnd(7)} ${slug.padEnd(30)} ${roles}`);
      if (old || !APPLY) continue;
      const imageUrl = (await mediaStore.uploadImage(dataUri(path.join(IMG_DIR, file)), 'writing-tasks')).url;
      await WritingTask1.create({ ...doc, imageUrl });
      created++;
    }
    for (const { t, doc } of p2) {
      const old = has(bank2, doc.prompt);
      const src = t.coverFrom && bank2.find(x => t.coverFrom.test(x.prompt) && x.thumbnailUrl);
      if (t.coverFrom && !src) throw new Error(`${t.slug}: no bank prompt with a cover matches ${t.coverFrom}`);
      console.log(`${old ? `SKIP ${old._id}` : 'CREATE'}  T2 ${doc.essayType}  ${t.slug}`);
      if (old || !APPLY) continue;
      const thumbnailUrl = src ? src.thumbnailUrl
        : await mediaStore.uploadCover(dataUri(path.join(DATA, t.coverFile)));
      await WritingTask2.create({ ...doc, thumbnailUrl });
      created++;
    }
    console.log(APPLY ? `Created ${created}.` : 'Dry run — pass --apply to write.');
  } finally {
    await mongoose.disconnect();
  }
}

run().catch(e => { console.error(e); process.exit(1); });
