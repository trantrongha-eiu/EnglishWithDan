import { useRef, useState } from 'react';
import { entranceTest as ctl, SECTION_ICON } from './controller';

const STATUS_LABEL = { completed: 'Hoàn thành', disqualified: 'Huỷ do vi phạm', abandoned: 'Bỏ dở' };

function StructureTable({ structure }) {
  return (
    <table id="et-structure-table">
      {structure && (
        <tbody>
          {structure.sections.map((s) => (
            <tr key={s.key}>
              <td><i className={`fas ${SECTION_ICON[s.key]}`}></i> {s.label}</td>
              <td>{s.minutes} phút</td>
              <td>{s.questionCount} câu</td>
            </tr>
          ))}
          <tr className="et-total-row"><td>Tổng</td><td>{structure.totalMinutes} phút</td><td>—</td></tr>
        </tbody>
      )}
    </table>
  );
}

// Visitor (not logged in): name + phone first. Creates a guest session
// limited to this test (POST /entrance-test/guest).
function GuestForm() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const nameRef = useRef(null);
  const phoneRef = useRef(null);
  const hpRef = useRef(null);

  const submit = (ev) => {
    ev.preventDefault();
    setError('');
    const name = nameRef.current.value.replace(/\s+/g, ' ').trim();
    const phone = phoneRef.current.value.trim();
    if (name.length < 2) { setError('Vui lòng nhập họ và tên.'); nameRef.current.focus(); return; }
    if (!/^(\+?84|0)\d{9,10}$/.test(phone.replace(/[\s.\-()]/g, ''))) {
      setError('Số điện thoại không hợp lệ (VD: 0912 345 678).');
      phoneRef.current.focus();
      return;
    }
    setBusy(true);
    ctl.guestLogin(name, phone, hpRef.current ? hpRef.current.value : '')
      .catch((e) => setError((e && e.message) || 'Không đăng ký được, vui lòng thử lại.'))
      .then(() => setBusy(false));
  };

  return (
    <form id="et-guest-card" className="et-card et-guest-card" noValidate onSubmit={submit}>
      <h3 className="et-section-heading" style={{ marginTop: 0 }}><i className="fas fa-id-card"></i> Thông tin thí sinh</h3>
      <p className="et-guest-hint">Không cần tạo tài khoản — chỉ cần để lại họ tên và số điện thoại để giáo viên liên hệ báo kết quả.</p>
      <div className="et-guest-grid">
        <label className="et-guest-field">
          <span>Họ và tên</span>
          <input id="et-guest-name" ref={nameRef} type="text" autoComplete="name" maxLength={60} placeholder="VD: Nguyễn Văn An" required />
        </label>
        <label className="et-guest-field">
          <span>Số điện thoại</span>
          <input id="et-guest-phone" ref={phoneRef} type="tel" autoComplete="tel" inputMode="tel" maxLength={16} placeholder="VD: 0912 345 678" required />
        </label>
      </div>
      <div id="et-guest-error" className={`et-guest-error${error ? '' : ' hidden'}`} role="alert">{error}</div>
      <div className="et-guest-actions">
        <input type="text" id="et-guest-hp" ref={hpRef} name="hp_check" tabIndex={-1} autoComplete="off" aria-hidden="true"
          style={{ position: 'absolute', left: -9999, width: 1, height: 1, opacity: 0, pointerEvents: 'none' }} />
        <button type="submit" id="et-guest-submit" className="et-btn-primary" disabled={busy}><i className="fas fa-arrow-right"></i> Tiếp tục</button>
        <span className="et-guest-login">Đã có tài khoản? <a id="et-guest-login-link" href="/login.html?next=%2Ftest-dau-vao">Đăng nhập</a></span>
      </div>
    </form>
  );
}

function CandidateBar({ user }) {
  const name = [user.lastName, user.firstName].filter(Boolean).join(' ');
  return (
    <div id="et-candidate-bar" className="et-candidate-bar">
      <i className="fas fa-user-check"></i> Thí sinh: <b>{name}</b>
      {user.phone && <> · <span className="et-candidate-phone">{user.phone}</span></>}
      {' '}<button type="button" className="et-candidate-switch" id="et-candidate-switch" onClick={() => ctl.switchCandidate(name)}>Không phải bạn? Đổi thí sinh</button>
    </div>
  );
}

