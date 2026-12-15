const cron = require('node-cron');
const logger = require('../utils/logger');

// 📊 Báo cáo tuần — Sunday 19:00 (VN): every student in a running class or
// who practised this week gets the week's summary in Hộp thư (+ push), and
// their linked parents on the parent page (+ email). services/weeklyReportService.js.
// Re-running the same week sends nothing twice.
let task = null;
let running = false;

async function run() {
  if (running) return;
  running = true;
  try {
    const out = await require('../services/weeklyReportService').runWeek();
    logger.info('cron', 'WeeklyReport sent', out);
  } catch (err) {
    logger.error('cron', 'WeeklyReport failed', { errorMessage: err.message });
  } finally {
    running = false;
  }
}

function start() {
  task = cron.schedule('0 19 * * 0', run, { timezone: 'Asia/Ho_Chi_Minh' });
  logger.startup('WeeklyReport cron scheduled (Sunday 19:00)');
}
function stop() { if (task) task.stop(); }

module.exports = { start, stop, run };
