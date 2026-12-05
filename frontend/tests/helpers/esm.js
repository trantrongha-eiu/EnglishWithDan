'use strict';

// Loads one of the React app's plain modules (student-src/src/…) into the
// jsdom test window without a bundler: its imports become the stubs given,
// `export` keywords go, and every top-level name comes back in an object.
// Only for modules whose imports the test can stand in for.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');

function loadEsm(rel, stubs = {}) {
  let src = fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  const imported = [];
  src = src.replace(/^import\s+(?:\{([^}]*)\}|(\w+))\s+from\s+['"][^'"]+['"];?\s*$/gm, (m, named, def) => {
    const names = named ? named.split(',').map((s) => s.trim().split(/\s+as\s+/).pop()).filter(Boolean) : [def];
    imported.push(...names);
    return '';
  });
  if (/^import\s/m.test(src)) throw new Error(`${rel}: an import the loader does not understand`);
  src = src
    .replace(/^export\s+\{[^}]*\};?\s*$/gm, '')
    .replace(/^export\s+default\s+/gm, 'const __default = ')
    .replace(/^export\s+(?=(?:async\s+)?function|const|let|var|class)/gm, '');
  const names = [...new Set([...src.matchAll(/^(?:async\s+)?(?:function\*?|const|let|var|class)\s+(\w+)/gm)].map((m) => m[1]))];
  const missing = imported.filter((n) => !(n in stubs));
  if (missing.length) throw new Error(`${rel}: give stubs for ${missing.join(', ')}`);
  // eslint-disable-next-line no-new-func
  return new Function(...imported, `${src}\nreturn { ${names.join(', ')} };`)(...imported.map((n) => stubs[n]));
}

module.exports = { loadEsm, ROOT };
