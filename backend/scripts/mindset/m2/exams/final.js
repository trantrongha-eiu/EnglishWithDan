// Mindset for IELTS 2 — FINAL TEST (Unit 5–8), 80 minutes.
// Original test written for the course (the book has no progress tests):
// every text, audio script and item below is new, built from the
// vocabulary, grammar and exam skills of Units 5–8 (business and work,
// the natural environment, education systems, festivals and traditions ·
// will / going to, so / too / either / neither, should / have to / must,
// first and second conditionals · True / False / Not Given, summary
// completion from a list, matching features, Yes / No / Not Given,
// Section 3 MCQ + notes, Section 4 lecture notes + MCQ).
//
// Same layout as midterm.js: Reading & Listening book → NO Writing part;
// buildMindset.js → module M2-FIN (after Unit 8) with one lesson M2-FIN-L1
// (/app/mindset-exam?lesson=M2-FIN-L1); audio via examAudio.js m2 final →
// data/mindset2/audio/<file>. Exercise codes = position: once students
// have taken the test, only append.
'use strict';

const { mcq, gap, passage } = require('../../dsl');

const TFNG = ['TRUE', 'FALSE', 'NOT GIVEN'];
const YNNG = ['YES', 'NO', 'NOT GIVEN'];
const PEOPLE = ['Ruth Okoye', 'Sam Reid', 'Claire Dunn', 'Martin Hale'];

// Items below are written with the right option FIRST ('A'); place() moves
// it to the letter given by `at` (one letter per item) so the key isn't
// all A's. Explanations never name a letter for these sets.
function place(items, at) {
  if (at.length !== items.length) throw new Error('place(): ' + at.length + ' letters for ' + items.length + ' items');
  return items.map(([prompt, opts, ans, why], i) => {
    if (ans !== 'A') throw new Error('place(): write the right option first — ' + prompt);
    const k = at.charCodeAt(i) - 65;
    const o = opts.slice(1);
    o.splice(k, 0, opts[0]);
    return [prompt, o, at[i], why];
  });
}

// ── Reading texts ───────────────────────────────────────────────────
const VALDERA = `**The Festival that Saved a Village**

Twenty years ago, the mountain village of Valdera seemed to be dying. Its population had fallen from over 2,000 in the 1950s to fewer than 300, most of them over sixty. The school had closed, the last shop was about to shut, and young people left as soon as they finished their education. 'We used to say that the only thing growing in Valdera was the age of the residents,' jokes the mayor, Giulia Ferro.

Today, the village is busy all year round, and the reason is a festival. It began in 2006, when a group of residents decided to bring back an old tradition that had not been celebrated since the Second World War: the Night of Lanterns. On the first Saturday of October, to mark the end of the chestnut harvest, villagers used to walk through the streets carrying paper lanterns, before sharing a meal in the main square.

The first modern festival was a small affair, attended by about 400 people, most of them relatives of the villagers. However, photographs of the lantern parade were widely shared online, and visitor numbers grew quickly. Last year, more than 25,000 people came over the festival weekend, and tickets for the dinner in the square, which has room for 1,200 guests, sold out in under an hour.

The organisers have worked hard to keep the festival true to its origins. All the lanterns are still made by hand, using the same techniques as a century ago, and every child in the village learns how to make them at a workshop held each September. The dinner menu is based on traditional recipes, and every ingredient must come from within 30 kilometres of the village. 'We could make more money by inviting big food companies,' says Ferro, 'but then it would just be another festival. People come here because it's real.'

The economic effects have been remarkable. Three restaurants and two small hotels have opened, and several empty houses have been bought and restored by families from the city. In 2019, the village school reopened with eleven pupils; it now has thirty-four. Perhaps most importantly, some young people who had left Valdera are now coming back. Marco Bellini, 31, returned from Milan to open a shop selling lanterns and other local crafts. 'Ten years ago, there was no future here for someone my age,' he says. 'Now there is.'

Not everyone is completely happy, however. Some older residents complain that the narrow streets are far too crowded on the festival weekend, and parking has become a serious problem. In response, the organisers now run free buses from a car park in the valley below, and the festival has been extended from one day to a whole weekend to spread the crowds. Ferro admits that there is a limit. 'If the festival became too big, it would destroy the very thing that people come to see,' she says.`;

