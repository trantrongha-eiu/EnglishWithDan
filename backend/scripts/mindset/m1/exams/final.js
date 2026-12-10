// Mindset for IELTS 1 — FINAL TEST (Unit 5–8), 80 minutes.
// Original test written for the course (the book has no progress tests):
// every text, audio script and item below is new, built from the
// vocabulary, grammar and exam skills of Units 5–8 (consumerism, leisure
// time and sport, fame and the media, the natural world · will / going to,
// comparatives (-er / more / not as … as), the first conditional, modals of
// possibility and ability · matching headings, True / False / Not Given,
// summary completion, sentence endings, Section 1 notes + MCQ with
// distractors, Section 2 flow-chart completion + MCQ).
//
// Same layout as midterm.js: Reading & Listening book → NO Writing part;
// buildMindset.js → module M1-FIN (after Unit 8) with one lesson M1-FIN-L1
// (/app/mindset-exam?lesson=M1-FIN-L1); audio via examAudio.js m1 final →
// data/mindset1/audio/<file>. Exercise codes = position: once students
// have taken the test, only append.
'use strict';

const { mcq, gap, passage } = require('../../dsl');

const TFNG = ['TRUE', 'FALSE', 'NOT GIVEN'];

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
const WALKING = `**Football at Walking Pace**

When Peter Marsh turned 60, he thought his football days were over. He had played every Saturday for forty years, but an operation on his knee meant that running was no longer possible. 'I missed the game terribly,' he says. 'Not just the football, but the people.' Then a friend told him about walking football.

Walking football is exactly what its name suggests. The rules are almost the same as in the ordinary game, but players must keep one foot on the ground at all times. Anyone who runs gives away a free kick. There is also no physical contact, and the ball must stay below head height. Teams usually have five or six players, and games take place on a smaller pitch, often indoors.

The sport began in England just over ten years ago, mainly for men over fifty, and it has spread quickly. Today there are more than 1,500 clubs in the UK, and people play it from Spain to Japan. Although most players are still men, the number of women's teams is growing faster than the number of men's teams. Peter's club in Leeds, which started with just eight members in 2016, now has over a hundred, and its oldest player is 89.

It may look slow, but it is not as easy as it seems. 'People think it's a gentle walk in the park,' says coach Diane Fowler. 'In fact, players walk up to five kilometres in a game, and because they can't run, they have to think faster and pass more accurately. In some ways it's more tactical than the normal game.'

Doctors are enthusiastic too. A study of 300 players in the north of England found that, after a year of weekly games, their blood pressure had fallen and they felt less stressed. The social side may be even more important. Many players are retired and live alone, and the weekly game gives them a reason to leave the house. 'After the match we always go to the café together,' says Peter. 'For some of the men, it's the only conversation they have all week.'

Not everything is perfect. Some clubs say it is hard to find indoor halls at a price they can afford, and most of them depend on volunteers to organise matches. There have also been disagreements about the rules: in competitions, referees do not always agree on when a fast walk becomes a run. But for Peter, those are small problems. 'I'm fitter now than I was ten years ago,' he laughs. 'And my wife says I'm much happier.'`;

const BEAVER = `**The Return of the Beaver**

**A**  Around four hundred years ago, the last wild beavers in Britain disappeared. They had been hunted for centuries for their thick fur, their meat and an oil that people used as medicine. For a long time, few people missed them. Today, however, beavers are back in several rivers in Scotland and England, and scientists are watching closely to see what difference they make.

**B**  Beavers are often called 'ecosystem engineers'. Using their powerful teeth, they cut down small trees and use the branches, together with mud and stones, to build dams across streams. Behind each dam a pond forms, and there the beavers build their home, called a lodge. Its entrance is underwater, which keeps predators such as foxes out. Over a few years, a single beaver family can turn a narrow stream into a series of ponds and wetlands.

**C**  These wetlands may be good news for people who live downstream. In a five-year study on a farm in the south-west of England, researchers found that during heavy rain the water left the beaver site far more slowly than before, which reduced the risk of flooding in the town below. The ponds also act like filters: mud and chemicals from farmland settle at the bottom, so the water that flows out is cleaner.

**D**  Wildlife benefits too. The ponds attract insects, which in turn are food for frogs, fish, birds and bats. In one Scottish valley, there are now seven times as many frogs near the beaver dams as in a similar stream without beavers. Even the trees that die when their roots are under water are useful: while they are still standing, they provide homes for woodpeckers.

**E**  Not everyone is happy, however. Some farmers say that beaver dams flood their fields and that the animals damage valuable trees. 'I've lost a whole field of good land,' says one farmer. 'Nobody asked us whether we wanted them back.' In Scotland, where beavers are now a protected species, farmers can get advice and, in some cases, permission to move a beaver family to another place.

**F**  Experts believe that the key is careful planning. Dr Fiona Grant of a Scottish wildlife trust says that beavers should only be reintroduced where there is enough space and where local people have been asked first. 'Beavers can't read maps,' she says. 'They'll go wherever the river takes them, so we need to work with landowners from the very start.' If this happens, she believes, Britain's rivers might soon look much as they did centuries ago.`;

