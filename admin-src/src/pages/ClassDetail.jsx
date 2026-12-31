import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { apiFetch, formatDate, API } from '../utils/api';
import { useToast } from '../contexts/ToastContext';
import { useConfirm } from '../components/ConfirmDialog';
import { useLatest } from '../hooks/useLatest';
import StudentPicker from './tuition/StudentPicker';
import { ClassProgressHero } from './classes/ClassProgress';
import { keyLabel } from './classes/classProgressUtils';
import ClassTuitionTab from './classes/ClassTuitionTab';
import ClassRoadmapTab from './classes/ClassRoadmapTab';
import ClassSpeakingExamTab from './classes/ClassSpeakingExamTab';
import ClassMessageModal from './classes/ClassMessageModal';
import { RemindModal } from './users/UserModals';
import { studentUrlFor, mockBundleUrls } from './classes/assignmentLinks';
import VocabListsField from './classes/VocabListsField';
import CustomWritingExamBuilder from './classes/CustomWritingExamBuilder';
import { LIST_MIN_WORDS, LIST_MAX_WORDS } from './classes/vocabListUtils';
import { levelBookName } from '../utils/levelBooks';
import ClassVocabBookCard from './classes/ClassVocabBookCard';

const MARK_OPTS = [
  { v: 'present', label: 'Có mặt', cls: 'badge-green' },
  { v: 'late', label: 'Đi trễ', cls: 'badge-yellow' },
  { v: 'excused', label: 'Vắng có phép', cls: 'badge-blue' },
  { v: 'absent', label: 'Vắng', cls: 'badge-red' },
];
const ENR_BADGE = { active: 'badge-green', warning: 'badge-yellow', failed: 'badge-red', completed: 'badge-blue', dropped: 'badge-gray' };
const ENR_LABEL = { active: 'Đang học', warning: 'Cảnh báo', failed: 'Rớt khóa', completed: 'Hoàn thành', dropped: 'Nghỉ học' };

const TABS = [
  { key: 'overview', label: '⚙️ Tổng quan' },
  { key: 'students', label: '👥 Học viên' },
  { key: 'sessions', label: '📅 Buổi học' },
  { key: 'attendance', label: '✅ Điểm danh' },
  { key: 'dashboard', label: '📊 Chuyên cần' },
  { key: 'assignments', label: '📚 Bài tập' },
  { key: 'roadmap', label: '🗺️ Lộ trình mẫu' },
  { key: 'speaking-exam', label: '🎤 Thi Speaking' },
  { key: 'tuition', label: '💰 Học phí' },
];

const RESOURCE_CATS = [
  { type: 'reading_test', label: 'Full đề Reading' },
  { type: 'listening_test', label: 'Full đề Listening' },
  { type: 'reading_practice', label: 'Bài lẻ Reading (Passage)' },
  { type: 'listening_practice', label: 'Bài lẻ Listening (Section)' },
  { type: 'listening_gapfill', label: 'Bài lẻ Listening (Gap-fill)' },
  { type: 'dictation', label: 'Dictation (Bài nghe lẻ)' },
  { type: 'dictation_drill', label: 'Dictation – Đánh vần tên / Số & mã số' },
  { type: 'writing_exam', label: 'Full đề Writing (Task 1+2)' },
  { type: 'task1_lesson', label: 'Khóa Task 1 Writing (Buổi học)' },
  { type: 'task2_course_lesson', label: 'Khóa Task 2 Writing (Buổi học)' },
  { type: 'writing_course_lesson', label: 'Khóa Writing theo sách (Buổi học)' },
  { type: 'speaking_course_lesson', label: 'Khóa học Speaking (Buổi học)' },
  { type: 'mindset_course_lesson', label: 'Khóa Mindset (Buổi học)' },
  { type: 'mindset_exam_speaking', label: 'Mindset – Speaking bài thi Giữa kỳ / Cuối kỳ' },
  { type: 'task1_practice', label: 'Đề Task 1 (Đề lẻ)' },
  { type: 'task2_practice', label: 'Đề Task 2 (Đề lẻ)' },
  { type: 'task2', label: 'Task 2 Luyện đề tuần' },
  { type: 'speaking_topic', label: 'Speaking forecast (Theo topic · Part 1 / Part 2+3)' },
  // Old one-question items — no longer offered in the picker (speaking_topic
  // replaced it), kept so assignments made before still show their label.
  { type: 'speaking', label: 'Speaking (Câu hỏi lẻ)' },
  { type: 'speaking_full_mock', label: 'Speaking thi thử full (Part 1+2+3)' },
  { type: 'grammar', label: 'Essential Grammar' },
  { type: 'vocabulary_lesson', label: 'Học Vocab Topics' },
  { type: 'mock_test', label: 'Full Mock Test (4 kỹ năng)' },
  { type: 'shadowing', label: 'Shadowing (Video)' },
  { type: 'listening_tip', label: 'Listening Tips (Bài giảng)' },
  { type: 'reading_tip', label: 'Reading Tips (Bài giảng)' },
  { type: 'writing_tip', label: 'Writing Tips (Bài giảng)' },
  { type: 'speaking_tip', label: 'Speaking Tips (Bài giảng)' },
  { type: 'vocab_unit', label: 'Học Paraphrase (Unit)' },
  { type: 'task2_template', label: 'Task 2 Templates' },
  { type: 'writing_practice', label: 'Viết câu giao tiếp (Chủ đề)' },
  { type: 'task1_skill', label: 'Task 1 Grammar (Luyện theo kỹ năng · 10 câu)' },
  { type: 'task1_grammar', label: 'Task 1 Grammar (Làm hết Bộ 1 + Bộ 2)' },
  { type: 'task1_grammar_set2', label: 'Task 1 Grammar – Bộ 2 (mới)' },
  { type: 'speaking_part2', label: 'Part 2 · 7 câu chuyện gốc' },
];
const RES_LABEL = Object.fromEntries(RESOURCE_CATS.map((r) => [r.type, r.label]));
// Types whose picker filters on the catalog row's meta (+ "Chọn tất cả"):
// Essential Grammar by lesson group, Mindset by "Mindset N · Unit M",
// Speaking by "Speaking Quyển N · Giai đoạn M".
const GROUP_FILTER_TYPES = new Set(['grammar', 'writing_course_lesson', 'speaking_course_lesson', 'mindset_course_lesson', 'mindset_exam_speaking']);
// The type dropdown, grouped by skill — each group has its own colour (and
// emoji) so a long list is quick to scan. Every RESOURCE_CATS type is in
// exactly one group — `types` are offered in the picker, `legacy` ones only
// keep their colour on assignments made before.
const RES_GROUPS = [
  { key: 'reading', label: '📖 READING', icon: '📖', color: '#1d4ed8', bg: '#eff6ff',
    types: ['reading_test', 'reading_practice', 'reading_tip'] },
  { key: 'listening', label: '🎧 LISTENING', icon: '🎧', color: '#047857', bg: '#ecfdf5',
    types: ['listening_test', 'listening_practice', 'listening_gapfill', 'dictation', 'dictation_drill', 'shadowing', 'listening_tip'] },
  { key: 'writing', label: '✍️ WRITING', icon: '✍️', color: '#c2410c', bg: '#fff7ed',
    types: ['writing_exam', 'writing_course_lesson', 'task1_lesson', 'task2_course_lesson', 'task1_practice', 'task2_practice', 'task2',
      'task1_skill', 'task1_grammar', 'task2_template', 'writing_practice', 'writing_tip'],
    // Bộ 2 on its own was merged into task1_grammar (2026-11-14).
    legacy: ['task1_grammar_set2'] },
  { key: 'speaking', label: '🗣️ SPEAKING', icon: '🗣️', color: '#7c3aed', bg: '#f5f3ff',
    types: ['speaking_course_lesson', 'speaking_part2', 'speaking_topic', 'speaking_full_mock', 'speaking_tip'], legacy: ['speaking'] },
  { key: 'vocab', label: '📚 TỪ VỰNG & NGỮ PHÁP', icon: '📚', color: '#be185d', bg: '#fdf2f8',
    types: ['vocabulary_lesson', 'vocab_unit', 'grammar'] },
  { key: 'mindset', label: '📗 MINDSET', icon: '📗', color: '#047857', bg: '#ecfdf5',
    types: ['mindset_course_lesson', 'mindset_exam_speaking'] },
  { key: 'mock', label: '🧪 THI THỬ', icon: '🧪', color: '#b91c1c', bg: '#fef2f2',
    types: ['mock_test'] },
];
const RES_GROUP_OF = Object.fromEntries(RES_GROUPS.flatMap((g) => [...g.types, ...(g.legacy || [])].map((t) => [t, g])));

// Full tests can be given part by part (backend Assignment resources[].parts).
const TEST_PARTS = {
  reading_test: { count: 3, unit: 'Passage' },
  listening_test: { count: 4, unit: 'Section' },
};
function partsText(type, parts) {
  const cfg = TEST_PARTS[type];
  return cfg && parts && parts.length ? `${cfg.unit} ${parts.join(', ')}` : '';
}
// Toggle part n in a pick (undefined = whole test). Never empties it; every
// part picked = the whole test again (undefined).
function toggledParts(parts, n, count) {
  const cur = parts && parts.length ? parts : Array.from({ length: count }, (_, i) => i + 1);
  const next = cur.includes(n) ? cur.filter((k) => k !== n) : [...cur, n].sort((a, b) => a - b);
  if (!next.length) return parts;
  return next.length === count ? undefined : next;
}

// Chips "Section 1 · 2 · 3 · 4" — filled = assigned. `disabled` greys them out.
function PartChips({ type, parts, onToggle, disabled, color = '#c2410c' }) {
  const cfg = TEST_PARTS[type];
  if (!cfg) return null;
  const on = (n) => !parts || !parts.length || parts.includes(n);
  return (
    <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
      {Array.from({ length: cfg.count }, (_, i) => i + 1).map((n) => (
        <button key={n} type="button" disabled={disabled} onClick={() => onToggle(n)}
          title={disabled ? '' : (on(n) ? `Bỏ ${cfg.unit} ${n}` : `Giao thêm ${cfg.unit} ${n}`)}
          style={{
            fontSize: 12, fontWeight: 700, padding: '3px 9px', borderRadius: 999, cursor: disabled ? 'not-allowed' : 'pointer',
            border: `1.5px solid ${disabled ? 'var(--border)' : color}`,
            background: disabled ? 'transparent' : (on(n) ? color : 'transparent'),
            color: disabled ? 'var(--text3)' : (on(n) ? '#fff' : color), opacity: disabled ? 0.6 : 1,
          }}>
          {cfg.unit} {n}
        </button>
      ))}
    </span>
  );
}

// Reading / Listening / full Writing items can be pinned to one mode (backend
// Assignment resources[].examMode): '' = student picks, else only that mode counts.
const EXAM_MODE_TYPES = new Set(['reading_test', 'listening_test', 'reading_practice', 'listening_practice', 'writing_exam']);
// Picking one of these also picks its companions — a Listening item's
// published gap-fill drill(s), a Part 2 story's vocab lesson — see addGapFillsFor.
const GAPFILL_SOURCE_TYPES = new Set(['listening_practice', 'listening_test', 'speaking_part2']);
const EXAM_MODES = [
  { value: '', label: 'HS tự chọn', color: '#6b7280' },
  { value: 'practice', label: '✏️ Luyện tập', color: '#0284c7' },
  { value: 'simulation', label: '🎯 Thi thật', color: '#dc2626' },
];
function examModeText(mode) {
  return mode === 'practice' ? '✏️ Luyện tập' : mode === 'simulation' ? '🎯 Thi thật' : '';
}

// "HS tự chọn · Luyện tập · Thi thật" — one pick (value null = none lit).
function ExamModeChips({ value, onChange }) {
  return (
    <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
      {EXAM_MODES.map((m) => {
        const on = value === m.value;
        return (
          <button key={m.value || 'any'} type="button" onClick={() => onChange(m.value)}
            style={{
              fontSize: 12, fontWeight: 700, padding: '3px 9px', borderRadius: 999, cursor: 'pointer',
              border: `1.5px solid ${m.color}`, background: on ? m.color : 'transparent', color: on ? '#fff' : m.color,
            }}>
            {m.label}
          </button>
        );
      })}
    </span>
  );
}

// The 5 default books by slot (backend utils/defaultVocabBooks.js) —
// "Sổ 1".."Sổ 5" until 2026-12-03. Since 2026-12-03 new homework no longer
// gets an automatic vocab round (50 từ Sổ 1 + 2, then Sổ 3 + 4 + 5): every
// student in a class already has the mandatory daily vocab session
// (📅 Học từ vựng mỗi ngày, 30 new words a session). Per-book goals can
// still be added by hand.
const BOOK_SLOT_NAMES = { 1: 'Reading', 2: 'Listening', 3: 'Writing', 4: 'Speaking', 5: 'Tổng hợp' };
const slotName = (n) => (BOOK_SLOT_NAMES[n] ? `Sổ ${BOOK_SLOT_NAMES[n]}` : `Sổ ${n}`);
// Task 2 weekly topics: essay-type badge in the assign picker (labels match
// pages/Task2Topics.jsx).
const ESSAY_TYPES = {
  advantages_disadvantages: { label: 'Adv & Disadv', color: '#2e7d32' },
  discuss_both_views: { label: 'Discuss Both Views', color: '#1565c0' },
  agree_disagree: { label: 'Agree/Disagree', color: '#7b1fa2' },
  cause_effect: { label: 'Cause & Effect', color: '#e65100' },
  cause_solution: { label: 'Cause & Solution', color: '#e65100' },
  effect_solution: { label: 'Effect & Solution', color: '#e65100' },
  positive_or_negative_development: { label: 'Positive/Negative', color: '#00838f' },
};
function EssayTypeBadge({ type }) {
  const t = ESSAY_TYPES[type];
  if (!t) return null;
  return (
    <span style={{ fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap', padding: '2px 8px', borderRadius: 999,
      color: t.color, background: `${t.color}1a`, border: `1px solid ${t.color}40` }}>{t.label}</span>
  );
}
// How each type auto-ticks as done — mirrors backend
// services/resourceCompletionService.js (scoreGate / passPercent / pass).
// Shadowing chủ đề of the IELTS Speaking videos (ShadowingLesson.category)
const SPEAKING_VIDEO_CATS = new Set(['ielts-part1', 'ielts-part2', 'ielts-part3', 'ielts-mock-test']);

const RES_RULE = {
  writing_exam: 'Đề Full Writing 60 phút (Task 1 + Task 2). Bấm "🧩 Tự ghép đề" để tự chọn 1 đề Task 1 + 1 đề Task 2. Chọn Luyện tập / Thi thật ở mục "Phần & chế độ làm bài" bên dưới. Tự tick khi học viên nộp đủ Task 1 ≥150 từ và Task 2 ≥250 từ (đúng chế độ đã giao).',
  reading_practice: 'Tự tick khi học viên đạt ≥50% số câu đúng.',
  listening_practice: 'Tự tick khi học viên đạt ≥50% số câu đúng.',
  listening_gapfill: 'Tự tick khi học viên điền đúng ≥18 chỗ trống (bài ít hơn 18 chỗ thì phải đúng hết).',
  reading_test: 'Tự tick khi đạt ≥50%.', listening_test: 'Tự tick khi đạt ≥50%.', dictation: 'Học viên chép chính tả từng câu của bài nghe. Tự tick khi đạt ≥50% số câu đúng.',
  dictation_drill: 'Học viên nghe và gõ lại tên được đánh vần / con số, mã số. Tự tick khi đạt ≥50% số câu đúng.',
  task1_lesson: 'Tự tick khi học viên làm hết mọi bài của buổi và các bài trắc nghiệm/điền từ đạt trung bình ≥70%. Đã học xong từ trước khi giao cũng tính.',
  task2_course_lesson: 'Tự tick khi học viên làm hết mọi bài của buổi và các bài trắc nghiệm/điền từ đạt trung bình ≥70%. Đã học xong từ trước khi giao cũng tính.',
  writing_course_lesson: 'Tự tick khi học viên làm hết mọi bài của buổi, các bài trắc nghiệm/điền từ đạt trung bình ≥70% VÀ nộp đủ các bài viết trọn của buổi (viết ở màn hình Đề lẻ; bài quá ngắn không tính). Đã học xong từ trước khi giao cũng tính.',
  speaking_course_lesson: 'Tự tick khi học viên làm hết mọi bài của buổi và các bài trắc nghiệm/điền từ đạt trung bình ≥70%. Đã học xong từ trước khi giao cũng tính.',
  mindset_course_lesson: 'Tự tick khi học viên làm hết mọi bài của buổi, các bài trắc nghiệm/điền từ đạt trung bình ≥70% VÀ mỗi bài Reading/Listening của buổi đạt ≥70% (lấy lần làm tốt nhất). Đã học xong từ trước khi giao cũng tính.',
  mindset_exam_speaking: 'Phần thi Speaking riêng của bài thi Mindset (3–5 phút, Part 1 + 2 + 3, không cần mã). Học viên bấm Bắt đầu là vào thi luôn; AI chấm, giáo viên duyệt điểm ở trang Bài thi Mindset › Speaking rồi học viên mới thấy điểm. Tự tick khi nộp bài đã trả lời đủ tất cả các câu (không xét điểm). Tự được tính là 🧪 Bài thi — không bị khóa bởi bài về nhà.',
  vocabulary_lesson: 'Tự tick khi đạt ≥70%.',
  shadowing: 'Tự tick khi điểm Shadowing (nói theo) của cả bài đạt ≥70% — mỗi câu lấy lần nói tốt nhất, câu chưa nói tính 0, cộng dồn các lần luyện. Bài giao trước 06/12/2026 vẫn tick khi mở video.',
  listening_tip: 'Tự tick khi học viên mở bài giảng.', reading_tip: 'Tự tick khi học viên mở bài giảng.',
  writing_tip: 'Tự tick khi học viên mở bài giảng.', speaking_tip: 'Tự tick khi học viên mở bài giảng.',
  vocab_unit: 'Tự tick khi học viên mở Unit.',
  task2: 'Tự tick khi học viên viết xong bài luận và nộp đủ ≥250 từ (làm xong phần luyện câu thôi thì chưa tính).',
  task2_template: 'Tự tick khi học viên học xong cả 5 bước của lộ trình VÀ thuộc ≥70% số câu (nhớ lại cả bài ở bước ④ hoặc Thi thử, làm sau khi giao bài).',
  writing_practice: 'Tự tick khi học viên làm ≥10 câu của chủ đề, đúng ≥70%.',
  task1_skill: 'Tự tick khi học viên làm ≥10 câu của kỹ năng này, đúng ≥70%.',
  task1_grammar: 'Mỗi dòng gồm câu của CẢ Bộ 1 + Bộ 2 của kỹ năng (13–36 câu tuỳ kỹ năng; dòng "Cả 7 kỹ năng" = cả ngân hàng ~160 câu). Link mở đúng các câu đó. Tự tick khi học viên làm hết các câu đó sau khi giao và đúng ≥70% (tính cả lần làm lại).',
  task1_grammar_set2: 'Link mở đúng các câu Bộ 2 của kỹ năng (5 câu; dòng "Cả 7 kỹ năng" = 35 câu). Tự tick khi học viên làm hết các câu đó sau khi giao và đúng ≥70% (tính cả lần làm lại).',
  grammar: 'Tự tick khi học viên làm hết mọi câu chấm điểm của bài (Mini Quiz + trắc nghiệm) và đúng ≥70%. Đáp án từng câu được lưu 3 tháng.',
  speaking_topic: 'Mỗi dòng là cả 1 chủ đề: Part 1 = mọi câu của topic; Part 2 = cue card + tự kèm luôn các câu Part 3 cùng chủ đề. Học viên bấm Bắt đầu sẽ trả lời lần lượt hết các câu trong 1 lượt. Tự tick khi trả lời đủ tất cả các câu (bỏ trống câu nào là chưa tính).',
  speaking_part2: 'Tự tick khi học viên thuộc ≥70% câu chuyện (mỗi câu của 7 khung nói: nhại đạt + dịch đúng). Đã học xong từ trước khi giao cũng tính.',
};
const ASG_STATUS = { not_started: 'badge-gray', in_progress: 'badge-blue', completed: 'badge-green', overdue: 'badge-red', not_applicable: 'badge-gray' };
const ASG_LABEL = { not_started: 'Chưa làm', in_progress: 'Đang làm', completed: 'Hoàn thành', overdue: 'Quá hạn', not_applicable: 'Vào lớp sau khi giao — không cần làm' };