const FOURDAY = `**Is Four the New Five?**

For more than a century, the five-day working week has been treated as a fact of life. Yet in recent years, hundreds of companies around the world have experimented with something that once sounded like a dream: a four-day week with no cut in pay. In most of these trials, employees work around 32 hours instead of 40, on condition that they produce as much as they did before. The results have been surprisingly positive, and in my view they deserve to be taken seriously.

Consider the experience of Harlow & Price, a small accounting firm with 40 staff. Its managing director, Ruth Okoye, admits that she was nervous before the trial. 'Accountants are paid for their time, so I assumed we would lose money,' she says. Instead, the firm's income rose slightly during the six-month trial, and the number of days that staff took off sick fell by almost half. 'When people know they have a long weekend coming, they stop wasting time in meetings,' Okoye explains. The firm has now made the four-day week permanent.

Employees, unsurprisingly, are enthusiastic. Sam Reid, a software developer at a different company, uses his extra day to look after his two young children, which saves his family around £400 a month in childcare. 'I'm less tired, and I actually enjoy my work more,' he says. Not every worker feels the same, however. Claire Dunn, a marketing manager, says that fitting five days of work into four means she rarely has time for a proper lunch break. 'Fridays off are lovely,' she says, 'but Monday to Thursday are exhausting.'

Economists are more divided. Professor Martin Hale, who has studied several of the trials, points out that most of the companies that volunteered were small offices, where work can easily be reorganised. 'It's much harder in a hospital or a school, where someone has to be there every day,' he says. 'You can't just ask a nurse to treat patients faster.' He also suspects that some firms took part partly for the publicity.

These are fair points, but I do not think they are reasons to give up on the idea. It is true that a four-day week will not suit every organisation in the same form; hospitals, for example, could offer staff more flexible shift patterns instead. What the trials show clearly is that the number of hours people spend at work is a poor measure of what they achieve.

Of course, the change will not happen overnight. Many managers still believe that staff who are seen at their desks are the ones working hardest, and this attitude may be the biggest obstacle of all. Governments could help by supporting further trials in sectors such as education and healthcare. In my opinion, within twenty years the five-day week will look as old-fashioned as the six-day week does today.`;

const P1 = passage(VALDERA, { caption: 'Reading Passage 1' });
const P2 = passage(FOURDAY, { caption: 'Reading Passage 2' });

// ── Listening scripts (Gemini TTS, 2 voices max per recording) ─────────
const S1 = [
  ['Hana', "Ben, have you had a chance to read the feedback forms from last year's arts festival?"],
  ['Ben', "Yes, all hundred and fifty of them. Most people enjoyed it, but the main complaint wasn't what I expected."],
  ['Hana', 'Let me guess. The food?'],
  ['Ben', "No, actually the catering got really good comments, and nobody minded the ticket prices. What people didn't like was that so many events were cancelled at the last minute. Three concerts were called off on the day itself."],
  ['Hana', "That's because two bands let us down. OK, so this year we need a back-up for every headline act."],
  ['Ben', "Agreed. Now, the date. Last year it was in March, but that's far too close to the exams."],
  ['Hana', "The Student Union suggested May, but a lot of students have already gone home by then. What about April, just after the Easter break?"],
  ['Ben', "April's perfect. Let's go for the third week. And the budget? The university has cut spending again."],
  ['Hana', "Our grant has gone down from eight thousand pounds to five thousand, so we'll need a sponsor. My cousin suggested asking a bank, but I'd rather work with a local business. And the good news is that the bookshop on Church Street has already offered to sponsor us."],
  ['Ben', 'Brilliant. What about the concerts? Last year the main hall was much too small.'],
  ['Hana', "The sports centre is bigger, but the sound in there is awful. I think we should use the open-air theatre in the park this time."],
  ['Ben', "Weather permitting! But you're right. We can keep the sports centre as a back-up if it rains."],
  ['Hana', "OK. Let's go through the other events. Saturday morning is the pottery workshop."],
  ['Ben', 'Last year we had fifteen places and it was fully booked, so this year we can take twenty people.'],
  ['Hana', 'Twenty. Then on Saturday afternoon, the portrait competition. Last year the winning portrait went on the website, but this year it will be displayed in the library for a month.'],
  ['Ben', 'Nice. And the student play on Saturday evening? The drama society has written it and they have enough actors, but they still need someone to make the costumes.'],
  ['Hana', "I'll put a notice up. Then on Sunday, the poetry evening. Tickets were three pounds last year. Shall we keep that?"],
  ['Ben', "Let's make it four. The bookshop is giving every guest a free book, so it's still good value."],
  ['Hana', 'Four pounds, fine. And to finish the festival on Sunday night, we wanted a fireworks display.'],
  ['Ben', "The council said no, because of the animals in the park. So we're having a light show instead."],
  ['Hana', "A light show will look great. Finally, advertising. Last year we relied on social media, but the forms say most people found out about the festival from posters around the campus."],
  ['Ben', "So this year we'll mainly use posters, and just a few online posts."],
];