// The start button's label (Bắt đầu / Tiếp tục / Làm lại) and the history
// list: a student may retake as often as they like.
function History({ attempts }) {
  const finished = attempts.filter((a) => a.status !== 'in-progress');
  if (!finished.length) return null;
  return (
    <div id="et-history-card" className="et-card et-history-card">
      <h3 className="et-section-heading" style={{ marginTop: 0 }}><i className="fas fa-clock-rotate-left"></i> Lịch sử làm bài</h3>
      <div id="et-history-list">
        {finished.map((a) => {
          const band = a.resultStatus === 'COMPLETED' && a.overallBand != null
            ? Number(a.overallBand).toFixed(1)
            : (a.status === 'completed' ? 'Chờ giáo viên duyệt' : '—');
          return (
            <div className="et-history-row" key={a._id}>
              <div className="et-history-left">
                <span className="et-history-date">{new Date(a.startedAt || a.createdAt).toLocaleString('vi-VN')}</span>
                <span className="et-history-status">{STATUS_LABEL[a.status] || a.status}</span>
                <span className="et-history-band">Band: {band}</span>
              </div>
              <button className="et-btn-secondary et-history-view" data-id={a._id} onClick={() => ctl.viewHistoryResult(a._id)}>Xem kết quả</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function Landing({ view }) {
  const attempts = view.history || [];
  const inProgress = attempts.some((a) => a.status === 'in-progress');
  const finished = attempts.some((a) => a.status !== 'in-progress');
  const startLabel = inProgress
    ? <><i className="fas fa-play"></i> Tiếp tục làm bài</>
    : finished
      ? <><i className="fas fa-rotate-right"></i> Làm lại Test đầu vào</>
      : <><i className="fas fa-play"></i> Bắt đầu làm bài</>;
  return (
    <div id="et-landing">
      <div className="et-hero pf-hero pf-hero-coral">
        <div className="pf-hero-body">
          <h1>Test <span className="pf-tag">đầu vào</span></h1>
          <p className="pf-hero-sub">Bài đánh giá xếp lớp nội bộ của EnglishWithDan — 75 phút, 5 phần: Grammar, Reading, Listening, Writing, Speaking.
            Kết quả chỉ mang tính chất tham khảo để xếp lớp, <b>không phải điểm IELTS chính thức</b>.</p>
        </div>
      </div>
      <div className="et-card et-struct-card">
        <StructureTable structure={view.structure} />
      </div>
      <div className="et-card et-rules-card">
        <h3 className="et-section-heading"><i className="fas fa-clipboard-list"></i> Lưu ý khi làm bài</h3>
        <ul className="et-rules">
          <li>Bài làm được giám sát (chống chuyển tab / thoát màn hình) trong suốt quá trình làm bài — rời màn hình làm bài <b>5 lần</b> (5 gậy) thì lượt thi bị huỷ. Bài làm đến lúc bị huỷ vẫn được lưu cho giáo viên xem.</li>
          <li>Trên máy tính, bạn phải <b>chia sẻ toàn bộ màn hình</b> trước khi bắt đầu. Mỗi lần rời bài thi, hệ thống chụp 1 ảnh màn hình gửi cho giáo viên (không quay video).</li>
          <li>Trong lúc làm bài, đừng bấm nút <b>&quot;Ẩn&quot;</b> / <b>&quot;Dừng chia sẻ&quot;</b> trên thanh chia sẻ màn hình của trình duyệt — bấm vào cũng bị tính 1 gậy. Muốn ẩn thanh đó thì bấm &quot;Ẩn&quot; ngay sau khi vừa chia sẻ.</li>
          <li>Reading và Listening dùng giao diện luyện tập quen thuộc, có công cụ <b>bôi màu (highlight)</b>; không có tra từ / dịch.</li>
          <li>Đóng tab / thoát khỏi bài thi quá 3 phút thì lượt thi bị huỷ, không thể làm tiếp — lần sau sẽ bắt đầu lượt mới.</li>
          <li>Mỗi phần có thời gian riêng do hệ thống tính — hết giờ sẽ tự động nộp phần đó và chuyển sang phần tiếp theo.</li>
          <li>Sau khi nộp một phần, bạn không thể quay lại sửa câu trả lời.</li>
          <li>Mỗi lượt làm nhận một bộ đề ngẫu nhiên (Reading, Listening, Writing, Speaking); câu Grammar được xáo trộn thứ tự.</li>
          <li>Speaking (chỉ Part 2, 5 phút): 1 phút 10 giây chuẩn bị, tối đa 3 phút nói — hãy cho phép trình duyệt dùng micro. Bạn cũng có thể gõ / sửa câu trả lời.</li>
          <li>Kết quả được giáo viên xem xét và duyệt trước khi gửi cho bạn — qua hộp thư nếu bạn có tài khoản, hoặc giáo viên <b>gọi điện theo số bạn đăng ký</b> nếu bạn làm không cần tài khoản.</li>
          <li>Bạn có thể làm lại Test đầu vào nhiều lần — mỗi lượt làm đều được lưu vào lịch sử bên dưới.</li>
        </ul>
      </div>
      {!view.loggedIn && <GuestForm />}
      {view.loggedIn && view.guest && view.user && <CandidateBar user={view.user} />}
      <div className="et-actions">
        {view.loggedIn && (
          <button id="et-start-btn" className="et-btn-primary" disabled={!view.available || view.startBusy} onClick={ctl.startOrResume}>{startLabel}</button>
        )}
        {!view.available && <div id="et-unavailable-note" className="et-note">Test đầu vào chưa được cấu hình — vui lòng quay lại sau.</div>}
      </div>
      {view.loggedIn && <History attempts={attempts} />}
    </div>
  );
}
