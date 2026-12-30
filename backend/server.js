const mongoose = require('mongoose');
require('dotenv').config();
const logger = require('./utils/logger');

// Fail fast on a missing JWT_SECRET — unlike the optional integrations
// logged below (Google OAuth, AI grading, email), auth isn't a feature that
// degrades gracefully: without this, jwt.sign()/jwt.verify() throw
// unpredictably at the first login/verified request instead of the server
// refusing to start with a clear reason (2026-08-21 audit finding).
if (!process.env.JWT_SECRET) {
  logger.error('startup', 'JWT_SECRET is not set — refusing to start');
  process.exit(1);
}

// Media-token signing SHOULD use its own dedicated secret in production so
// a single leaked secret can't compromise both auth JWTs and media tokens.
// This is a loud warning, not a hard stop: config/index.js falls back to
// JWT_SECRET when MEDIA_TOKEN_SECRET is unset so a deploy can never boot
// with an empty media key. Set MEDIA_TOKEN_SECRET on the backend service
// to activate full key separation (see docs/ENVIRONMENT_VARIABLES.md).
if (process.env.NODE_ENV === 'production' && !process.env.MEDIA_TOKEN_SECRET) {
  logger.error('startup', 'MEDIA_TOKEN_SECRET is not set — media tokens are falling back to JWT_SECRET. Set a dedicated MEDIA_TOKEN_SECRET on the backend service.');
}

// Every upload (audio, covers, images, proctor shots, avatars, PDFs) goes to
// R2 — services/mediaStore refuses to upload at all in production when any
// R2_* var is missing (Cloudinary was emptied 2026-10-14), so say so loudly.
if (process.env.NODE_ENV === 'production' && !require('./services/r2Service').isConfigured()) {
  logger.error('startup', 'R2 is not fully configured (R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET / R2_PUBLIC_URL) — every upload will fail until it is set.');
}

// Cloudinary config
const cloudinary = require('cloudinary').v2;
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// App construction (middleware, CORS, routes, error handler) lives in
// app.js so tests can import it directly without triggering the Mongo
// connect/seed/cron/listen side effects below (see app.js's header comment).
const app = require('./app');
const tuitionCron = require('./cron/tuitionReminder');
const attemptTimeoutSweepCron = require('./cron/attemptTimeoutSweep');
const writingAutoGradeCron = require('./cron/writingAutoGrade');
const courseWritingAutoGradeCron = require('./cron/courseWritingAutoGrade');
const classAttendanceSweepCron = require('./cron/classAttendanceSweep');
const assignmentSweepCron = require('./cron/assignmentSweep');
const parentNotifySweepCron = require('./cron/parentNotifySweep');
const speakingGradeQueueCron = require('./cron/speakingGradeQueue');
const proctorShotCleanupCron = require('./cron/proctorShotCleanup');
const speakingRecordingCleanupCron = require('./cron/speakingRecordingCleanup');
const pushRemindersCron = require('./cron/pushReminders');
const weeklyReportCron = require('./cron/weeklyReport');

// ── Process-level safety nets (Phase 11) ────────────────────────
// An uncaught exception leaves the process in an unknown state — log it
// with full detail, then exit so the platform (Render) restarts a clean
// process, rather than continuing to serve requests from a possibly
// corrupted state.
process.on('uncaughtException', (err) => {
  // errorMessage (not "message") avoids silently overwriting the log
  // entry's own top-level `message` field via object spread in logger.js.
  logger.error('process', 'Uncaught exception — exiting for a clean restart', {
    errorMessage: err.message,
    stack: err.stack,
  });
  process.exit(1);
});

// An unhandled promise rejection reaching this point means some async
// codepath is missing a .catch()/try-catch — genuinely worth knowing
// about, but NOT treated as fatal like uncaughtException: this codebase
// has a number of pre-existing, intentional fire-and-forget
// `.catch(console.error)` patterns (e.g. auth.js's lastSeen update), and
// making every unhandled rejection fatal risks turning a previously-
// harmless one into a production crash loop. Log it for visibility and
// keep serving.
process.on('unhandledRejection', (reason) => {
  logger.error('process', 'Unhandled promise rejection', {
    errorMessage: reason?.message || String(reason),
    stack: reason?.stack,
  });
});

