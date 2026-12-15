import { useEffect, useState } from 'react';
import { enablePush, permission, pushState, support } from '../../utils/push';
import { siteToast } from '../../utils/shell';

// 🔔 Invitation on the home page to switch on notifications (once per
// browser; "Để sau" hides it 14 days). Students only, only where the
// browser can do it, never once allowed or blocked.
const HIDE_KEY = 'ews_push_prompt_until';
const HIDE_MS = 14 * 864e5;

export default function PushPromptCard() {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [show] = useState(() => {
    if (window.AuthService?.getUser?.()?.role !== 'student') return false;
    if (Number(localStorage.getItem(HIDE_KEY) || 0) > Date.now()) return false;
    const sup = support();
    return sup === 'ios-install' || (sup === 'ok' && permission() !== 'denied');
  });
  useEffect(() => {
    if (!show) return undefined;
    let alive = true;
    pushState().then((s) => { if (alive) setSt(s); }).catch(() => {});
    return () => { alive = false; };
  }, [show]);
  if (!show || !st || !st.server.enabled || st.here) return null;

  const later = () => { localStorage.setItem(HIDE_KEY, String(Date.now() + HIDE_MS)); setSt(null); };
  const ios = support() === 'ios-install';
  const enable = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await enablePush(st.server.publicKey);
      siteToast('Đã bật thông báo 🔔 — Dan sẽ nhắc bạn giờ học', 'success');
      setSt(await pushState());
    } catch (e) {
      siteToast(e.message || 'Chưa bật được thông báo', 'error', 8000);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="rmt-card push-invite" aria-label="Bật thông báo">
      <span className="rmt-ico">🔔</span>
      <span className="rmt-body">
        <b>Bật thông báo để không lỡ giờ học</b>
        {ios
          ? <span>Trên iPhone: bấm <b>Chia sẻ</b> → <b>Thêm vào MH chính</b>, mở web từ biểu tượng đó rồi bật trong <a href="/app/profile?tab=notify">Hồ sơ › Thông báo</a>.</span>
          : <span>Dan nhắc bạn khi phiên từ vựng mở, khi còn buổi lộ trình chưa học và khi thầy cô nhắn tin — kể cả lúc không mở web.</span>}
      </span>
      <span className="push-invite-actions">
        {!ios && <button type="button" className="btn btn-primary btn-sm" id="push-invite-on" disabled={busy} onClick={enable}>Bật ngay</button>}
        <button type="button" className="btn btn-outline btn-sm" onClick={later}>Để sau</button>
      </span>
    </section>
  );
}
