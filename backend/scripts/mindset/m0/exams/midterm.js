// Mindset for IELTS Foundation — MIDTERM TEST (Unit 1–5), 80 minutes.
// Original test written for the course (the book has no progress tests):
// every text, audio script and item below is new, built only from the
// vocabulary and grammar of Units 1–5 (daily life, house & home, hobbies,
// travel, food · present simple + frequency adverbs, be / question word
// order, present continuous, past simple, countable / uncountable).
//
// buildMindset.js turns this into module M0-MID (between Unit 5 and Unit 6)
// with one lesson M0-MID-L1 whose `exam` block drives the timed exam page
// /app/mindset-exam?lesson=M0-MID-L1. Listening audio: examAudio.js (Gemini
// TTS from `audio[].script`) → data/mindset0/audio/<file>.
//
// Every exercise carries `examPart` (listening | reading | language |
// writing); listening exercises also `examAudio` (which recording).
// Exercise codes = position: once students have taken the test, only
// append (same rule as the units).
'use strict';

const { keyAt, mcq, gap, write, passage } = require('../../dsl');

const TFNG = ['TRUE', 'FALSE', 'NOT GIVEN'];

// ── Reading texts ───────────────────────────────────────────────────
const TINY_HOUSE = `**My Tiny House**

Hana Sato is 26 and works as a nurse in a busy hospital in the city. Two years ago, she moved out of her parents' big house and into a tiny house of her own. 'My friends think I'm crazy,' she laughs. 'But I love it.'

Hana's house is only 18 square metres. On the ground floor there is a kitchen, a small living room and a bathroom with a shower. There isn't a bath – there isn't enough space! Her bedroom is in the attic. 'I can't stand up in my bedroom because the ceiling is very low,' she says, 'but it's a great place to sleep. I can see the stars through the window in the roof.'

The house is on wheels, so Hana can move it. At the moment, it is in a friend's garden near the river. She pays her friend a small amount of money every month, and she helps in the garden at weekends.

Hana's daily routine is very simple. She usually gets up at six o'clock and has breakfast outside when the weather is nice. Then she cycles to the hospital. It takes about twenty minutes. She works long hours, so she often gets home after eight in the evening. 'I never watch TV,' she says. 'I don't have one! I usually read or chat to my friends online before I go to bed.'

Living in a tiny house has some problems. In winter, it is sometimes cold, and the small kitchen is difficult when friends come for dinner. 'I can only invite two people at a time,' Hana says. Also, she can't buy a lot of things, because there is nowhere to put them. 'Before I buy something new, I always ask myself: do I really need it?'

But for Hana, the advantages are more important. Her bills are very low, and she spends less time cleaning. 'It takes me ten minutes to tidy up the whole house,' she says. 'Now I have more time for the things I enjoy, like hiking and cooking.'`;

const HOLIDAYS = `**Holidays with a Difference**

**A  Snowdon Adventure Week (Wales)**
Are you looking for something exciting? Spend seven days in the mountains of North Wales. Try climbing, canoeing and hiking with our qualified instructors. No previous experience is required – most of our guests are beginners! You stay in a large wooden cabin with twelve other guests. Meals are included, and in the evening everyone cooks together over a campfire. Price: £450 per person.

**B  Cook like an Italian (Tuscany, Italy)**
Join our five-day cookery holiday in a beautiful farmhouse. Every morning, a local chef teaches you how to make fresh pasta, sauces and traditional desserts. In the afternoons you are free to relax by the pool or visit the villages nearby. All the ingredients come from the farm's own garden. You stay in luxury rooms with views of the hills. Price: £980 per person.

**C  Lisbon City Break (Portugal)**
Discover one of Europe's sunniest cities in just three days. Our guide shows you the famous buildings and the best local attractions, and you can visit the art gallery for free with your city card. Your hotel is in the old town, a short walk from shops and restaurants. Flights are not included. This holiday is perfect for people who don't have much time. Price: £320 per person.

**D  Island Wildlife Holiday (Scotland)**
Stay on a small island and get close to nature. Watch seals and sea birds in their natural environment, and learn how local people protect them. There are no cars on the island, so you travel by bicycle or on foot. You stay with a host family and eat home-cooked meals. Please note: this holiday is not suitable for children under 12. Price: £600 per person.`;

