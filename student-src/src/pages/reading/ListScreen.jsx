// Reading list screen: Full đề / Bài lẻ / Reading Tips — React port of the
// list half of reading-v2.js (same markup + CSS classes as reading.html).
// Starting a test or passage hands over to engine.js.
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { coverPriority, previewUsable } from '../../utils/cardLists';
import * as E from './engine';
import { useReadingStore } from './store';
import { readingLists, RD_PRACTICE_CATEGORIES, RD_PRACTICE_PAGE_SIZE } from './boot';
import Pagination from './Pagination';
import { takeQType } from '../../utils/qtypeDeepLink';
import { searchList, hitIn } from '../../utils/listSearch';
import SearchNote from '../../components/SearchNote';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hasPremium = () => !!window.AuthService?.hasPremiumAccess?.();

/* ═══ Full đề ═══════════════════════════════════════════════════════ */
const RD_PAGE_SIZE = 8; // 4-column grid → exactly 2 full rows per page (matches Listening)
const readSeries = () => { try { return sessionStorage.getItem('rd-series') || ''; } catch { return ''; } };
const saveSeries = (k) => { try { sessionStorage.setItem('rd-series', k || ''); } catch { /* private mode */ } };

function filterTests(tests, { filter, search, series }) {
  const SN = window.SeriesNav;
  const q = search.trim();
  const byStatus = tests.filter((t) => {
    if (SN && !SN.match(t, series)) return false;
    const done = !!t.lastAttempt;
    return filter === 'all' || (filter === 'done' ? done : !done);
  });
  // SearchMatch: accent/punctuation-insensitive, any word order, typos,
  // best match first. A passage title ("Wegener") finds its test too.
  if (q) return searchList(byStatus, q, (t) => [t.name, t.seriesName, ...(t.passageTitles || [])]);
  // Random-passage tests (isFixed:false) first; stable within each group.
  return { items: [...byStatus].sort((a, b) => ((a.isFixed === b.isFixed) ? 0 : (a.isFixed ? 1 : -1))), mode: 'exact' };
}

// Searching: the passage that made this test match (when its name didn't)
function passageHit(t, q) {
  if (!q || hitIn([t.name, t.seriesName], q)) return '';
  return (t.passageTitles || []).find((pt) => hitIn(pt, q)) || '';
}

