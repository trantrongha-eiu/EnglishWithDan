// @ts-check
/**
 * BXH vocab, Cửa hàng lửa, Hộp thư and the other practice pages in the React
 * app (/app/leaderboard, /shop, /inbox, …).
 *
 * The API is a stateful mock (production is never touched). Each screen must
 * render without errors and fit a phone; each user action must send the
 * requests recorded in e2e/fixtures/flow-requests/ (checked against the old
 * static pages before they were retired on 2026-12-04).
 *
 * Run: npm run test:e2e -- student-app-social
 *      E2E_FRONTEND=<dir> serves another build, E2E_SHOTS=<dir> saves screenshots.
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { expectRecordedRequests } = require('./helpers/flow-requests');

const ROOT = path.join(__dirname, '..');
const FRONTEND = path.resolve(process.env.E2E_FRONTEND || path.join(ROOT, 'frontend'));
const SHOTS = process.env.E2E_SHOTS || '';
const PORT = 3137 + 100 * Number(process.env.TEST_PARALLEL_INDEX || 0); // one static server per worker
const BASE = `http://localhost:${PORT}`;
const { ITEMS, PETS } = require(path.join(ROOT, 'backend', 'constants', 'shop.js'));

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
};
let server;

// 20 seconds of silence, so the Dictation player has a real file to seek in
function silentWav() {
  const rate = 8000;
  const bytes = rate * 20;
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + bytes, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate, 28);
  h.writeUInt16LE(1, 32); h.writeUInt16LE(8, 34); h.write('data', 36); h.writeUInt32LE(bytes, 40);
  return Buffer.concat([h, Buffer.alloc(bytes, 128)]);
}

// Stands in for the YouTube IFrame API; window.__yt lists the players made
const FAKE_YOUTUBE = `
window.__yt = [];
window.YT = { PlayerState: { PLAYING: 1, PAUSED: 2 }, Player: function (el, o) {
  var host = typeof el === 'string' ? document.getElementById(el) : el;
  var frame = document.createElement('iframe');
  frame.id = 'yt-player';
  host.replaceWith(frame);
  var self = this, timer = null;
  self.t = o.playerVars.start || 0; self.calls = []; self.videoId = o.videoId; self.rate = 1; self.destroyed = false;
  self.getCurrentTime = function () { return self.t; };
  self.seekTo = function (t) { self.t = t; self.calls.push('seek:' + t); };
  self.setPlaybackRate = function (r) { self.rate = r; };
  self.playVideo = function () {
    self.calls.push('play');
    clearInterval(timer);
    timer = setInterval(function () { self.t += 0.05; }, 50);
    o.events.onStateChange({ data: 1 });
  };
  self.pauseVideo = function () { self.calls.push('pause'); clearInterval(timer); o.events.onStateChange({ data: 2 }); };
  self.destroy = function () { self.destroyed = true; clearInterval(timer); frame.remove(); };
  self.unloaded = [];
  self.unloadModule = function (m) { self.unloaded.push(m); };
  self.apiChange = function () { o.events.onApiChange(); };
  window.__yt.push(self);
  setTimeout(function () { o.events.onReady(); }, 0);
} };
if (window.onYouTubeIframeAPIReady) window.onYouTubeIframeAPIReady();`;

// Ranking under a quiz: the caller (u-me) is outside the rows shown
const QUIZ_BOARD = {
  success: true, total: 60,
  leaderboard: [
    { userId: 'p1', name: 'Nguyễn Thị Minh Khai Tên Rất Dài', avatar: '', bestScore: 100, bestTime: 65, attemptCount: 3, rank: 1 },
    { userId: 'p2', name: 'Bình', avatar: '', bestScore: 100, bestTime: 90, attemptCount: 1, rank: 2 },
    { userId: 'p3', name: 'Chi', avatar: '', bestScore: 90, bestTime: null, attemptCount: 1, rank: 3 },
  ],
  me: { userId: 'u-me', name: 'An', avatar: '', bestScore: 70, bestTime: 125, attemptCount: 2, rank: 55 },
  classes: [{
    classId: 'c1', name: 'IELTS 6.5 tối thứ 2-4-6 khoá tháng 12', total: 2,
    leaderboard: [
      { userId: 'p2', name: 'Bình', avatar: '', bestScore: 100, bestTime: 90, attemptCount: 1, rank: 1 },
      { userId: 'u-me', name: 'An', avatar: '', bestScore: 70, bestTime: 125, attemptCount: 2, rank: 2 },
    ],
    me: { userId: 'u-me', name: 'An', avatar: '', bestScore: 70, bestTime: 125, attemptCount: 2, rank: 2 },
  }],
};

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/test-audio.wav') { res.writeHead(200, { 'Content-Type': 'audio/wav' }); res.end(silentWav()); return; }
    // The host serves these clean paths from the page's own file
    const clean = p.match(/^\/(dictation|shadowing|essential-grammar)\/[^/]+\/?$/);
    if (clean) p = `/${clean[1]}.html`;
    if (p.endsWith('/')) p += 'index.html';
    // The host's rewrite: every /app path is the app
    if (p.startsWith('/app/') && !p.startsWith('/app/assets/')) p = '/app/index.html';
    const file = path.join(FRONTEND, p);
    if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      send404(res); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, r));
});
test.afterAll(() => new Promise((r) => server.close(r)));

const NOW = Date.now();
const inHours = (h) => new Date(NOW + h * 3600000).toISOString();
const USER = { _id: 'me1', id: 'me1', username: 'hocvien', firstName: 'An', lastName: 'Trần', role: 'student', plan: 'premium' };
const daysAgo = (d) => new Date(NOW - d * 86400000).toISOString();
const EXAM_DAY = (() => { const x = new Date(NOW + 30 * 86400000); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; })();
const dayKey = (d) => {
  const x = new Date(NOW - d * 86400000);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

function makeProfile() {
  return {
    _id: 'me1', username: 'hocvien', email: 'an@example.test', firstName: 'An', lastName: 'Trần', role: 'student',
    bio: 'Mỗi ngày một ít', studyMotto: 'Cố lên', targetBand: 7, targetExamDate: new Date(NOW + 30 * 86400000).toISOString(),
    plan: 'premium', createdAt: daysAgo(200), planStartedAt: daysAgo(70), planExpiresAt: new Date(NOW + 20 * 86400000).toISOString(),
    avatar: '', hasPassword: true,
  };
}

function makeStats() {
  const scored = (n, band) => Array.from({ length: n }, (_, i) => ({ _id: `a${i}`, bandScore: band - (i % 3) * 0.5, createdAt: daysAgo(i * 2 + 1) }));
  return {
    streak: 12,
    reading: { total: 11, avgBand: '6.5', history: scored(11, 7) },
    listening: { total: 3, avgBand: '7.0', history: scored(3, 7.5) },
    writing: {
      total: 2, avgBand: '5.5',
      history: [
        { _id: 'w1', wordCount1: 160, wordCount2: 260, createdAt: daysAgo(3), grading: { overallBand: 5.5 } },
        { _id: 'w2', wordCount1: null, wordCount2: 255, createdAt: daysAgo(5) },
      ],
    },
    speaking: {
      total: 2, avgBand: '6.0',
      history: [{ _id: 's1', createdAt: daysAgo(4), aiFeedback: { overallBand: 6 } }, { _id: 's2', createdAt: daysAgo(6) }],
    },
  };
}

function makeBadges() {
  const b = (id, category, earned, current) => ({
    id, category, earned, icon: '🏅', name: `Huy hiệu ${id}`, description: `Mô tả ${id}`, progress: { current, target: 10 },
  });
  return {
    success: true, earnedCount: 1, totalCount: 3,
    categories: [{ id: 'study', name: 'Học tập', icon: '📚' }, { id: 'fun', name: 'Vui', icon: '🎉' }],
    badges: [b('b1', 'study', true, 10), b('b2', 'study', false, 4), b('b3', 'fun', false, 0)],
  };
}

const GRAMMAR_BLOCKS = [
  { type: 'overview', data: { text: 'Thì hiện tại đơn.' } },
  { type: 'formula', data: { forms: [{ label: 'Khẳng định', structure: 'S + V(s)', example: 'She works.' }] } },
  { type: 'usage', data: { points: [{ title: 'Thói quen', description: 'Việc lặp lại' }] } },
  { type: 'signal_words', data: { words: ['always', 'often'] } },
  { type: 'image', data: { src: '/img/buaDaniel.jpg', caption: 'Minh họa' } },
  { type: 'examples', data: { items: [{ en: 'I read.', vi: 'Tôi đọc.' }] } },
  { type: 'common_mistakes', data: { items: [{ wrong: 'He go', right: 'He goes', note: 'Thêm -es' }] } },
  { type: 'ielts_tips', data: { tips: ['Dùng khi nói về sự thật.'] } },
  { type: 'comparison', data: { title: 'So sánh thì', headers: ['A', 'B'], rows: [['1', '2']] } },
  { type: 'video', data: { videos: [{ youtubeId: 'abcdefghijk', title: 'Bài giảng', channel: 'Kênh A', duration: '5:00', label: 'Phần 1' }] } },
  { type: 'verb_forms', data: { target: 'past', items: [{ base: 'go', meaning: 'đi', past: ['went'], pastParticiple: ['gone'], note: 'Bất quy tắc' }, { base: 'work', meaning: 'làm', past: ['worked'], pastParticiple: ['worked'] }] } },
  { type: 'conjugation_drill', data: { items: [{ sentence: 'She ___ every day.', answers: ['works'], explanation: 'Ngôi 3 số ít' }] } },
  { type: 'translation_drill', data: { items: [{ vi: 'Tôi không biết.', answers: ["I don't know."], hint: 'Dùng do not' }] } },
  { type: 'practice_exercises', data: { exercises: [
    { type: 'multiple_choice', question: 'He ___ tea.', options: ['drink', 'drinks'], answerIndex: 1, explanation: 'Thêm s' },
    { type: 'fill_blank', question: 'She ___\nhome.', answer: 'goes', explanation: 'Ngôi 3' },
    { type: 'translation_vn_en', question: 'Tôi đi', answer: 'I go', explanation: 'Đơn giản' },
  ] } },
  { type: 'quiz', data: { questions: [
    { question: 'We ___ here.', options: ['live', 'lives'], answerIndex: 0, explanation: 'Số nhiều' },
    { question: 'It ___.', options: ['rain', 'rains'], answerIndex: 1, explanation: 'Ngôi 3' },
  ] } },
  { type: 'summary', data: { text: 'Nhớ thêm s.' } },
];
// Luyện viết câu giao tiếp: topic 'myself' has one exercise of each kind
const WP_EXERCISES = [
  { _id: 'w1', type: 'translation', level: 'beginner', topic: 'myself', grammarPoint: 'To be', question: 'Tôi là học sinh.', translationAnswer: 'I am a student.', explanation: 'Chủ ngữ I đi với am.' },
  { _id: 'w2', type: 'translation', level: 'beginner', topic: 'myself', grammarPoint: 'Hiện tại đơn', question: 'Tôi thích đọc sách.', hints: ['like', 'reading'], answerWordCount: 4, answerLetterHint: 'I l____ r______ b____' },
  { _id: 'w3', type: 'rearrange', level: 'beginner', topic: 'myself', grammarPoint: 'Trật tự từ', question: 'Cô ấy chơi quần vợt mỗi ngày.', baseWords: ['She', 'plays', 'tennis', 'daily'] },
  { _id: 'w4', type: 'fill_blank', level: 'beginner', topic: 'myself', grammarPoint: 'Giới từ', instruction: 'Chọn từ đúng:', question: 'I live ___ Hanoi.', options: ['in', 'on', 'at'] },
  { _id: 'w5', type: 'expand', level: 'beginner', topic: 'myself', grammarPoint: 'Mở rộng', baseText: 'I like music.', question: 'I like music.', instruction: 'Viết dài hơn:' },
  { _id: 'w6', type: 'combine', level: 'beginner', topic: 'myself', grammarPoint: 'Liên từ', sentences: ['It rained.', 'We stayed home.'], connector: 'so', answerWordCount: 5, answerLetterHint: 'I_ r_____, s_ w_ s_____ h___' },
];
const WP_SAMPLES = { w1: 'I am a student.', w2: 'I like reading books.', w3: 'She plays tennis daily', w4: 'in', w5: 'I really like pop music.', w6: 'It rained, so we stayed home.' };
const WP_META = { success: true, counts: { beginner: { _total: 6, myself: 6, family: 0 }, elementary: { _total: 2, food: 2 } } };

// Task 1 Grammar: one exercise of each kind; t3/t4 have charts and the "Khi nào dùng?" box
const T1_EXERCISES = [
  { _id: 't1', type: 'translation', skillType: 'noun_phrase', level: 'beginner', tags: ['set1'], xpReward: 10, grammarPoint: 'Cụm danh từ', instruction: 'Dịch sang tiếng Anh:', questionVi: 'Số người dùng tăng.', translationAnswer: 'The number of users rose.', dataContext: { subject: 'Users', year: '2020', value: '50', unit: '%' } },
  { _id: 't2', type: 'data_transform', skillType: 'data_description', level: 'beginner', tags: ['set1'], grammarPoint: 'Danh từ hoá', instruction: 'Viết lại câu:', questionEn: 'Sales went up by 10%.', hints: ['increase', 'by'], answerWordCount: 6, answerLetterHint: 'T____ w__ a_ i_______ o_ 10%' },
  { _id: 't3', type: 'rearrange', skillType: 'comparison', level: 'beginner', tags: ['set1', 'chart:static'], grammarPoint: 'So sánh nhất', questionVi: 'Trung Quốc đứng đầu.', baseWords: ['China', 'topped', 'the', 'list'], chart: { kind: 'bar', labels: ['China', 'India'], series: [{ name: '2020', values: [40, 30] }], unit: '%' } },
  { _id: 't4', type: 'fill_blank', skillType: 'trend_language', level: 'elementary', tags: ['set2', 'chart:dynamic'], grammarPoint: 'from … to …', instruction: 'Điền giới từ', sentenceWithBlanks: 'The figure rose ___ 20% ___ 35%.', hints: ['from', 'to', 'by'], answerWordCount: 2, dataContext: { subject: 'Car sales', year: '2000–2010', value: '20 → 35', unit: '%', additionalData: { note: 'mốc đầu và mốc cuối' } }, chart: { kind: 'line', labels: ['2000', '2010'], series: [{ name: 'Cars', values: [20, 35] }], unit: '%' } },
  { _id: 't5', type: 'multiple_choice', skillType: 'overview', level: 'elementary', tags: ['set2'], grammarPoint: 'Overview', instruction: 'Chọn câu overview tốt nhất:', questionEn: 'Which sentence is the best overview?', options: ['Sales were 20% in 2000.', 'Overall, sales rose steadily.', 'Sales rose by 1% in 2001.'] },
  { _id: 't6', type: 'error_correction', skillType: 'paraphrase', level: 'beginner', tags: ['set1'], grammarPoint: 'Chia động từ', instruction: 'Sửa lỗi sai:', sentenceWithBlanks: 'The number of people increase.', questionVi: 'Viết lại câu đúng:', answerWordCount: 5, answerLetterHint: 'T__ n_____ o_ p_____ i________' },
];
const T1_SAMPLES = { t1: 'The number of users rose.', t2: 'There was an increase of 10%', t3: 'China topped the list', t4: 'from, to', t5: 'Overall, sales rose steadily.', t6: 'The number of people increased.' };
const T1_COUNTS = (list) => list.reduce((c, e) => { c._total += 1; c[e.skillType] = (c[e.skillType] || 0) + 1; return c; }, { _total: 0 });
const T1_META = {
  success: true,
  counts: { beginner: { _total: 4 }, elementary: { _total: 2 }, intermediate: { _total: 0 }, all: T1_COUNTS(T1_EXERCISES) },
  setCounts: { set1: T1_COUNTS(T1_EXERCISES.filter((e) => e.tags.includes('set1'))), set2: T1_COUNTS(T1_EXERCISES.filter((e) => e.tags.includes('set2'))) },
};

const GRAMMAR_LESSONS = () => [
  { _id: 'g1', category: 'Thì', lessonKey: 'present-simple', title: 'Hiện tại đơn', icon: '⏰', orderIndex: 1, blocks: GRAMMAR_BLOCKS },
  { _id: 'g2', category: 'Thì', lessonKey: 'past-simple', title: 'Quá khứ đơn', orderIndex: 2, blocks: [{ type: 'overview', data: { text: 'Quá khứ.' } }] },
  { _id: 'g3', category: 'Câu', lessonKey: 'passive', title: 'Câu bị động', icon: '🔁', orderIndex: 1, blocks: [
    { type: 'practice_exercises', data: { exercises: [{ type: 'multiple_choice', question: 'It ___ made.', options: ['is', 'are'], answerIndex: 0, explanation: 'Số ít' }] } },
  ] },
];

function makeState() {
  const owned = { cake: 2, lens: 1, towel: 1, iceShield: 2 };
  return {
    profile: makeProfile(),
    stats: makeStats(),
    badges: makeBadges(),
    danielHammer: { count: 1, canUse: true, previousStreak: 9 },
    wallet: 200,
    owned,
    pets: new Set(['meo']),
    gift: 'ready',
    failBuy: false,
    messages: Array.from({ length: 60 }, (_, i) => ({
      _id: `m${i}`,
      subject: i === 3 ? '' : `Tin nhắn số ${i}`,
      body: `Nội dung tin ${i}. `.repeat(i === 0 ? 12 : 2).trim(),
      fromName: i % 5 === 4 ? '' : 'Thầy Dan',
      isBroadcast: i === 1,
      isRead: i > 2 && i !== 55,
      createdAt: new Date(NOW - [0.5, 30, 300, 2000, 20000][i % 5] * 60000).toISOString(),
      giftClaimed: false,
      ...(i === 0 ? { giftHammers: 2, giftStreakDays: 3 } : {}),
      ...(i === 2 ? { giftItem: { key: 'cake', name: 'Bánh Kem Úp Mặt', emoji: '🎂', qty: 2 }, giftPet: { id: 'shiba', name: 'Shiba Lì Xì' } } : {}),
    })),
    mustRead: 0,
    unreadCount: 3,
    grammarLessons: GRAMMAR_LESSONS(),
    grammarHistory: [{ _id: 'h1', score: 75, correct: 3, total: 4, answered: 3, timeSpent: 95, createdAt: daysAgo(2) }],
    grammarProgress: [{ lessonId: 'g2', bestScore: 90, score: 90, lastAttempt: daysAgo(3) }],
    assignments: [],
    t1History: [
      { _id: 'th1', sessionId: 's1', skillType: 'comparison', isCorrect: true, xpEarned: 10, createdAt: daysAgo(1) },
      { _id: 'th2', sessionId: 's1', skillType: 'overview', isCorrect: false, xpEarned: 1, createdAt: daysAgo(1) },
      { _id: 'th3', skillType: 'noun_phrase', isCorrect: true, xpEarned: 10, createdAt: daysAgo(5) },
    ],
    wpHistory: [
      { _id: 'wh1', level: 'beginner', types: ['translation', 'rearrange'], totalItems: 6, correctItems: 4, xpEarned: 70, createdAt: daysAgo(1) },
      { _id: 'wh2', level: 'elementary', type: 'fill_blank', xpEarned: 15, createdAt: daysAgo(3) },
    ],
    pendingRewrites: 0,
    goal: { hasGoal: true, currentBand: 5.5, targetBand: 8, examDate: '2030-01-15T00:00:00.000Z', weeklyStudyMinutes: 240, preferredSessionMinutes: 60, studyDays: ['mon', 'wed'], currentBandSource: 'self_assessed', gapBands: 2.5, daysRemaining: 100, feasibility: { level: 'tight', message: 'Hơi gấp' } },
    fees: [
      { _id: 'f1', feeType: 'monthly', month: 11, year: 2026, amount: 1500000, note: 'Giảm 10% <đợt 1>', isPaid: false },
      { _id: 'f2', feeType: 'course', courseName: 'IELTS <7.0>', amount: 6000000, isPaid: false, studentNotified: true },
      { _id: 'f3', feeType: 'monthly', month: 10, year: 2026, amount: 1500000, isPaid: true, paidDate: daysAgo(30) },
    ],
    feeSettings: {
      bankName: 'Vietcombank', accountName: 'TRAN VAN A', bankAccount: '0123456789', defaultMonthlyFee: 1500000,
      paymentNote: 'Ghi rõ họ tên\nvà tháng đóng', qrImageUrl: '/img/buaDaniel.jpg',
    },
    tuitionSummary: { success: true, unpaidCount: 2, monthCount: 0, dueCount: 0 },
    reviews: Array.from({ length: 25 }, (_, i) => ({
      _id: `r${i}`,
      attemptType: i % 2 ? 'listening-practice' : 'reading',
      completedAt: daysAgo(i + 1),
      mistakes: [
        { questionNumber: i + 1, questionType: 'Matching', errorCategory: i % 3 ? 'Từ vựng' : 'Ngữ pháp', errorReason: 'Không biết <từ>', retryResult: 'correct', note: 'Nhớ kỹ', learningPoint: { content: 'Đọc lại câu hỏi' } },
        { questionNumber: i + 2, retryResult: 'wrong' },
      ],
    })),
    mocks: Array.from({ length: 12 }, (_, i) => ({
      _id: `t${i}`,
      createdAt: daysAgo(i + 1),
      status: ['completed', 'in-progress', 'disqualified', 'grading'][i % 4],
      overallBand: i % 4 === 0 ? 6.5 : null,
      proctor: i % 4 === 2 ? { violated: true, violationCount: 5 } : {},
      steps: { listening: { band: 7, attemptId: `l${i}` }, reading: { band: i % 4 === 3 ? null : 6.5, attemptId: `g${i}` }, writing: {}, speaking: {} },
    })),
    dictSections: [
      { _id: 's1', title: 'Cam 18 Test 1 Part 1', partNumber: 1, sentenceCount: 3, audioDuration: 125 },
      { _id: 's2', title: 'Festival talk', partNumber: 4, sentenceCount: 2 },
      { _id: 's3', title: 'Actual flights', partNumber: 2, isActualTest: true, sentenceCount: 2 },
    ],
    dictDrills: [
      { _id: 'dr1', slug: 'spelling-1', title: 'Tên riêng 1', category: 'spelling', itemCount: 2 },
      { _id: 'dr2', slug: 'numbers-1', title: 'Số điện thoại 1', category: 'numbers', itemCount: 2 },
    ],
    shadowLessons: Array.from({ length: 30 }, (_, i) => ({
      slug: `l${i}`, youtubeId: `vid${i}`, title: `Bài video ${i}`, description: i % 2 ? '' : `Mô tả bài ${i}`, channel: 'Kênh A',
      category: ['ielts-part1', 'fun-shorts', 'spelling-numbers'][i % 3], level: i % 2 ? 'C1' : 'B1',
      duration: 125 + i, segmentCount: 3,
      progress: i === 0 ? { shadowing: 90, dictation: 40 } : {}, answered: i === 0 ? { shadowing: 3, dictation: 1 } : {},
    })),
  };
}

function shopBody(s) {
  return {
    success: true,
    wallet: s.wallet,
    streak: 12,
    items: ITEMS.map((i) => ({ ...i, owned: s.owned[i.key] || 0, sellPrice: Math.floor(i.price / 2) })),
    pets: PETS.map((p) => ({ ...p, owned: s.pets.has(p.id), sellPrice: Math.floor(p.price / 2) })),
    danielHammer: s.danielHammer,
    activePet: 'meo',
    pet: { id: 'meo', name: 'Mèo Quýt', skill: { icon: '🍀', name: 'Thần Tài', text: 'Thêm quà mỗi ngày' }, gift: s.gift, guard: { max: 2, used: 1, reflect: false } },
    effects: {
      hope: { base: 3, quota: 10, penalty: 5 },
      crownUntil: inHours(47.5), invisibleUntil: inHours(3.5), cakedUntil: inHours(0.4), cakedBy: 'Bình',
    },
    ...(s.shopPatch || {}),
  };
}

function board(kind, limit) {
  const total = kind === 'streak' ? 35 : 12;
  const rows = Array.from({ length: Math.min(limit, total) }, (_, i) => {
    const base = { name: `Học viên ${i + 1}`, avatar: '' };
    const decor = i === 0 ? { crown: true, pet: 'meo' } : i === 1 ? { cakedBy: 'Chi' } : {};
    if (kind === 'quiz') return { ...base, ...decor, userId: `q${i}`, score: 99 - i, timeSpent: 60 + i };
    if (i === 2) return { ...base, _id: `u${i}`, streak: null, hidden: true };
    return { ...base, ...decor, _id: `u${i}`, streak: 40 - i, revealed: i === 3 };
  });
  const me = kind === 'streak'
    ? { rank: 40, total: 45, streak: 2, nextStreak: 3 }
    : { rank: 2, total: 12, score: 98, attempts: 7, timeSpent: 61, nextScore: 99 };
  return { success: true, leaderboard: rows, total, me };
}

async function open(page, url, state = makeState()) {
  const log = [];
  await page.addInitScript(([u, theme, fixedRandom, fakeSpeech, advScores]) => {
    if (fixedRandom) Math.random = () => 0;
    // Hears the sentence on screen, read back perfectly
    if (fakeSpeech) {
      window.SpeechRecognition = function () {
        const self = this;
        self.start = () => setTimeout(() => {
          const said = Object.assign([{ transcript: document.getElementById('sh-sentence').textContent }], { isFinal: true });
          self.onresult({ results: [said] });
        }, 50);
        self.stop = () => {};
      };
    }
    if (theme) localStorage.setItem('theme', theme);
    if (advScores) localStorage.setItem('wp_topic_scores', JSON.stringify({ family: { bestScore: 85, latestScore: 85, completed: true } }));
    if (advScores) localStorage.setItem('wp_progress', JSON.stringify({ xp: 120, streak: 4, lastDate: new Date().toISOString().slice(0, 10) }));
    if (!window.__keepWpTour) localStorage.setItem('ews_onboarding_tour_v1_writing-practice.html', '1');
    if (!window.__keepT1Tour) localStorage.setItem('ews_onboarding_tour_v1_task1-practice.html', '1');
    if (advScores) localStorage.setItem('t1_skill_scores', JSON.stringify({ comparison: { bestScore: 90, latestScore: 90, completed: true } }));
    if (advScores) localStorage.setItem('t1_progress', JSON.stringify({ xp: 75, lastDate: new Date().toISOString().slice(0, 10) }));
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify(u));
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
    localStorage.setItem('ews_onboarding_tour_v1_dashboard.html', '1');
    if (!window.__keepGrammarTour) localStorage.setItem('ews_onboarding_tour_v1_essential-grammar.html', '1');
    // Change route the way the browser's Back button does
    window.__go = (route) => { history.pushState(null, '', '/app' + route); window.dispatchEvent(new PopStateEvent('popstate')); };
  }, [state.user || USER, state.theme || '', !!state.fixedRandom, !!state.fakeSpeech, !!state.advScores]);
  await page.route(/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com|media\.ieltsthayha\.com|i\.ytimg\.com/, (r) => r.abort());
  await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'application/javascript', body: FAKE_YOUTUBE }));
  await page.route('https://englishwithdan.onrender.com/**', (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname.replace(/^\/api/, '');
    const json = (body, status = 200) => route.fulfill({
      status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body),
    });
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    }
    if (req.method() !== 'GET' && !p.startsWith('/activity') && !p.includes('visit')) {
      log.push(`${req.method()} ${p} ${req.postData() || ''}`);
    }
    const limit = Number(u.searchParams.get('limit') || 10);
    const boardReply = (kind) => (state.failBoards
      ? json({ success: false, message: 'Lỗi máy chủ' }, 500)
      : json({ ...board(kind, limit), ...(state.boardPatch?.[kind] || {}) }));
    if (p === '/user/streak-leaderboard') return boardReply('streak');
    if (p === '/vocabulary-lessons/leaderboard') return boardReply('quiz');
    if (p === '/shop' && req.method() === 'GET') return state.failShop ? json({ success: false }, 500) : json(shopBody(state));
    if (p === '/goals' && req.method() === 'PUT') {
      const b = req.postDataJSON();
      Object.assign(state.goal, b, { hasGoal: true });
      state.profile.targetBand = b.targetBand;
      return json({ success: true, goal: state.goal });
    }
    if (p === '/goals') { state.goalCalls = (state.goalCalls || 0) + 1; return json({ success: true, goal: state.goal }); }
    if (p === '/goals/ai-plan') { state.aiCalls = (state.aiCalls || 0) + 1; return json({ success: true, aiPlan: 'Tuần đầu ôn từ vựng.\n\nTuần sau luyện đề.' }); }
    if (p === '/shop/gift-recipients') return json({ success: true, users: [{ _id: 'u9', name: 'Giang', username: 'giang' }] });
    if (p === '/shop/feed') return json({ success: true, feed: [], announce: [] });
    if (p === '/shop/pet/walk') return json({ success: true, activePet: '', walkPets: [] });
    if (p === '/shop/equip') {
      const b = req.postDataJSON();
      state.equipCalls = [...(state.equipCalls || []), b];
      return json({ success: true, equipped: { petAcc: 'ac_bow' }, petAccs: { [b.petId]: b.key }, movedFrom: null });
    }
    if (p === '/shop/pet') return json({ success: true, pet: null, activePet: state.activePet || '', walk: state.walk || [] });
    if (p === '/shop/buy') {
      const b = req.postDataJSON();
      if (state.failBuy) return json({ success: false, message: 'Ví không đủ lửa' }, 400);
      if (b.kind === 'pet') { state.pets.add(b.key); state.wallet -= PETS.find((x) => x.id === b.key).price; return json({ success: true, activePet: b.key }); }
      state.owned[b.key] = (state.owned[b.key] || 0) + b.qty;
      state.wallet -= ITEMS.find((x) => x.key === b.key).price * b.qty;
      return json({ success: true });
    }
    if (p === '/shop/pet-gift') {
      if (state.failGift) return json({ success: false, message: 'Chưa mở được quà' }, 500);
      state.gift = 'claimed'; state.wallet += 4;
      return json({ success: true, petName: 'Mèo Quýt', flames: 4 });
    }
    // 🔔 Web Push (utils/push.js): off unless a test sets state.push
    if (p === '/push/status') return json({ success: true, ...(state.push || { enabled: false, publicKey: null, devices: [], prefs: { reminders: true, messages: true } }) });
    if (p === '/push/subscribe') {
      state.push.devices = [{ device: 'desktop', since: new Date().toISOString() }];
      return json({ success: true, ...state.push });
    }
    if (p === '/push/unsubscribe') { state.push.devices = []; return json({ success: true, ...state.push }); }
    if (p === '/push/prefs') { Object.assign(state.push.prefs, JSON.parse(req.postData() || '{}')); return json({ success: true, ...state.push }); }
    if (p === '/user/profile' && req.method() === 'GET') return state.failProfile ? json({ success: false, message: 'Lỗi' }, 500) : json({ success: true, user: state.profile });
    if (p === '/user/profile') {
      const b = req.postDataJSON();
      if (b.firstName === 'Sai') return json({ success: false, message: 'Tên không hợp lệ' }, 400);
      Object.assign(state.profile, b);
      return json({ success: true, user: state.profile });
    }
    if (p === '/user/stats') return state.failStats ? json({ success: false }, 500) : json({ success: true, stats: state.stats });
    if (p === '/badges') return json(state.badges);
    if (p === '/user/activity-heatmap') return json({ success: true, activity: [{ date: dayKey(1), count: 1 }, { date: dayKey(2), count: 3 }, { date: dayKey(9), count: 6 }] });
    if (p === '/user/change-password') {
      if (req.postDataJSON().currentPassword === 'sai-mat-khau') return json({ success: false, message: 'Mật khẩu hiện tại không đúng' }, 400);
      state.profile.hasPassword = true;
      return json({ success: true, message: 'Đã đổi mật khẩu thành công', token: 'new-token' });
    }
    if (p === '/user/avatar') { state.profile.avatar = '/img/buaDaniel.jpg'; return json({ success: true, avatar: '/img/buaDaniel.jpg' }); }
    if (p === '/shop/use' || p === '/shop/sell' || p === '/shop/gift' || p === '/user/streak/use-hammer') return json({ success: true, streak: 9, activePet: 'meo', targetName: 'Giang' });
    if (p === '/shop/pet' && req.method() === 'PUT') return json({ success: true, activePet: req.postDataJSON().petId });
    if (p === '/shop/cake') { state.owned.cake -= 1; return json({ success: true, outcome: 'hit' }); }
    if (p === '/shop/lens') { state.owned.lens -= 1; return json({ success: true }); }
    if (/^\/user\/peer\/[^/]+\/profile$/.test(p)) return json({ success: true, profile: { name: 'Bạn học', username: 'ban', streak: 3, badges: [] } });
    if (p === '/user/messages/unread-count') return json({ success: true, count: state.unreadCount, mustReadCount: state.mustRead });
    if (p === '/user/messages/must-read') return json({ success: true, messages: state.messages.filter((m) => m._id === 'm55') });
    if (p === '/user/messages') {
      if (state.failInbox) return json({ success: false, message: 'Lỗi máy chủ' }, 500);
      const pg = Number(u.searchParams.get('page') || 1);
      return json({ success: true, total: state.messages.length, messages: state.messages.slice((pg - 1) * limit, pg * limit) });
    }
    let m = p.match(/^\/user\/messages\/(m\d+)\/read$/);
    if (m) { state.messages.find((x) => x._id === m[1]).isRead = true; state.unreadCount = Math.max(0, state.unreadCount - 1); return json({ success: true }); }
    m = p.match(/^\/user\/messages\/(m\d+)\/reply$/);
    if (m) return json({ success: true });
    m = p.match(/^\/user\/messages\/(m\d+)\/claim$/);
    if (m) {
      const x = state.messages.find((y) => y._id === m[1]);
      if (x.giftClaimed) return json({ success: false, message: 'Đã nhận' }, 409);
      x.giftClaimed = true;
      return json({ success: true, giftHammers: x.giftHammers, giftStreakDays: x.giftStreakDays, item: x.giftItem ? { ...x.giftItem } : null, pet: x.giftPet || null, activePet: 'shiba' });
    }
    if (p === '/user/messages/read' && req.method() === 'DELETE') {
      if (state.failClear) return json({ success: false, message: 'Lỗi máy chủ' }, 500);
      const before = state.messages.length;
      state.messages = state.messages.filter((x) => !x.isRead || ((x.giftHammers || x.giftItem || x.giftPet) && !x.giftClaimed));
      return json({ success: true, deleted: before - state.messages.length });
    }
    m = p.match(/^\/user\/messages\/(m\d+)$/);
    if (m && req.method() === 'DELETE') { state.messages = state.messages.filter((x) => x._id !== m[1]); return json({ success: true }); }
    if (p === '/tuition/my/summary') return json(state.tuitionSummary);
    if (p === '/tuition/my') return state.failTuition ? json({ success: false, message: 'Lỗi máy chủ' }, 500) : json({ success: true, fees: state.fees, settings: state.feeSettings });
    m = p.match(/^\/tuition\/(f\d)\/notify$/);
    if (m) { state.fees.find((f) => f._id === m[1]).studentNotified = true; return json({ success: true, message: 'Đã báo admin' }); }
    const pageOf = (list) => {
      const pg = Number(u.searchParams.get('page') || 1);
      return json({ success: true, items: list.slice((pg - 1) * limit, pg * limit), total: list.length, page: pg, limit });
    };
    if (p === '/review/history') {
      if (state.failReviews) return json({ success: false, message: 'Lỗi' }, 500);
      const type = u.searchParams.get('attemptType');
      return pageOf(type ? state.reviews.filter((r) => r.attemptType === type) : state.reviews);
    }
    if (p === '/mock-test/history') return pageOf(state.mocks);
    if (p === '/essential-grammar/lessons') return state.failGrammar ? json({ success: false }, 500) : json({ success: true, lessons: state.grammarLessons.map(({ blocks, ...l }) => l) });
    if (p === '/essential-grammar/my-progress') return json({ success: true, progress: state.grammarProgress });
    if (p === '/assignments/mine') return json({ success: true, assignments: state.assignments });
    m = p.match(/^\/essential-grammar\/lessons\/(\w+)$/);
    if (m) return state.failBlocks === m[1] ? json({ success: false }, 500) : json({ success: true, lesson: state.grammarLessons.find((l) => l._id === m[1]) });
    m = p.match(/^\/essential-grammar\/(\w+)\/attempt\/history$/);
    if (m) return json({ success: true, history: state.grammarHistory });
    m = p.match(/^\/(essential-grammar|vocabulary-lessons)\/(\w+)\/leaderboard$/);
    if (m) return json(QUIZ_BOARD);
    if (p === '/vocabulary-lessons/vl1') return json({ success: true, lesson: { _id: 'vl1', title: 'Môi trường', words: [{ _id: 'w1', word: 'habitat', meaning: 'môi trường sống' }] } });
    if (p === '/vocabulary-lessons/vl1/attempt') return json({ success: true, attempt: { bestScore: 90, attemptCount: 2 } });
    if (p === '/vocabulary-lessons/vl1/attempt/history') return json({ success: true, history: [] });
    m = p.match(/^\/essential-grammar\/(\w+)\/attempt$/);
    if (m) {
      if (state.failAttempt) return json({ success: false, message: 'Lỗi' }, 500);
      state.grammarHistory = [{ _id: 'h2', score: 100, correct: 3, total: 3, answered: 3, timeSpent: 9, createdAt: new Date(NOW).toISOString() }, ...state.grammarHistory];
      return json({ success: true });
    }
    if (p === '/writing-practice/meta') return json(WP_META);
    if (p === '/writing-practice/exercises') {
      if (state.user?.plan === 'free') return json({ success: false, message: 'Premium', requiresPremium: true }, 403);
      const topic = u.searchParams.get('topic');
      const type = u.searchParams.get('type');
      const list = WP_EXERCISES.filter((e) => (topic === 'all' || e.topic === topic) && (type === 'all' || e.type === type) && u.searchParams.get('level') === 'beginner');
      return json({ success: true, exercises: list });
    }
    if (p === '/writing-practice/check') {
      if (state.failWpCheck) return json({ success: false, message: 'Lỗi máy chủ' }, 500);
      const b = JSON.parse(req.postData());
      const sample = WP_SAMPLES[b.exerciseId];
      const ok = !/wrong/i.test(b.userAnswer);
      return json({ success: true, xpEarned: ok ? 15 : 5, sampleAnswer: sample, feedback: { isCorrect: ok, feedbackVi: ok ? 'Câu đúng ngữ pháp.' : 'Sai thì của động từ.' } });
    }
    if (p === '/writing-practice/test-questions') return json({ success: true, exercises: WP_EXERCISES.slice(1, 4) });
    if (p === '/writing-practice/check-test') {
      const { answers } = JSON.parse(req.postData());
      const results = answers.map((a, i) => {
        const e = WP_EXERCISES.find((x) => x._id === a.exerciseId);
        return { ...e, userAnswer: a.userAnswer, sampleAnswer: WP_SAMPLES[e._id], isCorrect: i !== 1, isExpand: false, explanation: i === 2 ? 'Dùng in với thành phố.' : '' };
      });
      return json({ success: true, results, correct: results.filter((r) => r.isCorrect).length, countable: results.length, score: Math.round((results.filter((r) => r.isCorrect).length / results.length) * 100) });
    }
    if (p === '/writing-practice/history') return json({ success: true, attempts: state.wpHistory });
    if (p === '/task1/meta') return json(T1_META);
    if (p === '/task1/exercises') {
      if (state.user?.plan === 'free') return json({ success: false, message: 'Premium', requiresPremium: true }, 403);
      if (state.vocabLock) return json({ success: false, code: 'VOCAB_DAILY_REQUIRED', message: 'Đến giờ học phiên từ vựng thứ 2 hôm nay — học xong để mở lại các bài khác nhé.' }, 403);
      const sk = u.searchParams.get('skillType');
      const tag = u.searchParams.get('tag');
      return json({ success: true, exercises: T1_EXERCISES.filter((e) => (sk === 'all' || e.skillType === sk) && (!tag || e.tags.includes(tag))) });
    }
    if (p === '/task1/check') {
      if (state.failT1Check) return json({ success: false, message: 'Lỗi máy chủ' }, 500);
      const b = JSON.parse(req.postData());
      const e = T1_EXERCISES.find((x) => x._id === b.exerciseId);
      const mc = e.type === 'multiple_choice';
      const ok = mc ? b.userAnswer === '1' : !/wrong/i.test(b.userAnswer);
      return json({
        success: true, isCorrect: ok, score: ok ? 100 : 0, xpEarned: ok ? 10 : 1,
        feedbackVi: ok ? '✅ Chính xác!' : '❌ Chưa đúng — xem đáp án mẫu bên dưới.',
        sampleAnswer: T1_SAMPLES[e._id], correctOptionIndex: mc ? 1 : undefined,
        grammarPoint: e.grammarPoint, explanation: e._id === 't2' ? 'Dùng danh từ increase.' : undefined,
        saved: b.save === true, // the real /check stores a practice answer when asked
      });
    }
    if (p === '/task1/test-questions') return json({ success: true, exercises: T1_EXERCISES.slice(1, 5).map(({ translationAnswer, ...e }) => e) });
    if (p === '/task1/check-test') {
      if (state.failT1Test) return json({ success: false, message: 'Lỗi server' }, 500);
      const { answers } = JSON.parse(req.postData());
      const results = answers.map((a, i) => {
        const e = T1_EXERCISES.find((x) => x._id === a.exerciseId);
        return { exerciseId: e._id, type: e.type, skillType: e.skillType, instruction: e.instruction, questionVi: e.questionVi, questionEn: e.questionEn, userAnswer: a.userAnswer, sampleAnswer: T1_SAMPLES[e._id], isCorrect: i !== 1, grammarPoint: e.grammarPoint };
      });
      const correct = results.filter((r) => r.isCorrect).length;
      return json({ success: true, results, correct, total: results.length, score: Math.round((correct / results.length) * 100) });
    }
    if (p === '/task1/history') return json({ success: true, attempts: state.t1History });
    if (p === '/writing/pending-rewrites') return json({ success: true, count: state.pendingRewrites, max: 2, blocked: false, items: state.pendingRewrites ? [{ _id: 'r1' }] : [] });
    if (p === '/listening/dictation/list') return state.failDictList ? json({ success: false }, 500) : json({ success: true, sections: state.dictSections, drills: state.dictDrills, reportConfig: state.dictReport === undefined ? { enabled: true, thankOnFix: true, reasons: [{ key: 'wrong_text', label: 'Đáp án sai chữ' }, { key: 'cut_audio', label: 'Audio bị cắt' }, { key: 'other', label: 'Lỗi khác' }] } : state.dictReport });
    if (p === '/listening/dictation/report') return json({ success: true, message: 'Đã gửi báo lỗi — cảm ơn bạn!' });
    if (p === '/listening/dictation/my-mistakes') return json({ success: true, ...(state.dictHabits || { sentences: 0, types: [] }) });
    m = p.match(/^\/listening\/dictation\/section\/(\w+)\/translations$/);
    if (m) return json({ success: true, translations: ['Xin chào bạn tôi.', 'Hôm nay trời đẹp.', ''] });
    m = p.match(/^\/listening\/dictation\/section\/(\w+)$/);
    if (m) {
      if (m[1] === 'bad') return json({ success: false, message: 'Không có' }, 404);
      return json({ success: true, section: {
        _id: m[1], title: 'Cam 18 Test 1 Part 1', partNumber: 1, audioUrl: `${BASE}/test-audio.wav`, transcript: 'Dòng một.\nDòng hai.',
        dictationSentences: [
          { text: 'Hello there, my friend.', start: 0, end: 2 },
          { text: 'It is a lovely day.', start: 2, end: 4 },
          { text: 'See you soon.', start: 4, end: 6 },
        ],
      } });
    }
    m = p.match(/^\/listening\/dictation\/drill\/([\w-]+)$/);
    if (m) {
      return json({ success: true, drill: {
        _id: 'dr1', slug: m[1], title: 'Tên riêng 1', category: m[1].startsWith('spelling') ? 'spelling' : 'numbers',
        items: [
          { text: 'My number is 0491 577 248.', answer: '0491 577 248', start: 0, end: 2, audioUrl: `${BASE}/test-audio.wav`, sourceTitle: 'Cam 17 Part 1' },
          { text: 'It is spelled S-M-I-T-H.', answer: 'Smith', start: 2, end: 4, audioUrl: `${BASE}/test-audio.wav`, sourceTitle: 'Cam 16 Part 1' },
        ],
      } });
    }
    if (p === '/shadowing/history') {
      return json({ success: true, total: 2, hasMore: false, items: [
        { _id: 'h1', slug: 'l3', title: 'Bài video 3', youtubeId: 'vid3', category: 'ielts-part1', level: 'C1', mode: 'dictation', answered: 2, totalSegments: 3, accuracy: 88, avgScore: 59, submittedAt: daysAgo(1) },
        { _id: 'h2', slug: null, title: 'Bài đã gỡ', youtubeId: null, category: '', level: '', mode: 'shadowing', answered: 1, totalSegments: 3, accuracy: 40, avgScore: 13, submittedAt: daysAgo(2) },
      ] });
    }
    if (p === '/shadowing/lessons') return state.failShadowList ? json({ success: false }, 500) : json({ success: true, lessons: state.shadowLessons });
    m = p.match(/^\/shadowing\/lessons\/([\w-]+)$/);
    if (m) {
      const l = state.shadowLessons.find((x) => x.slug === m[1]);
      if (!l) return json({ success: false, message: 'Không có' }, 404);
      return json({ success: true, lesson: {
        ...l, clipStart: 10, sourceTitle: 'Video gốc A', burnedInCaptions: false, homeworkPass: 70, myBest: state.shadowMyBest,
        segments: [
          { text: 'Hello there, my friend.', vi: 'Xin chào bạn tôi.', start: 10, end: 11 },
          { text: 'It is a lovely day.', vi: 'Hôm nay trời đẹp.', start: 11.2, end: 12 },
          { text: 'See you soon.', vi: 'Hẹn sớm gặp lại.', start: 12.2, end: 13, answer: l.category === 'spelling-numbers' ? 'soon' : undefined },
        ],
      } });
    }
    return json({ success: true });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + url);
  await page.addStyleTag({ content: 'body{margin:0} *,*::before,*::after{animation:none!important;transition:none!important} #pcw-root,.nav-corner-dock,#ews-pet-layer,.ews-mascot-dock{display:none!important}' });
  return { log, errors, state };
}

// (Lulu or Lumi speaks at random, with a random emoji)
const text = async (page, sel) => (await page.locator(sel).innerText()).replace(/\s+/g, ' ').replace(/\b(Lulu|Lumi) \S+ /g, 'Lulu ').trim();
const toastSeen = (page, t) => expect(page.locator('.toast-msg', { hasText: t }).first()).toBeVisible();
const petsReady = (page) => page.waitForFunction(() => !!window.Pets);

const PAGES = {
  leaderboard: {
    app: '/app/leaderboard', root: '.vlb-shell',
    ready: async (p) => {
      await petsReady(p);
      await p.locator('#dan-lb-list .dan-lb-row').nth(9).waitFor();
      await p.locator('#quiz-lb-list .dan-lb-row').nth(9).waitFor();
      await p.locator('#vlb-lulu > *').first().waitFor();
      await p.locator('.pet-badge, .dan-lb-row .ews-pet-badge, .dan-lb-row svg').first().waitFor();
    },
  },
  shop: {
    app: '/app/shop', root: '.shop-shell',
    ready: async (p) => {
      await petsReady(p);
      await p.locator('#shop-items h3').first().waitFor();
      await p.locator('#shop-susano h3').first().waitFor();
      await p.locator('#shop-pets svg').first().waitFor();
    },
  },
  inbox: {
    app: '/app/inbox', root: '.inbox-layout',
    ready: async (p) => {
      await petsReady(p);
      await p.locator('.msg-item').nth(49).waitFor();
      await p.locator('.msg-item[data-id="m2"]').click();
      await p.locator('#replyText').waitFor();
      await p.locator('.gift-pet-art svg').waitFor();
    },
  },
  profile: {
    app: '/app/profile', root: '.profile-layout',
    ready: async (p) => {
      await petsReady(p);
      await p.locator('#profileName:has-text("An Trần")').waitFor();
      await p.locator('#badgesCard .badge-item').first().waitFor();
      await p.locator('#heatmapCard').waitFor();
      await p.locator('#bandTrendChartWrap svg').waitFor();
      await p.locator('#recentActivity .activity-item').first().waitFor();
      await p.locator('.pfp-cover-dan svg').waitFor();
    },
  },
  tuition: {
    app: '/app/tuition', root: '.tuition-layout',
    ready: async (p) => {
      await p.locator('.fee-card').first().waitFor();
      await p.locator('#qrImg').waitFor();
      await p.locator('.tuition-hero .lh-mascot').waitFor();
    },
  },
  reviewHistory: {
    app: '/app/review-history', root: '.rh-layout',
    ready: async (p) => {
      await p.locator('#rhList .rh-item').nth(9).waitFor();
      await p.locator('#rhPagination').waitFor();
      await p.locator('.rh-hero .lh-mascot').waitFor();
    },
  },
  reviewHistoryMock: {
    app: '/app/review-history?view=mock', root: '.rh-layout',
    ready: async (p) => {
      await p.locator('#mockList .rh-item').nth(9).waitFor();
      await p.locator('#mockPagination').waitFor();
      await p.locator('.rh-hero .lh-mascot').waitFor();
    },
  },
  dictation: {
    app: '/app/dictation', root: '.dict-wrap',
    ready: async (p) => {
      await p.locator('.dict-card').nth(9).waitFor();
      await p.locator('.dict-picker-head .lh-mascot').waitFor();
    },
  },
  // dictationPractice / dictationDrill: the React practice screen was
  // redesigned (word-by-word check, sentence player) — covered by the
  // dictation tests further down instead of a look-alike check.
  shadowing: {
    app: '/app/shadowing', root: '.sh-wrap',
    ready: async (p) => {
      await p.locator('.sh-card').nth(23).waitFor();
      await p.locator('.pg-wrap').waitFor();
      await p.locator('.sh-head .lh-mascot').waitFor();
    },
  },
  grammar: {
    app: '/app/essential-grammar?lesson=present-simple', root: '.eg-layout',
    ready: grammarReady,
  },
  shadowingChooser: { app: '/app/shadowing?lesson=l0', root: '.sh-wrap', ready: shadowReady('.sh-choice.last') },
  shadowingPractice: { app: '/app/shadowing?lesson=l0&mode=shadowing', root: '.sh-wrap', ready: shadowReady('#sh-play') },
  shadowingWatch: { app: '/app/shadowing?lesson=l0&mode=watch', root: '.sh-wrap', ready: shadowReady('#wt-play') },
  shadowingDictation: { app: '/app/shadowing?lesson=l0&mode=dictation', root: '.sh-wrap', ready: shadowReady('#dc-play') },
  wpWelcome: {
    app: '/app/writing-practice', root: '.wp-layout', patch: (s) => { s.advScores = true; },
    ready: wpReady(),
  },
  wpWelcomeFree: {
    app: '/app/writing-practice', root: '.wp-layout', patch: (s) => { s.user = { ...USER, plan: 'free' }; },
    ready: async (p) => { await wpReady()(p); await p.locator('#premium-promo-banner').waitFor(); },
  },
  wpDrill: {
    app: '/app/writing-practice?level=beginner&topic=myself&type=all', root: '.wp-layout',
    ready: wpReady(async (p) => { await typeWbw(p, 'Ia'); await p.locator('.wbw-word.is-done').first().waitFor(); }),
  },
  wpFeedback: {
    app: '/app/writing-practice?level=beginner&topic=myself&type=translation', root: '.wp-layout',
    ready: wpReady(async (p) => {
      await typeWbw(p, 'Iamastudent');
      await p.locator('#feedback-card').waitFor();
      await p.keyboard.press('Enter');
      await p.locator('#vocab-hint-btn').click();
      await p.locator('#vocab-hint-btn').click();
      await p.locator('#answer-box').fill('I like wrong book');
      await p.locator('#submit-btn').click();
      await p.locator('#feedback-card .wp-diff-err').first().waitFor();
      await settle(p);
    }),
  },
  wpCombine: {
    app: '/app/writing-practice?level=beginner&topic=all&type=combine', root: '.wp-layout',
    ready: wpReady((p) => p.locator('#combine-answer-box').waitFor()),
  },
  wpRearrange: {
    app: '/app/writing-practice?level=beginner&topic=all&type=rearrange', root: '.wp-layout',
    patch: (s) => { s.fixedRandom = true; },
    ready: wpReady((p) => p.locator('#rearrange-bank .wp-word-chip', { hasText: 'plays' }).click()),
  },
  wpDone: {
    app: '/app/writing-practice?level=beginner&topic=myself&type=fill_blank', root: '.wp-layout',
    patch: (s) => { s.advScores = true; },
    ready: wpReady(async (p) => {
      await p.locator('#fill-options .wp-option-btn', { hasText: 'on' }).click();
      await p.locator('#fill-input').fill('wrong');
      await p.locator('#submit-btn').click();
      await p.locator('#wp-next-btn').click();
      await p.locator('.wp-wr-item').waitFor();
      await p.locator('#done-icon > *').first().waitFor();
      await p.evaluate(() => { document.querySelectorAll('.wp-done-stats span:last-child').forEach((e) => { e.textContent = '⏱ 0:01'; }); });
    }),
  },
  wpTest: {
    app: '/app/writing-practice', root: '.wp-layout', patch: (s) => { s.fixedRandom = true; },
    ready: wpReady(async (p) => {
      await wpStartTest(p, '15');
      await p.locator('#test-answer-box').fill('I like reading books.');
      await p.locator('#test-next-btn').click();
      await p.locator('#test-rearrange-bank .wp-word-chip').first().waitFor();
      await p.evaluate(() => { document.getElementById('test-timer').textContent = '⏱ 04:29'; });
    }),
  },
  wpTestResults: {
    app: '/app/writing-practice', root: '.wp-layout', patch: (s) => { s.fixedRandom = true; },
    ready: wpReady(async (p) => {
      await wpStartTest(p);
      await p.locator('#test-answer-box').fill('I like reading books.');
      await p.locator('#test-next-btn').click();
      for (const w of ['She', 'plays', 'tennis', 'daily']) await p.locator('#test-rearrange-bank .wp-word-chip', { hasText: w }).click();
      await p.locator('#test-next-btn').click();
      await p.locator('#test-fill-options .wp-option-btn', { hasText: 'in' }).click();
      await p.locator('#test-next-btn').click();
      await p.locator('.wp-test-big-score').waitFor();
      await p.locator('.wp-review-item').nth(2).waitFor();
    }),
  },
  wpHistory: {
    app: '/app/writing-practice', root: '.t1-hist-modal',
    ready: wpReady(async (p) => {
      await p.locator('.t1-hist-open-btn').click();
      await p.locator('.t1-hist-row').nth(1).waitFor();
    }),
  },
  wpQuit: {
    app: '/app/writing-practice?level=beginner&topic=myself&type=translation', root: '.wp-quit-box',
    ready: wpReady(async (p) => {
      await typeWbw(p, 'Iamastudent');
      await p.locator('#feedback-card').waitFor();
      await p.locator('#state-exercise .wp-stop-btn').click();
      await p.locator('#wp-quit-results').waitFor();
    }),
  },
  t1Welcome: {
    app: '/app/task1-practice', root: '.wp-layout', patch: (s) => { s.advScores = true; },
    ready: t1Ready(),
  },
  t1Set2: {
    app: '/app/task1-practice?skill=trend_language&set=set2', root: '.wp-layout',
    ready: t1Ready(),
  },
  t1Translation: {
    app: '/app/task1-practice?skill=noun_phrase', root: '.wp-layout',
    ready: t1Ready(async (p) => { await t1Start(p); await typeWbw(p, 'Thenu'); await p.locator('.wbw-word.is-done').first().waitFor(); }),
  },
  t1Transform: {
    app: '/app/task1-practice?skill=data_description', root: '.wp-layout',
    ready: t1Ready(async (p) => {
      await t1Start(p);
      await p.locator('#vocab-hint-btn').click();
      await p.locator('.t1-hint-chip').waitFor();
    }),
  },
  t1Feedback: {
    app: '/app/task1-practice?skill=data_description', root: '.wp-layout',
    ready: t1Ready(async (p) => {
      await t1Start(p);
      await p.locator('#answer-box').fill('There was a wrong increase');
      await p.locator('#submit-btn').click();
      await p.locator('#feedback-card .wp-diff-err').first().waitFor();
      await settle(p);
    }),
  },
  t1Chart: {
    app: '/app/task1-practice?skill=comparison', root: '.wp-layout',
    patch: (s) => { s.fixedRandom = true; },
    ready: t1Ready(async (p) => { await t1Start(p); await p.locator('#t1-chart svg').waitFor(); await p.locator('#rearrange-bank .wp-word-chip', { hasText: 'topped' }).click(); }),
  },
  t1Fill: {
    app: '/app/task1-practice?skill=trend_language', root: '.wp-layout',
    ready: t1Ready(async (p) => { await t1Start(p); await p.locator('#t1-chart svg').waitFor(); await p.locator('#fill-blank-1').fill('from'); await p.locator('#fill-blank-2').fill('to'); await p.evaluate(() => window.scrollTo(0, 0)); }),
  },
  t1Mc: {
    app: '/app/task1-practice?skill=overview', root: '.wp-layout',
    ready: t1Ready(async (p) => { await t1Start(p); await p.locator('#mc-options .t1-mc-option').nth(2).click(); }),
  },
  t1Error: {
    app: '/app/task1-practice?skill=paraphrase', root: '.wp-layout',
    ready: t1Ready(async (p) => { await t1Start(p); await p.locator('#error-orig-text').waitFor(); }),
  },
  t1Done: {
    app: '/app/task1-practice?skill=paraphrase', root: '.wp-layout',
    patch: (s) => { s.advScores = true; },
    ready: t1Ready(async (p) => {
      await t1Start(p);
      await p.locator('#answer-box').fill('The number of people wrong.');
      await p.locator('#submit-btn').click();
      await p.locator('#next-btn-practice').click();
      await p.locator('.wp-wr-item').waitFor();
      await p.locator('#done-icon > *').first().waitFor();
    }),
  },
  t1Test: {
    app: '/app/task1-practice', root: '.wp-layout', patch: (s) => { s.fixedRandom = true; },
    ready: t1Ready(async (p) => {
      await wpStartTest(p, '15');
      await p.locator('#test-answer-box').fill('There was an increase of 10%');
      await p.locator('#test-next-btn').click();
      await p.locator('#test-rearrange-bank .wp-word-chip').first().waitFor();
      await p.locator('#test-chart svg').waitFor();
      await p.evaluate(() => { document.getElementById('test-timer').textContent = '⏱ 05:59'; });
    }),
  },
  t1TestResults: {
    app: '/app/task1-practice', root: '.wp-layout', patch: (s) => { s.fixedRandom = true; },
    ready: t1Ready(async (p) => {
      await wpStartTest(p);
      await p.locator('#test-answer-box').fill('There was an increase of 10%');
      await p.locator('#test-next-btn').click();
      for (const w of ['China', 'topped', 'the', 'list']) await p.locator('#test-rearrange-bank .wp-word-chip', { hasText: w }).click();
      await p.locator('#test-next-btn').click();
      await p.locator('#test-fill-blank-1').fill('from');
      await p.locator('#test-fill-blank-2').fill('to');
      await p.locator('#test-next-btn').click();
      await p.locator('#test-mc-options .t1-mc-option').nth(1).click();
      await p.locator('#test-next-btn').click();
      await p.locator('#test-review-list > div').nth(3).waitFor();
    }),
  },
  t1History: {
    app: '/app/task1-practice', root: '.t1-hist-modal',
    ready: t1Ready(async (p) => {
      await p.locator('.t1-hist-open-btn').first().click();
      await p.locator('.t1-hist-row').nth(1).waitFor();
    }),
  },
  t1Quit: {
    app: '/app/task1-practice?skill=data_description', root: '.wp-quit-box',
    ready: t1Ready(async (p) => {
      await t1Start(p);
      await p.locator('#answer-box').fill('There was an increase of 10%');
      await p.locator('#submit-btn').click();
      await p.locator('#feedback-card').waitFor();
      await p.locator('#state-exercise .wp-stop-btn').click();
      await p.locator('#quit-title').waitFor();
    }),
  },
};

// Task 1 Grammar: the skill counts are in, then the given steps
function t1Ready(steps) {
  return async (p) => {
    await p.locator('.t1-skill-tab .wp-lc-badge').first().waitFor({ state: 'attached' });
    if (steps) await steps(p);
  };
}
// "Bắt đầu luyện tập", then the first exercise is on screen
async function t1Start(p) {
  await p.locator('.wp-welcome-start').click();
  await p.locator('#exercise-card').waitFor();
}

// Luyện viết câu giao tiếp: the filter counts are in, then the given steps
function wpReady(steps) {
  return async (p) => {
    await p.locator('.wp-topic-btn .wp-lc-badge').first().waitFor({ state: 'attached' });
    await p.locator('.wp-level-btn .wp-lc-badge').first().waitFor({ state: 'attached' });
    if (steps) await steps(p);
  };
}
// Thi thử from the sidebar, or on a phone from the settings sheet
async function wpStartTest(p, count) {
  const phone = !(await p.locator('#btn-mode-test').isVisible());
  if (phone) { await p.locator('#wp-mob-fab').click(); await p.locator('#sheet-btn-mode-test').click(); await p.locator('#wp-mob-fab').click(); }
  else await p.locator('#btn-mode-test').click();
  const box = phone ? '#sheet-test-setup' : '#test-setup';
  if (count) await p.locator(box + ' [data-tcount="' + count + '"]').click();
  await p.locator(box + ' .wp-start-test-btn').click();
}
const typeWbw = (page, letters) => page.locator('.wbw-input').pressSequentially(letters, { delay: 15 });
// A smooth scrollIntoView has come to rest
const settle = (p) => p.evaluate(() => new Promise((done) => {
  let last = -1;
  const timer = setInterval(() => {
    if (window.scrollY === last) { clearInterval(timer); done(); }
    last = window.scrollY;
  }, 200);
}));

async function grammarReady(p) {
  await p.locator('.eg-hero .lh-mascot').waitFor();
  await p.locator('.eg-hist-row').first().waitFor();
  await p.locator('.eg-lesson-item .wp-item-done-icon').first().waitFor({ state: 'attached' });
}

function shadowReady(sel) {
  return async (p) => {
    await p.locator('#sh-list .sh-item').nth(2).waitFor();
    await p.locator('iframe#yt-player').waitFor({ state: 'attached' });
    await p.locator(sel).waitFor();
  };
}

// Open one tab of the profile, on either version of the page
const profileTab = (name, sel) => async (p) => {
  await PAGES.profile.ready(p);
  await p.locator(`.tab-btn[data-tab="${name}"]`).click();
  await p.locator(sel).first().waitFor();
  // The click scrolls smoothly, and the sticky sidebar moves with it
  await p.evaluate(() => new Promise((done) => {
    let last = -1;
    const timer = setInterval(() => {
      if (window.scrollY === last) { clearInterval(timer); done(); }
      last = window.scrollY;
    }, 200);
  }));
};

// The screen renders in the app without errors and nothing scrolls sideways
async function compare(browser, name, label, { viewport = { width: 1280, height: 900 }, patch = () => {}, ready, root } = {}) {
  const cfg = { ...PAGES[name], root: root || PAGES[name].root };
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const state = makeState();
  cfg.patch?.(state);
  patch(state);
  const { errors } = await open(page, cfg.app, state);
  await (ready || cfg.ready)(page);
  await expect(page.locator(cfg.root).first()).toBeVisible();
  expect((await text(page, cfg.root)).length).toBeGreaterThan(5);
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}-${label}.png`.replace(/\s+/g, '-')), fullPage: true });
  await ctx.close();
  expect(errors).toEqual([]);
}

for (const name of Object.keys(PAGES)) {
  test(`${name} renders (desktop)`, ({ browser }) => compare(browser, name, 'desktop'));
  test(`${name} renders (phone)`, ({ browser }) => compare(browser, name, 'phone', { viewport: { width: 390, height: 844 } }));
  test(`${name} renders (dark)`, ({ browser }) => compare(browser, name, 'dark', { patch: (s) => { s.theme = 'dark'; } }));
}

// Every kind of result on screen at once
const grammarWorked = async (p) => {
  await grammarReady(p);
  const rows = p.locator('.eg-vf-row .eg-drill-input');
  await rows.nth(0).fill('went');
  await rows.nth(1).fill('wrong');
  await p.locator('.eg-drill-actions .eg-ex-reveal-btn').first().click();
  await p.locator('.eg-vf-row.eg-drill-bad').waitFor();
  await p.locator('.eg-conj-input').fill('work');
  await p.locator('.eg-drill-actions .eg-ex-reveal-btn').nth(1).click();
  await p.locator('.eg-conj-row.eg-drill-bad').waitFor();
  await p.locator('.eg-tr-input').fill('I know');
  await p.locator('.eg-tr-actions .eg-ex-reveal-btn').click();
  await p.locator('.eg-tr-head-bad').waitFor();
  await p.locator('.eg-tr-actions .ask-lulu').click();
  await p.locator('.eg-tr-hint.vis').waitFor();
  await p.locator('.eg-ex-item input.eg-ex-input').fill('goes');
  await p.locator('.eg-ex-item:has(input.eg-ex-input) .eg-ex-reveal-btn').click();
  await p.locator('.eg-ex-answer-panel.vis').waitFor();
  await p.locator('.eg-quiz-q .eg-quiz-option').first().click();
  await p.locator('#eg-grade-footer button').waitFor();
  await p.locator('.ews-lulu-say, .ask-lulu-bubble').first().waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
  await p.mouse.move(0, 0);
};
test('grammar with every drill answered renders', ({ browser }) => compare(browser, 'grammar', 'worked', { ready: grammarWorked }));
test('grammar with every drill answered renders (phone)', ({ browser }) => compare(browser, 'grammar', 'worked phone', { ready: grammarWorked, viewport: { width: 390, height: 844 } }));
test('grammar with every drill answered renders (dark)', ({ browser }) => compare(browser, 'grammar', 'worked dark', { ready: grammarWorked, patch: (s) => { s.theme = 'dark'; } }));

const shopReady = async (p) => {
  await petsReady(p);
  await p.locator('#shop-items h3').first().waitFor();
  await p.locator('#shop-pets svg').first().waitFor();
};
const boardsReady = async (p) => {
  await petsReady(p);
  await p.locator('#dan-lb-list[aria-busy]').waitFor({ state: 'detached' });
  await p.locator('#quiz-lb-list[aria-busy]').waitFor({ state: 'detached' });
  await p.locator('#vlb-lulu > *').first().waitFor();
};
const inboxReady = (sel) => (p) => p.locator(sel).first().waitFor();

const VARIANTS = [
  ['shop', 'new student who won the hammer bet', shopReady, (s) => {
    s.pets = new Set();
    s.shopPatch = { pet: null, activePet: '', effects: { hopeLast: { day: '2026-11-17', success: true, base: 12 } } };
  }],
  ['shop', 'pet at home, lost bet, caked without a towel', shopReady, (s) => {
    s.owned.towel = 0;
    s.shopPatch = { pet: null, activePet: '', effects: { hopeLast: { day: '2026-11-16', success: false, base: 2, penalty: 5 }, cakedUntil: inHours(5.5) } };
  }],
  ['shop', 'gift not earned yet, quota reached', shopReady, (s) => {
    s.gift = null;
    s.wallet = 3;
    s.shopPatch = { effects: { hope: { base: 12, quota: 10, penalty: 5 } } };
  }],
  ['shop', 'load failed', (p) => p.locator('#shop-load-error').waitFor(), (s) => { s.failShop = true; }],
  ['leaderboard', 'first place, nobody on the quiz board', boardsReady, (s) => {
    s.boardPatch = {
      streak: { me: { rank: 1, total: 45, streak: 40, hidden: true } },
      quiz: { leaderboard: [], total: 0, me: { rank: null, total: 0 } },
    };
  }],
  ['leaderboard', 'staff account shape, no shop', boardsReady, (s) => {
    s.failShop = true;
    s.boardPatch = { streak: { me: null }, quiz: { me: null } };
  }],
  ['leaderboard', 'tied with the rank above', boardsReady, (s) => {
    s.boardPatch = {
      streak: { me: { rank: 7, total: 45, streak: 34 } },
      quiz: { me: { rank: 5, total: 12, score: 95, attempts: 3, timeSpent: 70, nextScore: 95 } },
    };
  }],
  ['leaderboard', 'boards failed', (p) => p.locator('#quiz-lb-list .dan-lb-empty').waitFor(), (s) => { s.failBoards = true; }],
  ['inbox', 'empty', inboxReady('.empty-state'), (s) => { s.messages = []; }],
  ['inbox', 'load failed', inboxReady('.empty-state p:has-text("Lỗi máy chủ")'), (s) => { s.failInbox = true; }],
  ['inbox', 'claimed gift in a broadcast', async (p) => {
    await p.locator('.msg-item[data-id="m1"]').click();
    await p.locator('.gift-claimed-label').waitFor();
  }, (s) => { Object.assign(s.messages[1], { giftHammers: 1, giftClaimed: true }); }],
  ['profile', 'edit tab', profileTab('edit', '#editFirstName'), () => {}],
  ['profile', 'security tab', profileTab('security', '#secNewPass'), () => {}],
  ['profile', 'security tab of a Google account', profileTab('security', '#secSocialNote'), (s) => { s.profile.hasPassword = false; }],
  ['profile', 'history tab', profileTab('history', '#readingHistory tr'), () => {}],
  ['profile', 'inventory tab', profileTab('inventory', '.inv-pet svg'), () => {}],
  ['profile', 'empty inventory', profileTab('inventory', '.inv-empty'), (s) => {
    s.pets = new Set(); s.owned = {}; s.danielHammer = { count: 0, canUse: false };
  }],
  ['profile', 'free account with nothing done yet', async (p) => {
    await petsReady(p);
    await p.locator('#profileName:has-text("An Trần")').waitFor();
    await p.locator('#bandTrendChartWrap div').waitFor();
    await p.locator('#planUpgradeBtn').waitFor();
  }, (s) => {
    Object.assign(s.profile, { plan: 'free', planExpiresAt: null, planStartedAt: null, bio: '', studyMotto: '', targetBand: null, targetExamDate: null });
    s.stats = { streak: 0 };
    s.badges = { success: true, badges: [], earnedCount: 0, totalCount: 0 };
  }],
  // 2026-12-16: a running Premium (20 days left) can renew / buy a longer package any time
  ['profile', 'Premium with time left can renew', async (p) => {
    await p.locator('#planUpgradeBtn:has-text("Gia hạn / nâng cấp gói Premium")').waitFor();
  }, () => {}],
  ['profile', 'Premium ending in 3 days', async (p) => {
    await p.locator('#planUpgradeBtn').waitFor();
  }, (s) => { s.profile.planExpiresAt = new Date(NOW + 2.5 * 86400000).toISOString(); }],
  ['profile', 'expired Premium', async (p) => {
    await p.locator('.plan-tag--expired').waitFor();
  }, (s) => { s.profile.planExpiresAt = daysAgo(2); }],
];

for (const [name, label, ready, patch] of VARIANTS) {
  test(`${name} renders: ${label}`, ({ browser }) => compare(browser, name, label, { ready, patch }));
}

for (const [tab, sel] of [['edit', '#editFirstName'], ['security', '#secNewPass'], ['history', '#readingHistory tr'], ['inventory', '.inv-pet svg']]) {
  const ready = profileTab(tab, sel);
  test(`profile ${tab} tab renders (dark)`, ({ browser }) => compare(browser, 'profile', `${tab} dark`, { ready, patch: (s) => { s.theme = 'dark'; } }));
  test(`profile ${tab} tab renders (phone)`, ({ browser }) => compare(browser, 'profile', `${tab} phone`, { ready, viewport: { width: 390, height: 844 } }));
}

for (const theme of ['light', 'dark']) {
  const patch = (s) => { s.theme = theme; };
  test(`buy dialog renders (${theme})`, ({ browser }) => compare(browser, 'shop', `buy dialog ${theme}`, {
    patch,
    root: '.shop-qty-modal',
    ready: async (p) => { await shopReady(p); await p.locator('[data-buy="cake"]').click(); await p.locator('.shop-qty-input').waitFor(); },
  }));
  test(`gift dialog renders (${theme})`, ({ browser }) => compare(browser, 'profile', `gift dialog ${theme}`, {
    patch,
    root: '.inv-gift-modal',
    ready: async (p) => {
      await profileTab('inventory', '[data-inv-gift-item="cake"]')(p);
      await p.locator('[data-inv-gift-item="cake"]').click();
      await p.locator('.inv-gift-modal [data-gift-to="u9"]').click();
    },
  }));
}

async function leaderboardFlow(page, log) {
  await PAGES.leaderboard.ready(page);
  await expect(page.locator('#dan-lb-list .dan-lb-row')).toHaveCount(11); // top 10 + my pinned row
  await expect(page.locator('.vlb-more[data-more="streak"]')).toContainText('+20');
  await page.locator('.vlb-more[data-more="streak"]').click();
  await expect(page.locator('#dan-lb-list .dan-lb-row')).toHaveCount(31);
  await expect(page.locator('.vlb-more[data-more="streak"]')).toContainText('+5');

  await page.locator('#dan-lb-list .dan-lb-row').nth(4).locator('.dan-lb-name').click();
  await expect(page.locator('#modal-peer-profile')).toBeVisible();
  await page.evaluate(() => window.closePeerProfile());

  // 🎂 / 🔍 must not open the row's profile
  await page.locator('[data-cake="u0"]').click();
  await expect(page.locator('#shared-confirm-modal')).toBeVisible();
  await expect(page.locator('#modal-peer-profile')).toBeHidden();
  await page.locator('#shared-confirm-ok').click();
  await toastSeen(page, 'dính đầy kem');
  await expect(page.locator('.vlb-shop-bits')).toContainText('Bạn có 1 🎂');
  await expect(page.locator('#dan-lb-list .dan-lb-row')).toHaveCount(31); // "Xem thêm" survives the refresh

  await page.locator('[data-lens="u2"]').click();
  await page.locator('#shared-confirm-ok').click();
  await toastSeen(page, 'đã rách');
  await expect(page.locator('[data-lens]')).toHaveCount(0);

  await expect(page.locator('#modal-peer-profile')).toBeHidden();
  expect(log).toHaveLength(2);
}

async function shopFlow(page, log, state) {
  await PAGES.shop.ready(page);
  await expect(page.locator('[data-buy="iceShield"]')).toBeDisabled();
  await expect(page.locator('[data-buy="iceShield"]')).toHaveText('Đã đầy');

  const dlg = page.locator('.shop-qty-modal');
  await page.locator('[data-buy="cake"]').click();
  await expect(dlg.locator('.shop-qty-input')).toBeFocused();
  await expect(dlg.locator('[data-step="-1"]')).toBeDisabled();
  await dlg.locator('[data-step="1"]').click();
  await expect(dlg.locator('.shop-qty-total')).toContainText('2 × 🔥 10 = 🔥 20');
  await dlg.locator('[data-set="10"]').click();
  await expect(dlg.locator('[data-ok]')).toHaveText('Mua 10 · 🔥 100');
  await dlg.locator('.shop-qty-input').fill('500');
  await expect(dlg.locator('[data-ok]')).toHaveText('Mua 20 · 🔥 200');
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);

  await page.locator('[data-buy="cake"]').click();
  await dlg.locator('.shop-qty-input').fill('3');
  await page.keyboard.press('Enter');
  await toastSeen(page, 'Đã mua 3 Bánh Kem');
  await expect(page.locator('#shop-wallet-value')).toHaveText('170');

  await page.locator('[data-buy-pet="shiba"]').click();
  await expect(page.locator('#shared-confirm-title')).toContainText('Shiba');
  await page.locator('#shared-confirm-ok').click();
  await toastSeen(page, 'đã về nhà với bạn');
  await expect(page.locator('#shop-wallet-value')).toHaveText('140');

  await page.locator('[data-pet-gift]').click();
  await toastSeen(page, 'mang về +4');
  await expect(page.locator('.shop-gift-done')).toBeVisible();

  state.failBuy = true;
  await page.locator('[data-buy="towel"]').click();
  await dlg.locator('[data-ok]').click();
  await toastSeen(page, 'Ví không đủ lửa');
  state.failBuy = false;

  expect(log).toHaveLength(4);
}

async function profileFlow(page, log, state, isApp) {
  await PAGES.profile.ready(page);
  await expect(page.locator('.tab-btn.active')).toHaveAttribute('data-tab', 'overview');
  await expect(page.locator('#streakCount')).toHaveText('12 lửa');
  await expect(page.locator('#planBadge')).toContainText('Premium');

  await page.locator('.tab-btn[data-tab="edit"]').click();
  await expect(page.locator('#editFirstName')).toHaveValue('An');
  await expect(page.locator('#editTargetBand')).toHaveValue('7');
  await expect(page.locator('#bioCount')).toHaveText('15');
  await page.locator('#editFirstName').fill('Sai');
  await page.locator('#tab-edit .btn-primary').click();
  await expect(page.locator('#editMsg')).toHaveText('Tên không hợp lệ');
  await page.locator('#editFirstName').fill('Bình');
  await page.locator('#editMotto').fill('Học đều');
  await page.locator('#editTargetBand').selectOption('7.5');
  await page.locator('#editLastName').press('Enter');
  await expect(page.locator('#editMsg')).toHaveText('Đã lưu thay đổi thành công!');
  await expect(page.locator('#profileName')).toHaveText('Bình Trần');
  await expect(page.locator('#mottoText')).toHaveText('Học đều');
  await expect(page.locator('#targetBandDisplay')).toHaveText('7.5');
  await page.locator('.accent-swatch[data-primary="#10b981"]').click();
  await expect(page.locator('.accent-swatch.active')).toHaveAttribute('data-primary', '#10b981');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('profileAccent')).primary)).toBe('#10b981');
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--brand'))).toBe('#10b981');

  await page.locator('.tab-btn[data-tab="security"]').click();
  const submit = page.locator('#tab-security .btn-primary');
  await submit.click();
  await expect(page.locator('#secMsg')).toHaveText('Vui lòng nhập mật khẩu hiện tại');
  await page.locator('#secCurrentPass').fill('mat-khau-cu');
  await page.locator('#secNewPass').fill('ngan');
  await submit.click();
  await expect(page.locator('#secMsg')).toHaveText('Mật khẩu phải có ít nhất 8 ký tự');
  await page.locator('#secNewPass').fill('mat-khau-moi');
  await page.locator('#secConfirmPass').fill('khac-han-nhe');
  await submit.click();
  await expect(page.locator('#secMsg')).toHaveText('Mật khẩu xác nhận không khớp');
  await page.locator('#secCurrentPass').fill('sai-mat-khau');
  await page.locator('#secConfirmPass').fill('mat-khau-moi');
  await submit.click();
  await expect(page.locator('#secMsg')).toHaveText('Mật khẩu hiện tại không đúng');
  await page.locator('#secCurrentPass').fill('mat-khau-cu');
  await page.locator('#secConfirmPass').press('Enter');
  await expect(page.locator('#secMsg')).toHaveText('Đã đổi mật khẩu thành công');
  await expect(page.locator('#secNewPass')).toHaveValue('');
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBe('new-token');

  await page.locator('.tab-btn[data-tab="history"]').click();
  await expect(page.locator('#readingHistory tr:visible')).toHaveCount(9);
  await page.locator('#readingHistory button').click();
  await expect(page.locator('#readingHistory tr:visible')).toHaveCount(12);
  await expect(page.locator('#readingHistory button')).toHaveText('Thu gọn');

  await page.locator('#avatarInput').setInputFiles({
    name: 'a.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'),
  });
  await expect(page.locator('img#avatarDisplay')).toHaveAttribute('src', /buaDaniel/);
  // (the old page has no account dock, so no menu avatar to update)
  if (isApp) await expect(page.locator('#navAvatar img')).toHaveAttribute('src', /buaDaniel/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('user')).avatar)).toContain('buaDaniel');

  await page.locator('.tab-btn[data-tab="inventory"]').click();
  await page.locator('[data-inv-use="crown"], [data-inv-use="towel"]').first().waitFor();
  await page.locator('[data-inv-use="towel"]').click();
  await page.locator('#shared-confirm-ok').click();
  await toastSeen(page, 'Lau sạch bong');
  // Khiên Băng is not sellable: gift button only
  await expect(page.locator('[data-inv-gift-item="iceShield"]')).toBeVisible();
  await expect(page.locator('[data-inv-sell-item="iceShield"]')).toHaveCount(0);
  await page.locator('[data-inv-sell-item="cake"]').click();
  await page.locator('#shared-confirm-ok').click();
  await toastSeen(page, 'Đã bán');
  await page.locator('[data-inv-daniel]').click();
  await page.locator('#shared-confirm-ok').click();
  await toastSeen(page, 'Đã khôi phục chuỗi 9');
  await page.locator('[data-inv-walk-off]').first().click();
  await toastSeen(page, 'đã về nghỉ');
  await page.locator('[data-inv-gift-item="cake"]').click();
  const gift = page.locator('.inv-gift-modal');
  await expect(gift.locator('[data-ok]')).toBeDisabled();
  await gift.locator('[data-gift-to="u9"]').click();
  await gift.locator('[data-step="1"]').click();
  await expect(gift.locator('[data-ok]')).toHaveText('🎁 Tặng 2 cho Giang');
  await gift.locator('[data-ok]').click();
  await toastSeen(page, 'Đã gửi 2');
  await expect(gift).toHaveCount(0);
  expect(log.filter((l) => !l.startsWith('POST /user/avatar'))).toHaveLength(9);
}

async function inboxFlow(page, log, state, isApp) {
  await page.locator('.msg-item').nth(49).waitFor();
  await expect(page.locator('#unreadBadge')).toHaveText('3');
  await page.locator('.msg-item[data-id="m0"]').click();
  await expect(page.locator('.detail-subject')).toHaveText('Tin nhắn số 0');
  await expect(page.locator('#unreadBadge')).toHaveText('2');
  await expect(page.locator('.msg-item[data-id="m0"]')).toHaveClass(/selected/);
  await expect(page.locator('.msg-item[data-id="m0"] .dot-unread')).toHaveCount(0);

  await page.locator('#replySendBtn').click();
  await expect(page.locator('#replyText')).toBeFocused();
  await page.locator('#replyText').fill('Em cảm ơn thầy');
  await page.locator('#replySendBtn').click();
  await toastSeen(page, 'Đã gửi phản hồi');
  await expect(page.locator('#replyText')).toHaveValue('');

  await page.locator('#claimGiftBtn').click();
  await toastSeen(page, 'Đã nhận quà: 2 búa, 3 lửa');
  await expect(page.locator('.gift-claimed-label')).toBeVisible();

  await page.locator('.msg-item[data-id="m2"]').click();
  await expect(page.locator('.detail-subject')).toHaveText('Tin nhắn số 2');
  await page.locator('.detail-actions .btn-danger').click();
  await expect(page.locator('#shared-confirm-msg')).toContainText('còn quà chưa nhận');
  await page.locator('#shared-confirm-ok').click();
  await expect(page.locator('.msg-item[data-id="m2"]')).toHaveCount(0);
  await expect(page.locator('.detail-placeholder')).toBeVisible();

  await expect(page.locator('#loadMoreBtn')).toContainText('Xem thêm (49/59)');
  await page.locator('#loadMoreBtn').click();
  // The delete shifts the server's pages by one: the old page then misses a
  // message, the app reads the shifted page again and shows all 59.
  await expect(page.locator('.msg-item')).toHaveCount(isApp ? 59 : 58);
  expect(log.length).toBe(5);
}

async function tuitionFlow(page) {
  await PAGES.tuition.ready(page);
  await page.locator('#nbtn-f1').click();
  await expect(page.locator('#fcard-f1 .status-notified')).toBeVisible(); // the old page gets there by reloading
}

async function dictationFlow(page, log) {
  await page.locator('.dict-card', { hasText: 'Cam 18 Test 1' }).click();
  await page.locator('.dict-num-btn').nth(2).waitFor();
  await page.fill('#dict-input', 'hello wrong');
  await page.click('#dict-check-btn');
  await expect(page.locator('#dict-status')).toContainText('Incorrect');
  await page.fill('#dict-input', 'Hello there, my friend.');
  await page.keyboard.press('Enter');
  await expect(page.locator('#dict-status')).toContainText('Correct!');
  await page.click('.dict-back-btn');
  await page.locator('.dict-card').first().waitFor();
  await expect.poll(() => log.length).toBe(1);
}

async function shadowingFlow(page, log) {
  await page.locator('.sh-card[data-slug="l0"]').click();
  await page.locator('.sh-choice[data-mode="dictation"]').click();
  await page.fill('#dc-input', 'Hello there my friend');
  await page.keyboard.press('Enter');
  await expect(page.locator('#dc-score')).toContainText('Chính xác');
  await page.click('.sh-back');
  await page.locator('.sh-card').first().waitFor();
  await expect.poll(() => log.length).toBe(1);
}

async function grammarFlow(page, log) {
  await grammarReady(page);
  await page.locator('.eg-ex-item[data-ref] .eg-quiz-option').nth(1).click();
  await page.locator('.eg-quiz-q').nth(0).locator('.eg-quiz-option').nth(1).click();
  await page.locator('.eg-quiz-q').nth(1).locator('.eg-quiz-option').nth(1).click();
  await expect(page.locator('#eg-quiz-result')).toContainText('67%');
  await expect.poll(() => log.length).toBe(1);
  log[0] = log[0].replace(/"timeSpent":\d+/, '"timeSpent":1');
}

// Types a sentence into the "gõ từng chữ" drill, letters only
const typeDrill = (page, letters) => page.locator('.wbwd-input').pressSequentially(letters, { delay: 15 });
async function wpFlow(page, log) {
  const fb = page.locator('#feedback-card');
  await typeWbw(page, 'Iamastudent');
  await expect(fb).toContainText('Câu đúng ngữ pháp.');
  await page.keyboard.press('Enter');
  await page.locator('#vocab-hint-btn').click();
  await page.locator('#answer-box').fill('I like wrong books');
  await page.locator('#answer-box').press('Enter');
  await expect(fb).toContainText('Sai thì của động từ.');
  await page.locator('#wp-next-btn').click();
  for (const w of ['She', 'plays', 'tennis', 'daily']) await page.locator('#rearrange-bank .wp-word-chip', { hasText: w }).click();
  await page.locator('#submit-btn').click();
  await expect(fb).toContainText('Câu đúng');
  await page.locator('#wp-next-btn').click();
  await page.locator('#skip-btn').click(); // the blank comes back at the end
  await page.locator('#answer-box').fill('I really like music a lot.');
  await page.locator('#submit-btn').click();
  await expect(page.locator('#result-banner')).toHaveText('📖 Xem câu mẫu để so sánh');
  await page.locator('#wp-next-btn').click();
  await page.locator('#combine-answer-box').fill('It rained, so we stayed home.');
  await page.locator('#combine-answer-box').press('Enter');
  await expect(fb).toBeVisible();
  await page.locator('#wp-next-btn').click();
  await expect(page.locator('#type-tag')).toHaveText('✏️ Điền chỗ trống');
  await page.locator('#fill-input').fill('in');
  await page.locator('#fill-input').press('Enter');
  await expect(fb).toBeVisible();
  await page.locator('#wp-next-btn').click();
  await expect(page.locator('#done-summary')).toHaveText('Bạn đã hoàn thành 6 bài và kiếm được 80 XP!');
  // Thi thử: switching mode asks first
  await page.locator('#btn-mode-test').click();
  await page.locator('#wp-quit-leave-btn').click();
  await page.locator('#test-setup .wp-start-test-btn').click();
  await page.locator('#test-answer-box').fill('I like reading books.');
  await page.locator('#test-next-btn').click();
  for (const w of ['She', 'plays', 'tennis', 'daily']) await page.locator('#test-rearrange-bank .wp-word-chip', { hasText: w }).click();
  await page.locator('#test-next-btn').click();
  await page.locator('#test-fill-options .wp-option-btn', { hasText: 'in' }).click();
  await page.locator('#test-next-btn').click();
  await expect(page.locator('.wp-test-big-score')).toContainText('67%');
  // Back to practice, start over: three wrong letters fail the sentence without a check
  await page.locator('#test-results .wp-more-btn').click();
  await page.locator('#state-done .wp-restart-btn').click();
  for (const ch of 'xxx') { await page.locator('.wbw-input').press(ch); await page.waitForTimeout(320); }
  await expect(fb).toContainText('Bạn gõ sai từ “I” 3 lần');
  await page.locator('#state-exercise .wp-stop-btn').click();
  await expect(page.locator('#wp-quit-ring-pct')).toHaveText('0%');
  await page.locator('#wp-quit-leave-btn').click();
  await expect(page.locator('#done-summary')).toHaveText('Bạn đã hoàn thành 1 bài và kiếm được 5 XP!');
  await expect.poll(() => log.length).toBe(9);
}

async function t1Flow(page, log) {
  const fb = page.locator('#feedback-card');
  const next = page.locator('#next-btn-practice');
  // A mouse resting on the button's edge makes its hover lift flicker: move it away first
  const goNext = async () => { await page.mouse.move(0, 0); await next.click(); };
  await t1Start(page);
  await typeWbw(page, 'Thenumberofusersrose');
  await expect(fb).toContainText('Chính xác');
  await page.keyboard.press('Enter');
  await page.locator('#vocab-hint-btn').click();
  await page.locator('#answer-box').fill('There was a wrong increase');
  await page.locator('#answer-box').press('Enter');
  await expect(fb).toContainText('Dùng danh từ increase.');
  await goNext();
  for (const w of ['China', 'topped', 'the', 'list']) await page.locator('#rearrange-bank .wp-word-chip', { hasText: w }).click();
  await page.locator('#submit-btn').click();
  await expect(page.locator('#result-banner')).toHaveText('✅ Chính xác!');
  await goNext();
  await page.locator('#skip-btn').click(); // the blank comes back at the end
  await page.locator('#mc-options .t1-mc-option').nth(1).click();
  await page.locator('#submit-btn').click();
  await expect(fb).toBeVisible();
  await goNext();
  await page.locator('#answer-box').fill('The number of people increased.');
  await page.locator('#answer-box').press('Enter');
  await expect(fb).toBeVisible();
  await goNext();
  await expect(page.locator('#type-tag')).toHaveText('✏️ Điền chỗ trống');
  // two blanks → two numbered boxes; Enter in the first one moves on, in the last one checks
  await page.locator('#fill-blank-1').fill('from');
  await page.locator('#fill-blank-1').press('Enter');
  await expect(page.locator('#fill-blank-2')).toBeFocused();
  await page.locator('#fill-blank-2').fill('to');
  await page.locator('#fill-blank-2').press('Enter');
  await expect(fb).toBeVisible();
  await goNext();
  await expect(page.locator('#done-summary')).toHaveText('Hoàn thành 6 câu — tỉ lệ đúng 83%');
  // only the wrong one again
  await page.locator('#done-retry-wrong-btn').click();
  await expect(page.locator('#ex-counter')).toHaveText('1 / 1');
  await page.locator('#answer-box').fill('There was an increase of 10%');
  await page.locator('#submit-btn').click();
  await goNext();
  await expect(page.locator('#done-summary')).toHaveText('Hoàn thành 1 câu — tỉ lệ đúng 100%');
  // Thi thử: switching mode asks first
  await page.locator('#btn-mode-test').click();
  await page.locator('#quit-leave-btn').click();
  await page.locator('#test-setup .wp-start-test-btn').click();
  await page.locator('#test-answer-box').fill('There was an increase of 10%');
  await page.locator('#test-next-btn').click();
  for (const w of ['China', 'topped', 'the', 'list']) await page.locator('#test-rearrange-bank .wp-word-chip', { hasText: w }).click();
  await page.locator('#test-next-btn').click();
  await page.locator('#test-fill-blank-1').fill('from');
  await page.locator('#test-fill-blank-2').fill('to');
  await page.locator('#test-fill-blank-2').press('Enter');
  await page.locator('#test-mc-options .t1-mc-option').nth(1).click();
  await page.locator('#test-next-btn').click();
  await expect(page.locator('#test-score-header h2')).toHaveText('75%');
  // Back to practice, start over: three wrong letters fail the sentence without a check
  await page.locator('#test-results .wp-more-btn').click();
  await page.locator('#state-done .wp-restart-btn:not(#done-retry-wrong-btn)').click();
  for (const ch of 'xxx') { await page.locator('.wbw-input').press(ch); await page.waitForTimeout(320); }
  await expect(fb).toContainText('Bạn gõ sai từ “The” 3 lần');
  await page.locator('#state-exercise .wp-stop-btn').click();
  await expect(page.locator('#quit-title')).toHaveText('Dừng luyện tập?');
  await page.locator('#quit-leave-btn').click();
  await expect(page.locator('#done-summary')).toHaveText('Hoàn thành 1 câu — tỉ lệ đúng 0%');
  // every graded answer saved by its /check; only the given-up drill goes by /save-batch
  await expect.poll(() => log.length).toBe(9);
}

const FLOWS = { t1Welcome: t1Flow, wpDrill: wpFlow, grammar: grammarFlow, leaderboard: leaderboardFlow, shop: shopFlow, inbox: inboxFlow, profile: profileFlow, tuition: tuitionFlow, dictation: dictationFlow, shadowing: shadowingFlow };

for (const [name, flow] of Object.entries(FLOWS)) {
  test(`${name}: every action sends the recorded requests`, async ({ browser }) => {
    const run = async (url) => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await ctx.newPage();
      const { log, state, errors } = await open(page, url);
      await flow(page, log, state, url.startsWith('/app/'));
      await ctx.close();
      // (the picture itself is re-encoded by each browser run)
      return { log: log.map((l) => l.replace(/^(POST \/user\/avatar) .*/, '$1').replace(/"sessionId":"[^"]+"/, '"sessionId":"x"')
        // the sample exam date is 30 days from today: record it as that, not as a calendar day
        .split(`"targetExamDate":"${EXAM_DAY}"`).join('"targetExamDate":"(today+30d)"')), errors };
    };
    const now = await run(PAGES[name].app);
    expect(now.errors).toEqual([]);
    expectRecordedRequests('student-app-social', name, now.log);
  });
}

