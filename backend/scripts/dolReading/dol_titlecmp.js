// Title-level dedupe: DOL listing vs bank (../volReading/web/passages.json). Exact-ish title match → "bank".
const items = require('./web/dol_items.json');
const bank = require('../volReading/web/passages.json');
const n = s => String(s).toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[‘’`']/g, '').replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const B = new Map(bank.map(p => [n(p.title), p]));
let hit = 0; const miss = [];
for (const it of items) { if (B.has(n(it.name))) hit++; else miss.push(it); }
console.log('DOL', items.length, 'title in bank', hit, 'not by title', miss.length);
if (process.argv[2] === '-v') miss.forEach(m => console.log(' ', m.id, m.name));
module.exports = { miss };
