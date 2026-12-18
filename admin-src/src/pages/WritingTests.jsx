import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiFetch, formatDate, API, FRONTEND_URL } from '../utils/api';
import { useToast } from '../contexts/ToastContext';
import { useConfirm } from '../components/ConfirmDialog';
import { useAuth } from '../contexts/AuthContext';
import Pagination from '../components/Pagination';
import SortSelect from '../components/SortSelect';
import { useListFilter } from '../hooks/useListFilter';
import CoverImageField from '../components/CoverImageField';
import { useLatest } from '../hooks/useLatest';

function ListFilterBar({ list, searchPlaceholder }) {
  return (
    <div className="filter-bar" style={{ marginBottom: 16, display: 'flex', gap: 10 }}>
      <input className="form-input search-input" placeholder={searchPlaceholder} value={list.search}
        onChange={e => list.setSearch(e.target.value)} style={{ maxWidth: 260 }} />
      <select className="form-input" value={list.statusFilter} onChange={e => list.setStatusFilter(e.target.value)} style={{ width: 160 }}>
        <option value="">Tất cả trạng thái</option>
        <option value="active">Đang hoạt động</option>
        <option value="hidden">Đang ẩn</option>
      </select>
      <SortSelect value={list.sortBy} onChange={list.setSortBy} />
    </div>
  );
}

function Tab({ label, active, onClick }) {
  return <button className={`inner-tab${active ? ' active' : ''}`} onClick={onClick}>{label}</button>;
}

const DEFAULT_T1 = 'You should spend about 20 minutes on this task. Write at least 150 words.';
const DEFAULT_T2 = 'You should spend about 40 minutes on this task. Write at least 250 words.';

const DEFAULT_T1_SECTIONS = [
  { title: 'Introduction', content: '' },
  { title: 'Overview', content: '' },
  { title: 'Body 1', content: '' },
  { title: 'Body 2', content: '' },
];
const DEFAULT_T2_SECTIONS = [
  { title: 'Introduction', content: '' },
  { title: 'Body 1', content: '' },
  { title: 'Body 2', content: '' },
  { title: 'Conclusion', content: '' },
];
const TASK_TYPE_LABEL = { task1: 'Task 1', task2: 'Task 2', both: 'Task 1 + 2' };
// WritingTask1.chartType — the filter groups on the student Task 1 list.
const T1_CHART_TYPES = [
  ['static', 'Static chart (1 mốc thời gian)'],
  ['dynamic', 'Dynamic chart (thay đổi theo thời gian)'],
  ['mixed', 'Mixed charts (2 loại biểu đồ)'],
  ['process', 'Process / diagram'],
  ['map', 'Map / plan'],
];
const T1_CHART_SHORT = { static: 'Static', dynamic: 'Dynamic', mixed: 'Mixed', process: 'Process', map: 'Map' };

