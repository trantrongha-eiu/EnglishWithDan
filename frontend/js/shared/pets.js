/**
 * js/shared/pets.js — Linh thú (Cửa hàng lửa, backend/constants/shop.js PETS)
 *
 *   • Pets.svg(id)    — the pet's inline SVG (viewBox 0 0 64 64, facing right).
 *   • Pets.badge(id)  — a small static copy for the BXH / peer profile.
 *   • The walkers     — up to 3 of the student's linh thú (activePet leads,
 *                       GET /shop/pet `walk` are the others) loop the
 *                       screen edge on every page, practice screens
 *                       included: walk, sit, doze off, hop + say something
 *                       when clicked. Hidden only in exam mode: the exam
 *                       pages (EXAM_PAGES), a Reading/Listening test in
 *                       Simulation (EwdActivity mode ≠ practice), and
 *                       whatever window.__ewsExamActive() says elsewhere
 *                       (Writing/Speaking/Task 1–2 test screens).
 *   • Entrances       — each page the owner opens starts with a ~3s
 *                       full-screen arrival themed to the pet (Thập Vĩ:
 *                       storm(); the rest: entrance() + FX table).
 *   • 🎁 Quà linh thú — once a day, after the student earns a 🔥 from
 *                       studying, the leading pet carries a gift box; a
 *                       click opens it (POST /api/shop/pet-gift: 🔥 into the
 *                       ví lửa, sometimes an item). Fires `ews:pet-gift`.
 *   • Pets.setActive(id) — the shop page calls this right after the
 *                       student picks a pet so it appears without a reload.
 *
 * Injected by nav.js on every page with the student nav. Purely decorative:
 * every block is try/catch-guarded and nothing on the page depends on it.
 */
