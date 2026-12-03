import { HW, daysFromToday, fmtDate, groupHomework } from '../../utils/parent';
import { Empty } from './Parts';

function Deadline({ a }) {
  if (!a.deadline) return 'Không có hạn nộp';
  const base = 'Hạn ' + fmtDate(a.deadline);
  if (a.status === 'completed') return base;
  const n = daysFromToday(a.deadline);
  if (a.status === 'overdue') return <>{base} · <b className="ph-tone-bad">{n < 0 ? 'quá hạn ' + (-n) + ' ngày' : 'đã quá hạn'}</b></>;
  if (n <= 0) return <>{base} · <b className="ph-tone-warn">hết hạn hôm nay</b></>;
  if (n === 1) return <>{base} · <b className="ph-tone-warn">còn 1 ngày</b></>;
  return base + ' · còn ' + n + ' ngày';
}

function HwRow({ a }) {
  const st = HW[a.status] || HW.not_started;
  return (
    <li className="ph-row">
      <div className="ph-row-main">
        <div className="ph-row-title">{a.title}</div>
        <div className="ph-row-sub">
          {a.className} · <Deadline a={a} />
          {a.archived && a.status === 'overdue' && ' · giáo viên đã đóng bài, vẫn tính là thiếu'}
          {a.late && <> · <b className="ph-tone-warn">nộp trễ</b> (làm bù sau hạn — 2 bài trễ tính 1 bài thiếu)</>}
        </div>
      </div>
      <div className="ph-row-side">
        <span className={`ph-status ${st.cls}`}>{st.text}</span>
        {!!a.total && <div className="ph-row-sub">Xong {a.done}/{a.total} phần</div>}
      </div>
    </li>
  );
}

function Group({ tone, icon, title, hint, items, emptyText, collapsed }) {
  const head = <><span className="ph-group-title"><i className={`fas ${icon}`}></i> {title}</span><span className="ph-count">{items.length}</span></>;
  const body = (
    <div className="ph-group-body">
      {hint && items.length > 0 && <div className="ph-group-hint">{hint}</div>}
      {items.length
        ? <ul className="ph-list">{items.map((a, i) => <HwRow key={a._id || i} a={a} />)}</ul>
        : <Empty>{emptyText}</Empty>}
    </div>
  );
  if (collapsed && items.length) {
    return (
      <details className={`ph-group ph-tone-${tone}`}>
        <summary className="ph-group-head">{head}<span className="ph-group-toggle">Xem <i className="fas fa-chevron-down"></i></span></summary>
        {body}
      </details>
    );
  }
  return <div className={`ph-group ph-tone-${tone}`}><div className="ph-group-head">{head}</div>{body}</div>;
}

export function HomeworkHead({ list }) {
  if (!list?.length) return null;
  const done = list.filter((a) => a.status === 'completed').length;
  return <span className="ph-muted">Đã xong {done}/{list.length} bài</span>;
}

export function HomeworkBody({ list }) {
  if (!list.length) return <div className="ph-section-body"><Empty>Chưa có bài tập nào được giao.</Empty></div>;
  const g = groupHomework(list);
  return (
    <div className="ph-section-body ph-stack">
      <Group tone="bad" icon="fa-circle-exclamation" title="Còn thiếu — đã quá hạn"
        hint="Con vẫn làm bù được: làm xong thì bài không còn bị tính là thiếu." items={g.missed} emptyText="Không có bài nào bị thiếu." />
      <Group tone="warn" icon="fa-hourglass-half" title="Cần làm — chưa đến hạn" items={g.todo} emptyText="Không có bài nào đang chờ làm." />
      <Group tone="ok" icon="fa-circle-check" title="Đã hoàn thành" items={g.done} emptyText="Chưa có bài nào hoàn thành." collapsed />
    </div>
  );
}
