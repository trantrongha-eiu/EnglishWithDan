// Listening list screen: Full đề / Bài lẻ / Listening Tips — React port of
// the list half of listening.js + listening-practice.js (same markup + CSS
// classes as listening.html). Starting a test, section, Gap-fill or
// Warm-up hands over to engine.js (Warm-up: js/listening-warmup.js).
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { coverPriority, previewUsable } from '../../utils/cardLists';
import * as E from './engine';
import { useListeningStore } from './store';
import { listeningLists, LT_PRACTICE_PAGE_SIZE, LT_PRACTICE_PARTS } from './boot';
import Pagination from '../reading/Pagination';
import { takeQType } from '../../utils/qtypeDeepLink';
import { searchList, hitIn } from '../../utils/listSearch';
import SearchNote from '../../components/SearchNote';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hasPremium = () => !!window.AuthService?.hasPremiumAccess?.();
const pad = (n) => String(n).padStart(2, '0');

/* ═══ Full đề ═══════════════════════════════════════════════════════ */
const LS_PAGE_SIZE = 8; // 4-column grid → exactly 2 full rows per page (matches Reading)
const readSeries = () => { try { return sessionStorage.getItem('ls-series') || ''; } catch { return ''; } };
const saveSeries = (k) => { try { sessionStorage.setItem('ls-series', k || ''); } catch { /* private mode */ } };

function filterTests(tests, { filter, search, series }) {
  const SN = window.SeriesNav;
  const q = search.trim();
  const list = tests.filter((t) => {
    if (SN && !SN.match(t, series)) return false;
    const done = !!t.lastAttempt;
    return filter === 'all' || (filter === 'done' ? done : !done);
  });
  // SearchMatch: "cam18 test 2", "vol 3 t1", any word order, typos — best
  // match first (its series group comes first too). A part's title ("Water
  // Heater") finds its test too.
  return searchList(list, q, (t) => [t.name, t.seriesName, ...(t.sectionTitles || [])]);
}

// Searching: the part that made this test match (when its name didn't)
function sectionHit(t, q) {
  if (!q || hitIn([t.name, t.seriesName], q)) return '';
  return (t.sectionTitles || []).find((st) => hitIn(st, q)) || '';
}

// Pages of at most LS_PAGE_SIZE cards. A named series stays together
// where possible, but one bigger than a page is split into ≤LS_PAGE_SIZE
// chunks up front (else it would blow through the cap).
function groupedPages(tests) {
  const groupMap = {};
  const order = [];
  tests.forEach((t) => {
    const g = t.seriesName || 'Tests';
    if (!groupMap[g]) { groupMap[g] = []; order.push(g); }
    groupMap[g].push(t);
  });
  const groups = [];
  order.forEach((g) => {
    const list = groupMap[g];
    for (let i = 0; i < list.length; i += LS_PAGE_SIZE) groups.push({ name: g, tests: list.slice(i, i + LS_PAGE_SIZE) });
  });
  const pages = [];
  let cur = []; let count = 0;
  groups.forEach((group) => {
    if (cur.length > 0 && count + group.tests.length > LS_PAGE_SIZE) {
      pages.push(cur);
      cur = [group];
      count = group.tests.length;
    } else {
      cur.push(group);
      count += group.tests.length;
    }
  });
  if (cur.length) pages.push(cur);
  return pages;
}

