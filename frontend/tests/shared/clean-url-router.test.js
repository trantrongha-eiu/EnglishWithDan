'use strict';

// shared/clean-url-router.js — 404.html's table: clean paths and the retired
// static pages (/reading.html, /dashboard.html?view=…) → the React app.
// Production ignores _redirects; see the file header.
const { loadScript } = require('../helpers/loadScript');

beforeAll(() => {
  loadScript('clean-url-router.js');
});

const r = (path, search, hash) => window.CleanUrlRouter.resolve(path, search, hash);
// a whole URL ("/profile.html?x=1#plan") → resolve()
const go = (url) => {
  const u = new URL(url, 'https://example.test');
  return r(u.pathname, u.search, u.hash);
};

describe('CleanUrlRouter.resolve — clean forms', () => {
  test.each([
    ['/reading/test/abc', '/app/reading?testId=abc'],
    ['/reading/test/abc/simulation', '/app/reading?testId=abc&exam=simulation'],
    ['/reading/test/abc/practice/', '/app/reading?testId=abc&exam=practice'],
    ['/reading/review/r1', '/app/reading?review=r1'],
    ['/reading/practice/p9', '/app/reading?passageId=p9'],
    ['/reading/passage/p9/simulation', '/app/reading?passageId=p9&exam=simulation'],
    ['/reading/single/passage2', '/app/reading?mode=single&category=passage2'],
    ['/reading/single', '/app/reading?mode=single'],
    ['/reading/tips', '/app/reading?mode=tips'],
    ['/reading/tips/skimming', '/app/reading?mode=tips&tip=skimming'],
    ['/listening/test/t1/simulation', '/app/listening?testId=t1&exam=simulation'],
    ['/listening/practice/s1', '/app/listening?sectionId=s1'],
    ['/listening/single/actual', '/app/listening?mode=single&part=actual'],
    ['/listening/tips/30-second-strategy', '/app/listening?mode=tips&tip=30-second-strategy'],
    ['/writing/task2/w1/simulation', '/app/writing?taskType=2&taskId=w1&exam=simulation'],
    ['/writing/task1', '/app/writing?taskType=1'],
    ['/writing/exam/practice', '/app/writing?view=exam&exam=practice'],
    ['/writing/tips/cohesion', '/app/writing?view=writing-tips&tip=cohesion'],
    ['/writing/template/opinion', '/app/task2-template?type=opinion'],
    ['/writing/task1-course/L3', '/app/writing-task1?lesson=L3'],
    ['/writing/task1-grammar', '/app/task1-practice'],
    ['/writing/task1-grammar/trend_language', '/app/task1-practice?skill=trend_language'],
    ['/speaking/tips', '/app/speaking?tab=speaking-tips'],
    ['/speaking/history', '/app/speaking?tab=history'],
    ['/speaking/question/q1', '/app/speaking?questionId=q1'],
    ['/speaking/course/SP-1', '/app/speaking-course?lesson=SP-1'],
    ['/essential-grammar/tenses', '/app/essential-grammar?lesson=tenses'],
    ['/dictation/s1', '/app/dictation?sectionId=s1'],
    ['/shadowing/keith-small-talk', '/app/shadowing?lesson=keith-small-talk'],
    ['/shadowing/keith-small-talk/', '/app/shadowing?lesson=keith-small-talk'],
    ['/admin.html', '/admin/'],
    ['/vocab/lesson/v1', '/app/dashboard/lesson/v1'],
    ['/vocabulary', '/app/dashboard'],
    ['/test-dau-vao', '/app/entrance-test.html'],
    ['/entrance-test', '/app/entrance-test.html'],
    ['/test-dau-vao/ket-qua/abc123', '/app/entrance-test.html?result=abc123'],
    ['/admin/users', '/admin/#/users'],
    ['/dmca', '/ban-quyen.html'],
    ['/de-thi-ielts-vol', '/de-thi-ielts.html'],
    ['/recent-actual-tests/', '/de-thi-ielts.html'],
  ])('%s → %s', (path, expected) => {
    expect(r(path)).toBe(expected);
  });

  test('keeps the original query string and hash', () => {
    expect(r('/reading/tips/x', '?tcat=Band', '#top')).toBe('/app/reading?mode=tips&tip=x&tcat=Band#top');
    expect(r('/vocabulary', '?view=home')).toBe('/app/dashboard');
  });

  test('does not double up a hash on admin routes', () => {
    expect(r('/admin/users', '', '#x')).toBe('/admin/#/users');
  });

  test.each([
    ['/nonexistent-page'],
    ['/nonexistent-page.html'],
    ['/reading/test'],
    ['/reading/test/abc/cheat'],
    ['/reading/single/passage9'],
    ['/listening/single/7'],
    ['/mindset/7'],
    ['/'],
    [''],
  ])('%s is a real 404 (null)', (path) => {
    expect(r(path)).toBeNull();
  });
});

