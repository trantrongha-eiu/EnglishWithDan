// What build.js can't read off the PDFs: course / module identity, English
// lesson subtitles, the full cue card behind each Part 2 sample, mock tests.
'use strict';

const cue = (topic, a, b, c, explain) => `${topic}\nYou should say:\n• ${a}\n• ${b}\n• ${c}\n${explain}`;

const BOOKS = {
  1: {
    code: 'SPEAKING-1', key: 'speaking1',
    title: 'IELTS Speaking — Quyển 1 (Band 4 → 5)', targetBand: '4.0 → 5.0',
    description: 'Theo Student\'s Book Quyển 1 của thầy Dan: 16 buổi cho học viên Band 4.0 → 5.0. Trả lời Part 1 đủ ý bằng công thức O.R.E., nói Part 2 đủ 4 phần, nhận diện 6 dạng câu hỏi Part 3. Mỗi buổi có từ vựng, bài luyện ngữ pháp – phát âm và bài nói được AI chấm.',
    phases: [
      ['Giai đoạn 1 · Nền tảng', 'PHASE 1 — BUỔI 1–4', [1, 4], ['Part 1: O.R.E. và 4 chủ đề cố định', 'Part 2: khung 4 phần + 60 giây ghi chú', 'Part 3: khung A.R.E.']],
      ['Giai đoạn 2 · Chủ đề quen thuộc', 'PHASE 2 — BUỔI 5–12', [5, 12], ['Quê hương, ăn uống, mua sắm, thời gian rảnh', 'Part 3: COMPARE, ADV/DISADV, WHY, FUTURE']],
      ['Giai đoạn 3 · Mở rộng & đánh giá', 'PHASE 3 — BUỔI 13–16', [13, 16], ['Mini-story, câu phức, nâng band 4 → 5 → 6', 'Mock test Part 1 và Full mock test']],
    ],
    en: ['Part 1: the O.R.E. formula', 'Part 2: the four-part talk', 'Family & Friends: fillers and linkers', 'People: keyword notes · Opinion', 'Hometown & Buildings: then and now', 'Places: openings and endings · Compare', 'Food & Drink: reasons and real examples', 'Food: four prompts · Advantages / Disadvantages', 'Shopping & Clothes: prefer / would rather', 'Shopping: Wh- questions · Why', 'Free Time & Sport: habits and frequency', 'Activities: linking words · Future', 'TV, Films & the Internet: mini-stories', 'Fame: complex sentences · Suggestion', 'Weather, Nature & Animals · Part 1 mock test', 'Animals: Part 3 review · Full mock test'],
  },
  2: {
    code: 'SPEAKING-2', key: 'speaking2',
    title: 'IELTS Speaking — Quyển 2 (Band 5 → 6)', targetBand: '5.0 → 6.0',
    description: 'Theo Student\'s Book Quyển 2 của thầy Dan: 16 buổi cho học viên Band 5.0 → 6.0. Nói sâu hơn và lâu hơn: câu trả lời hai chiều ở Part 1, kể chuyện đủ 2 phút ở Part 2, 8 dạng câu hỏi Part 3 với khung riêng cho từng dạng.',
    phases: [
      ['Giai đoạn 1 · Nâng cấp nền tảng', 'PHASE 1 — BUỔI 1–4', [1, 4], ['Past → Present → Result', 'Ghi chú 2 tầng, kể chuyện 6 bước', 'Part 3: WHY 3 tầng, OPINION cân bằng']],
      ['Giai đoạn 2 · Chủ đề học thuật', 'PHASE 2 — BUỔI 5–12', [5, 12], ['Media, du lịch, công việc, thiên nhiên', '4 kỹ thuật kéo dài đủ 2 phút', 'Part 3: PROBLEM/SOLUTION, ADV/DISADV+, ROLE']],
      ['Giai đoạn 3 · Tổng hợp & đánh giá', 'PHASE 3 — BUỔI 13–16', [13, 16], ['Chuỗi nguyên nhân – hệ quả, đề trừu tượng', 'Mock test Part 1 và Full mock test']],
    ],
    en: ['Part 1 upgrade: Past → Present → Result', 'Cities: two-layer notes · Why in three layers', 'Two-sided answers: Yes, but… / It depends on…', 'Events I: the six-step story · Balanced opinion', 'Paraphrasing the question', 'Events II: feelings · Past – Present – Future', 'Experience and imagined questions', 'Journeys: filling two minutes · Problem / Solution', 'Talking about the future: plans and ambitions', 'Business: follow-up questions · Adv / Disadv+', 'Surprise questions: four rescue strategies', 'Nature: places you have never been · Role', 'Deeper reasons: cause → effect', 'Education: abstract topics · Compare+', 'Festivals: band upgrades · Part 1 mock test', 'Traditions: Part 3 review · Full mock test'],
  },
  3: {
    code: 'SPEAKING-3', key: 'speaking3',
    title: 'IELTS Speaking — Quyển 3 (Band 6 → 7)', targetBand: '6.0 → 7.0+',
    description: 'Theo Student\'s Book Quyển 3 của thầy Dan: 16 buổi cho học viên Band 6.0 → 7.0+. Giấu khung để nói tự nhiên, story bank cho mọi cue card, Part 3 dài 60–90 giây với khung 4D+, collocation ★★★ và 2 mock test đầy đủ.',
    phases: [
      ['Giai đoạn 1 · Tư duy Band 7', 'PHASE 1 — BUỔI 1–4', [1, 4], ['Nói tự nhiên, không lộ khung', 'It depends có điều kiện và câu chốt', 'Discourse markers và hệ thống tự luyện']],
      ['Giai đoạn 2 · Part 2 & Part 3 chuyên sâu', 'PHASE 2 — BUỔI 5–12', [5, 12], ['Story bank, ZOOM, REFLECTION, bắc cầu', 'Khung 4D+ và 8 kỹ thuật kéo dài Part 3']],
      ['Giai đoạn 3 · Đánh bóng & thi thử', 'PHASE 3 — BUỔI 13–16', [13, 16], ['Collocation ★★★, 6 cấu trúc câu “ăn điểm”', 'Mock test 1 và 2, kế hoạch 30 ngày']],
    ],
    en: ['From Band 6 to Band 7: what really changes', 'Six kinds of Part 1 question · It depends on…', 'Discourse markers: the glue of a Band 7 speaker', 'Input and self-study: AI, partners, shadowing', 'People: one minute of prep and a story bank', 'Places & Objects: precise, sensory description', 'Events: narrative tenses and reflection', 'Extending Part 3: the 4D+ frame', 'Evaluating: Adv / Disadv and Problem / Solution', 'Predicting and imagining: hedging', 'Hard cue cards: building a bridge', 'Abstract Part 3 questions: buy time, clarify, refocus', 'Lexical Resource: collocations and idioms', 'Grammatical Range: complex sentences', 'Exam-room strategy · Mock test 1', 'Mock test 2 · A 30-day plan'],
  },
};

