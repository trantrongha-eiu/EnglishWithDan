// DOL Reading practice listing → web/dol_items.json, read from the public SSR listing pages (?page=N).
// (The search API api.dolenglish.vn/.../filter now answers HUMAN_CHECK_REQUIRED — Cloudflare Turnstile; we do not bypass it.)
const fs = require('fs'), path = require('path');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const all = [];
  for (let p = 1; p <= 40; p++) {
    const r = await fetch(`https://tuhoc.dolenglish.vn/luyen-thi-ielts/ielts-reading-practice?page=${p}`, { headers: { 'User-Agent': UA } });
    const s = await r.text();
    const m = s.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) { console.log('page', p, 'HTTP', r.status, 'no data'); break; }
    const j = JSON.parse(decodeURIComponent(JSON.parse(m[1]).props.pageProps.encryptedData));
    const fe = j.data.pageData.fromElastic;
    const rows = fe.data || [];
    for (const x of rows) all.push({ id: x.id, name: x.name, takes: x.takes, ...Object.fromEntries(Object.entries(x.snippet || {}).filter(([, v]) => v != null)) });
    console.log('page', p, rows.length, 'total', fe.totalResults);
    if (rows.length < 15) break;
    await sleep(1500);
  }
  fs.writeFileSync(path.join(__dirname, 'web', 'dol_items.json'), JSON.stringify(all, null, 1));
  console.log('saved', all.length);
})();
