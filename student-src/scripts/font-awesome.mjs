// Font Awesome 6.4.0, served from /app/assets/fa/ instead of cdnjs.
//
// The full fonts are big (solid 150 KB, brands 108 KB) and the site uses about
// 300 of the 2,450 icons, so every font comes twice in the stylesheet:
//   1. the full font, as Font Awesome ships it;
//   2. after it, a subset with only the icons found in our sources, limited by
//      unicode-range to exactly those icons.
// For a given character the browser tries the last matching @font-face first,
// so a known icon comes from the small subset and the full font is never
// downloaded. An icon the scan missed (one built from parts, or typed into the
// database by an admin) falls outside the subset's range and still shows: only
// then does the browser fetch the full font. Same-origin also saves the
// connection to cdnjs before the first paint. (Text set in a Font Awesome
// family, not only icons, also falls through to the full font, as it would
// have loaded before.)
//
// Sources scanned: every `fa-<name>` in the student app, the public pages, the
// classic /js + /css files and the backend code that sends icon names. A
// `content:"\fxxx"` in a sheet that sets a Font Awesome family counts too.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const REPO = path.resolve(import.meta.dirname, '../..')
const FA = path.dirname(require.resolve('@fortawesome/fontawesome-free/package.json'))

export const FA_CDN_LINK = /<link\b[^>]*\shref=["']https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/font-awesome\/6\.4\.0\/css\/all\.min\.css["'][^>]*>/g

const SCAN = [
  'student-src/src', 'student-src/site', 'student-src/index.html', 'student-src/parent.html', 'student-src/entrance-test.html',
  'frontend/js', 'frontend/css',
  'backend/constants', 'backend/controllers', 'backend/routes', 'backend/services', 'backend/utils', 'backend/models', 'backend/cron', 'backend/data',
]
const SKIP = /node_modules|[\\/]tests?[\\/]|[\\/]backups[\\/]|[\\/]coverage[\\/]/
// font file → the style folder of svgs/ that lists its icons
const SUBSET = { 'fa-solid-900': 'solid', 'fa-regular-400': 'regular', 'fa-brands-400': 'brands' }

function sourceFiles() {
  const out = []
  const walk = (p) => {
    const st = fs.statSync(p)
    if (st.isDirectory()) { for (const f of fs.readdirSync(p)) { const q = path.join(p, f); if (!SKIP.test(q)) walk(q) } }
    else if (/\.(jsx?|mjs|cjs|html|css|json)$/.test(p) && st.size < 8e6) out.push(p)
  }
  for (const rel of SCAN) { const p = path.join(REPO, rel); if (fs.existsSync(p)) walk(p) }
  return out
}

// class name → codepoint, from the shipped stylesheet
function iconCodepoints(css) {
  const map = new Map()
  for (const m of css.matchAll(/((?:\.fa-[a-z0-9-]+:before,?)+)\{content:"\\([0-9a-f]+)"\}/g)) {
    for (const n of m[1].matchAll(/\.fa-([a-z0-9-]+):before/g)) map.set(n[1], parseInt(m[2], 16))
  }
  return map
}

/** Codepoints the site uses (exported for the test). */
export function usedCodepoints(css = fs.readFileSync(path.join(FA, 'css/all.min.css'), 'utf8')) {
  const byName = iconCodepoints(css)
  const used = new Set()
  for (const file of sourceFiles()) {
    const s = fs.readFileSync(file, 'utf8')
    for (const m of s.matchAll(/\bfa-([a-z0-9]+(?:-[a-z0-9]+)*)/g)) { const cp = byName.get(m[1]); if (cp != null) used.add(cp) }
    if (/Font ?Awesome/i.test(s)) for (const m of s.matchAll(/content\s*:\s*["']\\(f[0-9a-f]{3})["']/gi)) used.add(parseInt(m[1], 16))
  }
  return used
}

// codepoints that have a glyph in each style (svgs/<style>/<name>.svg)
function styleCodepoints(byName) {
  const out = {}
  for (const style of Object.values(SUBSET)) {
    out[style] = new Set(fs.readdirSync(path.join(FA, 'svgs', style)).map((f) => byName.get(f.slice(0, -4))).filter((cp) => cp != null))
  }
  return out
}

const hex = (n) => n.toString(16)
// [1,2,3,7] → "u+1-3,u+7"
function toRange(cps) {
  const s = [...cps].sort((a, b) => a - b), parts = []
  for (let i = 0; i < s.length; i++) {
    let j = i
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++
    parts.push(i === j ? `u+${hex(s[i])}` : `u+${hex(s[i])}-${hex(s[j])}`)
    i = j
  }
  return parts.join(',')
}
function fromRange(range) {
  const set = new Set()
  for (const part of range.split(',')) {
    const [a, b] = part.trim().replace(/^u\+/i, '').split('-').map((x) => parseInt(x, 16))
    for (let c = a; c <= (b ?? a); c++) set.add(c)
  }
  return set
}

// The subset's range has to include the space: a browser takes an element's
// line metrics from the first face whose range covers U+0020 (the "first
// available font"), and without it that is the full font, downloaded on every
// page just for its metrics.
const SPACE = 0x20

const fileHash = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10)

/**
 * Builds the stylesheet and fonts. Returns { files: [{ fileName, source }],
 * cssUrl, preloadUrl, stats }, file names relative to the /app/ build root.
 */
export async function buildFontAwesome() {
  const { default: subsetFont } = await import('subset-font')
  const css = fs.readFileSync(path.join(FA, 'css/all.min.css'), 'utf8')
  const byName = iconCodepoints(css)
  const used = usedCodepoints(css)
  const inStyle = styleCodepoints(byName)
  const files = []
  const stats = { icons: used.size }
  const emit = (name, buf) => {
    const fileName = `assets/fa/${name}-${fileHash(buf)}.woff2`
    files.push({ fileName, source: buf })
    return `/app/${fileName}`
  }
  const fullUrl = {}, subUrl = {}, subRange = {}
  for (const name of [...Object.keys(SUBSET), 'fa-v4compatibility']) {
    const buf = fs.readFileSync(path.join(FA, 'webfonts', name + '.woff2'))
    fullUrl[name] = emit(name, buf)
    const style = SUBSET[name]
    if (!style) continue
    const cps = [...used].filter((c) => inStyle[style].has(c))
    if (!cps.length) continue
    const sub = await subsetFont(buf, String.fromCodePoint(SPACE, ...cps), { targetFormat: 'woff2' })
    subUrl[name] = emit(name + '.sub', sub)
    subRange[name] = new Set([SPACE, ...cps])
    stats[name] = `${buf.length} → ${sub.length} B (${cps.length} icons)`
  }

  let unknown = 0
  const out = css.replace(/@font-face\{([^}]*)\}/g, (rule, body) => {
    const name = body.match(/webfonts\/([\w-]+)\.woff2/)?.[1]
    if (!fullUrl[name]) { unknown++; return rule }
    const ownRange = body.match(/unicode-range:([^;}]+)/)?.[1]
    const desc = body.replace(/src:[^;}]+;?/, '').replace(/;?unicode-range:[^;}]+/, '').replace(/;$/, '')
    const full = `@font-face{${desc};src:url(${fullUrl[name]}) format("woff2")${ownRange ? `;unicode-range:${ownRange}` : ''}}`
    if (!subUrl[name]) return full
    let range = subRange[name]
    if (ownRange) { const own = fromRange(ownRange); range = new Set([...range].filter((c) => own.has(c))) }
    if (!range.size) return full
    return full + `@font-face{${desc};src:url(${subUrl[name]}) format("woff2");unicode-range:${toRange(range)}}`
  })
  if (unknown) throw new Error(`font-awesome: ${unknown} @font-face rule(s) with an unknown font`)
  if (/url\(\.\.\//.test(out)) throw new Error('font-awesome: a relative url() is left in the stylesheet')

  const cssBuf = Buffer.from(out)
  const cssName = `assets/fa/all-${fileHash(cssBuf)}.css`
  files.push({ fileName: cssName, source: cssBuf })
  return { files, cssUrl: `/app/${cssName}`, preloadUrl: subUrl['fa-solid-900'], stats }
}
