import { Fragment, useMemo, useState } from 'react';
import { AudioCard, Rich } from './parts';
import { itemCount, mcqLayout } from './helpers';

// The score sheet of one sitting + the question-by-question review (the
// student's answer, the key, the Vietnamese "why"), the recordings with
// their transcripts and the Writing part's status (held for the teacher).

const PART_ICON = { listening: '🎧', reading: '📖', language: '🧩', writing: '✍️' };

function pctClass(p) { return p >= 80 ? 'is-good' : p >= 50 ? 'is-mid' : 'is-low'; }

function shownAnswer(ex, it) {
  const a = it.answer;
  if (a == null || (Array.isArray(a) && !a.some((x) => String(x || '').trim()))) return '';
  if (ex.type === 'mcq') {
    const o = (it.options || []).find((x) => x.id === a);
    return o && !/^[A-Z]$/.test(o.text) ? `${a}. ${o.text}` : String(a);
  }
  return Array.isArray(a) ? a.join(' | ') : String(a);
}

function ReviewItem({ ex, it, n }) {
  const mine = shownAnswer(ex, it);
  const prompt = ex.type === 'gap_fill' ? it.prompt.replace(/____/g, '______') : it.prompt;
  return (
    <li className={'mx-rv ' + (it.correct ? 'is-right' : 'is-wrong')}>
      <div className="mx-rv-head">
        <span className="mx-qn">{n}</span>
        <span className="mx-rv-p">{prompt}</span>
        <span className="mx-rv-mark">{it.correct ? <i className="fas fa-check" /> : <i className="fas fa-xmark" />}</span>
      </div>
      <div className="mx-rv-ans">
        <span>Bạn: <b className={it.correct ? 'is-right' : 'is-wrong'}>{mine || '(bỏ trống)'}</b></span>
        {!it.correct && <span>Đáp án: <b className="is-right">{it.correctAnswer}</b></span>}
      </div>
      {it.explanation && <div className="mx-rv-why">💡 {it.explanation}</div>}
    </li>
  );
}

function WritingReview({ ex }) {
  const w = ex.writing || {};
  return (
    <section className="mx-ex">
      <h3 className="mx-ex-t">{ex.title}</h3>
      <div className={'mx-wstatus is-' + (w.status || 'pending')}>
        {w.status === 'reviewed' && <>✅ Giáo viên đã chấm{w.band != null ? <> — <b>Band {w.band}</b></> : null}{w.reviewerName ? ` · ${w.reviewerName}` : ''}</>}
        {w.status === 'pending' && <>⏳ Bài viết đang chờ giáo viên chấm. Điểm và nhận xét sẽ hiện ở đây (và trong Hộp thư) khi giáo viên chấm xong.</>}
        {w.status === 'blank' && <>⚠️ Bạn chưa viết phần này.</>}
        {w.status === 'missing' && <>Không tìm thấy bài viết (lịch sử chỉ lưu 3 tháng).</>}
      </div>
      {w.note && <div className="mx-rv-why">👩‍🏫 {w.note}</div>}
      {w.feedbackVi && <div className="mx-rv-why">🤖 {w.feedbackVi}</div>}
      {!!(w.corrections || []).length && (
        <ul className="mx-corr">
          {w.corrections.map((c, i) => <li key={i}><s>{c.original}</s> → <b>{c.corrected}</b>{c.note ? ` — ${c.note}` : ''}</li>)}
        </ul>
      )}
      {w.text && (
        <details className="mx-details" open>
          <summary>Bài bạn viết ({w.words} từ)</summary>
          <div className="mx-mytext">{w.text}</div>
        </details>
      )}
      {ex.sampleAnswer && (
        <details className="mx-details">
          <summary>Xem bài mẫu</summary>
          <div className="mx-mytext">{ex.sampleAnswer}</div>
        </details>
      )}
    </section>
  );
}

