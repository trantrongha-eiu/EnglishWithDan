// 🔔 Web Push on this browser (backend services/pushService.js, sw.js shows
// the notifications). The subscription belongs to the signed-in account;
// its endpoint is remembered in localStorage so logging out can tell the
// server to stop (js/shared/auth-service.js).
import { apiFetch } from './api';

const EP_KEY = 'ews_push_ep';

export const isIos = () => /iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

// 'ok' | 'unsupported' | 'ios-install' (iPhone: only from the Home Screen app)
export function support() {
  if (!('serviceWorker' in navigator) || !('Notification' in window)) return isIos() && !isStandalone() ? 'ios-install' : 'unsupported';
  if (!('PushManager' in window)) return isIos() && !isStandalone() ? 'ios-install' : 'unsupported';
  return 'ok';
}

export const permission = () => (typeof Notification === 'undefined' ? 'default' : Notification.permission);

async function registration() {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) return existing;
  return navigator.serviceWorker.register('/sw.js');
}

async function currentSubscription() {
  if (support() !== 'ok') return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return reg ? reg.pushManager.getSubscription() : null;
}

function keyBytes(base64url) {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

// { server: {enabled, devices, prefs}, here: true/false (this browser on) }
export async function pushState() {
  const server = await apiFetch('/push/status');
  let here = false;
  try {
    const sub = await currentSubscription();
    here = !!sub && server.enabled;
    if (sub) localStorage.setItem(EP_KEY, sub.endpoint);
  } catch { /* no service worker yet */ }
  return { server, here };
}

// Asks the browser's permission (must run from a click), subscribes, tells
// the server. Throws with a Vietnamese message the page can show.
export async function enablePush(publicKey) {
  if (support() !== 'ok') throw new Error('Trình duyệt này chưa hỗ trợ thông báo.');
  if (!publicKey) throw new Error('Máy chủ chưa bật thông báo đẩy — báo thầy Dan nhé.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    throw new Error(perm === 'denied'
      ? 'Bạn đã chặn thông báo cho trang này. Mở cài đặt trang (biểu tượng 🔒 cạnh địa chỉ web) → Thông báo → Cho phép, rồi bấm lại.'
      : 'Bạn chưa cho phép thông báo.');
  }
  const reg = await registration();
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // subscribed with another server key earlier: start over
  if (sub && sub.options?.applicationServerKey) {
    const had = btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    if (had !== publicKey) { await sub.unsubscribe().catch(() => {}); sub = null; }
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  const res = await apiFetch('/push/subscribe', { method: 'POST', body: JSON.stringify({ subscription: sub.toJSON() }) });
  localStorage.setItem(EP_KEY, sub.endpoint);
  return res;
}

export async function disablePush() {
  const sub = await currentSubscription().catch(() => null);
  const endpoint = sub?.endpoint || localStorage.getItem(EP_KEY);
  if (sub) await sub.unsubscribe().catch(() => {});
  localStorage.removeItem(EP_KEY);
  return apiFetch('/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint }) });
}

export const setPushPrefs = (prefs) => apiFetch('/push/prefs', { method: 'PUT', body: JSON.stringify(prefs) });
export const sendTestPush = () => apiFetch('/push/test', { method: 'POST' });
