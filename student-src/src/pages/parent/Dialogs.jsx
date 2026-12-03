import { useState } from 'react';
import Modal from '../../components/Modal';
import { apiFetch } from '../../utils/api';
import { NOTIF_KIND, fmtWhen } from '../../utils/parent';
import { Empty } from './Parts';

// Thông báo: vắng học, bài quá hạn, học phí (backend parentNotifyService).
// A row jumps to the child + section it is about.
export function NotificationsDialog({ list, manyKids, onPick, onClose }) {
  return (
    <Modal size="modal-md" className="ph-notif-overlay" boxClassName="ph-notif-box" headTag="strong" onClose={onClose}
      title={<><i className="fas fa-bell"></i> Thông báo</>}>
      {list.length ? list.map((n, i) => {
        const k = NOTIF_KIND[n.kind] || NOTIF_KIND.tuition_reminder;
        return (
          <div key={n._id || i} className={`ph-notif ${k.cls}${n.read ? '' : ' ph-notif-unread'}`} role="button" tabIndex={0}
            onClick={() => onPick(n)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(n); } }}>
            <div className="ph-notif-icon"><i className={`fas ${k.icon}`}></i></div>
            <div className="ph-notif-main">
              <div className="ph-notif-title">{n.title}</div>
              {n.body && <div className="ph-notif-body">{n.body}</div>}
              <div className="ph-notif-meta">{manyKids ? n.studentName + ' · ' : ''}{fmtWhen(n.createdAt)}</div>
            </div>
          </div>
        );
      }) : <Empty>Chưa có thông báo nào.</Empty>}
    </Modal>
  );
}

// Optional: parents may keep the phone-number password; this is only for
// those who want their own.
export function PasswordDialog({ user, onDone, onClose }) {
  const [f, setF] = useState({ cur: '', nw: '', cf: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = (e) => {
    e.preventDefault();
    setError('');
    if (f.nw.length < 8) return setError('Mật khẩu mới phải có ít nhất 8 ký tự.');
    if (f.nw !== f.cf) return setError('Hai mật khẩu mới không khớp.');
    if (f.nw === f.cur) return setError('Mật khẩu mới phải khác mật khẩu hiện tại.');
    setBusy(true);
    apiFetch('/user/change-password', { method: 'PUT', body: JSON.stringify({ currentPassword: f.cur, newPassword: f.nw }) })
      .then((body) => { setBusy(false); onDone(body); })
      .catch((e2) => { setBusy(false); setError(e2?.message || 'Không đổi được mật khẩu.'); });
  };

  return (
    <Modal className="ph-pw-overlay" headTag="strong" onClose={onClose}
      title={<><i className="fas fa-key"></i> Đổi mật khẩu</>}
      footer={<button className="btn btn-primary btn-full" type="submit" form="phPwForm" disabled={busy}>Lưu mật khẩu</button>}>
      <form id="phPwForm" autoComplete="off" onSubmit={submit}>
        <div className="form-group">
          <label className="form-label" htmlFor="phPwCurrent">Mật khẩu hiện tại</label>
          <input className="form-control" id="phPwCurrent" type="password" required autoComplete="current-password" autoFocus value={f.cur} onChange={set('cur')} />
          {user.mustChangePassword && <small className="ph-muted">Nếu chưa đổi lần nào, mật khẩu hiện tại là số điện thoại của bạn.</small>}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="phPwNew">Mật khẩu mới (ít nhất 8 ký tự)</label>
          <input className="form-control" id="phPwNew" type="password" minLength={8} required autoComplete="new-password" value={f.nw} onChange={set('nw')} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="phPwConfirm">Nhập lại mật khẩu mới</label>
          <input className="form-control" id="phPwConfirm" type="password" minLength={8} required autoComplete="new-password" value={f.cf} onChange={set('cf')} />
        </div>
        {error && <div className="ph-pw-error">{error}</div>}
      </form>
    </Modal>
  );
}
