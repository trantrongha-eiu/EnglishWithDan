'use strict';

// BXH vocab, Cửa hàng lửa and Hộp thư moved to the React app. Old links and
// bookmarks must land on the matching route. The static versions (and their
// ?legacy=1 fallback) were retired 2026-12-04: ?legacy=1 now lands in the app too.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function redirectOf(file, url) {
  const html = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const script = html.match(/<script>\s*\/\* This page now lives[\s\S]*?<\/script>/)[0]
    .replace(/^<script>/, '').replace(/<\/script>$/, '');
  const target = [];
  const u = new URL(url, 'https://example.test');
  vm.runInNewContext(script, { URLSearchParams, location: { pathname: u.pathname, search: u.search, hash: u.hash, replace: (x) => target.push(x) } });
  return target[0];
}

describe('static pages that moved to /app/', () => {
  it.each([
    ['vocab-leaderboard.html', '/vocab-leaderboard.html', '/app/leaderboard'],
    ['shop.html', '/shop', '/app/shop'],
    ['inbox.html', '/inbox.html', '/app/inbox'],
    ['inbox.html', '/inbox.html?msg=abc', '/app/inbox?msg=abc'],
    ['profile.html', '/profile', '/app/profile'],
    ['profile.html', '/profile.html#overview', '/app/profile'],
    ['profile.html', '/profile.html#inventory', '/app/profile?tab=inventory'],
    ['profile.html', '/profile.html#security', '/app/profile?tab=security'],
    ['profile.html', '/profile.html#plan', '/app/profile?focus=plan'],
    ['profile.html', '/profile.html#readingHistoryCard', '/app/profile?focus=readingHistoryCard'],
    ['goal.html', '/goal', '/app/profile?tab=goal'],
    ['essential-grammar.html', '/essential-grammar.html?lesson=a', '/app/essential-grammar?lesson=a'],
    ['essential-grammar.html', '/essential-grammar/present-simple', '/app/essential-grammar?lesson=present-simple'],
    ['tuition.html', '/tuition', '/app/tuition'],
    ['review-history.html', '/review-history.html', '/app/review-history'],
    ['review-history.html', '/review-history.html?view=mock', '/app/review-history?view=mock'],
    ['dictation.html', '/dictation.html', '/app/dictation'],
    ['dictation.html', '/dictation.html?drill=spelling-1', '/app/dictation?drill=spelling-1'],
    ['dictation.html', '/dictation/s1', '/app/dictation?sectionId=s1'],
    ['shadowing.html', '/shadowing.html?lesson=a&mode=watch', '/app/shadowing?lesson=a&mode=watch'],
    ['shadowing.html', '/shadowing/keith-small-talk/', '/app/shadowing?lesson=keith-small-talk'],
    ['advanced-sentences.html', '/advanced-sentences.html', '/app/advanced-sentences'],
    ['advanced-sentences.html', '/advanced-sentences.html?week=2&groupId=g1', '/app/advanced-sentences?week=2&groupId=g1'],
    ['writing-practice.html', '/writing-practice.html', '/app/writing-practice'],
    ['writing-practice.html', '/writing-practice.html?level=elementary&topic=food&type=combine', '/app/writing-practice?level=elementary&topic=food&type=combine'],
    ['task1-practice.html', '/task1-practice.html', '/app/task1-practice'],
    ['task1-practice.html', '/task1-practice.html?skill=comparison&set=set2', '/app/task1-practice?skill=comparison&set=set2'],
    ['speaking-part2.html', '/speaking-part2.html', '/app/speaking-part2'],
    ['speaking-part2.html', '/speaking-part2.html?story=places&variant=2', '/app/speaking-part2?story=places&variant=2'],
    ['task2-template.html', '/task2-template.html', '/app/task2-template'],
    ['task2-template.html', '/writing/templates', '/app/task2-template'],
    ['task2-template.html', '/task2-template.html?type=type04&level=band7', '/app/task2-template?type=type04&level=band7'],
    ['task2-practice.html', '/task2-practice.html', '/app/task2-practice'],
    ['task2-practice.html', '/task2-practice.html?week=3&topicId=t1', '/app/task2-practice?week=3&topicId=t1'],
    ['task2-practice.html', '/task2-practice.html?week=3&topicId=t1&write=1', '/app/task2-practice?week=3&topicId=t1&write=1'],
    ['task2-practice.html', '/task2-practice/t1', '/app/task2-practice?topicId=t1'],
    ['task2-foundations.html', '/task2-foundations.html', '/app/task2-foundations'],
    ['parent.html', '/parent.html', '/app/parent.html'],
    ['parent.html', '/phu-huynh', '/app/parent.html'],
    ['reading.html', '/reading.html', '/app/reading'],
    ['reading.html', '/reading', '/app/reading'],
    ['reading.html', '/reading.html?mode=single&category=passage2', '/app/reading?mode=single&category=passage2'],
    ['reading.html', '/reading.html?testId=t1&exam=practice&parts=1,3', '/app/reading?testId=t1&exam=practice&parts=1,3'],
    ['reading.html', '/reading.html?mock=m1&skill=reading', '/app/reading?mock=m1&skill=reading'],
    ['reading.html', '/reading.html?passageId=p1&returnTo=%2Fmindset-course.html%3Fm%3D1', '/app/reading?passageId=p1&returnTo=%2Fmindset-course.html%3Fm%3D1'],
    ['listening.html', '/listening.html', '/app/listening'],
    ['listening.html', '/listening', '/app/listening'],
    ['listening.html', '/listening.html?mode=single&part=3', '/app/listening?mode=single&part=3'],
    ['listening.html', '/listening.html?testId=t1&exam=simulation&parts=2,4', '/app/listening?testId=t1&exam=simulation&parts=2,4'],
    ['listening.html', '/listening.html?sectionId=s1&part=actual', '/app/listening?sectionId=s1&part=actual'],
    ['listening.html', '/listening.html?gapfillId=s1', '/app/listening?gapfillId=s1'],
    ['listening.html', '/listening.html?mock=m1&skill=listening', '/app/listening?mock=m1&skill=listening'],
    ['listening.html', '/listening.html?mode=tips&tip=note-completion', '/app/listening?mode=tips&tip=note-completion'],
    ['writing.html', '/writing.html', '/app/writing'],
    ['writing.html', '/writing', '/app/writing'],
    ['writing.html', '/writing.html?taskType=1', '/app/writing?taskType=1'],
    ['writing.html', '/writing.html?taskType=2&taskId=t2&exam=simulation', '/app/writing?taskType=2&taskId=t2&exam=simulation'],
    ['writing.html', '/writing.html?examId=e1&exam=practice&lock=1', '/app/writing?examId=e1&exam=practice&lock=1'],
    ['writing.html', '/writing.html?view=writing-tips&tip=overview', '/app/writing?view=writing-tips&tip=overview'],
    ['writing.html', '/writing.html?mock=m1&skill=writing', '/app/writing?mock=m1&skill=writing'],
    ['writing.html', '/writing.html?rewrite=a1', '/app/writing?rewrite=a1'],
    ['speaking.html', '/speaking.html', '/app/speaking'],
    ['speaking.html', '/speaking', '/app/speaking'],
    ['speaking.html', '/speaking.html?tab=practice&part=2&questionId=q1', '/app/speaking?tab=practice&part=2&questionId=q1'],
    ['speaking.html', '/speaking.html?tab=history&attempt=a1', '/app/speaking?tab=history&attempt=a1'],
    ['speaking.html', '/speaking.html?topicSet=s1&lock=1', '/app/speaking?topicSet=s1&lock=1'],
    ['speaking.html', '/speaking.html?tab=speaking-tips&tip=part1', '/app/speaking?tab=speaking-tips&tip=part1'],
    ['speaking.html', '/speaking.html?mock=m1&skill=speaking', '/app/speaking?mock=m1&skill=speaking'],
    ['writing-task1.html', '/writing-task1.html', '/app/writing-task1'],
    ['writing-task1.html', '/writing-task1.html?lesson=T1-L03&ex=T1-L03-E2', '/app/writing-task1?lesson=T1-L03&ex=T1-L03-E2'],
    ['writing-task1.html', '/writing/task1-course/T1-L03', '/app/writing-task1?lesson=T1-L03'],
    ['writing-task2-course.html', '/writing-task2-course.html?lesson=T2-L05', '/app/writing-task2-course?lesson=T2-L05'],
    ['writing-task2-course.html', '/writing/task2-course/T2-L05', '/app/writing-task2-course?lesson=T2-L05'],
    ['writing-task2-course.html', '/writing/task2-foundations', '/app/writing-task2-course'],
    ['speaking-course.html', '/speaking-course.html?lesson=SPK-L01', '/app/speaking-course?lesson=SPK-L01'],
    ['speaking-course.html', '/speaking/course/SPK-L01', '/app/speaking-course?lesson=SPK-L01'],
    ['mindset-0.html', '/mindset-0.html', '/app/mindset-0'],
    ['mindset-1.html', '/mindset-1.html?lesson=M1-U01-L2&after=abc', '/app/mindset-1?lesson=M1-U01-L2&after=abc'],
    ['mindset-2.html', '/mindset/2/M2-U03-L1', '/app/mindset-2?lesson=M2-U03-L1'],
    ['mock-test.html', '/mock-test.html', '/app/mock-test'],
    ['mock-test.html', '/mock-test', '/app/mock-test'],
    ['mock-test.html', '/mock-test.html?mockbreak=writing', '/app/mock-test?mockbreak=writing'],
    ['mock-test.html', '/mock-test.html?mockvoid=1', '/app/mock-test?mockvoid=1'],
  ])('%s: %s → %s', (file, url, to) => {
    expect(redirectOf(file, url)).toBe(to);
  });

  it.each(['vocab-leaderboard.html', 'shop.html', 'inbox.html', 'profile.html', 'tuition.html', 'review-history.html', 'dictation.html', 'shadowing.html', 'goal.html', 'essential-grammar.html', 'advanced-sentences.html', 'writing-practice.html', 'task1-practice.html', 'speaking-part2.html', 'task2-template.html', 'task2-practice.html', 'reading.html', 'listening.html', 'writing.html', 'speaking.html', 'writing-task1.html', 'writing-task2-course.html', 'speaking-course.html', 'mindset-0.html', 'mindset-1.html', 'mindset-2.html', 'mock-test.html', 'parent.html', 'task2-foundations.html', 'reading-listening-strategy.html'])('%s: an old ?legacy=1 link lands in the app too (without it)', (file) => {
    const to = redirectOf(file, `/${file}`);
    expect(to.startsWith('/app/')).toBe(true);
    expect(redirectOf(file, `/${file}?legacy=1`)).toBe(to);
    expect(redirectOf(file, `/${file}?legacy=1&x=2`)).toBe(redirectOf(file, `/${file}?x=2`));
  });

  // The Entrance Test iframe runs in the app now (an old page's frame lands there too)
  it.each([
    ['reading.html', '/app/reading?embed=entrance'],
    ['listening.html', '/app/listening?embed=entrance'],
  ])('%s?embed=entrance → %s', (file, to) => {
    expect(redirectOf(file, `/${file}?embed=entrance`)).toBe(to);
    expect(redirectOf(file, `/${file}?legacy=1&embed=entrance`)).toBe(to);
  });
});
