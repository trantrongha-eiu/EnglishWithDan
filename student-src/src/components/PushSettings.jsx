import { useCallback, useEffect, useState } from 'react';
import { disablePush, enablePush, isIos, permission, pushState, sendTestPush, setPushPrefs, support } from '../utils/push';
import { siteToast } from '../utils/shell';

// 🔔 Thông báo — Hồ sơ › Thông báo (/app/profile?tab=notify): switch Web Push
// on/off for THIS browser, choose the kinds, send a test.
export default function PushSettings() {
  const [st, setSt] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const sup = support();

  const load = useCallback(() => pushState()
    .then((s) => { setErr(''); setSt(s); })
    .catch((e) => setErr(e.message || 'Không tải được cài đặt thông báo')), []);
  useEffect(() => { load(); }, [load]);

  async function run(fn, okMsg) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      if (okMsg) siteToast(okMsg, 'success');
      setSt(await pushState());
    } catch (e) {
      siteToast(e.message || 'Chưa làm được, thử lại nhé', 'error', 8000);
    } finally {
      setBusy(false);
    }
  }

  if (err) return <div className="card"><div className="card-body"><p>{err}</p><button className="btn btn-outline" onClick={load}>Thử lại</button></div></div>;
  if (!st) return <div className="card"><div className="card-body">Đang tải…</div></div>;

  const { server, here } = st;
  const prefs = server.prefs || { reminders: true, messages: true };
  const others = Math.max(0, (server.devices || []).length - (here ? 1 : 0));

  return (
    <div className="card push-settings">
      <div className="card-header"><span style={{ fontWeight: 700 }}><i className="fas fa-bell" /> Thông báo trên điện thoại / máy tính</span></div>
      <div className="card-body">
        <p className="push-lead">Nhận nhắc ngay cả khi không mở web: <b>giờ học từ vựng</b>, <b>buổi lộ trình còn thiếu</b> (19:30) và <b>tin nhắn mới</b> từ thầy cô. Không gửi gì từ 22:30 đến 6:30.</p>

        {!server.enabled && <p className="push-note">⚠️ Máy chủ chưa bật thông báo đẩy — thầy Dan sẽ bật sớm.</p>}

        {server.enabled && sup === 'ios-install' && (
          <div className="push-note">
            📱 <b>Trên iPhone/iPad</b>, thông báo chỉ chạy khi mở web từ <b>Màn hình chính</b>: bấm nút <b>Chia sẻ</b> (ô vuông có mũi tên) → <b>Thêm vào MH chính</b>, mở biểu tượng EnglishWithDan vừa thêm, đăng nhập rồi vào lại trang này.
          </div>
        )}
        {server.enabled && sup === 'unsupported' && <p className="push-note">Trình duyệt này không hỗ trợ thông báo. Thử Chrome, Edge, Firefox hoặc Safari mới.</p>}

        {server.enabled && sup === 'ok' && (
          <div className="push-row">
            <span className={`push-state${here ? ' on' : ''}`}>{here ? '✅ Đang bật trên thiết bị này' : '🔕 Chưa bật trên thiết bị này'}</span>
            {here
              ? <button className="btn btn-outline" disabled={busy} onClick={() => run(disablePush, 'Đã tắt thông báo trên thiết bị này')}>Tắt</button>
              : <button className="btn btn-primary" id="push-enable" disabled={busy} onClick={() => run(() => enablePush(server.publicKey), 'Đã bật thông báo 🔔')}><i className="fas fa-bell" /> Bật thông báo</button>}
            {here && <button className="btn btn-outline" disabled={busy} onClick={() => run(sendTestPush, 'Đã gửi — xem thông báo trên máy nhé')}>Gửi thử</button>}
          </div>
        )}
        {server.enabled && sup === 'ok' && !here && permission() === 'denied' && (
          <p className="push-note">Trình duyệt đang chặn thông báo của trang này. Bấm biểu tượng 🔒 cạnh địa chỉ web → Thông báo → <b>Cho phép</b>{isIos() ? '' : ', rồi tải lại trang'}.</p>
        )}
        {others > 0 && <p className="push-muted">Đang bật thêm trên {others} thiết bị khác.</p>}

        {server.enabled && (
          <div className="push-kinds">
            <label><input type="checkbox" checked={prefs.reminders} disabled={busy}
              onChange={(e) => run(() => setPushPrefs({ reminders: e.target.checked }))} /> Nhắc học (phiên từ vựng, lộ trình buổi tối)</label>
            <label><input type="checkbox" checked={prefs.messages} disabled={busy}
              onChange={(e) => run(() => setPushPrefs({ messages: e.target.checked }))} /> Tin nhắn mới trong Hộp thư</label>
          </div>
        )}
      </div>
    </div>
  );
}
