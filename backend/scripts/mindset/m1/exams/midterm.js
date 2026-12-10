// Mindset for IELTS 1 — MIDTERM TEST (Unit 1–4), 80 minutes.
// Original test written for the course (the book has no progress tests):
// every text, audio script and item below is new, built from the
// vocabulary, grammar and exam skills of Units 1–4 (relationships, places
// and buildings, education and employment, food and drink · present simple
// + adverbs of frequency, past simple vs present simple, present perfect,
// countable / uncountable + some / any / much / many · short-answer
// questions, sentence completion, multiple choice, matching information /
// features, Section 1 form + MCQ, Section 2 MCQ + matching).
//
// Book 1 is a Reading & Listening book on the site (no writing / speaking
// lessons), so the test has NO Writing part: Listening → Reading →
// Vocabulary & Grammar, all graded on submit. The book has 8 units, so the
// midterm covers Unit 1–4 (after Unit 4) and the final Unit 5–8.
//
// Same DSL as m0/exams/midterm.js — buildMindset.js → module M1-MID with one
// lesson M1-MID-L1 (/app/mindset-exam?lesson=M1-MID-L1); audio via
// examAudio.js m1 midterm → data/mindset1/audio/<file>. Exercise codes =
// position: once students have taken the test, only append.
'use strict';

const { mcq, gap, passage } = require('../../dsl');

const ABCDEF = ['A', 'B', 'C', 'D', 'E', 'F'];
const PEOPLE = ['Sofia Reyes', 'Tom Becker', 'Anil Shah'];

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
const ONE_ROOF = `**Three Generations Under One Roof**

In many parts of the world, it has always been normal for grandparents, parents and children to live together. In Western Europe and North America, however, this way of life almost disappeared during the twentieth century, as young people moved away to study and work and families became more geographically mobile. Now the multigenerational home is coming back. In the UK, the number of households with three generations has risen by more than a third since 2010, and estate agents report that 'granny annexes' – small flats built next to or inside a family house – are among the features that buyers ask for most often.

Money is one obvious reason. House prices have grown much faster than salaries, and many young couples cannot afford a home of their own. By sharing one large house, three generations can pay one set of bills instead of three. Childcare is another. When both parents work full-time, grandparents who live in the same house can collect the children from school and look after them during the holidays, which saves families thousands of pounds a year.

But the benefits are not only financial. Dr Helen Marsh, a psychologist at the University of Leeds, has studied 120 multigenerational families. 'Older people who live with their children and grandchildren are much less likely to feel lonely,' she says. 'They feel useful, and that has a clear effect on their mental and physical health.' Children gain too. According to Marsh, children who grow up with a grandparent at home usually have a wider vocabulary, because they spend more time in conversation with adults.

Living together is not always easy, of course. The most common problem in Marsh's study was a lack of privacy, followed by disagreements about how children should be brought up. 'Grandparents sometimes have very different ideas about bedtimes, sweets and screen time,' she explains. Architects say that good design can help. The Okafor family in Bristol, for example, have turned their garage into a separate flat, with its own kitchen and front door, for the children's grandmother, Grace. 'We see each other every day, but we can also close the door,' says Grace, who is 74 and retired from teaching six years ago. 'That's the secret.'

Families who have made it work often say that clear rules are essential. The Okafors hold a 'family meeting' every Sunday evening, where they plan the week's meals, share out the housework and talk about any problems before they become serious. 'It sounds very formal,' admits Grace's son, Michael, 'but it has saved us from a lot of arguments.'

Not everyone is convinced that the trend will last. Some experts believe that, as soon as house prices fall, young people will want their independence again. Marsh disagrees. 'For many families, this started as a financial decision,' she says, 'but they stay together because they have discovered how much they value each other's company.'`;