function Task1Modal({ task, onClose, onSaved }) {
  const toast = useToast();
  const imgFileRef = useRef();
  // Initialized once from `task` — the parent remounts this modal (via a
  // `key`) whenever the edit target changes, so no effect is needed to
  // re-sync form state to a changing prop.
  const [form, setForm] = useState(() => task ? {
    prompt: task.prompt || '',
    imageUrl: task.imageUrl || '',
    chartData: task.chartData || '',
    chartType: task.chartType || '',
    instructions: task.instructions || DEFAULT_T1,
    sampleSections: task.sampleSections?.length ? task.sampleSections : DEFAULT_T1_SECTIONS,
    isActive: task.isActive !== false,
  } : { prompt: '', imageUrl: '', chartData: '', chartType: '', instructions: DEFAULT_T1, sampleSections: DEFAULT_T1_SECTIONS, isActive: true });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const setSection = (i, content) => setForm(f => {
    const sampleSections = [...f.sampleSections];
    sampleSections[i] = { ...sampleSections[i], content };
    return { ...f, sampleSections };
  });

  async function uploadImage() {
    const file = imgFileRef.current?.files[0];
    if (!file) { toast('Chọn ảnh trước', 'error'); return; }
    setUploading(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = e => resolve(e.target.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      // Was a raw fetch() with a manually built Authorization header —
      // bypassed apiFetch's 401 handling (Phase 5 audit finding).
      const d = await apiFetch('/admin/writing-task1/upload-image', {
        method: 'POST',
        body: JSON.stringify({ imageBase64: dataUrl }),
      });
      if (!d.success) throw new Error(d.message);
      setForm(f => ({ ...f, imageUrl: d.url }));
      toast('Upload ảnh thành công');
    } catch (err) { toast('Upload thất bại: ' + err.message, 'error'); }
    finally { setUploading(false); }
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (task?._id) await apiFetch(`/admin/writing-task1/${task._id}`, { method: 'PUT', body: JSON.stringify(form) });
      else await apiFetch('/admin/writing-task1', { method: 'POST', body: JSON.stringify(form) });
      toast(task?._id ? 'Đã cập nhật' : 'Đã thêm prompt Task 1');
      onSaved(); onClose();
    } catch (err) { toast(err.message, 'error'); }
    finally { setSaving(false); }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 600, maxHeight: '92vh', display: 'flex', flexDirection: 'column' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header" style={{ flexShrink: 0 }}>
          <h3 className="modal-title">{task?._id ? 'Sửa Task 1' : 'Thêm Task 1'}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        <form onSubmit={save} style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto', flex: 1 }}>
          <div className="hint-box" style={{ borderRadius: 8, padding: '10px 14px', lineHeight: 1.65 }}>
            <strong style={{ color: 'var(--text)' }}>Các dạng Task 1:</strong>
            <ul style={{ margin: '5px 0 0 0', paddingLeft: 16 }}>
              <li><strong>Bar chart:</strong> "The bar chart below shows the number of..."</li>
              <li><strong>Line graph:</strong> "The graph below shows changes in..."</li>
              <li><strong>Pie chart:</strong> "The pie charts below compare..."</li>
              <li><strong>Table:</strong> "The table below shows the percentage of..."</li>
              <li><strong>Map:</strong> "The maps below show the town of X in 1990 and now."</li>
              <li><strong>Process:</strong> "The diagram below shows how X is produced."</li>
            </ul>
            <div style={{ marginTop: 5 }}>Upload hình ảnh biểu đồ / sơ đồ bên dưới. Prompt thường kết thúc bằng: <em>"Summarise the information... Write at least 150 words."</em></div>
          </div>
          <div className="form-group">
            <label className="form-label">Đề bài (prompt) *</label>
            <textarea className="form-input" rows={4} value={form.prompt} onChange={set('prompt')} required
              placeholder="The chart below shows the percentage of households in owned and rented accommodation in England and Wales between 1918 and 2011.&#10;&#10;Summarise the information by selecting and reporting the main features, and make comparisons where relevant." />
          </div>
          <div className="form-group">
            <label className="form-label">Hình ảnh</label>
            <input className="form-input" value={form.imageUrl} onChange={set('imageUrl')} placeholder="https://... hoặc upload bên dưới" />
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
              <input ref={imgFileRef} type="file" accept="image/*" className="form-input"
                style={{ padding: 6, flex: 1, fontSize: 12 }} />
              <button type="button" className="btn btn-ghost btn-sm" onClick={uploadImage}
                disabled={uploading} style={{ flexShrink: 0 }}>
                {uploading ? 'Đang upload...' : '📤 Upload'}
              </button>
            </div>
            {form.imageUrl && (
              <div style={{ marginTop: 8, textAlign: 'center' }}>
                <img src={form.imageUrl} alt="preview" style={{ maxWidth: '100%', maxHeight: 200, borderRadius: 6, border: '1px solid var(--border)' }} />
              </div>
            )}
          </div>
          <div className="form-group">
            <label className="form-label">Dạng đề <span style={{ fontWeight: 400, color: 'var(--text3)' }}>(học sinh lọc đề theo dạng này)</span></label>
            <select className="form-input" value={form.chartType} onChange={set('chartType')}>
              <option value="">— Chưa phân loại —</option>
              {T1_CHART_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Số liệu chuẩn cho AI chấm <span style={{ fontWeight: 400, color: 'var(--text3)' }}>(không bắt buộc, học sinh không thấy)</span></label>
            <textarea className="form-input" rows={4} value={form.chartData} onChange={set('chartData')}
              placeholder={'London (°C): Jan 8, Feb 9, ... Jul 23, ... Dec 9\nNew York (°C): Jan 4, ... Jul 29, ... Dec 5\nSunshine (hours/year): London 1,180; New York 2,535; Sydney 2,473'} />
            <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 4 }}>
              AI đọc biểu đồ nhỏ có thể sai số. Nhập số liệu ở đây thì AI sẽ dùng số này để kiểm tra số liệu trong bài, không tự đọc từ ảnh.
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Hướng dẫn</label>
            <textarea className="form-input" rows={2} value={form.instructions} onChange={set('instructions')} />
          </div>
          <CoverImageField value={form.thumbnailUrl} onChange={v => setForm(f => ({ ...f, thumbnailUrl: v }))}
            hint="Card ở danh sách đề Task 2, chọn ảnh hợp với chủ đề. Để trống: hiện logo." />
          <div style={{ borderTop: '1px dashed var(--border)', paddingTop: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text2)', marginBottom: 10 }}>
              📝 Bài mẫu từ Daniel <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--text3)' }}>(không bắt buộc — học sinh xem được ở chế độ luyện tập)</span>
            </div>
            {form.sampleSections.map((sec, i) => (
              <div key={i} style={{ marginBottom: 10 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--blue)', marginBottom: 4, display: 'block' }}>{sec.title}</label>
                <textarea className="form-input" rows={3} value={sec.content}
                  onChange={e => setSection(i, e.target.value)}
                  placeholder={`Nhập đoạn ${sec.title}...`} />
              </div>
            ))}
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', color: 'var(--text2)' }}>
            <input type="checkbox" checked={form.isActive} onChange={set('isActive')} /> Kích hoạt
          </label>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Huỷ</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Đang lưu...' : 'Lưu'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// The 7 essay groups students filter Task 2 prompts by on writing.html —
// same ids as the Task 2 Templates page (Task2Template.typeId).
const T2_ESSAY_TYPES = [
  ['type01', '01 · Advantages & Disadvantages'],
  ['type02', '02 · Discuss Both Views'],
  ['type03', '03 · Cause – Solution'],
  ['type04', '04 · Effect – Solution'],
  ['type05', '05 · Cause – Effect'],
  ['type06', '06 · Agree / Disagree'],
  ['type07', '07 · Positive / Negative Development'],
];

function Task2Modal({ task, onClose, onSaved }) {
  const toast = useToast();
  // Initialized once from `task` — the parent remounts this modal (via a
  // `key`) whenever the edit target changes, so no effect is needed to
  // re-sync form state to a changing prop.
  const [form, setForm] = useState(() => task ? {
    prompt: task.prompt || '',
    instructions: task.instructions || DEFAULT_T2,
    sampleSections: task.sampleSections?.length ? task.sampleSections : DEFAULT_T2_SECTIONS,
    thumbnailUrl: task.thumbnailUrl || '',
    essayType: task.essayType || '',
    isActive: task.isActive !== false,
  } : { prompt: '', instructions: DEFAULT_T2, sampleSections: DEFAULT_T2_SECTIONS, thumbnailUrl: '', essayType: '', isActive: true });
  const [saving, setSaving] = useState(false);

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const setSection = (i, content) => setForm(f => {
    const sampleSections = [...f.sampleSections];
    sampleSections[i] = { ...sampleSections[i], content };
    return { ...f, sampleSections };
  });

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const body = JSON.stringify({ ...form, essayType: form.essayType || null });
      if (task?._id) await apiFetch(`/admin/writing-task2/${task._id}`, { method: 'PUT', body });
      else await apiFetch('/admin/writing-task2', { method: 'POST', body });
      toast(task?._id ? 'Đã cập nhật' : 'Đã thêm prompt Task 2');
      onSaved(); onClose();
    } catch (err) { toast(err.message, 'error'); }
    finally { setSaving(false); }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 600, maxHeight: '92vh', display: 'flex', flexDirection: 'column' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header" style={{ flexShrink: 0 }}>
          <h3 className="modal-title">{task?._id ? 'Sửa Task 2' : 'Thêm Task 2'}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        <form onSubmit={save} style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto', flex: 1 }}>
          <div className="hint-box" style={{ borderRadius: 8, padding: '10px 14px', lineHeight: 1.65 }}>
            <strong style={{ color: 'var(--text)' }}>Các dạng đề Task 2:</strong>
            <ul style={{ margin: '5px 0 0 0', paddingLeft: 16 }}>
              <li><strong>Opinion:</strong> "...To what extent do you agree or disagree?"</li>
              <li><strong>Discussion:</strong> "Discuss both views and give your own opinion."</li>
              <li><strong>Advantages/Disadvantages:</strong> "Do the advantages outweigh the disadvantages?"</li>
              <li><strong>Problem/Solution:</strong> "What are the causes of this? What solutions can you suggest?"</li>
              <li><strong>Two-part question:</strong> "Why is this? What can be done to...?"</li>
            </ul>
            <div style={{ marginTop: 5 }}>Prompt thường bắt đầu với một câu đặt vấn đề, tiếp theo là câu hỏi. Kết thúc bằng: <em>"Give reasons for your answer... Write at least 250 words."</em></div>
          </div>
          <div className="form-group">
            <label className="form-label">Đề bài (prompt) *</label>
            <textarea className="form-input" rows={5} value={form.prompt} onChange={set('prompt')} required
              placeholder="Some people think that... To what extent do you agree or disagree?&#10;&#10;Give reasons for your answer and include any relevant examples from your own knowledge or experience. Write at least 250 words." />
          </div>
          <div className="form-group">
            <label className="form-label">Dạng đề</label>
            <select className="form-input" value={form.essayType} onChange={set('essayType')}>
              <option value="">— Tự đoán theo câu hỏi —</option>
              {T2_ESSAY_TYPES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
            <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 4 }}>Học sinh lọc đề Task 2 theo 7 nhóm này trên trang Writing.</div>
          </div>
          <div className="form-group">
            <label className="form-label">Hướng dẫn</label>
            <textarea className="form-input" rows={2} value={form.instructions} onChange={set('instructions')} />
          </div>
          <div style={{ borderTop: '1px dashed var(--border)', paddingTop: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text2)', marginBottom: 10 }}>
              📝 Bài mẫu từ Daniel <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--text3)' }}>(không bắt buộc — học sinh xem được ở chế độ luyện tập)</span>
            </div>
            {form.sampleSections.map((sec, i) => (
              <div key={i} style={{ marginBottom: 10 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--blue)', marginBottom: 4, display: 'block' }}>{sec.title}</label>
                <textarea className="form-input" rows={4} value={sec.content}
                  onChange={e => setSection(i, e.target.value)}
                  placeholder={`Nhập đoạn ${sec.title}...`} />
              </div>
            ))}
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', color: 'var(--text2)' }}>
            <input type="checkbox" checked={form.isActive} onChange={set('isActive')} /> Kích hoạt
          </label>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Huỷ</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Đang lưu...' : 'Lưu'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function WritingSampleModal({ sample, onClose, onSaved }) {
  const toast = useToast();
  const fileRef = useRef();
  // Initialized once from `sample` — the parent remounts this modal (via a
  // `key`) whenever the edit target changes, so no effect is needed to
  // re-sync form state to a changing prop.
  const [form, setForm] = useState(() => sample ? {
    title: sample.title || '',
    quarter: sample.quarter || '',
    topic: sample.topic || '',
    taskType: sample.taskType || 'task2',
  } : { title: '', quarter: '', topic: '', taskType: 'task2' });
  const [saving, setSaving] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  async function save(e) {
    e.preventDefault();
    const { title, quarter, topic, taskType } = form;
    if (!title || !quarter || !topic) { toast('Điền đầy đủ thông tin', 'error'); return; }
    setSaving(true);
    setUploadStatus('');
    try {
      if (sample?._id) {
        const file = fileRef.current?.files[0];
        let body = { title, quarter, topic, taskType };
        if (file) {
          setUploadStatus('⬆️ Đang upload PDF mới...');
          const fd = new FormData();
          fd.append('pdf', file);
          const r = await fetch(`${API}/admin/writing/samples/upload-pdf`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
            body: fd,
          });
          const d = await r.json();
          if (!d.success) throw new Error(d.message);
          body.pdfUrl = d.url;
        }
        setUploadStatus('💾 Đang lưu...');
        await apiFetch(`/admin/writing/samples/${sample._id}`, { method: 'PUT', body: JSON.stringify(body) });
        toast('Đã cập nhật tài liệu');
      } else {
        const file = fileRef.current?.files[0];
        if (!file) { toast('Chưa chọn file PDF', 'error'); setSaving(false); return; }
        setUploadStatus('⬆️ Đang upload PDF lên Cloudinary...');
        const fd = new FormData();
        fd.append('pdf', file);
        const r = await fetch(`${API}/admin/writing/samples/upload-pdf`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
          body: fd,
        });
        const uploadData = await r.json();
        if (!uploadData.success) throw new Error(uploadData.message);
        setUploadStatus('💾 Đang lưu thông tin...');
        await apiFetch('/admin/writing/samples', {
          method: 'POST',
          body: JSON.stringify({ title, quarter, topic, taskType, pdfUrl: uploadData.url }),
        });
        toast('Đã upload bài mẫu Writing');
      }
      onSaved();
      onClose();
    } catch (err) { toast(err.message, 'error'); setUploadStatus(''); }
    finally { setSaving(false); }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 520 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{sample?._id ? 'Chỉnh sửa tài liệu' : 'Upload bài mẫu Writing'}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        <form onSubmit={save} style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="form-group">
            <label className="form-label">Tiêu đề *</label>
            <input className="form-input" value={form.title} onChange={set('title')} required
              placeholder="Band 8.0 Task 2 – Advantages & Disadvantages" />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Quý / Kỳ *</label>
              <input className="form-input" value={form.quarter} onChange={set('quarter')} required placeholder="Q1 2026" />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Loại *</label>
              <select className="form-input" value={form.taskType} onChange={set('taskType')}>
                <option value="task1">Task 1</option>
                <option value="task2">Task 2</option>
                <option value="both">Task 1 + Task 2</option>
              </select>
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Chủ đề *</label>
            <input className="form-input" value={form.topic} onChange={set('topic')} required
              placeholder="Advantages and disadvantages of..." />
          </div>
          <div className="form-group">
            <label className="form-label">{sample?._id ? 'File PDF (để trống nếu không đổi)' : 'File PDF *'}</label>
            <input ref={fileRef} type="file" className="form-input" accept=".pdf" style={{ padding: 8 }} />
            <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 4 }}>PDF · Tối đa 20MB · Upload lên Cloudinary</div>
          </div>
          {uploadStatus && (
            <div style={{ fontSize: 13, color: 'var(--blue)', background: 'var(--surface2)', borderRadius: 6, padding: '8px 12px' }}>
              {uploadStatus}
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>Huỷ</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Đang xử lý...' : 'Lưu'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function WritingExamModal({ exam, onClose, onSaved }) {
  const toast = useToast();
  // Initialized once from `exam` — the parent remounts this modal (via a
  // `key`) whenever the edit target changes, so no effect is needed to
  // re-sync form state to a changing prop.
  const [form, setForm] = useState(() => exam
    ? { name: exam.name || '', duration: exam.duration || 60, isActive: exam.isActive !== false }
    : { name: '', duration: 60, isActive: true });
  const [saving, setSaving] = useState(false);

  const set = k => e => setForm(f => ({
    ...f,
    [k]: e.target.type === 'checkbox' ? e.target.checked
       : e.target.type === 'number' ? Number(e.target.value)
       : e.target.value
  }));

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (exam?._id) await apiFetch(`/admin/writing-exams/${exam._id}`, { method: 'PUT', body: JSON.stringify(form) });
      else await apiFetch('/admin/writing-exams', { method: 'POST', body: JSON.stringify(form) });
      toast(exam?._id ? 'Đã cập nhật đề' : 'Đã tạo đề Writing');
      onSaved(); onClose();
    } catch (err) { toast(err.message, 'error'); }
    finally { setSaving(false); }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 440 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{exam?._id ? 'Sửa đề Writing' : 'Thêm đề Writing'}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        <form onSubmit={save} style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="form-group">
            <label className="form-label">Tên đề *</label>
            <input className="form-input" value={form.name} onChange={set('name')} required placeholder="Writing Test 1" />
          </div>
          <div className="form-group">
            <label className="form-label">Thời gian (phút)</label>
            <input className="form-input" type="number" value={form.duration} onChange={set('duration')} min={10} max={180} />
            <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 4 }}>Task 1: 20 phút · Task 2: 40 phút → mặc định 60 phút</div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', color: 'var(--text2)' }}>
            <input type="checkbox" checked={form.isActive} onChange={set('isActive')} /> Kích hoạt
          </label>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Huỷ</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Đang lưu...' : 'Lưu'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