const S2 = [
  ['Lecturer', 'Good morning, everyone. In our last lecture, we looked at the three most common types of business: sole traders, partnerships and limited companies. Today, I want to talk about a type of business that has grown rapidly over the last twenty years: the social enterprise.'],
  ['Lecturer', "So, what is a social enterprise? Put simply, it's a business that exists mainly to solve a social or environmental problem. Like any other business, it sells products or services, and it tries to make a profit. The difference is what happens to that profit. In an ordinary company, profits are paid to the shareholders. In a social enterprise, most of the profit, usually at least half, is put back into the business or used for its social aims."],
  ['Lecturer', "It's important not to confuse social enterprises with charities. A charity depends mainly on donations. A social enterprise earns most of its income through trade, in other words by selling things, and that makes it far more independent."],
  ['Lecturer', "Let me give you some examples. One common type employs people who find it hard to get a job, for example people who have been homeless, or who have been in prison. A bakery in this city employs ex-prisoners. It trains them for a year, and around seventy per cent of them then find permanent jobs elsewhere."],
  ['Lecturer', 'Another type focuses on the environment. One company I have studied collects old furniture that would otherwise go to waste, repairs it, and sells it at low prices to families on low incomes.'],
  ['Lecturer', "So why are social enterprises becoming so popular? One reason is consumers. Surveys show that young people in particular are willing to pay a little more if they know their money is doing some good. Another reason is technology. Crowdfunding websites have made it much easier for small start-ups to raise money directly from the public, without going to a bank."],
  ['Lecturer', "However, running a social enterprise isn't easy. The biggest challenge, according to most founders, isn't finding customers. It's getting the money they need to grow. Banks are often unwilling to lend to businesses that don't aim to make as much profit as possible, even when those businesses are no smaller or riskier than other start-ups."],
  ['Lecturer', "Another difficulty is balancing the two goals. If the business focuses too much on its social aims, it may not survive financially. But if it focuses too much on profit, it may lose its purpose."],
  ['Lecturer', "Right. For next week's seminar, I'd like each of you to find a social enterprise in your own area and prepare a short presentation about it, no more than five minutes. You don't need to write an essay this time. See you next week."],
];

const WORDS = ['leave', 'parking', 'housing', 'return', 'money', 'food', 'transport', 'workshops'];

const L = { examPart: 'listening' };
const R = { examPart: 'reading' };
const G = { examPart: 'language' };

