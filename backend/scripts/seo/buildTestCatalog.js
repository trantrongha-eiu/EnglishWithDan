'use strict';
// READ-ONLY (DB) → writes student-src/src/site/data/test-catalog.json, the data of /de-thi-ielts: a public, indexable catalog of every ACTIVE full Reading / Listening
// test (Vol 1–N "Original Exams", IELTS Recent Actual Tests, Cambridge IELTS) with passage / part titles, so search engines
// can find "đề IELTS Vol 10", "recent actual test", "Cambridge 20 test 1"… The practice pages themselves need a login and are
// Disallow-ed in robots.txt, so without this page none of that content is visible to Google.
// The page is React (student-src/src/site/pages/TestCatalog.jsx), its title, description and JSON-LD come from
// lib/testCatalogHead.js; both are rendered into frontend/de-thi-ielts.html by the student-src build.
//   node backend/scripts/seo/buildTestCatalog.js && (cd student-src && npm run build) && node scripts/stamp-asset-versions.js
//   (after seeding a new vol / test; commit the json and the built page)
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env'), quiet: true });
const fs = require('fs'), path = require('path');
const mongoose = require('mongoose');

const OUT = path.join(__dirname, '..', '..', '..', 'student-src', 'src', 'site', 'data', 'test-catalog.json');
const num = s => +((String(s).match(/\d+/) || [0])[0]);
const partTitle = t => String(t || '').replace(/^.*?[–-]\s*Part\s*\d\s*$/i, '').trim(); // "Cam 20 - Test 1 – Part 1" → ''

// series key → { id, h2, blurb, order }
function seriesOf(name, series) {
  const s = series || '';
  let m;
  if ((m = s.match(/^Vol\s*(\d+)$/i))) return { id: `vol-${m[1]}`, label: `IELTS Vol ${m[1]}`, order: 1000 - +m[1], vol: +m[1] };
  if (/actual/i.test(s) || /^Actual/i.test(name)) return { id: 'recent-actual-tests', label: 'IELTS Recent Actual Tests', order: 2000 };
  if ((m = s.match(/^(?:Quýt|Cam)\s*(\d+)$/i))) return { id: `cambridge-${m[1]}`, label: `Cambridge IELTS ${m[1]}`, order: 3000 - +m[1] };
  return null;
}

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  const rts = await db.collection('readingtests').find({ isActive: true }).toArray();
  const pids = rts.flatMap(t => t.passageIds || []);
  const ps = await db.collection('passages').find({ _id: { $in: pids.map(id => new mongoose.Types.ObjectId(String(id))) } })
    .project({ title: 1 }).toArray();
  const ptitle = Object.fromEntries(ps.map(p => [String(p._id), p.title]));
  const lts = await db.collection('listeningtests').find({ isActive: true }).project({ name: 1, seriesName: 1, testNumber: 1, 'sections.title': 1, 'sections.partNumber': 1 }).toArray();
  await mongoose.disconnect();

  const groups = {};
  const add = (kind, t, items) => {
    const s = seriesOf(t.name, t.seriesName);
    if (!s) return;
    const g = groups[s.id] ||= { ...s, reading: [], listening: [] };
    g[kind].push({ name: t.name, n: t.testNumber || num(t.name), items: items.filter(Boolean) });
  };
  for (const t of rts) add('reading', t, (t.passageIds || []).map(id => ptitle[String(id)]));
  for (const t of lts) add('listening', t, (t.sections || []).sort((a, b) => a.partNumber - b.partNumber).map(x => partTitle(x.title)));
  const list = Object.values(groups).sort((a, b) => a.order - b.order);
  for (const g of list) for (const k of ['reading', 'listening']) g[k].sort((a, b) => a.n - b.n || a.name.localeCompare(b.name));

  // what the page draws; counts, ranges, FAQ and head tags are worked out in student-src/src/site/lib/testCatalog*.js
  const out = list.map(g => ({ id: g.id, label: g.label, ...(g.vol ? { vol: g.vol } : {}),
    reading: g.reading.map(t => ({ name: t.name, items: t.items })), listening: g.listening.map(t => ({ name: t.name, items: t.items })) }));
  const json = JSON.stringify({ list: out }, null, 1) + '\n';
  fs.writeFileSync(OUT, json);
  const n = k => out.reduce((a, g) => a + g[k].length, 0);
  console.log(`✓ ${path.relative(process.cwd(), OUT)}: ${out.length} series, ${n('reading')} Reading + ${n('listening')} Listening tests, ${(json.length / 1024).toFixed(0)} KB — now: cd student-src && npm run build`);
})().catch(e => { console.error(e); process.exit(1); });
