// /app/writing-1|2|3 — IELTS Writing, one course per printed book
// (Quyển 1 · 2 · 3). writingBookOverride(n) → the makeOverride for
// speakingCourse(), same layout as the Speaking books / Mindset.
//
// A lesson, top to bottom:
//   objectives · 📘 theory cards
//   steps grouped by the book's parts (letter in the exercise code: WR1-L03-P2)
//     — a FULL ESSAY is a step too: a card that opens its prompt on the normal
//       "Đề lẻ" writing screen (/app/writing?taskType=&taskId=), and comes back
//       here (&returnTo=…&after=<task id>) with the step that follows it
//   sample essay (kind 'sample') — only once the lesson's essay is handed in
//   homework cards (src 'homework') · "Lưu từ vào sổ"
import { renderTheory, pageTag, hReplace } from './engine';
import { vocabSaver } from './vocabSave';

const BOOKS = {
  1: { band: '4 → 5', color: 'pf-hero-orange', goal: 'Câu đúng, đoạn đủ ý' },
  2: { band: '5 → 6', color: 'pf-hero-teal', goal: 'Đủ dạng đề, viết trọn bài' },
  3: { band: '6 → 7+', color: 'pf-hero-blue', goal: 'Phát triển ý sâu, câu Band 7' },
};
const STAGES = {
  W: { icon: 'fa-fire', name: 'Khởi động' },
  N: { icon: 'fa-lightbulb', name: 'Bài mới' },
  P: { icon: 'fa-pen-ruler', name: 'Luyện tập trên lớp' },
  H: { icon: 'fa-house', name: 'Bài tập về nhà' },
  T: { icon: 'fa-clipboard-check', name: 'Bài kiểm tra' },
  V: { icon: 'fa-spell-check', name: 'Từ vựng theo chủ đề' },
};
const PASS = 70; // % of the minimum words, coursePracticeService

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const rich = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');

const tasksOf = (l) => ((l && l.practiceLinks) || []).filter((p) => p.kind === 'writing' && p.url);
const taskId = (p) => (/[?&]taskId=([a-f0-9]{24})/i.exec((p && p.url) || '') || [])[1] || '';
const handedIn = (p) => !!(p.result && p.result.percent >= PASS);
const stageOf = (f) => {
  const k = f.task ? f.task.stage : (/-([A-Z])\d+$/.exec(f.ex.code || '') || [])[1];
  return STAGES[k] ? k : 'P';
};

// The lesson in book order: [{ ex, i } | { task }] — a task sits after `step` exercises
function flowOf(l, exercises) {
  const n = exercises.length;
  const at = {};
  tasksOf(l).forEach((p) => {
    const st = typeof p.step === 'number' ? Math.max(0, Math.min(p.step, n)) : n;
    (at[st] = at[st] || []).push(p);
  });
  const out = [];
  for (let i = 0; i <= n; i++) {
    (at[i] || []).forEach((task) => out.push({ task }));
    if (i < n) out.push({ ex: exercises[i], i });
  }
  return out;
}

// The printed book's own cover (rendered from page 1 of the PDF)
const coverOf = (k) => ({ src: '/img/books/writing-' + k + '.webp', thumb: '/img/books/writing-' + k + '-sm.webp', alt: "Bìa sách IELTS Writing Student's Book " + k });

function bookSwitcher(current) {
  return '<nav class="sk-books wb-books" aria-label="Chọn quyển">' + Object.keys(BOOKS).map((k) => {
    const b = BOOKS[k];
    const on = k === current;
    return '<a class="sk-book sk-b' + k + (on ? ' is-on' : '') + '" href="/app/writing-' + k + '" data-book="WRITING-' + k + '"' + (on ? ' aria-current="page"' : '') + '>' +
      '<img class="wb-cover" src="' + coverOf(k).thumb + '" alt="" width="160" height="226" decoding="async"><span class="sk-book-b"><b>Quyển ' + k + '<i> · </i><em>Band ' + b.band + '</em></b><span>' + b.goal + '</span></span></a>';
  }).join('') + '</nav>';
}

