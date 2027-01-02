import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BookOrders from './BookOrders';
import { apiFetch } from '../utils/api';

const reloadBadges = vi.fn();
vi.mock('../utils/api', () => ({ apiFetch: vi.fn(), formatDate: () => '02/01/2027' }));
vi.mock('../contexts/ToastContext', () => ({ useToast: () => vi.fn() }));
vi.mock('../contexts/AdminDataContext', () => ({ useAdminData: () => ({ reloadBadges }) }));

const ORDER = {
  _id: 'o1', code: 'S1234ABCD', name: 'Lê Văn Sách', phone: '0901 234 567', delivery: 'class', address: '', note: '', status: 'new', total: 240000,
  items: [{ bookId: 'writing-1', title: 'IELTS Writing Quyển 1 (Band 4–5)', qty: 1 }], createdAt: '2027-01-02',
};

describe('BookOrders', () => {
  beforeEach(() => { apiFetch.mockReset(); apiFetch.mockResolvedValue({ items: [ORDER], total: 1 }); });

  it('lists new orders and moves one on', async () => {
    render(<BookOrders />);
    expect(await screen.findByText('S1234ABCD')).toBeTruthy();
    expect(screen.getByText('0901 234 567').getAttribute('href')).toBe('tel:0901234567');
    expect(screen.getByText('🏫 Nhận tại lớp')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Trạng thái đơn S1234ABCD'), { target: { value: 'confirmed' } });
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/admin/book-orders/o1', { method: 'PUT', body: '{"status":"confirmed"}' }));
    await waitFor(() => expect(reloadBadges).toHaveBeenCalled());
  });
});