function TestCard({ t, q }) {
  const hit = sectionHit(t, q);
  const dur = t.audioDuration ? `${Math.floor(t.audioDuration / 60)}:${pad(t.audioDuration % 60)} min` : '–';
  const la = t.lastAttempt;
  const done = !!la;
  const band = la?.bandScore?.toFixed(1) || '';
  const cor = la?.correctCount ?? '';
  const tot = la?.totalQuestions ?? t.totalQuestions ?? '';
  const dateStr = la?.submittedAt ? new Date(la.submittedAt).toLocaleDateString('en-GB') : '';
  const locked = !hasPremium();
  const testNo = window.TestCardArt ? window.TestCardArt.label(t) : esc(t.name);
  const syn = window.SynonymPrompt ? window.SynonymPrompt.btnHtml('ls-test', t._id) : '';
  return (
    <div className={`test-card tid-card tid-c${(t.testNumber || 1) % 4}`} id={`tcard-${t._id}`} data-done={String(done)} data-name={(t.name || '').toLowerCase()} title={t.name || ''}>
      <div className="tid-card-top">
        <span className="tid-brand">english | with | dan</span>
        <button className="pc-share-btn" onClick={(e) => E.copyTestLink(t._id, e)} title="Sao chép link bài thi"><i className="fas fa-link" /></button>
        {syn && <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: syn }} />}
        <i className="fas fa-headphones tid-skill-ic" />
      </div>
      {done && <div className="test-done-tick">✓</div>}
      <div className="tid-card-title" dangerouslySetInnerHTML={{ __html: testNo }} />
      {hit && <div className="tid-search-hit" style={{ fontSize: 12, opacity: 0.85, margin: '-2px 0 6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={hit}><i className="fas fa-headphones" /> {hit}</div>}
      <div className="tid-card-stats">
        <span><i className="fas fa-music" /> {dur} · {t.totalQuestions} câu</span>
        {done && <><span className="tid-sep" /><span><i className="far fa-circle-check" /> Band {band} · {cor}/{tot}</span></>}
      </div>
      {la && la.reviewStatus === 'pending' && (
        <div className="review-status-badge pending" onClick={() => E.reviewFromHistory(la._id)}>🟠 Chờ Review — {la.reviewMistakeCount} câu</div>
      )}
      {la && la.reviewStatus && la.reviewStatus !== 'none' && la.reviewStatus !== 'pending' && (
        <div className="review-status-badge completed" onClick={() => E.reviewFromHistory(la._id)}>🔵 Đã Review</div>
      )}
      <div className="tid-card-actions">
        {locked ? (
          <button className="tid-act tid-act-wide" onClick={() => E.goToStartTest(t._id)}><span className="tid-act-ic"><i className="fas fa-lock" /></span>Upgrade gói<i className="fas fa-chevron-right" /></button>
        ) : (
          <>
            <button className="tid-act" onClick={() => E.goToStartTest(t._id, 'practice')}><span className="tid-act-ic"><i className="fas fa-pen" /></span>Luyện tập<i className="fas fa-chevron-right" /></button>
            <button className="tid-act" onClick={() => E.goToStartTest(t._id, 'simulation')}><span className="tid-act-ic"><i className="far fa-clock" /></span>Thi thật<i className="fas fa-chevron-right" /></button>
          </>
        )}
      </div>
      {done && (
        <button className="tid-review-link" onClick={() => E.reviewFromHistory(la._id)}><i className="fas fa-search" /> Xem lại lần cuối{dateStr ? ` · ${dateStr}` : ''}</button>
      )}
    </div>
  );
}

function TestGroups({ groups, q }) {
  if (!groups.length) {
    return <p className="ls-empty-msg">{q ? <>Không tìm thấy đề nào khớp với &quot;<strong>{q}</strong>&quot; — thử tên một Part, hoặc &quot;vol 3 test 2&quot;, &quot;quýt 18 test 4&quot;</> : 'No listening tests available.'}</p>;
  }
  return groups.map(({ name, tests }, i) => (
    <div className="test-group" key={`${name}-${i}`}>
      <div className="test-group-title">{name}</div>
      <div className="test-grid">{tests.map((t) => <TestCard key={t._id} t={t} q={q} />)}</div>
    </div>
  ));
}

/* ═══ Bài lẻ ════════════════════════════════════════════════════════ */
const TYPE_LABEL = {
  'multiple-choice': 'Multiple Choice', 'fill-blank': 'Gap Filling',
  'sentence-completion': 'Sentence Completion', matching: 'Matching',
  'map-labelling': 'Map Labelling', checkbox: 'Multiple Choice',
  'multi-answer-group': 'Multiple Choice', 'matching-info': 'Matching Info',
  table: 'Form/Table', 'note-form': 'Note Form', 'bullet-list': 'Bullet List',
  plain: 'Short Answer', map: 'Map Labelling',
  'matching-options': 'Matching', 'summary-completion': 'Summary',
  'sentence-endings': 'Sentence Endings',
};
const PART_CLS = { 1: 'p1', 2: 'p2', 3: 'p3', 4: 'p4' };

function SectionCard({ s, partNum, doneInfo, loadingId, gapfillId, index, searching }) {
  const isActual = partNum === 'actual';
  const cls = isActual ? 'at' : (PART_CLS[partNum] || 'p1');
  const partCls = PART_CLS[s.partNumber] || 'p1';
  const cardCls = isActual ? partCls : cls;
  const qtypes = (s.qtypes?.length && window.QTypeFilter
    ? window.QTypeFilter.labelsOf(s)
    : [...new Set((s.questionGroups || []).flatMap((g) => (g.questions || []).map((q) => TYPE_LABEL[q.type] || TYPE_LABEL[g.groupType] || g.groupType)))]
  ).slice(0, 3);
  const dur = s.audioDuration ? `${Math.floor(s.audioDuration / 60)}:${pad(s.audioDuration % 60)} phút` : '';
  const donePct = doneInfo?.lastTotal ? Math.round(doneInfo.lastScore / doneInfo.lastTotal * 100) : 0;
  const premium = hasPremium();
  const btnCls = `practice-card-btn ${cardCls}${!premium ? ' btn-upgrade-lock' : (doneInfo ? ' redo' : '')}`;
  const partArg = isActual ? s.partNumber : partNum;
  const [imgOk, setImgOk] = useState(true);
  const syn = window.SynonymPrompt ? window.SynonymPrompt.btnHtml('ls-section', s._id, 'cover') : '';
  const loading = loadingId === String(s._id);
  const open = () => E.startPracticeSection(s._id, partArg);
  return (
    <div className="practice-card" data-pid={s._id} data-done={doneInfo ? '1' : undefined} onClick={open}
      style={loadingId ? { opacity: loading ? undefined : 0.5, pointerEvents: 'none' } : undefined}>
      <div className={`practice-card-cover${s.thumbnail && imgOk ? ' has-img' : ''}`}>
        <div className="practice-cover-logo"><span>D</span>aniel</div>
        {s.thumbnail && imgOk && <img className="practice-cover-img" src={s.thumbnail} alt="" {...coverPriority(index)} onError={() => setImgOk(false)} />}
        {isActual ? (
          <div style={{ position: 'absolute', bottom: 8, left: 8, display: 'flex', gap: 4, alignItems: 'center' }}>
            <span className="practice-card-cat-badge at" style={{ position: 'static' }}>Đề thật</span>
            <span className={`practice-card-cat-badge ${partCls}`} style={{ position: 'static', fontSize: 9, padding: '2px 6px' }}>S{s.partNumber}</span>
          </div>
        ) : (
          <span className={`practice-card-cat-badge ${cls}`}>Section {partNum}</span>
        )}
        {doneInfo && <span className="practice-done-ribbon">✓ {doneInfo.count}x · {donePct}%</span>}
        <button className="pc-share-btn" onClick={(e) => { e.stopPropagation(); E.copyLtPracticeLink(s._id, partArg); }} title="Sao chép link bài này"><i className="fas fa-link" /></button>
        {syn && <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: syn }} />}
      </div>
      <div className="practice-card-body">
        {/* searching: which Full đề it is from */}
        {searching && s.testNames?.length > 0 && <div className="practice-card-src">{s.testNames.join(' · ')}</div>}
        <div className="practice-card-title">{s.title}</div>
        <div className="practice-card-qtypes">
          {qtypes.map((t, i) => <span key={t}>{i > 0 && <br />}· {t}</span>)}
          {dur && <>{qtypes.length > 0 && <br />}<small className="ls-card-dur"><i className="fas fa-music" /> {dur}</small></>}
        </div>
        {s.hasGapFill && (
          <button className="practice-card-btn-gapfill" onClick={(e) => { e.stopPropagation(); E.startGapFillSection(s._id); }}>
            {gapfillId === String(s._id) ? '⏳ Đang tải...' : <><i className="fas fa-pen" /> Gap-fill</>}
          </button>
        )}
        <button className={btnCls} onClick={(e) => { e.stopPropagation(); open(); }}>
          {loading ? '⏳ Đang tải...'
            : !premium ? <><i className="fas fa-lock" style={{ fontSize: 11, marginRight: 4 }} /> Upgrade gói</>
              : doneInfo ? <><i className="fas fa-redo" /> Làm lại · {s.questionCount} câu</>
                : <><i className="fas fa-play" /> Làm bài · {s.questionCount} câu</>}
        </button>
        {s.hasWarmUp && (
          // js/listening-warmup.js writes "⏳ Đang tải..." into this button itself
          <WarmUpBtn id={s._id} part={partArg} />
        )}
      </div>
    </div>
  );
}

