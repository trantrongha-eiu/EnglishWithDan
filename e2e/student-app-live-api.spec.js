// @ts-check
/**
 * The pages moved to the React app, against the REAL backend (in-memory
 * MongoDB) instead of a mock, so a wrong guess about an API's answer shows up.
 * The microphone is Chromium's fake device: recording and "Giọng của tôi" are
 * real, only the speech-to-text is stubbed.
 *
 * Run: npm run test:e2e -- student-app-live-api
 *      E2E_REAL_YT=1 uses the real YouTube player (needs network).
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const BACKEND = path.join(ROOT, 'backend');
const FRONTEND = path.resolve(process.env.E2E_FRONTEND || path.join(ROOT, 'frontend'));
const PROD_API = 'https://englishwithdan.onrender.com';
const PORT = 3000; // an origin the backend's CORS list accepts
const BASE = `http://localhost:${PORT}`;
const REAL_YT = !!process.env.E2E_REAL_YT;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
};

const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));
const model = (name) => require(path.join(BACKEND, 'models', name));
const lessonData = require(path.join(BACKEND, 'scripts', 'data', 'shadowingLessons.json'))[0];

const FAKE_YOUTUBE = `
window.__yt = [];
window.YT = { PlayerState: { PLAYING: 1, PAUSED: 2 }, Player: function (el, o) {
  var frame = document.createElement('iframe');
  frame.id = 'yt-player';
  el.replaceWith(frame);
  var self = this, timer = null;
  self.t = o.playerVars.start;
  self.getCurrentTime = function () { return self.t; };
  self.seekTo = function (t) { self.t = t; };
  self.setPlaybackRate = function () {};
  self.playVideo = function () { clearInterval(timer); timer = setInterval(function () { self.t += 0.5; }, 50); o.events.onStateChange({ data: 1 }); };
  self.pauseVideo = function () { clearInterval(timer); o.events.onStateChange({ data: 2 }); };
  self.destroy = function () { clearInterval(timer); frame.remove(); };
  self.unloadModule = function () {};
  window.__yt.push(self);
  setTimeout(function () { o.events.onReady(); }, 0);
} };
if (window.onYouTubeIframeAPIReady) window.onYouTubeIframeAPIReady();`;

let mongod, apiServer, staticServer, apiBase, student, token, paidFee, unpaidFee;

test.describe.configure({ mode: 'serial' });
test.use({
  permissions: ['microphone'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] },
});

test.beforeAll(async () => {
  test.setTimeout(240 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('student_app_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  student = await users.createPremiumStudent({ username: 'e2e_app_student' });
  token = users.signTokenFor(student);

  const TuitionFee = model('TuitionFee');
  const now = new Date();
  unpaidFee = await TuitionFee.create({ studentId: student._id, feeType: 'monthly', month: now.getMonth() + 1, year: now.getFullYear(), amount: 1500000, note: 'Đợt 1' });
  paidFee = await TuitionFee.create({ studentId: student._id, feeType: 'course', courseName: 'IELTS 7.0', amount: 6000000, isPaid: true, paidDate: now });
  await model('TuitionSettings').create({ bankName: 'Vietcombank', accountName: 'TRAN VAN A', bankAccount: '0123456789', paymentNote: 'Ghi họ tên\nvà tháng' });

  const oid = () => new mongoose.Types.ObjectId();
  await model('AttemptReview').create(Array.from({ length: 12 }, (_, i) => ({
    userId: student._id, attemptType: i % 2 ? 'listening' : 'reading', attemptId: oid(), status: 'completed', completedAt: now,
    mistakes: [{ questionNumber: i + 1, questionType: 'Matching', errorCategory: 'vocabulary', errorReason: 'Không biết từ' }],
  })));
  await model('MockTestAttempt').collection.insertOne({
    userId: student._id, status: 'in-progress', createdAt: now, updatedAt: now, progress: 'reading', bundle: {},
    steps: { listening: { attemptId: oid(), band: 7 }, reading: {}, writing: {}, speaking: {} },
  });
  await model('ShadowingLesson').create({ ...lessonData, segmentCount: lessonData.segments.length, isPublished: true });
  await model('EssentialGrammarLesson').create({
    category: 'Thì', lessonKey: 'present-simple', title: 'Hiện tại đơn', orderIndex: 1, isActive: true,
    blocks: [
      { type: 'overview', data: { text: 'Thì hiện tại đơn.' } },
      { type: 'practice_exercises', data: { exercises: [{ type: 'multiple_choice', question: 'He ___ tea.', options: ['drink', 'drinks'], answerIndex: 1, explanation: 'Thêm s' }] } },
      { type: 'quiz', data: { questions: [{ question: 'We ___ here.', options: ['live', 'lives'], answerIndex: 0, explanation: 'Số nhiều' }] } },
    ],
  });
  await model('WPTopic').create({ key: 'myself', title: 'Bản thân', orderIndex: 1 });
  await model('WPExercise').create([
    { topicKey: 'myself', level: 'beginner', type: 'translation', orderIndex: 1, question: 'Tôi là học sinh.', sampleAnswer: 'I am a student.', grammarPoint: 'To be' },
    { topicKey: 'myself', level: 'beginner', type: 'fill_blank', orderIndex: 2, question: 'I live ___ Hanoi.', blankAnswer: 'in', sampleAnswer: 'I live in Hanoi.', options: ['in', 'on'] },
  ]);

  await model('Task1Exercise').create([
    { skillType: 'noun_phrase', module: 1, level: 'beginner', type: 'translation', orderIndex: 1, tags: ['set1'], instruction: 'Dịch sang tiếng Anh:', questionVi: 'Số người dùng tăng.', sampleAnswers: ['The number of users rose.'], primaryAnswer: 'The number of users rose.', grammarPoint: 'Cụm danh từ' },
    { skillType: 'overview', module: 4, level: 'beginner', type: 'multiple_choice', orderIndex: 2, tags: ['set1'], instruction: 'Chọn câu overview:', questionEn: 'Which is the best overview?', options: ['Sales were 20% in 2000.', 'Overall, sales rose.'], correctOptionIndex: 1, grammarPoint: 'Overview' },
  ]);

  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.startsWith('/app/') && !p.startsWith('/app/assets/')) p = '/app/index.html';
    const file = path.join(FRONTEND, p);
    if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { send404(res); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => staticServer.listen(PORT, r));
});

test.afterAll(async () => {
  await new Promise((r) => (apiServer ? apiServer.close(r) : r()));
  await new Promise((r) => (staticServer ? staticServer.close(r) : r()));
  await breq('mongoose').disconnect();
  if (mongod) await mongod.stop();
});

async function wire(page) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith(PROD_API)) {
      try {
        const resp = await route.fetch({ url: apiBase + url.slice(PROD_API.length) });
        return await route.fulfill({ response: resp });
      } catch (e) {
        if (/disposed|closed|Target page/i.test(String(e && e.message))) return undefined;
        throw e;
      }
    }
    if (url === 'https://www.youtube.com/iframe_api' && !REAL_YT) return route.fulfill({ contentType: 'application/javascript', body: FAKE_YOUTUBE });
    if (REAL_YT && /youtube\.com|ytimg\.com|googlevideo\.com|ggpht\.com|google\.com|gstatic\.com/.test(url)) return route.continue();
    if (url.startsWith(BASE) || url.startsWith('blob:') || url.startsWith('data:')) return route.continue();
    return route.abort();
  });
  await page.addInitScript(([t, u]) => {
    localStorage.setItem('token', t);
    localStorage.setItem('user', u);
    localStorage.setItem('ews_rm_ready:' + JSON.parse(u)._id, '1'); // roadmap already built (VocabGate lock)
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
    localStorage.setItem('ews_onboarding_tour_v1_dashboard.html', '1');
    // Reads the sentence on screen back, perfectly
    window.SpeechRecognition = function () {
      const self = this;
      self.start = () => setTimeout(() => {
        const said = Object.assign([{ transcript: document.getElementById('sh-sentence').textContent }], { isFinal: true });
        self.onresult({ results: [said] });
      }, 700);
      self.stop = () => {};
    };
  }, [token, JSON.stringify({ _id: String(student._id), id: String(student._id), username: student.username, role: 'student', email: student.email, plan: 'premium', createdAt: student.createdAt })]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

test('tuition: real fees, and the transfer note reaches the server', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/tuition`);
  await expect(page.locator(`#fcard-${unpaidFee._id}`)).toContainText('Đợt 1');
  await expect(page.locator('.bank-account-num')).toContainText('0123456789');
  await expect(page.locator('#paymentNoteBody br')).toHaveCount(1);
  await page.locator(`#nbtn-${unpaidFee._id}`).click();
  await expect(page.locator(`#fcard-${unpaidFee._id} .status-notified`)).toBeVisible();
  await expect.poll(async () => (await model('TuitionFee').findById(unpaidFee._id).lean()).studentNotified).toBe(true);
  await page.locator('.paid-toggle').click();
  await expect(page.locator(`#fcard-${paidFee._id} .status-paid`)).toBeVisible();
  expect(errors).toEqual([]);
  // Otherwise the "due" reminder popup covers the next pages
  await model('TuitionFee').updateMany({ studentId: student._id }, { isPaid: true });
});

test('review history: real pages, filter and the mock test tab', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/review-history`);
  await expect(page.locator('#rhList .rh-item')).toHaveCount(10);
  await expect(page.locator('#rhPageLabel')).toHaveText('Trang 1/2');
  await page.locator('#rhNextBtn').click();
  await expect(page.locator('#rhList .rh-item')).toHaveCount(2);
  await page.locator('#rhFilterType').selectOption('reading');
  await expect(page.locator('#rhList .rh-item')).toHaveCount(6);
  await page.locator('#rhTabMock').click();
  await expect(page.locator('#mockList .mt-chip.done')).toHaveText('Listening: 7.0');
  await expect(page.locator('#mockList a', { hasText: 'Tiếp tục thi thử' })).toHaveAttribute('href', '/app/mock-test');
  expect(errors).toEqual([]);
});

test('goal tab in Hồ sơ: saved on the server and shown in the sidebar', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/profile`);
  await page.locator('.tab-btn[data-tab="goal"]').click();
  await expect(page.locator('#today-content')).not.toHaveClass(/goal-loading/);
  await page.selectOption('#f-current', '5');
  await page.selectOption('#f-target', '6.5');
  await page.fill('#f-exam', '2031-03-10');
  await page.fill('#f-weekly', '180');
  await page.fill('#f-session', '60');
  for (const d of ['mon', 'wed', 'fri']) await page.locator(`.goal-day-chip[data-day="${d}"]`).click();
  await page.click('#goal-save-btn');
  await expect(page.locator('#goal-msg')).toHaveText('Đã lưu!');
  await expect(page.locator('#targetBandDisplay')).toHaveText('6.5');
  await expect(page.locator('#summary-stats .goal-stat')).toHaveCount(6);
  await expect(page.locator('#plan-content .plan-day').first()).toBeVisible({ timeout: 15000 });
  const saved = await model('User').findById(student._id).lean();
  expect(saved).toMatchObject({ targetBand: 6.5, currentBand: 5, weeklyStudyMinutes: 180, studyDays: ['mon', 'wed', 'fri'] });
  expect(errors).toEqual([]);
});

test('essential grammar: graded by the server, kept in the history', async ({ page }) => {
  const errors = await wire(page);
  // the unpaid fee's popup opens on every page load
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    document.head.insertAdjacentHTML('beforeend', '<style>#nav-tuition-popup-overlay{display:none!important}</style>');
  }));
  await page.goto(`${BASE}/app/essential-grammar`);
  await expect(page).toHaveURL(`${BASE}/app/essential-grammar?lesson=present-simple`);
  await expect(page.locator('#eg-history-body')).toContainText('Chưa có lần làm nào');
  await page.locator('.eg-ex-item[data-ref] .eg-quiz-option').nth(1).click();
  await page.locator('.eg-quiz-q .eg-quiz-option').nth(0).click();
  await expect(page.locator('#eg-quiz-result')).toContainText('100%');
  await expect(page.locator('.eg-hist-score')).toHaveText('100%');
  await expect(page.locator('.eg-hist-detail')).toContainText('2/2 câu đúng');
  // Ranked right away, without a reload
  await expect(page.locator('#eg-ranking .dan-lb-title')).toContainText('bạn hạng 1/1');
  await expect(page.locator('#eg-ranking .dan-lb-row.is-me')).toContainText(/100%.*\d:\d\d.*1 lần/);
  // Another device: the tick comes from the server, not this browser
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('eg_lesson_scores')).forEach((k) => localStorage.removeItem(k)));
  await page.reload();
  await expect(page.locator('#header-eg-progress')).toHaveText(/1\/1/);
  expect(errors).toEqual([]);
});

test('vocab lesson quiz: left halfway, carried on after a reload, draft gone once saved', async ({ page }) => {
  const errors = await wire(page);
  page.on('dialog', (d) => d.accept());
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    const st = document.createElement('style');
    st.textContent = '#lp-overlay{display:none!important}'; // the goal popup of a new account
    document.head.appendChild(st);
  }));
  const names = ['apple', 'river', 'cloud']; // no example, 2 distractors: typed questions only
  const lesson = await model('VocabularyLesson').create({
    title: 'Quiz resume', published: true, createdBy: student._id, words: names.map((word) => ({ word, meaning: 'nghĩa ' + word })),
  });
  await page.addInitScript(([id, w]) => localStorage.setItem('lesson_vocab_saved', JSON.stringify({ [id]: w })), [String(lesson._id), names]);
  const url = `${BASE}/app/dashboard/lesson/${lesson._id}`;
  const drafts = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lesson_quiz:')).length);
  const typeAnswer = () => page.evaluate(() => {
    const host = [...document.querySelectorAll('.question-card div')].find((d) => window.WbwDrill.isMounted(d));
    const inp = host.querySelector('.wbwd-input');
    for (let i = 0; i < 40; i++) {
      const p = window.WbwDrill.peek(host);
      if (!p) break;
      inp.value += p.next; inp.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  const nextBtn = page.locator('.question-card .btn-next');
  const at = page.locator('.progress-text');
  await page.goto(url);
  await page.locator('#lesson-tabs .tab-btn').nth(1).click();
  await page.getByRole('button', { name: 'Bắt đầu Quiz' }).click();
  await expect(at).toHaveText('1/3');
  await typeAnswer();
  await expect(nextBtn).toBeVisible(); // answered, "Next" not pressed yet
  await page.reload();
  // opens on the Quiz tab with the way back in
  await expect(page.locator('#lesson-quiz-resume')).toContainText('Làm tiếp câu 2/3');
  await page.locator('#lesson-quiz-resume').click();
  await expect(at).toHaveText('2/3');
  await typeAnswer();
  await nextBtn.click();
  await expect(at).toHaveText('3/3');
  // leaving inside the app keeps it too
  await page.locator('.unit-header-bar .btn-ghost').click();
  await page.getByRole('button', { name: 'Thoát', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);
  await page.goto(url);
  await page.locator('#lesson-quiz-resume').click();
  await typeAnswer();
  await expect(nextBtn).toBeVisible();
  await page.reload(); // the last answer: "Next" is still there to hand it in
  await page.locator('#lesson-quiz-resume').click();
  await nextBtn.click();
  await expect(page.locator('#lesson-tab-results .lesson-results-stat-value').first()).toHaveText('100%');
  await expect.poll(drafts).toBe(0);
  const a = await model('VocabularyLessonAttempt').findOne({ lessonId: lesson._id }).lean();
  expect(a && a.bestScore).toBe(100);
  expect(a.attemptCount).toBe(1);
  await page.locator('#lesson-tab-results .btn-next').click();
  await expect(page.getByRole('button', { name: 'Bắt đầu Quiz' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('writing practice: graded by the server, the session saved and in the history', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/writing-practice?level=beginner&topic=myself&type=all`);
  await page.locator('.wbw-input').pressSequentially('Iamastudent', { delay: 15 });
  await expect(page.locator('#result-banner')).toHaveText('✅ Chính xác! Rất tốt!');
  await page.locator('#wp-next-btn').click();
  await page.locator('#fill-options .wp-option-btn', { hasText: 'on' }).click();
  await page.locator('#submit-btn').click();
  await expect(page.locator('#result-banner')).toHaveText('❌ Chưa đúng – xem đáp án gợi ý');
  await expect(page.locator('#sample-answer-display')).toHaveText('I live in Hanoi.');
  await page.locator('#wp-next-btn').click();
  await expect(page.locator('#done-stats')).toContainText('Đúng: 1/2 (50%)');
  await expect.poll(() => model('WritingPracticeAttempt').countDocuments({ studentId: student._id })).toBe(1);
  const row = await model('WritingPracticeAttempt').findOne({ studentId: student._id }).lean();
  expect(row).toMatchObject({ topic: 'myself', level: 'beginner', totalItems: 2, correctItems: 1, xpEarned: 20 });
  await page.locator('#state-done .wp-more-btn').click();
  await page.locator('#practice-filters .wp-type-btn[data-type="all"]').waitFor();
  await page.locator('#state-done .wp-restart-btn').click();
  await page.locator('#state-exercise .wp-stop-btn').click();
  await page.locator('#btn-mode-test').click();
  await page.locator('#test-setup .wp-start-test-btn').click();
  for (let i = 0; i < 2; i++) {
    await expect(page.locator('#test-counter')).toHaveText(`${i + 1} / 2`);
    const fill = page.locator('#test-fill-input');
    if (await fill.isVisible()) await fill.fill('in'); else await page.locator('#test-answer-box').fill('I am a student.');
    await page.locator('#test-next-btn').click();
  }
  await expect(page.locator('.wp-test-big-score')).toContainText('100%');
  await page.locator('#test-results .wp-more-btn').click();
  await page.goto(`${BASE}/app/writing-practice`);
  await page.locator('.t1-hist-open-btn').click();
  await expect(page.locator('.t1-hist-row-count')).toHaveText('1/2 câu đúng');
  expect(errors).toEqual([]);
});

test('task 1 grammar: graded by the server, the session saved and in the history', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/task1-practice`);
  await page.locator('.t1-skill-tab .wp-lc-badge').first().waitFor({ state: 'attached' });
  await expect(page.locator('#practice-filters .t1-skill-tab[data-skill="all"] .wp-lc-badge')).toHaveText('2');
  await page.locator('.wp-welcome-start').click();
  await page.locator('.wbw-input').pressSequentially('Thenumberofusersrose', { delay: 15 });
  await expect(page.locator('#result-banner')).toHaveText('✅ Chính xác!');
  await page.locator('#next-btn-practice').click();
  await page.locator('#mc-options .t1-mc-option').first().click();
  await page.locator('#submit-btn').click();
  await expect(page.locator('#result-banner')).toHaveText('❌ Chưa đúng');
  await expect(page.locator('#mc-feedback-options .t1-mc-option').nth(1)).toHaveClass(/correct/);
  await page.locator('#next-btn-practice').click();
  await expect(page.locator('#done-summary')).toHaveText('Hoàn thành 2 câu — tỉ lệ đúng 50%');
  await expect.poll(() => model('Task1Attempt').countDocuments({ userId: student._id })).toBe(2);
  const rows = await model('Task1Attempt').find({ userId: student._id }).lean();
  expect(new Set(rows.map((r) => r.sessionId)).size).toBe(1);
  expect(rows.map((r) => r.isCorrect).sort()).toEqual([false, true]);
  await page.locator('#btn-mode-test').click();
  await page.locator('#quit-leave-btn').click();
  await page.locator('#test-setup .wp-start-test-btn').click();
  for (let i = 0; i < 2; i++) {
    await expect(page.locator('#test-counter')).toHaveText(`${i + 1} / 2`);
    const box = page.locator('#test-answer-box');
    if (await box.isVisible()) await box.fill('The number of users rose.'); else await page.locator('#test-mc-options .t1-mc-option').nth(1).click();
    await page.locator('#test-next-btn').click();
  }
  await expect(page.locator('#test-score-header h2')).toHaveText('100%');
  await page.locator('#test-results .wp-more-btn').click();
  await page.goto(`${BASE}/app/task1-practice`);
  await page.locator('.t1-hist-open-btn').first().click();
  await expect(page.locator('.t1-hist-row-count')).toHaveText('2 câu');
  expect(errors).toEqual([]);
});

test('shadowing: record, hear yourself, score saved and shown on the card', async ({ page }) => {
  test.setTimeout(90 * 1000);
  const errors = await wire(page);
  await page.goto(`${BASE}/app/shadowing`);
  const card = page.locator(`.sh-card[data-slug="${lessonData.slug}"]`);
  await card.click();
  await page.locator('.sh-choice[data-mode="shadowing"]').click();
  await page.locator('iframe#yt-player').waitFor({ state: 'attached', timeout: 30000 });
  if (REAL_YT) {
    await expect(page.locator('iframe#yt-player')).toHaveAttribute('src', new RegExp(lessonData.youtubeId));
    await expect(page.locator('#sh-play')).toContainText('Dừng', { timeout: 30000 });
    await expect(page.locator('#sh-play')).toContainText('Nghe', { timeout: 30000 });
  }
  await page.locator('#sh-rec').click();
  await expect(page.locator('#sh-score')).toContainText('100%', { timeout: 10000 });
  await expect(page.locator('#sh-mine')).toBeEnabled({ timeout: 5000 });
  await page.locator('#sh-mine').click();
  await page.click('.sh-back');
  await expect.poll(() => model('ShadowingAttempt').countDocuments({ userId: student._id })).toBe(1);
  await expect(card.locator('.sh-pill', { hasText: '%' })).toBeVisible();
  // A second opening gets a new player and the mode picker again
  await card.click();
  await expect(page.locator('#sh-chooser')).toBeVisible();
  await page.locator('iframe#yt-player').waitFor({ state: 'attached', timeout: 30000 });
  await expect(page).toHaveURL(new RegExp(`lesson=${lessonData.slug}`));
  expect(errors).toEqual([]);
});

test('speaking part 2: read, nhại with a real recording, dịch — progress saved on the server and back after a reload', async ({ page }) => {
  test.setTimeout(90 * 1000);
  const errors = await wire(page);
  // The recognizer reads the sentence on screen back, perfectly
  await page.addInitScript(() => {
    function FakeSR() {
      const self = this;
      self.start = () => setTimeout(() => {
        const said = Object.assign([{ transcript: document.getElementById('sp2-sh-sent').textContent }], { isFinal: true });
        self.onresult({ results: [said] });
      }, 700);
      self.stop = () => {};
    }
    window.SpeechRecognition = FakeSR;
    window.webkitSpeechRecognition = FakeSR;
  });
  const story = require(path.join(BACKEND, 'data', 'speakingPart2.js')).stories[0];
  const frame1 = story.fixed[0].s.concat(story.fixed[1].join ? story.fixed[1].s : []).map((x) => x[0]);
  await page.goto(`${BASE}/app/speaking-part2?story=${story.id}`);
  await page.locator('#sp2-step-speak').waitFor();
  await page.locator('#sp2-step-read .t2-actions .t2-primary').click();
  await expect(page.locator('#sp2-step-read .t2-step-chip.ok')).toHaveText('Đã đọc');

  await page.locator('#sp2-frame-0 .sp2-rung-btns .t2-primary').click();
  for (let i = 0; i < frame1.length; i++) {
    await page.locator('#sp2-sh-rec').click();
    await expect(page.locator('#sp2-sh-score .sp2-sh-ring b')).toHaveText('100%', { timeout: 10000 });
    await expect(page.locator('#sp2-sh-mine')).toBeEnabled({ timeout: 5000 });
    await page.locator('.sp2-sh-nav .t2-primary').click();
  }
  await expect(page.locator('.sp2-shlist .sp2-shlist-pct.is-ok')).toHaveCount(frame1.length);
  // "Dịch khung này" from the result screen
  await page.locator('.sp2-done .t2-actions button', { hasText: 'Dịch khung này' }).click();
  for (const en of frame1) {
    await page.locator('#sp2-wbw [data-role="input"]').pressSequentially(en.replace(/[^\p{L}\p{N}]/gu, ''), { delay: 5 });
    await expect(page.locator('#sp2-fb .wp-result-correct')).toBeVisible();
    await page.locator('#sp2-fb .wp-next-btn').click();
  }
  await expect(page.locator('.sp2-done .t2-done-score')).toHaveText('100%');

  const Progress = model('SpeakingPart2Progress');
  await expect.poll(async () => (await Progress.findOne({ userId: student._id, storyId: story.id }).lean())?.ok?.length || 0, { timeout: 10000 }).toBe(frame1.length);
  const doc = await Progress.findOne({ userId: student._id, storyId: story.id }).lean();
  expect(doc.read).toBe(true);
  expect(doc.shadow.f0_0).toBe(100);

  // Another device (nothing in this browser): the server's copy shows frame 1 learnt, frame 2 open
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('sp2_progress:')).forEach((k) => localStorage.removeItem(k)));
  await page.reload();
  await expect(page.locator('#sp2-frame-0')).toHaveClass(/is-ok/);
  await expect(page.locator('#sp2-frame-1')).not.toHaveClass(/is-locked/);
  await expect(page.locator('#sp2-step-read .t2-step-chip.ok')).toHaveText('Đã đọc');
  // The word-for-word story from the framework
  await page.locator('.sp2-full-btn.is-nav').click();
  await expect(page.locator('.sp2-full-body .sp2-full-p').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('task 2 templates: ① and ② saved on the server, a mock test in the history, all back after a reload', async ({ page }) => {
  const errors = await wire(page);
  await page.addInitScript(() => { localStorage.setItem('ews_onboarding_tour_v1_task2-template.html', '1'); });
  const guide = require(path.join(BACKEND, 'scripts', 'data', 'task2', 'typeGuides.js')).find((g) => g.typeId === 'type05');
  await model('Task2TypeGuide').create(guide);
  // Since 2026-11-25 path step ① stays locked until all 6 "Hướng dẫn dạng bài"
  // quizzes are passed (task2GuideQuizService) — this student already has.
  const passed = { best: 100, tries: 1, passedAt: new Date() };
  await model('Task2GuideQuiz').create({
    userId: student._id, typeId: 'type05',
    sections: Object.fromEntries(['recognise', 'outline', 'upgrade', 'language', 'essay', 'mistakes'].map((k) => [k, passed])),
  });
  await page.goto(`${BASE}/app/task2-template?type=type05`);
  // the menu's vocab-goal nudge would sit over the buttons
  await page.addStyleTag({ content: '#nav-vocab-goal-nudge{display:none!important}' });
  await page.locator('.pth-steps .pth-step').nth(4).waitFor();
  await expect(page.locator('.t2-guide > summary')).toContainText(guide.name);

  // ① Khung bài: each paragraph checked, the answer shown, on to the next
  await page.locator('.pth-step.is-current .pth-btn').click();
  await page.locator('.pth-actions .pth-btn--primary').click();
  for (let k = 0; k < 12 && !(await page.locator('.pth-done').count()); k++) {
    while (await page.locator('.pth-pool .pth-sent').count()) await page.locator('.pth-pool .pth-sent').first().click();
    const check = page.locator('.pth-actions .pth-btn--primary', { hasText: 'Kiểm tra' });
    if (await check.count()) await check.click();
    const answer = page.locator('.pth-actions .pth-btn', { hasText: 'Xem đáp án' });
    if (await answer.count()) await answer.click();
    await page.locator('.pth-actions .pth-btn--primary', { hasText: /Đoạn tiếp theo|Hoàn thành/ }).click();
  }
  // ② Đọc & nghe
  await page.locator('.pth-actions .pth-btn--primary', { hasText: 'Sang bước ②' }).click();
  await page.locator('.pth-actions .pth-btn--primary', { hasText: 'Tôi đã đọc xong' }).click();
  await page.locator('.pth-actions .pth-btn--primary', { hasText: 'Sang bước ③' }).waitFor();

  const Progress = model('Task2TemplateProgress');
  await expect.poll(async () => {
    const doc = await Progress.findOne({ userId: student._id, typeId: 'type05', level: 'band6' }).lean();
    return !!(doc && doc.steps && doc.steps.warmup && doc.steps.read);
  }, { timeout: 10000 }).toBe(true);

  // Thi thử: one sentence typed, then handed in from the toolbar
  await page.locator('.pth-back').click();
  await page.locator('#tpl-exam-btn').click();
  await page.locator('#pth-recall-in').fill('In recent years something has become increasingly common');
  await page.locator('#pth-recall-check').click();
  await page.locator('#pth-next').click();
  await page.locator('#tpl-exam-btn').click();
  await page.locator('.pth-done').waitFor();
  const Attempt = model('Task2TemplateAttempt');
  await expect.poll(async () => Attempt.countDocuments({ userId: student._id, templateType: 'type05', isExam: true }), { timeout: 10000 }).toBe(1);

  // From the server after a reload: ③ is next, the tab shows the progress, the test is in the history
  await page.reload();
  await expect(page.locator('.pth-step.is-current .pth-step-title')).toContainText('Luyện từng đoạn');
  await expect(page.locator('.t2-type-tab-btn[data-tpl-type="type05"] .t2-tab-pct-badge')).toHaveText('40%');
  await page.locator('.tpl-glass-btn', { hasText: 'Lịch sử' }).click();
  await expect(page.locator('.tpl-hist-entry').first()).toContainText('Thi thử');
  expect(errors).toEqual([]);
});
