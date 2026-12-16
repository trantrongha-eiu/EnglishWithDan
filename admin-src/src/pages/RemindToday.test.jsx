import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// 🔔 Cần nhắc hôm nay (2026-12-15)
const apiFetch = vi.fn();
const toast = vi.fn();
vi.mock('../utils/api', () => ({ apiFetch: (...a) => apiFetch(...a), formatDate: () => '' }));
vi.mock('../contexts/ToastContext', () => ({ useToast: () => toast }));

import RemindToday from './RemindToday';

const REASONS = {
  vocab: { label: 'Chưa học từ vựng', tone: 'red' },
  hw_overdue: { label: 'Bài tập quá hạn', tone: 'red' },
  inactive: { label: 'Lâu không vào web', tone: 'gray' },
};
const reply = () => ({
  classes: [{ id: 'c1', name: 'Lớp tối' }],
  reasons: REASONS, total: 3,
  counts: { vocab: 2, hw_overdue: 1, inactive: 0 },
  students: [
    { id: 's1', name: 'Minh', username: 'minh', classes: ['Lớp tối'], lastSeen: null, reminded: null,
      reasons: [{ key: 'vocab', ...REASONS.vocab, detail: 'Phiên 1/2' }, { key: 'hw_overdue', ...REASONS.hw_overdue, detail: 'Reading T1', count: 1 }] },
    { id: 's2', name: 'An', username: 'an', classes: ['Lớp tối'], lastSeen: new Date().toISOString(), reminded: null,
      reasons: [{ key: 'vocab', ...REASONS.vocab, detail: 'Phiên 1/2' }] },
  ],
});

beforeEach(() => { apiFetch.mockReset(); toast.mockReset(); });
const view = () => render(<MemoryRouter><RemindToday /></MemoryRouter>);

describe('Cần nhắc hôm nay', () => {
  it('lists students with their reasons; the reason filter narrows it', async () => {
    apiFetch.mockResolvedValue(reply());
    view();
    await screen.findByText('Minh');
    expect(screen.getByText('An')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Bài tập quá hạn \(1\)/ }));
    expect(screen.queryByText('An')).toBeNull();
    expect(screen.getByRole('button', { name: /Lâu không vào web \(0\)/ })).toBeDisabled();
  });

  it('"Gửi nhắc" sends the picked students + note, then reloads', async () => {
    apiFetch.mockImplementation(async (path) => (path.includes('/send') ? { sent: 2, skipped: 0 } : reply()));
    view();
    await screen.findByText('Minh');
    expect(screen.getByRole('button', { name: /Gửi nhắc \(0\)/ })).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Chọn tất cả'));
    fireEvent.change(screen.getByPlaceholderText(/Lời nhắn thêm/), { target: { value: 'Tối nay kiểm tra' } });
    fireEvent.click(screen.getByRole('button', { name: /Gửi nhắc \(2\)/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Đã gửi nhắc cho 2 học sinh'));
    const send = apiFetch.mock.calls.find(([p]) => p.includes('/send'));
    expect(JSON.parse(send[1].body)).toEqual({ studentIds: ['s1', 's2'], note: 'Tối nay kiểm tra' });
    // reload() runs right after the toast: wait for it
    await waitFor(() => expect(apiFetch.mock.calls.filter(([p]) => p.startsWith('/admin/remind-today') && !p.includes('/send')).length).toBeGreaterThanOrEqual(2));
  });

  it('nobody to nudge: a happy empty state', async () => {
    apiFetch.mockResolvedValue({ ...reply(), students: [], counts: { vocab: 0, hw_overdue: 0, inactive: 0 } });
    view();
    expect(await screen.findByText('Không em nào cần nhắc')).toBeInTheDocument();
  });
});