const SCHOOLROOM = `**From the Classroom to the Kitchen**

**A**  In the centre of Glasgow, an old Victorian primary school that stood empty for fifteen years has found a new purpose. The classrooms on the ground floor have become a 60-seat restaurant called The Schoolroom, and the former headteacher's office is now a busy kitchen. The building's tall windows and wooden floors have been kept, and diners can still see the names of former pupils carved into the original desks, which now serve as tables.

**B**  The Schoolroom is not an ordinary restaurant. Every one of its cooks and waiters is an apprentice aged between 16 and 24, and most of them left school without any qualifications. The project was started in 2021 by head chef Sofia Reyes, who grew up in a children's home herself. 'Nobody expected anything from me when I was sixteen,' she says. 'Then a chef gave me a chance, and it changed my life. I wanted to do the same for other young people.'

**C**  The apprenticeship lasts eighteen months. Apprentices spend four days a week working in the restaurant and one day at a local college, where they study food safety, nutrition and basic business skills. They are paid a salary from the first day, and each one has a mentor – an experienced chef from another restaurant in the city – who meets them once a month. So far, 85 young people have completed the programme, and more than 70 of them are now working in the food industry.

**D**  For Tom Becker, 19, the most valuable part has been the practical experience. 'At school I couldn't concentrate. I was always in trouble,' he says. 'Here, I learn by doing. If I burn something, I see the result straight away, and I do it better the next time.' Tom has already won a regional competition for young chefs, and next year he hopes to work in a restaurant in Paris. 'My mum still can't believe I eat vegetables now,' he laughs.

**E**  Education researcher Dr Anil Shah, who has been following the project since it began, believes it shows how vocational training can succeed where traditional classrooms fail. 'For some students, sitting at a desk all day is simply the wrong way to learn,' he says. However, he warns that projects like The Schoolroom depend too heavily on one inspiring person. 'If Sofia left tomorrow, I'm not sure the project would survive. We need a national system, not a few heroes.'

**F**  The restaurant itself has been a success. Its menu changes every week and uses seasonal produce from farms near the city, and the cheapest lunch costs just £8. Tables are often fully booked a month ahead. Reyes now plans to open a second restaurant in a former fire station in Edinburgh next spring. 'People come for the story,' she says, 'but they come back for the food.'`;

const P1 = passage(ONE_ROOF, { caption: 'Reading Passage 1' });
const P2 = passage(SCHOOLROOM, { caption: 'Reading Passage 2' });

// ── Listening scripts (Gemini TTS, 2 voices max per recording) ─────────
const S1 = [
  ['Receptionist', 'Good morning, Harbour Cookery School, Jenny speaking.'],
  ['Marcus', "Oh, hello. I'd like to book a place on one of your courses. It's a present for my niece. She's just finished her degree, so it's a kind of graduation gift."],
  ['Receptionist', 'What a lovely idea. Did you have a particular course in mind?'],
  ['Marcus', 'Well, I looked at the bread-making course on your website, but it says it\'s fully booked.'],
  ['Receptionist', "I'm afraid it is, yes, until the summer."],
  ['Marcus', 'And the Italian course looked great, but it\'s a bit too expensive for me. So I was thinking of the street food course.'],
  ['Receptionist', "Street Food from Asia. That's one of our most popular courses. Is your niece interested in Asian cooking?"],
  ['Marcus', "Very. She spent six months travelling in Vietnam and Thailand last year, and she's been talking about the street food ever since. She isn't a very confident cook, though."],
  ['Receptionist', "That's no problem, it's a course for beginners. Now, we have places on Saturday the seventh of March, or Saturday the fourteenth."],
  ['Marcus', 'Her graduation ceremony is on the seventh, so the fourteenth would be better.'],
  ['Receptionist', 'The fourteenth of March, then. The course runs from half past nine until four o\'clock.'],
  ['Marcus', 'Half past nine? I thought your courses started at ten.'],
  ['Receptionist', 'They used to, but we changed the times in January. Our students wanted more time to cook.'],
  ['Marcus', 'OK. Can I put her name on the gift voucher?'],
  ['Receptionist', "Of course. What's her name?"],
  ['Marcus', 'Chloe Wainwright.'],
  ['Receptionist', 'Could you spell the surname for me?'],
  ['Marcus', "Sure. It's W - A - I - N - W - R - I - G - H - T."],
  ['Receptionist', "Thank you. Now, the price. The course is normally ninety-five pounds, but we have a sale on this month, so it's twenty per cent off."],
  ['Marcus', 'So how much does that come to?'],
  ['Receptionist', 'That comes to seventy-six pounds.'],
  ['Marcus', "Great. Can you post the voucher to me? I'd like to give it to her myself."],
  ['Receptionist', "Certainly. What's your address?"],
  ['Marcus', "It's 18 Elmwood Avenue, in Southport. That's E - L - M - W - O - O - D."],
  ['Receptionist', '18 Elmwood Avenue. Would you like us to giftwrap it? It\'s an extra two pounds.'],
  ['Marcus', "No, thanks. I'll put it in a card. Can I ask a few questions about the day itself? Does Chloe need to bring anything?"],
  ['Receptionist', "We provide aprons, knives and all the other equipment, so she doesn't need any of that. But she should bring a container with a lid, because she'll take home everything she cooks."],
  ['Marcus', "A container. Right. And how big are the classes? I know she'd prefer a small group."],
  ['Receptionist', 'Most of our courses are limited to twelve participants, but the street food course is smaller. There are only eight people, so everyone gets a lot of attention from the chef.'],
  ['Marcus', 'Excellent. And will she get a certificate or anything at the end?'],
  ['Receptionist', "We used to give certificates, but students told us they never looked at them again. So now, at the end of the day, everyone gets a recipe book with all the dishes they've made, so they can cook them again at home."],
  ['Marcus', "That's much more useful. Thanks very much for your help."],
  ['Receptionist', "You're welcome. I'll post the voucher today. Goodbye."],
];

