// The book pictures the Writing courses use (data/writing<n>/images.json,
// written by build.js) → R2, URLs recorded in data/writing<n>/media.json, which
// seedCourse.js puts in place of "media:wr<n>-image<k>.jpg".
//
//   node backend/scripts/writingBooks/uploadImages.js [1 2 3]
//
// Already-mapped pictures are skipped; every upload gets a new key, so nothing is
// overwritten.
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const BOOK_FILES = { 1: 'Book1_Band4-5', 2: 'Book2_Band5-6', 3: 'Book3_Band6-7' };
const books = process.argv.slice(2).length ? process.argv.slice(2) : ['1', '2', '3'];

(async () => {
  require('dotenv').config({ path: path.join(ROOT, 'backend', '.env'), quiet: true });
  const r2 = require('../../services/r2Service');
  if (!r2.isConfigured()) throw new Error('R2 chưa cấu hình (.env R2_*)');
  for (const n of books) {
    const dir = path.join(__dirname, '..', 'data', 'writing' + n);
    const mapFile = path.join(dir, 'media.json');
    const map = fs.existsSync(mapFile) ? JSON.parse(fs.readFileSync(mapFile, 'utf8')) : {};
    const docx = path.join(ROOT, 'writing', `IELTS_Writing_${BOOK_FILES[n]}_Student.docx`);
    for (const img of JSON.parse(fs.readFileSync(path.join(dir, 'images.json'), 'utf8'))) {
      const name = `wr${n}-${img.replace(/\.jpeg$/i, '.jpg')}`;
      if (map[name]) continue;
      const buf = execFileSync('unzip', ['-p', docx, 'word/media/' + img], { maxBuffer: 1 << 28 });
      const key = `course-writing/book${n}/${name.replace(/\.[a-z]+$/, '')}`;
      const up = await r2.uploadImageFrom(buf, key, { maxWidth: 1400 });
      map[name] = up.secure_url;
      fs.writeFileSync(mapFile, JSON.stringify(map, null, 2) + '\n');
      console.log(`  ↑ ${name}`);
    }
    console.log(`writing${n}: ${Object.keys(map).length} ảnh`);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
