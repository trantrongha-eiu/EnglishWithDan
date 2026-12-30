// Answer keys were checked against the Teacher's Books (teacherN.json); the
// suggested answers for the write-your-own PRACTICE boxes come from there too.
//
// Builds the 3 Speaking courses (one per Student's Book) as seed JSON:
//
//   py scripts/speakingBooks/extractPdf.py <book.pdf> speaking/extract/bookN.json
//   (same for the 3 Teacher's Books → speaking/extract/teacherN.json)
//   node scripts/speakingBooks/build.js [1 2 3] [--report]
//   node scripts/seedCourse.js speaking1 --dry      (then without --dry)
//
// Theory, model answers, samples, objectives and homework come straight from
// the books; the interactive exercises are practice1|2|3.js (the books'
// PRACTICE / MINI-DRILL boxes turned into self-marking exercises) plus two
// vocabulary exercises and the AI-graded speaking tasks generated here.
// Exercise codes carry the lesson-page section: V vocabulary, N useful
// language, G grammar, P pronunciation, S speaking, D Part 3 discussion.
'use strict';

const fs = require('fs');
const path = require('path');
const { X, G, E } = require('./dsl');
const { BOOKS, CUES, MOCKS, VOCAB_FIX } = require('./meta');

const EXTRACT = path.join(__dirname, '../../../speaking/extract');
const OUT = path.join(__dirname, '../data');
const args = process.argv.slice(2);
const REPORT = args.includes('--report');
const pad = (n) => String(n).padStart(2, '0');

// ── text ─────────────────────────────────────────────────────────────
const plain = (s) => String(s || '').replace(/\*\*/g, '').trim();
// Printed write-here lines: dropped at the end of a line, "…" inside a
// sentence ("My name is ___."). Also joins words the PDF broke at a hyphen
// ("entry- level"), and closes the gap between ↗ ↘ and a comma.
const clean = (s) => String(s || '')
  .replace(/_{3,}(?=[ \t]*[.,)?!]|[ \t]*[^\s_])/g, '…').replace(/[_…]{3,}|\.{5,}/g, '')
  .replace(/(?<![Ww]h)(?<=\p{L})- (?=(?!and |or )[a-z])/gu, '-').replace(/(?<=^|[\s/(*“])- (?=(?:s|es|ed|ing|ly|tion)(?![\w]))/g, '-').replace(/([↗↘]) (?=[,;.])/g, '$1').replace(/ (?=‿)/g, '').replace(/[ \t]{2,}/g, ' ').replace(/\*\*\s*\*\*/g, '').trim();
// The printed book points at its own lettered sections ("bảng B2", "phần D")
// and at boxes that are exercises here ("Practice 2"): say where that is on
// the lesson page. `kept` = the ### B1 / B2 headings this lesson still has.
const forWeb = (s, kept) => s
  .replace(/(dùng một cụm ★(?: hoặc ★★)?) trong bảng B2/g, '$1 trong bảng từ vựng của buổi')
  .replace(/trong bảng B(?!\d)/g, 'trong bảng từ vựng của buổi')
  .replace(/cụm B2(?!\d)/g, (m) => (kept.has('B2') ? m : 'cụm từ vựng của buổi'))
  .replace(/6 câu( Part 3)? ở Practice 2/g, '6 câu$1 ở bài tập “Six types of Part 3 question”')
  .replace(/khung A\.R\.E\. \(phần D\)/g, 'khung A.R.E. (thẻ PART 3 bên dưới)')
  .replace(/bằng phiếu ở phần D/g, 'bằng phiếu chấm ở thẻ PART 1 MOCK TEST')
  .replace(/Lấy từ phần D của buổi/g, 'Lấy từ thẻ PART 3 của buổi')
  .replace(/\(bảng phần A\)/g, '(bảng ở thẻ INPUT)')
  .replace(/ \(xem phần B\)/g, '')
  .replace(/cue card trong sách/g, 'cue card ở thẻ INPUT')
  .replace(/Phụ lục \d(?= —)/g, 'bài Phụ lục').replace(/Phụ lục \d/g, 'bài Phụ lục')
  .replace(/(Dùng prompt “[^”]+”) ở trên/g, '$1 ở thẻ “Luyện thêm với AI”')
  .replace(/\((B\d+(?:, B\d+)*)\)/g, (m, l) => `(Buổi ${l.replace(/B/g, '')})`)
  .replace(/★★ ★/g, '★★★').replace(/(\p{L})– (?=\p{L})/gu, '$1–');
function webBlocks(cards) {
  const kept = new Set(cards.flatMap((c) => c.blocks).filter((b) => b.k === 'h').map((b) => (/^([A-D]\d)\./.exec(b.t) || [])[1]));
  const fix = (v) => (typeof v === 'string' ? forWeb(v, kept) : Array.isArray(v) ? v.map(fix) : v);
  return cards.map((c) => ({ ...c, blocks: c.blocks.map((b) => ({ ...b, ...(b.lines ? { lines: fix(b.lines) } : {}), ...(b.rows ? { rows: fix(b.rows) } : {}) })) }));
}
// Final grammar check: other correct ways to fix the sentence
const FINAL_ACCEPT = {
  'My hometown change a lot.': ['My hometown changed a lot.'],
  'I would like learning guitar.': ['I would like to learn guitar.', "I'd like to learn guitar.", "I'd like to learn the guitar."],
  'I drink many coffee.': ['I drink lots of coffee.'],
  'I am boring at the mall.': ['I get bored at the mall.'],
  'Although he is rich, but he is kind.': ['He is rich, but he is kind.'],
  'In the past, there is many trees.': ['In the past, there were many trees.', 'In the past, there used to be many trees.', 'In the past, there used to be a lot of trees.'],
  'Although it is tiring, but I like it.': ['It is tiring, but I like it.'],
  'If I can go anywhere, I will go to Japan.': ['If I could go anywhere, I would go to Japan.'],
  'I would be very shy at school.': ['I was very shy at school.'],
  'I am working here since 2022.': ["I've worked here since 2022.", 'I have worked here since 2022.', 'I have been working here since 2022.'],
  'It is a good idea as long as it will be cheap.': ["It's a good idea as long as it's cheap."],
};
const empty = (s) => !plain(s) || /^[→▸•✔✘☐…\d.\s:]*$/.test(plain(s));
// a paragraph cut by a page break: "… quay lại ý" + "chính. Đổi vai."
function joinCut(blocks) {
  const out = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (b.k === 'p' && last && last.k === 'p' && /^\p{Ll}/u.test(b.t) && !/^(and explain|[a-z]\.)/.test(b.t)
      && /[\p{L}_]$/u.test(last.t.trim()) && !/^•/.test(last.t) && !/→| · .* · /.test(last.t)) last.t = `${last.t.trim()}${/_$/.test(last.t.trim()) ? '' : ' '}${b.t}`;
    else out.push(b.blocks ? { ...b, blocks: joinCut(b.blocks) } : { ...b });
  }
  return out;
}
// rows the student was meant to fill in by hand on paper
const filled = (rows) => rows.filter((r, i) => !i || r.some((c) => clean(c)));
const uniq = (a) => [...new Set(a)];

