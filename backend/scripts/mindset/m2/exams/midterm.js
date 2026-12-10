// Mindset for IELTS 2 — MIDTERM TEST (Unit 1–4), 80 minutes.
// Original test written for the course (the book has no progress tests):
// every text, audio script and item below is new, built from the
// vocabulary, grammar and exam skills of Units 1–4 (the man-made
// environment, leisure and recreation, the news and media, travel and
// transport · present simple / continuous, past simple / continuous, the
// passive, present perfect simple / continuous vs past simple · sentence
// completion, multiple choice, matching headings, matching information,
// Section 1 notes + MCQ with distractors, Section 3 MCQ + matching).
//
// Book 2 is a Reading & Listening book on the site (no writing / speaking
// lessons), so — like Mindset 1 — the test has NO Writing part. 8 units →
// midterm = Unit 1–4 (after Unit 4), final = Unit 5–8.
//
// Same DSL as m1/exams/midterm.js — buildMindset.js → module M2-MID with
// one lesson M2-MID-L1 (/app/mindset-exam?lesson=M2-MID-L1); audio via
// examAudio.js m2 midterm → data/mindset2/audio/<file>. Exercise codes =
// position: once students have taken the test, only append.
'use strict';

const { mcq, gap, passage } = require('../../dsl');

const ABCDEFG = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];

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
const TOWER = `**The Village in the Sky**

When the architect Lena Hartmann presented her design for a 32-storey residential tower in the port city of Kerrow, many people laughed. The building she proposed would have more than 900 trees growing on its balconies, a vegetable garden on every tenth floor and a 'village square' halfway up, with a café, a small library and a playground. 'Critics called it a skyscraper for hobbits,' she remembers. 'They said the trees would fall off in the first storm.' Six years later, the Linden Tower is one of the most desirable addresses in the city, and more than 2,000 people are on the waiting list for its 240 flats.

Hartmann's aim was to bring the advantages of village life into the city. 'In a normal tower block, you can share a lift with your neighbours for twenty years and never learn their names,' she says. In the Linden Tower, residents are encouraged to interact. Each garden floor is looked after by volunteers from the floors around it, and the vegetables they grow are shared out at a market which is held in the village square every Saturday morning.

The trees are more than decoration. Engineers have calculated that together they absorb around 30 tonnes of carbon dioxide a year, and in summer they keep the flats up to four degrees cooler than those in neighbouring buildings, which reduces the need for air conditioning. They also provide a habitat for birds and insects: a recent survey recorded 26 species of bird living on the tower, compared with just five in the surrounding streets.

Keeping the trees alive at such a height was the biggest technical challenge. Each one grows in a deep concrete container, and the largest are fixed to the building with steel cables, so that strong winds cannot blow them over. Rainwater is collected on the roof and pumped down to the balconies through an automatic watering system. Twice a year, a team of specialist gardeners, known locally as the 'flying gardeners', is lowered down the outside of the building on ropes to cut back the branches.

Living in the tower is not cheap. Rents are about 20 per cent higher than for similar flats elsewhere in Kerrow, partly because of the cost of maintenance, which is shared by all the residents. Some critics argue that 'green' buildings like this are becoming a luxury for the wealthy, and Hartmann accepts that this is a fair point. Her next project, which is now being built on the edge of the city, uses the same ideas on a smaller scale, and a third of its flats will be reserved for key workers, such as nurses and teachers, at a lower rent.

For the residents, the attraction is clear. 'I grew up on a farm, and when I moved to the city, I really missed nature,' says Tomas Brenner, who has lived on the eighteenth floor since the tower opened. 'Now I wake up to birdsong, and I know everyone on my floor. It's the opposite of what I expected from city life.'`;

