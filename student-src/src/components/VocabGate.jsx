import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { dailyApi, whenText } from '../utils/vocabDaily';
import { IS_ENTRANCE_EMBED } from '../utils/entranceEmbed';

// 📅 Học từ vựng bắt buộc — front half of the lock on Reading / Listening /
// Writing / Speaking / Mock Test (the server refuses the same pages' "start"
// APIs with code VOCAB_DAILY_REQUIRED: middleware/requireDailyVocab.js).
// While today's vocab session is owed, the page is replaced by a card that
// sends the student to /vocab-daily. A failed check never locks anyone out.
// Test đầu vào's Reading/Listening frame is never locked (nor checked).
export default function VocabGate({ children, what = 'bài này' }) {
  if (IS_ENTRANCE_EMBED) return children;
  return <Gate what={what}>{children}</Gate>;
}

function Gate({ children, what }) {
  const [gate, setGate] = useState(null);
  const [peek, setPeek] = useState(false); // read old work only — the server still refuses new work

  useEffect(() => {
    let alive = true;
    dailyApi.gate().then(g => { if (alive) setGate(g); }).catch(() => { if (alive) setGate({ locked: false }); });
    return () => { alive = false; };
  }, []);

  if (!gate) return <div className="route-loading">Đang tải…</div>;
  if (!gate.locked || peek) return children;
  const n = (gate.completed || 0) + 1;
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
        <div><button type="button" className="vgate-peek" onClick={() => setPeek(true)}>Chỉ xem lại bài đã làm</button></div>
      </section>
    </div>
  );
}
