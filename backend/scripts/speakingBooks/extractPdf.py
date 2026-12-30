# Reads one "IELTS Speaking Quyển N" Student's Book PDF into structured JSON:
#   py backend/scripts/speakingBooks/extractPdf.py speaking/<book>.pdf out.json
# → [{k:'h1'|'h2'|'h3'|'p'|'box'|'table', page, pageEnd?, ...}] in reading order
#   (page = the number printed at the foot; pageEnd = where a cut box/table ends).
#   text keeps **bold**; a box carries its title, tone and its own blocks
#   (paragraphs / tables); a box or table cut by a page break is joined again.
import json
import re
import sys
from multiprocessing import Pool

import pymupdf

BAR = {  # colour of a box's title bar → tone
    (16, 48, 94): 'navy', (184, 134, 11): 'gold', (45, 110, 219): 'blue', (30, 122, 74): 'green',
}


def rgb(c):
    return tuple(round(v * 255) for v in c) if c else None


def lum(c):
    return (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) if c else 255


def tone(c):
    r, g, b = c
    if r > 150 and g > 100 and b < 90:
        return 'gold'
    if r > 150 and g < 90:
        return 'red'
    if g > r and g > b:
        return 'green'
    if b > 150:
        return 'blue'
    if r > g and b > g:
        return 'purple'
    return 'navy'


def spans_of(page):
    out = []
    for b in page.get_text('dict', flags=pymupdf.TEXT_PRESERVE_WHITESPACE)['blocks']:
        if b['type'] != 0:
            continue
        for l in b['lines']:
            if abs(l['dir'][1]) > 0.01:  # the slanted watermark
                continue
            for s in l['spans']:
                if not s['text'] or s['size'] > 40:
                    continue
                x0, y0, x1, y1 = s['bbox']
                if y1 < 44 or y0 > page.rect.height - 45:
                    continue
                out.append({'t': s['text'], 'x0': x0, 'x1': x1, 'y': s['origin'][1], 'sz': round(s['size'], 1),
                            'b': 'Bold' in s['font'] and 'DejaVu' not in s['font'], 'i': 'Italic' in s['font'], 'c': '%06x' % s['color']})
    return out


def lines_of(spans):
    spans = sorted(spans, key=lambda s: (s['y'], s['x0']))
    rows = []
    for s in spans:
        if rows and abs(rows[-1]['y'] - s['y']) < 4:
            rows[-1]['s'].append(s)
        else:
            rows.append({'y': s['y'], 's': [s]})
    for r in rows:
        r['s'].sort(key=lambda s: s['x0'])
        r['x0'] = r['s'][0]['x0']
        ink = [s for s in r['s'] if s['t'].strip()]
        r['ink'] = bool(ink)
        if ink:
            r['x0'] = ink[0]['x0']
            r['x1'] = max(s['x1'] for s in ink)
            r['sz'] = max(s['sz'] for s in ink)
            r['c'] = ink[0]['c']
            r['b'] = all(s['b'] for s in ink)
            r['i'] = all(s['i'] for s in ink)
    return [r for r in rows if r['ink']]


def rich(spans):
    out = ''
    px = None
    for s in spans:
        t = s['t']
        if px is not None and s['x0'] - px > 1.5 and out and not out.endswith(' ') and not t.startswith(' '):
            out += ' '
        px = s['x1']
        if s['b'] and t.strip():
            lead = t[:len(t) - len(t.lstrip())]
            tail = t[len(t.rstrip()):]
            out += lead + '**' + t.strip() + '**' + tail
        else:
            out += t
    return out


def tidy(t):
    t = t.replace('\u00a0', ' ').replace('\ufe0f', '')
    t = re.sub(r'\*\*(\s*)\*\*', r'\1', t)
    t = re.sub(r'[ \t]+', ' ', t)
    return t.strip()


