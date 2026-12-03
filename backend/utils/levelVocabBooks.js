'use strict';

// The 3 fixed level notebooks every student has next to the 5 skill books:
// "IELTS 0–4.0", "IELTS 4–6+" and "IELTS 6–7+" (~2000–2400 words each, built by
// scripts/levelBooks/buildLevelBooks.js into data/levelBooks/*.json; a word
// sits in one book only, easy → harder inside each).
// Created for every account — new or old — on its first GET /vocabbook
// (vocabBookService.ensureLevelBooks). The words are the site's: students
// can't add, edit, delete or move words, nor rename/delete the book, nor set
// a word's status by hand — they only practise in the daily session
// (services/vocabDailyService.js), graded on the server, and each answer
// moves the word through 5 memory levels (vocabBookService.applyLevelAnswer).
//
// Each class picks the book its students MUST study daily (ClassGroup.
// vocabLevelKey); students with no such class study by choice, the book
// their target band suggests (bookKeyForBand) first; any can be studied.
//
// version: bump after editing a JSON file — books on an older version are
// re-laid in the new list's order: words still in the list keep their
// progress, words dropped from it are removed unless already practised
// (those stay, at the end), new words are added.

const path = require('path');
const fs = require('fs');

const LEVEL_BOOKS = [
  { key: 'ielts4', name: 'IELTS 0–4.0', badge: '4.0', emoji: '🌱', color: '#22c55e', version: 2, sortOrder: -30, band: '0 – 4.0' },
  { key: 'ielts6', name: 'IELTS 4–6+', badge: '6+', emoji: '🎯', color: '#0ea5e9', version: 2, sortOrder: -20, band: '4.5 – 6.0' },
  { key: 'ielts7', name: 'IELTS 6–7+', badge: '7+', emoji: '🏆', color: '#f97316', version: 2, sortOrder: -10, band: '6.5+' },
];
const LEVEL_KEYS = LEVEL_BOOKS.map((b) => b.key);
// Free (non-daily) practice of a level book — kept for the old Practice
// screen's session builder; the daily session uses VocabDailySettings.
const LEVEL_NEW_PER_SESSION = 20;

// Mandatory daily book by the student's target band (User.targetBand):
// ≤ 4.0 → 0–4.0, 4.5–6.0 (and no target set) → 4–6+, ≥ 6.5 → 6–7+.
function bookKeyForBand(targetBand) {
  const b = Number(targetBand);
  if (!targetBand || !Number.isFinite(b)) return 'ielts6';
  if (b <= 4) return 'ielts4';
  if (b >= 6.5) return 'ielts7';
  return 'ielts6';
}

const cache = new Map();
function levelWords(key) {
  if (!LEVEL_KEYS.includes(key)) return [];
  if (!cache.has(key)) {
    const file = path.join(__dirname, '..', 'data', 'levelBooks', `${key}.json`);
    cache.set(key, JSON.parse(fs.readFileSync(file, 'utf8')));
  }
  return cache.get(key);
}

const levelBookDef = (key) => LEVEL_BOOKS.find((b) => b.key === key) || null;

// Old and new names of the level books are reserved (students can't name
// their own book that): "IELTS 6+", "ielts 4–6+", " IELTS  0-4.0 "…
const RESERVED = ['IELTS 6+', 'IELTS 7+', ...LEVEL_BOOKS.map((b) => b.name)];
const squash = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[\s–—-]+/g, '');
function isLevelBookName(name) {
  const n = squash(name);
  return RESERVED.some((r) => squash(r) === n);
}

const wordKey = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

module.exports = {
  LEVEL_BOOKS, LEVEL_KEYS, LEVEL_NEW_PER_SESSION, levelWords, levelBookDef, isLevelBookName, wordKey, bookKeyForBand,
};