// ── printed pages ────────────────────────────────────────────────────
// { page, pageEnd } of a run of book blocks ({} when none carries a page)
function pagesOf(...blocks) {
  const seen = blocks.flat().filter((b) => b && b.page);
  if (!seen.length) return {};
  return { page: Math.min(...seen.map((b) => b.page)), pageEnd: Math.max(...seen.map((b) => b.pageEnd || b.page)) };
}
// Which printed box an exercise comes from: the one sharing the most of its
// questions (three words in a row), PRACTICE boxes first. No match → the
// GRAMMAR / PRONUNCIATION FOCUS box for those stages, else no page at all.
const wordsOf = (s) => plain(s).toLowerCase().replace(/[’']/g, '').match(/[\p{L}\p{N}]+/gu) || [];
const triples = (s) => { const w = wordsOf(s); return w.slice(2).map((_, i) => w.slice(i, i + 3).join(' ')); };
// Lines of a PRACTICE / MINI-DRILL box that none of the lesson's exercises ask
// (English only: the Vietnamese how-to lines are for paper).
const VI = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
function notAsked(box, list) {
  const have = new Set(list.flatMap((x) => JSON.stringify(x.items).split(/_{3,}|","|\\n/)).flatMap(triples));
  return flat(box.blocks).flatMap((l) => plain(l).split(/(?<=[.?!”])\s+(?=\d+\.\s)|_{3,}|…/)).filter((l) => !VI.test(l))
    .filter((l) => { const t = triples(l.replace(/^\d+\.\s*/, '')); return t.length && !t.some((x) => have.has(x)); });
}
const boxText = (b) => (b.k === 'table' ? b.rows.flat().join('\n') : b.k === 'box' ? [b.title, ...b.blocks.map(boxText)].join('\n') : b.t || '');
function exercisePages(ex, blocks) {
  const texts = ex.items.map((it) => [it.prompt, it.text, it.left, typeof it.answer === 'string' && it.answer.length > 1 ? it.answer : '', ...(Array.isArray(it.answer) ? it.answer : []),
    ...(it.options || []).filter((o) => o.id === it.answer).map((o) => o.text)].filter(Boolean).flatMap((t) => t.split(/_{3,}|\n/)).flatMap(triples));
  const focus = { gram: /^GRAMMAR FOCUS/, pron: /^PRONUNCIATION FOCUS/ }[ex.stage];
  let best = null;
  for (const b of blocks) {
    if (!b.page || (b.k !== 'box' && b.k !== 'table')) continue;
    const have = new Set(boxText(b).split('\n').flatMap(triples));
    const hits = texts.filter((t) => t.some((x) => have.has(x))).length;
    const t = plain(b.title || '');
    const w = focus && focus.test(t) ? 2 : /^(PRACTICE|MINI-DRILL)/.test(t) ? 1.5 : /^(SPEAKING TASK|CUE CARD|MOCK)/.test(t) ? 1.3 : /^(SAMPLE|HOMEWORK|MỤC TIÊU)/.test(t) ? 0.6 : 1;
    if (hits && (!best || hits * w > best.score)) best = { b, hits, score: hits * w };
  }
  if (best && best.hits >= Math.min(2, Math.ceil(ex.items.length / 3))) return pagesOf(best.b);
  return focus ? pagesOf(blocks.find((b) => b.k === 'box' && focus.test(plain(b.title)))) : {};
}

// "**BAND 6:** text" → heading line + text, the format the page groups by
function bandLines(lines) {
  return lines.flatMap((l) => {
    const m = /^(?:▸ )?\*\*BAND (\d(?:\.\d)?)\s*(\([^)]*\))?:?\*\*:?\s*(.*)$/i.exec(l);
    if (!m) return [l];
    const text = [m[2] ? `→ ${m[2].replace(/[()]/g, '')}` : '', m[3]].filter(Boolean);
    return [`**BAND ${m[1]}**`, ...text];
  });
}
// a box's paragraphs / tables as plain lines
const flat = (blocks) => blocks.flatMap((b) => (b.k === 'table'
  ? b.rows.map((r) => '• ' + r.map((c) => c.replace(/\n/g, ' ')).filter((c) => c.trim()).join(' — '))
  : [b.t || ''])).map(clean).filter((l) => !empty(l));

const TONE = { gold: 'tip', green: 'task', blue: 'task', navy: 'note', red: 'warn', purple: 'note' };

// the level column (★ must-use · ★★ · ★★★) when the book prints one
const vocabTable = (words) => {
  const lv = words.some((w) => w[3]);
  return { k: 'table', rows: [[...(lv ? ['Cấp'] : []), 'Cụm từ', 'Nghĩa', 'Câu mẫu'], ...words.map(([w, m, ex, l]) => [...(lv ? [l || ''] : []), `**${w}**`, m, ex || ''])] };
};

// ── book → theory blocks ─────────────────────────────────────────────
function toBlocks(items) {
  const out = [];
  const pushP = (line) => {
    const last = out[out.length - 1];
    if (last && last.k === 'p') last.lines.push(line); else out.push({ k: 'p', lines: [line] });
  };
  for (const b of items) {
    if (/^h/.test(b.k)) out.push({ k: 'h', t: plain(b.t) });
    else if (b.k === 'p') { const t = clean(b.t); if (!empty(t)) pushP(t); }
    else if (b.k === 'table') { const rows = filled(b.rows); if (rows.length > 1 || b.rows.length < 2) out.push({ k: 'table', rows: rows.map((r) => r.map((c) => clean(c))) }); }
    else if (b.k === 'vocab') { if (b.words.length) out.push(vocabTable(b.words)); }
    else if (b.k === 'box') out.push(...boxBlocks(b, plain(b.title), TONE[b.tone] || 'note'));
  }
  // a sub-heading left with nothing under it
  return out.filter((b, i) => !(b.k === 'h' && (!out[i + 1] || out[i + 1].k === 'h')));
}
// a box may hold tables: split it around them
function boxBlocks(box, title, tone) {
  const out = [];
  let lines = [];
  const flush = () => {
    if (lines.length || (!out.length && title)) out.push({ k: 'box', tone, ...(out.length ? {} : { t: title }), lines });
    lines = [];
  };
  for (const b of box.blocks) {
    if (b.k === 'table') {
      const rows = filled(b.rows);
      if (rows.length < 2 && b.rows.length > 1) continue;
      flush();
      out.push({ k: 'table', rows: rows.map((r) => r.map((c) => clean(c))) });
    } else {
      const t = clean(b.t);
      if (!empty(t)) lines.push(t);
    }
  }
  if (lines.length) flush();
  return out.filter((b) => b.k !== 'box' || b.t || b.lines.length);
}

// ── vocabulary table → [[word, meaning, example, level]] ────────────────────
function vocabOf(t) {
  if (t.k !== 'table') return null;
  const head = t.rows[0].map(plain);
  const w = head.findIndex((c) => /^(Cụm từ|Collocation)/i.test(c));
  const m = head.findIndex((c) => /^Nghĩa/i.test(c));
  const e = head.findIndex((c) => /^(Câu mẫu|Ví dụ)/i.test(c));
  if (w < 0 || m < 0 || e < 0) return null;
  const lv = head.findIndex((c) => /^Cấp/i.test(c));
  return t.rows.slice(1).map((r) => [...[w, m, e].map((i) => plain(clean(r[i])).replace(/\n/g, ' ').replace(/(\w)- (?=\w)/g, '$1-')), ...(lv < 0 ? [] : [plain(r[lv]).replace(/\s+/g, '')])]);
}

// ── samples → { question: answer } ───────────────────────────────────
function qaOf(box) {
  const out = [];
  let q = null;
  for (const b of box.blocks) {
    const t = clean(b.t);
    if (empty(t)) continue;
    const m = /^\*\*((?:Q?\d+\.\s*)?[^*]+?[?.])\s*((?:\[[^\]]+\]|\([^)]*\)|·.*)\s*)?\*\*\s*(.*)$/s.exec(t);
    const isQ = m && !/^\[[^\]]+\]\s*$/.test(m[1]) && /\?/.test(m[1]);
    if (isQ) {
      q = { q: m[1].replace(/^Q?\d+\.\s*/, '').replace(/^\[[^\]]+\]\s*/, '').replace(/\s*\[[^\]]+\]\s*$/, '').trim(), a: [] };
      out.push(q);
      if (m[3]) q.a.push(m[3]);
    } else if (q) q.a.push(t);
  }
  return out.filter((x) => x.a.length).map((x) => ({ q: x.q, a: x.a.join('\n\n') }));
}
const longTurn = (box) => box.blocks.map((b) => clean(b.t)).filter((t) => t && !/^\*{0,2}Cue card/.test(t)).join('\n\n');

