'use strict';
// Fills the gaps in the 3 IELTS level books (data/levelBooks/*.json): a part
// of speech for every word that has none, and an example sentence where it is
// missing. Asks Gemini (MODEL_FAST, ~60 words per call) and appends the
// answers to basic/filled.txt in the fixes.txt format ("word | field |
// value"); enrichLevelBooks.js applies filled.txt, then fixes.txt (hand fixes
// win). Words already in filled.txt are skipped, so a rerun only asks for
// what is still missing. Content only — no version bump needed.
//
//   node scripts/levelBooks/fillLevelBooksAI.js            # dry: count calls
//   node scripts/levelBooks/fillLevelBooksAI.js --run [--limit 80] [--batch 60]
//   node scripts/levelBooks/enrichLevelBooks.js --write   # apply
//
// Run from backend/ (loads .env). The key is shared with production features
// (500 flash-lite calls/day) — keep --limit well under that.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { GoogleGenAI } = require('@google/genai');

const DATA = path.join(__dirname, '..', '..', 'data', 'levelBooks');
const OUT = path.join(__dirname, 'basic', 'filled.txt');
const KEYS = ['ielts4', 'ielts6', 'ielts7'];
const MODEL = 'gemini-flash-lite-latest';
const POS = [
  'noun', 'verb', 'adjective', 'adverb', 'preposition', 'conjunction', 'pronoun', 'determiner', 'number',
  'phrasal verb', 'noun phrase', 'verb phrase', 'adjective phrase', 'adverbial phrase', 'prepositional phrase',
  'idiom', 'phrase',
];
const key = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/[’']/g, "'");
const arg = (name, def) => { const i = process.argv.indexOf(name); return i > 0 ? Number(process.argv[i + 1]) : def; };

function done() {
  const m = new Map();
  if (!fs.existsSync(OUT)) return m;
  for (const l of fs.readFileSync(OUT, 'utf8').split(/\r?\n/)) {
    if (!l.trim() || l.startsWith('#')) continue;
    const [w, f] = l.split('|').map((x) => x.trim());
    if (!m.has(key(w))) m.set(key(w), new Set());
    m.get(key(w)).add(f);
  }
  return m;
}

function todo() {
  const have = done();
  const out = [];
  const seen = new Set();
  for (const k of KEYS) {
    for (const w of JSON.parse(fs.readFileSync(path.join(DATA, `${k}.json`), 'utf8'))) {
      const wk = key(w.word);
      if (seen.has(wk)) continue;
      seen.add(wk);
      const h = have.get(wk) || new Set();
      const needPos = !w.partOfSpeech && !h.has('partOfSpeech');
      const needEx = !(w.example || '').trim() && !h.has('example');
      if (needPos || needEx) out.push({ word: w.word, meaning: w.meaning || '', example: w.example || '', needPos, needEx, book: k });
    }
  }
  return out;
}

const LEVEL = { ielts4: 'beginner (A1–A2), short simple sentence', ielts6: 'intermediate (B1–B2), IELTS band 5–6', ielts7: 'upper-intermediate (B2–C1), IELTS band 6.5–7' };

function prompt(items) {
  return `You are an IELTS vocabulary editor. For each entry give:
- "pos": its part of speech as a learner's dictionary would label the WHOLE headword, exactly one of: ${POS.join(', ')}.
  Single words: noun/verb/adjective/adverb/... (pick the sense given by the Vietnamese meaning). Multi-word entries: phrasal verb, noun phrase ("online learning"), verb phrase ("take action", "borrow money"), adjective phrase, adverbial phrase, prepositional phrase ("due to the lack of"), idiom (figurative, e.g. "a piece of cake"), or phrase (fixed expressions / sentence frames that fit nothing else).
- "example": ONLY when "needExample" is true — one natural English sentence (8–18 words) that uses the headword (inflect it if needed: plural, past tense, "be" → is/are…) in the sense of the Vietnamese meaning, at the entry's level. No quotation marks around the word. Otherwise "".
Keep "word" exactly as given.

Entries (JSON):
${JSON.stringify(items.map((x) => ({ word: x.word, meaning: x.meaning, level: LEVEL[x.book], needExample: x.needEx })))}`;
}

const schema = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { word: { type: 'string' }, pos: { type: 'string', enum: POS }, example: { type: 'string' } },
        required: ['word', 'pos', 'example'],
      },
    },
  },
  required: ['items'],
};