def paras(lines, right):
    """Wrapped lines → paragraphs. A line is a wrap of the one above when the
    next word would not have fitted there."""
    out = []
    prev = None
    for l in lines:
        txt = rich(l['s'])
        plain = ''.join(s['t'] for s in l['s']).strip()
        first = re.split(r'\s', plain)[0]
        w = (l['x1'] - l['x0']) / max(1, len(plain)) * len(first)
        join = False
        if prev is not None and l['y'] - prev['y'] < prev['sz'] * 1.62 and abs(l['sz'] - prev['sz']) < 1:
            join = prev['x1'] + w + 9 > right and not re.match(r'^([•☐✔✘✗·]|\d+\.\s|→)', plain)
            if prev['x1'] + w + 3 > right + 2 and re.match(r'^(·|→)', plain):
                join = True
        if '____' in plain and prev is not None and re.fullmatch(r'[_\s.]+', plain):
            prev = l
            continue
        if join:
            out[-1]['t'] += ' ' + txt
            out[-1]['i'] = out[-1]['i'] and l['i']
        else:
            out.append({'t': txt, 'i': l['i'], 'c': l['c'], 'sz': l['sz'], 'b': l['b'], 'y': l['y']})
        prev = l
    for p in out:
        p['t'] = tidy(p['t'])
    return [p for p in out if p['t'].replace('*', '').strip()]


def inside(s, r, pad=2):
    return r[0] - pad <= (s['x0'] + min(s['x1'], s['x0'] + 6)) / 2 <= r[2] + pad and r[1] - pad <= s['y'] - 3 <= r[3] + pad


def content(spans, tables, rect):
    """Paragraphs and tables of a region, top to bottom."""
    mine = [t for t in tables if t['r'][1] >= rect[1] - 3 and t['r'][3] <= rect[3] + 3 and t['r'][0] >= rect[0] - 3]
    free = [s for s in spans if not any(inside(s, t['r'], 1) for t in mine)]
    items = [('p', p['y'], p) for p in paras(lines_of(free), rect[2])]
    items += [('t', t['r'][1], t) for t in mine]
    items.sort(key=lambda x: x[1])
    out = []
    for k, _, v in items:
        if k == 'p':
            d = {'k': 'p', 't': v['t']}
            if v['i']:
                d['i'] = 1
            if v['c'] not in ('1a1a1a', '000000', '0', '5d5f63', '6b7280'):
                d['c'] = v['c']
            d['sz'] = v['sz']
            if v['b']:
                d['b'] = 1
            out.append(d)
        else:
            out.append({'k': 'table', 'head': v['head'], 'rows': v['rows']})
    return out


def table_data(page, spans):
    out = []
    for t in page.find_tables(vertical_strategy='lines_strict', horizontal_strategy='lines_strict').tables:
        if t.col_count < 2:
            continue
        rows = []
        for r in t.rows:
            cells = []
            for c in r.cells:
                if not c:
                    cells.append('')
                    continue
                ps = paras(lines_of([s for s in spans if inside(s, c, 0)]), c[2] - 5)
                cells.append('\n'.join(p['t'] for p in ps))
            rows.append(cells)
        if not any(any(c for c in r) for r in rows):
            continue
        # header row = bold cells on a tinted fill
        first = [c for c in rows[0] if c]
        head = bool(first) and all(re.fullmatch(r'\*\*[\s\S]+\*\*', c) for c in first)
        out.append({'r': tuple(t.bbox), 'head': head, 'rows': rows})
    return out


