// "📒 Lưu từ vào sổ trên web" — a lesson's word list (vocabSave) saved into the
// student's own vocabulary book in one click, or copied for "Nhập hàng loạt".
// Shared by the Mindset courses (mindset.js) and the Speaking books
// (speakingBook.js): vocabSaver(getEngine) → { render(lesson), onClick }.
export function vocabSaver(getEngine) {
  var API = (window.AuthService && window.AuthService.API) || 'https://englishwithdan.onrender.com/api';

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function openLesson() { var E = getEngine(); return E && E.state.lesson; }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
  async function api(path, opts) {
    opts = opts || {};
    var token = window.AuthService && window.AuthService.getToken();
    var headers = Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {});
    var res = await fetch(API + path, Object.assign({}, opts, { headers: headers }));
    var body = null;
    try { body = await res.json(); } catch { /* empty body */ }
    if (!res.ok) { var err = new Error((body && body.message) || ('HTTP ' + res.status)); err.body = body; throw err; }
    return body;
  }

  // The 5 default books by slot (backend utils/defaultVocabBooks.js) — the
  // printed books say "Sổ N", the site names them by skill since 2026-12-03
  var SLOT_NAMES = { 1: 'Sổ Reading', 2: 'Sổ Listening', 3: 'Sổ Writing', 4: 'Sổ Speaking', 5: 'Sổ Tổng hợp' };
  function slotName(n) { return SLOT_NAMES[n] ? SLOT_NAMES[n] + ' (Sổ ' + n + ')' : 'Sổ ' + n; }

  function vocabLines(v) {
    return (v.words || []).map(function (w) { return w.word + ': ' + (w.meaning || ''); }).join('\n');
  }

  function renderVocabSave(l) {
    var v = l.vocabSave;
    if (!v || !v.words || !v.words.length) return '';
    var n = v.slot;
    var name = slotName(n);
    // the student picks the book (2026-12-03) — the lesson's slot is only
    // pre-selected as a suggestion; the list is filled after render
    setTimeout(fillBookSelects, 0);
    return '<div class="ms-vocab" data-slot="' + n + '">' +
      '<h3>📒 Lưu từ vào sổ trên web</h3>' +
      (v.title ? '<div class="ms-vocab-sub">' + esc(v.title) + '</div>' : '') +
      '<ol>' +
        '<li>Chọn sổ muốn lưu (gợi ý: ' + name + ') rồi bấm <b>“Lưu ' + v.words.length + ' từ”</b> bên dưới — hoặc vào <a href="/app/dashboard">Dashboard → Sổ từ vựng</a>, mở sổ đó, chọn “Nhập hàng loạt” và dán danh sách (mỗi dòng “từ: nghĩa”). Hệ thống tự thêm ví dụ và phát âm.</li>' +
        '<li>Luyện chế độ <b>Mixed</b> đến khi đúng từ <b>70%</b> trở lên.</li>' +
        '<li>Những ngày sau mở ô <b>“Cần ôn lại”</b> ở trang chủ để ôn đúng lúc sắp quên.</li>' +
      '</ol>' +
      '<div class="ms-vocab-actions">' +
        '<label class="ms-vocab-pick">Lưu vào <select class="ms-vocab-book" aria-label="Chọn sổ để lưu"><option value="">' + esc(SLOT_NAMES[n] || 'Sổ ' + n) + ' (gợi ý)</option></select></label>' +
        '<button class="t1-btn is-primary ms-vocab-save" data-slot="' + n + '"><i class="fas fa-bookmark"></i> Lưu ' + v.words.length + ' từ</button>' +
        '<button class="t1-btn ms-vocab-copy"><i class="fas fa-copy"></i> Sao chép danh sách</button>' +
        '<span class="ms-vocab-msg" aria-live="polite"></span>' +
      '</div>' +
      vocabList(v) +
    '</div>';
  }

  // Word list: a long one (a whole Sổ page — 30–60 words) is folded so the
  // lesson does not end in a screen-long column on a phone.
  var VOCAB_FOLD = 12;
  function vocabList(v) {
    var words = v.words || [];
    var list = '<div class="ms-vocab-list">' + words.map(function (w) {
      return '<div class="ms-vw"><b>' + esc(w.word) + '</b>: ' + esc(w.meaning || '') +
        (w.example ? '<div class="ms-vw-ex">' + esc(w.example) + '</div>' : '') + '</div>';
    }).join('') + '</div>';
    if (words.length <= VOCAB_FOLD) return '<div class="ms-vocab-cap">Danh sách để dán (mỗi dòng “từ: nghĩa”):</div>' + list;
    return '<details class="ms-vocab-fold"><summary>📋 Xem danh sách ' + words.length + ' từ (nghĩa + câu ví dụ)</summary>' + list + '</details>';
  }

  // Own books for the picker: IELTS 6+ / 7+ (levelBook) are read-only
  var MAX_BOOKS = 10;
  var NEW_BOOK = '__new__';
  var _books = null;
  async function loadBooks(force) {
    if (_books && !force) return _books;
    var res = await api('/vocabbook');
    var list = Array.isArray(res) ? res : (res && (res.books || res.data)) || [];
    _books = list.filter(function (b) { return !b.levelBook; });
    return _books;
  }
  function slotBook(list, slot) {
    return list.find(function (b) { return b.defaultSlot === slot; }) ||
      list.find(function (b) { var nm = String(b.name || '').trim(); return nm === 'Sổ ' + slot || nm === SLOT_NAMES[slot]; });
  }
  async function fillBookSelects(force) {
    var sels = document.querySelectorAll('.ms-vocab-book');
    if (!sels.length || !(window.AuthService && window.AuthService.getToken())) return;
    var list;
    try { list = await loadBooks(force); } catch { return; }
    var own = list.filter(function (b) { return !b.classBook; }).length;
    sels.forEach(function (sel) {
      var box = sel.closest('.ms-vocab');
      var slot = box ? Number(box.getAttribute('data-slot')) : 0;
      var keep = sel.value && sel.value !== NEW_BOOK ? sel.value : '';
      var hint = slotBook(list, slot);
      sel.innerHTML = list.map(function (b) {
        return '<option value="' + esc(b._id) + '">' + esc((b.emoji || '📘') + ' ' + b.name) +
          (hint && b._id === hint._id ? ' (gợi ý)' : '') + ' · ' + (b.totalWords || 0) + ' từ</option>';
      }).join('') + (own < MAX_BOOKS ? '<option value="' + NEW_BOOK + '">➕ Tạo sổ mới…</option>' : '');
      var pick = keep && list.some(function (b) { return b._id === keep; }) ? keep : (hint ? hint._id : (list[0] && list[0]._id));
      if (pick) sel.value = pick;
    });
  }
  async function createBook() {
    var name = window.prompt('Tên sổ mới:', '');
    name = name && name.trim();
    if (!name) return null;
    var r = await api('/vocabbook', { method: 'POST', body: JSON.stringify({ name: name, emoji: '📘', color: '#3d8bff' }) });
    if (!r || !r.book) throw new Error((r && r.message) || 'Không tạo được sổ');
    return r.book;
  }

  async function saveVocab(btn) {
    var l = openLesson();
    var v = l && l.vocabSave;
    if (!v) return;
    if (!(window.AuthService && window.AuthService.getToken())) { toast('Đăng nhập để lưu từ vào sổ', 'error'); return; }
    var box = btn.closest('.ms-vocab');
    var msg = box && box.querySelector('.ms-vocab-msg');
    btn.disabled = true;
    try {
      var sel = box && box.querySelector('.ms-vocab-book');
      var list = await loadBooks();
      var choice = sel ? sel.value : '';
      var book = choice === NEW_BOOK ? await createBook()
        : choice ? list.find(function (b) { return b._id === choice; }) : slotBook(list, v.slot);
      if (!book) {
        if (choice === NEW_BOOK) return;
        throw new Error('Chọn sổ để lưu');
      }
      var words = (v.words || []).map(function (w) { return { word: w.word, meaning: w.meaning || '', example: w.example || '' }; });
      var r = await api('/vocabbook/' + book._id + '/words/bulk', { method: 'POST', body: JSON.stringify({ words: words }) });
      var text = (r && r.message) || 'Đã lưu';
      if (msg) msg.innerHTML = '✅ ' + esc(text) + ' · <a href="/app/dashboard/book/' + esc(book._id) + '">Mở ' + esc(book.name) + ' để luyện Mixed →</a>';
      toast(text + ' vào ' + book.name, 'success');
      await fillBookSelects(true);
      if (sel) sel.value = book._id;
    } catch (e) {
      var m = (e && e.body && e.body.message) || (e && e.message) || 'Lỗi lưu từ';
      if (msg) msg.textContent = '⚠️ ' + m;
      toast(m, 'error');
    } finally { btn.disabled = false; }
  }

  function copyVocab(btn) {
    var l = openLesson();
    if (!l || !l.vocabSave) return;
    var text = vocabLines(l.vocabSave);
    var box = btn.closest('.ms-vocab');
    var msg = box && box.querySelector('.ms-vocab-msg');
    function done() { if (msg) msg.textContent = '📋 Đã sao chép ' + l.vocabSave.words.length + ' dòng — dán vào “Nhập hàng loạt” của sổ bạn chọn'; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch { /* noop */ }
    ta.remove();
  }

  function onClick(ev) {
    var s = ev.target.closest('.ms-vocab-save');
    if (s) { ev.preventDefault(); saveVocab(s); return; }
    var c = ev.target.closest('.ms-vocab-copy');
    if (c) { ev.preventDefault(); copyVocab(c); }
  }

  return { render: renderVocabSave, onClick: onClick };
}
