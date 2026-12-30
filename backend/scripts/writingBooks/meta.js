// Titles, modules and small per-exercise facts of the three Writing courses
// (see build.js). Question texts here are only for exercises whose question is
// not printed right above them in the book.
'use strict';

const mod = (n, rows) => rows.map(([title, titleEn, outcomes], i) => ({ code: `WR${n}-M${i + 1}`, order: i + 1, title, titleEn, outcomes }));

const CHECK = {
  intro: ['Viết lại đề bằng từ của mình, không chép', 'Trả lời đúng câu hỏi của đề', 'Đủ các câu trong khung mở bài'],
  body: ['Một ý chính, có câu chủ đề', 'Có lý do, kết quả và ví dụ cụ thể', 'Câu nào cũng có chủ ngữ và động từ'],
  task1: ['Có số liệu và so sánh', 'Đúng thì', 'Không nêu ý kiến, không giải thích lý do'],
  upgrade: ['Giữ một ý và phát triển đến cùng', 'Nối câu bằng mệnh đề, không viết câu rời', 'Từ vựng chính xác hơn bản gốc'],
};
const T1_PARA = new Set(['1-03-6', '1-09-4', '1-09-5', '1-11-3', '1-13-4', '2-09-3', '3-01-1', '3-01-4', '3-01-5', '3-11-1']);
function checklist(id, name) {
  if (/^Step 4/.test(name)) return CHECK.intro;
  if (id === '1-12-4') return ['Mở bài: ba câu, nêu rõ đồng ý hay không', 'Kết bài: một hoặc hai câu, cùng phía với mở bài', 'Không thêm ý mới ở kết bài'];
  if (T1_PARA.has(id)) return /-(09-4|09-5|13-4|01-1)$/.test(id) ? ['Hai đặc điểm chính', 'Overview không có số liệu', 'Đúng thì'] : CHECK.task1;
  if (/^(Improve|Upgrade)/.test(name)) return CHECK.upgrade;
  return CHECK.body;
}
const defaultInstruction = (ex) => ({
  sentence_transform: 'Translate into English.', matching: 'Match the two halves.', mcq: 'Choose the correct answer.',
  gap_fill: 'Complete the sentences.', error_correction: 'Each sentence has one mistake. Write the correct sentence.',
}[ex.type] || 'Do the exercise.');

// image: a picture printed earlier in the book that the exercise uses again
const common = {
  // questions the Đề lẻ bank words a little differently, or holds twice
  bankId: {
    'The pie charts below show the types of material recycled in Sydney, Melbourne and worldwide.': '6a8c0bf58bafbec237853163',
    'The table shows the number of international students in four countries and the money each country earned from them in 2005.': '6b34e9c41760e17989e6f3d7',
    'The following chart shows the results of a British survey taken in 2009 related to housing preferences of UK people.': '69ccfb8fc3dfac9a6ca873cd',
    'The first chart below shows how energy is used in an average Australian household. The second chart shows the greenhouse gas emissions which result from this energy use.': '6a8e5b9dbc78d7b28ea1d9df',
    'The diagrams below show the changes that have taken place at West Park Secondary School since its construction in 1950.': '6aa117a182c95810be773b50',
    'The maps show the transformation of the village of Eastminster between 1999 and 2009.': '6ab51b744db96d78f0045037',
    'The diagram below shows the process of milk production.': '69ccfb39c3dfac9a6ca873c1',
  },
  checklist, defaultInstruction, question: {}, samples: {}, card: [], planFrom: {}, planText: {}, image: {}, rubric: {} };
const TEST = (n) => ({
  code: 'TEST', title: 'Bài kiểm tra cuối khóa', titleEn: 'Final test — 90 minutes', minutes: 90,
  objectives: ['Phần A: ngôn ngữ (30 phút)', 'Phần B: một bài Task 1 (20 phút)', 'Phần C: một bài Task 2, chọn một trong hai đề (40 phút)'], n,
});

