// 🎤 One try of a Mindset test's Speaking part, as the student sees it
// (backend courseExamSpeakingService.attemptView({ student: true })): what
// stage it is at, in plain words. The AI grade is HELD until a teacher
// confirms it (SpeakingAttempt.awaitingTeacher), so a held try shows no band.
// Used by the exam page card (MindsetExam.jsx) and the Speaking page's
// "đã nộp" screen (speaking/engine.js).
//   tone: done | wait | teacher | bad

export const CRIT_LABELS = { fluency: 'Fluency', vocabulary: 'Vocabulary', grammar: 'Grammar', pronunciation: 'Pronunciation' };

export function tryStatus(a) {
  if (a.review || a.teacherBand != null) {
    const b = a.review ? a.review.band : a.teacherBand;
    return { tone: 'done', label: b != null ? `✅ Band ${b} · giáo viên đã duyệt` : '✅ Giáo viên đã nhận xét' };
  }
  if (a.status === 'pending') return { tone: 'wait', label: a.queued ? '⏳ AI đang bận — sẽ chấm sau' : '⏳ AI đang chấm' };
  if (a.held) return { tone: 'teacher', label: a.status === 'error' ? '🧑‍🏫 Chờ giáo viên nghe & chấm' : '🧑‍🏫 Chờ giáo viên duyệt điểm' };
  if (a.band != null) return { tone: 'done', label: `Band ${a.band} (AI)` };
  return { tone: 'bad', label: '⚠️ Chưa chấm được' };
}

// "Fluency 5.5 · Vocabulary 5 · …" — the teacher's criteria, else the AI's
export function critLine(a) {
  const sc = (a.review && a.review.scores) || a.scores || null;
  if (!sc) return '';
  return Object.keys(CRIT_LABELS).filter((k) => sc[k] != null).map((k) => `${CRIT_LABELS[k]} ${sc[k]}`).join(' · ');
}

export const fmtSec = (n) => (n >= 60 && n % 60 === 0 ? `${n / 60}′` : n > 60 ? `${Math.floor(n / 60)}′${n % 60}″` : `${n}″`);
