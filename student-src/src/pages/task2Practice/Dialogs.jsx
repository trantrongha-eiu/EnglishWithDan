import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../utils/api';
import { ESSAY_LABELS, guideFlow, LESSON_MIN_WORDS, perBodyChains, Q_LABELS, T2_TRANSLATE_PASS, VQUIZ_LEN, VQUIZ_PASS } from '../../utils/task2Practice';
import { ideaSides } from './lib';
import { HistShell, Html, Spinner, TgShell } from './Parts';

// "Guideline for teacher", "Lịch sử" and "Xem trước câu hỏi".

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const luluSvg = (mood) => { try { return window.Mascot ? window.Mascot.svg(mood, { label: 'Lulu' }) : '🍊'; } catch { return '🍊'; } };

function tgStep(i, num, title, time, goal, how, tip, extra) {
  return `<section class="t2-tg-step" style="--i:${i}">
      <div class="t2-tg-step-head"><span class="t2-step-num">${num}</span><b>${title}</b>${time ? `<span class="t2-tg-time"><i class="far fa-clock"></i> ${time}</span>` : ''}</div>
      ${goal ? `<p class="t2-tg-goal"><b>Mục tiêu:</b> ${goal}</p>` : ''}
      <ul class="t2-tg-how">${how.filter(Boolean).map((h) => `<li>${h}</li>`).join('')}</ul>
      ${extra || ''}
      ${tip ? `<div class="t2-tg-tip">💡 ${tip}</div>` : ''}
    </section>`;
}
function chainsHtml(chains) {
  return chains.map((c) => `<div class="t2-flow">${c.label ? `<b style="font-size:12px">${esc(c.label)}:</b>` : ''}${c.steps.map((s) => `<span>${esc(s)}</span>`).join('<i class="fas fa-chevron-right"></i>')}</div>
        ${c.note ? `<p class="t2-step-desc" style="margin:-6px 0 10px">💡 ${esc(c.note)}</p>` : ''}`).join('');
}
// The full lesson plan (timings, grouping, what to model on the board, the
// brainstorm answer key) — kept out of the student cards
function teacherGuideHtml(t, { n, vocabN, guide, week }) {
  const sides = ideaSides(t);
  const hasHints = sides.some((s) => (s.points || []).length);
  const flow = guideFlow(guide);
  const chains = perBodyChains(guide?.outline?.perBody);
  const typeLabel = ESSAY_LABELS[t.essayType] || t.essayType || '';
  const sideNames = sides.map((s) => `<b>${esc(s.side)}</b>`).join(', ');
  // 2026-12-12: ①–⑤ are homework done BEFORE class; class time = Thân bài 1 + 2 + Kết bài
  const tl = [['p1', 'Từ vựng', 10], ['p1', 'Brainstorm', 10], ['p1', 'Dịch câu', 10], ['p1', 'Hướng dẫn viết', 8], ['p1', 'Mở bài', 8], ['p2', 'Trên lớp: Thân bài 1 + 2 + Kết bài', 54]];
  let i = 0;
  return `
    <div class="t2-tg-prompt"><b>Đề bài:</b> ${esc(t.prompt)}</div>
    <div class="t2-tg-tl" aria-hidden="true">${tl.map(([p, label, m], k) => `<div class="t2-tg-seg ${p}" style="flex:${m};--i:${k}">${label}<small>${p === 'p1' ? 'ở nhà' : '~60′'}</small></div>`).join('')}</div>
    <div class="t2-tg-tl-note">Giao Buổi này làm bài tập về nhà <b>trước buổi học</b>: HS tự làm bước 1–5 (đến hết Mở bài). Trên lớp ≈ 60 phút: GV hướng dẫn viết Thân bài 1, Thân bài 2 + Kết bài, HS nộp đủ 4 phần (≥ ${LESSON_MIN_WORDS} từ) — bài tập chỉ được tick khi nộp đủ ${LESSON_MIN_WORDS} từ.</div>
    <div class="t2-tg-group">
      <div class="t2-tg-group-k"><i class="fas fa-users"></i> Trên lớp: ưu tiên học theo nhóm</div>
      <p>Phần viết trên lớp hiệu quả nhất khi HS <b>làm việc và viết bài theo nhóm</b>: các em học được ý tưởng, từ vựng và cách diễn đạt của nhau, mạnh dạn hơn khi viết.</p>
      <ul class="t2-tg-how">
        <li>Chia nhóm <b>3–4 bạn</b>, <b>trộn trình độ</b> (mỗi nhóm có 1 bạn khá) và giữ nguyên nhóm suốt buổi.</li>
        <li>Phân vai, đổi vai sau mỗi đoạn:
          <span class="t2-tg-roles"><span>👑 Nhóm trưởng</span><span>✍️ Thư ký</span><span>🎤 Người trình bày</span><span>⏱️ Canh giờ</span></span></li>
        <li><b>Tính điểm thi đua nhóm</b> (đoạn văn hay nhất, góp ý chéo tốt nhất) — nhóm thắng được cộng điểm / khen trước lớp.</li>
      </ul>
    </div>

    <div class="t2-tg-phase t2-phase" style="margin-top:12px"><span class="t2-phase-k">Giai đoạn 1</span><b>Ở nhà · làm trước buổi học</b><span class="t2-phase-time">bước 1–5</span>
      <p>Giao bài ở trang lớp (admin → Lớp học → tab 📚 Bài tập, loại “Task 2 Luyện đề tuần”). HS tự chuẩn bị từ vựng, ý tưởng, câu dịch và viết Mở bài — tiến độ tự lưu, GV xem được bài của từng HS trước giờ học.</p></div>
    ${tgStep(i++, 1, 'Từ vựng &amp; collocations', '',
    `HS nắm ${vocabN ? vocabN + ' từ / collocation' : 'các từ / collocation'} trọng tâm của chủ đề.`,
    ['HS nghe phát âm (🔊), bấm <b>Lưu tất cả vào sổ</b>.',
      `<b>Quiz từ vựng là bắt buộc:</b> mỗi HS phải đạt <b>≥ ${VQUIZ_PASS}%</b> mới mở khoá các bước 2–6 (chưa đạt thì làm lại). Quiz cố định ${VQUIZ_LEN} câu — cả lớp cùng một bộ câu hỏi, cùng thứ tự, nên GV có thể chữa chung đầu giờ.`,
      '<b>Đầu giờ (~3′):</b> các nhóm đố nhau collocation (nhóm A nói từ, nhóm B nói cụm đi kèm) để khởi động.'])}
    ${tgStep(i++, 2, 'Brainstorm ý tưởng', '',
    'Có thật nhiều ý hay, hợp lý và dùng được trong bài IELTS.',
    [`HS tự liệt kê ý cho từng phần: ${sideNames} — các ý này hiện ở cột trái khi viết bài.`,
      hasHints ? 'HS chỉ nên mở <b>“Xem gợi ý ý chính”</b> sau khi đã tự ghi ý để so sánh.' : '',
      '<b>Đầu giờ:</b> các nhóm gộp ý của các thành viên, chọn ý mạnh nhất cho mỗi thân bài.'],
    '', hasHints ? `<details class="t2-model"><summary>🔑 Gợi ý ý chính (đáp án tham khảo cho GV)</summary>
        ${sides.map((h) => `<div class="t2-brainstorm-hint-side">${esc(h.side)}</div>
          <ul class="t2-brainstorm-hint-list">${(h.points || []).map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`).join('')}
      </details>` : '')}
    ${tgStep(i++, 3, 'Dịch câu Việt → Anh', '',
    'Chuyển ý tưởng thành câu tiếng Anh đúng, dùng từ vựng vừa học.',
    ['HS làm các câu tiếng Việt chứa ý chính của đề; hệ thống chấm và gợi ý ngay.',
      'Mỗi câu có một dạng cố định (cả lớp giống nhau): <b>chọn cụm đúng</b>, <b>điền cụm từ</b>, <b>nghe &amp; điền</b>, <b>gõ cả câu</b> (~1/4 số câu) và <b>ghép cụm</b> cho câu dài.',
      `<b>Bắt buộc:</b> HS phải dịch đúng <b>≥ ${T2_TRANSLATE_PASS}%</b> số câu mới mở khoá bước 5–6 (Mở bài, phần viết trên lớp) — chưa đạt thì “Làm lại” các câu chưa đúng.`,
      'Câu HS dịch sẽ hiện ở <b>cột trái màn hình viết</b> — dịch càng nhiều, viết càng dễ.',
      '<b>Đầu giờ:</b> GV chữa nhanh 2–3 câu khó trên bảng, chỉ ra collocation / cấu trúc hay.'],
    'Dùng <b>Xem trước câu hỏi</b> (trong “Tuỳ chọn khác”) để chuẩn bị trước buổi học.')}
    ${tgStep(i++, 4, 'Hướng dẫn viết (Guided writing)', '',
    'HS biết biến <b>ý tưởng + câu đã dịch</b> thành đoạn văn hoàn chỉnh, thay vì học thuộc bài mẫu.',
    [`HS đọc bố cục bài <b>${esc(typeLabel)}</b> và đoạn mẫu cùng dạng (đề khác): <b>Ý chính → Giải thích → Kết quả → Ví dụ</b>.`],
    '', `<div class="t2-flow">${flow.map((f) => `<span>${esc(f)}</span>`).join('<i class="fas fa-chevron-right"></i>')}</div>
        ${chains.length ? `<details class="t2-model"><summary>🧭 Triển khai mỗi đoạn thân bài</summary>${chainsHtml(chains)}</details>` : ''}`)}
    ${tgStep(i++, 5, 'Viết Mở bài', '',
    'Mỗi HS có sẵn Mở bài của mình trước khi lên lớp.',
    ['HS paraphrase đề và nêu hướng triển khai / quan điểm (thesis), dùng câu Mở bài đã dịch ở bước 3.',
      '<b>Đầu giờ (~5′):</b> 2–3 HS đọc Mở bài; cả lớp góp ý paraphrase + thesis. HS chưa viết Mở bài thì viết bù ngay đầu giờ.'],
    'GV xem trước Mở bài của từng HS ở admin → Task 2 Luyện đề tuần → mở Buổi → tab 👥 Học sinh, để chọn ví dụ hay / lỗi chung.')}

    <div class="t2-tg-phase t2-phase is-class"><span class="t2-phase-k">Giai đoạn 2</span><b>Trên lớp · cùng giáo viên</b><span class="t2-phase-time">~60 phút</span>
      <p>GV hướng dẫn viết Thân bài 1, Thân bài 2 và Kết bài — kết hợp viết theo nhóm và viết cá nhân.</p></div>
    ${tgStep(i++, 6, 'Thân bài 1 + Thân bài 2 + Kết bài', '~60′',
    'Cả nhóm cùng tạo ra đoạn văn tốt, rồi mỗi bạn tự viết lại bằng lời của mình và nộp đủ bài.',
    ['<b>GV làm mẫu (~8′):</b> chọn 1 ý từ phần brainstorm → ghép 3–4 câu đã dịch theo <b>Ý chính → Giải thích → Kết quả → Ví dụ</b> → thêm từ nối (<i>This is because, As a result, For example</i>).',
      '<b>Thân bài 1 — cả nhóm viết chung (~12′):</b> chọn ý mạnh nhất, thống nhất dàn ý. <b>Thư ký</b> viết đoạn chung, mỗi bạn góp ít nhất 1 câu (dùng câu đã dịch), rồi mỗi bạn tự viết lại vào màn hình viết.',
      '<b>Thân bài 2 — theo cặp / cá nhân (~15′):</b> viết theo template Band 6+ / 7+ (tab “Template” ở cột trái màn hình viết).',
      '<b>Đổi bài chéo (~5′):</b> góp ý theo checklist: đủ 4 phần? có từ nối? dùng từ vựng của bài? Nhóm có đoạn hay nhất được cộng điểm.',
      '<b>Kết bài (~8′):</b> HS chép đoạn kết đã tự viết ở bước 3 rồi sửa cho khớp với 2 thân bài — tóm tắt ý, nêu ý kiến nếu đề hỏi.',
      `<b>Nộp bài:</b> đủ 4 phần, <b>≥ ${LESSON_MIN_WORDS} từ</b> → HS bấm <b>Nộp bài chấm AI</b>. Chưa đủ ${LESSON_MIN_WORDS} từ thì bài tập chưa được tick — HS viết nốt ở nhà rồi nộp.`,
      'GV đi từng nhóm hỗ trợ chọn ý, diễn đạt câu và sắp xếp theo cấu trúc bài Task 2; khuyến khích các bạn yếu đóng góp câu.'],
    'Màn hình viết chia đôi: câu HS đã dịch ở bên trái, phần viết ở bên phải. Bài tự lưu khi gõ — đổi máy / tải lại trang vẫn còn.')}
    ${tgStep(i, '<i class="fas fa-clipboard-check" style="font-size:11px"></i>', 'Thi thử cả tuần <span class="t2-opt-tag">tuỳ chọn</span>', '', '',
    [`Câu hỏi ngẫu nhiên từ các chủ đề của Tuần ${week ?? ''}, 2 phút/câu — phù hợp làm bài kiểm tra nhanh cuối tuần.`])}

    <div class="t2-tg-foot"><i class="fas fa-random" style="margin-top:4px"></i><div><b>Linh hoạt:</b> GV có thể đổi thứ tự hoặc gộp các bước tuỳ độ khó của đề và trình độ lớp${n ? ` (Buổi ${n})` : ''}. Lớp mạnh có thể để HS tự viết Thân bài 2 ở nhà và dành giờ trên lớp để chữa bài.</div></div>`;
}

