// Mindset for IELTS Foundation — FINAL TEST (Unit 6–10), 80 minutes.
// Original test written for the course (the book has no progress tests):
// every text, audio script and item below is new, built only from the
// vocabulary and grammar of Units 6–10 (transport & places in town, jobs &
// study, health, language learning, science & technology · comparatives /
// superlatives, can / could, should / have to, be going to, will / won't,
// describing changes).
//
// buildMindset.js turns this into module M0-FIN (after Unit 10) with one
// lesson M0-FIN-L1 whose `exam` block drives the timed exam page
// /app/mindset-exam?lesson=M0-FIN-L1. Listening audio: examAudio.js (Gemini
// TTS from `audio[].script`) → data/mindset0/audio/<file>.
//
// Same layout as midterm.js: every exercise carries `examPart`; listening
// exercises also `examAudio`. Exercise codes = position: once students have
// taken the test, only append.
'use strict';

const { keyAt, mcq, gap, write, passage } = require('../../dsl');

const TFNG = ['TRUE', 'FALSE', 'NOT GIVEN'];
const PARAS = ['A', 'B', 'C', 'D', 'E'];

// ── Reading texts ───────────────────────────────────────────────────
const MY_WAY = `**Learning a Language My Way**

Lan is 19 and studies business at a university in Hanoi. Her first language is Vietnamese, and she speaks English well. Two years ago, she decided to learn Korean. 'I didn't have money for classes,' she says, 'so I taught myself.'

At first, Lan watched videos online for one hour every evening. She also kept a vocabulary notebook and wrote ten new words in it every day. 'I always write an example sentence next to each word,' she says. 'It helps me to remember them.' She tried a language app too, but she stopped using it after a month because it was boring.

After six months, Lan could read simple stories, but she couldn't hold a conversation. 'Speaking was the most difficult part,' she says. 'I was afraid of making mistakes.' Then she joined an online group where Korean and Vietnamese students chat with each other. Now she talks to her new friend Ji-woo twice a week: they speak Korean for thirty minutes and then Vietnamese for thirty minutes. 'Ji-woo is more patient than any teacher,' Lan laughs. 'When I make a mistake, she just smiles and helps me.'

Lan thinks the best way to make progress is to have fun. She listens to Korean music on the bus and watches Korean dramas at the weekend. She doesn't use Vietnamese subtitles any more – only Korean ones. 'It's harder, but I learn more,' she says.

Learning on your own has some disadvantages. 'Nobody tells you what to study next, and sometimes I'm not very motivated,' Lan says. 'You have to plan your time carefully.' But she is very happy with her progress. Last month she took her first Korean test, and she passed it.

Lan has big plans for the future. Next year, she is going to study in Seoul for six months. 'I'm going to live with a Korean family,' she says. 'I think my Korean will improve very quickly there.'`;

const RIVERTON = `**A City for People, Not Cars**

**A**  Twenty years ago, the centre of Riverton was full of cars. There were traffic jams every morning, and the air was dirty. Today, things are very different. Cars can't go into the city centre any more, and the main square, which was once a car park, is now a park with trees, a fountain and a children's playground.

**B**  So how do people get around? Most of them use public transport. The trams are fast and cheap, and they run every five minutes. You don't have to buy a ticket at the station: you just touch your phone or bank card on a small screen when you get on. There are also 3,000 bicycles which people can rent with an app. The first thirty minutes are free.

**C**  Technology helps the city in other ways too. The bus stops have screens which show when the next bus will arrive, and the street lights turn on only when someone walks past. The bins in the streets have small sensors which tell the workers when they are full, so the workers don't have to check every bin every day.

**D**  The changes are good for people's health. Doctors in Riverton say that people walk and cycle much more than before, and fewer children have problems with their breathing. 'The air here is cleaner than in any other city in the country,' says Dr Maya Patel. The shops in the centre are happy too: more people walk past, so more people come in and buy things.

**E**  Not everyone likes the new Riverton, however. Some older people say the trams are too crowded in the mornings, and taxi drivers are unhappy because they have fewer customers. But the city has more plans. Next year, it will start using buses with no drivers, and by 2030, all public transport will use clean electricity.`;

const P1 = passage(MY_WAY, { caption: 'Reading Passage 1' });
const P2 = passage(RIVERTON, { caption: 'Reading Passage 2' });

