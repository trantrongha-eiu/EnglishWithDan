# The printed page of everything in a Student's Book: every text line of the PDF
# in reading order → [[page, text, bold], …], for build.js (bookPages) to find
# its headings in. Page = the number printed at the foot, which in these books
# is also the PDF page. The contents pages and the running header/footer are
# left out. Needs PyMuPDF.
#
#   python backend/scripts/writingBooks/pdfPages.py <book.pdf> <out.json>
import json
import re
import sys

import pymupdf

src, dst = sys.argv[1:3]
doc = pymupdf.open(src)
out = {'pages': doc.page_count, 'toc': [], 'lines': []}
for i, page in enumerate(doc):
    n = i + 1
    h = page.rect.height
    lines = []
    foot = ''
    for b in page.get_text('dict')['blocks']:
        for ln in b.get('lines', []):
            t = ''.join(s['text'] for s in ln['spans']).strip()
            if not t:
                continue
            y = ln['bbox'][1]
            if y > h - 60:
                foot += ' ' + t
            elif y > 45:
                bold = any(re.search('bold|black', s['font'], re.I) for s in ln['spans'] if s['text'].strip())
                lines.append((round(y), round(ln['bbox'][0]), t, bold))
    if n == 1:
        continue
    if not re.search(r'\b%d\b' % n, foot):
        sys.exit(f'{src}: trang PDF {n} in số trang "{foot.strip()}"')
    if any(re.search(r'\.{8,}\s*\d*$', x[2]) and re.search(r'\.{8,}\s*\d+$', x[2]) for x in lines):
        out['toc'] += [x[2] for x in lines]
        continue
    out['lines'] += [[n, x[2], x[3]] for x in sorted(lines, key=lambda x: (x[0], x[1]))]
with open(dst, 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False)
