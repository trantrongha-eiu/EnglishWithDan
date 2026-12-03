import { MARK, fmtDay, fmtShort } from '../../utils/parent';
import { Empty, StatusPill } from './Parts';

function StatCell({ label, value, tone }) {
  return <div className={`ph-stat${tone && value > 0 ? ' ph-tone-' + tone : ''}`}><b>{String(value || 0)}</b><span>{label}</span></div>;
}

function Legend() {
  return (
    <div className="ph-legend">
      {['present', 'late', 'excused', 'absent'].map((k) => (
        <span key={k}><i className={MARK[k].cls}></i>{MARK[k].letter} {MARK[k].text}</span>
      ))}
      <span><i className="ph-sess-future"></i>Số = buổi chưa học</span>
    </div>
  );
}

function SessionChip({ s }) {
  const m = MARK[s.mark];
  const title = 'Buổi ' + s.sessionNumber + ' · ' + fmtShort(s.date);
  if (s.sessionStatus === 'cancelled') return <span className="ph-sess ph-sess-cancelled" title={title + ' · Hủy'}>–</span>;
  if (m) return <span className={`ph-sess ${m.cls}`} title={title + ' · ' + m.text}>{m.letter}</span>;
  return <span className="ph-sess" title={title + ' · Chưa học'}>{s.sessionNumber}</span>;
}

// Limits, spelled out in full sentences
function Notes({ c }) {
  const late = c.lateCount || 0;
  const lvl = c.attendanceLevel === 'fail' ? 'bad' : c.attendanceLevel === 'warn' ? 'warn' : 'ok';
  const hl = c.homeworkLevel === 'fail' ? 'bad' : 'warn';
  return (
    <>
      {!!c.maxAbsencesAllowed && (
        <div className={`ph-callout ph-tone-${lvl}`}>
          <i className={`fas ${lvl === 'ok' ? 'fa-circle-info' : 'fa-triangle-exclamation'}`}></i>
          <div>
            Số buổi nghỉ đã tính: <b>{c.absenceEquivalent}/{c.maxAbsencesAllowed}</b> buổi cho phép
            {late && c.lateToAbsenceRatio ? ` (cứ ${c.lateToAbsenceRatio} lần đi trễ tính 1 buổi nghỉ)` : ''}
            . Còn được nghỉ <b>{c.remainingAbsences}</b> buổi.
          </div>
        </div>
      )}
      {c.homeworkMissedCount > 0 && (
        <div className={`ph-callout ph-tone-${hl}`}>
          <i className="fas fa-triangle-exclamation"></i>
          <div>
            Lớp này con đang thiếu <b>{c.homeworkMissedCount}</b> bài tập
            {c.homeworkLateCount ? ` — gồm ${c.homeworkOverdueCount || 0} bài quá hạn chưa làm và ${c.homeworkLateCount} bài nộp trễ (cứ 2 bài nộp trễ tính 1 bài thiếu)` : ''}
            {c.homeworkFailThreshold ? ` (thiếu đến ${c.homeworkFailThreshold} bài sẽ không đạt khóa)` : ''}
            . Xem danh sách ở mục Bài tập về nhà.
          </div>
        </div>
      )}
    </>
  );
}

export function ClassCard({ c }) {
  const p = c.progress || {};
  const held = c.heldSessions || 0;
  const absent = c.absentTotal || 0;
  const late = c.lateCount || 0;
  const attended = Math.max(0, held - absent);
  const rate = held ? Math.round((attended / held) * 100) : null;
  const sessions = c.sessions || [];
  // Every missed / late session with its date — the "nghỉ hôm nào?" a parent asks
  const misses = sessions.filter((s) => s.sessionStatus !== 'cancelled' && (s.mark === 'absent' || s.mark === 'excused' || s.mark === 'late'));
  const hasMeta = c.teacherName || c.totalSessions || p.nextSession;

  return (
    <article className="ph-class">
      <div className="ph-class-top"><span className="ph-class-name">{c.className}</span><StatusPill status={c.status} /></div>
      {hasMeta && (
        <div className="ph-class-meta">
          {c.teacherName && <span><i className="fas fa-chalkboard-user"></i> GV: {c.teacherName}</span>}
          {!!c.totalSessions && <span><i className="fas fa-book-open"></i> Đã học {p.currentSessionOrdinal || held}/{c.totalSessions} buổi</span>}
          {p.nextSession && <span><i className="fas fa-clock"></i> Buổi tiếp theo: {fmtDay(p.nextSession.date)}{p.startTime ? ' · ' + p.startTime : ''}</span>}
        </div>
      )}
      <div className="ph-block">
        <div className="ph-block-title">Thống kê buổi học</div>
        <div className="ph-stats">
          <StatCell label="Buổi đã học" value={held} />
          <StatCell label="Có mặt đúng giờ" value={Math.max(0, held - absent - late)} />
          <StatCell label="Đi trễ" value={late} tone="warn" />
          <StatCell label="Vắng có phép" value={c.absentExcused} tone="info" />
          <StatCell label="Vắng không phép" value={c.absentUnexcused} tone="bad" />
        </div>
        {rate != null && (
          <>
            <div className="ph-bar" aria-hidden="true"><span style={{ width: rate + '%' }}></span></div>
            <div className="ph-muted">Tỉ lệ đi học {rate}% ({attended}/{held} buổi)</div>
          </>
        )}
        <Notes c={c} />
      </div>
      <div className="ph-block">
        <div className="ph-block-title">Các buổi nghỉ / đi trễ{misses.length > 0 && <> <span className="ph-count">{misses.length}</span></>}</div>
        {misses.length ? (
          <ul className="ph-miss-list">
            {misses.map((s) => (
              <li key={s.sessionNumber + '-' + s.date}>
                <span><b>Buổi {s.sessionNumber}</b> · {fmtDay(s.date)}</span>
                <span className={`ph-tag ${MARK[s.mark].cls}`}>{MARK[s.mark].text}</span>
              </li>
            ))}
          </ul>
        ) : <Empty>{held ? 'Con chưa nghỉ hay đi trễ buổi nào.' : 'Lớp chưa có buổi học nào.'}</Empty>}
      </div>
      {sessions.length > 0 && (
        <div className="ph-block">
          <div className="ph-block-title">Toàn bộ buổi học</div>
          <div className="ph-strip">{sessions.map((s) => <SessionChip key={s.sessionNumber + '-' + s.date} s={s} />)}</div>
          <Legend />
        </div>
      )}
    </article>
  );
}