// The cue card behind each lesson's Part 2 sample (same topic as the book's
// SAMPLE box, with its prompts).
const CUES = {
  1: {
    2: cue('Describe a teacher who helped you.', 'who this person is', 'what subject they taught', 'how they helped you', 'and explain why you remember this teacher.'),
    4: cue('Describe a family member you are close to.', 'who this person is', 'what they are like', 'what you do together', 'and explain why you are close to them.'),
    6: cue('Describe a place where you like to relax.', 'where it is', 'what it looks like', 'what you do there', 'and explain why you like to relax there.'),
    8: cue('Describe a meal you had with your family that you enjoyed.', 'where you had it', 'who was there', 'what you ate', 'and explain why you enjoyed it.'),
    10: cue('Describe something you bought that you were happy with.', 'what it was', 'where you bought it', 'how much it cost', 'and explain why you were happy with it.'),
    12: cue('Describe a sport you enjoy watching or playing.', 'what it is', 'where and how it is played', 'how often you play or watch it', 'and explain why you enjoy it.'),
    14: cue('Describe a person you follow on social media.', 'who they are', 'what they post', 'how you found them', 'and explain why you like following them.'),
    16: cue('Describe a wild animal from your country.', 'what it is and what it looks like', 'what it eats', 'where it lives', 'and explain how people in your country feel about this animal.'),
  },
  2: {
    2: cue('Describe a modern building you have visited.', 'where it is', 'what it is used for', 'what is special about it', 'and explain how you felt when you were there.'),
    4: cue('Describe a time when you took part in a competition.', 'what it was', 'when and where it took place', 'how well you did', 'and explain how you felt about it.'),
    6: cue('Describe a news story you read or heard about.', 'what the story was about', 'where you read or heard it', 'what happened in the story', 'and explain how you felt about it.'),
    8: cue('Describe an exciting journey you once took.', 'where you went and when', 'who you travelled with', 'how you travelled', 'and explain why the journey was exciting.'),
    10: cue('Describe a successful business in your country.', 'what the business is', 'how it started', 'why it is successful', 'and explain whether you would like to work for it.'),
    12: cue('Describe a place of natural beauty you would like to visit.', 'where it is', 'how you know about it', 'what you would do there', 'and explain why you would like to visit it.'),
    14: cue('Describe a problem with the education system in your country.', 'what the problem is', 'how it affects students', 'who is responsible for it', 'and explain how it could be solved.'),
    16: cue('Describe a festival or public holiday in your country.', 'what it is and when it takes place', 'what people do during it', 'what you usually do', 'and explain why it is important to people.'),
  },
  3: {
    4: cue('Describe a skill you learned online.', 'what the skill is', 'how you learned it', 'how long it took', 'and explain how useful it has been for you.'),
    5: cue('Describe an older person you admire.', 'who this person is', 'how you know them', 'what they are like', 'and explain why you admire them.'),
    6: cue('Describe a place in your city that has changed a lot.', 'where it is', 'what it used to be like', 'what it is like now', 'and explain how you feel about the change.'),
    7: cue("Describe a time when something didn't go as you had planned.", 'what you planned', 'what happened', 'how you dealt with it', 'and explain how you felt about it.'),
    11: cue("Describe a goal you haven't achieved yet.", 'what the goal is', 'when you first set it', 'what you have done so far', "and explain why you haven't achieved it yet."),
    13: cue('Describe a healthy habit you have or would like to have.', 'what it is', 'when you started it (or would start it)', 'how it affects you', 'and explain why you think it is healthy.'),
    14: cue("Describe a trip that didn't go as planned.", 'where you went', 'who you went with', 'what went wrong', 'and explain what you learned from it.'),
    15: cue('Describe a time when you achieved something you were proud of.', 'what you achieved', 'when it happened', 'how you achieved it', 'and explain why you were proud of it.'),
    16: cue('Describe a scientific discovery or invention that has changed your life.', 'what it is', 'when you first used it', 'how you use it', 'and explain how it has changed your life.'),
  },
};