const P1 = passage(WALKING, { caption: 'Reading Passage 1' });
const P2 = passage(BEAVER, { caption: 'Reading Passage 2' });

// ── Listening scripts (Gemini TTS, 2 voices max per recording) ─────────
const S1 = [
  ['Leo', 'Good afternoon, Riverside Activity Centre, Leo speaking. How can I help?'],
  ['Asha', "Hi. I'd like to book a family day during the school holidays. I've got three children."],
  ['Leo', 'Lovely. How old are they?'],
  ['Asha', 'Nine, eleven and fourteen.'],
  ['Leo', 'OK. Did you have an activity in mind?'],
  ['Asha', 'Well, my son really wants to try archery.'],
  ['Leo', "I'm afraid archery is only for children aged twelve and over, so your two younger ones couldn't do it."],
  ['Asha', "Oh, that's a shame. What about rock climbing?"],
  ['Leo', "The climbing wall is closed for repairs until September, unfortunately. But kayaking is open to everyone over eight, and it's very popular with families."],
  ['Asha', "Kayaking, then. They'll love that."],
  ['Leo', 'Great. And how many people will there be in your group?'],
  ['Asha', "My husband and me, and the three children. My father was going to come too, but he's hurt his back, so it'll just be the five of us."],
  ['Leo', 'Five people. And which day would you like?'],
  ['Asha', 'Is Wednesday the twelfth possible?'],
  ['Leo', "Let me see… no, Wednesday is fully booked, I'm afraid. But Thursday the thirteenth is free."],
  ['Asha', "Thursday's fine."],
  ['Leo', 'Can I take your name, please?'],
  ['Asha', 'Yes, it\'s Asha Hallworth.'],
  ['Leo', 'Could you spell your surname for me?'],
  ['Asha', 'Sure. H - A - L - L - W - O - R - T - H.'],
  ['Leo', "Thank you. Now, tickets are fifteen pounds for adults and twelve for children, but for five people the family ticket is cheaper. That's fifty-eight pounds altogether."],
  ['Asha', 'Fifty-eight pounds. Does that include the equipment?'],
  ['Leo', "Yes, the kayaks, paddles and life jackets are all included, and we give everyone a towel. But you must bring a change of clothes, because everybody gets wet!"],
  ['Asha', 'A change of clothes, OK. Where should we park when we arrive?'],
  ['Leo', "Normally I'd say the main car park, but it's closed this month for repairs. So please use the small car park behind the sports hall. Don't park next to the lake, because that's for staff only."],
  ['Asha', 'Behind the sports hall. And what should the children wear on their feet?'],
  ['Leo', "Not sandals, because they come off in the water. And boots get very heavy when they're wet. Old trainers are best, ones you don't mind getting wet."],
  ['Asha', 'What about lunch? Is it included?'],
  ['Leo', "No, it isn't. The café sells sandwiches and hot meals, but it gets very busy at lunchtime. A lot of families bring their own food. There's a picnic area by the river, and it's free to use."],
  ['Asha', 'Good idea. Will you send me anything before the day?'],
  ['Leo', "Yes. We used to send everyone a map, but that's on our website now. What I'll email you today is a safety form. Each adult needs to sign it and bring it with them. And on the day, you'll get a discount code for your next visit."],
  ['Asha', 'Brilliant. Thanks so much for your help.'],
  ['Leo', "You're welcome. See you on the thirteenth!"],
];

