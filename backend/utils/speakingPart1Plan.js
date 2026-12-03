// Speaking Part 1 of a full mock (2026-12-03), like the real exam's opening:
//   ① a Study topic  ("Work / Study" — study questions only — or "Study / Subject")
//   ② an Accommodation topic ("Home / Accommodation" or "Where you live now")
//   ③④ two other random topics (2026-12-03: was one)
// 3-4 questions each (max 4, 2026-12-03), always starting with the topic's first (opener) question
// and keeping bank order for the rest. A missing ①/② in the bank is replaced
// by another random topic so Part 1 still has 4 topics.
//
// Mirrored in frontend/js/speaking.js composeFullMockQueue() (the Speaking
// page's "Thi thử full") — keep both in step.

const STUDY_TOPIC = /stud/i;
const HOME_TOPIC = /accommodation|where you live/i;
// Not used as the 3rd topic: overlaps the two openers.
const OPENER_LIKE = /stud|accommodation|where you live|hometown|neighbo/i;
// "Work / Study" mixes work and study questions — keep the study ones.
const STUDY_QUESTION = /stud/i;

function shuffleWith(rand, arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 3-4 questions (never more than 4): the opener + 2-3 more, in bank order.
function pickTopicQuestions(rand, qs) {
  if (!qs.length) return [];
  const n = rand() < 0.5 ? 3 : 4;
  const rest = shuffleWith(rand, qs.slice(1).map((_, i) => i + 1)).slice(0, n - 1).sort((a, b) => a - b);
  return [qs[0], ...rest.map(i => qs[i])];
}

/**
 * @param {() => number} rand   0..1 random source (seeded on the server)
 * @param {Array<{topic:string, question:string}>} questions  active Part 1 questions, bank order
 * @returns the ordered Part 1 queue
 */
function composePart1(rand, questions) {
  const byTopic = new Map();
  for (const q of questions) {
    if (!byTopic.has(q.topic)) byTopic.set(q.topic, []);
    byTopic.get(q.topic).push(q);
  }
  // Work / Study → its study questions only.
  for (const [t, qs] of byTopic) {
    if (STUDY_TOPIC.test(t) && /work/i.test(t)) byTopic.set(t, qs.filter(q => STUDY_QUESTION.test(q.question)));
  }
  const topics = [...byTopic.keys()].filter(t => byTopic.get(t).length);
  const pickOne = list => (list.length ? shuffleWith(rand, list)[0] : null);

  const chosen = [];
  const study = pickOne(topics.filter(t => STUDY_TOPIC.test(t)));
  if (study) chosen.push(study);
  const home = pickOne(topics.filter(t => HOME_TOPIC.test(t) && !chosen.includes(t)));
  if (home) chosen.push(home);
  const others = shuffleWith(rand, topics.filter(t => !OPENER_LIKE.test(t)));
  // Fallback when the bank lacks an opener: any unused topic.
  const spare = shuffleWith(rand, topics.filter(t => OPENER_LIKE.test(t) && !chosen.includes(t)));
  for (const t of [...others, ...spare]) {
    if (chosen.length >= 4) break;
    if (!chosen.includes(t)) chosen.push(t);
  }
  return chosen.flatMap(t => pickTopicQuestions(rand, byTopic.get(t)));
}

module.exports = { composePart1, STUDY_TOPIC, HOME_TOPIC };
