import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// 2026-12-06 debug pass ⑥: admin Khóa học, Dashboard "Cần xử lý", the
// Chấm bài khoá học & Speaking grade dialog.
const apiFetch = vi.fn();
const toast = vi.fn();
const confirm = vi.fn();
let badges = null;
vi.mock('../utils/api', () => ({ apiFetch: (...a) => apiFetch(...a), formatDate: () => '' }));
vi.mock('../contexts/ToastContext', () => ({ useToast: () => toast }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ isAdmin: true, user: { username: 'thay' } }) }));
vi.mock('../contexts/AdminDataContext', () => ({ useAdminData: () => ({ badges, reloadBadges: () => {} }) }));
vi.mock('../components/ConfirmDialog', () => ({ useConfirm: () => confirm }));

import Courses from './Courses';
import Dashboard from './Dashboard';
import ReviewGradeModal from './submissionReviews/ReviewGradeModal';

beforeEach(() => { apiFetch.mockReset(); toast.mockReset(); confirm.mockReset(); badges = null; });

const course = { _id: 'c1', title: 'IELTS 3.0 → 6.0+', category: 'ielts', levelColor: 'blue', order: 2, isActive: true };

describe('Khóa học (trang giới thiệu)', () => {
  it('"Thứ tự hiển thị" shows and saves the schema field `order` (orderIndex was dropped by Mongoose)', async () => {
    apiFetch.mockImplementation((path, opts) => Promise.resolve(opts?.method ? {} : { courses: [course] }));
    render(<Courses />);
    await screen.findByText(course.title);
    fireEvent.click(screen.getByTitle('Sửa'));
    const orderBox = screen.getByDisplayValue('2');
    fireEvent.change(orderBox, { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: /Lưu khóa học/ }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/admin/courses/c1', expect.objectContaining({ method: 'PUT' })));
    const body = JSON.parse(apiFetch.mock.calls.find((c) => c[1]?.method === 'PUT')[1].body);
    expect(body.order).toBe(5);
    expect(body).not.toHaveProperty('orderIndex');
  });

  it('🗑 deletes for good (it used to only hide the course, which came back as "Ẩn")', async () => {
    confirm.mockImplementation((msg, fn) => fn());
    apiFetch.mockImplementation((path, opts) => Promise.resolve(opts?.method ? {} : { courses: [course] }));
    render(<Courses />);
    await screen.findByText(course.title);
    fireEvent.click(screen.getByTitle('Xóa'));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/admin/courses/c1/permanent', { method: 'DELETE' }));
  });

  it('a failed load is an error with "Thử lại", not "Không có khóa học"', async () => {
    apiFetch.mockRejectedValueOnce(new Error('Mất mạng'));
    apiFetch.mockResolvedValue({ courses: [course] });
    render(<Courses />);
    fireEvent.click(await screen.findByRole('button', { name: /Thử lại/ }));
    await screen.findByText(course.title);
  });

  it('closing the form with typed changes asks first', async () => {
    apiFetch.mockResolvedValue({ courses: [course] });
    render(<Courses />);
    await screen.findByText(course.title);
    fireEvent.click(screen.getByTitle('Sửa'));
    fireEvent.change(screen.getByDisplayValue(course.title), { target: { value: 'Tên mới' } });
    fireEvent.click(screen.getByRole('button', { name: 'Huỷ' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(screen.getByDisplayValue('Tên mới')).toBeInTheDocument();
  });
});

describe('Dashboard · Cần xử lý', () => {
  it('lists course writing / Speaking waiting for a teacher (students do not see those grades until then)', async () => {
    badges = { pendingReviews: 3 };
    apiFetch.mockResolvedValue({});
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    const link = await screen.findByRole('link', { name: /Bài khoá học \/ Speaking chờ chấm/ });
    expect(link.getAttribute('href')).toBe('/submission-reviews');
    expect(link.textContent).toContain('3');
  });
});

describe('Chấm bài khoá học & Speaking — phiếu chấm', () => {
  const detail = {
    source: 'speaking', kind: 'speaking', scoreKeys: ['fluency', 'vocabulary', 'grammar', 'pronunciation'],
    student: { name: 'Lan' }, attempt: { question: 'Do you work?', transcript: 'I work in a bank.', status: 'analyzed', aiFeedback: { overallBand: 6 } },
  };
  function open() {
    apiFetch.mockImplementation((path) => Promise.resolve(path.endsWith('/ai-prompt') ? { prompt: 'p', transcript: 't' } : detail));
    const onClose = vi.fn();
    render(<ReviewGradeModal source="speaking" id="s1" onClose={onClose} onSaved={() => {}} />);
    return onClose;
  }

  it('Esc with nothing typed just closes', async () => {
    const onClose = open();
    await screen.findByLabelText(/Nhận xét gửi học sinh/);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('Esc with a half-written comment asks before throwing it away', async () => {
    const onClose = open();
    fireEvent.change(await screen.findByLabelText(/Nhận xét gửi học sinh/), { target: { value: 'Phát âm còn thiếu âm cuối' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    confirm.mock.calls[0][1]();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
