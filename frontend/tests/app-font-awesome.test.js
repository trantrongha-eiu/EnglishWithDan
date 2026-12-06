// Font Awesome is self-hosted by the /app build (student-src/scripts/font-awesome.mjs):
// each font is declared full, then as a subset of the icons the site uses,
// limited by unicode-range. The browser tries the last face first, so known
// icons come from the small subset and the full font only loads for an icon
// the scan missed. In a browser: e2e/font-awesome.spec.js.
const fs = require('fs');
const path = require('path');

const FRONTEND = path.join(__dirname, '..');
const pages = [
  ...fs.readdirSync(FRONTEND).filter((f) => f.endsWith('.html')),
  ...['index.html', 'entrance-test.html', 'parent.html'].map((f) => `app/${f}`),
];

test('no page loads Font Awesome from cdnjs; each links the built stylesheet (run: cd student-src && npm run build)', () => {
  const links = new Set();
  for (const p of pages) {
    const html = fs.readFileSync(path.join(FRONTEND, p), 'utf8');
    expect([p, html.includes('libs/font-awesome')]).toEqual([p, false]);
    for (const m of html.matchAll(/href="(\/app\/assets\/fa\/all-\w+\.css)"/g)) links.add(m[1]);
  }
  expect([...links]).toHaveLength(1);
  expect(fs.existsSync(path.join(FRONTEND, [...links][0]))).toBe(true);
});

test('every full face is followed by its subset, whose range covers the space', () => {
  const dir = path.join(FRONTEND, 'app/assets/fa');
  const css = fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => /^all-\w+\.css$/.test(f))), 'utf8');
  const faces = [...css.matchAll(/@font-face\{([^}]*)\}/g)].map((m) => m[1]);
  for (const [i, face] of faces.entries()) {
    const url = face.match(/url\((\/app\/assets\/fa\/[\w.-]+\.woff2)\)/)[1];
    expect(fs.existsSync(path.join(FRONTEND, url))).toBe(true);
    if (!/fa-solid-900-|fa-brands-400-/.test(url)) continue;
    const next = faces[i + 1] || '';
    expect(next).toMatch(/\.sub-\w+\.woff2/);
    // the "first available font" (line metrics) is the first face covering
    // U+0020: without it in the subset's range, every page loads the full font
    expect(next).toMatch(/unicode-range:u\+20,/);
  }
  expect(fs.statSync(path.join(dir, fs.readdirSync(dir).find((f) => f.startsWith('fa-solid-900.sub-')))).size).toBeLessThan(60000);
});
