import { SCORE_TABS, band, fmtDate } from '../../utils/parent';
import { Chips, Empty, Note } from './Parts';

function Side({ big, label }) {
  return <div className="ph-row-side"><div className="ph-band">{big}</div><div className="ph-row-sub">{label}</div></div>;
}

function MockRow({ r: m }) {
  return (
    <li className="ph-row">
      <div className="ph-row-main">
        <div className="ph-row-title">Thi thử 4 kỹ năng</div>
        <div className="ph-row-sub">{fmtDate(m.date)}{m.status === 'awaiting-grading' ? ' · Đang chờ chấm' : ''}</div>
        <Chips list={[['L', m.bands?.listening], ['R', m.bands?.reading], ['W', m.bands?.writing], ['S', m.bands?.speaking]]} />
        <Note label="Nhận xét của giáo viên" text={m.teacherNote} />
      </div>
      <Side big={band(m.overallBand)} label="Overall" />
    </li>
  );
}

function RLRow({ r }) {
  const tags = [fmtDate(r.date), r.partial ? 'Làm một phần' : '', r.simulation ? 'Chế độ thi thật' : ''].filter(Boolean).join(' · ');
  return (
    <li className="ph-row">
      <div className="ph-row-main"><div className="ph-row-title">{r.name}</div><div className="ph-row-sub">{tags}</div></div>
      <Side big={r.correct + '/' + r.total} label={r.partial || !r.band ? 'câu đúng' : 'Band ' + band(r.band)} />
    </li>
  );
}

function WritingRow({ r: w }) {
  return (
    <li className="ph-row">
      <div className="ph-row-main">
        <div className="ph-row-title">{w.name}</div>
        <div className="ph-row-sub">Nộp {fmtDate(w.date)}{w.gradedAt ? ' · Chấm ' + fmtDate(w.gradedAt) : ''}</div>
        <Chips list={[['Task 1', w.task1Band], ['Task 2', w.task2Band]]} />
        <Note label="Nhận xét của giáo viên" text={w.teacherNote} />
        <Note label="Task 1" text={w.task1Comment} />
        <Note label="Task 2" text={w.task2Comment} />
      </div>
      <Side big={band(w.overallBand)} label="Band" />
    </li>
  );
}

function SpeakingRow({ r: s }) {
  const teacher = s.teacherBand != null; // the teacher's band wins over the AI's
  return (
    <li className="ph-row">
      <div className="ph-row-main">
        <div className="ph-row-title">{s.topic || 'Speaking'} <span className="ph-muted">· Part {String(s.part || '')}</span></div>
        <div className="ph-row-sub">
          {fmtDate(s.date)}{s.reviewedAt ? ' · Giáo viên đã chấm' : ' · Chấm tự động (AI)'}{s.provisional ? ' · chưa tính phát âm' : ''}
        </div>
        <Chips list={[['Trôi chảy', s.fluency], ['Từ vựng', s.vocabulary], ['Ngữ pháp', s.grammar], ['Phát âm', s.pronunciation]]} />
        <Note label="Nhận xét của giáo viên" text={s.teacherNote} />
      </div>
      <Side big={band(teacher ? s.teacherBand : s.overallBand)} label={teacher ? 'Band GV' : 'Band AI'} />
    </li>
  );
}

const ROW = { mock: MockRow, reading: RLRow, listening: RLRow, writing: WritingRow, speaking: SpeakingRow };

export function Scores({ data, tab, onTab }) {
  const rows = data[tab];
  const Row = ROW[tab];
  return (
    <>
      <div className="ph-tabs" role="tablist">
        {SCORE_TABS.map(([k, label]) => (
          <button key={k} className={`ph-tab${k === tab ? ' active' : ''}`} role="tab" type="button" onClick={() => onTab(k)}>
            {label} <span className="ph-tab-count">{data[k].length}</span>
          </button>
        ))}
      </div>
      <div className="ph-section-body">
        {rows.length
          ? <ul className="ph-list">{rows.map((r, i) => <Row key={r._id || i} r={r} />)}</ul>
          : <Empty>{tab === 'writing' ? 'Chưa có bài Writing nào được giáo viên chấm.' : 'Chưa có bài làm nào trong 3 tháng gần nhất.'}</Empty>}
      </div>
    </>
  );
}
