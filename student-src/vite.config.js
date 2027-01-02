import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { Buffer } from 'node:buffer'
import { minifySync, parseSync } from 'rolldown/utils'
import { transform as transformCss, Features as CssFeatures } from 'lightningcss'
import { buildFontAwesome, FA_CDN_LINK } from './scripts/font-awesome.mjs'

const FRONTEND = path.resolve(import.meta.dirname, '../frontend')
const SHARED_PREFIXES = ['/css/', '/js/', '/img/', '/sounds/', '/fonts/', '/manifest.json']
const MIME = {
  '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2',
}

const assetHash = (rel) => {
  const text = fs.readFileSync(path.join(FRONTEND, rel), 'utf8').replace(/\r\n/g, '\n')
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 10)
}

// Stylesheets a route loads only while it is open (components/PageCss.jsx)
const PAGE_CSS = ['entrance-test', 'vocab-leaderboard', 'shop', 'inbox', 'pf-pages', 'profile', 'pf-profile', 'inventory', 'tuition', 'review-history', 'dictation', 'shadowing', 'writing-practice', 'essential-grammar', 'playful', 'writing-practice-page', 'task1-practice', 'task2-practice', 'speaking-part2', 'task2-highlight', 'task2-generic-tpl', 'task2-template', 'vocab-battle', 'reading-listening-strategy', 'task2-foundations', 'cosmetics', 'style', 'reading', 'mobile', 'qtype-filter', 'reading-extra', 'reading-tips-practice', 'cd-exam', 'listening', 'listening-extra', 'listening-tips-practice', 'listening-warmup', 'exam-embed', 'vocab-daily', 'roadmap', 'writing', 'pdf-viewer', 'phrase-lookup', 'writing-extra', 'pf-writing', 'speaking', 'speaking-extra', 'speaking-criteria', 'speaking-session-review', 'pf-speaking', 'speaking-history', 'writing-task1', 'writing-task2-course', 'course-theory', 'speaking-response', 'mindset-course', 'course-ui', 'mindset-exam']

// Classic scripts of the old static pages a route still runs, loaded only
// when that route opens (utils/legacyScripts.js). Never unloaded.
const PAGE_JS = [
  'shared/route-params', 'shared/course-return', 'shared/highlight-store', 'shared/question-notes',
  'shared/attempt-history', 'shared/review-inline', 'shared/proctor-capture', 'shared/proctor-engine',
  'shared/mock-test', 'shared/exam-mode-select', 'shared/synonym-prompt', 'shared/series-nav',
  'shared/cd-footer', 'shared/qtype-filter', 'reading-tips', 'shared/tips-practice-shell', 'reading-tips-practice',
  'shared/transcript-sync', 'listening-warmup', 'listening-tips', 'listening-tips-practice',
  'shared/phrase-lookup', 'shared/analysis-format',
  'speaking-audio-store', 'speaking-criteria', 'speaking-session-review', 'shared/speech-marks',
  // were in index.html on every route; now only where used (PageCss js=…)
  'shared/answer-match', 'shared/t1-chart', 'shared/task2-generic-tpl', 'shared/task2-highlight',
  'shared/review-required-popup',
]

// The app reuses the static site's CSS/JS/images (/css/tokens.css,
// /js/shared/word-audio.js, /img/…). On Render they sit next to /app/; in
// `npm run dev` this serves them straight from ../frontend.
function serveFrontendInDev() {
  return {
    name: 'serve-frontend-in-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        // dev also prefixes the base onto classic <script src="/js/…">
        const url = (req.url || '').split('?')[0].replace(/^\/app(?=\/(?:css|js|img|sounds|fonts)\/)/, '')
        if (!SHARED_PREFIXES.some(p => url.startsWith(p))) return next()
        const file = path.join(FRONTEND, decodeURIComponent(url))
        if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return next()
        res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream')
        fs.createReadStream(file).pipe(res)
      })
    },
  }
}

// /css/* and /js/* are served with a long immutable cache, so every
// reference needs a ?v=<content hash> (same rule as
// scripts/stamp-asset-versions.js for the static pages, which doesn't scan
// frontend/app/). Stamped at build time.
function stampSharedAssets() {
  return {
    name: 'stamp-shared-assets',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(/(["'])(\/(?:css|js)\/[\w./-]+\.(?:css|js))\1/g, (m, q, rel) => {
        const file = path.join(FRONTEND, rel)
        if (!fs.existsSync(file)) return m
        return `${q}${rel}?v=${assetHash(rel)}${q}`
      })
    },
  }
}

