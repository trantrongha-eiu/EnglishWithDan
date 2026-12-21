// Extracted from Tuition.jsx — pure constants and formatters with no
// component state, usable independently of the page.

export const PAGE = 30;
export const MONTHS = ['', 'Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6',
  'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12'];
export const CUR_YEAR  = new Date().getFullYear();
export const CUR_MONTH = new Date().getMonth() + 1;
export const YEARS = Array.from({ length: 5 }, (_, i) => CUR_YEAR - 2 + i);

export function fmtVND(n) {
  return Number(n || 0).toLocaleString('vi-VN') + ' ₫';
}
export function fmtLabel(fee) {
  if (fee.feeType === 'monthly') return `${MONTHS[fee.month] || fee.month}/${fee.year}`;
  return fee.courseName || '(Khóa học)';
}
// The fee's class (populated classId) — '' for a fee not tied to a class
export function feeClassName(fee) {
  return fee?.classId && typeof fee.classId === 'object' ? fee.classId.name || '' : '';
}
// the id to put back into a form ('none' = no class)
export function feeClassValue(fee) {
  const c = fee?.classId;
  return c ? String(c._id || c) : 'none';
}

// Pre-filled "Ghi chú" when adding a fee (Tuition page form + StudentTuitionModal);
// the admin can still edit or clear it. Copy/edit keep the fee's own note.
export const DEFAULT_FEE_NOTE = 'vui lòng thanh toán trước ngày 10 tháng này';