// ── DB ────────────────────────────────────────────────────────
// Runtime connection-state visibility — the previous version only logged
// the initial connect attempt's outcome; a mid-run disconnect or driver
// error afterward went completely unlogged. These fire for the lifetime
// of the process, not just at startup.
mongoose.connection.on('error', (err) => {
  logger.dbError('MongoDB connection error', { errorMessage: err.message });
});
mongoose.connection.on('disconnected', () => {
  logger.dbError('MongoDB disconnected');
});
mongoose.connection.on('reconnected', () => {
  logger.db('MongoDB reconnected');
});

mongoose.connect(process.env.MONGO_URI)
  .then(async () => {
    logger.db('MongoDB Atlas connected');
    // ⚔️ Đấu trường: load the word bank now (seconds cold) so the first game doesn't wait for it
    setTimeout(() => require('./services/vocabBattleBank').warmPools(), 15000).unref();
    // Bài lẻ / Full đề lists (Reading + Listening): into memory now, so the
    // first student after a deploy doesn't wait on the DB (throttled Atlas).
    setTimeout(async () => {
      try {
        await require('./services/readingService').warmListCaches();
        await require('./services/listeningService').warmListCaches();
      } catch (e) {
        logger.error('startup', 'list cache warm-up failed', { errorMessage: e.message });
      }
    }, 3000).unref();
    logger.startup('Integration config loaded', {
      openRouterKey: !!process.env.OPENROUTER_API_KEY,
      anthropicKey: !!process.env.ANTHROPIC_API_KEY,
      googleOAuth: !!process.env.GOOGLE_CLIENT_ID,
      email: !!process.env.EMAIL_USER,
    });
    // Học phí theo lớp (2026-12-21): old unique index out, old fees tagged
    try {
      await require('./utils/tuitionFeeClassMigration').run();
    } catch (e) {
      logger.error('startup', 'tuition fee class migration failed', { errorMessage: e.message });
    }
    // Auto-seed writing practice exercises if DB is empty
    try {
      const WPExercise = require('./models/WPExercise');
      const count = await WPExercise.countDocuments();
      if (count < 450) {
        logger.startup(`WPExercise has ${count}/450 exercises – running seed...`);
        await require('./scripts/seedWritingPractice').runSeed();
        logger.startup('WPExercise seed done');
      } else {
        logger.startup(`WPExercise already has ${count} exercises – skip`);
      }
    } catch (e) {
      logger.error('startup', 'WPExercise seed error', { errorMessage: e.message });
    }
    // Task 1 Grammar bank: insert only the exercises that are missing
    // (Bộ 1 + Bộ 2, scripts/task1GrammarBank.js) — never overwrites edits.
    try {
      const { inserted, total } = await require('./scripts/task1GrammarBank').seedMissing();
      logger.startup(`Task1Exercise: ${inserted} inserted, ${total} total`);
    } catch (e) {
      logger.error('startup', 'Task1Exercise seed error', { errorMessage: e.message });
    }
    // Auto-seed Task 2 topics: inserts missing ones only, never overwrites edits
    try {
      const { runSeed: runTask2Seed } = require('./scripts/seedTask2Exercises');
      logger.startup('Task2Topic seeding...');
      await runTask2Seed();
      logger.startup('Task2Topic seed done');
    } catch (e) {
      logger.error('startup', 'Task2Topic seed error', { errorMessage: e.message });
    }
    // Auto-seed Essential Grammar handbook (always run – replaceOne+upsert is idempotent)
    try {
      const { runSeed: runEssentialGrammarSeed } = require('./scripts/seedEssentialGrammar');
      logger.startup('EssentialGrammarLesson seeding...');
      await runEssentialGrammarSeed();
      logger.startup('EssentialGrammarLesson seed done');
    } catch (e) {
      logger.error('startup', 'EssentialGrammarLesson seed error', { errorMessage: e.message });
    }
    // Auto-seed Reading Tips strategy articles (always run – replaceOne+upsert is idempotent)
    try {
      const { runSeed: runReadingTipsSeed } = require('./scripts/seedReadingTips');
      logger.startup('ReadingTip seeding...');
      await runReadingTipsSeed();
      logger.startup('ReadingTip seed done');
    } catch (e) {
      logger.error('startup', 'ReadingTip seed error', { errorMessage: e.message });
    }
    // Auto-seed Shadowing lessons (always run – replaceOne+upsert is idempotent)
    try {
      const { runSeed: runShadowingSeed } = require('./scripts/seedShadowingLessons');
      logger.startup('ShadowingLesson seeding...');
      await runShadowingSeed();
      logger.startup('ShadowingLesson seed done');
    } catch (e) {
      logger.error('startup', 'ShadowingLesson seed error', { errorMessage: e.message });
    }

    // Auto-seed dictation drills (spelling names / long numbers) — idempotent upsert
    try {
      const { runSeed: runDictationDrillSeed } = require('./scripts/seedDictationDrills');
      await runDictationDrillSeed();
    } catch (e) {
      logger.error('startup', 'DictationDrill seed error', { errorMessage: e.message });
    }
    // Auto-seed Listening Tips strategy articles (always run – replaceOne+upsert is idempotent)
    try {
      const { runSeed: runListeningTipsSeed } = require('./scripts/seedListeningTips');
      logger.startup('ListeningTip seeding...');
      await runListeningTipsSeed();
      logger.startup('ListeningTip seed done');
    } catch (e) {
      logger.error('startup', 'ListeningTip seed error', { errorMessage: e.message });
    }
    // Auto-seed Writing Tips strategy articles (always run – replaceOne+upsert is idempotent)
    try {
      const { runSeed: runWritingTipsSeed } = require('./scripts/seedWritingTips');
      logger.startup('WritingTip seeding...');
      await runWritingTipsSeed();
      logger.startup('WritingTip seed done');
    } catch (e) {
      logger.error('startup', 'WritingTip seed error', { errorMessage: e.message });
    }
    // Auto-seed Speaking Tips strategy articles (always run – replaceOne+upsert is idempotent)
    try {
      const { runSeed: runSpeakingTipsSeed } = require('./scripts/seedSpeakingTips');
      logger.startup('SpeakingTip seeding...');
      await runSpeakingTipsSeed();
      logger.startup('SpeakingTip seed done');
    } catch (e) {
      logger.error('startup', 'SpeakingTip seed error', { errorMessage: e.message });
    }
    // Auto-seed Speaking question bank (always run – replaceOne+upsert is idempotent)
    try {
      const { runSeed: runSpeakingSeed } = require('./scripts/seedSpeakingQuestions');
      logger.startup('SpeakingQuestion seeding...');
      await runSpeakingSeed();
      logger.startup('SpeakingQuestion seed done');
    } catch (e) {
      logger.error('startup', 'SpeakingQuestion seed error', { errorMessage: e.message });
    }
    // Start tuition auto-reminder cron
    try {
      tuitionCron.start();
    } catch (e) {
      logger.error('startup', 'TuitionCron failed to start', { errorMessage: e.message });
    }
    // Start stale in-progress attempt timeout-sweep cron
    try {
      attemptTimeoutSweepCron.start();
    } catch (e) {
      logger.error('startup', 'AttemptTimeoutSweep cron failed to start', { errorMessage: e.message });
    }
    // Start Writing Task 1/2 AI auto-grading cron
    try {
      writingAutoGradeCron.start();
    } catch (e) {
      logger.error('startup', 'WritingAutoGrade cron failed to start', { errorMessage: e.message });
    }
    // Re-run the AI every 10 min on course writing the AI missed at submit
    try {
      courseWritingAutoGradeCron.start();
    } catch (e) {
      logger.error('startup', 'CourseWritingAutoGrade cron failed to start', { errorMessage: e.message });
    }
    // Start class-attendance daily recompute sweep
    try {
      classAttendanceSweepCron.start();
    } catch (e) {
      logger.error('startup', 'ClassAttendanceSweep cron failed to start', { errorMessage: e.message });
    }
    // Start homework-warning daily sweep
    try {
      assignmentSweepCron.start();
    } catch (e) {
      logger.error('startup', 'AssignmentSweep cron failed to start', { errorMessage: e.message });
    }
    // Phụ huynh alerts: overdue homework + tuition due (08:00 ICT)
    try {
      parentNotifySweepCron.start();
    } catch (e) {
      logger.error('startup', 'ParentNotifySweep cron failed to start', { errorMessage: e.message });
    }
    // Retry Speaking answers whose AI grading failed at submit (overload)
    try {
      speakingGradeQueueCron.start();
    } catch (e) {
      logger.error('startup', 'SpeakingGradeQueue cron failed to start', { errorMessage: e.message });
    }
    // Delete proctoring screenshots older than 30 days
    try {
      proctorShotCleanupCron.start();
    } catch (e) {
      logger.error('startup', 'ProctorShotCleanup cron failed to start', { errorMessage: e.message });
    }
    // Delete Speaking practice recordings older than 3 months
    try {
      speakingRecordingCleanupCron.start();
    } catch (e) {
      logger.error('startup', 'SpeakingRecordingCleanup cron failed to start', { errorMessage: e.message });
    }
    // 🔔 Web Push reminders (phiên từ vựng, lộ trình tối) — no-op without VAPID keys
    try {
      pushRemindersCron.start();
    } catch (e) {
      logger.error('startup', 'PushReminders cron failed to start', { errorMessage: e.message });
    }
    // 📊 Báo cáo tuần — Sunday 19:00 VN: students (Hộp thư + push) + parents
    try {
      weeklyReportCron.start();
    } catch (e) {
      logger.error('startup', 'WeeklyReport cron failed to start', { errorMessage: e.message });
    }
  })
  .catch(err => logger.error('startup', 'MongoDB initial connection failed', { errorMessage: err.message }));