(function () {
  'use strict';
  if (window.Pets) return;

  var REDUCED = false;
  try { REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch {}

  /* ══════════════════════════════════════════════════════════════════
     ART — each pet: back legs, tail, body (head inside), front legs.
     Classes the CSS animates: pt-leg-a / pt-leg-b (alternate steps),
     pt-tail (wag), pt-body (bob), pt-eye (blink), pt-wing (flap).
     ══════════════════════════════════════════════════════════════════ */
  function legs(cls, xs, y, h, fill) {
    return '<g class="pt-leg ' + cls + '">' + xs.map(function (x) {
      return '<rect x="' + x + '" y="' + y + '" width="5" height="' + h + '" rx="2.5" fill="' + fill + '"/>';
    }).join('') + '</g>';
  }
  function eyes(xs, y, fill) {
    return xs.map(function (x) {
      return '<ellipse class="pt-eye" cx="' + x + '" cy="' + y + '" rx="1.7" ry="2.3" fill="' + fill + '"/>'
        + '<circle cx="' + (x + 0.6) + '" cy="' + (y - 0.9) + '" r=".6" fill="#fff"/>';
    }).join('');
  }
  var ZZZ = '<svg class="pt-zzz" viewBox="0 0 64 64" aria-hidden="true"><g fill="#7c8db5" font-family="inherit" font-weight="800">'
    + '<text x="48" y="14" font-size="9">z</text><text x="55" y="7" font-size="7">z</text></g></svg>';

  // Vĩ thú: a fan of `n` tails rooted at (bx, by), drawn pointing left and
  // rotated upward (positive SVG rotation lifts a left-pointing tail).
  // extra(bx, by, len, w) — optional detail drawn on every tail (Bát Vĩ's suckers).
  function tails(n, bx, by, len, w, fill, tip, line, extra) {
    var from = n === 1 ? 32 : -6, to = n === 1 ? 32 : (n > 5 ? 100 : 88);
    var st = line ? ' stroke="' + line + '" stroke-width=".9" stroke-linejoin="round"' : '';
    var out = '';
    for (var i = 0; i < n; i++) {
      var a = n === 1 ? from : from + (to - from) * i / (n - 1);
      out += '<g transform="rotate(' + a.toFixed(1) + ' ' + bx + ' ' + by + ')">'
        + '<path d="M' + bx + ' ' + (by - w) + ' Q' + (bx - len * 0.6) + ' ' + (by - w * 1.7) + ' ' + (bx - len) + ' ' + by
        + ' Q' + (bx - len * 0.6) + ' ' + (by + w * 1.2) + ' ' + bx + ' ' + (by + w) + ' Z" fill="' + fill + '"' + st + '/>'
        + (tip ? '<path d="M' + (bx - len * 0.62) + ' ' + (by - w * 1.05) + ' Q' + (bx - len * 0.85) + ' ' + (by - w * 0.9) + ' ' + (bx - len) + ' ' + by
          + ' Q' + (bx - len * 0.82) + ' ' + (by + w * 0.7) + ' ' + (bx - len * 0.62) + ' ' + (by + w * 0.75) + ' Z" fill="' + tip + '"/>' : '')
        + (extra ? extra(bx, by, len, w) : '')
        + '</g>';
    }
    return '<g class="pt-tail">' + out + '</g>';
  }
  // Inked outline attributes for the vĩ thú art.
  function ink(line) { return ' stroke="' + line + '" stroke-width=".9" stroke-linejoin="round"'; }
  // Legs with an outline, two toe lines and (hoof) a coloured hoof.
  function legs2(cls, xs, y, h, fill, line, hoof) {
    return '<g class="pt-leg ' + cls + '">' + xs.map(function (x) {
      return '<rect x="' + x + '" y="' + y + '" width="5.4" height="' + h + '" rx="2.7" fill="' + fill + '" stroke="' + line + '" stroke-width=".7"/>'
        + (hoof ? '<rect x="' + x + '" y="' + (y + h - 2.6) + '" width="5.4" height="2.6" rx="1.2" fill="' + hoof + '"/>'
          : '<path d="M' + (x + 1.8) + ' ' + (y + h - 1.7) + 'v1.3M' + (x + 3.6) + ' ' + (y + h - 1.7) + 'v1.3" stroke="' + line + '" stroke-width=".55" stroke-linecap="round"/>');
    }).join('') + '</g>';
  }
  // Big chibi eyes with two highlights; pupil = a slit (cats / foxes),
  // ring = a pale rim so dark eyes still read on a dark mask.
  function shinyEyes(xs, y, iris, rx, ry, pupil, ring) {
    return xs.map(function (x) {
      return '<g class="pt-eye">'
        + (ring ? '<ellipse cx="' + x + '" cy="' + y + '" rx="' + (rx + 0.8) + '" ry="' + (ry + 0.8) + '" fill="' + ring + '"/>' : '')
        + '<ellipse cx="' + x + '" cy="' + y + '" rx="' + rx + '" ry="' + ry + '" fill="' + iris + '"/>'
        + (pupil ? '<ellipse cx="' + x + '" cy="' + (y + 0.2) + '" rx="' + (rx * 0.32).toFixed(2) + '" ry="' + (ry * 0.78).toFixed(2) + '" fill="' + pupil + '"/>' : '')
        + '<circle cx="' + (x + rx * 0.35).toFixed(2) + '" cy="' + (y - ry * 0.4).toFixed(2) + '" r="' + (rx * 0.42).toFixed(2) + '" fill="#fff"/>'
        + '<circle cx="' + (x - rx * 0.35).toFixed(2) + '" cy="' + (y + ry * 0.45).toFixed(2) + '" r="' + (rx * 0.2).toFixed(2) + '" fill="#fff" opacity=".85"/>'
        + '</g>';
    }).join('');
  }
  // A flickering flame tongue standing on (x, y), s = size (pets.css .pt-flame).
  function flame(x, y, s, fill, core) {
    function p(dx, dy) { return (x + dx * s).toFixed(2) + ' ' + (y + dy * s).toFixed(2); }
    var outer = 'M' + p(0, 0) + ' C' + p(-0.8, -0.3) + ' ' + p(-0.55, -1.1) + ' ' + p(0, -1.9)
      + ' C' + p(0.15, -1.2) + ' ' + p(0.85, -0.95) + ' ' + p(0.7, -0.35) + ' C' + p(0.6, -0.05) + ' ' + p(0.3, 0) + ' ' + p(0, 0) + ' Z';
    var inner = 'M' + p(0, -0.15) + ' C' + p(-0.4, -0.3) + ' ' + p(-0.25, -0.8) + ' ' + p(0.05, -1.15)
      + ' C' + p(0.15, -0.75) + ' ' + p(0.45, -0.6) + ' ' + p(0.35, -0.3) + ' C' + p(0.3, -0.12) + ' ' + p(0.15, -0.15) + ' ' + p(0, -0.15) + ' Z';
    return '<g class="pt-flame"><path d="' + outer + '" fill="' + fill + '"/><path d="' + inner + '" fill="' + core + '"/></g>';
  }
  // Chibi head shared by the four-legged vĩ thú: big round head, cheeks.
  function chibiCheeks(x1, x2, y) {
    return '<ellipse cx="' + x1 + '" cy="' + y + '" rx="2.2" ry="1.3" fill="#ff8a8a" opacity=".6"/>'
      + '<ellipse cx="' + x2 + '" cy="' + y + '" rx="2.2" ry="1.3" fill="#ff8a8a" opacity=".6"/>';
  }
  function smile(x, y) {
    return '<path d="M' + (x - 1.6) + ' ' + y + 'q1.6 1.8 3.2 0" stroke="#3b2412" stroke-width="1" fill="none" stroke-linecap="round"/>';
  }

  // Thập Vĩ's Susanoo-style aura, drawn behind it: two flickering purple
  // flame shells wrapping the beast + lightning bolts that flash in turn
  // (pets.css .pt-aura-*, .pt-bolt).
  // Shared by the Susano (aura() below) with their own colours.
  function vi10Aura() {
    return aura({
      glow: '<ellipse cx="32" cy="38" rx="25" ry="24" fill="#c084fc" fill-opacity=".22"/>',
      stroke: '#d8b4fe', bolt: '#a855f7', core: '#faf5ff',
      shells: [['pt-aura-a', 38, 29, 9, 6, '#a855f7', '.26'], ['pt-aura-b', 31, 24.5, 11, 4, '#7e22ce', '.3']],
      bolts: [[150, 24, 45, 0, 1.5], [62, 26, 46, .5, 1.8], [105, 28, 47, 1.1, 1.6],
        [18, 24, 44, .8, 1.4], [205, 22, 40, 1.3, 1.9], [-28, 22, 40, .25, 1.7]],
    });
  }
  // p: glow (svg string), stroke, bolt, core colours; shells [cls, rOut,
  // rIn, tongues, lean, fill, alpha]; bolts [deg, r0, r1, delay, dur];
  // embers [x, y, r, delay] — sparks rising off the aura (pets.css .pt-ember).
  function aura(p) {
    var cx = p.cx || 32, cy = p.cy || 37;
    function pt(deg, r, up) {
      var rad = deg * Math.PI / 180;
      return (cx + r * Math.cos(rad)).toFixed(1) + ' ' + (cy - r * Math.sin(rad) - (up || 0)).toFixed(1);
    }
    // Flame tongues from lower-left, over the top, to lower-right; each tip
    // leans upward so the flames rise. Closed under the feet.
    function shell(cls, rOut, rIn, n, lean, fill, alpha) {
      var a0 = 235, step = -290 / n, rMid = (rIn + rOut) / 2;
      var d = 'M' + pt(a0, rIn);
      for (var i = 0; i < n; i++) {
        var a = a0 + step * i;
        d += ' Q' + pt(a + step * 0.2, rMid, lean * 0.3) + ' ' + pt(a + step * 0.5, rOut, lean)
          + ' Q' + pt(a + step * 0.8, rMid, lean * 0.3) + ' ' + pt(a + step, rIn);
      }
      d += ' Q' + cx + ' ' + (cy + rIn * 1.05).toFixed(1) + ' ' + pt(a0, rIn) + ' Z';
      return '<path class="pt-aura-shell ' + cls + '" d="' + d + '" fill="' + fill + '" fill-opacity="' + alpha
        + '" stroke="' + p.stroke + '" stroke-opacity=".75" stroke-width=".7" stroke-linejoin="round"/>';
    }
    // A zigzag bolt shooting outward at `deg` from radius r0 to r1.
    function bolt(deg, r0, r1, delay, dur) {
      var rad = deg * Math.PI / 180, px = -Math.sin(rad), py = -Math.cos(rad), pts = [];
      for (var j = 0; j <= 4; j++) {
        var r = r0 + (r1 - r0) * j / 4, off = (j === 0 || j === 4) ? 0 : (j % 2 ? 2.6 : -2.2);
        pts.push((cx + r * Math.cos(rad) + px * off).toFixed(1) + ',' + (cy - r * Math.sin(rad) + py * off).toFixed(1));
      }
      pts = pts.join(' ');
      return '<g class="pt-bolt" style="animation-delay:' + delay + 's;animation-duration:' + dur + 's">'
        + '<polyline points="' + pts + '" fill="none" stroke="' + p.bolt + '" stroke-width="3.2" stroke-opacity=".75" stroke-linecap="round" stroke-linejoin="round"/>'
        + '<polyline points="' + pts + '" fill="none" stroke="' + p.core + '" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/>'
        + '</g>';
    }
    return '<g class="pt-aura">' + p.glow
      + p.shells.map(function (s) { return shell.apply(null, s); }).join('')
      + (p.bolts || []).map(function (b) { return bolt.apply(null, b); }).join('')
      + (p.embers || []).map(function (e) {
        return '<circle class="pt-ember" cx="' + e[0] + '" cy="' + e[1] + '" r="' + e[2] + '" fill="' + p.core
          + '" style="animation-delay:' + e[3] + 's"/>';
      }).join('')
      + '</g>';
  }

  /* ── Susano (huyền thoại, 310–360 🔥) ──────────────────────────────
     A translucent flame giant — horned helmet, glowing eyes, armoured
     ribcage, flame skirt — with its owner's dark silhouette standing
     inside, wrapped in a three-layer aura of its colour (stronger than
     Thập Vĩ's two). Each one: c main, l light, d dark, k bolt core,
     rgb/lrgb (CSS glow), horn style, weapon, back piece. */
  var SU = {
    su1: { name: 'Susano Huyết Hỏa', c: '#ef4444', l: '#fecaca', d: '#7f1d1d', k: '#fff1f2',
      rgb: '239,68,68', lrgb: '254,202,202', horn: 'tengu', hand: 'sword', off: 'mirror' },
    su2: { name: 'Susano Lục Ngọc', c: '#22c55e', l: '#bbf7d0', d: '#14532d', k: '#f0fdf4',
      rgb: '34,197,94', lrgb: '187,247,208', horn: 'crest', beads: true, ring: true },
    su3: { name: 'Susano Tử Lôi', c: '#a855f7', l: '#e9d5ff', d: '#581c87', k: '#faf5ff',
      rgb: '168,85,247', lrgb: '233,213,255', horn: 'horns', hand: 'bow', bolts: true },
    su4: { name: 'Susano Thiên Dực', c: '#3b82f6', l: '#bfdbfe', d: '#1e3a8a', k: '#eff6ff',
      rgb: '59,130,246', lrgb: '191,219,254', horn: 'perfect', hand: 'sword', back: 'wings', bolts: true },
    su5: { name: 'Susano Huyết Nguyệt', c: '#d946ef', l: '#f5d0fe', d: '#701a75', k: '#fdf4ff',
      rgb: '217,70,239', lrgb: '245,208,254', horn: 'flame', back: 'moon', sash: true, bolts: true, dark: true },
  };

  var SU_HORN = {
    tengu: 'M30.5 14 C31 8 35 3.5 40.5 1.5 C37.5 5.5 35 10 33.6 14.6 Z',
    crest: 'M26 15.5 L23.5 8.5 L28.4 13 L29.8 6 L32 11.5 L34.2 6 L35.6 13 L40.5 8.5 L38 15.5 Z',
    horns: 'M27 15 C24 11 23 7 24.5 3.5 C26 8 28 11 30 13.5 Z M37 15 C40 11 41 7 39.5 3.5 C38 8 36 11 34 13.5 Z',
    perfect: 'M30.6 14 L32 0.5 L33.4 14 Z M26 16 C22 13 20.5 9 21 6 C23.5 9.5 25.5 11.5 28 13 Z M38 16 C42 13 43.5 9 43 6 C40.5 9.5 38.5 11.5 36 13 Z',
    flame: 'M29.5 14.5 C28 10 30.5 7 32.6 0.5 C33.4 5.5 36.6 9 34.6 14.5 Z M25.5 17 C23 14 23.5 10 25.5 7.5 C25.6 11 27.2 12.6 28.6 13.8 Z M38.5 17 C41 14 40.5 10 38.5 7.5 C38.4 11 36.8 12.6 35.4 13.8 Z',
  };

  function susanoArt(o) {
    var c = o.c, l = o.l, d = o.d;
    var edge = ' stroke="' + l + '" stroke-width=".8" stroke-linejoin="round" stroke-linecap="round"';
    var out = '';
    var embers = [[14, 52, .9, 0], [22, 57, .7, .6], [29, 55, 1, 1.2], [36, 58, .8, .3], [43, 54, 1, .9],
      [50, 56, .7, 1.5], [10, 44, .8, .45], [54, 46, .9, 1.05], [18, 40, .6, 1.35], [47, 40, .6, .15]];
    var bolts = o.bolts ? [[155, 27, 46, 0, 1.4], [60, 28, 47, .45, 1.7], [112, 30, 48, 1, 1.5],
      [20, 26, 45, .7, 1.3], [205, 25, 42, 1.2, 1.8], [-25, 25, 42, .2, 1.6], [85, 30, 49, .9, 1.9]] : [];
    out += aura({
      glow: '<ellipse cx="32" cy="36" rx="28" ry="28" fill="' + c + '" fill-opacity=".2"/>',
      stroke: l, bolt: o.dark ? '#18181b' : c, core: o.dark ? '#f87171' : o.k,
      shells: [['pt-aura-a', 41, 31, 11, 7, c, '.24'], ['pt-aura-b', 34, 26.5, 13, 5, d, '.3'], ['pt-aura-c', 28, 22, 9, 4, l, '.16']],
      bolts: bolts, embers: embers,
    });
    // Behind the giant: wings or the blood moon.
    if (o.back === 'wings') {
      out += '<g class="pt-su-wings">'
        + '<path d="M18 31 C8 24 0 15 -1.5 3 C3.5 9.5 8 11.5 12.5 12.5 C8.5 15.5 6.5 19 6.5 22.5 C10.5 22.5 13.5 24.5 16.5 27 Z"'
        + ' fill="' + l + '" fill-opacity=".55" stroke="' + o.k + '" stroke-width="1.1" stroke-linejoin="round"/>'
        + '<path d="M46 31 C56 24 64 15 65.5 3 C60.5 9.5 56 11.5 51.5 12.5 C55.5 15.5 57.5 19 57.5 22.5 C53.5 22.5 50.5 24.5 47.5 27 Z"'
        + ' fill="' + l + '" fill-opacity=".55" stroke="' + o.k + '" stroke-width="1.1" stroke-linejoin="round"/>'
        + '<path d="M15 26 L4 10 M13 21 L6 15 M49 26 L60 10 M51 21 L58 15" stroke="' + c + '" stroke-width=".9" stroke-opacity=".9"/>'
        + '</g>';
    } else if (o.back === 'moon') {
      var tm = [0, 120, 240].map(function (deg) {
        var r = deg * Math.PI / 180;
        return '<circle cx="' + (54 + 4.2 * Math.cos(r)).toFixed(2) + '" cy="' + (9 + 4.2 * Math.sin(r)).toFixed(2) + '" r=".9" fill="#450a0a"/>';
      }).join('');
      out += '<g class="pt-su-moon"><circle cx="54" cy="9" r="8.5" fill="#dc2626" stroke="#fca5a5" stroke-width=".6"/>'
        + '<circle cx="54" cy="9" r="4.2" fill="none" stroke="#450a0a" stroke-width=".5"/>'
        + '<circle cx="54" cy="9" r="6.5" fill="none" stroke="#450a0a" stroke-width=".4" stroke-opacity=".6"/>'
        + '<circle cx="54" cy="9" r="1.2" fill="#450a0a"/>' + tm + '</g>';
    }
    if (o.ring) {
      out += '<ellipse class="pt-su-ring" cx="32" cy="61" rx="24" ry="3.4" fill="' + c + '" fill-opacity=".3" stroke="' + l + '" stroke-width=".8"/>';
    }
    out += '<g class="pt-body pt-su-float">';
    // Flame skirt + the owner's silhouette inside it.
    out += '<path d="M17 44 C16 50 15 54 12.5 60 C15.5 57 17 58 18 61.5 C20 57.5 22 58 23 62.5 C25 58.5 27 59 28.5 63 C30 59 31 59.5 32 63.8'
      + ' C33 59.5 34 59 35.5 63 C37 59 39 58.5 41 62.5 C42 58 44 57.5 46 61.5 C47 58 48.5 57 51.5 60 C49 54 48 50 47 44 Z"'
      + ' fill="' + c + '" fill-opacity=".45"' + edge + '/>';
    // Arms (behind the chest), shoulder plates, hands.
    out += '<path d="M14.5 31.5 C10 35.5 8 40 8.6 45.5 M49.5 31.5 C54 35.5 56 40 55.4 45.5" stroke="' + c + '" stroke-width="5.4"'
      + ' stroke-opacity=".7" fill="none" stroke-linecap="round"/>'
      + '<path d="M14.5 31.5 C10 35.5 8 40 8.6 45.5 M49.5 31.5 C54 35.5 56 40 55.4 45.5" stroke="' + l + '" stroke-width=".7"'
      + ' fill="none" stroke-linecap="round" stroke-dasharray="2.2 1.6"/>'
      + '<circle cx="8.6" cy="46.5" r="2.9" fill="' + c + '" fill-opacity=".75"' + edge + '/>'
      + '<circle cx="55.4" cy="46.5" r="2.9" fill="' + c + '" fill-opacity=".75"' + edge + '/>';
    // Chest: armoured ribcage.
    out += '<path d="M18 30 C24 26 40 26 46 30 L44.5 45 C38 48.5 26 48.5 19.5 45 Z" fill="' + c + '" fill-opacity=".55"' + edge + '/>'
      + (o.sash
        ? '<path d="M20 31 L44 44 M19.8 41 L44.3 34" stroke="' + l + '" stroke-width="1.4" stroke-opacity=".85" fill="none"/>'
        : '<path d="M22 33.5 Q32 37.5 42 33.5 M21.5 37.5 Q32 41.5 42.5 37.5 M21 41.5 Q32 45 43 41.5 M32 28.5 V46.5"'
          + ' stroke="' + l + '" stroke-width=".7" stroke-opacity=".9" fill="none"/>')
      + '<path d="M11.5 31 C11.5 26 18 23.5 22.5 27 L20.5 33.5 C17 33.5 14 33.5 11.5 31 Z M52.5 31 C52.5 26 46 23.5 41.5 27 L43.5 33.5 C47 33.5 50 33.5 52.5 31 Z"'
      + ' fill="' + d + '" fill-opacity=".55"' + edge + '/>';
    if (o.beads) {
      out += [22, 27, 32, 37, 42].map(function (x, i) {
        var y = 31 + Math.abs(i - 2) * -0.9 + 2;
        return '<circle cx="' + x + '" cy="' + y.toFixed(1) + '" r="1.5" fill="' + l + '" stroke="' + d + '" stroke-width=".5"/>';
      }).join('');
    }
    out += '<g fill="#0f172a" fill-opacity=".82"><circle cx="32" cy="44.2" r="2.1"/>'
      + '<path d="M29 55 C28.8 49.5 30 46.6 32 46.6 C34 46.6 35.2 49.5 35 55 Z"/></g>';
    // Helmet head, horn, glowing eyes, fanged jaw.
    out += '<path d="' + SU_HORN[o.horn] + '" fill="' + l + '" fill-opacity=".8" stroke="' + c + '" stroke-width=".6" stroke-linejoin="round"/>'
      + '<path d="M25 25.5 C23.5 18 26 12.5 32 12.5 C38 12.5 40.5 18 39 25.5 C36 28.5 28 28.5 25 25.5 Z" fill="' + c + '" fill-opacity=".72"' + edge + '/>'
      + '<path d="M25.6 18.4 L30 20 M38.4 18.4 L34 20" stroke="' + d + '" stroke-width="1.1" stroke-linecap="round"/>'
      + '<g class="pt-eye"><circle cx="29" cy="20.8" r="2.4" fill="' + l + '" fill-opacity=".55"/><circle cx="35" cy="20.8" r="2.4" fill="' + l + '" fill-opacity=".55"/>'
      + '<ellipse cx="29" cy="20.8" rx="1.6" ry="1.05" fill="#fff"/><ellipse cx="35" cy="20.8" rx="1.6" ry="1.05" fill="#fff"/></g>'
      + '<path d="M27.4 24.4 Q32 26.8 36.6 24.4" stroke="' + d + '" stroke-width=".9" fill="none" stroke-linecap="round"/>'
      + '<path d="M29 24.7v1.2M31 25.3v1.3M33 25.3v1.3M35 24.7v1.2" stroke="' + l + '" stroke-width=".7" stroke-linecap="round"/>';
    // Weapon in the front hand (+ off-hand piece).
    if (o.hand === 'sword') {
      out += '<g class="pt-su-weapon"><path d="M54.3 46 L61.6 15.5 L63.2 16.2 L56.6 46.8 Z" fill="' + o.k + '" fill-opacity=".9" stroke="' + c + '" stroke-width=".6"/>'
        + '<path d="M51.8 44.6 L59.4 47.4" stroke="' + l + '" stroke-width="1.6" stroke-linecap="round"/></g>';
    } else if (o.hand === 'bow') {
      out += '<g class="pt-su-weapon"><path d="M56.5 26 Q68 43 56.5 60" stroke="' + l + '" stroke-width="1.6" fill="none" stroke-linecap="round"/>'
        + '<path d="M56.5 26 L56.5 60" stroke="' + l + '" stroke-width=".5" stroke-opacity=".8"/>'
        + '<polyline class="pt-su-arrow" points="47,43 51,41.6 54,44.2 58,42.4 61,44.6 66.5,43" fill="none" stroke="' + o.k + '" stroke-width="1.3"'
        + ' stroke-linejoin="round" stroke-linecap="round"/></g>';
    }
    if (o.off === 'mirror') {
      out += '<g class="pt-su-weapon"><circle cx="6.5" cy="44" r="6.4" fill="' + c + '" fill-opacity=".35" stroke="' + l + '" stroke-width="1.2"/>'
        + '<circle cx="6.5" cy="44" r="3.6" fill="none" stroke="' + l + '" stroke-width=".6" stroke-opacity=".8"/>'
        + '<circle cx="6.5" cy="44" r="1.2" fill="' + o.k + '"/></g>';
    }
    if (o.dark) { // black lightning crackling round the hands
      out += '<polyline class="pt-bolt" style="animation-duration:1.3s" points="4,41 7,44 5,47 9,50 7,53" fill="none" stroke="#18181b" stroke-width="1.4" stroke-linejoin="round"/>'
        + '<polyline class="pt-bolt" style="animation-duration:1.6s;animation-delay:.6s" points="60,41 57,44 59,47 55,50 57,53" fill="none" stroke="#18181b" stroke-width="1.4" stroke-linejoin="round"/>';
    }
    return out + '</g>';
  }

  var ART = {
    meo: function () {
      var c = '#f6a04d', d = '#dc7f2e', cream = '#ffe7c9';
      return legs('pt-leg-b', [19, 38], 46, 11, d)
        + '<path class="pt-tail" d="M17 41 C7 40 4 29 9 22 C11 19 15 21 13 24 C9 30 11 36 19 37 Z" fill="' + c + '"/>'
        + '<g class="pt-body">'
        + '<ellipse cx="30" cy="42" rx="16" ry="10" fill="' + c + '"/>'
        + '<ellipse cx="33" cy="46.5" rx="10" ry="4.5" fill="' + cream + '"/>'
        + '<path d="M23 33.5q2 4 0 8M29 32.5q2 4 0 8" stroke="' + d + '" stroke-width="2" fill="none" stroke-linecap="round"/>'
        + '<path d="M39 25 L40 13 L47 21 Z" fill="' + c + '"/><path d="M41 21 L41.5 16 L45 20 Z" fill="#ff9fb0"/>'
        + '<path d="M49 21 L56 13 L56.5 25 Z" fill="' + c + '"/><path d="M51 21 L54.5 16.5 L55 22 Z" fill="#ff9fb0"/>'
        + '<circle cx="47" cy="31" r="11" fill="' + c + '"/>'
        + '<path d="M43 22.5q1.5 2 0 4M47 21.5q1.5 2 0 4" stroke="' + d + '" stroke-width="1.6" fill="none" stroke-linecap="round"/>'
        + '<ellipse cx="50" cy="35.5" rx="5.5" ry="3.8" fill="' + cream + '"/>'
        + eyes([44, 51.5], 30, '#3b2412')
        + '<path d="M49.2 33.4h2.4l-1.2 1.4z" fill="#ff7a8a"/>'
        + '<path d="M50.4 34.8q0 1.6-1.6 1.6M50.4 34.8q0 1.6 1.6 1.6" stroke="#7a4a1c" stroke-width=".8" fill="none" stroke-linecap="round"/>'
        + '<path d="M56 34.5h5M56 36.5l4.5 1.2M39 34.5h-4M39 36.5l-3.5 1" stroke="#c98a55" stroke-width=".7" stroke-linecap="round"/>'
        + '<ellipse cx="42.5" cy="35" rx="2" ry="1.2" fill="#ff8a8a" opacity=".55"/><ellipse cx="55.5" cy="35" rx="1.6" ry="1.1" fill="#ff8a8a" opacity=".55"/>'
        + '</g>'
        + legs('pt-leg-a', [23, 42], 46, 12, c);
    },
    shiba: function () {
      var c = '#e9a051', d = '#c97c2d', cream = '#fff4e2';
      return legs('pt-leg-b', [19, 38], 45, 12, d)
        + '<g class="pt-tail"><path d="M17 36 C9 36 8 25 15 23 C21 21 23 29 18 30" stroke="' + c + '" stroke-width="6" fill="none" stroke-linecap="round"/>'
        + '<path d="M16 34 C11 33 11 27 15 26" stroke="' + cream + '" stroke-width="2.2" fill="none" stroke-linecap="round"/></g>'
        + '<g class="pt-body">'
        + '<ellipse cx="30" cy="41" rx="16" ry="10.5" fill="' + c + '"/>'
        + '<ellipse cx="34" cy="45.5" rx="10" ry="5.5" fill="' + cream + '"/>'
        + '<path d="M40 22 L41.5 11 L48.5 19 Z" fill="' + c + '"/><path d="M42 20 L42.8 14.5 L46.5 18.5 Z" fill="' + cream + '"/>'
        + '<path d="M50 19 L57.5 11.5 L57.5 23 Z" fill="' + c + '"/><path d="M52 19 L56 15.5 L56 21 Z" fill="' + cream + '"/>'
        + '<circle cx="48" cy="29" r="11.5" fill="' + c + '"/>'
        + '<path d="M38 31 C40 40 56 42 60 33 C58 30 54 31 50 31 C46 31 42 28 38 31 Z" fill="' + cream + '"/>'
        + '<ellipse cx="44" cy="23.5" rx="1.6" ry="1" fill="' + cream + '"/><ellipse cx="52" cy="23.5" rx="1.6" ry="1" fill="' + cream + '"/>'
        + eyes([44.5, 52.5], 28, '#2d1a0c')
        + '<ellipse cx="57.6" cy="31.6" rx="2" ry="1.5" fill="#2d1a0c"/>'
        + '<path d="M55.5 34.5q-2 2.4-4.5 .6" stroke="#2d1a0c" stroke-width="1" fill="none" stroke-linecap="round"/>'
        + '<path d="M53.2 35.2q.6 2.4 1.6 0z" fill="#ff7a8a"/>'
        + '<path d="M38 38 Q46 42 55 38" stroke="#e8433b" stroke-width="3" fill="none" stroke-linecap="round"/>'
        + '<circle cx="47" cy="41.3" r="1.9" fill="#ffd257"/>'
        + '</g>'
        + legs('pt-leg-a', [23, 42], 45, 13, c);
    },
    cut: function () {
      var c = '#2f3b52', belly = '#fbfdff', o = '#ffa630';
      return '<g class="pt-leg pt-leg-b"><ellipse cx="27" cy="58" rx="6" ry="2.6" fill="' + o + '"/></g>'
        + '<g class="pt-leg pt-leg-a"><ellipse cx="39" cy="58" rx="6" ry="2.6" fill="' + o + '"/></g>'
        + '<g class="pt-body">'
        + '<ellipse cx="32" cy="37" rx="15" ry="20" fill="' + c + '"/>'
        + '<ellipse cx="34.5" cy="41" rx="10" ry="14.5" fill="' + belly + '"/>'
        + '<path d="M22 23 C26 16 40 15 44 24 C40 22 36 27 34 30 C30 26 26 24 22 23 Z" fill="' + c + '"/>'
        + '<path class="pt-wing" d="M19 33 C13 38 12 47 16 50 C19 46 21 41 22 36 Z" fill="#232d40"/>'
        + eyes([33.5, 40.5], 27, '#141a26')
        + '<path d="M40 30.5 L49 32.5 L40 34.5 Z" fill="' + o + '"/>'
        + '<ellipse cx="31" cy="32" rx="2.2" ry="1.3" fill="#ff8fa3" opacity=".75"/><ellipse cx="44" cy="31.5" rx="1.6" ry="1.1" fill="#ff8fa3" opacity=".75"/>'
        + '<path d="M26 17.5 Q32 11 39 16.5" stroke="#e8433b" stroke-width="3.2" fill="none" stroke-linecap="round"/>'
        + '<circle cx="39.5" cy="16" r="2.4" fill="#fff"/>'
        + '</g>';
    },
    cao: function () {
      var c = '#f2662a', d = '#d24d16', w = '#fff8ef', sock = '#5a2b16';
      return legs('pt-leg-b', [20, 38], 46, 11, sock)
        + '<g class="pt-tail"><path d="M18 40 C6 44 -1 34 4 23 C6 31 11 33 15 31 C12 28 13 24 16 22 C17 30 21 34 22 37 Z" fill="' + c + '"/>'
        + '<path d="M4 23 C2 26 2.5 31 5 34 C6 30 7 27 4 23 Z" fill="' + w + '"/>'
        + '<path d="M4 23 C5 20 7 19 8.5 18.5 C7.5 21 7 22 4 23 Z" fill="#ffd257"/></g>'
        + '<g class="pt-body">'
        + '<ellipse cx="30" cy="42" rx="15" ry="9.5" fill="' + c + '"/>'
        + '<ellipse cx="35" cy="46" rx="8.5" ry="4.5" fill="' + w + '"/>'
        + '<path d="M40 24 L42 11 L49 21 Z" fill="' + c + '"/><path d="M42 12.5 L42.6 16 L45 15.5 Z" fill="' + sock + '"/>'
        + '<path d="M50 21 L57 11 L58 24 Z" fill="' + c + '"/><path d="M56.5 12 L54.5 15 L57.2 15.5 Z" fill="' + sock + '"/>'
        + '<path d="M38 27 C38 20 52 17 57 24 C59 28 62 31 63 33 C58 37 47 38 41 35 C39 33 38 30 38 27 Z" fill="' + c + '"/>'
        + '<path d="M44 32 C49 35 57 35 63 33 C58 38 48 39 43 35 Z" fill="' + w + '"/>'
        + '<ellipse cx="62.6" cy="32.6" rx="1.7" ry="1.4" fill="#2a160c"/>'
        + eyes([47, 54.5], 27.5, '#2a160c')
        + '<path d="M45 24.5l3 1M56.5 24.5l-3 1" stroke="' + d + '" stroke-width="1.2" stroke-linecap="round"/>'
        + '<ellipse cx="51" cy="31.5" rx="1.8" ry="1.1" fill="#ff8a8a" opacity=".6"/>'
        + '</g>'
        + legs('pt-leg-a', [24, 42], 46, 12, sock);
    },
    rong: function () {
      var c = '#35c297', d = '#1f9a74', belly = '#fff1b8', horn = '#fff3d6';
      return legs('pt-leg-b', [21, 37], 45, 12, d)
        + '<g class="pt-tail"><path d="M18 42 C10 46 5 44 3 38" stroke="' + c + '" stroke-width="5.5" fill="none" stroke-linecap="round"/>'
        + '<path d="M3 38 L-1 33 L6 34.5 Z" fill="#ff7a59"/></g>'
        + '<path class="pt-wing" d="M26 33 C20 21 28 14 33 19 C34 23 36 22 38 20 C39 26 35 32 30 34 Z" fill="#8be0c4" stroke="' + d + '" stroke-width="1.2"/>'
        + '<g class="pt-body">'
        + '<ellipse cx="30" cy="42" rx="15" ry="10" fill="' + c + '"/>'
        + '<ellipse cx="33" cy="46" rx="9.5" ry="5" fill="' + belly + '"/>'
        + '<path d="M26 44.5h14M27 47.5h12" stroke="#f0d27a" stroke-width="1" stroke-linecap="round"/>'
        + '<path d="M20 34l2-3 2 3M26 32l2-3 2 3" fill="#ff7a59"/>'
        + '<path d="M42 20 L41 12 L46 18 Z" fill="' + horn + '"/><path d="M51 18 L55 11 L55 20 Z" fill="' + horn + '"/>'
        + '<circle cx="48" cy="29" r="11" fill="' + c + '"/>'
        + '<ellipse cx="55" cy="33" rx="7" ry="5" fill="' + c + '"/>'
        + '<ellipse cx="56" cy="35" rx="5.5" ry="3" fill="' + belly + '"/>'
        + '<circle cx="59" cy="31.5" r=".8" fill="' + d + '"/>'
        + eyes([45.5, 52], 27, '#183a30')
        + '<ellipse cx="43.5" cy="32" rx="1.8" ry="1.1" fill="#ff8a8a" opacity=".6"/>'
        + '<g class="pt-fire"><path d="M63 33 C67 31 69 34 66 35 C70 35 70 39 65 38 C66 36 64 35 63 35 Z" fill="#ffb534"/>'
        + '<path d="M64 34.3 C66 33.6 67 35 65.5 35.6 Z" fill="#ff6a3d"/></g>'
        + '</g>'
        + legs('pt-leg-a', [25, 41], 45, 13, c);
    },

    // ── Vĩ thú (1–9 đuôi), chibi: short legs, oversized heads, inked
    // outlines and shiny eyes; each wrapped in its own chakra aura
    // (viAura, added below ART) that grows with the number of tails.
    vi1: function () { // Lửng Cát Nhất Vĩ — sand tanuki, ringed tail, leaf on its head
      var c = '#e4c28c', d = '#b88a50', ln = '#7a5532', cream = '#f8ebd2', mask = '#8a6440', mk = '#a87442';
      return legs2('pt-leg-b', [20, 35], 50, 8, d, ln)
        + '<g class="pt-tail">'
        + '<path d="M19 45 C11 48 2 45 .5 36 C-.5 28 5 22 11 24.5 C14 26 13 29 10.5 29 C8 31 10 37 19 40 Z" fill="' + c + '"' + ink(ln) + '/>'
        + '<path d="M1.6 30.5 Q5 29 8.6 31.2 M1.2 37 Q5.5 37.4 10.5 39.8 M6 43.4 Q9.5 43 13 44.6" stroke="' + d + '" stroke-width="2.3" fill="none" stroke-linecap="round"/>'
        + '<path d="M6 23.8 C8 22.8 10.4 23.4 11 24.5 C9 24.6 7.4 25.2 6 26.6 Z" fill="' + mask + '"/>'
        + '</g>'
        + '<g class="pt-body">'
        + '<ellipse cx="29" cy="47" rx="13" ry="9" fill="' + c + '"' + ink(ln) + '/>'
        + '<ellipse cx="31.5" cy="50" rx="8" ry="5" fill="' + cream + '"/>'
        + '<path d="M20 44.5 q2.4 -2.6 5 -.4 q-1.6 2 -3.4 .6 M26 41.6 q2.2 -1.8 4.4 0" stroke="' + mk + '" stroke-width=".8" fill="none" stroke-linecap="round"/>'
        + '<circle cx="36.5" cy="19.5" r="5" fill="' + c + '"' + ink(ln) + '/><circle cx="36.5" cy="19.5" r="2.6" fill="' + mask + '"/>'
        + '<circle cx="57.5" cy="19.5" r="5" fill="' + c + '"' + ink(ln) + '/><circle cx="57.5" cy="19.5" r="2.6" fill="' + mask + '"/>'
        + '<circle cx="47" cy="31" r="14" fill="' + c + '"' + ink(ln) + '/>'
        + '<path d="M38 22.5 Q47 18 56 22.5 Q51 21.6 47 24 Q43 21.6 38 22.5 Z" fill="' + d + '" opacity=".55"/>'
        + '<path d="M36 31 C36 26 41 25 44.6 28 C46 29.2 48 29.2 49.4 28 C53 25 58 26 58 31 C58 35 54 35.6 51 33.6 C49.2 32.4 44.8 32.4 43 33.6 C40 35.6 36 35 36 31 Z" fill="' + mask + '"/>'
        + '<ellipse cx="47" cy="38" rx="6.4" ry="4.4" fill="' + cream + '"/>'
        + shinyEyes([41.6, 52.4], 30.6, '#140c06', 2.2, 2.6, null, '#fff8e6')
        + '<ellipse cx="47" cy="35.6" rx="1.9" ry="1.3" fill="#2a1a0e"/>'
        + '<path d="M45 38.4 q2 1.8 4 0" stroke="#3b2412" stroke-width="1" fill="none" stroke-linecap="round"/>'
        + '<path d="M46.2 38.9 l.8 1.3 l.8 -1.3 Z" fill="#fff"/>'
        + chibiCheeks(38.6, 55.4, 36.4)
        + '<path d="M42 18.5 C40.5 10.5 48.5 7 54.5 8.6 C53.6 14.6 48.6 19 42 18.5 Z" fill="#6cc04a" stroke="#3f8f2e" stroke-width=".7"/>'
        + '<path d="M43.4 17.6 Q48 13 53.4 9.6 M41.6 18.8 q-1.4 1.4 -1 3" stroke="#3f8f2e" stroke-width=".7" fill="none" stroke-linecap="round"/>'
        + '</g>'
        + legs2('pt-leg-a', [24, 39], 50, 9, c, ln);
    },
    vi2: function () { // Mèo Lửa Nhị Vĩ — white cat, blue flames on its tails, ears and back
      var c = '#fdfbff', sh = '#e6e0f6', ln = '#8f86bd', fl = '#3b82f6', fl2 = '#bfdbfe';
      var tail = function (d) {
        return '<path d="' + d + '" stroke="' + ln + '" stroke-width="5.4" fill="none" stroke-linecap="round"/>'
          + '<path d="' + d + '" stroke="' + c + '" stroke-width="3.8" fill="none" stroke-linecap="round"/>';
      };
      return legs2('pt-leg-b', [20, 35], 50, 8, sh, ln)
        + '<g class="pt-tail">'
        + tail('M20 45 C12 46 8 40 7 33 C6.4 28 4 26 1.5 27.5')
        + tail('M20 47.5 C13 50 7 49 4 44 C2.6 41.6 .6 41 -.6 42')
        + flame(1.2, 29.5, 3.6, fl, fl2) + flame(-.8, 44, 3.2, fl, fl2)
        + '</g>'
        + '<g class="pt-body">'
        + '<ellipse cx="29" cy="47" rx="12.5" ry="8.5" fill="' + c + '"' + ink(ln) + '/>'
        + '<path d="M21 50.5 q8 3.6 16 0" stroke="' + sh + '" stroke-width="2" fill="none" stroke-linecap="round"/>'
        + flame(24, 41.6, 2.4, fl, fl2) + flame(30.5, 40.4, 1.9, fl, fl2)
        + '<path d="M35.5 23 L36 8.5 L45 17.5 Z" fill="' + c + '"' + ink(ln) + '/><path d="M37.6 18.5 L38 12.6 L42.6 17 Z" fill="' + fl2 + '"/>'
        + '<path d="M49.5 17.5 L58.5 8.5 L59.5 23 Z" fill="' + c + '"' + ink(ln) + '/><path d="M52 16.6 L56.8 12 L57.4 18.6 Z" fill="' + fl2 + '"/>'
        + flame(36.1, 10.4, 2, fl, fl2) + flame(58.6, 10.4, 2, fl, fl2)
        + '<circle cx="47" cy="31" r="13.5" fill="' + c + '"' + ink(ln) + '/>'
        + '<path d="M47 19.2 C44.8 22.4 45.4 25 47 26.6 C48.6 25 49.2 22.4 47 19.2 Z" fill="' + fl + '"/>'
        + '<path d="M42.6 21 q-1 1.8 .2 3.2 M51.4 21 q1 1.8 -.2 3.2" stroke="' + fl + '" stroke-width=".9" fill="none" stroke-linecap="round"/>'
        + shinyEyes([41.8, 52.2], 30.8, '#2563eb', 2.4, 2.9, '#0b1a4a')
        + '<path d="M45.8 34.4h2.4l-1.2 1.3z" fill="#ff8fab"/>'
        + '<path d="M45 36.2 q1 1 2 0 q1 1 2 0" stroke="#6b5e9a" stroke-width=".8" fill="none" stroke-linecap="round"/>'
        + chibiCheeks(38.6, 55.4, 35.2)
        + '<path d="M60 34h4.4M60 36l3.8 1M34 34h-4.4M34 36l-3.8 1" stroke="#b9b0d6" stroke-width=".7" stroke-linecap="round"/>'
        + '</g>'
        + legs2('pt-leg-a', [24, 39], 50, 9, c, ln);
    },
    vi3: function () { // Rùa Tam Vĩ — turtle with a spiked shell and three stubby tails
      var skin = '#86d1a8', d = '#4f9a72', ln = '#2f6e52', shell = '#3a8566', plate = '#5fb58a', rim = '#e8d8a8', spike = '#e2edf3';
      var spikes = [[15, 35], [21, 30.6], [29, 28.6], [37, 30.6], [43, 35]].map(function (p) {
        return '<path d="M' + (p[0] - 2.2) + ' ' + (p[1] + 1.4) + ' L' + p[0] + ' ' + (p[1] - 3.6) + ' L' + (p[0] + 2.2) + ' ' + (p[1] + 1.4) + ' Z" fill="' + spike + '" stroke="' + ln + '" stroke-width=".6" stroke-linejoin="round"/>';
      }).join('');
      return legs2('pt-leg-b', [17, 35], 50, 7, d, ln)
        + tails(3, 14, 50, 13, 2.8, skin, d, ln)
        + '<g class="pt-body">'
        + spikes
        + '<path d="M9 52 C9 35 18 28.6 29 28.6 C40 28.6 48 35 48 52 Z" fill="' + shell + '"' + ink(ln) + '/>'
        + '<path d="M22 36.4l5-3 5 3v5l-5 3-5-3z M13.6 46l4-2.5 4 2.5v4h-8z M33.4 46l4-2.5 4 2.5v4h-8z" fill="' + plate + '" stroke="' + ln + '" stroke-width=".5"/>'
        + '<path d="M15 39 q3 -3 6 -3.4 M43 39 q-3 -3 -6 -3.4" stroke="' + plate + '" stroke-width="1.4" fill="none" stroke-linecap="round"/>'
        + '<path d="M14 33.6 Q22 29.8 28 30.4" stroke="#fff" stroke-opacity=".35" stroke-width="1.6" fill="none" stroke-linecap="round"/>'
        + '<rect x="7" y="50.2" width="43" height="4.2" rx="2.1" fill="' + rim + '" stroke="' + ln + '" stroke-width=".7"/>'
        + '<circle cx="52" cy="38" r="11" fill="' + skin + '"' + ink(ln) + '/>'
        + '<path d="M45 32 q7 -4.4 14 0" stroke="' + d + '" stroke-width="1.2" fill="none" stroke-linecap="round"/>'
        + shinyEyes([48, 56.6], 37.4, '#183a2a', 2.1, 2.6)
        + '<path d="M50.4 42 q2.1 1.8 4.2 0" stroke="' + ln + '" stroke-width="1" fill="none" stroke-linecap="round"/>'
        + chibiCheeks(45.4, 59.6, 41.6)
        + '<path d="M58.6 24.6 c-1.7 2.5 -1.7 4.2 0 4.6 c1.7 -.4 1.7 -2.1 0 -4.6 Z" fill="#7dd3fc" stroke="#0e7490" stroke-width=".5"/>'
        + '</g>'
        + legs2('pt-leg-a', [21, 39], 50, 8, skin, ln);
    },
    vi4: function () { // Khỉ Tứ Vĩ — lava-red monkey, spiky mane, golden headband, ember-tipped tails
      var c = '#c8553a', d = '#963c25', ln = '#6b2615', face = '#f8dcbc', lava = '#fb923c';
      var mane = '';
      for (var i = 0; i <= 12; i++) {
        var a = (200 - i * 18.3) * Math.PI / 180, a2 = a - 9 * Math.PI / 180;
        mane += (i ? ' L' : 'M') + (47 + 13 * Math.cos(a)).toFixed(1) + ' ' + (30 - 13 * Math.sin(a)).toFixed(1)
          + ' L' + (47 + 17.5 * Math.cos(a2)).toFixed(1) + ' ' + (30 - 17.5 * Math.sin(a2)).toFixed(1);
      }
      return legs2('pt-leg-b', [20, 35], 50, 8, d, ln)
        + tails(4, 20, 45, 20, 2.4, c, lava, ln)
        + '<g class="pt-body">'
        + '<ellipse cx="29" cy="47" rx="12.5" ry="8.5" fill="' + c + '"' + ink(ln) + '/>'
        + '<ellipse cx="31.5" cy="50" rx="7" ry="4" fill="' + face + '"/>'
        + '<path d="M21.6 43.4 l2 2 l-1 2 M33.4 42.6 l-1.6 2.4 l1.4 1.6" stroke="' + lava + '" stroke-width="1" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'
        + '<path d="' + mane + ' Z" fill="' + d + '"' + ink(ln) + '/>'
        + '<circle cx="33.6" cy="31" r="4.6" fill="' + c + '"' + ink(ln) + '/><circle cx="33.6" cy="31" r="2.4" fill="' + face + '"/>'
        + '<circle cx="60.4" cy="31" r="4.6" fill="' + c + '"' + ink(ln) + '/><circle cx="60.4" cy="31" r="2.4" fill="' + face + '"/>'
        + '<circle cx="47" cy="30" r="13" fill="' + c + '"' + ink(ln) + '/>'
        + '<path d="M38 31 C38 24 45 22.5 47 26 C49 22.5 56 24 56 31 C56 38 51 41 47 41 C43 41 38 38 38 31Z" fill="' + face + '"/>'
        + '<path d="M35.4 24.2 Q47 18.2 58.6 24.2" stroke="#fbbf24" stroke-width="2.1" fill="none" stroke-linecap="round"/>'
        + '<circle cx="47" cy="20.9" r="1.5" fill="#ef4444" stroke="#92400e" stroke-width=".5"/>'
        + '<path d="M40.8 26 q2 -1.4 4 0 M49.2 26 q2 -1.4 4 0" stroke="' + d + '" stroke-width="1" fill="none" stroke-linecap="round"/>'
        + shinyEyes([43, 51], 30.2, '#2a160c', 2, 2.5)
        + '<circle cx="46" cy="35" r=".7" fill="' + d + '"/><circle cx="48" cy="35" r=".7" fill="' + d + '"/>'
        + '<path d="M44.6 37.2 q2.4 2.2 4.8 0" stroke="#5a1f10" stroke-width="1" fill="#fff" stroke-linecap="round"/>'
        + chibiCheeks(40, 54, 35)
        + '</g>'
        + legs2('pt-leg-a', [24, 39], 50, 9, c, ln);
    },
    vi5: function () { // Ngựa Ngũ Vĩ — white pony with a golden horn, pink mane, five ribbon tails
      var c = '#f8f6f1', sh = '#e4ddd1', ln = '#a39a8c', mane = '#ffb3cf', maneD = '#f472b6', hoof = '#9c8b7a';
      return legs2('pt-leg-b', [20, 35], 47, 11, sh, ln, hoof)
        + tails(5, 20, 44, 20, 2.3, mane, maneD, '#db2777')
        + '<g class="pt-body">'
        + '<ellipse cx="29" cy="45" rx="12.5" ry="8.5" fill="' + c + '"' + ink(ln) + '/>'
        + '<path d="M21 48.5 q8 3.6 16 0" stroke="' + sh + '" stroke-width="2" fill="none" stroke-linecap="round"/>'
        + '<path d="M37.6 26 C34.6 30 34.8 35.4 36.8 39.6 C38.6 35.4 40 31.4 41.8 28.4 Z" fill="' + mane + '" stroke="' + maneD + '" stroke-width=".6"/>'
        + '<path d="M41 17.2 L42.4 9.6 L46 16.2 Z" fill="' + c + '"' + ink(ln) + '/><path d="M42.4 15.6 L43 12 L44.6 15.2 Z" fill="#ffc9dc"/>'
        + '<circle cx="47" cy="28.5" r="12" fill="' + c + '"' + ink(ln) + '/>'
        + '<ellipse cx="54.6" cy="34.6" rx="7.4" ry="5.2" fill="' + c + '"' + ink(ln) + '/>'
        + '<circle cx="58.4" cy="33.6" r=".9" fill="' + ln + '"/>'
        + '<path d="M47.6 17.4 L50.6 6.2 L52.8 17.8 Z" fill="#fcd34d" stroke="#d97706" stroke-width=".6" stroke-linejoin="round"/>'
        + '<path d="M48.6 14.4 l3.2 -.9 M49.4 11.2 l2.5 -.7" stroke="#d97706" stroke-width=".6"/>'
        + '<path d="M37 21 C39 13 47 11.5 50.5 16 C46.5 16.4 44.6 19.6 44.4 23.6 C42 22.6 39.8 23.6 37.4 27 C36 25 36 23 37 21 Z" fill="' + mane + '" stroke="' + maneD + '" stroke-width=".6"/>'
        + shinyEyes([44.4, 51.2], 28.2, '#7a2350', 2.1, 2.6)
        + '<path d="M42.2 25.4 l-1.1 -1 M53.4 25.4 l1.1 -1" stroke="#4a2a3a" stroke-width=".7" stroke-linecap="round"/>'
        + smile(54.6, 37.6) + chibiCheeks(41, 57.8, 32.6)
        + '</g>'
        + legs2('pt-leg-a', [24, 39], 47, 12, c, ln, hoof);
    },
    vi6: function () { // Sên Lục Vĩ — glossy slug, eye stalks, frilly skirt, six little tails, bubbles
      var c = '#f5f2d6', ln = '#b8ad6e', spot = '#c9e7a3', frill = '#d9f99d';
      var skirt = 'M8.6 56.6';
      for (var x = 8.6; x < 58; x += 5) skirt += ' q2.5 3 5 0';
      return tails(6, 13, 53, 13, 2, c, '#bef264', ln)
        + '<g class="pt-body pt-squish">'
        + '<path d="' + skirt + ' L58.6 55 L8.6 55 Z" fill="' + frill + '" stroke="' + ln + '" stroke-width=".6"/>'
        + '<path d="M8 56 C8 48 17 45 28 45 C36 45 39 38 44 34 C50 29 61 31 62 41 C63 52 54 58 42 58 L11 58 C9 58 8 57 8 56 Z" fill="' + c + '"' + ink(ln) + '/>'
        + '<circle cx="20" cy="51" r="2.4" fill="' + spot + '"/><circle cx="29" cy="49" r="1.8" fill="' + spot + '"/><circle cx="37" cy="53" r="2" fill="' + spot + '"/>'
        + '<path d="M13.6 49.6 C19 46.6 27 46.2 33 47.4 M48 36 C51 33.6 55 33.4 58 35" stroke="#fff" stroke-width="1.8" stroke-opacity=".8" fill="none" stroke-linecap="round"/>'
        + '<path d="M48 34 L46 24 M56 33 L58 23" stroke="' + c + '" stroke-width="3.4" stroke-linecap="round"/>'
        + '<path d="M48 34 L46 24 M56 33 L58 23" stroke="' + ln + '" stroke-width=".6" stroke-linecap="round" stroke-dasharray="1.6 2.4"/>'
        + '<circle cx="46" cy="23" r="4" fill="#fff"' + ink(ln) + '/><circle cx="58" cy="22" r="4" fill="#fff"' + ink(ln) + '/>'
        + shinyEyes([46.4, 58.4], 23, '#2d2a18', 2, 2.4)
        + smile(53, 44) + chibiCheeks(47, 59, 42)
        + '<g class="pt-bubbles" fill="none" stroke="#38bdf8" stroke-width=".7"><circle cx="64" cy="15" r="2.4"/><circle cx="66.5" cy="23" r="1.5"/><circle cx="61" cy="8" r="1.2"/></g>'
        + '</g>';
    },
    vi7: function () { // Bọ Thất Vĩ — green beetle, golden horn, glassy wings, seven ribbons
      var c = '#6fcf57', ln = '#26662a', shell = '#4ab340', wing = '#d4f7ff', gold = '#facc15';
      return legs2('pt-leg-b', [20, 34], 50, 8, '#3f9a3a', ln)
        + tails(7, 19, 47, 18, 1.7, '#a3e635', gold, '#3f9a3a')
        + '<g class="pt-wing">'
        + '<ellipse cx="24" cy="33" rx="11" ry="5.8" transform="rotate(-28 24 33)" fill="' + wing + '" stroke="#5fb4cf" stroke-width=".8" opacity=".85"/>'
        + '<ellipse cx="31" cy="32" rx="8.6" ry="4.8" transform="rotate(-50 31 32)" fill="' + wing + '" stroke="#5fb4cf" stroke-width=".8" opacity=".85"/>'
        + '<path d="M30 38 L17 29 M24 34 l-2 -6 M31.6 37.6 L35 24" stroke="#5fb4cf" stroke-width=".5" fill="none"/>'
        + '</g>'
        + '<g class="pt-body">'
        + '<ellipse cx="29" cy="46.5" rx="12.5" ry="8.8" fill="' + shell + '"' + ink(ln) + '/>'
        + '<path d="M29 38 V55" stroke="' + ln + '" stroke-width=".8"/>'
        + '<circle cx="23.4" cy="45" r="1.8" fill="' + ln + '" opacity=".55"/><circle cx="34.6" cy="45" r="1.8" fill="' + ln + '" opacity=".55"/>'
        + '<circle cx="25" cy="50.6" r="1.3" fill="' + ln + '" opacity=".55"/><circle cx="33" cy="50.6" r="1.3" fill="' + ln + '" opacity=".55"/>'
        + '<path d="M20 42.4 Q24 39.4 27.4 39.6" stroke="#fff" stroke-opacity=".5" stroke-width="1.4" fill="none" stroke-linecap="round"/>'
        + '<path d="M43.6 21 Q41.6 13.4 36.6 12.4 M52.4 21 Q55.6 13.4 60.6 13.4" stroke="' + ln + '" stroke-width="1.1" fill="none" stroke-linecap="round"/>'
        + '<circle cx="36.6" cy="12.4" r="1.7" fill="' + gold + '"/><circle cx="60.6" cy="13.4" r="1.7" fill="' + gold + '"/>'
        + '<circle cx="48" cy="31.5" r="12.5" fill="#94e47c"' + ink(ln) + '/>'
        + '<path d="M48 19.6 C46.6 14.6 49 10 53.4 8.4 C52 12.4 51.6 16 50.6 19.6 Z" fill="' + gold + '" stroke="#a16207" stroke-width=".6" stroke-linejoin="round"/>'
        + shinyEyes([43.4, 52.6], 31.2, '#14532d', 2.3, 2.8)
        + smile(48, 36.8)
        + '<path d="M45.6 38.4 l-1 1.6 M50.4 38.4 l1 1.6" stroke="' + ln + '" stroke-width=".8" stroke-linecap="round"/>'
        + chibiCheeks(40.6, 55.4, 35.4)
        + '</g>'
        + legs2('pt-leg-a', [24, 38], 50, 9, c, ln);
    },
    vi8: function () { // Bò Bát Vĩ — lilac ox, curled horns, nose ring, eight sucker tentacles
      var c = '#9a86c4', d = '#6c5a96', ln = '#47396b', muzzle = '#efe7fb', horn = '#fff3d6', hornL = '#b89a6a';
      var suckers = function (bx, by, len, w) {
        return [0.3, 0.5, 0.7].map(function (k) {
          return '<circle cx="' + (bx - len * k).toFixed(1) + '" cy="' + (by + w * (0.55 - k * 0.3)).toFixed(1) + '" r=".55" fill="' + muzzle + '"/>';
        }).join('');
      };
      return legs2('pt-leg-b', [20, 35], 50, 8, d, ln)
        + tails(8, 20, 45, 20, 2.2, c, d, ln, suckers)
        + '<g class="pt-body">'
        + '<ellipse cx="29" cy="47" rx="13" ry="8.8" fill="' + c + '"' + ink(ln) + '/>'
        + '<ellipse cx="31.5" cy="50.4" rx="7" ry="4" fill="' + muzzle + '"/>'
        + '<path d="M19.6 42.6 q3 -2 6 0 M18.8 46.4 q3 -2 6 0" stroke="' + d + '" stroke-width="1.3" fill="none" stroke-linecap="round"/>'
        + '<path d="M37.4 22.4 C30 21 28.6 13 33.4 9 C33.2 13.6 35.4 17.6 40.4 19.8 Z" fill="' + horn + '" stroke="' + hornL + '" stroke-width=".7"/>'
        + '<path d="M56.6 21.4 C64 20 65.4 12 60.6 8 C60.8 12.6 58.6 16.6 53.6 18.8 Z" fill="' + horn + '" stroke="' + hornL + '" stroke-width=".7"/>'
        + '<path d="M31.2 15 l2.4 .8 M31.8 18.2 l2.4 .2 M62.8 14 l-2.4 .8 M62.2 17.2 l-2.4 .2" stroke="' + hornL + '" stroke-width=".6"/>'
        + '<ellipse cx="33.6" cy="27" rx="4.2" ry="2.4" transform="rotate(-20 33.6 27)" fill="' + d + '"' + ink(ln) + '/>'
        + '<ellipse cx="60.4" cy="26" rx="4.2" ry="2.4" transform="rotate(20 60.4 26)" fill="' + d + '"' + ink(ln) + '/>'
        + '<circle cx="47" cy="30" r="13.5" fill="' + c + '"' + ink(ln) + '/>'
        + '<path d="M41.6 18.6 q2.4 -3 5.4 -1 q3 -2 5.4 1 q-2.6 1.4 -5.4 .4 q-2.8 1 -5.4 -.4 Z" fill="' + d + '"/>'
        + '<path d="M37.2 31.6 l2.6 .6 M37 33.6 l2.6 .3 M56.8 31.6 l-2.6 .6 M57 33.6 l-2.6 .3" stroke="' + d + '" stroke-width=".8" stroke-linecap="round"/>'
        + '<ellipse cx="47" cy="36.6" rx="7.6" ry="5" fill="' + muzzle + '"' + ink(ln) + '/>'
        + '<ellipse cx="44.5" cy="35.6" rx="1" ry="1.3" fill="' + ln + '"/><ellipse cx="49.5" cy="35.6" rx="1" ry="1.3" fill="' + ln + '"/>'
        + '<path d="M44.5 40.4 a2.5 2.5 0 0 0 5 0" stroke="#fbbf24" stroke-width="1.4" fill="none"/>'
        + '<path d="M39.4 24.4 l4 1.1 M54.6 24.4 l-4 1.1" stroke="' + ln + '" stroke-width="1.1" stroke-linecap="round"/>'
        + shinyEyes([42.2, 51.8], 28.6, '#2a1f3d', 2.1, 2.6)
        + '</g>'
        + legs2('pt-leg-a', [24, 39], 50, 9, c, ln);
    },
    vi9: function () { // Hồ Ly Cửu Vĩ — golden fox, red markings, forehead jewel, nine white-tipped tails
      var c = '#f6c043', d = '#e09a22', ln = '#a8620f', w = '#fffaf0', red = '#e11d48';
      return legs2('pt-leg-b', [20, 35], 50, 8, d, ln)
        + tails(9, 20, 45, 22, 2.5, c, w, ln)
        + '<g class="pt-body">'
        + '<ellipse cx="29" cy="47" rx="12.5" ry="8.5" fill="' + c + '"' + ink(ln) + '/>'
        + '<ellipse cx="32" cy="50" rx="7" ry="4" fill="' + w + '"/>'
        + '<path d="M35.5 23 L36 6.5 L45.5 16.5 Z" fill="' + c + '"' + ink(ln) + '/><path d="M37.8 17 L38.2 11 L42.6 15.6 Z" fill="#ffb3c7"/>'
        + '<path d="M48.5 16.5 L58 6.5 L58.5 23 Z" fill="' + c + '"' + ink(ln) + '/><path d="M51.4 15.6 L56 11 L56.2 17 Z" fill="#ffb3c7"/>'
        + '<path d="M36 6.5 L36.3 10.4 L39 9.4 Z M58 6.5 L57.9 10.4 L55.2 9.4 Z" fill="#7c2d12"/>'
        + '<path d="M37 38 Q37.6 46.4 41.4 44.6 Q43.4 49.4 47 46.4 Q50.6 49.4 52.6 44.6 Q56.4 46.4 57 38 Z" fill="' + w + '" stroke="' + ln + '" stroke-width=".6" stroke-linejoin="round"/>'
        + '<circle cx="47" cy="30.5" r="13.5" fill="' + c + '"' + ink(ln) + '/>'
        + '<path d="M35.6 34 C39.6 41.4 54.4 41.4 58.4 34 C54.4 36 50 35 47 33 C44 35 39.6 36 35.6 34 Z" fill="' + w + '"/>'
        + '<path d="M38.4 28 q2.4 -1.6 4.8 -.6 M55.6 28 q-2.4 -1.6 -4.8 -.6" stroke="' + red + '" stroke-width="1.1" fill="none" stroke-linecap="round"/>'
        + '<path d="M37.4 33.2 l3 .5 M56.6 33.2 l-3 .5" stroke="' + red + '" stroke-width=".9" stroke-linecap="round"/>'
        + '<path d="M47 19.4 L48.8 22.6 L47 25.8 L45.2 22.6 Z" fill="' + red + '" stroke="#fff" stroke-width=".5"/>'
        + shinyEyes([42, 52], 30, '#d97706', 2.3, 2.8, '#3b1406')
        + '<ellipse cx="47" cy="34.6" rx="1.7" ry="1.2" fill="#3b2412"/>'
        + '<path d="M45 36.6 q2 1.8 4 0" stroke="#3b2412" stroke-width="1" fill="none" stroke-linecap="round"/>'
        + '<path d="M48 37.2 l.6 1.2 l.6 -1.2 Z" fill="#fff"/>'
        + chibiCheeks(38.4, 55.6, 35.8)
        + '</g>'
        + legs2('pt-leg-a', [24, 39], 50, 9, c, ln);
    },
    vi10: function () { // Thập Vĩ — huge brown beast, one ringed eye, ten spiky tails fanned behind
      var c = '#7a5f5a', d = '#4e3a37', belly = '#a8908b', eye = '#e4dbe9';
      var out = '';
      // One spiky tail, root at 0,0, pointing right and curling to -y.
      var TAIL = 'M0 -3.4 C8 -5 15 -6 20 -9 L21.5 -13.5 L23.2 -9.6 L28 -12.4 L24.6 -6.6 L27.4 -4.4 L21.6 -3.4 C15 -1 8 2.6 0 3.4 Z';
      for (var i = 0; i < 10; i++) {
        // Fanned round the hips from low-right over the top to low-left;
        // the left half is mirrored so every tail curls upward.
        var a = 15 - i * 23.33, k = 0.86 + (i % 2) * 0.16;
        out += '<path d="' + TAIL + '" transform="translate(32 38) rotate(' + a.toFixed(1) + ') scale(' + k.toFixed(2) + ' ' + ((i < 5 ? 1.45 : -1.45) * k).toFixed(2) + ')"'
          + ' fill="' + (i % 2 ? c : '#6c524d') + '" stroke="' + d + '" stroke-width=".8" stroke-linejoin="round"/>';
      }
      var ring = function (r, sw) { return '<circle cx="32" cy="30" r="' + r + '" fill="none" stroke="#3a2a2c" stroke-width="' + sw + '"/>'; };
      var tomoe = [90, 210, 330].map(function (deg) {
        var rad = deg * Math.PI / 180;
        return '<circle cx="' + (32 + 2.75 * Math.cos(rad)).toFixed(2) + '" cy="' + (30 + 2.75 * Math.sin(rad)).toFixed(2) + '" r=".62" fill="#3a2a2c"/>';
      }).join('');
      return vi10Aura()
        + '<g class="pt-tail pt-tail-fan">' + out + '</g>'
        + legs('pt-leg-b', [25.5], 51, 8.5, d)
        + legs('pt-leg-a', [33.5], 51, 8.5, d)
        + '<g class="pt-body">'
        + '<path d="M21.5 22 L22.5 12.5 L28 18.5 Z M42.5 22 L41.5 12.5 L36 18.5 Z" fill="' + c + '" stroke="' + d + '" stroke-width=".8" stroke-linejoin="round"/>'
        + '<path d="M23 20 L23.4 15.6 L26 18.6 Z M41 20 L40.6 15.6 L38 18.6 Z" fill="#c39a9a"/>'
        + '<path d="M20.5 40 C17.5 41 16.8 46 19 47 C21 47.6 22.6 45 22.6 42 Z M43.5 40 C46.5 41 47.2 46 45 47 C43 47.6 41.4 45 41.4 42 Z" fill="' + c + '" stroke="' + d + '" stroke-width=".8"/>'
        + '<path d="M32 16.5 C42 16.5 45 27 44.6 37 C44.3 47 40 53 32 53 C24 53 19.7 47 19.4 37 C19 27 22 16.5 32 16.5 Z" fill="' + c + '" stroke="' + d + '" stroke-width=".9"/>'
        + '<ellipse cx="32" cy="43.5" rx="8" ry="8.2" fill="' + belly + '"/>'
        + '<g class="pt-eye"><circle cx="32" cy="30" r="5.6" fill="' + eye + '" stroke="#3a2a2c" stroke-width=".9"/>'
        + ring(3.9, .55) + ring(2.1, .5) + '<circle cx="32" cy="30" r=".85" fill="#3a2a2c"/>' + tomoe + '</g>'
        + '<path d="M30 37.2 q2 1.6 4 0" stroke="#3a2a2c" stroke-width=".9" fill="none" stroke-linecap="round"/>'
        + '</g>';
    },
  };
  Object.keys(SU).forEach(function (id) { ART[id] = function () { return susanoArt(SU[id]); }; });

  /* ── Thú hot trend + Thần thú Việt (original chibi art, same inked
     style as the vĩ thú). The four thần thú are huyền thoại: drawn
     bigger (BIG) and wrapped in their own aura (THAN_AURA below). */
  ART.capy = function () { // Capybara Chill — barrel body, blocky head, sleepy eye, a quả quýt on its head
    var c = '#b5805a', d = '#8c5d3b', ln = '#5e3b22', snout = '#9c6a45';
    return legs2('pt-leg-b', [19, 35], 47, 10, d, ln)
      + '<g class="pt-body">'
      + '<ellipse cx="29" cy="42" rx="18" ry="11.5" fill="' + c + '"' + ink(ln) + '/>'
      + '<path d="M16 38 q6 -3 12 -1 M18 44 q5 -2 10 0" stroke="' + d + '" stroke-width=".8" fill="none" stroke-linecap="round" opacity=".7"/>'
      + '<ellipse cx="42.5" cy="22.6" rx="2.6" ry="2.2" fill="' + d + '"' + ink(ln) + '/>'
      + '<path d="M38 28 C38 22 44 20 52 20.5 C60 21 64 25 64 31 C64 37 60 40 52 40 C44 40 38 37 38 31 Z" fill="' + c + '"' + ink(ln) + '/>'
      + '<path d="M55 21.4 C61 22.5 64 26 64 31 C64 36 61 39.5 56 40 C58.5 35 58.5 27 55 21.4 Z" fill="' + snout + '"/>'
      + '<ellipse cx="62" cy="28.5" rx="1" ry=".7" fill="' + ln + '"/>'
      + '<path d="M59 35 q1.5 1 3 0" stroke="' + ln + '" stroke-width=".8" fill="none" stroke-linecap="round"/>'
      + '<g class="pt-eye"><path d="M47 28.5 q2.2 1.6 4.4 0" stroke="' + ln + '" stroke-width="1.3" fill="none" stroke-linecap="round"/></g>'
      + '<ellipse cx="49.5" cy="33" rx="2.4" ry="1.4" fill="#ff8a8a" opacity=".5"/>'
      + '<circle cx="49" cy="16.2" r="4.6" fill="#fb923c"' + ink('#c2410c') + '/>'
      + '<circle cx="47.6" cy="14.8" r="1.2" fill="#fed7aa" opacity=".85"/>'
      + '<path d="M49 11.8 q2.5 -2.6 5 -1 q-2 2.4 -5 1 Z" fill="#22c55e" stroke="#15803d" stroke-width=".5"/>'
      + '</g>'
      + legs2('pt-leg-a', [23, 40], 47, 11, c, ln);
  };
  ART.axo = function () { // Kỳ Giông Hồng — pink axolotl, frilly gills, wide smile, finned tail
    var c = '#ffb8cc', d = '#f48fb1', ln = '#c2185b', gill = '#ff5c8a', belly = '#ffe4ec';
    function gills(x, y, a) {
      return '<g transform="rotate(' + a + ' ' + x + ' ' + y + ')">'
        + '<path d="M' + x + ' ' + y + ' h-8" stroke="' + gill + '" stroke-width="2.6" stroke-linecap="round"/>'
        + '<path d="M' + (x - 2.6) + ' ' + y + ' l-1.6 -2.2 M' + (x - 5.2) + ' ' + y + ' l-1.6 -2.2 M' + (x - 2.6) + ' ' + y + ' l-1.6 2.2 M' + (x - 5.2) + ' ' + y + ' l-1.6 2.2'
        + '" stroke="' + gill + '" stroke-width="1.2" stroke-linecap="round"/></g>';
    }
    return legs2('pt-leg-b', [22, 34], 48, 8, d, ln)
      + '<g class="pt-tail"><path d="M18 44 C10 44 3 41 -1 36 C4 37 8 38 12 38 C8 35 6 32 6 29 C11 33 15 38 20 40 Z" fill="' + c + '"' + ink(ln) + '/></g>'
      + '<g class="pt-body">'
      + '<ellipse cx="29" cy="44" rx="14" ry="7.5" fill="' + c + '"' + ink(ln) + '/>'
      + '<ellipse cx="31" cy="47.5" rx="9" ry="2.8" fill="' + belly + '"/>'
      + '<path d="M19 38 q4 -3 8 -.5 q4 -3 8 -.3" stroke="' + d + '" stroke-width="1.4" fill="none" stroke-linecap="round"/>'
      + gills(41, 25, 35) + gills(39.5, 30.5, 0) + gills(41, 36, -35)
      + '<ellipse cx="50" cy="31" rx="13" ry="10.5" fill="' + c + '"' + ink(ln) + '/>'
      + shinyEyes([46.5, 56], 29, '#2b1020', 1.8, 2.1, null)
      + '<path d="M45.5 34.5 Q51.5 39.5 59.5 34" stroke="' + ln + '" stroke-width="1.1" fill="none" stroke-linecap="round"/>'
      + chibiCheeks(43.5, 59.5, 33.5)
      + '</g>'
      + legs2('pt-leg-a', [26, 38], 48, 9, c, ln);
  };
  ART.panda = function () { // Gấu Trúc Đỏ — rust-red coat, white face marks, dark legs, ringed bushy tail
    var c = '#c9562b', d = '#9a3412', ln = '#5c2410', w = '#fff6ec', blk = '#2b1810';
    var rings = '';
    [[13, 38.5, 10, 35], [8.5, 35, 5, 32.5], [5, 30.5, 2, 29.5]].forEach(function (r) {
      rings += '<path d="M' + r[0] + ' ' + r[1] + ' L' + r[2] + ' ' + r[3] + '" stroke="' + d + '" stroke-width="2.4" stroke-linecap="round"/>';
    });
    return legs2('pt-leg-b', [20, 36], 47, 10, blk, ln)
      + '<g class="pt-tail"><path d="M18 43 C10 43 2 37 1 28 C0.5 24 4 22.5 6 25 C8 32 13 36 20 37.5 Z" fill="' + c + '"' + ink(ln) + '/>' + rings + '</g>'
      + '<g class="pt-body">'
      + '<ellipse cx="30" cy="42" rx="15" ry="9.5" fill="' + c + '"' + ink(ln) + '/>'
      + '<ellipse cx="32" cy="47.5" rx="9" ry="3" fill="' + blk + '" opacity=".8"/>'
      + '<path d="M38.5 22 L39 12.5 L46.5 18.5 Z" fill="' + c + '"' + ink(ln) + '/><path d="M40.3 19.4 L40.6 15 L44.2 18 Z" fill="' + w + '"/>'
      + '<path d="M50 18.5 L57.5 12.5 L58 22 Z" fill="' + c + '"' + ink(ln) + '/><path d="M52.2 18 L56.2 15 L56.4 19.5 Z" fill="' + w + '"/>'
      + '<circle cx="48" cy="29.5" r="12" fill="' + c + '"' + ink(ln) + '/>'
      + '<ellipse cx="53.5" cy="34" rx="7.5" ry="5" fill="' + w + '"/>'
      + '<ellipse cx="43.5" cy="24.2" rx="2.4" ry="1.4" fill="' + w + '"/><ellipse cx="52.5" cy="24.2" rx="2.4" ry="1.4" fill="' + w + '"/>'
      + '<path d="M43.3 31 q-.6 3.6 1.2 6.2" stroke="' + d + '" stroke-width="1.7" fill="none" stroke-linecap="round"/>'
      + shinyEyes([44, 52.5], 28.5, '#2b1810', 1.9, 2.3, null)
      + '<ellipse cx="59.5" cy="32.4" rx="1.9" ry="1.3" fill="' + blk + '"/>'
      + '<path d="M56 35.6 q1.6 1.4 3.2 0" stroke="' + blk + '" stroke-width=".9" fill="none" stroke-linecap="round"/>'
      + '</g>'
      + legs2('pt-leg-a', [24, 40], 47, 11, blk, ln);
  };
  ART.duck = function () { // Vịt Vàng May Mắn — rubber duck afloat, orange beak, little wing
    var c = '#ffd43b', d = '#f5b700', ln = '#b7791f', beak = '#ff8c1a';
    return '<ellipse cx="31" cy="57" rx="19" ry="2.4" fill="#7dd3fc" opacity=".5"/>'
      + '<g class="pt-tail"><path d="M14 41 C9.5 38 8.5 31.5 11 29.5 C13.5 33.5 16.5 35.5 19.5 36.5 Z" fill="' + c + '"' + ink(ln) + '/></g>'
      + '<g class="pt-body">'
      + '<path d="M12 43 C12 35 20 31 32 31.5 C40 32 44 34.5 46.5 38.5 C49.5 45 46 55.5 32 56 C18 56.5 12 51 12 43 Z" fill="' + c + '"' + ink(ln) + '/>'
      + '<path class="pt-wing" d="M20 41 C23 37 32 37.5 33 42.5 C30 46.5 23 47.5 20 41 Z" fill="' + d + '"' + ink(ln) + '/>'
      + '<circle cx="46" cy="25" r="11" fill="' + c + '"' + ink(ln) + '/>'
      + '<path d="M54.6 25.6 C59 24 64 24.6 65 27.2 C62 29.4 58 30 54.6 29.4 Z" fill="' + beak + '"' + ink('#c2410c') + '/>'
      + '<path d="M55.4 29.4 C58.4 30.1 61.4 29.9 63.8 28.8" stroke="#c2410c" stroke-width=".6" fill="none"/>'
      + shinyEyes([50], 22.4, '#1f2937', 2, 2.4, null)
      + '<path d="M44 13.6 q1.5 -3 3.5 -1.4 q.5 -2.6 2.8 -1.4" stroke="' + ln + '" stroke-width="1" fill="none" stroke-linecap="round"/>'
      + '<ellipse cx="45" cy="28" rx="2.3" ry="1.3" fill="#ff8a8a" opacity=".55"/>'
      + '</g>';
  };
  ART.kimquy = function () { // Rùa Thần Kim Quy — golden shell, jade head, the gươm thần on its back
    var c = '#8fd19e', d = '#4f9a6a', ln = '#2f5d3f', sh = '#f4c64e', shd = '#c98a1c', shl = '#7a4a0c';
    var hex = '';
    [[22, 35], [30.5, 32], [39, 35], [26.3, 40.5], [34.7, 40.5]].forEach(function (h) {
      hex += '<path d="M' + (h[0] - 3.4) + ' ' + h[1] + ' l1.7 -2.9 h3.4 l1.7 2.9 l-1.7 2.9 h-3.4 Z" fill="' + shd + '" opacity=".6"/>';
    });
    return legs2('pt-leg-b', [17, 38], 46, 9, d, ln)
      + '<g class="pt-tail"><path d="M13 43 L4 45.5 L12.5 47.5 Z" fill="' + c + '"' + ink(ln) + '/></g>'
      + '<g class="pt-body">'
      + '<g transform="rotate(-36 31 30)">'
      + '<rect x="29.6" y="5.5" width="2.8" height="24" rx="1" fill="#eef2f7" stroke="#64748b" stroke-width=".6"/>'
      + '<path d="M29.6 5.6 L31 1.8 L32.4 5.6 Z" fill="#eef2f7" stroke="#64748b" stroke-width=".6"/>'
      + '<path d="M31 7 V28" stroke="#cbd5e1" stroke-width=".6"/>'
      + '<rect x="25.5" y="28.6" width="11" height="2.6" rx="1.2" fill="' + sh + '" stroke="' + shl + '" stroke-width=".6"/>'
      + '<rect x="29.7" y="31" width="2.6" height="6" rx="1" fill="#7c2d12"/>'
      + '<circle cx="31" cy="38" r="1.7" fill="' + sh + '" stroke="' + shl + '" stroke-width=".5"/>'
      + '</g>'
      + '<path d="M10.5 44.5 C10.5 30 21 24.5 30.5 24.5 C40.5 24.5 50.5 30.5 50.5 44.5 Z" fill="' + sh + '"' + ink(shl) + '/>'
      + hex
      + '<path d="M17 30 q6 -4 13 -4" stroke="#fff7d6" stroke-width="1.3" fill="none" stroke-linecap="round" opacity=".8"/>'
      + '<rect x="9" y="43.2" width="43" height="3.8" rx="1.9" fill="' + shd + '"' + ink(shl) + '/>'
      + '<path d="M47 41 C46 34 50 27.5 56.5 27.5 C62.5 27.5 66 31.5 66 35.5 C66 39.5 62 42.5 55.5 42.5 Z" fill="' + c + '"' + ink(ln) + '/>'
      + shinyEyes([58.5], 33.2, '#14532d', 1.9, 2.3, null)
      + '<path d="M60.5 38.6 q2 1 3.6 -.6" stroke="' + ln + '" stroke-width=".9" fill="none" stroke-linecap="round"/>'
      + '<ellipse cx="55.5" cy="37.4" rx="1.8" ry="1.1" fill="#ff8a8a" opacity=".55"/>'
      + '</g>'
      + legs2('pt-leg-a', [21, 42], 46, 10, c, ln);
  };
  ART.giong = function () { // Ngựa Sắt Gióng — riveted iron horse, flame mane and tail, breathes fire
    var c = '#7b8494', d = '#525a68', ln = '#1f2937', hi = '#b6bfcc', hoof = '#111827';
    var rivets = '';
    [[19, 42], [25, 44.5], [31, 45], [37, 43]].forEach(function (r) {
      rivets += '<circle cx="' + r[0] + '" cy="' + r[1] + '" r=".85" fill="' + hi + '" stroke="' + ln + '" stroke-width=".3"/>';
    });
    return legs2('pt-leg-b', [19, 35], 45, 12, d, ln, hoof)
      + '<g class="pt-tail"><g transform="rotate(-62 15 38)">' + flame(15, 38, 7, '#ef4444', '#fde047') + flame(13.5, 40, 5, '#f97316', '#fef08a') + '</g></g>'
      + '<g class="pt-body">'
      + '<ellipse cx="29" cy="40" rx="15" ry="9.5" fill="' + c + '"' + ink(ln) + '/>'
      + '<path d="M17.5 36.5 q11 -5 23 0" stroke="' + hi + '" stroke-width="1.2" fill="none" opacity=".75"/>'
      + rivets
      + '<path d="M23.5 31.6 q6 -2 12 0 l-1 4.2 q-5 1.6 -10 0 Z" fill="#b91c1c"' + ink(ln) + '/>'
      + '<path d="M37 37 C38 30 41 25 46 21.5 L52 24.5 C49 28.5 46 33.5 44 39.5 Z" fill="' + c + '"' + ink(ln) + '/>'
      + '<g transform="rotate(-28 41 25)">' + flame(43, 21, 4.6, '#f97316', '#fde047') + flame(39.6, 25.4, 4.2, '#ef4444', '#fdba74') + flame(37, 30, 3.8, '#f97316', '#fde047') + '</g>'
      + '<path d="M44 21 C46 16 52 15 56 18 C60 21 64 25 65 29 C65.5 32 63 33.5 60 32.5 C57 31.5 53 29 49 28 C45 27 43 24 44 21 Z" fill="' + c + '"' + ink(ln) + '/>'
      + '<path d="M47.5 17.5 L48.5 11.5 L51.5 16.5 Z" fill="' + d + '"' + ink(ln) + '/>'
      + '<path d="M50 24.6 q5 1.4 9 4.6" stroke="' + hi + '" stroke-width=".9" fill="none" opacity=".7"/>'
      + shinyEyes([53], 21.6, '#f97316', 1.6, 1.9, '#7c2d12')
      + '<circle cx="62.6" cy="29.6" r=".8" fill="' + ln + '"/>'
      + '<g class="pt-fire"><path d="M64.5 31 C68.5 29 70.5 32 67.5 33 C71.5 33 71.5 37 66.5 36 C67.5 34 65.5 33 64.5 33 Z" fill="#ffb534"/>'
      + '<path d="M65.5 32.3 C67.5 31.6 68.5 33 67 33.6 Z" fill="#ff6a3d"/></g>'
      + '</g>'
      + legs2('pt-leg-a', [23, 39], 45, 13, c, ln, hoof);
  };
  ART.phuong = function () { // Phượng Hoàng Lửa — crimson phoenix, golden crest, flame-tipped tail plumes
    var c = '#ef4444', d = '#b91c1c', ln = '#7f1d1d', g = '#fbbf24', gl = '#fef3c7';
    function leg(cls, x) {
      return '<g class="pt-leg ' + cls + '"><rect x="' + x + '" y="47" width="2" height="9.5" rx="1" fill="' + g + '" stroke="#b45309" stroke-width=".4"/>'
        + '<path d="M' + (x - 1.4) + ' 56.6 h4.8" stroke="' + g + '" stroke-width="1.6" stroke-linecap="round"/></g>';
    }
    return leg('pt-leg-b', 27)
      + tails(3, 21, 41, 25, 2.7, c, g, ln)
      + '<g class="pt-body">'
      + '<ellipse cx="30" cy="40" rx="12.5" ry="9" fill="' + c + '"' + ink(ln) + '/>'
      + '<ellipse cx="34" cy="44.3" rx="7" ry="3.6" fill="' + g + '" opacity=".9"/>'
      + '<path class="pt-wing" d="M21.5 36 C25.5 28 36 28 38 34 C35 40 27 42 21.5 36 Z" fill="' + d + '"' + ink(ln) + '/>'
      + '<path d="M25.5 35.6 q4 -2 8 0 M26.5 38.2 q3.5 -1.5 7 0" stroke="' + g + '" stroke-width=".7" fill="none"/>'
      + '<path d="M38 36.5 C40 31 42 28 44 27 L48 31 C45 33 43 37 41 41 Z" fill="' + c + '"' + ink(ln) + '/>'
      + '<g transform="rotate(-18 44 19)">' + flame(44.5, 19.5, 4.6, g, gl) + flame(41.2, 20.8, 3.6, '#f97316', gl) + '</g>'
      + '<circle cx="46.5" cy="25" r="8" fill="' + c + '"' + ink(ln) + '/>'
      + '<path d="M53.6 23.6 L60 25.8 L53.6 28 Z" fill="' + g + '"' + ink('#b45309') + '/>'
      + '<ellipse cx="49.6" cy="23.6" rx="2.7" ry="2" fill="' + g + '"/>'
      + shinyEyes([49.9], 23.7, '#1f1300', 1.4, 1.6, null)
      + '<ellipse cx="46" cy="28.4" rx="1.8" ry="1.1" fill="#fda4af" opacity=".7"/>'
      + '</g>'
      + leg('pt-leg-a', 32);
  };
  ART.kylan = function () { // Kỳ Lân Sư Tử — lion-dance head (gold rim, mirror, one horn, fur), fringed cloth body
    var c = '#dc2626', d = '#991b1b', ln = '#5b0f0f', g = '#facc15', gd = '#b45309', fur = '#fff7ed';
    var fringe = '', scales = '';
    for (var i = 0; i < 9; i++) fringe += '<path d="M' + (14.5 + i * 3.4) + ' 47.2 l1.2 3.6" stroke="' + g + '" stroke-width="1.2" stroke-linecap="round"/>';
    [[19, 37], [25, 35], [31, 35], [37, 37], [22, 42], [28, 41], [34, 42]].forEach(function (s) {
      scales += '<path d="M' + (s[0] - 2.4) + ' ' + s[1] + ' q2.4 2.8 4.8 0" stroke="' + g + '" stroke-width=".8" fill="none"/>';
    });
    return legs2('pt-leg-b', [19, 35], 49, 8, g, gd)
      + '<g class="pt-tail"><path d="M14 38 C8 36 4 30 6 25 C9 30 12 32 16 33 Z" fill="' + c + '"' + ink(ln) + '/>'
      + '<path d="M6 25 C3.5 22 5.5 18.5 9 19.6 C8 21.6 8 23.6 9.2 25.8 Z" fill="' + fur + '"' + ink('#d6c7b8') + '/></g>'
      + '<g class="pt-body">'
      + '<path d="M13 41 C13 33 22 29.5 32 30.5 C40 31.5 44 35 44 41 L44 47.5 L13 47.5 Z" fill="' + c + '"' + ink(ln) + '/>'
      + scales + fringe
      + '<path d="M13 47 h31" stroke="' + g + '" stroke-width="1.8"/>'
      + '<path d="M36 27 C36 17 44 12 52 12 C61 12 66.5 18 66.5 27 C66.5 35 61 40 52 40 C44 40 36 36 36 27 Z" fill="' + c + '"' + ink(ln) + '/>'
      + '<path d="M37.6 23 C40 15.5 46 13 52 13 C58 13 63 16 65 21" stroke="' + g + '" stroke-width="1.7" fill="none" stroke-linecap="round"/>'
      + '<path d="M50 12.6 L52.2 4.8 L54.6 12.6 Z" fill="' + g + '"' + ink(gd) + '/>'
      + '<circle cx="52.2" cy="16.6" r="2.3" fill="#bae6fd" stroke="' + g + '" stroke-width="1.1"/>'
      + '<path d="M42.5 20.5 q2.5 -3 5.5 -1.4 M56 19.2 q3 -1.6 5.6 1.4" stroke="' + fur + '" stroke-width="2.4" fill="none" stroke-linecap="round"/>'
      + '<ellipse cx="46.5" cy="24.6" rx="3.8" ry="3.3" fill="#fff"' + ink(ln) + '/><ellipse cx="57.5" cy="24.6" rx="3.8" ry="3.3" fill="#fff"' + ink(ln) + '/>'
      + shinyEyes([47.4, 58.4], 24.9, '#111827', 1.8, 2, null)
      + '<ellipse cx="62.6" cy="29.6" rx="2.7" ry="2" fill="' + g + '"' + ink(gd) + '/>'
      + '<path d="M44 32 Q54 39.5 64.5 32 Q60.5 37.5 54 38 Q47.5 37.5 44 32 Z" fill="' + d + '"' + ink(ln) + '/>'
      + '<path d="M48 33.8 l1 1.6 l1 -1.6 M57.6 33.8 l1 1.6 l1 -1.6" fill="#fff"/>'
      + '<path d="M40.5 33 q3.5 7 11 6.5 q7.5 .6 12 -5.5" stroke="' + fur + '" stroke-width="2.8" fill="none" stroke-linecap="round"/>'
      + '</g>'
      + legs2('pt-leg-a', [23, 39], 49, 9, g, gd);
  };

  /* ── Vĩ thú chakra aura: each beast glows in its own colour, and the
     more tails the stronger it gets — Nhất Vĩ a faint single flame shell,
     4+ tails a second shell, more embers every tail. Always a step below
     Thập Vĩ (bolts) and the Susano (three shells).
     [glow "r,g,b", main, dark, light] */
  var VI_AURA = {
    vi1: ['216,176,122', '#d8b07a', '#92400e', '#fef3c7'],
    vi2: ['59,130,246', '#3b82f6', '#1e3a8a', '#dbeafe'],
    vi3: ['34,211,238', '#22d3ee', '#0e7490', '#cffafe'],
    vi4: ['249,115,22', '#f97316', '#9a3412', '#fed7aa'],
    vi5: ['244,114,182', '#f472b6', '#9d174d', '#fce7f3'],
    vi6: ['163,230,53', '#a3e635', '#4d7c0f', '#ecfccb'],
    vi7: ['132,204,22', '#65a30d', '#365314', '#fef08a'],
    vi8: ['167,139,250', '#a78bfa', '#4c1d95', '#ede9fe'],
    vi9: ['245,158,11', '#f59e0b', '#9a3412', '#fef3c7'],
  };
  function viAura(id) {
    var n = +id.slice(2), a = VI_AURA[id], cx = 34, cy = 39;
    var shells = [['pt-aura-a', 26 + n * 0.9, 21 + n * 0.4, 7 + Math.ceil(n / 2), 3 + n * 0.4, a[1], (0.13 + n * 0.012).toFixed(3)]];
    if (n >= 4) shells.push(['pt-aura-b', 22 + n * 0.6, 18 + n * 0.3, 8 + n, 2 + n * 0.3, a[2], (0.1 + n * 0.012).toFixed(3)]);
    var embers = [];
    for (var i = 0; i < 2 + n; i++) {
      embers.push([6 + (i * 37) % 54, 38 + (i * 13) % 20, 0.5 + (i % 3) * 0.25, ((i * 0.43) % 1.9).toFixed(2)]);
    }
    return aura({
      cx: cx, cy: cy, stroke: a[3], core: a[3], shells: shells, embers: embers,
      glow: '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + (20 + n) + '" ry="' + (19 + n) + '" fill="' + a[1] + '" fill-opacity="' + (0.1 + n * 0.012).toFixed(3) + '"/>',
    });
  }
  Object.keys(VI_AURA).forEach(function (id) {
    var draw = ART[id];
    ART[id] = function () { return viAura(id) + draw(); };
  });

  /* ── Thần thú Việt aura: two flame shells + rising embers in each
     beast's colour (no bolts — those stay Thập Vĩ's / Susano's).
     [glow "r,g,b", main, dark, light] */
  var THAN_AURA = {
    kimquy: ['250,204,21', '#facc15', '#a16207', '#fef9c3'],
    giong:  ['249,115,22', '#f97316', '#9a3412', '#ffedd5'],
    phuong: ['239,68,68', '#f87171', '#991b1b', '#fee2e2'],
    kylan:  ['245,158,11', '#f59e0b', '#b91c1c', '#fef3c7'],
  };
  Object.keys(THAN_AURA).forEach(function (id) {
    var a = THAN_AURA[id], draw = ART[id];
    ART[id] = function () {
      return aura({
        cx: 34, cy: 38, stroke: a[3], core: a[3],
        shells: [['pt-aura-a', 33, 26, 12, 6, a[1], '.2'], ['pt-aura-b', 27, 21, 15, 4, a[2], '.2']],
        embers: [[8, 50, 0.8, 0], [14, 40, 0.6, 0.5], [56, 48, 0.7, 0.9], [60, 38, 0.6, 1.3], [30, 20, 0.7, 0.3], [44, 16, 0.6, 1.1], [20, 26, 0.5, 1.6]],
        glow: '<ellipse cx="34" cy="38" rx="30" ry="28" fill="' + a[1] + '" fill-opacity=".14"/>',
      }) + draw();
    };
  });

  /* ── Bom vĩ thú: a dark chakra sphere gathered in front of the mouth,
     then fired. Its size grows with the tails (Nhất Vĩ a marble, Cửu Vĩ
     a boulder, Thập Vĩ the biggest, crackling). Every other linh thú
     fires a plain cầu lửa in its own colour instead. mouth = where it forms, in viewBox units. */
  var MOUTH = { vi3: [63, 42], vi5: [62, 37], vi6: [64, 44], vi10: [54, 46], cut: [50, 32], rong: [64, 34], cao: [64, 33],
    capy: [64, 33], axo: [61, 35], panda: [61, 33], duck: [65, 27], kimquy: [66, 37], giong: [66, 31], phuong: [60, 26], kylan: [65, 34] };
  // 🍪 Where each pet's mouth is (viewBox units) — the walker drops a
  // Bánh Thưởng there and opens/chews it (Walker.feed, pets.css .ews-pet-eat*).
  var EAT = { meo: [51, 37], shiba: [57, 35], cut: [46, 33], cao: [59, 35], rong: [60, 36], vi1: [47, 37], vi2: [47, 36],
    vi3: [53, 41], vi4: [47, 37], vi5: [55, 38], vi6: [53, 44], vi7: [48, 37], vi8: [47, 38], vi9: [47, 36], vi10: [33, 40],
    su1: [32, 25], su2: [32, 25], su3: [32, 25], su4: [32, 25], su5: [32, 25], capy: [60, 36], axo: [52, 34], panda: [56, 36],
    duck: [60, 28], kimquy: [62, 39], giong: [62, 30], phuong: [57, 26], kylan: [51, 35] };
  function eatPos(id) { var m = EAT[id] || [55, 36]; return [((m[0] + 2) / 70 * 100).toFixed(1), ((m[1] + 3) / 70 * 100).toFixed(1)]; }
  function tailsOf(id) { var m = /^vi(\d+)$/.exec(id || ''); return m ? +m[1] : 0; }
  // px = diameter on a 58px pet; bits = the chakra specks streaming in.
  function bombSpec(id) {
    var n = tailsOf(id), m = MOUTH[id] || [60, 37];
    var pos = [((m[0] + 2) / 70 * 100).toFixed(1), (m[1] / 64 * 100).toFixed(1)];
    if (n) {
      var a = VI_AURA[id];
      return { kind: n >= 10 ? 'max' : 'bijuu', tails: n, px: n >= 10 ? 42 : 9 + n * 3.2, mouth: pos,
        bits: ['#ef4444', '#3b82f6', a ? a[1] : '#c084fc'] };
    }
    var su = SU[id], th = THAN_AURA[id];
    if (th) return { kind: 'fire', tails: 0, px: 22, mouth: pos, glow: th[0], bits: [th[1], th[3], '#fff'] };
    return { kind: 'fire', tails: 0, px: su ? 26 : 12, mouth: pos, glow: su ? su.rgb : '249,115,22',
      bits: su ? [su.c, su.l, '#fff'] : ['#f97316', '#facc15', '#fff7ed'] };
  }
  // The sphere's markup at diameter px (pets.css .pt-bomb).
  function bombHtml(spec, px, cls) {
    var bits = '';
    for (var i = 0; i < 9; i++) {
      bits += '<i class="pt-bomb-bit" style="--a:' + (i * 40 + 13) + 'deg;--c:' + spec.bits[i % spec.bits.length]
        + ';animation-delay:' + (i * 0.06).toFixed(2) + 's"></i>';
    }
    return '<span class="pt-bomb pt-bomb--' + spec.kind + (cls ? ' ' + cls : '') + '" style="--b:' + Math.round(px) + 'px;left:' + spec.mouth[0] + '%;top:' + spec.mouth[1] + '%'
      + (spec.glow ? ';--bg:' + spec.glow : '') + '" aria-hidden="true">'
      + bits + '<span class="pt-bomb-core"></span><span class="pt-bomb-boom"></span></span>';
  }

  var NAMES = { meo: 'Mèo Quýt', shiba: 'Shiba Lì Xì', cut: 'Cánh Cụt Bông', cao: 'Cáo Lửa', rong: 'Rồng Con',
    vi1: 'Lửng Cát Nhất Vĩ', vi2: 'Mèo Lửa Nhị Vĩ', vi3: 'Rùa Tam Vĩ', vi4: 'Khỉ Tứ Vĩ', vi5: 'Ngựa Ngũ Vĩ',
    vi6: 'Sên Lục Vĩ', vi7: 'Bọ Thất Vĩ', vi8: 'Bò Bát Vĩ', vi9: 'Hồ Ly Cửu Vĩ', vi10: 'Thập Vĩ',
    capy: 'Capybara Chill', axo: 'Kỳ Giông Hồng', panda: 'Gấu Trúc Đỏ', duck: 'Vịt Vàng May Mắn',
    kimquy: 'Rùa Thần Kim Quy', giong: 'Ngựa Sắt Gióng', phuong: 'Phượng Hoàng Lửa', kylan: 'Kỳ Lân Sư Tử' };
  Object.keys(SU).forEach(function (id) { NAMES[id] = SU[id].name; });
  var LINES = {
    meo: ['Meo~ học xong bài này rồi ngủ trưa nha 😽', 'Sổ từ vựng ấm ghê, cho mèo nằm xíu…', 'Meo! Hôm nay giữ chuỗi chưa đó?'],
    shiba: ['Gâu! Cậu học giỏi quá trời 🐕', 'Vẫy đuôi cổ vũ nè! Thêm 1 bài nữa nha!', 'Gâu gâu — đi dạo xong là học tiếp nhé!'],
    cut: ['Lạch bạch… cánh cụt cũng đang học IELTS đó 🐧', 'Ngã cũng không sao, đứng dậy làm bài tiếp!', 'Băng ở đây lạnh, nhưng chuỗi của cậu nóng 🔥'],
    cao: ['Hehe, mình biết mẹo làm Reading nè 🦊', 'Tinh ranh như cáo — đọc câu hỏi trước nha!', 'Đuôi rực lửa giống chuỗi của cậu đó!'],
    rong: ['Grào~ 🔥 phun lửa tiếp sức cho cậu!', 'Rồng con sẽ canh chuỗi lửa giúp cậu!', 'Lửa của rồng không bằng lửa học của cậu đâu!'],
    vi1: ['Một đuôi thôi nhưng học chăm gấp mười 🍃', 'Lá trên đầu là bùa học bài đó!', 'Lửng cát ngủ đủ, cậu học đủ nha!'],
    vi2: ['Meo~ hai đuôi lửa xanh cổ vũ cậu 💙', 'Lửa xanh mát lạnh, đầu óc tỉnh táo!', 'Hai đuôi = hai lần chăm chỉ!'],
    vi3: ['Chậm mà chắc — mỗi ngày một bài 🐢', 'Mai rùa cứng như chuỗi lửa của cậu!', 'Ba đuôi rùa vẫy vẫy chào cậu~'],
    vi4: ['Khỉ khôn mách nhỏ: đọc câu hỏi trước! 🐒', 'Bốn đuôi đu dây lên top nè!', 'Học xong thưởng chuối nha!'],
    vi5: ['Phi nước đại lên band cao thôi 🦄', 'Năm đuôi bay bay, tiến lên nào!', 'Bờm hồng hôm nay chải đẹp chưa?'],
    vi6: ['Từ từ mà tới… nhưng ngày nào cũng tới 🐌', 'Sên nhớ từ vựng bằng mắt dài nè!', 'Sáu đuôi nhỏ xíu, ý chí to đùng!'],
    vi7: ['Vù vù~ bay quanh nhắc cậu học bài 🪲', 'Bảy dải đuôi lấp lánh như chuỗi lửa!', 'Cánh trong suốt, đầu óc trong veo!'],
    vi8: ['Mooo~ tám tua chép bài giúp cậu 🐙', 'Sừng cong cong, quyết tâm thẳng tắp!', 'Bát vĩ đây — vào top chưa?'],
    vi9: ['Chín đuôi vàng óng — linh thú mạnh nhất đây ✨', 'Hồ ly chín đuôi phù hộ cậu đạt band cao!', 'Đuôi nhiều như số 🔥 của cậu vậy!'],
    vi10: ['Mười đuôi mà vẫn thích chơi đuổi bắt nè 🔥', 'Thập Vĩ đây! Kết bạn với tớ nha~', 'To con vậy thôi chứ tớ hiền lắm, học tiếp đi!'],
    su1: ['Kiếm lửa đỏ đã rút — đề khó cứ để ta chém ⚔️', 'Khiên gương phản lại mọi lỗi sai!', 'Susano Huyết Hỏa hộ thể, cứ học tiếp đi!'],
    su2: ['Vòng lửa lục ngọc bảo vệ chuỗi 🔥 của cậu 💚', 'Chuỗi ngọc này đếm số bài cậu đã làm đó!', 'Bình tĩnh như lửa xanh, làm bài thật chắc nha!'],
    su3: ['Một mũi tên sét — trúng ngay đáp án ⚡', 'Sét tím đang nạp năng lượng cho band 8!', 'Ngắm kỹ câu hỏi rồi hẵng bắn nha!'],
    su4: ['Đôi cánh này đưa cậu bay thẳng lên band cao 🪽', 'Susano hoàn thiện — học cũng phải hoàn thiện!', 'Kiếm trời đã sẵn sàng, cậu sẵn sàng chưa?'],
    su5: ['Trăng máu đã lên — giờ học bắt đầu 🌕', 'Sét đen chỉ đánh những ai bỏ học thôi 😈', 'Susano mạnh nhất cửa hàng đứng sau lưng cậu!'],
    capy: ['Chill thôi… nhưng làm xong bài này đã nha 🍊', 'Quả quýt trên đầu là bùa may mắn đó!', 'Capy không vội, nhưng ngày nào cũng học~'],
    axo: ['Hihi, cười lên nào — sai thì làm lại thôi 💗', 'Mang cá xù lên là đang tập trung đó!', 'Kỳ giông tái tạo được, chuỗi lửa của cậu cũng vậy!'],
    panda: ['Tay nhanh nhặt quà, mắt nhanh đọc đề 🐾', 'Đuôi khoang này đếm số bài cậu làm đó!', 'Gấu trúc đỏ cổ vũ cậu nè, thêm 1 bài nha!'],
    duck: ['Quạc quạc~ hôm nay nhiều lộc lắm nha 🍀', 'Vịt vàng nổi lềnh bềnh, band điểm nổi lên cao!', 'Bóp tớ một cái là có may mắn đó 🦆'],
    kimquy: ['Gươm thần đã sẵn — đề khó nào cũng chém được 🗡️', 'Chậm mà chắc, vững như thành Cổ Loa!', 'Kim Quy canh chuỗi lửa cho cậu ngủ ngon~'],
    giong: ['Vươn vai một cái — phi thẳng lên band 8! 🐎', 'Ngựa sắt phun lửa, cậu phun từ vựng!', 'Ăn bảy nong cơm thì học bảy bài nha 🔥'],
    phuong: ['Ngã ở đâu, tái sinh ở đó 🪶', 'Lông phượng che chở chuỗi lửa của cậu!', 'Lửa phượng hoàng không bao giờ tắt — như cậu vậy!'],
    kylan: ['Tùng tùng cắc! Lân về mang lộc học hành 🦁', 'Mắt lân nhìn thấu mọi Áo Tàng Hình!', 'Múa một vòng rồi học tiếp nhé!'],
  };

  // Huyền thoại pets are drawn bigger (badge: pets.css .pet-legend; walker: px).
  var BIG = { vi10: 80, su1: 86, su2: 86, su3: 86, su4: 88, su5: 90, kimquy: 72, giong: 74, phuong: 74, kylan: 76 };
  // Vĩ thú walk a little bigger with every tail (Nhất Vĩ 60px → Cửu Vĩ 76px).
  function walkSize(id) { var n = tailsOf(id); return BIG[id] || (n ? 58 + n * 2 : 58); }

  /* ── 🎀 Phụ kiện linh thú (constants/shop.js COSMETICS slot petAcc) ──
     Drawn round (0, 0) = the top of the pet's head, upward = negative y.
     HEAD[id] = [x, y, scale, tilt°] puts it on each pet. */
  var ACC = {
    ac_bow: '<g transform="translate(4.5 .6) rotate(18)">'
      + '<path d="M0 0 L-6 -4.2 Q-7 0 -6 4.2 Z" fill="#ff6fa8" stroke="#be185d" stroke-width=".6" stroke-linejoin="round"/>'
      + '<path d="M0 0 L6 -4.2 Q7 0 6 4.2 Z" fill="#ff6fa8" stroke="#be185d" stroke-width=".6" stroke-linejoin="round"/>'
      + '<circle r="1.9" fill="#f43f5e" stroke="#be185d" stroke-width=".5"/></g>',
    ac_flower: (function () {
      var out = '';
      [-7.5, -3.8, 0, 3.8, 7.5].forEach(function (x, i) {
        var y = x * x / 20 - 0.6, petal = i % 2 ? '#fef08a' : '#fff';
        out += '<g transform="translate(' + x + ' ' + y.toFixed(2) + ')">';
        for (var k = 0; k < 5; k++) {
          var a = k * 72 * Math.PI / 180;
          out += '<circle cx="' + (1.5 * Math.cos(a)).toFixed(2) + '" cy="' + (1.5 * Math.sin(a)).toFixed(2) + '" r="1.25" fill="' + petal + '" stroke="#d4a017" stroke-width=".25"/>';
        }
        out += '<circle r=".95" fill="' + (i % 2 ? '#f97316' : '#facc15') + '"/></g>';
      });
      return '<path d="M-8 .9 Q0 -2.2 8 .9" stroke="#4d7c0f" stroke-width=".9" fill="none"/>' + out;
    })(),
    ac_nonla: '<path d="M-12 1 L0 -9.5 L12 1 Q0 3.4 -12 1 Z" fill="#ecd08a" stroke="#a16207" stroke-width=".6" stroke-linejoin="round"/>'
      + '<path d="M-5.6 -4.6 Q0 -3.6 5.6 -4.6 M-9 -1.4 Q0 .2 9 -1.4" stroke="#c99a3c" stroke-width=".5" fill="none"/>'
      + '<path d="M-6 1.8 Q-3 6 0 6.4" stroke="#dc2626" stroke-width=".6" fill="none"/>',
    ac_horns: '<path d="M-5.5 .4 C-8 -3 -7.5 -7.5 -4.6 -9.6 C-5 -6.2 -3.6 -3.2 -2.4 -.4 Z" fill="#ef4444" stroke="#7f1d1d" stroke-width=".6" stroke-linejoin="round"/>'
      + '<path d="M5.5 .4 C8 -3 7.5 -7.5 4.6 -9.6 C5 -6.2 3.6 -3.2 2.4 -.4 Z" fill="#ef4444" stroke="#7f1d1d" stroke-width=".6" stroke-linejoin="round"/>',
    ac_grad: '<path d="M-5.5 .2 L-5.5 -3.6 Q0 -2 5.5 -3.6 L5.5 .2 Q0 1.4 -5.5 .2 Z" fill="#1f2937"/>'
      + '<path d="M-10.5 -4.6 L0 -8.8 L10.5 -4.6 L0 -.8 Z" fill="#111827" stroke="#4b5563" stroke-width=".5" stroke-linejoin="round"/>'
      + '<circle cy="-4.8" r=".8" fill="#facc15"/>'
      + '<path d="M0 -4.8 L7.2 -3.2 L7.6 2" stroke="#facc15" stroke-width=".8" fill="none"/>'
      + '<path d="M7.6 1.4 l-1.1 3.4 h2.2 Z" fill="#facc15"/>',
    ac_tophat: '<rect x="-8.6" y="-1.8" width="17.2" height="2.6" rx="1.3" fill="#111827"/>'
      + '<rect x="-5.6" y="-12.4" width="11.2" height="11.2" rx="1.2" fill="#1f2937" stroke="#000" stroke-width=".4"/>'
      + '<rect x="-5.6" y="-4.8" width="11.2" height="2.3" fill="#dc2626"/>'
      + '<path d="M-3.8 -11 v5" stroke="#4b5563" stroke-width=".8" stroke-linecap="round"/>',
    ac_halo: '<g class="pt-acc-halo"><ellipse cy="-7" rx="8.2" ry="2.5" fill="none" stroke="#fde047" stroke-width="2"/>'
      + '<ellipse cy="-7" rx="8.2" ry="2.5" fill="none" stroke="#fffbe6" stroke-width=".6"/></g>',
    ac_crown: '<path d="M-6.6 .2 L-7.2 -7 L-3.6 -3.6 L0 -8.8 L3.6 -3.6 L7.2 -7 L6.6 .2 Z" fill="#facc15" stroke="#a16207" stroke-width=".6" stroke-linejoin="round"/>'
      + '<path d="M-6.6 -1.2 H6.6" stroke="#a16207" stroke-width=".5"/>'
      + '<circle cy="-2.4" r="1.25" fill="#ef4444"/><circle cx="-4" cy="-2" r=".9" fill="#3b82f6"/><circle cx="4" cy="-2" r=".9" fill="#22c55e"/>'
      + '<circle cx="-7.2" cy="-7.2" r=".7" fill="#fde68a"/><circle cy="-9" r=".7" fill="#fde68a"/><circle cx="7.2" cy="-7.2" r=".7" fill="#fde68a"/>',
    // 🎄 event-only (constants/shop.js eventOnly)
    ac_santa: '<path d="M-8.5 .4 C-7 -6 -1 -10.5 4.5 -9 C8 -8 9.5 -4.5 10.5 -1 C8.5 -4 6 -5.5 3.6 -5.2 C1 -4.8 -1 -2.4 -1 .4 Z" fill="#dc2626" stroke="#7f1d1d" stroke-width=".6" stroke-linejoin="round"/>'
      + '<rect x="-9.6" y="-1" width="13" height="3.2" rx="1.6" fill="#fff" stroke="#d1d5db" stroke-width=".4"/>'
      + '<circle cx="10.6" cy="-.6" r="2.1" fill="#fff" stroke="#d1d5db" stroke-width=".4"/>',
  };
  var HEAD = {
    meo: [47.5, 20.6, 1, 6], shiba: [48, 17.8, 1, 6], cut: [33, 16.4, 1, 0], cao: [49.5, 20, 1, 8], rong: [48.5, 18.6, 1, 6],
    vi1: [47, 17, 1.05, 6], vi2: [47, 17.5, 1.05, 6], vi3: [57, 26, 1, 8], vi4: [48, 16, 1.05, 6], vi5: [52, 16, 1, 6],
    vi6: [55, 22, 1, 8], vi7: [51, 18, 1, 6], vi8: [50, 17, 1.05, 6], vi9: [47, 17.2, 1.05, 6], vi10: [33, 13, 1.25, 0],
    su1: [32, 9, 1.15, 0], su2: [32, 9, 1.15, 0], su3: [32, 9, 1.15, 0], su4: [32, 9, 1.15, 0], su5: [32, 9, 1.15, 0],
    capy: [49, 11.8, 0.9, 4], axo: [50.5, 20.8, 1, 6], panda: [48, 17.8, 1, 6], duck: [46, 14.2, 1, 4],
    kimquy: [56.5, 27.6, 0.9, 8], giong: [51, 16, 0.9, 14], phuong: [46.5, 17.4, 0.9, 6], kylan: [45, 14.4, 1, -10],
  };
  function accSvg(id, acc) {
    var art = acc && ACC[acc], h = HEAD[id] || [48, 18, 1, 6];
    if (!art) return '';
    return '<g class="pt-body pt-acc pt-acc-' + acc + '"><g transform="translate(' + h[0] + ' ' + h[1] + ') rotate(' + h[3] + ') scale(' + h[2] + ')">'
      + art + '</g></g>';
  }

  /* ── Linh thú lên cấp — the look changes at each LV_TIERS step:
     Lv 3 "Lấp lánh" — a soft pink glow at the feet + pink outline glow;
     Lv 5 "Tiến hóa" — twinkling stars + cyan glow;
     Lv 7 "Mọc cánh" — little feathered wings on its back;
     Lv 10 "Thức tỉnh" — golden wings, a golden halo at the feet, more
     (gold) stars and the .pt-lv10 glow (pets.css). On top of that the
     walker grows a little with every level (lvScale). */
  var LV_TIERS = [
    { lv: 3, name: 'Lấp lánh', note: 'người bé phát sáng hồng lấp lánh' },
    { lv: 5, name: 'Tiến hóa', note: 'có sao lấp lánh bay quanh' },
    { lv: 7, name: 'Mọc cánh', note: 'mọc một đôi cánh nhỏ trên lưng' },
    { lv: 10, name: 'Thức tỉnh', note: 'cánh vàng, hào quang vàng chói lóa' },
  ];
  // Walker size multiplier: +3% per level (Lv 10 = +27%).
  function lvScale(lv) { return 1 + 0.03 * (Math.min(10, Math.max(1, +lv || 1)) - 1); }
  function sparkle(x, y, r, fill, delay) {
    return '<path class="pt-lv-star" style="animation-delay:' + delay + 's" d="M' + x + ' ' + (y - r) + ' Q' + x + ' ' + y + ' ' + (x + r) + ' ' + y
      + ' Q' + x + ' ' + y + ' ' + x + ' ' + (y + r) + ' Q' + x + ' ' + y + ' ' + (x - r) + ' ' + y + ' Q' + x + ' ' + y + ' ' + x + ' ' + (y - r) + ' Z" fill="' + fill + '"/>';
  }
  // Lv 7+ wings: rooted on the pet's back (WING[id] = [x, y, scale]; sym =
  // a front-facing pet, wings out to both sides), drawn behind the body.
  var WING = { cut: [33, 30, 1, 1], vi10: [33, 22, 1.4, 1], su1: [32, 22, 1.3, 1], su2: [32, 22, 1.3, 1], su3: [32, 22, 1.3, 1],
    su4: [32, 22, 1.3, 1], su5: [32, 22, 1.3, 1], vi3: [32, 30, 1], kimquy: [36, 30, 1], vi6: [32, 38, 0.9], axo: [30, 38, 0.85],
    capy: [32, 34, 1], duck: [30, 34, 0.95], giong: [28, 34, 1], phuong: [28, 34, 0.9], kylan: [30, 36, 1], vi5: [28, 40, 0.95],
    vi7: [26, 36, 0.9], vi8: [28, 38, 0.95] };
  var WING_PATH = 'M0 0 C-2 -6 -9 -12 -17 -13 C-15.5 -10.5 -15 -9 -15.4 -7.4 C-13.2 -7 -12.2 -5.6 -12.4 -3.8'
    + ' C-10.4 -3.4 -9.4 -2 -9.6 -.4 C-7 -.4 -5 .4 -3.6 2 Z';
  function wingOne(gold, far) {
    var fill = gold ? (far ? '#fbbf24' : '#fde68a') : (far ? '#bfdbfe' : '#eff6ff');
    var line = gold ? '#b45309' : '#3b82f6';
    return '<path d="' + WING_PATH + '" fill="' + fill + '" stroke="' + line + '" stroke-width=".7" stroke-linejoin="round"/>'
      + '<path d="M-4 -1.6 C-7 -3.4 -10 -5 -13 -6 M-5.4 -4.2 C-8 -6.8 -11 -9 -14.4 -10.4" stroke="' + line + '" stroke-width=".45" fill="none" stroke-linecap="round" opacity=".7"/>';
  }
  function wings(id, gold) {
    var w = WING[id] || [30, 32, 1], s = (w[2] || 1) * 1.15;
    var g = '<g class="pt-lv-wings" transform="translate(' + w[0] + ' ' + w[1] + ') scale(' + s + ')">';
    if (w[3]) {
      // front-facing: one wing out to each side
      return g + '<g class="pt-lv-wing" transform="translate(-4 0) rotate(-8)">' + wingOne(gold) + '</g>'
        + '<g class="pt-lv-wing pt-lv-wing-r" transform="translate(4 0) scale(-1 1) rotate(-8)">' + wingOne(gold) + '</g></g>';
    }
    // side view: a far wing a little higher/back, the near one in front
    return g + '<g class="pt-lv-wing pt-lv-wing-far" transform="translate(3 -1) rotate(14)">' + wingOne(gold, true) + '</g>'
      + '<g class="pt-lv-wing" transform="rotate(-4)">' + wingOne(gold) + '</g></g>';
  }
  function lvBack(lv, id) {
    if (lv < 3) return '';
    var out = '';
    if (lv >= 7) out += wings(id, lv >= 10);
    if (lv >= 10) {
      out += '<g class="pt-lv-halo"><ellipse cx="32" cy="58.5" rx="24" ry="4" fill="#fde047" fill-opacity=".28"/>'
        + '<ellipse cx="32" cy="58.5" rx="24" ry="4" fill="none" stroke="#facc15" stroke-width="1.1" stroke-opacity=".8"/></g>';
    } else {
      out += '<g class="pt-lv-halo"><ellipse cx="32" cy="58.5" rx="20" ry="3.2" fill="' + (lv >= 5 ? '#a5f3fc' : '#fbcfe8') + '" fill-opacity=".45"/></g>';
    }
    return out;
  }
  function lvFront(lv) {
    if (lv < 5) return '';
    var gold = lv >= 10, c1 = gold ? '#facc15' : '#a5f3fc', c2 = gold ? '#fff7cc' : '#f0abfc';
    var stars = [[4, 18, 2.4, c1, 0], [62, 10, 2, c2, 0.6], [8, 46, 1.6, c2, 1.1]];
    if (gold) stars.push([60, 46, 2.2, c1, 0.3], [30, 6, 1.8, c2, 0.9]);
    return '<g class="pt-lvfx">' + stars.map(function (st) { return sparkle(st[0], st[1], st[2], st[3], st[4]); }).join('') + '</g>';
  }

  // o: { acc: phụ kiện key, lv: level } — both optional.
  function svg(id, cls, o) {
    if (!ART[id]) return '';
    o = o || {};
    var lv = +o.lv || 1;
    var lvCls = lv >= 10 ? ' pt-lv10' : lv >= 7 ? ' pt-lv5 pt-lv7' : lv >= 5 ? ' pt-lv5' : lv >= 3 ? ' pt-lv3' : '';
    var glow = VI_AURA[id] || THAN_AURA[id];
    var su = SU[id] ? ' pt-su" style="--su:' + SU[id].rgb + ';--sul:' + SU[id].lrgb
      : glow ? ' pt-vi" style="--vg:' + glow[0] + ';--vk:' + (THAN_AURA[id] ? 0.9 : 0.25 + tailsOf(id) * 0.07).toFixed(2) : '';
    return '<svg class="pt-svg pt-' + id + (cls ? ' ' + cls : '') + lvCls + su + '" viewBox="-2 0 70 64" aria-hidden="true" focusable="false">'
      + lvBack(lv, id) + ART[id]() + accSvg(id, o.acc) + lvFront(lv) + '</svg>';
  }
  function badge(id, o) {
    if (!ART[id]) return '';
    var lv = o && +o.lv > 1 ? ' · Lv ' + (+o.lv) : '';
    return '<span class="pet-badge' + (BIG[id] ? ' pet-legend' : '') + '" title="Linh thú: ' + NAMES[id] + lv + '">' + svg(id, 'pt-static', o) + '</span>';
  }

  /* ══════════════════════════════════════════════════════════════════
     CSS — injected once (absolute path: some pages live at nested clean URLs)
     ══════════════════════════════════════════════════════════════════ */
  function ensureCss() {
    if (document.getElementById('ews-pets-css')) return;
    var l = document.createElement('link');
    l.id = 'ews-pets-css'; l.rel = 'stylesheet'; l.href = '/css/pets.css?v=15facbb4b6';
    document.head.appendChild(l);
  }
  try { ensureCss(); } catch {}

  /* ══════════════════════════════════════════════════════════════════
     WALKER
     ══════════════════════════════════════════════════════════════════ */
  var API = (window.AuthService && window.AuthService.API) || 'https://englishwithdan.onrender.com/api';
  var CACHE_KEY = 'ews-pet-v1';
  var REST_KEY = 'ews-pet-rest';
  var CACHE_MS = 10 * 60 * 1000;
  // A pet still waiting for today's first 🔥 rechecks sooner, so the 🎁
  // shows up on the next page after a practice.
  var STUDY_CACHE_MS = 90 * 1000;
  // GET /api/shop/pet's gift status: none | study | ready | claimed.
  var giftState = 'none';
  // The walking pet's 🎀 phụ kiện + level (GET /api/shop/pet: acc, lv).
  var look = { acc: '', lv: 1 };
  // 🍪 Bánh Thưởng the student owns (GET /api/shop/pet: treats) — a click
  // on the walker offers "Thả bánh" when there is at least one.
  var treats = 0, treatsAt = 0;
  // 🌿 Nhân Sâm Trăm Năm owned (GET /api/shop/pet: ginseng) — its own
  // "Cho ăn" button, 2× the XP of a 🍪.
  var ginseng = 0;
  // The other pets walking with the leader, each with its own 🎀:
  // [{ id, lv, acc }] (GET /shop/pet walk).
  var companions = [];
  var EXAM_PAGES = /^(mock-test|mindset-exam|entrance-test|test-dau-vao|login|register|verify-email|auth-callback)(\.html)?$/;
  // Reading / Listening keep window.__ewsExamActive's last test mode after
  // the test closes, so on their pages EwdActivity (the open test screen +
  // its mode, js/shared/battle-invites.js) decides instead.
  var RL_PATHS = /(^|\/)(reading|listening)(\.html)?(\/|$)/;
  var SPEED = { meo: 42, shiba: 55, cut: 28, cao: 62, rong: 50,
    vi1: 40, vi2: 48, vi3: 24, vi4: 58, vi5: 64, vi6: 18, vi7: 52, vi8: 44, vi9: 66, vi10: 38, su1: 34, su2: 34, su3: 36, su4: 40, su5: 32,
    capy: 28, axo: 26, panda: 58, duck: 34, kimquy: 22, giong: 70, phuong: 60, kylan: 44 };

  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  function todayStr() { var d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  // The pet cache is per browser, so it records whose pet it is — logging
  // into another account on the same browser must not show the last one's pet.
  function uid() {
    try {
      var u = window.AuthService && window.AuthService.getUser && window.AuthService.getUser();
      return u ? String(u.id || u._id || u.username || '') : '';
    } catch { return ''; }
  }

  // Exam mode only (Simulation / Full Mock / timed tests): practice screens
  // keep the pets.
  function examActive() {
    if (EXAM_PAGES.test(location.pathname.split('/').pop())) return true;
    if (RL_PATHS.test(location.pathname) && window.EwdActivity && window.EwdActivity.get) {
      var act = window.EwdActivity.get();
      return !!(act && act.mode && act.mode !== 'practice');
    }
    try { if (typeof window.__ewsExamActive === 'function' && window.__ewsExamActive()) return true; } catch {}
    return false;
  }

  // walker = the leader (the 🎁, the 🎀, the entrance); walkers = all of them.
  var walker = null, walkers = [];
  var layer = null, visTimer = 0;
  // Bars fixed along the screen bottom the pets walk above (px from the bottom).
  var floorInset = 0;
  var FLOOR_BARS = '#ewsTabbar, .cd-footer, .section-nav-fixed';
  function measureFloor() {
    var h = window.innerHeight || 600, top = h;
    try {
      var els = document.querySelectorAll(FLOOR_BARS);
      for (var i = 0; i < els.length; i++) {
        var r = els[i].getBoundingClientRect();
        if (r.height > 0 && r.width > 0 && r.bottom >= h - 4 && r.top > h / 2) top = Math.min(top, r.top);
      }
    } catch {}
    floorInset = Math.max(0, h - top);
  }

  // The one full-screen layer every walker (and its bubble) lives in.
  function ensureLayer() {
    if (layer && layer.isConnected) return layer;
    layer = document.createElement('div');
    layer.id = 'ews-pet-layer';
    layer.className = 'ews-pet-layer';
    document.body.appendChild(layer);
    // Hidden in exam mode: the walk loops stop too, instead of waking the
    // page 60 times a second for nothing; they resume on return.
    clearInterval(visTimer);
    visTimer = setInterval(syncVisible, 600);
    return layer;
  }
  function syncVisible() {
    if (!layer) return;
    var hidden = examActive();
    layer.style.display = hidden ? 'none' : '';
    if (!hidden) measureFloor();
    walkers.forEach(function (w) {
      if (hidden && w.raf) { cancelAnimationFrame(w.raf); w.raf = 0; }
      else if (!hidden && !w.raf && !REDUCED) { w.last = 0; w.raf = requestAnimationFrame(function (t) { w.tick(t); }); }
    });
  }

  // The pet walks a loop around the whole screen edge: along the bottom,
  // up the right wall, along the top (upside down, just under the nav),
  // down the left wall — sometimes turning back, sitting, or dozing off.
  // Position on the loop is one number, `t` (px from the bottom-left
  // corner, clockwise on screen); geometry() maps it to x/y + rotation.
  // o: { look: { acc, lv }, lead: true for the leader, slot: 0–2 (where on
  // the floor it starts) }.
  function Walker(id, o) {
    o = o || {};
    this.id = id;
    this.lead = !!o.lead;
    this.slot = o.slot || 0;
    this.look = o.look || { acc: '', lv: 1 };
    this.size = Math.round(walkSize(id) * lvScale(this.look.lv));
    this.t = 0; this.target = 0; this.dir = Math.random() < 0.5 ? 1 : -1; this.rot = 0;
    this.state = 'idle'; this.until = 0; this.last = 0; this.idleCount = 0;
    this.build();
  }
  Walker.prototype.rect = function () {
    var w = window.innerWidth || 800, h = window.innerHeight || 600;
    var nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-height')) || 64;
    // The floor is the top of a bar fixed along the bottom: the phone tab bar
    // (js/nav.js), a test's question footer… (measureFloor)
    h -= floorInset;
    var r = { left: 4, right: Math.max(60, w - this.size - 4), top: nav + 4, bottom: Math.max(nav + 60, h - this.size - 2) };
    r.lb = r.right - r.left; r.lr = r.bottom - r.top;
    r.perim = 2 * (r.lb + r.lr);
    return r;
  };
  // t → { x, y, rot }. rot is how the pet is turned so its feet face the
  // edge it's walking on (0 floor, -90 right wall, 180 ceiling, 90 left wall).
  Walker.prototype.geometry = function (t) {
    var r = this.rect();
    t = ((t % r.perim) + r.perim) % r.perim;
    if (t < r.lb) return { x: r.left + t, y: r.bottom, rot: 0 };
    t -= r.lb;
    if (t < r.lr) return { x: r.right, y: r.bottom - t, rot: -90 };
    t -= r.lr;
    if (t < r.lb) return { x: r.right - t, y: r.top, rot: 180 };
    t -= r.lb;
    return { x: r.left, y: r.top + t, rot: 90 };
  };
  Walker.prototype.build = function () {
    var self = this;
    this.layer = ensureLayer();
    var wrap = document.createElement('div');
    wrap.innerHTML = '<div class="ews-pet-bubble" hidden></div>'
      + '<div class="ews-pet" role="button" tabindex="0" data-pet="' + this.id + '" aria-label="Linh thú ' + NAMES[this.id] + ' — bấm để chơi">'
      + '<div class="ews-pet-rot"><div class="ews-pet-flip">' + svg(this.id, '', this.look) + '</div>' + ZZZ
      + '<span class="ews-pet-gift" aria-hidden="true">🎁</span></div>'
      + '</div>';
    this.bubble = wrap.firstChild;
    this.el = wrap.lastChild;
    this.layer.appendChild(this.bubble);
    this.layer.appendChild(this.el);
    if (this.size !== 58) { this.el.style.width = this.el.style.height = this.size + 'px'; }
    this.rotEl = this.el.querySelector('.ews-pet-rot');
    this.flip = this.el.querySelector('.ews-pet-flip');
    // Start somewhere along the floor, clear of the Lulu/Lumi dock — each
    // pet in its own stretch of it.
    measureFloor();
    var r = this.rect(), span = Math.max(0, r.lb - 260) / 3;
    this.t = Math.min(r.lb, 200 + span * this.slot + Math.random() * span);
    this.place();
    this.el.addEventListener('click', function () { self.poke(); });
    this.el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); self.poke(); }
    });
    this.bubble.addEventListener('click', function (e) {
      if (e.target.closest('.ews-pet-rest')) self.rest();
      else if (e.target.closest('.ews-pet-feed')) self.feed(e.target.closest('.ews-pet-feed').getAttribute('data-food') || 'petTreat');
    });
    if (REDUCED) this.setState('sit');
    walkers.push(this);
    syncVisible();
    this.syncGift();
  };
  // Only the leader carries the daily 🎁.
  Walker.prototype.syncGift = function () {
    var ready = this.lead && giftState === 'ready';
    this.el.classList.toggle('has-gift', ready);
    this.el.setAttribute('aria-label', 'Linh thú ' + NAMES[this.id] + (ready ? ' mang quà — bấm để mở quà hôm nay' : ' — bấm để chơi'));
  };
  Walker.prototype.say = function (html, ms) {
    var self = this;
    this.bubble.innerHTML = html;
    this.bubble.hidden = false;
    this.placeBubble();
    clearTimeout(this.bubbleT);
    this.bubbleT = setTimeout(function () { self.bubble.hidden = true; }, ms || 4200);
  };
  // 🎁 click: open today's gift on the server, then show what was inside.
  Walker.prototype.openGift = function () {
    var self = this;
    if (this.opening) return;
    this.opening = true;
    this.setState('sit');
    this.until = performance.now() + 5000;
    fetch(API + '/shop/pet-gift', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, window.AuthService.authHeader()) })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .then(function (d) {
        self.opening = false;
        if (!d || !d.success) {
          var code = d && d.code;
          // Only the server's own answers change the 🎁: anything else (a
          // 500, an error page) used to mark it "claimed" for the day, so
          // the gift vanished without ever being opened.
          var next = { gift_study: 'study', gift_claimed: 'claimed', no_pet: 'none' }[code];
          if (next) { giftState = next; saveCache(); self.syncGift(); }
          self.say('<span>' + esc((d && d.message) || 'Chưa mở được quà, thử lại sau nhé!') + '</span>');
          return;
        }
        giftState = 'claimed';
        saveCache();
        self.syncGift();
        self.burst();
        var loot = '+' + d.flames + ' 🔥' + (d.item ? ' & ' + esc(d.item.emoji + ' ' + d.item.name) : '');
        self.say('<span>🎁 ' + esc(NAMES[self.id]) + ' mang về <b>' + loot + '</b>!</span><small class="ews-pet-gift-note">Ví lửa: 🔥 ' + d.wallet + ' · mai lại có quà nhé</small>', 6000);
        if (window.showToast) try { window.showToast('🎁 Quà linh thú: ' + loot.replace(/<[^>]+>/g, '') + ' đã vào ' + (d.item ? 'ví lửa & Kho đồ' : 'ví lửa'), 'success'); } catch {}
        try { document.dispatchEvent(new CustomEvent('ews:pet-gift', { detail: d })); } catch {}
      })
      .catch(function () { self.opening = false; });
  };
  // Confetti of 🔥 / ✨ popping out of the opened box.
  Walker.prototype.burst = function () {
    if (REDUCED) return;
    var el = this.el;
    var bits = ['🔥', '✨', '🔥', '⭐', '🔥', '✨'];
    bits.forEach(function (b, i) {
      var sp = document.createElement('span');
      sp.className = 'ews-pet-confetti';
      sp.textContent = b;
      var a = (-150 + i * 24) * Math.PI / 180;
      sp.style.setProperty('--x', Math.round(Math.cos(a) * 46) + 'px');
      sp.style.setProperty('--y', Math.round(Math.sin(a) * 46) + 'px');
      el.appendChild(sp);
      setTimeout(function () { sp.remove(); }, 1000);
    });
  };
  Walker.prototype.place = function () {
    var g = this.geometry(this.t);
    this.g = g;
    this.el.style.transform = 'translate(' + Math.round(g.x) + 'px,' + Math.round(g.y) + 'px)';
    if (g.rot !== this.rot) { this.rot = g.rot; this.rotEl.style.transform = g.rot ? 'rotate(' + g.rot + 'deg)' : ''; }
    this.flip.style.transform = this.dir < 0 ? 'scaleX(-1)' : '';
    if (!this.bubble.hidden) this.placeBubble();
  };
  // The bubble lives outside the rotating pet so its text is never sideways.
  Walker.prototype.placeBubble = function () {
    var g = this.g || this.geometry(this.t);
    var w = window.innerWidth || 800;
    var bw = Math.min(220, w - 16);
    var x = Math.max(8, Math.min(w - bw - 8, g.x + this.size / 2 - bw / 2));
    var below = g.y < 200;
    this.bubble.style.width = bw + 'px';
    this.bubble.style.left = x + 'px';
    this.bubble.style.top = below ? (g.y + this.size + 10) + 'px' : '';
    this.bubble.style.bottom = below ? '' : ((window.innerHeight || 600) - g.y + 8) + 'px';
    this.bubble.classList.toggle('is-below', below);
  };
  Walker.prototype.setState = function (s) {
    this.state = s;
    this.el.classList.toggle('is-walking', s === 'walk');
    this.el.classList.toggle('is-sitting', s === 'sit' || s === 'sleep');
    this.el.classList.toggle('is-sleeping', s === 'sleep');
  };
  Walker.prototype.pickNext = function (now) {
    var r = this.rect();
    if (this.state === 'walk' || Math.random() < 0.15) {
      // Rest a while; after a few rests in a row, doze off.
      this.idleCount++;
      var sleepy = this.idleCount > 3 && Math.random() < 0.35;
      this.setState(sleepy ? 'sleep' : 'sit');
      this.until = now + (sleepy ? 9000 + Math.random() * 8000 : 1500 + Math.random() * 3000);
      if (this.id === 'rong' && !sleepy && Math.random() < 0.5) this.puff();
      if (!sleepy && tailsOf(this.id) && Math.random() < 0.14) this.bomb();
    } else {
      // Mostly keep going the same way round; now and then turn back.
      this.idleCount = 0;
      if (Math.random() < 0.25) this.dir = -this.dir;
      this.target = this.t + this.dir * (r.perim * (0.12 + Math.random() * 0.3));
      this.setState('walk');
    }
  };
  Walker.prototype.tick = function (now) {
    var self = this;
    var dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    if (this.layer.style.display === 'none') { this.raf = 0; return; } // syncVisible restarts it
    if (this.state === 'walk') {
      this.t += (SPEED[this.id] || 45) * dt * this.dir;
      if ((this.dir > 0 && this.t >= this.target) || (this.dir < 0 && this.t <= this.target)) {
        this.t = this.target;
        this.pickNext(now);
      }
      this.place();
    } else if (now >= this.until) {
      this.pickNext(now);
      this.place();
    }
    this.raf = requestAnimationFrame(function (t) { self.tick(t); });
  };
  // 💥 Bom vĩ thú: sit, gather the sphere in front of the mouth (~1.2s),
  // then fire it diagonally across the screen — forward the way the pet
  // faces and away from the edge it stands on — and burst near the far
  // side. While charging the sphere lives inside the flip box (follows the
  // pet's facing/rotation); on firing it moves to the full-screen layer so
  // it can fly the long way (.pt-bomb.is-free, --dx/--dy/--fly).
  var BOMB_CHARGE = 1250, BOMB_BOOM = 650;
  // From the centre of `r` (a DOMRect), facing `dir`: the diagonal flight.
  Walker.prototype.bombPath = function (r, dir) {
    var sx = r.left + r.width / 2, sy = r.top + r.height / 2;
    var w = window.innerWidth || 800, h = window.innerHeight || 600;
    var rad = (this.rot || 0) * Math.PI / 180;
    // forward (facing) + inward (off the wall/floor it stands on) → diagonal
    var ux = dir * Math.cos(rad) + 0.8 * Math.sin(rad), uy = dir * Math.sin(rad) - 0.8 * Math.cos(rad);
    var len = Math.sqrt(ux * ux + uy * uy) || 1;
    ux /= len; uy /= len;
    // Fly until just short of the screen edge it's heading for.
    var m = r.width / 2 + 10;
    var top = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-height')) || 64) + m;
    var tx = ux > 0.01 ? (w - m - sx) / ux : ux < -0.01 ? (sx - m) / -ux : Infinity;
    var ty = uy > 0.01 ? (h - m - sy) / uy : uy < -0.01 ? (sy - top) / -uy : Infinity;
    var room = Math.min(tx, ty, 1600), dist = Math.max(180, room);
    return { room: room, sx: sx, sy: sy, dx: ux * dist, dy: uy * dist, fly: Math.round(Math.min(1400, 380 + dist * 0.75)) };
  };
  Walker.prototype.bomb = function () {
    var n = tailsOf(this.id);
    if (REDUCED || !n || this.bombing) return;
    var self = this, spec = bombSpec(this.id);
    this.bombing = true;
    this.setState('sit');
    this.until = performance.now() + BOMB_CHARGE + 500;
    // Turn to face the longer diagonal (e.g. away from a nearby corner).
    var pr = this.el.getBoundingClientRect();
    if (this.bombPath(pr, -this.dir).room > this.bombPath(pr, this.dir).room * 1.15) { this.dir = -this.dir; this.place(); }
    this.el.classList.add('is-charging');
    var wrap = document.createElement('div');
    wrap.innerHTML = bombHtml(spec, spec.px * this.size / 58);
    var b = wrap.firstChild;
    this.flip.appendChild(b);
    setTimeout(function () {
      self.el.classList.remove('is-charging');
      if (!b.isConnected) { self.bombing = false; return; }
      var p = self.bombPath(b.getBoundingClientRect(), self.dir < 0 ? -1 : 1);
      // Re-home on the screen layer at the same spot, then launch.
      b.classList.add('is-free');
      b.style.left = Math.round(p.sx) + 'px';
      b.style.top = Math.round(p.sy) + 'px';
      b.style.setProperty('--dx', Math.round(p.dx) + 'px');
      b.style.setProperty('--dy', Math.round(p.dy) + 'px');
      b.style.setProperty('--fly', p.fly + 'ms');
      self.layer.appendChild(b);
      void b.offsetWidth; // commit the start position so the flight animates
      b.classList.add('is-fired');
      setTimeout(function () { b.classList.add('is-boom'); }, p.fly);
      setTimeout(function () { b.remove(); self.bombing = false; }, p.fly + BOMB_BOOM);
    }, BOMB_CHARGE);
  };
  Walker.prototype.puff = function () {
    var el = this.el;
    el.classList.add('is-puff');
    setTimeout(function () { el.classList.remove('is-puff'); }, 900);
  };
  Walker.prototype.poke = function () {
    var self = this;
    if (this.eating) return;
    this.el.classList.remove('is-hop'); void this.el.offsetWidth; this.el.classList.add('is-hop');
    if (this.lead && giftState === 'ready') { this.openGift(); return; }
    var lines = LINES[this.id] || ['♥'];
    var line = this.lead && giftState === 'study' && Math.random() < 0.5
      ? 'Học 1 bài kiếm 🔥 là mình mang quà về cho cậu nha 🎁'
      : lines[Math.floor(Math.random() * lines.length)];
    this.bubble.innerHTML = '<span>' + line + '</span>' + feedBtn()
      + '<button type="button" class="ews-pet-rest">💤 Cho ' + (walkers.length > 1 ? 'các bé ' : '') + 'nghỉ hôm nay</button>';
    this.bubble.hidden = false;
    this.placeBubble();
    // The count may be stale (bought more in the shop on another tab):
    // recheck, then fix the button if the bubble is still up.
    if (Date.now() - treatsAt > 30000) {
      fetchPet(function () {
        if (self.bubble.hidden || self.eating) return;
        Array.prototype.forEach.call(self.bubble.querySelectorAll('.ews-pet-feed'), function (b) { b.remove(); });
        var sp = self.bubble.querySelector('span');
        if (sp) sp.insertAdjacentHTML('afterend', feedBtn());
      });
    }
    var heart = document.createElement('span');
    heart.className = 'ews-pet-heart'; heart.textContent = '❤';
    this.el.appendChild(heart);
    setTimeout(function () { heart.remove(); }, 1100);
    if (this.id === 'rong') this.puff();
    this.setState('sit');
    this.idleCount = 0;
    this.until = performance.now() + 4000;
    if (tailsOf(this.id) && Math.random() < 0.45) this.bomb();
    clearTimeout(this.bubbleT);
    this.bubbleT = setTimeout(function () { self.bubble.hidden = true; }, treats + ginseng > 0 ? 6000 : 4200);
  };

  /* ── 🍪 Thả bánh: a Bánh Thưởng drops from above onto the pet's mouth
     (EAT table); the pet opens wide while it falls, chomps it, chews with
     crumbs flying, then shows the XP it got — and a level-up flash with
     the new look when the cake took it over a level. The cookie hovers at
     the mouth until POST /api/shop/use answers; a refusal poofs it. */
  // The foods a walker can be given: what falls, the button, the crumbs.
  var FOODS = {
    petTreat: { emoji: '🍪', label: 'Thả bánh cho bé ăn', crumbs: ['#b45309', '#d97706', '#78350f', '#fbbf24'] },
    petGinseng: { emoji: '🌿', label: 'Cho bé ăn nhân sâm', crumbs: ['#a16207', '#eab308', '#16a34a', '#fde68a'] },
  };
  function foodCount(key) { return key === 'petGinseng' ? ginseng : treats; }
  function setFoodCount(key, n) {
    n = Math.max(0, +n || 0);
    if (key === 'petGinseng') ginseng = n; else treats = n;
  }
  function feedBtn() {
    return ['petTreat', 'petGinseng'].map(function (k) {
      var n = foodCount(k), f = FOODS[k];
      return n > 0 ? '<button type="button" class="ews-pet-feed' + (k === 'petGinseng' ? ' is-ginseng' : '') + '" data-food="' + k + '">'
        + f.emoji + ' ' + f.label + ' <small>(còn ' + n + ')</small></button>' : '';
    }).join('');
  }
  function xpBar(lv) {
    if (!lv || !lv.level) return '';
    if (lv.next == null) return '<span class="ews-pet-xp is-max"><i style="width:100%"></i></span><small class="ews-pet-gift-note">Lv ' + lv.level + ' · cấp tối đa · ' + lv.xp + ' XP</small>';
    var pct = Math.max(4, Math.min(100, Math.round((lv.xp - lv.from) / Math.max(1, lv.next - lv.from) * 100)));
    return '<span class="ews-pet-xp"><i style="width:' + pct + '%"></i></span><small class="ews-pet-gift-note">Lv ' + lv.level + ' · '
      + lv.xp + '/' + lv.next + ' XP — còn ' + (lv.next - lv.xp) + ' XP lên cấp ' + (lv.level + 1) + '</small>';
  }
  Walker.prototype.feed = function (food) {
    var self = this;
    if (this.eating || this.bombing || this.opening) return;
    var key = FOODS[food] ? food : 'petTreat';
    this.food = key;
    this.eating = true;
    this.bubble.hidden = true;
    clearTimeout(this.bubbleT);
    this.setState('sit');
    this.idleCount = 0;
    this.until = performance.now() + 60000;
    var pos = eatPos(this.id), size = this.size;
    var fx = document.createElement('div');
    fx.className = 'ews-pet-eat';
    fx.setAttribute('aria-hidden', 'true');
    fx.style.left = pos[0] + '%';
    fx.style.top = pos[1] + '%';
    fx.style.setProperty('--m', Math.round(Math.max(10, size * 0.2)) + 'px');
    fx.style.setProperty('--k', Math.round(Math.max(15, size * 0.3)) + 'px');
    fx.style.setProperty('--fall', Math.round(size * 1.2) + 'px');
    fx.innerHTML = '<span class="ews-pet-mouth"></span><span class="ews-pet-cookie">' + FOODS[key].emoji + '</span>';
    this.flip.appendChild(fx);
    this.fx = fx;
    void fx.offsetWidth; // commit the start (above the head) so the fall animates
    fx.classList.add('is-drop');
    this.el.classList.add('is-eating');
    // Mouth opens wide while the cake is on its way down.
    setTimeout(function () { fx.classList.add('is-open'); }, REDUCED ? 0 : 300);
    var t0 = performance.now();
    fetch(API + '/shop/use', {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, window.AuthService.authHeader()),
      body: JSON.stringify({ key: key, petId: this.id }),
    })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .catch(function () { return null; })
      .then(function (d) {
        var wait = Math.max(0, (REDUCED ? 0 : 720) - (performance.now() - t0));
        setTimeout(function () {
          if (!self.el.isConnected) return;
          if (d && d.success) self.chomp(fx, d);
          else self.feedFail(fx, d);
        }, wait);
      });
  };
  Walker.prototype.crumbs = function (fx, n) {
    if (REDUCED) return;
    for (var i = 0; i < n; i++) {
      var c = document.createElement('i');
      c.className = 'ews-pet-crumb';
      // spill forward/down out of the mouth
      var a = (-40 + Math.random() * 130) * Math.PI / 180, dist = 8 + Math.random() * 14;
      c.style.setProperty('--x', Math.round(Math.cos(a) * dist) + 'px');
      c.style.setProperty('--y', Math.round(Math.sin(a) * dist + 6) + 'px');
      c.style.setProperty('--c', (FOODS[this.food] || FOODS.petTreat).crumbs[i % 4]);
      fx.appendChild(c);
      (function (el) { setTimeout(function () { el.remove(); }, 700); })(c);
    }
  };
  Walker.prototype.chomp = function (fx, d) {
    var self = this;
    // Snap: the cake goes in, the mouth shuts on it.
    fx.classList.remove('is-open');
    fx.classList.add('is-bite');
    this.crumbs(fx, 7);
    setTimeout(function () { fx.classList.add('is-chew'); self.el.classList.add('is-chewing'); }, REDUCED ? 0 : 200);
    var n = 0, iv = setInterval(function () { if (++n > 3) clearInterval(iv); else self.crumbs(fx, 3); }, 380);
    setTimeout(function () {
      clearInterval(iv);
      fx.remove();
      self.fx = null;
      self.el.classList.remove('is-eating', 'is-chewing');
      self.eating = false;
      self.until = performance.now() + 3000;
      setFoodCount(d.key || self.food, d.owned);
      treatsAt = Date.now();
      var lv = d.lv || null, before = self.look.lv;
      if (lv && lv.level && lv.level !== self.look.lv) self.relook(lv.level);
      saveCache();
      self.pop('+' + (d.xpGain || 0) + ' XP', 'is-xp');
      var heart = document.createElement('span');
      heart.className = 'ews-pet-heart'; heart.textContent = '😋';
      self.el.appendChild(heart);
      setTimeout(function () { heart.remove(); }, 1100);
      var html;
      if (d.leveledUp && lv) {
        self.levelUp();
        var tier = null;
        LV_TIERS.forEach(function (x) { if (before < x.lv && lv.level >= x.lv) tier = x; });
        html = '<span>🎉 <b>' + esc(NAMES[self.id]) + ' lên cấp ' + lv.level + '!</b></span>'
          + (tier ? '<span class="ews-pet-evo">✨ ' + esc(tier.name) + ': bé ' + esc(tier.note) + '!</span>' : '');
      } else {
        html = (d.key || self.food) === 'petGinseng'
          ? '<span>💪 Nhân sâm trăm năm! Bé khỏe hẳn ra — <b>+' + (d.xpGain || 0) + ' XP</b></span>'
          : '<span>😋 Ngon quá! Cảm ơn cậu nha — <b>+' + (d.xpGain || 0) + ' XP</b></span>';
      }
      // After the "+XP" / "LEVEL UP!" have floated up clear of where the bubble goes.
      clearTimeout(self.bubbleT);
      self.bubbleT = setTimeout(function () {
        if (self.eating) return;
        self.bubble.innerHTML = html + xpBar(lv) + feedBtn();
        self.bubble.hidden = false;
        self.placeBubble();
        self.bubbleT = setTimeout(function () { self.bubble.hidden = true; }, d.leveledUp ? 7000 : 5000);
      }, REDUCED ? 0 : (d.leveledUp ? 1300 : 900));
      try { document.dispatchEvent(new CustomEvent('ews:pet-fed', { detail: d })); } catch {}
    }, REDUCED ? 0 : 1750);
  };
  Walker.prototype.feedFail = function (fx, d) {
    fx.classList.remove('is-open');
    fx.classList.add('is-poof');
    setTimeout(function () { fx.remove(); }, 450);
    this.fx = null;
    this.el.classList.remove('is-eating');
    this.eating = false;
    this.until = performance.now() + 2500;
    var code = d && d.code;
    if (code === 'none_left') { setFoodCount(this.food, 0); treatsAt = Date.now(); saveCache(); }
    this.say('<span>' + esc((d && d.message) || 'Chưa cho bé ăn được, thử lại sau nhé!') + '</span>');
  };
  // A word floating up from the pet (+10 XP, LEVEL UP!).
  Walker.prototype.pop = function (text, cls) {
    var sp = document.createElement('span');
    sp.className = 'ews-pet-pop ' + (cls || '');
    sp.textContent = text;
    this.el.appendChild(sp);
    setTimeout(function () { sp.remove(); }, 1500);
  };
  // Redraw at a new level / with another 🎀: new look (wings, glow…) and size.
  Walker.prototype.relook = function (level, acc) {
    this.look = { acc: acc == null ? this.look.acc : acc, lv: level };
    if (this.lead) look = this.look;
    else companions.forEach(function (c) { if (c.id === this.id) { c.lv = level; c.acc = this.look.acc; } }, this);
    this.flip.innerHTML = svg(this.id, '', this.look);
    this.resize();
  };
  Walker.prototype.resize = function () {
    this.size = Math.round(walkSize(this.id) * lvScale(this.look.lv));
    this.el.style.width = this.el.style.height = this.size + 'px';
    this.place();
  };
  Walker.prototype.levelUp = function () {
    var el = this.el;
    el.classList.remove('is-levelup'); void el.offsetWidth; el.classList.add('is-levelup');
    setTimeout(function () { el.classList.remove('is-levelup'); }, 1600);
    this.pop('LEVEL UP!', 'is-lvup');
    this.burst();
  };
  // "💤 Cho nghỉ hôm nay" sends every walking pet to sleep on this browser.
  Walker.prototype.rest = function () {
    lsSet(REST_KEY, todayStr());
    clearAll();
    if (window.showToast) try { window.showToast('Linh thú đi ngủ rồi — mai gặp lại nhé 💤 (gọi dậy ở Kho đồ trang cá nhân)', 'info'); } catch {}
  };
  Walker.prototype.destroy = function () {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    clearTimeout(this.bubbleT);
    [this.el, this.bubble].forEach(function (n) { if (n && n.parentNode) n.parentNode.removeChild(n); });
    var i = walkers.indexOf(this);
    if (i >= 0) walkers.splice(i, 1);
  };
  function clearAll() {
    walkers.slice().forEach(function (w) { w.destroy(); });
    walkers = []; walker = null;
    clearInterval(visTimer); visTimer = 0;
    if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
    layer = null;
  }

  window.addEventListener('resize', function () { measureFloor(); walkers.forEach(function (w) { w.place(); }); });

  /* ══════════════════════════════════════════════════════════════════
     STORM — Thập Vĩ's and the Susano's entrance: every time the owner
     opens a page, a ~2.6s full-screen lightning aura in the pet's colour
     (edge glow, a flash and jagged bolts striking in from the screen
     edges); a Susano also rises as a giant from the bottom (~3.4s).
     Click-through.
     Reduced motion: just the glow fading in and out.
     ══════════════════════════════════════════════════════════════════ */
  var STORM_MS = 2600;
  // Storm palette per pet: dark / mid / core bolt colours + glow "r,g,b"
  // (pets.css .ews-storm --sg/--sl). Susano also raise a giant copy of
  // themselves from the bottom of the screen (.ews-storm-giant).
  var STORM_PETS = { vi10: { dark: '#7e22ce', mid: '#a855f7', core: '#faf5ff', glow: '147,51,234', light: '216,180,254' } };
  Object.keys(SU).forEach(function (id) {
    var o = SU[id];
    STORM_PETS[id] = { dark: o.dark ? '#18181b' : o.d, mid: o.c, core: o.dark ? '#fca5a5' : o.k, glow: o.rgb, light: o.lrgb, giant: true };
  });
  var STORM_GIANT_MS = 3400;

  // Jagged line from a to b by midpoint displacement → array of [x, y].
  function zigzag(a, b, rough, depth) {
    if (depth <= 0) return [a, b];
    var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.sqrt(dx * dx + dy * dy) || 1;
    var off = (Math.random() - 0.5) * rough;
    var m = [(a[0] + b[0]) / 2 - dy / len * off, (a[1] + b[1]) / 2 + dx / len * off];
    return zigzag(a, m, rough / 2, depth - 1).concat(zigzag(m, b, rough / 2, depth - 1).slice(1));
  }
  function ptsStr(pts) { return pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' '); }

  // One bolt (plus a side branch or two) striking in from a screen edge.
  function stormBolt(w, h, i, n, pal) {
    var side = i % 4, f = (i + 0.3 + Math.random() * 0.4) / n;
    var start = side === 0 ? [w * f, -10] : side === 1 ? [w + 10, h * f]
      : side === 2 ? [w * (1 - f), h + 10] : [-10, h * (1 - f)];
    var reach = 0.22 + Math.random() * 0.18;
    var end = [start[0] + (w / 2 - start[0]) * reach * 2, start[1] + (h / 2 - start[1]) * reach * 2];
    var len = Math.sqrt(Math.pow(end[0] - start[0], 2) + Math.pow(end[1] - start[1], 2));
    var main = zigzag(start, end, len * 0.35, 6);
    var lines = [main];
    for (var k = 0; k < 2; k++) {
      var from = main[Math.floor(main.length * (0.3 + Math.random() * 0.4))];
      var ang = Math.atan2(end[1] - start[1], end[0] - start[0]) + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.5);
      var bl = len * (0.25 + Math.random() * 0.25);
      lines.push(zigzag(from, [from[0] + Math.cos(ang) * bl, from[1] + Math.sin(ang) * bl], bl * 0.4, 4));
    }
    var delay = (0.15 + (i / n) * 1.5 + Math.random() * 0.2).toFixed(2);
    return '<g class="ews-storm-bolt" style="animation-delay:' + delay + 's">' + lines.map(function (pts, j) {
      var p = ptsStr(pts), s = j ? 0.55 : 1;
      return '<polyline points="' + p + '" stroke="' + pal.dark + '" stroke-width="' + (10 * s) + '" stroke-opacity=".45"/>'
        + '<polyline points="' + p + '" stroke="' + pal.mid + '" stroke-width="' + (4.5 * s) + '"/>'
        + '<polyline points="' + p + '" stroke="' + pal.core + '" stroke-width="' + (1.6 * s) + '"/>';
    }).join('') + '</g>';
  }

  function storm(id) {
    try {
      var pal = STORM_PETS[id] || STORM_PETS.vi10;
      if (examActive() || !document.body) return;
      var olds = document.querySelectorAll('.ews-storm, .ews-fx');
      for (var o = 0; o < olds.length; o++) olds[o].remove();
      var w = window.innerWidth || 800, h = window.innerHeight || 600;
      var fx = document.createElement('div');
      fx.className = 'ews-storm' + (pal.giant ? ' ews-storm--su' : '');
      fx.setAttribute('aria-hidden', 'true');
      fx.style.setProperty('--sg', pal.glow);
      fx.style.setProperty('--sl', pal.light);
      var html = '<div class="ews-storm-glow"></div>';
      if (!REDUCED) {
        var n = w < 600 ? 7 : (pal.giant ? 12 : 9), bolts = '';
        for (var i = 0; i < n; i++) bolts += stormBolt(w, h, i, n, pal);
        if (pal.giant) html += '<div class="ews-storm-giant">' + svg(id) + '</div>';
        html += '<div class="ews-storm-flash"></div>'
          + '<svg class="ews-storm-svg" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" fill="none"'
          + ' stroke-linecap="round" stroke-linejoin="round">' + bolts + '</svg>';
      }
      fx.innerHTML = html;
      document.body.appendChild(fx);
      var ms = pal.giant ? STORM_GIANT_MS : STORM_MS;
      requestAnimationFrame(function () { fx.classList.add('is-in'); });
      setTimeout(function () { fx.classList.remove('is-in'); }, ms);
      setTimeout(function () { fx.remove(); }, ms + 600);
    } catch {}
  }

  /* ══════════════════════════════════════════════════════════════════
     ENTRANCES — every other pet gets its own ~3s full-screen arrival on
     each page its owner opens: a tinted edge glow + themed particles
     (Mèo Quýt rains tangerines, Shiba showers lì xì…). Same rules as the
     storm: click-through, skipped on exam pages, reduced motion = glow.
     Each group: t = emoji / c = CSS shape (pets.css .ews-fx-<c>),
     m = motion (pets.css .ews-fx-<m>), n = count, s = size px range,
     col = shape colour, f = CSS filter, y = vertical band for sweeps,
     r = max spin in degrees (default 320).
     ══════════════════════════════════════════════════════════════════ */
  var FX = {
    meo: { glow: '249,160,77', p: [
      { c: 'quyt', m: 'toss', n: 18, s: [28, 46] }, { c: 'quyt', m: 'land', n: 14, s: [24, 40] },
      { t: '🍃', m: 'fall', n: 7, s: [14, 22] }] },
    shiba: { glow: '232,67,59', p: [
      { t: '🧧', m: 'fall', n: 13, s: [26, 38] }, { t: '🪙', m: 'fall', n: 10, s: [18, 26] },
      { t: '✨', m: 'twinkle', n: 7, s: [16, 26] }] },
    cut: { glow: '147,197,253', p: [
      { t: '❄️', m: 'drift', n: 24, s: [14, 30] }, { c: 'ember', m: 'drift', n: 16, s: [4, 8], col: '#bfdbfe' }] },
    cao: { glow: '242,102,42', p: [
      { t: '🔥', m: 'rise', n: 16, s: [18, 34] }, { c: 'ember', m: 'rise', n: 16, s: [4, 8], col: '#fb923c' }] },
    rong: { glow: '53,194,151', p: [
      { t: '🔥', m: 'sweep', n: 12, s: [26, 46], y: [55, 92], r: 12 }, { c: 'ember', m: 'sweep', n: 14, s: [4, 8], col: '#fbbf24', y: [50, 95] },
      { t: '✨', m: 'twinkle', n: 6, s: [16, 24] }] },
    vi1: { glow: '216,176,122', p: [
      { t: '🍃', m: 'sweep', n: 16, s: [18, 30] }, { c: 'ember', m: 'sweep', n: 22, s: [3, 6], col: '#d8b07a' }] },
    vi2: { glow: '90,169,255', p: [
      { t: '🔥', m: 'rise', n: 16, s: [18, 32], f: 'hue-rotate(190deg) saturate(1.4)' },
      { c: 'ember', m: 'rise', n: 14, s: [4, 8], col: '#7dd3fc' }] },
    vi3: { glow: '94,190,210', p: [
      { c: 'bubble', m: 'rise', n: 22, s: [10, 34] }] },
    vi4: { glow: '199,90,58', p: [
      { t: '🍌', m: 'fall', n: 16, s: [22, 36] }, { t: '🍃', m: 'fall', n: 4, s: [14, 20] }] },
    vi5: { glow: '255,143,184', p: [
      { c: 'rainbow', m: 'rainbow', n: 1, s: [0, 0] }, { t: '🌸', m: 'drift', n: 16, s: [16, 28] },
      { t: '✨', m: 'twinkle', n: 10, s: [14, 24] }] },
    vi6: { glow: '134,190,230', p: [
      { c: 'drop', m: 'rain', n: 50, s: [22, 40] }, { t: '💧', m: 'land', n: 6, s: [16, 22], r: 0 }] },
    vi7: { glow: '123,214,100', p: [
      { c: 'ember', m: 'firefly', n: 26, s: [6, 10], col: '#a3e635' }, { t: '✨', m: 'twinkle', n: 6, s: [14, 22] }] },
    vi8: { glow: '154,134,196', p: [
      { c: 'splat', m: 'splat', n: 10, s: [44, 110], col: '#5b4a86' }, { c: 'bubble', m: 'rise', n: 10, s: [8, 20] }] },
    vi9: { glow: '247,197,72', p: [
      { c: 'orb', m: 'rise', n: 14, s: [10, 22], col: '#fbbf24' }, { t: '✨', m: 'twinkle', n: 14, s: [14, 26] }] },
    capy: { glow: '181,128,90', p: [
      { c: 'quyt', m: 'land', n: 12, s: [22, 36] }, { t: '💤', m: 'drift', n: 6, s: [16, 24] }, { t: '♨️', m: 'rise', n: 6, s: [18, 26] }] },
    axo: { glow: '255,150,180', p: [
      { c: 'bubble', m: 'rise', n: 18, s: [10, 28] }, { t: '💗', m: 'drift', n: 10, s: [14, 24] }] },
    panda: { glow: '201,86,43', p: [
      { t: '🍁', m: 'fall', n: 14, s: [18, 30] }, { t: '🎋', m: 'fall', n: 5, s: [18, 26] }] },
    duck: { glow: '255,212,59', p: [
      { c: 'bubble', m: 'rise', n: 14, s: [10, 24] }, { t: '🍀', m: 'fall', n: 10, s: [16, 26] }, { t: '🪙', m: 'fall', n: 6, s: [16, 22] }] },
    kimquy: { glow: '250,204,21', p: [
      { t: '🪙', m: 'fall', n: 14, s: [18, 28] }, { c: 'ember', m: 'rise', n: 16, s: [4, 8], col: '#fde047' }, { t: '✨', m: 'twinkle', n: 8, s: [14, 24] }] },
    giong: { glow: '249,115,22', p: [
      { t: '🔥', m: 'sweep', n: 14, s: [26, 46], y: [55, 92], r: 12 }, { c: 'ember', m: 'sweep', n: 16, s: [4, 8], col: '#fb923c', y: [50, 95] }] },
    phuong: { glow: '239,68,68', p: [
      { t: '🪶', m: 'drift', n: 12, s: [18, 30] }, { t: '🔥', m: 'rise', n: 12, s: [18, 32] }, { c: 'ember', m: 'rise', n: 14, s: [4, 8], col: '#fbbf24' }] },
    kylan: { glow: '245,158,11', p: [
      { t: '🧧', m: 'fall', n: 12, s: [24, 36] }, { t: '🎉', m: 'twinkle', n: 8, s: [16, 26] }, { t: '🪙', m: 'fall', n: 8, s: [16, 24] }] },
  };
  // Seconds each motion lasts [min, max]; particles start within 0–1.3s.
  var FX_DUR = { toss: [1.9, 2.6], land: [1.6, 2.2], fall: [1.3, 2], drift: [2.2, 3], rain: [0.55, 0.85], rise: [1.6, 2.4],
    sweep: [1.4, 2.2], twinkle: [0.9, 1.4], firefly: [2, 2.8], splat: [1.6, 2.2], rainbow: [3.2, 3.2] };
  var FX_TOP = { toss: 1, land: 1, fall: 1, drift: 1, rain: 1, rise: 1 }; // only x is random

  // Lulu's tangerine (playful.js tangerine()), drawn as a particle. The
  // gradient lives once in the effect layer (QUYT_DEFS) and every copy uses it.
  var QUYT_DEFS = '<svg width="0" height="0" style="position:absolute"><defs><radialGradient id="ews-quyt-g"'
    + ' cx=".35" cy=".35" r=".7"><stop offset="0" stop-color="#ffb35c"/><stop offset="1" stop-color="#ff6a13"/>'
    + '</radialGradient></defs></svg>';
  var QUYT = '<svg viewBox="43 3 34 34" width="100%" height="100%">'
    + '<circle cx="60" cy="24" r="12" fill="url(#ews-quyt-g)"/>'
    + '<ellipse cx="55.5" cy="19.5" rx="3.6" ry="2.2" fill="#fff" opacity=".45"/>'
    + '<path d="M60 13 L60 9" stroke="#5b8a2b" stroke-width="2.2" stroke-linecap="round"/>'
    + '<path d="M60 11 C64 4 72 5 74 8 C70 12 64 13 60 11 Z" fill="#5fb84a"/></svg>';

  function rnd(a, b) { return a + Math.random() * (b - a); }
  // A spot near the screen edges, so the page's middle stays readable.
  function edgeSpot() {
    var x = rnd(2, 95), y = rnd(10, 92);
    if (Math.random() < 0.5) x = Math.random() < 0.5 ? rnd(2, 16) : rnd(84, 95);
    else y = Math.random() < 0.5 ? rnd(10, 24) : rnd(78, 92);
    return [x, y];
  }

  function entrance(id) {
    try {
      var cfg = FX[id];
      if (!cfg || examActive() || !document.body) return;
      var olds = document.querySelectorAll('.ews-storm, .ews-fx');
      for (var o = 0; o < olds.length; o++) olds[o].remove();
      var small = (window.innerWidth || 800) < 600, end = 1.8;
      var html = '<div class="ews-fx-glow"></div>';
      if (!REDUCED) cfg.p.forEach(function (g) {
        var n = Math.max(1, Math.round(g.n * (small ? 0.6 : 1)));
        var dr = FX_DUR[g.m], spin = g.r == null ? 320 : g.r;
        for (var i = 0; i < n; i++) {
          var dur = rnd(dr[0], dr[1]);
          var delay = g.m === 'rainbow' ? 0 : g.m === 'rain' ? rnd(0, 2.2) : rnd(0, 1.3);
          end = Math.max(end, delay + dur);
          var st = '--s:' + rnd(g.s[0], g.s[1]).toFixed(0) + 'px;--dx:' + rnd(-60, 60).toFixed(0) + 'px;--dy:'
            + rnd(-50, 50).toFixed(0) + 'px;--r:' + rnd(-spin, spin).toFixed(0) + 'deg;animation-duration:'
            + dur.toFixed(2) + 's;animation-delay:' + delay.toFixed(2) + 's;';
          if (FX_TOP[g.m]) st += 'left:' + rnd(0, 97).toFixed(1) + '%;';
          // toss: thrown up from the bottom to a peak (--h), arcing sideways (--tx).
          if (g.m === 'toss') st += '--h:' + rnd(45, 92).toFixed(0) + 'vh;--tx:' + rnd(-28, 28).toFixed(0) + 'vw;';
          else if (g.m === 'sweep') { var y = g.y || [8, 92]; st += 'top:' + rnd(y[0], y[1]).toFixed(1) + '%;'; }
          else if (g.m === 'firefly') st += 'left:' + rnd(3, 95).toFixed(1) + '%;top:' + rnd(10, 92).toFixed(1) + '%;';
          else if (g.m !== 'rainbow') { var e = edgeSpot(); st += 'left:' + e[0].toFixed(1) + '%;top:' + e[1].toFixed(1) + '%;'; }
          if (g.col) st += '--c:' + g.col + ';';
          if (g.f) st += 'filter:' + g.f + ';';
          html += '<span class="ews-fx-p ews-fx-' + g.m + (g.c ? ' ews-fx-' + g.c : '') + '" style="' + st + '">'
            + (g.c === 'quyt' ? QUYT : g.t || '') + '</span>';
        }
        if (g.c === 'quyt' && html.indexOf('ews-quyt-g"') < 0) html = QUYT_DEFS + html;
      });
      var fx = document.createElement('div');
      fx.className = 'ews-fx ews-fx-' + id;
      fx.setAttribute('aria-hidden', 'true');
      fx.style.setProperty('--g', cfg.glow);
      fx.innerHTML = html;
      document.body.appendChild(fx);
      var ms = Math.min(4000, end * 1000);
      requestAnimationFrame(function () { fx.classList.add('is-in'); });
      setTimeout(function () { fx.classList.remove('is-in'); }, ms - 300);
      setTimeout(function () { fx.remove(); }, ms + 400);
    } catch {}
  }

  // Who walks, as one string — the wanted set (walkKey) against the pets on
  // screen (shownKey): rebuild only when they differ.
  function walkKey(id) {
    return [id || ''].concat(companions.filter(function (c) { return c.id !== id && ART[c.id]; })
      .map(function (c) { return c.id + ':' + (+c.lv || 1) + ':' + (c.acc || ''); })).join(',');
  }
  function shownKey() {
    if (!walker) return '';
    return [walker.id].concat(walkers.filter(function (w) { return !w.lead; })
      .map(function (w) { return w.id + ':' + w.look.lv + ':' + (w.look.acc || ''); })).join(',');
  }
  // Puts the leader `id` + companions out walking. quiet: no entrance (the
  // same pets coming back after a refresh).
  function show(id, quiet) {
    clearAll();
    if (!id || !ART[id]) return;
    if (lsGet(REST_KEY) === todayStr()) return;
    walker = new Walker(id, { lead: true, look: look, slot: 0 });
    companions.forEach(function (c, i) {
      if (c.id !== id && ART[c.id]) new Walker(c.id, { look: { acc: c.acc || '', lv: +c.lv || 1 }, slot: i + 1 });
    });
    if (quiet) return;
    if (STORM_PETS[id]) storm(id);
    else entrance(id);
  }
  // After GET /shop/pet: redraw only when who walks (or a level) changed.
  function reshow() {
    if (lsGet(REST_KEY) === todayStr()) return;
    if (walkKey(cachedId) === shownKey()) { if (walker) walker.syncGift(); return; }
    var sameLead = walker && walker.id === cachedId;
    show(cachedId, sameLead);
  }

  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var cachedId = '';
  function saveCache() { lsSet(CACHE_KEY, { id: cachedId, u: uid(), t: Date.now(), gift: giftState, day: todayStr(), acc: look.acc, lv: look.lv, treats: treats, ginseng: ginseng, walk: companions }); }

  // Fresh enough to skip GET /api/shop/pet? The gift status is per day, and
  // a "not studied yet" pet rechecks after STUDY_CACHE_MS.
  function cacheFresh(c) {
    var me = uid();
    if (!c || !me || c.u !== me || c.day !== todayStr() || !c.gift) return false;
    var age = Date.now() - c.t;
    return age < (c.gift === 'study' ? STUDY_CACHE_MS : CACHE_MS);
  }

  function fetchPet(then) {
    fetch(API + '/shop/pet', { headers: window.AuthService.authHeader() })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.success) return;
        cachedId = d.activePet || '';
        giftState = d.gift || 'none';
        var lvChanged = walker && walker.id === cachedId && ((+d.lv || 1) !== walker.look.lv || (d.acc || '') !== (walker.look.acc || ''));
        look = { acc: d.acc || '', lv: +d.lv || 1 };
        if (walker && walker.id === cachedId) walker.look = look;
        companions = (Array.isArray(d.walk) ? d.walk : []).filter(function (c) { return c && c.id && ART[c.id] && c.id !== cachedId; }).slice(0, 2);
        treats = Math.max(0, +d.treats || 0);
        ginseng = Math.max(0, +d.ginseng || 0);
        treatsAt = Date.now();
        saveCache();
        if (lvChanged && !walker.eating) walker.relook(look.lv, look.acc);
        // A companion that levelled up / got another 🎀 elsewhere (Kho đồ): new look in place.
        walkers.forEach(function (w) {
          var c = !w.lead && companions.filter(function (x) { return x.id === w.id; })[0];
          if (c && ((+c.lv || 1) !== w.look.lv || (c.acc || '') !== (w.look.acc || '')) && !w.eating) w.relook(+c.lv || 1, c.acc || '');
        });
        then(cachedId);
      })
      .catch(function () {});
  }

  function boot() {
    try {
      if (!window.AuthService || !window.AuthService.isLoggedIn || !window.AuthService.isLoggedIn()) return;
      var u = window.AuthService.getUser && window.AuthService.getUser();
      if (u && u.role && u.role !== 'student' && u.role !== 'teacher') return;
      // The React app changes page without a reload: a visit that starts on
      // an exam page still needs the pets later (examActive() hides them there).
      var inApp = /^\/app(\/|$)/.test(location.pathname);
      if (!inApp && EXAM_PAGES.test(location.pathname.split('/').pop())) return;
      var cached = lsGet(CACHE_KEY);
      if (cacheFresh(cached)) {
        cachedId = cached.id; giftState = cached.gift; look = { acc: cached.acc || '', lv: +cached.lv || 1 };
        treats = Math.max(0, +cached.treats || 0);
        ginseng = Math.max(0, +cached.ginseng || 0);
        companions = Array.isArray(cached.walk) ? cached.walk : [];
        show(cached.id);
        return;
      }
      fetchPet(show);
    } catch {}
  }

  window.Pets = {
    svg: svg,
    badge: badge,
    names: NAMES,
    // Susano colours ("r,g,b") for shop-feed.js's huyền thoại banner.
    theme: SU,
    // Thần thú Việt: { name, rgb, lrgb } for the same banner.
    than: (function () {
      var out = {};
      Object.keys(THAN_AURA).forEach(function (id) {
        var a = THAN_AURA[id], h = a[3].replace('#', '');
        out[id] = { name: NAMES[id], rgb: a[0], lrgb: [0, 2, 4].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }).join(',') };
      });
      return out;
    })(),
    // Called by the shop page right after the student picks/puts away a pet.
    // The pets walking with it come from the server right after.
    setActive: function (id) {
      cachedId = id || '';
      try { localStorage.removeItem(REST_KEY); } catch {}
      show(id, !!(walker && walker.id === id));
      // The 🎁 status comes with the pet — refresh it for the new one.
      try { fetchPet(reshow); } catch {}
    },
    // Kho đồ took a pet out for a walk / sent one home (PUT /shop/pet/walk)
    // or changed a 🎀: re-read who walks and redraw — no entrance unless the
    // leader changed. { wake: false } leaves resting pets asleep.
    refresh: function (o) {
      if (!o || o.wake !== false) try { localStorage.removeItem(REST_KEY); } catch {}
      try { fetchPet(reshow); } catch {}
    },
    // Kho đồ / shop changed the 🎀 phụ kiện or fed the pet up a level:
    // redraw the walker in place (no new entrance).
    setLook: function (o) {
      look = { acc: (o && o.acc) || '', lv: (o && +o.lv) || 1 };
      saveCache();
      if (walker && walker.flip && !walker.eating) { walker.look = look; walker.flip.innerHTML = svg(walker.id, '', look); walker.resize(); }
    },
    // The shop / Kho đồ knows how many 🍪 Bánh Thưởng the student has now
    // (bought or fed one there) — keeps the walker's "Thả bánh" in step.
    setTreats: function (n) {
      n = Math.max(0, +n || 0);
      if (n === treats) return;
      treats = n;
      treatsAt = Date.now();
      saveCache();
    },
    // Same for 🌿 Nhân Sâm Trăm Năm.
    setGinseng: function (n) {
      n = Math.max(0, +n || 0);
      if (n === ginseng) return;
      ginseng = n;
      treatsAt = Date.now();
      saveCache();
    },
    // Level look helpers for the shop/Kho đồ (tiers + names).
    tiers: LV_TIERS,
    // The shop / Kho đồ opened today's gift with their own button.
    giftOpened: function () {
      giftState = 'claimed';
      saveCache();
      if (walker) walker.syncGift();
    },
    // True after "💤 Cho nghỉ hôm nay" until midnight — the pet (and its
    // entrance) is hidden on this browser. Kho đồ / shop show it with a
    // "Gọi dậy" button, which calls setActive(activePet) to bring it back.
    isResting: function () { return lsGet(REST_KEY) === todayStr(); },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