// ── vocabulary exercises ─────────────────────────────────────────────
const IRREG = { be: 'am|is|are|was|were|been|being', have: 'has|had|having', take: 'takes|took|taken|taking', get: 'gets|got|getting', go: 'goes|went|gone|going', keep: 'keeps|kept', make: 'makes|made|making', give: 'gives|gave|giving', hang: 'hangs|hung', run: 'runs|ran|running', do: 'does|did|doing|done', grow: 'grows|grew', stand: 'stands|stood', spend: 'spends|spent', put: 'putting', set: 'setting', break: 'breaks|broke|broken', catch: 'catches|caught', win: 'wins|won|winning', feel: 'feels|felt', bring: 'brings|brought', lose: 'loses|lost|losing', find: 'finds|found', fall: 'falls|fell|fallen', see: 'sees|saw|seen', pay: 'pays|paid', learn: 'learnt', meet: 'meets|met|meeting', a: 'an|the|my|his|her|our|their|this', the: 'a|an|this|that|my|our|their', my: 'your|his|her|our|their', your: 'my|his|her|our|their', oneself: 'myself|yourself|himself|herself|ourselves|themselves', somebody: '\\S+', someone: '\\S+', sb: '\\S+', 'one’s': 'my|your|his|her|our|their', "one's": 'my|your|his|her|our|their', 'i’m': 'he’s|she’s|we’re|I am' };
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function findIn(phrase, example) {
  const variants = phrase.replace(/\([^)]*\)/g, ' ').replace(/…|\.\.\./g, ' ').split(/\s+\/\s+|\s+·\s+/).map((s) => s.replace(/[.,?!]+$/, '').trim()).filter((s) => s.length > 2);
  for (const v of variants) {
    const parts = v.split(/\s+/).map((w) => {
      const lw = w.toLowerCase();
      const irr = IRREG[lw];
      const stem = /e$/.test(lw) ? reEsc(w.slice(0, -1)) + '(?:e|es|ed|ing)' : /[^aeiou]y$/.test(lw) ? reEsc(w.slice(0, -1)) + '(?:y|ies|ied|ying)' : reEsc(w) + '(?:s|es|ed|ing|[a-z]ed|[a-z]ing)?';
      return '(?:' + stem + (irr ? '|' + irr : '') + ')';
    });
    const m = new RegExp('(?<![\\w’-])' + parts.join('\\s+') + '(?![\\w’])', 'i').exec(example);
    if (m) return m[0];
  }
  return null;
}
function vocabExercises(words) {
  const out = [];
  const pick = words.slice(0, 8);
  out.push(X('vocab', 'Match the phrases with their meanings', 'Match each phrase from the lesson with its Vietnamese meaning.',
    pick.map(([w, m, ex]) => [w, m, `**${w}** = ${m}.${ex ? ` Ví dụ: ${ex}` : ''}`])));
  // words the first exercise left out come first
  const rows = [];
  const used = new Set();
  for (const [w, m, ex] of [...words.slice(8), ...words.slice(0, 8)]) {
    if (rows.length === 8 || !ex) continue;
    const hit = (findIn(w, ex) || '').replace(/[.,!?]+$/, '');
    if (!hit || /^(her|him) /i.test(hit) || used.has(hit.toLowerCase()) || hit.length > 34) continue;
    used.add(hit.toLowerCase());
    // the meaning is the clue: two adjectives can both fit the sentence
    rows.push([`${ex.replace(hit, '____')} (${m})`, [hit], `**${w}** = ${m}.`]);
  }
  if (rows.length >= 4) out.push(G('vocab', 'Use the phrases in sentences', 'Complete each sentence with a phrase from the box. Use the Vietnamese meaning in brackets as a clue.', rows));
  return out;
}

