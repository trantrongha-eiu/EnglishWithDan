import { useState } from 'react';
import { apiFetch } from '../../utils/api';
import { BANDS, DAY_SHORT, fmtDM, vnToday } from '../../utils/roadmap';

// 🎯 Mục tiêu & thời gian rảnh — the goal fields on User (PUT /api/goals,
// goalService validates). Moved here from Hồ sơ › Mục tiêu (2026-12-08).
// 2026-12-12: the plan must fit — an exam date already passed has to be
// changed or cleared, and "phút mỗi tuần" may not exceed days × session
// (one-click fixes offered); the timetable is built from exactly this.

const SLOW = { timeout: 90000 };
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const text = (v) => (v == null ? '' : String(v));
const MAX_SESSION = 240;
const roundUp5 = (n) => Math.ceil(n / 5) * 5;

function fromGoal(g = {}) {
  return {
    current: text(g.currentBand), target: text(g.targetBand), exam: g.examDate ? String(g.examDate).slice(0, 10) : '',
    weekly: text(g.weeklyStudyMinutes), session: text(g.preferredSessionMinutes), days: g.studyDays || [],
  };
}

// A band set elsewhere can be outside 4.0–7.5 (Hồ sơ › Chỉnh sửa goes to 9.0)
function BandSelect({ id, value, empty, onChange }) {
  const known = !value || BANDS.some((b) => String(b) === value);
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {BANDS.map((b) => <option key={b} value={String(b)}>{b.toFixed(1)}</option>)}
      {!known && <option value={value}>{Number(value).toFixed(1)} (đặt ở Hồ sơ)</option>}
    </select>
  );
}

