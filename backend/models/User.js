const mongoose = require('mongoose');

const SavedVocabSchema = new mongoose.Schema({
  word:    { type: String, required: true },
  meaning: { type: String, default: '' },
  example: { type: String, default: '' },
  savedAt: { type: Date, default: Date.now }
}, { _id: false });

const UserSchema = new mongoose.Schema({
  username:   { type: String, required: true, unique: true },
  email:      { type: String, required: true, unique: true },
  // select:false — schema-level defense-in-depth so a future query that
  // forgets manual `.select('-password')` doesn't leak the bcrypt hash;
  // the 2 call sites that legitimately need it (login, change-password)
  // explicitly opt back in via `.select('+password')`.
  password:   { type: String, default: '', select: false }, // empty for social-only accounts
  firstName:  { type: String, default: '' },
  lastName:   { type: String, default: '' },
  bio:        { type: String, default: '' },
  avatar:     { type: String, default: '' }, // URL ảnh đại diện
  role: {
    type: String,
    // 'guest' = a no-login Entrance Test taker (name + phone only, see
    // services/entranceGuestService.js). middleware/auth.js confines a guest
    // token to the Entrance Test APIs; every `role: 'student'` count/list
    // skips guests on its own.
    // 'parent' = phụ huynh: read-only view of their linked children
    // (models/ParentLink.js). Created only by a teacher/admin
    // (routes/admin/parents.js); middleware/auth.js confines a parent token
    // to /api/parent/* + the session basics, same idea as a guest.
    enum: ['student', 'teacher', 'admin', 'guest', 'parent'],
    default: 'student'
  },
  // Guest Entrance Test takers only — the contact number they typed in.
  phone: { type: String, default: '' },
  isBanned:       { type: Boolean, default: false },
  banReason:      { type: String, default: '' },
  // BUG-023 — JWT session revocation. Compared against a token's `iat`
  // claim in middleware/auth.js: any token issued strictly before this
  // timestamp is rejected even though it's still cryptographically valid
  // and unexpired. null (the default) means "nothing has ever revoked
  // this user's tokens" — every existing token stays valid, so this is
  // fully backward-compatible with every session issued before this field
  // existed. Set on logout, password change, and password reset — all
  // sessions/devices at once (no per-device session tracking exists in
  // this app), matching how a password change already invalidates
  // sessions everywhere in most real-world apps.
  tokenValidAfter: { type: Date, default: null },
  // Students may be signed in on at most one PC and one mobile at a time —
  // one slot per device type, newest login wins (utils/deviceSession.js).
  activeSessions: {
    // sids = every tab/browser signed in on that one device; deviceId = the
    // browser id the login page sends (see utils/deviceSession.js).
    desktop: { sid: String, sids: [String], deviceId: String, at: Date, ua: String, ip: String },
    mobile:  { sid: String, sids: [String], deviceId: String, at: Date, ua: String, ip: String },
  },
  // Staff/parent logins that were logged out (sid + when the token would have
  // expired anyway) — they have no device limit, so logout ends just that
  // one session instead of every device (utils/deviceSession.js).
  revokedSessions: [{ _id: false, sid: String, exp: Date }],
  // Set when staff hand out a temporary password (parent accounts — see
  // routes/admin/parents.js); cleared by the account's own password change.
  // parent.html blocks everything else behind a change-password form while
  // it's true.
  mustChangePassword: { type: Boolean, default: false },
  // Test Simulation mode (Reading/Listening/Writing — see
  // backend/services/examSimulationService.js): set to now+5min the moment
  // a simulation run is disqualified for 5+ proctor violations. Global
  // across all 3 skills by design (not per-skill) — a student who gets
  // disqualified in one skill can't just immediately start a Simulation in
  // a different one. Checked server-side at the top of every simulation
  // "start" call, so it can't be bypassed by refresh, logout/login, or
  // calling the start API directly.
  simulationCooldownUntil: { type: Date, default: null },
  // Same idea as simulationCooldownUntil above, but for the IELTS Entrance
  // Test (backend/services/entranceTestService.js) — kept as its own field
  // rather than sharing simulationCooldownUntil so a disqualified Entrance
  // Test attempt doesn't also lock the student out of ordinary Reading/
  // Listening/Writing Simulation practice, and vice versa.
  entranceTestCooldownUntil: { type: Date, default: null },
  // Social auth
  googleId:       { type: String, default: '' },
  facebookId:     { type: String, default: '' },
  authProvider:   { type: String, enum: ['local', 'google', 'facebook'], default: 'local' },
  // Profile customization
  studyMotto:   { type: String, default: '', maxlength: 80 },
  targetBand:   { type: Number, default: null, min: 4, max: 9 },
  // Study planner (lightweight — see docs/PRODUCT_FEATURE_AUDIT.md): a
  // self-set exam date, purely informational. No scheduling/reminders are
  // derived from it beyond the client-side "days remaining" banner.
  targetExamDate: { type: Date, default: null },
  // ── IELTS Goal + Study Plan (Priority 2B) ──────────────────────────────
  // Reuses targetBand/targetExamDate above rather than duplicating them —
  // goalService.js is the single place that reads/writes all of these.
  // currentBand is deliberately separate from targetBand's schema bound
  // (4-9): the Goal feature enforces a stricter 4.0-7.5 product-scope cap
  // at the application layer (goalService), not here, so this field's DB-
  // level bound stays the same permissive range targetBand already uses.
  currentBand: { type: Number, default: null, min: 4, max: 9 },
  // Distinguishes a student's own self-report from a number the system
  // could derive from practice history — never silently treated the same
  // way. Null until currentBand is ever set. See goalService.getGoal() /
  // getEstimatedPerformance() for how "self_assessed" vs "estimated" stay
  // visibly separate signals, never merged into one silently-authoritative
  // number.
  currentBandSource: { type: String, enum: ['self_assessed', 'estimated', null], default: null },
  weeklyStudyMinutes: { type: Number, default: null, min: 1 },
  // 3-letter weekday codes the student can realistically study on.
  studyDays: { type: [{ type: String, enum: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] }], default: [] },
  preferredSessionMinutes: { type: Number, default: null, min: 5, max: 240 },
  // Gemini-generated personalised roadmap text, cached to avoid re-calling AI
  // on every page load. aiStudyPlanKey is a simple fingerprint of the goal
  // params (targetBand|currentBand|examDate|weeklyStudyMinutes) used to
  // detect staleness — if the key changes (student edits goal), the next
  // /api/goals/ai-plan call regenerates from scratch.
  aiStudyPlan: { type: String, default: null },
  aiStudyPlanKey: { type: String, default: null },
  aiStudyPlanGeneratedAt: { type: Date, default: null },
  // Free-text class label ("6", "6.5", ...) assigned by admin/teacher —
  // scopes which Vocabulary Lessons a student sees (see
  // vocabularyLessonService.listPublicLessons). Empty = unassigned; an
  // unassigned student still sees every lesson (both class-scoped and
  // unscoped) so nobody is locked out before admin gets around to
  // assigning classes to existing students.
  className:    { type: String, default: '', trim: true, maxlength: 40 },
  // Cumulative count of admin "study reminder" pokes (missing vocab
  // practice / incomplete homework) — see routes/admin/users.js's
  // POST /:id/remind. Once this reaches 3, nav.js shows a persistent
  // warning banner on every page the student visits until an admin resets
  // it back to 0 (POST /:id/reset-reminders).
  studyReminderCount: { type: Number, default: 0 },
  // "Bỏ qua" bought with 🔥 (services/studyReminderService.js):
  // studyReminderSkippedAt = studyReminderCount when the student last paid —
  // the banner stays hidden until the count goes past it (a new reminder);
  // studyReminderSkips = how many times they paid, which sets the next price
  // and is never reset.
  studyReminderSkippedAt: { type: Number, default: 0 },
  studyReminderSkips:     { type: Number, default: 0 },
  // Same pattern as studyReminderCount above, but for tuition-payment nudges
  // — bumped by tuitionService.sendReminder/sendBulkReminders and
  // cron/tuitionReminder.js's daily auto-remind (previously none of the 3
  // tracked anything, unlike the study-reminder mechanism they were meant to
  // mirror per docs/ADMIN_PANEL_AUDIT.md #1). Auto-resets to 0 the moment the
  // student has no unpaid fees left (tuitionService.updateFee/deleteFee) —
  // unlike study reminders, "caught up" here has an unambiguous signal, so
  // no manual admin reset endpoint is needed.
  tuitionReminderCount: { type: Number, default: 0 },
  // Stats & gamification
  learningStreak:       { type: Number, default: 0 },
  // Highest learningStreak ever reached — learningStreak itself resets to 0
  // on a gap, which would make a "streak" badge (see constants/badges.js)
  // flicker unearned again after any missed day. Kept in sync by the
  // pre('save') hook below instead of at every learningStreak mutation site
  // (updateStreak/useHammerToRestore/applyGiftStreak) so it can't drift out
  // of sync if a future call site is added and forgets to touch it.
  maxLearningStreak:    { type: Number, default: 0 },
  // IDs (constants/badges.js) of achievement badges this student has
  // already been notified about — the "already known" set
  // badgeService.checkAndAwardNewBadges() diffs the live-computed earned
  // set against, so a badge only ever pops up as "newly unlocked" once.
  // Badges themselves stay computed live (see badgeService.js's own
  // comment) — this is just a notification-dedup record, not a second
  // source of truth for whether a badge is earned.
  earnedBadgeIds:       [{ type: String }],
  // Lifetime badge counts that outlive the 90-day attempt TTL:
  // { cut: Date, counts: { reading, dictation, onlineSeconds, … },
  //   bands: { reading, listening, writing, speaking } } — rows created
  // before `cut` are already folded into `counts`. Written only by
  // badgeService.syncTally.
  badgeTally:           { type: mongoose.Schema.Types.Mixed, default: undefined },
  // Snapshot of learningStreak right before it got reset to 0 by resetIfStale()
  // — powers the "you just lost a streak" mascot state on the dashboard.
  // Cleared back to 0 as soon as the student studies again (updateStreak()).
  previousStreak:       { type: Number, default: 0 },
  lastActivityDate:     { type: Date, default: null },
  // Timestamp of the most recent real vocab-practice batch (see
  // vocabBookService.completePractice) — unlike lastActivityDate above,
  // this is vocab-only (not also bumped by Reading/Listening tests), so
  // nav.js can nudge a student who's fallen behind specifically on vocab
  // even if their overall streak looks fine.
  lastVocabStudyDate:   { type: Date, default: null },
  // VN-day timestamp of the most recent streak-to-0 reset (whichever of
  // resetIfStale()/updateStreak() detected it first) — powers the 3-day
  // "búa Daniel" (streak-restore hammer) eligibility window.
  streakLostAt:         { type: Date, default: null },
  // Búa Daniel inventory — earned by clearing a Paraphrase Unit at >=90%
  // accuracy (see vocabBookService.completePractice), spent via
  // useHammerToRestore() to undo a streak loss within 3 days.
  streakHammers:        { type: Number, default: 0 },
  // Paraphrase VocabUnits already rewarded with a hammer — each unit only
  // ever grants one, no matter how many times it's re-cleared at >=90%.
  hammerAwardedUnits:   [{ type: mongoose.Schema.Types.ObjectId, ref: 'VocabUnit' }],
  // ── Cửa hàng lửa (constants/shop.js, services/shopService.js) ──────────
  // The "ví lửa": credited alongside learningStreak by applyStreakActivity()
  // (utils/streak.js) with the same amount, but spending it never touches
  // the streak. flameWalletGranted marks the one-time starting grant
  // (wallet topped up to the streak — shopService.seedWallet);
  // flameWalletSeeded is the older, capped launch gift it superseded.
  flameWallet:          { type: Number, default: 0 },
  flameWalletSeeded:    { type: Boolean, default: false },
  flameWalletGranted:   { type: Boolean, default: false },
  shopItems: {
    hopeHammer: { type: Number, default: 0 },
    iceShield:  { type: Number, default: 0 },
    cake:       { type: Number, default: 0 },
    towel:      { type: Number, default: 0 },
    cloak:      { type: Number, default: 0 },
    crown:      { type: Number, default: 0 },
    lens:       { type: Number, default: 0 },
    petTreat:   { type: Number, default: 0 },
    petGinseng: { type: Number, default: 0 },
    bTime:      { type: Number, default: 0 },
    bFifty:     { type: Number, default: 0 },
    bLife:      { type: Number, default: 0 },
  },
  // Búa Hi Vọng in play: the VN day it was used on (null = none pending),
  // and how many base 🔥 (before ×2) have been earned since. Settled the
  // next VN day by shopService.settleHopeHammer(); the outcome is kept in
  // hopeHammerLast so the shop can tell the student how it went.
  hopeHammerDay:        { type: Date, default: null },
  hopeHammerBase:       { type: Number, default: 0 },
  // The quota this bet must reach — fixed when the hammer is used (Shiba's
  // Cổ Vũ lowers it), so switching pets mid-day can't change it. 0 = HOPE_QUOTA.
  hopeHammerQuota:      { type: Number, default: 0 },
  hopeHammerLast:       {
    day: { type: Date, default: null },
    success: { type: Boolean, default: false },
    base: { type: Number, default: 0 },
    penalty: { type: Number, default: 0 },
  },
  crownUntil:           { type: Date, default: null },
  invisibleUntil:       { type: Date, default: null },
  cakedUntil:           { type: Date, default: null },
  cakedBy:              { type: String, default: '' },
  // Linh thú owned (constants/shop.js PETS ids) and the one out walking.
  pets:                 [{ type: String }],
  activePet:            { type: String, default: '' },
  // Up to 2 more linh thú walking with it (≤ 3 in all, shopService
  // MAX_WALKERS). Decoration only: skills, the 🎁 and study XP stay with
  // activePet (the leader); a 🍪 Bánh Thưởng can go to any of them.
  walkPets:             { type: [{ type: String }], default: undefined },
  // 🎀 Phụ kiện of every linh thú except the leader (whose is
  // equipped.petAcc): petId → cosmetic key. Each accessory is on one pet at
  // a time; a pet keeps its own when it takes / gives up the lead.
  petAccs:              { type: Map, of: String, default: undefined },
  // Kỹ năng linh thú (constants/shop.js PET_POWERS): the VN day the daily
  // 🎁 Quà linh thú was last opened, and the cakes the pet blocked today.
  petGiftDay:           { type: Date, default: null },
  petGuardDay:          { type: Date, default: null },
  petGuardUsed:         { type: Number, default: 0 },
  // Linh thú lên cấp (constants/shop.js PET_LEVEL_XP): XP per pet id —
  // kept when a pet is sold or given away, so buying it back resumes. The
  // walking pet earns it from studying (utils/petXp.js) and 🍪 Bánh Thưởng.
  // lastFlameGain: the base 🔥 the latest applyStreakActivity() call added
  // (before the Búa Hi Vọng ×2) — read back right after to credit that XP.
  petXp:                { type: Map, of: Number, default: undefined },
  lastFlameGain:        { type: Number, default: 0 },
  // 🎨 Đồ trang trí (constants/shop.js COSMETICS): owned keys, and the one
  // equipped per slot ('' = none).
  cosmetics:            [{ type: String }],
  equipped: {
    frame:  { type: String, default: '' },
    nameFx: { type: String, default: '' },
    title:  { type: String, default: '' },
    petAcc: { type: String, default: '' },
  },
  totalStudyMinutes:    { type: Number, default: 0 },
  // Password reset OTP
  resetOTP:           { type: String, default: '' },
  resetOTPExpires:    { type: Date, default: null },
  resetOTPAttempts:   { type: Number, default: 0 },
  // ── Email verification (anti trial-farming) ───────────────────────────
  // default:true is deliberate — every account that predates this field
  // (no `emailVerified` stored) hydrates as verified, so nothing changes
  // for existing users, and social logins (Google — email already proven)
  // stay verified too. Only local registration explicitly writes `false`
  // (authService.registerUser), and only when email delivery is actually
  // configured. utils/plan.js's isWithinTrial() denies the 24h trial while
  // this is `false`.
  emailVerified:        { type: Boolean, default: true },
  // sha256 of the raw token that was emailed (never the raw token itself);
  // select:false so it can't leak through an incidental query.
  emailVerifyTokenHash: { type: String, default: '', select: false },
  emailVerifyExpires:   { type: Date, default: null },
  // The trial clock's start point for accounts that go through the
  // verify-email flow: set once, at successful verification. null for
  // every pre-feature / social account, where isWithinTrial() falls back
  // to `createdAt` exactly as before.
  trialStartedAt:       { type: Date, default: null },
  // Successful logins (password / Google / email-verify sign-in), counted
  // from 2026-12-06. The "Show me around" tour auto-opens on a student's
  // first 3 logins (frontend/js/shared/onboarding-tour.js).
  loginCount:           { type: Number, default: 0 },
  // 🔔 Web Push kinds this user wants (services/pushService.js) — the
  // subscriptions themselves live in PushSubscription (one per device).
  pushPrefs: {
    reminders: { type: Boolean, default: true }, // phiên từ vựng, lộ trình tối
    messages:  { type: Boolean, default: true }, // tin mới trong Hộp thư
  },
  lastSeen:           { type: Date, default: null },
  // Subscription plan. Free-plan gating is a single rule now, computed live
  // from `createdAt` (see backend/utils/plan.js's hasFullAccess): full
  // access to everything for the first 24h, then a hard lock everywhere —
  // no more per-feature quotas (the old writingExam/writingPractice daily
  // counters this replaced are gone; --force re-deriving from createdAt
  // needs no migration since every doc already has one via {timestamps:true}).
  plan:           { type: String, enum: ['free', 'premium'], default: 'free' },
  planExpiresAt:  { type: Date, default: null },
  planStartedAt:  { type: Date, default: null },
  // ── Affiliate (services/affiliateService.js) ─────────────────────────
  // referralCode is created lazily the first time the user opens Hồ sơ →
  // Affiliate. referredBy is set once (register body `ref`, or the
  // /api/affiliate/claim call visit-tracker.js makes after a new account's
  // first login) and never changes — every later paid order earns the
  // referrer a commission.
  referralCode:   { type: String, default: undefined },
  referredBy:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  referredAt:     { type: Date, default: null },
  referralClicks: { type: Number, default: 0 },
  affiliateBank: {
    bankName:    { type: String, default: '' },
    bankAccount: { type: String, default: '' },
    accountName: { type: String, default: '' },
    // Bank-app QR the referrer uploads so the admin can scan-to-pay
    qrImageUrl:      { type: String, default: '' },
    qrImagePublicId: { type: String, default: '' },
  },
  savedVocab: [SavedVocabSchema]
}, { timestamps: true });

