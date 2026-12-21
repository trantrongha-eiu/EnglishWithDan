'use strict';

// 🎤 Speaking part of the Mindset midterm / final tests — the default
// questions of each test (lesson code → set). A separate short test
// (3–5 minutes, never more — user rule 2026-12-21; shaped like IELTS
// Speaking: Part 1 → Part 2 cue card → Part 3), taken on the Speaking page
// (/app/speaking?mindsetExam=<code>) and AI-graded there as one session,
// the grade held until a teacher confirms it. No access code.
//
// Size: 4 Part 1 questions (2 topics × 2) + 1 cue card + 2 Part 3
// questions. With the answer caps in courseExamSpeakingService.TIMING
// (25″ / 60″ / 40″) the worst-case speaking time is ~4½ minutes, plus up to
// 2 minutes' preparation for the cue card (not counted in the 5-minute cap).
//
// Every set is original, written from the TOPICS + GRAMMAR of that range of
// units (the books' own speaking prompts are not copied):
//   M0 (Foundation) Mid U1–5 daily life, home, hobbies, travel, food ·
//                   present simple / continuous, past simple
//                   Final U6–10 town & transport, jobs & study, health,
//                   language, science & technology · comparatives,
//                   should / have to, going to, will
//   M1 Mid U1–4 relationships, places & buildings, education & employment,
//               food & drink · Final U5–8 consumerism, leisure & sport,
//               fame & the media, the natural world
//   M2 Mid U1–4 the man-made environment, leisure & recreation, the news
//               & media, travel & transport · Final U5–8 business & work,
//               the natural environment, education systems, festivals
//
// Teachers can change a test's questions on /admin/mindset-exams; that copy
// is stored in CourseExamSpeaking and wins over the default here
// (courseExamSpeakingService.configOf). "Khôi phục mặc định" deletes it.
//
// Shape: part1 [{ topic, questions[] }] · part2 { topic, question,
// bullets[] } · part3 { topic, questions[] }.

module.exports = {
  'M0-MID-L1': {
    part1: [
      { topic: 'Daily life', questions: [
        'What time do you usually get up on weekdays?',
        'What do you usually do in the evening?',
      ] },
      { topic: 'Your home', questions: [
        'Do you live in a house or a flat?',
        'What is your favourite room at home? Why?',
      ] },
    ],
    part2: {
      topic: 'A holiday',
      question: 'Describe a holiday you enjoyed.',
      bullets: ['where you went', 'who you went with', 'what you did there'],
      explain: 'why you enjoyed this holiday',
    },
    part3: { topic: 'Food and travel', questions: [
      'What food do people in your country usually eat at home?',
      'Why do many people like travelling to other countries?',
    ] },
  },

  'M0-FIN-L1': {
    part1: [
      { topic: 'Your town', questions: [
        'What is your hometown like?',
        'How do you usually travel around your town?',
      ] },
      { topic: 'Learning English', questions: [
        'Why are you learning English?',
        'What is the most difficult thing about learning English for you?',
      ] },
    ],
    part2: {
      topic: 'A future job',
      question: 'Describe a job you would like to do in the future.',
      bullets: ['what the job is', 'what people in this job have to do', 'what you are going to do to get this job'],
      explain: 'why you would like to do this job',
    },
    part3: { topic: 'Health and technology', questions: [
      'What should people do to stay healthy?',
      'How has technology changed the way students study?',
    ] },
  },

  'M1-MID-L1': {
    part1: [
      { topic: 'Family and friends', questions: [
        'Do you spend a lot of time with your family?',
        'Who is your best friend, and how did you meet?',
      ] },
      { topic: 'Buildings', questions: [
        'What is your favourite building in your city?',
        'Do you prefer old buildings or modern buildings? Why?',
      ] },
    ],
    part2: {
      topic: 'A helpful person',
      question: 'Describe a person who has helped you with your studies or work.',
      bullets: ['who this person is', 'how you know this person', 'how he or she helped you'],
      explain: 'how you feel about this person',
    },
    part3: { topic: 'Education and food', questions: [
      'What makes a good teacher?',
      'How have people\'s eating habits changed in your country in recent years?',
    ] },
  },

  'M1-FIN-L1': {
    part1: [
      { topic: 'Shopping', questions: [
        'Do you enjoy shopping? Why or why not?',
        'Do you prefer shopping online or in shops?',
      ] },
      { topic: 'Sport', questions: [
        'What sports do you like to watch or play?',
        'Did you do much sport when you were a child?',
      ] },
    ],
    part2: {
      topic: 'A natural place',
      question: 'Describe a beautiful natural place you have visited.',
      bullets: ['where it is', 'when you went there', 'what you did there'],
      explain: 'why you think this place is beautiful',
    },
    part3: { topic: 'Fame and nature', questions: [
      'Why do so many young people want to be famous?',
      'What can ordinary people do to protect the natural world?',
    ] },
  },

  'M2-MID-L1': {
    part1: [
      { topic: 'Where you live', questions: [
        'Do you live in a city or in the countryside?',
        'What would you like to change about the area where you live?',
      ] },
      { topic: 'The news', questions: [
        'How do you usually get the news?',
        'Do you prefer reading the news or watching it? Why?',
      ] },
    ],
    part2: {
      topic: 'A journey',
      question: 'Describe a journey you remember well.',
      bullets: ['where you were going', 'how you travelled', 'what happened during the journey'],
      explain: 'why you remember this journey',
    },
    part3: { topic: 'Cities and the media', questions: [
      'How have cities in your country changed in the last twenty years?',
      'Do you trust the news you see on social media? Why or why not?',
    ] },
  },

  'M2-FIN-L1': {
    part1: [
      { topic: 'Work or study', questions: [
        'Do you work, or are you a student?',
        'What do you like most about your work or your studies?',
      ] },
      { topic: 'Festivals', questions: [
        'What is the most important festival in your country?',
        'How do you usually celebrate it?',
      ] },
    ],
    part2: {
      topic: 'A celebration',
      question: 'Describe a traditional festival or celebration you enjoyed.',
      bullets: ['what it was', 'when and where it took place', 'what people did'],
      explain: 'why you enjoyed it',
    },
    part3: { topic: 'Education and business', questions: [
      'What are the advantages of studying abroad?',
      'What should companies do to protect the environment?',
    ] },
  },
};
