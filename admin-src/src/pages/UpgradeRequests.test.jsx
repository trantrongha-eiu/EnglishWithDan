import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

// 2026-12-06 debug pass ⑤: Yêu cầu nâng cấp Premium (admin).
const apiFetch = vi.fn();
const toast = vi.fn();
vi.mock('../utils/api', () => ({ apiFetch: (...a) => apiFetch(...a), formatDate: () => '' }));
vi.mock('../contexts/ToastContext', () => ({ useToast: () => toast }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ isAdmin: true }) }));

import UpgradeRequests from './UpgradeRequests';

const row = (id, status, username) => ({
  _id: id, status, months: 1, amount: 90000, createdAt: '2026-12-06T00:00:00.000Z',
  userId: { _id: `u-${id}`, username, firstName: 'Lan', lastName: 'Nguyễn', email: `${username}@x.vn`, plan: 'free' },
});

beforeEach(() => { apiFetch.mockReset(); toast.mockReset(); });

describe('Yêu cầu nâng cấp', () => {
  it('a slow answer for the tab just left never replaces the list of the tab now open', async () => {
    const pending = {};
    apiFetch.mockImplementation((path) => new Promise((resolve) => {
      const status = new URLSearchParams(path.split('?')[1]).get('status');
      pending[status] = (pending[status] || []).concat(resolve);
    }));
    render(<UpgradeRequests />);
    fireEvent.click(screen.getByRole('button', { name: /Đã duyệt/ }));
    fireEvent.click(screen.getByRole('button', { name: /Chờ duyệt/ }));
    // "Chờ duyệt" answers first, then the stale "Đã duyệt" one
    await act(async () => { pending.pending.forEach((r) => r({ requests: [row('p1', 'pending', 'hv_cho')], total: 1 })); });
    await act(async () => { pending.approved.forEach((r) => r({ requests: [row('a1', 'approved', 'hv_duyet')], total: 1 })); });
    await waitFor(() => expect(screen.getByText('@hv_cho', { exact: false })).toBeInTheDocument());
    expect(screen.queryByText('@hv_duyet', { exact: false })).toBeNull();
    expect(screen.getAllByRole('button', { name: /✅ Duyệt/ })).toHaveLength(1);
  });

  it('a failed load says so and "Thử lại" loads again', async () => {
    apiFetch.mockRejectedValueOnce(new Error('Mất mạng'));
    apiFetch.mockResolvedValue({ requests: [row('p1', 'pending', 'hv_cho')], total: 1 });
    render(<UpgradeRequests />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thử lại' }));
    await screen.findByText('@hv_cho', { exact: false });
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
  });
});
