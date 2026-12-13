import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useState } from 'react';

// 2026-12-06 debug pass ④: Cửa hàng lửa → Cài đặt (admin).
const apiFetch = vi.fn();
const toast = vi.fn();
let role = 'admin';
vi.mock('../../utils/api', () => ({ apiFetch: (...a) => apiFetch(...a), formatDate: () => '' }));
vi.mock('../../contexts/ToastContext', () => ({ useToast: () => toast }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { role } }) }));

import { SettingsTab } from './ShopManage';

const CFG = {
  catalog: { item: [{ key: 'cake', name: 'Bánh Kem', emoji: '🎂', price: 10 }], pet: [], cosmetic: [] }, prices: {}, disabled: [], templates: [], maxDiscount: 30,
  events: [{ name: 'Tết', emoji: '🧧', startAt: '2026-12-01T00:00:00.000Z', endAt: '2026-12-10T00:00:00.000Z', discountPct: 10, scope: 'all', featured: [], enabled: true }],
};

// The Shop page's useShopConfig, kept in a component's state
function Harness({ section }) {
  const [draft, setDraft] = useState(null);
  const store = { cfg: draft || CFG, error: null, loading: false, reload() {}, dirty: !!draft, set: setDraft, replace() {}, discard: () => setDraft(null) };
  return <MemoryRouter><SettingsTab section={section} store={store} /></MemoryRouter>;
}

beforeEach(() => { apiFetch.mockReset(); toast.mockReset(); role = 'admin'; });

describe('Cửa hàng lửa › Cài đặt', () => {
  it('typing a new event name keeps the cursor in the box', () => {
    render(<Harness section="events" />);
    const name = screen.getByLabelText('Tên sự kiện');
    name.focus();
    fireEvent.change(name, { target: { value: 'Tết 2027' } });
    expect(screen.getByLabelText('Tên sự kiện')).toBe(name);
    expect(document.activeElement).toBe(name);
  });

  it('teachers see the settings but get no Lưu button (the API saves for admins only)', () => {
    role = 'teacher';
    render(<Harness section="prices" />);
    fireEvent.change(screen.getByLabelText('Giá Bánh Kem'), { target: { value: '30' } });
    expect(screen.queryByRole('button', { name: /Lưu thay đổi/ })).toBeNull();
    expect(screen.getByText(/Chỉ quản trị viên lưu được/)).toBeInTheDocument();
  });
});
