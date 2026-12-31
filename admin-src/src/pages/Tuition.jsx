import { useCallback, useEffect, useState, useRef } from 'react';
import { API, apiFetch, formatDate } from '../utils/api';
import { useToast } from '../contexts/ToastContext';
import { useAuth } from '../contexts/AuthContext';
import { useAdminData } from '../contexts/AdminDataContext';
import { useConfirm } from '../components/ConfirmDialog';
import Pagination from '../components/Pagination';
import StudentPicker from './tuition/StudentPicker';
import SummaryTab from './tuition/SummaryTab';
import SettingsTab from './tuition/SettingsTab';
import { RemindModal, BulkRemindModal } from './tuition/RemindModals';
import FeeClassSelect from './tuition/FeeClassSelect';
import { PAGE, MONTHS, CUR_YEAR, CUR_MONTH, YEARS, fmtVND, fmtLabel, feeClassName, feeClassValue, DEFAULT_FEE_NOTE } from './tuition/helpers';
import { useLatest } from '../hooks/useLatest';

export default function Tuition() {
  const toast   = useToast();
  const confirm = useConfirm();
  const { isAdmin } = useAuth();
  const { reloadBadges } = useAdminData();
  const [activeTab, setActiveTab] = useState('fees');

  // ── Fee list state ──
  const [fees, setFees]     = useState([]);
  const [total, setTotal]   = useState(0);
  const [feeStats, setFeeStats] = useState({ totalAmount: 0, paidAmount: 0, pendingNotify: 0 });
  // Cross-period unpaid total per student (studentId -> amount), for the
  // "⚠️ Tổng nợ" warning badge — fetched from /tuition/unpaid-by-student
  // (not derived from the currently-filtered `fees` page, which understated
  // debt for any student owing across multiple months/courses).
  const [unpaidByStudent, setUnpaidByStudent] = useState({});
  const [page, setPage]     = useState(1);
  const [filter, setFilter] = useState({
    month: String(CUR_MONTH), year: String(CUR_YEAR),
    feeType: '', isPaid: '', studentNotified: '', studentId: '', q: '',
  });
  // Search box text; copied into filter.q after a pause so each keystroke
  // doesn't refetch the list.
  const [search, setSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setFilter(f => (f.q === search.trim() ? f : { ...f, q: search.trim() })), 350);
    return () => clearTimeout(t);
  }, [search]);
  const [students, setStudents] = useState([]);

  // ── Create/Edit form ──
  const [showForm, setShowForm]     = useState(false);
  const [editFee, setEditFee]       = useState(null);
  const [isCopy, setIsCopy]         = useState(false);
  const [formData, setFormData]     = useState({
    studentId: '', classId: '', feeType: 'monthly', month: String(CUR_MONTH),
    year: String(CUR_YEAR), monthCount: '1', courseName: '', amount: '', note: DEFAULT_FEE_NOTE,
  });
  const setFeeClass = useCallback((classId) => setFormData(f => ({ ...f, classId })), []);
  const [saving, setSaving] = useState(false);

  // ── Summary state ──
  const [summary, setSummary]       = useState([]);
  const [courseSummary, setCourseSummary] = useState([]);
  const [summaryYear, setSummaryYear] = useState(String(CUR_YEAR));

  // ── Settings state ──
  const [settings, setSettings]     = useState(null);
  const [settingsForm, setSettingsForm] = useState({
    bankName: '', bankAccount: '', accountName: '', defaultMonthlyFee: '', paymentNote: '',
    autoRemindEnabled: false, autoRemindDay: 10, autoRemindEndMonth: '', autoRemindEndYear: '',
  });
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadingQr, setUploadingQr]       = useState(false);
  const qrInputRef = useRef();

  // ── Remind modal ──
  const [remindFee, setRemindFee]   = useState(null);
  const [remindMsg, setRemindMsg]   = useState('');
  const [sendingRemind, setSendingRemind] = useState(false);

  // ── Bulk remind ──
  const [showBulkRemind, setShowBulkRemind] = useState(false);
  const [bulkMonth, setBulkMonth] = useState(String(CUR_MONTH));
  const [bulkYear, setBulkYear]   = useState(String(CUR_YEAR));
  const [bulkMsg, setBulkMsg]     = useState('');
  const [sendingBulk, setSendingBulk] = useState(false);

  // ── Student unpaid warning (when creating new fee) ──
  const [studentUnpaid, setStudentUnpaid] = useState(null); // { count, total }

  // Settings too: "➕ Tạo học phí" pre-fills settings.defaultMonthlyFee, which
  // stayed blank unless the Cài đặt tab had been opened first.
  const loadStudentsRef = useLatest(loadStudents);
  const loadSettingsRef = useLatest(loadSettings);
  useEffect(() => { loadStudentsRef.current(); loadSettingsRef.current(); }, [loadStudentsRef, loadSettingsRef]);

  // Adjust-during-render (not an effect): reset to page 1 whenever the fee
  // filters (or switching into the fees tab) change, in the same render
  // rather than a post-commit effect.
  const [prevFeesKey, setPrevFeesKey] = useState([filter, activeTab]);
  if (activeTab === 'fees' && (prevFeesKey[0] !== filter || prevFeesKey[1] !== activeTab)) {
    setPrevFeesKey([filter, activeTab]);
    if (page !== 1) setPage(1);
  }
  const loadFeesRef = useLatest(loadFees);
  useEffect(() => {
    if (activeTab === 'fees') loadFeesRef.current(1);
  }, [filter, activeTab, loadFeesRef]);
  const loadSummaryRef = useLatest(loadSummary);
  useEffect(() => { if (activeTab === 'summary') loadSummaryRef.current(); }, [summaryYear, activeTab, loadSummaryRef]);
  useEffect(() => { if (activeTab === 'settings') loadSettingsRef.current(); }, [activeTab, loadSettingsRef]);

  async function loadStudents() {
    try {
      const d = await apiFetch('/tuition/students-list');
      setStudents(d.students || []);
    } catch { /* ignore */ }
  }

  async function loadFees(p = page, overrideFilter) {
    try {
      const f = overrideFilter !== undefined ? overrideFilter : filter;
      const q = new URLSearchParams({ page: p, limit: PAGE, ...f });
      // remove empty; course fees have no year/month so never filter by them
      for (const [k, v] of [...q.entries()]) { if (!v) q.delete(k); }
      if (f.feeType === 'course') { q.delete('month'); q.delete('year'); }
      const d = await apiFetch(`/tuition?${q}`);
      setFees(d.fees || []);
      setTotal(d.total || 0);
      if (d.stats) setFeeStats(d.stats);
    } catch (e) { toast(e.message, 'error'); }
    loadUnpaidByStudent(); // independent of the fee-list filter above, so it always reflects true cross-period debt
  }

  async function loadUnpaidByStudent() {
    try {
      const d = await apiFetch('/tuition/unpaid-by-student');
      setUnpaidByStudent(d.unpaidByStudent || {});
    } catch { /* stale/missing debt badge on failure — non-critical, next loadFees() retries */ }
  }

  async function loadSummary() {
    try {
      const d = await apiFetch(`/tuition/summary?year=${summaryYear}`);
      setSummary(d.summary || []);
      setCourseSummary(d.courseSummary || []);
    } catch (e) { toast(e.message, 'error'); }
  }

  async function loadSettings() {
    try {
      const d = await apiFetch('/tuition/settings');
      setSettings(d.settings);
      setSettingsForm({
        bankName:          d.settings.bankName || '',
        bankAccount:       d.settings.bankAccount || '',
        accountName:       d.settings.accountName || '',
        defaultMonthlyFee: d.settings.defaultMonthlyFee || '',
        paymentNote:       d.settings.paymentNote || '',
        autoRemindEnabled:  d.settings.autoRemindEnabled || false,
        autoRemindDay:      d.settings.autoRemindDay || 10,
        autoRemindEndMonth: d.settings.autoRemindEndMonth || '',
        autoRemindEndYear:  d.settings.autoRemindEndYear || '',
      });
    } catch (e) { toast(e.message, 'error'); }
  }

  // ── CRUD ──
  async function fetchStudentUnpaid(studentId) {
    if (!studentId) { setStudentUnpaid(null); return; }
    try {
      const d = await apiFetch(`/tuition?studentId=${studentId}&isPaid=false&limit=100`);
      const fees = d.fees || [];
      const total = fees.reduce((s, f) => s + (f.amount || 0), 0);
      setStudentUnpaid(fees.length > 0 ? { count: fees.length, total } : null);
    } catch { setStudentUnpaid(null); }
  }

  function openCreate() {
    setEditFee(null); setIsCopy(false); setStudentUnpaid(null);
    setFormData({ studentId: '', classId: '', feeType: 'monthly', month: String(CUR_MONTH), year: String(CUR_YEAR), monthCount: '1', courseName: '', amount: settings?.defaultMonthlyFee || '', note: DEFAULT_FEE_NOTE });
    setShowForm(true);
  }
  function openCopy(fee) {
    setEditFee(null); setIsCopy(true); setStudentUnpaid(null);
    let nextMonth = fee.feeType === 'monthly' ? Number(fee.month) + 1 : CUR_MONTH;
    let nextYear  = fee.feeType === 'monthly' ? Number(fee.year)      : CUR_YEAR;
    if (nextMonth > 12) { nextMonth = 1; nextYear += 1; }
    const sid = fee.studentId?._id || fee.studentId;
    setFormData({
      studentId:  sid,
      classId:    feeClassValue(fee),
      feeType:    fee.feeType,
      month:      String(nextMonth),
      year:       String(nextYear),
      monthCount: '1',
      courseName: fee.courseName || '',
      amount:     String(fee.amount),
      note:       fee.note || '',
    });
    fetchStudentUnpaid(sid);
    setShowForm(true);
  }
  function openEdit(fee) {
    setEditFee(fee); setIsCopy(false); setStudentUnpaid(null);
    setFormData({
      studentId:  fee.studentId?._id || fee.studentId,
      classId:    feeClassValue(fee),
      feeType:    fee.feeType,
      month:      String(fee.month || CUR_MONTH),
      year:       String(fee.year  || CUR_YEAR),
      courseName: fee.courseName || '',
      amount:     String(fee.amount),
      note:       fee.note || '',
    });
    setShowForm(true);
  }

  async function saveFee(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { ...formData, amount: Number(formData.amount) };
      if (editFee) {
        await apiFetch(`/tuition/${editFee._id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast('Đã cập nhật học phí');
        setShowForm(false);
        loadFees(page);
      } else {
        const d = await apiFetch('/tuition', { method: 'POST', body: JSON.stringify(payload) });
        toast(d.skipped?.length
          ? `Đã thêm ${d.fees.length} tháng · bỏ qua ${d.skipped.map(p => `${p.month}/${p.year}`).join(', ')} (đã có)`
          : d.fees ? `Đã thêm ${d.fees.length} tháng học phí` : 'Đã thêm học phí');
        setShowForm(false);
        setPage(1);
        // Snap filter to the month/year of the new fee so it's immediately visible
        const newFilter = formData.feeType === 'monthly'
          ? { ...filter, month: String(formData.month), year: String(formData.year) }
          : { ...filter, month: '', year: '' };
        setFilter(newFilter); // the [filter] effect reloads the list (a second, manual load doubled every request)
        reloadBadges();
      }
    } catch (err) { toast(err.message, 'error'); }
    finally { setSaving(false); }
  }

  async function togglePaid(fee) {
    // The tick flips at once; the reload below brings the server's paidDate / totals
    setFees(list => list.map(f => (f._id === fee._id ? { ...f, isPaid: !fee.isPaid } : f)));
    try {
      await apiFetch(`/tuition/${fee._id}`, {
        method: 'PUT',
        body: JSON.stringify({ isPaid: !fee.isPaid }),
      });
      reloadBadges(); // sidebar "chưa đóng" count
    } catch (e) { toast(e.message, 'error'); }
    loadFees(page); // reload từ server để đảm bảo dữ liệu chính xác (also undoes a failed tick)
  }

  async function deleteFee(id) {
    confirm('Xóa khoản học phí này?', async () => {
      try {
        await apiFetch(`/tuition/${id}`, { method: 'DELETE' });
        toast('Đã xóa');
        loadFees(page);
        reloadBadges();
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  // ── Reminders ──
  async function sendRemind() {
    if (!remindFee) return;
    setSendingRemind(true);
    try {
      await apiFetch(`/tuition/${remindFee._id}/remind`, {
        method: 'POST',
        body: JSON.stringify({ customMessage: remindMsg || undefined }),
      });
      toast('Đã gửi nhắc nhở đến ' + (remindFee.studentId?.username || 'học viên'));
      setRemindFee(null); setRemindMsg('');
      loadFees(); // refresh so the updated "đã nhắc N lần" count shows immediately
    } catch (e) { toast(e.message, 'error'); }
    finally { setSendingRemind(false); }
  }

  async function sendBulkRemind() {
    setSendingBulk(true);
    try {
      const d = await apiFetch('/tuition/remind-bulk', {
        method: 'POST',
        body: JSON.stringify({ month: Number(bulkMonth), year: Number(bulkYear), customMessage: bulkMsg || undefined }),
      });
      toast(`Đã gửi ${d.sent} nhắc nhở`);
      setShowBulkRemind(false); setBulkMsg('');
      loadFees();
    } catch (e) { toast(e.message, 'error'); }
    finally { setSendingBulk(false); }
  }

  // ── Settings ──
  async function saveSettings(e) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await apiFetch('/tuition/settings', { method: 'PUT', body: JSON.stringify(settingsForm) });
      toast('Đã lưu cài đặt');
      loadSettings();
    } catch (e) { toast(e.message, 'error'); }
    finally { setSavingSettings(false); }
  }

  async function uploadQr(file) {
    if (!file) return;
    setUploadingQr(true);
    try {
      const fd = new FormData(); fd.append('qr', file);
      const res = await fetch(`${API}/tuition/settings/qr`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      toast('Đã tải lên mã QR');
      loadSettings();
    } catch (e) { toast(e.message, 'error'); }
    finally { setUploadingQr(false); }
  }

  async function removeQr() {
    confirm('Xóa mã QR?', async () => {
      try {
        await apiFetch('/tuition/settings/qr', { method: 'DELETE' });
        toast('Đã xóa QR');
        loadSettings();
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  // ── stat cards for top of fees tab (server-aggregated over ALL matching records) ──
  const totalAmount   = feeStats.totalAmount || 0;
  const paidAmount    = feeStats.paidAmount  || 0;
  const unpaidAmount  = totalAmount - paidAmount;
  const pendingNotify = feeStats.pendingNotify || 0;

  // ── accumulated unpaid per student, across ALL periods (for warning icon
  // in table) — see loadUnpaidByStudent() above, not derived from the
  // current (usually single-month) filtered `fees` page.
  const studentDebtMap = unpaidByStudent;

  // "Số tháng" in the create/copy form — server makes one fee per month.
  const monthCount = Math.min(24, Math.max(1, Math.floor(Number(formData.monthCount) || 1)));
  const lastIdx = Number(formData.year) * 12 + Number(formData.month) - 1 + monthCount - 1;
  const lastPeriod = { month: (lastIdx % 12) + 1, year: Math.floor(lastIdx / 12) };

  return (
    <>
      <div className="section-header">
        <h2 className="section-title">💰 Quản lý học phí</h2>
      </div>

      {/* ── Tabs ── */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20, borderBottom: '1px solid var(--border)', paddingBottom: 0 }}>
        {[
          { key: 'fees',     label: '📋 Danh sách' },
          { key: 'summary',  label: '📊 Thống kê' },
          { key: 'settings', label: '⚙️ Cài đặt ngân hàng' },
        ].map(t => (
          <button
            key={t.key}
            onClick={() => setActiveTab(t.key)}
            style={{
              padding: '8px 18px', border: 'none', background: 'none', cursor: 'pointer',
              fontWeight: 600, fontSize: 14,
              borderBottom: activeTab === t.key ? '2px solid #3b82f6' : '2px solid transparent',
              color: activeTab === t.key ? 'var(--blue)' : 'var(--text2)',
            }}
          >{t.label}</button>
        ))}
      </div>

      {/* ═══════════════ TAB: FEES ═══════════════ */}
      {activeTab === 'fees' && (
        <>
          {/* Filter bar */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 16, alignItems: 'flex-end' }}>
            {filter.feeType !== 'course' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text3)' }}>Tháng</label>
              <select className="form-input" style={{ width: 110, padding: '6px 8px' }}
                value={filter.month} onChange={e => setFilter(f => ({ ...f, month: e.target.value }))}>
                <option value="">Tất cả</option>
                {MONTHS.slice(1).map((m, i) => <option key={i+1} value={i+1}>{m}</option>)}
              </select>
            </div>
            )}
            {filter.feeType !== 'course' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text3)' }}>Năm</label>
              <select className="form-input" style={{ width: 90, padding: '6px 8px' }}
                value={filter.year} onChange={e => setFilter(f => ({ ...f, year: e.target.value }))}>
                <option value="">Tất cả</option>
                {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text3)' }}>Loại</label>
              <select className="form-input" style={{ width: 130, padding: '6px 8px' }}
                value={filter.feeType} onChange={e => setFilter(f => ({ ...f, feeType: e.target.value }))}>
                <option value="">Tất cả</option>
                <option value="monthly">Hàng tháng</option>
                <option value="course">Khóa học</option>
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text3)' }}>Trạng thái</label>
              <select className="form-input" style={{ width: 130, padding: '6px 8px' }}
                value={filter.isPaid} onChange={e => setFilter(f => ({ ...f, isPaid: e.target.value }))}>
                <option value="">Tất cả</option>
                <option value="false">Chưa thu</option>
                <option value="true">Đã thu</option>
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text3)' }}>Đã báo TT</label>
              <select className="form-input" style={{ width: 130, padding: '6px 8px' }}
                value={filter.studentNotified} onChange={e => setFilter(f => ({ ...f, studentNotified: e.target.value }))}>
                <option value="">Tất cả</option>
                <option value="true">Đã báo</option>
                <option value="false">Chưa báo</option>
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text3)' }}>Tìm kiếm</label>
              <input className="form-input" type="search" style={{ width: 220, padding: '6px 8px' }}
                placeholder="🔍 Tên, username, email, khóa, ghi chú…"
                value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowBulkRemind(true)}>
                📣 Nhắc hàng loạt
              </button>
              <button className="btn btn-primary" onClick={openCreate}>
                ＋ Thêm học phí
              </button>
            </div>
          </div>

          {/* Quick stats */}
          <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
            {[
              { label: 'Tổng học phí', val: fmtVND(totalAmount), color: 'var(--blue)' },
              { label: 'Đã thu', val: fmtVND(paidAmount), color: 'var(--green)' },
              { label: 'Chưa thu', val: fmtVND(unpaidAmount), color: 'var(--yellow)' },
              { label: 'Chờ xác nhận', val: pendingNotify, color: 'var(--purple)', unit: 'học viên' },
            ].map(s => (
              <div key={s.label} style={{ flex: 1, minWidth: 140, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: '12px 16px' }}>
                <div style={{ fontSize: 11, color: 'var(--text3)', marginBottom: 4 }}>{s.label}</div>
                <div style={{ fontSize: 18, fontWeight: 800, color: s.color }}>{s.val}{s.unit ? ` ${s.unit}` : ''}</div>
              </div>
            ))}
          </div>

          {/* Create/Edit/Copy Form — a popup (was inline above the table, so
              ✏️/📋 on a row further down opened a form the admin couldn't see) */}
          {showForm && (
            <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
            <div role="dialog" aria-modal="true" style={{ background: 'var(--bg)', borderRadius: 12, padding: 24, width: 640, maxWidth: '95vw', maxHeight: '90vh', overflowY: 'auto' }}>
              <h3 style={{ margin: '0 0 16px', fontSize: 15, fontWeight: 700 }}>
                {editFee ? '✏️ Sửa học phí' : isCopy ? '📋 Copy học phí sang tháng tiếp' : '＋ Thêm khoản học phí'}
              </h3>
              <form onSubmit={saveFee} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {/* Student */}
                {/* Copy/Edit mode: show student name (locked). Create mode: show picker */}
                {(editFee || isCopy) ? (
                  <div style={{ fontSize: 14, fontWeight: 600 }}>
                    Học viên: <span style={{ color: 'var(--blue)' }}>
                      {editFee
                        ? (editFee.studentId?.username)
                        : (students.find(s => s._id === formData.studentId)?.username || formData.studentId)}
                    </span>
                    {isCopy && studentUnpaid && (
                      <div style={{ marginTop: 8, padding: '8px 14px', background: '#fef9c3', border: '1px solid #fde047', borderRadius: 8, fontSize: 13, fontWeight: 600, color: '#854d0e' }}>
                        ⚠️ Học viên này đang nợ <strong>{studentUnpaid.count} kỳ</strong>, tổng cộng: <strong>{Number(studentUnpaid.total).toLocaleString('vi-VN')} ₫</strong> chưa đóng.
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label">Học viên *</label>
                    <StudentPicker
                      students={students}
                      value={formData.studentId}
                      onChange={sid => { setFormData(f => ({ ...f, studentId: sid, classId: '' })); fetchStudentUnpaid(sid); }}
                    />
                    {studentUnpaid && (
                      <div style={{ marginTop: 8, padding: '8px 14px', background: '#fef9c3', border: '1px solid #fde047', borderRadius: 8, fontSize: 13, fontWeight: 600, color: '#854d0e' }}>
                        ⚠️ Học viên này đang nợ <strong>{studentUnpaid.count} kỳ</strong>, tổng cộng: <strong>{Number(studentUnpaid.total).toLocaleString('vi-VN')} ₫</strong> chưa đóng.
                      </div>
                    )}
                  </div>
                )}
                {/* Class — học phí theo lớp */}
                {formData.studentId && (
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label">Lớp *</label>
                    <FeeClassSelect studentId={formData.studentId} value={formData.classId} onChange={setFeeClass}
                      current={editFee && typeof editFee.classId === 'object' ? editFee.classId : null} />
                  </div>
                )}
                {/* Type */}
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <div className="form-group" style={{ margin: 0, flex: 1, minWidth: 120 }}>
                    <label className="form-label">Loại học phí *</label>
                    <select className="form-input" value={formData.feeType}
                      onChange={e => setFormData(f => ({ ...f, feeType: e.target.value }))}>
                      <option value="monthly">Hàng tháng</option>
                      <option value="course">Khóa học</option>
                    </select>
                  </div>
                  {formData.feeType === 'monthly' ? (
                    <>
                      <div className="form-group" style={{ margin: 0, flex: 1, minWidth: 100 }}>
                        <label className="form-label">Tháng *</label>
                        <select className="form-input" value={formData.month}
                          onChange={e => setFormData(f => ({ ...f, month: e.target.value }))}>
                          {MONTHS.slice(1).map((m, i) => <option key={i+1} value={i+1}>{m}</option>)}
                        </select>
                      </div>
                      <div className="form-group" style={{ margin: 0, flex: 1, minWidth: 90 }}>
                        <label className="form-label">Năm *</label>
                        <select className="form-input" value={formData.year}
                          onChange={e => setFormData(f => ({ ...f, year: e.target.value }))}>
                          {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                        </select>
                      </div>
                      {!editFee && (
                        <div className="form-group" style={{ margin: 0, flex: 1, minWidth: 80 }}>
                          <label className="form-label">Số tháng</label>
                          <input className="form-input" type="number" min={1} max={24} value={formData.monthCount}
                            onChange={e => setFormData(f => ({ ...f, monthCount: e.target.value }))} required />
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="form-group" style={{ margin: 0, flex: 2, minWidth: 180 }}>
                      <label className="form-label">Tên khóa học *</label>
                      <input className="form-input" value={formData.courseName} placeholder="VD: IELTS Intensive 6.0"
                        onChange={e => setFormData(f => ({ ...f, courseName: e.target.value }))} required />
                    </div>
                  )}
                  <div className="form-group" style={{ margin: 0, flex: 1, minWidth: 120 }}>
                    <label className="form-label">{formData.feeType === 'monthly' && !editFee ? 'Học phí / tháng (VND) *' : 'Số tiền (VND) *'}</label>
                    <input className="form-input" type="number" value={formData.amount} placeholder="0"
                      onChange={e => setFormData(f => ({ ...f, amount: e.target.value }))} required min={0} />
                  </div>
                </div>
                {formData.feeType === 'course' && (
                  <strong style={{ color: 'var(--blue)', fontSize: 15 }}>Tổng {fmtVND(formData.amount)}</strong>
                )}
                {formData.feeType === 'monthly' && !editFee && monthCount > 1 && (
                  <div style={{ fontSize: 13 }}>
                    <span style={{ color: 'var(--text3)' }}>{MONTHS[formData.month]}/{formData.year} → {MONTHS[lastPeriod.month]}/{lastPeriod.year} · {monthCount} × {fmtVND(formData.amount)} = </span>
                    <strong style={{ color: 'var(--blue)', fontSize: 15 }}>Tổng {fmtVND(monthCount * (Number(formData.amount) || 0))}</strong>
                    <span style={{ color: 'var(--text3)' }}> (tạo {monthCount} khoản, mỗi tháng 1 khoản)</span>
                  </div>
                )}
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Ghi chú</label>
                  <input className="form-input" value={formData.note} placeholder="Ghi chú thêm..."
                    onChange={e => setFormData(f => ({ ...f, note: e.target.value }))} />
                </div>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-ghost" onClick={() => setShowForm(false)}>Huỷ</button>
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {saving ? 'Đang lưu...' : formData.feeType === 'monthly' && !editFee && monthCount > 1 ? `💾 Lưu ${monthCount} tháng` : '💾 Lưu'}
                  </button>
                </div>
              </form>
            </div>
            </div>
          )}

          {/* Table */}
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>HỌC VIÊN</th>
                  <th>LOẠI</th>
                  <th>KỲ HỌC</th>
                  <th>SỐ TIỀN</th>
                  <th style={{ textAlign: 'center' }}>ĐÃ THU</th>
                  <th style={{ textAlign: 'center' }}>HỌC VIÊN BÁO</th>
                  <th>NGÀY TẠO</th>
                  <th>GHI CHÚ</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {fees.length === 0
                  ? <tr><td colSpan={9} className="table-empty">Không có dữ liệu</td></tr>
                  : fees.map(f => (
                    <tr key={f._id} style={{ background: f.studentNotified && !f.isPaid ? 'rgba(139,92,246,.06)' : undefined }}>
                      <td>
                        <strong>{f.studentId?.username || '–'}</strong>
                        <div style={{ fontSize: 11, color: 'var(--text3)' }}>{f.studentId?.email}</div>
                        {(() => {
                          const sid = f.studentId?._id || f.studentId;
                          const debt = studentDebtMap[sid];
                          return debt > (f.amount || 0) ? (
                            <div style={{ fontSize: 10, color: '#dc2626', fontWeight: 700, marginTop: 2 }}>
                              ⚠️ Tổng nợ: {Number(debt).toLocaleString('vi-VN')} ₫
                            </div>
                          ) : null;
                        })()}
                      </td>
                      <td>
                        <span style={{ fontSize: 12, padding: '2px 8px', borderRadius: 20, background: f.feeType === 'monthly' ? '#eff6ff' : '#f0fdf4', color: f.feeType === 'monthly' ? '#1d4ed8' : '#15803d', fontWeight: 600 }}>
                          {f.feeType === 'monthly' ? '📅 Tháng' : '🎓 Khóa'}
                        </span>
                      </td>
                      <td style={{ fontWeight: 600 }}>
                        {fmtLabel(f)}
                        {feeClassName(f) && <div style={{ fontSize: 11, color: 'var(--text3)', fontWeight: 500 }}>🏫 {feeClassName(f)}</div>}
                      </td>
                      <td style={{ fontWeight: 700, color: 'var(--text)' }}>{fmtVND(f.amount)}</td>
                      <td style={{ textAlign: 'center' }}>
                        <input type="checkbox" checked={f.isPaid} onChange={() => togglePaid(f)}
                          style={{ width: 17, height: 17, cursor: 'pointer', accentColor: 'var(--green)' }} />
                        {f.isPaid && f.paidDate && (
                          <div style={{ fontSize: 10, color: 'var(--green)', marginTop: 2 }}>
                            {formatDate(f.paidDate).split(' ')[0]}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {f.studentNotified
                          ? <span title={f.studentNotifiedAt ? formatDate(f.studentNotifiedAt) : ''} style={{ fontSize: 18 }}>✅</span>
                          : <span style={{ color: 'var(--text3)', fontSize: 13 }}>–</span>}
                      </td>
                      <td style={{ fontSize: 12, color: 'var(--text3)' }}>{formatDate(f.createdAt)}</td>
                      <td style={{ maxWidth: 160, fontSize: 12, color: 'var(--text2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {f.note || '–'}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          {/* A paid fee has nothing to remind about (the server refuses it too). */}
                          {!f.isPaid && <button className="btn btn-ghost btn-sm" title="Nhắc nhở" onClick={() => { setRemindFee(f); setRemindMsg(''); }}>📩</button>}
                          {f.studentId?.tuitionReminderCount > 0 && (
                            <span
                              className={`badge ${f.studentId.tuitionReminderCount >= 3 ? 'badge-red' : 'badge-gray'}`}
                              title="Số lần đã nhắc học phí (mọi kỳ, tự về 0 khi hết nợ) — cùng cơ chế đếm dồn với Nhắc nhở học tập"
                            >
                              {f.studentId.tuitionReminderCount >= 3 ? '⚠️ ' : ''}{f.studentId.tuitionReminderCount}
                            </span>
                          )}
                          <button className="btn btn-ghost btn-sm" title="Copy sang tháng tiếp" onClick={() => openCopy(f)}>📋</button>
                          <button className="btn btn-ghost btn-sm" title="Sửa" onClick={() => openEdit(f)}>✏️</button>
                          {isAdmin && <button className="btn btn-danger btn-sm" title="Xóa" onClick={() => deleteFee(f._id)}>🗑</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 12 }}>
            <Pagination page={page} total={total} pageSize={PAGE} onPage={p => { setPage(p); loadFees(p); }} />
          </div>
        </>
      )}

      {/* ═══════════════ TAB: SUMMARY ═══════════════ */}
      {activeTab === 'summary' && (
        <SummaryTab summary={summary} courseSummary={courseSummary} summaryYear={summaryYear} setSummaryYear={setSummaryYear} />
      )}

      {/* ═══════════════ TAB: SETTINGS ═══════════════ */}
      {activeTab === 'settings' && (
        <SettingsTab
          settings={settings}
          settingsForm={settingsForm}
          setSettingsForm={setSettingsForm}
          savingSettings={savingSettings}
          saveSettings={saveSettings}
          uploadingQr={uploadingQr}
          qrInputRef={qrInputRef}
          uploadQr={uploadQr}
          removeQr={removeQr}
        />
      )}

      {/* ── Remind Modal ── */}
      {remindFee && (
        <RemindModal
          remindFee={remindFee}
          remindMsg={remindMsg}
          setRemindMsg={setRemindMsg}
          sendingRemind={sendingRemind}
          onSend={sendRemind}
          onClose={() => setRemindFee(null)}
        />
      )}

      {/* ── Bulk Remind Modal ── */}
      {showBulkRemind && (
        <BulkRemindModal
          bulkMonth={bulkMonth}
          setBulkMonth={setBulkMonth}
          bulkYear={bulkYear}
          setBulkYear={setBulkYear}
          bulkMsg={bulkMsg}
          setBulkMsg={setBulkMsg}
          sendingBulk={sendingBulk}
          onSend={sendBulkRemind}
          onClose={() => setShowBulkRemind(false)}
        />
      )}
    </>
  );
}