// ── Listening scripts (Gemini TTS, 2 voices max per recording) ─────────
const S1 = [
  ['Manager', 'Hello, Greenfield Leisure Centre, Tom speaking. How can I help you?'],
  ['Anna', "Hi. I saw your advertisement for summer jobs online, and I'd like to apply for one."],
  ['Manager', "Great. I can take some details now. What's your name?"],
  ['Anna', 'Anna Kowalski.'],
  ['Manager', 'Could you spell your surname for me, please?'],
  ['Anna', 'Yes, of course. K - O - W - A - L - S - K - I.'],
  ['Manager', 'Thank you. And how old are you, Anna?'],
  ['Anna', "I'm seventeen. My sister wants a job too, but she's only fifteen."],
  ['Manager', "Sorry, we can't take people under sixteen. OK, seventeen. And what's your address?"],
  ['Anna', "It's 14 Hill Road, in Bridgeton."],
  ['Manager', 'And the postcode?'],
  ['Anna', "It's B - T - 7, 4 - R - N."],
  ['Manager', 'B T 7, 4 R N. Thanks. Now, which job are you interested in? We need lifeguards for the pool, sales assistants for the sports shop, and sports coaches for the children\'s summer camp.'],
  ['Anna', "Well, I can't swim very well, so I can't be a lifeguard. I'd like to be a sports coach. I'm good at tennis, and I can talk to new people easily."],
  ['Manager', 'A sports coach. Perfect. Have you got any work experience?'],
  ['Anna', 'Yes. Last summer I worked as a receptionist in a hotel. My friend worked in a supermarket, and she said it was boring, so I chose the hotel!'],
  ['Manager', 'Very good. And when can you start?'],
  ['Anna', 'My exams finish on the twentieth of June, so I can start on the twenty-fourth.'],
  ['Manager', "The twenty-fourth of June. Fine. Now, the camp is open from Monday to Friday. Our coaches usually work thirty hours a week, but you're under eighteen, so you can only work twenty hours."],
  ['Anna', "That's OK. Twenty hours is fine for me."],
  ['Manager', "Good. You have to wear our blue T-shirt, but we give you that. You don't have to wear special shoes. Any trainers are fine. But please bring a cap, because it's often very hot outside."],
  ['Anna', 'A cap. OK. Do I have to do a swimming test?'],
  ['Manager', "No, only lifeguards have to do that. But all coaches have to do a first aid course before they start. It's free, and it's here at the centre on Saturday the fifteenth of June."],
  ['Anna', 'Great. Can I come and see you before then?'],
  ['Manager', "Yes. Can you come for an interview on Friday at ten? Reception is on the ground floor, but my office is upstairs, on the first floor, next to the café."],
  ['Anna', 'Friday at ten, first floor, next to the café. Thank you very much!'],
];

const S2 = [
  ['Guide', "Hello, everyone, and welcome to the City Science Museum. My name's David, and I'm going to tell you about our new exhibition, Technology: Then and Now. It opened last month, and it's already the most popular exhibition in the museum."],
  ['Guide', "The exhibition is on the second floor. You can take the stairs or the lift. A lot of visitors look for the lift next to the entrance, but it isn't there. It's behind the gift shop."],
  ['Guide', "Tickets for the exhibition are normally eight pounds, but students only pay five pounds, and children under twelve don't have to pay at all."],
  ['Guide', "Now, a few rules. You don't have to leave your bags at reception, and the guidebooks are free, so please take one. You can take photos, but you have to turn off the flash on your camera or phone."],
  ['Guide', "People often ask me about the future of the exhibition. Will the tickets be more expensive next year? No, they won't. Will the exhibition move to another city? No, it won't. But next year we will open a new room about space travel, and we think it will be very popular."],
  ['Guide', "OK, let me tell you about the five rooms. In the first room, the Phone Room, you can see a landline telephone from nineteen hundred and the latest smartphones. You can also see the first mobile phone. It looked like a brick, and it was much heavier than the phones we have today."],
  ['Guide', "The second room is the Computer Room. The first computers were bigger than a car! Here you can try an old desktop computer and play the first computer games. Children love it."],
  ['Guide', "Next is the Robot Room. Our robot can't make tea yet, but it makes very good coffee for visitors, so don't miss it."],
  ['Guide', "In the fourth room, the Internet Room, you can learn how the internet works, and how a server sends information to your phone or laptop."],
  ['Guide', "And finally, the Future Room. Here you put on special glasses and see what our city will look like in the year twenty fifty. Will there be flying cars? Go and see!"],
  ['Guide', 'The exhibition closes at six, but on Fridays it is open until nine. Enjoy your visit!'],
];