// the example must show the headword: every content token's first 4 letters
// (hyphen/slash entries and sb/sth idioms are checked on their first token)
function usesWord(word, ex) {
  const e = key(ex);
  const toks = key(word).replace(/\(.*?\)/g, ' ').split(/[\s/]+/)
    .filter((t) => /^[a-z][a-z'-]*$/.test(t) && !/^(sb|sth|sb's|someone|something|one's|oneself|a|an|the|to|be|of)$/.test(t));
  if (!toks.length) return true;
  const need = /[/…]|\b(sb|sth|someone|something|one's|oneself)\b/.test(key(word)) ? toks.slice(0, 1) : toks;
  return need.every((t) => e.includes(t.slice(0, Math.min(4, t.length))));
}

const clean = (s) => String(s || '').replace(/\s+/g, ' ').replace(/\|/g, '/').trim();

async function main() {
  const list = todo();
  const BATCH = arg('--batch', 60);
  const LIMIT = arg('--limit', 80);
  const calls = Math.ceil(list.length / BATCH);
  console.log(`thiếu: ${list.length} từ (loại từ ${list.filter((x) => x.needPos).length}, ví dụ ${list.filter((x) => x.needEx).length}) → ${calls} lượt gọi (giới hạn ${LIMIT})`);
  if (!process.argv.includes('--run')) return console.log('(dry run — thêm --run để gọi Gemini)');

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  if (!fs.existsSync(OUT)) {
    fs.writeFileSync(OUT, '# Gemini-filled part of speech / example for the level books (fillLevelBooksAI.js).\n# Same format as fixes.txt; fixes.txt is applied after this file and wins.\n');
  }
  let made = 0; let rejected = 0;
  for (let i = 0, n = 0; i < list.length && n < LIMIT; i += BATCH, n++) {
    const batch = list.slice(i, i + BATCH);
    let res;
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await ai.models.generateContent({
          model: MODEL,
          contents: prompt(batch),
          config: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.3, maxOutputTokens: 8192 },
        });
        res = JSON.parse(r.text).items || [];
        break;
      } catch (err) {
        const msg = String(err.message || err);
        if (/per ?day/i.test(msg)) { console.log('hết quota ngày — dừng.'); return finish(made, rejected); }
        if (attempt >= 4) { console.log(`lượt ${n + 1}: bỏ qua sau 5 lần lỗi: ${msg.slice(0, 160)}`); res = []; break; }
        await new Promise((ok) => setTimeout(ok, 8000 * (attempt + 1)));
      }
    }
    const byWord = new Map(res.map((x) => [key(x.word), x]));
    const lines = [];
    for (const it of batch) {
      const a = byWord.get(key(it.word));
      if (!a) continue;
      if (it.needPos && POS.includes(a.pos)) lines.push(`${it.word} | partOfSpeech | ${a.pos}`);
      const ex = clean(a.example);
      if (it.needEx && ex) {
        if (/[.!?]$/.test(ex) && ex.split(' ').length >= 5 && usesWord(it.word, ex)) lines.push(`${it.word} | example | ${ex}`);
        else { rejected++; console.log(`  ✗ ví dụ không dùng từ: ${it.word} → ${ex}`); }
      }
    }
    fs.appendFileSync(OUT, lines.length ? `${lines.join('\n')}\n` : '');
    made += lines.length;
    console.log(`lượt ${n + 1}/${Math.min(calls, LIMIT)}: ${lines.length} dòng (${res.length}/${batch.length} từ trả về)`);
    await new Promise((ok) => setTimeout(ok, 4500)); // flash-lite ≈ 15 req/min
  }
  finish(made, rejected);
}

function finish(made, rejected) {
  const left = todo();
  console.log(`→ ghi ${made} dòng vào ${OUT}; ví dụ bị loại ${rejected}; còn thiếu ${left.length} từ. Chạy enrichLevelBooks.js --write để áp dụng.`);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { usesWord };
