// Probe tuhoc.dolenglish.vn Reading practice listing: log XHR/fetch calls (to find the filter API body).
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36' });
  const seen = [];
  page.on('request', r => {
    const t = r.resourceType();
    if (t === 'xhr' || t === 'fetch') seen.push(r.method() + ' ' + r.url() + (r.postData() ? '  BODY ' + r.postData().slice(0, 1500) : ''));
  });
  await page.goto('https://tuhoc.dolenglish.vn/luyen-thi-ielts/ielts-reading-practice?page=1', { waitUntil: 'networkidle' });
  console.log('--- after load'); seen.splice(0).forEach(s => console.log(s));
  const two = page.locator('a[href*="page=2"]').first();
  if (await two.count()) { await two.click(); await page.waitForTimeout(4000); }
  console.log('--- after click page 2'); seen.splice(0).forEach(s => console.log(s));
  const names = await page.$$eval('a[href*="ielts-reading-practice-"]', as => as.map(a => a.getAttribute('href')));
  console.log([...new Set(names)].slice(0, 20).join('\n'));
  await browser.close();
})();
