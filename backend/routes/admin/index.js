'use strict';

// backend/routes/admin/index.js
//
// Was a single 2,700-line backend/routes/admin.js (125 routes across 27
// hand-marked sections). Split into one file per domain, listed below in
// the same order the sections originally appeared. Every route's path,
// HTTP method, and middleware chain is unchanged — only the file each
// lives in moved. server.js still does exactly one thing:
//   app.use('/api/admin', require('./routes/admin'))
// which now resolves here instead of to the old single file.

const express = require('express');
const router = express.Router();

router.use(require('./passages'));         // Passages, Reading Tests, Listening Tests dropdown
router.use(require('./listening'));        // Listening Tests, Practice Sections (admin CRUD)
router.use(require('./stats'));            // Stats, db-status, history, recent-attempts, listening-history
router.use(require('./attemptDetail'));    // GET /attempt-detail/:skill/:id — one history row's answers (admin "Xem bài")
router.use(require('./writingContent'));   // Writing Tests dropdown, Writing Exams, Writing History, Task1/Task2 pools
router.use(require('./speaking'));         // Speaking Questions, Materials, History
router.use(require('./writingSamples'));   // Writing Samples (PDF)
router.use(require('./users'));            // User Management, Online Users
router.use(require('./courses'));          // Courses
router.use(require('./attempts'));         // Delete Exam Attempts
router.use(require('./writingGrading'));   // Writing AI Grading
router.use(require('./submissionReviews')); // Teacher review queue: course writing + speaking (chấm tay / gửi feedback)
router.use(require('./vocabAnalytics'));   // Vocab Student Analytics
router.use(require('./vocabDaily'));       // 📅 Học từ vựng bắt buộc: settings + each class student's day
router.use(require('./writingPracticeWP')); // Writing Practice (WP) Topics/Exercises/Attempts
router.use(require('./task1Exercises'));   // Task 1 Exercises CRUD
router.use(require('./task2Topics'));      // Task 2 Topics CRUD + maintenance endpoints
router.use(require('./task2Templates'));   // Task 2 Templates CRUD
router.use(require('./wt1'));              // WT1 course (Module/Lesson/Exercise) CRUD
router.use(require('./messages'));         // Messages
router.use(require('./premium'));          // Plan Management, Upgrade Requests (renamed from billing.js — no payment/invoice logic here, see file header)
router.use(require('./affiliate'));        // Affiliate: settings, payout queue, commissions, referrers
router.use(require('./bookOrders'));       // Đơn đặt sách Writing / Speaking: list + status
router.use(require('./reviewBypass'));     // Review-gate bypass codes
router.use(require('./mockTests'));        // Full 4-skill mock test monitoring + proctoring log
router.use(require('./entranceTest'));     // IELTS Entrance Test config + Grammar bank + attempt monitoring
router.use(require('./tipPacks'));        // "Tài liệu in (Tips)": AI-prompt + answer-key packs per tip
router.use(require('./sidebarBadges'));    // GET /sidebar-badges — one call for the admin Sidebar's 6 polled counts
router.use(require('./studentOverview'));  // GET /users/:id/overview — per-student learning profile; /users/:id/roadmap — their Lộ trình
router.use(require('./parents'));          // Phụ huynh accounts linked to a student (create / reset / unlink)
router.use(require('./tips'));             // Tips 4 kỹ năng: list / preview / show-hide
router.use(require('./onlineTime'));       // Thời gian online: minutes per student per day + session detail
router.use(require('./accountSharing'));   // Nghi chia sẻ tài khoản: many devices / logins kicking each other (LoginEvent)
router.use(require('./dictMyMeanings'));   // Nghĩa học sinh tự sửa trong popup tra từ (read-only)
router.use(require('./dictationReports')); // Báo lỗi Dictation: student sentence reports, fix in place, config
router.use(require('./shadowing'));        // Shadowing (Video): lessons list / preview / sentence fixes / show-hide
router.use(require('./speakingPart2'));    // Part 2 · 7 câu chuyện gốc: per-story + per-student progress (read-only)
router.use(require('./shop'));             // BXH vocab + Cửa hàng lửa: players, purchases (read-only)
router.use(require('./vocabBattle'));      // ⚔️ Đấu trường từ vựng: rooms, word bank (pictures / Từ điển mở), Nối chữ words, settings
router.use(require('./courseExams'));      // 📝 Bài thi Mindset (midterm / final): sittings, scores, hand in / extend / delete, test preview
router.use(require('./remindToday'));      // 🔔 Cần nhắc hôm nay: students to nudge (vocab / homework / roadmap / inactive) + send

module.exports = router;