const P1 = passage(TINY_HOUSE, { caption: 'Reading Passage 1' });
const P2 = passage(HOLIDAYS, { caption: 'Reading Passage 2' });

// ── Listening scripts (Gemini TTS, 2 voices max per recording) ─────────
const S1 = [
  ['Receptionist', 'Good morning, Riverside Sports Club. How can I help you?'],
  ['Leo', "Hi. I'd like to become a member of the club, please."],
  ['Receptionist', "Of course. I can fill in the form for you now. What's your name?"],
  ['Leo', "It's Leo Dawson."],
  ['Receptionist', 'Can you spell your surname, please?'],
  ['Leo', "Yes. It's D - A - W - S - O - N."],
  ['Receptionist', "Thank you. And what's your address, Leo?"],
  ['Leo', "I live at 27 Ashford Street. That's A - S - H - F - O - R - D."],
  ['Receptionist', '27 Ashford Street. Great. And how old are you?'],
  ['Leo', "I'm nineteen. I'll be twenty in June."],
  ['Receptionist', 'OK, nineteen. Are you working or studying at the moment?'],
  ['Leo', "I'm a student at the university. I study engineering."],
  ['Receptionist', 'An engineering student. Lovely. Now, which sport would you like to do here?'],
  ['Leo', "Well, my friends play table tennis on Mondays, but I'm not very good at it. I'd really like to play badminton. I played it a lot at school."],
  ['Receptionist', 'Badminton. No problem. We have badminton groups on Tuesdays and Thursdays. Which day is better for you?'],
  ['Leo', 'I have lectures every Tuesday evening, so Thursday is better.'],
  ['Receptionist', 'Thursday it is. Now, let me tell you about the price. Normally, membership is twenty-five pounds a month, but students pay five pounds less.'],
  ['Leo', "So that's twenty pounds a month for me?"],
  ['Receptionist', "That's right."],
  ['Leo', "Great. Do I need to bring anything when I come for the first time? I haven't got a racket."],
  ['Receptionist', "Don't worry, we lend rackets to all our members. And you can wear any trainers. But please bring a passport photo. We need it for your membership card."],
  ['Leo', 'OK, a photo. And where do I change?'],
  ['Receptionist', 'The changing rooms are on the ground floor, opposite the main hall. The café is upstairs, on the first floor.'],
  ['Leo', 'Thanks. Oh, one more question. Do you have any groups on Saturday mornings?'],
  ['Receptionist', 'We have a football group then. Are you interested?'],
  ['Leo', "Not really. I played football on Saturdays when I was at school, but now I usually work in a clothes shop on Saturday mornings. And on Sundays I study in the library."],
  ['Receptionist', "Busy weekends! OK, Leo, that's everything. See you on Thursday."],
  ['Leo', 'Thanks very much. Bye.'],
];

const S2 = [
  ['Guide', "Good afternoon, everyone, and welcome to our day trip to the Lakeside Food Festival. My name's Maria and I'm your guide today. Before we arrive, I'd like to give you some information about the festival."],
  ['Guide', "The festival is in the town of Lakeside. A lot of people think it's in the town square or in the park, but it isn't. It's in the old train station, which is a very big building with lots of space for food stalls. This is the festival's fifth year. It started with only ten stalls, and now there are more than a hundred."],
  ['Guide', "Now, about times. We arrive at about half past ten. Last year the coach left at five o'clock, but a lot of people wanted more time, so this year the coach leaves at half past five. Please don't be late!"],
  ['Guide', "There are food stalls from many countries. Lots of visitors love the fish and the cakes, but the most popular stall every year is the Thai noodle stall, so go there early, because the queue gets very long."],
  ['Guide', "At two o'clock there is a free cooking class. Last year people learned how to make bread. This year the teacher is a chef from Korea, and she is going to show you how to make dumplings. There are only twenty places, so book at the information desk."],
  ['Guide', "The festival has five different areas, and I'll tell you what you can do in each one. First, the Green Tent. Here you can try spicy food from around the world. Some of it is very hot, so be careful! Next to it is the River Garden. There are no food stalls there, but you can take a boat trip on the lake. Tickets are three pounds."],
  ['Guide', "Children love the Kids' Corner. They can make their own pizzas there, and then eat them, of course! On the Main Stage, the famous chef Tom Baker is doing a cooking show at twelve o'clock and again at three. Last year there was live music on the Main Stage, but this year the band is playing in the Market Hall. And if you want to buy fresh vegetables, the farmers' stalls aren't in the Market Hall any more. They're outside, next to the car park."],
  ['Guide', "OK, we're almost there. Please take your bags with you, and enjoy the festival!"],
];