const S2 = [
  ['Guide', "Hello everyone, and welcome to Hollybrook Wildlife Hospital. I'm Nina, and I'm one of the nurses here. Before we start the tour, I'll tell you a little about how we work, and how you can help."],
  ['Guide', "The hospital was started in 1998 by a retired teacher, Margaret Lowe. She began by looking after injured birds in her kitchen. People often think the local council set us up, but in fact the council only gave us this land later, in 2005. Even today, we don't get any money from the government. Everything comes from donations."],
  ['Guide', "Now, which animal do you think we treat most often? Most people guess foxes, but we only see about fifty foxes a year. Birds come second, with around four hundred. The animal we see most is the hedgehog: we had over six hundred last year."],
  ['Guide', "And what injures them? Many people think it's cars, and of course traffic is a problem. But the biggest cause of injuries here is garden machines, like grass cutters. So please check your garden for animals before you cut long grass."],
  ['Guide', "Let me explain what happens when an animal arrives. First, we put it in a quiet, dark room. Light and noise make wild animals very stressed, and a calm animal recovers much faster. After an hour or so, the animal is examined by a vet. Our volunteers do a fantastic job, but they aren't allowed to treat injuries."],
  ['Guide', "Next, the animal is weighed, and it's given a number. Visitors often ask what names we give them, but we don't use names. It's too easy to get attached, and these are wild animals, not pets."],
  ['Guide', "Young animals need feeding every two hours, day and night, and that's done by our volunteers. When the animal is strong enough, it moves to an outdoor enclosure, so it can get used to the weather again. Finally, it's released, as close as possible to the place where it was found."],
  ['Guide', "A quick word about what you can do at home. If a hedgehog visits your garden, please don't give it milk. It makes them very ill. Just leave out a dish of water, and some cat food if you like."],
  ['Guide', "And lastly, how can you help us? We've been very lucky this year. The money for our new hospital building has already been raised, and we have plenty of volunteers at weekends. What we really need right now is old towels. We use about two hundred a week! So if you have any at home, please bring them in."],
  ['Guide', "Right, let's start the tour."],
];

const HEADINGS = [
  'Benefits for other wildlife',
  'The cost of bringing beavers back',
  'Working with local people from the start',
  'How beavers change a stream',
  'Beavers as a tourist attraction',
  'Complaints from some landowners',
  'Less flooding and cleaner water',
  'A danger to human health',
];