function TestCard({ t, starting, q }) {
  const done = !!t.lastAttempt;
  const la = t.lastAttempt;
  const band = la?.bandScore?.toFixed(1) || '';
  const locked = !hasPremium();
  const testNo = window.TestCardArt ? window.TestCardArt.label(t) : esc(t.name);
  const lastDate = la?.endTime ? new Date(la.endTime).toLocaleDateString('vi-VN') : '';
  const syn = window.SynonymPrompt ? window.SynonymPrompt.btnHtml('rd-test', t._id) : '';
  const busy = starting === String(t._id);
  const actCls = `tid-act${busy ? ' is-loading' : ''}`;
  const hit = passageHit(t, q);
  return (
    <div className={`test-card tid-card tid-c${(t.testNumber || 1) % 4}`} id={`tcard-${t._id}`} data-done={String(done)} data-name={(t.name || '').toLowerCase()} title={t.name || ''}>
      <div className="tid-card-top">
        <span className="tid-brand">english | with | dan</span>
        {syn && <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: syn }} />}
        <i className="fas fa-book-open tid-skill-ic" />
      </div>
      {done && <div className="test-done-tick">✓</div>}
      <div className="tid-card-title" dangerouslySetInnerHTML={{ __html: testNo }} />
      {hit && <div className="tid-search-hit" style={{ fontSize: 12, opacity: 0.85, margin: '-2px 0 6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={hit}><i className="fas fa-book-open" /> {hit}</div>}
      <div className="tid-card-stats">
        <span><i className={`fas ${t.isFixed ? 'fa-list-ol' : 'fa-shuffle'}`} /> {t.isFixed ? '40 câu · 60 phút' : 'Câu hỏi ngẫu nhiên'}</span>
        {done && <><span className="tid-sep" /><span><i className="far fa-circle-check" /> Band {band} · {la.correctCount ?? ''}/{la.totalQuestions ?? ''}</span></>}
      </div>
      {la && la.reviewStatus === 'pending' && (
        <div className="review-status-badge pending" onClick={() => E.loadReviewByTest(t._id)}>🟠 Chờ Review — {la.reviewMistakeCount} câu</div>
      )}
      {la && la.reviewStatus && la.reviewStatus !== 'none' && la.reviewStatus !== 'pending' && (
        <div className="review-status-badge completed" onClick={() => E.loadReviewByTest(t._id)}>🔵 Đã Review</div>
      )}
      <div className="tid-card-actions">
        {locked ? (
          <button className="tid-act tid-act-wide" onClick={() => E.goToStartTest(t._id, t.name)}><span className="tid-act-ic"><i className="fas fa-lock" /></span>Upgrade gói<i className="fas fa-chevron-right" /></button>
        ) : (
          <>
            <button className={actCls} disabled={busy} onClick={() => E.goToStartTest(t._id, t.name, 'practice')}><span className="tid-act-ic"><i className="fas fa-pen" /></span>Luyện tập<i className="fas fa-chevron-right" /></button>
            <button className={actCls} disabled={busy} onClick={() => E.goToStartTest(t._id, t.name, 'simulation')}><span className="tid-act-ic"><i className="far fa-clock" /></span>Thi thật<i className="fas fa-chevron-right" /></button>
          </>
        )}
      </div>
      {done && (
        <button className="tid-review-link" onClick={() => E.loadReviewByTest(t._id)}><i className="fas fa-search" /> Xem lại kết quả{lastDate ? ` · ${lastDate}` : ''}</button>
      )}
    </div>
  );
}

function TestGroups({ tests, starting, q }) {
  if (!tests.length) {
    return <div className="loading-spinner">{q ? <>Không tìm thấy đề nào khớp với &quot;<strong>{q}</strong>&quot; — thử tên bài đọc, hoặc &quot;vol 3 test 2&quot;, &quot;quýt 18 test 4&quot;</> : 'Chưa có bộ đề nào'}</div>;
  }
  // Grouped by seriesName, like the admin panel organizes tests
  const groups = [];
  const byName = {};
  tests.forEach((t) => {
    const g = t.seriesName || 'Đề lẻ';
    if (!byName[g]) { byName[g] = []; groups.push(g); }
    byName[g].push(t);
  });
  return groups.map((g) => {
    const arr = byName[g];
    const done = arr.filter((t) => t.lastAttempt).length;
    return (
      <div className="test-group" key={g}>
        <div className="test-group-title">
          {g} <span className="test-group-progress">{done}/{arr.length} đã làm</span>
          <div className="progress-bar-mini"><div className="progress-bar-mini-fill" style={{ width: `${Math.round(done / arr.length * 100)}%` }} /></div>
        </div>
        <div className="test-grid">
          {arr.map((t) => <TestCard key={t._id} t={t} starting={starting} q={q} />)}
        </div>
      </div>
    );
  });
}

const skCard = (i) => (
  <div className="test-card-skeleton" key={i}>
    <div className="sk-cover sk-shimmer" />
    <div className="sk-body">
      <div className="sk-line sk-title sk-shimmer" />
      <div className="sk-line sk-meta sk-shimmer" />
      <div className="sk-line sk-btn sk-shimmer" />
    </div>
  </div>
);

/* ═══ Bài lẻ ════════════════════════════════════════════════════════ */
const TYPE_LABEL = {
  'true-false-ng': 'True / False / Not Given', 'yes-no-ng': 'Yes / No / Not Given',
  'multiple-choice': 'Multiple Choice', 'fill-blank': 'Gap Filling',
  'sentence-completion': 'Sentence Completion', 'matching-headings': 'Matching Headings',
  'matching-info': 'Matching Information', 'matching-options': 'Matching Features',
  map: 'Map / Diagram', table: 'Table Completion', 'note-form': 'Note Completion',
  'bullet-list': 'Bullet List', 'summary-completion': 'Summary Completion',
  'sentence-endings': 'Sentence Endings',
};
const CAT_CLS = { passage1: 'p1', passage2: 'p2', passage3: 'p3' };
const CAT_NUM = { passage1: '1', passage2: '2', passage3: '3' };
const CAT_NAME = { passage1: 'P1', passage2: 'P2', passage3: 'P3' };

function PassageCard({ p, category, doneInfo, loadingId, index, searching }) {
  const isActual = category === 'actual-test';
  const cls = isActual ? 'at' : (CAT_CLS[category] || 'p1');
  const pNum = isActual ? null : (CAT_NUM[category] || '1');
  const qtypes = (p.qtypes?.length && window.QTypeFilter
    ? window.QTypeFilter.labelsOf(p)
    : [...new Set((p.questionGroups || []).flatMap((g) => g.questions?.map((q) => TYPE_LABEL[q.type] || TYPE_LABEL[g.groupType] || g.groupType) || []))]
  ).slice(0, 3);
  const qCount = p.questionCount || 0;
  const catCls = CAT_CLS[p.category] || 'p1';
  const catName = CAT_NAME[p.category] || '';
  // Cambridge passages: "Quýt 15" badge (was "Cam N" before 2026-11-26)
  const camBook = (/^(?:Quýt|Cam) \d+/.exec(p.source || '') || [''])[0];
  const donePct = doneInfo?.lastTotal ? Math.round(doneInfo.lastScore / doneInfo.lastTotal * 100) : 0;
  const premium = hasPremium();
  const loading = loadingId === String(p._id);
  const dim = loadingId && !loading;
  const btnCls = `practice-card-btn ${isActual ? catCls : cls}${!premium ? ' btn-upgrade-lock' : (doneInfo ? ' redo' : '')}`;
  const [imgOk, setImgOk] = useState(true);
  const syn = window.SynonymPrompt ? window.SynonymPrompt.btnHtml('rd-passage', p._id, 'cover') : '';
  const open = () => E.startPractice(p._id, category);
  return (
    <div className="practice-card" data-pid={p._id} data-done={doneInfo ? '1' : undefined} onClick={open}
      style={loadingId ? { opacity: dim ? 0.5 : 1, pointerEvents: 'none' } : undefined}>
      <div className={`practice-card-cover${p.thumbnail && imgOk ? ' has-img' : ''}`}>
        <div className="practice-cover-logo"><span>D</span>aniel</div>
        {p.thumbnail && imgOk && <img className="practice-cover-img" src={p.thumbnail} alt="" {...coverPriority(index)} onError={() => setImgOk(false)} />}
        {isActual ? (
          <div style={{ position: 'absolute', bottom: 8, left: 8, display: 'flex', gap: 4, alignItems: 'center' }}>
            <span className="practice-card-cat-badge at" style={{ position: 'static' }}>{camBook || 'Actual'}</span>
            <span className={`practice-card-cat-badge ${catCls}`} style={{ position: 'static', fontSize: 9, padding: '2px 6px' }}>{catName}</span>
          </div>
        ) : (
          <span className={`practice-card-cat-badge ${cls}`}>Passage {pNum}</span>
        )}
        {doneInfo && <span className="practice-done-ribbon">✓ {doneInfo.count}x · {donePct}%</span>}
        <button className="pc-share-btn" onClick={(e) => { e.stopPropagation(); E.copyRdPracticeLink(p._id, category); }} title="Sao chép link bài này"><i className="fas fa-link" /></button>
        {syn && <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: syn }} />}
      </div>
      <div className="practice-card-body">
        {/* searching: which Full đề it is from, when it has no source of its own */}
        {(p.source || (searching && p.testNames?.length > 0)) && <div className="practice-card-src">{p.source || p.testNames.join(' · ')}</div>}
        <div className="practice-card-title">{p.title}</div>
        <div className="practice-card-qtypes">{qtypes.map((t, i) => <span key={t}>{i > 0 && <br />}· {t}</span>)}</div>
        <button className={btnCls} disabled={loading} onClick={(e) => { e.stopPropagation(); open(); }}>
          {loading ? <><i className="fas fa-spinner fa-spin" /> Đang tải...</>
            : !premium ? <><i className="fas fa-lock" style={{ fontSize: 11, marginRight: 4 }} /> Upgrade gói</>
              : doneInfo ? `↺ Làm lại · ${qCount} câu` : `▶ Làm bài · ${qCount} câu`}
        </button>
      </div>
    </div>
  );
}

