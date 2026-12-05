'use strict';
// Finishes the level books' word lists (data/levelBooks/*.json) after
// buildLevelBooks.js, without the database:
//   1. basic/filled.txt (Gemini-filled part of speech / examples from
//      fillLevelBooksAI.js), then basic/fixes.txt — hand fixes, "word | field | value" (example,
//      meaning, phonetic, partOfSpeech); `-` as value clears the field.
//   2. IPA (British style) for every word / short phrase that has none, from
//      basic/ipa-cache.tsv ("word<TAB>ipa"); `--cmu <cmudict.dict>` fills the
//      cache's gaps from the CMU Pronouncing Dictionary first (scripts/
//      levelBooks/ipa.js converts it). The cache is committed, so a rebuild
//      needs no download.
//
//   node scripts/levelBooks/enrichLevelBooks.js                    # dry run
//   node scripts/levelBooks/enrichLevelBooks.js --write
//   node scripts/levelBooks/enrichLevelBooks.js --cmu path/to/cmudict.dict --write
//
// The server shows a word's content from these files (getLevelBookView, the
// daily session's withContent), so no version bump / re-lay is needed for
// content-only changes: the students' DB copies keep their progress.
const fs = require('fs');
const path = require('path');
const { toIpa, parseCmu } = require('./ipa');

const DATA = path.join(__dirname, '..', '..', 'data', 'levelBooks');
const BASIC = path.join(__dirname, 'basic');
const CACHE = path.join(BASIC, 'ipa-cache.tsv');
const KEYS = ['ielts4', 'ielts6', 'ielts7'];
const FIELDS = new Set(['example', 'meaning', 'phonetic', 'partOfSpeech']);
const key = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/[’']/g, "'");

// filled.txt (Gemini, fillLevelBooksAI.js) first, then fixes.txt — hand fixes win
function readFixes() {
  return ['filled.txt', 'fixes.txt'].flatMap(readFixFile);
}

function readFixFile(name) {
  const file = path.join(BASIC, name);
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#')).map((l) => {
    const [word, field, ...rest] = l.split('|').map((x) => x.trim());
    if (!FIELDS.has(field)) throw new Error(`${name}: trường lạ "${field}" (${l})`);
    return { word: key(word), field, value: rest.join('|').trim() };
  });
}

function readCache() {
  const m = new Map();
  if (!fs.existsSync(CACHE)) return m;
  for (const l of fs.readFileSync(CACHE, 'utf8').split(/\r?\n/)) {
    const [w, ipa] = l.split('\t');
    if (w && ipa) m.set(w, ipa);
  }
  return m;
}

// weak forms inside a phrase (on their own the strong form is right)
const WEAK = { a: 'ə', an: 'ən', the: 'ðə', of: 'əv', and: 'ənd', to: 'tə' };

// IPA of one token from the CMU map (hyphenated → its parts), or null
function tokenIpa(tok, cmu) {
  if (cmu.has(tok)) return toIpa(tok, cmu.get(tok));
  if (tok.includes('-')) {
    const parts = tok.split('-').filter(Boolean).map((p) => tokenIpa(p, cmu));
    if (!parts.every(Boolean)) return null;
    // one main stress: the last part's (long-term → ˌlɒŋˈtɜːm)
    return parts.map((p, i) => (i < parts.length - 1 ? p.replace(/ˈ/g, 'ˌ') : p)).join('');
  }
  return null;
}

// Headword → IPA, or null when it can't be done well: idioms with sb/sth,
// sentences, gaps (…), several options ("fix / repair").
function phraseIpa(word, cmu) {
  const w = key(word).replace(/\s*\((?:v|n|adj|adv)\)\s*$/, '');
  if (/[…/()?!,;:.]|\b(sb|sth|sb's|sth's|somebody|something|one's|oneself)\b/.test(w)) return null;
  const toks = w.split(' ').filter(Boolean);
  if (!toks.length || toks.length > 4 || toks.some((t) => !/^[a-z'-]+$/.test(t))) return null;
  const out = [];
  for (const t of toks) {
    if (toks.length > 1 && WEAK[t]) { out.push(WEAK[t]); continue; }
    const ipa = tokenIpa(t, cmu);
    if (!ipa) return null;
    out.push(ipa);
  }
  return out.join(' ');
}

function main() {
  const WRITE = process.argv.includes('--write');
  const cmuAt = process.argv.indexOf('--cmu');
  const cmu = cmuAt > 0 ? parseCmu(fs.readFileSync(process.argv[cmuAt + 1], 'utf8')) : null;
  const cache = readCache();
  const fixes = readFixes();
  const report = {};
  const used = new Set();

  for (const k of KEYS) {
    const file = path.join(DATA, `${k}.json`);
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    const r = { fixes: 0, ipaCache: 0, ipaNew: 0, noIpa: 0 };
    for (const item of list) {
      const wk = key(item.word);
      for (const f of fixes.filter((x) => x.word === wk)) {
        used.add(`${f.word}|${f.field}`);
        if (f.value === '-') delete item[f.field];
        else item[f.field] = f.value;
        r.fixes++;
      }
      if (item.phonetic) continue;
      let ipa = cache.get(wk);
      if (ipa) r.ipaCache++;
      else if (cmu && (ipa = phraseIpa(item.word, cmu))) { ipa = `/${ipa}/`; cache.set(wk, ipa); r.ipaNew++; }
      if (ipa) item.phonetic = ipa;
      else r.noIpa++;
    }
    report[k] = { words: list.length, ...r, withIpa: list.filter((x) => x.phonetic).length };
    if (WRITE) fs.writeFileSync(file, JSON.stringify(list, null, 0).replace(/},{/g, '},\n{'));
  }
  const unused = fixes.filter((f) => !used.has(`${f.word}|${f.field}`));
  console.table(report);
  if (unused.length) console.log('fixes.txt không khớp từ nào:', unused.map((f) => f.word));
  if (WRITE) {
    const lines = [...cache.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([w, ipa]) => `${w}\t${ipa}`);
    fs.writeFileSync(CACHE, `${lines.join('\n')}\n`);
    console.log('→ đã ghi', DATA, '+', CACHE);
  } else {
    console.log('(dry run — thêm --write để ghi)');
  }
}

if (require.main === module) main();
module.exports = { phraseIpa };