const WT_TABS = ['exams', 'task1', 'task2', 'samples'];


// The task lists carry row summaries only — the editor loads the whole task
// (sample, analysis, vocabulary, chart data) by id. row === null = new task.
function FullTask({ kind, row, onClose, children }) {
  const toast = useToast();
  const [full, setFull] = useState(null);
  useEffect(() => {
    if (!row?._id) return undefined;
    let alive = true;
    apiFetch(`/admin/writing-${kind}/${row._id}`)
      .then((d) => { if (alive) setFull(d.task || null); })
      .catch((e) => { if (alive) { toast(e.message, 'error'); onClose(); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, row?._id]);
  if (!row?._id) return children(null);
  if (!full) {
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal" style={{ maxWidth: 320, padding: 24, color: 'var(--text2)' }}>⏳ Đang tải đề…</div>
      </div>
    );
  }
  return children(full);
}

export default function WritingTests() {
  const toast = useToast();
  const confirm = useConfirm();
  const { isAdmin } = useAuth();
  // Deep link from elsewhere (e.g. the Entrance Test admin page's "Sửa nội
  // dung Task 1" link): ?tab=task1&edit=<id> opens straight into the Task 1
  // editor for that prompt. Lazy initializers per this codebase's lint rule
  // against synchronous setState-in-effect; the param strip + id resolution
  // (task1 loads asynchronously) both happen below.
  const [searchParams, setSearchParams] = useSearchParams();
  // The tab lives in the URL (?tab=task1|task2|samples) so the sidebar's
  // "Đề Task 1 / Đề Task 2 / Bài mẫu Writing" entries open (and highlight)
  // the right tab, even when this page is already open.
  const tab = WT_TABS.includes(searchParams.get('tab')) ? searchParams.get('tab') : 'exams';
  const setTab = t => {
    const next = new URLSearchParams(searchParams);
    if (t === 'exams') next.delete('tab'); else next.set('tab', t);
    setSearchParams(next, { replace: true });
  };
  const [pendingEditTask1Id, setPendingEditTask1Id] = useState(() => searchParams.get('edit'));
  const [task1, setTask1] = useState([]);
  const [task2, setTask2] = useState([]);
  const [samples, setSamples] = useState([]);
  const [exams, setExams] = useState([]);
  const [editTask1, setEditTask1] = useState(null);
  const [showT1Modal, setShowT1Modal] = useState(false);
  const [editTask2, setEditTask2] = useState(null);
  const [showT2Modal, setShowT2Modal] = useState(false);
  const [editSample, setEditSample] = useState(null);
  const [showSampleModal, setShowSampleModal] = useState(false);
  const [editExam, setEditExam] = useState(null);
  const [showExamModal, setShowExamModal] = useState(false);

  const examsList = useListFilter(exams, { searchKeys: ['name'] });
  const task1List = useListFilter(task1, { searchKeys: ['prompt'], nameKey: 'prompt' });
  const task2List = useListFilter(task2, { searchKeys: ['prompt'], nameKey: 'prompt' });
  const samplesList = useListFilter(samples, { searchKeys: ['title', 'topic', 'quarter'], nameKey: 'title' });

  const loadT1 = () => apiFetch('/admin/writing-task1').then(d => setTask1(d.tasks || [])).catch(e => toast(e.message, 'error'));
  const loadT2 = () => apiFetch('/admin/writing-task2').then(d => setTask2(d.tasks || [])).catch(e => toast(e.message, 'error'));

  function copyPracticeLink(taskType, id) {
    const url = `${FRONTEND_URL}/app/writing?taskType=${taskType}&taskId=${id}`;
    navigator.clipboard.writeText(url)
      .then(() => toast('Đã copy link chia sẻ ✓'))
      .catch(() => toast(`Link: ${url}`, 'info'));
  }
  const loadSamples = () => apiFetch('/admin/writing/samples').then(d => setSamples(d.samples || [])).catch(e => toast(e.message, 'error'));
  const loadExams = () => apiFetch('/admin/writing-exams').then(d => setExams(d.exams || [])).catch(e => toast(e.message, 'error'));

  const loadExamsRef = useLatest(loadExams);
  const loadSamplesRef = useLatest(loadSamples);
  const loadT1Ref = useLatest(loadT1);
  const loadT2Ref = useLatest(loadT2);
  useEffect(() => { loadT1Ref.current(); loadT2Ref.current(); loadSamplesRef.current(); loadExamsRef.current(); }, [loadExamsRef, loadSamplesRef, loadT1Ref, loadT2Ref]);

  // Strip the ?edit= deep link right after mount so a refresh or Back
  // doesn't keep reopening the editor (?tab= stays — it is the tab).
  useEffect(() => {
    if (!searchParams.get('edit')) return;
    const next = new URLSearchParams(searchParams);
    next.delete('edit');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Adjust-during-render (not an effect): once task1 has loaded, resolve
  // the pending deep-link id against it and open the editor. Same pattern
  // this codebase's other pages use for reset-on-filter-change (e.g.
  // Passages.jsx's prevFkey) — guarded so it only fires once.
  if (pendingEditTask1Id && task1.length > 0) {
    const found = task1.find(t => t._id === pendingEditTask1Id);
    setPendingEditTask1Id(null);
    if (found) setEditTask1(found);
  }

  async function toggleActive(pool, id, isActive) {
    const endpoint = pool === 'task1' ? `/admin/writing-task1/${id}` : `/admin/writing-task2/${id}`;
    try {
      await apiFetch(endpoint, { method: 'PUT', body: JSON.stringify({ isActive: !isActive }) });
      toast(isActive ? 'Đã ẩn' : 'Đã hiện');
      if (pool === 'task1') loadT1(); else loadT2();
    } catch (e) { toast(e.message, 'error'); }
  }

  function del(pool, id, label) {
    const endpoint = pool === 'task1' ? `/admin/writing-task1/${id}` : `/admin/writing-task2/${id}`;
    confirm(`Xóa prompt "${label}"?`, async () => {
      try {
        await apiFetch(endpoint, { method: 'DELETE' });
        toast('Đã xóa');
        if (pool === 'task1') setTask1(a => a.filter(x => x._id !== id));
        else setTask2(a => a.filter(x => x._id !== id));
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  async function toggleSample(id, isActive) {
    try {
      await apiFetch(`/admin/writing/samples/${id}`, { method: 'PUT', body: JSON.stringify({ isActive: !isActive }) });
      toast(isActive ? 'Đã ẩn' : 'Đã hiện');
      loadSamples();
    } catch (e) { toast(e.message, 'error'); }
  }

  // Hits the /permanent hard-delete route, not the plain DELETE route (which
  // only sets isActive:false — the same effect the 🙈/👁 toggle button right
  // next to this one already has). The two buttons doing the same thing under
  // different labels was confusing; this one now actually deletes.
  function delSample(id, title) {
    confirm(`Xóa vĩnh viễn bài mẫu "${title}"? Không thể khôi phục.`, async () => {
      try {
        await apiFetch(`/admin/writing/samples/${id}/permanent`, { method: 'DELETE' });
        toast('Đã xóa vĩnh viễn');
        setSamples(a => a.filter(x => x._id !== id));
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  async function toggleExam(id, isActive) {
    try {
      await apiFetch(`/admin/writing-exams/${id}`, { method: 'PUT', body: JSON.stringify({ isActive: !isActive }) });
      toast(isActive ? 'Đã ẩn đề' : 'Đã kích hoạt đề');
      loadExams();
    } catch (e) { toast(e.message, 'error'); }
  }

  function delExam(id, name) {
    confirm(`Ẩn đề "${name}"?`, async () => {
      try {
        await apiFetch(`/admin/writing-exams/${id}`, { method: 'DELETE' });
        toast('Đã ẩn đề');
        loadExams();
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  // One bulk toggle per tab — each acts on that tab's own filtered (search/
  // status) list, not just the current page, and flips between hide-all/
  // show-all depending on whether anything in that filtered set is still visible.
  function bulkToggle(list, endpointFor, label, reload) {
    if (list.filtered.length === 0) return;
    const targetActive = !list.filtered.some(x => x.isActive !== false);
    confirm(`${targetActive ? 'Hiện' : 'Ẩn'} tất cả ${list.filtered.length} ${label} đang lọc?`, async () => {
      try {
        await Promise.all(list.filtered.map(x => apiFetch(endpointFor(x._id), { method: 'PUT', body: JSON.stringify({ isActive: targetActive }) })));
        toast(`Đã ${targetActive ? 'hiện' : 'ẩn'} ${list.filtered.length} ${label}`);
        reload();
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  return (
    <>
      {(showT1Modal || editTask1) && (
        <FullTask kind="task1" row={editTask1} onClose={() => { setShowT1Modal(false); setEditTask1(null); }}>
          {(full) => <Task1Modal key={full?._id ?? 'new'} task={full} onClose={() => { setShowT1Modal(false); setEditTask1(null); }} onSaved={loadT1} />}
        </FullTask>
      )}
      {(showT2Modal || editTask2) && (
        <FullTask kind="task2" row={editTask2} onClose={() => { setShowT2Modal(false); setEditTask2(null); }}>
          {(full) => <Task2Modal key={full?._id ?? 'new'} task={full} onClose={() => { setShowT2Modal(false); setEditTask2(null); }} onSaved={loadT2} />}
        </FullTask>
      )}
      {(showSampleModal || editSample) && (
        <WritingSampleModal
          key={editSample?._id ?? 'new'}
          sample={editSample}
          onClose={() => { setShowSampleModal(false); setEditSample(null); }}
          onSaved={loadSamples}
        />
      )}
      {(showExamModal || editExam) && (
        <WritingExamModal
          key={editExam?._id ?? 'new'}
          exam={editExam}
          onClose={() => { setShowExamModal(false); setEditExam(null); }}
          onSaved={loadExams}
        />
      )}

      <div className="section-header">
        <h2 className="section-title">Full đề Writing</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          {tab === 'task1' && <>
            <button className="btn btn-ghost" onClick={() => bulkToggle(task1List, id => `/admin/writing-task1/${id}`, 'prompt Task 1', loadT1)} disabled={task1List.filtered.length === 0}>
              {task1List.filtered.some(x => x.isActive !== false) ? '🙈 Ẩn tất cả' : '👁 Hiện tất cả'}
            </button>
            <button className="btn btn-primary" onClick={() => { setEditTask1(null); setShowT1Modal(true); }}>+ Thêm Task 1</button>
          </>}
          {tab === 'task2' && <>
            <button className="btn btn-ghost" onClick={() => bulkToggle(task2List, id => `/admin/writing-task2/${id}`, 'prompt Task 2', loadT2)} disabled={task2List.filtered.length === 0}>
              {task2List.filtered.some(x => x.isActive !== false) ? '🙈 Ẩn tất cả' : '👁 Hiện tất cả'}
            </button>
            <button className="btn btn-primary" onClick={() => { setEditTask2(null); setShowT2Modal(true); }}>+ Thêm Task 2</button>
          </>}
          {tab === 'samples' && <>
            <button className="btn btn-ghost" onClick={() => bulkToggle(samplesList, id => `/admin/writing/samples/${id}`, 'bài mẫu', loadSamples)} disabled={samplesList.filtered.length === 0}>
              {samplesList.filtered.some(x => x.isActive !== false) ? '🙈 Ẩn tất cả' : '👁 Hiện tất cả'}
            </button>
            <button className="btn btn-primary" onClick={() => { setEditSample(null); setShowSampleModal(true); }}>+ Upload bài mẫu</button>
          </>}
          {tab === 'exams' && <>
            <button className="btn btn-ghost" onClick={() => bulkToggle(examsList, id => `/admin/writing-exams/${id}`, 'đề thi', loadExams)} disabled={examsList.filtered.length === 0}>
              {examsList.filtered.some(x => x.isActive !== false) ? '🙈 Ẩn tất cả' : '👁 Hiện tất cả'}
            </button>
            <button className="btn btn-primary" onClick={() => { setEditExam(null); setShowExamModal(true); }}>+ Thêm đề thi</button>
          </>}
        </div>
      </div>

      <div className="inner-tabs-nav">
        <Tab label="🗂 Full đề" active={tab === 'exams'} onClick={() => setTab('exams')} />
        <Tab label="📊 Đề Task 1" active={tab === 'task1'} onClick={() => setTab('task1')} />
        <Tab label="📝 Đề Task 2" active={tab === 'task2'} onClick={() => setTab('task2')} />
        <Tab label="📄 Bài mẫu Writing" active={tab === 'samples'} onClick={() => setTab('samples')} />
      </div>

      {tab === 'exams' && (
        <>
          <div style={{ fontSize: 13, color: 'var(--text2)', background: 'var(--surface2)', borderRadius: 8, padding: '10px 14px', marginBottom: 14, lineHeight: 1.6 }}>
            <strong>Đề thi Writing</strong>: mỗi lần thi, hệ thống ghép ngẫu nhiên 1 prompt Task 1 + 1 prompt Task 2 từ pool. Cần ít nhất 1 đề đang kích hoạt để học sinh có thể bắt đầu. Đề <strong>🧩 Tự ghép</strong> (tạo ở Lớp học → giao bài) luôn ra đúng cặp Task 1 + Task 2 đã chọn và chỉ dùng cho bài tập của lớp — ẩn đề này không làm hỏng link bài tập đã giao.
          </div>
          <ListFilterBar list={examsList} searchPlaceholder="Tìm tên đề..." />
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>TÊN ĐỀ</th><th>THỜI GIAN</th><th>TRẠNG THÁI</th><th>NGÀY TẠO</th><th></th></tr></thead>
              <tbody>
                {examsList.paged.length === 0
                  ? <tr><td colSpan={5} className="table-empty">{exams.length === 0 ? 'Chưa có đề nào – nhấn "+ Thêm đề thi"' : 'Không tìm thấy đề phù hợp'}</td></tr>
                  : examsList.paged.map(ex => (
                    <tr key={ex._id}>
                      <td>
                        <strong>{ex.name}</strong>
                        {ex.isCustom && <span className="badge badge-blue" style={{ marginLeft: 6, fontSize: 11 }} title="Đề tự ghép của lớp: cặp Task 1 + Task 2 cố định">🧩 Tự ghép</span>}
                      </td>
                      <td style={{ fontSize: 13 }}>{ex.duration} phút</td>
                      <td>
                        <span className={`badge ${ex.isActive !== false ? 'badge-green' : 'badge-gray'}`}>
                          <span className="dot" />{ex.isActive !== false ? 'Kích hoạt' : 'Ẩn'}
                        </span>
                      </td>
                      <td style={{ fontSize: 12, color: 'var(--text3)' }}>{formatDate(ex.createdAt).split(' ')[0]}</td>
                      <td>
                        <div className="row-actions">
                          <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setEditExam(ex)} title="Sửa">✏️</button>
                          <button className="btn btn-ghost btn-sm btn-icon" onClick={() => toggleExam(ex._id, ex.isActive !== false)}
                            title={ex.isActive !== false ? 'Ẩn' : 'Kích hoạt'}>{ex.isActive !== false ? '🙈' : '👁'}</button>
                          {isAdmin && <button className="btn btn-danger btn-sm btn-icon" onClick={() => delExam(ex._id, ex.name)}>🗑</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 12 }}>
            <Pagination page={examsList.page} total={examsList.filteredCount} pageSize={examsList.pageSize} onPage={examsList.setPage} />
          </div>
        </>
      )}

      {tab === 'task1' && (
        <>
          <ListFilterBar list={task1List} searchPlaceholder="Tìm prompt..." />
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>PROMPT</th><th>DẠNG</th><th>HÌNH ẢNH</th><th>BÀI MẪU</th><th>TRẠNG THÁI</th><th>NGÀY TẠO</th><th>LINK</th><th></th></tr></thead>
              <tbody>
                {task1List.paged.length === 0
                  ? <tr><td colSpan={8} className="table-empty">{task1.length === 0 ? 'Chưa có prompt Task 1 nào' : 'Không tìm thấy prompt phù hợp'}</td></tr>
                  : task1List.paged.map(p => {
                    const hasSample = p.hasSample ?? (Array.isArray(p.sampleSections) && p.sampleSections.some(s => s.content?.trim()));
                    return (
                      <tr key={p._id}>
                        <td style={{ maxWidth: 300 }}>{(p.prompt || '').slice(0, 100)}{(p.prompt || '').length > 100 ? '…' : ''}</td>
                        <td style={{ fontSize: 12 }}>{T1_CHART_SHORT[p.chartType] || <span style={{ color: 'var(--text3)' }}>–</span>}</td>
                        <td>{/^https?:\/\//i.test(p.imageUrl || '') ? <a href={p.imageUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--blue)', fontSize: 12 }}>🖼 Xem</a> : '–'}</td>
                        <td>
                          {hasSample
                            ? <span className="badge badge-green" title="Đã có bài mẫu">📝 Có</span>
                            : <span style={{ color: 'var(--text3)', fontSize: 12 }}>–</span>}
                        </td>
                        <td>
                          <span className={`badge ${p.isActive !== false ? 'badge-green' : 'badge-gray'}`}>
                            <span className="dot" />{p.isActive !== false ? 'Hoạt động' : 'Ẩn'}
                          </span>
                        </td>
                        <td style={{ fontSize: 12, color: 'var(--text3)' }}>{formatDate(p.createdAt).split(' ')[0]}</td>
                        <td><button className="btn btn-ghost btn-sm btn-icon" onClick={() => copyPracticeLink(1, p._id)} title="Copy link chia sẻ cho học sinh">🔗</button></td>
                        <td>
                          <div className="row-actions">
                            <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setEditTask1(p)} title="Sửa">✏️</button>
                            <button className="btn btn-ghost btn-sm btn-icon" onClick={() => toggleActive('task1', p._id, p.isActive !== false)} title={p.isActive !== false ? 'Ẩn' : 'Hiện'}>{p.isActive !== false ? '🙈' : '👁'}</button>
                            {isAdmin && <button className="btn btn-danger btn-sm btn-icon" onClick={() => del('task1', p._id, (p.prompt || '').slice(0, 40))}>🗑</button>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 12 }}>
            <Pagination page={task1List.page} total={task1List.filteredCount} pageSize={task1List.pageSize} onPage={task1List.setPage} />
          </div>
        </>
      )}

      {tab === 'task2' && (
        <>
          <ListFilterBar list={task2List} searchPlaceholder="Tìm prompt..." />
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>PROMPT</th><th>BÀI MẪU</th><th>TRẠNG THÁI</th><th>NGÀY TẠO</th><th>LINK</th><th></th></tr></thead>
              <tbody>
                {task2List.paged.length === 0
                  ? <tr><td colSpan={6} className="table-empty">{task2.length === 0 ? 'Chưa có prompt Task 2 nào' : 'Không tìm thấy prompt phù hợp'}</td></tr>
                  : task2List.paged.map(p => {
                    const hasSample = p.hasSample ?? (Array.isArray(p.sampleSections) && p.sampleSections.some(s => s.content?.trim()));
                    return (
                      <tr key={p._id}>
                        <td style={{ maxWidth: 380 }}>{(p.prompt || '').slice(0, 120)}{(p.prompt || '').length > 120 ? '…' : ''}</td>
                        <td>
                          {hasSample
                            ? <span className="badge badge-green" title="Đã có bài mẫu">📝 Có</span>
                            : <span style={{ color: 'var(--text3)', fontSize: 12 }}>–</span>}
                        </td>
                        <td>
                          <span className={`badge ${p.isActive !== false ? 'badge-green' : 'badge-gray'}`}>
                            <span className="dot" />{p.isActive !== false ? 'Hoạt động' : 'Ẩn'}
                          </span>
                        </td>
                        <td style={{ fontSize: 12, color: 'var(--text3)' }}>{formatDate(p.createdAt).split(' ')[0]}</td>
                        <td><button className="btn btn-ghost btn-sm btn-icon" onClick={() => copyPracticeLink(2, p._id)} title="Copy link chia sẻ cho học sinh">🔗</button></td>
                        <td>
                          <div className="row-actions">
                            <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setEditTask2(p)} title="Sửa">✏️</button>
                            <button className="btn btn-ghost btn-sm btn-icon" onClick={() => toggleActive('task2', p._id, p.isActive !== false)} title={p.isActive !== false ? 'Ẩn' : 'Hiện'}>{p.isActive !== false ? '🙈' : '👁'}</button>
                            {isAdmin && <button className="btn btn-danger btn-sm btn-icon" onClick={() => del('task2', p._id, (p.prompt || '').slice(0, 40))}>🗑</button>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 12 }}>
            <Pagination page={task2List.page} total={task2List.filteredCount} pageSize={task2List.pageSize} onPage={task2List.setPage} />
          </div>
        </>
      )}

      {tab === 'samples' && (
        <>
          <ListFilterBar list={samplesList} searchPlaceholder="Tìm tiêu đề, chủ đề, kỳ..." />
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>TIÊU ĐỀ</th><th>KỲ</th><th>CHỦ ĐỀ</th><th>LOẠI</th><th>TRẠNG THÁI</th><th>NGÀY TẠO</th><th></th></tr>
              </thead>
              <tbody>
                {samplesList.paged.length === 0
                  ? <tr><td colSpan={7} className="table-empty">{samples.length === 0 ? 'Chưa có bài mẫu nào' : 'Không tìm thấy bài mẫu phù hợp'}</td></tr>
                  : samplesList.paged.map(s => (
                    <tr key={s._id}>
                      <td><strong>{s.title}</strong></td>
                      <td style={{ fontSize: 12, color: 'var(--text3)' }}>{s.quarter}</td>
                      <td style={{ maxWidth: 200, fontSize: 13 }}>{(s.topic || '').slice(0, 60)}{(s.topic || '').length > 60 ? '…' : ''}</td>
                      <td>
                        <span style={{ fontSize: 12, padding: '2px 8px', borderRadius: 8, background: '#eff6ff', color: 'var(--blue)' }}>
                          {TASK_TYPE_LABEL[s.taskType] || s.taskType}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${s.isActive !== false ? 'badge-green' : 'badge-gray'}`}>
                          <span className="dot" />{s.isActive !== false ? 'Hoạt động' : 'Ẩn'}
                        </span>
                      </td>
                      <td style={{ fontSize: 12, color: 'var(--text3)' }}>{formatDate(s.createdAt).split(' ')[0]}</td>
                      <td>
                        <div className="row-actions">
                          {s.pdfUrl && (
                            <a href={s.pdfUrl} target="_blank" rel="noreferrer"
                              className="btn btn-ghost btn-sm btn-icon" title="Xem PDF">📄</a>
                          )}
                          <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setEditSample(s)} title="Sửa">✏️</button>
                          <button className="btn btn-ghost btn-sm btn-icon"
                            onClick={() => toggleSample(s._id, s.isActive !== false)}
                            title={s.isActive !== false ? 'Ẩn' : 'Hiện'}>{s.isActive !== false ? '🙈' : '👁'}</button>
                          {isAdmin && <button className="btn btn-danger btn-sm btn-icon" onClick={() => delSample(s._id, s.title)}>🗑</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 12 }}>
            <Pagination page={samplesList.page} total={samplesList.filteredCount} pageSize={samplesList.pageSize} onPage={samplesList.setPage} />
          </div>
        </>
      )}
    </>
  );
}
