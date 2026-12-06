// Per-passage page meta (resourceId e.g. CAM16_R1_P3, DO_TEST / VIEW_SOLUTION urls) → web/meta.json
const fs = require('fs'), path = require('path');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const items = require('./web/dol_items.json');
const F = path.join(__dirname, 'web', 'meta.json');
const out = fs.existsSync(F) ? JSON.parse(fs.readFileSync(F, 'utf8')) : {};
(async () => {
  for (const it of items) {
    if (out[it.id]) continue;
    try {
      const r = await fetch(`https://api.dolenglish.vn/public/page-management/api/page/tests/PRACTICE_TEST/${it.id}`, { headers: { 'User-Agent': UA, Origin: 'https://tuhoc.dolenglish.vn' } });
      const j = await r.json();
      const pg = t => (j.pages || []).find(p => p.templateTypeId === t) || {};
      out[it.id] = { name: it.name, resourceName: j.resourceName, resourceId: pg('DO_TEST').resourceId || (j.pages || [])[0]?.resourceId,
        title: pg('DO_TEST').dol?.title, doUrl: pg('DO_TEST').url, solUrl: pg('VIEW_SOLUTION').url, types: (j.pages || []).map(p => p.templateTypeId) };
    } catch (e) { console.log('ERR', it.id, e.message); }
    if (Object.keys(out).length % 25 === 0) { fs.writeFileSync(F, JSON.stringify(out, null, 1)); console.log(Object.keys(out).length); }
    await sleep(700);
  }
  fs.writeFileSync(F, JSON.stringify(out, null, 1));
  console.log('done', Object.keys(out).length);
})();
