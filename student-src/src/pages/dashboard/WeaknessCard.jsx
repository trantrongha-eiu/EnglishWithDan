import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../../utils/api';
import { hasPremiumAccess } from '../../utils/plan';
import { openUpgrade } from '../../utils/shell';

// "Điểm cần cải thiện" — per skill the weakest question type / criterion
// (GET /weakness) + a Vocabulary chip for weak notebook words
// (GET /vocabbook/weak). States: chips / empty (not enough data) / error
// (+ Thử lại) / locked (Premium).
//
// Reading/Listening rows are IELTS question types — the same keys as the Bài
// lẻ "Dạng câu hỏi" filter (backend utils/questionTypes.js), labelled by the
// server — so a chip opens Bài lẻ with that type ticked (?qtype=).

// Fallback labels (server sends `label`; kept for an older API response)
const QTYPE = {
  matching: 'Matching', 'matching-features': 'Matching Features', 'matching-headings': 'Matching Headings',
  'matching-information': 'Matching Information', 'sentence-endings': 'Matching Sentence Endings',
  'multiple-choice': 'Multiple Choice', 'diagram-labelling': 'Map / Diagram Labelling',
  'sentence-completion': 'Sentence Completion', 'short-answer': 'Short-answer Questions',
  'summary-completion': 'Summary / Note / Table / Form', tfng: 'True / False / Not Given', ynng: 'Yes / No / Not Given',
};
const WRITING = { ta: 'Task Achievement / Response', cc: 'Coherence & Cohesion', lr: 'Lexical Resource', gra: 'Grammatical Range & Accuracy' };
const SPEAKING = { fluency: 'Fluency & Coherence', vocabulary: 'Lexical Resource', grammar: 'Grammatical Range & Accuracy', pronunciation: 'Pronunciation' };

const num = (v) => Number(v) || 0;
const typeLabel = (w) => w.label || QTYPE[w.type] || w.type;
// <50% / band <5 = red, <70% / band <6.5 = amber, else green
const accTone = (a) => (a < 0.5 ? 'bad' : a < 0.7 ? 'warn' : 'ok');
const bandTone = (b) => (b < 5 ? 'bad' : b < 6.5 ? 'warn' : 'ok');

function typeChip(rows, skill, page, icon, color) {
  const w = rows?.[0];
  if (!w) return null;
  const acc = num(w.accuracy);
  const total = num(w.total);
  const correct = w.correct != null ? num(w.correct) : Math.round(acc * total);
  const next = rows[1];
  return {
    icon, color, skill,
    label: typeLabel(w),
    detail: `${Math.round(acc * 100)}% đúng · ${correct}/${total} câu`,
    next: next ? `${typeLabel(next)} · ${Math.round(num(next.accuracy) * 100)}%` : '',
    bar: acc, tone: accTone(acc),
    href: QTYPE[w.type] ? `${page}?mode=single&qtype=${encodeURIComponent(w.type)}` : page,
    title: `Mở Bài lẻ ${skill} đã lọc sẵn dạng "${typeLabel(w)}"`,
  };
}

function criterionChip(rows, skill, labels, unit, page, icon, color) {
  const w = rows?.[0];
  if (!w) return null;
  const avg = num(w.avgScore);
  const next = rows[1];
  return {
    icon, color, skill,
    label: labels[w.criterion] || w.criterion,
    detail: `Band TB ${avg.toFixed(1)} · ${num(w.count)} ${unit}`,
    next: next ? `${labels[next.criterion] || next.criterion} · ${num(next.avgScore).toFixed(1)}` : '',
    bar: avg / 9, tone: bandTone(avg),
    href: page,
    title: `Tiêu chí thấp nhất trong các bài ${skill} đã chấm`,
  };
}

function buildChips(data, weakWords) {
  const chips = [
    typeChip(data.reading, 'Reading', '/app/reading', 'fa-book-open', 'blue'),
    typeChip(data.listening, 'Listening', '/app/listening', 'fa-headphones', 'purple'),
    criterionChip(data.writing, 'Writing', WRITING, 'lần chấm', '/app/writing', 'fa-pen-nib', 'pink'),
    criterionChip(data.speaking, 'Speaking', SPEAKING, 'câu trả lời', '/app/speaking', 'fa-microphone', 'orange'),
  ].filter(Boolean);
  if (weakWords.length) {
    chips.push({
      icon: 'fa-bookmark', color: 'green', skill: 'Vocabulary',
      label: weakWords.length >= 20 ? '20+ từ hay sai' : `${weakWords.length} từ hay sai`,
      detail: 'Sai ≥3 lần trong sổ từ', next: '',
      to: '/dashboard/practice?src=weak', title: 'Ôn lại các từ hay sai',
    });
  }
  return chips;
}

