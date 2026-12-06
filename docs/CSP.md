# Content-Security-Policy (static site)

The static site (ieltsthayha.com, Render Static Site) already sends HSTS,
`X-Frame-Options: SAMEORIGIN` and `X-Content-Type-Options: nosniff`. The CSP
below is the next header. Render sets headers for a static site only in its
dashboard (Static Site → **Headers**). There is no `_headers` file and no
render.yaml.

## The value

The source of truth is `e2e/helpers/csp.js`. Print the value with:

```
node e2e/helpers/csp.js
```

What the value allows and blocks:

- **Scripts**: our own files, cdnjs (Font Awesome), and the YouTube iframe
  API (Shadowing). Inline scripts stay allowed (`'unsafe-inline'`) because
  of the redirect stubs, the theme and i18n boot code, and `onclick=`
  handlers in the old shared scripts. Scripts from any other site are blocked.
- **Styles and fonts**: our own files, Google Fonts, and cdnjs. The student
  site and app serve Font Awesome themselves since 2026-12-06
  (`/app/assets/fa/`); cdnjs stays for the admin panel and a few scripts.
- **Pictures, audio and requests**: any `https:` address. Media comes from
  R2, Wikimedia, YouTube thumbnails and the dictionary/translate/TTS APIs,
  and the R2 address is an environment setting.
- **Frames**: our own pages, YouTube (also -nocookie), Google Docs viewer,
  Drive, and Google Maps (the contact map).
- **Always blocked**: `<object>`/`<embed>` and `<base>` tricks. Forms can
  only post to our own pages. Other sites cannot frame ours
  (`frame-ancestors 'self'`, the same rule as X-Frame-Options).

## Rollout

1. In Render, add the header to path `/*` as
   **`Content-Security-Policy-Report-Only`**. Browsers only log what would
   be blocked; nothing breaks. Leave it for a few days and open the main pages
   with DevTools → Console. Look for "[Report Only] Refused to …".
2. If nothing new appears, rename the header to `Content-Security-Policy`.
3. If a new feature loads something from a new site (a new CDN script, a new
   embed), add it to `POLICY` in `e2e/helpers/csp.js`. Then run the check
   below and update the value in Render.

## Checking it locally

The e2e specs serve `frontend/` with their own small servers. Loading the
helper adds the CSP header to every HTML page those servers answer. Every
violation is written to a log file:

```
set NODE_OPTIONS=--require ./e2e/helpers/csp.js
set E2E_CSP_LOG=D:\tmp-jest\csp.jsonl
npx playwright test e2e/student-app-social.spec.js --workers=1
```

If the log is empty, the policy blocks nothing those screens open.
