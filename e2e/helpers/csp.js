'use strict';
/**
 * The Content-Security-Policy for the static site (docs/CSP.md). It is set in
 * the Render dashboard (Static Site → Headers, path /*); this file is the
 * source of truth for the value and for the e2e check:
 *
 *   NODE_OPTIONS="--require ./e2e/helpers/csp.js" npx playwright test …
 *
 * adds the header to every HTML page the specs' own static servers answer,
 * with a report-uri on the same server: each violation is appended to
 * E2E_CSP_LOG (default <tmp>/csp-violations.jsonl). Empty log = the policy
 * blocks nothing those specs open.
 * Print the header value: node e2e/helpers/csp.js
 */
const POLICY = {
  'default-src': ["'self'"],
  // inline: the redirect stubs, theme/i18n boot and onclick= handlers
  'script-src': ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com', 'https://www.youtube.com', 'https://s.ytimg.com'],
  'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://cdnjs.cloudflare.com'],
  'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com', 'https://cdnjs.cloudflare.com'],
  // pictures and audio come from R2, Wikimedia, YouTube thumbnails, dictionary APIs, …
  'img-src': ["'self'", 'data:', 'blob:', 'https:'],
  'media-src': ["'self'", 'data:', 'blob:', 'https:'],
  'connect-src': ["'self'", 'https:', 'wss:', 'data:', 'blob:'],
  'frame-src': ["'self'", 'blob:', 'https://www.youtube.com', 'https://www.youtube-nocookie.com', 'https://docs.google.com', 'https://drive.google.com', 'https://maps.google.com', 'https://www.google.com'],
  'worker-src': ["'self'", 'blob:'],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
  'frame-ancestors': ["'self'"],
};
const HEADER = Object.entries(POLICY).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');

module.exports = { POLICY, HEADER };

if (require.main === module) {
  console.log(HEADER);
} else if (process.env.NODE_OPTIONS && process.env.NODE_OPTIONS.includes('csp.js')) {
  // Loaded with --require: every HTML response of a local static server gets the header
  const http = require('http');
  const fs = require('fs');
  const LOG = process.env.E2E_CSP_LOG || require('path').join(require('os').tmpdir(), 'csp-violations.jsonl');
  const createServer = http.createServer;
  http.createServer = function (...args) {
    const i = args.findIndex((a) => typeof a === 'function');
    if (i >= 0) {
      const handler = args[i];
      args[i] = function (req, res) {
        if (req.url && req.url.startsWith('/__csp-report')) {
          let body = '';
          req.on('data', (c) => { body += c; });
          req.on('end', () => {
            fs.appendFileSync(LOG, JSON.stringify({ at: req.headers.referer || '', report: body }) + '\n');
            res.writeHead(204); res.end();
          });
          return;
        }
        return handler.call(this, req, res);
      };
    }
    return createServer.apply(this, args);
  };
  const writeHead = http.ServerResponse.prototype.writeHead;
  http.ServerResponse.prototype.writeHead = function (status, ...rest) {
    const headers = rest.find((x) => x && typeof x === 'object' && !Array.isArray(x));
    const type = String((headers && (headers['Content-Type'] || headers['content-type'])) || this.getHeader('content-type') || '');
    if (/text\/html/.test(type) && !this.getHeader('content-security-policy')) this.setHeader('Content-Security-Policy', HEADER + '; report-uri /__csp-report');
    return writeHead.call(this, status, ...rest);
  };
}
