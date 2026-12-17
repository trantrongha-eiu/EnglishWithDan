import { describe, it, expect } from 'vitest';
import { PRINT_TEST_PROMPT, PRINT_SAME_PROMPT, buildPrintTestPrompt, exerciseToText } from './printTestPrompt';

const lesson = {
  code: 'M0-FIN-L1', title: 'Final Test (Unit 6–10)', durationMinutes: 80,
  exam: {
    minutes: 80,
    parts: [{ key: 'listening', title: 'Listening', minutes: 20 }, { key: 'reading', title: 'Reading', minutes: 25 }],
    audio: [{ key: 'S1', title: 'A job interview', maxPlays: 2, transcript: 'COACH: You can only work twenty hours.' },
      { key: 'S9', title: 'unused', transcript: 'NOT USED' }],
  },
};
const exercises = [
  { code: 'E01', type: 'gap_fill', title: 'Listening — Questions 1–2', examPart: 'listening', examAudio: 'S1', points: 2,
    instruction: 'Write ONE WORD.', items: [{ id: 'g1', prompt: 'Surname: Anna ____', blanks: [{ accept: ['Kowalski'] }], explanation: 'spelt out' }] },
  { code: 'E02', type: 'mcq', title: 'Reading Passage 1', examPart: 'reading',
    stimulus: { kind: 'passage', text: 'Lan is 19.' },
    items: [{ id: 'q1', prompt: 'How old is Lan?', options: [{ id: 'A', text: '18' }, { id: 'B', text: '19' }], answer: 'B' }] },
  { code: 'E03', type: 'mcq', title: 'Reading Passage 1 (more)', examPart: 'reading',
    stimulus: { kind: 'passage', text: 'Lan is 19.' }, items: [] },
];

describe('buildPrintTestPrompt', () => {
  const msg = buildPrintTestPrompt({ courseTitle: 'Mindset Foundation', lesson, exercises });

  it('starts with the fixed prompt and lists the lesson', () => {
    expect(msg.startsWith(PRINT_TEST_PROMPT)).toBe(true);
    expect(msg).toContain('Course: Mindset Foundation');
    expect(msg).toContain('Lesson: Final Test (Unit 6–10)');
    expect(msg).toContain('Total time: 80 minutes');
    expect(msg).toContain('- Listening (20 minutes)');
  });

  it('includes only the transcripts the chosen exercises use', () => {
    expect(msg).toContain('## Recording S1 — A job interview (played 2 times)');
    expect(msg).toContain('You can only work twenty hours.');
    expect(msg).not.toContain('NOT USED');
  });

  it('writes questions with options, keys and explanations', () => {
    expect(msg).toContain('1. Surname: Anna ____\n   Answer: Kowalski\n   Why: spelt out');
    expect(msg).toContain('1. How old is Lan?\n   A. 18\n   B. 19\n   Answer: B');
    expect(msg).toContain('Section: Listening · Recording: S1 — A job interview · 2 points');
  });

  it('writes a passage shared by several exercises once', () => {
    expect(msg.split('Lan is 19.').length - 1).toBe(1);
    expect(msg).toContain('Text: (the same text as Exercise 2)');
  });

  it('mode "same" asks to keep the site test word for word, same material', () => {
    const same = buildPrintTestPrompt({ courseTitle: 'Mindset Foundation', lesson, exercises, mode: 'same' });
    expect(same.startsWith(PRINT_SAME_PROMPT)).toBe(true);
    expect(same).toContain('Do NOT change any content');
    expect(same).not.toContain('Write NEW content');
    expect(same.slice(PRINT_SAME_PROMPT.length)).toBe(msg.slice(PRINT_TEST_PROMPT.length));
    expect(buildPrintTestPrompt({ courseTitle: 'X', lesson, exercises, mode: 'bogus' }).startsWith(PRINT_TEST_PROMPT)).toBe(true);
  });

  it('adds the teacher note only when given', () => {
    expect(msg).not.toContain("TEACHER'S EXTRA REQUESTS");
    const withNote = buildPrintTestPrompt({ courseTitle: 'X', lesson, exercises, note: 'Only 30 minutes' });
    expect(withNote).toContain("# TEACHER'S EXTRA REQUESTS (these override the rules above)\n\nOnly 30 minutes");
  });
});

describe('exerciseToText', () => {
  it('handles categorize, ordering and writing rubrics', () => {
    expect(exerciseToText({ type: 'categorize', title: 'Sort', categories: [{ id: 'g1', label: 'add -s' }],
      items: [{ text: 'run', category: 'g1' }] }, 4)).toContain('1. run → add -s');
    expect(exerciseToText({ type: 'ordering', title: 'Order', items: [{ tokens: ['up', 'He', 'gets'], answer: ['He', 'gets', 'up'] }] }, 1))
      .toContain('1. Words: up / He / gets\n   Answer: He gets up');
    const w = exerciseToText({ type: 'paragraph_writing', title: 'Email', rubric: { minWords: 80, maxWords: 100, checklist: ['Greeting'], sampleAnswer: 'Hi Tom,' } }, 12);
    expect(w).toContain('Length: 80–100 words');
    expect(w).toContain('   - Greeting');
    expect(w).toMatch(/Model answer:\n\s+Hi Tom,/);
  });

  it('marks pictures instead of sending image links', () => {
    const t = exerciseToText({ type: 'mcq', title: 'Pic', stimulus: { kind: 'image', caption: 'A kitchen', imageUrl: 'https://x/y.png' }, items: [] }, 1);
    expect(t).toContain('[picture]');
    expect(t).not.toContain('https://x/y.png');
  });
});
