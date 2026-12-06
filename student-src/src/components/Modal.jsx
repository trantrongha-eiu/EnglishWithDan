import { useEffect } from 'react';
import { useDialogMark } from '../utils/dialogs';

// Same markup/classes as the static pages' modals (.modal-overlay/.modal-box
// in components.css), so it looks identical.
// className / boxClassName: extra classes on the overlay / box; headTag: the
// title's element (the parent page's modals had <strong>, not <h3>).
export default function Modal({ title, onClose, children, footer, size = 'modal-sm', className = '', boxClassName = '', headTag: Head = 'h3' }) {
  useDialogMark();
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      // a confirm opened on top takes the key (it closes first)
      if (document.querySelector('.modal-overlay [role="alertdialog"]')) return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className={`modal-overlay ${className}`.trim()} data-ews-dialog="" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal-box ${size} ${boxClassName}`.trim()} role="dialog" aria-modal="true">
        {title && (
          <div className="modal-header">
            <Head>{title}</Head>
            <button className="modal-close" aria-label="Đóng" onClick={onClose}>×</button>
          </div>
        )}
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, message, confirmLabel = 'Xác nhận xoá', confirmClass = 'btn-danger', onConfirm, onClose, onCancel }) {
  const cancel = onCancel || onClose; // Huỷ / Esc / click outside
  useDialogMark();
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); cancel(); } };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [cancel]);
  return (
    <div className="modal-overlay" data-ews-dialog="" onMouseDown={(e) => { if (e.target === e.currentTarget) cancel(); }}>
      <div className="modal-box modal-sm" role="alertdialog" aria-modal="true">
        <div className="modal-body" style={{ textAlign: 'center', padding: '28px 24px' }}>
          <div className="danger-icon">⚠️</div>
          <h3 style={{ marginBottom: 8 }}>{title}</h3>
          <p style={{ color: 'var(--text2)', fontSize: 14 }}>{message}</p>
        </div>
        <div className="modal-footer">
          <button className="btn btn-ghost" onClick={cancel}>Huỷ</button>
          <button className={`btn ${confirmClass}`} onClick={() => { onClose(); onConfirm(); }} autoFocus>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