// LtWarmUp.start() rewrites this button's innerHTML while it loads, so
// React renders its content once and leaves it alone.
const WarmUpBtn = memo(({ id, part }) => (
  <button className="practice-card-btn-warmup" onClick={(e) => { e.stopPropagation(); window.LtWarmUp?.start(id, part); }}
    dangerouslySetInnerHTML={{ __html: '<i class="fas fa-fire"></i> Warm-up trước khi nghe' }} />
), (a, b) => a.id === b.id && a.part === b.part);

const practiceSkeleton = (
  <div className="practice-card-grid">
    {[0, 1, 2].map((i) => (
      <div className="practice-card practice-card-sk" key={i}>
        <div className="practice-card-cover" />
        <div className="practice-card-body">
          <div className="sk-line" style={{ height: 14, width: '85%' }} />
          <div className="sk-line" style={{ height: 12, width: '60%' }} />
          <div className="sk-line" style={{ height: 32, width: '100%', marginTop: 8, borderRadius: 7 }} />
        </div>
      </div>
    ))}
  </div>
);

const emptyBox = (icon, msg) => (
  <div style={{ textAlign: 'center', padding: '40px 16px', color: '#9ca3af' }}>
    <div style={{ marginBottom: 10 }}><i className={`fas ${icon}`} style={{ fontSize: 32, color: '#9ca3af' }} /></div>
    <div style={{ fontSize: 14 }}>{msg}</div>
  </div>
);

