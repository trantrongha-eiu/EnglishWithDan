// Download the FREE content of DOL Reading passages (passage text, questions, answer key) → web/dol/<id>.json.
// DOL's "Giải thích chi tiết theo Linearthinking" is PAID (PRO) content that leaks into the page payload: every
// `explanation` object and the passage-level explanation doc are DROPPED before anything is written. Explanations
// on our site are written by us.
//   node dol_fetch.js [--all] [--only id1,id2] [--force]     (default: only passages whose title is not in the bank)
const fs = require('fs'), path = require('path');
const OUT = path.join(__dirname, 'web', 'dol'); fs.mkdirSync(OUT, { recursive: true });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const args = process.argv.slice(2);
const meta = require('./web/meta.json');
const only = args.includes('--only') ? new Set(args[args.indexOf('--only') + 1].split(',')) : null;
const ids = only ? [...only] : args.includes('--all') ? Object.keys(meta) : [...new Set(require('./dol_titlecmp').miss.map(m => m.id))];
const DROP = new Set(['explanation', 'readingExplanationEditorDoc', 'detailExplanation', 'locatedPassage', 'createdBy', 'lastModifiedBy', 'pages', 'importSheetUrl', 'importStatistic']);
const scrub = o => Array.isArray(o) ? o.map(scrub) : o && typeof o === 'object'
  ? Object.fromEntries(Object.entries(o).filter(([k]) => !DROP.has(k) && !/explanation/i.test(k)).map(([k, v]) => [k, scrub(v)])) : o;
(async () => {
  let ok = 0, fail = 0;
  for (const id of ids) {
    const f = path.join(OUT, id + '.json'), m = meta[id];
    if (!m || (!args.includes('--force') && fs.existsSync(f))) continue;
    const url = m.solUrl || m.doUrl;
    try {
      const html = await (await fetch('https://tuhoc.dolenglish.vn/' + url, { headers: { 'User-Agent': UA } })).text();
      const mm = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
      const d = mm && JSON.parse(decodeURIComponent(JSON.parse(mm[1]).props.pageProps.encryptedData)).data?.data;
      if (!d || !d.questionGroups) { console.log('NO DATA', id, m.name); fail++; }
      else { fs.writeFileSync(f, JSON.stringify({ meta: m, data: scrub(d) })); ok++; }
    } catch (e) { console.log('ERR', id, e.message); fail++; }
    if ((ok + fail) % 20 === 0) console.log('…', ok, fail);
    await sleep(1200);
  }
  console.log('done saved', ok, 'failed', fail);
})();