const practiceSkeleton = (
  <div className="practice-card-grid">
    {[0, 1, 2, 3].map((i) => (
      <div className="practice-card practice-card-sk" key={i}>
        <div className="practice-card-cover" />
        <div className="practice-card-body">
          <div className="sk-line sk-shimmer" style={{ height: 13, width: '90%', marginBottom: 6, borderRadius: 4 }} />
          <div className="sk-line sk-shimmer" style={{ height: 13, width: '65%', marginBottom: 10, borderRadius: 4 }} />
          <div className="sk-line sk-shimmer" style={{ height: 28, borderRadius: 7 }} />
        </div>
      </div>
    ))}
  </div>
);

const emptyBox = (icon, msg) => (
  <div style={{ textAlign: 'center', padding: '40px 16px', color: '#9ca3af' }}>
    <div style={{ fontSize: 32, marginBottom: 10 }}>{icon}</div>
    <div style={{ fontSize: 14 }}>{msg}</div>
  </div>
);

// "Dạng câu hỏi" checkboxes (js/shared/qtype-filter.js): one per mounted
// #rd-qtype-filter, kept across Bài lẻ tabs. Lives outside React (it owns
// its own DOM); onChange calls whichever picker rendered last.
let _qtf = null;            // { el, f }
let _qtfOnChange = null;
const qtf = () => (_qtf && _qtf.el.isConnected ? _qtf.f : null);