// "Dạng câu hỏi" checkboxes (js/shared/qtype-filter.js): one per mounted
// #lt-qtype-filter, kept across Bài lẻ tabs. Lives outside React (it owns
// its own DOM); onChange calls whichever picker rendered last.
let _qtf = null;            // { el, f }
let _qtfOnChange = null;
const qtf = () => (_qtf && _qtf.el.isConnected ? _qtf.f : null);

function SectionPicker({ part, visit, search, status, page, setPage, loadingId, gapfillId, onDoneCount }) {
  // Kept per tab for the session; page 1 may come first ('preview')
  const current = listeningLists.useList(part, visit);
  const cache = listeningLists.full;
  const q = search.trim().toLowerCase();
  const [global, setGlobal] = useState({ q: '', ready: false });
  const [, bump] = useState(0);

  // Search runs across every section tab + Actual Tests (fetched once each)
  useEffect(() => {
    if (!q) return undefined;
    let alive = true;
    listeningLists.loadAll(LT_PRACTICE_PARTS).then(() => { if (alive) setGlobal({ q, ready: true }); });
    return () => { alive = false; };
  }, [q]);

  // Done count label (the whole tab, not the search)
  const doneCount = current.status === 'ok' && current.items.length
    ? `${current.items.filter((s) => current.doneMap[s._id?.toString()]).length}/${current.items.length} đã làm` : '';
  useEffect(() => { onDoneCount(doneCount); }, [doneCount, onDoneCount]);

  useEffect(() => {
    _qtfOnChange = () => { setPage(1); bump((n) => n + 1); };
    if (!qtf() && window.QTypeFilter) {
      const el = document.getElementById('lt-qtype-filter');
      if (el) {
        const initial = takeQType('listening');
        _qtf = { el, f: window.QTypeFilter.create({ mount: el, module: 'listening', initial, onChange: () => _qtfOnChange?.() }) };
        if (initial) _qtfOnChange?.(); // re-render with the pre-ticked box applied
      }
    }
  });

  const searching = !!q;
  // Every tab already fetched: results show at once (no spinner per keystroke)
  const searchReady = searching && (LT_PRACTICE_PARTS.every((p) => cache[p]) || (global.ready && global.q === q));
  // Only the tab's first cards so far: they stand in on page 1 when nothing filters them
  const preview = previewUsable(current, { page, status, search: q, typeFiltered: !!qtf()?.hasSelection() });
  const waiting = current.status === 'loading' || (current.status === 'preview' && !preview);
  let all = []; let doneMap = {}; let mixed = part === 'all';
  if (searchReady) {
    const merged = new Map();
    LT_PRACTICE_PARTS.forEach((p) => (cache[p]?.items || []).forEach((s) => {
      const id = s._id?.toString();
      const ex = merged.get(id);
      if (!ex || (p === 'actual' && !ex.__isActual)) merged.set(id, { ...s, __isActual: p === 'actual' });
    }));
    // Results come from several tabs — re-sort A–Z like each tab's own list.
    all = [...merged.values()].sort((a, b) => (a.title || '').localeCompare(b.title || '', 'en', { numeric: true, sensitivity: 'base' }));
    doneMap = Object.assign({}, ...LT_PRACTICE_PARTS.map((p) => cache[p]?.doneMap || {}));
    mixed = true;
  } else if (current.status === 'ok' || preview) {
    all = current.items; doneMap = current.doneMap;
  }

  const byStatus = all.filter((s) => {
    const isDone = !!doneMap[s._id?.toString()];
    return status === 'all' || (status === 'done' && isDone) || (status === 'new' && !isDone);
  });
  // SearchMatch: "cam18 test 2 part 3", "festival", no accents, any word
  // order, typos; the Full đề a part is in ("vol 5 test 4") counts too.
  const text = (s) => [s.title, ...(s.testNames || []), 'part ' + s.partNumber,
    (s.__isActual || s.isActualTest) ? 'actual test de that' : ''];
  const beforeType = searchList(byStatus, q, text).items;
  const found = searchList(byStatus.filter((s) => !qtf() || qtf().matches(s)), q, text);
  const filtered = found.items;

  // (not from page 1 alone: the counts are the whole tab's)
  useEffect(() => { if (!preview) qtf()?.setCounts(beforeType); });

  let body;
  if (searching && !searchReady) {
    body = <div style={{ textAlign: 'center', padding: '40px 16px', color: '#9ca3af' }}><i className="fas fa-spinner fa-spin" style={{ fontSize: 24 }} /><div style={{ fontSize: 14, marginTop: 10 }}>Đang tìm trong toàn bộ đề...</div></div>;
  } else if (waiting && !searching) {
    body = practiceSkeleton;
  } else if (current.status === 'error' && !searching) {
    body = (
      <div className="ls-section-error">
        Lỗi tải danh sách: {current.message}
        <br /><button className="btn-ghost" style={{ marginTop: 12 }} onClick={() => E.loadPracticeSections(part)}>Thử lại</button>
      </div>
    );
  } else if (!all.length) {
    const emptyLabel = part === 'actual' ? 'Actual Tests' : part === 'all' ? 'Mục này' : `Section ${part}`;
    body = (
      <div style={{ textAlign: 'center', padding: '56px 24px', color: '#9ca3af', maxWidth: 420, margin: '0 auto' }}>
        <div style={{ fontSize: 48, marginBottom: 16 }}><i className="fas fa-music" style={{ color: '#9ca3af' }} /></div>
        <div style={{ fontSize: 16, fontWeight: 700, color: '#374151', marginBottom: 8 }}>Chưa có bài lẻ nào</div>
        <div style={{ fontSize: 14, lineHeight: 1.6 }}>{emptyLabel} chưa có bài luyện tập.<br />Admin sẽ thêm bài sớm nhé!</div>
      </div>
    );
  } else if (!filtered.length) {
    const byType = !q && qtf()?.hasSelection();
    body = emptyBox(q ? 'fa-search' : byType ? 'fa-filter' : (status === 'done' ? 'fa-clipboard-list' : 'fa-check-circle'),
      q ? <>Không tìm thấy bài nào khớp với &quot;<strong>{q}</strong>&quot;</>
        : byType ? 'Không có bài nào thuộc dạng câu hỏi đã chọn trong mục này'
          : status === 'done' ? 'Chưa làm bài nào trong mục này' : 'Đã làm tất cả bài trong mục này rồi!');
  } else {
    const start = (page - 1) * LT_PRACTICE_PAGE_SIZE;
    body = (
      <div className="practice-card-grid">
        {filtered.slice(start, start + LT_PRACTICE_PAGE_SIZE).map((s, i) => {
          // Mixed lists (search, 'all' tab) label each card with its own section
          const p = mixed ? ((s.__isActual || s.isActualTest) ? 'actual' : s.partNumber) : part;
          return <SectionCard key={s._id} s={s} partNum={p} doneInfo={doneMap[s._id?.toString()]} loadingId={loadingId} gapfillId={gapfillId} index={i} searching={searching} />;
        })}
      </div>
    );
    if (searching) body = <><SearchNote mode={found.mode} q={q} />{body}</>;
  }
  const showPager = filtered.length > 0 && !(waiting && !searching);
  // Page 1 alone still counts the whole tab's pages
  const total = preview ? current.total : filtered.length;

  const goPage = (n) => {
    const pages = Math.ceil(total / LT_PRACTICE_PAGE_SIZE) || 1;
    if (n < 1 || n > pages) return;
    setPage(n);
    document.getElementById('lt-section-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const tab = (p, label) => (
    <button className={`plele-tab${String(part) === String(p) ? ' plele-active' : ''}`} data-part={p} onClick={() => E.loadPracticeSections(p)}>
      {label}
    </button>
  );
  return (
    <div className="plele-layout">
      <aside className="plele-sidebar">
        <div className="plele-cat-tabs">
          {tab('all', <><span className="plele-badge all"><i className="fas fa-layer-group" /></span> Tất cả Section</>)}
          {tab(1, <><span className="plele-badge p1">S1</span> Section 1 <span className="plele-range">câu 1–10</span></>)}
          {tab(2, <><span className="plele-badge p2">S2</span> Section 2 <span className="plele-range">câu 11–20</span></>)}
          {tab(3, <><span className="plele-badge p3">S3</span> Section 3 <span className="plele-range">câu 21–30</span></>)}
          {tab(4, <><span className="plele-badge p4">S4</span> Section 4 <span className="plele-range">câu 31–40</span></>)}
          {tab('actual', <><span className="plele-badge at">AT</span> Actual Tests</>)}
        </div>
        <QTypeMount />
      </aside>
      <div className="plele-content">
        <div id="lt-section-list">{body}</div>
        <div id="lt-practice-pagination">
          {showPager && <Pagination total={total} page={page} pageSize={LT_PRACTICE_PAGE_SIZE} unit="bài" onGo={goPage} />}
        </div>
      </div>
    </div>
  );
}

// js/shared/qtype-filter.js owns this box's contents
const QTypeMount = memo(() => <div id="lt-qtype-filter" />, () => true);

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
      ? `<span>🔒 Bạn có ${count} bài đang chờ Review — hoàn thành ít nhất 1 bài để mở khóa bài Listening mới.</span>`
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

/* ═══ Listening Tips (js/listening-tips.js fills it) ═════════════════ */
const TipsPanel = memo(({ hidden }) => (
  <div id="listening-tips-panel" className={hidden ? 'hidden' : ''}>
    <div className="lst-layout">
      <aside className="lst-sidebar" id="lst-sidebar">
        <TipsCats />
      </aside>
      <div className="lst-main">
        <TipsMain />
      </div>
    </div>
  </div>
));
const TipsCats = memo(() => <div className="lst-cat-list" id="lst-cat-list" />, () => true);
const TipsMain = memo(() => (
  <div id="lst-main-content">
    <div className="lst-loading"><div className="lst-loading-icon"><i className="fas fa-spinner fa-spin" /></div>Đang tải...</div>
  </div>
), () => true);

/* ═══ The screen ════════════════════════════════════════════════════ */
export default function ListScreen() {
  const st = useListeningStore();
  const { mode, part, practiceVisit, tests, testsError, testsNonce, loadingSectionId, gapfillLoadingId, resume, pending } = st;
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
  // A book that's gone from the list shows every book
  const seriesKey = window.SeriesNav && !window.SeriesNav.exists(allTests, series) ? '' : series;
  // The old search box waited 250ms after the last key before filtering
  const [search, setSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSearch(testSearch), 250);
    return () => clearTimeout(t);
  }, [testSearch]);
  const testResult = useMemo(() => filterTests(allTests, { filter, search, series: seriesKey }),
    [allTests, filter, search, seriesKey]);
  const pages = useMemo(() => groupedPages(testResult.items), [testResult]);
  const filteredCount = pages.reduce((n, pg) => n + pg.reduce((m, g) => m + g.tests.length, 0), 0);
  const snRef = useRef(null);

  const pickSeries = (key) => {
    setSeries(key);
    if (key) { setTestSearch(''); setSearch(''); }
    setPage(1);
    const wrap = document.getElementById('tests-wrapper');
    if (wrap && wrap.getBoundingClientRect().top < 0) wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  useEffect(() => {
    if (window.SeriesNav && snRef.current && tests) window.SeriesNav.render(snRef.current, allTests, seriesKey, pickSeries);
  });

  // Bài lẻ filters — a new visit/tab starts clean (search, status, page)
  const [lele, setLele] = useState({ visit: practiceVisit, input: '', search: '', status: 'all', page: 1 });
  const leleState = lele.visit === practiceVisit ? lele : { visit: practiceVisit, input: '', search: '', status: 'all', page: 1 };
  const setLeleField = (patch) => setLele({ ...leleState, ...patch });
  // Searching may fetch every tab — wait 250ms after the last key, as before
  useEffect(() => {
    if (leleState.input === leleState.search) return undefined;
    const t = setTimeout(() => setLele((l) => (l.visit === leleState.visit ? { ...l, search: l.input, page: 1 } : l)), 250);
    return () => clearTimeout(t);
  }, [leleState.input, leleState.search, leleState.visit]);
  const [doneCount, setDoneCount] = useState('');

  const goTestPage = (p) => {
    if (p < 1 || p > (pages.length || 1)) return;
    setPage(p);
    document.getElementById('tests-wrapper')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const showPromo = (tests !== null || !!testsError) && !hasPremium();
  const fullOnly = isLele || isTips ? { display: 'none' } : undefined;
  const answered = resume ? Object.keys(resume.answers || {}).length : 0;
  const resumeTotal = resume ? (resume.currentTest.totalQuestions
    || (resume.currentTest.sections || []).flatMap((s) => (s.questionGroups || []).flatMap((g) => g.questions || [])).length || '?') : 0;

  return (
    <div className="list-container">
      <div className="list-header">
        <div>
          <h2 id="ls-mode-title">
            Luyện tập{' '}
            {isLele ? <span className="ls-tag-blue">Listening Bài lẻ</span>
              : isTips ? <span className="ls-tag-blue">Listening Tips</span>
                : <span className="tag-red">Listening Full đề</span>}
          </h2>
          <p className="list-subtitle" id="ls-mode-subtitle">
            {isLele ? 'Luyện từng section theo dạng câu hỏi — nghe lại, xem transcript và giải thích sau khi nộp.'
              : isTips ? 'Mẹo nghe từng dạng câu hỏi Listening, kèm bài tập ngắn để luyện ngay.'
                : 'Làm bài Listening IELTS đầy đủ 4 parts, có audio player và transcript sau khi nộp bài.'}
          </p>
        </div>
        <div id="lele-header-btns" style={{ display: isLele ? 'flex' : 'none', alignItems: 'center', gap: 8, marginLeft: 'auto', flexWrap: 'wrap' }}>
          <input type="search" id="lt-practice-search-input" className="test-search-input" placeholder="🔍 Tìm tên bài..." style={{ width: 180 }} autoComplete="off"
            value={leleState.input} onChange={(e) => setLeleField({ input: e.target.value })} />
          <span id="lt-practice-filter-bar" className="lele-status-filter">
            <span className="lh-seg" role="group" aria-label="Lọc theo trạng thái">
              <button className={`filter-btn lele-status-btn${leleState.status === 'all' ? ' active' : ''}`} onClick={() => setLeleField({ status: 'all', page: 1 })}>Tất cả</button>
              <button className={`filter-btn lele-status-btn${leleState.status === 'done' ? ' active' : ''}`} onClick={() => setLeleField({ status: 'done', page: 1 })}><i className="fas fa-check" /> Đã làm</button>
              <button className={`filter-btn lele-status-btn${leleState.status === 'new' ? ' active' : ''}`} onClick={() => setLeleField({ status: 'new', page: 1 })}>Chưa làm</button>
            </span>
            <span id="lt-practice-done-count" className="lele-done-count">{doneCount}</span>
          </span>
          <button onClick={E.showHistoryModal} className="ls-hist-btn">
            <i className="fas fa-history" /> Lịch sử
          </button>
        </div>
        <div className="list-filter" id="ls-filter-bar" style={fullOnly}>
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
          <button className="ls-hist-btn" onClick={E.showHistoryModal}>
            <i className="fas fa-history" /> Lịch sử
          </button>
        </div>
      </div>

      {/* Mode tabs: Full đề / Bài lẻ / Listening Tips */}
      <div className="rmode-tabs-bar">
        <button id="ls-mode-full" className={`rmode-tab${!isLele && !isTips ? ' rmode-active' : ''}`} onClick={() => E.setListeningMode('full')}><i className="fas fa-headphones" /> Full đề</button>
        <button id="ls-mode-lele" className={`rmode-tab${isLele ? ' rmode-active' : ''}`} onClick={() => E.setListeningMode('lele')}><i className="fas fa-music" /> Bài lẻ</button>
        <button id="ls-mode-tips" className={`rmode-tab${isTips ? ' rmode-active' : ''}`} onClick={() => E.setListeningMode('tips')}><i className="fas fa-lightbulb" /> Listening Tips</button>
      </div>

      <div id="premium-promo-banner" style={{ display: showPromo ? 'flex' : 'none', alignItems: 'center', gap: 14, background: 'linear-gradient(135deg,rgba(229,57,53,.08),rgba(198,40,40,.06))', border: '1px solid rgba(229,57,53,.2)', borderRadius: 14, padding: '14px 18px', marginBottom: 16, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 22 }}>⭐</div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--brand,#e53935)', marginBottom: 2 }}>Nâng cấp Premium để làm bài thi IELTS thật</div>
          <div style={{ fontSize: 12, color: 'var(--text2,#555)' }}>Reading · Listening · Writing · Speaking · Full Mock Test — ngân hàng đề cập nhật thường xuyên. Từ vựng vẫn miễn phí.</div>
        </div>
        <button onClick={() => window.openUpgradeModal?.()} style={{ background: 'linear-gradient(135deg,var(--brand,#e53935),var(--brand-dark,#c62828))', color: '#fff', border: 'none', borderRadius: 10, padding: '9px 18px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}>Upgrade Premium</button>
      </div>

      {/* Resume banner – an unfinished exam found in localStorage */}
      <div id="resume-banner" style={{ display: resume && !isLele && !isTips ? 'flex' : 'none' }}>
        {resume && (
          <>
            <span><i className="fas fa-bolt" /> Bài thi dở dang: <strong id="resume-test-name">{resume.currentTest.name || 'bài thi'}</strong> — <span id="resume-answered-count">{answered}/{resumeTotal} câu đã trả lời</span></span>
            <button className="resume-btn-continue" onClick={E.resumeExam}><i className="fas fa-play" /> Tiếp tục làm</button>
            <button className="resume-btn-dismiss" onClick={E.dismissResume}>Bỏ qua</button>
          </>
        )}
      </div>

      <div className="sn-layout">
        <aside id="series-nav" className="sn-aside" aria-label="Bộ đề" ref={snRef} style={fullOnly} />
        <div className="sn-main">
          <PendingBanner pending={pending} />
          <div id="tests-wrapper" style={fullOnly}>
            {testsError && tests === null ? (
              <p className="ls-error-msg">{testsError}</p>
            ) : tests === null ? (
              <div className="loading-spinner">Đang tải đề thi...</div>
            ) : (
              <>
                <SearchNote mode={testResult.mode} q={search.trim()} />
                <TestGroups groups={pages[page - 1] || []} q={search.trim()} />
              </>
            )}
          </div>
          <div id="tests-pagination" style={fullOnly}>
            {tests && pages.length > 1 && (
              <Pagination total={filteredCount} pageCount={pages.length} page={page} unit="đề" onGo={goTestPage} />
            )}
          </div>
        </div>
      </div>

      {/* Bài lẻ section picker */}
      <div id="lele-picker-lt" className={isLele ? '' : 'hidden'}>
        {practiceVisit > 0 && (
          <SectionPicker part={part} visit={practiceVisit} search={leleState.search} status={leleState.status}
            page={leleState.page} setPage={(p) => setLeleField({ page: p })} loadingId={loadingSectionId}
            gapfillId={gapfillLoadingId} onDoneCount={setDoneCount} />
        )}
      </div>

      <TipsPanel hidden={!isTips} />
    </div>
  );
}
