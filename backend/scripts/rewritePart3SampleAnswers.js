/**
 * Rewrites every cached Part 3 SpeakingQuestion.sampleAnswer to the Band 6.5,
 * easy-vocabulary style (owner request 2026-12-11 — the old Band 7.5+ answers
 * used words like "immerse", "alleviate", "antidote" that students couldn't
 * reuse). The new prompt lives in geminiService.buildSampleAnswerPrompt, so
 * answers generated on demand later match these.
 *
 * Runs on Groq (generateSampleAnswerGroq, same prompt) so it doesn't spend the
 * Gemini free-tier quota that production features share.
 *
 * - Backs up the old answers + hints.vocab first:
 *   scripts/data/speakingQuestionsBackup/2026-12-11_part3_samples_before_b65.json
 * - Progress file next to it (…_progress.json) → re-running skips done ids.
 * - Rejects answers that still use banned "hard" words / are too long; retries.
 *
 * Usage (from backend/):
 *   node scripts/rewritePart3SampleAnswers.js --dry 3     # print 3, write nothing
 *   node scripts/rewritePart3SampleAnswers.js             # all
 *   node scripts/rewritePart3SampleAnswers.js --limit 50 --delay 12000
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');

const BACKUP_DIR = path.join(__dirname, 'data', 'speakingQuestionsBackup');
const BACKUP_FILE = path.join(BACKUP_DIR, '2026-12-11_part3_samples_before_b65.json');
const PROGRESS_FILE = path.join(BACKUP_DIR, '2026-12-11_part3_samples_progress.json');

const BANNED = /\b(immers\w*|alleviat\w*|antidote|bombardment|decompress\w*|work(s|ed)? wonders|hustle and bustle|recharge (my|their|our|your) batteries|arguably|transcend\w*|having said that|admittedly|nonetheless|it could be argued|plethora|myriad|paramount|ubiquitous|indispensable|detrimental|profound(ly)?|foster(s|ing)?|cultivat\w*|meaningfully|tangible|stems? from)\b/i;

function parseArgs(argv) {
  const a = { limit: Infinity, delay: 12000, dry: 0 };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--limit') a.limit = parseInt(argv[++i], 10) || Infinity;
    else if (argv[i] === '--delay') a.delay = parseInt(argv[++i], 10) || 12000;
    else if (argv[i] === '--dry') a.dry = parseInt(argv[++i], 10) || 3;
  }
  return a;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const words = s => String(s).trim().split(/\s+/).filter(Boolean).length;

// Groq likes U+2011 non-breaking hyphens / narrow spaces — plain ASCII reads better + TTS-safe.
const clean = s => String(s || '').replace(/[\u2010-\u2013]/g, '-').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();

function problem(ans) {
  if (!ans || typeof ans !== 'string') return 'empty';
  const n = words(ans);
  if (n < 50 || n > 125) return `length ${n} words`;
  const m = ans.match(BANNED);
  if (m) return `hard word "${m[0]}"`;
  return null;
}

async function generate(gen, q) {
  let last = '';
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const out = await gen(q.question, 3, '');
      out.sampleAnswer = clean(out.sampleAnswer);
      out.vocab = (out.vocab || []).map(clean)
        .filter(v => v && !/\b(and|or|the|a|an|to|of)$/i.test(v) && out.sampleAnswer.toLowerCase().includes(v.toLowerCase()));
      const p = problem(out.sampleAnswer);
      if (!p) return out;
      last = p;
      console.log(`   retry (${p})`);
    } catch (err) {
      last = err.message;
      const wait = /429|rate|limit|413/i.test(err.message) ? 60000 : 8000;
      console.log(`   error: ${err.message.slice(0, 120)} — waiting ${wait / 1000}s`);
      await sleep(wait);
    }
  }
  throw new Error(`gave up: ${last}`);
}

async function run() {
  const mongoose = require('mongoose');
  const SpeakingQuestion = require('../models/SpeakingQuestion');
  const { generateSampleAnswerGroq } = require('../services/groqService');
  const args = parseArgs(process.argv.slice(2));

  await mongoose.connect(process.env.MONGO_URI);
  const all = await SpeakingQuestion.find({ part: 3, sampleAnswer: { $nin: ['', null] } })
    .select('topic question sampleAnswer hints').sort({ topic: 1, _id: 1 }).lean();

  if (!args.dry && !fs.existsSync(BACKUP_FILE)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    fs.writeFileSync(BACKUP_FILE, JSON.stringify(all.map(q => ({
      _id: String(q._id), topic: q.topic, question: q.question,
      sampleAnswer: q.sampleAnswer, vocab: q.hints?.vocab || [],
    })), null, 1));
    console.log(`Backup written: ${BACKUP_FILE} (${all.length})`);
  }
  const done = new Set(fs.existsSync(PROGRESS_FILE) ? JSON.parse(fs.readFileSync(PROGRESS_FILE, 'utf8')) : []);
  const todo = all.filter(q => !done.has(String(q._id))).slice(0, args.dry || args.limit);
  console.log(`${all.length} Part 3 answers, ${done.size} already rewritten, ${todo.length} this run${args.dry ? ' (DRY)' : ''}.`);

  let ok = 0, failed = 0;
  for (const [i, q] of todo.entries()) {
    try {
      const { sampleAnswer, vocab } = await generate(generateSampleAnswerGroq, q);
      if (args.dry) {
        console.log(`\n[${i + 1}] ${q.question}\nOLD: ${q.sampleAnswer}\nNEW (${words(sampleAnswer)}w): ${sampleAnswer}\nVOCAB: ${vocab.join(' | ')}`);
      } else {
        await SpeakingQuestion.updateOne({ _id: q._id }, { $set: { sampleAnswer, 'hints.vocab': vocab || [] } });
        done.add(String(q._id));
        fs.writeFileSync(PROGRESS_FILE, JSON.stringify([...done]));
        console.log(`[${i + 1}/${todo.length}] OK ${words(sampleAnswer)}w · ${q.topic} · ${q.question.slice(0, 60)}`);
      }
      ok++;
    } catch (err) {
      failed++;
      console.error(`[${i + 1}/${todo.length}] FAIL ${q.topic} · ${q.question.slice(0, 60)}: ${err.message}`);
    }
    if (i < todo.length - 1) await sleep(args.delay);
  }
  console.log(`\nDone. ${ok} ok, ${failed} failed.`);
  await mongoose.disconnect();
}

if (require.main === module) run().catch(e => { console.error(e); process.exit(1); });
module.exports = { problem, BANNED };