const S2 = [
  ['Manager', "Good evening, and thanks for listening to City Talk. My name's Rachel Owen, and I'm the manager of the Old Mill Food Hall, which opens on the riverside next month. I'd like to tell you a little about the building and what you'll find inside."],
  ['Manager', 'First, some history. A lot of people think the building was once a railway station, because the railway line runs right behind it. In fact, it was built in 1885 as a flour mill, and for almost a century it produced flour for bakeries across the region. It closed in the 1970s, and it has been empty for over twenty years.'],
  ['Manager', 'When the architects started work, they decided to keep the original brick walls and the huge wooden beams. What they added was a glass roof, so now the whole hall is full of daylight.'],
  ['Manager', "Now, opening hours. We'll be open from eight in the morning until eleven at night. Originally we planned to close on Mondays, like many restaurants in the city, but our stall holders told us that Tuesday is usually their quietest day, so we'll close on Tuesdays instead."],
  ['Manager', "The building has three floors. On the ground floor, you'll find the main food hall, with twenty-four stalls. The first floor has a seating area with views over the river. And the top floor? We were going to use it for a restaurant, but we've decided to turn it into a cookery school, where local chefs will run evening classes."],
  ['Manager', "A lot of people have asked about prices. Each stall sets its own prices, but if you download the Old Mill app, you'll get ten per cent off everything you buy during your first month. We did think about a membership card, but most people prefer to use their phones these days."],
  ['Manager', 'As for getting here, the car park next to the building is very small, and the buses along the river are often full at the weekend. So the best option is to cycle. We have space for two hundred bikes right outside the main entrance.'],
  ['Manager', "Finally, let me tell you about five of the stalls you mustn't miss. Spice Route is run by a family from the south of India. Their fish curry won first prize at the National Street Food Awards last year, so expect a queue."],
  ['Manager', "At The Dumpling House, you can stand at the counter and watch the cooks fold the dumplings by hand. They're incredibly skilful, and it's quite a show."],
  ['Manager', "Green Bowl serves salads and soups. Many people think it's a vegetarian stall, but there's meat on the menu too. What makes it special is that all the vegetables are grown on the owners' own farm, just ten miles away."],
  ['Manager', "If you're hungry late in the evening, head to Hotpot Corner. Most of the stalls close at ten, but Hotpot Corner stays open until eleven."],
  ['Manager', "And finally, Grandma's Bakery. People often think the owner was once a famous restaurant chef, but actually she learned everything from her grandmother. Nothing there costs more than three pounds, so it's perfect if you're on a budget."],
  ['Manager', "We're really looking forward to welcoming you. Now, let's take some of your calls."],
];