const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => logger.startup(`Server running on port ${PORT}`));

// ── Graceful shutdown (Phase 11) ────────────────────────────────
// Render sends SIGTERM on every deploy, restart, and manual scale event —
// without this, in-flight requests get dropped mid-response instead of
// completing, and the Mongo connection/cron timer are torn down abruptly
// rather than cleanly.
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return; // ignore a second signal while already shutting down
  shuttingDown = true;
  logger.shutdown(`Received ${signal}, shutting down gracefully...`);

  tuitionCron.stop();
  attemptTimeoutSweepCron.stop();
  writingAutoGradeCron.stop();
  classAttendanceSweepCron.stop();
  assignmentSweepCron.stop();
  parentNotifySweepCron.stop();
  speakingGradeQueueCron.stop();
  courseWritingAutoGradeCron.stop();
  proctorShotCleanupCron.stop();
  speakingRecordingCleanupCron.stop();
  pushRemindersCron.stop();
  weeklyReportCron.stop();

  server.close(async () => {
    logger.shutdown('HTTP server closed (no longer accepting new connections)');
    try {
      await mongoose.connection.close(false);
      logger.shutdown('MongoDB connection closed');
    } catch (e) {
      logger.error('shutdown', 'Error closing MongoDB connection', { errorMessage: e.message });
    }
    process.exit(0);
  });

  // Safety net — if something hangs (a stuck connection, a slow in-flight
  // request), don't let the process hang forever; force-exit after a
  // grace period. .unref() so this timer itself never keeps the process
  // alive if shutdown completes normally first.
  setTimeout(() => {
    logger.error('shutdown', 'Graceful shutdown timed out — forcing exit');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
