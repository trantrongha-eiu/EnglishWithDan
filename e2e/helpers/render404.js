// Like Render: an unknown path gets frontend/404.html (status 404), whose
// router (js/shared/clean-url-router.js) sends clean paths and the retired
// static pages (/reading.html, /dashboard.html?view=… — deleted 2026-12-05)
// on to their /app route. The specs' static servers answer misses with it.
const fs = require('fs');
const path = require('path');

const PAGE = path.join(__dirname, '..', '..', 'frontend', '404.html');

function send404(res) {
  if (!fs.existsSync(PAGE)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(PAGE).pipe(res);
}

module.exports = { send404 };