const SLOW = `**The Rise of Slow Travel**

**A**  For most of the last fifty years, the aim of a holiday was to get as far as possible as quickly as possible. Cheap flights meant that a weekend in a city two thousand kilometres away often cost less than a train ticket to the next town. Recently, however, a growing number of travellers have been choosing to do the opposite. 'Slow travel', as it is known, means fewer destinations, longer stays and, very often, journeys by train, bus, bicycle or even on foot.

**B**  Concern about the environment is one reason for the change. Travellers are increasingly aware that flying is one of the most polluting ways to get from one place to another, and a survey carried out by one European rail company found that 40 per cent of its international passengers had chosen the train mainly for environmental reasons.

**C**  For many slow travellers, though, the journey itself has become part of the holiday. Mark Ellis, a teacher from Manchester, travelled to Istanbul by train last summer. The trip took four days. 'On a plane, you look at a screen for three hours and arrive exhausted,' he says. 'On the train, I watched the landscape change from flat green fields to snowy mountains, and I had dinner with fellow passengers from six different countries. Two of them are now close friends.'

**D**  Staying longer in one place also changes the way people experience a destination. Instead of rushing between famous sights, slow travellers rent a flat, shop in local markets and get to know the neighbourhood. Many take short courses in cooking, painting or the local language. 'You get a real feel for the place,' says the travel writer Anna Kovac. 'After two weeks, the man in the bakery knows your name. You stop being a tourist and start being a temporary local.'

**E**  The trend has been good news for some businesses. Night train services, which had almost disappeared in Europe by the 2010s, have been brought back on several routes, and some of them are fully booked months in advance. Small towns that were ignored by tour groups have also benefited, because slow travellers tend to stay outside the big cities, where accommodation is cheaper and quieter.

**F**  Slow travel has its problems, however. Train tickets are often more expensive than flights, especially if they are booked late, and long journeys require more holiday time than many workers have. Delays and cancellations can also turn a relaxing journey into a stressful one. 'Slow travel is wonderful if you have the time and the money,' says Kovac. 'Many families simply don't.'

**G**  Nevertheless, the travel industry expects the trend to continue. Several governments are investing in faster international rail connections, and a number of companies now give their employees extra days of holiday if they travel by train instead of flying. For a growing number of people, it seems, the old saying is true: it is not the destination that matters, but the journey.`;

const P1 = passage(TOWER, { caption: 'Reading Passage 1' });
const P2 = passage(SLOW, { caption: 'Reading Passage 2' });

// ── Listening scripts (Gemini TTS, 2 voices max per recording) ─────────
const S1 = [
  ['Tom', 'Good morning, Harbourside Lettings, Tom speaking.'],
  ['Priya', "Hi. I'm calling about the two-bedroom flat on your website, the one on Kestrel Road."],
  ['Tom', "Ah yes, number 27 Kestrel Road. That's K - E - S - T - R - E - L. It only came on the market yesterday, so you're lucky. Is it for yourself?"],
  ['Priya', "For me and a friend. We're both starting new jobs in the city in September."],
  ['Tom', "Well, it's very well connected. The bus stop is right outside, and the station is about ten minutes' walk away."],
  ['Priya', 'Great. The website says the rent is nine hundred and twenty-five pounds a month. Is that right?'],
  ['Tom', "Actually, that's a mistake on the website. Nine hundred and twenty-five is the price of the larger flat upstairs. This one is eight hundred and seventy-five."],
  ['Priya', 'Even better. Can you tell me a bit about the rooms?'],
  ['Tom', "Sure. Both bedrooms are doubles, and the main bedroom has an en-suite bathroom. The kitchen is fully fitted, with a new cooker and a new fridge, although there's no dishwasher, I'm afraid. And the living room is quite spacious. It's about twenty-three square metres."],
  ['Priya', 'Twenty-three. Is the flat furnished?'],
  ['Tom', "Partly. The beds and the wardrobes are staying, but the owner is taking the sofa and the dining table with her."],
  ['Priya', 'OK. And when would it be available?'],
  ['Tom', "The current tenants are leaving at the end of July. Then it's being cleaned and painted, so you could move in from the fifteenth of August."],
  ['Priya', 'The fifteenth. That would be perfect. Could we arrange a viewing?'],
  ['Tom', 'Of course. Can I take your name first?'],
  ['Priya', "It's Priya Desai. That's D - E - S - A - I."],
  ['Tom', 'Thank you. I can do Saturday morning at ten, or Monday evening at six.'],
  ['Priya', 'My friend works on Saturdays, so Monday evening would be better.'],
  ['Tom', "Monday at six, then. Is there anything else you'd like to know?"],
  ['Priya', 'Yes. My friend has a car. Is there anywhere to park?'],
  ['Tom', "There's no driveway, unfortunately, and you can't use the station car park overnight. But residents can park on the street if they buy a permit from the council. It costs sixty pounds a year."],
  ['Priya', 'That sounds fine. And are any bills included in the rent?'],
  ['Tom', "Water is included, but you'd pay for the electricity and the internet yourselves."],
  ['Priya', 'OK. Thanks very much. See you on Monday.'],
  ['Tom', 'See you then. Goodbye.'],
];

