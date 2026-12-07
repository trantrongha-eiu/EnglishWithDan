import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

// Faint diagonal "@username" tiles over the paid content pages (tests, courses,
// sample essays). It can't stop a screenshot — nothing on a web page can — but
// a test or sample posted elsewhere shows whose account it came from, which is
// enough to make people think twice about sharing. Students only: staff copy
// sample images (html-to-image captures the element, not this overlay anyway).
// pointer-events:none, so it never blocks a click, selection or the dictionary.

const PATHS = [
  '/reading', '/listening', '/writing', '/speaking', '/mock-test',
  '/task1-practice', '/task2-practice', '/task2-template', '/task2-foundations',
  '/speaking-part2', '/reading-listening-strategy', '/writing-practice',
  '/advanced-sentences', '/essential-grammar',
  '/writing-task1', '/writing-task2-course', '/speaking-course', '/mindset-',
];

function watermarkOn(pathname) {
  return PATHS.some((p) => (p.endsWith('-') ? pathname.startsWith(p) : pathname === p || pathname.startsWith(`${p}/`)));
}

function escXml(s) {
  return String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
}

function watermarkSvg(label) {
  const text = escXml(label);
  // Two rows, offset, so the tiles don't line up into obvious stripes.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="220">`
    + `<g transform="rotate(-24 180 110)" fill="rgba(128,128,128,0.10)" font-family="Arial,sans-serif" font-size="15" font-weight="600">`
    + `<text x="20" y="80">${text}</text><text x="190" y="190">${text}</text></g></svg>`;
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
}

export default function Watermark() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const label = user && (user.role || 'student') === 'student' ? `@${user.username || user.email || ''}` : '';
  const bg = useMemo(() => (label.length > 1 ? watermarkSvg(label) : null), [label]);
  if (!bg || !watermarkOn(pathname)) return null;
  return (
    <div
      aria-hidden="true"
      className="ews-watermark"
      style={{
        position: 'fixed', inset: 0, zIndex: 2147483000, pointerEvents: 'none',
        backgroundImage: bg, backgroundRepeat: 'repeat', userSelect: 'none',
        WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact',
      }}
    />
  );
}
