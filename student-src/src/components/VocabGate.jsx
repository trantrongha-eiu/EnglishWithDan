import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { apiFetch } from '../utils/api';
import { hasPremiumAccess } from '../utils/plan';
import { isRoadmapReady, setRoadmapReady } from '../utils/roadmap';
import { dailyApi, whenText, hhmm } from '../utils/vocabDaily';
import { siteConfirm, siteToast } from '../utils/shell';
import { IS_ENTRANCE_EMBED } from '../utils/entranceEmbed';

// 📅 Học từ vựng bắt buộc — front half of the lock on Reading / Listening /
// Writing / Speaking / Mock Test (the server refuses the same pages' "start"
// APIs with code VOCAB_DAILY_REQUIRED: middleware/requireDailyVocab.js).
// While today's vocab session is owed, the page is replaced by a card that
// sends the student to /vocab-daily. A failed check never locks anyone out.
// Once a day the card offers "Bỏ qua phiên này": the pages open for 3 h
// (POST /vocabbook/daily/skip), the session stays owed.
// Test đầu vào's Reading/Listening frame is never locked (nor checked).
//
// 🗺️ Lộ trình bắt buộc (2026-12-12) — before either of those, a student
// with practice access who has not built their roadmap (/app/lo-trinh) gets
// a card sending them there; saving it brings them back (?next=). One-time,
// client-side only (GET /api/roadmap/status). `roadmap={false}` skips it
// (Mock Test: a sitting under way must stay reachable).
export default function VocabGate({ children, what = 'bài này', roadmap = true }) {
  if (IS_ENTRANCE_EMBED) return children;
  return <Gate what={what} roadmap={roadmap}>{children}</Gate>;
}

// Staff and students without Premium/trial (their pages are plan-locked
// anyway) are never asked
function roadmapApplies() {
  const u = window.AuthService?.getUser?.();
  if (!u || u.role !== 'student') return false;
  return hasPremiumAccess();
}

function RoadmapLock({ what }) {
  const loc = useLocation();
  const next = encodeURIComponent(`${loc.pathname}${loc.search}`);
  return (
    <div className="vgate">
      <section className="vgate-card">
        <div className="vgate-icon">🗺️</div>
        <h1>Lập lộ trình học trước đã nhé!</h1>
        <p>
          Trước khi luyện {what}, hãy dành <b>1–2 phút</b> chọn band mục tiêu, ngày rảnh và số phút mỗi buổi.
          Dan xếp lịch tuần theo điểm yếu của bạn, <b>nhắc bạn học mỗi ngày</b> và tự đánh dấu buổi nào đã xong.
        </p>
        <p className="vgate-muted">Chỉ cần làm một lần — lưu xong bạn quay lại đúng trang này.</p>
        <Link className="btn btn-primary vgate-go" to={`/lo-trinh?next=${next}`}><i className="fas fa-route" /> Lập lộ trình ngay</Link>
      </section>
    </div>
  );
}

function Gate({ children, what, roadmap }) {
  const [gate, setGate] = useState(null);
  const [peek, setPeek] = useState(false); // read old work only — the server still refuses new work
  // true = has a roadmap (or not asked); null = checking
  const [rmOk, setRmOk] = useState(() => (!roadmap || !roadmapApplies() || isRoadmapReady() ? true : null));

  useEffect(() => {
    let alive = true;
    dailyApi.gate().then(g => { if (alive) setGate(g); }).catch(() => { if (alive) setGate({ locked: false }); });
    if (rmOk == null) {
      apiFetch('/roadmap/status')
        .then((st) => {
          const ok = !st.required || st.setupDone;
          if (ok) setRoadmapReady(true);
          if (alive) setRmOk(ok);
        })
        .catch(() => { if (alive) setRmOk(true); });
    }
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!gate || rmOk == null) return <div className="route-loading">Đang tải…</div>;
  if (!rmOk) return <RoadmapLock what={what} />;
  if (!gate.locked || peek) return children;
  const n = (gate.completed || 0) + 1;
  const hours = gate.skipHours || 3;
  const doSkip = () => siteConfirm(
    '⏭️ Bỏ qua phiên từ vựng?',
    `Mỗi ngày bạn chỉ được bỏ qua 1 lần. Các bài sẽ mở trong ${hours} giờ — sau đó khóa lại nếu bạn vẫn chưa học phiên ${n}.`,
    `Bỏ qua ${hours} giờ`,
    async () => {
      try {
        const r = await dailyApi.skip();
        siteToast(`Đã bỏ qua — các bài mở tới ${hhmm(r.until)}. Nhớ quay lại học phiên ${n} nhé!`, 'success', 6000);
        setGate({ locked: false });
      } catch (e) {
        const code = e.body?.code;
        // the session got done meanwhile (another tab): nothing is locked any more
        if (code === 'not_locked') { setGate({ locked: false }); return; }
        siteToast(e.message || 'Chưa bỏ qua được', 'error', 6000);
        if (code === 'skip_used') setGate(g => ({ ...g, canSkip: false, skipUsedToday: true }));
      }
    },
  );
  return (
    <div className="vgate">
      <section className="vgate-card">
        <div className="vgate-icon">🔒</div>
        <h1>Học từ vựng trước đã nhé!</h1>
        <p>
          {n === 1
            ? <>Mỗi ngày bạn cần hoàn thành <b>phiên từ vựng</b> trước khi làm {what}. Phiên học gồm ôn từ sai + từ mới + bài kiểm tra ngắn.</>
            : <>Đã đến giờ <b>phiên từ vựng thứ {n}</b> hôm nay. Học xong để mở lại {what}.</>}
        </p>
        <p className="vgate-muted">Hôm nay: {gate.completed}/{gate.need} phiên{gate.nextSessionAt ? ` · phiên kế tiếp ${whenText(gate.nextSessionAt)}` : ''}</p>
        <Link className="btn btn-primary vgate-go" to="/vocab-daily?go=1"><i className="fas fa-play" /> Học từ vựng ngay</Link>
        {gate.canSkip && (
          <div><button type="button" className="vgate-peek vgate-skip" onClick={doSkip}>⏭️ Bỏ qua phiên này ({hours} giờ · 1 lần/ngày)</button></div>
        )}
        {!gate.canSkip && gate.skipUsedToday && <p className="vgate-muted">Hôm nay bạn đã dùng lượt bỏ qua.</p>}
        <div><button type="button" className="vgate-peek" onClick={() => setPeek(true)}>Chỉ xem lại bài đã làm</button></div>
      </section>
    </div>
  );
}