const S2 = [
  ['Jack', 'So, Mei, we need to decide what our transport project is actually going to focus on. Dr Collins wants a plan by Friday.'],
  ['Mei', "Right. I know we talked about bus fares, but I think that's too narrow. What about looking at the town centre as a whole? The high volume of traffic there is the real problem."],
  ['Jack', "I agree. But the thing people really complain about isn't the traffic jams. It's the air quality. Pollution levels on Market Street were above the safe limit on forty days last year."],
  ['Mei', "Forty days? That's worse than I thought. OK, so air quality in the centre is our main focus."],
  ['Jack', 'Where should we get our data from? The town council published a survey last year.'],
  ['Mei', "I had a look at it, and to be honest, I wasn't impressed. It's quite recent, and the questions were fine, but most of the people they asked were drivers. It doesn't really tell us what pedestrians or cyclists think."],
  ['Jack', "So we'd better do our own survey as well. Where should we do it? The shopping centre?"],
  ['Mei', "That's private property, so we'd need permission. And the library is very quiet on weekdays. I think the bus station is the best place. We'd meet lots of people who don't drive."],
  ['Jack', 'Good idea. Now, Dr Collins said we should look at several possible solutions and point out the disadvantages of each one.'],
  ['Mei', "OK. Let's start with a pedestrian zone on Market Street. I think the shops would actually benefit, because people spend more time in streets without cars."],
  ['Jack', "True, but deliveries would be a problem. Lorries would have to come very early in the morning, and the people who live above the shops wouldn't be happy about the noise."],
  ['Mei', 'What about a park and ride scheme? People leave their cars outside town and take a bus in.'],
  ['Jack', "It works well in other towns. But the initial cost is huge. You have to buy the land for the car park, and the council says it hasn't got the money."],
  ['Mei', 'Then there was the idea of a one-way system around the centre.'],
  ['Jack', "That's cheap, because you only need new signs. But research shows that drivers tend to go faster on one-way roads, so the accident rate could go up."],
  ['Mei', "And a bypass? Most of the lorries don't even need to come through the centre. They're going to the factories on the other side of town."],
  ['Jack', "A bypass would take them away from the centre, definitely. But it would have to go through Elm Park, which is the only green space we've got, and it's really popular. People would protest."],
  ['Mei', 'And finally, what about making the buses free?'],
  ['Jack', "Some cities have tried that. The trouble is that it mainly attracts people who used to walk or cycle. Drivers carry on driving, so the number of cars hardly falls."],
  ['Mei', 'Interesting. So which solution do we recommend?'],
  ['Jack', 'I like the pedestrian zone.'],
  ['Mei', "Me too, but on its own it won't solve the problem. Why don't we suggest a pedestrian zone together with better bus services?"],
  ['Jack', "Fine, let's do that. And for the presentation, shall we use lots of statistics?"],
  ['Mei', "Some, but Dr Collins said last time that our slides had too many numbers on them. Let's use maps and photos this time instead."],
  ['Jack', "OK. I'll start on the survey questions tonight."],
];