export function TeacherGuide({ t, n, vocabN, guide, week, onClose }) {
  return (
    <TgShell id="t2-tg-overlay" onClose={onClose}>
      {(closeRef) => (
        <div className="t2-tg-modal" role="dialog" aria-modal="true" aria-labelledby="t2-tg-title">
          <div className="t2-tg-hdr">
            <Html as="div" className="t2-tg-lulu" aria-hidden="true" html={luluSvg('wink')} />
            <div style={{ minWidth: 0 }}>
              <h3 id="t2-tg-title">Guideline for teacher</h3>
              <div className="t2-tg-sub">{n ? `Buổi ${n} · ` : ''}{t.topicName} · {ESSAY_LABELS[t.essayType] || t.essayType || ''}</div>
            </div>
            <button className="t2-hist-close" ref={closeRef} onClick={onClose} aria-label="Đóng"><i className="fas fa-times" /></button>
          </div>
          <Html as="div" className="t2-tg-body" id="t2-tg-body" html={teacherGuideHtml(t, { n, vocabN, guide, week })} />
        </div>
      )}
    </TgShell>
  );
}

const fmtDate = (d) => new Date(d).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });

function Review({ item, i }) {
  return (
    <div className={item.isCorrect ? 'wp-wr-item-ok' : 'wp-wr-item'}>
      <div className={item.isCorrect ? 'wp-wr-num-ok' : 'wp-wr-num'}>
        {item.isCorrect ? '✅' : '❌'} Câu {item.index ?? i + 1}{item.type ? ` — ${Q_LABELS[item.type] || item.type}` : ''}
        {item.score != null && <> <span className="wp-wr-skill">{item.score} điểm</span></>}
      </div>
      {item.questionText && <div className="wp-wr-q" style={{ whiteSpace: 'pre-line' }}>{item.questionText}</div>}
      <div className="wp-wr-row"><span className="wp-wr-lbl-you">Bạn:</span> <span className={item.isCorrect ? 'wp-wr-ans' : 'wp-wr-your'}>{item.userAnswer || '(bỏ trống)'}</span></div>
      {item.modelAnswer && !item.isCorrect && <div className="wp-wr-row"><span className="wp-wr-lbl-ans">Đáp án:</span> <span className="wp-wr-ans">{item.modelAnswer}</span></div>}
      {item.explanationVi && <div className="wp-wr-gp">💡 {item.explanationVi}</div>}
    </div>
  );
}

