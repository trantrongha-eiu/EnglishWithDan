import { feeLabel, fmtVND } from '../../utils/parent';
import { Empty } from './Parts';

// Bank details + QR are shown whatever the fee state: parents may pay ahead,
// or before the centre has entered this month's fee.
function PayInfo({ pay }) {
  if (!pay.bankAccount && !pay.qrImageUrl) return null;
  return (
    <div className="ph-pay">
      <div className="ph-pay-info">
        <div className="ph-pay-title">Thông tin chuyển khoản</div>
        {pay.bankName && <div>Ngân hàng: <b>{pay.bankName}</b></div>}
        {pay.bankAccount && <div>Số tài khoản: <b>{pay.bankAccount}</b></div>}
        {pay.accountName && <div>Chủ tài khoản: <b>{pay.accountName}</b></div>}
        {pay.paymentNote && <div className="ph-muted">{pay.paymentNote}</div>}
      </div>
      {pay.qrImageUrl && (
        <a className="ph-qr-wrap" href={pay.qrImageUrl} target="_blank" rel="noopener">
          <img className="ph-qr" src={pay.qrImageUrl} alt="Mã QR chuyển khoản" />
          <span className="ph-row-sub">Quét mã để chuyển khoản · bấm để mở ảnh lớn / lưu ảnh</span>
        </a>
      )}
    </div>
  );
}

export function TuitionBody({ body }) {
  const fees = body.fees || [];
  const unpaid = fees.filter((f) => !f.isPaid);
  const paidCount = fees.length - unpaid.length;
  const total = unpaid.reduce((s, f) => s + (f.amount || 0), 0);
  const pay = <PayInfo pay={body.payment || {}} />;

  if (!fees.length) {
    return <div className="ph-section-body"><Empty>Chưa có khoản học phí nào.</Empty>{pay}</div>;
  }
  if (!unpaid.length) {
    return (
      <div className="ph-section-body">
        <span className="ph-status ph-status-ok"><i className="fas fa-circle-check"></i> Đã đóng đủ học phí</span>
        <div className="ph-row-sub" style={{ marginTop: 6 }}>{paidCount} khoản đã đóng</div>
        {pay}
      </div>
    );
  }
  return (
    <div className="ph-section-body">
      <div className="ph-debt"><span>Còn cần đóng</span><span className="ph-debt-amount">{fmtVND(total)}</span></div>
      <ul className="ph-list">
        {unpaid.map((f, i) => (
          <li key={f._id || i} className="ph-row">
            <div className="ph-row-main">
              <div className="ph-row-title">{feeLabel(f)}</div>
              {f.note && <div className="ph-row-sub">{f.note}</div>}
            </div>
            <div className="ph-row-side">
              <b>{fmtVND(f.amount)}</b>
              <div className="ph-row-sub">{f.studentNotified ? 'Đang chờ trung tâm xác nhận' : 'Chưa đóng'}</div>
            </div>
          </li>
        ))}
      </ul>
      {paidCount > 0 && <div className="ph-row-sub">{paidCount} khoản khác đã đóng</div>}
      {pay}
    </div>
  );
}