const HEADINGS = [
  'Living like a local',
  'The end of cheap flights',
  'Not an option for everyone',
  'Enjoying the journey itself',
  'The dangers of travelling alone',
  'A choice based on the environment',
  'Good news for trains and small towns',
  'Learning a language before you go',
];

const DRAWBACKS = [
  'It would damage a popular green space.',
  'It would cost a lot at the start.',
  'Drivers might travel more quickly.',
  'It would not change the habits of drivers.',
  'It would cause noise problems for residents.',
  'It would take too long to build.',
  'Shop owners would lose customers.',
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
    'Listening 20 câu (Section 1 + Section 3) · Reading 20 câu (2 bài đọc) · Từ vựng & Ngữ pháp 30 câu',
  ],
  parts: [
    { key: 'listening', title: 'Listening', icon: '🎧', minutes: 25,
      intro: 'Two recordings (Section 1 and Section 3), 20 questions. You can play each recording TWICE. Read the questions first, then answer while you listen.' },
    { key: 'reading', title: 'Reading', icon: '📖', minutes: 35,
      intro: 'Two passages, 20 questions. Read the passage on the left and answer the questions on the right. Check the word limit in each set of questions.' },
    { key: 'language', title: 'Vocabulary & Grammar', icon: '🧩', minutes: 20,
      intro: '30 questions on the vocabulary and grammar of Units 1–4.' },
  ],
  audio: [
    { key: 'S1', file: 'M2_MID_S1.mp3', title: 'Section 1 — Renting a flat (Questions 1–10)',
      voices: { Tom: 'Orus', Priya: 'Kore' }, tempo: 0.92, script: S1,
      style: 'Read this phone conversation for an IELTS Listening Section 1 practice test for B1+ learners. Speak naturally and clearly at a normal pace, with short pauses between turns. Spell letters one by one, clearly.' },
    { key: 'S2', file: 'M2_MID_S2.mp3', title: 'Section 3 — A student transport project (Questions 11–20)',
      voices: { Jack: 'Puck', Mei: 'Leda' }, tempo: 0.92, script: S2,
      style: 'Read this conversation between two university students for an IELTS Listening Section 3 practice test for B1+ learners. Speak naturally, like two friends discussing a project, clearly and at a normal pace, with short pauses between turns.' },
  ],

  ex: [
    // ── LISTENING ── Section 1 ───────────────────────────────────────
    gap('Listening — Section 1: Questions 1–6',
      'Complete the notes. Write ONE WORD AND/OR A NUMBER for each answer.',
      [
        ['Address: 27 ____ Road', 'Kestrel', 'Tom đánh vần "K - E - S - T - R - E - L" → Kestrel (Unit 1: nghe đánh vần địa chỉ).'],
        ['Rent: £____ per month', '875', '£925 là giá căn lớn ở tầng trên ("a mistake on the website" — bẫy) → "This one is eight hundred and seventy-five."'],
        ['The main bedroom has an ____ bathroom.', 'en-suite|ensuite|en suite', '"the main bedroom has an en-suite bathroom" (Unit 1: en-suite bathroom = phòng tắm riêng trong phòng ngủ).'],
        ['Living room: about ____ square metres', '23|twenty-three', '"It\'s about twenty-three square metres."'],
        ['Available from: ____ August', '15|15th|fifteenth', 'Người thuê cũ đi cuối tháng 7 (bẫy), sau đó dọn và sơn lại → "you could move in from the fifteenth of August".'],
        ['Name: Priya ____', 'Desai', 'Đánh vần "D - E - S - A - I" → Desai.'],
      ], { ...L, examAudio: 'S1', exactMatch: true }),
    mcq('Listening — Section 1: Questions 7–10',
      'Choose the correct letter, A, B or C.',
      [
        ['What does Tom say about the kitchen?', ['It has a new dishwasher.', 'It has a new cooker and fridge.', 'It needs to be painted.'], 'B',
          '"fully fitted, with a new cooker and a new fridge, although there\'s no dishwasher". Việc sơn lại là cả căn hộ sau khi người thuê cũ đi, không riêng bếp.'],
        ['Which furniture will stay in the flat?', ['the sofa', 'the dining table', 'the beds'], 'C',
          '"The beds and the wardrobes are staying, but the owner is taking the sofa and the dining table".'],
        ["Where can Priya's friend park?", ['on the street, with a permit', 'on the driveway', 'in the station car park'], 'A',
          '"There\'s no driveway… you can\'t use the station car park overnight. But residents can park on the street if they buy a permit".'],
        ['Which bill is included in the rent?', ['water', 'electricity', 'the internet'], 'A',
          '"Water is included, but you\'d pay for the electricity and the internet yourselves."'],
      ], { ...L, examAudio: 'S1' }),

    // ── LISTENING ── Section 3 ───────────────────────────────────────
    mcq('Listening — Section 3: Questions 11–15',
      'Choose the correct letter, A, B or C.',
      [
        ['What will be the main focus of the students\' project?', ['bus fares', 'air quality', 'traffic jams'], 'B',
          'Bus fares "too narrow"; điều người dân phàn nàn "isn\'t the traffic jams. It\'s the air quality" → "air quality in the centre is our main focus".'],
        ["What is Mei's opinion of the council's survey?", ['It was carried out too long ago to be useful.', 'It did not include enough different groups of people.', 'Many of its questions were unclear or badly written.'], 'B',
          '"It\'s quite recent, and the questions were fine" (loại A, C), "but most of the people they asked were drivers" → thiếu người đi bộ, đi xe đạp.'],
        ['Where will the students carry out their own survey?', ['at the bus station', 'at the shopping centre', 'at the library'], 'A',
          'Trung tâm mua sắm là tài sản tư (cần xin phép), thư viện vắng vào ngày thường → "the bus station is the best place".'],
        ['What will the students use most in their presentation?', ['statistics', 'video interviews', 'maps and photos'], 'C',
          'Lần trước thầy chê "too many numbers" → "Let\'s use maps and photos this time instead."'],
        ['What do the students decide to recommend?', ['a pedestrian zone on its own', 'a bypass for lorries around the town', 'a pedestrian zone and better buses'], 'C',
          '"on its own it won\'t solve the problem… a pedestrian zone together with better bus services" → không phải "only".'],
      ], { ...L, examAudio: 'S2' }),
    mcq('Listening — Section 3: Questions 16–20',
      'What disadvantage do the students mention for each solution? Choose FIVE answers from the list (A–G). There are two letters you do not need.',
      [
        ['a pedestrian zone', DRAWBACKS, 'E', '"Lorries would have to come very early… the people who live above the shops wouldn\'t be happy about the noise." Mei nói các cửa hàng còn có lợi → không phải G.'],
        ['a park and ride scheme', DRAWBACKS, 'B', '"the initial cost is huge. You have to buy the land" (Unit 4: initial cost = chi phí ban đầu).'],
        ['a one-way system', DRAWBACKS, 'C', '"drivers tend to go faster on one-way roads, so the accident rate could go up".'],
        ['a bypass', DRAWBACKS, 'A', '"it would have to go through Elm Park, which is the only green space… and it\'s really popular".'],
        ['free buses', DRAWBACKS, 'D', '"it mainly attracts people who used to walk or cycle. Drivers carry on driving" → không thay đổi thói quen của người lái xe.'],
      ], { ...L, examAudio: 'S2' }),

    // ── READING ── Passage 1 ─────────────────────────────────────────
    gap('Reading Passage 1: Questions 21–26',
      'Complete the sentences. Write NO MORE THAN TWO WORDS AND/OR A NUMBER from the passage for each answer.',
      [
        ["Halfway up the tower, there is a 'village ____' with a café, a library and a playground.", 'square', 'Đoạn 1: "a \'village square\' halfway up, with a café, a small library and a playground".'],
        ['More than ____ people are waiting to rent a flat in the Linden Tower.', '2,000|2000|two thousand', 'Đoạn 1: "more than 2,000 people are on the waiting list for its 240 flats". 240 là số căn hộ (bẫy).'],
        ['The vegetables grown on the garden floors are shared out at a weekly ____.', 'market', 'Đoạn 2: "shared out at a market which is held in the village square every Saturday morning" (every Saturday = weekly).'],
        ['Because the trees keep the flats cooler, residents need less ____.', 'air conditioning', 'Đoạn 3: "which reduces the need for air conditioning" (reduces the need = need less).'],
        ['The biggest trees are held in place with steel ____.', 'cables', 'Đoạn 4: "the largest are fixed to the building with steel cables" (fixed = held in place).'],
        ["The 'flying gardeners' cut back the branches ____ a year.", 'twice|two times', 'Đoạn 4: "Twice a year, a team of specialist gardeners… to cut back the branches".'],
      ], { ...R, stimulus: P1, exactMatch: true }),
    mcq('Reading Passage 1: Questions 27–30',
      'Choose the correct letter, A, B, C or D.',
      place([
        ['What did critics say when Hartmann first presented her design?', ['The trees would not survive bad weather.', 'The building would be too expensive.', 'The tower was too small for the city.', 'The tower would block views of the port.'], 'A',
          'Đoạn 1: "They said the trees would fall off in the first storm." (storm = bad weather). Các ý kia không được nhắc đến.'],
        ["What was Hartmann's main aim?", ['to help neighbours get to know each other', 'to grow food for the whole city', 'to build the tallest tower in Kerrow', 'to make flats in the centre cheaper'], 'A',
          'Đoạn 2: "to bring the advantages of village life into the city… residents are encouraged to interact" — đối lập với nhà cao tầng thường nơi hàng xóm "never learn their names".'],
        ['What did the survey of birds show?', ['More kinds of birds live on the tower than in the streets nearby.', 'The birds have damaged some of the trees.', 'The number of birds has fallen since the tower opened.', 'Most of the birds only stay in summer.'], 'A',
          'Đoạn 3: "26 species of bird living on the tower, compared with just five in the surrounding streets" (species = kinds).'],
        ["How is Hartmann's next project different from the Linden Tower?", ['Some flats will be cheaper for certain workers.', 'It will be a taller building than the Linden Tower.', 'It will not have any trees on its balconies.', 'It is being built right in the centre of the city.'], 'A',
          'Đoạn 5: "a third of its flats will be reserved for key workers… at a lower rent". Dự án mới nhỏ hơn ("on a smaller scale") và ở rìa thành phố ("on the edge of the city").'],
      ], 'CABD'), { ...R, stimulus: P1 }),

    // ── READING ── Passage 2 ─────────────────────────────────────────
    mcq('Reading Passage 2: Questions 31–35',
      'Reading Passage 2 has seven paragraphs, A–G. Choose the correct heading for paragraphs B–F from the list of headings (A–H). There are three headings you do not need.',
      [
        ['Paragraph B', HEADINGS, 'F', 'B: "Concern about the environment is one reason… chosen the train mainly for environmental reasons".'],
        ['Paragraph C', HEADINGS, 'D', 'C: "the journey itself has become part of the holiday" — ví dụ chuyến tàu 4 ngày đến Istanbul.'],
        ['Paragraph D', HEADINGS, 'A', 'D: thuê nhà, đi chợ địa phương… "You stop being a tourist and start being a temporary local." Khóa học ngôn ngữ là học TẠI nơi đến, không phải "before you go" (heading thừa).'],
        ['Paragraph E', HEADINGS, 'G', 'E: tàu đêm được khôi phục ("brought back") và các thị trấn nhỏ "have also benefited".'],
        ['Paragraph F', HEADINGS, 'C', 'F: vé tàu đắt, cần nhiều ngày nghỉ → "Many families simply don\'t [have the time and the money]."'],
      ], { ...R, stimulus: P2 }),
    mcq('Reading Passage 2: Questions 36–40',
      'Which paragraph, A–G, contains the following information? You may use any letter more than once.',
      [
        ['an example of employers rewarding staff who choose not to fly', ABCDEFG, 'G', 'G: "companies now give their employees extra days of holiday if they travel by train instead of flying".'],
        ['a comparison between the price of a flight and a train ticket in the past', ABCDEFG, 'A', 'A: "a weekend in a city two thousand kilometres away often cost less than a train ticket to the next town".'],
        ['a reference to a service that returned after nearly disappearing', ABCDEFG, 'E', 'E: "Night train services, which had almost disappeared… have been brought back".'],
        ['the results of a survey of rail passengers', ABCDEFG, 'B', 'B: "a survey carried out by one European rail company found that 40 per cent of its international passengers…".'],
        ['a description of how the scenery changed during a journey', ABCDEFG, 'C', 'C: "I watched the landscape change from flat green fields to snowy mountains" (landscape = scenery).'],
      ], { ...R, stimulus: P2 }),

    // ── VOCABULARY & GRAMMAR ─────────────────────────────────────────
    mcq('Vocabulary: Questions 41–50',
      'Choose the correct word to complete each sentence.',
      place([
        ['The house has been completely ____: it has a new kitchen, new windows and central heating.', ['modernised', 'inherited', 'accommodated'], 'A', 'Unit 1: modernised = được hiện đại hóa, cải tạo mới. inherit = thừa kế.'],
        ['The flat is well ____: there is a bus stop outside and the station is five minutes away.', ['connected', 'kept', 'equipped'], 'A', 'Unit 1: well connected = giao thông thuận tiện. well kept = được giữ gìn tốt (không nói về xe buýt).'],
        ['They put in an ____ on the house, but the owner wanted more money.', ['offer', 'deposit', 'estimate'], 'A', 'Unit 1: put in an offer = trả giá, đề nghị mua.'],
        ['Serena made her professional ____ at the age of fourteen.', ['debut', 'origin', 'upbringing'], 'A', 'Unit 2: make one\'s debut = ra mắt, thi đấu lần đầu.'],
        ['After the fight, the player was ____ negatively by the media.', ['portrayed', 'boasted', 'imposed'], 'A', 'Unit 2: be portrayed negatively by the media = bị truyền thông khắc họa xấu.'],
        ['Most young people now ____ the news on their phones rather than in newspapers.', ['access', 'attend', 'reach'], 'A', 'Unit 3: access the news = tiếp cận, đọc tin tức.'],
        ['I always check several sources, because the ____ of some news websites is low.', ['reliability', 'convenience', 'coverage'], 'A', 'Unit 3: reliability = độ tin cậy (lý do phải kiểm tra nhiều nguồn).'],
        ['We were stuck in a traffic ____ on the motorway for two hours.', ['jam', 'crowd', 'line'], 'A', 'Unit 4: traffic jam = kẹt xe.'],
        ['The council plans to turn the old market into a ____ zone, so cars will not be allowed.', ['pedestrian', 'residential', 'passenger'], 'A', 'Unit 4: pedestrian zone = khu dành cho người đi bộ.'],
        ['The view from the top of the mountain was absolutely ____.', ['breathtaking', 'approximate', 'polite'], 'A', 'Unit 4: breathtaking views = cảnh đẹp ngoạn mục.'],
      ], 'BCABACCBAB'), G),
    mcq('Grammar: Questions 51–60',
      'Choose the correct answer, A, B or C.',
      place([
        ['Please be quiet! The baby ____.', ['is sleeping', 'sleeps', 'slept'], 'A', 'Việc đang xảy ra ngay lúc nói → hiện tại tiếp diễn: is sleeping.'],
        ['This bag ____ to my sister.', ['belongs', 'is belonging', 'belonging'], 'A', '"belong" là động từ trạng thái (stative) → không dùng tiếp diễn: belongs.'],
        ['While I ____ home, it started to rain.', ['was walking', 'walked', 'am walking'], 'A', 'Hành động đang diễn ra (quá khứ tiếp diễn) thì một hành động ngắn xen vào (quá khứ đơn): While I was walking…, it started….'],
        ['She ____ her leg while she was skiing in Austria.', ['broke', 'was breaking', 'has broken'], 'A', 'Hành động ngắn, xen vào hành động đang diễn ra trong quá khứ → quá khứ đơn: broke.'],
        ['English ____ in many countries around the world.', ['is spoken', 'speaks', 'is speaking'], 'A', 'Câu bị động thì hiện tại đơn (sự thật chung): is spoken.'],
        ['The bridge ____ in 1932.', ['was built', 'built', 'has built'], 'A', 'Bị động quá khứ đơn (năm cụ thể trong quá khứ): was built.'],
        ['The main road ____ at the moment, so we have to use the bypass.', ['is being repaired', 'is repairing', 'repairs'], 'A', '"at the moment" + con đường không tự sửa → bị động hiện tại tiếp diễn: is being repaired.'],
        ['Three new schools ____ in our town since 2020.', ['have been built', 'were built', 'have built'], 'A', '"since 2020" → hiện tại hoàn thành; trường học "được xây" → bị động: have been built.'],
        ['I ____ for the bus for forty minutes, and it still hasn\'t come!', ['have been waiting', 'waited', 'am waiting'], 'A', 'Hành động bắt đầu trong quá khứ, kéo dài đến bây giờ, nhấn mạnh quá trình ("for forty minutes… still") → hiện tại hoàn thành tiếp diễn.'],
        ['We ____ to Spain three times, and we\'re going again next year.', ['have been', 'have been going', 'were going'], 'A', 'Số lần trải nghiệm tính đến hiện tại ("three times") → hiện tại hoàn thành đơn: have been.'],
      ], 'ACBBCABACB'), G),
    gap('Grammar: Questions 61–70',
      'Complete each sentence with the correct form of the word(s) in brackets. Some answers need more than one word.',
      [
        ['My brother usually works in London, but this month he ____ (work) in Paris.', "is working|'s working|s working", '"this month" = tình huống tạm thời ở hiện tại → hiện tại tiếp diễn: is working.'],
        ['How often ____ (you / check) the news?', 'do you check', 'Hỏi về thói quen (How often) → hiện tại đơn: do you check.'],
        ['I ____ (watch) the match when the lights went out.', 'was watching', 'Đang xem (quá khứ tiếp diễn) thì mất điện (quá khứ đơn) → was watching.'],
        ['The museum ____ (visit) by over a million people every year.', 'is visited', 'Bị động hiện tại đơn ("every year") → is visited.'],
        ['The thief ____ (catch) by the police yesterday.', 'was caught', 'Bị động quá khứ đơn ("yesterday"), catch → caught: was caught.'],
        ['A new motorway ____ (build) right now, so expect delays.', 'is being built', 'Bị động hiện tại tiếp diễn ("right now") → is being built.'],
        ['She ____ (learn) Spanish for two years, and she can already have a conversation.', "has been learning|'s been learning|s been learning|has learned|has learnt|'s learned|'s learnt", 'Bắt đầu 2 năm trước, vẫn đang học → hiện tại hoàn thành tiếp diễn (has been learning); hiện tại hoàn thành đơn cũng chấp nhận.'],
        ['Have you ever ____ (be) to Japan?', 'been', 'Hiện tại hoàn thành hỏi trải nghiệm: Have you ever been…? (V3 của be = been).'],
        ['Where ____ (you / go) on holiday last summer?', 'did you go', '"last summer" = thời điểm xác định trong quá khứ → quá khứ đơn: did you go.'],
        ['The exam results ____ (just / publish). Have a look online!', "have just been published|'ve just been published|ve just been published", 'Vừa mới xảy ra (just) → hiện tại hoàn thành; kết quả "được công bố" → bị động: have just been published.'],
      ], { ...G, exactMatch: true }),
  ],
};