// Lịch sử: the attempt list, then one attempt question by question
export function HistoryDialog({ onClose }) {
  const [st, setSt] = useState({ loading: true });
  const [detail, setDetail] = useState(null); // { loading } | { attempt } | { error }
  const body = useRef(null);
  const loggedIn = !!window.AuthService?.getToken?.();
  useEffect(() => {
    if (!loggedIn) return undefined;
    let alive = true;
    apiFetch('/task2/history?limit=100')
      .then((d) => { if (!d.success) throw new Error(d.message); if (alive) setSt({ attempts: d.attempts || [] }); })
      .catch((e) => { if (alive) setSt({ error: e.message }); });
    return () => { alive = false; };
  }, [loggedIn]);
  function openDetail(id) {
    if (body.current) body.current.scrollTop = 0;
    setDetail({ loading: true });
    apiFetch(`/task2/attempt/${id}`)
      .then((d) => { if (!d.success) throw new Error(d.message); setDetail({ attempt: d.attempt }); })
      .catch((e) => setDetail({ error: e.message || '' }));
  }
  function backToList() { if (body.current) body.current.scrollTop = 0; setDetail(null); }

  let content;
  if (!loggedIn) {
    content = (
      <div style={{ textAlign: 'center', padding: 40, color: '#9ca3af' }}>
        <div style={{ fontSize: 40, marginBottom: 12 }}>🔒</div>
        <p style={{ fontSize: 14, marginBottom: 16 }}>Vui lòng đăng nhập để xem lịch sử luyện tập</p>
        <a href="/login.html" className="t2-start-btn" style={{ display: 'inline-block', textDecoration: 'none', fontSize: 14, padding: '10px 24px' }}><i className="fas fa-sign-in-alt" /> Đăng nhập</a>
      </div>
    );
  } else if (detail) {
    const back = <button className="t2-back-btn" onClick={backToList} style={{ marginBottom: 14 }}><i className="fas fa-arrow-left" /> Quay lại danh sách</button>;
    if (detail.loading) content = <Spinner />;
    else if (detail.error != null) content = <>{back}<p style={{ color: '#e53935', textAlign: 'center', padding: 24, fontSize: 13 }}>Không thể tải: {detail.error}</p></>;
    else {
      const a = detail.attempt;
      const acc = a.scorePercentage != null ? Math.round(a.scorePercentage) : 0;
      const cls = acc >= 70 ? 'good' : acc >= 50 ? 'mid' : 'bad';
      content = (
        <>
          {back}
          <div className="t2-hist-entry-name" style={{ fontSize: 14, marginBottom: 4 }}>{a.topicName || '–'}{a.week ? ` · W${a.week}` : ''}</div>
          <div className="t2-hist-entry-date" style={{ marginBottom: 14 }}>{fmtDate(a.completedAt)} · {a.sessionType === 'exam' ? '🎓 Thi thử' : '✏️ Luyện tập'} · <span className={`t2-hist-entry-acc ${cls}`}>{a.correctCount ?? '?'}/{a.totalQuestions ?? '?'} câu · {acc}%</span></div>
          {(a.questions || []).length
            ? a.questions.map((item, i) => <Review key={i} item={item} i={i} />)
            : <p style={{ color: '#9ca3af', textAlign: 'center', padding: 24, fontSize: 13 }}>Lượt này được lưu trước khi hệ thống ghi lại chi tiết từng câu.</p>}
        </>
      );
    }
  } else if (st.loading) content = <Spinner />;
  else if (st.error != null) content = <p style={{ color: '#e53935', textAlign: 'center', padding: 24, fontSize: 13 }}>Không thể tải: {st.error}</p>;
  else if (!st.attempts.length) content = <div style={{ textAlign: 'center', padding: 40, color: '#9ca3af' }}><div style={{ fontSize: 40, marginBottom: 10 }}>📭</div><p>Chưa có lịch sử luyện tập</p></div>;
  else {
    const attempts = st.attempts;
    const total = attempts.length;
    const avgScore = Math.round(attempts.reduce((s, a) => s + (a.scorePercentage || 0), 0) / total);
    const totalQ = attempts.reduce((s, a) => s + (a.totalQuestions || 0), 0);
    const totalC = attempts.reduce((s, a) => s + (a.correctCount || 0), 0);
    content = (
      <>
        <div className="t2-hist-stats">
          <div className="t2-hist-stat"><div className="t2-hist-num">{total}</div><div className="t2-hist-lbl">Phiên học</div></div>
          <div className="t2-hist-stat"><div className="t2-hist-num">{totalC}/{totalQ}</div><div className="t2-hist-lbl">Đúng/Tổng</div></div>
          <div className="t2-hist-stat"><div className="t2-hist-num">{avgScore}%</div><div className="t2-hist-lbl">TB chính xác</div></div>
        </div>
        {attempts.slice(0, 40).map((a, i) => {
          const acc = a.scorePercentage != null ? Math.round(a.scorePercentage) : (a.totalQuestions ? Math.round((a.correctCount / a.totalQuestions) * 100) : 0);
          const cls = acc >= 70 ? 'good' : acc >= 50 ? 'mid' : 'bad';
          return (
            <div key={a._id || i} className={`t2-hist-entry${a._id ? ' is-clickable' : ''}`} onClick={a._id ? () => openDetail(a._id) : undefined}>
              <div className="t2-hist-entry-date">{fmtDate(a.completedAt || a.createdAt)} · {a.sessionType === 'exam' ? '🎓 Thi thử' : '✏️ Luyện tập'}</div>
              <div className="t2-hist-entry-name">{a.topicName || '–'}{a.week ? ` · W${a.week}` : ''}</div>
              <div className="t2-hist-entry-row">
                <span className="t2-hist-entry-count">{a.correctCount ?? '?'}/{a.totalQuestions ?? '?'} câu</span>
                <span className={`t2-hist-entry-acc ${cls}`}>{acc}% đúng</span>
                {a._id && <span className="t2-hist-entry-more">Xem từng câu <i className="fas fa-chevron-right" /></span>}
              </div>
            </div>
          );
        })}
      </>
    );
  }
  return (
    <HistShell id="t2-hist-overlay" titleId="t2-hist-title" title={detail ? '📝 Chi tiết bài luyện tập' : '📝 Lịch sử Task 2 Writing'} onClose={onClose} bodyId="t2-hist-body" bodyRef={body}>
      {content}
    </HistShell>
  );
}

