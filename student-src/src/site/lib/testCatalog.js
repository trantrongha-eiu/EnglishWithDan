// The /de-thi-ielts catalog: what the page and its <head> say about the test
// bank. The data (data/test-catalog.json) is written from the live database
// by backend/scripts/seo/buildTestCatalog.js; everything else is computed here,
// once for the page body (pages/TestCatalog.jsx) and once for the head
// (lib/testCatalogHead.js, at build time only).
import data from '../data/test-catalog.json';

const num = (s) => +((String(s).match(/\d+/) || [0])[0]);

export function catalogFacts(list = data.list) {
  const vols = list.filter((g) => g.vol).map((g) => g.vol);
  const maxVol = Math.max(...vols);
  const nR = list.reduce((a, g) => a + g.reading.length, 0);
  const nL = list.reduce((a, g) => a + g.listening.length, 0);
  const volRange = `Vol 1–${maxVol}`;
  const cams = list.filter((g) => /^cambridge/.test(g.id)).map((g) => num(g.label)).sort((a, b) => a - b);
  const camRange = cams.length ? `Cambridge IELTS ${cams[0]}–${cams[cams.length - 1]}` : 'Cambridge IELTS';
  const faq = [
    ['Đề IELTS Vol là gì?', `Các bộ đề “IELTS Vol” (Vol 1, Vol 2 … Vol ${maxVol} – Original Exams) là tuyển tập đề Reading và Listening được học viên Việt Nam dùng nhiều nhất để luyện thi IELTS trên máy. Trên EnglishWithDan, mỗi đề Vol được chia thành từng passage / part để luyện riêng và gộp thành đề full 40 câu “Vol N - Test N”.`],
    ['IELTS Recent Actual Tests là gì?', 'Recent Actual Tests là các đề sưu tầm theo nội dung những kỳ thi IELTS gần đây. Bạn có thể làm Reading (Actual Mocktest) và Listening (Actual Test) như thi thật, chấm điểm và quy đổi band ngay sau khi nộp bài.'],
    ['Đề có giải thích đáp án không?', 'Có. Mỗi câu hỏi có dịch nghĩa, vị trí thông tin, câu trích trong bài đọc hoặc transcript và phân tích vì sao chọn đáp án, viết bằng tiếng Việt.'],
    ['Luyện đề IELTS online ở đâu?', 'Đăng nhập ieltsthayha.com, vào mục Reading hoặc Listening, chọn bộ đề (Vol, Recent Actual Tests, Cambridge) và làm bài ở giao diện thi trên máy giống IDP / British Council.'],
  ];
  return { list, vols, maxVol, nR, nL, volRange, camRange, faq };
}