def page_items(arg):
    path, nums = arg
    doc = pymupdf.open(path)
    out = []
    for num in nums:
        page = doc[num]
        spans = spans_of(page)
        draws = []
        seen = set()
        for d in page.get_drawings():
            f = rgb(d.get('fill'))
            r = d['rect']
            key = (f, round(r.x0), round(r.y0), round(r.x1), round(r.y1))
            if 'f' in d['type'] and f and r.width > 380 and r.height > 12 and key not in seen:
                seen.add(key)
                draws.append((f, r))
        bars = [(f, r) for f, r in draws if lum(f) < 175 and r.height < 45]
        bodies = [(f, r) for f, r in draws if lum(f) >= 175 and r.width > 440]
        tables = table_data(page, spans)
        boxes = []
        usedb = set()
        for f, r in sorted(bars, key=lambda x: x[1].y0):
            title = ' '.join(tidy(''.join(s['t'] for s in l['s'])) for l in lines_of([s for s in spans if inside(s, tuple(r), 0)]))
            body = next((i for i, (_, b) in enumerate(bodies) if abs(b.y0 - r.y1) < 4 and i not in usedb), None)
            rect = tuple(r)
            if body is not None:
                usedb.add(body)
                rect = (r.x0, r.y0, r.x1, bodies[body][1].y1)
            boxes.append({'title': title, 'tone': tone(f), 'r': rect, 'top': r.y1})
        for i, (_, b) in enumerate(bodies):
            if i not in usedb:
                boxes.append({'title': None, 'tone': None, 'r': tuple(b), 'top': b.y0})
        # a one-cell table = the outline of a box: not a table
        tables = [t for t in tables if not any(abs(t['r'][1] - b['r'][1]) < 4 and abs(t['r'][3] - b['r'][3]) < 4 and t['r'][0] < b['r'][0] + 4 and len(t['rows'][0]) < 2 for b in boxes)]
        items = []
        rest = spans
        for b in boxes:
            ins = [s for s in rest if inside(s, b['r'], 1)]
            taken = {id(s) for s in ins}
            rest = [s for s in rest if id(s) not in taken]
            bodysp = [s for s in ins if s['y'] - 3 > b['top']]
            inner = [t for t in tables if t['r'][1] >= b['top'] - 3 and t['r'][3] <= b['r'][3] + 3]
            tables = [t for t in tables if not any(t is u for u in inner)]
            items.append((b['r'][1], {'k': 'box', 'title': b['title'], 'tone': b['tone'], 'blocks': content(bodysp, inner, (b['r'][0], b['top'], b['r'][2] - 10, b['r'][3]))}))
        for t in tables:
            rest = [s for s in rest if not inside(s, t['r'], 1)]
            items.append((t['r'][1], {'k': 'table', 'head': t['head'], 'rows': t['rows']}))
        for p in paras(lines_of(rest), page.rect.width - 54):
            sz = p['sz']
            k = 'h1' if sz >= 16 else 'h2' if sz >= 12.8 else 'h3' if (p['b'] and sz >= 10.9 and p['c'] not in ('1a1a1a', '000000')) else 'p'
            d = {'k': k, 't': p['t'].replace('**', '') if k != 'p' else p['t']}
            if k == 'p':
                if p['i']:
                    d['i'] = 1
                if p['c'] not in ('1a1a1a', '000000'):
                    d['c'] = p['c']
                if p['b']:
                    d['b'] = 1
            items.append((p['y'] - 8, d))
        items.sort(key=lambda x: x[0])
        out.append((num, [d for _, d in items]))
    return out


def run(path):
    total = len(pymupdf.open(path))
    parts = [(path, list(range(i, min(i + 6, total)))) for i in range(0, total, 6)]
    with Pool(3) as pool:
        pages = sorted((x for part in pool.map(page_items, parts, 1) for x in part), key=lambda x: x[0])
    blocks = []
    for num, items in pages:
        # "Ghi chú": a page filled up with empty lines to write on
        items = [d for d in items if not (d['k'] == 'h3' and d['t'].strip() == 'Ghi chú')]
        for n, d in enumerate(items):
            d['page'] = num + 1
            last = blocks[-1] if blocks else None
            if last and (n == 0 or (d['k'] == 'box' and d['title'] is None)):
                if d['k'] == 'box' and last['k'] == 'box' and (d['title'] is None or d['title'] == last['title']):
                    a, b = last['blocks'], d['blocks']
                    if a and b and a[-1]['k'] == 'table' and b[0]['k'] == 'table' and len(a[-1]['rows'][0]) == len(b[0]['rows'][0]):
                        a[-1]['rows'] += b[0]['rows'][1 if b[0]['rows'][0] == a[-1]['rows'][0] else 0:]
                        b = b[1:]
                    last['blocks'] = a + b
                    last['pageEnd'] = num + 1
                    continue
                if d['k'] == 'table' and last['k'] == 'table' and len(d['rows'][0]) == len(last['rows'][0]):
                    same = d['rows'][0] == last['rows'][0]
                    if same or not d['head']:
                        last['rows'] += d['rows'][1 if same else 0:]
                        last['pageEnd'] = num + 1
                        continue
            blocks.append(d)
    return blocks


if __name__ == '__main__':
    data = run(sys.argv[1])
    with open(sys.argv[2], 'w', encoding='utf8') as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
    print(len(data), 'blocks')