// The site's classic scripts (/js/…: the app shell bundle, theme, nav, the
// old pages' scripts in PAGE_JS) are plain, unminified files. At build time
// every one an app page loads is minified into
// /app/assets/js/<content hash>/<same name>.js — the file name stays the same
// because the shell finds some scripts by name (script[src*="….js"]). Script
// mode, top-level names kept: these files share globals with each other and
// with inline onclick handlers, so a top-level name that would vanish fails
// the build. Scripts that load further scripts (/js/shared/i18n-en.js, …)
// keep loading the plain files; dev serves the plain files too.
const minified = new Map() // '/js/x.js' → { url, fileName, code }
const topLevelNames = (file, code) => parseSync(file, code, { sourceType: 'script' }).program.body.flatMap((n) => {
  if (n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') return [n.id.name]
  if (n.type === 'VariableDeclaration') return n.declarations.map((d) => d.id.name).filter(Boolean)
  return []
})
function minifiedScript(rel) {
  if (!minified.has(rel)) {
    const name = path.basename(rel)
    const src = fs.readFileSync(path.join(FRONTEND, rel), 'utf8')
    const out = minifySync(name, src, { module: false, compress: { target: 'es2020' }, mangle: { toplevel: false } })
    if (out.errors?.length) throw new Error(`minify ${rel}: ${out.errors.map((e) => e.message).join('; ')}`)
    const kept = new Set(topLevelNames(name, out.code))
    const lost = topLevelNames(name, src).filter((n) => !kept.has(n))
    if (lost.length) throw new Error(`minify ${rel} dropped top-level names: ${lost.join(', ')}`)
    const hash = crypto.createHash('sha256').update(out.code).digest('hex').slice(0, 10)
    const fileName = `assets/js/${hash}/${name}`
    minified.set(rel, { url: `/app/${fileName}`, fileName, code: out.code })
  }
  return minified.get(rel)
}
function minifyClassicScripts() {
  let outDir
  return {
    name: 'minify-classic-scripts',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html.replace(/(<script\b[^>]*\ssrc=)(["'])(\/js\/[\w./-]+\.js)\2/g, (m, pre, q, rel) => (
          fs.existsSync(path.join(FRONTEND, rel)) ? `${pre}${q}${minifiedScript(rel).url}${q}` : m
        ))
      },
    },
    closeBundle() {
      for (const { fileName, code } of minified.values()) {
        const file = path.join(outDir, fileName)
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, code)
      }
    },
  }
}

// The site's stylesheets (/css/…) are plain, commented files, ~310 KB on
// every app page before a route adds its own. At build time each one an app
// page links (index.html, the other entries, PAGE_CSS) is minified into
// /app/assets/css/<content hash>/<same name>.css — the name stays because
// scripts look a sheet up by name (link[href*="dictionary-popup.css"]).
// Targets stay low (old phones): lightningcss then writes only forms they
// read — (max-width: …) stays as it is, never (width<=…), no
// top/right/bottom/left → inset. Selectors are left alone, though: lowering
// turned each :is() rule into three copies (:-webkit-any, :-moz-any, :is).
// After a change here, check old-browser syntax in the output
// (frontend/tests/app-css-minify.test.js). A sheet it can't read cleanly is
// copied as it is rather than risk dropping a rule; a relative url()/@import
// would break at the new address, so that fails the build. Dev serves the
// plain files.
const CSS_TARGETS = { chrome: 70 << 16, android: 70 << 16, safari: 12 << 16, ios_saf: 12 << 16, firefox: 68 << 16, samsung: 10 << 16, edge: 79 << 16 }
const CSS_NO_LOWERING = CssFeatures.Selectors
const minifiedCss = new Map() // '/css/x.css' → { url, fileName, code }
function minifiedSheet(rel) {
  if (!minifiedCss.has(rel)) {
    const name = path.basename(rel)
    const src = fs.readFileSync(path.join(FRONTEND, rel), 'utf8')
    const relRef = src.match(/@import\s+(?:url\()?\s*['"]?(?![a-z]+:|\/|#)[^'")\s;]+|url\(\s*['"]?(?![a-z]+:|\/|#)[^'")\s]+/i)
    if (relRef) throw new Error(`${rel}: relative reference "${relRef[0]}" would break in /app/assets/css/ — make it absolute (/img/…)`)
    let code
    try {
      const out = transformCss({ filename: name, code: Buffer.from(src), minify: true, targets: CSS_TARGETS, exclude: CSS_NO_LOWERING, errorRecovery: true })
      if (out.warnings.length) {
        console.warn(`[minify-css] ${rel} copied unminified: ${out.warnings[0].message}`)
        code = src
      } else code = out.code.toString()
    } catch (e) {
      console.warn(`[minify-css] ${rel} copied unminified: ${e.message}`)
      code = src
    }
    const hash = crypto.createHash('sha256').update(code).digest('hex').slice(0, 10)
    const fileName = `assets/css/${hash}/${name}`
    minifiedCss.set(rel, { url: `/app/${fileName}`, fileName, code })
  }
  return minifiedCss.get(rel)
}
function minifySharedCss() {
  let outDir
  return {
    name: 'minify-shared-css',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html.replace(/(<link\b[^>]*\shref=)(["'])(\/css\/[\w./-]+\.css)\2/g, (m, pre, q, rel) => (
          fs.existsSync(path.join(FRONTEND, rel)) ? `${pre}${q}${minifiedSheet(rel).url}${q}` : m
        ))
      },
    },
    closeBundle() {
      for (const { fileName, code } of minifiedCss.values()) {
        const file = path.join(outDir, fileName)
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, code)
      }
    },
  }
}

// Font Awesome from /app/assets/fa/ (subset + full fallback) in place of the
// cdnjs link every entry has: see scripts/font-awesome.mjs. Dev keeps cdnjs.
function selfHostFontAwesome() {
  let fa
  return {
    name: 'self-host-font-awesome',
    apply: 'build',
    async buildStart() {
      fa = await buildFontAwesome()
      console.log(`[font-awesome] ${fa.stats.icons} icons:`, Object.entries(fa.stats).filter(([k]) => k !== 'icons').map(([k, v]) => `${k} ${v}`).join('; '))
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        // the solid subset is on every page: fetch it with the stylesheet,
        // not after React has drawn the first icon
        let n = 0
        return html.replace(FA_CDN_LINK, () => (n++ ? '' : `<link rel="preload" href="${fa.preloadUrl}" as="font" type="font/woff2" crossorigin>\n  <link rel="stylesheet" href="${fa.cssUrl}">`))
      },
    },
    generateBundle() {
      for (const { fileName, source } of fa.files) this.emitFile({ type: 'asset', fileName, source })
    },
  }
}