export default function Result({ data, onRetake, courseHref }) {
  const { exam, session, exercises } = data;
  const res = session.result || { correct: 0, total: 0, percent: 0, parts: {} };
  const [tab, setTab] = useState((exam.parts[0] || {}).key);
  // question numbers run on across the whole test (1–70)
  const startOf = useMemo(() => {
    const m = {}; let n = 1;
    for (const ex of exercises) { m[ex.code] = n; n += itemCount(ex); }
    return m;
  }, [exercises]);
  const writing = exercises.find((e) => e.examPart === 'writing');
  const w = writing && writing.writing;
  const inPart = exercises.filter((e) => e.examPart === tab);
  const seenText = new Set();
  return (
    <div className="mx-page">
      <div className="mx-card mx-score">
        <div className="mx-score-top">
          <div>
            <div className="mx-kicker">Kết quả · Lần thi {session.attempt}</div>
            <h1 className="mx-h1">{data.lesson.title}</h1>
            <div className="mx-muted">Nộp lúc {new Date(session.submittedAt).toLocaleString('vi-VN')}{session.autoSubmitted ? ' · tự nộp khi hết giờ' : ''}</div>
          </div>
          <div className={'mx-big ' + pctClass(res.percent)}>
            <b>{res.percent}%</b><span>{res.correct}/{res.total} câu đúng</span>
          </div>
        </div>
        <div className="mx-parts">
          {exam.parts.map((p) => {
            if (p.key === 'writing') {
              return (
                <div key={p.key} className="mx-part-row">
                  <span>{PART_ICON[p.key]} {p.title}</span>
                  <span className="mx-part-v">{w && w.status === 'reviewed' && w.band != null ? `Band ${w.band}` : w && w.status === 'blank' ? 'Bỏ trống' : 'Chờ giáo viên chấm'}</span>
                </div>
              );
            }
            const r = (res.parts || {})[p.key] || { correct: 0, total: 0 };
            const pc = r.total ? Math.round((r.correct / r.total) * 100) : 0;
            return (
              <div key={p.key} className="mx-part-row">
                <span>{PART_ICON[p.key]} {p.title}</span>
                <span className="mx-bar"><span className={pctClass(pc)} style={{ width: pc + '%' }} /></span>
                <span className="mx-part-v">{r.correct}/{r.total}</span>
              </div>
            );
          })}
        </div>
        <div className="mx-actions">
          <a className="mx-btn" href={courseHref}><i className="fas fa-arrow-left" /> Về khóa học</a>
          <button type="button" className="mx-btn" onClick={onRetake}><i className="fas fa-rotate-left" /> Thi lại</button>
        </div>
      </div>

      <div className="mx-card">
        <h2 className="mx-h2">Xem lại bài làm</h2>
        <div className="mx-tabs" role="tablist">
          {exam.parts.map((p) => (
            <button key={p.key} type="button" role="tab" aria-selected={tab === p.key} className={'mx-tab' + (tab === p.key ? ' is-on' : '')} onClick={() => setTab(p.key)}>
              {PART_ICON[p.key]} {p.title}
            </button>
          ))}
        </div>
        {tab === 'listening' && exam.audio.map((a) => (
          <details key={a.key} className="mx-details">
            <summary>{a.title} — nghe lại & transcript</summary>
            <AudioCard a={a} review />
            <div className="mx-transcript">{(a.transcript || '').split('\n').map((l, i) => {
              const m = /^([^:]{1,24}):\s(.*)$/.exec(l);
              return <p key={i}>{m ? <><b>{m[1]}:</b> {m[2]}</> : l}</p>;
            })}</div>
          </details>
        ))}
        {inPart.map((ex) => {
          if (ex.examPart === 'writing') return <WritingReview key={ex.code} ex={ex} />;
          const text = ex.stimulus && ex.stimulus.text;
          const showText = text && !seenText.has(text) && seenText.add(text);
          return (
            <Fragment key={ex.code}>
              {showText && (
                <details className="mx-details">
                  <summary>{ex.stimulus.caption || 'Bài đọc'} — đọc lại</summary>
                  <Rich text={text} className="mx-passage" />
                </details>
              )}
              <section className="mx-ex">
                <h3 className="mx-ex-t">{ex.title}</h3>
                {ex.type === 'mcq' && mcqLayout(ex) === 'shared' && (
                  <ul className="mx-list">{(ex.items[0].options || []).map((o) => <li key={o.id}><b>{o.id}</b> {o.text}</li>)}</ul>
                )}
                <ol className="mx-qs">
                  {ex.items.map((it, i) => <ReviewItem key={it.id} ex={ex} it={it} n={startOf[ex.code] + i} />)}
                </ol>
              </section>
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