const L = { examPart: 'listening' };
const R = { examPart: 'reading' };
const G = { examPart: 'language' };

module.exports = {
  key: 'fin',
  kind: 'final',
  title: 'Final Test',
  titleVi: 'Bài thi cuối khóa',
  units: [6, 10],
  afterUnit: 10,
  minutes: 80,
  outcomes: [
    'Kiểm tra từ vựng, ngữ pháp và 4 kỹ năng của Unit 6–10 trong một bài thi 80 phút',
    'Listening 20 câu · Reading 20 câu · Từ vựng & Ngữ pháp 30 câu · Writing 1 email',
  ],
  parts: [
    { key: 'listening', title: 'Listening', icon: '🎧', minutes: 20,
      intro: 'Two recordings, 20 questions. You can play each recording TWICE. Answer while you listen.' },
    { key: 'reading', title: 'Reading', icon: '📖', minutes: 25,
      intro: 'Two texts, 20 questions. Read the text on the left and answer the questions on the right.' },
    { key: 'language', title: 'Vocabulary & Grammar', icon: '🧩', minutes: 15,
      intro: '30 questions on the vocabulary and grammar of Units 6–10.' },
    { key: 'writing', title: 'Writing', icon: '✍️', minutes: 20,
      intro: 'Write one email (80–120 words). Your teacher marks this part.' },
  ],
  audio: [
    { key: 'S1', file: 'M0_FIN_S1.mp3', title: 'Recording 1 — Applying for a summer job (Questions 1–10)',
      voices: { Manager: 'Charon', Anna: 'Leda' }, tempo: 0.95, script: S1 },
    { key: 'S2', file: 'M0_FIN_S2.mp3', title: 'Recording 2 — A new museum exhibition (Questions 11–20)',
      voices: { Guide: 'Orus' }, tempo: 0.9, script: S2,
      style: 'Read this talk for an English listening test for A2 (beginner) learners. Speak slowly and very clearly, like a friendly museum guide talking to visitors who are still learning English. Pause briefly after each sentence and a little longer between paragraphs.' },
  ],

  ex: [
    // ── LISTENING ── Recording 1 ─────────────────────────────────────
    gap('Listening — Recording 1: Questions 1–6',
      'Complete the form. Write NO MORE THAN TWO WORDS AND/OR A NUMBER for each answer.',
      [
        ['Surname: Anna ____', 'Kowalski', 'Anna đánh vần họ: "K - O - W - A - L - S - K - I" → Kowalski. Phần đánh vần phải viết đúng chính tả.'],
        ['Age: ____', '17|seventeen', '"I\'m seventeen." Số 15 là tuổi của em gái Anna (bẫy).'],
        ['Postcode: ____', 'BT7 4RN|BT74RN', 'Anna đọc "B - T - 7, 4 - R - N" và người quản lý nhắc lại "B T 7, 4 R N" → BT7 4RN (Unit 6: nghe mã bưu chính).'],
        ['Job: ____', 'sports coach', 'Anna bơi không giỏi nên không làm lifeguard; "I\'d like to be a sports coach." (Unit 7: tên công việc làm hè).'],
        ['Work experience: receptionist in a ____', 'hotel', '"Last summer I worked as a receptionist in a hotel." Supermarket là chỗ bạn của Anna làm (bẫy).'],
        ['Start date: ____ June', '24|24th|twenty fourth|twenty-fourth', 'Thi xong ngày 20 (bẫy), "so I can start on the twenty-fourth" → 24 June.'],
      ], { ...L, examAudio: 'S1', exactMatch: true }),
    mcq('Listening — Recording 1: Questions 7–10',
      'Choose the correct letter, A, B or C.',
      [
        ['How many hours a week can Anna work?', ['20', '24', '30'], 'A',
          'Huấn luyện viên thường làm 30 giờ, "but you\'re under eighteen, so you can only work twenty hours." Số 24 là ngày bắt đầu (bẫy).'],
        ['What does Anna have to bring?', ['a blue T-shirt', 'special shoes', 'a cap'], 'C',
          'Áo xanh trung tâm phát ("we give you that"), "You don\'t have to wear special shoes", "But please bring a cap" → mũ.'],
        ['What do all coaches have to do before they start?', ['a swimming test', 'a first aid course', 'an English test'], 'B',
          '"only lifeguards have to do that" (bài bơi là của lifeguard). "all coaches have to do a first aid course before they start."'],
        ['Where is the manager\'s office?', ['on the ground floor', 'next to reception', 'next to the café'], 'C',
          '"Reception is on the ground floor, but my office is upstairs, on the first floor, next to the café."'],
      ], { ...L, examAudio: 'S1' }),

    // ── LISTENING ── Recording 2 ─────────────────────────────────────
    mcq('Listening — Recording 2: Questions 11–15',
      'Choose the correct letter, A, B or C.',
      [
        ['The exhibition Technology: Then and Now opened', ['last week.', 'last month.', 'last year.'], 'B',
          '"It opened last month, and it\'s already the most popular exhibition in the museum."'],
        ['Where is the lift?', ['next to the entrance', 'behind the gift shop', 'on the second floor'], 'B',
          '"A lot of visitors look for the lift next to the entrance, but it isn\'t there. It\'s behind the gift shop." Second floor là chỗ của triển lãm.'],
        ['How much is a ticket for a student?', ['£5', '£8', 'It is free.'], 'A',
          'Vé thường £8, "but students only pay five pounds"; trẻ em dưới 12 tuổi mới miễn phí.'],
        ['What do visitors have to do?', ['leave their bags at reception', 'buy a guidebook', 'turn off the flash'], 'C',
          '"You don\'t have to leave your bags", "the guidebooks are free", "you have to turn off the flash on your camera or phone".'],
        ['What will happen next year?', ['Tickets will be more expensive.', 'The exhibition will move to another city.', 'A new room will open.'], 'C',
          'Vé tăng giá? "No, they won\'t." Chuyển thành phố? "No, it won\'t." "But next year we will open a new room about space travel."'],
      ], { ...L, examAudio: 'S2' }),
    gap('Listening — Recording 2: Questions 16–20',
      'Complete the notes about the five rooms. Write ONE WORD AND/OR A NUMBER for each answer.',
      [
        ['The Phone Room: the first mobile phone looked like a ____', 'brick', '"You can also see the first mobile phone. It looked like a brick."'],
        ['The Computer Room: visitors can play the first computer ____', 'games', '"Here you can try an old desktop computer and play the first computer games."'],
        ['The Robot Room: the robot makes ____ for visitors', 'coffee', '"Our robot can\'t make tea yet, but it makes very good coffee for visitors." Tea là bẫy.'],
        ['The Internet Room: learn how a ____ sends information to your phone', 'server', '"how a server sends information to your phone or laptop" (Unit 10: server).'],
        ['The Future Room: see the city in the year ____', '2050|twenty fifty', '"see what our city will look like in the year twenty fifty" → 2050.'],
      ], { ...L, examAudio: 'S2', exactMatch: true }),

    // ── READING ── Passage 1 ─────────────────────────────────────────
    mcq('Reading Passage 1: Questions 21–27',
      'Do the following statements agree with the information in the text? Choose TRUE if the statement agrees with the information, FALSE if the statement contradicts the information, or NOT GIVEN if there is no information on this.',
      [
        ['Lan taught herself Korean because she could not pay for classes.', TFNG, 'A', '"I didn\'t have money for classes, so I taught myself." couldn\'t pay = didn\'t have money.'],
        ['Lan writes example sentences in her vocabulary notebook.', TFNG, 'A', '"I always write an example sentence next to each word."'],
        ['Lan still uses a language app to learn Korean.', TFNG, 'B', '"she stopped using it after a month because it was boring" → không còn dùng nữa.'],
        ['Lan\'s parents helped her to choose Korean.', TFNG, 'C', 'Bài không nhắc đến bố mẹ Lan hay lý do chọn tiếng Hàn.'],
        ['Lan and Ji-woo speak only Korean when they chat.', TFNG, 'B', '"they speak Korean for thirty minutes and then Vietnamese for thirty minutes" → cả hai thứ tiếng.'],
        ['Lan listens to Korean music when she travels by bus.', TFNG, 'A', '"She listens to Korean music on the bus."'],
        ['Lan thought her first Korean test was very difficult.', TFNG, 'C', 'Bài chỉ nói cô đã thi và đỗ ("took her first Korean test, and she passed it"), không nói bài thi khó hay dễ.'],
      ], { ...R, stimulus: P1 }),
    mcq('Reading Passage 1: Questions 28–30',
      'Choose the correct letter, A, B or C.',
      [
        ['What was the most difficult part of learning Korean for Lan?', ['reading stories', 'remembering new words', 'speaking'], 'C',
          '"Speaking was the most difficult part… I was afraid of making mistakes." Sau 6 tháng cô đã đọc được truyện đơn giản.'],
        ['What does Lan say about learning a language on your own?', ['You have to plan your time.', 'It is always fun.', 'It is faster than classes.'], 'A',
          '"You have to plan your time carefully." Bài không so sánh tốc độ với lớp học; cô còn nói đôi khi "not very motivated".'],
        ['What is Lan going to do next year?', ['take her first Korean test', 'live with a family in Seoul', 'teach Vietnamese at a university'], 'B',
          '"Next year, she is going to study in Seoul… I\'m going to live with a Korean family." Bài thi đầu tiên đã thi tháng trước (bẫy).'],
      ], { ...R, stimulus: P1 }),

    // ── READING ── Passage 2 ─────────────────────────────────────────
    mcq('Reading Passage 2: Questions 31–35',
      'The text has five paragraphs, A–E. Which paragraph contains the following information? Choose the correct letter, A–E.',
      [
        ['how people pay to travel by tram', PARAS, 'B', 'B: "you just touch your phone or bank card on a small screen when you get on."'],
        ['the city\'s plans for the future', PARAS, 'E', 'E: "Next year, it will start using buses with no drivers, and by 2030…"'],
        ['what the city centre was like in the past', PARAS, 'A', 'A: "Twenty years ago, the centre of Riverton was full of cars…"'],
        ['how technology makes work easier for city workers', PARAS, 'C', 'C: cảm biến trên thùng rác báo khi nào đầy "so the workers don\'t have to check every bin every day."'],
        ['why shop owners are happy with the changes', PARAS, 'D', 'D: "The shops in the centre are happy too: more people walk past, so more people come in and buy things."'],
      ], { ...R, stimulus: P2 }),
    gap('Reading Passage 2: Questions 36–40',
      'Complete the sentences. Write NO MORE THAN TWO WORDS from the text for each answer.',
      [
        ['Before it became a park, the main square was a ____.', 'car park', 'A: "the main square, which was once a car park, is now a park" (diễn đạt lại: was once = before it became).'],
        ['A tram arrives every ____.', 'five minutes|5 minutes', 'B: "they run every five minutes".'],
        ['People need an ____ to rent one of the city\'s bicycles.', 'app', 'B: "3,000 bicycles which people can rent with an app".'],
        ['The street lights only turn on when somebody ____.', 'walks past', 'C: "the street lights turn on only when someone walks past".'],
        ['Taxi drivers are unhappy because they do not have as many ____ as before.', 'customers', 'E: "taxi drivers are unhappy because they have fewer customers" (fewer = not as many).'],
      ], { ...R, stimulus: P2, exactMatch: true }),

    // ── VOCABULARY & GRAMMAR ─────────────────────────────────────────
    mcq('Vocabulary: Questions 41–50',
      'Choose the correct word to complete each sentence.',
      keyAt([
        ['We took the ____ from London to Oxford. It was cheaper than the train.', ['coach', 'platform', 'car park'], 'A', 'Unit 6: coach = xe khách đường dài (rẻ hơn tàu). platform = sân ga, car park = bãi đỗ xe.'],
        ['The train to Leeds leaves from ____ 4.', ['square', 'platform', 'station'], 'B', 'Unit 6: platform + số = sân ga số mấy.'],
        ['I\'d like to ____ for the job of lifeguard at the pool.', ['apply', 'earn', 'improve'], 'A', 'Unit 7: apply for a job = nộp đơn xin việc. earn money = kiếm tiền.'],
        ['She works as a ____ in a hotel. She answers the phone and helps the guests.', ['lifeguard', 'cleaner', 'receptionist'], 'C', 'Unit 7: receptionist = lễ tân (nghe điện thoại, giúp khách).'],
        ['You look stressed. Why don\'t you go for a walk and get some fresh ____?', ['air', 'sleep', 'diet'], 'A', 'Unit 8: fresh air = không khí trong lành. get enough sleep, healthy diet là cụm khác.'],
        ['My personal ____ at the gym plans all my exercises.', ['advisor', 'trainer', 'assistant'], 'B', 'Unit 8: personal trainer = huấn luyện viên cá nhân. careers advisor = người tư vấn nghề nghiệp.'],
        ['After six months, I could ____ a short conversation in Japanese.', ['hold', 'make', 'take'], 'A', 'Unit 9: hold a conversation = duy trì một cuộc hội thoại.'],
        ['Don\'t worry if you ____ a mistake. That\'s how we learn.', ['do', 'make', 'take'], 'B', 'Unit 9: make a mistake (make progress, make a guess); take a test, take a picture.'],
        ['My laptop ____ and I lost all my work, because I didn\'t have a backup.', ['crashed', 'downloaded', 'streamed'], 'A', 'Unit 10: crash = (máy tính) bị sập/treo đột ngột → mất bài vì không có bản sao lưu.'],
        ['The number of students with a smartphone ____ from 60% to 90%.', ['fell', 'rose', 'decreased'], 'B', 'Unit 10: từ 60% lên 90% là tăng → rose (quá khứ của rise). fell / decreased = giảm.'],
      ], 'BCAABCCBAC'), G),
    mcq('Grammar: Questions 51–60',
      'Choose the correct answer, A, B or C.',
      keyAt([
        ['The underground is ____ than the bus.', ['fast', 'faster', 'more fast'], 'B', 'So sánh hơn tính từ 1 âm tiết: fast → faster + than. Không dùng "more fast".'],
        ['This is ____ building in the city.', ['the tallest', 'the taller', 'tallest'], 'A', 'So sánh nhất (trong cả thành phố) cần "the" + -est: the tallest.'],
        ['The weather today is ____ than yesterday.', ['badder', 'worst', 'worse'], 'C', 'bad là tính từ bất quy tắc: bad → worse → the worst. Có "than" → so sánh hơn: worse.'],
        ['When I was five, I ____ swim, but now I can.', ['couldn\'t', 'can\'t', 'don\'t'], 'A', '"When I was five" → quá khứ → couldn\'t (không thể, trong quá khứ).'],
        ['I ____ play the guitar quite well now. I practise every day.', ['could', 'can', 'am'], 'B', 'Khả năng ở hiện tại ("now") → can + V nguyên mẫu.'],
        ['You look tired. You ____ go to bed earlier.', ['should', 'shouldn\'t', 'don\'t have to'], 'A', 'Lời khuyên hợp lý cho người mệt: should go to bed earlier.'],
        ['At my school, we ____ wear a uniform. It\'s a rule.', ['should', 'have to', 'don\'t have to'], 'B', '"It\'s a rule" = quy định bắt buộc → have to. should chỉ là lời khuyên.'],
        ['It\'s Sunday tomorrow, so I ____ get up early.', ['have to', 'doesn\'t have to', 'don\'t have to'], 'C', 'Chủ nhật → không bắt buộc dậy sớm; chủ ngữ I → don\'t have to.'],
        ['Next summer I ____ visit my cousins in Australia. I bought the tickets yesterday.', ['am going to', 'going to', 'will to'], 'A', 'Kế hoạch đã quyết định (đã mua vé) → am/is/are going to + V. Thiếu "am" là sai.'],
        ['I think robots ____ do most of the housework in the future.', ['are', 'will', 'going'], 'B', 'Dự đoán tương lai với "I think" → will + V nguyên mẫu.'],
      ], 'BCACABBCAB'), G),
    gap('Grammar: Questions 61–70',
      'Write the correct form of the word(s) in brackets. Some answers need more than one word.',
      [
        ['Ho Chi Minh City is ____ (big) than Hue.', 'bigger', 'So sánh hơn tính từ 1 âm tiết tận cùng phụ âm–nguyên âm–phụ âm: gấp đôi phụ âm cuối → bigger.'],
        ['What is ____ (expensive) restaurant in your town?', 'the most expensive', 'Tính từ dài (3 âm tiết) → so sánh nhất: the most expensive.'],
        ['This is ____ (good) café in our street.', 'the best', 'good là bất quy tắc: good → better → the best.'],
        ['You ____ (should / not) eat so much sugar. It\'s bad for your teeth.', "shouldn't|should not|shouldnt", 'Lời khuyên không nên làm: shouldn\'t + V nguyên mẫu.'],
        ['____ (you / have to) work at weekends?', 'Do you have to', 'Câu hỏi với have to dùng trợ động từ do: Do you have to…?'],
        ['My brother ____ (not / can) swim when he was six.', "couldn't|could not|couldnt", '"when he was six" → quá khứ → couldn\'t.'],
        ['We ____ (visit) our grandparents next weekend. We have a plan.', "are going to visit|'re going to visit|re going to visit", 'Kế hoạch đã có → be going to + V: are going to visit.'],
        ['Don\'t worry. I\'m sure you ____ (pass) your exam tomorrow.', "will pass|'ll pass|ll pass", 'Dự đoán với "I\'m sure" → will pass.'],
        ['I ____ (not / forget) your birthday this year, I promise!', "won't forget|will not forget|wont forget", 'Lời hứa về tương lai → won\'t + V nguyên mẫu.'],
        ['She ____ (not / have to) wear a uniform at work, so she wears jeans.', "doesn't have to|does not have to|doesnt have to", 'Không bắt buộc, chủ ngữ she → doesn\'t have to (không phải "don\'t" hay "hasn\'t to").'],
      ], { ...G, exactMatch: true }),

    // ── WRITING ──────────────────────────────────────────────────────
    write('Writing: Email giving advice to a friend',
      'Your English friend, Alex, is coming to study in your city for three months. Alex wrote to you:\n"I\'m a bit worried. I don\'t know the city, I don\'t speak your language, and I want to stay healthy too!"\nWrite an email to Alex. In your email:\n• tell Alex the best way to get around your city\n• give Alex some advice about learning your language\n• give Alex some advice about staying healthy\n• tell Alex what you are going to do together when Alex arrives.\nWrite 80–120 words. Start "Hi Alex," and finish with an ending like "See you soon,".',
      {
        minWords: 80, maxWords: 120,
        checklist: [
          'Có lời chào "Hi Alex," và lời kết thân mật (See you soon / Take care / Best wishes) + tên',
          'Trả lời đủ 4 ý: cách đi lại · lời khuyên học ngôn ngữ · lời khuyên giữ sức khoẻ · kế hoạch khi Alex đến',
          'Dùng should / shouldn\'t / have to / don\'t have to đúng để khuyên',
          'Dùng be going to cho kế hoạch và so sánh hơn / nhất (the best way, cheaper than…)',
          'Có từ nối và lý do: because, so, also, and, but, if',
          'Dùng từ vựng Unit 6–9 (public transport, get around, the underground, make progress, chat with, fresh air, get enough sleep…)',
          'Viết hoa và dấu câu đúng; độ dài 80–120 từ',
        ],
        targetStructures: ['should / shouldn\'t + V', 'have to / don\'t have to', 'be going to + V (plans)', 'Comparatives and superlatives (the best way, cheaper than)'],
        targetVocab: ['get around', 'public transport', 'the best way to travel', 'make progress', 'chat with', 'keep a vocabulary notebook', 'fresh air', 'get enough sleep', 'healthy diet'],
        mustUse: 3,
        commonErrors: [
          'Sai cấu trúc khuyên: "You should to go…", "You should going…" (should + V nguyên mẫu)',
          'Sai going to: "I going to show you…" (thiếu am/is/are)',
          'So sánh sai: "more cheap", "the most good", "badder"',
          'Thiếu lời chào/lời kết của email, hoặc thiếu 1 trong 4 ý',
        ],
        sampleAnswer: "Hi Alex,\n\nDon't worry, you're going to love it here!\n\nThe best way to get around the city is by bus. It's cheaper than a taxi, and you don't have to buy tickets at the station because you can pay with an app.\n\nTo learn Vietnamese, you should keep a vocabulary notebook and chat with local students. Don't be afraid of making mistakes. That's how you make progress!\n\nYou should also get enough sleep and eat lots of fruit. The park near my house is perfect for a run in the fresh air.\n\nWhen you arrive, I'm going to show you the old town, and we're going to try some street food together.\n\nSee you soon,\nMinh",
      },
      { examPart: 'writing', points: 30 }),
  ],
};