export default function ClassDetail() {
  const { id } = useParams();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const active = TABS.find((t) => t.key === params.get('tab')) || TABS[0];
  const [cls, setCls] = useState(null);
  const [roster, setRoster] = useState([]);
  const [progress, setProgress] = useState(null);
  // id the last finished load was for — "loading" is derived from it, so
  // switching classes shows the spinner instead of the previous class.
  const [loadedFor, setLoadedFor] = useState(null);
  const [loadError, setLoadError] = useState(null);

  // A slow server (Render cold start) or a dropped request used to land on
  // "Không tìm thấy lớp" exactly like a real 404 — retry a cold start once
  // on its own, and only call it "not found" when the server says so.
  // Switching classes quickly: a late reply for the previous class is dropped
  // (it used to set loadedFor to the old id and leave "Đang tải…" for good).
  const latestId = useRef(id);
  const loadClass = (retried = false) => apiFetch(`/classes/${id}`)
    .then((d) => {
      if (latestId.current !== id) return;
      setCls(d.class); setRoster(d.roster || []); setProgress(d.progress || null); setLoadError(null); setLoadedFor(id);
    })
    .catch((e) => {
      if (latestId.current !== id) return;
      if (e.coldStart && !retried) return loadClass(true);
      setLoadError(e);
      setLoadedFor(id);
      toast(e.message, 'error');
    });
  const loadClassRef = useLatest(loadClass);
  useEffect(() => { latestId.current = id; loadClassRef.current(); }, [id, loadClassRef]);
  const reload = () => loadClass();

  if (loadedFor !== id) return <div className="route-loading">Đang tải…</div>;
  // a failed load right after switching classes must not show the old one
  const current = cls && String(cls._id) === String(id) ? cls : null;
  if (!current && loadError && loadError.status !== 404 && loadError.status !== 403) {
    return (
      <div className="section-header">
        <div>
          <h2 className="section-title">Không tải được lớp</h2>
          <div style={{ fontSize: 13, color: 'var(--text3)', margin: '4px 0 12px' }}>{loadError.message}</div>
          <button className="btn btn-primary" onClick={() => { setLoadedFor(null); loadClass(); }}>Thử lại</button>
        </div>
      </div>
    );
  }
  if (!current) return <div className="section-header"><h2 className="section-title">{loadError?.status === 403 ? loadError.message : 'Không tìm thấy lớp'}</h2></div>;

  const kpi = {
    total: roster.length,
    active: roster.filter((r) => r.status === 'active').length,
    warning: roster.filter((r) => r.status === 'warning').length,
    failed: roster.filter((r) => r.status === 'failed').length,
  };
  const dateRange = [cls.startDate, cls.endDate].filter(Boolean).map((d) => formatDate(d).slice(0, 10)).join(' – ');
  const goTab = (key, extra = {}) => setParams(key === 'overview' ? {} : { tab: key, ...extra }, { replace: true });

  return (
    <>
      <div className="section-header">
        <div>
          <h2 className="section-title">
            <Link to="/classes" style={{ color: 'var(--text3)', textDecoration: 'none' }}>Lớp</Link> › {cls.name}
            {cls.status === 'archived' && <span className="badge badge-gray" style={{ marginLeft: 8 }}>Lưu trữ</span>}
          </h2>
          {(cls.courseName || dateRange || cls.startTime || cls.vocabLevelKey) && (
            <div style={{ fontSize: 13, color: 'var(--text3)', marginTop: 4 }}>
              {[cls.courseName, dateRange, cls.startTime ? `🕒 ${cls.startTime}` : '', cls.vocabLevelKey ? `📘 ${levelBookName(cls.vocabLevelKey)}` : ''].filter(Boolean).join(' · ')}
            </div>
          )}
        </div>
      </div>

      <ClassVocabBookCard cls={cls} onSaved={reload} />

      <ClassProgressHero progress={progress}
        onTakeAttendance={(sid) => goTab('attendance', { session: sid })}
        onGoSessions={() => goTab('sessions')} />

      <div className="stats-row cp-stats" style={{ marginBottom: 20 }}>
        <div className="stat-card blue"><div className="stat-label">Sĩ số lớp</div><div className="stat-value">{kpi.total}</div></div>
        <div className="stat-card green"><div className="stat-label">Đang học</div><div className="stat-value">{kpi.active}</div></div>
        <div className="stat-card yellow"><div className="stat-label">Cảnh báo</div><div className="stat-value">{kpi.warning}</div></div>
        <div className="stat-card red"><div className="stat-label">Rớt khóa</div><div className="stat-value">{kpi.failed}</div></div>
      </div>

      <div className="inner-tabs-nav" style={{ marginBottom: 18 }}>
        {TABS.map((t) => (
          <button key={t.key} className={`inner-tab${t.key === active.key ? ' active' : ''}`}
            onClick={() => goTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      {active.key === 'overview' && <OverviewTab cls={cls} onSaved={reload} />}
      {active.key === 'students' && <StudentsTab cls={cls} roster={roster} onChange={reload} />}
      {active.key === 'sessions' && <SessionsTab cls={cls} onChange={reload} />}
      {active.key === 'attendance' && <AttendanceTab key={params.get('session') || ''} cls={cls} initialSessionId={params.get('session') || ''} onSaved={reload} />}
      {active.key === 'dashboard' && <DashboardTab cls={cls} />}
      {active.key === 'assignments' && <AssignmentsTab cls={cls} />}
      {active.key === 'roadmap' && <ClassRoadmapTab cls={cls} />}
      {active.key === 'speaking-exam' && <ClassSpeakingExamTab cls={cls} roster={roster} />}
      {active.key === 'tuition' && <ClassTuitionTab cls={cls} />}
    </>
  );
}

// ── Overview + policy ────────────────────────────────────────────────

function OverviewTab({ cls, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(() => ({
    name: cls.name || '', courseName: cls.courseName || '',
    startDate: cls.startDate ? cls.startDate.slice(0, 10) : '',
    endDate: cls.endDate ? cls.endDate.slice(0, 10) : '',
    durationMonths: cls.durationMonths ?? '', totalSessions: cls.totalSessions ?? '',
    sessionsPerWeek: cls.sessionsPerWeek ?? '', sessionsPerMonth: cls.sessionsPerMonth ?? '',
    startTime: cls.startTime || '',
    policy: { ...cls.policy },
  }));
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  // Changing the allowed absences re-derives the warn threshold as half of it
  // (owner's rule: remind from the half-way mark) — still editable after.
  const setP = (k) => (e) => setForm((f) => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    const policy = { ...f.policy, [k]: v };
    if (k === 'maxAbsencesAllowed' && v !== '' && Number(v) >= 0) policy.warnThreshold = Number(v) / 2;
    return { ...f, policy };
  });

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch(`/classes/${cls._id}`, { method: 'PUT', body: JSON.stringify(form) });
      toast('Đã lưu');
      onSaved();
    } catch (err) { toast(err.message, 'error'); }
    finally { setSaving(false); }
  }

  async function toggleArchive() {
    try {
      await apiFetch(`/classes/${cls._id}/status`, { method: 'POST', body: JSON.stringify({ status: cls.status === 'archived' ? 'active' : 'archived' }) });
      toast(cls.status === 'archived' ? 'Đã mở lại lớp' : 'Đã lưu trữ lớp');
      onSaved();
    } catch (err) { toast(err.message, 'error'); }
  }

  return (
    <form onSubmit={save} style={{ maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="form-group" style={{ marginBottom: 0 }}>
        <label className="form-label">Tên lớp</label>
        <input className="form-input" value={form.name} onChange={set('name')} required />
      </div>
      <div className="form-group" style={{ marginBottom: 0 }}>
        <label className="form-label">Khóa học</label>
        <input className="form-input" value={form.courseName} onChange={set('courseName')} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Ngày bắt đầu</label>
          <input className="form-input" type="date" value={form.startDate} onChange={set('startDate')} />
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Ngày kết thúc</label>
          <input className="form-input" type="date" value={form.endDate} onChange={set('endDate')} />
        </div>
      </div>
      <div className="cp-time-box">
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">🕒 Giờ vào học</label>
          <input className="form-input" type="time" value={form.startTime} onChange={set('startTime')} style={{ width: 140 }} />
        </div>
        <div className="cp-time-hint">
          <b>Tự động điểm danh:</b> tới giờ này mà buổi học hôm đó chưa được điểm danh, hệ thống sẽ tự đánh dấu
          <b> tất cả học viên có mặt</b>. Bạn vẫn sửa lại được bất cứ lúc nào ở tab Điểm danh.
          {!form.startTime && <> Chưa đặt giờ → hệ thống tự điểm danh vào <b>cuối ngày học (23:59)</b>.</>}
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 12 }}>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Số tháng</label>
          <input className="form-input" type="number" min={0} value={form.durationMonths} onChange={set('durationMonths')} />
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Tổng số buổi</label>
          <input className="form-input" type="number" min={1} value={form.totalSessions} onChange={set('totalSessions')} />
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Buổi / tuần</label>
          <input className="form-input" type="number" min={0} value={form.sessionsPerWeek} onChange={set('sessionsPerWeek')} />
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Buổi / tháng</label>
          <input className="form-input" type="number" min={0} value={form.sessionsPerMonth} onChange={set('sessionsPerMonth')} />
        </div>
      </div>

      <fieldset style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
        <legend style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)', padding: '0 6px' }}>Quy định chuyên cần</legend>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Số buổi được phép nghỉ (rớt nếu vượt)</label>
            <input className="form-input" type="number" min={0} value={form.policy.maxAbsencesAllowed} onChange={setP('maxAbsencesAllowed')} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Ngưỡng nhắc nhở / cảnh báo (buổi) — mặc định ½ số buổi được phép</label>
            <input className="form-input" type="number" min={0} step={0.5} value={form.policy.warnThreshold ?? ''} onChange={setP('warnThreshold')} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Số lần trễ = 1 buổi vắng</label>
            <input className="form-input" type="number" min={1} value={form.policy.lateToAbsenceRatio} onChange={setP('lateToAbsenceRatio')} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Đến muộn quá (phút) = trễ</label>
            <input className="form-input" type="number" min={0} value={form.policy.lateThresholdMinutes} onChange={setP('lateThresholdMinutes')} />
          </div>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', color: 'var(--text2)', marginTop: 10 }}>
          <input type="checkbox" checked={!!form.policy.excusedCountsAsAbsence} onChange={setP('excusedCountsAsAbsence')} /> Vắng có phép vẫn tính vào giới hạn nghỉ
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', color: 'var(--text2)', marginTop: 6 }}>
          <input type="checkbox" checked={!!form.policy.failOnExceed} onChange={setP('failOnExceed')} /> Tự động đánh dấu "Rớt khóa" khi vượt giới hạn
        </label>
      </fieldset>

      <fieldset style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
        <legend style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)', padding: '0 6px' }}>Quy định bài tập</legend>
        <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 10 }}>
          Tính trên số bài tập ĐANG quá hạn &amp; chưa đạt (≥70% điểm; Reading/Listening ≥50%; Gap-fill ≥18 câu đúng) của học viên trong lớp này — số này tự cập nhật mỗi đêm và mỗi khi điểm danh/bài tập thay đổi.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Ngưỡng cảnh báo (bài)</label>
            <input className="form-input" type="number" min={1} value={form.policy.homeworkWarnThreshold} onChange={setP('homeworkWarnThreshold')} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Số bài thiếu tối đa (rớt nếu vượt)</label>
            <input className="form-input" type="number" min={1} value={form.policy.homeworkFailThreshold} onChange={setP('homeworkFailThreshold')} />
          </div>
          <div className="form-group" style={{ marginBottom: 0, gridColumn: '1 / -1' }}>
            <label className="form-label">Khoá bài mới khi còn hơn … bài cũ quá hạn</label>
            <input className="form-input" type="number" min={0} value={form.policy.homeworkLockThreshold ?? 2} onChange={setP('homeworkLockThreshold')} />
            <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>
              Mặc định 2: học viên còn từ 3 bài cũ đã quá hạn mà chưa xong thì các bài mới hơn bị khoá cho tới khi làm bù. Bài còn hạn không tính. 0 = còn 1 bài quá hạn là khoá.
            </div>
          </div>
        </div>
      </fieldset>

      <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Đang lưu...' : '💾 Lưu thay đổi'}</button>
        <button type="button" className="btn btn-ghost" onClick={toggleArchive}>{cls.status === 'archived' ? 'Mở lại lớp' : 'Lưu trữ lớp'}</button>
      </div>
    </form>
  );
}

// ── Students / roster ────────────────────────────────────────────────

