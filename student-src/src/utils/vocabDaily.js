import { apiFetch } from './api';

// 📅 Học từ vựng bắt buộc — client side of backend services/vocabDailyService.js.
// Questions come from the server without their key; an answer sends only
// the picked option / typed text and the server grades it.

export const LEVELS = [
  { n: 1, name: 'Mới học', en: 'New / Learning', wait: '10 phút', color: '#ef4444' },
  { n: 2, name: 'Đang làm quen', en: 'Familiar', wait: '1 ngày', color: '#f97316' },
  { n: 3, name: 'Đã nhớ', en: 'Remembered', wait: '3 ngày', color: '#eab308' },
  { n: 4, name: 'Nhớ tốt', en: 'Well known', wait: '7 ngày', color: '#22c55e' },
  { n: 5, name: 'Thuộc kỹ', en: 'Mastered', wait: '14–30 ngày', color: '#2563eb' },
];

export const STEPS = [
  { key: 'review', label: 'Ôn từ sai & đến hạn' },
  { key: 'learn', label: 'Học từ mới' },
  { key: 'test', label: 'Kiểm tra' },
  { key: 'retry', label: 'Làm lại câu sai' },
];

export const dailyApi = {
  gate: () => apiFetch('/vocabbook/daily/gate'),
  status: () => apiFetch('/vocabbook/daily/status'),
  // "Bỏ qua phiên này": 1 lần / ngày, mở các bài khóa trong 3 giờ
  skip: () => apiFetch('/vocabbook/daily/skip', { method: 'POST', body: '{}' }),
  start: (body = {}) => apiFetch('/vocabbook/daily/start', { method: 'POST', body: JSON.stringify(body) }),
  session: (id) => apiFetch(`/vocabbook/daily/session/${id}`),
  seen: (id, wordIds) => apiFetch(`/vocabbook/daily/session/${id}/seen`, { method: 'POST', body: JSON.stringify({ wordIds }) }),
  answer: (id, body) => apiFetch(`/vocabbook/daily/session/${id}/answer`, { method: 'POST', body: JSON.stringify(body) }),
  word: (bookId, wordId) => apiFetch(`/vocabbook/daily/word/${bookId}/${wordId}`),
};

export function hhmm(d) {
  if (!d) return '';
  const t = new Date(d);
  return t.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

export function whenText(d) {
  if (!d) return '';
  const t = new Date(d);
  const now = new Date();
  const sameDay = t.toDateString() === now.toDateString();
  const tomorrow = new Date(now.getTime() + 864e5).toDateString() === t.toDateString();
  if (sameDay) return `hôm nay ${hhmm(t)}`;
  if (tomorrow) return `ngày mai ${hhmm(t)}`;
  return t.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }) + ' ' + hhmm(t);
}

export const levelName = (n) => (n ? LEVELS[n - 1]?.name : 'Từ mới');