// Admin "new this week"/role-filtered stats query by role sorted by createdAt;
// online-users queries filter by lastSeen — both previously unindexed, forcing
// a full collection scan on the User model.
UserSchema.index({ role: 1, createdAt: -1 });
UserSchema.index({ lastSeen: 1 });
UserSchema.index({ referralCode: 1 }, { unique: true, sparse: true });
UserSchema.index({ referredBy: 1, referredAt: -1 });
// Leaderboard-time sweep for unsettled Búa Hi Vọng bets.
UserSchema.index({ hopeHammerDay: 1 });

// Trả về ngày theo giờ Việt Nam (UTC+7), lưu dưới dạng UTC midnight
function getVNDay(date) {
  const d = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

// Cập nhật streak khi user hoạt động. `bonus` is how much to add for today's
// activity — defaults to 1 (flat, e.g. adding a word). Same-day repeat calls
// are a no-op by default (unchanged from before), UNLESS `allowSameDayStack`
// is set — vocab practice, reading tests, and listening tests all pass an
// accuracy-derived amount (0..3, see services/streakBonusService.js) WITH
// allowSameDayStack:true, so several sessions in one day can each add their
// own bonus, up to the shared daily cap the caller (reserveDailyStreakBonus)
// already enforced before calling this. `lastActivityDate` always advances on
// a qualifying activity call even when bonus is 0, so a low-accuracy session
// still keeps the day-chain alive without growing it.
//
// NOT called by any activity-crediting service anymore (see git history) —
// mutating this in-memory then relying on a later `user.save()` let two
// activities finishing close together race: each loaded its own snapshot,
// computed its own new streak fields, and saved independently, so whichever
// save landed last in Mongo silently discarded the other's advance —
// including its lastActivityDate. That stale lastActivityDate then tripped
// resetIfStale()'s >=2-day check on a LATER visit even though the student
// had genuinely studied every day in between — the "chưa hết ngày mà bị mất
// streak" reports. utils/streak.js's applyStreakActivity() is the race-safe
// replacement (one atomic MongoDB update pipeline, no read-modify-write
// gap) and implements these exact same day-chain rules; this method is kept
// only as the plain-JS reference the day-math tests (tests/unit/models/
// User.test.js) exercise, and for callers that already hold an in-memory
// document they're about to save anyway with no concurrency exposure.
UserSchema.methods.updateStreak = function (bonus = 1, { allowSameDayStack = false } = {}) {
  // Studying again ends the "just lost a streak" mascot state immediately,
  // whether this continues a streak, restarts one, or is a same-day no-op.
  this.previousStreak = 0;
  const today = getVNDay(new Date());
  if (!this.lastActivityDate) {
    this.learningStreak = bonus;
    this.lastActivityDate = today;
    return;
  }
  const lastDay = getVNDay(new Date(this.lastActivityDate));
  const diff = Math.floor((today - lastDay) / (1000 * 60 * 60 * 24));
  if (diff === 0) {
    if (allowSameDayStack && bonus > 0) this.learningStreak += bonus;
    return; // same day — lastActivityDate already today, nothing else to do
  }
  if (diff === 1) {
    this.learningStreak += bonus;
  } else {
    // A real gap (>=2 days) — the previous streak just died. Snapshot it
    // (mirrors resetIfStale()) before restarting the chain with today's bonus.
    if (this.learningStreak > 0) {
      this.previousStreak = this.learningStreak;
      this.streakLostAt = today;
    }
    this.learningStreak = bonus;
  }
  this.lastActivityDate = today;
};

// Kiểm tra và reset streak nếu đã bỏ lỡ >= 2 ngày (dùng khi load trang)
// diff=1 = hôm qua có học, hôm nay chưa → giữ nguyên streak (vẫn còn cơ hội học hôm nay)
// diff>=2 = bỏ lỡ ít nhất 1 ngày hoàn toàn → mất streak, về 0, phải học lại hôm nay mới thành 1
UserSchema.methods.resetIfStale = function () {
  if (!this.lastActivityDate) return false;
  const today = getVNDay(new Date());
  const lastDay = getVNDay(new Date(this.lastActivityDate));
  const diff = Math.floor((today - lastDay) / (1000 * 60 * 60 * 24));
  if (diff >= 2) {
    if (this.learningStreak === 0) return false; // already reset, skip redundant save
    this.previousStreak = this.learningStreak;
    this.streakLostAt = today;
    this.learningStreak = 0;
    return true;
  }
  return false;
};

// Búa Daniel: khôi phục streak vừa mất, chỉ trong vòng 3 ngày kể từ lúc mất.
UserSchema.methods.canUseHammer = function () {
  if (this.streakHammers <= 0) return false;
  if (this.learningStreak !== 0 || this.previousStreak <= 0) return false;
  if (!this.streakLostAt) return false;
  const today = getVNDay(new Date());
  const lostDay = getVNDay(new Date(this.streakLostAt));
  const diff = Math.floor((today - lostDay) / (1000 * 60 * 60 * 24));
  return diff <= 3;
};

UserSchema.methods.useHammerToRestore = function () {
  if (!this.canUseHammer()) return false;
  this.learningStreak = this.previousStreak;
  this.previousStreak = 0;
  this.streakLostAt = null;
  this.streakHammers -= 1;
  // Re-anchor the day-chain to today — otherwise the next resetIfStale()/
  // getStats() call would still see the old stale lastActivityDate, decide
  // the (just-restored) streak is stale all over again, and immediately
  // re-zero it.
  this.lastActivityDate = getVNDay(new Date());
  return true;
};

// Admin compensation gift ("lửa") sent via inbox message — not tied to the
// hammer's 3-day restore window. If the streak is currently in the "just
// lost it" state (previousStreak snapshot present, learningStreak at 0),
// the gift restores that snapshot plus the bonus; otherwise it just adds
// on top of whatever streak the student already has. Re-anchors
// lastActivityDate to today for the same reason useHammerToRestore() does —
// otherwise resetIfStale() would immediately wipe the gifted days again.
UserSchema.methods.applyGiftStreak = function (days) {
  if (!days || days <= 0) return;
  // Gifted 🔥 also lands in the ví lửa (Cửa hàng lửa), like studied 🔥 does.
  this.flameWallet = (this.flameWallet || 0) + days;
  if (this.previousStreak > 0 && this.learningStreak === 0) {
    this.learningStreak = this.previousStreak + days;
    this.previousStreak = 0;
    this.streakLostAt = null;
  } else {
    this.learningStreak += days;
  }
  this.lastActivityDate = getVNDay(new Date());
};

// Mongoose 9 no longer passes a next() callback to pre-save hooks —
// synchronous middleware just returns (or throws) directly.
UserSchema.pre('save', function () {
  if (this.isModified('learningStreak') && this.learningStreak > this.maxLearningStreak) {
    this.maxLearningStreak = this.learningStreak;
  }
});

UserSchema.plugin(require('../utils/guardAgainstMassDelete'));

module.exports = mongoose.model('User', UserSchema);
