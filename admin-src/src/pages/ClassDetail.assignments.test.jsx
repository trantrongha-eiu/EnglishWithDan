import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

// Admin Lớp học → Giao bài tập (2026-12-06 debug pass): a list that didn't
// load says so (Thử lại) instead of "Chưa có bài tập nào"; the form isn't
// thrown away by a stray click outside it; one form = one assignment.

const apiFetch = vi.fn();
const toast = vi.fn();
const confirm = vi.fn();
vi.mock('../utils/api', () => ({ apiFetch: (...a) => apiFetch(...a), API: '/api', FRONTEND_URL: 'https://site.test', formatDate: (d) => String(d) }));
vi.mock('../contexts/ToastContext', () => ({ useToast: () => toast }));
vi.mock('../components/ConfirmDialog', () => ({ useConfirm: () => confirm }));

import { AssignmentsTab, AssignmentEditor } from './ClassDetail';

const CLS = { _id: 'c1', name: 'Lớp IELTS 6.5' };
const LINK_ROW = { _id: 'x1', label: 'Cam 18 Test 1' };

beforeEach(() => {
  apiFetch.mockReset();
  toast.mockReset();
  confirm.mockReset();
});

function catalogOk(path) {
  if (String(path).startsWith('/classes/resources/catalog')) return Promise.resolve({ items: [LINK_ROW] });
  return null;
}
const giveButton = () => screen.getByRole('button', { name: /Giao bài tập/ });

describe('AssignmentsTab', () => {
  it('a list that failed to load shows a retry, not "Chưa có bài tập nào"', async () => {
    apiFetch.mockRejectedValueOnce(new Error('HTTP 500'));
    render(<AssignmentsTab cls={CLS} />);
    expect(await screen.findByText(/Không tải được danh sách bài tập/)).toBeTruthy();
    expect(screen.queryByText('Chưa có bài tập nào')).toBeNull();

    apiFetch.mockResolvedValueOnce({ enrolledCount: 3, assignments: [{ _id: 'a1', title: 'Assignment 05/12', resourceCount: 2, completedStudents: 1, assignedStudents: 3, status: 'active', resources: [] }] });
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Assignment 05/12')).toBeTruthy();
  });

  // 2026-12-18: the X/Y count took 20 s+ on a big class and failed the whole
  // list — now the list comes first (?counts=0) and the count after.
  it('shows the list before the counts; a failed count reads "—", not an error', async () => {
    let releaseCounts;
    apiFetch.mockImplementation((p) => {
      if (p === '/classes/c1/assignments?counts=0') {
        return Promise.resolve({ enrolledCount: 3, assignments: [{ _id: 'a1', title: 'Assignment 05/12', resourceCount: 2, status: 'active', resources: [] }] });
      }
      if (p === '/classes/c1/assignments/counts') return new Promise((r) => { releaseCounts = r; });
      return Promise.resolve({});
    });
    render(<AssignmentsTab cls={CLS} />);
    expect(await screen.findByText('Assignment 05/12')).toBeTruthy();
    expect(screen.getByText('…')).toBeTruthy();
    await act(async () => { releaseCounts({ counts: { a1: { completedStudents: 1, assignedStudents: 3 } } }); });
    expect(screen.getByText('1/3')).toBeTruthy();

    apiFetch.mockImplementation((p) => (p === '/classes/c1/assignments/counts'
      ? Promise.reject(new Error('Server phản hồi quá lâu'))
      : Promise.resolve({ enrolledCount: 3, assignments: [{ _id: 'a2', title: 'Bài mới', resourceCount: 1, status: 'active', resources: [] }] })));
    const r2 = render(<AssignmentsTab cls={{ ...CLS, _id: 'c1' }} />);
    expect(await r2.findByText('Bài mới')).toBeTruthy();
    expect(await r2.findByText('—', { selector: 'span' })).toBeTruthy();
    expect(r2.queryByText(/Không tải được danh sách bài tập/)).toBeNull();
  });
});

describe('AssignmentEditor', () => {
  it('a click outside asks before throwing away what was typed; an untouched form just closes', async () => {
    apiFetch.mockImplementation((p) => catalogOk(p) || Promise.resolve({}));
    const onClose = vi.fn();
    const { container, unmount } = render(<AssignmentEditor cls={CLS} assignment={null} allAssignments={[]} onClose={onClose} onSaved={vi.fn()} />);
    await screen.findByText(LINK_ROW.label);
    fireEvent.click(container.querySelector('.modal-overlay'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
    unmount();

    const onClose2 = vi.fn();
    const r2 = render(<AssignmentEditor cls={CLS} assignment={null} allAssignments={[]} onClose={onClose2} onSaved={vi.fn()} />);
    await screen.findByText(LINK_ROW.label);
    fireEvent.click(screen.getByText(LINK_ROW.label)); // pick it
    fireEvent.click(r2.container.querySelector('.modal-overlay'));
    expect(onClose2).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0]).toMatch(/Đóng mà không giao/);
    confirm.mock.calls[0][1](); // "Xác nhận"
    expect(onClose2).toHaveBeenCalledTimes(1);
  });

  it('"Giao bài tập" clicked twice sends ONE create, carrying the form\'s clientKey', async () => {
    let release;
    const posts = [];
    apiFetch.mockImplementation((p, o) => {
      const c = catalogOk(p);
      if (c) return c;
      if (o && o.method === 'POST' && p === '/classes/c1/assignments') {
        posts.push(JSON.parse(o.body));
        return new Promise((r) => { release = () => r({ success: true, assignment: { _id: 'n1' } }); });
      }
      return Promise.resolve({});
    });
    const onSaved = vi.fn();
    render(<AssignmentEditor cls={CLS} assignment={null} allAssignments={[]} onClose={vi.fn()} onSaved={onSaved} />);
    await screen.findByText(LINK_ROW.label);
    fireEvent.click(screen.getByText(LINK_ROW.label));
    const btn = giveButton();
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].clientKey).toMatch(/^asg-[\w-]{8,}$/);
    await act(async () => { release(); });
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(posts).toHaveLength(1);
  });

  it('a deadline already gone asks before giving the assignment', async () => {
    apiFetch.mockImplementation((p) => catalogOk(p) || Promise.resolve({ success: true }));
    const { container } = render(<AssignmentEditor cls={CLS} assignment={null} allAssignments={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
    await screen.findByText(LINK_ROW.label);
    fireEvent.click(screen.getByText(LINK_ROW.label));
    fireEvent.change(container.querySelector('input[type="datetime-local"]'), { target: { value: '2020-01-02T08:00' } });
    fireEvent.click(giveButton());
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0]).toMatch(/đã qua/);
    const creates = () => apiFetch.mock.calls.filter(([p, o]) => p === '/classes/c1/assignments' && o?.method === 'POST');
    expect(creates()).toHaveLength(0);
    await act(async () => { confirm.mock.calls[0][1](); });
    expect(creates()).toHaveLength(1);
  });
});