module.exports = {
  1: {
    ...common,
    course: {
      title: 'IELTS Writing — Quyển 1 (Band 4 → 5)', skill: 'writing', taskType: 'foundation', language: 'vi', targetBand: '4.0 → 5.0',
      description: 'Theo sách IELTS Writing Quyển 1 của thầy Dan: 16 buổi, buổi lẻ học Task 1, buổi chẵn học Task 2. Viết câu đúng, viết đoạn đủ ý, rồi viết được bài hoàn chỉnh.',
    },
    modules: mod(1, [
      ['Phần 1 · Câu đúng', 'LESSONS 1–4', ['Một số liệu, ba kiểu câu', 'Câu đơn, câu ghép và câu phức', 'So sánh số liệu']],
      ['Phần 2 · Xu hướng và đoạn văn', 'LESSONS 5–8', ['Ngôn ngữ xu hướng, giới từ', 'Đoạn thân bài: ý → lý do → kết quả → ví dụ']],
      ['Phần 3 · Từ đoạn đến bài', 'LESSONS 9–12', ['Introduction, Overview và Body của Task 1', 'Nêu ý kiến, mở bài và kết bài Task 2']],
      ['Phần 4 · Viết trọn bài', 'LESSONS 13–16', ['Biểu đồ tĩnh: bảng và biểu đồ cột', 'Hai bài Task 2 hoàn chỉnh: Advantages & Disadvantages, Agree or Disagree']],
      ['Phụ lục', 'APPENDICES', ['Bài kiểm tra cuối khóa', 'Ngân hàng từ vựng 6 chủ đề', 'Luyện dịch thêm', 'Bảng tổng hợp']],
    ]),
    appendix: {
      A: TEST(1),
      B: { code: 'PB', title: 'Phụ lục B — Ngân hàng từ vựng: 6 chủ đề', titleEn: 'Vocabulary bank' },
      C: { code: 'PC', title: 'Phụ lục C — Luyện dịch thêm', titleEn: 'Extra practice: translation' },
      D: { code: 'PD', title: 'Phụ lục D — Bảng tổng hợp', titleEn: 'Cheat sheet' },
    },
    image: { '1-05-5': 'media/image3.jpeg', '1-05-6': 'media/image3.jpeg', '1-11-3': 'media/image6.jpeg' },
    question: { '1-13-5': 'The table shows the number of international students in four countries and the money each country earned from them in 2005.' },
    samples: {
      '1-04-4': ['I use social media because it helps me stay in touch with my friends.', 'Although my phone is useful, it takes a lot of my time.', 'If people do not check the news, they may believe fake stories.'],
      '1-06-6': 'One of the main advantages of smartphones is that they make communication cheap. This is because people can make video calls through free apps. As a result, families who live far apart can talk every day. For example, a worker in Japan can see his children in Vietnam on Zalo every evening without paying extra money. In addition, smartphones help people find information quickly. Users can read the news or find a hospital in a few seconds.',
    },
    card: ['1-06-4', '1-08-3', '1-10-3'],
    // the plan the student makes just before writing the paragraph
    planFrom: { '1-06-5': '4', '1-08-4': '3', '1-10-4': '3' },
    planText: {
      '1-06-6': '**The widespread use of smartphones and tablets has changed the way people communicate. Do the advantages of this development outweigh the disadvantages?**',
      '1-10-5': '**The working week should be shorter and workers should have a longer weekend. Do you agree or disagree?**',
      '1-06-5': '**Choose one idea:** (a) phones make communication cheap; (b) phones give people information quickly.\n**Plan:** because (why?) → result (so what?) → example (who? where?)',
      '1-08-4': '**Plan:** because (why?) → result (so what?) → example (who? where?)',
      '1-10-4': '**The working week should be shorter and workers should have a longer weekend. Do you agree or disagree?**\n\n**Plan:** choose one side. Reason 1: idea → because → result → example.',
    },
  },
  2: {
    ...common,
    course: {
      title: 'IELTS Writing — Quyển 2 (Band 5 → 6)', skill: 'writing', taskType: 'foundation', language: 'vi', targetBand: '5.0 → 6.0',
      description: 'Theo sách IELTS Writing Quyển 2 của thầy Dan: 16 buổi. Task 1 đủ các dạng, gồm bản đồ và quy trình; Task 2 đủ bảy dạng đề, mỗi buổi viết trọn một bài.',
    },
    modules: mod(2, [
      ['Phần 1 · Nối ý, so sánh', 'LESSONS 1–4', ['Nối nhiều xu hướng trong một câu', 'So sánh hai biểu đồ tĩnh', 'Dạng 1: Advantages & Disadvantages']],
      ['Phần 2 · Biểu đồ kết hợp và bản đồ', 'LESSONS 5–8', ['Hai biểu đồ, một bài viết', 'Dạng 2: Agree or Disagree', 'Dạng 3: Discuss Both Views']],
      ['Phần 3 · Bản đồ, nguyên nhân và giải pháp', 'LESSONS 9–12', ['Bản đồ hai và ba giai đoạn', 'Dạng 4: Cause & Solution', 'Dạng 5: Effect & Solution']],
      ['Phần 4 · Quy trình và hai dạng cuối', 'LESSONS 13–16', ['Quy trình sản xuất và vòng đời', 'Dạng 6: Cause & Effect', 'Dạng 7: Positive or Negative Development']],
      ['Phụ lục', 'APPENDICES', ['Bài kiểm tra cuối khóa', 'Hai bài viết thêm', 'Luyện dịch ngữ pháp', 'Ngân hàng từ vựng 15 chủ đề', 'Bảng tổng hợp']],
    ]),
    appendix: {
      A: TEST(2),
      B: { code: 'PB', title: 'Phụ lục B — Hai bài viết thêm', titleEn: 'Extra practice: two more essays', minutes: 80 },
      C: { code: 'PC', title: 'Phụ lục C — Luyện dịch ngữ pháp', titleEn: 'Grammar practice: translation' },
      D: { code: 'PD', title: 'Phụ lục D — Ngân hàng từ vựng: 15 chủ đề', titleEn: 'Vocabulary bank' },
      E: { code: 'PE', title: 'Phụ lục E — Bảng tổng hợp', titleEn: 'Cheat sheet' },
    },
    card: [],
    image: { '2-07-4': 'media/image12.jpeg', '2-09-3': 'media/image12.jpeg' },
    rubric: { '2-09-3': { checklist: ['Overview hai câu', 'Chia hai đoạn: phía tây và phía đông đường tàu', 'Có một câu về thứ không thay đổi', 'Bị động quá khứ: was / were + V3'] } },
    planText: { '2-06-6': '**Some people believe that it is better for an individual to be unemployed than to stay in a job that they do not enjoy. To what extent do you agree or disagree?**' },
  },
  3: {
    ...common,
    course: {
      title: 'IELTS Writing — Quyển 3 (Band 6 → 7+)', skill: 'writing', taskType: 'foundation', language: 'vi', targetBand: '6.0 → 7.0+',
      description: 'Theo sách IELTS Writing Quyển 3 của thầy Dan: 16 buổi. Task 1 với dự báo, nhiều số liệu, sơ đồ phòng; Task 2 phát triển ý sâu và viết câu ở Band 7 cho cả bảy dạng đề.',
    },
    modules: mod(3, [
      ['Phần 1 · Dự báo, phát triển ý', 'LESSONS 1–4', ['Quá khứ, hiện tại và dự báo trong một biểu đồ', 'Từ Band 6 lên Band 7', 'Dạng 1 ở Band 7']],
      ['Phần 2 · Liên kết số liệu và lập luận', 'LESSONS 5–8', ['Nối hai nguồn số liệu', 'Bản đồ quy hoạch', 'Dạng 2 và dạng 3 ở Band 7']],
      ['Phần 3 · Sơ đồ phòng và quy trình', 'LESSONS 9–12', ['Layout: phòng và tòa nhà', 'Quy trình viết liền mạch', 'Dạng 4 và dạng 5 ở Band 7']],
      ['Phần 4 · Chọn số liệu, về đích', 'LESSONS 13–16', ['Chọn và gộp số liệu', 'Mọi dạng Task 1 trong 20 phút', 'Dạng 6 và dạng 7 ở Band 7']],
      ['Phụ lục', 'APPENDICES', ['Bài kiểm tra cuối khóa', 'Kho cách viết lại Task 1', 'Ngân hàng từ vựng 12 chủ đề', 'Bảng tổng hợp']],
    ]),
    appendix: {
      A: TEST(3),
      B: { code: 'PB', title: 'Phụ lục B — Kho cách viết lại Task 1', titleEn: 'Task 1 paraphrase bank' },
      C: { code: 'PC', title: 'Phụ lục C — Ngân hàng từ vựng: 12 chủ đề', titleEn: 'Vocabulary bank' },
      D: { code: 'PD', title: 'Phụ lục D — Bảng tổng hợp', titleEn: 'Cheat sheet' },
    },
    card: [],
    planText: { '3-06-5': '**Globalisation has brought significant changes to economies around the world, but its effects are not always positive. To what extent do you agree or disagree?**' },
    rubric: {
      '3-01-1': {
        checklist: ['Bỏ “we can see that” (thừa) và đổi “old people” thành “older people”', 'Overview không có số liệu (27%)', 'Phần tương lai dùng cách nói dự báo'],
        sampleAnswer: 'Overall, the proportion of older people rose in all three countries and is predicted to keep growing. Although Japan had the lowest figure for most of the period, it is expected to have the highest by 2040.',
      },
      '3-06-5': { minWords: 110, maxWords: 160 },
      '3-11-1': { checklist: ['Không dùng then hoặc after that', 'Nối các bước: once + V3, before being + V3, where …', 'Hiện tại đơn, bị động'] },
    },
  },
};