// Public pages rendered at build time (src/site/ssr.jsx → scripts/prerender-site.mjs)
const SITE_PAGES = fs.readdirSync(path.resolve(import.meta.dirname, 'site')).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5))

export default defineConfig(({ command, isSsrBuild }) => ({
  plugins: [react(), serveFrontendInDev(), stampSharedAssets(), ...(isSsrBuild ? [] : [minifyClassicScripts(), minifySharedCss(), selfHostFontAwesome()])],
  base: '/app/',
  // dev: the book list + prices are imported from backend/constants/studentBooks.json
  server: { fs: { allow: ['..'] } },
  define: {
    __PAGE_CSS__: JSON.stringify(Object.fromEntries(
      PAGE_CSS.map(n => [n, command === 'build' && !isSsrBuild ? minifiedSheet(`/css/${n}.css`).url : `/css/${n}.css?v=${assetHash(`/css/${n}.css`)}`]),
    )),
    __PAGE_JS__: JSON.stringify(Object.fromEntries(
      PAGE_JS.map(n => [n, command === 'build' && !isSsrBuild ? minifiedScript(`/js/${n}.js`).url : `/js/${n}.js?v=${assetHash(`/js/${n}.js`)}`]),
    )),
  },
  build: {
    outDir: '../frontend/app',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: path.resolve(import.meta.dirname, 'index.html'),
        // Test đầu vào (/test-dau-vao): its own page: guests take it without
        // an account, and the proctored test runs without the student shell
        entrance: path.resolve(import.meta.dirname, 'entrance-test.html'),
        // Phụ huynh (/parent.html): parents get only this page, no student shell
        parent: path.resolve(import.meta.dirname, 'parent.html'),
        ...Object.fromEntries(SITE_PAGES.map((n) => ['site-' + n, path.resolve(import.meta.dirname, 'site', n + '.html')])),
      },
      // React Router never changes between our deploys, but inside main it
      // was downloaded again after every one (main's hash changes with any
      // page edit). As a chunk of its own it stays in the browser cache.
      // React comes first so the router chunk can't take it along: the
      // public pages use React but not the router.
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 2 },
            { name: 'router', test: /[\\/]node_modules[\\/](react-router|react-router-dom|cookie|set-cookie-parser)[\\/]/, priority: 1 },
          ],
        },
      },
    },
    // the SSR build (only src/site/ssr.jsx) goes next to the sources, for
    // scripts/prerender-site.mjs, which deletes it
    ...(isSsrBuild ? { outDir: 'ssr-dist', emptyOutDir: true, rollupOptions: {} } : {}),
  },
}))
