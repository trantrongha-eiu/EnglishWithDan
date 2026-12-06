import { useEffect } from 'react';

// <html data-dialogs> while any dialog is up (elements marked
// data-ews-dialog; js/shared/duel.js + confirm-dialog.js do the same): the
// 💡/💬 corner buttons of js/shared/peer-chat-widget.js hide instead of
// sitting on the dialog's buttons on a phone.
export function syncDialogs() {
  const n = document.querySelectorAll('[data-ews-dialog]').length;
  if (n) document.documentElement.setAttribute('data-dialogs', String(n));
  else document.documentElement.removeAttribute('data-dialogs');
}

// For a dialog component: recount once it is in the page and after it left
export function useDialogMark() {
  useEffect(() => {
    syncDialogs();
    return () => { setTimeout(syncDialogs, 0); };
  }, []);
}
