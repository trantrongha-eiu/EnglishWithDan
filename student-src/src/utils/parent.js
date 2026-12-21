// Phụ huynh page (/app/parent.html, shown as /parent.html): pure helpers,
// same rules as the old js/parent.js. Dates are shown in VN time.

const VN = 'Asia/Ho_Chi_Minh';

export function fmtDate(d) {
  if (!d) return '';
  return new Date(d).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: VN });
}
export function fmtShort(d) {
  if (!d) return '';
  return new Date(d).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', timeZone: VN });
}
export function fmtDay(d) {
  return new Date(d).toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: VN });
}
export function fmtWhen(d) {
  return new Date(d).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', timeZone: VN });
}
export const fmtVND = (n) => Number(n || 0).toLocaleString('vi-VN') + ' ₫';
export const band = (n) => (n == null ? '–' : Number(n).toFixed(1));
export function initial(name) {
  const parts = String(name || '?').trim().split(/\s+/);
  return (parts[parts.length - 1] || '?').charAt(0).toUpperCase();
}

// Calendar-day difference in VN time: > 0 means d is in the future.
const dayKey = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: VN });
export function daysFromToday(d, now = new Date()) {
  const a = dayKey(now).split('-'), b = dayKey(d).split('-');
  return Math.round((Date.UTC(+b[0], b[1] - 1, +b[2]) - Date.UTC(+a[0], a[1] - 1, +a[2])) / 86400000);
}

export const STATUS = {
  active:    { cls: 'ph-status-ok',      icon: 'fa-circle-check',         text: 'Bình thường' },
  warning:   { cls: 'ph-status-warn',    icon: 'fa-triangle-exclamation', text: 'Cần chú ý' },
  failed:    { cls: 'ph-status-bad',     icon: 'fa-circle-xmark',         text: 'Nguy cơ không đạt khóa' },
  completed: { cls: 'ph-status-neutral', icon: 'fa-flag-checkered',       text: 'Đã hoàn thành khóa' },
  dropped:   { cls: 'ph-status-neutral', icon: 'fa-user-slash',           text: 'Đã nghỉ học' },
};

export const HW = {
  completed:   { cls: 'ph-status-ok',      text: 'Đã xong' },
  in_progress: { cls: 'ph-status-warn',    text: 'Đang làm' },
  not_started: { cls: 'ph-status-neutral', text: 'Chưa làm' },
  overdue:     { cls: 'ph-status-bad',     text: 'Quá hạn' },
};

export const MARK = {
  present: { cls: 'ph-sess-present', letter: '✓', text: 'Có mặt' },
  late:    { cls: 'ph-sess-late',    letter: 'T', text: 'Đi trễ' },
  absent:  { cls: 'ph-sess-absent',  letter: 'V', text: 'Vắng không phép' },
  excused: { cls: 'ph-sess-excused', letter: 'P', text: 'Vắng có phép' },
};

// Each alert kind jumps to the section it is about
export const NOTIF_KIND = {
  absence:          { cls: 'ph-notif-absence',  icon: 'fa-user-xmark', target: 'phClasses' },
  homework_overdue: { cls: 'ph-notif-homework', icon: 'fa-list-check', target: 'phHomework' },
  tuition_due:      { cls: 'ph-notif-tuition',  icon: 'fa-receipt',    target: 'phTuition' },
  tuition_reminder: { cls: 'ph-notif-tuition',  icon: 'fa-receipt',    target: 'phTuition' },
  weekly_report:    { cls: 'ph-notif-weekly',   icon: 'fa-chart-line', target: 'phScores' },
};

export function groupHomework(list) {
  const t = (x) => (x.deadline ? new Date(x.deadline).getTime() : Infinity);
  const byDeadline = (x, y) => t(x) - t(y);
  return {
    missed: list.filter((a) => a.status === 'overdue').sort(byDeadline),
    todo: list.filter((a) => a.status === 'not_started' || a.status === 'in_progress').sort(byDeadline),
    done: list.filter((a) => a.status === 'completed').sort((x, y) => byDeadline(y, x)),
  };
}

// The attendance card's totals over every class, and its footer line
export function attendanceTotals(classes) {
  const sum = (k) => classes.reduce((n, c) => n + (c[k] || 0), 0);
  const held = sum('heldSessions'), absent = sum('absentTotal'), late = sum('lateCount');
  const over = classes.some((c) => c.attendanceLevel === 'fail');
  const near = classes.some((c) => c.attendanceLevel === 'warn');
  const foot = over ? { tone: 'bad', icon: 'fa-circle-xmark', text: 'Số buổi nghỉ đã vượt giới hạn cho phép' }
    : near ? { tone: 'warn', icon: 'fa-triangle-exclamation', text: 'Số buổi nghỉ sắp chạm giới hạn cho phép' }
      : absent === 0 && late === 0 ? { tone: 'ok', icon: 'fa-circle-check', text: 'Con đi học đầy đủ, đúng giờ' }
        : { tone: 'ok', icon: 'fa-circle-check', text: 'Vẫn trong giới hạn nghỉ cho phép' };
  return { held, absent, late, excused: sum('absentExcused'), unexcused: sum('absentUnexcused'), foot };
}

export const SCORE_TABS = [
  ['mock', 'Thi thử'], ['reading', 'Reading'], ['listening', 'Listening'], ['writing', 'Writing'], ['speaking', 'Speaking'],
];

export function scoreLists(body) {
  return {
    mock: body.mockTests || [], reading: body.reading || [], listening: body.listening || [],
    writing: body.writing || [], speaking: body.speaking || [],
  };
}

// Open on the first tab that has something in it
export function firstScoreTab(data, current = 'mock') {
  if (data[current].length) return current;
  const full = SCORE_TABS.find(([k]) => data[k].length);
  return full ? full[0] : current;
}

const MONTHS = ['', 'Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6', 'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12'];
export function feeLabel(f) {
  return (f.feeType === 'monthly'
    ? 'Học phí ' + (MONTHS[f.month] || 'tháng ' + f.month).toLowerCase() + '/' + f.year
    : 'Học phí khóa ' + (f.courseName || '')) + (f.className ? ' — ' + f.className : '');
}
