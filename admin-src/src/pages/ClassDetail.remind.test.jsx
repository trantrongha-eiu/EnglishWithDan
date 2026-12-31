import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// Lớp học → Học viên: 🔔 Nhắc nhở học tập (one row, ticked rows, or — nobody
// ticked — only the students who owe homework).
const apiFetch = vi.fn();
const toast = vi.fn();
vi.mock('../utils/api', () => ({ apiFetch: (...a) => apiFetch(...a), API: '/api', FRONTEND_URL: 'https://site.test', formatDate: (d) => String(d) }));
vi.mock('../contexts/ToastContext', () => ({ useToast: () => toast }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: {} }) }));
vi.mock('../components/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }));

import { StudentsTab } from './ClassDetail';

const row = (id, name, missed, extra = {}) => ({
  enrollmentId: `e-${id}`, studentId: id, status: 'active', stats: { homeworkMissedCount: missed },
  student: { _id: id, name, username: id, email: `${id}@x.test`, studyReminderCount: 0, ...extra },
});
const ROSTER = [row('a', 'An', 4, { studyReminderCount: 3 }), row('b', 'Bình', 0), row('c', 'Chi', 2)];
const reminded = () => apiFetch.mock.calls.map((c) => c[0]).filter((p) => p.endsWith('/remind'));
const sendButton = () => screen.getByRole('button', { name: /Gửi nhắc nhở/ });

beforeEach(() => {
  apiFetch.mockReset();
  toast.mockReset();
  apiFetch.mockResolvedValue({ users: [], studyReminderCount: 1 });
});

describe('StudentsTab reminders', () => {
  it('nobody ticked → only the students who owe homework', async () => {
    const onChange = vi.fn();
    render(<StudentsTab cls={{ _id: 'c1', name: 'L' }} roster={ROSTER} onChange={onChange} />);
    expect(screen.getByText(/Đã nhắc 3 lần/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /thiếu bài \(2\)/ }));
    fireEvent.click(sendButton());
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(reminded()).toEqual(['/admin/users/a/remind', '/admin/users/c/remind']);
  });

  it('the 🔔 of a row reminds that student only', async () => {
    render(<StudentsTab cls={{ _id: 'c1', name: 'L' }} roster={ROSTER} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Nhắc nhở học tập Bình' }));
    fireEvent.click(sendButton());
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Đã nhắc nhở Bình (lần thứ 1)'));
    expect(reminded()).toEqual(['/admin/users/b/remind']);
  });

  it('a retry after a partial failure only goes to the ones that failed', async () => {
    let fail = true;
    apiFetch.mockImplementation((p) => (p === '/admin/users/c/remind' && fail ? Promise.reject(new Error('HTTP 500')) : Promise.resolve({ users: [], studyReminderCount: 1 })));
    render(<StudentsTab cls={{ _id: 'c1', name: 'L' }} roster={ROSTER} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /thiếu bài/ }));
    fireEvent.click(sendButton());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining('Chưa gửi được: Chi'), 'error'));
    fail = false;
    fireEvent.click(sendButton());
    await waitFor(() => expect(toast).toHaveBeenLastCalledWith('Đã nhắc nhở Chi (lần thứ 1)'));
    expect(reminded()).toEqual(['/admin/users/a/remind', '/admin/users/c/remind', '/admin/users/c/remind']);
  });
});