// ── speaking exercises ───────────────────────────────────────────────
const TIMES = {
  1: { p1: '15–25 seconds', p2: '75–90 seconds', p3: '25–35 seconds', f1: 'O.R.E. (Opinion → Reason → Example)', f3: 'A.R.E. (Answer → Reason → Example)' },
  2: { p1: '20–30 seconds', p2: 'about 2 minutes', p3: '35–50 seconds', f1: 'the pattern of this lesson, with one real detail', f3: 'the Part 3 frame of this lesson' },
  3: { p1: '20–30 seconds', p2: 'about 2 minutes', p3: '45–75 seconds', f1: 'a natural opening, a real reason and one specific detail', f3: 'a clear position, a developed reason and a concrete example' },
};
const sayTime = (s) => s.replace('seconds', 'giây').replace('about 2 minutes', 'khoảng 2 phút');
const speaking = (stage, part, title, instruction, items, prep, rubric) => ({
  stage, type: 'speaking_response', title, instruction, autoGrade: false, speakingPart: part, speakingPrepSeconds: prep,
  items: items.map((it, i) => ({ id: `s${i + 1}`, prompt: it.q, ...(it.a ? { sampleAnswer: it.a, sampleSource: 'book' } : {}) })),
  rubric,
});

// ── Teacher's Book: suggested answers to a PRACTICE box, without the
// marking notes meant for the teacher ────────────────────────────────
function teacherAnswers(n) {
  const src = JSON.parse(fs.readFileSync(path.join(EXTRACT, `teacher${n}.json`), 'utf8'));
  const out = {};
  let no = 0;
  for (const b of src) {
    const m = b.k === 'p' && /BUỔI (\d\d)\*\*$/.exec(b.t);
    if (m) no = +m[1];
    const p = b.k === 'box' && /^(?:ĐÁP ÁN — Practice|PRACTICE) (\d)/.exec(plain(b.title));
    if (!no || !p || (n < 3 && !/^ĐÁP ÁN/.test(plain(b.title)))) continue;
    out[`${no}.${p[1]}`] = flat(b.blocks)
      .filter((l) => !/^(?:Bài tự do\.\s*)?(→\s*)?(Chấm|Kiểm tra|Lưu ý|Đáp án này|Nhắc|Mẹo chữa|Hỏi|Chấp nhận|Mục đích|Kế hoạch chưa đạt)/.test(plain(l)))
      .map((l) => l.replace(/^(\**)Bài tự do\.\s*(\**)\s*/, '$1$2').replace(/^\*\*\*\*/, '')).filter((l) => !empty(l));
  }
  return out;
}

