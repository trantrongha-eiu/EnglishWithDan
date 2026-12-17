import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../utils/api';
import { useToast } from '../contexts/ToastContext';
import { buildPrintTestPrompt, COURSE_TITLE } from '../data/printTestPrompt';

// "🖨️ Prompt soạn đề in" on admin Khoá học: pick the lesson's exercises, copy
// one prompt with their passages / transcripts / questions / keys and paste it
// into ChatGPT / Gemini / Claude to get a NEW similar test to print on paper.
// Admin + teacher (the pages and GET /admin/wt1/* are teacherOnly). Opened
// from Khoá học (/wt1-course) and Bài thi Mindset (/mindset-exams).
export default function PrintTestPromptModal({ lessonCode, courseCode, onClose }) {
  const toast = useToast();
  const [lesson, setLesson] = useState(null);
  const [exercises, setExercises] = useState(null);
  const [picked, setPicked] = useState({});
  const [note, setNote] = useState('');
  const [showPrompt, setShowPrompt] = useState(false);

  useEffect(() => {
    let dead = false;
    const code = encodeURIComponent(lessonCode);
    Promise.all([apiFetch(`/admin/wt1/lessons/${code}`), apiFetch(`/admin/wt1/exercises?lesson=${code}&full=1`)])
      .then(([l, d]) => {
        if (dead) return;
        setLesson(l.lesson);
        const rows = d.exercises || [];
        setExercises(rows);
        setPicked(Object.fromEntries(rows.map((e) => [e.code, e.published !== false])));
      })
      .catch((e) => { if (!dead) { toast(e.message, 'error'); setLesson({ code: lessonCode }); setExercises([]); } });
    return () => { dead = true; };
  }, [lessonCode, toast]);
  const courseTitle = COURSE_TITLE[courseCode] || courseCode || '';

  const chosen = useMemo(() => (exercises || []).filter((e) => picked[e.code]), [exercises, picked]);
  const prompt = useMemo(
    () => buildPrintTestPrompt({ courseTitle, lesson, exercises: chosen, note }),
    [courseTitle, lesson, chosen, note],
  );
  const allOn = exercises?.length > 0 && chosen.length === exercises.length;

  async function copy() {
    if (!chosen.length) { toast('Chọn ít nhất 1 bài tập', 'error'); return; }
    try {
      await navigator.clipboard.writeText(prompt);
      toast(`Đã copy prompt (${chosen.length} bài) — dán vào ChatGPT / Gemini / Claude`, 'success');
    } catch {
      toast('Trình duyệt chặn copy — hãy bôi đen phần prompt bên dưới để copy tay', 'error');
      setShowPrompt(true);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 760 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">🖨️ Prompt soạn đề in — {lesson?.title || lessonCode}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        <div style={{ padding: '16px 22px', display: 'flex', flexDirection: 'column', gap: 12, maxHeight: '80vh', overflowY: 'auto' }}>
          <div style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.5 }}>
            Prompt chứa nguyên đề trên web (bài đọc, transcript nghe, câu hỏi, đáp án, giải thích) và yêu cầu AI soạn một đề <b>mới, tương tự</b>:
            cùng cấu trúc, số câu, trình độ, điểm ngữ pháp/từ vựng nhưng nội dung khác. AI trả về đề cho học sinh, script nghe và đáp án cho giáo viên để dán vào Word in ra.
          </div>

          {exercises === null || !lesson ? (
            <div style={{ color: 'var(--text2)' }}>Đang tải bài tập…</div>
          ) : exercises.length === 0 ? (
            <div style={{ color: 'var(--text2)' }}>Buổi này chưa có bài tập.</div>
          ) : (
            <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px' }}>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, fontWeight: 700, padding: '4px 0' }}>
                <input type="checkbox" checked={allOn}
                  onChange={() => setPicked(Object.fromEntries(exercises.map((e) => [e.code, !allOn])))} />
                Chọn tất cả ({chosen.length}/{exercises.length})
              </label>
              {exercises.map((e) => (
                <label key={e.code} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, padding: '3px 0' }}>
                  <input type="checkbox" checked={!!picked[e.code]} onChange={() => setPicked((p) => ({ ...p, [e.code]: !p[e.code] }))} />
                  <span style={{ fontFamily: 'monospace', fontSize: 11.5, color: 'var(--text3)', minWidth: 120 }}>{e.code}</span>
                  <span>{e.title || e.titleEn}</span>
                  {e.published === false && <span className="badge badge-gray">Ẩn</span>}
                </label>
              ))}
            </div>
          )}

          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label" htmlFor="ptp-note">Yêu cầu thêm cho AI (không bắt buộc)</label>
            <textarea id="ptp-note" className="form-input" rows={2} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder="VD: đề làm trong 45 phút; chủ đề du lịch; giảm còn 5 câu mỗi bài…" />
          </div>

          <div className="row-actions" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button className="btn btn-ghost btn-sm" onClick={() => setShowPrompt((s) => !s)} disabled={!chosen.length}>
              👁 {showPrompt ? 'Ẩn prompt' : 'Xem prompt'}
            </button>
            <button className="btn btn-primary btn-sm" onClick={copy} disabled={!chosen.length}>📋 Copy prompt</button>
          </div>

          {showPrompt && chosen.length > 0 && (
            <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12.5, lineHeight: 1.55, maxHeight: '45vh', overflow: 'auto', margin: 0, fontFamily: 'var(--mono)', userSelect: 'text', border: '1px solid var(--border)', borderRadius: 8, padding: 10 }}>
              {prompt}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