function PracticePicker({ category, visit, search, status, page, setPage, loadingId, resume, onDoneCount }) {
  // Kept per tab for the session; page 1 may come first ('preview')
  const current = readingLists.useList(category, visit);
  const cache = readingLists.full;
  // typing stays smooth: ~700 cards are matched after the key is drawn
  const q = useDeferredValue(search).trim();
  const [global, setGlobal] = useState({ q: '', ready: false });
  const [, bump] = useState(0);

  // Search runs across every category (fetched once each)
  useEffect(() => {
    if (!q) return undefined;
    let alive = true;
    readingLists.loadAll(RD_PRACTICE_CATEGORIES).then(() => { if (alive) setGlobal({ q, ready: true }); });
    return () => { alive = false; };
  }, [q]);

  // Done count label (whole tab, not the search)
  const doneCount = current.status === 'ok' && current.items.length
    ? `${current.items.filter((p) => current.doneMap[p._id?.toString()]).length}/${current.items.length} đã làm` : '';
  useEffect(() => { onDoneCount(doneCount); }, [doneCount, onDoneCount]);

  useEffect(() => {
    _qtfOnChange = () => { setPage(1); bump((n) => n + 1); };
    if (!qtf() && window.QTypeFilter) {
      const el = document.getElementById('rd-qtype-filter');
      if (el) {
        const initial = takeQType('reading');
        _qtf = { el, f: window.QTypeFilter.create({ mount: el, module: 'reading', initial, onChange: () => _qtfOnChange?.() }) };
        if (initial) _qtfOnChange?.(); // re-render with the pre-ticked box applied
      }
    }
  });

  const searching = !!q;
  // Only the tab's first cards so far: they stand in on page 1 when nothing filters them
  const preview = previewUsable(current, { page, status, search: q, typeFiltered: !!qtf()?.hasSelection() });
  const waiting = current.status === 'loading' || (current.status === 'preview' && !preview);
  let all = []; let doneMap = {}; let mixed = category === 'all';
  if (searching && global.ready && global.q === q) {
    const merged = new Map();
    RD_PRACTICE_CATEGORIES.forEach((c) => (cache[c]?.items || []).forEach((p) => {
      const id = p._id?.toString();
      const ex = merged.get(id);
      if (!ex || (c === 'actual-test' && !ex.__isActual)) merged.set(id, { ...p, __isActual: c === 'actual-test' });
    }));
    all = [...merged.values()];
    doneMap = Object.assign({}, ...RD_PRACTICE_CATEGORIES.map((c) => cache[c]?.doneMap || {}));
    mixed = true;
  } else if (current.status === 'ok' || preview) {
    all = current.items; doneMap = current.doneMap;
  }

  const byStatus = all.filter((p) => {
    const isDone = !!doneMap[p._id?.toString()];
    return status === 'all' || (status === 'done' && isDone) || (status === 'new' && !isDone);
  });
  // SearchMatch: title first, then source / the Full đề it is in ("vol 6
  // test 2") / its passage + "Đề thật" labels; typos and near matches too.
  const label = { passage1: 'passage 1', passage2: 'passage 2', passage3: 'passage 3' };
  const text = (p) => [p.title, p.source || '', ...(p.testNames || []), label[p.category] || '',
    (p.__isActual || p.isActualTest) ? 'actual test de that' : ''];
  const beforeType = searchList(byStatus, q, text).items;
  const found = searchList(byStatus.filter((p) => !qtf() || qtf().matches(p)), q, text);
  const filtered = found.items;

  // (not from page 1 alone: the counts are the whole tab's)
  useEffect(() => { if (!preview) qtf()?.setCounts(beforeType); });

  let body;
  if (searching && !(global.ready && global.q === q) && current.status !== 'ok') {
    body = <div style={{ textAlign: 'center', padding: '40px 16px', color: '#9ca3af' }}><i className="fas fa-spinner fa-spin" style={{ fontSize: 24 }} /><div style={{ fontSize: 14, marginTop: 10 }}>Đang tìm trong toàn bộ đề...</div></div>;
  } else if (waiting && !searching) {
    body = practiceSkeleton;
  } else if (current.status === 'error' && !searching) {
    body = (
      <div style={{ textAlign: 'center', padding: '40px 0' }}>
        <div className="rd-list-error">Lỗi tải danh sách bài đọc</div>
        <button onClick={() => E.loadPracticePassages(category)} className="rd-retry-btn">↺ Thử lại</button>
      </div>
    );
  } else if (!all.length) {
    body = (
      <div className="rd-empty-list">
        <div style={{ fontSize: 32, marginBottom: 10 }}>📭</div>
        <div style={{ fontWeight: 600, marginBottom: 4 }}>Chưa có bài đọc nào</div>
        <div style={{ fontSize: 13 }}>Category này chưa có passage được thêm vào</div>
      </div>
    );
  } else if (!filtered.length) {
    const byType = !q && qtf()?.hasSelection();
    body = emptyBox(q ? '🔍' : byType ? '🗂️' : (status === 'done' ? '✅' : '🆕'),
      q ? <>Không tìm thấy bài nào khớp với &quot;<strong>{q}</strong>&quot;</>
        : byType ? 'Không có bài nào thuộc dạng câu hỏi đã chọn trong mục này'
          : status === 'done' ? 'Chưa làm bài nào trong mục này' : 'Đã làm tất cả bài trong mục này rồi!');
  } else {
    const start = (page - 1) * RD_PRACTICE_PAGE_SIZE;
    body = (
      <div className="practice-card-grid">
        {filtered.slice(start, start + RD_PRACTICE_PAGE_SIZE).map((p, i) => {
          // Mixed lists (search, 'all' tab) label each card with its own passage
          const cat = mixed ? ((p.__isActual || p.isActualTest) ? 'actual-test' : p.category) : category;
          return <PassageCard key={p._id} p={p} category={cat} doneInfo={doneMap[p._id?.toString()]} loadingId={loadingId} index={i} searching={searching} />;
        })}
      </div>
    );
    if (searching) body = <><SearchNote mode={found.mode} q={q} />{body}</>;
  }
  const showPager = filtered.length > 0 && !(waiting && !searching);
  // Page 1 alone still counts the whole tab's pages
  const total = preview ? current.total : filtered.length;

  const goPage = (n) => {
    const pages = Math.ceil(total / RD_PRACTICE_PAGE_SIZE) || 1;
    if (n < 1 || n > pages) return;
    setPage(n);
    document.getElementById('practice-passage-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const tab = (cat, label, extra) => (
    <button className={`plele-tab${category === cat ? ' plele-active' : ''}`} data-category={cat} onClick={() => E.loadPracticePassages(cat)}>
      {label}{extra}
    </button>
  );
  return (
    <>
      {resume && <PracticeResumeBanner data={resume} />}
      <div className="plele-layout">
        <aside className="plele-sidebar">
          <div className="plele-cat-tabs">
            {tab('all', <><span className="plele-badge all"><i className="fas fa-layer-group" /></span> Tất cả Passage</>)}
            {tab('passage1', <><span className="plele-badge p1">P1</span> Passage 1</>, <span className="plele-range">câu 1–13</span>)}
            {tab('passage2', <><span className="plele-badge p2">P2</span> Passage 2</>, <span className="plele-range">câu 14–26</span>)}
            {tab('passage3', <><span className="plele-badge p3">P3</span> Passage 3</>, <span className="plele-range">câu 27–40</span>)}
            {tab('actual-test', <><span className="plele-badge at">AT</span> Đề thật</>)}
          </div>
          <QTypeMount />
        </aside>
        <div className="plele-content">
          <div id="practice-passage-list">{body}</div>
          <div id="rd-practice-pagination">
            {showPager && <Pagination total={total} page={page} pageSize={RD_PRACTICE_PAGE_SIZE} unit="bài" onGo={goPage} />}
          </div>
        </div>
      </div>
    </>
  );
}

// js/shared/qtype-filter.js owns this box's contents
const QTypeMount = memo(() => <div id="rd-qtype-filter" />, () => true);

function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'vừa xong';
  if (s < 3600) return `${Math.floor(s / 60)} phút trước`;
  return `${Math.floor(s / 3600)} giờ trước`;
}