// ── one book ─────────────────────────────────────────────────────────
function build(n) {
  const B = BOOKS[n];
  const src = joinCut(JSON.parse(fs.readFileSync(path.join(EXTRACT, `book${n}.json`), 'utf8')));
  const practice = require(`./practice${n}`);
  const extraVocab = n === 3 ? require('./vocab3') : {};
  const teacher = teacherAnswers(n);
  const T = TIMES[n];
  const P = `SP${n}`;
  const report = { dropped: [], kept: [], suggested: [], noSample: [], vocab: [], noPage: [], rest: [] };

  // split into lessons + appendix
  const raw = {};
  const appendix = [];
  let cur = null;
  for (const b of src) {
    const m = b.k === 'p' && /BUỔI (\d\d)\*\*$/.exec(b.t);
    if (m) { cur = raw[+m[1]] = [b]; continue; }
    if (/^h[12]$/.test(b.k) && /^PHỤ LỤC/.test(b.t)) cur = appendix;
    if (b.k === 'h1' && /^PHASE/.test(b.t)) { cur = null; continue; }
    if (cur) cur.push(b);
  }

  const lessons = [];
  const exercises = [];
  const addExercises = (code, list) => {
    const STAGES = { vocab: 'V', lang: 'N', gram: 'G', pron: 'P', speak: 'S', p3: 'D' };
    const order = Object.keys(STAGES);
    const sorted = list.map((x, i) => [x, i]).sort((a, b) => order.indexOf(a[0].stage) - order.indexOf(b[0].stage) || a[1] - b[1]).map((x) => x[0]);
    const count = {};
    let total = 0;
    sorted.forEach(({ stage, ...x }, i) => {
      const k = STAGES[stage];
      count[k] = (count[k] || 0) + 1;
      const points = x.type === 'speaking_response' ? 10 : x.items.length;
      total += points;
      exercises.push({ code: `${code}-${k}${count[k]}`, lessonCode: code, order: i + 1, ...x, points });
    });
    return { exerciseCount: sorted.length, totalPoints: total };
  };

  for (let no = 1; no <= 16; no++) {
    const code = `${P}-L${pad(no)}`;
    const blocks = raw[no];
    if (!blocks) throw new Error(`Quyển ${n}: không thấy Buổi ${no}`);
    const title = plain(blocks.find((b) => b.k === 'h1').t);

    // goals box
    const goal = blocks.find((b) => b.k === 'box' && /^MỤC TIÊU/.test(b.title));
    const sec = { goals: [], target: [], output: [], errors: [] };
    let into = null;
    for (const b of goal.blocks) {
      const t = clean(b.t);
      if (/^\*\*Mục tiêu/.test(t)) into = 'goals';
      else if (/^\*\*Target language/i.test(t)) into = 'target';
      else if (/^\*\*Target output/i.test(t)) into = 'output';
      else if (/^\*\*Lỗi thường gặp/.test(t)) into = 'errors';
      else if (/^\*\*(Lộ trình|Time)/.test(t)) into = null;
      else if (into && !empty(t)) sec[into].push(t);
    }
    const objectives = sec.goals.map((t) => { const s = plain(t.replace(/^☐\s*/, '')); return s[0].toUpperCase() + s.slice(1); });
    const keyLanguage = sec.target.join(' · ').split(/\s+·\s+/).map(plain).filter(Boolean);

    // theory / models / samples / homework
    const theory = [];
    const homework = [];
    const models = [];
    const samples = [];
    const boxes = [];
    const own1 = [];
    const left = [];
    let words = [];
    let topic = ''; // "PART 1 · Food, Drink & Cooking"
    let card = null;
    let skipBroken = false;
    let inSamples = false;
    for (let b of blocks) {
      if (b.k === 'h1' || b === goal || b === blocks[0]) continue; // blocks[0] = "BUỔI 05"
      if (b.k === 'p' && !card && /^(PART|Part|FULL TEST)\b/.test(plain(b.t))) { topic = topic || `**${plain(clean(b.t))}**`; continue; }
      if (b.k === 'h2') {
        skipBroken = false;
        if (/^SAMPLE ANSWERS/.test(b.t)) { card = null; inSamples = true; continue; }
        inSamples = false;
        card = { page: b.page, title: plain(b.t).replace(/^[A-Z]\d?\.\s*/, '').replace(/\s*—\s*\d+ items.*$/, ''), items: [] };
        theory.push(card);
        // 2.12: the environment table came out as loose text
        if (n === 2 && no === 12 && /10 items/.test(b.t)) { skipBroken = true; card.items.push({ k: 'vocab', words: [] }); }
        continue;
      }
      if (b.k === 'box') {
        const t = plain(b.title);
        skipBroken = false;
        boxes.push(b);
        if (/^SAMPLE/.test(t)) { samples.push(b); continue; }
        if (/^(MODEL|UPGRADE)/.test(t)) {
          const lines = bandLines(b.blocks.map((x) => clean(x.t)).filter((l) => l && !/^→\s*$/.test(l)));
          const [, tail] = /^[^—]*—\s*(.*)$/.exec(t) || [];
          let question = '';
          if (/^(Cue card:|You should say:)/.test(plain(lines[0]))) {
            const l = plain(lines.shift());
            question = /^You should/.test(l) ? `${tail}\n${l}` : l.replace(/^Cue card:\s*/, '');
          } else if (/^UPGRADE/.test(t)) question = plain(lines.shift()).replace(/^(Part \d question|Question):\s*/, '');
          else if (tail && !/^Band \d/.test(tail)) question = tail;
          else if (CUES[n][no]) { const c = blocks.find((x) => x.k === 'box' && /^CUE CARD/.test(x.title)); question = c ? flat(c.blocks).map(plain).join('\n') : ''; }
          models.push({ kind: /^UPGRADE/.test(t) ? 'upgrade' : 'model', title: t, question, lines, ...pagesOf(b) });
          continue;
        }
        if (/^(GRAMMAR|PRONUNCIATION) FOCUS/.test(t)) {
          theory.push({ title: /^GRAMMAR/.test(t) ? 'Grammar focus' : 'Pronunciation focus', sub: (/—\s*(.*)$/.exec(t) || [])[1], ...pagesOf(b), items: b.blocks });
          continue;
        }
        if (/^(HOMEWORK|EXIT TICKET|LUYỆN VỚI AI|TỰ ĐÁNH GIÁ|SAU KHI THI|HỒ SƠ LỖI|KẾ HOẠCH CỦA TÔI)/.test(t)) { homework.push(b); continue; }
        if (/^(PRACTICE|MINI-DRILL)/.test(t)) {
          // write-your-own tasks stay as reading; the rest are exercises now
          const own = /60 giây|10 giây|chính bạn|của (tôi|bạn)|mini-story|Mindmap|khung|Vẽ|quê bạn|Món của|làm thật|4 kỹ thuật/i.test(t);
          (own ? report.kept : report.dropped).push(`${n}.${pad(no)} ${t}`);
          const key = `${no}.${(/PRACTICE (\d)/.exec(t) || [])[1]}`;
          if (!own) { left.push([b, t, key]); continue; }
          if (teacher[key] && teacher[key].length) { own1.push([t, teacher[key]]); report.suggested.push(key); }
        }
      }
      if (skipBroken) continue;
      const v = vocabOf(b);
      if (v) { words.push(...v); b = { k: 'vocab', words: v }; }
      if (!card) { if (inSamples || samples.length) continue; card = { title: 'Bắt đầu buổi học', items: [] }; theory.push(card); }
      card.items.push(b);
    }
    const fix = (VOCAB_FIX[n] || {})[no];
    const lists = theory.flatMap((c) => c.items).filter((b) => b.k === 'vocab');
    if (fix) { words = fix; lists.forEach((b, i) => { b.words = i ? [] : fix; }); }
    const inBook = words.length;
    if (extraVocab[no]) words = [...words, ...extraVocab[no].filter(([w]) => !words.some((x) => { const k = (y) => y.toLowerCase().replace(/\([^)]*\)|\b(a|an|the|sb|somebody|someone)\b|…|\.\.\./g, ' ').replace(/\s+/g, ' ').trim(); return k(x[0]).includes(k(w)) || k(w).includes(k(x[0])); }))];
    words = words.filter((w) => w[0] && w[1]);
    // words picked from the lesson's texts (Quyển 3): their own card
    const extra = lists.some((b) => b.words.length) ? words.slice(inBook) : words;
    if (extra.length) theory.push({ title: 'Từ vựng cần nhớ của buổi', items: [{ k: 'vocab', words: extra }] });
    report.vocab.push(`${pad(no)}:${words.length}`);

    const theoryCards = theory.map((c) => ({ src: 'book', title: c.title, ...(c.sub ? { titleEn: c.sub } : {}), ...pagesOf(c, c.items), blocks: toBlocks(c.items) })).filter((c) => c.blocks.length);
    if (sec.errors.length || sec.output.length) {
      theoryCards.unshift({
        src: 'book', title: 'Đích đến & lỗi cần tránh', ...pagesOf(goal), blocks: [
          ...(topic ? [{ k: 'p', lines: [topic] }] : []),
          ...(sec.output.length ? [{ k: 'box', tone: 'goal', t: 'Cuối buổi bạn nói được', lines: sec.output }] : []),
          ...(sec.errors.length ? [{ k: 'box', tone: 'warn', t: 'Lỗi thường gặp cần tránh', lines: sec.errors }] : []),
        ],
      });
    }
    const HW = [[/^EXIT/, 'Exit ticket — tự kiểm tra cuối buổi'], [/^HOMEWORK/, 'Homework — bài tập về nhà'], [/^LUYỆN VỚI AI/, 'Luyện thêm với AI']];
    const rank = (b) => { const i = HW.findIndex(([re]) => re.test(b.title)); return i < 0 ? 9 : i; };
    for (const b of homework.slice().sort((a, c) => rank(a) - rank(c))) {
      const t = plain(b.title);
      const named = HW[rank(b)];
      const blocksOut = boxBlocks(b, '', 'task').map((x) => { const y = { ...x }; if (!y.t) delete y.t; return y; });
      if (blocksOut.length) theoryCards.push({ src: 'homework', title: named ? named[1] : t[0] + t.slice(1).toLowerCase(), ...(/—\s*(.*)$/.test(t) && named && rank(b) === 2 ? { titleEn: /—\s*(.*)$/.exec(t)[1] } : {}), ...pagesOf(b), blocks: blocksOut });
    }

    // PRACTICE / MINI-DRILL boxes the exercises only partly cover: in full, with
    // the suggested answers, for the student to do in a notebook
    const asked = [...practice[no]];
    const rest = left.filter(([b]) => notAsked(b, asked).length >= 2);
    if (rest.length) {
      theoryCards.push({ src: 'homework', title: 'Bài luyện trong sách — tự làm vào vở', ...pagesOf(rest.map(([b]) => b)), blocks: rest.flatMap(([b, t]) => boxBlocks(b, t.replace(/ \(cả lớp[^)]*\)$/, ''), 'task'))
        // "1. … 2. … 3. …" on one printed line → a line each
        .map((x) => (x.lines ? { ...x, lines: x.lines.flatMap((l) => (/^\d\. /.test(l) ? l.split(/\s+(?=\d\. \p{Lu})/u) : [l])) } : x)) });
      for (const [, t, key] of rest) if (teacher[key] && teacher[key].length) own1.push([t, teacher[key]]);
    }
    report.rest.push(...rest.map(([b, t, key]) => `${n}.${pad(no)} ${t} — ${notAsked(b, asked).length}${teacher[key] ? ' (có gợi ý)' : ''}`));
    if (own1.length) theoryCards.push({ src: 'homework', title: 'Đáp án gợi ý cho bài tự viết', blocks: own1.map(([t, lines]) => ({ k: 'box', tone: 'note', t, lines })) });

    // ── exercises ──
    const list = [];
    const vocabPages = inBook ? pagesOf(blocks.filter((b) => vocabOf(b))) : {};
    if (words.length >= 4) list.push(...vocabExercises(words).map((x) => ({ ...x, ...vocabPages })));
    list.push(...practice[no]);

    const ticks = uniq(boxes.filter((b) => /^SPEAKING TASK/.test(b.title)).flatMap((b) => b.blocks)
      .map((b) => b.t || '').filter((t) => /☐/.test(t) && /(tick|chấm|đếm)/i.test(t))
      .flatMap((t) => plain(t).split('☐').slice(1)).map((s) => clean(s).replace(/[.;]$/, '').trim()).filter((s) => s.length > 3)).slice(0, 6);
    const rubric = (extra) => ({
      targetStructures: keyLanguage.slice(0, 6),
      checklist: uniq([extra, ...ticks, ...(ticks.length < 2 ? ['Có lý do rõ ràng và ít nhất một chi tiết hoặc ví dụ thật', 'Dùng đúng ít nhất một cụm của buổi học', 'Phát âm rõ đuôi từ, ngắt theo cụm ý'] : [])]).slice(0, 6),
      commonErrors: (sec.errors.length ? sec.errors.map((t) => plain(t).replace(/^✘\s*/, '')) : ['Trả lời cụt rồi im lặng', 'Đọc lại bài đã học thuộc', 'Mở đầu câu nào cũng giống nhau']).slice(0, 4),
    });

    const part = (b) => (/Part 1 & Part 3/.test(b.title) ? 13 : /Part 2|Exit ticket$/.test(b.title) ? 2 : /Part 3|Speaking Task 3 \(/.test(b.title) && !/Part 1/.test(b.title) ? 3 : 1);
    const p1 = []; const p3 = []; let p2 = null;
    for (const s of samples) {
      if (/Câu hỏi phụ|Band 5 → Band 6/.test(s.title)) continue;
      const k = part(s);
      if (k === 2) p2 = longTurn(s);
      else if (k === 13) { const qa = qaOf(s); p1.push(qa.slice(0, 2)); p3.push(qa.slice(2)); } else (k === 3 ? p3 : p1).push(qaOf(s));
    }
    // two sample boxes: a few questions from each
    const mix = (groups, max) => { const out = []; for (let i = 0; out.length < max && groups.some((g) => g[i]); i++) for (const g of groups) if (g[i] && out.length < max) out.push(g[i]); return out; };
    const mocks = (MOCKS[n] || {})[no] || [];
    const q1 = mix(p1, mocks.length ? 3 : no === 4 || no === 3 ? 4 : 5);
    if (q1.length) list.push(speaking('speak', 1, 'Part 1: answer the questions', `Record your answer to each question, ${T.p1} each, using ${T.f1}. The AI marks you on the four IELTS criteria.`, q1, 5, rubric(`Mỗi câu dài ${sayTime(T.p1)}, trả lời thẳng câu hỏi ngay câu đầu`)));
    for (const [t, prt, qs] of mocks) list.push(speaking('speak', prt, t, 'Answer like in the real test: one recording per question, no notes, no restarting.', qs.map((q) => ({ q })), 0, rubric('Trả lời ngay, không dừng quá 3 giây, không đọc bài học thuộc')));
    const cue = CUES[n][no];
    if (cue) {
      if (!p2 && !(n === 3 && no === 5)) report.noSample.push(`${n}.${no} part 2`);
      list.push(speaking('speak', 2, mocks.length ? 'Part 2: long turn (mock test)' : 'Part 2: long turn', `You have one minute to prepare: write keywords, not sentences. Then speak for ${T.p2}. The AI marks you on the four IELTS criteria.`, [{ q: cue, a: p2 }], 60, rubric(`Nói đủ ${sayTime(T.p2)}, trả lời hết các gợi ý trên cue card`)));
    }
    const q3 = mix(p3, n === 3 && !cue && !p1.length ? 4 : 3);
    if (q3.length) list.push(speaking('p3', 3, 'Part 3: discussion', `Record your answer to each question, ${T.p3} each, using ${T.f3}. Talk about people in general, not only yourself.`, q3, 10, rubric(`Mỗi câu dài ${sayTime(T.p3)}, nói về mọi người / xã hội chứ không chỉ về mình`)));

    list.forEach((x, i) => {
      if (!x.page) list[i] = { ...x, ...exercisePages(x, blocks) };
      if (!list[i].page) report.noPage.push(`${n}.${pad(no)} ${x.stage} ${x.title}`);
    });

    const bookModels = [
      ...models,
      ...samples.map((s) => ({ kind: 'sample', title: plain(s.title).replace(/^SAMPLE — /, ''), question: '', ...pagesOf(s), lines: bandLines(s.blocks.map((x) => clean(x.t)).filter((l) => l && !empty(l))) })),
    ].map((m) => ({ ...m, question: m.question || '' }));

    const phase = B.phases.findIndex(([, , [a, z]]) => no >= a && no <= z) + 1;
    const [slot, vt] = [4, `Quyển ${n} · Buổi ${no}`];
    lessons.push({
      code, moduleCode: `${P}-P${phase}`, order: no,
      title: `Buổi ${no} — ${title}`, titleEn: B.en[no - 1], durationMinutes: 90, ...pagesOf(blocks),
      objectives: objectives.map((t) => forWeb(t, new Set())), keyLanguage, theory: webBlocks(theoryCards), bookModels,
      ...(words.length ? { vocabSave: { slot, title: vt, words: words.map(([word, meaning, example]) => ({ word: word.replace(/…/g, '...'), meaning, example })) } } : {}),
      gate: { requireObjectiveCompletion: true, minObjectiveScorePercent: 50, minWritingSubmissions: 0 },
      published: true, ...addExercises(code, list),
    });
  }

  // ── appendix lesson ──
  const apCode = `${P}-L17`;
  const cards = [];
  for (const b of appendix) {
    if (/^h[12]$/.test(b.k) && /^PHỤ LỤC/.test(b.t)) { cards.push({ title: plain(b.t).replace(/^PHỤ LỤC \d+\s*—\s*/, ''), page: b.page, items: [] }); continue; }
    if (b.k === 'p' && /SĐT|Hẹn gặp|Chúc mừng|in ra, dán|In ra, dán/i.test(b.t)) continue;
    cards[cards.length - 1].items.push(b);
  }
  const fixes = [];
  for (const b of appendix) {
    if (b.k !== 'table' || !/Sai/.test(b.rows[0].join(' ')) || !/Đúng/.test(b.rows[0].join(' '))) continue;
    const h = b.rows[0].map(plain);
    const [w, r, l] = [/Sai/, /Đúng/, /Buổi/].map((re) => h.findIndex((c) => re.test(c)));
    for (const row of b.rows.slice(1)) {
      const [wrong, right, les] = [row[w], row[r], row[l]].map((c) => plain(c));
      if (/[·/(…]/.test(wrong) || /[·/(…]/.test(right) || right.split(' ').length < 4) continue;
      const fragment = /^\p{Ll}/u.test(right); // "as long as it is cheap" → a full sentence
      const [w2, r2] = fragment ? [wrong, right].map((x) => `It is a good idea ${x}.`) : [wrong, right];
      fixes.push([w2, r2, `Câu đúng: ${r2} Xem lại phần Grammar focus của Buổi ${les}.`, FINAL_ACCEPT[w2]]);
    }
  }
  const apEx = [];
  for (let i = 0; i < fixes.length; i += 10) apEx.push(E('gram', `Final grammar check${fixes.length > 10 ? ` ${i / 10 + 1}` : ''}`, 'Every sentence has one mistake from this book. Rewrite the sentence correctly.', fixes.slice(i, i + 10)));
  lessons.push({
    code: apCode, moduleCode: `${P}-P4`, order: 17,
    title: 'Phụ lục — Khung trả lời, cụm từ must-use & bảng lỗi', titleEn: 'Reference pages', durationMinutes: 30, ...pagesOf(appendix),
    objectives: ['Tra nhanh mọi khung trả lời đã học trong 16 buổi', 'Tự kiểm tra các cụm must-use và những lỗi ngữ pháp hay lặp lại', 'Đối chiếu checklist đầu ra của quyển'],
    keyLanguage: [], theory: webBlocks(cards.map((c) => ({ src: 'book', title: c.title, ...pagesOf(c, c.items), blocks: toBlocks(c.items) })).filter((c) => c.blocks.length)), bookModels: [],
    gate: { requireObjectiveCompletion: true, minObjectiveScorePercent: 50, minWritingSubmissions: 0 },
    published: true, ...addExercises(apCode, apEx),
  });

  const modules = [
    ...B.phases.map(([title, titleEn, , outcomes], i) => ({ code: `${P}-P${i + 1}`, order: i + 1, title, titleEn, outcomes })),
    { code: `${P}-P4`, order: 4, title: 'Phụ lục', titleEn: 'REFERENCE', outcomes: ['Bảng khung trả lời, cụm từ must-use, bảng lỗi và checklist đầu ra'] },
  ];
  const course = { code: B.code, title: B.title, skill: 'integrated', taskType: 'foundation', language: 'vi', targetBand: B.targetBand, description: B.description };

  const dir = path.join(OUT, B.key);
  fs.mkdirSync(dir, { recursive: true });
  const write = (f, o) => fs.writeFileSync(path.join(dir, f), JSON.stringify(o, null, 1) + '\n');
  write('lessons.json', { course, modules, lessons });
  write('exercises-all.json', { exercises });

  const spoken = exercises.filter((x) => x.type === 'speaking_response');
  console.log(`Quyển ${n}: ${lessons.length} buổi · ${exercises.length} bài · ${exercises.reduce((a, x) => a + x.items.length, 0)} câu · ${spoken.length} bài nói (${spoken.reduce((a, x) => a + x.items.length, 0)} câu, ${spoken.reduce((a, x) => a + x.items.filter((i) => i.sampleAnswer).length, 0)} có bài mẫu)`);
  if (REPORT) console.log(JSON.stringify(report, null, 1));
  return { lessons, exercises };
}

const which = args.filter((a) => /^[123]$/.test(a)).map(Number);
if (require.main === module) for (const n of which.length ? which : [1, 2, 3]) build(n);
module.exports = { build };
