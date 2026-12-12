// /auth-callback.html: the backend's Google sign-in ends here with
// ?token=…&user=… (or ?error=…). Runs when the entry loads, before anything
// is drawn: saves the session, scrubs the token from the URL, goes on.
// Returns what the page shows: 'busy' (on its way), or the error.
export function finishGoogleLogin() {
  const params = new URLSearchParams(window.location.search);
  const token = params.get('token');
  const error = params.get('error');
  if (error || !token) return { error: error === 'not_configured' ? 'not_configured' : 'failed' };
  try {
    // URLSearchParams has already undone the server's encodeURIComponent; a
    // second decode threw on any "%" in a name — only fall back to it for
    // an older double-encoded link.
    const raw = params.get('user') || '';
    let user;
    try { user = JSON.parse(raw); } catch { user = JSON.parse(decodeURIComponent(raw)); }
    window.AuthService.login(token, user);
    // reads next= from the URL, so before the scrub below
    const dest = window.AuthService.getPostLoginRedirect(user);
    // the JWT and user came in the URL: keep them out of the browser history
    window.history.replaceState(null, '', 'auth-callback.html');
    window.location.href = dest;
    return { busy: true };
  } catch {
    return { error: 'bad_reply' };
  }
}