function PracticeResumeBanner({ data }) {
  const answered = Object.keys(data.answers || {}).length;
  return (
    <div id="practice-resume-banner" className="rd-resume-banner" style={{ display: 'flex' }}>
      <span style={{ flex: 1, minWidth: 180 }}>
        📖 Bài dở dang: <strong>{data.title || 'Không tên'}</strong>
        {' '}— đã trả lời <strong>{answered}</strong> câu{' '}
        <span className="rd-resume-time-ago">({timeAgo(data.savedAt)})</span>
      </span>
      <button onClick={E.resumePractice} className="rd-resume-continue-btn">Tiếp tục</button>
      <button onClick={E.dismissPracticeResume} className="rd-resume-dismiss-btn">Bỏ qua</button>
    </div>
  );
}

/* ═══ Mandatory review banner ═══════════════════════════════════════ */
const BANNER_STYLE_BLOCKED = 'background:#fef3c7;border:1px solid #f59e0b;border-radius:12px;padding:14px 18px;margin-bottom:16px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:13.5px;color:#92400e';
const BANNER_STYLE = 'background:#f8f9fb;border:1px solid #e5e7eb;border-radius:12px;padding:14px 18px;margin-bottom:16px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:13.5px;color:#374151';

// Same markup as the old page; ReviewPendingList (js/shared/review-required-popup.js)
// fills + wires its list, so the box is filled by hand.
function PendingBanner({ pending }) {
  const ref = useRef(null);
  const { count, blocked, items, first } = pending;
  useEffect(() => {
    const el = ref.current;
    if (!el || !count) return;
    el.style.cssText = blocked ? BANNER_STYLE_BLOCKED : BANNER_STYLE;
    el.innerHTML = (blocked
      ? `<span>🔒 Bạn có ${count} bài đang chờ Review — hoàn thành ít nhất 1 bài để mở khóa bài Reading mới.</span>`
      : `<span>🟡 Bạn có ${count} bài đang chờ Review — review khi rảnh để tránh lặp lại lỗi cũ.</span>`)
      + '<span style="display:flex;gap:8px;align-items:center">'
      + '<button class="btn-primary" style="padding:8px 16px" data-act="oldest">Review bài cũ nhất</button>'
      + (blocked ? '<button style="padding:8px 12px;background:none;border:1px solid currentColor;border-radius:8px;color:inherit;font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit" data-act="bypass">Nhập mã mở khoá</button>' : '')
      + '</span>'
      + (window.ReviewPendingList ? window.ReviewPendingList.html(items) : '');
    el.querySelector('[data-act="oldest"]').addEventListener('click', () => E.goToPendingReview(first));
    el.querySelector('[data-act="bypass"]')?.addEventListener('click', () => window.showReviewBypassPrompt && window.showReviewBypassPrompt());
    if (window.ReviewPendingList) window.ReviewPendingList.wire(el, items, (it) => E.goToPendingReview(it || first));
  }, [count, blocked, items, first]);
  if (!count) return null;
  return <div id="review-required-banner" ref={ref} />;
}

