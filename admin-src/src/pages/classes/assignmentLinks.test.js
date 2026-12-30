import { describe, it, expect } from 'vitest';
import { studentPathFor, mockBundleUrls } from './assignmentLinks';

describe('studentPathFor', () => {
  it('links id-keyed resources by resourceId', () => {
    expect(studentPathFor({ resourceType: 'listening_gapfill', resourceId: 'abc' })).toBe('/app/listening?gapfillId=abc');
    expect(studentPathFor({ resourceType: 'task2_practice', resourceId: 'abc' })).toBe('/app/writing?taskType=2&taskId=abc');
  });

  it('uses resourceCode for code/week-keyed pages', () => {
    expect(studentPathFor({ resourceType: 'writing_course_lesson', resourceId: 'x', resourceCode: 'WR3-L04' })).toBe('/app/writing-3?lesson=WR3-L04');
    expect(studentPathFor({ resourceType: 'speaking_course_lesson', resourceId: 'x', resourceCode: 'SP2-L05' })).toBe('/app/speaking-2?lesson=SP2-L05');
    expect(studentPathFor({ resourceType: 'speaking_course_lesson', resourceId: 'x', resourceCode: 'SPK-A' })).toBe('/app/speaking-1');
    expect(studentPathFor({ resourceType: 'task2', resourceId: 'x', resourceCode: '9' })).toBe('/app/task2-practice?week=9&topicId=x');
    expect(studentPathFor({ resourceType: 'speaking_part2', resourceId: 'x', resourceCode: 'places' })).toBe('/app/speaking-part2?story=places');
    expect(studentPathFor({ resourceType: 'task1_grammar_set2', resourceId: 'x', resourceCode: 'comparison' })).toBe('/app/task1-practice?skill=comparison&set=set2');
    expect(studentPathFor({ resourceType: 'task1_grammar', resourceId: 'x', resourceCode: 'comparison' })).toBe('/app/task1-practice?skill=comparison');
  });

  it('falls back to a catalog row _id (editor picker)', () => {
    expect(studentPathFor({ resourceType: 'speaking', _id: 'q1' })).toBe('/app/speaking?questionId=q1');
    expect(studentPathFor({ resourceType: 'speaking_topic', _id: 'q1' })).toBe('/app/speaking?topicSet=q1');
    expect(studentPathFor({ resourceType: 'mindset_exam_speaking', _id: 'l1', resourceCode: 'M1-MID-L1' })).toBe('/app/speaking?mindsetExam=M1-MID-L1&hw=1');
  });

  it('adds the assigned passages/sections of a full test', () => {
    expect(studentPathFor({ resourceType: 'listening_test', resourceId: 't', parts: [1, 2, 4] })).toBe('/app/listening?testId=t&parts=1,2,4');
    expect(studentPathFor({ resourceType: 'reading_test', resourceId: 't', parts: [] })).toBe('/app/reading?testId=t');
  });

  it('returns null for unknown types', () => {
    expect(studentPathFor({ resourceType: 'nope', resourceId: 'x' })).toBeNull();
  });
});

describe('mockBundleUrls', () => {
  it('links each skill of a fixed bundle', () => {
    const u = mockBundleUrls({ listeningTestId: 'l', readingTestId: 'r', writingExamId: 'w', speakingQuestionId: 's' });
    expect(u.listeningTestId).toMatch(/\/app\/listening\?testId=l$/);
    expect(u.writingExamId).toMatch(/\/app\/writing\?examId=w$/);
    expect(u.speakingQuestionId).toMatch(/\/app\/speaking\?questionId=s$/);
  });

  it('carries the picked Listening sections / Reading passages', () => {
    const u = mockBundleUrls({ listeningTestId: 'l', readingTestId: 'r', listeningParts: [2, 3], readingParts: [1] });
    expect(u.listeningTestId).toMatch(/\?testId=l&parts=2,3$/);
    expect(u.readingTestId).toMatch(/\?testId=r&parts=1$/);
  });
});