module.exports = {
  key: 'fin',
  kind: 'final',
  title: 'Final Test',
  titleVi: 'Bài thi cuối khóa',
  units: [5, 8],
  afterUnit: 8,
  minutes: 80,
  outcomes: [
    'Kiểm tra từ vựng, ngữ pháp và kỹ năng Reading & Listening của Unit 5–8 trong một bài thi 80 phút',
    'Listening 20 câu (Section 3 + Section 4) · Reading 20 câu (2 bài đọc) · Từ vựng & Ngữ pháp 30 câu',
  ],
  parts: [
    { key: 'listening', title: 'Listening', icon: '🎧', minutes: 25,
      intro: 'Two recordings (Section 3 and Section 4), 20 questions. You can play each recording TWICE. Read the questions first, then answer while you listen.' },
    { key: 'reading', title: 'Reading', icon: '📖', minutes: 35,
      intro: 'Two passages, 20 questions. Read the passage on the left and answer the questions on the right. Check the word limit in each set of questions.' },
    { key: 'language', title: 'Vocabulary & Grammar', icon: '🧩', minutes: 20,
      intro: '30 questions on the vocabulary and grammar of Units 5–8.' },
  ],
  audio: [
    { key: 'S1', file: 'M2_FIN_S1.mp3', title: 'Section 3 — Planning a student arts festival (Questions 1–10)',
      voices: { Hana: 'Zephyr', Ben: 'Fenrir' }, tempo: 0.92, script: S1,
      style: 'Read this conversation between two university students for an IELTS Listening Section 3 practice test for B1+ learners. Speak naturally, like two friends organising an event, clearly and at a normal pace, with short pauses between turns.' },
    { key: 'S2', file: 'M2_FIN_S2.mp3', title: 'Section 4 — A lecture on social enterprises (Questions 11–20)',
      voices: { Lecturer: 'Charon' }, tempo: 0.92, script: S2,
      style: 'Read this university lecture for an IELTS Listening Section 4 practice test for B1+ learners. Speak like a friendly lecturer: clear, well organised, at a normal pace. Pause briefly after each sentence and a little longer between paragraphs.' },
  ],

  ex: [
    // ── LISTENING ── Section 3 ───────────────────────────────────────
    mcq('Listening — Section 3: Questions 1–4',
      'Choose the correct letter, A, B or C.',
      [
        ["What was the main complaint about last year's festival?", ['the quality of the food', 'the price of the tickets', 'last-minute cancellations'], 'C',
          'Đồ ăn được khen ("got really good comments"), không ai phàn nàn giá vé → "so many events were cancelled at the last minute".'],
        ['When will the festival take place this year?', ['in March', 'in April', 'in May'], 'B',
          'Tháng 3 quá gần kỳ thi, tháng 5 sinh viên đã về quê → "April, just after the Easter break… Let\'s go for the third week."'],
        ['Who has offered to sponsor the festival?', ['a local bookshop', 'a bank', 'the Student Union'], 'A',
          'Ngân hàng chỉ là gợi ý của anh họ Hana ("suggested asking a bank") → "the bookshop on Church Street has already offered to sponsor us".'],
        ['Where will the concerts be held?', ['in the open-air theatre', 'in the main hall', 'in the sports centre'], 'A',
          'Hội trường chính quá nhỏ, nhà thi đấu âm thanh kém → "the open-air theatre in the park"; nhà thi đấu chỉ là phương án dự phòng khi mưa.'],
      ], { ...L, examAudio: 'S1' }),
    gap('Listening — Section 3: Questions 5–10',
      'Complete the notes. Write ONE WORD AND/OR A NUMBER for each answer.',
      [
        ['Pottery workshop: maximum ____ people', '20|twenty', 'Năm ngoái 15 chỗ (bẫy) → "this year we can take twenty people".'],
        ['Portrait competition: the winning portrait will be displayed in the ____', 'library', 'Năm ngoái đăng trên website (bẫy) → "this year it will be displayed in the library for a month".'],
        ['Student play: still need someone to make the ____', 'costumes', '"they have enough actors, but they still need someone to make the costumes".'],
        ['Poetry evening: tickets cost £____', '4|four', 'Năm ngoái £3 (bẫy) → "Let\'s make it four."'],
        ['Closing event on Sunday night: a ____ show', 'light', 'Pháo hoa bị hội đồng không cho ("The council said no") → "we\'re having a light show instead".'],
        ['Advertising: mainly ____ around the campus', 'posters', 'Năm ngoái dựa vào mạng xã hội (bẫy) → "this year we\'ll mainly use posters".'],
      ], { ...L, examAudio: 'S1', exactMatch: true }),

    // ── LISTENING ── Section 4 ───────────────────────────────────────
    gap('Listening — Section 4: Questions 11–16',
      'Complete the notes. Write ONE WORD ONLY for each answer.',
      [
        ['Social enterprises — main purpose: to solve a social or environmental ____', 'problem', '"a business that exists mainly to solve a social or environmental problem".'],
        ['At least ____ of the profit goes back into the business or its social aims.', 'half', '"most of the profit, usually at least half, is put back into the business or used for its social aims".'],
        ['Unlike charities, they earn most of their income through ____.', 'trade', '"A charity depends mainly on donations. A social enterprise earns most of its income through trade". Donations là của charity (bẫy).'],
        ['Example 1: a bakery trains ex-prisoners for one ____.', 'year', '"It trains them for a year". 70% là tỉ lệ tìm được việc sau đó.'],
        ['Example 2: old ____ is repaired and sold cheaply to poorer families.', 'furniture', '"collects old furniture that would otherwise go to waste, repairs it, and sells it at low prices".'],
        ['Start-ups can now raise money from the public through ____ websites.', 'crowdfunding', '"Crowdfunding websites have made it much easier for small start-ups to raise money directly from the public".'],
      ], { ...L, examAudio: 'S2', exactMatch: true }),
    mcq('Listening — Section 4: Questions 17–20',
      'Choose the correct letter, A, B or C.',
      [
        ['According to most founders, what is the biggest challenge for a social enterprise?', ['finding customers', 'getting money to grow', 'finding staff'], 'B',
          '"The biggest challenge… isn\'t finding customers. It\'s getting the money they need to grow."'],
        ['What does the lecturer say about consumers?', ['Most of them do not trust social enterprises.', 'Young people will pay more to support a good cause.', 'They prefer to give money to charities.'], 'B',
          '"young people in particular are willing to pay a little more if they know their money is doing some good".'],
        ['Why do banks often refuse to lend to social enterprises?', ['They are usually smaller and riskier than other firms.', 'Their founders often have little experience of running a business.', 'They do not aim to make as much profit as possible.'], 'C',
          '"Banks are often unwilling to lend to businesses that don\'t aim to make as much profit as possible, even when those businesses are no smaller or riskier…" → không phải vì quy mô nhỏ.'],
        ["What must students do for next week's seminar?", ['prepare a short presentation', 'write an essay', 'visit a social enterprise as a group'], 'A',
          '"prepare a short presentation about it, no more than five minutes. You don\'t need to write an essay this time." Mỗi người tự tìm một doanh nghiệp ở khu mình, không đi chung.'],
      ], { ...L, examAudio: 'S2' }),

    // ── READING ── Passage 1 ─────────────────────────────────────────
    mcq('Reading Passage 1: Questions 21–27',
      'Do the following statements agree with the information given in the passage? Choose TRUE if the statement agrees with the information, FALSE if the statement contradicts the information, or NOT GIVEN if there is no information on this.',
      [
        ['Twenty years ago, most of the people living in Valdera were elderly.', TFNG, 'A',
          'Đoạn 1: "fewer than 300, most of them over sixty" → TRUE.'],
        ['The Night of Lanterns was celebrated every year until 2006.', TFNG, 'B',
          'Đoạn 2: truyền thống "had not been celebrated since the Second World War", năm 2006 là năm khôi phục → FALSE.'],
        ['The original celebration marked the end of the harvest.', TFNG, 'A',
          'Đoạn 2: "to mark the end of the chestnut harvest" → TRUE.'],
        ['Most of the people at the first modern festival were tourists.', TFNG, 'B',
          'Đoạn 3: "about 400 people, most of them relatives of the villagers" → không phải khách du lịch → FALSE.'],
        ["The children's lantern workshop is paid for by the local council.", TFNG, 'C',
          'Đoạn 4 chỉ nói trẻ em học làm đèn ở một workshop mỗi tháng 9; không nói ai trả tiền → NOT GIVEN.'],
        ['Ferro has turned down offers from large food companies.', TFNG, 'C',
          'Ferro chỉ nói "We could make more money by inviting big food companies" — không nói các công ty đó từng đề nghị và bị từ chối → NOT GIVEN.'],
        ['The village school has more pupils now than when it reopened.', TFNG, 'A',
          'Đoạn 5: mở lại với 11 học sinh, "it now has thirty-four" → TRUE.'],
      ], { ...R, stimulus: P1 }),
    mcq('Reading Passage 1: Questions 28–30',
      'Complete the summary. Choose the correct word from the list (A–H) for each answer.',
      [
        ['The festival has brought new businesses to Valdera and has persuaded some young people to ____ to the village.', WORDS, 'D',
          'Đoạn 5: "some young people who had left Valdera are now coming back" (coming back = return). "leave" là bẫy (ngược nghĩa).'],
        ['However, it has also caused problems, such as crowded streets and a lack of ____.', WORDS, 'B',
          'Đoạn 6: "the narrow streets are far too crowded… and parking has become a serious problem".'],
        ['To deal with this, the organisers provide free ____ and have made the festival longer.', WORDS, 'G',
          'Đoạn 6: "the organisers now run free buses from a car park" (buses = transport) "and the festival has been extended".'],
      ], { ...R, stimulus: P1 }),

    // ── READING ── Passage 2 ─────────────────────────────────────────
    mcq('Reading Passage 2: Questions 31–35',
      'Look at the following statements and the list of people. Match each statement with the correct person, A, B, C or D. You may use any letter more than once.',
      [
        ['The shorter week has made it harder to take breaks during the working day.', PEOPLE, 'C', 'Claire Dunn: "she rarely has time for a proper lunch break… Monday to Thursday are exhausting".'],
        ['The companies in the trials were not typical of the whole economy.', PEOPLE, 'D', 'Martin Hale: "most of the companies that volunteered were small offices, where work can easily be reorganised. It\'s much harder in a hospital or a school".'],
        ['Staff started using their working time more efficiently.', PEOPLE, 'A', 'Ruth Okoye: "they stop wasting time in meetings".'],
        ['The extra day off has reduced a family\'s costs.', PEOPLE, 'B', 'Sam Reid trông con vào ngày nghỉ thêm, "which saves his family around £400 a month in childcare".'],
        ['Some organisations may have joined the trials to get attention.', PEOPLE, 'D', 'Martin Hale: "some firms took part partly for the publicity" (publicity = attention).'],
      ], { ...R, stimulus: P2 }),
    mcq('Reading Passage 2: Questions 36–40',
      "Do the following statements agree with the views of the writer? Choose YES if the statement agrees with the views of the writer, NO if the statement contradicts the views of the writer, or NOT GIVEN if it is impossible to say what the writer thinks about this.",
      [
        ['The results of the four-day week trials should be considered carefully.', YNNG, 'A',
          'Đoạn 1: "in my view they deserve to be taken seriously" → YES.'],
        ['A four-day week will work in the same way in every type of organisation.', YNNG, 'B',
          'Đoạn 5: "a four-day week will not suit every organisation in the same form" → NO.'],
        ['The number of hours people work is a good way to judge how much they achieve.', YNNG, 'B',
          'Đoạn 5: "the number of hours people spend at work is a poor measure of what they achieve" → NO.'],
        ['Most employees would accept lower pay in exchange for a four-day week.', YNNG, 'C',
          'Các thử nghiệm là "with no cut in pay"; tác giả không nói người lao động có chấp nhận lương thấp hơn hay không → NOT GIVEN.'],
        ["Managers' attitudes may be the greatest barrier to change.", YNNG, 'A',
          'Đoạn 6: "this attitude may be the biggest obstacle of all" (obstacle = barrier) → YES.'],
      ], { ...R, stimulus: P2 }),

    // ── VOCABULARY & GRAMMAR ─────────────────────────────────────────
    mcq('Vocabulary: Questions 41–50',
      'Choose the correct word to complete each sentence.',
      place([
        ['After ten years at a bank, she decided to set ____ her own company.', ['up', 'off', 'out'], 'A', 'Unit 5: set up a company = thành lập công ty.'],
        ['As a ____ trader, he runs the business alone and keeps all the profits.', ['sole', 'single', 'lonely'], 'A', 'Unit 5: sole trader = người kinh doanh cá thể (một mình làm chủ).'],
        ['If a company cannot pay its debts, it may go ____.', ['bankrupt', 'broken', 'bankrupted'], 'A', 'Unit 5: go bankrupt = phá sản.'],
        ['Wind and solar power are ____ sources of energy.', ['renewable', 'polluting', 'extracted'], 'A', 'Unit 6: renewable energy = năng lượng tái tạo.'],
        ['Some animals are kept in ____ because they could not survive in the wild.', ['captivity', 'habitat', 'territory'], 'A', 'Unit 6: in captivity = bị nuôi nhốt (trái nghĩa: in the wild).'],
        ['Hunters still ____ elephants for their ivory.', ['poach', 'safeguard', 'repopulate'], 'A', 'Unit 6: poach = săn trộm.'],
        ['In the UK, education is ____ until the age of sixteen.', ['compulsory', 'optional', 'tertiary'], 'A', 'Unit 7: compulsory = bắt buộc. optional = tự chọn, tertiary = bậc đại học/cao đẳng.'],
        ['When you apply to university, you have to write a personal ____.', ['statement', 'assignment', 'dissertation'], 'A', 'Unit 7: personal statement = bài luận cá nhân trong hồ sơ xét tuyển.'],
        ['The concert was ____ off because the singer had a throat infection.', ['called', 'cut', 'got'], 'A', 'Unit 8: call off = hủy (sự kiện).'],
        ['The carnival takes ____ every February in the main square.', ['place', 'part', 'host'], 'A', 'Unit 8: take place = diễn ra (= be held). take part = tham gia.'],
      ], 'CABBCABACB'), G),
    mcq('Grammar: Questions 51–60',
      'Choose the correct answer, A, B or C.',
      place([
        ['"We\'ve run out of milk." "Don\'t worry. I ____ get some."', ['will', 'am going to', 'get'], 'A', 'Quyết định ngay lúc nói → will.'],
        ['The company ____ open a new office in Hanoi next year. They have already bought the building.', ['is going to', 'will be', 'opens to'], 'A', 'Kế hoạch đã quyết định trước, có bằng chứng (đã mua tòa nhà) → be going to.'],
        ['"I don\'t like cold weather." "____ do I."', ['Neither', 'So', 'Either'], 'A', 'Đồng ý với câu phủ định → Neither + trợ động từ + chủ ngữ: Neither do I.'],
        ['"I\'ve been to Japan." "So ____ I."', ['have', 'am', 'do'], 'A', 'Đồng ý với câu khẳng định hiện tại hoàn thành (I\'ve been) → So have I.'],
        ['"My sister can\'t swim." "My brother can\'t, ____."', ['either', 'neither', 'too'], 'A', 'Đồng ý với câu phủ định, đặt cuối câu → either.'],
        ['At this school, you ____ wear a uniform. It\'s one of the rules.', ['have to', 'don\'t have to', 'should to'], 'A', 'Bắt buộc theo quy định → have to.'],
        ['You ____ bring food into the library. It isn\'t allowed.', ['mustn\'t', 'don\'t have to', 'shouldn\'t to'], 'A', 'Cấm ("isn\'t allowed") → mustn\'t. don\'t have to = không cần (không cấm).'],
        ['The concert is free, so you ____ buy a ticket.', ['don\'t have to', 'mustn\'t', 'have to'], 'A', 'Không cần thiết (miễn phí) → don\'t have to.'],
        ['If I ____ a million pounds, I would travel around the world.', ['had', 'have', 'will have'], 'A', 'Câu điều kiện loại 2 (giả định không có thật ở hiện tại): If + quá khứ đơn, would + V → had.'],
        ['If you don\'t hurry, you ____ the train.', ['will miss', 'would miss', 'missed'], 'A', 'Câu điều kiện loại 1 (có thể xảy ra): If + hiện tại đơn, will + V → will miss.'],
      ], 'BACBCAABCB'), G),
    gap('Grammar: Questions 61–70',
      'Complete each sentence with the correct form of the word(s) in brackets. Some answers need more than one word.',
      [
        ['I think the price of petrol ____ (rise) next year.', "will rise|'ll rise|ll rise", 'Dự đoán theo ý kiến ("I think") → will + V: will rise.'],
        ['We ____ (have) a party on Saturday. We\'ve already sent the invitations.', "are going to have|'re going to have|re going to have|are having|'re having|re having", 'Kế hoạch đã sắp xếp (đã gửi thiệp mời) → be going to (hoặc hiện tại tiếp diễn): are going to have.'],
        ['"I can\'t come on Friday." "I ____ (can / either)."', "can't either|cannot either|can not either|cant either", 'Đồng ý với câu phủ định: I can\'t either (= Neither can I).'],
        ['Students ____ (not / have to) wear a uniform here. You can wear what you like.', "don't have to|do not have to|dont have to", 'Không bắt buộc ("You can wear what you like") → don\'t have to.'],
        ['Last year, we ____ (have to) work every Saturday.', 'had to', 'Bắt buộc trong quá khứ ("Last year") → had to (must không có dạng quá khứ).'],
        ['If it ____ (rain) tomorrow, the parade will be cancelled.', 'rains', 'Câu điều kiện loại 1: mệnh đề If dùng hiện tại đơn → rains.'],
        ['If I ____ (be) you, I would apply for the job.', 'were|was', 'Câu điều kiện loại 2 để khuyên: If I were you (was cũng được chấp nhận trong văn nói).'],
        ['If she studied harder, she ____ (pass) the exam.', "would pass|'d pass|d pass", 'Câu điều kiện loại 2: mệnh đề chính would + V → would pass.'],
        ['What ____ (you / do) if you lost your phone?', 'would you do', 'Câu điều kiện loại 2 (tình huống giả định, "lost") → would you do.'],
        ['If we ____ (not / find) a sponsor, we will have to cut the budget.', "don't find|do not find|dont find", 'Câu điều kiện loại 1: mệnh đề If phủ định ở hiện tại đơn → don\'t find.'],
      ], { ...G, exactMatch: true }),
  ],
};