export function StudentsTab({ cls, roster, onChange }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [pickedId, setPickedId] = useState('');
  const [pool, setPool] = useState([]);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState(() => new Set()); // enrollmentIds ticked for "Nhắn tin"
  const [messageTo, setMessageTo] = useState(null); // roster rows the compose modal sends to
  const [remindTo, setRemindTo] = useState(null); // roster rows for "🔔 Nhắc nhở học tập"
  const togglePick = (id) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pickedRows = roster.filter((e) => picked.has(e.enrollmentId));
  // Nobody ticked → only the students who owe homework: each reminder counts
  // towards the red banner (≥ 3), so those who are up to date are left out.
  const owingRows = roster.filter((e) => ['active', 'warning', 'failed'].includes(e.status) && e.stats?.homeworkMissedCount > 0);
  const remindRows = pickedRows.length ? pickedRows : owingRows;
  const allPicked = roster.length > 0 && pickedRows.length === roster.length;

  // Same searchable picker as Học phí / Tin nhắn (tuition/StudentPicker) —
  // server-side search over ALL students (not just this class's roster),
  // 50 rows per query instead of preloading the whole user base.
  const searchStudents = useCallback(async (q) => {
    try {
      const d = await apiFetch(`/admin/users?role=student&limit=50${q ? `&search=${encodeURIComponent(q)}` : ''}`);
      setPool(d.users || []);
    } catch { /* ignore */ }
  }, []);
  // Already-enrolled students would just 409 ("đã ở trong lớp") if picked —
  // filter them out of the dropdown instead of letting the admin hit that.
  const enrolledIds = new Set(roster.map((r) => String(r.studentId)));
  const pickablePool = pool.filter((s) => !enrolledIds.has(String(s._id)));

  async function add(studentId) {
    if (!studentId) return;
    setPickedId(studentId);
    setAdding(true);
    try {
      const d = await apiFetch(`/classes/${cls._id}/students`, { method: 'POST', body: JSON.stringify({ userId: studentId }) });
      setPickedId('');
      // Keep "Đang thêm..." up until the roster (and the Sĩ số KPI computed
      // from it) has actually reloaded — getClass recomputes every student's
      // stats first, so it can lag the add by a few seconds and the count
      // looked stuck in the meantime.
      await onChange();
      toast(d.added?.length ? `Đã thêm ${d.added.length} học viên` : 'Không thêm được');
    } catch (err) { toast(err.message, 'error'); }
    finally { setAdding(false); }
  }

  function remove(enr) {
    confirm(`Xoá "${enr.student.name || enr.student.username}" khỏi lớp? Lịch sử điểm danh vẫn được giữ lại.`, async () => {
      try {
        await apiFetch(`/classes/${cls._id}/students/${enr.enrollmentId}`, { method: 'DELETE' });
        await onChange();
        toast('Đã xoá khỏi lớp');
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  async function setStatus(enr, status) {
    try {
      await apiFetch(`/classes/${cls._id}/students/${enr.enrollmentId}/status`, { method: 'PUT', body: JSON.stringify({ status }) });
      toast('Đã cập nhật trạng thái');
      onChange();
    } catch (err) { toast(err.message, 'error'); }
  }

  return (
    <>
      <div className="filter-bar" style={{ marginBottom: 16, display: 'flex', gap: 10, alignItems: 'center' }}>
        <div style={{ width: 320 }}>
          <StudentPicker students={pickablePool} value={pickedId} onChange={add} onSearch={searchStudents} />
        </div>
        {adding && <span style={{ fontSize: 12.5, color: 'var(--text3)' }}>Đang thêm...</span>}
        {roster.length > 0 && (
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost btn-sm" disabled={!remindRows.length}
              title={remindRows.length ? 'Gửi nhắc nhở học tập — từ 3 lần học viên thấy cảnh báo trên mọi trang' : 'Không ai thiếu bài tập — tick chọn học viên muốn nhắc'}
              onClick={() => setRemindTo(remindRows)}>
              🔔 {pickedRows.length ? `Nhắc nhở ${pickedRows.length} học viên đã chọn` : `Nhắc nhở học viên thiếu bài (${owingRows.length})`}
            </button>
            <button type="button" className="btn btn-primary btn-sm"
              onClick={() => setMessageTo(pickedRows.length ? pickedRows : roster)}>
              ✉️ {pickedRows.length ? `Nhắn tin cho ${pickedRows.length} học viên đã chọn` : 'Nhắn tin cho cả lớp'}
            </button>
          </div>
        )}
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th style={{ width: 32 }}>
                <input type="checkbox" title="Chọn tất cả để nhắn tin / nhắc nhở" checked={allPicked}
                  onChange={() => setPicked(allPicked ? new Set() : new Set(roster.map((e) => e.enrollmentId)))} />
              </th>
              <th>HỌC VIÊN</th><th>ĐÃ HỌC</th><th>ĐÃ NGHỈ</th><th>TRỄ</th><th>CHUYÊN CẦN</th><th>CÒN ĐƯỢC NGHỈ</th><th>BT THIẾU</th><th>TRẠNG THÁI</th><th></th>
            </tr>
          </thead>
          <tbody>
            {roster.length === 0
              ? <tr><td colSpan={10} className="table-empty">Chưa có học viên</td></tr>
              : roster.map((e) => {
                const s = e.stats || {};
                const absent = (s.absentUnexcused || 0) + (s.absentExcused || 0);
                return (
                  <tr key={e.enrollmentId}>
                    <td><input type="checkbox" checked={picked.has(e.enrollmentId)} onChange={() => togglePick(e.enrollmentId)} /></td>
                    <td>
                      <strong>{e.student.name || e.student.username}</strong>
                      <div style={{ fontSize: 11, color: 'var(--text3)' }}>{e.student.email}</div>
                      {e.student.studyReminderCount > 0 && (
                        <span className={`badge ${e.student.studyReminderCount >= 3 ? 'badge-red' : 'badge-gray'}`} style={{ marginTop: 4 }}>🔔 Đã nhắc {e.student.studyReminderCount} lần</span>
                      )}
                    </td>
                    <td style={{ fontSize: 13 }}>{s.attendedCount || 0}/{s.heldSessions || 0}</td>
                    <td style={{ fontSize: 13 }}>{absent}{s.absentExcused ? ` (${s.absentExcused} có phép)` : ''}</td>
                    <td style={{ fontSize: 13 }}>{s.lateCount || 0}</td>
                    <td style={{ fontSize: 13 }}>{s.heldSessions ? `${s.attendanceRate || 0}%` : '—'}</td>
                    <td style={{ fontSize: 13 }}>{s.remainingAllowed ?? '–'}</td>
                    <td style={{ fontSize: 13 }}>
                      {s.homeworkMissedCount || 0}
                      {s.homeworkLateCount ? <div style={{ fontSize: 11, color: 'var(--text3)' }} title="Bài làm bù sau hạn — cứ 2 bài nộp trễ tính là 1 bài thiếu">{s.homeworkOverdueCount || 0} quá hạn · {s.homeworkLateCount} nộp trễ</div> : null}
                    </td>
                    <td>
                      <span className={`badge ${ENR_BADGE[e.status] || 'badge-gray'}`}><span className="dot" />{ENR_LABEL[e.status] || e.status}</span>
                      {e.statusReason && <div style={{ fontSize: 10, color: 'var(--text3)', marginTop: 2 }}>{e.statusReason}</div>}
                    </td>
                    <td>
                      <div className="row-actions">
                        <select className="form-input" style={{ width: 130, fontSize: 12, padding: '4px 6px' }} value=""
                          onChange={(ev) => { if (ev.target.value) setStatus(e, ev.target.value); }}>
                          <option value="">Đặt trạng thái…</option>
                          <option value="active">Đang học (auto)</option>
                          <option value="completed">Hoàn thành</option>
                          <option value="dropped">Nghỉ học</option>
                        </select>
                        <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setRemindTo([e])} title="Nhắc nhở học tập" aria-label={`Nhắc nhở học tập ${e.student.name || e.student.username}`}>🔔</button>
                        <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setMessageTo([e])} title="Nhắn tin riêng">✉️</button>
                        <button className="btn btn-danger btn-sm btn-icon" onClick={() => remove(e)} title="Xoá khỏi lớp">🗑</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      {messageTo && (
        <ClassMessageModal cls={cls} recipients={messageTo}
          onClose={() => setMessageTo(null)} onSent={() => setPicked(new Set())} />
      )}
      {remindTo && (
        <RemindModal users={remindTo.map((e) => e.student)}
          onClose={() => setRemindTo(null)} onSaved={() => { setPicked(new Set()); onChange(); }} />
      )}
    </>
  );
}

// ── Sessions ─────────────────────────────────────────────────────────

const WEEKDAYS = [
  { v: 0, label: 'CN' }, { v: 1, label: 'T2' }, { v: 2, label: 'T3' }, { v: 3, label: 'T4' },
  { v: 4, label: 'T5' }, { v: 5, label: 'T6' }, { v: 6, label: 'T7' },
];

function SessionsTab({ cls, onChange }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [sessions, setSessions] = useState([]);
  const [progress, setProgress] = useState(null);
  const [loading, setLoading] = useState(true);
  const [wiping, setWiping] = useState(false);
  const [form, setForm] = useState({ date: '', topic: '', type: 'regular', makeupForSessionId: '', status: 'scheduled', startTime: '' });
  const [gen, setGen] = useState({
    weekdays: [], startDate: cls.startDate ? cls.startDate.slice(0, 10) : '', endDate: cls.endDate ? cls.endDate.slice(0, 10) : '',
  });
  const [generating, setGenerating] = useState(false);

  const load = () => apiFetch(`/classes/${cls._id}/sessions`)
    .then((d) => { setSessions(d.sessions || []); setProgress(d.progress || null); })
    .catch((e) => toast(e.message, 'error'))
    .finally(() => setLoading(false));
  const loadRef = useLatest(load);
  useEffect(() => { loadRef.current(); }, [cls._id, loadRef]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function create(e) {
    e.preventDefault();
    try {
      await apiFetch(`/classes/${cls._id}/sessions`, { method: 'POST', body: JSON.stringify(form) });
      toast('Đã tạo buổi học');
      setForm({ date: '', topic: '', type: 'regular', makeupForSessionId: '', status: 'scheduled', startTime: '' });
      load();
      onChange?.();
    } catch (err) { toast(err.message, 'error'); }
  }

  async function updateStatus(s, status) {
    try {
      await apiFetch(`/classes/${cls._id}/sessions/${s._id}`, { method: 'PUT', body: JSON.stringify({ status }) });
      toast('Đã cập nhật buổi học');
      load();
      onChange?.();
    } catch (err) { toast(err.message, 'error'); }
  }

  function toggleWeekday(v) {
    setGen((g) => ({ ...g, weekdays: g.weekdays.includes(v) ? g.weekdays.filter((x) => x !== v) : [...g.weekdays, v] }));
  }

  async function generate(e) {
    e.preventDefault();
    if (!gen.weekdays.length) return toast('Chọn ít nhất một ngày trong tuần', 'error');
    if (!gen.startDate || !gen.endDate) return toast('Cần ngày khai giảng và kết thúc', 'error');
    setGenerating(true);
    try {
      const d = await apiFetch(`/classes/${cls._id}/sessions/generate`, { method: 'POST', body: JSON.stringify(gen) });
      toast(d.created ? `Đã tạo ${d.created} buổi học` : 'Không có buổi mới nào được tạo (đã có sẵn hết trong khoảng ngày này)');
      load();
      if (d.created) onChange?.(); // header progress (Tuần / Buổi) reads the new schedule
    } catch (err) { toast(err.message, 'error'); }
    finally { setGenerating(false); }
  }

  const scheduledCount = sessions.filter((s) => s.status === 'scheduled').length;
  const heldCount = sessions.filter((s) => s.status === 'held').length;

  function wipeSchedule() {
    if (!scheduledCount) return;
    const msg = heldCount > 0
      ? `Xoá ${scheduledCount} buổi "Dự kiến" để tạo lại lịch mới? ${heldCount} buổi "Đã học" và toàn bộ điểm danh được GIỮ NGUYÊN. Không thể hoàn tác.`
      : `Xoá toàn bộ ${scheduledCount} buổi "Dự kiến"? Dùng khi cần tạo lại lịch tự động. Không thể hoàn tác.`;
    confirm(msg, async () => {
      setWiping(true);
      try {
        const d = await apiFetch(`/classes/${cls._id}/sessions`, { method: 'DELETE', body: JSON.stringify({ scope: 'scheduled' }) });
        toast(`Đã xoá ${d.deleted} buổi Dự kiến`);
        load();
        if (d.deleted) onChange?.();
      } catch (err) { toast(err.message, 'error'); }
      finally { setWiping(false); }
    });
  }

  return (
    <>
      <form onSubmit={generate} className="filter-bar" style={{ marginBottom: 16, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Lịch học trong tuần</label>
          <div style={{ display: 'flex', gap: 4 }}>
            {WEEKDAYS.map((w) => (
              <button key={w.v} type="button" onClick={() => toggleWeekday(w.v)}
                className={`btn btn-sm ${gen.weekdays.includes(w.v) ? 'btn-primary' : 'btn-ghost'}`} style={{ padding: '6px 10px' }}>
                {w.label}
              </button>
            ))}
          </div>
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Từ ngày</label>
          <input className="form-input" type="date" value={gen.startDate} onChange={(e) => setGen((g) => ({ ...g, startDate: e.target.value }))} required />
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Đến ngày</label>
          <input className="form-input" type="date" value={gen.endDate} onChange={(e) => setGen((g) => ({ ...g, endDate: e.target.value }))} required />
        </div>
        <button className="btn btn-primary" disabled={generating}>{generating ? 'Đang tạo...' : '🗓️ Tạo lịch tự động'}</button>
        <button type="button" className="btn btn-ghost" disabled={wiping || !scheduledCount} onClick={wipeSchedule}
          title={scheduledCount ? `Xoá ${scheduledCount} buổi Dự kiến` : 'Không có buổi Dự kiến để xoá'}>
          {wiping ? 'Đang xoá...' : `🗑️ Xoá lịch cũ${scheduledCount ? ` (${scheduledCount})` : ''}`}
        </button>
        <span style={{ fontSize: 11.5, color: 'var(--text3)', flexBasis: '100%' }}>
          Tự động tạo buổi học (trạng thái "Dự kiến") vào các ngày đã chọn trong khoảng thời gian trên — bỏ qua ngày đã có buổi sẵn, không tạo trùng.
          {' '}<b>Xoá lịch cũ</b> gỡ toàn bộ buổi "Dự kiến" để bạn tạo lại — buổi "Đã học" và điểm danh không bị ảnh hưởng.
        </span>
      </form>

      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.5px', margin: '4px 0 10px' }}>
        Hoặc thêm 1 buổi thủ công (buổi bù, buổi lẻ ngoài lịch cố định...)
      </div>
      <form onSubmit={create} className="filter-bar" style={{ marginBottom: 16, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Ngày *</label>
          <input className="form-input" type="date" value={form.date} onChange={set('date')} required />
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Giờ học</label>
          <input className="form-input" type="time" value={form.startTime} onChange={set('startTime')} title={cls.startTime ? `Để trống = giờ của lớp (${cls.startTime})` : 'Để trống = giờ của lớp'} />
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Nội dung</label>
          <input className="form-input" value={form.topic} onChange={set('topic')} placeholder="Unit 3 — Reading skills" style={{ minWidth: 220 }} />
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Loại</label>
          <select className="form-input" value={form.type} onChange={set('type')}>
            <option value="regular">Buổi thường</option>
            <option value="makeup">Buổi học bù</option>
          </select>
        </div>
        {form.type === 'makeup' && (
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Bù cho buổi</label>
            <select className="form-input" value={form.makeupForSessionId} onChange={set('makeupForSessionId')} required>
              <option value="">— chọn buổi gốc —</option>
              {sessions.filter((s) => s.type === 'regular').map((s) => (
                <option key={s._id} value={s._id}>Buổi {s.sessionNumber} — {formatDate(s.date).slice(0, 10)}</option>
              ))}
            </select>
          </div>
        )}
        <button className="btn btn-primary">+ Tạo buổi</button>
      </form>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>BUỔI</th><th>TUẦN</th><th>NGÀY</th><th>NỘI DUNG</th><th>LOẠI</th><th>ĐÃ ĐIỂM DANH</th><th>TRẠNG THÁI</th><th></th></tr>
          </thead>
          <tbody>
            {loading ? <tr><td colSpan={8} className="table-empty">Đang tải...</td></tr>
              : sessions.length === 0 ? <tr><td colSpan={8} className="table-empty">Chưa có buổi học</td></tr>
              : sessions.map((s) => {
                const key = new Date(s.date).toISOString().slice(0, 10);
                const today = progress?.today;
                const week = progress?.startDate ? Math.floor((Date.parse(key) - Date.parse(progress.startDate)) / 6048e5) + 1 : null;
                const isToday = today && key === today;
                const overdue = today && key < today && s.status === 'scheduled';
                const isCurrentWeek = week && progress?.phase === 'ongoing' && progress.currentWeek === week;
                return (
                <tr key={s._id} className={`cp-srow${isToday ? ' cp-srow--today' : ''}${isCurrentWeek ? ' cp-srow--week' : ''}${s.status === 'cancelled' ? ' cp-srow--off' : ''}`}>
                  <td><strong>{s.sessionNumber}</strong>{isToday && <span className="cp-today-tag">Hôm nay</span>}</td>
                  <td style={{ fontSize: 13 }}>{week && week > 0 ? `Tuần ${week}` : '–'}</td>
                  <td style={{ fontSize: 13 }}>
                    {keyLabel(key)}/{key.slice(0, 4)}
                    {(s.startTime || cls.startTime) && <div style={{ fontSize: 11, color: 'var(--text3)' }}>🕒 {s.startTime || cls.startTime}</div>}
                  </td>
                  <td style={{ fontSize: 13 }}>{s.topic || '–'}</td>
                  <td style={{ fontSize: 13 }}>{s.type === 'makeup' ? '🔁 Học bù' : 'Thường'}</td>
                  <td style={{ fontSize: 13 }}>
                    {s.markedCount || 0}
                    {s.autoMarkedAt && !s.attendanceTakenBy && <span className="cp-auto" title={`Hệ thống tự điểm danh lúc ${formatDate(s.autoMarkedAt)}`}>tự động</span>}
                  </td>
                  <td>
                    <span className={`badge ${s.status === 'held' ? 'badge-green' : s.status === 'cancelled' ? 'badge-gray' : overdue ? 'badge-yellow' : 'badge-blue'}`}>
                      <span className="dot" />{s.status === 'held' ? 'Đã học' : s.status === 'cancelled' ? 'Đã huỷ' : overdue ? 'Chưa điểm danh' : 'Dự kiến'}
                    </span>
                  </td>
                  <td>
                    <div className="row-actions">
                      {s.status !== 'held' && <button className="btn btn-ghost btn-sm" onClick={() => updateStatus(s, 'held')}>Đánh dấu đã học</button>}
                      {s.status !== 'cancelled' && <button className="btn btn-ghost btn-sm" onClick={() => updateStatus(s, 'cancelled')}>Huỷ</button>}
                    </div>
                  </td>
                </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ── Attendance grid ──────────────────────────────────────────────────

function AttendanceTab({ cls, initialSessionId = '', onSaved }) {
  const toast = useToast();
  const [sessions, setSessions] = useState([]);
  const [sessionId, setSessionId] = useState('');
  const [current, setCurrent] = useState(null);
  const [roster, setRoster] = useState([]);
  const [marks, setMarks] = useState({}); // enrollmentId -> { status, lateMinutes, note }
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const fetchSessions = () => apiFetch(`/classes/${cls._id}/sessions`).then((d) => {
    const list = (d.sessions || []).filter((s) => s.status !== 'cancelled');
    setSessions(list);
    return d;
  });

  // On opening / switching class only — initialSessionId is read, not watched.
  const openClassRef = useLatest(() => {
    fetchSessions().then((d) => {
      const list = (d.sessions || []).filter((s) => s.status !== 'cancelled');
      // Deep link from the header ("Điểm danh ngay" / week strip), else
      // today's session if there is one.
      const today = d.progress?.today;
      const pick = list.find((s) => s._id === initialSessionId)
        || (today && list.find((s) => new Date(s.date).toISOString().slice(0, 10) === today));
      if (pick) loadSession(pick._id);
    }).catch(() => {});
  });
  useEffect(() => { openClassRef.current(); }, [cls._id, openClassRef]);

  // Switching sessions quickly: only the latest pick may fill the grid.
  const latestPick = React.useRef('');
  function loadSession(sid) {
    setSessionId(sid);
    latestPick.current = sid;
    if (!sid) { setRoster([]); setCurrent(null); return; }
    setLoading(true);
    apiFetch(`/classes/${cls._id}/sessions/${sid}/attendance`)
      .then((d) => {
        if (latestPick.current !== sid) return;
        setCurrent(d.session || null);
        setRoster(d.roster || []);
        const m = {};
        (d.roster || []).forEach((r) => { m[r.enrollmentId] = { status: r.status || 'present', lateMinutes: r.lateMinutes || '', note: r.note || '' }; });
        setMarks(m);
      })
      .catch((e) => { if (latestPick.current === sid) toast(e.message, 'error'); })
      .finally(() => { if (latestPick.current === sid) setLoading(false); });
  }

  const setMark =(eid, patch) => setMarks((m) => ({ ...m, [eid]: { ...m[eid], ...patch } }));
  const bulkSet = (status) => setMarks((m) => {
    const next = { ...m };
    roster.forEach((r) => { next[r.enrollmentId] = { ...next[r.enrollmentId], status }; });
    return next;
  });

  async function save() {
    setSaving(true);
    try {
      const payload = roster.map((r) => ({
        enrollmentId: r.enrollmentId,
        status: marks[r.enrollmentId]?.status || 'present',
        lateMinutes: marks[r.enrollmentId]?.lateMinutes ? Number(marks[r.enrollmentId].lateMinutes) : undefined,
        note: marks[r.enrollmentId]?.note || '',
      }));
      const d = await apiFetch(`/classes/${cls._id}/sessions/${sessionId}/attendance`, { method: 'PUT', body: JSON.stringify({ marks: payload }) });
      setRoster(d.roster || []);
      setCurrent(d.session || null);
      toast('Đã lưu điểm danh');
      fetchSessions().catch(() => {}); // the ✓ next to this session in the picker
      onSaved?.();
    } catch (err) { toast(err.message, 'error'); }
    finally { setSaving(false); }
  }

  return (
    <>
      <div className="filter-bar" style={{ marginBottom: 16, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <select className="form-input" value={sessionId} onChange={(e) => loadSession(e.target.value)} style={{ minWidth: 280 }}>
          <option value="">— chọn buổi học để điểm danh —</option>
          {sessions.map((s) => (
            <option key={s._id} value={s._id}>
              Buổi {s.sessionNumber} — {formatDate(s.date).slice(0, 10)}{s.type === 'makeup' ? ' (học bù)' : ''}{s.markedCount ? (s.autoMarkedAt && !s.attendanceTakenBy ? ' ✓ (tự động)' : ' ✓') : ''}
            </option>
          ))}
        </select>
        {sessionId && roster.length > 0 && (
          <>
            <span style={{ fontSize: 12, color: 'var(--text3)' }}>Đánh dấu tất cả:</span>
            {MARK_OPTS.map((o) => (
              <button key={o.v} type="button" className="btn btn-ghost btn-sm" onClick={() => bulkSet(o.v)}>{o.label}</button>
            ))}
          </>
        )}
      </div>

      {loading ? <div className="route-loading">Đang tải…</div> : sessionId && (
        <>
          {current?.autoMarkedAt && !current?.attendanceTakenBy && (
            <div className="cp-auto-banner">
              🤖 Buổi này được <b>hệ thống tự điểm danh</b> lúc {formatDate(current.autoMarkedAt)} (tới giờ học mà chưa có điểm danh) —
              mọi học viên đang là <b>Có mặt</b>. Sửa những ai vắng/trễ rồi bấm <b>Lưu điểm danh</b>.
            </div>
          )}
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>HỌC VIÊN</th><th>TRẠNG THÁI</th><th>SỐ PHÚT TRỄ</th><th>GHI CHÚ</th></tr></thead>
              <tbody>
                {roster.length === 0 ? <tr><td colSpan={4} className="table-empty">Lớp chưa có học viên</td></tr>
                  : roster.map((r) => {
                    const m = marks[r.enrollmentId] || {};
                    return (
                      <tr key={r.enrollmentId}>
                        <td>
                          <strong>{r.student.name || r.student.username}</strong>
                          {r.removed && <span className="badge badge-gray" style={{ marginLeft: 6 }}>đã rời lớp</span>}
                          {r.edited && <span className="badge badge-yellow" style={{ marginLeft: 6 }} title="Đã từng sửa">đã sửa</span>}
                          {r.autoMarked && <span className="cp-auto" title="Hệ thống tự điểm danh có mặt khi tới giờ học">tự động</span>}
                          {r.checkin?.status === 'pending' && (
                            <span className="badge badge-blue" style={{ marginLeft: 6 }} title={`Học viên tự điểm danh lúc ${formatDate(r.checkin.checkedInAt).slice(11)} — chờ xác nhận`}>
                              🙋 tự điểm danh {formatDate(r.checkin.checkedInAt).slice(11)}
                            </span>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {MARK_OPTS.map((o) => (
                              <button key={o.v} type="button"
                                className={`btn btn-sm ${m.status === o.v ? 'btn-primary' : 'btn-ghost'}`}
                                onClick={() => setMark(r.enrollmentId, { status: o.v })}>
                                {o.label}
                              </button>
                            ))}
                          </div>
                        </td>
                        <td>
                          {m.status === 'late' && (
                            <input className="form-input" type="number" min={0} style={{ width: 90 }} value={m.lateMinutes || ''}
                              onChange={(e) => setMark(r.enrollmentId, { lateMinutes: e.target.value })} />
                          )}
                        </td>
                        <td>
                          <input className="form-input" value={m.note || ''} onChange={(e) => setMark(r.enrollmentId, { note: e.target.value })} placeholder="—" />
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
          {roster.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? 'Đang lưu...' : '💾 Lưu điểm danh'}</button>
            </div>
          )}
        </>
      )}
    </>
  );
}

// ── Dashboard ────────────────────────────────────────────────────────

function DashboardTab({ cls }) {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ status: '', from: '', to: '' });

  const load = () => {
    const qs = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => { if (v) qs.set(k, v); });
    apiFetch(`/classes/${cls._id}/dashboard${qs.toString() ? `?${qs}` : ''}`)
      .then((d) => setRows(d.rows || []))
      .catch((e) => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  };
  const loadRef = useLatest(load);
  useEffect(() => { loadRef.current(); }, [cls._id, filters, loadRef]);

  const setF = (k) => (e) => { setLoading(true); setFilters((f) => ({ ...f, [k]: e.target.value })); };

  return (
    <>
      <div className="filter-bar" style={{ marginBottom: 16, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Trạng thái</label>
          <select className="form-input" value={filters.status} onChange={setF('status')}>
            <option value="">Tất cả</option>
            <option value="active">Đang học</option>
            <option value="warning">Cảnh báo</option>
            <option value="failed">Rớt khóa</option>
            <option value="completed">Hoàn thành</option>
            <option value="dropped">Nghỉ học</option>
          </select>
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Từ ngày</label>
          <input className="form-input" type="date" value={filters.from} onChange={setF('from')} />
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Đến ngày</label>
          <input className="form-input" type="date" value={filters.to} onChange={setF('to')} />
        </div>
        {(filters.from || filters.to) && <span style={{ fontSize: 11, color: 'var(--text3)' }}>* tính lại theo khoảng ngày đã chọn</span>}
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>HỌC VIÊN</th><th>ĐÃ HỌC</th><th>ĐÃ NGHỈ</th><th>TRỄ</th><th>TỶ LỆ CHUYÊN CẦN</th><th>CÒN ĐƯỢC NGHỈ</th><th>TRẠNG THÁI</th></tr>
          </thead>
          <tbody>
            {loading ? <tr><td colSpan={7} className="table-empty">Đang tải...</td></tr>
              : rows.length === 0 ? <tr><td colSpan={7} className="table-empty">Không có dữ liệu</td></tr>
              : rows.map((r) => (
                <tr key={r.enrollmentId}>
                  <td><strong>{r.student.name || r.student.username}</strong>{r.removed && <span className="badge badge-gray" style={{ marginLeft: 6 }}>đã rời lớp</span>}</td>
                  <td style={{ fontSize: 13 }}>{r.attendedCount}/{r.heldSessions}</td>
                  <td style={{ fontSize: 13 }}>{r.absentTotal}{r.absentExcused ? ` (${r.absentExcused} có phép)` : ''}</td>
                  <td style={{ fontSize: 13 }}>{r.lateCount}</td>
                  {/* heldSessions === 0 (brand-new enrollment, no class held yet) must read as
                      "no data" rather than a 0% attendance-rate alarm — the backend still
                      returns a real 0 for attendanceRate in that case (see
                      classAttendanceService.js), so this is purely a display-layer fix. */}
                  <td style={{ fontSize: 13, fontWeight: 700, color: !r.heldSessions ? 'var(--text3)' : r.attendanceRate >= 85 ? 'var(--green)' : r.attendanceRate >= 70 ? 'var(--amber, #d97706)' : 'var(--danger)' }}>
                    {r.heldSessions ? `${r.attendanceRate}%` : '—'}
                  </td>
                  <td style={{ fontSize: 13 }}>{r.remainingAllowed}</td>
                  <td><span className={`badge ${ENR_BADGE[r.status] || 'badge-gray'}`}><span className="dot" />{ENR_LABEL[r.status] || r.status}</span></td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ── Assignments (homework) ───────────────────────────────────────────

export function AssignmentsTab({ cls }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [list, setList] = useState([]);
  const [enrolledCount, setEnrolledCount] = useState(0);
  const [loading, setLoading] = useState(true);
  // The list didn't load: say so (with Thử lại) instead of "Chưa có bài tập
  // nào", which reads as "this class has no homework yet" and invites giving
  // it all again.
  const [loadErr, setLoadErr] = useState('');
  const [showEditor, setShowEditor] = useState(false);
  // The full assignment row (already carries resources[] from GET .../assignments'
  // .lean() spread) to pre-fill the editor with — null = creating a new one.
  const [editing, setEditing] = useState(null);
  const [openId, setOpenId] = useState(null);
  // row ids with a Lưu trữ / 🧪 Bài thi request in flight (a 2nd click waits)
  const [busy, setBusy] = useState(() => new Set());

  // "Hoàn thành X/Y" comes separately (GET .../assignments/counts): it checks
  // every student's attempts and can take seconds on a big class — the list
  // shows at once and a slow/failed count reads "…" / "—", never an error.
  // null = still loading, false = failed, else { [assignmentId]: { completedStudents, assignedStudents } }
  const [counts, setCounts] = useState(null);
  const loadSeq = useRef(0);
  const loadCounts = (seq) => {
    setCounts((c) => (c === false ? null : c)); // keep old numbers while refreshing
    Promise.resolve().then(() => apiFetch(`/classes/${cls._id}/assignments/counts`, { timeout: 90000 }))
      .then((d) => { if (seq === loadSeq.current) setCounts(d.counts || {}); })
      .catch(() => { if (seq === loadSeq.current) setCounts(false); });
  };
  const load = () => {
    const seq = ++loadSeq.current;
    return apiFetch(`/classes/${cls._id}/assignments?counts=0`)
      .then((d) => {
        if (seq !== loadSeq.current) return; // an older load finishing late
        setList(d.assignments || []); setEnrolledCount(d.enrolledCount || 0); setLoadErr('');
        loadCounts(seq);
      })
      .catch((e) => {
        if (seq !== loadSeq.current) return;
        setLoadErr(e.message || 'Lỗi kết nối');
        if (list.length) toast(`Không tải lại được danh sách: ${e.message}`, 'error');
      })
      .finally(() => { if (seq === loadSeq.current) setLoading(false); });
  };
  const loadRef = useLatest(load);
  useEffect(() => { loadRef.current(); }, [cls._id, loadRef]);

  async function withBusy(a, fn) {
    if (busy.has(a._id)) return;
    setBusy((s) => new Set(s).add(a._id));
    try { await fn(); } finally {
      setBusy((s) => { const n = new Set(s); n.delete(a._id); return n; });
    }
  }

  function archive(a) {
    return withBusy(a, async () => {
      try {
        await apiFetch(`/classes/${cls._id}/assignments/${a._id}/status`, { method: 'POST', body: JSON.stringify({ status: a.status === 'archived' ? 'active' : 'archived' }) });
        toast(a.status === 'archived' ? 'Đã mở lại' : 'Đã lưu trữ');
        await load();
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  function toggleExam(a) {
    const next = !a.examEffective;
    return withBusy(a, async () => {
      try {
        await apiFetch(`/classes/${cls._id}/assignments/${a._id}`, { method: 'PUT', body: JSON.stringify({ isExam: next }) });
        toast(next ? `"${a.title}" là bài thi — học viên không bị khoá` : `"${a.title}" là bài tập thường`);
        await load();
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  function remove(a) {
    confirm(`Xoá vĩnh viễn bài tập "${a.title}"? Tiến độ của học viên với bài này cũng bị xoá và không thể hoàn tác. (Muốn ẩn tạm thì dùng "Lưu trữ".)`, async () => {
      try {
        await apiFetch(`/classes/${cls._id}/assignments/${a._id}`, { method: 'DELETE' });
        toast('Đã xoá bài tập');
        if (openId === a._id) setOpenId(null);
        load();
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  // 'mock' = "🧪 Bài thi Full Mock Test của lớp" (editor opens on the mock picker)
  const [preset, setPreset] = useState(null);
  function closeEditor() { setShowEditor(false); setEditing(null); setPreset(null); }

  return (
    <>
      {showEditor && <AssignmentEditor cls={cls} assignment={editing} allAssignments={list} preset={editing ? null : preset} onClose={closeEditor} onSaved={load} />}

      <div className="section-header" style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 13, color: 'var(--text3)' }}>{list.length} bài tập · {enrolledCount} học viên</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" style={{ fontWeight: 700, color: '#b91c1c', borderColor: '#b91c1c' }}
            title="Cả lớp làm chung 1 đề: Reading (cả đề / passage lẻ) + Listening (cả đề / section lẻ) + Writing tự ghép Task 1 + Task 2"
            onClick={() => { setEditing(null); setPreset('mock'); setShowEditor(true); }}>🧪 Tạo bài thi Full Mock Test của lớp</button>
          <button className="btn btn-primary" onClick={() => { setEditing(null); setPreset(null); setShowEditor(true); }}>+ Tạo bài tập</button>
        </div>
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>BÀI TẬP</th><th>SỐ PHẦN</th><th>HOÀN THÀNH</th><th>DEADLINE</th><th>TRẠNG THÁI</th><th></th></tr>
          </thead>
          <tbody>
            {loading ? <tr><td colSpan={6} className="table-empty">Đang tải...</td></tr>
              : loadErr && list.length === 0 ? (
                <tr><td colSpan={6} className="table-empty">
                  ⚠️ Không tải được danh sách bài tập ({loadErr}).{' '}
                  <button className="btn btn-ghost btn-sm" onClick={() => { setLoading(true); load(); }}>Thử lại</button>
                </td></tr>
              )
              : list.length === 0 ? <tr><td colSpan={6} className="table-empty">Chưa có bài tập nào</td></tr>
              : list.map((a) => (
                <React.Fragment key={a._id}>
                  <tr>
                    <td><button onClick={() => setOpenId(openId === a._id ? null : a._id)} style={{ fontWeight: 700, color: 'var(--purple)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>{a.title}</button>
                      {a.examEffective && <span className="badge" style={{ marginLeft: 8, background: '#fef2f2', color: '#b91c1c' }} title="Bài thi — học viên không bị khoá dù còn nợ bài cũ">🧪 Bài thi</span>}</td>
                    <td style={{ fontSize: 13 }}>{a.resourceCount}</td>
                    <td style={{ fontSize: 13 }}>{(() => {
                      const c = (counts && counts[a._id]) || (a.completedStudents != null ? a : null);
                      if (c) return `${c.completedStudents}/${c.assignedStudents ?? enrolledCount}`;
                      return counts === false
                        ? <span title="Chưa đếm được — tải lại trang để thử lại" style={{ color: 'var(--text3)' }}>—</span>
                        : <span title="Đang đếm…" style={{ color: 'var(--text3)' }}>…</span>;
                    })()}</td>
                    <td style={{ fontSize: 13 }}>{a.deadline ? formatDate(a.deadline) : '—'}</td>
                    <td><span className={`badge ${a.status === 'archived' ? 'badge-gray' : 'badge-green'}`}><span className="dot" />{a.status === 'archived' ? 'Lưu trữ' : 'Đang giao'}</span></td>
                    <td>
                      <div className="row-actions">
                        <button className="btn btn-ghost btn-sm" onClick={() => { setEditing(a); setShowEditor(true); }}>Sửa</button>
                        <button className="btn btn-ghost btn-sm" onClick={() => toggleExam(a)} disabled={busy.has(a._id)}
                          style={a.examEffective ? { color: '#b91c1c', borderColor: '#b91c1c', fontWeight: 700 } : undefined}
                          title={a.examEffective ? 'Đang là bài thi (không bị khoá) — bấm để chuyển về bài tập thường' : 'Đánh dấu là bài thi — học viên còn nợ bài cũ vẫn làm được'}>
                          {a.examEffective ? '🧪 Bài thi ✓' : '🧪 Bài thi'}</button>
                        <button className="btn btn-ghost btn-sm" onClick={() => setOpenId(openId === a._id ? null : a._id)}>{openId === a._id ? 'Ẩn' : 'Chi tiết'}</button>
                        <button className="btn btn-ghost btn-sm" onClick={() => archive(a)} disabled={busy.has(a._id)}>{a.status === 'archived' ? 'Mở lại' : 'Lưu trữ'}</button>
                        <button className="btn btn-danger btn-sm btn-icon" onClick={() => remove(a)} title="Xoá bài tập">🗑</button>
                      </div>
                    </td>
                  </tr>
                  {openId === a._id && (
                    <tr>
                      <td colSpan={6} style={{ background: 'var(--bg)' }}>
                        <AssignmentProgressPanel cls={cls} assignmentId={a._id} onChanged={load} />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// One student's vocab_goal cell — backend assignmentService.shapeVocabGoal.
function VocabGoalCell({ item }) {
  const v = item?.vocabGoal;
  if (!item) return '—';
  if (item.completed) return <span className="badge badge-green"><span className="dot" />Đạt</span>;
  if (!v || v.mode === 'no_book') return <span style={{ color: 'var(--text3)' }}>Chưa có sổ</span>;
  const book = v.bookName ? <div style={{ fontSize: 11, color: 'var(--text3)' }}>{v.bookEmoji || '📘'} {v.bookName}</div> : null;
  if (v.mode === 'too_small') {
    return <><span style={{ color: 'var(--text3)' }}>Sổ mới có {v.bookSize}/{v.minSize} từ — chưa đủ</span>{book}</>;
  }
  // "Bộ từ của lớp": words not in any of the student's books yet = they never
  // pressed "Bắt đầu" (it copies them into "📚 Từ của lớp")
  const missing = v.mode === 'list' && v.present != null ? Math.max(0, v.target - v.present) : 0;
  if (missing && !v.practiced) return <span style={{ color: 'var(--text3)' }}>Chưa bắt đầu (0/{v.target} từ)</span>;
  const leftToFix = v.practiced >= v.target ? Math.max(0, v.needCorrect - v.correct) : 0;
  return (
    <>
      {Math.min(v.practiced, v.target)}/{v.target} từ · đúng {v.correct}/{v.needCorrect}
      {leftToFix > 0 && <div style={{ fontSize: 11, color: 'var(--orange, #d97706)' }}>Luyện đủ rồi, còn thiếu {leftToFix} từ đúng</div>}
      {missing > 0 && <div style={{ fontSize: 11, color: 'var(--text3)' }}>{missing} từ chưa có trong sổ</div>}
      {book}
    </>
  );
}

// Short name of one assignment item — same wording as AssignmentResourceLine.
function resourceShortName(r) {
  if (!r) return 'Phần không rõ';
  if (r.kind === 'internal' && r.resourceType === 'mock_test') return 'Thi thử';
  if (r.kind === 'internal') {
    const name = r.label || RES_LABEL[r.resourceType] || r.resourceType;
    const extra = [partsText(r.resourceType, r.parts), examModeText(r.examMode)].filter(Boolean).join(' · ');
    return extra ? `${name} (${extra})` : name;
  }
  if (r.kind === 'external') return r.title || r.url || 'Link ngoài';
  if (r.kind === 'image') return r.title || 'Bài tập ảnh';
  if (r.kind === 'vocab_goal') return r.bookSlot ? `Sổ từ vựng (${slotName(r.bookSlot)})` : 'Sổ từ vựng';
  if (r.kind === 'vocab_list') return `Bộ từ: ${r.title || ''} (${(r.words || []).length} từ)`;
  return r.label || r.title || 'Phần bài tập';
}

// "Thiếu" column — which items this student has not finished, numbered like
// the "Nội dung bài tập" list above the table.
function MissingItemsCell({ row, resources }) {
  const byId = new Map(resources.map((res, i) => [String(res._id), { res, n: i + 1 }]));
  const missing = (row.items || []).filter((it) => !it.completed);
  if (!missing.length) return <span style={{ color: 'var(--text3)' }}>—</span>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      {missing.map((it) => {
        const hit = byId.get(String(it.itemId));
        // Resource deleted after assigning — the backend leaves it out of
        // the count (assignmentService `gone`), so say so instead of "thiếu".
        return (
          <div key={it.itemId} style={{ lineHeight: 1.35, ...(it.removed ? { color: 'var(--text3)', textDecoration: 'line-through' } : {}) }}
            title={it.removed ? 'Nội dung đã bị xoá — không tính vào bài tập' : undefined}>
            <span style={{ color: 'var(--text3)' }}>{hit ? `${hit.n}. ` : '• '}</span>
            {hit ? resourceShortName(hit.res) : (it.label || 'Phần bài tập')}
            {it.removed && <span style={{ textDecoration: 'none', marginLeft: 4 }}>(đã bị xoá)</span>}
          </div>
        );
      })}
    </div>
  );
}

function AssignmentProgressPanel({ cls, assignmentId, onChanged }) {
  const toast = useToast();
  const confirm = useConfirm();
  // "Bắt làm": make students who joined after it was given owe it anyway
  const [requiring, setRequiring] = useState(false);
  const [data, setData] = useState(null);
  // failed load: a message + Thử lại (it used to stay on "Đang tải…" for good)
  const [err, setErr] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    apiFetch(`/classes/${cls._id}/assignments/${assignmentId}`)
      .then((d) => { if (alive) { setData(d); setErr(''); } })
      .catch((e) => { if (alive) { setErr(e.message || 'Lỗi kết nối'); toast(e.message, 'error'); } });
    return () => { alive = false; };
  }, [cls._id, assignmentId, attempt, toast]);
  if (!data && err) {
    return (
      <div style={{ padding: 12, color: 'var(--text3)' }}>
        ⚠️ Không tải được tiến độ bài tập này ({err}).{' '}
        <button className="btn btn-ghost btn-sm" onClick={() => { setErr(''); setAttempt((n) => n + 1); }}>Thử lại</button>
      </div>
    );
  }
  if (!data) return <div style={{ padding: 12, color: 'var(--text3)' }}>Đang tải…</div>;
  const isVocab = (k) => k === 'vocab_goal' || k === 'vocab_list';
  const hasVocabGoal = (data.assignment?.resources || []).some((r) => isVocab(r.kind));
  const mockItem = (data.assignment?.resources || []).find((r) => r.resourceType === 'mock_test' && r.mockBundle);
  const lateJoiners = data.rows.filter((r) => r.status === 'not_applicable' && !r.removed);
  const deadlinePassed = data.assignment?.deadline && new Date(data.assignment.deadline) < new Date();
  function setRequired(rows, required) {
    if (requiring || !rows.length) return;
    const names = rows.map((r) => r.student.name || r.student.username).join(', ');
    const msg = required
      ? `Bắt ${names} làm bài này? Bài sẽ hiện trong "Bài tập cần làm" của học viên và tính vào Hoàn thành X/Y.${deadlinePassed ? ' ⚠️ Hạn nộp đã qua — chưa làm sẽ tính Quá hạn ngay (sửa Deadline nếu muốn cho thêm thời gian).' : ''}`
      : `Bỏ bắt làm cho ${names}? Bài quay về "Vào lớp sau khi giao — không cần làm".`;
    confirm(msg, async () => {
      setRequiring(true);
      try {
        await apiFetch(`/classes/${cls._id}/assignments/${assignmentId}/require`, {
          method: 'POST', body: JSON.stringify({ studentIds: rows.map((r) => r.studentId), required }),
        });
        toast(required ? 'Đã bắt làm' : 'Đã bỏ bắt làm');
        setAttempt((n) => n + 1);
        if (onChanged) onChanged();
      } catch (e) { toast(e.message, 'error'); } finally { setRequiring(false); }
    });
  }
  return (
    <div style={{ padding: '10px 6px' }}>
      <AssignmentResourceList resources={data.assignment?.resources || []} />
      {lateJoiners.length > 1 && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
          <button className="btn btn-ghost btn-sm" disabled={requiring} onClick={() => setRequired(lateJoiners, true)}
            title="Học viên vào lớp sau khi giao bài này mặc định không cần làm — bấm để bắt tất cả làm luôn">
            📌 Bắt tất cả làm luôn ({lateJoiners.length})</button>
        </div>
      )}
      <table className="table" style={{ margin: 0 }}>
        <thead><tr><th>HỌC VIÊN</th><th>HOÀN THÀNH</th>{hasVocabGoal && <th>SỔ TỪ VỰNG</th>}{mockItem && <th>THI THỬ</th>}<th>THIẾU</th><th>XONG LÚC</th><th>TRẠNG THÁI</th></tr></thead>
        <tbody>
          {data.rows.map((r) => (
            <tr key={r.enrollmentId}>
              <td><strong>{r.student.name || r.student.username}</strong>{r.removed && <span className="badge badge-gray" style={{ marginLeft: 6 }}>đã rời lớp</span>}</td>
              <td style={{ fontSize: 13 }}>{r.completed}/{r.total}</td>
              {hasVocabGoal && (
                <td style={{ fontSize: 13 }}>
                  {r.items.filter((it) => isVocab(it.kind)).map((it) => (
                    <div key={it.itemId} style={{ marginBottom: 4 }}>
                      {it.bookSlot && <span style={{ color: 'var(--text3)' }}>{slotName(it.bookSlot)}: </span>}
                      {it.kind === 'vocab_list' && <span style={{ color: 'var(--text3)' }}>📚 {it.label}: </span>}
                      <VocabGoalCell item={it} />
                    </div>
                  ))}
                </td>
              )}
              {mockItem && (
                <td style={{ fontSize: 13 }}>
                  <MockRunCell item={r.items.find((it) => String(it.itemId) === String(mockItem._id))} required={mockItem.requiredBand} />
                </td>
              )}
              <td style={{ fontSize: 13 }}><MissingItemsCell row={r} resources={data.assignment?.resources || []} /></td>
              <td style={{ fontSize: 13 }}>{r.allCompletedAt ? formatDate(r.allCompletedAt) : '—'}</td>
              <td>
                <span className={`badge ${ASG_STATUS[r.status] || 'badge-gray'}`}><span className="dot" />{ASG_LABEL[r.status] || r.status}</span>
                {r.status === 'not_applicable' && !r.removed && (
                  <button className="btn btn-ghost btn-sm" style={{ marginLeft: 6 }} disabled={requiring} onClick={() => setRequired([r], true)}
                    title="Bắt học viên này làm bài dù vào lớp sau khi giao">📌 Bắt làm luôn</button>
                )}
                {r.forced && (
                  <span style={{ marginLeft: 6, fontSize: 12, color: 'var(--text3)', whiteSpace: 'nowrap' }}>
                    📌 GV bắt làm{' '}
                    <button className="btn btn-ghost btn-sm" disabled={requiring} onClick={() => setRequired([r], false)}
                      title="Bỏ bắt làm — quay về không cần làm (vào lớp sau khi giao)">Bỏ</button>
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// What this assignment gave the class — every name opens the exact page the
// students land on, in a new tab (assignmentLinks.studentUrlFor).
const linkStyle = { color: 'var(--purple)', fontWeight: 600, textDecoration: 'none' };
function NewTabLink({ href, children }) {
  if (!href) return <span style={{ fontWeight: 600 }}>{children}</span>;
  return <a href={href} target="_blank" rel="noopener noreferrer" style={linkStyle} title="Mở bài này ở tab mới (trang học sinh)">{children} ↗</a>;
}

function AssignmentResourceList({ resources }) {
  if (!resources.length) return null;
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)', marginBottom: 6 }}>NỘI DUNG BÀI TẬP</div>
      <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
        {resources.map((r) => (
          <li key={String(r._id)}>
            <AssignmentResourceLine r={r} />
          </li>
        ))}
      </ol>
    </div>
  );
}

// "Section 1, 2, 4" — only some parts of a full test were given.
function PartsTag({ text }) {
  return (
    <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 700, padding: '1px 7px', borderRadius: 6,
      color: '#c2410c', background: 'rgba(234,88,12,.12)', border: '1px solid rgba(234,88,12,.35)', whiteSpace: 'nowrap' }}>{text}</span>
  );
}

function AssignmentResourceLine({ r }) {
  const tag = (t) => <span className="badge badge-gray" style={{ marginRight: 6 }}>{t}</span>;
  if (r.kind === 'internal' && r.resourceType === 'mock_test') {
    const b = r.mockBundle;
    if (!b) {
      return <>{tag(RES_LABEL.mock_test)}<NewTabLink href={studentUrlFor(r)}>{r.label || 'Thi thử'}</NewTabLink> <span style={{ color: 'var(--text3)' }}>— đề ngẫu nhiên cho từng học sinh (kiểu cũ)</span></>;
    }
    const urls = mockBundleUrls(b);
    return (
      <>
        {tag(`🧪 ${RES_LABEL.mock_test}`)}<span style={{ color: 'var(--text2)' }}>cả lớp chung 1 bộ đề:</span>
        {MOCK_SKILLS.map((s) => (
          <span key={s.key} style={{ marginLeft: 10 }}>
            {s.short}: <NewTabLink href={urls[s.key]}>{b[s.nameKey] || s.label}</NewTabLink>
            {s.partsKey && b[s.partsKey]?.length ? <PartsTag text={partsText(s.type, b[s.partsKey])} /> : null}
          </span>
        ))}
        {r.requiredBand ? <span style={{ marginLeft: 10, fontWeight: 700, color: '#b91c1c' }}>🎯 Điểm yêu cầu {Number(r.requiredBand).toFixed(1)}</span> : null}
      </>
    );
  }
  if (r.kind === 'internal') {
    const parts = partsText(r.resourceType, r.parts);
    const mode = examModeText(r.examMode);
    return <>{tag(RES_LABEL[r.resourceType] || r.resourceType)}<NewTabLink href={studentUrlFor(r)}>{r.label || r.resourceType}</NewTabLink>{parts && <PartsTag text={parts} />}{mode && <PartsTag text={mode} />}</>;
  }
  if (r.kind === 'external') {
    return <>{tag('Link ngoài')}<NewTabLink href={r.url}>{r.title || r.url}</NewTabLink></>;
  }
  if (r.kind === 'image') {
    return (
      <>
        {tag('Ảnh')}<span style={{ fontWeight: 600 }}>{r.title || 'Bài tập ảnh'}</span>
        {(r.images || []).map((im, i) => (
          <a key={im.url || i} href={im.url} target="_blank" rel="noopener noreferrer" style={{ ...linkStyle, marginLeft: 8 }}>ảnh {i + 1} ↗</a>
        ))}
      </>
    );
  }
  if (r.kind === 'vocab_goal') {
    return <>{tag('Sổ từ vựng')}Học {r.wordCount} từ {r.bookSlot ? `trong ${slotName(r.bookSlot)}` : 'trong 1 sổ bất kỳ'}</>;
  }
  if (r.kind === 'vocab_list') {
    const words = r.words || [];
    return (
      <>
        {tag('Bộ từ của lớp')}<span style={{ fontWeight: 600 }}>{r.title || 'Bộ từ'}</span> · {words.length} từ
        <span style={{ color: 'var(--text3)', marginLeft: 6 }} title={words.map((w) => `${w.word}: ${w.meaning}`).join('\n')}>
          ({words.slice(0, 6).map((w) => w.word).join(', ')}{words.length > 6 ? ', …' : ''})
        </span>
      </>
    );
  }
  return null;
}

// ── "Thi thử full 4 kỹ năng" — the whole class takes ONE bundle ──────────
// The backend fixes it when the assignment is saved (assignment.controller
// buildMockResource): any skill left on "Ngẫu nhiên" is drawn once, then
// stored on the item, so every student gets identical L/R/W/S tests.
const MOCK_SKILLS = [
  { key: 'listeningTestId', nameKey: 'listeningTestName', type: 'listening_test', label: 'Listening', short: 'L', partsKey: 'listeningParts' },
  { key: 'readingTestId', nameKey: 'readingTestName', type: 'reading_test', label: 'Reading', short: 'R', partsKey: 'readingParts' },
  { key: 'writingExamId', nameKey: 'writingExamName', type: 'writing_exam', label: 'Writing', short: 'W' },
  { key: 'speakingQuestionId', nameKey: 'speakingTopic', type: 'speaking', label: 'Speaking (Part 1 + 2 + 3)', short: 'S' },
];

// "type:id" → every earlier assignment of this class that already gave that
// resource (archived ones included; the one being edited is skipped). Tests
// fixed inside a mock bundle count under their own type too.
const assignedKey = (type, id) => `${type}:${id || '*'}`;
function buildAssignedIndex(assignments, excludeId) {
  const idx = new Map();
  const add = (type, id, a) => {
    const k = assignedKey(type, id);
    if (!idx.has(k)) idx.set(k, []);
    if (!idx.get(k).some((x) => x._id === a._id)) idx.get(k).push({ _id: a._id, title: a.title, createdAt: a.createdAt });
  };
  for (const a of assignments || []) {
    if (excludeId && String(a._id) === String(excludeId)) continue;
    for (const r of a.resources || []) {
      if (r.kind !== 'internal') continue;
      if (r.resourceType === 'mock_test') {
        for (const s of MOCK_SKILLS) if (r.mockBundle?.[s.key]) add(s.type, r.mockBundle[s.key], a);
      } else {
        add(r.resourceType, r.resourceId, a);
      }
    }
  }
  return idx;
}
function assignedTooltip(list) {
  return `Đã giao trong: ${list.map((a) => `"${a.title}"${a.createdAt ? ` (${formatDate(a.createdAt)})` : ''}`).join(', ')}`;
}

function mockBundleSummary(p) {
  const b = p?.mockBundle;
  if (!b) return 'đề ngẫu nhiên cho từng học sinh (kiểu cũ)';
  return MOCK_SKILLS.map((s) => {
    const parts = s.partsKey && b[s.partsKey]?.length ? ` (${partsText(s.type, b[s.partsKey])})` : '';
    return `${s.short}: ${b[s.key] ? (b[s.nameKey] || 'đã chọn') : '🎲 ngẫu nhiên'}${parts}`;
  }).join(' · ') + (p.requiredBand ? ` · 🎯 yêu cầu ${Number(p.requiredBand).toFixed(1)}` : '');
}

// "Điểm yêu cầu" options of a class mock (overall band; below = chép phạt)
const REQUIRED_BANDS = [4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8];
function MockBundlePicker({ current, onPick, assignedIndex }) {
  const toast = useToast();
  const [lists, setLists] = useState({});
  const [sel, setSel] = useState(() => Object.fromEntries(MOCK_SKILLS.map((s) => [s.key, current?.mockBundle?.[s.key] ? String(current.mockBundle[s.key]) : ''])));
  const [wxBuilder, setWxBuilder] = useState(false);
  const [requiredBand, setRequiredBand] = useState(() => (current?.requiredBand ? String(current.requiredBand) : ''));
  // Listening sections / Reading passages to give (undefined = whole test)
  const [partSel, setPartSel] = useState(() => ({
    listeningParts: current?.mockBundle?.listeningParts?.length ? [...current.mockBundle.listeningParts] : undefined,
    readingParts: current?.mockBundle?.readingParts?.length ? [...current.mockBundle.readingParts] : undefined,
  }));

  // per skill: undefined = loading, 'error' = failed — each list shows as soon
  // as it arrives (one slow skill used to leave every dropdown empty)
  const [loadState, setLoadState] = useState({});
  useEffect(() => {
    let alive = true;
    for (const s of MOCK_SKILLS) {
      const qs = new URLSearchParams({ type: s.type, limit: '2000' });
      // cue cards only, and only those with Part 3 on their topic (full test)
      if (s.type === 'speaking') { qs.set('part', '2'); qs.set('withPart3', '1'); }
      apiFetch(`/classes/resources/catalog?${qs}`)
        .then((d) => { if (alive) { setLists((l) => ({ ...l, [s.key]: d.items || [] })); setLoadState((x) => ({ ...x, [s.key]: 'ok' })); } })
        .catch(() => { if (alive) setLoadState((x) => ({ ...x, [s.key]: 'error' })); });
    }
    return () => { alive = false; };
  }, []);

  function use() {
    const mockBundle = {};
    for (const s of MOCK_SKILLS) {
      const id = sel[s.key];
      mockBundle[s.key] = id || null;
      const prevName = current?.mockBundle && String(current.mockBundle[s.key] || '') === id ? current.mockBundle[s.nameKey] : '';
      const fromList = (lists[s.key] || []).find((x) => String(x._id) === id);
      mockBundle[s.nameKey] = id ? (prevName || (fromList ? (s.type === 'speaking' ? (fromList.meta || fromList.label) : fromList.label) : '')) : '';
      if (s.partsKey && partSel[s.partsKey]?.length) {
        if (s.type === 'listening_test' && fromList && fromList.partsPickable === false) {
          toast(`Đề Listening "${fromList.label}" chưa có audio riêng từng Section — chỉ giao được cả đề.`, 'error');
          return;
        }
        mockBundle[s.partsKey] = partSel[s.partsKey];
      }
    }
    onPick({ kind: 'internal', resourceType: 'mock_test', resourceId: null, label: 'Thi thử full 4 kỹ năng', mockBundle,
      ...(requiredBand ? { requiredBand: Number(requiredBand) } : {}) });
  }

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 6, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ fontSize: 12, color: 'var(--text3)', lineHeight: 1.5 }}>
        Cả lớp làm <b>chung 1 bộ đề</b>. Kỹ năng để "🎲 Ngẫu nhiên" sẽ được hệ thống bốc <b>1 lần</b> lúc giao bài
        rồi cố định cho mọi học sinh — Listening / Reading / Writing ngẫu nhiên <b>không trùng đề lớp đã được giao</b> trước đó
        (đề đánh dấu "✓ đã giao" vẫn chọn tay được). Tính hoàn thành khi học sinh nộp xong Listening → Reading → Writing (Speaking làm sau, không bắt buộc).
      </div>
      {MOCK_SKILLS.map((s) => {
        const chosen = (lists[s.key] || []).find((x) => String(x._id) === sel[s.key]);
        const cantSplit = s.type === 'listening_test' && chosen && chosen.partsPickable === false;
        return (
        <div key={s.key} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label style={{ display: 'grid', gridTemplateColumns: '130px 1fr', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <span style={{ fontWeight: 600 }}>{s.label}</span>
          <select className="form-input" value={sel[s.key]} onChange={(e) => setSel((x) => ({ ...x, [s.key]: e.target.value }))}>
            <option value="">🎲 Ngẫu nhiên (chốt 1 đề chung khi giao)</option>
            {!loadState[s.key] && <option value="" disabled>⏳ Đang tải danh sách đề…</option>}
            {loadState[s.key] === 'error' && <option value="" disabled>⚠️ Không tải được danh sách đề — đóng và mở lại</option>}
            {loadState[s.key] === 'ok' && !(lists[s.key] || []).length && <option value="" disabled>(Không có đề nào đang bật)</option>}
            {sel[s.key] && !(lists[s.key] || []).some((x) => String(x._id) === sel[s.key]) && (
              <option value={sel[s.key]}>{current?.mockBundle?.[s.nameKey] || 'Đề đã chọn'}</option>
            )}
            {(lists[s.key] || []).map((x) => {
              const done = assignedIndex?.has(assignedKey(s.type, x._id));
              return (
                <option key={String(x._id)} value={String(x._id)}>{done ? '✓ ' : ''}{x.label}{x.meta ? ` — ${x.meta}` : ''}{done ? ' (đã giao)' : ''}</option>
              );
            })}
          </select>
        </label>
        {s.type === 'speaking' && (
          <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', gap: 8, fontSize: 12, color: 'var(--text3)' }}>
            <span />
            <span>Đủ 3 phần như thi thật: chọn <b>cue card Part 2</b> → Part 1 (Study → Accommodation → 2 chủ đề khác) và 4–5 câu Part 3 cùng chủ đề cue card được bốc khi học sinh mở phần Speaking (cả lớp chung đề). Chỉ hiện cue card đã có câu Part 3.</span>
          </div>
        )}
        {s.type === 'writing_exam' && (
          <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', alignItems: 'start', gap: 8, fontSize: 12 }}>
            <span />
            {wxBuilder
              ? <CustomWritingExamBuilder onCancel={() => setWxBuilder(false)} onCreated={(row) => {
                setWxBuilder(false);
                setLists((l) => ({ ...l, [s.key]: [row, ...(l[s.key] || []).filter((x) => String(x._id) !== String(row._id))] }));
                setSel((x) => ({ ...x, [s.key]: String(row._id) }));
              }} />
              : <span><button type="button" className="btn btn-ghost btn-sm" style={{ color: '#c2410c' }} onClick={() => setWxBuilder(true)}>🧩 Tự ghép đề Writing (1 Task 1 + 1 Task 2)</button></span>}
          </div>
        )}
        {s.partsKey && (
          <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', alignItems: 'center', gap: 8, fontSize: 12 }}>
            <span style={{ color: 'var(--text3)' }}>Phần cần làm</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <PartChips type={s.type} parts={cantSplit ? undefined : partSel[s.partsKey]} disabled={cantSplit}
                color={RES_GROUP_OF[s.type]?.color}
                onToggle={(n) => setPartSel((x) => ({ ...x, [s.partsKey]: toggledParts(x[s.partsKey], n, TEST_PARTS[s.type].count) }))} />
              <span style={{ color: 'var(--text3)' }}>
                {cantSplit ? 'Đề này chưa có audio riêng từng Section — chỉ giao được cả đề'
                  : partSel[s.partsKey]?.length ? `Giao ${partsText(s.type, partSel[s.partsKey])}` : 'Cả đề'}
                {!cantSplit && s.type === 'listening_test' && !sel[s.key] && partSel[s.partsKey]?.length ? ' — bốc ngẫu nhiên trong các đề có audio riêng từng Section' : ''}
              </span>
            </span>
          </div>
        )}
        </div>
        );
      })}
      <label style={{ display: 'grid', gridTemplateColumns: '130px 1fr', alignItems: 'center', gap: 8, fontSize: 13 }}>
        <span style={{ fontWeight: 600 }}>🎯 Điểm yêu cầu</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select className="form-input" style={{ width: 170 }} value={requiredBand} onChange={(e) => setRequiredBand(e.target.value)}>
            <option value="">Không đặt</option>
            {REQUIRED_BANDS.map((b) => <option key={b} value={String(b)}>Overall {b.toFixed(1)}</option>)}
          </select>
          <span style={{ fontSize: 12, color: 'var(--text3)' }}>Học sinh thấy trước khi thi: dưới điểm này phải chép phạt · bảng tiến độ đánh dấu ai dưới điểm</span>
        </span>
      </label>
      <div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={use}>
          {current ? '✓ Cập nhật bộ đề thi thử' : '+ Thêm bài thi thử full vào bài tập'}
        </button>
      </div>
    </div>
  );
}

// "Điểm yêu cầu" check: Overall once there is one, else the average of the
// skills graded so far (tạm tính). null = nothing graded yet.
function mockScoreVsRequired(m, required) {
  if (!m || !required) return null;
  const b = m.bands || {};
  if (m.overallBand != null) return { below: Number(m.overallBand) < required, provisional: false };
  const got = ['listening', 'reading', 'writing', 'speaking'].map((k) => b[k])
    .filter((x) => x != null && x !== '' && !Number.isNaN(Number(x))).map(Number);
  if (!got.length) return null;
  const avg = Math.round((got.reduce((a, x) => a + x, 0) / got.length) * 2) / 2;
  return { below: avg < required, provisional: true };
}

// One student's mock cell in the progress table (resourceCompletionService.checkFixedMocks).
const MOCK_PROGRESS_LABEL = { listening: 'Listening', reading: 'Reading', writing: 'Writing', speaking: 'Speaking' };
function MockRunCell({ item, required = null }) {
  const m = item?.mock;
  if (!m) return <span style={{ color: 'var(--text3)' }}>Chưa bắt đầu</span>;
  const b = m.bands || {};
  const v = (x, empty = '…') => (x == null ? empty : x);
  const bands = `L ${v(b.listening)} · R ${v(b.reading)} · W ${v(b.writing, 'chờ chấm')} · S ${v(b.speaking, '–')}`;
  if (m.status === 'disqualified') return <span className="badge badge-red"><span className="dot" />Bị huỷ (vi phạm)</span>;
  if (!item.completed) return <span>Đang làm — {MOCK_PROGRESS_LABEL[m.progress] || m.progress}</span>;
  const vs = mockScoreVsRequired(m, required);
  const flag = vs && vs.below ? (
    <div>
      <span className="badge badge-red" title={`Điểm yêu cầu ${Number(required).toFixed(1)}${vs.provisional ? ' — tạm tính theo các kỹ năng đã có điểm' : ''}`}>
        ⚠ Dưới điểm yêu cầu{vs.provisional ? ' (tạm tính)' : ''} → chép phạt
      </span>
    </div>
  ) : null;
  if (m.status === 'abandoned' && !b.speaking) return <>{`L ${v(b.listening)} · R ${v(b.reading)} · W ${v(b.writing, 'chờ chấm')} · S bỏ qua`}{flag}</>;
  return <>{bands}{m.overallBand ? <div style={{ fontSize: 12 }}>Overall <b>{m.overallBand}</b></div> : null}{flag}</>;
}

// Local datetime-local value (YYYY-MM-DDTHH:mm) from a stored ISO deadline —
// same "browser-local wall clock" convention the create form's own input
// already writes, so round-tripping an existing deadline into the editor
// doesn't shift it.
function toDatetimeLocalValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const DEFAULT_DEADLINE_DAYS = 3;
function defaultAssignmentTitle(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `Assignment ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

// `assignment` (optional): the full row from GET .../assignments (already
// carries resources[] — see listAssignments' .lean() spread) to edit in
// place instead of creating a new one.
// Small ↗ in a picker row: preview the resource before assigning it. Sits
// inside the row's <label>, so it must not also toggle the checkbox.
function PreviewLink({ href }) {
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}
      title="Xem trước bài này ở tab mới" style={{ fontSize: 12, color: 'var(--purple)', textDecoration: 'none' }}>↗</a>
  );
}

// "🧪 Bài thi Full Mock Test của lớp" preset: default title (lớp + ngày) and
// the notice students read before starting (editable "Hướng dẫn").
const CLASS_MOCK_NOTICE = [
  'Bài thi Full Mock Test của lớp — cả lớp làm chung 1 đề.',
  '• Làm bài nghiêm túc, tự lực, KHÔNG gian lận (không tài liệu, từ điển, AI hay người khác hỗ trợ).',
  '• Ôn bài đầy đủ trước khi thi (template Writing trong sách / trên website, từ vựng, cách làm từng dạng bài).',
  '• Làm đúng thời gian quy định của từng kỹ năng.',
  '• Bài thi dưới điểm yêu cầu sẽ phải chép phạt.',
].join('\n');
function classMockTitle(cls, d = new Date()) {
  const day = d.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });
  return `Full Mock Test – ${cls.name} – ${day}`;
}

// "🧪 Bài thi" — exams are never homework-locked for students. isExam null =
// automatic: any Writing exam / class mock / Speaking full mock item makes it one
// (mirrors backend assignmentService.isExamAssignment).
const EXAM_RES_TYPES = new Set(['writing_exam', 'mock_test', 'speaking_full_mock', 'mindset_exam_speaking']);
function autoIsExam(resources) {
  // + a Mindset midterm / final test (lesson code M<book>-MID-L1 / -FIN-L1)
  return (resources || []).some((r) => r.kind === 'internal' && (EXAM_RES_TYPES.has(r.resourceType)
    || (r.resourceType === 'mindset_course_lesson' && /^M\d+-(MID|FIN)-/.test(r.resourceCode || ''))));
}

// One id per opening of the "Tạo bài tập" form — the server hands back the
// assignment already made when the same form is sent again (assignment
// .controller createAssignment), so a retry after a lost response or a
// double click never gives the class a second copy.
function newClientKey() {
  try { if (globalThis.crypto?.randomUUID) return `asg-${globalThis.crypto.randomUUID()}`; } catch { /* fall through */ }
  return `asg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

// "YYYY-MM-DDTHH:mm" (the datetime-local box, browser time) already gone?
function deadlinePassed(local) {
  const t = local ? new Date(local).getTime() : NaN;
  return Number.isFinite(t) && t < Date.now();
}

export function AssignmentEditor({ cls, assignment, allAssignments, preset = null, onClose, onSaved }) {
  const toast = useToast();
  const confirm = useConfirm();
  const isEdit = !!assignment;
  const [clientKey] = useState(newClientKey);
  const savingRef = useRef(false);
  const isMockPreset = !isEdit && preset === 'mock';
  const assignedIndex = useMemo(() => buildAssignedIndex(allAssignments, assignment?._id), [allAssignments, assignment?._id]);
  // '' = all, 'new' = never given to this class, 'done' = already given
  const [assignedFilter, setAssignedFilter] = useState('');
  // New assignment defaults: "Assignment dd/mm" (the day it's given) and a
  // deadline 3 days from now — both still editable before saving.
  const [title, setTitle] = useState(() => (isEdit ? assignment.title || '' : isMockPreset ? classMockTitle(cls) : defaultAssignmentTitle()));
  const [instruction, setInstruction] = useState(() => (isMockPreset ? CLASS_MOCK_NOTICE : assignment?.instruction || ''));
  // null = automatic (follows the picked resources) until the teacher ticks it
  const [isExam, setIsExam] = useState(() => (isMockPreset ? true : isEdit && typeof assignment.isExam === 'boolean' ? assignment.isExam : null));
  const [deadline, setDeadline] = useState(() => toDatetimeLocalValue(isEdit ? assignment.deadline : new Date(Date.now() + DEFAULT_DEADLINE_DAYS * 864e5)));
  const [picked, setPicked] = useState(() => (assignment?.resources || [])
    .filter((r) => r.kind === 'internal')
    .map((r) => ({ kind: 'internal', resourceType: r.resourceType, resourceId: r.resourceId, resourceCode: r.resourceCode, label: r.label, mockBundle: r.mockBundle,
      ...(r.requiredBand ? { requiredBand: r.requiredBand } : {}),
      ...(r.parts?.length ? { parts: [...r.parts] } : {}),
      ...(r.examMode ? { examMode: r.examMode } : {}) })));
  const [externals, setExternals] = useState(() => (assignment?.resources || [])
    .filter((r) => r.kind === 'external')
    .map((r) => ({ url: r.url, title: r.title, description: r.description || '' })));
  const [images, setImages] = useState(() => (assignment?.resources || [])
    .filter((r) => r.kind === 'image')
    .map((r) => ({ kind: 'image', images: r.images, title: r.title || '', instruction: r.instruction || '' })));
  // "Học N từ trong Sổ X" quotas, one per book (e.g. 50 từ Sổ 1 + 50 từ Sổ 2).
  // slot '' = any of Sổ 1–5 (only allowed as the single goal), else '1'..'5'.
  // Added by hand only — a new assignment starts with none (the daily vocab
  // session already makes every class student learn 30 words a session).
  const [vocabGoals, setVocabGoals] = useState(() => (isEdit
    ? (assignment?.resources || [])
      .filter((r) => r.kind === 'vocab_goal')
      .map((r) => ({ count: String(r.wordCount), slot: r.bookSlot ? String(r.bookSlot) : '' }))
    : []));
  // "📚 Bộ từ của lớp" — the teacher's own word lists (VocabListsField)
  const [vocabLists, setVocabLists] = useState(() => (assignment?.resources || [])
    .filter((r) => r.kind === 'vocab_list')
    .map((r) => ({ title: r.title || '', words: (r.words || []).map((w) => ({ word: w.word, meaning: w.meaning || '', example: w.example || '', phonetic: w.phonetic || '' })) })));
  const [saving, setSaving] = useState(false);

  const [cat, setCat] = useState(isMockPreset ? 'mock_test' : 'reading_test');
  const [search, setSearch] = useState('');
  // what the catalog is fetched with — follows `search` once typing pauses
  // (every keystroke used to fetch up to 2000 rows)
  const [searchQ, setSearchQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSearchQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  const [catalog, setCatalog] = useState([]);
  const [loadingCat, setLoadingCat] = useState(false);
  // the list didn't load — "⚠️ … Thử lại", not "Không có kết quả"
  const [catErr, setCatErr] = useState('');
  const [catAttempt, setCatAttempt] = useState(0);
  const [uploading, setUploading] = useState(false);
  // Speaking-only: filter the picker down to one Part + topic (e.g. Part 1 /
  // "Watching TV") so "Chọn tất cả" below can assign that whole group in one
  // click, instead of hunting down and ticking each question one at a time —
  // free-text `search` only ever matched the question wording, not the topic.
  const [speakPart, setSpeakPart] = useState('');
  const [speakTopic, setSpeakTopic] = useState('');
  const [speakTopics, setSpeakTopics] = useState([]);
  // Task 2 Templates: Band 6+ and Band 7+ are separate items — filter to one.
  const [tplLevel, setTplLevel] = useState('');
  const [essayFilter, setEssayFilter] = useState('');
  // Essential Grammar: lesson group (Tenses, Writing Foundation, …) — the
  // catalog row's meta. '' = every lesson, so "Chọn tất cả" assigns them all.
  const [grammarGroup, setGrammarGroup] = useState('');
  // Shadowing (Video): 'speaking' = the IELTS Speaking videos (Part 1/2/3 +
  // Mock test), '' = every video, else one chủ đề (catalog row .category)
  const [shadowCat, setShadowCat] = useState('speaking');
  // "🧩 Tự ghép đề Writing" panel (Full đề Writing only)
  const [wxBuilder, setWxBuilder] = useState(false);

  useEffect(() => {
    // No synchronous setState here for the cat !== 'speaking' case — that's
    // handled by the category <select>'s onChange (which already resets
    // speakPart/speakTopic) also clearing speakTopics directly, so this
    // effect body only ever does its state update inside the async
    // apiFetch callback below.
    if (cat !== 'speaking') return;
    let alive = true;
    const qs = speakPart ? `?part=${speakPart}` : '';
    apiFetch(`/speaking/topics${qs}`)
      .then((d) => { if (alive) setSpeakTopics(d.topics || []); })
      .catch(() => { if (alive) setSpeakTopics([]); });
    return () => { alive = false; };
  }, [cat, speakPart]);

  useEffect(() => {
    let alive = true;
    const qs = new URLSearchParams({ type: cat });
    if (searchQ) qs.set('search', searchQ);
    // The backend default (100) is smaller than several whole categories
    // (375 listening sections, ~800 speaking questions) — list everything so
    // every resource is pickable and "Chọn cả nhóm" never sees a truncated
    // slice. 2000 is listCatalog's own ceiling (CATALOG_MAX).
    qs.set('limit', '2000');
    if (cat === 'speaking') {
      if (speakPart) qs.set('part', speakPart);
      if (speakTopic) qs.set('topic', speakTopic);
    }
    if (cat === 'speaking_topic' && speakPart) qs.set('part', speakPart);
    if (cat === 'task2_template' && tplLevel) qs.set('level', tplLevel);
    apiFetch(`/classes/resources/catalog?${qs}`)
      .then((d) => { if (alive) { setCatalog(d.items || []); setCatErr(''); } })
      .catch((e) => { if (alive) { setCatalog([]); setCatErr(e.message || 'Lỗi kết nối'); } })
      .finally(() => { if (alive) setLoadingCat(false); });
    return () => { alive = false; };
  }, [cat, searchQ, speakPart, speakTopic, tplLevel, catAttempt]);

  // Adds every item currently listed (i.e. already filtered by search/part/
  // topic above) that isn't picked yet — the "assign this whole topic group"
  // action. Plain single-item toggling stays available for a mixed pick.
  function pickAllListed() {
    const already = new Set(picked.map((x) => keyOf(x.resourceType, x.resourceId)));
    const additions = visibleCatalog
      .filter((item) => !already.has(keyOf(cat, item._id)))
      .map((item) => ({ kind: 'internal', resourceType: cat, resourceId: item._id, resourceCode: item.resourceCode, label: item.label,
        ...(item.partsPickable !== undefined ? { partsPickable: item.partsPickable } : {}),
        ...(cat === 'speaking_topic' && item.meta ? { meta: item.meta } : {}) }));
    setPicked((p) => {
      const have = new Set(p.map((x) => keyOf(x.resourceType, x.resourceId)));
      return [...p, ...additions.filter((x) => !have.has(keyOf(x.resourceType, x.resourceId)))];
    });
    addGapFillsFor(additions);
  }

  // A picked Listening section/test brings its published gap-fill drill(s)
  // along, shown right after it as soon as it's ticked. They carry
  // `gapFillOf` (the source's key) so un-ticking the source — or changing a
  // full test's sections — takes them away again. The teacher can still ✕ a
  // gap-fill on its own; save sends gapFillHandled so the server doesn't
  // re-add it.
  async function addGapFillsFor(sources) {
    const items = sources.filter((x) => GAPFILL_SOURCE_TYPES.has(x.resourceType));
    if (!items.length) return;
    let results;
    try {
      const d = await apiFetch('/classes/resources/gapfill-companions', {
        method: 'POST',
        body: JSON.stringify({ items: items.map((x) => ({ resourceType: x.resourceType, resourceId: x.resourceId, ...(x.parts?.length ? { parts: x.parts } : {}) })) }),
      });
      results = d.results || [];
    } catch (err) { toast(`Không tải được bài kèm theo: ${err.message}`, 'error'); return; }
    setPicked((list) => {
      let out = list;
      items.forEach((src, i) => {
        const srcKey = keyOf(src.resourceType, src.resourceId);
        // Source un-ticked (or its parts changed again) while we waited.
        const cur = out.find((x) => keyOf(x.resourceType, x.resourceId) === srcKey);
        if (!cur || (cur.parts || []).join(',') !== (src.parts || []).join(',')) return;
        out = out.filter((x) => x.gapFillOf !== srcKey);
        const have = new Set(out.map((x) => keyOf(x.resourceType, x.resourceId)));
        const gfs = (results[i] || [])
          .map((g) => ({ ...g, resourceType: g.resourceType || 'listening_gapfill' }))
          .filter((g) => !have.has(keyOf(g.resourceType, g._id)))
          .map((g) => ({ kind: 'internal', resourceType: g.resourceType, resourceId: g._id, resourceCode: '', label: g.label, gapFillOf: srcKey }));
        if (!gfs.length) return;
        const at = out.findIndex((x) => keyOf(x.resourceType, x.resourceId) === srcKey) + 1;
        out = [...out.slice(0, at), ...gfs, ...out.slice(at)];
      });
      return out;
    });
  }
  // Un-pick an item; its auto-added gap-fills go with it.
  function removePicked(p) {
    const k = keyOf(p.resourceType, p.resourceId);
    setPicked((list) => list.filter((x) => keyOf(x.resourceType, x.resourceId) !== k && x.gapFillOf !== k));
  }

  const keyOf = assignedKey;
  const assignedFor = (item) => assignedIndex.get(keyOf(cat, item._id));
  const assignedCount = catalog.filter((item) => assignedFor(item)).length;
  const visibleCatalog = catalog
    .filter((item) => !essayFilter || cat !== 'task2' || item.essayType === essayFilter)
    .filter((item) => !grammarGroup || !GROUP_FILTER_TYPES.has(cat) || item.meta === grammarGroup)
    .filter((item) => cat !== 'shadowing' || !shadowCat
      || (shadowCat === 'speaking' ? SPEAKING_VIDEO_CATS.has(item.category) : item.category === shadowCat))
    .filter((item) => !assignedFilter || (assignedFilter === 'done' ? !!assignedFor(item) : !assignedFor(item)));
  function togglePick(item) {
    const k = keyOf(cat, item._id);
    const existing = picked.find((x) => keyOf(x.resourceType, x.resourceId) === k);
    if (existing) return removePicked(existing);
    const added = { kind: 'internal', resourceType: cat, resourceId: item._id, resourceCode: item.resourceCode, label: item.label,
      ...(item.partsPickable !== undefined ? { partsPickable: item.partsPickable } : {}),
      ...(cat === 'speaking_topic' && item.meta ? { meta: item.meta } : {}) };
    setPicked((p) => (p.some((x) => keyOf(x.resourceType, x.resourceId) === k) ? p : [...p, added]));
    addGapFillsFor([added]);
  }
  // Passage/Section chips on a picked full test (undefined = whole test).
  function togglePickedPart(p, n) {
    const k = keyOf(p.resourceType, p.resourceId);
    const parts = toggledParts(p.parts, n, TEST_PARTS[p.resourceType].count);
    setPicked((list) => list.map((x) => {
      if (keyOf(x.resourceType, x.resourceId) !== k) return x;
      const { parts: _old, ...rest } = x; // eslint-disable-line no-unused-vars
      return parts ? { ...rest, parts } : rest;
    }));
    // Only the chosen sections' gap-fills should come along.
    addGapFillsFor([{ ...p, parts }]);
  }
  // Luyện tập / Thi thật on picked Reading/Listening items ('' = HS tự chọn).
  // onlyKey: just that item; null = every mode-capable item.
  function setPickedMode(mode, onlyKey = null) {
    setPicked((list) => list.map((x) => {
      if (!EXAM_MODE_TYPES.has(x.resourceType)) return x;
      if (onlyKey && keyOf(x.resourceType, x.resourceId) !== onlyKey) return x;
      const { examMode, ...rest } = x; // eslint-disable-line no-unused-vars
      return mode ? { ...rest, examMode: mode } : rest;
    }));
  }
  // A freshly paired "đề tự ghép" — listed + picked at once (mode still '' →
  // the teacher sets Luyện tập / Thi thật below).
  function addCustomWritingExam(row) {
    setWxBuilder(false);
    if (cat === 'writing_exam') setCatalog((c) => (c.some((x) => String(x._id) === String(row._id)) ? c : [row, ...c]));
    const k = keyOf('writing_exam', row._id);
    setPicked((p) => (p.some((x) => keyOf(x.resourceType, x.resourceId) === k) ? p
      : [...p, { kind: 'internal', resourceType: 'writing_exam', resourceId: row._id, resourceCode: '', label: row.label }]));
    toast(`Đã ghép đề "${row.label}" — chọn chế độ Luyện tập / Thi thật bên dưới`);
  }
  const pickedTests = picked.filter((p) => EXAM_MODE_TYPES.has(p.resourceType));
  const sameMode = pickedTests.every((p) => (p.examMode || '') === (pickedTests[0]?.examMode || ''));
  const isPicked = (item) => picked.some((x) => keyOf(x.resourceType, x.resourceId) === keyOf(cat, item._id));

  async function uploadImages(e) {
    const files = [...e.target.files];
    if (!files.length) return;
    const input = e.target;
    const fd = new FormData();
    files.forEach((f) => fd.append('images', f));
    // "Giao bài" waits for it — saving mid-upload used to give the
    // assignment without the photos, silently
    setUploading(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API}/classes/${cls._id}/assignments/images`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || 'Upload lỗi');
      setImages((im) => [...im, { kind: 'image', images: d.images, title: '', instruction: '' }]);
    } catch (err) { toast(err.message, 'error'); }
    finally {
      setUploading(false);
      input.value = '';
    }
  }

  // Everything the teacher can change — to tell whether closing loses work.
  const formSnapshot = JSON.stringify({ title, instruction, isExam, deadline, picked, externals, images, vocabGoals, vocabLists });
  const initialSnapshot = useRef(formSnapshot);
  // ✕ / Huỷ / a click outside the box: ask first when something would be
  // lost (one stray click outside used to throw a whole half-built
  // assignment away).
  function requestClose() {
    if (savingRef.current) return;
    if (formSnapshot === initialSnapshot.current) { onClose(); return; }
    confirm(isEdit ? 'Đóng mà không lưu? Các thay đổi vừa sửa sẽ mất.' : 'Đóng mà không giao? Bài tập đang soạn sẽ mất.', onClose);
  }

  async function save() {
    if (savingRef.current) return;
    if (uploading) return toast('Đợi ảnh tải lên xong rồi giao bài', 'error');
    const resources = [
      ...picked.map(({ partsPickable, gapFillOf, meta, ...x }) => x), // eslint-disable-line no-unused-vars
      ...externals.filter((x) => x.url.trim()).map((x) => ({ kind: 'external', ...x })),
      ...images,
      ...vocabGoals.map((g) => ({ kind: 'vocab_goal', wordCount: Number(g.count), bookSlot: g.slot ? Number(g.slot) : null })),
      ...vocabLists.map((l) => ({ kind: 'vocab_list', title: l.title.trim(), words: l.words })),
    ];
    if (!title.trim()) return toast('Nhập tên bài tập', 'error');
    const badList = vocabLists.find((l) => l.words.length < LIST_MIN_WORDS || l.words.length > LIST_MAX_WORDS || l.words.some((w) => !w.meaning.trim()));
    if (badList) return toast(`Bộ từ "${badList.title || 'chưa đặt tên'}" cần ${LIST_MIN_WORDS}–${LIST_MAX_WORDS} từ và đủ nghĩa`, 'error');
    if (!resources.length) return toast('Chọn ít nhất một tài nguyên', 'error');
    // A deadline already gone counts as missed for every student straight
    // away (warning / locks) — a mistyped date must not do that unasked.
    // On an edit, only when the deadline itself was changed.
    const dlChanged = !isEdit || deadline !== toDatetimeLocalValue(assignment.deadline);
    if (dlChanged && deadlinePassed(deadline)) {
      confirm(`Deadline ${deadline.replace('T', ' ')} đã qua — học viên chưa làm sẽ bị tính trễ hạn ngay. Vẫn ${isEdit ? 'lưu' : 'giao'}?`, () => send(resources));
      return;
    }
    send(resources);
  }

  async function send(resources) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const url = isEdit ? `/classes/${cls._id}/assignments/${assignment._id}` : `/classes/${cls._id}/assignments`;
      const d = await apiFetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify({
          title: title.trim(), instruction: instruction.trim(), deadline: deadline || null, resources, gapFillHandled: true, isExam,
          ...(isEdit ? {} : { clientKey }),
        }),
      });
      toast(isEdit ? 'Đã lưu thay đổi'
        : d?.duplicate ? 'Bài này đã được giao ở lần gửi trước — không tạo thêm bản nữa' : 'Đã giao bài tập');
      savingRef.current = false;
      onSaved();
      onClose();
    } catch (err) { toast(err.message, 'error'); }
    finally { savingRef.current = false; setSaving(false); }
  }

  const totalRes = picked.length + externals.filter((x) => x.url.trim()).length + images.length + vocabGoals.length + vocabLists.length;

  return (
    <div className="modal-overlay" onClick={requestClose}>
      <div className="modal" style={{ maxWidth: 760, maxHeight: '94vh', display: 'flex', flexDirection: 'column' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{isEdit ? 'Sửa bài tập' : isMockPreset ? '🧪 Bài thi Full Mock Test của lớp' : 'Tạo bài tập'} — {cls.name}</h3>
          <button className="modal-close" onClick={requestClose} aria-label="Đóng">✕</button>
        </div>
        <div style={{ padding: '18px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Tên bài tập *</label>
            <input className="form-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Assignment 24/10" />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Hướng dẫn</label>
            <textarea className="form-input" rows={isMockPreset ? 6 : 2} value={instruction} onChange={(e) => setInstruction(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0, maxWidth: 280 }}>
            <label className="form-label">Deadline</label>
            <input className="form-input" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </div>
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13, cursor: 'pointer', padding: '8px 12px', borderRadius: 8,
            border: `1px solid ${(isExam ?? autoIsExam(picked)) ? '#b91c1c' : 'var(--border)'}`, background: (isExam ?? autoIsExam(picked)) ? '#fef2f2' : 'transparent' }}>
            <input type="checkbox" checked={isExam ?? autoIsExam(picked)} onChange={(e) => setIsExam(e.target.checked)} style={{ marginTop: 2 }} />
            <span>
              <b>🧪 Đây là bài thi</b> — học viên luôn làm được, <b>không bị khoá</b> dù còn nợ bài tập cũ.
              {isExam === null && <span style={{ color: 'var(--text3)' }}> (Tự động: {autoIsExam(picked) ? 'có bài thi Writing / Mock Test' : 'bài tập thường'})</span>}
            </span>
          </label>

          <fieldset style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
            <legend style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)', padding: '0 6px' }}>Tài nguyên trên hệ thống</legend>
            <div style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
              <select className="form-input" value={cat}
                title="Loại bài tập — nhóm theo kỹ năng"
                style={{ width: 280, fontWeight: 700, borderLeft: `5px solid ${RES_GROUP_OF[cat]?.color || 'var(--border)'}` }}
                onChange={(e) => {
                  // Clear the old category's rows + show loading immediately so
                  // the list never shows the previous type's items (wrong
                  // labels/meta) until the new fetch resolves.
                  setCatalog([]); setLoadingCat(true);
                  setCat(e.target.value); setSpeakPart(''); setSpeakTopic(''); setSpeakTopics([]); setTplLevel(''); setEssayFilter(''); setGrammarGroup(''); setWxBuilder(false);
                }}>
                {RES_GROUPS.map((g) => (
                  <optgroup key={g.key} label={g.label} style={{ color: g.color, backgroundColor: '#fff', fontWeight: 800, fontStyle: 'normal' }}>
                    {g.types.map((t) => (
                      <option key={t} value={t} style={{ color: g.color, backgroundColor: g.bg, fontWeight: 600 }}>
                        {g.icon} {RES_LABEL[t]}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <input className="form-input" style={{ flex: 1, minWidth: 140 }} placeholder="Tìm..." value={search} onChange={(e) => setSearch(e.target.value)} />
              {cat !== 'mock_test' && (
                <select className="form-input" style={{ width: 150 }} value={assignedFilter} onChange={(e) => setAssignedFilter(e.target.value)} title="Lọc theo bài đã giao cho lớp này">
                  <option value="">Tất cả bài</option>
                  <option value="new">Chưa giao</option>
                  <option value="done">Đã giao</option>
                </select>
              )}
              {cat === 'task2' && (
                <select className="form-input" style={{ width: 180 }} value={essayFilter} onChange={(e) => setEssayFilter(e.target.value)} title="Lọc theo dạng bài Task 2">
                  <option value="">Tất cả dạng bài</option>
                  {Object.entries(ESSAY_TYPES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
                </select>
              )}
              {GROUP_FILTER_TYPES.has(cat) && (
                <select className="form-input" style={{ width: 200 }} value={grammarGroup} onChange={(e) => setGrammarGroup(e.target.value)}
                  title={cat === 'grammar' ? 'Lọc theo nhóm bài ngữ pháp' : 'Lọc theo quyển và unit'}>
                  <option value="">{cat === 'grammar' ? 'Tất cả nhóm' : cat === 'speaking_course_lesson' || cat === 'writing_course_lesson' ? 'Tất cả quyển & giai đoạn' : 'Tất cả quyển & unit'}</option>
                  {[...new Set(catalog.map((i) => i.meta).filter(Boolean))].map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              )}
              {cat === 'shadowing' && (
                <select className="form-input" style={{ width: 230 }} value={shadowCat} onChange={(e) => setShadowCat(e.target.value)} title="Lọc video theo chủ đề">
                  <option value="speaking">🎤 Video Speaking (Part 1/2/3 + Mock)</option>
                  <option value="">Tất cả video</option>
                  {[...new Map(catalog.map((i) => [i.category, String(i.meta || '').split(' · ')[0]])).entries()]
                    .filter(([k]) => k).map(([k, label]) => <option key={k} value={k}>{label || k}</option>)}
                </select>
              )}
              {cat === 'task2_template' && (
                <select className="form-input" style={{ width: 150 }} value={tplLevel} title="Band 6+ và Band 7+ là 2 bài riêng"
                  onChange={(e) => { setCatalog([]); setLoadingCat(true); setTplLevel(e.target.value); }}>
                  <option value="">Cả 2 band</option>
                  <option value="band6">🌱 Band 6+</option>
                  <option value="band7">🏆 Band 7+</option>
                </select>
              )}
              {cat === 'speaking_topic' && (
                <select className="form-input" style={{ width: 170 }} value={speakPart} title="Part 2 tự kèm các câu Part 3 cùng chủ đề"
                  onChange={(e) => { setCatalog([]); setLoadingCat(true); setSpeakPart(e.target.value); }}>
                  <option value="">Part 1 + Part 2</option>
                  <option value="1">Part 1 (theo topic)</option>
                  <option value="2">Part 2 + Part 3</option>
                </select>
              )}
              {cat === 'speaking' && (
                <>
                  <select className="form-input" style={{ width: 90 }} value={speakPart} onChange={(e) => { setSpeakPart(e.target.value); setSpeakTopic(''); }}>
                    <option value="">Part</option>
                    <option value="1">Part 1</option>
                    <option value="2">Part 2</option>
                    <option value="3">Part 3</option>
                  </select>
                  <select className="form-input" style={{ width: 200 }} value={speakTopic} onChange={(e) => setSpeakTopic(e.target.value)}>
                    <option value="">Tất cả chủ đề</option>
                    {speakTopics.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </>
              )}
            </div>
            {RES_RULE[cat] && (
              <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 8 }}>ℹ️ {RES_RULE[cat]}</div>
            )}
            {cat === 'writing_exam' && (
              <div style={{ marginBottom: 8 }}>
                {wxBuilder
                  ? <CustomWritingExamBuilder onCreated={addCustomWritingExam} onCancel={() => setWxBuilder(false)} />
                  : (
                    <button type="button" className="btn btn-ghost btn-sm" style={{ fontWeight: 700, color: '#c2410c', borderColor: '#c2410c' }} onClick={() => setWxBuilder(true)}>
                      🧩 Tự ghép đề (chọn 1 Task 1 + 1 Task 2)
                    </button>
                  )}
              </div>
            )}
            {cat !== 'mock_test' && !loadingCat && catalog.length > 0 && (
              <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 6 }}>
                Lớp này: <b style={{ color: 'var(--green)' }}>{assignedCount} đã giao</b> · <b>{catalog.length - assignedCount} chưa giao</b> / {catalog.length} bài
              </div>
            )}
            {cat === 'task2_template' && tplLevel && visibleCatalog.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={pickAllListed}>
                  ✓ Chọn cả {visibleCatalog.length} dạng {tplLevel === 'band6' ? 'Band 6+' : 'Band 7+'}{assignedFilter === 'new' ? ' (chưa giao)' : assignedFilter === 'done' ? ' (đã giao)' : ''}
                </button>
              </div>
            )}
            {GROUP_FILTER_TYPES.has(cat) && visibleCatalog.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={pickAllListed}>
                  ✓ Chọn tất cả {visibleCatalog.length} {cat === 'grammar' ? 'bài' : 'buổi'}{grammarGroup ? (cat === 'grammar' ? ` nhóm "${grammarGroup}"` : ` · ${grammarGroup}`) : (cat === 'grammar' ? ' ngữ pháp' : cat === 'speaking_course_lesson' ? ' Speaking' : cat === 'writing_course_lesson' ? ' Writing' : ' Mindset')}{assignedFilter === 'new' ? ' (chưa giao)' : assignedFilter === 'done' ? ' (đã giao)' : ''}
                </button>
              </div>
            )}
            {cat === 'speaking' && speakPart && visibleCatalog.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={pickAllListed}>
                  ✓ Chọn cả nhóm ({visibleCatalog.length} câu — Part {speakPart}{speakTopic ? `, "${speakTopic}"` : ', tất cả chủ đề'}{assignedFilter === 'new' ? ', chưa giao' : assignedFilter === 'done' ? ', đã giao' : ''})
                </button>
              </div>
            )}
            {cat === 'mock_test' ? (
              <MockBundlePicker
                current={picked.find((p) => p.resourceType === 'mock_test')}
                onPick={(item) => setPicked((p) => [...p.filter((x) => x.resourceType !== 'mock_test'), item])}
                assignedIndex={assignedIndex}
              />
            ) : (
            <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 6 }}>
              {loadingCat ? <div style={{ padding: 10, color: 'var(--text3)' }}>Đang tải…</div>
                : catErr ? (
                  <div style={{ padding: 10, color: 'var(--text3)' }}>
                    ⚠️ Không tải được danh sách bài ({catErr}).{' '}
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setLoadingCat(true); setCatErr(''); setCatAttempt((n) => n + 1); }}>Thử lại</button>
                  </div>
                )
                : visibleCatalog.length === 0 ? <div style={{ padding: 10, color: 'var(--text3)' }}>{catalog.length ? (assignedFilter === 'new' ? 'Đã giao hết các bài trong danh sách này' : 'Chưa giao bài nào trong danh sách này') : 'Không có kết quả'}</div>
                : visibleCatalog.map((item) => {
                  const given = assignedFor(item);
                  return (
                    <label key={String(item._id)} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderBottom: '1px solid var(--border)', cursor: 'pointer', fontSize: 13 }}>
                      <input type="checkbox" checked={isPicked(item)} onChange={() => togglePick(item)} />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        {item.label}
                        {given && (
                          <span style={{ display: 'block', fontSize: 11, color: 'var(--text3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={assignedTooltip(given)}>
                            trong "{given[0].title}"{given[0].createdAt ? ` · ${formatDate(given[0].createdAt)}` : ''}{given.length > 1 ? ` (+${given.length - 1} bài khác)` : ''}
                          </span>
                        )}
                      </span>
                      {item.essayType && <EssayTypeBadge type={item.essayType} />}
                      {item.meta && <span style={{ fontSize: 11, color: 'var(--text3)' }}>{item.meta}{item.pages ? ` · sách tr. ${item.pages}` : ''}</span>}
                      {given
                        ? <span className="badge badge-green" title={assignedTooltip(given)} style={{ whiteSpace: 'nowrap' }}>✓ Đã giao{given.length > 1 ? ` ×${given.length}` : ''}</span>
                        : <span className="badge badge-gray" style={{ whiteSpace: 'nowrap' }}>Chưa giao</span>}
                      <PreviewLink href={studentUrlFor({ resourceType: cat, resourceId: item._id, resourceCode: item.resourceCode })} />
                    </label>
                  );
                })}
            </div>
            )}
            {picked.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {picked.map((p) => (
                  <span key={keyOf(p.resourceType, p.resourceId)} className="badge badge-blue">
                    {RES_LABEL[p.resourceType]}:{' '}
                    {p.resourceType === 'mock_test'
                      ? mockBundleSummary(p)
                      : <a href={studentUrlFor(p) || undefined} target="_blank" rel="noopener noreferrer" title="Mở bài này ở tab mới" style={{ color: 'inherit' }}>{p.label}</a>}
                    {p.parts?.length ? <b style={{ marginLeft: 4 }}>({partsText(p.resourceType, p.parts)})</b> : null}
                    {p.resourceType === 'speaking_topic' && p.meta ? <span style={{ marginLeft: 4, fontWeight: 400 }}>({p.meta})</span> : null}
                    {p.examMode ? <b style={{ marginLeft: 4 }}>· {examModeText(p.examMode)}</b> : null}
                    {p.resourceType !== 'mock_test' && assignedIndex.has(keyOf(p.resourceType, p.resourceId)) && (
                      <span title={assignedTooltip(assignedIndex.get(keyOf(p.resourceType, p.resourceId)))} style={{ marginLeft: 4, fontWeight: 700 }}>· đã giao trước</span>
                    )}
                    {p.gapFillOf && <span style={{ marginLeft: 4, fontWeight: 400 }} title="Tự thêm theo bài đã chọn (gap-fill của bài nghe / từ vựng của câu chuyện Part 2) — bấm ✕ nếu không muốn giao">· tự thêm</span>}
                    <button type="button" onClick={() => removePicked(p)} title="Bỏ bài này"
                      style={{ marginLeft: 6, background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}>✕</button>
                  </span>
                ))}
              </div>
            )}
            {pickedTests.length > 0 && (
              <div style={{ marginTop: 10, padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)' }}>
                  Phần &amp; chế độ làm bài <span style={{ fontWeight: 400, color: 'var(--text3)' }}>— đề full mặc định cả đề, bấm để bỏ phần không giao · chọn Luyện tập / Thi thật thì chỉ bài làm đúng chế độ đó mới tính hoàn thành</span>
                </div>
                {pickedTests.length > 1 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12, color: 'var(--text2)' }}>
                    <span>Đặt chế độ cho tất cả:</span>
                    <ExamModeChips value={sameMode ? (pickedTests[0].examMode || '') : null} onChange={(m) => setPickedMode(m)} />
                  </div>
                )}
                {pickedTests.map((p) => {
                  const cantSplit = p.resourceType === 'listening_test' && p.partsPickable === false;
                  const g = RES_GROUP_OF[p.resourceType];
                  const isFull = !!TEST_PARTS[p.resourceType];
                  const k = keyOf(p.resourceType, p.resourceId);
                  const partsNote = p.resourceType === 'writing_exam' ? 'Task 1 + Task 2 · 60 phút'
                    : !isFull ? (p.resourceType === 'reading_practice' ? 'Bài đọc lẻ' : 'Bài nghe lẻ')
                    : cantSplit ? 'Đề này chưa có audio riêng từng Section — chỉ giao được cả đề'
                      : p.parts?.length ? `Giao ${partsText(p.resourceType, p.parts)} · học sinh mở đúng các phần này` : 'Cả đề';
                  const modeNote = p.examMode === 'simulation' ? 'bắt buộc Thi thật (có giám sát)'
                    : p.examMode === 'practice' ? 'bắt buộc Luyện tập' : 'HS tự chọn chế độ';
                  return (
                    <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 13 }}>
                      <span style={{ minWidth: 180, fontWeight: 600, color: g?.color }}>{g?.icon} {p.label}</span>
                      {isFull && (
                        <PartChips type={p.resourceType} parts={cantSplit ? undefined : p.parts} disabled={cantSplit}
                          color={g?.color} onToggle={(n) => togglePickedPart(p, n)} />
                      )}
                      <ExamModeChips value={p.examMode || ''} onChange={(m) => setPickedMode(m, k)} />
                      <span style={{ fontSize: 12, color: 'var(--text3)' }}>{partsNote} · {modeNote}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </fieldset>

          <VocabListsField lists={vocabLists} setLists={setVocabLists} />

          <fieldset style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
            <legend style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)', padding: '0 6px' }}>Sổ từ vựng cá nhân</legend>
            <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 8, lineHeight: 1.5 }}>
              Không cần giao thêm: học sinh trong lớp đã phải học <b>📅 từ vựng mỗi ngày</b> (30 từ mới mỗi phiên, sổ IELTS theo band mục tiêu).
              Chỉ thêm ở đây khi muốn giao riêng một sổ.
            </div>
            {vocabGoals.map((g, i) => {
              const usedSlots = vocabGoals.filter((_, j) => j !== i).map((x) => x.slot);
              const setGoal = (patch) => setVocabGoals((a) => a.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, fontSize: 13 }}>
                  Học
                  <input className="form-input" type="number" min={5} max={300} step={1} style={{ width: 90 }}
                    value={g.count} onChange={(e) => setGoal({ count: e.target.value })} />
                  từ trong
                  <select className="form-input" style={{ width: 210 }} value={g.slot} onChange={(e) => setGoal({ slot: e.target.value })}>
                    {vocabGoals.length === 1 && <option value="">1 sổ bất kỳ (kể cả sổ tự tạo, sổ IELTS)</option>}
                    {[1, 2, 3, 4, 5].map((s) => (
                      <option key={s} value={String(s)} disabled={usedSlots.includes(String(s))}>{slotName(s)}</option>
                    ))}
                  </select>
                  <button className="btn btn-ghost btn-sm" onClick={() => setVocabGoals((a) => a.filter((_, j) => j !== i))}>✕</button>
                </div>
              );
            })}
            {vocabGoals.length < 5 && (
              <button className="btn btn-ghost btn-sm" onClick={() => setVocabGoals((a) => {
                if (!a.length) return [{ count: '100', slot: '' }];
                // "any book" is only allowed alone (the only goal then) — pin it to Sổ 1.
                const fixed = a.map((x) => (x.slot ? x : { ...x, slot: '1' }));
                const free = ['1', '2', '3', '4', '5'].find((n) => !fixed.some((x) => x.slot === n));
                return [...fixed, { count: fixed[fixed.length - 1].count, slot: free }];
              })}>
                + {vocabGoals.length ? 'Thêm sổ' : 'Giao học từ trong sổ từ vựng của học sinh'}
              </button>
            )}
            {vocabGoals.length > 0 && (
              <>
                <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 6, lineHeight: 1.5 }}>
                  Chọn một sổ: chỉ tính sổ đó. Chọn "1 sổ bất kỳ": tính sổ tốt nhất của học sinh, kể cả sổ tự tạo và sổ IELTS 0–4.0 / 4–6+ / 6–7+. Tự động chấm theo kết quả luyện tập
                  trong sổ, tính từ lúc giao bài: đạt khi luyện đủ số từ trong sổ và đúng ≥70%. Sổ phải có đủ số từ được giao — sổ
                  còn thiếu từ thì chưa được tính (học sinh được nhắc lưu thêm từ). Học sinh tự bấm "đã thuộc" không được tính.
                  Giao nhiều sổ (vd 50 từ Sổ Reading + 50 từ Sổ Listening) thì mỗi sổ được chấm riêng, đạt hết mới xong.
                </div>
              </>
            )}
          </fieldset>

          <fieldset style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
            <legend style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)', padding: '0 6px' }}>Link ngoài</legend>
            {externals.map((x, i) => (
              <div key={i} style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr auto', gap: 8, marginBottom: 6 }}>
                <input className="form-input" placeholder="https://..." value={x.url} onChange={(e) => setExternals((a) => a.map((y, j) => (j === i ? { ...y, url: e.target.value } : y)))} />
                <input className="form-input" placeholder="Tên bài" value={x.title} onChange={(e) => setExternals((a) => a.map((y, j) => (j === i ? { ...y, title: e.target.value } : y)))} />
                <button className="btn btn-ghost btn-sm" onClick={() => setExternals((a) => a.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
            <button className="btn btn-ghost btn-sm" onClick={() => setExternals((a) => [...a, { url: '', title: '', description: '' }])}>+ Thêm link</button>
          </fieldset>

          <fieldset style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
            <legend style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)', padding: '0 6px' }}>Hình ảnh bài tập</legend>
            <input type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={uploadImages} disabled={uploading} />
            {uploading && <span style={{ fontSize: 12, color: 'var(--text3)', marginLeft: 8 }}>⏳ Đang tải ảnh lên…</span>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              {images.flatMap((g, gi) => g.images.map((im, ii) => (
                <div key={`${gi}-${ii}`} style={{ position: 'relative' }}>
                  <img src={im.url} alt="" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 6, border: '1px solid var(--border)' }} />
                  <button
                    onClick={() => setImages((a) => a
                      .map((g2, j) => (j === gi ? { ...g2, images: g2.images.filter((_, k) => k !== ii) } : g2))
                      .filter((g2) => g2.images.length))}
                    style={{ position: 'absolute', top: -6, right: -6, background: 'var(--danger)', color: '#fff', border: 'none', borderRadius: '50%', width: 18, height: 18, cursor: 'pointer', fontSize: 11 }}
                  >✕</button>
                </div>
              )))}
            </div>
          </fieldset>

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: 'var(--text3)' }}>{totalRes} tài nguyên</span>
            <button className="btn btn-ghost" onClick={requestClose}>Huỷ</button>
            <button className="btn btn-primary" disabled={saving || uploading} onClick={save}>
              {saving ? (isEdit ? 'Đang lưu...' : 'Đang giao...') : uploading ? 'Đang tải ảnh...' : (isEdit ? '💾 Lưu thay đổi' : '📤 Giao bài tập')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