/* ═══ Reading Tips (js/reading-tips.js fills it) ═════════════════════ */
const TipsPanel = memo(({ hidden }) => (
  <div id="reading-tips-panel" className={hidden ? 'hidden' : ''}>
    <div className="rt-layout">
      <aside className="rt-sidebar" id="rt-sidebar">
        <div className="rt-cat-list" id="rt-cat-list" />
      </aside>
      <div className="rt-main">
        <TipsMain />
      </div>
    </div>
  </div>
));
const TipsMain = memo(() => (
  <div id="rt-main-content">
    <div className="rt-loading"><div className="rt-loading-icon"><i className="fas fa-spinner fa-spin" /></div>Đang tải...</div>
  </div>
), () => true);

/* ═══ The screen ════════════════════════════════════════════════════ */
export default function ListScreen() {
  const st = useReadingStore();
  const { mode, category, practiceVisit, tests, testsError, testsNonce, startingTestId, loadingPassageId, resume, practiceResume, pending } = st;
  const isLele = mode === 'lele';
  const isTips = mode === 'tips';

  // Full đề filters
  const [filter, setFilter] = useState('all');
  const [testSearch, setTestSearch] = useState('');
  const [series, setSeriesState] = useState(readSeries);
  const [pageState, setPageState] = useState({ nonce: testsNonce, page: 1 });
  const page = pageState.nonce === testsNonce ? pageState.page : 1;
  const setPage = (p) => setPageState({ nonce: testsNonce, page: p });
  const setSeries = (k) => { saveSeries(k); setSeriesState(k || ''); };

  const allTests = useMemo(() => tests || [], [tests]);
  // A book that's gone from the list (or a search) shows every book
  const seriesKey = window.SeriesNav && !window.SeriesNav.exists(allTests, series) ? '' : series;
  const testResult = useMemo(() => filterTests(allTests, { filter, search: testSearch, series: seriesKey }),
    [allTests, filter, testSearch, seriesKey]);
  const filteredTests = testResult.items;
  const snRef = useRef(null);

  const pickSeries = (key) => {
    setSeries(key);
    if (key) setTestSearch('');
    setPage(1);
    const wrap = document.getElementById('tests-wrapper');
    if (wrap && wrap.getBoundingClientRect().top < 0) wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  useEffect(() => {
    if (window.SeriesNav && snRef.current && tests) window.SeriesNav.render(snRef.current, allTests, seriesKey, pickSeries);
  });

  // Bài lẻ filters — a new visit/tab starts clean (search, status, page)
  const [lele, setLele] = useState({ visit: practiceVisit, search: '', status: 'all', page: 1 });
  const leleState = lele.visit === practiceVisit ? lele : { visit: practiceVisit, search: '', status: 'all', page: 1 };
  const setLeleField = (patch) => setLele({ ...leleState, ...patch });
  const [doneCount, setDoneCount] = useState('');

  const goTestPage = (p) => {
    const pages = Math.ceil(filteredTests.length / RD_PAGE_SIZE) || 1;
    if (p < 1 || p > pages) return;
    setPage(p);
    document.getElementById('tests-wrapper')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const showPromo = (tests !== null || testsError) && !hasPremium();
  const start = (page - 1) * RD_PAGE_SIZE;

  return (
    <div className="list-container">
      <div className="list-header">
        <div>
          <h2 id="list-mode-title">
            Luyện tập{' '}
            {isLele ? <span className="rd-tag-blue">Reading Bài lẻ</span>
              : isTips ? <span className="rd-tag-blue">Reading Tips</span>
                : <span className="tag-red">Reading Full đề</span>}
          </h2>
          <p className="list-subtitle" id="list-mode-subtitle">
            {isLele ? 'Luyện từng passage theo dạng câu hỏi — chấm điểm và giải thích ngay sau khi nộp.'
              : isTips ? 'Mẹo làm từng dạng câu hỏi Reading, kèm bài tập ngắn để luyện ngay.'
                : 'Làm bài Reading IELTS đầy đủ 3 passages, có đếm giờ 60 phút và tính band score như khi thi thật.'}
          </p>
        </div>
        <div id="lele-header-btns" style={{ display: isLele ? 'flex' : 'none', alignItems: 'center', gap: 8, marginLeft: 'auto', flexWrap: 'wrap' }}>
          <input type="search" id="practice-search-input" className="test-search-input" placeholder="🔍 Tìm tên bài..." style={{ width: 180 }} autoComplete="off"
            value={leleState.search} onChange={(e) => setLeleField({ search: e.target.value, page: 1 })} />
          <span id="practice-filter-bar" className="lele-status-filter">
            <span className="lh-seg" role="group" aria-label="Lọc theo trạng thái">
              <button className={`filter-btn lele-status-btn${leleState.status === 'all' ? ' active' : ''}`} onClick={() => setLeleField({ status: 'all', page: 1 })}>Tất cả</button>
              <button className={`filter-btn lele-status-btn${leleState.status === 'done' ? ' active' : ''}`} onClick={() => setLeleField({ status: 'done', page: 1 })}><i className="fas fa-check" /> Đã làm</button>
              <button className={`filter-btn lele-status-btn${leleState.status === 'new' ? ' active' : ''}`} onClick={() => setLeleField({ status: 'new', page: 1 })}>Chưa làm</button>
            </span>
            <span id="practice-done-count" className="lele-done-count">{doneCount}</span>
          </span>
          <button onClick={E.showHistoryModal} className="rd-hist-btn">
            <i className="fas fa-history" /> Lịch sử
          </button>
        </div>
        <div className="list-filter" id="list-filter-bar" style={isLele || isTips ? { display: 'none' } : undefined}>
          <input type="search" id="test-search" className="test-search-input" placeholder="🔍 Tìm tên đề..." style={{ width: 180 }}
            value={testSearch} onChange={(e) => {
              setTestSearch(e.target.value); setPage(1);
              // A search looks through every book, not just the one picked on the left.
              if (e.target.value.trim()) setSeries('');
            }} />
          <span className="lh-seg" role="group" aria-label="Lọc theo trạng thái">
            <button className={`filter-btn${filter === 'all' ? ' active' : ''}`} onClick={() => { setFilter('all'); setPage(1); }}>Tất cả</button>
            <button className={`filter-btn${filter === 'done' ? ' active' : ''}`} onClick={() => { setFilter('done'); setPage(1); }}><i className="fas fa-check" /> Đã làm</button>
            <button className={`filter-btn${filter === 'new' ? ' active' : ''}`} onClick={() => { setFilter('new'); setPage(1); }}>Chưa làm</button>
          </span>
          <button className="rd-hist-btn" onClick={E.showHistoryModal}>
            <i className="fas fa-history" /> Lịch sử
          </button>
        </div>
      </div>

      <div className="rmode-tabs-bar">
        <button id="rmode-full" className={`rmode-tab${!isLele && !isTips ? ' rmode-active' : ''}`} onClick={() => E.setReadingMode('full')}>
          <i className="fas fa-file-alt" /> Full đề
        </button>
        <button id="rmode-lele" className={`rmode-tab${isLele ? ' rmode-active' : ''}`} onClick={() => E.setReadingMode('lele')}>
          <i className="fas fa-book-open" /> Bài lẻ
        </button>
        <button id="rmode-tips" className={`rmode-tab${isTips ? ' rmode-active' : ''}`} onClick={() => E.setReadingMode('tips')}>
          <i className="fas fa-lightbulb" /> Reading Tips
        </button>
      </div>

      <PendingBanner pending={pending} />

      <div id="premium-promo-banner" style={{ display: showPromo ? 'flex' : 'none', alignItems: 'center', gap: 14, background: 'linear-gradient(135deg,rgba(229,57,53,.08),rgba(198,40,40,.06))', border: '1px solid rgba(229,57,53,.2)', borderRadius: 14, padding: '14px 18px', marginBottom: 16, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 22 }}>⭐</div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--brand,#e53935)', marginBottom: 2 }}>Nâng cấp Premium để làm bài thi IELTS thật</div>
          <div style={{ fontSize: 12, color: 'var(--text2,#555)' }}>Reading · Listening · Writing · Speaking · Full Mock Test — ngân hàng đề cập nhật thường xuyên. Từ vựng vẫn miễn phí.</div>
        </div>
        <button onClick={() => window.openUpgradeModal?.()} style={{ background: 'linear-gradient(135deg,var(--brand,#e53935),var(--brand-dark,#c62828))', color: '#fff', border: 'none', borderRadius: 10, padding: '9px 18px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}>Upgrade Premium</button>
      </div>

      <div id="practice-picker" className={isLele ? '' : 'hidden'}>
        {practiceVisit > 0 && (
          <PracticePicker category={category} visit={practiceVisit} search={leleState.search} status={leleState.status}
            page={leleState.page} setPage={(p) => setLeleField({ page: p })} loadingId={loadingPassageId}
            resume={practiceResume} onDoneCount={setDoneCount} />
        )}
      </div>

      <div id="resume-banner" style={{ display: resume && !isLele && !isTips ? 'flex' : 'none' }}>
        {resume && (
          <>
            <span>⚡ Bài thi dở dang: <strong id="resume-test-name">{resume.testName || 'bài thi'}</strong> — <span id="resume-time-left">{resumeLeft(resume.secondsLeft)}</span></span>
            <button className="resume-btn-continue" onClick={E.resumeExam}>Tiếp tục làm</button>
            <button className="resume-btn-dismiss" onClick={E.dismissResume}>Bỏ qua</button>
          </>
        )}
      </div>

      <div className="sn-layout">
        <aside id="series-nav" className="sn-aside" aria-label="Bộ đề" ref={snRef} style={isLele || isTips ? { display: 'none' } : undefined} />
        <div className="sn-main">
          <div id="tests-wrapper" style={isLele || isTips ? { display: 'none' } : undefined}>
            {testsError ? (
              <div className="loading-spinner">
                <div style={{ fontSize: 36, marginBottom: 12 }}>😕</div>
                <div className="rd-load-error-title">Không tải được danh sách đề thi</div>
                <div className="rd-load-error-desc">Kiểm tra kết nối rồi thử lại</div>
                <button onClick={() => E.loadTests()} className="rd-retry-btn">↺ Thử lại</button>
              </div>
            ) : tests === null ? (
              <div className="test-group"><div className="test-grid">{[0, 1, 2, 3, 4, 5].map(skCard)}</div></div>
            ) : (
              <>
                <SearchNote mode={testResult.mode} q={testSearch.trim()} />
                <TestGroups tests={filteredTests.slice(start, start + RD_PAGE_SIZE)} starting={startingTestId} q={testSearch.trim()} />
              </>
            )}
          </div>
          <div id="tests-pagination" style={isLele || isTips ? { display: 'none' } : undefined}>
            {tests && !testsError && <Pagination total={filteredTests.length} page={page} pageSize={RD_PAGE_SIZE} unit="đề" onGo={goTestPage} />}
          </div>
        </div>
      </div>

      <TipsPanel hidden={!isTips} />
    </div>
  );
}

function resumeLeft(totalSec) {
  if (totalSec <= 0) return 'đã hết giờ — bài sẽ được nộp ngay khi bạn tiếp tục';
  const rm = Math.floor(totalSec / 60);
  const rs = totalSec % 60;
  return rs > 0 ? `còn ${rm} phút ${rs} giây` : `còn ${rm} phút`;
}
