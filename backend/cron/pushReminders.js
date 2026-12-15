const cron = require('node-cron');
const logger = require('../utils/logger');

// 🔔 Reminder notifications (Web Push, services/pushService.js) — only for
// students who switched notifications on, each at most once a day per slot
// (PushLog dedupe, so a restart or a late tick never sends twice):
//
//   📚 Phiên từ vựng N đã mở — at each session's opening time
//      (VocabDailySettings.sessionTimes, never before 07:00: a 04:00
//      session is announced at 07:00), only while it is actually owed
//      (the skill pages are locked for it: vocabDailyService.gateFor)
//   🗺️ Lộ trình tối — 19:30, today's roadmap blocks / class vocab still
//      not done (roadmapService.getToday)
//
// Ticks every 5 minutes; a slot stays open WINDOW_MIN minutes.
const EARLIEST = 7 * 60;
const EVENING = 19 * 60 + 30;
const WINDOW_MIN = 45;
const VN_OFFSET = 7 * 3600 * 1000;

const vnMinutes = (t) => { const d = new Date(t + VN_OFFSET); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const vnDate = (t) => new Date(t + VN_OFFSET).toISOString().slice(0, 10);
const inWindow = (nowMin, slot) => nowMin >= slot && nowMin < slot + WINDOW_MIN;

async function subscribedStudents() {
  const PushSubscription = require('../models/PushSubscription');
  const User = require('../models/User');
  const ids = await PushSubscription.distinct('userId');
  if (!ids.length) return [];
  return User.find({ _id: { $in: ids }, role: 'student', isBanned: { $ne: true } }).lean();
}

function eveningText(today) {
  const { CATEGORY_META } = require('../constants/roadmap');
  const todo = (today.blocks || []).filter((b) => b.status !== 'done');
  const fixed = (today.fixed || []).filter((f) => f.status !== 'done');
  const n = todo.length + fixed.length;
  if (!n) return null;
  const parts = todo.map((b) => `${CATEGORY_META[b.category]?.label || b.category} ${b.minutes}′`);
  if (fixed.length) parts.unshift('Từ vựng bắt buộc của lớp');
  return {
    title: `🗺️ Hôm nay còn ${n} buổi theo lộ trình`,
    body: `${parts.slice(0, 4).join(' · ')}${parts.length > 4 ? '…' : ''} — học nốt trước khi ngủ nhé!`,
    url: '/app/lo-trinh', tag: 'roadmap',
  };
}

let running = false;
async function runReminders(now = Date.now()) {
  const push = require('../services/pushService');
  if (!push.enabled() || running) return { skipped: true };
  running = true;
  const out = { vocab: 0, evening: 0 };
  try {
    const vocabDaily = require('../services/vocabDailyService');
    const nowMin = vnMinutes(now);
    const date = vnDate(now);
    const settings = await vocabDaily.getSettings();
    const vocabSlots = settings.sessionTimes.map((t, i) => {
      const [h, m] = t.split(':').map(Number);
      return { n: i + 1, slot: Math.max(EARLIEST, h * 60 + m) };
    }).filter((s) => inWindow(nowMin, s.slot));
    const evening = inWindow(nowMin, EVENING);
    if (!vocabSlots.length && !evening) return out;

    const students = await subscribedStudents();
    for (const user of students) {
      try {
        if (vocabSlots.length && settings.gateEnabled) {
          const gate = await vocabDaily.gateFor(user, now);
          const owed = gate.locked ? gate.completed + 1 : null;
          const slot = vocabSlots.find((s) => s.n === owed);
          if (slot) {
            const r = await push.sendToUsers([user._id], {
              title: `📚 Phiên từ vựng ${slot.n} hôm nay đã mở`,
              body: `Học xong ${gate.completed + 1}/${gate.need} phiên để mở lại các bài Reading, Listening, Writing, Speaking.`,
              url: '/app/vocab-daily?go=1', tag: 'vocab-daily',
            }, { kind: 'reminders', dedupeKey: `vocab:${date}:${slot.n}`, now });
            out.vocab += r.users || 0;
          }
        }
        if (evening) {
          const today = await require('../services/roadmapService').getToday(user);
          const msg = today.setupDone ? eveningText(today) : null;
          if (msg) {
            const r = await push.sendToUsers([user._id], msg, { kind: 'reminders', dedupeKey: `evening:${date}`, now });
            out.evening += r.users || 0;
          }
        }
      } catch (err) {
        logger.error('cron', 'PushReminders: one student failed', { userId: String(user._id), errorMessage: err.message });
      }
    }
    if (out.vocab || out.evening) logger.info('cron', 'PushReminders sent', out);
    return out;
  } finally {
    running = false;
  }
}

let task = null;
function start() {
  task = cron.schedule('*/5 * * * *', () => {
    runReminders().catch((err) => logger.error('cron', 'PushReminders tick failed', { errorMessage: err.message }));
  }, { timezone: 'Asia/Ho_Chi_Minh' });
  logger.startup('PushReminders cron scheduled (every 5 minutes)');
}
function stop() { if (task) task.stop(); }

module.exports = { start, stop, runReminders, eveningText };
