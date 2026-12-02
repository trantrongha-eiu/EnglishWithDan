import { describe, it, expect } from 'vitest';
import { parseExternalFeedback } from './externalAi';

const W = ['taskAchievement', 'coherence', 'lexical', 'grammar'];
const S = ['fluency', 'vocabulary', 'grammar', 'pronunciation'];

describe('parseExternalFeedback', () => {
  it('reads a writing JSON reply (inside a ```json fence) into band, criteria and comment', () => {
    const reply = 'Here is the grade:\n```json\n' + JSON.stringify({
      scores: { taskAchievement: 6, coherence: 6.4, lexical: 5.5, grammar: 5 },
      overallBand: 5.5, feedbackVi: 'Đủ ý nhưng thiếu so sánh.',
      corrections: [{ original: 'increase to 20%', corrected: 'increased to 20%', note: 'thì quá khứ' }],
      missingStructures: ['respectively'],
    }) + '\n```';
    const r = parseExternalFeedback(reply, 'writing', W);
    expect(r.parsed).toBe(true);
    expect(r.band).toBe(5.5);
    expect(r.scores).toEqual({ taskAchievement: 6, coherence: 6.5, lexical: 5.5, grammar: 5 });
    expect(r.note).toContain('Đủ ý nhưng thiếu so sánh.');
    expect(r.note).toContain('increase to 20% → increased to 20% (thì quá khứ)');
    expect(r.note).toContain('Cấu trúc còn thiếu: respectively');
  });

  it('reads the speaking criteria schema; pronunciation null stays empty', () => {
    const r = parseExternalFeedback(JSON.stringify({
      criteria: {
        fluencyCoherence: { band: 6, feedback: 'Trôi chảy.' },
        lexicalResource: { band: 5.5, limitations: [{ studentQuote: 'very much happy', correction: 'very happy' }] },
        grammaticalRangeAccuracy: { band: 6 },
        pronunciation: { band: null },
      },
      overallFeedback: 'Khá tốt.', priorityImprovements: ['Mở rộng ý'],
    }), 'speaking', S);
    expect(r.scores).toEqual({ fluency: 6, vocabulary: 5.5, grammar: 6, pronunciation: '' });
    expect(r.band).toBe('');
    expect(r.note).toMatch(/Khá tốt\.[\s\S]*Trôi chảy\.[\s\S]*very much happy → very happy[\s\S]*Mở rộng ý/);
  });

  it('finds the grading JSON among chatter with braces, smart quotes and trailing commas', () => {
    const reply = 'Format: {band} per criterion. Example {"x":1}\n'
      + '{ “scores”: { “taskAchievement”: “Band 6”, “coherence”: 6, “lexical”: “5,5”, “grammar”: 5, }, “overallBand”: 6, “feedbackVi”: “Tốt {nhưng} cần số liệu.”, }\n'
      + 'Hope this helps {:}';
    const r = parseExternalFeedback(reply, 'writing', W);
    expect(r.parsed).toBe(true);
    expect(r.band).toBe(6);
    expect(r.scores).toEqual({ taskAchievement: 6, coherence: 6, lexical: 5.5, grammar: 5 });
    expect(r.note).toContain('Tốt {nhưng} cần số liệu.');
  });

  it('plain text becomes the comment', () => {
    const r = parseExternalFeedback('  Bài viết tốt, cần thêm số liệu.  ', 'writing', W);
    expect(r).toMatchObject({ parsed: false, band: '', note: 'Bài viết tốt, cần thêm số liệu.' });
  });
});

describe('parseExternalFeedback — highlights', () => {
  it('reads "highlights" (🔴 error / 🟡 unnatural), dedupes and drops empty quotes', () => {
    const r = parseExternalFeedback('```json\n' + JSON.stringify({
      overallFeedback: 'Ok',
      highlights: [
        { quote: 'I am agree', type: 'error', fix: 'I agree', note: 'agree là động từ' },
        { quote: 'very very happy', type: 'unnatural', fix: 'thrilled' },
        { quote: 'i am agree', type: 'error' },
        { quote: '', fix: 'x' },
      ],
    }) + '\n```', 'speaking', S);
    expect(r.highlights).toEqual([
      { quote: 'I am agree', type: 'error', fix: 'I agree', note: 'agree là động từ' },
      { quote: 'very very happy', type: 'unnatural', fix: 'thrilled', note: '' },
    ]);
  });

  it('falls back to criteria limitations + natural:false lexical features', () => {
    const r = parseExternalFeedback(JSON.stringify({
      criteria: {
        grammaticalRangeAccuracy: { band: 6, limitations: [{ studentQuote: 'he go', correction: 'he goes', explanation: 'chia động từ' }] },
        lexicalResource: { band: 6, features: { collocations: [{ studentQuote: 'make a photo', natural: false, assessment: 'take a photo' }, { studentQuote: 'heavy rain', natural: true }] } },
      },
    }), 'speaking', S);
    expect(r.highlights).toEqual([
      { quote: 'he go', type: 'error', fix: 'he goes', note: 'chia động từ' },
      { quote: 'make a photo', type: 'unnatural', fix: '', note: 'take a photo' },
    ]);
  });

  it('plain-text replies have no highlights', () => {
    expect(parseExternalFeedback('Good job', 'speaking', S).highlights).toEqual([]);
  });
});

describe('overallFromScores', () => {
  it('needs every writing criterion; speaking without pronunciation averages the other three', async () => {
    const { overallFromScores } = await import('./grading');
    expect(overallFromScores({ taskAchievement: 6, coherence: 6, lexical: 6, grammar: '' }, W)).toBe(null);
    expect(overallFromScores({ fluency: 6, vocabulary: 5.5, grammar: 5.5, pronunciation: '' }, S)).toBe(5.5);
    expect(overallFromScores({ fluency: 6, vocabulary: 6, grammar: '', pronunciation: '' }, S)).toBe(null);
    expect(overallFromScores({ fluency: 7, vocabulary: 7, grammar: 6, pronunciation: 6 }, S)).toBe(6.5);
  });
});
