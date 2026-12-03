// Public pages (home, about, legal, login…): after `vite build` (client, with
// student-src/site/*.html as inputs → frontend/app/site/*.html) and
// `vite build --ssr src/site/ssr.jsx` (→ ssr-dist/), put each page's
// rendered HTML into its built shell and write it where the site serves it:
// frontend/<page>.html. Search engines and link previews get the full page;
// React hydrates it in the browser.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const FRONTEND = path.resolve(ROOT, '../frontend');
const BUILT = path.join(FRONTEND, 'app/site');
const SSR = path.join(ROOT, 'ssr-dist');
const { PAGES, render, slots } = await import(pathToFileURL(path.join(SSR, 'ssr.js')).href);

for (const key of Object.keys(PAGES)) {
  const shell = fs.readFileSync(path.join(BUILT, key + '.html'), 'utf8');
  if (!shell.includes('<!--ssr-->')) throw new Error(`site/${key}.html has no <!--ssr--> slot`);
  let html = shell.replace('<!--ssr-->', () => render(key));
  for (const [name, part] of Object.entries(slots(key))) {
    if (!html.includes(`<!--${name}-->`)) throw new Error(`site/${key}.html has no <!--${name}--> slot`);
    html = html.replace(`<!--${name}-->`, () => part);
  }
  fs.writeFileSync(path.join(FRONTEND, PAGES[key].out), html);
  console.log(`prerendered ${PAGES[key].out}`);
}
fs.rmSync(BUILT, { recursive: true, force: true });
fs.rmSync(SSR, { recursive: true, force: true });