function ChipBody({ c }) {
  return (
    <>
      <div className="weakness-chip-icon"><i className={`fas ${c.icon}`} /></div>
      <div className="weakness-chip-body">
        <div className="weakness-chip-skill">{c.skill}</div>
        <div className="weakness-chip-label">{c.label}</div>
        <div className={`weakness-chip-detail${c.tone ? ` weakness-tone--${c.tone}` : ''}`}>{c.detail}</div>
        {c.bar != null && (
          <div className={`weakness-chip-bar weakness-tone--${c.tone}`} aria-hidden="true">
            <span style={{ width: `${Math.max(3, Math.min(100, Math.round(c.bar * 100)))}%` }} />
          </div>
        )}
        {c.next && <div className="weakness-chip-next">Tiếp theo: {c.next}</div>}
      </div>
      <i className="fas fa-chevron-right weakness-chip-go" aria-hidden="true" />
    </>
  );
}

// The Vocabulary chip is extra: its list failing must not hide the skills
const fetchWeakness = () => Promise.all([apiFetch('/weakness'), apiFetch('/vocabbook/weak?limit=20').catch(() => null)])
  .then(([data, weak]) => ({ chips: buildChips(data || {}, weak?.words || []) }))
  .catch(err => (err?.body?.requiresPremium ? { locked: true } : { error: true }));

export default function WeaknessCard() {
  const navigate = useNavigate();
  const [locked] = useState(() => !hasPremiumAccess());
  const [st, setSt] = useState(null); // null = loading | { chips } | { error } | { locked }

  const load = useCallback(() => fetchWeakness().then(setSt), []);
  useEffect(() => { if (!locked) load(); }, [locked, load]);

  const view = locked ? { locked: true } : st;
  return (
    <div className="weakness-card" style={{ marginBottom: 24 }}>
      <div className="weakness-card-title"><i className="fas fa-bullseye" /> Điểm cần cải thiện</div>
      {!view && <div className="weakness-state"><div className="weakness-state-sub">Đang tải…</div></div>}
      {view?.locked && (
        <div className="weakness-state">
          <div className="weakness-state-icon"><i className="fas fa-crown" /></div>
          <div className="weakness-state-title">Phân tích điểm yếu là tính năng Premium</div>
          <button className="btn btn-primary btn-sm" onClick={() => openUpgrade()}>Nâng cấp Premium</button>
        </div>
      )}
      {view?.error && (
        <div className="weakness-state">
          <div className="weakness-state-icon weakness-state-icon--error"><i className="fas fa-triangle-exclamation" /></div>
          <div className="weakness-state-title">Chưa tải được phân tích điểm yếu.</div>
          <button className="btn btn-ghost btn-sm" onClick={() => { setSt(null); load(); }}>Thử lại</button>
        </div>
      )}
      {view?.chips && !view.chips.length && (
        <div className="weakness-state">
          <div className="weakness-state-icon"><i className="fas fa-seedling" /></div>
          <div className="weakness-state-title">Chưa đủ dữ liệu để phân tích.</div>
          <div className="weakness-state-sub">Làm thêm vài bài Reading, Listening, Writing hoặc Speaking để thấy điểm yếu của em.</div>
          <a className="btn btn-primary btn-sm" href="/app/reading">Luyện ngay</a>
        </div>
      )}
      {view?.chips?.length > 0 && (
        <>
          <div className="weakness-chips">
            {view.chips.map(c => (c.href
              ? <a key={c.skill} className={`weakness-chip weakness-chip--${c.color}`} href={c.href} title={c.title}><ChipBody c={c} /></a>
              : (
                <div key={c.skill} className={`weakness-chip weakness-chip--${c.color}`} role="button" tabIndex={0} title={c.title}
                  onClick={() => navigate(c.to)} onKeyDown={(e) => { if (e.key === 'Enter') navigate(c.to); }}>
                  <ChipBody c={c} />
                </div>
              )))}
          </div>
          <div className="weakness-card-note">
            Tính từ bài làm 3 tháng gần nhất; mỗi dạng/tiêu chí cần ít nhất 3 câu hoặc 3 lần chấm. Bấm vào thẻ để luyện đúng dạng đó.
          </div>
        </>
      )}
    </div>
  );
}
