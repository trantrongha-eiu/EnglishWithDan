// /app/speaking-1|2|3 — IELTS Speaking, one course per printed book
// (Student's Book Quyển 1 · 2 · 3). speakingBookOverride(n) → the makeOverride
// for speakingCourse(): recorder + AI bands come from ./speaking.js, the lesson
// layout (panels, numbered steps, "Lưu từ vào sổ") is the Mindset one. Each
// course wears its book's cover, colour and printed page numbers.
//
// A lesson, top to bottom:
//   objectives · 📘 theory cards · book model answers ("Nâng band")
//   steps grouped by stage — the letter in the exercise code (SP1-L03-V1)
//   suggested answers (kind 'sample') · homework cards (src 'homework')
//   "Lưu từ vào sổ"
import { renderTheory } from './engine';
import { vocabSaver } from './vocabSave';

const BOOKS = {
  // times = seconds per answer the book asks for in Part 1 · 2 · 3 (TIMES in
  // backend/scripts/speakingBooks/build.js), shown on the recorder's length bar
  1: { band: '4 → 5', color: 'pf-hero-sky', goal: 'Trả lời đủ ý, nói đủ 4 phần', times: { 1: [15, 25], 2: [75, 90], 3: [25, 35] } },
  2: { band: '5 → 6', color: 'pf-hero-pink', goal: 'Nói sâu hơn, dài hơn', times: { 1: [20, 30], 2: [100, 120], 3: [35, 50] } },
  3: { band: '6 → 7+', color: 'pf-hero-purple', goal: 'Nói tự nhiên, giấu khung', times: { 1: [20, 30], 2: [100, 120], 3: [45, 75] } },
};
const STAGES = {
  V: { icon: 'fa-spell-check', name: 'Từ vựng' },
  N: { icon: 'fa-comments', name: 'Ngôn ngữ để nói' },
  G: { icon: 'fa-puzzle-piece', name: 'Ngữ pháp' },
  P: { icon: 'fa-volume-high', name: 'Phát âm' },
  D: { icon: 'fa-scale-balanced', name: 'Part 3 — Thảo luận' },
  S: { icon: 'fa-microphone', name: 'Nói — AI chấm' },
};
const stageOf = (ex) => {
  const m = /-([A-Z])\d+$/.exec(ex.code || '');
  return m && STAGES[m[1]] ? m[1] : 'N';
};

// The printed book's own cover (rendered from page 1 of the PDF)
const coverOf = (k) => ({ src: '/img/books/speaking-' + k + '.webp', thumb: '/img/books/speaking-' + k + '-sm.webp', alt: "Bìa sách IELTS Speaking Student's Book " + k });

function bookSwitcher(current) {
  return '<nav class="sk-books sb-books" aria-label="Chọn quyển">' + Object.keys(BOOKS).map((k) => {
    const b = BOOKS[k];
    const on = k === current;
    return '<a class="sk-book sk-b' + k + (on ? ' is-on' : '') + '" href="/app/speaking-' + k + '"' + (on ? ' aria-current="page"' : '') + '>' +
      '<img class="wb-cover" src="' + coverOf(k).thumb + '" alt="" width="160" height="226" decoding="async"><span class="sk-book-b"><b>Quyển ' + k + ' · Band ' + b.band + '</b><span>' + b.goal + '</span></span></a>';
  }).join('') + '</nav>';
}

// Numbered steps; a heading each time the stage changes
function lessonList(l, cards, exercises) {
  if (!exercises.length) return '';
  let last = '';
  const speak = exercises.filter((ex) => ex.type === 'speaking_response').length;
  return '<div class="ms-flow-h"><i class="fas fa-list-ol"></i> Các bước của buổi học — làm lần lượt từ trên xuống' +
    (speak ? '<span>' + speak + ' bài nói AI chấm</span>' : '') + '</div>' +
    exercises.map((ex, i) => {
      const k = stageOf(ex);
      const head = k === last ? '' : '<div class="sk-stage sk-' + k + '"><i class="fas ' + STAGES[k].icon + '"></i> ' + STAGES[k].name + '</div>';
      last = k;
      return head + '<div class="ms-step"><span class="ms-step-n">' + (i + 1) + '</span>' + cards[i] + '</div>';
    }).join('');
}

export function speakingBookOverride(n) {
  const N = BOOKS[n] ? String(n) : '1';
  const book = BOOKS[N];
  const COURSE = 'SPEAKING-' + N;
  const PAGE = '/app/speaking-' + N;
  let E = null;
  const vocab = vocabSaver(() => E);

  return (base) => ({
    courseCode: COURSE,
    overviewPath: '/wt1/overview?course=' + COURSE,
    pagePath: PAGE,
    cleanPath: new RegExp('^' + PAGE + '/([^/?#]+)$'),
    dictionaryKey: 'speaking-' + N,
    exerciseTools: true,
    title: '🎤 IELTS Speaking — Quyển ' + N,
    heroTitle: 'IELTS Speaking <span class="pf-tag">Quyển ' + N + '</span>',
    heroColor: book.color,
    heroClass: 't1-hero',
    cover: coverOf(N),
    speakTimes: book.times,
    heroStatsExtra: '<span>Band ' + book.band + '</span>',
    paywallTitle: 'Khoá Speaking Quyển ' + N + ' chỉ dành cho Premium',
    paywallBlurb: '16 buổi theo Student\'s Book Quyển ' + N + ' (Band ' + book.band + '): từ vựng, ngữ pháp, phát âm, Part 1 · 2 · 3 và bài nói được AI chấm theo 4 tiêu chí.',
    premiumBlurb: 'Trọn bộ 16 buổi Quyển ' + N + ' (Band ' + book.band + '), bài nói được AI chấm',
    heroFallback: 'Khoá Speaking theo Student\'s Book Quyển ' + N + ', Band ' + book.band + '.',
    moduleClass: (m, mi) => 'acc' + ((mi % 5) + 1) + ' ms-u' + (/-P4$/.test(m.code || '') ? ' ms-u-exam' : ''),
    moduleProgress: true,
    ui: {},
    overviewExtra: () => bookSwitcher(N),
    lessonExtra: (l) => base.renderBookModels(l, { kinds: ['model', 'upgrade'] }),
    lessonList,
    lessonFooter: (l) =>
      base.renderBookModels(l, {
        kinds: ['sample'],
        head: '🔑 Câu trả lời gợi ý',
        sub: 'Chỉ mở sau khi đã tự nói. Đây chỉ là MẪU: thay bằng chuyện thật của em.',
      }) +
      renderTheory((l.theory || []).filter((t) => t.src === 'homework'), { head: '🏠 Sau buổi học — tự kiểm tra và bài tập về nhà', closed: true }) +
      vocab.render(l),
    setup(engine) {
      E = engine;
      document.addEventListener('click', vocab.onClick);
      base.setup(engine);
    },
    teardown(engine) {
      document.removeEventListener('click', vocab.onClick);
      base.teardown(engine);
    },
  });
}
