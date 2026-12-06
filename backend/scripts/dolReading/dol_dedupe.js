// Text-level dedupe of fetched DOL passages (web/dol/*.json) vs the bank (../volReading/web/passages.json, refresh with
// ../volReading/dump_reading.js) and vs each other. 8-gram share of the DOL text: ≥0.15 = same/related text.
//   node dol_dedupe.js → web/triage.json  { id: { name, src, nq, types, bank: [{id,title,r,q}], dolDup, status } }
const fs = require('fs'), path = require('path');
const ptext = d => d.passage ? (d.passage.paragraphs ? d.passage.paragraphs.map(p => p.content).join(' ') : d.passage.paragraph?.content || '') : '';
const words = s => String(s).replace(/<[^>]+>/g, ' ').toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/);
const grams = (w, n = 8) => { const o = new Set(); for (let i = 0; i + n <= w.length; i++) o.add(w.slice(i, i + n).join(' ')); return o; };
// names + numbers survive DOL's "CAM Inspired" rewrites (0 shared 8-grams, same story)
const STOP = new Set('The A An In On At Of For To And But Or It Its This That These Those There Their They He She We I You His Her Our As By From With When While If However Although Yet So Some Many Most One Two Three Today Despite After Before Since During Such Each Other Not No Even Also Then Thus Furthermore Moreover What Which Who Why How Where Both All Another'.split(' '));
const names = s => new Set((String(s).replace(/<[^>]+>/g, ' ').match(/\b(?:[A-Z][a-zA-Z'’-]{2,}|\d{3,})\b/g) || []).filter(w => !STOP.has(w)));
const nshare = (a, b) => { let h = 0; for (const k of a) if (b.has(k)) h++; return { h, r: h / (a.size || 1) }; };
const share = (a, b) => { let h = 0; for (const k of a) if (b.has(k)) h++; return h / (a.size || 1); };
const bank = require('../volReading/web/passages.json').map(p => ({ id: String(p._id), title: p.title, active: p.isActive,
  q: (p.questionRange || {}).start + '-' + (p.questionRange || {}).end, g: grams(words(p.content)), nm: names(p.content) }));
const dir = path.join(__dirname, 'web', 'dol');
const dol = fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
  .map(x => ({ id: f2id(x), x, g: grams(words(ptext(x.data))), nm: names(ptext(x.data)) }));
function f2id(x) { return x.data.id; }
const out = {};
for (const d of dol) {
  const nq = d.x.data.questionGroups.reduce((a, g) => a + g.questions.length, 0);
  const hits = bank.map(b => { const ns = nshare(d.nm, b.nm); return { id: b.id, title: b.title, active: b.active, q: b.q, r: +share(d.g, b.g).toFixed(2), nr: +ns.r.toFixed(2), nh: ns.h }; })
    .filter(h => h.r >= 0.15 || (h.nr >= 0.35 && h.nh >= 5)).sort((a, b) => b.r - a.r || b.nr - a.nr);
  out[d.id] = { name: d.x.data.name || d.x.meta.name, src: d.x.meta.resourceId, title: d.x.meta.title, nq,
    types: d.x.data.questionGroups.map(g => g.questionType + ':' + g.questions.length).join(' '), words: words(ptext(d.x.data)).length,
    bank: hits.slice(0, 3), totalQ: d.x.data.totalQuestion, status: hits.length ? (hits[0].r >= 0.5 ? 'dup-bank' : hits[0].r >= 0.15 ? 'related-bank' : 'rewrite-bank') : 'new' };
}
// DOL-internal duplicates (e.g. "Actual Test" rewrites of a Cambridge/PTP passage)
const news = dol.filter(d => out[d.id].status !== 'dup-bank');
for (let i = 0; i < news.length; i++) for (let j = i + 1; j < news.length; j++) {
  const r = share(news[j].g, news[i].g);
  if (r >= 0.3) (out[news[j].id].dolDup = out[news[j].id].dolDup || []).push({ id: news[i].id, name: out[news[i].id].name, r: +r.toFixed(2) });
}
fs.writeFileSync(path.join(__dirname, 'web', 'triage.json'), JSON.stringify(out, null, 1));
const c = {}; for (const v of Object.values(out)) c[v.status] = (c[v.status] || 0) + 1;
console.log(dol.length, 'fetched', c, 'dol-internal dups', Object.values(out).filter(v => v.dolDup).length);
if (process.argv.includes('-v')) for (const [id, v] of Object.entries(out).sort((a, b) => a[1].src.localeCompare(b[1].src)))
  console.log(v.status.padEnd(12), (v.src || '').padEnd(16), id, v.name, `(${v.totalQ}q ${v.words}w)`, v.bank.map(b => `~${b.title} ${b.r}/${b.nr}`).join('; '), v.dolDup ? 'DOLDUP ' + v.dolDup.map(d => d.name).join(',') : '');
