import { api } from '../../lib/shell';

// The auth pages keep the site's classic toast (js/shared/toast.js) and
// ApiClient (js/shared/api-client.js), loaded by their templates.
export const toast = (type, title, message, duration) => window.showToastWithTitle?.(type, title, message, duration);

// POST to /api/auth/…: the data, or throws ApiClient's error ({ body } / { coldStart }).
// skipAuthRedirect: a wrong password is a 401 too, and must not log anyone out.
export async function authCall(path, body) {
  const res = await fetch(api() + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return window.ApiClient.handleResponse(res, { skipAuthRedirect: true });
}

// The message to show for a failed call
export const failText = (err) => (err.coldStart
  ? 'Server đang khởi động lại, vui lòng thử lại sau vài giây.'
  : (err.body && err.body.message) || 'Không kết nối được server');