export function writingBookOverride(n) {
  const N = BOOKS[n] ? String(n) : '1';
  const book = BOOKS[N];
  const COURSE = 'WRITING-' + N;
  const PAGE = '/app/writing-' + N;
  let E = null;
  const vocab = vocabSaver(() => E);
  const warm = (e) => {
    const a = e.target.closest && e.target.closest('.wb-books a[data-book]');
    if (a && E && E.warmCourse) E.warmCourse(a.dataset.book);
  };
  // ?after=<task id> on arrival (read now — the engine rewrites the URL)
  let pendingAfter = new URLSearchParams(window.location.search).get('after');

  const taskUrl = (l, p) => p.url + '&returnTo=' +
    encodeURIComponent(PAGE + '?lesson=' + encodeURIComponent(l.code) + '&after=' + taskId(p));

  function taskCard(l, p, isNext) {
    const r = p.result;
    const ok = handedIn(p);
    const t = p.taskType === 1 ? 1 : 2;
    let badge = '';
    if (r && r.viaGroup) badge = '<span class="ms-task-res is-ok"><i class="fas fa-check-circle"></i> Đã viết câu còn lại — không cần viết câu này</span>';
    else if (r) {
      badge = '<span class="ms-task-res ' + (ok ? 'is-ok' : 'is-low') + '" title="Bài dài nhất bạn đã nộp">' +
        (ok ? '<i class="fas fa-check-circle"></i> Đã nộp · ' : '<i class="fas fa-redo"></i> Bài quá ngắn · ') + r.correct + '/' + r.total + ' từ</span>';
    }
    return '<div class="wb-task' + (ok ? ' is-done' : isNext ? ' is-next' : '') + '" data-ref="' + esc(taskId(p)) + '">' +
      '<div class="wb-task-k"><i class="fas ' + (t === 1 ? 'fa-chart-column' : 'fa-pen-nib') + '"></i> Viết trọn bài · Task ' + t + (p.minutes ? ' · ' + p.minutes + ' phút' : '') +
        (p.group ? '<span>chọn 1 trong 2 câu</span>' : '') + pageTag(p) + '</div>' +
      '<b class="wb-task-t">' + esc(p.title) + '</b>' +
      '<p class="wb-task-q">' + esc(p.question) + (p.questionVi ? '<span class="vi">' + esc(p.questionVi) + '</span>' : '') + '</p>' +
      (p.note ? '<p class="wb-task-n">' + rich(p.note) + '</p>' : '') +
      ((p.plan || []).length ? '<details class="wb-task-plan"><summary>📝 Dàn ý và gợi ý trong sách</summary><ul>' + p.plan.map((x) => '<li>' + rich(x) + '</li>').join('') + '</ul></details>' : '') +
      '<div class="wb-task-f">' + badge +
        '<a class="wb-task-go" href="' + esc(taskUrl(l, p)) + '"><i class="fas fa-pen"></i> ' + (r && !r.viaGroup ? 'Viết lại từ đầu' : 'Viết bài') + ' <i class="fas fa-arrow-right"></i></a></div>' +
    '</div>';
  }

  // Numbered steps; a heading each time the book's part changes
  function lessonList(l, cards, exercises) {
    const flow = flowOf(l, exercises || []);
    if (!flow.length) return '';
    const essays = new Set(tasksOf(l).map((p, i) => p.group || i)).size;
    // the first step still to do (the engine only knows about exercises)
    const next = flow.findIndex((f) => (f.task ? !handedIn(f.task) : !(E && E.exDone(f.ex))));
    const card = (i, k) => (k === next ? cards[i] : cards[i].replace(' is-next"', '"'));
    let last = '';
    return '<div class="ms-flow-h"><i class="fas fa-list-ol"></i><b>Các bước của buổi học</b><small>làm lần lượt từ trên xuống</small>' +
      (essays ? '<span>' + essays + ' bài viết trọn</span>' : '') + '</div>' +
      flow.map((f, k) => {
        const s = stageOf(f);
        const head = s === last ? '' : '<div class="sk-stage sk-' + s + '"><i class="fas ' + STAGES[s].icon + '"></i> ' + STAGES[s].name + '</div>';
        last = s;
        return head + '<div class="ms-step"><span class="ms-step-n">' + (k + 1) + '</span>' + (f.task ? taskCard(l, f.task, k === next) : card(f.i, k)) + '</div>';
      }).join('');
  }

  // The step after flow index k; the other question of a "choose one" pair is skipped
  function stepAfter(flow, k) {
    const g = flow[k].task && flow[k].task.group;
    let j = k + 1;
    while (g && flow[j] && flow[j].task && flow[j].task.group === g) j++;
    return flow[j] || null;
  }
  const taskStep = (l, p) => ({ label: 'Tiếp theo: viết trọn bài Task ' + (p.taskType === 1 ? 1 : 2), href: taskUrl(l, p) });
  function nextStep(l, exIdx, exercises) {
    const flow = flowOf(l, exercises);
    const nx = stepAfter(flow, flow.findIndex((f) => f.ex && f.i === exIdx));
    if (!nx || !nx.task) return null;
    // two questions to choose from → the lesson page, where both cards are
    return nx.task.group ? { label: 'Tiếp theo: chọn đề viết bài', href: PAGE + '?lesson=' + encodeURIComponent(l.code) } : taskStep(l, nx.task);
  }
  // "Bắt đầu" / "Làm tiếp": the first step not done yet; null = an exercise (engine opens it)
  function lessonStart(l, exercises) {
    for (const f of flowOf(l, exercises)) {
      if (f.task) { if (!handedIn(f.task)) return { href: taskUrl(l, f.task) }; } else if (!E || !E.exDone(f.ex)) return null;
    }
    return null;
  }
  // Back from the writing screen: open the exercise that follows the essay
  // (another essay next → stay on the lesson page, its card is there)
  function continueAfter(engine) {
    const st = engine.state;
    if (!pendingAfter || st.view !== 'lesson' || !st.lesson) return;
    const ref = pendingAfter;
    pendingAfter = null;
    const flow = flowOf(st.lesson, st.exercises || []);
    const k = flow.findIndex((f) => f.task && taskId(f.task) === ref);
    const nx = k >= 0 && handedIn(flow[k].task) ? stepAfter(flow, k) : null;
    if (!nx || !nx.ex) return;
    st.view = 'exercise';
    st.exIdx = nx.i;
    st.itemIdx = 0;
    hReplace({ view: 'exercise', lesson: st.lesson.code, ex: nx.ex.code }, '',
      PAGE + '?lesson=' + encodeURIComponent(st.lesson.code) + '&ex=' + encodeURIComponent(nx.ex.code));
  }

  // The book's sample essay of this lesson: hidden until the essay is handed in
  function sampleEssay(base, l) {
    if (!(l.bookModels || []).length) return '';
    const mine = tasksOf(l).find((p) => p.taskType === 2 && p.stage === 'P');
    if (mine && !handedIn(mine)) {
      return '<div class="wb-locked"><i class="fas fa-lock"></i> Bài mẫu trong sách sẽ hiện ở đây sau khi bạn nộp bài viết của buổi này.</div>';
    }
    return base.renderBookModels(l, {
      kinds: ['sample'], head: '🔑 Bài mẫu trong sách',
      sub: 'So với bài của bạn: ý nào rõ hơn, câu nào nối tốt hơn? Không chép lại nguyên văn.',
    });
  }

  return (base) => ({
    courseCode: COURSE,
    overviewPath: '/wt1/overview?course=' + COURSE,
    pagePath: PAGE,
    cleanPath: new RegExp('^' + PAGE + '/([^/?#]+)$'),
    dictionaryKey: 'writing-' + N,
    exerciseTools: true,
    bookFlow: true,
    unitWord: 'phần',
    title: '✍️ IELTS Writing — Quyển ' + N,
    heroTitle: 'IELTS Writing <span class="pf-tag">Quyển ' + N + '</span>',
    heroColor: book.color,
    heroClass: 't1-hero',
    cover: coverOf(N),
    heroStatsExtra: '<span>Band ' + book.band + '</span>',
    paywallTitle: 'Khoá Writing Quyển ' + N + ' chỉ dành cho Premium',
    paywallBlurb: '16 buổi theo sách Quyển ' + N + ' (Band ' + book.band + '): buổi lẻ học Task 1, buổi chẵn học Task 2, viết trọn bài trên màn hình làm bài thật.',
    premiumBlurb: 'Trọn bộ 16 buổi Quyển ' + N + ' (Band ' + book.band + '), cả Task 1 và Task 2',
    heroFallback: 'Khoá Writing theo sách Quyển ' + N + ', Band ' + book.band + '.',
    moduleClass: (m, mi) => 'acc' + ((mi % 5) + 1) + ' ms-u' + (/-M5$/.test(m.code || '') ? ' ms-u-exam' : ''),
    moduleProgress: true,
    ui: {},
    overviewExtra: () => bookSwitcher(N),
    lessonExtra: null,
    lessonList,
    lessonSteps: (l, exercises) => flowOf(l, exercises || []).map((f) => (f.task
      ? { task: { title: f.task.title, href: taskUrl(l, f.task), kind: 'writing', done: handedIn(f.task) } }
      : { i: f.i })),
    pageBreak: (l, i, exercises) => tasksOf(l).some((p) => Math.min(p.step == null ? exercises.length : p.step, exercises.length) === i),
    nextStep,
    lessonStart,
    lessonDoneNext: (l, exercises) => (exercises.length ? nextStep(l, exercises.length - 1, exercises) : null),
    onBeforeRender(engine) {
      continueAfter(engine);
      base.onBeforeRender(engine);
    },
    lessonFooter: (l) => sampleEssay(base, l) +
      renderTheory((l.theory || []).filter((t) => t.src === 'homework'), { head: '🏠 Tự kiểm tra và bài tập về nhà', closed: true }) +
      vocab.render(l),
    setup(engine) {
      E = engine;
      document.addEventListener('click', vocab.onClick);
      engine.app.addEventListener('pointerover', warm);
      engine.app.addEventListener('focusin', warm);
      base.setup(engine);
    },
    teardown(engine) {
      document.removeEventListener('click', vocab.onClick);
      engine.app.removeEventListener('pointerover', warm);
      engine.app.removeEventListener('focusin', warm);
      base.teardown(engine);
    },
  });
}