// Mock tests: [title, part, [questions]] — the book's examiner sets.
const MOCKS = {
  1: {
    15: [['Part 1 mock test', 1, ['Do you work or are you a student?', 'What do you like most about the area where you live?', 'What kind of food do you like?', 'How often do you go shopping?', 'Do you prefer watching films at home or at the cinema?', 'What do you usually do when it rains?']]],
    16: [['Full mock test — Part 1', 1, ['Do you live in a house or an apartment?', 'Which room in your home do you like most?', 'What do you usually do in your free time?', "What's the weather like in your hometown?"]]],
  },
  2: {
    15: [['Part 1 mock test', 1, ['Where is your hometown, and what is it like?', 'How has the area where you live changed?', 'Do you prefer team sports or individual sports?', 'How do you usually get the news?', 'If you could visit any country, where would you go?', 'Do you like insects?']]],
    16: [['Full mock test — Part 1', 1, ['What kind of job would you like to do in the future?', 'Have you ever travelled alone?', 'Did you have a teacher who influenced you?', 'Do you give gifts on birthdays?']]],
  },
  3: {
    15: [
      ['Mock test 1 — Part 1', 1, ['Do you work or are you a student?', 'Is there anything you find difficult about it?', 'Do you usually save money or spend it?', 'Did you get pocket money when you were a child?', 'Would you ever lend money to a friend?']],
    ],
    16: [
      ['Mock test 2 — Part 1', 1, ['Do you know your neighbours well?', 'Have your neighbours ever helped you?', 'Are you good at remembering things?', 'What do you do to remember important things?', 'Does the weather affect your mood?']],
    ],
  },
};

// Quyển 2, Buổi 12: the environment table has no ruled lines in the PDF, so
// the extractor reads it as loose text.
const VOCAB_FIX = {
  2: {
    12: [
      ['climate change', 'biến đổi khí hậu', 'Climate change is making summers hotter every year.', '★'],
      ['protect the environment', 'bảo vệ môi trường', 'Everyone can do something to protect the environment.', '★'],
      ['recycle / reuse', 'tái chế / tái sử dụng', 'My building has bins to recycle plastic and paper.', '★'],
      ['eco-friendly', 'thân thiện với môi trường', 'More cafés now use eco-friendly straws.', '★★'],
      ['renewable energy', 'năng lượng tái tạo', 'Vietnam is investing in solar and wind power, which are renewable energy.', '★★'],
      ['carbon emissions', 'khí thải carbon', 'Motorbikes produce a lot of carbon emissions in big cities.', '★★'],
      ['deforestation', 'nạn phá rừng', 'Deforestation makes floods much worse in the central region.', '★★'],
      ['endangered species', 'loài có nguy cơ tuyệt chủng', 'The saola is one of the most endangered species in Vietnam.', '★★'],
      ['raise awareness (of…)', 'nâng cao nhận thức', 'Schools should raise awareness of plastic waste.', '★★★'],
      ['a sustainable lifestyle', 'lối sống bền vững', "A sustainable lifestyle doesn't have to be expensive.", '★★★'],
    ],
  },
};

module.exports = { BOOKS, CUES, MOCKS, VOCAB_FIX };
