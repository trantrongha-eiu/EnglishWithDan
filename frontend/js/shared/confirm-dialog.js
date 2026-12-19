/**
 * shared/confirm-dialog.js — ConfirmDialogService
 *
 * Single source of truth for the "are you sure?" confirmation prompt,
 * replacing dashboard.js's confirm2() (which depended on static markup
 * baked into dashboard.html) and inbox.js's showConfirm() (which built its
 * own one-off modal DOM with inline styles).
 *
 * Builds its own modal on first use via css/components.css's
 * .modal-overlay/.modal-box/.modal-body/.modal-footer classes (Phase 2) —
 * no page-specific markup required, so this is safe to use on any page.
 *
 * Both original call signatures are preserved as aliases so no call site
 * needed to change:
 *   confirm2(title, msg, onOk)       — dashboard.js's 7 call sites
 *   showConfirm(msg, onOk)           — inbox.js's 2 call sites
 */
(function () {
  'use strict';

  function ensureHiddenRule() {
    // The modal is shown/hidden purely by toggling this class, but a
    // generic `.hidden { display: none }` utility isn't defined on every
    // page that loads this shared script (only dashboard.css/speaking.css
    // happen to define one) — on pages like inbox.html/writing.html that
    // don't, toggling the class was a no-op and the dialog could never
    // close. Inject the rule ourselves so this component works on any page
    // regardless of what else is loaded, per its own "safe to use on any
    // page" contract.
    if (document.getElementById('shared-confirm-modal-style')) return;
    var style = document.createElement('style');
    style.id = 'shared-confirm-modal-style';
    style.textContent = '#shared-confirm-modal.hidden { display: none !important; }';
    document.head.appendChild(style);
  }

  // <html data-dialogs> while a dialog is up — peer-chat-widget.js hides its
  // 💡/💬 corner buttons (they sat on this dialog's buttons on phones)
  function syncDialogs() {
    var n = document.querySelectorAll('[data-ews-dialog]').length;
    if (n) document.documentElement.setAttribute('data-dialogs', String(n));
    else document.documentElement.removeAttribute('data-dialogs');
  }

  function ensureModal() {
    var modal = document.getElementById('shared-confirm-modal');
    if (modal) return modal;

    ensureHiddenRule();
    modal = document.createElement('div');
    modal.id = 'shared-confirm-modal';
    modal.className = 'modal-overlay hidden';
    modal.innerHTML =
      '<div class="modal-box modal-sm" role="dialog" aria-modal="true" aria-labelledby="shared-confirm-title">' +
        '<div class="modal-body" style="text-align:center;padding-top:24px">' +
          '<h3 id="shared-confirm-title" style="margin-bottom:8px"></h3>' +
          '<p id="shared-confirm-msg" style="color:var(--text2);font-size:14px"></p>' +
        '</div>' +
        '<div class="modal-footer" style="justify-content:center">' +
          '<button class="btn btn-ghost" id="shared-confirm-cancel">Hủy</button>' +
          '<button class="btn" id="shared-confirm-ok"></button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);

    var _triggerEl = null;
    function close() {
      modal.classList.add('hidden');
      modal.classList.remove('open');
      modal.removeAttribute('data-ews-dialog');
      syncDialogs();
      if (_triggerEl && typeof _triggerEl.focus === 'function') _triggerEl.focus();
    }
    modal._close = close;
    modal._captureTrigger = function () { _triggerEl = document.activeElement; };
    modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
    modal.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

    return modal;
  }

  window.confirmDialog = function (title, message, onOk, opts) {
    opts = opts || {};
    var modal = ensureModal();
    modal._captureTrigger();
    document.getElementById('shared-confirm-title').textContent = title;
    document.getElementById('shared-confirm-msg').textContent = message;
    var okBtn = document.getElementById('shared-confirm-ok');
    okBtn.textContent = opts.confirmLabel || 'Xóa';
    // Red/danger by default (matches every existing call site, all
    // destructive deletes) — non-destructive confirmations (switch mode,
    // restart, etc.) can opt into a neutral style via opts.confirmClass.
    okBtn.className = 'btn ' + (opts.confirmClass || 'btn-danger');
    okBtn.onclick = function () { modal._close(); onOk(); };
    document.getElementById('shared-confirm-cancel').onclick = modal._close;
    modal.classList.remove('hidden');
    // speaking.css (and listening.css) show a .modal-overlay only with .open —
    // without it the Speaking run's "Thoát" confirm never appeared (2026-12-19).
    modal.classList.add('open');
    modal.setAttribute('data-ews-dialog', '');
    syncDialogs();
    // Cancel gets initial focus, not the (usually destructive) confirm
    // button — a keyboard/screen-reader user hitting Enter immediately
    // after the dialog opens shouldn't accidentally confirm a delete.
    document.getElementById('shared-confirm-cancel').focus();
  };

  // Back-compat aliases — exact original button labels preserved.
  window.confirm2 = function (title, msg, onOk) {
    window.confirmDialog(title, msg, onOk, { confirmLabel: 'Confirm delete' });
  };
  window.showConfirm = function (msg, onOk) {
    window.confirmDialog('Xác nhận', msg, onOk, { confirmLabel: 'Xóa' });
  };
})();
