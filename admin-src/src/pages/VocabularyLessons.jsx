import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, formatDate } from '../utils/api';
import { downloadCsv } from '../utils/csvDownload';
import { useToast } from '../contexts/ToastContext';
import { useConfirm } from '../components/ConfirmDialog';
import { useAuth } from '../contexts/AuthContext';
import LessonPreview from '../components/LessonPreview';
import CoverImageField from '../components/CoverImageField';
import SearchMatch from '../utils/searchMatch';
import { useLatest } from '../hooks/useLatest';

const DIFFICULTY_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const PREFILL_KEY = 'vocabLessonImportPrefill';

function LessonMetaModal({ lesson, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    title: lesson.title,
    description: lesson.description || '',
    difficulty: lesson.difficulty,
    order: lesson.order ?? 0,
    targetClass: lesson.targetClass || '',
    thumbnailUrl: lesson.thumbnailUrl || '',
  });
  const [saving, setSaving] = useState(false);

  const set = k => e => setForm(f => ({
    ...f,
    [k]: e.target.type === 'number' ? Number(e.target.value) : e.target.value,
  }));

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch(`/vocabulary-lessons/admin/${lesson._id}`, { method: 'PUT', body: JSON.stringify(form) });
      toast('Đã cập nhật');
      onSaved(); onClose();
    } catch (err) { toast(err.message, 'error'); }
    finally { setSaving(false); }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 560 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">Sửa thông tin bài học</h3>
          <button className="modal-close" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        <form onSubmit={save} style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="form-group">
            <label className="form-label">Tiêu đề *</label>
            <input className="form-input" value={form.title} onChange={set('title')} required />
          </div>
          <div className="form-group">
            <label className="form-label">Mô tả</label>
            <textarea className="form-input" rows={2} value={form.description} onChange={set('description')} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: 12 }}>
            <div className="form-group">
              <label className="form-label">Difficulty</label>
              <select className="form-input" value={form.difficulty} onChange={set('difficulty')}>
                {DIFFICULTY_LEVELS.map(l => <option key={l}>{l}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Order</label>
              <input className="form-input" type="number" value={form.order} onChange={set('order')} />
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Lớp (để trống = hiện cho mọi học sinh)</label>
            <input className="form-input" placeholder="VD: 6, 6.5, 7..." value={form.targetClass} onChange={set('targetClass')} />
          </div>
          <CoverImageField value={form.thumbnailUrl} onChange={v => setForm(f => ({ ...f, thumbnailUrl: v }))}
            hint="Card Vocab Topics của học sinh. Để trống: hiện logo." />
          <div style={{ fontSize: 12, color: 'var(--text3)' }}>
            Muốn sửa danh sách từ vựng? Dùng "📋 Sửa nội dung" ở bảng danh sách để paste lại lesson.
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Huỷ</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Đang lưu...' : 'Lưu'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function PreviewModal({ lessonId, onClose }) {
  const toast = useToast();
  const [lesson, setLesson] = useState(null);

  useEffect(() => {
    apiFetch(`/vocabulary-lessons/admin/${lessonId}`)
      .then(d => setLesson(d.lesson))
      .catch(e => toast(e.message, 'error'));
  }, [lessonId, toast]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 720, maxHeight: '92vh', display: 'flex', flexDirection: 'column' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">👁 Preview</h3>
          <button className="modal-close" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        <div style={{ overflowY: 'auto', flex: 1, padding: '16px 24px' }}>
          {!lesson ? <div style={{ color: 'var(--text2)' }}>Đang tải...</div> : <LessonPreview lesson={lesson} words={lesson.words} />}
        </div>
      </div>
    </div>
  );
}

function ImportHistoryModal({ onClose }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null); // full entry incl. rawText, once opened

  useEffect(() => {
    apiFetch('/vocabulary-lessons/admin/import-history')
      .then(d => setHistory(d.history || []))
      .catch(e => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [toast]);

  async function openDetail(id) {
    try {
      const d = await apiFetch(`/vocabulary-lessons/admin/import-history/${id}`);
      setDetail(d.entry);
    } catch (e) { toast(e.message, 'error'); }
  }

  function retryInImportPage() {
    sessionStorage.setItem(PREFILL_KEY, detail.rawText);
    onClose();
    navigate('/vocabulary-lessons/import');
  }

  function copyRawText() {
    navigator.clipboard.writeText(detail.rawText)
      .then(() => toast('Đã copy nội dung gốc'))
      .catch(() => toast('Không copy được', 'error'));
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 640, maxHeight: '92vh', display: 'flex', flexDirection: 'column' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">📜 Import History</h3>
          <button className="modal-close" onClick={() => (detail ? setDetail(null) : onClose())} aria-label="Đóng">✕</button>
        </div>

        {detail ? (
          <div style={{ overflowY: 'auto', flex: 1, padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setDetail(null)}>← Quay lại danh sách</button>
            <div>
              <span className={`badge ${detail.status === 'success' ? 'badge-green' : 'badge-red'}`}>
                {detail.status === 'success' ? '✓ Thành công' : '✗ Thất bại'}
              </span>
              <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--text3)' }}>{formatDate(detail.createdAt)}</span>
            </div>
            {detail.errorMessages?.length > 0 && (
              <div style={{ padding: '10px 14px', borderRadius: 8, background: 'rgba(239,68,68,.1)', border: '1px solid rgba(239,68,68,.3)', fontSize: 13, color: 'var(--danger)' }}>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {detail.errorMessages.map((e, i) => <li key={i}>{e}</li>)}
                </ul>
              </div>
            )}
            <pre style={{ fontFamily: 'var(--mono)', fontSize: 11.5, lineHeight: 1.7, margin: 0, background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: 12, whiteSpace: 'pre-wrap', maxHeight: 320, overflowY: 'auto' }}>{detail.rawText}</pre>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-ghost btn-sm" onClick={copyRawText}>📋 Copy nội dung</button>
              <button className="btn btn-primary btn-sm" onClick={retryInImportPage}>✏️ Sửa & Import lại</button>
            </div>
          </div>
        ) : (
          <div style={{ overflowY: 'auto', flex: 1, padding: '8px 12px' }}>
            {loading ? (
              <div style={{ padding: 20, color: 'var(--text2)' }}>Đang tải...</div>
            ) : history.length === 0 ? (
              <div style={{ padding: 20, color: 'var(--text2)' }}>Chưa có lần import nào</div>
            ) : history.map(h => (
              <div key={h._id} onClick={() => openDetail(h._id)}
                style={{ padding: '12px 12px', borderBottom: '1px solid var(--border)', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{h.currentTitle || h.title || '(không có tiêu đề)'}</div>
                  <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 2 }}>
                    {formatDate(h.createdAt)} · {h.wordCount} từ
                    {!h.lessonExists && h.status === 'success' && ' · lesson đã bị xoá'}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <span className={`badge ${h.status === 'success' ? 'badge-green' : 'badge-red'}`}>
                    {h.status === 'success' ? 'Imported' : 'Failed'}
                  </span>
                  {h.status === 'success' && h.lessonExists && (
                    <span className={`badge ${h.published ? 'badge-green' : 'badge-gray'}`}>{h.published ? 'Published' : 'Draft'}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function studentDisplayName(s) {
  return [s.firstName, s.lastName].filter(Boolean).join(' ') || s.username || '(không tên)';
}

function LessonStudentsModal({ lessonId, lessonTitle, onClose }) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [students, setStudents] = useState([]);
  const [missedWords, setMissedWords] = useState([]);
  const [detailStudent, setDetailStudent] = useState(null); // { userId, name } once a row is clicked
  const [detailHistory, setDetailHistory] = useState(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch(`/vocabulary-lessons/admin/${lessonId}/students`),
      apiFetch(`/vocabulary-lessons/admin/${lessonId}/missed-words`),
    ])
      .then(([s, w]) => { setStudents(s.students || []); setMissedWords(w.words || []); })
      .catch(e => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [lessonId, toast]);

  // Back → another student quickly: only the latest click may fill the
  // table (a slower first response used to show under the second name).
  const historyFor = React.useRef(null);
  async function openStudentHistory(student) {
    historyFor.current = student.userId;
    setDetailStudent({ userId: student.userId, name: studentDisplayName(student) });
    setDetailHistory(null);
    try {
      const d = await apiFetch(`/vocabulary-lessons/admin/${lessonId}/students/${student.userId}/history`);
      if (historyFor.current === student.userId) setDetailHistory(d.history || []);
    } catch (e) {
      if (historyFor.current !== student.userId) return;
      setDetailHistory([]);
      toast(e.message, 'error');
    }
  }

  async function doExport() {
    setExporting(true);
    try {
      await downloadCsv(`/vocabulary-lessons/admin/${lessonId}/export.csv`, `${lessonTitle}.csv`);
    } catch (e) { toast(e.message, 'error'); }
    finally { setExporting(false); }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 680, maxHeight: '92vh', display: 'flex', flexDirection: 'column' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">👥 {lessonTitle}</h3>
          <button className="modal-close" onClick={() => (detailStudent ? setDetailStudent(null) : onClose())} aria-label="Đóng">✕</button>
        </div>

        {detailStudent ? (
          <div style={{ overflowY: 'auto', flex: 1, padding: '16px 24px' }}>
            <button className="btn btn-ghost btn-sm" style={{ marginBottom: 12 }} onClick={() => setDetailStudent(null)}>← Quay lại danh sách</button>
            <div style={{ fontWeight: 700, marginBottom: 10 }}>{detailStudent.name} — Lịch sử làm bài</div>
            {detailHistory === null ? (
              <div style={{ color: 'var(--text2)' }}>Đang tải...</div>
            ) : detailHistory.length === 0 ? (
              <div style={{ color: 'var(--text2)' }}>Chưa có lần làm nào</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>NGÀY GIỜ</th><th>ĐIỂM</th><th>ĐÚNG/SAI</th><th>THỜI GIAN</th></tr></thead>
                  <tbody>
                    {detailHistory.map(h => (
                      <tr key={h._id}>
                        <td>{formatDate(h.createdAt)}</td>
                        <td>{h.score}%</td>
                        <td>{h.correct}/{h.wrong + h.correct}</td>
                        <td>{h.timeSpent}s</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div style={{ overflowY: 'auto', flex: 1, padding: '16px 24px' }}>
            {loading ? (
              <div style={{ color: 'var(--text2)' }}>Đang tải...</div>
            ) : (
              <>
                {missedWords.length > 0 && (
                  <div style={{ marginBottom: 16 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 8 }}>
                      Từ hay sai nhất
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {missedWords.map(w => (
                        <span key={w.word} className="badge badge-red" title={`${w.count} lượt sai`}>{w.word} ×{w.count}</span>
                      ))}
                    </div>
                  </div>
                )}

                {students.length === 0 ? (
                  <div style={{ color: 'var(--text2)' }}>Chưa có học sinh nào làm bài học này</div>
                ) : (
                  <div className="table-wrap">
                    <table className="table">
                      <thead><tr><th>HỌC SINH</th><th>GẦN NHẤT</th><th>BEST</th><th>SỐ LẦN</th><th>HOẠT ĐỘNG</th></tr></thead>
                      <tbody>
                        {students.map(s => (
                          <tr key={s.userId} style={{ cursor: 'pointer' }} onClick={() => openStudentHistory(s)}>
                            <td>{studentDisplayName(s)}</td>
                            <td>{s.score}%</td>
                            <td><strong>{s.bestScore}%</strong></td>
                            <td>{s.attemptCount}</td>
                            <td style={{ fontSize: 12, color: 'var(--text3)' }}>{formatDate(s.lastAttempt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {!detailStudent && (
          <div style={{ padding: '12px 24px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end' }}>
            <button className="btn btn-ghost btn-sm" onClick={doExport} disabled={exporting || students.length === 0}>
              {exporting ? 'Đang xuất...' : '⬇ Export CSV'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function VocabularyLessons() {
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [lessons, setLessons] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [editLesson, setEditLesson] = useState(null);
  const [previewId, setPreviewId] = useState(null);
  const [showHistory, setShowHistory] = useState(false);
  const [studentsLesson, setStudentsLesson] = useState(null);

  const load = () => apiFetch('/vocabulary-lessons/admin')
    .then(d => setLessons(d.lessons || []))
    .catch(e => toast(e.message, 'error'))
    .finally(() => setLoading(false));

  const loadRef = useLatest(load);
  useEffect(() => { loadRef.current(); }, [loadRef]);

  const filtered = lessons.filter(l =>
    !search || SearchMatch.matches([l.title, l.targetClass], search)
  );

  async function togglePublish(id, published) {
    setLessons(prev => prev.map(l => (l._id === id ? { ...l, published: !published } : l)));
    try {
      await apiFetch(`/vocabulary-lessons/admin/${id}/publish`, { method: 'PATCH', body: JSON.stringify({ published: !published }) });
      toast(published ? 'Đã unpublish' : 'Đã publish');
    } catch (e) {
      setLessons(prev => prev.map(l => (l._id === id ? { ...l, published } : l)));
      toast(e.message, 'error');
    }
  }

  async function duplicate(id) {
    try {
      const d = await apiFetch(`/vocabulary-lessons/admin/${id}/duplicate`, { method: 'POST' });
      toast(d.message);
      load();
    } catch (e) { toast(e.message, 'error'); }
  }

  function del(id, title) {
    confirm(`Xoá bài học "${title}"? Toàn bộ tiến độ học sinh cho bài này sẽ bị xoá (lịch sử import vẫn được giữ lại).`, async () => {
      try {
        await apiFetch(`/vocabulary-lessons/admin/${id}`, { method: 'DELETE' });
        setLessons(prev => prev.filter(l => l._id !== id));
        toast('Đã xoá');
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  return (
    <>
      {editLesson && <LessonMetaModal lesson={editLesson} onClose={() => setEditLesson(null)} onSaved={load} />}
      {previewId && <PreviewModal lessonId={previewId} onClose={() => setPreviewId(null)} />}
      {showHistory && <ImportHistoryModal onClose={() => setShowHistory(false)} />}
      {studentsLesson && (
        <LessonStudentsModal
          lessonId={studentsLesson._id}
          lessonTitle={studentsLesson.title}
          onClose={() => setStudentsLesson(null)}
        />
      )}

      <div className="section-header">
        <h2 className="section-title">Học Vocab Topics ({filtered.length})</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-ghost" onClick={() => setShowHistory(true)}>📜 Import History</button>
          <button className="btn btn-primary" onClick={() => navigate('/vocabulary-lessons/import')}>+ Import bài học</button>
        </div>
      </div>

      <div className="filter-bar" style={{ marginBottom: 16 }}>
        <input className="form-input search-input" placeholder="Tìm bài học..." value={search}
          onChange={e => setSearch(e.target.value)} style={{ maxWidth: 280 }} />
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>TIÊU ĐỀ</th><th>DIFFICULTY</th><th>LỚP</th><th>ORDER</th><th>SỐ TỪ</th><th>HOÀN THÀNH</th><th>ĐIỂM TB</th><th>HOẠT ĐỘNG</th><th>TRẠNG THÁI</th><th>NGÀY TẠO</th><th></th></tr></thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={11} className="table-empty">Đang tải...</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={11} className="table-empty">Chưa có bài học nào</td></tr>
            ) : filtered.map(l => (
              <tr key={l._id}>
                <td>
                  <strong>{l.title}</strong>
                  {l.description && <div style={{ fontSize: 11, color: 'var(--text3)' }}>{l.description.slice(0, 60)}</div>}
                </td>
                <td><span className="badge badge-blue">{l.difficulty}</span></td>
                <td>{l.targetClass ? <span className="badge badge-purple">{l.targetClass}</span> : <span style={{ color: 'var(--text3)', fontSize: 12 }}>Tất cả</span>}</td>
                <td>{l.order ?? 0}</td>
                <td>{l.wordCount ?? 0}</td>
                <td>{l.completedCount ?? 0}</td>
                <td>{l.averageScore != null ? `${l.averageScore}%` : '–'}</td>
                <td style={{ fontSize: 12, color: 'var(--text3)' }}>{l.lastActivity ? formatDate(l.lastActivity) : '–'}</td>
                <td>
                  <span className={`badge ${l.published ? 'badge-green' : 'badge-gray'}`}>
                    <span className="dot" />{l.published ? 'Published' : 'Draft'}
                  </span>
                </td>
                <td style={{ fontSize: 12, color: 'var(--text3)' }}>{formatDate(l.createdAt).split(' ')[0]}</td>
                <td>
                  <div className="row-actions">
                    <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setStudentsLesson(l)} title="Xem điểm học sinh">👥</button>
                    <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setPreviewId(l._id)} title="Preview">👁</button>
                    <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setEditLesson(l)} title="Sửa thông tin">✏️</button>
                    <button className="btn btn-ghost btn-sm btn-icon" onClick={() => navigate(`/vocabulary-lessons/import?lessonId=${l._id}`)} title="Sửa nội dung (re-import)">📋</button>
                    <button className="btn btn-ghost btn-sm btn-icon" onClick={() => duplicate(l._id)} title="Duplicate">📑</button>
                    <button className="btn btn-ghost btn-sm btn-icon" onClick={() => togglePublish(l._id, l.published)} title={l.published ? 'Unpublish' : 'Publish'}>
                      {l.published ? '🙈' : '📢'}
                    </button>
                    {isAdmin && <button className="btn btn-danger btn-sm btn-icon" onClick={() => del(l._id, l.title)} title="Delete">🗑</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