// The old static pages were deleted on 2026-12-05 (their redirect stubs too):
// every link the site, an email or a bookmark ever used must still land on
// the matching /app route.
describe('CleanUrlRouter.resolve — retired static pages', () => {
  test.each([
    ['/vocab-leaderboard.html', '/app/leaderboard'],
    ['/shop', '/app/shop'],
    ['/inbox.html', '/app/inbox'],
    ['/inbox.html?msg=abc', '/app/inbox?msg=abc'],
    ['/profile', '/app/profile'],
    ['/profile.html#overview', '/app/profile'],
    ['/profile.html#inventory', '/app/profile?tab=inventory'],
    ['/profile.html#security', '/app/profile?tab=security'],
    ['/profile.html#plan', '/app/profile?focus=plan'],
    ['/profile.html#readingHistoryCard', '/app/profile?focus=readingHistoryCard'],
    ['/goal', '/app/lo-trinh'],
    ['/essential-grammar.html?lesson=a', '/app/essential-grammar?lesson=a'],
    ['/essential-grammar/present-simple', '/app/essential-grammar?lesson=present-simple'],
    ['/tuition', '/app/tuition'],
    ['/review-history.html', '/app/review-history'],
    ['/review-history.html?view=mock', '/app/review-history?view=mock'],
    ['/dictation.html', '/app/dictation'],
    ['/dictation.html?drill=spelling-1', '/app/dictation?drill=spelling-1'],
    ['/dictation/s1', '/app/dictation?sectionId=s1'],
    ['/shadowing.html?lesson=a&mode=watch', '/app/shadowing?lesson=a&mode=watch'],
    ['/shadowing/keith-small-talk/', '/app/shadowing?lesson=keith-small-talk'],
    ['/advanced-sentences.html', '/app/writing-task2-course?lesson=T2-L12'],
    ['/advanced-sentences.html?week=2&groupId=g1', '/app/writing-task2-course?lesson=T2-L12'],
    ['/writing-practice.html', '/app/writing-practice'],
    ['/writing-practice.html?level=elementary&topic=food&type=combine', '/app/writing-practice?level=elementary&topic=food&type=combine'],
    ['/task1-practice.html', '/app/task1-practice'],
    ['/task1-practice.html?skill=comparison&set=set2', '/app/task1-practice?skill=comparison&set=set2'],
    ['/speaking-part2.html', '/app/speaking-part2'],
    ['/speaking-part2.html?story=places&variant=2', '/app/speaking-part2?story=places&variant=2'],
    ['/task2-template.html', '/app/task2-template'],
    ['/writing/templates', '/app/task2-template'],
    ['/task2-template.html?type=type04&level=band7', '/app/task2-template?type=type04&level=band7'],
    ['/task2-practice.html', '/app/task2-practice'],
    ['/task2-practice.html?week=3&topicId=t1', '/app/task2-practice?week=3&topicId=t1'],
    ['/task2-practice.html?week=3&topicId=t1&write=1', '/app/task2-practice?week=3&topicId=t1&write=1'],
    ['/task2-practice/t1', '/app/task2-practice?topicId=t1'],
    ['/task2-foundations.html', '/app/task2-foundations'],
    ['/parent.html', '/app/parent.html'],
    ['/phu-huynh', '/app/parent.html'],
    ['/reading.html', '/app/reading'],
    ['/reading', '/app/reading'],
    ['/reading.html?mode=single&category=passage2', '/app/reading?mode=single&category=passage2'],
    ['/reading.html?testId=t1&exam=practice&parts=1,3', '/app/reading?testId=t1&exam=practice&parts=1,3'],
    ['/reading.html?mock=m1&skill=reading', '/app/reading?mock=m1&skill=reading'],
    ['/reading.html?passageId=p1&returnTo=%2Fmindset-course.html%3Fm%3D1', '/app/reading?passageId=p1&returnTo=%2Fmindset-course.html%3Fm%3D1'],
    ['/listening.html', '/app/listening'],
    ['/listening', '/app/listening'],
    ['/listening.html?mode=single&part=3', '/app/listening?mode=single&part=3'],
    ['/listening.html?testId=t1&exam=simulation&parts=2,4', '/app/listening?testId=t1&exam=simulation&parts=2,4'],
    ['/listening.html?sectionId=s1&part=actual', '/app/listening?sectionId=s1&part=actual'],
    ['/listening.html?gapfillId=s1', '/app/listening?gapfillId=s1'],
    ['/listening.html?mock=m1&skill=listening', '/app/listening?mock=m1&skill=listening'],
    ['/listening.html?mode=tips&tip=note-completion', '/app/listening?mode=tips&tip=note-completion'],
    ['/writing.html', '/app/writing'],
    ['/writing', '/app/writing'],
    ['/writing.html?taskType=1', '/app/writing?taskType=1'],
    ['/writing.html?taskType=2&taskId=t2&exam=simulation', '/app/writing?taskType=2&taskId=t2&exam=simulation'],
    ['/writing.html?examId=e1&exam=practice&lock=1', '/app/writing?examId=e1&exam=practice&lock=1'],
    ['/writing.html?view=writing-tips&tip=overview', '/app/writing?view=writing-tips&tip=overview'],
    ['/writing.html?mock=m1&skill=writing', '/app/writing?mock=m1&skill=writing'],
    ['/writing.html?rewrite=a1', '/app/writing?rewrite=a1'],
    ['/speaking.html', '/app/speaking'],
    ['/speaking', '/app/speaking'],
    ['/speaking.html?tab=practice&part=2&questionId=q1', '/app/speaking?tab=practice&part=2&questionId=q1'],
    ['/speaking.html?tab=history&attempt=a1', '/app/speaking?tab=history&attempt=a1'],
    ['/speaking.html?topicSet=s1&lock=1', '/app/speaking?topicSet=s1&lock=1'],
    ['/speaking.html?tab=speaking-tips&tip=part1', '/app/speaking?tab=speaking-tips&tip=part1'],
    ['/speaking.html?mock=m1&skill=speaking', '/app/speaking?mock=m1&skill=speaking'],
    ['/writing-task1.html', '/app/writing-task1'],
    ['/writing-task1.html?lesson=T1-L03&ex=T1-L03-E2', '/app/writing-task1?lesson=T1-L03&ex=T1-L03-E2'],
    ['/writing/task1-course/T1-L03', '/app/writing-task1?lesson=T1-L03'],
    ['/writing-task2-course.html?lesson=T2-L05', '/app/writing-task2-course?lesson=T2-L05'],
    ['/writing/task2-course/T2-L05', '/app/writing-task2-course?lesson=T2-L05'],
    ['/writing/task2-foundations', '/app/writing-task2-course'],
    ['/speaking-course.html?lesson=SPK-L01', '/app/speaking-course?lesson=SPK-L01'],
    ['/speaking/course/SPK-L01', '/app/speaking-course?lesson=SPK-L01'],
    ['/mindset-0.html', '/app/mindset-0'],
    ['/mindset-1.html?lesson=M1-U01-L2&after=abc', '/app/mindset-1?lesson=M1-U01-L2&after=abc'],
    ['/mindset/2/M2-U03-L1', '/app/mindset-2?lesson=M2-U03-L1'],
    ['/mock-test.html', '/app/mock-test'],
    ['/mock-test', '/app/mock-test'],
    ['/mock-test.html?mockbreak=writing', '/app/mock-test?mockbreak=writing'],
    ['/mock-test.html?mockvoid=1', '/app/mock-test?mockvoid=1'],
    ['/vocab-leaderboard', '/app/leaderboard'],
    ['/lop-hoc', '/app/classroom'],
    ['/classroom.html?tab=homework', '/app/classroom?tab=homework'],
    ['/reading-listening-strategy.html#listening', '/app/reading-listening-strategy#listening'],
    ['/entrance-test.html?result=a1', '/app/entrance-test.html?result=a1'],
    ['/test-dau-vao.html', '/app/entrance-test.html'],
    ['/noun-phrase-writing.html', '/app/writing-task1'],
    ['/student.html', '/app/dashboard'],
    ['/vocab.html', '/app/dashboard'],
    ['/daniel.html', '/courses.html'],
    ['/team.html', '/about.html'],
    ['/testimonial.html', '/'],
  ])('%s → %s', (from, to) => {
    expect(go(from)).toBe(to);
  });

  test.each([
    ['/dashboard.html', '/app/dashboard'],
    ['/dashboard', '/app/dashboard'],
    ['/dashboard.html?view=home', '/app/dashboard'],
    ['/dashboard.html?view=topics', '/app/dashboard/topics'],
    ['/dashboard.html?view=paraphrase', '/app/dashboard/paraphrase'],
    ['/dashboard.html?view=lesson&lessonId=abc', '/app/dashboard/lesson/abc'],
    ['/dashboard.html?view=unit&unit=3', '/app/dashboard/unit/3'],
    ['/dashboard.html?view=unit&unit=3&mode=multipleChoice', '/app/dashboard/unit/3?mode=quiz'],
    ['/dashboard.html?view=book&bookId=b1', '/app/dashboard/book/b1'],
    ['/dashboard.html?view=book&bookId=b1&mode=study', '/app/dashboard/book/b1'],
    ['/dashboard.html?view=book&bookId=b1&mode=fillBlank', '/app/dashboard/book/b1/practice?mode=flashcard'],
    ['/dashboard.html?action=review-due', '/app/dashboard/practice?src=due'],
    ['/dashboard.html?action=review-paraphrase', '/app/dashboard/practice?src=paraphrase'],
    ['/dashboard.html#homework-card', '/app/dashboard?focus=homework-card'],
    ['/dashboard.html?legacy=1', '/app/dashboard'],
  ])('vocab home %s → %s', (from, to) => {
    expect(go(from)).toBe(to);
  });

  test.each(['reading', 'listening', 'writing', 'speaking', 'profile', 'inbox', 'task2-practice', 'mindset-1', 'parent'])(
    '/%s.html: an old ?legacy=1 link lands in the app too (without it)', (name) => {
      const to = go(`/${name}.html`);
      expect(to.startsWith('/app/')).toBe(true);
      expect(go(`/${name}.html?legacy=1`)).toBe(to);
      expect(go(`/${name}.html?legacy=1&x=2`)).toBe(go(`/${name}.html?x=2`));
    });

  // The Entrance Test iframe runs in the app (an old page's frame lands there too)
  test.each([
    ['reading', '/app/reading?embed=entrance'],
    ['listening', '/app/listening?embed=entrance'],
  ])('/%s.html?embed=entrance → %s', (name, to) => {
    expect(go(`/${name}.html?embed=entrance`)).toBe(to);
    expect(go(`/${name}.html?legacy=1&embed=entrance`)).toBe(to);
  });
});