test.describe('inside the React app', () => {
  test.beforeEach(({ page }) => page.setViewportSize({ width: 1280, height: 900 }));

  // 2026-12-12: the 2nd daily vocab session comes due at 12:30 while the page
  // is open; the 403 VOCAB_DAILY_REQUIRED used to open "Gia hạn Premium" for
  // a paying student (every 403 was read as "no Premium").
  test('task 1 grammar: a vocab lock asks for vocab, not a Premium renewal', async ({ page }) => {
    const state = { ...makeState(), vocabLock: true };
    await open(page, '/app/task1-practice', state);
    await t1Ready()(page);
    await page.locator('.wp-welcome-start').click();
    const dlg = page.locator('#shared-confirm-modal');
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText('Học từ vựng trước đã nhé');
    await expect(dlg).toContainText('phiên từ vựng thứ 2');
    await expect(page.locator('#um-overlay.open')).toHaveCount(0);
    await dlg.locator('button:has-text("Học từ vựng ngay")').click();
    await page.waitForURL('**/app/vocab-daily?go=1');
  });

  for (const [from, to] of [
    ['/vocab-leaderboard.html', '/app/leaderboard'], ['/shop.html', '/app/shop'],
    ['/inbox.html', '/app/inbox'], ['/inbox.html?msg=m7', '/app/inbox?msg=m7'],
    ['/profile.html', '/app/profile'], ['/profile.html#inventory', '/app/profile?tab=inventory'],
    ['/profile.html#plan', '/app/profile?focus=plan'],
    ['/tuition.html', '/app/tuition'], ['/goal.html', '/app/lo-trinh'],
    ['/essential-grammar.html?lesson=passive', '/app/essential-grammar?lesson=passive'], ['/essential-grammar/passive', '/app/essential-grammar?lesson=passive'],
    ['/review-history.html', '/app/review-history'], ['/review-history.html?view=mock', '/app/review-history?view=mock'],
    ['/dictation.html?sectionId=s1', '/app/dictation?sectionId=s1'], ['/dictation/s1', '/app/dictation?sectionId=s1'],
    ['/shadowing.html?lesson=l0&mode=watch', '/app/shadowing?lesson=l0&mode=watch'], ['/shadowing/l0', '/app/shadowing?lesson=l0'],
    ['/advanced-sentences.html?week=1&groupId=ag1', '/app/writing-task2-course?lesson=T2-L12'],
    ['/writing-practice.html', '/app/writing-practice?level=beginner&topic=all&type=all'],
    ['/writing-practice.html?topic=family', '/app/writing-practice?level=beginner&topic=family&type=all'],
    ['/task1-practice.html', '/app/task1-practice?skill=all&mode=practice'],
    ['/task1-practice.html?skill=comparison&set=set2', '/app/task1-practice?skill=comparison&set=set2&mode=practice'],
  ]) {
    test(`${from} forwards to ${to}`, async ({ page }) => {
      await open(page, from);
      await page.waitForURL(BASE + to);
    });
  }

  test('?msg= finds a message on a later page and marks it read', async ({ page }) => {
    const { log } = await open(page, '/app/inbox?msg=m55');
    await expect(page.locator('.detail-subject')).toHaveText('Tin nhắn số 55');
    await expect(page.locator('.msg-item[data-id="m55"]')).toHaveClass(/selected/);
    expect(log).toEqual(['PATCH /user/messages/m55/read ']);
  });

  test('moves between pages without a reload; each page stylesheet leaves with it', async ({ page }) => {
    await open(page, '/app/shop');
    await PAGES.shop.ready(page);
    await page.evaluate(() => { window.__sameDocument = true; });
    await expect(page.locator('.nav-dropdown > a[href="/app/leaderboard"]')).toHaveClass(/active/);
    await page.locator('.shop-wallet-side a[href="/app/leaderboard"]').click();
    await PAGES.leaderboard.ready(page);
    await expect(page).toHaveTitle(/BXH Vocab/);
    await page.locator('a[href="/app/inbox"]').first().click();
    await page.locator('.msg-item').first().waitFor();
    await expect(page).toHaveTitle(/Hộp thư/);
    expect(await page.evaluate(() => [...document.querySelectorAll('link[href*="/css/"]')].some((l) => /\/(shop|vocab-leaderboard|entrance-test)\.css/.test(l.href)))).toBe(false);
    await page.evaluate(() => { window.__go('/classroom'); });
    await page.waitForFunction(() => !document.querySelector('.inbox-layout'));
    expect(await page.evaluate(() => [...document.querySelectorAll('link[href*="/css/"]')].some((l) => /\/(inbox|pf-pages)\.css/.test(l.href)))).toBe(false);
    expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
  });

  test('reading a message refreshes the nav badge at once', async ({ page }) => {
    await open(page, '/app/inbox');
    await expect(page.locator('#navInboxBadge')).toHaveText('3');
    await page.locator('.msg-item[data-id="m0"]').click();
    await expect(page.locator('#navInboxBadge')).toHaveText('2');
  });

  test('must-read popup: never on the inbox; its link opens the message in place', async ({ page }) => {
    const state = makeState();
    state.mustRead = 1;
    await open(page, '/app/inbox', state);
    await page.locator('.msg-item').first().waitFor();
    await page.waitForTimeout(600);
    await expect(page.locator('#nav-mustread-overlay')).toHaveCount(0);

    await page.evaluate(() => { window.__go('/classroom'); });
    await page.evaluate(() => window.refreshInboxBadge());
    await expect(page.locator('#nav-mustread-overlay')).toBeVisible();
    await page.evaluate(() => { window.__sameDocument = true; });
    await page.locator('#nav-mustread-overlay a').first().click();
    await expect(page.locator('#nav-mustread-overlay')).toHaveCount(0);
    await expect(page.locator('.detail-subject')).toHaveText('Tin nhắn số 55');
    expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
  });

  test('page guide and activity tracking know the route', async ({ page }) => {
    await open(page, '/app/shop');
    await PAGES.shop.ready(page);
    await page.locator('#globalHelpBtn').click();
    await page.waitForFunction(() => !!window.PageHelp);
    expect(await page.evaluate(() => window.PageHelp.pageKey())).toBe('shop.html');
    await page.evaluate(() => { window.PageHelp.close(); window.__go('/leaderboard'); });
    await page.waitForFunction(() => window.PageHelp.pageKey() === 'vocab-leaderboard.html');
  });

  test('on a phone an opened message comes into view, and Back returns to its row', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, '/app/inbox');
    await page.locator('.msg-item[data-id="m20"]').click();
    await expect(page.locator('.detail-subject')).toBeInViewport();
    await page.locator('.mobile-back-btn').click();
    await expect(page.locator('.msg-item[data-id="m20"]')).toBeInViewport();
  });

  // 2026-12-21: pf-pages.css's overflow: hidden beat inbox.css, so the
  // viewport-high detail pane cut long teacher feedback off with no scrollbar.
  for (const [name, width, height] of [['desktop', 1366, 768], ['tablet', 820, 1180], ['phone', 390, 844]]) {
    test(`a long message can be read to its last line (${name})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const state = makeState();
      const long = state.messages.find((m) => m._id === 'm7');
      long.body = Array.from({ length: 80 }, (_, i) => `• Dòng nhận xét số ${i + 1} của giáo viên.`).join('\n') + '\nDÒNG CUỐI CÙNG';
      await open(page, '/app/inbox', state);
      await page.locator('.msg-item[data-id="m7"]').click();
      const body = page.locator('.detail-body');
      await expect(body).toContainText('DÒNG CUỐI CÙNG');
      // scroll the way a finger or wheel would, from the middle of the message
      await body.hover();
      for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 400);
      const box = await page.evaluate(() => {
        const d = document.querySelector('.msg-detail');
        const r = document.querySelector('.detail-body').getBoundingClientRect();
        const pane = d.getBoundingClientRect();
        const bottom = Math.min(window.innerHeight, pane.bottom);
        return { bodyBottom: r.bottom, visibleBottom: bottom, overflowY: getComputedStyle(d).overflowY };
      });
      expect(box.bodyBottom, JSON.stringify(box)).toBeLessThanOrEqual(box.visibleBottom + 1);
      await expect(page.locator('.detail-actions .btn-danger')).toBeInViewport();
    });
  }

  test('the account dock belongs to the vocab home only', async ({ page }) => {
    const errors = (await open(page, '/app/shop')).errors;
    await PAGES.shop.ready(page);
    const dock = () => page.evaluate(() => ({
      shown: document.getElementById('navCornerDock').style.display !== 'none',
      cls: document.body.classList.contains('has-corner-dock'),
    }));
    expect(await dock()).toEqual({ shown: false, cls: false });
    await page.locator('.nav-dropdown > a[href="/app/dashboard"]').click();
    await page.locator('.dash-vocab-hero').waitFor();
    expect(await dock()).toEqual({ shown: true, cls: true });
    await page.locator('.dash-vocab-hero-lb').evaluate((a) => a.click()); // a popup may cover it
    await PAGES.leaderboard.ready(page);
    expect(await dock()).toEqual({ shown: false, cls: false });
    expect(errors).toEqual([]);
  });

  for (const [from, to] of [
    ['/app/#/shop', '/app/shop'], ['/app/#/inbox?msg=m7', '/app/inbox?msg=m7'], ['/app/#/profile?tab=edit', '/app/profile?tab=edit'], ['/app/', '/app/dashboard'],
  ]) {
    test(`the old address ${from} becomes ${to}`, async ({ page }) => {
      await open(page, from);
      await page.waitForURL(BASE + to);
    });
  }

  test('a deep link survives a reload, and Back returns to the page before', async ({ page }) => {
    await open(page, '/app/shop');
    await PAGES.shop.ready(page);
    await page.locator('.shop-wallet-side a[href="/app/leaderboard"]').click();
    await PAGES.leaderboard.ready(page);
    await expect(page).toHaveURL(BASE + '/app/leaderboard');
    await page.reload();
    await PAGES.leaderboard.ready(page);
    await page.goBack();
    await PAGES.shop.ready(page);
    await expect(page).toHaveURL(BASE + '/app/shop');
    await expect(page.locator('.nav-dropdown > a[href="/app/leaderboard"]')).toHaveClass(/active/);
  });

  test('🎀 each pet in the Kho đồ picks its own accessory', async ({ page }) => {
    const state = makeState();
    state.pets = new Set(['meo', 'shiba']);
    state.shopPatch = {
      walkPets: ['shiba'], maxWalkers: 3, equipped: { petAcc: 'ac_bow' }, petAccs: {},
      cosmeticSlots: { petAcc: { name: 'Phụ kiện linh thú', emoji: '🎀' } },
      cosmetics: [
        { key: 'ac_bow', slot: 'petAcc', name: 'Nơ Hồng', price: 30, owned: true },
        { key: 'ac_nonla', slot: 'petAcc', name: 'Nón Lá', price: 40, owned: true },
      ],
    };
    await open(page, '/app/profile', state);
    await profileTab('inventory', '[data-inv-acc="shiba"]')(page);
    await expect(page.locator('[data-inv-acc="meo"]')).toHaveValue('ac_bow');
    await expect(page.locator('[data-inv-acc="shiba"] option[value="ac_bow"]')).toHaveText('Nơ Hồng (đang ở Mèo Quýt)');
    await page.locator('[data-inv-acc="shiba"]').selectOption('ac_nonla');
    await toastSeen(page, 'đeo Nón Lá');
    expect(state.equipCalls).toEqual([{ slot: 'petAcc', key: 'ac_nonla', petId: 'shiba' }]);
  });

  test('a pet gift that failed can be tried again', async ({ page }) => {
    const state = makeState();
    state.failGift = true;
    await open(page, '/app/shop', state);
    await PAGES.shop.ready(page);
    await page.locator('[data-pet-gift]').click();
    await toastSeen(page, 'Chưa mở được quà');
    await expect(page.locator('[data-pet-gift]')).toBeEnabled();
    state.failGift = false;
    await page.locator('[data-pet-gift]').click();
    await expect(page.locator('.shop-gift-done')).toBeVisible();
  });

  test('a message that arrives between pages does not show a row twice', async ({ page }) => {
    const state = makeState();
    const { errors } = await open(page, '/app/inbox', state);
    await page.locator('.msg-item').nth(49).waitFor();
    state.messages.unshift({ ...state.messages[5], _id: 'm999', subject: 'Tin mới' });
    await page.locator('#loadMoreBtn').click();
    await expect(page.locator('.msg-item')).toHaveCount(60);
    const ids = await page.locator('.msg-item').evaluateAll((els) => els.map((e) => e.dataset.id));
    expect(new Set(ids).size).toBe(60);
    // the count says 61, but the server has nothing further: no dead button
    await page.locator('#loadMoreBtn').click();
    await expect(page.locator('#loadMoreBtn')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('inbox: "Xóa thư đã đọc" asks, then clears read mail on every page but keeps unread and unclaimed gifts', async ({ page }) => {
    const state = makeState();
    const { errors } = await open(page, '/app/inbox', state);
    await page.locator('.msg-item[data-id="m2"]').click(); // read now, its gift still inside
    await expect(page.locator('.msg-item[data-id="m2"]')).not.toHaveClass(/unread/);
    await page.locator('.msg-item[data-id="m10"]').click();
    await expect(page.locator('.detail-subject')).toHaveText('Tin nhắn số 10');

    await page.locator('#deleteReadBtn').click();
    await expect(page.locator('#shared-confirm-msg')).toContainText('Xóa toàn bộ thư đã đọc?');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'inbox-clear-confirm.png') });
    await page.locator('#shared-confirm-cancel').click();
    await expect(page.locator('.msg-item')).toHaveCount(50);

    await page.locator('#deleteReadBtn').click();
    await page.locator('#shared-confirm-ok').click();
    await toastSeen(page, 'Đã xóa 56 thư đã đọc');
    // m55 is unread and sat on page 2
    await expect(page.locator('.msg-item')).toHaveCount(4);
    expect(await page.locator('.msg-item').evaluateAll((els) => els.map((e) => e.dataset.id))).toEqual(['m0', 'm1', 'm2', 'm55']);
    await expect(page.locator('.detail-placeholder')).toBeVisible(); // the open message was cleared
    await expect(page.locator('#deleteReadBtn')).toHaveCount(0);
    await expect(page.locator('#loadMoreBtn')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('inbox: a failed "Xóa thư đã đọc" keeps the list and can be tried again', async ({ page }) => {
    const state = makeState();
    state.failClear = true;
    await open(page, '/app/inbox', state);
    await page.locator('#deleteReadBtn').click();
    await page.locator('#shared-confirm-ok').click();
    await toastSeen(page, 'Lỗi máy chủ');
    await expect(page.locator('.msg-item')).toHaveCount(50);
    await expect(page.locator('#deleteReadBtn')).toBeEnabled();
  });

  test('inbox: a sender whose name starts with an emoji gets a whole avatar', async ({ page }) => {
    const state = makeState();
    state.messages[4].fromName = '🐾 Gấu Trúc Đỏ';
    await open(page, '/app/inbox', state);
    await expect(page.locator('.msg-item[data-id="m4"] .msg-avatar')).toHaveText('🐾');
  });

  test('profile: tabs and sections open from the address, and the menu goes there in place', async ({ page }) => {
    await open(page, '/app/profile?tab=history');
    await page.locator('#profileName:has-text("An Trần")').waitFor();
    await expect(page.locator('.tab-btn.active')).toHaveAttribute('data-tab', 'history');
    await expect(page).toHaveTitle(/Hồ sơ/);
    await page.evaluate(() => { window.__sameDocument = true; window.__go('/profile?focus=plan'); });
    await expect(page.locator('#plan')).toHaveClass(/highlight-pulse/);
    await expect(page.locator('.tab-btn.active')).toHaveAttribute('data-tab', 'overview');
    await page.evaluate(() => { window.__go('/profile?focus=speakingHistoryCard'); });
    await expect(page.locator('.tab-btn.active')).toHaveAttribute('data-tab', 'history');
    await page.locator('.tab-btn[data-tab="edit"]').click();
    await expect(page).toHaveURL(/\/app\/profile\?tab=edit$/);
    await page.evaluate(() => { window.__go('/shop'); });
    await PAGES.shop.ready(page);
    expect(await page.evaluate(() => [...document.querySelectorAll('link[href*="/css/"]')].some((l) => /\/(profile|pf-profile|inventory)\.css/.test(l.href)))).toBe(false);
    await page.locator('.shop-card-actions a[href*="profile"]').first().click();
    await expect(page.locator('.tab-btn.active')).toHaveAttribute('data-tab', 'inventory');
    expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
    expect(await page.evaluate(() => window.PageHelp ? window.PageHelp.pageKey() : 'profile.html')).toBe('profile.html');
  });

  test('profile: a new name reaches the BXH without a reload', async ({ page }) => {
    const state = makeState();
    await open(page, '/app/profile?tab=edit', state);
    await expect(page.locator('#editFirstName')).toHaveValue('An');
    await page.locator('#editFirstName').fill('Bình');
    await page.locator('#tab-edit .btn-primary').click();
    await expect(page.locator('#profileName')).toHaveText('Bình Trần');
    await page.evaluate(() => { window.__go('/leaderboard'); });
    await PAGES.leaderboard.ready(page);
    await expect(page.locator('#dan-lb-list .dan-lb-row.is-me .dan-lb-name')).toHaveText('Bình Trần (Bạn)');
  });

  test('profile: a failed part leaves the rest on screen', async ({ page }) => {
    const state = makeState();
    state.failStats = true;
    await open(page, '/app/profile', state);
    await page.locator('#profileName:has-text("An Trần")').waitFor();
    await toastSeen(page, 'Không thể tải số liệu thống kê');
    await expect(page.locator('#statReading')).toHaveText('-');
  });

  test('profile › Thông báo: switching push on asks the browser, subscribes, and the kinds can be turned off', async ({ page }) => {
    const state = makeState();
    // 65-byte P-256 key, base64url
    state.push = { enabled: true, publicKey: 'B' + 'A'.repeat(86), devices: [], prefs: { reminders: true, messages: true } };
    await page.addInitScript(() => {
      let sub = null;
      const pushManager = {
        getSubscription: async () => sub,
        subscribe: async () => {
          sub = { endpoint: 'https://push.example/abc', options: {}, toJSON: () => ({ endpoint: 'https://push.example/abc', keys: { p256dh: 'x', auth: 'y' } }), unsubscribe: async () => { sub = null; return true; } };
          return sub;
        },
      };
      const reg = { pushManager };
      window.PushManager = window.PushManager || function () {};
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => reg, register: async () => reg, ready: Promise.resolve(reg) } });
      window.Notification = { permission: 'default', requestPermission: async () => { window.Notification.permission = 'granted'; return 'granted'; } };
    });
    const { log } = await open(page, '/app/profile?tab=notify', state);
    await expect(page.locator('#tab-notify .push-state')).toHaveText('🔕 Chưa bật trên thiết bị này');
    await page.locator('#push-enable').click();
    await expect(page.locator('#tab-notify .push-state')).toHaveText('✅ Đang bật trên thiết bị này');
    expect(log.some((l) => l.includes('/push/subscribe') && l.includes('https://push.example/abc'))).toBe(true);
    await page.locator('#tab-notify .push-kinds input').nth(1).click();
    await expect.poll(() => state.push.prefs.messages).toBe(false);
    await expect(page.locator('#tab-notify .push-kinds input').nth(1)).not.toBeChecked();
  });

  test('profile: staff have no Kho đồ', async ({ page }) => {
    await page.addInitScript(() => { window.__staff = true; });
    await page.addInitScript((u) => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { return set.call(this, k, k === 'user' ? JSON.stringify(u) : v); };
    }, { ...USER, role: 'admin' });
    const state = makeState();
    state.profile.role = 'admin';
    await open(page, '/app/profile?tab=inventory', state);
    await page.locator('#profileRole:has-text("Quản trị viên")').waitFor();
    await expect(page.locator('.tab-btn[data-tab="inventory"]')).toHaveCount(0);
    await expect(page.locator('#inventory-body')).toContainText('chỉ dành cho học sinh và giáo viên');
  });

  test('a failed load offers a retry', async ({ page }) => {
    const state = { ...makeState(), failShop: true };
    await open(page, '/app/shop', state);
    // one error card for the page (was one per section), retried in place
    await expect(page.locator('#shop-load-error')).toContainText('Không tải được cửa hàng');
    await expect(page.locator('.shop-load-error')).toHaveCount(1);
    await expect(page.locator('#shop-items')).toHaveCount(0);
    await page.evaluate(() => { window.__sameDocument = true; });
    state.failShop = false;
    await page.locator('#shop-load-error button:has-text("Thử lại")').click();
    await expect(page.locator('#shop-items .shop-card').first()).toBeVisible();
    await expect(page.locator('#shop-load-error')).toHaveCount(0);
    expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
  });

  test('tuition: "Đã chuyển khoản" updates the card without a reload', async ({ page }) => {
    const { log } = await open(page, '/app/tuition');
    await PAGES.tuition.ready(page);
    await page.evaluate(() => { window.__sameDocument = true; });
    await expect(page.locator('.nav-links > a[href="/app/tuition"]')).toHaveClass(/nav-link-tuition.*active|active.*nav-link-tuition/);
    await expect(page.locator('.fee-note')).toHaveText('Giảm 10% <đợt 1>');
    await page.locator('#nbtn-f1').click();
    await expect(page.locator('#fcard-f1')).toHaveClass(/notified/);
    await expect(page.locator('.debt-sub')).toContainText('2 kỳ đang chờ xác nhận');
    await expect(page.locator('#nbtn-f1')).toHaveCount(0);
    await toastSeen(page, 'Đã báo admin');
    await page.waitForTimeout(1700); // the old page reloaded after 1.5s
    expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
    expect(log).toEqual(['POST /tuition/f1/notify ']);

    await expect(page.locator('#paidList')).toHaveCount(0);
    await page.locator('.paid-toggle').click();
    await expect(page.locator('#paidList .fee-card')).toHaveCount(1);
    await expect(page.locator('#paidToggleLabel')).toHaveText('Ẩn học phí đã đóng');
  });

  test('tuition: a failed load can be retried; no fees shows the empty state', async ({ page }) => {
    const state = makeState();
    state.failTuition = true;
    await open(page, '/app/tuition', state);
    await expect(page.locator('#debtBanner')).toContainText('Lỗi máy chủ');
    state.failTuition = false;
    state.fees = [];
    await page.locator('#debtBanner button').click();
    await expect(page.locator('#emptyState')).toContainText('Chưa có thông tin học phí');
    await expect(page.locator('#debtBanner')).toHaveCount(0); // said once, not twice
  });

  test('tuition reminder: never on the tuition page; its link opens the page in place', async ({ page }) => {
    const state = makeState();
    state.tuitionSummary = { success: true, unpaidCount: 2, monthCount: 1, monthTotal: 1500000, dueCount: 1 };
    await open(page, '/app/tuition', state);
    await PAGES.tuition.ready(page);
    await page.waitForTimeout(600);
    await expect(page.locator('#nav-tuition-popup-overlay')).toHaveCount(0);

    await page.goto(`${BASE}/app/shop`);
    await expect(page.locator('#nav-tuition-popup-overlay')).toBeVisible();
    await page.evaluate(() => { window.__sameDocument = true; });
    await page.locator('#nav-tuition-popup-go').click();
    await expect(page.locator('#nav-tuition-popup-overlay')).toHaveCount(0);
    await page.locator('.fee-card').first().waitFor();
    await expect(page).toHaveURL(`${BASE}/app/tuition`);
    expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
  });

  test('review history: filters restart at page 1, the category list follows the page', async ({ page }) => {
    await open(page, '/app/review-history');
    await PAGES.reviewHistory.ready(page);
    await expect(page.locator('#rhPrevBtn')).toBeDisabled();
    await page.locator('#rhNextBtn').click();
    await expect(page.locator('#rhPageLabel')).toHaveText('Trang 2/3');
    await page.locator('#rhFilterType').selectOption('reading');
    await expect(page.locator('#rhPageLabel')).toHaveText('Trang 1/2');
    await expect(page.locator('#rhList .badge').first()).toHaveText('Reading (Full test)');

    await page.locator('#rhFilterCategory').selectOption('Ngữ pháp');
    const rows = page.locator('#rhList .rh-item');
    expect(await rows.count()).toBeLessThan(10);
    for (const row of await rows.all()) await expect(row).toContainText('Ngữ pháp');
  });

  test('review history: the tabs keep their place in the address', async ({ page }) => {
    await open(page, '/app/review-history');
    await PAGES.reviewHistory.ready(page);
    await page.locator('#rhTabMock').click();
    await expect(page).toHaveURL(`${BASE}/app/review-history?view=mock`);
    await page.locator('#mockList .rh-item').first().waitFor();
    await expect(page.locator('#rhList')).toBeHidden();
    await expect(page.locator('.rh-filters')).toBeHidden();
    await expect(page.locator('#rhPagination')).toHaveCount(0);
    await expect(page.locator('#mockList a', { hasText: 'Tiếp tục thi thử' }).first()).toHaveAttribute('href', '/app/mock-test');
    await page.locator('#rhTabMistakes').click();
    await expect(page).toHaveURL(`${BASE}/app/review-history`);
    await expect(page.locator('#rhList')).toBeVisible();
    await expect(page.locator('#mockList')).toBeHidden();
  });

  test('review history: a failed list says so', async ({ page }) => {
    await open(page, '/app/review-history', { ...makeState(), failReviews: true });
    await expect(page.locator('#rhList .rh-empty')).toContainText('Lỗi tải lịch sử review.');
    // a "Thử lại" button asks again (still failing here: the message stays)
    await page.locator('#rhList .rh-empty button', { hasText: 'Thử lại' }).click();
    await expect(page.locator('#rhList .rh-empty')).toContainText('Lỗi tải lịch sử review.');
  });

  test('dictation: a wrong try is marked word by word, a right one shows the meaning, then moves on', async ({ page }) => {
    await open(page, '/app/dictation?sectionId=s1');
    await page.locator('.dict-num-btn').nth(2).waitFor();
    await page.fill('#dict-input', 'hello thera');
    await page.keyboard.press('Enter');
    // Hello there, my friend. → hello ✓, thera = misspelt there, my + friend missing
    await expect(page.locator('#dict-diff .dx-ok')).toHaveText(['Hello']);
    await expect(page.locator('#dict-diff .dx-bad.typo')).toHaveText('thera');
    // the right words of the mistakes stay hidden until it's typed right
    await expect(page.locator('#dict-diff .dx-fix')).toHaveCount(0);
    await expect(page.locator('#dict-diff .dx-miss')).toHaveText(['＿＿', '＿＿']);
    await expect(page.locator('#dict-vi')).toHaveCount(0);
    await expect(page.locator('#dict-score')).toContainText('Đúng 1/4 từ (25%)');
    await expect(page.locator('#dict-score')).toContainText('1 từ sai chữ');
    await expect(page.locator('#dict-score')).toContainText('2 từ thiếu');
    await expect(page.locator('#dict-status')).toContainText('chưa đạt 80%');
    await page.fill('#dict-input', 'hello there my friend');
    await page.keyboard.press('Enter');
    await expect(page.locator('#dict-status')).toContainText('Correct!');
    await expect(page.locator('#dict-vi')).toContainText('Xin chào bạn tôi.');
    await expect(page.locator('#dict-session-score')).toHaveText('1/3 ✓');
    await expect(page.locator('.dict-num-btn').first()).toHaveClass(/done/);
    await expect(page.locator('#dict-cur-num')).toHaveText('2', { timeout: 4000 });
    await expect(page.locator('#dict-input')).toHaveValue('');
  });

  test('dictation: 🚩 every sentence can be reported (panel + transcript), with a reason and a note', async ({ page }) => {
    const { log } = await open(page, '/app/dictation?sectionId=s1');
    await page.locator('.dict-num-btn').nth(2).waitFor();
    await page.fill('#dict-input', 'hello there my fiend');
    await page.click('#dict-report-btn');
    const dlg = page.locator('.modal-box[role=dialog]');
    await expect(dlg).toContainText('Báo lỗi câu 1');
    await expect(dlg.locator('.dx-report-reason')).toHaveCount(3);
    // a reason has to be picked; "Lỗi khác" needs a note
    await page.click('#dict-report-send');
    expect(log.filter((l) => l.includes('/dictation/report'))).toHaveLength(0);
    await dlg.locator('.dx-report-reason', { hasText: 'Lỗi khác' }).click();
    await page.click('#dict-report-send');
    expect(log.filter((l) => l.includes('/dictation/report'))).toHaveLength(0);
    await dlg.locator('.dx-report-reason', { hasText: 'Đáp án sai chữ' }).click();
    await page.fill('#dict-report-note', 'audio says "mate"');
    await page.click('#dict-report-send');
    await expect(dlg).toBeHidden();
    await expect(page.locator('#dict-report-btn')).toHaveClass(/sent/);
    await expect(page.locator('#dict-report-btn')).toContainText('Đã báo lỗi');
    const sent = log.find((l) => l.startsWith('POST /listening/dictation/report'));
    expect(JSON.parse(sent.slice(sent.indexOf('{')))).toEqual({ sectionId: 's1', sentenceIndex: 0, reason: 'wrong_text', note: 'audio says "mate"', typedText: 'hello there my fiend' });
    // the next sentence isn't marked; the transcript has a 🚩 per line
    await page.click('#dict-next-btn');
    await expect(page.locator('#dict-report-btn')).not.toHaveClass(/sent/);
    await page.click('.dx-tab[data-tab="transcript"]');
    await expect(page.locator('.dict-t-report')).toHaveCount(3);
    await page.locator('.dict-t-report').nth(2).click({ force: true });
    await expect(dlg).toContainText('Báo lỗi câu 3');
    await dlg.locator('.dx-report-reason', { hasText: 'Audio bị cắt' }).click();
    await page.click('#dict-report-send');
    await expect(dlg).toBeHidden();
    await expect(page.locator('.dict-t-report').nth(2)).toHaveClass(/sent/);
    expect(log.filter((l) => l.includes('/dictation/report')).at(-1)).toContain('"sentenceIndex":2,"reason":"cut_audio"');
  });

  test('dictation: no 🚩 button when the admin turned reports off', async ({ page }) => {
    await open(page, '/app/dictation?sectionId=s1', { ...makeState(), dictReport: { enabled: false, reasons: [] } });
    await page.locator('.dict-num-btn').nth(2).waitFor();
    await expect(page.locator('#dict-report-btn')).toHaveCount(0);
  });

  test('dictation: 80% of the words is enough — Enter then goes on, a fix can be re-checked', async ({ page }) => {
    const { log } = await open(page, '/app/dictation?sectionId=s1');
    await page.locator('.dict-num-btn').nth(2).waitFor();
    await page.fill('#dict-input', 'hello there my frend'); // 3/4 = 75%
    await page.keyboard.press('Enter');
    await expect(page.locator('#dict-status')).toContainText('Incorrect');
    await page.fill('#dict-input', 'hello there my friend extra');
    await page.keyboard.press('Enter');
    // every word right + one extra: 100% of the words, not perfect → passed, stays
    await expect(page.locator('#dict-status')).toContainText('câu đã xong');
    await expect(page.locator('#dict-diff .dx-extra')).toHaveText('extra');
    await expect(page.locator('.dict-num-btn').first()).toHaveClass(/done/);
    await expect(page.locator('#dict-cur-num')).toHaveText('1');
    await expect(page.locator('#dict-next-sentence-btn')).toBeVisible();
    await page.click('#dict-recheck-btn');
    await page.fill('#dict-input', 'hello there my friend');
    await expect(page.locator('#dict-diff')).toHaveClass(/stale/);
    await page.keyboard.press('Enter');
    await expect(page.locator('#dict-status')).toContainText('Correct!');
    await page.evaluate(() => window.__go('/classroom'));
    await expect.poll(() => log.length).toBe(1);
    expect(log[0]).toContain('"sentenceIndex":0,"isCorrect":true,"matchedWords":4,"totalWords":4');
  });

  test('dictation: no "Hiện đáp án" — the answer shows only once typed right; Hỏi Lulu gives the meaning, then words', async ({ page }) => {
    const { log } = await open(page, '/app/dictation?sectionId=s1');
    await page.locator('.dict-num-btn').nth(2).waitFor();
    await expect(page.locator('#dict-reveal-btn')).toHaveCount(0);
    await expect(page.locator('#opt-show-answer')).toHaveCount(0);
    await expect(page.locator('.dict-correct-en')).toHaveCount(0);
    // no meaning until asked
    await expect(page.locator('#dict-vi-hint')).toHaveCount(0);
    await expect(page.locator('#dict-lulu-btn')).toHaveText(/Hỏi Lulu \(3\)/);
    await page.click('#dict-lulu-btn');
    await expect(page.locator('#dict-lulu-hint')).toContainText('Nghĩa: Xin chào bạn tôi.');
    // then a word not typed right yet — the longest content word
    await page.fill('#dict-input', 'hello');
    await page.keyboard.press('Enter');
    await page.click('#dict-lulu-btn');
    await expect(page.locator('#dict-lulu-hint .dx-lulu-word')).toHaveText(['friend']);
    await page.click('#dict-lulu-btn');
    await expect(page.locator('#dict-lulu-hint .dx-lulu-word')).toHaveText(['friend', 'there']);
    await expect(page.locator('#dict-lulu-btn')).toBeDisabled();
    // the transcript doesn't give it away either
    await page.click('.dx-tab[data-tab="transcript"]');
    await expect(page.locator('#dict-transcript-list li').first()).toContainText('Chưa chép đúng');
    await expect(page.locator('#dict-transcript-list')).not.toContainText('Hello there');
    await expect(page.locator('#dict-full-text')).toContainText('Transcript hiện khi bạn chép đúng hết 3 câu');
    await page.click('.dx-tab[data-tab="dictation"]');
    await page.fill('#dict-input', 'Hello there, my friend.');
    await page.click('#dict-check-btn');
    await expect(page.locator('.dict-correct-en')).toHaveText('Hello there, my friend.');
    await expect(page.locator('#dict-vi')).toHaveText('Nghĩa: Xin chào bạn tôi.');
    await expect(page.locator('#dict-lulu-btn')).toHaveCount(0);
    await page.click('.dx-tab[data-tab="transcript"]');
    await expect(page.locator('#dict-transcript-list li').first()).toContainText('Hello there, my friend.');
    await expect(page.locator('.dict-t-vi').first()).toHaveText('Xin chào bạn tôi.');
    // hints don't take the sentence away: it's saved as right
    await page.evaluate(() => window.__go('/classroom'));
    await expect.poll(() => log.length).toBe(1);
    expect(log[0]).toContain('"sentenceIndex":0,"isCorrect":true');
  });

  test('dictation: a drill ignores digit grouping; pasting is refused', async ({ page }) => {
    await open(page, '/app/dictation?drill=numbers-1');
    await page.locator('.dict-num-btn').nth(1).waitFor();
    await expect(page.locator('#dict-media-src')).toHaveText('🎧 Cam 17 Part 1');
    await page.locator('#dict-input').evaluate((el) => el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true })));
    await toastSeen(page, 'Không thể dán văn bản');
    await page.fill('#dict-input', '0491577248');
    await page.keyboard.press('Enter');
    await expect(page.locator('.dict-reveal-answer')).toHaveText('0491 577 248');
    await expect(page.locator('#dict-check-btn')).toHaveCount(0);
    await expect(page.locator('#dict-next-sentence-btn')).toBeVisible();
  });

  test('dictation: on a drill Lulu shows the first letters, never more than half', async ({ page }) => {
    await open(page, '/app/dictation?drill=spelling-1');
    await page.locator('.dict-num-btn').nth(1).waitFor();
    await page.locator('.dict-num-btn').nth(1).click();
    await page.click('#dict-lulu-btn');
    await expect(page.locator('#dict-lulu-hint .dx-lulu-mask')).toHaveText('S _ _ _ _');
    await expect(page.locator('#dict-lulu-hint')).toContainText('5 chữ cái');
    await page.click('#dict-lulu-btn');
    await page.click('#dict-lulu-btn');
    await expect(page.locator('#dict-lulu-hint .dx-lulu-mask')).toHaveText('S m _ _ _');
    // a report never shows the answer of a sentence not typed right yet
    await page.click('#dict-report-btn');
    await expect(page.locator('.dx-report-hint')).toHaveCount(0);
  });

  test('dictation: a check shows the meaning, what kind of mistakes, and how the sentence links', async ({ page }) => {
    await open(page, '/app/dictation?sectionId=s1');
    await page.locator('.dict-num-btn').nth(2).waitFor();
    await page.click('#dict-gear-btn');
    await page.locator('#opt-autonext').uncheck();
    await page.click('#dict-gear-btn');
    await page.fill('#dict-input', 'hello dere my');
    await page.keyboard.press('Enter');
    await expect(page.locator('#dict-status')).toContainText('Incorrect');
    // not typed right yet: no meaning, no right words in the analysis
    await expect(page.locator('#dict-vi')).toHaveCount(0);
    await expect(page.locator('#dict-mistakes')).not.toContainText('there');
    await expect(page.locator('#dict-mistakes li[data-type="sound"]')).toContainText('dere');
    await expect(page.locator('#dict-mistakes li[data-type="sound"]')).toContainText('/θ/ /ð/');
    await expect(page.locator('#dict-mistakes li[data-type="missed"]')).toHaveCount(1);
    await expect(page.locator('#dict-linking')).toHaveCount(0);
    await expect(page.locator('.dx-tally')).toContainText('Nghe nhầm âm');
    // the second sentence links "It‿is‿a"
    await page.locator('.dict-num-btn').nth(1).click();
    await page.fill('#dict-input', 'it is a lovely day');
    await page.keyboard.press('Enter');
    // typed right: the meaning + how it links
    await expect(page.locator('#dict-vi')).toHaveText('Nghĩa: Hôm nay trời đẹp.');
    await expect(page.locator('#dict-linking .dx-link-notes')).toContainText('It‿is');
    await expect(page.locator('#dict-linking .dx-link-notes')).toContainText('i-tis');
  });

  test('dictation: a name must start with a capital; ALL CAPS is fine', async ({ page }) => {
    await open(page, '/app/dictation?drill=spelling-1');
    await page.locator('.dict-num-btn').nth(1).waitFor();
    await expect(page.locator('.dx-foot-caps')).toContainText('Caps Lock');
    await page.locator('.dict-num-btn').nth(1).click();
    await page.fill('#dict-input', 'smith');
    await page.keyboard.press('Enter');
    await expect(page.locator('#dict-status')).toContainText('viết hoa chữ cái đầu');
    await expect(page.locator('#dict-status')).toContainText('smith → Smith');
    await expect(page.locator('#dict-caps-tip')).toContainText('Caps Lock');
    await expect(page.locator('#dict-diff .dx-bad.case')).toHaveText('smith');
    await page.fill('#dict-input', 'SMITH');
    await page.keyboard.press('Enter');
    await expect(page.locator('#dict-status')).toContainText('Correct!');
  });

  test('dictation: the list shows what the student often mishears', async ({ page }) => {
    await open(page, '/app/dictation', { ...makeState(), dictHabits: { sentences: 12, types: [
      { type: 'ending_s', count: 5, examples: [{ typed: 'book', word: 'books' }] },
      { type: 'weak_form', count: 3, examples: [{ typed: '', word: 'of' }] },
    ] } });
    await expect(page.locator('#dict-habits')).toContainText('Bạn hay nghe sai');
    await expect(page.locator('#dict-habits .dx-habit')).toHaveCount(2);
    await expect(page.locator('#dict-habits .dx-habit').first()).toContainText('Âm cuối -s / -es ×5');
    await expect(page.locator('#dict-habits .dx-habit').first()).toContainText('book → books');
  });

  test('dictation: leaving stops the audio; a bad link returns to the list', async ({ page }) => {
    await open(page, '/app/dictation?sectionId=bad');
    await toastSeen(page, 'Không tải được bài này');
    await expect(page).toHaveURL(`${BASE}/app/dictation`);
    await page.locator('.dict-card').first().waitFor();

    await page.locator('.dict-card', { hasText: 'Cam 18 Test 1' }).click();
    await expect(page).toHaveURL(`${BASE}/app/dictation?sectionId=s1`);
    await page.locator('.dict-num-btn').nth(2).waitFor();
    await page.evaluate(() => { window.__audio = document.getElementById('dict-audio'); window.__audio.muted = true; return window.__audio.play().catch(() => {}); });
    await page.click('.dict-back-btn');
    await expect(page).toHaveURL(`${BASE}/app/dictation`);
    // (React runs the cleanup just after the screen changes)
    await expect.poll(() => page.evaluate(() => window.__audio.paused)).toBe(true);
    await expect(page.locator('#screen-practice')).toHaveCount(0);
  });

  test('dictation and shadowing: without Premium a lesson asks to upgrade', async ({ page }) => {
    const state = makeState();
    state.user = { ...USER, plan: 'free', createdAt: daysAgo(30) };
    await open(page, '/app/dictation?sectionId=s1', state);
    await expect(page.locator('#premium-promo-banner')).toBeVisible();
    await expect(page.locator('#screen-practice')).toHaveCount(0);
    await page.goto(`${BASE}/app/shadowing`);
    await page.locator('.sh-card').first().click();
    await expect(page.locator('#screen-practice')).toHaveCount(0);
    await expect(page).toHaveURL(`${BASE}/app/shadowing`);
  });

  test('shadowing: the picker starts the video; the address follows the mode', async ({ page }) => {
    await open(page, '/app/shadowing');
    await page.locator('.sh-card[data-slug="l0"]').click();
    await expect(page).toHaveURL(`${BASE}/app/shadowing?lesson=l0`);
    await expect(page.locator('#sh-chooser')).toBeVisible();
    await expect(page.locator('.sh-choice.last')).toBeFocused();
    await page.locator('.sh-choice[data-mode="watch"]').click();
    await expect(page.locator('#sh-chooser')).toBeHidden();
    await expect(page).toHaveURL(`${BASE}/app/shadowing?lesson=l0&mode=watch`);
    await expect(page.locator('#wt-play')).toContainText('Tạm dừng');
    expect(await page.evaluate(() => window.__yt[0].calls.slice(0, 2))).toEqual(['seek:10', 'play']);
    // The subtitle and the transcript follow the video
    await expect(page.locator('#sh-subtitle')).toContainText('Hello there');
    await expect(page.locator('#sh-cur')).toHaveText('2');
    await expect(page.locator('#sh-subtitle')).toContainText('It is a lovely day.');
    await expect(page.locator('#wt-done')).toContainText('Xem hết bài rồi', { timeout: 6000 });
    await page.locator('.sh-mode[data-mode="shadowing"]').click();
    await expect(page).toHaveURL(`${BASE}/app/shadowing?lesson=l0`);
  });

  test('shadowing: a mode in the first address does not skip the picker of the next lesson', async ({ page }) => {
    await open(page, '/app/shadowing?lesson=l0&mode=watch');
    await page.waitForFunction(() => window.__yt?.length === 1);
    await expect(page.locator('#sh-chooser')).toBeHidden();
    await page.click('.sh-back');
    await page.locator('.sh-card[data-slug="l1"]').click();
    await expect(page.locator('#sh-chooser')).toBeVisible();
  });

  test('shadowing: a sentence stops at its end; keys move and play', async ({ page }) => {
    await open(page, '/app/shadowing?lesson=l0&mode=shadowing');
    await page.locator('iframe#yt-player').waitFor({ state: 'attached' });
    await page.locator('#sh-play').waitFor();
    await page.waitForFunction(() => window.__yt?.length === 1);
    await page.keyboard.press('Space');
    await expect(page.locator('#sh-play')).toContainText('Dừng');
    await expect(page.locator('#sh-play')).toContainText('Nghe', { timeout: 3000 });
    expect(await page.evaluate(() => window.__yt[0].calls.at(-1))).toBe('pause');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#sh-cur')).toHaveText('2');
    await expect(page.locator('#sh-sentence')).toHaveText('It is a lovely day.');
    await page.locator('#opt-hide').check();
    await expect(page.locator('#sh-sentence')).toHaveText('I_ i_ a l_____ d__.');
    await expect(page.locator('.sh-item').first().locator('.sh-item-text')).toHaveText('•••');
    await page.locator('#sh-speed').click();
    await expect(page.locator('#sh-speed')).toHaveText('0.75x');
    expect(await page.evaluate(() => window.__yt[0].rate)).toBe(0.75);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ews_shadowing_prefs')))).toMatchObject({ hide: true, speedIdx: 1 });
  });

  test('shadowing: speaking the sentence is scored, and saved on leaving', async ({ page }) => {
    const state = makeState();
    state.fakeSpeech = true;
    const { log } = await open(page, '/app/shadowing?lesson=l0&mode=shadowing', state);
    await page.waitForFunction(() => window.__yt?.length === 1);
    await page.locator('#sh-rec').click();
    await expect(page.locator('#sh-rec')).toContainText('Dừng');
    await expect(page.locator('#sh-score')).toContainText('100%', { timeout: 4000 });
    await expect(page.locator('#sh-sentence .w-match')).toHaveCount(4);
    await expect(page.locator('.sh-item').first().locator('.sh-item-score')).toHaveText('100%');
    await expect(page.locator('#sh-progress')).toHaveText('1/3 câu');
    await page.click('.sh-back');
    await expect.poll(() => log.length).toBe(1);
    expect(log[0]).toContain('"mode":"shadowing"');
    expect(await page.evaluate(() => window.__yt[0].destroyed)).toBe(true);
    await page.locator('.sh-card').first().waitFor();
  });

  // 2026-12-12: "đọc đôi khi không nhận âm ở các chữ ở sau, đôi lúc không
  // nghe được luôn". Chrome's recognizer ends by itself (a pause, "no-speech",
  // a dropped connection) — the take used to end right there: half the
  // sentence, or "Chưa nghe thấy bạn nói" before the student spoke. And the
  // recognizer stopped mid-word dropped the last word ("I'm Neil and I'm").
  for (const [name, script] of [
    // ends after "hello there"; the next one hears the rest, its last word only after stop()
    ['ends mid-sentence, the last word comes after stop', [
      [[50, 'hello there', false], [100, 'end']],
      [[50, 'my', false], ['stop', 150, 'my friend', true], ['stop', 200, 'end']],
    ]],
    // ends at once having heard nothing, then the student speaks
    ['ends before the student speaks', [
      [[10, 'end']],
      [[80, 'hello there my friend', true]],
    ]],
  ]) {
    test(`shadowing: the recognizer ${name} — the whole sentence is still heard`, async ({ page }) => {
      await page.addInitScript((plan) => {
        let n = 0;
        window.__srStarts = 0;
        window.SpeechRecognition = function () {
          const self = this;
          const steps = plan[Math.min(n++, plan.length - 1)];
          let said = [];
          const run = ([ms, text, final]) => setTimeout(() => {
            if (text === 'end') { self.onend?.(); return; }
            const result = Object.assign([{ transcript: text }], { isFinal: final });
            said = final ? [result] : [...said.filter((r) => r.isFinal), result];
            self.onresult?.({ results: said });
          }, ms);
          self.start = () => { window.__srStarts++; steps.filter((s) => s[0] !== 'stop').forEach(run); };
          self.stop = () => steps.filter((s) => s[0] === 'stop').forEach((s) => run(s.slice(1)));
          self.abort = () => {};
        };
      }, script);
      await open(page, '/app/shadowing?lesson=l0&mode=shadowing');
      await page.waitForFunction(() => window.__yt?.length === 1);
      await page.locator('#sh-rec').click();
      await expect(page.locator('#sh-score')).toContainText('100%', { timeout: 6000 });
      await expect(page.locator('#sh-sentence .w-match')).toHaveCount(4);
      expect(await page.evaluate(() => window.__srStarts)).toBe(2);
    });
  }

  test('shadowing: leaving in the middle of a take still saves what was said', async ({ page }) => {
    await page.addInitScript(() => {
      window.SpeechRecognition = function () {
        const self = this;
        self.start = () => setTimeout(() => self.onresult?.({ results: [Object.assign([{ transcript: 'hello there' }], { isFinal: false })] }), 50);
        self.stop = () => {};
        self.abort = () => {};
      };
    });
    const { log } = await open(page, '/app/shadowing?lesson=l0&mode=shadowing');
    await page.waitForFunction(() => window.__yt?.length === 1);
    await page.locator('#sh-rec').click();
    await expect(page.locator('#sh-interim')).toHaveText('hello there');
    await page.click('.sh-back');
    await expect.poll(() => log.length).toBe(1);
    expect(log[0]).toContain('"mode":"shadowing"');
  });

  test('shadowing homework (?hw=1): Cả bài counts earlier sessions, reaching 70% saves at once', async ({ page }) => {
    const state = makeState();
    state.fakeSpeech = true;
    state.shadowMyBest = { shadowing: { 1: 100 }, dictation: {} };
    const { log } = await open(page, '/app/shadowing?lesson=l0&hw=1', state);
    await page.waitForFunction(() => window.__yt?.length === 1);
    // the picker puts Shadowing first for a homework link
    await expect(page.locator('.sh-choice.last')).toHaveAttribute('data-mode', 'shadowing');
    await page.locator('.sh-choice[data-mode="shadowing"]').click();
    await expect(page.locator('#sh-lesson-score')).toContainText('Cả bài: 33%');
    await expect(page.locator('#sh-lesson-score')).toContainText('cần ≥ 70% cả bài');
    await page.locator('#sh-rec').click();
    await expect(page.locator('#sh-score')).toContainText('100%', { timeout: 4000 });
    await expect(page.locator('#sh-lesson-score')).toContainText('Cả bài: 67%');
    await page.locator('#sh-next').click();
    await page.locator('#sh-next').click();
    await page.locator('#sh-rec').click();
    await expect(page.locator('#sh-lesson-score')).toContainText('✅ Bài tập về nhà đã đạt', { timeout: 4000 });
    // saved straight away, still on the lesson
    await expect.poll(() => log.some((l) => l.includes('"segmentIndex":2') && l.includes('"mode":"shadowing"'))).toBe(true);
    expect(new URL(page.url()).searchParams.get('hw')).toBe('1');
  });

  test('shadowing: a lesson left halfway reopens on the first sentence not done, earlier scores marked ↺', async ({ page }) => {
    const state = makeState();
    state.shadowMyBest = { shadowing: { 0: 90, 1: 55 }, dictation: {} };
    await open(page, '/app/shadowing?lesson=l0', state);
    await page.waitForFunction(() => window.__yt?.length === 1);
    await page.locator('.sh-choice[data-mode="shadowing"]').click();
    await expect(page.locator('#sh-list .sh-item.current')).toHaveAttribute('data-i', '2');
    await expect(page.locator('#sh-list .sh-item[data-i="0"] .sh-item-score.prev')).toHaveText('↺ 90%');
    await expect(page.locator('#sh-list .sh-item[data-i="1"] .sh-item-score.prev')).toHaveText('↺ 55%');
    await expect(page.locator('#sh-progress')).toHaveText(/^2\/\d+ câu$/);
    // Dictation has no earlier scores: it starts at the top
    await page.locator('.sh-mode[data-mode="dictation"]').click();
    await expect(page.locator('#sh-list .sh-item .sh-item-score.prev')).toHaveCount(0);
  });

  test('shadowing: dictation mode covers the video, Enter checks then moves on', async ({ page }) => {
    await open(page, '/app/shadowing?lesson=l0&mode=dictation');
    await page.waitForFunction(() => window.__yt?.length === 1);
    await expect(page.locator('#sh-chooser')).toBeHidden();
    await expect(page.locator('.sh-video-cover')).toBeVisible();
    await page.locator('.sh-video-cover button').click();
    await expect(page.locator('.sh-video-cover')).toBeHidden();
    await page.locator('#dc-hint-btn').click();
    await expect(page.locator('#dc-hint')).toHaveText('4 từ · H____ t____, m_ f_____.');
    await page.fill('#dc-input', 'hello friend extra');
    await page.keyboard.press('Enter');
    await expect(page.locator('#dc-score')).toContainText('Đúng 2/4 từ');
    await expect(page.locator('#dc-diff .w-extra')).toHaveText('extra');
    await expect(page.locator('#dc-vi')).toHaveText('');
    await page.keyboard.press('Enter');
    await expect(page.locator('#sh-cur')).toHaveText('2');
    await expect(page.locator('#dc-input')).toHaveValue('');
    await expect(page.locator('#dc-hint')).toBeHidden();
    await expect(page.locator('#dc-play')).toContainText('Dừng');
  });

  test('shadowing Điền từ: 3 tries a sentence, the failed one comes back at the end, scores saved', async ({ page }) => {
    const { log, errors } = await open(page, '/app/shadowing?lesson=l0');
    await page.locator('.sh-choice[data-mode="gapfill"]').click();
    await expect(page).toHaveURL(`${BASE}/app/shadowing?lesson=l0&mode=gapfill`);
    await expect(page.locator('.sh-video-cover')).toBeHidden();
    await expect(page.locator('#gf-play')).toContainText('Dừng'); // plays straight away
    await page.locator('.gf-level[data-level="easy"]').click();
    // The blank's answer = the sentence minus what is shown around it
    const texts = ['Hello there, my friend.', 'It is a lovely day.', 'See you soon.'];
    const answer = async (i) => {
      const shown = (await page.locator('.sh-item').nth(i).locator('.sh-item-text').innerText()).split(' ');
      const k = shown.findIndex((w) => w.includes('____'));
      return texts[i].split(' ')[k].replace(/[^A-Za-z]/g, '');
    };
    const input = page.locator('.gf-input');
    await expect(input).toHaveCount(1);
    await expect(input).toBeFocused();

    // Sentence 1: an empty blank spends no try; three wrong ones do
    const first = await answer(0);
    await page.keyboard.press('Enter');
    await expect(page.locator('#gf-score')).toContainText('Còn ô chưa điền');
    await page.locator('#gf-hint-btn').click();
    await expect(page.locator('#gf-hints')).toContainText(first[0] + '_');
    for (const left of [2, 1]) {
      await input.fill('wrong');
      await input.press('Enter');
      await expect(page.locator('#gf-score')).toContainText(`còn ${left} lần thử`);
      await expect(input).toHaveClass(/bad/);
    }
    await input.fill('wrong');
    await input.press('Enter');
    await expect(page.locator('.gf-word.low')).toHaveText(first);
    await expect(page.locator('#gf-redo button')).toHaveText(['1']);
    await expect(page.locator('.sh-item').first().locator('.sh-item-text')).toContainText('____'); // still hidden

    // Enter goes on; the slow button plays at 0.75x
    await page.keyboard.press('Enter');
    await expect(page.locator('#sh-cur')).toHaveText('2');
    await page.locator('#gf-slow').click();
    await expect.poll(() => page.evaluate(() => window.__yt[0].rate)).toBe(0.75);
    for (const i of [1, 2]) {
      await expect(page.locator('#sh-cur')).toHaveText(String(i + 1));
      await input.fill((await answer(i)).toUpperCase());
      await input.press('Enter');
      await expect(page.locator('#gf-score')).toContainText('Chính xác');
      if (i === 1) await page.keyboard.press('Enter');
    }
    await expect(page.locator('#gf-next')).toContainText('Làm lại câu 1');
    await page.keyboard.press('Enter');
    await expect(page.locator('#sh-cur')).toHaveText('1');
    await input.fill(first);
    await input.press('Enter');
    await expect(page.locator('#gf-redo')).toHaveCount(0);
    await expect(page.locator('#gf-next')).toHaveCount(0);
    await toastSeen(page, 'Xong bài Điền từ — cả bài 100%');
    await page.click('.sh-back');
    await expect.poll(() => log.filter((l) => l.includes('"mode":"gapfill"') && l.includes('"segmentIndex":2')).length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('shadowing Điền từ: replaying the sentence from the transcript keeps the typing; Che video', async ({ page }) => {
    const { errors } = await open(page, '/app/shadowing?lesson=l0&mode=gapfill');
    const input = page.locator('.gf-input').first();
    await input.fill('hel');
    await page.locator('.sh-item').first().click();
    await expect(page.locator('#gf-play')).toContainText('Dừng');
    await expect(input).toHaveValue('hel');
    await page.locator('.sh-item').nth(1).click(); // another sentence starts clean
    await expect(page.locator('#sh-cur')).toHaveText('2');
    await expect(input).toHaveValue('');

    // YouTube loads its captions late: they go as soon as they are there
    expect(await page.evaluate(() => { const y = window.__yt[0]; y.unloaded.length = 0; y.apiChange(); return y.unloaded; })).toEqual(['captions']);

    const cover = page.locator('.sh-video-cover');
    await expect(cover).toBeHidden();
    await page.locator('#opt-gfcover').check();
    await expect(cover).toBeVisible();
    await page.locator('#opt-gfcover').uncheck();
    await expect(cover).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('shadowing Điền từ: phone — four tabs and every blank fit the screen', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page, '/app/shadowing?lesson=l0&mode=gapfill');
    await page.locator('.gf-level[data-level="hard"]').click();
    await expect(page.locator('.gf-input').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const over = await page.locator('.sh-mode, .gf-input, #pane-gapfill .sh-btn').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().right > 360 || e.scrollWidth > e.clientWidth + 1).length);
    expect(over).toBe(0);
    await page.locator('#gf-reveal').click();
    await expect(page.locator('.gf-word.low').first()).toBeVisible();
    await expect(page.locator('#gf-vi')).toHaveText('Xin chào bạn tôi.');
  });

  test('shadowing: filters, pages and the progress on the cards', async ({ page }) => {
    await open(page, '/app/shadowing');
    await PAGES.shadowing.ready(page);
    await expect(page.locator('.sh-card')).toHaveCount(24);
    await expect(page.locator('.sh-card[data-slug="l0"] .sh-pill.good')).toContainText('90%');
    await page.locator('.pg-btn:text-is("2")').click();
    await expect(page.locator('.sh-card')).toHaveCount(6);
    await page.locator('#sh-filters .sh-chip[data-cat="fun-shorts"]').click();
    await expect(page.locator('.sh-card')).toHaveCount(10);
    await expect(page.locator('#sh-filters .sh-chip[data-cat="comedy"]')).toBeHidden();
    await page.locator('#sh-levels .sh-chip[data-level="C1"]').click();
    await expect(page.locator('.sh-card')).toHaveCount(5);
    await page.locator('#sh-tips summary').click();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ews_shadowing_prefs'))?.tipsClosed)).toBe(true);
  });

  test('shadowing: the search box narrows the list; "Lịch sử" lists sessions and reopens one', async ({ page }) => {
    await open(page, '/app/shadowing');
    await PAGES.shadowing.ready(page);
    await page.locator('#sh-search').fill('video 12');
    await expect(page.locator('.sh-card')).toHaveCount(1);
    await expect(page.locator('.sh-card[data-slug="l12"]')).toBeVisible();
    await page.locator('#sh-search').fill('vdeo 1'); // typo → near matches + the note
    await expect(page.locator('.list-search-note')).toBeVisible();
    await page.locator('#sh-search').fill('zzzz qqqq');
    await expect(page.locator('.sh-empty')).toContainText('Không tìm thấy video');
    await page.locator('#sh-search').fill('');
    await expect(page.locator('.sh-card')).toHaveCount(24);

    await page.locator('#sh-hist-btn').click();
    await expect(page).toHaveURL(/history=1/);
    await expect(page.locator('.sh-hist-row')).toHaveCount(2);
    await expect(page.locator('.sh-hist-row').nth(1)).toBeDisabled();
    await page.locator('.sh-hist-filters .sh-chip', { hasText: 'Dictation' }).click();
    await expect(page.locator('.sh-hist-row')).toHaveCount(1);
    await page.locator('.sh-hist-row').first().click();
    await expect(page).toHaveURL(/lesson=l3&mode=dictation/);
    await expect(page.locator('#sh-title')).toHaveText('Bài video 3');
    await expect(page.locator('.sh-mode.active')).toHaveAttribute('data-mode', 'dictation');
  });

  test('shadowing: a list that failed to load comes back with "Thử lại"', async ({ page }) => {
    const state = makeState();
    state.failShadowList = true;
    await open(page, '/app/shadowing', state);
    await expect(page.locator('#sh-retry')).toBeVisible();
    state.failShadowList = false;
    await page.locator('#sh-retry').click();
    await expect(page.locator('.sh-card')).toHaveCount(24);
  });

  test('the spelling videos listed on Dictation open in Shadowing, in place', async ({ page }) => {
    await open(page, '/app/dictation');
    await page.locator('.dict-chip[data-part="spell"]').click();
    await page.evaluate(() => { window.__sameDocument = true; });
    await page.locator('.dict-card').first().click();
    await expect(page).toHaveURL(`${BASE}/app/shadowing?lesson=l2&mode=dictation`);
    await expect(page.locator('#dc-input')).toHaveAttribute('placeholder', /Nhập những gì/);
    await expect(page.locator('#sh-chooser')).toBeHidden();
    expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
    await expect(page.locator('.nav-dd-menu a[href="/app/shadowing"]').first()).toHaveClass(/active/);
    await expect(page.locator('.nav-dropdown > a[href="/app/speaking"]')).toHaveClass(/active/);
    await expect(page.locator('.nav-dropdown > a[href="/app/listening"]')).not.toHaveClass(/active/);
  });

  test('Hồ sơ › Mục tiêu moved to 🗺️ Lộ trình: the old tab link forwards there', async ({ page }) => {
    await open(page, '/app/profile?tab=goal');
    await page.waitForURL(`${BASE}/app/lo-trinh`);
    await page.goto(`${BASE}/app/profile`);
    await expect(page.locator('.tab-btn[data-tab="edit"]')).toBeVisible();
    await expect(page.locator('.tab-btn[data-tab="goal"]')).toHaveCount(0);
  });

  // 2026-12-19: on a tablet / short window the sticky sidebar is taller than
  // the screen; it stuck at the top and its lower cards could never be
  // scrolled into view. Now it scrolls with the page until its bottom shows.
  test('Hồ sơ: a sidebar taller than the screen can still be scrolled to its bottom', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 520 });
    await open(page, '/app/profile');
    const side = page.locator('.profile-sidebar');
    await expect(page.locator('#statReading')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 600));
    await page.waitForTimeout(150);
    const { bottom, vh } = await side.evaluate((el) => ({ bottom: el.getBoundingClientRect().bottom, vh: innerHeight }));
    expect(bottom).toBeLessThanOrEqual(vh);
    await expect(page.locator('.mini-stats')).toBeInViewport({ ratio: 1 });
  });

  // A real finger drag (touchStart/Move/End; CDP's synthesizeScrollGesture
  // doesn't scroll at all in this harness) on each part of the sidebar,
  // with the walking pets + mascot on, must scroll the page on a phone.
  test('Hồ sơ: on a phone a finger swipe on the sidebar scrolls the page', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await open(page, '/app/profile');
    await expect(page.locator('#statReading')).toBeVisible();
    await page.waitForTimeout(800);
    const cdp = await ctx.newCDPSession(page);
    const swipe = async (x, y) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 10; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 25 }] });
        await page.waitForTimeout(16);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(500);
    };
    const moved = [];
    for (const sel of ['.profile-card-cover', '.avatar-wrap img, .avatar-placeholder', '.profile-name', '.profile-target', '.plan-card', '.mini-stats']) {
      await page.evaluate(() => scrollTo(0, 0));
      await page.waitForTimeout(150);
      const box = await page.locator(sel).first().boundingBox();
      const y = Math.round(Math.min(box.y + box.height / 2, 560));
      await swipe(Math.round(box.x + box.width / 2), y);
      moved.push([sel, await page.evaluate(() => scrollY)]);
    }
    console.log('swipe', JSON.stringify(moved));
    for (const [sel, y] of moved) expect(y, sel).toBeGreaterThan(100);
    await ctx.close();
  });

  // Phone turned sideways (wider than 768 px → the sidebar is sticky, but only
  // ~390 px tall): swiping on the sidebar must bring its last card into view.
  for (const vp of [{ width: 844, height: 390 }, { width: 932, height: 430 }, { width: 820, height: 1180 }]) {
    test(`Hồ sơ: swiping on the sidebar reaches its bottom at ${vp.width}×${vp.height}`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: vp, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      const page = await ctx.newPage();
      await open(page, '/app/profile');
      await expect(page.locator('#statReading')).toBeVisible();
      await page.waitForTimeout(800);
      const cdp = await ctx.newCDPSession(page);
      for (let k = 0; k < 20; k++) {
        const box = await page.locator('.profile-sidebar').boundingBox();
        const y = Math.round(Math.max(80, Math.min(box.y + box.height - 40, vp.height - 120)));
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(box.x + box.width / 2), y }] });
        for (let i = 1; i <= 6; i++) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: Math.round(box.x + box.width / 2), y: Math.max(1, y - i * 30) }] });
          await page.waitForTimeout(16);
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForTimeout(400);
        if (await page.locator('.mini-stats').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight)) break;
      }
      await expect(page.locator('.mini-stats')).toBeInViewport({ ratio: 1 });
      await ctx.close();
    });
  }

  test('grammar: finishing a lesson scores it, saves it and offers a retry', async ({ page }) => {
    const { log } = await open(page, '/app/essential-grammar?lesson=present-simple');
    await grammarReady(page);
    await expect(page.locator('#header-eg-progress')).toHaveText(/1\/3/);
    await page.locator('.eg-ex-item[data-ref] .eg-quiz-option').nth(1).click();
    await expect(page.locator('.eg-ex-item[data-ref] .eg-quiz-explanation')).toHaveClass(/vis/);
    await expect(page.locator('.eg-quiz-progress')).toHaveText('Đã trả lời: 1/3 câu (toàn bài)');
    await expect(page.locator('#eg-grade-now-label')).toContainText('2 câu bỏ trống');
    await page.locator('.eg-quiz-q').nth(0).locator('.eg-quiz-option').nth(0).click();
    await page.locator('.eg-quiz-q').nth(1).locator('.eg-quiz-option').nth(1).click();
    await expect(page.locator('#eg-quiz-result')).toContainText('100%');
    await expect(page.locator('#eg-hero-status')).toContainText('Đã hoàn thành');
    await expect(page.locator('#header-eg-progress')).toHaveText(/2\/3/);
    await expect(page.locator('.eg-hist-row')).toHaveCount(2);
    expect(log).toHaveLength(1);
    expect(JSON.parse(log[0].slice(log[0].indexOf('{'))).answers).toEqual([{ ref: 'ex:13:0', chosen: 1 }, { ref: 'q:14:0', chosen: 0 }, { ref: 'q:14:1', chosen: 1 }]);
    await page.locator('.eg-retry-btn').click();
    await expect(page.locator('.eg-quiz-progress')).toHaveText('Đã trả lời: 0/3 câu (toàn bài)');
    await expect(page.locator('.eg-quiz-option:disabled')).toHaveCount(0);
  });

  for (const [name, url, scope] of [
    ['grammar', '/app/essential-grammar?lesson=present-simple', '#eg-ranking'],
    ['vocab topic', '/app/dashboard/lesson/vl1', '#lesson-tab-results'],
  ]) {
    test(`${name}: the quiz ranking shows score, time and my place`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 740 });
      await open(page, url);
      if (scope === '#lesson-tab-results') {
        await page.addStyleTag({ content: '#lp-overlay { display: none !important; }' }); // daily-plan popup of the dashboard
        await page.locator('#lesson-tabs .tab-btn', { hasText: 'Results' }).click();
      }
      const board = page.locator(`${scope} .quiz-board`);
      // my class first, everyone on the other tab
      await expect(board.locator('.dan-lb-title')).toContainText('bạn hạng 2/2');
      await expect(board.locator('.dan-lb-row')).toHaveCount(2);
      if (SHOTS) { await board.scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(SHOTS, `quiz-class-${scope.slice(1)}.png`) }); }
      await board.locator('.quiz-board-tab', { hasText: 'Tất cả' }).click();
      await expect(board.locator('.dan-lb-title')).toContainText('bạn hạng 55/60');
      const rows = board.locator('.dan-lb-row');
      await expect(rows).toHaveCount(4);
      await expect(rows.nth(0)).toContainText('1:05');
      await expect(rows.nth(2)).toContainText('--:--');
      await expect(rows.nth(3)).toHaveClass(/is-me/);
      await expect(rows.nth(3)).toContainText('70%');
      await expect(rows.nth(3)).toContainText('2:05');
      expect(await board.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await board.scrollIntoViewIfNeeded();
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `quiz-ranking-${scope.slice(1)}.png`) });
    });
  }

  test('grammar: grading early locks the blanks; a lesson without a quiz can retry too', async ({ page }) => {
    await open(page, '/app/essential-grammar?lesson=present-simple');
    await grammarReady(page);
    await page.locator('.eg-quiz-q').nth(0).locator('.eg-quiz-option').nth(0).click();
    await page.click('#eg-grade-now-btn');
    await expect(page.locator('#eg-quiz-result')).toContainText('33%');
    await expect(page.locator('.eg-quiz-option:not(:disabled)')).toHaveCount(0);
    await page.locator('.eg-nav-btn').click();
    await expect(page).toHaveURL(`${BASE}/app/essential-grammar?lesson=past-simple`);
    await page.goBack();
    await expect(page).toHaveURL(`${BASE}/app/essential-grammar?lesson=present-simple`);
    await expect(page.locator('.eg-quiz-option:disabled')).toHaveCount(0);
    await page.locator('#eg-sidebar .eg-lesson-item', { hasText: 'Câu bị động' }).click();
    await page.locator('.eg-quiz-option').first().click();
    await toastSeen(page, 'Bạn đạt 100%');
    await page.locator('#eg-grade-now-btn', { hasText: 'Làm lại bài' }).click();
    await expect(page.locator('.eg-quiz-option:disabled')).toHaveCount(0);
  });

  test('grammar: the drills check answers, Enter moves on, retry shuffles the verbs clear', async ({ page }) => {
    await open(page, '/app/essential-grammar?lesson=present-simple');
    await grammarReady(page);
    const inputs = page.locator('.eg-vf-row .eg-drill-input');
    await inputs.nth(0).fill('went');
    await inputs.nth(0).press('Enter');
    await expect(inputs.nth(1)).toBeFocused();
    await inputs.nth(1).fill('worked');
    await inputs.nth(1).press('Enter');
    await expect(page.locator('.eg-drill-score').first()).toHaveText('Đúng 2/2 🎉');
    await page.locator('.eg-drill-btn-ghost', { hasText: 'xáo trộn' }).click();
    await expect(page.locator('.eg-vf-row.eg-drill-ok')).toHaveCount(0);
    await expect(inputs.nth(0)).toHaveValue('');
    await expect(inputs.nth(0)).toBeFocused();
    // "don't" and "do not" are the same answer
    await page.locator('.eg-tr-input').fill('I do not know');
    await page.locator('.eg-tr-input').press('Control+Enter');
    await expect(page.locator('.eg-tr-head-ok')).toBeVisible();
    await page.locator('.eg-video-poster').click();
    await expect(page.locator('.eg-video-frame iframe')).toHaveAttribute('src', /youtube-nocookie.com\/embed\/abcdefghijk/);
  });

  test('grammar: address, last lesson, missing lessons, homework and search', async ({ page }) => {
    const state = makeState();
    state.assignments = [{ title: 'BTVN 1', resources: [{ resourceType: 'grammar', resourceId: 'g2', completed: false }] }];
    await open(page, '/app/essential-grammar?lesson=khong-co', state);
    await toastSeen(page, 'không còn tồn tại');
    await expect(page).toHaveURL(`${BASE}/app/essential-grammar?lesson=present-simple`);
    await page.locator('.eg-search-input').first().fill('bi dong');
    await expect(page.locator('#eg-sidebar .eg-lesson-item')).toHaveCount(1);
    await page.locator('.eg-search-input').first().fill('');
    await page.locator('#eg-sidebar .eg-cat-header').first().click();
    await expect(page.locator('#eg-sidebar .eg-cat-group').first()).toHaveClass(/collapsed/);
    await page.locator('#eg-sidebar .eg-cat-header').first().click();
    await page.locator('#eg-sidebar .eg-lesson-item', { hasText: 'Quá khứ đơn' }).click();
    await expect(page.locator('#eg-hw-banner')).toContainText('BTVN 1');
    await page.evaluate(() => window.__go('/shop'));
    await page.evaluate(() => window.__go('/essential-grammar'));
    await expect(page).toHaveURL(`${BASE}/app/essential-grammar?lesson=past-simple`);
    await expect(page.locator('.eg-hero-title')).toContainText('Quá khứ đơn');
    await expect(page.locator('.nav-dropdown > a[href="/app/writing"]')).toHaveClass(/active/);
  });

  test('grammar: failures say so and the lesson can be opened again', async ({ page }) => {
    const state = makeState();
    state.failBlocks = 'g2';
    state.failAttempt = true;
    await open(page, '/app/essential-grammar?lesson=past-simple', state);
    await expect(page.locator('#eg-main-content')).toContainText('Không tải được bài học này');
    state.failBlocks = '';
    await page.locator('#eg-sidebar .eg-lesson-item', { hasText: 'Câu bị động' }).click();
    await page.locator('.eg-quiz-option').first().click();
    await toastSeen(page, 'Chưa lưu được kết quả');
    await page.locator('#eg-sidebar .eg-lesson-item', { hasText: 'Quá khứ đơn' }).click();
    await expect(page.locator('.eg-overview-text')).toHaveText('Quá khứ.');
  });

  test('grammar: the first-visit tour runs, but not from a homework link', async ({ page }) => {
    await page.addInitScript(() => { window.__keepGrammarTour = true; });
    await open(page, '/app/essential-grammar?lesson=passive');
    await page.locator('.eg-hero-title').waitFor();
    await page.waitForTimeout(1200);
    await expect(page.locator('#ews-tour-tip')).toHaveCount(0);
    await page.goto(`${BASE}/app/essential-grammar`);
    await expect(page.locator('#ews-tour-tip')).toContainText('Danh sách bài học', { timeout: 4000 });
  });

  test('the pets walk on practice pages too (Dictation, Shadowing)', async ({ page }) => {
    const state = makeState();
    state.activePet = 'meo';
    state.walk = [{ id: 'shiba', lv: 1 }, { id: 'cut', lv: 4 }];
    await open(page, '/app/dictation', state);
    await page.locator('.dict-card').first().waitFor();
    const shown = () => page.evaluate(() => document.getElementById('ews-pet-layer')?.style.display);
    await expect.poll(shown).toBe('');
    await expect(page.locator('#ews-pet-layer .ews-pet')).toHaveCount(3);
    await page.evaluate(() => window.__go('/shadowing'));
    await page.locator('.sh-card').first().waitFor();
    await expect.poll(shown).toBe('');
  });

  test('writing practice: Back between filter sets reloads that set; the address keeps the filters', async ({ page }) => {
    const { log } = await open(page, '/app/writing-practice');
    await expect(page).toHaveURL(`${BASE}/app/writing-practice?level=beginner&topic=all&type=all`);
    await page.locator('#practice-filters .wp-type-btn[data-type="combine"]').click();
    await expect(page).toHaveURL(`${BASE}/app/writing-practice?level=beginner&topic=all&type=combine`);
    await page.locator('#combine-answer-box').fill('It rained, so we stayed home.');
    await page.locator('#submit-btn').click();
    await page.locator('#feedback-card').waitFor();
    await page.locator('#practice-filters .wp-type-btn[data-type="fill_blank"]').click();
    await expect(page.locator('#wp-quit-title')).toHaveText('Đổi dạng bài?');
    await page.locator('#wp-quit-leave-btn').click();
    await expect(page.locator('#type-tag')).toHaveText('✏️ Điền chỗ trống');
    await expect.poll(() => log.filter((l) => l.startsWith('POST /writing-practice/save-batch')).length).toBe(1);
    await page.goBack();
    await expect(page.locator('#type-tag')).toHaveText('🔗 Nối câu');
    await expect(page.locator('#practice-filters .wp-type-btn.active')).toHaveAttribute('data-type', 'combine');
  });

  test('writing practice: a free student is asked to upgrade, from a link too', async ({ page }) => {
    const state = makeState();
    state.user = { ...USER, plan: 'free', createdAt: '2020-01-01T00:00:00.000Z' };
    await open(page, '/app/writing-practice?topic=myself', state);
    await expect(page.locator('#um-overlay')).toBeVisible();
    await expect(page.locator('#state-welcome')).toBeVisible();
  });

  test('writing practice: a test survives leaving the page and resumes where it was', async ({ page }) => {
    await open(page, '/app/writing-practice');
    await page.locator('#btn-mode-test').click();
    await page.locator('#test-setup .wp-start-test-btn').click();
    await page.locator('#test-answer-box').fill('I like reading books.');
    await page.locator('#test-next-btn').click();
    await page.locator('#test-rearrange-bank .wp-word-chip').first().waitFor();
    await page.evaluate(() => window.__go('/shop'));
    await page.locator('.shop-shell').waitFor();
    await page.evaluate(() => window.__go('/writing-practice'));
    await page.locator('#btn-mode-test').click();
    await expect(page.locator('#test-resume-banner')).toContainText('câu 2/3');
    await page.locator('#test-resume-banner button', { hasText: 'Tiếp tục thi' }).click();
    await expect(page.locator('#test-counter')).toHaveText('2 / 3');
  });

  test('writing practice: the rewrite reminder shows on the page only; the guide and menu know it', async ({ page }) => {
    const state = makeState();
    state.pendingRewrites = 1;
    await open(page, '/app/writing-practice', state);
    await expect(page.locator('#writing-rewrite-banner')).toContainText('1');
    expect(await page.evaluate(() => document.title)).toBe('Luyện viết câu giao tiếp – EnglishWithDan');
    await expect(page.locator('.nav-dd-menu a[href="/app/writing-practice"]').first()).toHaveClass(/active/);
    await page.evaluate(() => window.__go('/shop'));
    await page.locator('.shop-shell').waitFor();
    await expect(page.locator('#writing-rewrite-banner')).toHaveCount(0);
    await page.evaluate(() => window.__go('/writing-practice'));
    await page.locator('#writing-rewrite-banner').waitFor();
    await page.locator('#globalHelpBtn').click();
    await page.waitForFunction(() => !!window.PageHelp);
    expect(await page.evaluate(() => window.PageHelp.pageKey())).toBe('writing-practice.html');
  });
  test('task 1 grammar: the address keeps skill, set and mode; Back goes to the set before', async ({ page }) => {
    const { log } = await open(page, '/app/task1-practice?skill=comparison');
    await expect(page).toHaveURL(`${BASE}/app/task1-practice?skill=comparison&mode=practice`);
    await expect(page.locator('#state-welcome')).toBeVisible(); // a link only selects the skill
    await expect(page.locator('#practice-filters .t1-skill-tab.active')).toHaveAttribute('data-skill', 'comparison');
    await page.locator('#practice-filters .t1-set-tab[data-set="set2"]').click();
    await expect(page).toHaveURL(`${BASE}/app/task1-practice?skill=comparison&set=set2&mode=practice`);
    await expect(page.locator('#state-empty')).toBeVisible(); // Bộ 2 has no So sánh
    await expect(page.locator('#practice-filters .t1-skill-tab[data-skill="trend_language"] .wp-lc-badge')).toHaveText('1');
    await page.locator('#practice-filters .t1-skill-tab[data-skill="trend_language"]').click();
    // t4 has two blanks → one box each (da23ed86), not the single #fill-input
    await page.locator('#fill-blank-1').fill('from');
    await page.locator('#fill-blank-2').fill('to');
    await page.locator('#fill-blank-2').press('Enter');
    await page.locator('#feedback-card').waitFor();
    await page.locator('#practice-filters .t1-set-tab[data-set=""]').click();
    await expect(page.locator('#quit-title')).toHaveText('Đổi bộ bài?');
    await page.locator('#quit-leave-btn').click();
    await expect(page).toHaveURL(`${BASE}/app/task1-practice?skill=trend_language&mode=practice`);
    // the answer was saved by /check itself (save:true, da23ed86) — leaving the
    // set has nothing left to send, so no /save-batch (it would duplicate rows)
    expect(log.filter((l) => l.startsWith('POST /task1/check ') && l.includes('"exerciseId":"t4"') && l.includes('"save":true'))).toHaveLength(1);
    await page.waitForTimeout(300);
    expect(log.filter((l) => l.startsWith('POST /task1/save-batch'))).toHaveLength(0);
    await page.goBack();
    await expect(page).toHaveURL(`${BASE}/app/task1-practice?skill=trend_language&set=set2&mode=practice`);
    await expect(page.locator('#practice-filters .t1-set-tab.active')).toHaveAttribute('data-set', 'set2');
    await expect(page.locator('#ex-counter')).toHaveText('1 / 1');
    await page.locator('#btn-mode-test').click();
    await expect(page).toHaveURL(`${BASE}/app/task1-practice?skill=trend_language&set=set2&mode=test`);
    await page.reload();
    await expect(page.locator('#test-intro')).toBeVisible();
  });

  test('task 1 grammar: a free student is asked to upgrade', async ({ page }) => {
    const state = makeState();
    state.user = { ...USER, plan: 'free', createdAt: '2020-01-01T00:00:00.000Z' };
    const { log } = await open(page, '/app/task1-practice?skill=overview', state);
    await page.locator('.wp-welcome-start').click();
    await expect(page.locator('#um-overlay')).toBeVisible();
    await expect(page.locator('#state-welcome')).toBeVisible();
    expect(log).toEqual([]);
  });

  test('task 1 grammar: a multiple-choice answer shows the options with the right one marked', async ({ page }) => {
    await open(page, '/app/task1-practice?skill=overview');
    await t1Start(page);
    await page.locator('#mc-options .t1-mc-option').nth(2).click();
    await page.locator('#submit-btn').click();
    const opts = page.locator('#mc-feedback-options .t1-mc-option');
    await expect(opts.nth(2)).toHaveClass(/wrong/);
    await expect(opts.nth(1)).toHaveClass(/correct/);
    await expect(page.locator('#grammar-explanation-text')).toHaveText('Overview');
  });

  // 2026-12-27: a Thi thử left halfway is carried on, its clock stopped
  const t1Drafts = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('t1_test:')));
  const secs = async (page, sel) => { const m = /(\d\d):(\d\d)/.exec(await page.locator(sel).innerText()); return +m[1] * 60 + +m[2]; };
  const t1Again = async (page, reload = true) => {
    if (reload) { await page.reload(); await page.locator('.wp-layout').waitFor(); }
    if (!(await page.locator('#mode-test').count())) await page.locator('#btn-mode-test').click();
    await page.locator('#test-resume-btn').click();
  };

  test('task 1 grammar: a Thi thử left halfway carries on, answer being written and clock included', async ({ page }) => {
    test.setTimeout(60 * 1000);
    const { log } = await open(page, '/app/task1-practice');
    const nextBtn = page.locator('#test-next-btn');
    await page.locator('#btn-mode-test').click();
    await page.locator('#test-setup .wp-start-test-btn').click();
    await page.locator('#test-answer-box').fill('There was an incr'); // first question, not answered yet
    await t1Again(page);
    await expect(page.locator('#test-answer-box')).toHaveValue('There was an incr');
    await page.locator('#test-answer-box').fill('There was an increase of 10%');
    await nextBtn.click();
    // reordering: the words put in so far and the bank stay as they were
    for (const w of ['China', 'topped']) await page.locator('#test-rearrange-bank .wp-word-chip', { hasText: w }).click();
    const bank = await page.locator('#test-rearrange-bank').innerText();
    const before = await secs(page, '#test-timer');
    await page.locator('#test-in-progress .wp-stop-btn').click();
    await expect(page.locator('#quit-overlay, .wp-quit-box').first()).toContainText('Bài thi được lưu');
    await page.locator('#quit-leave-btn').click();
    await expect(page.locator('#test-resume')).toContainText('Đã trả lời 1/4 câu');
    await page.waitForTimeout(3500);
    await t1Again(page);
    expect(before - await secs(page, '#test-timer')).toBeLessThan(3); // stopped while away
    await expect(page.locator('#test-counter')).toHaveText('2 / 4');
    await expect(page.locator('#test-rearrange-answer')).toHaveText('Chinatopped');
    expect(await page.locator('#test-rearrange-bank').innerText()).toBe(bank);
    for (const w of ['the', 'list']) await page.locator('#test-rearrange-bank .wp-word-chip', { hasText: w }).click();
    await nextBtn.click();
    await page.locator('#test-fill-blank-1').fill('from');
    await t1Again(page);
    await expect(page.locator('#test-fill-blank-1')).toHaveValue('from');
    await page.locator('#test-fill-blank-2').fill('to');
    await nextBtn.click();
    await page.locator('#test-mc-options .t1-mc-option').nth(1).click();
    await page.evaluate(() => window.__go('/shop')); // another page of the app
    await page.locator('.shop-shell').waitFor();
    await page.evaluate(() => window.__go('/task1-practice'));
    await t1Again(page, false);
    await nextBtn.click(); // the option was still picked
    await expect(page.locator('#test-score-header h2')).toHaveText('75%');
    const sent = log.filter((l) => l.includes('/task1/check-test'));
    expect(sent).toHaveLength(1);
    for (const a of ['There was an increase of 10%', 'China topped the list', 'from, to', '"userAnswer":"1"']) expect(sent[0]).toContain(a);
    expect(await t1Drafts(page)).toEqual([]);
    await page.locator('#test-results .wp-restart-btn').click();
    await expect(page.locator('#test-intro')).toBeVisible();
  });

  test('task 1 grammar: a Thi thử not graded yet can be handed in again; a new one asks first', async ({ page }) => {
    const state = makeState();
    state.failT1Test = true;
    const { log } = await open(page, '/app/task1-practice', state);
    const fillOne = async () => { await page.locator('#test-answer-box').fill('There was an increase of 10%'); await page.locator('#test-next-btn').click(); };
    await page.locator('#btn-mode-test').click();
    await page.locator('#test-setup .wp-start-test-btn').click();
    await fillOne();
    for (const w of ['China', 'topped', 'the', 'list']) await page.locator('#test-rearrange-bank .wp-word-chip', { hasText: w }).click();
    await page.locator('#test-next-btn').click();
    await page.locator('#test-fill-blank-1').fill('from');
    await page.locator('#test-fill-blank-2').fill('to');
    await page.locator('#test-next-btn').click();
    await page.locator('#test-mc-options .t1-mc-option').nth(1).click();
    await page.locator('#test-next-btn').click();
    await expect(page.locator('#test-score-header')).toContainText('Lỗi chấm bài');
    state.failT1Test = false;
    await t1Again(page);
    await expect(page.locator('#test-score-header h2')).toHaveText('75%');
    const sent = log.filter((l) => l.includes('/task1/check-test'));
    expect(sent[sent.length - 1]).toBe(sent[0]);
    expect(await t1Drafts(page)).toEqual([]);
    // one left halfway, then "Bắt đầu thi": asks, and keeps it on "Giữ bài cũ"
    await page.locator('#test-setup .wp-start-test-btn').click();
    await fillOne();
    await page.locator('#btn-mode-practice').click();
    await page.locator('#quit-leave-btn').click();
    await page.locator('#btn-mode-test').click();
    await page.locator('#test-setup .wp-start-test-btn').click();
    await expect(page.locator('#quit-title')).toHaveText('Thi bài mới?');
    await page.locator('.wp-quit-box button', { hasText: 'Giữ bài cũ' }).click();
    await expect(page.locator('#test-resume')).toBeVisible();
    await page.locator('#test-setup .wp-start-test-btn').click();
    await page.locator('#quit-leave-btn').click();
    await expect(page.locator('#test-counter')).toHaveText('1 / 4');
    expect(await t1Drafts(page)).toEqual([]);
    // "Bỏ bài này, thi bài mới" on the card
    await fillOne();
    await page.locator('#test-in-progress .wp-stop-btn').click();
    await page.locator('#quit-leave-btn').click();
    await page.locator('#test-resume-drop').click();
    await expect(page.locator('#test-intro')).toBeVisible();
    expect(await t1Drafts(page)).toEqual([]);
  });

  test('task 1 grammar: leaving Thi thử stops its clock; the guide, menu and tour know the page', async ({ page }) => {
    await page.addInitScript(() => { window.__keepT1Tour = true; });
    await open(page, '/app/task1-practice');
    await expect(page.locator('#ews-tour-tip')).toContainText('Luyện tập hay Thi thử', { timeout: 4000 });
    await page.evaluate(() => document.querySelectorAll('#ews-tour-tip, #ews-tour-hole').forEach((e) => e.remove()));
    expect(await page.evaluate(() => document.title)).toBe('Task 1 Grammar – EnglishWithDan');
    await expect(page.locator('.nav-dd-menu a[href="/app/task1-practice"]').first()).toHaveClass(/active/);
    await page.locator('#btn-mode-test').click();
    await page.locator('#test-setup .wp-start-test-btn').click();
    await page.locator('#test-answer-box').waitFor();
    await page.locator('#btn-mode-practice').click(); // nothing answered yet: no question asked
    await expect(page.locator('#state-welcome')).toBeVisible();
    await page.waitForTimeout(1200);
    await page.locator('#btn-mode-test').click();
    await expect(page.locator('#test-intro')).toBeVisible();
    await page.locator('#globalHelpBtn').click();
    await page.waitForFunction(() => !!window.PageHelp);
    expect(await page.evaluate(() => window.PageHelp.pageKey())).toBe('task1-practice.html');
  });
});

