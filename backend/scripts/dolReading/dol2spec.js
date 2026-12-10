// Convert fetched DOL passages (web/dol/<dolId>.json) into vr_build specs:
//   ../volReading/specs/dol/<slug>.txt  (passage)   + <slug>.js (groups, key; expl = require('./expl/<slug>'))
//   node dol2spec.js <dolId> [<dolId> …] [--force]
// Explanations are NOT taken from DOL (paid content, scrubbed at fetch time): write specs/dol/expl/<slug>.js by hand
// ({ n: [dịch, vị trí, trích, phân tích → đáp án] }). Fix source errors in the generated files and note them at the top.
const fs = require('fs'), path = require('path');
const SPEC = path.join(__dirname, '..', 'volReading', 'specs', 'dol');
fs.mkdirSync(path.join(SPEC, 'expl'), { recursive: true });
const REG = path.join(SPEC, 'registry.json'); // dolId → { slug, test }
const reg = fs.existsSync(REG) ? JSON.parse(fs.readFileSync(REG, 'utf8')) : {};
const args = process.argv.slice(2), force = args.includes('--force');
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv'];
const L = k => String.fromCharCode(65 + k);
const J = s => JSON.stringify(s);
const tidy = s => String(s).replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
const variants = v => tidy(v).split(/\s*\/\s*/).filter(Boolean).join(' / ');

// Slate rich text → lines (one per block / hard line break); blanks → __Qn__ via blankNo(id)
function slate(nodes, blankNo) {
  const lines = [];
  const bid = n => n.blankId || (n.children || []).map(c => c.blankId).find(Boolean) || n.id;
  const inline = n => /blank/.test(n.type || '') ? ` __Q${blankNo(bid(n))}__ ` : n.text != null ? n.text : (n.children || []).map(inline).join('');
  const block = n => {
    if (n.type === 'table') return; // handled by slateTable
    if (n.type === 'ul' || n.type === 'ol') { for (const li of n.children || []) for (const l of text(li).split('\n')) if (l.trim()) lines.push('• ' + tidy(l)); return; }
    if ((n.children || []).some(c => ['p', 'ul', 'ol', 'li', 'table', 'h1', 'h2', 'h3'].includes(c.type))) { (n.children || []).forEach(block); return; }
    for (const l of inline(n).split('\n')) lines.push(tidy(l));
  };
  const text = n => (n.children || []).some(c => c.type === 'p') ? n.children.map(inline).join('\n') : inline(n);
  nodes.forEach(block);
  return lines.map(l => l.replace(/\s+([,.;:)])/g, '$1').replace(/__ (?=[,.;:)])/g, '__')).filter((l, i, a) => l || (i && a[i - 1]));
}
function slateTable(nodes, blankNo) {
  const t = JSON.stringify(nodes).includes('"table"') ? find(nodes, 'table') : null;
  if (!t) return null;
  const rows = (t.children || []).map(tr => (tr.children || []).map(td => slate(td.children || [], blankNo).filter(Boolean).join('<br>')));
  return { headers: rows[0], rows: rows.slice(1) };
}
function find(nodes, type) { for (const n of nodes) { if (n.type === type) return n; const f = find(n.children || [], type); if (f) return f; } return null; }
const plainGuide = g => { try { const v = typeof g === 'string' ? JSON.parse(g) : g; return tidy(slate(v.content || v, () => '?').join(' ')); } catch { return ''; } };

