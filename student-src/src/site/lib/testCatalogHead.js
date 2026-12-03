// Build time only (ssr.jsx → scripts/prerender-site.mjs fills site/de-thi-ielts.html's
// <!--head--> slot): the title, description, keywords, share tags and JSON-LD
// that search engines read, from the same facts as the page.
import { catalogFacts } from './testCatalog';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const URL = 'https://ieltsthayha.com/de-thi-ielts';
const IMG = 'https://ieltsthayha.com/img/big_logo.png';

export function catalogHead() {
  const { list, vols, maxVol, nR, nL, volRange, camRange, faq } = catalogFacts();
  const title = `Đề thi IELTS ${volRange} & Recent Actual Tests – Luyện Reading, Listening online có giải thích`;
  const desc = `Luyện ${nR} đề IELTS Reading và ${nL} đề Listening: bộ đề IELTS ${volRange} (Original Exams), IELTS Recent Actual Tests, ${camRange}. Thi thử trên máy, chấm điểm, quy đổi band, giải thích đáp án tiếng Việt.`;
  const keywords = ['đề IELTS Vol', `IELTS Vol ${maxVol}`, ...[...vols].sort((a, b) => b - a).slice(0, 4).map((v) => `giải đề Vol ${v}`),
    'IELTS Recent Actual Tests', 'recent actual test', 'đề thi IELTS thật', 'luyện đề IELTS online', 'IELTS Reading practice',
    'IELTS Listening practice', 'Cambridge IELTS', camRange, 'thi thử IELTS trên máy', 'đề IELTS có giải thích'].join(', ');
  const ld = [
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
    { '@context': 'https://schema.org', '@type': 'ItemList', name: `Đề thi IELTS ${volRange}, Recent Actual Tests, ${camRange}`,
      itemListElement: list.map((g, i) => ({ '@type': 'ListItem', position: i + 1, name: g.label, url: `${URL}#${g.id}` })) },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Trang chủ', item: 'https://ieltsthayha.com/' },
      { '@type': 'ListItem', position: 2, name: 'Đề thi IELTS', item: URL }] },
  ];
  const meta = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}"/>`,
    `<meta name="keywords" content="${esc(keywords)}"/>`,
    `<link rel="canonical" href="${URL}" />`,
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="EnglishWithDan" />',
    '<meta property="og:locale" content="vi_VN" />',
    `<meta property="og:url" content="${URL}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(desc)}" />`,
    `<meta property="og:image" content="${IMG}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(desc)}" />`,
    `<meta name="twitter:image" content="${IMG}" />`,
  ];
  return {
    head: meta.join('\n  '),
    ld: ld.map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n  '),
  };
}
