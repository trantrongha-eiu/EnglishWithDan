import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../utils/api';
import { NOTIF_KIND } from '../utils/parent';
import { scrollToId } from './parent/hooks';
import { Empty, RetryButton } from './parent/Parts';
import Child from './parent/Child';
import { NotificationsDialog, PasswordDialog } from './parent/Dialogs';

// Phụ huynh: /app/parent.html, shown as /parent.html (was parent.html +
// js/parent.js). A read-only view of a parent's linked children (backend
// routes/parent.js): attendance, homework, scores, tuition, plus the alerts
// bell. Its own page: the student shell polls APIs a parent token can't call.
// parent.jsx already sent anyone who isn't a parent elsewhere.

const AS = () => window.AuthService;
const CHILD_KEY = 'parentChildId';

function savedChild() {
  try { return localStorage.getItem(CHILD_KEY); } catch { return null; }
}

export default function Parent({ user: initialUser }) {
  const [user, setUser] = useState(initialUser);
  const [children, setChildren] = useState(null); // null = loading
  const [failed, setFailed] = useState(false);
  const [childId, setChildId] = useState(null);
  const [scoreTab, setScoreTab] = useState('mock');
  const [notif, setNotif] = useState(null); // null = bell hidden
  const [dialog, setDialog] = useState(null); // { kind: 'notif', list } | { kind: 'pw' }
  const bell = useRef(null);
  const pendingScroll = useRef(null);

  const loadChildren = useCallback(() => {
    apiFetch('/parent/children')
      .then((b) => {
        const list = b.children || [];
        setChildren(list);
        if (!list.length) return;
        const saved = savedChild();
        setChildId(String((list.find((c) => String(c._id) === saved) || list[0])._id));
      })
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    apiFetch('/parent/notifications')
      .then((b) => setNotif({ list: b.notifications || [], unread: b.unreadCount || 0 }))
      .catch(() => { /* the bell is optional: the page works without it */ });
    loadChildren();
  }, [loadChildren]);

  useEffect(() => {
    if (!childId) return;
    try { localStorage.setItem(CHILD_KEY, childId); } catch { /* storage off */ }
    // A notification for another child: jump once its page is drawn
    if (pendingScroll.current) {
      const target = pendingScroll.current;
      pendingScroll.current = null;
      const t = setTimeout(() => scrollToId(target), 300);
      return () => clearTimeout(t);
    }
  }, [childId]);

  const openNotifications = useCallback(() => {
    // the list as it was: rows read just now stay marked as new while open
    setDialog({ kind: 'notif', list: notif?.list || [] });
    if (!notif?.unread) return;
    apiFetch('/parent/notifications/read', { method: 'POST' })
      .then(() => setNotif((n) => ({ list: n.list.map((x) => ({ ...x, read: true })), unread: 0 })))
      .catch(() => { /* stays unread; retried next open */ });
  }, [notif]);

  const closeNotifications = useCallback(() => { setDialog(null); bell.current?.focus(); }, []);
  const closeDialog = useCallback(() => setDialog(null), []);

  // Jump to the child + section the alert is about
  const pickNotification = (n) => {
    closeNotifications();
    const target = (NOTIF_KIND[n.kind] || {}).target;
    const sid = String(n.studentId);
    if (sid !== childId && children?.some((c) => String(c._id) === sid)) {
      pendingScroll.current = target;
      setChildId(sid);
    } else {
      scrollToId(target);
    }
  };

  const passwordChanged = (body) => {
    // The change revokes old tokens; keep this session on the fresh one
    if (body.token) AS().setToken(body.token);
    const next = { ...user, mustChangePassword: false };
    AS().setUser(next);
    setUser(next);
    setDialog(null);
    window.showToast?.('Đã đổi mật khẩu', 'success');
  };

  const child = children?.find((c) => String(c._id) === childId);
  const kids = children && children.length > 1 && (
    <div className="ph-kids" role="tablist">
      {children.map((c) => {
        const alert = c.status === 'failed' || c.status === 'warning' || c.homeworkMissed > 0;
        return (
          <button key={c._id} className={`ph-kid${String(c._id) === childId ? ' active' : ''}`} role="tab" type="button"
            onClick={() => { if (String(c._id) !== childId) setChildId(String(c._id)); }}>
            {c.name}{alert && <span className="ph-kid-dot" title="Cần chú ý"></span>}
          </button>
        );
      })}
    </div>
  );

  let main;
  if (failed) {
    main = (
      <div className="ph-section"><div className="ph-section-body">
        <Empty>Không tải được danh sách học sinh. <RetryButton onClick={() => { setFailed(false); loadChildren(); }} /></Empty>
      </div></div>
    );
  } else if (!children) {
    main = <div className="ph-loading"><div className="spinner"></div><div>Đang tải…</div></div>;
  } else if (!children.length) {
    main = (
      <div className="ph-section"><div className="ph-section-body">
        <p><b>Chưa có học sinh nào được liên kết với tài khoản này.</b></p>
        <p className="ph-muted">Vui lòng liên hệ giáo viên hoặc trung tâm để được liên kết với tài khoản của con.</p>
      </div></div>
    );
  } else if (child) {
    main = <Child key={childId} child={child} kids={kids} unread={notif?.unread || 0} onAlert={openNotifications}
      scoreTab={scoreTab} onScoreTab={setScoreTab} />;
  }

  const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username || '';
  return (
    <>
      <header className="ph-header">
        <div className="ph-brand"><i className="fas fa-graduation-cap"></i> <span className="ph-brand-name">EnglishWithDan</span> <span className="ph-brand-tag">Phụ huynh</span></div>
        <div className="ph-header-right">
          {notif && (
            <button className="ph-bell" type="button" aria-label="Thông báo" ref={bell} onClick={openNotifications}>
              <i className="fas fa-bell"></i>
              {notif.unread > 0 && <span className="ph-bell-badge">{notif.unread > 9 ? '9+' : String(notif.unread)}</span>}
            </button>
          )}
          <span className="ph-user">{name}</span>
          <button className="btn btn-ghost btn-sm" type="button" aria-label="Đổi mật khẩu" onClick={() => setDialog({ kind: 'pw' })}>
            <i className="fas fa-key"></i> <span className="ph-hide-sm">Đổi mật khẩu</span>
          </button>
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => AS().logout()}>
            <i className="fas fa-right-from-bracket"></i> <span className="ph-hide-sm">Đăng xuất</span>
          </button>
        </div>
      </header>

      <main className="ph-main">{main}</main>

      {dialog?.kind === 'notif' && (
        <NotificationsDialog list={dialog.list} manyKids={(children?.length || 0) > 1}
          onPick={pickNotification} onClose={closeNotifications} />
      )}
      {dialog?.kind === 'pw' && <PasswordDialog user={user} onDone={passwordChanged} onClose={closeDialog} />}
    </>
  );
}
