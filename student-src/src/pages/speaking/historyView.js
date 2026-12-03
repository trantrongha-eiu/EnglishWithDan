// Which History tab is open (Bài đã làm / Sổ lỗi). Links elsewhere on the
// page ("Sổ lỗi" on the home page) open History straight onto a tab.
import * as E from './engine';

const listeners = new Set();

export function onHistoryView(fn) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function openHistoryView(view) {
  E.goHistory();
  listeners.forEach((fn) => fn(view));
}
