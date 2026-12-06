import { scrollToId } from './hooks';
import { STATUS, band } from '../../utils/parent';

export function Section({ id, icon, title, head, children }) {
  return (
    <div id={id}>
      <section className="ph-section">
        <div className="ph-section-head">
          <h2 className="ph-section-title"><i className={`fas ${icon}`}></i> {title}</h2>
          {head}
        </div>
        {children}
      </section>
    </div>
  );
}

export const Empty = ({ children }) => <div className="ph-empty">{children}</div>;

export const RetryButton = ({ onClick }) => (
  <button className="btn btn-ghost btn-sm ph-retry" type="button" onClick={onClick}>
    <i className="fas fa-rotate-right"></i> Thử lại
  </button>
);

// Loading / failed body of a section, or its content
export function SectionBody({ load, children }) {
  if (load.status === 'loading') return <div className="ph-section-body"><Empty>Đang tải…</Empty></div>;
  if (load.status === 'error') {
    return (
      <div className="ph-section-body">
        <Empty>Không tải được dữ liệu.{load.retry && <>{' '}<RetryButton onClick={load.retry} /></>}</Empty>
      </div>
    );
  }
  return children(load.data);
}

export function StatusPill({ status }) {
  const st = STATUS[status];
  if (!st) return null;
  return <span className={`ph-status ${st.cls}`}><i className={`fas ${st.icon}`}></i> {st.text}</span>;
}

const tone = (t, v) => (t && v > 0 ? ` ph-tone-${t}` : '');
const shown = (v) => (v == null ? '…' : String(v));

export function SumRow({ label, value, tone: t }) {
  return <div className={`ph-sum-row${tone(t, value)}`}><span>{label}</span><b>{shown(value)}</b></div>;
}

// One overview card per topic: the headline number big, then every count
// that makes it up on its own labelled line. Clicking jumps to the section.
export function SumCard({ icon, title, bigLabel, bigValue, bigTone, rows, foot, target }) {
  return (
    <a className="ph-sum" href={'#' + target}
      onClick={(e) => { if (scrollToId(target)) e.preventDefault(); }}>
      <div className="ph-sum-head">
        <span><i className={`fas ${icon}`}></i> {title}</span>
        <span className="ph-sum-more">Xem chi tiết <i className="fas fa-chevron-down"></i></span>
      </div>
      <div className={`ph-sum-big${tone(bigTone, bigValue)}`}>
        <span className="ph-sum-num">{shown(bigValue)}</span><span className="ph-sum-label">{bigLabel}</span>
      </div>
      {rows && <div className="ph-sum-rows">{rows}</div>}
      {foot && <div className={`ph-sum-foot ph-tone-${foot.tone}`}><i className={`fas ${foot.icon}`}></i> {foot.text}</div>}
    </a>
  );
}

export function Note({ label, text }) {
  return text ? <div className="ph-note"><b>{label}</b>{text}</div> : null;
}

export function Chips({ list }) {
  const items = list.filter((x) => x[1] != null);
  if (!items.length) return null;
  return <div className="ph-chips">{items.map(([k, v]) => <span key={k} className="ph-chip">{k} {band(v)}</span>)}</div>;
}