export default function GoalForm({ goal, submitLabel = 'Lưu mục tiêu', onSaved }) {
  const [form, setForm] = useState(() => fromGoal(goal));
  const [msg, setMsg] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const toggleDay = (d) => set({ days: form.days.includes(d) ? form.days.filter((x) => x !== d) : [...form.days, d] });

  const session = parseInt(form.session, 10) || 0;
  const weekly = parseInt(form.weekly, 10) || 0;
  const fits = form.days.length * session;
  const today = vnToday();
  const examPast = !!form.exam && form.exam < today;
  const short = !!fits && weekly > fits; // wants more minutes than the days hold
  // the session that would hold the weekly minutes on the chosen days
  const needSession = short ? roundUp5(weekly / form.days.length) : 0;
  const bandsWrong = form.current && form.target && parseFloat(form.current) > parseFloat(form.target);

  async function save(e) {
    e.preventDefault();
    setMsg(null);
    if (!form.target) { setMsg({ cls: 'err', text: 'Hãy chọn band mục tiêu.' }); return; }
    if (bandsWrong) { setMsg({ cls: 'err', text: 'Trình độ hiện tại không được cao hơn band mục tiêu.' }); return; }
    if (examPast) { setMsg({ cls: 'err', text: 'Ngày thi đã qua — chọn ngày thi mới hoặc bấm "Xoá ngày thi".' }); return; }
    if (!form.days.length) { setMsg({ cls: 'err', text: 'Hãy chọn ít nhất 1 ngày học trong tuần.' }); return; }
    if (!session) { setMsg({ cls: 'err', text: 'Hãy nhập số phút mỗi buổi.' }); return; }
    if (session < 15 || session > MAX_SESSION) { setMsg({ cls: 'err', text: `Mỗi buổi từ 15 đến ${MAX_SESSION} phút.` }); return; }
    if (short) { setMsg({ cls: 'err', text: 'Thời gian mỗi tuần chưa khớp với ngày rảnh — chọn một cách sửa ở trên.' }); return; }
    setSaving(true);
    try {
      const data = await apiFetch('/goals', {
        ...SLOW,
        method: 'PUT',
        body: JSON.stringify({
          currentBand: form.current ? parseFloat(form.current) : null,
          targetBand: parseFloat(form.target),
          examDate: form.exam || null,
          // empty = every study day, full session
          weeklyStudyMinutes: weekly || fits,
          preferredSessionMinutes: session,
          studyDays: form.days,
        }),
      });
      setMsg({ cls: 'ok', text: 'Đã lưu!' });
      onSaved?.(data.goal || {});
    } catch (err) {
      setMsg({ cls: 'err', text: err.message || 'Không lưu được mục tiêu.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="rm-goal-form" onSubmit={save} noValidate>
      <div className="rm-fields">
        <label className="rm-field">
          <span>Band mục tiêu *</span>
          <BandSelect id="rm-target" value={form.target} empty="— Chọn —" onChange={(v) => set({ target: v })} />
        </label>
        <label className="rm-field">
          <span>Trình độ hiện tại (tự đánh giá)</span>
          <BandSelect id="rm-current" value={form.current} empty="Chưa rõ" onChange={(v) => set({ current: v })} />
        </label>
        <label className="rm-field">
          <span>Ngày thi</span>
          <input id="rm-exam" type="date" min={today} value={form.exam} aria-invalid={examPast || undefined}
            className={examPast ? 'is-bad' : undefined} onChange={(e) => set({ exam: e.target.value })} />
          {examPast && (
            <small className="rm-field-warn">
              Ngày thi {fmtDM(form.exam)} đã qua — chọn ngày mới hoặc{' '}
              <button type="button" className="rm-link" onClick={() => set({ exam: '' })}>Xoá ngày thi</button>
            </small>
          )}
        </label>
        <label className="rm-field">
          <span>Số phút mỗi buổi *</span>
          <input id="rm-session" type="number" min="15" max="240" step="5" placeholder="vd: 60"
            value={form.session} onChange={(e) => set({ session: e.target.value })} />
        </label>
        <label className="rm-field">
          <span>Tổng phút mỗi tuần (không bắt buộc)</span>
          <input id="rm-weekly" type="number" min="15" step="15" placeholder={fits ? `${fits} (mặc định)` : 'vd: 300'}
            value={form.weekly} onChange={(e) => set({ weekly: e.target.value })} />
        </label>
      </div>
      <div className="rm-field">
        <span>Ngày rảnh trong tuần *</span>
        <div className="rm-days" role="group" aria-label="Ngày học">
          {DAYS.map((d) => (
            <button type="button" key={d} data-day={d} aria-pressed={form.days.includes(d)}
              className={`rm-day-chip${form.days.includes(d) ? ' is-on' : ''}`} onClick={() => toggleDay(d)}>{DAY_SHORT[d]}</button>
          ))}
        </div>
      </div>
      {!!fits && !short && (
        <p className="rm-hint">
          {form.days.length} ngày × {session} phút = {fits} phút/tuần
          {weekly && weekly < fits ? ` · học ${weekly} phút/tuần, chia đều các ngày.` : '.'}
        </p>
      )}
      {short && (
        <div className="rm-hint is-warn rm-fit" role="alert">
          <span>
            {form.days.length} ngày × {session} phút chỉ được <b>{fits} phút/tuần</b>, chưa đủ <b>{weekly} phút</b> bạn muốn học. Chọn một cách:
          </span>
          <span className="rm-fit-actions">
            {needSession <= MAX_SESSION && (
              <button type="button" className="rm-btn" onClick={() => set({ session: String(needSession) })}>Tăng lên {needSession} phút/buổi</button>
            )}
            <button type="button" className="rm-btn" onClick={() => set({ weekly: String(fits) })}>Học {fits} phút/tuần</button>
            {form.days.length < 7 && <span className="rm-muted">hoặc chọn thêm ngày rảnh</span>}
          </span>
        </div>
      )}
      <div className="rm-form-actions">
        <button className="rm-btn rm-btn-primary" type="submit" disabled={saving}>
          {saving ? 'Đang lưu…' : submitLabel}
        </button>
        {msg && <span className={`rm-msg is-${msg.cls}`} role="status">{msg.text}</span>}
      </div>
    </form>
  );
}