// Every sentence of this topic's Luyện tập run, answers not included
// (the endpoint strips them server-side)
export function PreviewDialog({ topicId, level, onClose }) {
  const [st, setSt] = useState({ loading: true });
  useEffect(() => {
    let alive = true;
    apiFetch(`/task2/questions/topic/${topicId}?${new URLSearchParams({ level })}`)
      .then((d) => { if (alive) setSt({ questions: d.questions || [] }); })
      .catch((e) => { if (alive) setSt({ error: e.message }); });
    return () => { alive = false; };
  }, [topicId, level]);
  let content;
  if (st.loading) content = <Spinner />;
  else if (st.error != null) content = <p style={{ color: '#e53935', textAlign: 'center', padding: 24, fontSize: 13 }}>Không thể tải: {st.error}</p>;
  else if (!st.questions.length) content = <p style={{ color: '#9ca3af', textAlign: 'center', padding: 24, fontSize: 13 }}>Chưa có câu hỏi ở level này</p>;
  else {
    content = (
      <>
        <p style={{ fontSize: 12.5, color: '#9ca3af', margin: '0 0 14px' }}>Toàn bộ {st.questions.length} câu sẽ xuất hiện khi bạn bấm &quot;Bắt đầu&quot; (thứ tự có thể bị xáo trộn nếu bật &quot;Xáo trộn câu&quot;). Đáp án chưa hiển thị ở đây.</p>
        {st.questions.map((q, i) => (
          <div className="t2-hist-entry" key={i}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span className="t2-hist-entry-date" style={{ margin: 0 }}>Câu {i + 1}</span>
              <span className="wp-type-tag">{Q_LABELS[q.type] || q.type}</span>
              {q.answerWordCount && <span className="t2-hist-entry-date" style={{ margin: 0 }}>📏 {q.answerWordCount} từ</span>}
            </div>
            <div className="t2-question-text" style={{ margin: 0 }}>{q.questionText || ''}</div>
          </div>
        ))}
      </>
    );
  }
  return <HistShell id="t2-preview-overlay" title="👀 Xem trước câu hỏi" onClose={onClose} bodyId="t2-preview-body">{content}</HistShell>;
}