const ENDINGS = [
  'are eaten by frogs, fish, birds and bats.',
  'have always been asked if they want beavers back.',
  'so that predators cannot get in.',
  'provide homes for woodpeckers.',
  'are used by beavers to build dams.',
  'may get permission to move a beaver family.',
  'settle at the bottom of the ponds.',
];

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
    'Listening 20 câu (Section 1 + Section 2) · Reading 20 câu (2 bài đọc) · Từ vựng & Ngữ pháp 30 câu',
  ],
  parts: [
    { key: 'listening', title: 'Listening', icon: '🎧', minutes: 25,
      intro: 'Two recordings (Section 1 and Section 2), 20 questions. You can play each recording TWICE. Read the questions first, then answer while you listen.' },
    { key: 'reading', title: 'Reading', icon: '📖', minutes: 35,
      intro: 'Two passages, 20 questions. Read the passage on the left and answer the questions on the right. Check the word limit in each set of questions.' },
    { key: 'language', title: 'Vocabulary & Grammar', icon: '🧩', minutes: 20,
      intro: '30 questions on the vocabulary and grammar of Units 5–8.' },
  ],
  audio: [
    { key: 'S1', file: 'M1_FIN_S1.mp3', title: 'Section 1 — Booking a family activity day (Questions 1–10)',
      voices: { Leo: 'Puck', Asha: 'Kore' }, tempo: 0.9, script: S1,
      style: 'Read this phone conversation for an IELTS Listening Section 1 practice test for B1 learners. Speak naturally and clearly at a normal, slightly slow pace, with short pauses between turns. Spell letters one by one, clearly.' },
    { key: 'S2', file: 'M1_FIN_S2.mp3', title: 'Section 2 — A wildlife hospital (Questions 11–20)',
      voices: { Guide: 'Aoede' }, tempo: 0.88, script: S2,
      style: 'Read this short talk for an IELTS Listening Section 2 practice test for B1 learners. Speak like a friendly guide welcoming a group of visitors: natural, clear, at a normal but not fast pace. Pause briefly after each sentence and a little longer between paragraphs.' },
  ],

  ex: [
    // ── LISTENING ── Section 1 ───────────────────────────────────────
    gap('Listening — Section 1: Questions 1–6',
      'Complete the notes. Write ONE WORD AND/OR A NUMBER for each answer.',
      [
        ['Activity: ____', 'kayaking', 'Archery chỉ cho trẻ từ 12 tuổi, tường leo núi đang sửa (bẫy) → "Kayaking, then."'],
        ['Number of people: ____', '5|five', 'Bố của Asha định đi cùng (6 người) nhưng "he\'s hurt his back, so it\'ll just be the five of us" → 5.'],
        ['Day: ____ 13th', 'Thursday', 'Thứ Tư ngày 12 đã kín chỗ ("fully booked") → "Thursday the thirteenth is free".'],
        ['Name: Asha ____', 'Hallworth', 'Đánh vần "H - A - L - L - W - O - R - T - H" → Hallworth.'],
        ['Family ticket: £____', '58', 'Giá lẻ £15 người lớn, £12 trẻ em (bẫy); vé gia đình 5 người rẻ hơn: "That\'s fifty-eight pounds altogether."'],
        ['Must bring: a change of ____', 'clothes', 'Thuyền, mái chèo, áo phao và khăn tắm đều có sẵn; "you must bring a change of clothes".'],
      ], { ...L, examAudio: 'S1', exactMatch: true }),
    mcq('Listening — Section 1: Questions 7–10',
      'Choose the correct letter, A, B or C.',
      [
        ['Where should the family park?', ['in the main car park', 'behind the sports hall', 'next to the lake'], 'B',
          'Bãi chính đang đóng để sửa ("closed this month for repairs"); cạnh hồ là chỗ của nhân viên ("for staff only") → "the small car park behind the sports hall".'],
        ['What should the children wear on their feet?', ['old trainers', 'sandals', 'boots'], 'A',
          'Sandals tuột ra trong nước, boots bị nặng khi ướt → "Old trainers are best".'],
        ['What does Leo say about lunch?', ['Lunch is included in the price of the activity day.', 'Families can eat their own food at the centre.', 'The café on site only serves cold food.'], 'B',
          '"No, it isn\'t [included]… A lot of families bring their own food. There\'s a picnic area by the river". Café có cả "hot meals" nên C sai.'],
        ['What will Leo email to Asha today?', ['a map', 'a discount code', 'a safety form'], 'C',
          '"We used to send everyone a map" (trước đây — bẫy); "What I\'ll email you today is a safety form." Mã giảm giá nhận vào ngày tham gia.'],
      ], { ...L, examAudio: 'S1' }),

    // ── LISTENING ── Section 2 ───────────────────────────────────────
    gap('Listening — Section 2: Questions 11–15',
      'Complete the flow-chart. Write NO MORE THAN TWO WORDS for each answer. — What happens when an animal arrives at the hospital?',
      [
        ['Step 1: The animal rests in a quiet, ____ room.', 'dark', '"First, we put it in a quiet, dark room." Ánh sáng và tiếng ồn làm động vật căng thẳng.'],
        ['Step 2: It is examined by a ____.', 'vet', '"the animal is examined by a vet". Tình nguyện viên "aren\'t allowed to treat injuries" → không phải volunteers.'],
        ['Step 3: It is weighed and given a ____ (not a name).', 'number', '"the animal is weighed, and it\'s given a number… we don\'t use names".'],
        ['Step 4: Young animals are fed every two hours by ____.', 'volunteers|the volunteers', '"Young animals need feeding every two hours… and that\'s done by our volunteers."'],
        ['Step 5: The animal moves to an outdoor ____ to get used to the weather.', 'enclosure', '"it moves to an outdoor enclosure, so it can get used to the weather again" (Unit 8: enclosure = khu chuồng nuôi).'],
      ], { ...L, examAudio: 'S2', exactMatch: true }),
    mcq('Listening — Section 2: Questions 16–20',
      'Choose the correct letter, A, B or C.',
      [
        ['Who started the hospital?', ['a retired teacher', 'the local council', 'a group of vets'], 'A',
          '"started in 1998 by a retired teacher, Margaret Lowe". Hội đồng địa phương chỉ cho đất sau này ("only gave us this land later") → bẫy.'],
        ['Which animal does the hospital treat most often?', ['foxes', 'birds', 'hedgehogs'], 'C',
          'Cáo chỉ khoảng 50 con/năm, chim đứng thứ hai (~400); "The animal we see most is the hedgehog".'],
        ['What causes most of the injuries the hospital sees?', ['cars', 'garden machines', 'other animals'], 'B',
          '"Many people think it\'s cars… But the biggest cause of injuries here is garden machines".'],
        ['According to Nina, people should give a hedgehog in their garden', ['milk.', 'bread.', 'water.'], 'C',
          '"please don\'t give it milk… Just leave out a dish of water". Bài không nhắc đến bánh mì.'],
        ['What does the hospital need most at the moment?', ['old towels', 'money for a new building', 'more weekend volunteers'], 'A',
          'Tiền xây nhà mới "has already been raised", tình nguyện viên cuối tuần thì "plenty" → "What we really need right now is old towels."'],
      ], { ...L, examAudio: 'S2' }),

    // ── READING ── Passage 1 ─────────────────────────────────────────
    mcq('Reading Passage 1: Questions 21–26',
      'Do the following statements agree with the information given in the passage? Choose TRUE if the statement agrees with the information, FALSE if the statement contradicts the information, or NOT GIVEN if there is no information on this.',
      [
        ['Peter gave up ordinary football because of a problem with his knee.', TFNG, 'A',
          'Đoạn 1: "an operation on his knee meant that running was no longer possible" → TRUE.'],
        ['In walking football, players are allowed to run for short distances.', TFNG, 'B',
          'Đoạn 2: "players must keep one foot on the ground at all times. Anyone who runs gives away a free kick." → không được chạy → FALSE.'],
        ['Peter\'s club has won several national competitions.', TFNG, 'C',
          'Đoạn 3 chỉ nói số thành viên (8 → hơn 100) và người lớn tuổi nhất 89 tuổi; không nhắc đến giải đấu nào → NOT GIVEN.'],
        ['The number of women\'s teams is increasing more quickly than the number of men\'s teams.', TFNG, 'A',
          'Đoạn 3: "the number of women\'s teams is growing faster than the number of men\'s teams" (growing faster = increasing more quickly) → TRUE.'],
        ['Players usually walk less than one kilometre in a game.', TFNG, 'B',
          'Đoạn 4: "players walk up to five kilometres in a game" → FALSE.'],
        ['Diane Fowler used to be a professional footballer.', TFNG, 'C',
          'Bài chỉ giới thiệu Diane là "coach" và trích lời bà; không nói bà từng chơi chuyên nghiệp → NOT GIVEN.'],
      ], { ...R, stimulus: P1 }),
    gap('Reading Passage 1: Questions 27–30',
      'Complete the summary. Write ONE WORD ONLY from the passage for each answer.',
      [
        ['A study of 300 players found that, after a year, their blood ____ had fallen.', 'pressure', 'Đoạn 5: "their blood pressure had fallen and they felt less stressed".'],
        ['The game is also important socially, because many players are retired and live ____.', 'alone', 'Đoạn 5: "Many players are retired and live alone".'],
        ['However, clubs often find it difficult to pay for indoor ____.', 'halls|hall', 'Đoạn 6: "it is hard to find indoor halls at a price they can afford".'],
        ['Most clubs need ____ to organise their matches.', 'volunteers', 'Đoạn 6: "most of them depend on volunteers to organise matches" (depend on = need).'],
      ], { ...R, stimulus: P1, exactMatch: true }),

    // ── READING ── Passage 2 ─────────────────────────────────────────
    mcq('Reading Passage 2: Questions 31–35',
      'Reading Passage 2 has six paragraphs, A–F. Choose the correct heading for paragraphs B–F from the list of headings (A–H). There are three headings you do not need.',
      [
        ['Paragraph B', HEADINGS, 'D', 'B tả cách hải ly chặt cây, đắp đập, tạo ao và "turn a narrow stream into a series of ponds and wetlands" → How beavers change a stream.'],
        ['Paragraph C', HEADINGS, 'G', 'C: nước rút chậm hơn khi mưa lớn → "reduced the risk of flooding"; ao lọc bùn và hóa chất → "the water… is cleaner".'],
        ['Paragraph D', HEADINGS, 'A', 'D mở đầu "Wildlife benefits too": côn trùng, ếch, cá, chim, dơi, chim gõ kiến đều được lợi.'],
        ['Paragraph E', HEADINGS, 'F', 'E: "Some farmers say that beaver dams flood their fields…" → lời phàn nàn của chủ đất. Bài không nói gì về chi phí hay du lịch (heading thừa).'],
        ['Paragraph F', HEADINGS, 'C', 'F: chỉ thả hải ly "where local people have been asked first" và "work with landowners from the very start".'],
      ], { ...R, stimulus: P2 }),
    mcq('Reading Passage 2: Questions 36–40',
      'Complete each sentence with the correct ending, A–G. There are two endings you do not need.',
      [
        ['The entrance to a beaver\'s lodge is underwater', ENDINGS, 'C', 'Đoạn B: "Its entrance is underwater, which keeps predators such as foxes out."'],
        ['Mud and chemicals from farmland', ENDINGS, 'G', 'Đoạn C: "mud and chemicals from farmland settle at the bottom".'],
        ['Insects that live around the ponds', ENDINGS, 'A', 'Đoạn D: "The ponds attract insects, which in turn are food for frogs, fish, birds and bats."'],
        ['Dead trees that are still standing', ENDINGS, 'D', 'Đoạn D: "while they are still standing, they provide homes for woodpeckers". Hải ly đắp đập bằng cành của cây nhỏ chúng chặt (đoạn B), không phải cây chết.'],
        ['In some cases, farmers in Scotland', ENDINGS, 'F', 'Đoạn E: farmers can get advice "and, in some cases, permission to move a beaver family". Một nông dân nói "Nobody asked us" → không phải B.'],
      ], { ...R, stimulus: P2 }),

    // ── VOCABULARY & GRAMMAR ─────────────────────────────────────────
    mcq('Vocabulary: Questions 41–50',
      'Choose the correct word to complete each sentence.',
      place([
        ['I bought this vintage jacket at a bargain ____ at the flea market.', ['price', 'cost', 'value'], 'A', 'Unit 5: at a bargain price = với giá hời.'],
        ['Most of the toys in this shop are mass-____, so they are cheap but not unique.', ['produced', 'grown', 'developed'], 'A', 'Unit 5: mass-produced = sản xuất hàng loạt (trái nghĩa: locally produced, unique).'],
        ['The new shopping centre has a ____ court with twenty places to eat.', ['food', 'meal', 'dining'], 'A', 'Unit 5: food court = khu ẩm thực trong trung tâm thương mại.'],
        ['In tennis, you can play singles or ____.', ['doubles', 'pairs', 'teams'], 'A', 'Unit 6: play singles or doubles = đánh đơn hoặc đánh đôi.'],
        ['The ____ jumped to the left and stopped the ball.', ['goalkeeper', 'referee', 'coach'], 'A', 'Unit 6: goalkeeper = thủ môn (người chặn bóng). referee = trọng tài, coach = huấn luyện viên.'],
        ['Judo and karate are both ____ arts.', ['martial', 'military', 'fighting'], 'A', 'Unit 6: martial arts = võ thuật. military = thuộc quân sự.'],
        ['The singer got her big ____ when a famous producer saw her video online.', ['break', 'luck', 'step'], 'A', 'Unit 7: big break = cơ hội lớn, bước ngoặt trong sự nghiệp.'],
        ['His video went viral, and he ____ to fame almost overnight.', ['shot', 'jumped', 'threw'], 'A', 'Unit 7: shoot to fame (quá khứ: shot) = nổi tiếng rất nhanh.'],
        ['Lions are ____: they hunt and kill other animals for food.', ['predators', 'prey', 'herbivores'], 'A', 'Unit 8: predator = động vật săn mồi. prey = con mồi, herbivore = động vật ăn cỏ.'],
        ['The snow leopard is an ____ species, so zoos run breeding programmes to protect it.', ['endangered', 'extinct', 'enclosed'], 'A', 'Unit 8: endangered species = loài có nguy cơ tuyệt chủng. extinct = đã tuyệt chủng (thì không bảo vệ được nữa).'],
      ], 'CABBCACBAB'), G),
    mcq('Grammar: Questions 51–60',
      'Choose the correct answer, A, B or C.',
      place([
        ['Look at those dark clouds! It ____ rain.', ['is going to', 'will', 'rains'], 'A', 'Dự đoán dựa vào dấu hiệu đang thấy (dark clouds) → be going to.'],
        ['"The phone\'s ringing." "OK, I ____ answer it."', ['will', 'am going to', 'answer'], 'A', 'Quyết định ngay lúc nói → will (I\'ll answer it).'],
        ['We ____ visit my aunt next weekend. We bought the train tickets yesterday.', ['are going to', 'will', 'go to'], 'A', 'Kế hoạch đã định trước (đã mua vé) → be going to.'],
        ['Rugby is ____ than football.', ['more dangerous', 'dangerouser', 'most dangerous'], 'A', 'Tính từ dài (dangerous) → more + adj + than.'],
        ['My new racket is much ____ than my old one.', ['lighter', 'more light', 'lightest'], 'A', 'Tính từ ngắn (light) → light + -er + than; "much" nhấn mạnh so sánh hơn.'],
        ['Swimming isn\'t ____ popular as running in my town.', ['as', 'more', 'than'], 'A', 'So sánh không bằng: not as + adj + as.'],
        ['If it ____ tomorrow, we will cancel the match.', ['rains', 'will rain', 'rained'], 'A', 'Câu điều kiện loại 1: If + hiện tại đơn, will + V → If it rains.'],
        ['If she wins the competition, she ____ famous.', ['will become', 'became', 'becoming'], 'A', 'Câu điều kiện loại 1: mệnh đề chính dùng will + V → will become.'],
        ['When my grandfather was young, he ____ run very fast.', ['could', 'can', 'might'], 'A', 'Khả năng trong quá khứ ("When… was young") → could.'],
        ['I\'m not sure where Mia is. She ____ be at the library.', ['might', 'can', 'is able to'], 'A', 'Đoán khả năng ở hiện tại, không chắc chắn → might (hoặc may / could). "can" không dùng để đoán.'],
      ], 'BCAACBCABA'), G),
    gap('Grammar: Questions 61–70',
      'Complete each sentence with the correct form of the word(s) in brackets. Some answers need more than one word.',
      [
        ['I think online shopping ____ (become) even more popular in the future.', "will become|'ll become|ll become", 'Dự đoán theo ý kiến ("I think") → will + V: will become.'],
        ['This road is ____ (busy) than the one by the river.', 'busier', 'Tính từ tận cùng -y → đổi y thành i + -er: busier.'],
        ['Is a tennis racket ____ (expensive) than a badminton racket?', 'more expensive', 'Tính từ dài → more expensive.'],
        ['My sister swims ____ (good) than me.', 'better', 'So sánh hơn bất quy tắc: good / well → better.'],
        ['If you ____ (not / practise), you won\'t improve.', "don't practise|do not practise|don't practice|do not practice|dont practise|dont practice", 'Câu điều kiện loại 1: mệnh đề If dùng hiện tại đơn → don\'t practise.'],
        ['If he ____ (upload) the video tonight, his fans will see it tomorrow.', 'uploads', 'Mệnh đề If dùng hiện tại đơn, chủ ngữ "he" → uploads.'],
        ['You ____ (miss) the bus if you don\'t leave now.', "will miss|'ll miss|ll miss", 'Mệnh đề chính của câu điều kiện loại 1 → will miss (mệnh đề If có thể đứng sau).'],
        ['Penguins are birds, but they ____ (can / not) fly.', "can't|cannot|can not|cant", 'Khả năng (ability) ở hiện tại, phủ định → can\'t / cannot.'],
        ['The test was easier than I expected. It wasn\'t ____ (difficult) as last year\'s test.', 'as difficult', 'So sánh không bằng: not as + adj + as → as difficult (chữ "as" thứ hai đã có sẵn).'],
        ['Look at that man on the ladder! He ____ (fall).', "is going to fall|'s going to fall|s going to fall", 'Dự đoán dựa vào dấu hiệu đang thấy → be going to: is going to fall.'],
      ], { ...G, exactMatch: true }),
  ],
};
