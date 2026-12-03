'use strict';

// The 2 fixed level notebooks every student has next to the 5 skill books:
// "IELTS 6+" and "IELTS 7+" (~2000 words each, built by
// scripts/levelBooks/buildLevelBooks.js into data/levelBooks/*.json).
// Created for every account — new or old — on its first GET /vocabbook
// (vocabBookService.ensureLevelBooks). The words are the site's: students
// can't add, edit, delete or move words, nor rename/delete the book, nor set
// a word's status by hand — they only practise, and graded practice moves
// each word through the Leitner boxes (vocabBookService.applyPracticeAnswer).
// Practice serves the words due for review + a few new ones per session
// (LEVEL_NEW_PER_SESSION), in the list's order (easy → harder).
//
// version: bump after editing a JSON file — books on an older version get
// the words they're missing appended (progress on existing words kept).

const path = require('path');
const fs = require('fs');

const LEVEL_BOOKS = [
  { key: 'ielts6', name: 'IELTS 6+', badge: '6+', emoji: '🎯', color: '#0ea5e9', version: 1, sortOrder: -20 },
  { key: 'ielts7', name: 'IELTS 7+', badge: '7+', emoji: '🏆', color: '#f97316', version: 1, sortOrder: -10 },
];
const LEVEL_KEYS = LEVEL_BOOKS.map((b) => b.key);
const LEVEL_NEW_PER_SESSION = 20;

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

// "IELTS 6+", "ielts 7+", " IELTS  6 + " → reserved (students can't name
// their own book that).
function isLevelBookName(name) {
  const n = String(name || '').normalize('NFC').toLowerCase().replace(/\s+/g, '');
  return LEVEL_BOOKS.some((b) => b.name.toLowerCase().replace(/\s+/g, '') === n);
}

const wordKey = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

module.exports = { LEVEL_BOOKS, LEVEL_KEYS, LEVEL_NEW_PER_SESSION, levelWords, levelBookDef, isLevelBookName, wordKey };
