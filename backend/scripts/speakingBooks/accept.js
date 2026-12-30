// Error-correction items: other sentences that are ALSO correct English, by
// prompt (all 3 books). Short / full forms need no entry — the grader treats
// "it's" and "it is" as the same (wt1GradingService, exactMatch).
'use strict';

module.exports = {
  // ── Quyển 1 ──
  'My brother work at a bank.': ['My brother is working at a bank.'],
  'I am used to go fishing with my grandfather.': ['I am used to going fishing with my grandfather.'],
  'The new mall is more bigger than the old one.': ['The new mall is much bigger than the old one.', 'The new mall is far bigger than the old one.'],
  'Living in the countryside is more cheaper.': ['Living in the countryside is much cheaper.', 'Living in the countryside is far cheaper.'],
  'The city is much busy than before.': ['The city is busier than before.', 'The city is much more busy than before.'],
  'I prefer markets than supermarkets.': ['I prefer markets rather than supermarkets.', 'I prefer markets over supermarkets.'],
  'I go usually jogging in the park.': ['Usually, I go jogging in the park.', 'I go jogging in the park usually.'],
  "I'm going to joining a club.": ["I'm joining a club.", "I'm going to be joining a club."],
  'The best way is set a good example.': ['The best way is setting a good example.'],
  'I never have been to a concert.': ['I have never gone to a concert.'],
  'Elephant is huge.': ['The elephant is huge.', 'An elephant is huge.'],
  'Pet can make people less lonely.': ['A pet can make people less lonely.'],
  'I have a friend he lives in Hanoi.': ['I have a friend and he lives in Hanoi.', 'I have a friend that lives in Hanoi.', 'I have a friend living in Hanoi.'],
  'It make from rice.': ['It is made with rice.'],

  // ── Quyển 2 ──
  "It's a building which it was built by the French.": ["It's a building that was built by the French.", "It's a building built by the French."],
  'This is the café which I study.': ['This is the café in which I study.', 'This is the café I study in.'],
  'I have an aunt which works in that building.': ['I have an aunt that works in that building.'],
  "It's a market where sells fresh fish.": ["It's a market where they sell fresh fish.", "It's a market where people sell fresh fish."],
  'Last week my team won the other team 3–1.': ['Last week my team won against the other team 3–1.', 'Last week my team defeated the other team 3–1.'],
  'While we were waiting for the race, it was start to rain.': ['While we were waiting for the race, it was starting to rain.'],
  'When the match finished, everyone was cheer.': ['When the match finished, everyone was cheering.'],
  'By the time I woke up, my friends leave the hotel.': ['By the time I woke up, my friends had already left the hotel.'],
  'If I go to Iceland, I would see the Northern Lights.': ['If I go to Iceland, I will see the Northern Lights.'],
  'If I went there, I will stay in a tent.': ['If I go there, I will stay in a tent.'],
  'They will lose customers unless they don\'t improve their service.': ["They will lose customers if they don't improve their service."],
  'Part-time jobs are good provided students have enough time to studying.': ['Part-time jobs are good provided students have enough time for studying.'],
  'Every morning, my mum would took me to school by bike.': ['Every morning, my mum took me to school by bike.', 'Every morning, my mum used to take me to school by bike.'],
  'It would be better if classes are smaller.': ['It will be better if classes are smaller.'],
  'Gifts are more expensiver than before.': ['Gifts are much more expensive than before.'],
  'I have never travel abroad.': ['I have never traveled abroad.'],
  'Last week we won the other team.': ['Last week we won against the other team.', 'Last week we defeated the other team.'],
  'While I waited, it was starting to rain.': ['While I waited, it started to rain.', 'While I was waiting, it was starting to rain.'],

  // ── Quyển 3 ──
  "She's someone who I really look up to her.": ["She's someone whom I really look up to.", 'I really look up to her.'],
  'The service is much more better now.': ['The service is better now.', 'The service is far better now.'],
  'If schools banned phones, students will use them secretly.': ['If schools ban phones, students will use them secretly.'],
  'If everyone stopped driving, the air will be cleaner.': ['If everyone stops driving, the air will be cleaner.'],
  "It is dangerous unless you don't use it carefully.": ["It is dangerous if you don't use it carefully."],
  'By 2050, the sea level will risen a lot.': ['By 2050, the sea level will rise a lot.'],
  'Do you mean should the government pay?': ['Do you mean the government should pay?', 'Do you mean that the government should pay?'],
  'I had a big stress before the exam.': ['I had a lot of stress before the exam.', 'I felt very stressed before the exam.', 'I was stressed before the exam.'],
  "I don't sleep enough sleep.": ["I don't sleep enough.", "I don't have enough sleep."],
  'I love the street food in Bangkok. (What… is…)': ['What I love is the street food in Bangkok.'],
  'Ha Long Bay attracts millions of visitors every year. It is a UNESCO site. (which)': ['Ha Long Bay, which attracts millions of visitors every year, is a UNESCO site.'],
  'What I like about Da Nang is the beaches are clean.': ['What I like about Da Nang is the clean beaches.'],
  'It was my mother who she suggested the trip.': ['It was my mother that suggested the trip.'],
  'It is said that tourism is bring many jobs.': ['It is said that tourism is bringing many jobs.'],
};