const AREAS = ['watch a cooking show', 'buy fresh vegetables', 'listen to live music', 'try spicy food', 'make pizzas', 'take a boat trip', 'learn to make bread'];
const AREA_OPTS = AREAS;

const L = { examPart: 'listening' };
const R = { examPart: 'reading' };
const G = { examPart: 'language' };

module.exports = {
  key: 'mid',
  kind: 'midterm',
  title: 'Midterm Test',
  titleVi: 'Bài thi giữa khóa',
  units: [1, 5],
  afterUnit: 5,
  minutes: 80,
  outcomes: [
    'Kiểm tra từ vựng, ngữ pháp và 4 kỹ năng của Unit 1–5 trong một bài thi 80 phút',
    'Listening 20 câu · Reading 20 câu · Từ vựng & Ngữ pháp 30 câu · Writing 1 email',
  ],
  parts: [
    { key: 'listening', title: 'Listening', icon: '🎧', minutes: 20,
      intro: 'Two recordings, 20 questions. You can play each recording TWICE. Answer while you listen.' },
    { key: 'reading', title: 'Reading', icon: '📖', minutes: 25,
      intro: 'Two texts, 20 questions. Read the text on the left and answer the questions on the right.' },
    { key: 'language', title: 'Vocabulary & Grammar', icon: '🧩', minutes: 15,
      intro: '30 questions on the vocabulary and grammar of Units 1–5.' },
    { key: 'writing', title: 'Writing', icon: '✍️', minutes: 20,
      intro: 'Write one email (80–120 words). Your teacher marks this part.' },
  ],
  audio: [
    { key: 'S1', file: 'M0_MID_S1.mp3', title: 'Recording 1 — Joining a sports club (Questions 1–10)',
      voices: { Receptionist: 'Kore', Leo: 'Puck' }, tempo: 0.95, script: S1 },
    { key: 'S2', file: 'M0_MID_S2.mp3', title: 'Recording 2 — A trip to a food festival (Questions 11–20)',
      voices: { Guide: 'Aoede' }, tempo: 0.9, script: S2,
      style: 'Read this announcement for an English listening test for A2 (beginner) learners. Speak slowly and very clearly, like a friendly tour guide talking to people who are still learning English. Pause briefly after each sentence and a little longer between paragraphs.' },
  ],

  ex: [
    // ── LISTENING ── Recording 1 ─────────────────────────────────────
    gap('Listening — Recording 1: Questions 1–6',
      'Complete the form. Write ONE WORD AND/OR A NUMBER for each answer.',
      [
        ['Surname: Leo ____', 'Dawson', 'Leo đánh vần họ: "D - A - W - S - O - N" → Dawson. Phần đánh vần phải viết đúng chính tả.'],
        ['Address: 27 ____ Street', 'Ashford', '"I live at 27 Ashford Street. That\'s A - S - H - F - O - R - D." Số 27 đã có sẵn trong đề, chỉ cần điền tên phố.'],
        ['Age: ____', '19|nineteen', '"I\'m nineteen. I\'ll be twenty in June." → bây giờ 19 tuổi; "twenty" là tuổi sắp tới (bẫy).'],
        ['Course: ____ student', 'engineering', '"I\'m a student at the university. I study engineering." → engineering student.'],
        ['Sport: ____', 'badminton', 'Bạn bè chơi table tennis (bẫy), nhưng Leo nói "I\'d really like to play badminton."'],
        ['Day: ____', 'Thursday|Thursdays', 'Có nhóm Tuesday và Thursday; Leo có lecture tối thứ Ba "so Thursday is better."'],
      ], { ...L, examAudio: 'S1', exactMatch: true }),
    mcq('Listening — Recording 1: Questions 7–10',
      'Choose the correct letter, A, B or C.',
      [
        ['How much does Leo pay for membership?', ['£15 a month', '£20 a month', '£25 a month'], 'B',
          'Giá thường là £25 ("Normally… twenty-five pounds") nhưng sinh viên trả ít hơn £5 → £20. Leo xác nhận: "So that\'s twenty pounds a month for me?" – "That\'s right."'],
        ['What must Leo bring on his first visit?', ['a photo', 'a racket', 'trainers'], 'A',
          'Câu lạc bộ cho mượn vợt, giày nào cũng được, "But please bring a passport photo" → ảnh.'],
        ['Where are the changing rooms?', ['next to the café', 'on the first floor', 'opposite the main hall'], 'C',
          '"The changing rooms are on the ground floor, opposite the main hall." Café mới ở first floor (bẫy).'],
        ['What does Leo usually do on Saturday mornings?', ['He works in a shop.', 'He plays football.', 'He studies in the library.'], 'A',
          'Chơi bóng đá là hồi còn đi học ("when I was at school"), học ở thư viện là Chủ nhật. Hiện tại: "now I usually work in a clothes shop on Saturday mornings."'],
      ], { ...L, examAudio: 'S1' }),

    // ── LISTENING ── Recording 2 ─────────────────────────────────────
    mcq('Listening — Recording 2: Questions 11–15',
      'Choose the correct letter, A, B or C.',
      keyAt([
        ['Where is the food festival?', ['in the town square', 'in the old train station', 'in the park'], 'B',
          '"A lot of people think it\'s in the town square or in the park, but it isn\'t. It\'s in the old train station."'],
        ['This year is the festival\'s', ['first year.', 'fifth year.', 'tenth year.'], 'B',
          '"This is the festival\'s fifth year." Số 10 là số gian hàng lúc đầu ("only ten stalls").'],
        ['What time does the coach leave the festival this year?', ['5.00', '5.30', '10.30'], 'B',
          'Năm ngoái xe về lúc 5 giờ; "this year the coach leaves at half past five" = 5.30. 10.30 là giờ đến nơi.'],
        ['The most popular stall sells', ['fish.', 'cakes.', 'noodles.'], 'C',
          'Khách thích cá và bánh, "but the most popular stall every year is the Thai noodle stall".'],
        ['In this year\'s cooking class, people learn to make', ['bread.', 'dumplings.', 'pizza.'], 'B',
          'Bread là lớp năm ngoái; năm nay đầu bếp người Hàn "is going to show you how to make dumplings".'],
      ], 'ABBCC'), { ...L, examAudio: 'S2' }),
    mcq('Listening — Recording 2: Questions 16–20',
      'What can visitors do in each area of the festival? Choose FIVE answers from the list (A–G). There are two letters you do not need.',
      [
        ['the Green Tent', AREA_OPTS, 'D', '"First, the Green Tent. Here you can try spicy food from around the world."'],
        ['the River Garden', AREA_OPTS, 'F', '"There are no food stalls there, but you can take a boat trip on the lake."'],
        ["the Kids' Corner", AREA_OPTS, 'E', '"They can make their own pizzas there."'],
        ['the Main Stage', AREA_OPTS, 'A', 'Đầu bếp Tom Baker "is doing a cooking show" ở Main Stage. Nhạc sống là năm ngoái (bẫy).'],
        ['the Market Hall', AREA_OPTS, 'C', '"This year the band is playing in the Market Hall." Gian rau tươi đã chuyển ra ngoài cạnh bãi đỗ xe, nên không phải B.'],
      ], { ...L, examAudio: 'S2' }),

    // ── READING ── Passage 1 ─────────────────────────────────────────
    mcq('Reading Passage 1: Questions 21–27',
      'Do the following statements agree with the information in the text? Choose TRUE if the statement agrees with the information, FALSE if the statement contradicts the information, or NOT GIVEN if there is no information on this.',
      [
        ['Hana lived with her parents before she moved into the tiny house.', TFNG, 'A', '"she moved out of her parents\' big house" → trước đó sống với bố mẹ.'],
        ['Hana\'s friends think the tiny house is a good idea.', TFNG, 'B', '"My friends think I\'m crazy" → bạn bè không cho là ý hay.'],
        ['There is a bath in Hana\'s bathroom.', TFNG, 'B', '"There isn\'t a bath – there isn\'t enough space!"'],
        ['Hana bought her house from a friend.', TFNG, 'C', 'Bài chỉ nói nhà đang đặt trong vườn của một người bạn, không nói Hana mua nhà của ai.'],
        ['Hana goes to work by bike.', TFNG, 'A', '"Then she cycles to the hospital." cycle = đi xe đạp.'],
        ['Hana sometimes watches TV in the evening.', TFNG, 'B', '"I never watch TV… I don\'t have one!" → never, trái với sometimes.'],
        ['Hana\'s parents often visit her.', TFNG, 'C', 'Bài không nhắc đến việc bố mẹ đến thăm.'],
      ], { ...R, stimulus: P1 }),
    mcq('Reading Passage 1: Questions 28–30',
      'Choose the correct letter, A, B or C.',
      [
        ['Where is Hana\'s house at the moment?', ['next to the hospital', 'in a friend\'s garden', 'in her parents\' garden'], 'B',
          '"At the moment, it is in a friend\'s garden near the river."'],
        ['What is difficult for Hana in her tiny house?', ['having friends for dinner', 'going to sleep', 'cleaning the house'], 'A',
          '"the small kitchen is difficult when friends come for dinner… I can only invite two people at a time". Phòng ngủ là "a great place to sleep", dọn nhà chỉ mất 10 phút.'],
        ['What does Hana say about living in a tiny house?', ['She wants to move soon.', 'It gives her more free time.', 'Her bills are higher now.'], 'B',
          '"Now I have more time for the things I enjoy". Hóa đơn "very low" nên C sai; bài không nói cô muốn chuyển đi.'],
      ], { ...R, stimulus: P1 }),

    // ── READING ── Passage 2 ─────────────────────────────────────────
    mcq('Reading Passage 2: Questions 31–35',
      'Which holiday (A, B, C or D) is best for each person? You may use any letter more than once.',
      [
        ['Paolo is free for a long weekend only.', ['A', 'B', 'C', 'D'], 'C', 'C: "in just three days… perfect for people who don\'t have much time". Các kỳ nghỉ khác 5–7 ngày.'],
        ['Emma has never tried climbing, but she wants to try it.', ['A', 'B', 'C', 'D'], 'A', 'A: "Try climbing… No previous experience is required – most of our guests are beginners!"'],
        ['Jack wants to learn how to cook food from another country.', ['A', 'B', 'C', 'D'], 'B', 'B: "a local chef teaches you how to make fresh pasta, sauces and traditional desserts" (món Ý).'],
        ['Lucy loves animals and wants to stay with a local family.', ['A', 'B', 'C', 'D'], 'D', 'D: "Watch seals and sea birds…" và "You stay with a host family".'],
        ['Mai wants to relax by a swimming pool in the afternoons.', ['A', 'B', 'C', 'D'], 'B', 'B: "In the afternoons you are free to relax by the pool".'],
      ], { ...R, stimulus: P2 }),
    gap('Reading Passage 2: Questions 36–40',
      'Complete the sentences. Write NO MORE THAN TWO WORDS from the text for each answer.',
      [
        ['On the adventure week in Wales, guests sleep in a wooden ____.', 'cabin', 'A: "You stay in a large wooden cabin with twelve other guests."'],
        ['In Tuscany, all the ingredients come from the farm\'s own ____.', 'garden', 'B: "All the ingredients come from the farm\'s own garden."'],
        ['In Lisbon, visitors can go into the ____ for free with a city card.', 'art gallery', 'C: "you can visit the art gallery for free with your city card".'],
        ['The price of the Lisbon holiday does not include ____.', 'flights', 'C: "Flights are not included."'],
        ['On the Scottish island, visitors travel by bicycle or ____.', 'on foot', 'D: "There are no cars on the island, so you travel by bicycle or on foot."'],
      ], { ...R, stimulus: P2, exactMatch: true }),

    // ── VOCABULARY & GRAMMAR ─────────────────────────────────────────
    mcq('Vocabulary: Questions 41–50',
      'Choose the correct word to complete each sentence.',
      keyAt([
        ['I usually ____ the bus to school at 7.30.', ['catch', 'go', 'drive'], 'A', 'Unit 1: catch the bus = bắt xe buýt. Không nói "go the bus" hay "drive the bus" (trừ khi là tài xế).'],
        ['On Friday nights I often ____ up late and watch films.', ['get', 'stay', 'wash'], 'B', 'Unit 1: stay up late = thức khuya. get up = thức dậy.'],
        ['We keep the car in the ____ next to the house.', ['attic', 'garage', 'hall'], 'B', 'Unit 2: garage = nhà để xe. attic = gác mái, hall = sảnh/hành lang.'],
        ['Please put the milk back in the ____ so it stays cold.', ['oven', 'fridge', 'sink'], 'B', 'Unit 2: fridge = tủ lạnh (giữ lạnh). oven = lò nướng, sink = bồn rửa.'],
        ['My brother ____ judo every Wednesday.', ['plays', 'goes', 'does'], 'C', 'Unit 3: do + môn võ / môn cá nhân không dùng bóng (do judo, do yoga).'],
        ['Do you want to ____ cycling with us on Sunday?', ['go', 'play', 'do'], 'A', 'Unit 3: go + V-ing cho hoạt động di chuyển (go cycling, go hiking).'],
        ['Our team didn\'t ____ the match – we lost 3–1.', ['win', 'beat', 'score'], 'A', 'Unit 3: win a match = thắng trận; beat + đối thủ (beat the other team); score a goal = ghi bàn.'],
        ['Two or three days in a big city like Paris is called a city ____.', ['break', 'tour', 'way'], 'A', 'Unit 4: city break = kỳ nghỉ ngắn ở thành phố.'],
        ['____ the onions into small pieces, then fry them.', ['Boil', 'Chop', 'Bake'], 'B', 'Unit 5: chop = thái/băm nhỏ ("into small pieces"). boil = luộc, bake = nướng lò.'],
        ['Rice, bread and pasta are full of ____.', ['carbohydrates', 'recipes', 'souvenirs'], 'A', 'Unit 5: carbohydrates = tinh bột (nhóm thực phẩm của gạo, bánh mì, mì).'],
      ], 'CABCBAACBC'), G),
    mcq('Grammar: Questions 51–60',
      'Choose the correct answer, A, B or C.',
      keyAt([
        ['My sister ____ in a bank in the city centre.', ['work', 'works', 'working'], 'B', 'Hiện tại đơn, chủ ngữ ngôi 3 số ít (my sister) → động từ thêm -s: works.'],
        ['____ your brother like football?', ['Do', 'Does', 'Is'], 'B', 'Câu hỏi hiện tại đơn với he/she/it (your brother) → Does + S + V nguyên mẫu.'],
        ['I ____ late for school.', ['am never', 'never am', 'never'], 'A', 'Trạng từ tần suất đứng SAU động từ "be": I am never late. (Đứng trước động từ thường: I never walk.)'],
        ['Sorry, I can\'t talk now. We ____ dinner.', ['have', 'are having', 'has'], 'B', '"now" → hành động đang diễn ra → hiện tại tiếp diễn: are having.'],
        ['Where ____ your parents from?', ['is', 'do', 'are'], 'C', 'Động từ be với chủ ngữ số nhiều (your parents) → are. Câu hỏi: Where + be + S + from?'],
        ['Last summer we ____ to Spain for two weeks.', ['go', 'went', 'goes'], 'B', '"Last summer" → quá khứ đơn; go → went (bất quy tắc).'],
        ['____ you enjoy your holiday last year?', ['Do', 'Were', 'Did'], 'C', 'Câu hỏi quá khứ đơn với động từ thường: Did + S + V nguyên mẫu (enjoy).'],
        ['There isn\'t ____ milk in the fridge.', ['any', 'some', 'many'], 'A', 'Câu phủ định → any. milk không đếm được nên không dùng many.'],
        ['How ____ apples do we need for the cake?', ['much', 'many', 'any'], 'B', 'apples là danh từ đếm được số nhiều → How many.'],
        ['I\'d like ____ egg and some toast, please.', ['a', 'an', 'some'], 'B', 'egg bắt đầu bằng nguyên âm /e/ → an egg.'],
      ], 'CAACBBABCA'), G),
    gap('Grammar: Questions 61–70',
      'Write the correct form of the verb in brackets. Some answers need more than one word.',
      [
        ['Tom ____ (not / like) getting up early.', "doesn't like|does not like|doesnt like", 'Hiện tại đơn phủ định, ngôi 3 số ít: doesn\'t + V nguyên mẫu → doesn\'t like.'],
        ['Look! The children ____ (play) in the garden.', "are playing|'re playing", '"Look!" → đang diễn ra → hiện tại tiếp diễn: are playing.'],
        ['My mum always ____ (watch) the news after dinner.', 'watches', 'Thói quen (always) + ngôi 3 số ít; động từ tận cùng -ch thêm -es → watches.'],
        ['Yesterday I ____ (buy) a new pair of trainers.', 'bought', '"Yesterday" → quá khứ đơn; buy → bought (bất quy tắc).'],
        ['We ____ (not / go) out last night because it was very cold.', "didn't go|did not go|didnt go", 'Quá khứ đơn phủ định: didn\'t + V nguyên mẫu → didn\'t go.'],
        ['____ (she / study) English every day?', 'Does she study', 'Câu hỏi hiện tại đơn, ngôi 3 số ít: Does + she + V nguyên mẫu → Does she study.'],
        ['In 2020, my family ____ (move) to a bigger flat.', 'moved', '"In 2020" → quá khứ đơn; động từ có quy tắc: move → moved.'],
        ['I can\'t answer the phone – I ____ (cook) dinner.', "am cooking|'m cooking|m cooking", 'Đang làm ngay lúc nói → hiện tại tiếp diễn: am cooking / \'m cooking.'],
        ['They ____ (have) a great time at the beach last weekend.', 'had', '"last weekend" → quá khứ đơn; have → had.'],
        ['There ____ (be) some cheese in the fridge, but there aren\'t any eggs.', 'is', 'cheese không đếm được → There is some cheese.'],
      ], { ...G, exactMatch: true }),

    // ── WRITING ──────────────────────────────────────────────────────
    write('Writing: Email about your last holiday',
      'You recently came back from a holiday. Write an email to your English friend, Sam. In your email:\n• say where you went and who you went with\n• describe what you did there\n• tell Sam about the food you tried\n• say if you want to go there again, and why / why not.\nWrite 80–120 words. Start "Hi Sam," and finish with an ending like "Write soon,".',
      {
        minWords: 80, maxWords: 120,
        checklist: [
          'Có lời chào "Hi Sam," và lời kết thân mật (Write soon / See you soon / Best wishes) + tên',
          'Trả lời đủ 4 ý: đi đâu, với ai · đã làm gì · món ăn đã thử · có muốn quay lại không, vì sao',
          'Dùng thì quá khứ đơn đúng cho chuyến đi đã xong (went, visited, tried, ate, was/were…)',
          'Có từ nối và lý do: first, then, after that, finally, because, so, as',
          'Dùng từ vựng Unit 4–5 về kỳ nghỉ và đồ ăn (city break, beach holiday, local attractions, delicious, spicy, traditional…)',
          'Viết hoa và dấu câu đúng; độ dài 80–120 từ',
        ],
        targetStructures: ['Past simple (went, visited, tried, ate)', 'because / so / as', 'Sequencing words (first, then, after that, finally)', 'Informal email opening and closing'],
        targetVocab: ['beach holiday', 'city break', 'local attractions', 'traditional food', 'delicious', 'spicy', 'souvenir', 'take photos'],
        mustUse: 3,
        commonErrors: [
          'Dùng hiện tại thay cho quá khứ ("I go to Da Nang last summer")',
          'Sai quá khứ bất quy tắc ("eated", "buyed", "goed")',
          'Thiếu lời chào/lời kết của email',
          'Câu quá dài không có dấu chấm, thiếu từ nối',
        ],
        sampleAnswer: "Hi Sam,\n\nI'm back from my holiday! Last month I went to Da Nang with my family. We stayed in a small hotel near the beach.\n\nFirst, we swam in the sea every morning. Then we visited some local attractions, like the Marble Mountains, and I took lots of photos. On the last day we went shopping and I bought a souvenir for you.\n\nThe food was delicious. I tried Quang noodles, a traditional dish with pork and shrimp. It was a bit spicy, but I loved it.\n\nI really want to go there again because the people were very friendly and the beach was beautiful.\n\nWrite soon,\nLinh",
      },
      { examPart: 'writing', points: 30 }),
  ],
};
