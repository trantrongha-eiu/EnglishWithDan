// The /app build (student-src/vite.config.js minifySharedCss) serves every
// css/*.css an app page links as a minified copy in app/assets/css/<hash>/.
// The minifier must not change which rules a browser reads:
//  - old phones (Chrome < 104, Safari < 16.4) don't read (width<=…) media
//    queries, so the copies must keep (max-width: …) — and no syntax the
//    plain sheet didn't already use (inset:, :-webkit-any(…) copies of :is());
//  - an invalid `font: 700 12px/1 inherit` (a keyword can't sit in the
//    shorthand) is dropped by the browser, but lightningcss folds a later
//    `font-family: inherit` into it, so that line is lost too.
const fs = require('fs');
const path = require('path');

const CSS = path.join(__dirname, '..', 'css');
const BUILT = path.join(__dirname, '..', 'app', 'assets', 'css');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const built = fs.existsSync(BUILT)
  ? fs.readdirSync(BUILT).flatMap((h) => fs.readdirSync(path.join(BUILT, h)).map((f) => ({ f, file: path.join(BUILT, h, f) })))
  : [];

test('the app build has minified sheets, each from a css/ file', () => {
  expect(built.length).toBeGreaterThan(20);
  for (const { f } of built) expect(fs.existsSync(path.join(CSS, f))).toBe(true);
});

test('minified sheets use no syntax their plain sheet does not (run: cd student-src && npm run build)', () => {
  const NEWER = {
    'media range syntax': /\((?:width|height)\s*[<>]/g,
    'inset shorthand': /[;{]\s*inset\s*:/g,
    ':-webkit-any/:-moz-any': /:-(?:webkit|moz)-any\(/g,
    'logical properties': /\b(?:margin|padding)-(?:inline|block)\b/g,
  };
  const bad = [];
  for (const { f, file } of built) {
    const min = fs.readFileSync(file, 'utf8');
    const raw = stripComments(fs.readFileSync(path.join(CSS, f), 'utf8'));
    for (const [what, re] of Object.entries(NEWER)) {
      if ((min.match(re) || []).length > (raw.match(re) || []).length) bad.push(`${f}: ${what}`);
    }
  }
  expect(bad).toEqual([]);
});

test('no font shorthand with inherit/initial/unset next to other values in css/', () => {
  const bad = [];
  for (const f of fs.readdirSync(CSS).filter((n) => n.endsWith('.css'))) {
    const s = stripComments(fs.readFileSync(path.join(CSS, f), 'utf8'));
    for (const m of s.matchAll(/(?:^|[;{\s])font\s*:\s*([^;{}]+)/g)) {
      const v = m[1].trim();
      if (v.includes('var(')) continue; // resolved at use time; the minifier leaves var() values as they are
      if (/\b(?:inherit|initial|unset|revert)\b/.test(v) && !/^(?:inherit|initial|unset|revert)(?:\s*!important)?$/.test(v)) bad.push(`${f}: font: ${v}`);
    }
  }
  expect(bad).toEqual([]);
});