const FEATURES = [
  'grows its own ingredients',
  'is run by a former restaurant chef',
  'lets customers watch the food being made',
  'is good for people who do not want to spend much',
  'serves only vegetarian food',
  'stays open later than most stalls',
  'has won a national prize',
];

const L = { examPart: 'listening' };
const R = { examPart: 'reading' };
const G = { examPart: 'language' };

module.exports = {
  key: 'mid',
  kind: 'midterm',
  title: 'Midterm Test',
  titleVi: 'Bài thi giữa khóa',
  units: [1, 4],
  afterUnit: 4,
  minutes: 80,
  outcomes: [
    'Kiểm tra từ vựng, ngữ pháp và kỹ năng Reading & Listening của Unit 1–4 trong một bài thi 80 phút',
    'Listening 20 câu (Section 1 + Section 2) · Reading 20 câu (2 bài đọc) · Từ vựng & Ngữ pháp 30 câu',
  ],
  parts: [
    { key: 'listening', title: 'Listening', icon: '🎧', minutes: 25,
      intro: 'Two recordings (Section 1 and Section 2), 20 questions. You can play each recording TWICE. Read the questions first, then answer while you listen.' },
    { key: 'reading', title: 'Reading', icon: '📖', minutes: 35,
      intro: 'Two passages, 20 questions. Read the passage on the left and answer the questions on the right. Check the word limit in each set of questions.' },
    { key: 'language', title: 'Vocabulary & Grammar', icon: '🧩', minutes: 20,
      intro: '30 questions on the vocabulary and grammar of Units 1–4.' },
  ],
  audio: [
    { key: 'S1', file: 'M1_MID_S1.mp3', title: 'Section 1 — Booking a cookery course (Questions 1–10)',
      voices: { Receptionist: 'Kore', Marcus: 'Puck' }, tempo: 0.9, script: S1,
      style: 'Read this phone conversation for an IELTS Listening Section 1 practice test for B1 learners. Speak naturally and clearly at a normal, slightly slow pace, with short pauses between turns. Spell letters one by one, clearly.' },
    { key: 'S2', file: 'M1_MID_S2.mp3', title: 'Section 2 — A new food hall (Questions 11–20)',
      voices: { Manager: 'Aoede' }, tempo: 0.88, script: S2,
      style: 'Read this short radio talk for an IELTS Listening Section 2 practice test for B1 learners. Speak like a friendly manager on local radio: natural, clear, at a normal but not fast pace. Pause briefly after each sentence and a little longer between paragraphs.' },
  ],

  ex: [
    // ── LISTENING ── Section 1 ───────────────────────────────────────
    gap('Listening — Section 1: Questions 1–6',
      'Complete the form. Write ONE WORD AND/OR A NUMBER for each answer.',
      [
        ['Course: Street Food from ____', 'Asia', '"Street Food from Asia. That\'s one of our most popular courses." Bread-making đã kín chỗ, khóa Italian quá đắt (bẫy).'],
        ['Date: Saturday ____ March', '14|14th|fourteenth', 'Có hai ngày 7 và 14; lễ tốt nghiệp vào ngày 7 "so the fourteenth would be better" → 14 (Unit 1: nghe chọn đúng số giữa nhiều số).'],
        ['Course starts at: ____ a.m.', '9.30|9:30|half past nine', '"The course runs from half past nine". 10 giờ là giờ cũ ("They used to") → bẫy.'],
        ['Name on voucher: Chloe ____', 'Wainwright', 'Đánh vần "W - A - I - N - W - R - I - G - H - T" → Wainwright (Unit 2: nghe đánh vần tên riêng).'],
        ['Price: £____', '76', 'Giá thường £95 (bẫy), giảm 20% → "That comes to seventy-six pounds." Phí gói quà £2 Marcus không lấy.'],
        ['Address: 18 ____ Avenue, Southport', 'Elmwood', '"18 Elmwood Avenue… E - L - M - W - O - O - D." Số 18 và Southport đã có sẵn.'],
      ], { ...L, examAudio: 'S1', exactMatch: true }),
    mcq('Listening — Section 1: Questions 7–10',
      'Choose the correct letter, A, B or C.',
      [
        ['Why does Marcus choose the street food course for Chloe?', ['It is the cheapest course.', 'She enjoyed the food on a trip.', 'She is an experienced cook.'], 'B',
          '"She spent six months travelling in Vietnam and Thailand… she\'s been talking about the street food ever since." Chloe "isn\'t a very confident cook" nên C sai; không ai nói khóa này rẻ nhất.'],
        ['What does Chloe need to take to the course?', ['an apron', 'a knife', 'a container'], 'C',
          'Trường cung cấp "aprons, knives and all the other equipment"; "she should bring a container with a lid".'],
        ['How many people are there on the street food course?', ['8', '12', '14'], 'A',
          '12 là số người của các khóa khác ("Most of our courses are limited to twelve"); khóa street food "only eight people". 14 là ngày học (bẫy).'],
        ['At the end of the course, students receive', ['a certificate.', 'a recipe book.', 'a gift voucher.'], 'B',
          '"We used to give certificates" (trước đây — bẫy); bây giờ "everyone gets a recipe book". Gift voucher là thứ Marcus mua.'],
      ], { ...L, examAudio: 'S1' }),

    // ── LISTENING ── Section 2 ───────────────────────────────────────
    mcq('Listening — Section 2: Questions 11–15',
      'Choose the correct letter, A, B or C.',
      [
        ['What was the building originally used as?', ['a railway station', 'a flour mill', 'a bakery'], 'B',
          '"A lot of people think the building was once a railway station… In fact, it was built in 1885 as a flour mill". Bakery là nơi mua bột của xưởng (bẫy).'],
        ['What did the architects add to the building?', ['new brick walls', 'wooden beams', 'a glass roof'], 'C',
          'Họ giữ nguyên tường gạch và dầm gỗ cũ ("keep the original…"); "What they added was a glass roof".'],
        ['On which day will the food hall be closed?', ['Monday', 'Tuesday', 'Sunday'], 'B',
          '"Originally we planned to close on Mondays… so we\'ll close on Tuesdays instead."'],
        ['What will be on the top floor?', ['a restaurant', 'a seating area', 'a cookery school'], 'C',
          '"We were going to use it for a restaurant, but we\'ve decided to turn it into a cookery school". Seating area ở tầng 1.'],
        ['How can visitors get a discount?', ['by using an app', 'by buying a membership card', 'by cycling to the food hall'], 'A',
          '"if you download the Old Mill app, you\'ll get ten per cent off". Thẻ thành viên chỉ là ý định cũ; đi xe đạp là lời khuyên về cách đến, không giảm giá.'],
      ], { ...L, examAudio: 'S2' }),
    mcq('Listening — Section 2: Questions 16–20',
      'What does the speaker say about each stall? Choose FIVE answers from the list (A–G). There are two letters you do not need.',
      [
        ['Spice Route', FEATURES, 'G', '"Their fish curry won first prize at the National Street Food Awards" → giải thưởng quốc gia.'],
        ['The Dumpling House', FEATURES, 'C', '"you can stand at the counter and watch the cooks fold the dumplings by hand".'],
        ['Green Bowl', FEATURES, 'A', '"all the vegetables are grown on the owners\' own farm". "Many people think it\'s a vegetarian stall, but there\'s meat on the menu too" → không phải E.'],
        ['Hotpot Corner', FEATURES, 'F', '"Most of the stalls close at ten, but Hotpot Corner stays open until eleven."'],
        ["Grandma's Bakery", FEATURES, 'D', '"Nothing there costs more than three pounds, so it\'s perfect if you\'re on a budget." Chủ quán KHÔNG phải đầu bếp nhà hàng ("actually she learned everything from her grandmother") → không phải B.'],
      ], { ...L, examAudio: 'S2' }),

    // ── READING ── Passage 1 ─────────────────────────────────────────
    gap('Reading Passage 1: Questions 21–26',
      'Answer the questions. Write NO MORE THAN TWO WORDS AND/OR A NUMBER from the passage for each answer.',
      [
        ['Since which year has the number of three-generation households in the UK risen by over a third? ____', '2010', 'Đoạn 1: "has risen by more than a third since 2010". over a third = more than a third.'],
        ['What do estate agents call the small flats built for older relatives? ____', 'granny annexes|granny annexe', 'Đoạn 1: "\'granny annexes\' – small flats built next to or inside a family house".'],
        ['Apart from money, what is the other practical reason for sharing a house? ____', 'childcare', 'Đoạn 2: "Money is one obvious reason… Childcare is another."'],
        ['How many families has Dr Marsh studied? ____', '120', 'Đoạn 3: "has studied 120 multigenerational families".'],
        ['What do children who live with a grandparent usually have, according to Marsh? a ____', 'wider vocabulary', 'Đoạn 3: "usually have a wider vocabulary". Chữ "a" đã có sẵn, viết 2 từ: wider vocabulary.'],
        ['The most common problem in Marsh\'s study was a lack of what? ____', 'privacy', 'Đoạn 4: "The most common problem… was a lack of privacy". Đáp án chỉ 1 từ: privacy (không chép lại "a lack of").'],
      ], { ...R, stimulus: P1, exactMatch: true }),
    mcq('Reading Passage 1: Questions 27–30',
      'Choose the correct letter, A, B, C or D.',
      place([
        ['What did the Okafor family do to make living together easier?', ['They turned the garage into a flat.', 'They built a new house.', 'They moved closer to a school.', 'They made the kitchen bigger.'], 'A',
          'Đoạn 4: "have turned their garage into a separate flat, with its own kitchen and front door". Bếp riêng là một phần của căn hộ, không phải nới rộng bếp.'],
        ['According to Grace, what is the secret of living with her family?', ['being able to have time on her own', 'seeing her grandchildren every day', 'having retired from her job', 'cooking meals for everyone'], 'A',
          '"We see each other every day, but we can also close the door… That\'s the secret." → bí quyết là có không gian riêng (close the door), không phải gặp nhau hằng ngày.'],
        ['What happens at the Okafors\' family meetings?', ['Problems are discussed before they get worse.', 'The children choose the week\'s meals.', 'A new house rule is chosen each week.', 'Michael tells everyone what to do.'], 'A',
          'Đoạn 5: "talk about any problems before they become serious" = before they get worse. Cả nhà cùng lên thực đơn, không phải chỉ bọn trẻ.'],
        ['What is Dr Marsh\'s opinion about the future of multigenerational homes?', ['Many families will continue to live together.', 'They will disappear when house prices fall.', 'Only wealthy families will choose them.', 'Young people will soon want more independence.'], 'A',
          '"Biến mất khi giá nhà giảm" và "giới trẻ sẽ muốn tự lập" là ý của "some experts" — "Marsh disagrees": các gia đình ở lại với nhau "because they have discovered how much they value each other\'s company".'],
      ], 'BDCA'), { ...R, stimulus: P1 }),

    // ── READING ── Passage 2 ─────────────────────────────────────────
    mcq('Reading Passage 2: Questions 31–35',
      'The passage has six paragraphs, A–F. Which paragraph contains the following information? You may use any letter more than once.',
      [
        ['details of how the apprentices\' working week is divided', ABCDEF, 'C', 'C: "four days a week working in the restaurant and one day at a local college".'],
        ['a reference to furniture from the building\'s past', ABCDEF, 'A', 'A: "the names of former pupils carved into the original desks, which now serve as tables" (desks = furniture).'],
        ['an example of a competition one apprentice has won', ABCDEF, 'D', 'D: "Tom has already won a regional competition for young chefs".'],
        ['information about where the restaurant\'s ingredients come from', ABCDEF, 'F', 'F: "uses seasonal produce from farms near the city" (produce = ingredients).'],
        ['a description of the apprentices\' educational background', ABCDEF, 'B', 'B: "most of them left school without any qualifications".'],
      ], { ...R, stimulus: P2 }),
    mcq('Reading Passage 2: Questions 36–40',
      'Look at the following statements and the list of people. Match each statement with the correct person, A, B or C. You may use any letter more than once.',
      [
        ['Learning from my mistakes in practice works well for me.', PEOPLE, 'B', 'Tom (D): "I learn by doing. If I burn something, I see the result straight away, and I do it better the next time."'],
        ['The project might not continue without its founder.', PEOPLE, 'C', 'Shah (E): "If Sofia left tomorrow, I\'m not sure the project would survive."'],
        ['Someone once gave me an opportunity that changed my future.', PEOPLE, 'A', 'Sofia (B): "Then a chef gave me a chance, and it changed my life."'],
        ['Customers return because of the quality of the cooking.', PEOPLE, 'A', 'Sofia (F): "People come for the story, but they come back for the food."'],
        ['This kind of training should be organised across the whole country.', PEOPLE, 'C', 'Shah (E): "We need a national system, not a few heroes." national = across the whole country.'],
      ], { ...R, stimulus: P2 }),

    // ── VOCABULARY & GRAMMAR ─────────────────────────────────────────
    mcq('Vocabulary: Questions 41–50',
      'Choose the correct word to complete each sentence.',
      place([
        ['My grandmother has had a big ____ on the way I see the world.', ['influence', 'opinion', 'contact'], 'A', 'Unit 1: have an influence on = có ảnh hưởng đến.'],
        ['Even though my cousins live in Australia, we keep in close ____.', ['contact', 'relation', 'company'], 'A', 'Unit 1: keep in close contact (with) = giữ liên lạc thường xuyên. enjoy sb\'s company = thích ở cạnh ai.'],
        ['Living in a treehouse, you feel very close to ____.', ['nature', 'natural', 'the environmental'], 'A', 'Unit 2: be close to nature = gần gũi thiên nhiên. Sau "to" cần danh từ: nature.'],
        ['The new library is very eco-____: it uses solar power and rainwater.', ['friendly', 'kind', 'helpful'], 'A', 'Unit 2: eco-friendly = thân thiện với môi trường.'],
        ['After leaving school, Minh started an ____ with an engineering company and learned on the job.', ['apprenticeship', 'qualification', 'retirement'], 'A', 'Unit 3: apprenticeship = học nghề (vừa làm vừa học tại công ty).'],
        ['Many universities now offer ____ learning, which mixes online study with classroom lessons.', ['blended', 'lifelong', 'primary'], 'A', 'Unit 3: blended learning = học kết hợp (online + trên lớp). lifelong learning = học suốt đời.'],
        ['Her degree is internationally ____, so she can work in many countries.', ['recognised', 'attended', 'competed'], 'A', 'Unit 3: internationally recognised = được công nhận quốc tế.'],
        ['I can\'t ____ very spicy food, so I always ask for mild dishes.', ['stand', 'allow', 'get'], 'A', 'Unit 2/4: can\'t stand sth = không chịu nổi.'],
        ['Burgers, chips and fizzy drinks are often called ____ food.', ['junk', 'raw', 'steamed'], 'A', 'Unit 4: junk food = đồ ăn vặt kém dinh dưỡng. raw = sống, steamed = hấp.'],
        ['____ the potatoes in hot water for twenty minutes.', ['Boil', 'Fry', 'Bake'], 'A', 'Unit 4: boil = luộc (trong nước sôi). fry = chiên, bake = nướng lò.'],
      ], 'BACCABBCAC'), G),
    mcq('Grammar: Questions 51–60',
      'Choose the correct answer, A, B or C.',
      place([
        ['Water ____ at 100°C.', ['boils', 'is boiling', 'boiled'], 'A', 'Sự thật hiển nhiên (general truth) → hiện tại đơn: water boils.'],
        ['My brother ____ late for work.', ['is never', 'never is', 'never are'], 'A', 'Trạng từ tần suất đứng SAU động từ "be": is never late.'],
        ['We ____ to Da Lat last summer and stayed in a guest house.', ['went', 'have gone', 'go'], 'A', '"last summer" = thời điểm xác định trong quá khứ → quá khứ đơn: went.'],
        ['I ____ in this city since 2019.', ['have lived', 'lived', 'am living'], 'A', '"since 2019" (bắt đầu trong quá khứ, vẫn còn ở hiện tại) → hiện tại hoàn thành: have lived.'],
        ['____ you ever been to Japan?', ['Have', 'Did', 'Were'], 'A', 'Hỏi về trải nghiệm với "ever" + been → hiện tại hoàn thành: Have you ever been…?'],
        ['She ____ her assignment yet.', ['hasn\'t finished', 'didn\'t finish', 'doesn\'t finish'], 'A', '"yet" trong câu phủ định → hiện tại hoàn thành: hasn\'t finished.'],
        ['There isn\'t ____ milk left in the fridge.', ['much', 'many', 'some'], 'A', 'milk không đếm được, câu phủ định → much (many dùng cho danh từ đếm được).'],
        ['How ____ eggs do we need for this recipe?', ['many', 'much', 'any'], 'A', 'eggs đếm được số nhiều → How many.'],
        ['Can you give me ____ advice about choosing a course?', ['some', 'an', 'many'], 'A', 'advice không đếm được (không có "an advice", không dùng many) → some advice.'],
        ['____ good for your health.', ['Fruit is', 'Fruits is', 'The fruit are'], 'A', 'Nói chung chung: fruit (không đếm được, không "the") + động từ số ít is.'],
      ], 'CABBACABCA'), G),
    gap('Grammar: Questions 61–70',
      'Complete each sentence with the correct form of the word(s) in brackets. Some answers need more than one word.',
      [
        ['My family usually ____ (have) dinner together on Sundays.', 'has', 'Thói quen (usually) + chủ ngữ số ít "my family" → has.'],
        ['When I was a child, we ____ (live) in a small flat near the harbour.', 'lived', '"When I was a child" → quá khứ đơn: lived.'],
        ['I ____ (never / try) Korean food before.', "have never tried|'ve never tried|ve never tried", 'Trải nghiệm tính đến hiện tại + "never… before" → hiện tại hoàn thành: have never tried.'],
        ['She ____ (work) at the bank for five years, and she still enjoys it.', "has worked|'s worked|s worked|has been working|'s been working|s been working", 'Bắt đầu trong quá khứ và vẫn tiếp tục ("still") → hiện tại hoàn thành: has worked.'],
        ['Last year, our school ____ (open) a new science building.', 'opened', '"Last year" → quá khứ đơn: opened.'],
        ['____ (you / finish) your project yet?', 'Have you finished', 'Câu hỏi với "yet" → hiện tại hoàn thành: Have you finished…?'],
        ['How ____ (much / many) time do you spend on homework each day?', 'much', 'time không đếm được → How much time.'],
        ['There aren\'t ____ (some / any) vegetables in the fridge.', 'any', 'Câu phủ định → any.'],
        ['My cousin ____ (not / visit) us since she moved to Canada.', "hasn't visited|has not visited|hasnt visited", '"since she moved" → hiện tại hoàn thành phủ định: hasn\'t visited.'],
        ['Every year, thousands of students ____ (go) abroad to study.', 'go', 'Sự thật chung, lặp lại hằng năm, chủ ngữ số nhiều → go (hiện tại đơn).'],
      ], { ...G, exactMatch: true }),
  ],
};