function convert(id) {
  const { meta, data } = JSON.parse(fs.readFileSync(path.join(__dirname, 'web', 'dol', id + '.json'), 'utf8'));
  const part = +String(data.passageType || '').replace(/\D/g, '') || 1;
  const start = { 1: 1, 2: 14, 3: 27 }[part];
  let title = tidy(data.passage?.title || data.name || meta.name);
  if (title === title.toUpperCase()) title = title.toLowerCase().replace(/(^|[s(‘'"-])([a-z])/g, (m, a, b) => a + b.toUpperCase()); // ALL CAPS → Title Case
  const slug = (reg[id] && reg[id].slug) || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  const test = (reg[id] && reg[id].test) || Math.max(0, ...Object.values(reg).map(r => r.test)) + 1;
  // passage
  const p = data.passage;
  let lettered = false, paras;
  if (p.paragraphs) { lettered = true; paras = p.paragraphs.map((x, i) => `${L(i)} ${tidy(x.content).replace(/\n+/g, ' ')}`); }
  else paras = String(p.paragraph?.content || '').split(/\n\s*\n/).map(s => tidy(s).replace(/\n+/g, ' ')).filter(Boolean);
  // groups
  let n = start; const groups = [], key = {}, used = new Set(), notes = [];
  const helpers = new Set();
  const use = h => { helpers.add(h); return h; };
  for (const g of data.questionGroups) {
    const t = g.questionType.replace(/_V2$/, ''), q0 = g.questions[0], a = n;
    const instr = plainGuide(g.guideline) || plainGuide(g.compactGuideline);
    const I = instr ? `, { instruction: ${J(instr)} }` : '';
    if (t === 'TFN_ANSWER' || t === 'YNN_ANSWER') {
      const yn = t === 'YNN_ANSWER', W = yn ? ['YES', 'NO', 'NOT GIVEN'] : ['TRUE', 'FALSE', 'NOT GIVEN'];
      g.questions.forEach(q => { key[n++] = W[q.correctOptions[0].key]; });
      groups.push(`${use(yn ? 'ynng' : 'tfng')}(${a}, ${J(g.questions.map(q => tidy(q.question)))})`);
    } else if (t === 'SINGLE_ANSWER') {
      g.questions.forEach(q => { const ks = q.options.map(o => o.key); key[n++] = q.correctOptions.map(c => L(ks.indexOf(c.key))).join(' / '); });
      groups.push(`${use('mc')}(${a}, ${J(g.questions.map(q => [tidy(q.question), q.options.map(o => tidy(o.value))]))}${I})`);
    } else if (t === 'MULTIPLE_ANSWER') {
      for (const q of g.questions) {
        const ks = q.options.map(o => o.key), k = q.correctOptions.map(c => L(ks.indexOf(c.key))).sort();
        const b = n; k.forEach(x => { key[n++] = x; });
        groups.push(`${use('multi')}(${b}, ${k.length}, ${J(tidy(q.question))}, ${J(q.options.map(o => tidy(o.value)))}${I})`);
      }
    } else if (t === 'MATCHING_HEADING') {
      const heads = q0.options.map(o => o.key); // DOL drops the example heading → renumber the shown list
      const items = q0.paragraphKeys.map(pk => `Paragraph ${L(pk)}`);
      q0.paragraphKeys.forEach(pk => { key[n++] = ROMAN[heads.indexOf(q0.correctOptions[pk].key)]; });
      groups.push(`${use('headings')}(${a}, ${J(q0.options.map(o => tidy(o.value)))}, ${J(items)}${I})`);
      if (q0.correctOptions.some((c, i) => c && !q0.paragraphKeys.includes(i))) notes.push(`headings: example paragraph(s) ${q0.correctOptions.map((c, i) => c && !q0.paragraphKeys.includes(i) ? L(i) : '').join('')} not asked`);
    } else if (t === 'MATCHING_PARAGRAPH') {
      const nPar = paras.length;
      q0.correctOptions.forEach(c => { key[n++] = L(c.key); });
      const reuse = new Set(q0.correctOptions.map(c => c.key)).size < q0.correctOptions.length;
      groups.push(`${use('matching')}(${a}, ${J(Array.from({ length: nPar }, (_, i) => L(i)))}, ${J(q0.options.map(o => tidy(o.value)))}, { reuse: ${reuse}${instr ? ', instruction: ' + J(instr) : ''} })`);
    } else if (t === 'MATCHING_FEATURE_NAME') {
      const ks = q0.options.map(o => o.key);
      q0.correctOptions.forEach(c => { key[n++] = L(ks.indexOf(c.key)); });
      const reuse = new Set(q0.correctOptions.map(c => c.key)).size < q0.correctOptions.length || q0.options.length < q0.featureNames.length;
      groups.push(`${use('matching')}(${a}, ${J(q0.options.map(o => tidy(o.value)))}, ${J(q0.featureNames.map(o => tidy(o.value)))}, { reuse: ${reuse}${instr ? ', instruction: ' + J(instr) : ''} })`);
    } else if (t === 'MATCHING_ENDING') {
      const ks = q0.options.map(o => o.key);
      q0.correctOptions.forEach(c => { key[n++] = L(ks.indexOf(c.key)); });
      groups.push(`${use('endings')}(${a}, ${J(q0.options.map(o => tidy(o.value)))}, ${J(q0.endingOptions.map(o => tidy(o.value)))}${I})`);
    } else if (t === 'SHORT_ANSWER') {
      q0.sentences.forEach((s, i) => { key[n++] = variants(q0.correctAnswers.find(c => c.key === s.key).value); });
      groups.push(`${use('short')}(${a}, ${J(q0.sentences.map(s => tidy(s.text)))}${I})`);
    } else if (/COMPLETION|COMPLETE|FLOWCHART|FLOW_CHART/.test(t)) {
      const ev = q0.nodeBlanks ? q0.nodeBlanks.flatMap(x => JSON.parse(x.editorValue || '[]')) : q0.sentences ? q0.sentences.flatMap(x => JSON.parse(x.editorValue || '[]')) : JSON.parse(q0.paragraph?.editorValue || q0.editorValue || '[]');
      const order = []; const blankNo = bid => { let i = order.indexOf(bid); if (i < 0) { order.push(bid); i = order.length - 1; } return a + i; };
      const tbl = slateTable(ev, blankNo);
      const lines = tbl ? null : slate(ev, blankNo);
      // blank → answer: by the blank's `key` when DOL lists blanks (its blankIds on answers are sometimes crossed), else by blankId
      const bkey = new Map([...(q0.blanks || []), ...(q0.sentences || []).flatMap(x => x.blanks || []), ...(q0.nodeBlanks || []).flatMap(x => (x.blanks || []).map(b => ({ id: b.blankId, key: b.blankIndex })))].map(b => [b.id, b.key]));
      const ans = bid => bkey.has(bid) ? q0.correctAnswers.find(c => c.key === bkey.get(bid)) : q0.correctAnswers.find(c => c.blankId === bid);
      order.forEach((bid, i) => { const c = ans(bid); key[a + i] = c ? (q0.options ? tidy(q0.options.find(o => o.key === c.key)?.value || c.value) : variants(c.value)) : '??'; });
      n = a + order.length;
      const head = tidy(q0.heading || '');
      if (q0.options && t === 'NOTE_COMPLETION_WITH_HINT') // word bank → summary (key = the word)
        groups.push(`${use('summary')}(${a}, ${n - 1}, ${J(lines.filter(Boolean).join(' '))}, ${J(q0.options.map(o => tidy(o.value)))}, { ${head ? 'title: ' + J(head) + ', ' : ''}${instr ? 'instruction: ' + J(instr) : ''} })`);
      else if (tbl) groups.push(`${use('table')}(${a}, ${n - 1}, ${J(tbl.headers)}, ${J(tbl.rows)}${I})`);
      else { if (q0.nodeImage) notes.push('diagram labels typed as sentences (DOL image not used)'); groups.push(`${use('notes')}(${a}, ${n - 1}, ${J(lines.filter(Boolean))}, { ${head ? 'title: ' + J(head) + ', ' : ''}${instr ? 'instruction: ' + J(instr) : ''} })`); }
    } else { notes.push(`UNSUPPORTED group ${g.questionType}`); n += g.totalQuestion || g.questions.length; }
  }
  const txtF = path.join(SPEC, slug + '.txt'), jsF = path.join(SPEC, slug + '.js'), exF = path.join(SPEC, 'expl', slug + '.js');
  if (!force && fs.existsSync(jsF)) { console.log(`SKIP ${id} ${slug} (spec exists; --force to overwrite)`); return; }
  fs.writeFileSync(txtF, paras.join('\n\n') + '\n');
  const keyStr = Object.entries(key).map(([k, v]) => `${k}: ${J(v)}`).join(', ');
  fs.writeFileSync(jsF, `// DOL Tự học ${meta.resourceId || ''} — ${J(meta.title || title)} (dolId ${id}). Passage, questions and key from the free part
// of tuhoc.dolenglish.vn (DOL's paid explanations are not used); explanations ours (./expl/${slug}.js). Generated by dolReading/dol2spec.js.
${notes.map(x => '// NOTE: ' + x).join('\n')}${notes.length ? '\n' : ''}const { ${[...helpers].join(', ')} } = require('../../vr_build');
module.exports = {
  vol: 'dol', test: ${test}, part: ${part}, title: ${J(title)}, text: '${slug}.txt', lettered: ${lettered},
  tags: ['dol-practice'],
  groups: [
    ${groups.join(',\n    ')},
  ],
  key: { ${keyStr} },
  expl: require('./expl/${slug}'),
};
`);
  if (!fs.existsSync(exF)) fs.writeFileSync(exF, 'module.exports = {\n};\n');
  reg[id] = { slug, test, src: meta.resourceId, title };
  fs.writeFileSync(REG, JSON.stringify(reg, null, 1));
  console.log(`✓ ${id} → specs/dol/${slug}.{txt,js} (t${test}p${part}, Q${start}–${n - 1})${notes.length ? ' — ' + notes.join('; ') : ''}`);
}
for (const id of args.filter(a => !a.startsWith('--'))) convert(id);
