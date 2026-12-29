'use strict';

// Render's static site never removes files deleted from the repo — they kept
// answering 200 on production (routing audit 2026-11-14, docs/DEPLOYMENT.md
// "Deleting a file from frontend/"). Each path below is a tombstone: an EMPTY
// file that overwrites the stale copy on deploy. Never delete these; add to
// the list when you retire another served script/style/image. Retired PAGES
// are deleted instead and resolved by the 404 router (RETIRED_PAGES below).
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

const TOMBSTONES = [
  'LICENSE.txt',
  'READ-ME.txt',
  'css/admin.css',
  'css/bootstrap.min.css',
  'css/goal.css',
  'css/speaking-course.css',
  'dashboard.js',
  'img/about.jpg',
  'img/aboveband7.jpg',
  'img/belowband6.jpg',
  'img/carousel-1.jpg',
  'img/carousel-2.jpg',
  'img/cat-1.jpg',
  'img/cat-2.jpg',
  'img/cat-3.jpg',
  'img/cat-4.jpg',
  'img/team-1.jpg',
  'img/team-2.jpg',
  'img/team-3.jpg',
  'img/team-4.jpg',
  'img/testimonial-1.jpg',
  'img/testimonial-2.jpg',
  'img/testimonial-3.jpg',
  'img/testimonial-4.jpg',
  'img/verylowscore.jpg',
  'js/addReadingTest.js',
  'js/admin.js',
  'js/advanced-sentences.js',
  'js/classroom.js',
  'js/consult-modal.js',
  'js/courses.js',
  'js/dashboard-audio.js',
  'js/dashboard-browse.js',
  'js/dashboard-classinfo.js',
  'js/dashboard-homework.js',
  'js/dashboard-lesson.js',
  'js/dashboard-mobile-sheet.js',
  'js/dashboard-mocktest.js',
  'js/dashboard-paraphrase.js',
  'js/dashboard-review.js',
  'js/dashboard-speaking-exam.js',
  'js/dashboard.js',
  'js/dictation.js',
  'js/entrance-test.js',
  'js/essential-grammar.js',
  'js/goal.js',
  'js/inbox.js',
  'js/index.js',
  'js/inventory.js',
  'js/listening-practice.js',
  'js/listening-upgrade-modal.js',
  'js/listening.js',
  'js/login.js',
  'js/main.js',
  'js/mindset-course.js',
  'js/parent.js',
  'js/profile.js',
  'js/reading-listening-strategy.js',
  'js/reading-upgrade-modal.js',
  'js/reading-v2.js',
  'js/reading.js',
  'js/register.js',
  'js/review-history.js',
  'js/shadowing.js',
  'js/shared/course-engine.js',
  'js/shared/course-result.js',
  'js/shared/entrance-test-proctor.js',
  'js/shared/exam-fullscreen.js',
  'js/shared/exam-proctor.js',
  'js/shared/fire-tier.js',
  'js/shared/highlight-remove.js',
  'js/shared/post-submit-reminder.js',
  'js/shared/review-drawer.js',
  'js/shared/safe-redirect.js',
  'js/shared/score-message.js',
  'js/shared/sentence-drill.js',
  'js/shared/time-badge.js',
  'js/shared/vocab-daily-gate.js',
  'js/shared/writing-rewrite-reminder.js',
  'js/shared/wt1-history.js',
  'js/shop.js',
  'js/speaking-course.js',
  'js/speaking-part2.js',
  'js/speaking-timer.js',
  'js/speaking-tips.js',
  'js/speaking.js',
  'js/task1-practice.js',
  'js/task2-practice.js',
  'js/task2-template.js',
  'js/tuition.js',
  'js/verify-email.js',
  'js/vocab-leaderboard.js',
  'js/vocab.js',
  'js/writing-autosave.js',
  'js/writing-practice.js',
  'js/writing-task1.js',
  'js/writing-task2-course.js',
  'js/writing-tips.js',
  'js/writing.js',
  'lib/owlcarousel/assets/owl.carousel.css',
  'lib/owlcarousel/assets/owl.carousel.min.css',
  'lib/owlcarousel/assets/owl.theme.default.css',
  'lib/owlcarousel/assets/owl.theme.default.min.css',
  'lib/owlcarousel/assets/owl.theme.green.css',
  'lib/owlcarousel/assets/owl.theme.green.min.css',
  'lib/owlcarousel/assets/owl.video.play.png',
  'lib/owlcarousel/owl.carousel.js',
  'lib/owlcarousel/owl.carousel.min.js',
  'lib/waypoints/waypoints.min.js',
  'lib/wow/wow.js',
  'lib/wow/wow.min.js',
  'listening.css',
  'reading.css',
  'reading.js',
  'sounds/incorect.mp3',
  'speaking.css',
  'style.css',
  'styles-enhanced.css',
  'writing-practice.css',
  'writing.css',
];

// Retired static pages: their redirect stubs were deleted on 2026-12-05.
// Render may still serve its last copy of one (it redirects to the same
// place); otherwise the address falls to 404.html, whose router
// (js/shared/clean-url-router.js) sends it to the /app route.
const RETIRED_PAGES = [
  'admin',
  'advanced-sentences',
  'classroom',
  'daniel',
  'dashboard',
  'dictation',
  'entrance-test',
  'essential-grammar',
  'goal',
  'inbox',
  'listening',
  'mindset-0',
  'mindset-1',
  'mindset-2',
  'mock-test',
  'noun-phrase-writing',
  'parent',
  'profile',
  'reading',
  'reading-listening-strategy',
  'review-history',
  'shadowing',
  'shop',
  'speaking',
  'speaking-course',
  'speaking-part2',
  'student',
  'task1-practice',
  'task2-foundations',
  'task2-practice',
  'task2-template',
  'team',
  'test-dau-vao',
  'testimonial',
  'tuition',
  'vocab',
  'vocab-leaderboard',
  'writing',
  'writing-practice',
  'writing-task1',
  'writing-task2-course',
];

test.each(TOMBSTONES)('%s is an empty tombstone', (rel) => {
  expect(fs.statSync(path.join(ROOT, rel)).size).toBe(0);
});

test.each(RETIRED_PAGES)('%s.html is gone and the 404 router sends it on', (name) => {
  expect(fs.existsSync(path.join(ROOT, name + '.html'))).toBe(false);
  const { loadScript } = require('./helpers/loadScript');
  if (!window.CleanUrlRouter) loadScript('clean-url-router.js');
  expect(window.CleanUrlRouter.resolve('/' + name + '.html', '', '')).toBeTruthy();
});

test('no page or script references a tombstone', () => {
  const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
  const scripts = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', 'admin', 'tests', 'lib'].includes(e.name)) continue;
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(js|css)$/.test(e.name)) scripts.push(f);
    }
  })(ROOT);
  const sources = [...pages.map((p) => path.join(ROOT, p)), ...scripts]
    .filter((f) => fs.statSync(f).size > 0)
    .map((f) => [path.relative(ROOT, f), fs.readFileSync(f, 'utf8')]);
  const hits = [];
  for (const t of TOMBSTONES) {
    const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // A URL context: quoted, after "=", or CSS url( … ) — not a "(dashboard.js)" comment.
    const re = new RegExp('(?:["\'=`]|url\\()/?' + esc + '(?=[?"\'#)`])');
    for (const [name, src] of sources) if (re.test(src)) hits.push(`${name} → ${t}`);
  }
  expect(hits).toEqual([]);
});
