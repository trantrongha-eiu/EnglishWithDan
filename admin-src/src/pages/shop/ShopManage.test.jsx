import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useState } from 'react';

// 2026-12-06 debug pass ④: Cửa hàng lửa → Cài đặt / Đấu lớp (admin).
const apiFetch = vi.fn();
const toast = vi.fn();
let role = 'admin';
vi.mock('../../utils/api', () => ({ apiFetch: (...a) => apiFetch(...a), formatDate: () => '' }));
vi.mock('../../contexts/ToastContext', () => ({ useToast: () => toast }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { role } }) }));

import { SettingsTab } from './ShopManage';
import ClassDuelsTab from './ClassDuelsTab';

const CFG = {
  catalog: { item: [], pet: [], cosmetic: [] }, prices: {}, disabled: [], templates: [], maxDiscount: 30,
  events: [{ name: 'Tết', emoji: '🧧', startAt: '2026-12-01T00:00:00.000Z', endAt: '2026-12-10T00:00:00.000Z', discountPct: 10, scope: 'all', featured: [], enabled: true }],
  rewards: [{ key: 'qua_1', name: 'Quà mới', emoji: '🎁', description: '', price: 200, enabled: false, perMonth: 1, stock: null }],
  defaults: { rewards: [] },
};

// The Shop page's useShopConfig, kept in a component's state
function Harness({ section }) {
  const [draft, setDraft] = useState(null);
  const store = { cfg: draft || CFG, error: null, loading: false, reload() {}, dirty: !!draft, set: setDraft, replace() {}, discard: () => setDraft(null) };
  return <MemoryRouter><SettingsTab section={section} store={store} /></MemoryRouter>;
}

beforeEach(() => { apiFetch.mockReset(); toast.mockReset(); role = 'admin'; });

describe('Cửa hàng lửa › Cài đặt', () => {
  it('typing a new reward code keeps the cursor in the box (the row was keyed by that code)', () => {
    render(<Harness section="rewards" />);
    const code = screen.getByLabelText('Mã quà');
    code.focus();
    fireEvent.change(code, { target: { value: 'qua_1x' } });
    expect(screen.getByLabelText('Mã quà')).toBe(code);
    expect(document.activeElement).toBe(code);
  });

  it('teachers see the settings but get no Lưu button (the API saves for admins only)', () => {
    role = 'teacher';
    render(<Harness section="rewards" />);
    fireEvent.change(screen.getByLabelText('Giá'), { target: { value: '300' } });
    expect(screen.queryByRole('button', { name: /Lưu thay đổi/ })).toBeNull();
    expect(screen.getByText(/Chỉ quản trị viên lưu được/)).toBeInTheDocument();
  });
});

describe('Cửa hàng lửa › Đấu lớp', () => {
  const DUEL = { _id: 'd1', phase: 'live', reward: 20, startDay: '2026-12-01T00:00:00.000Z', endDay: '2026-12-07T00:00:00.000Z',
    a: { name: 'IELTS K1', avg: 3, total: 30, members: 10 }, b: { name: 'IELTS K2', avg: 2, total: 20, members: 10 } };
  beforeEach(() => {
    apiFetch.mockImplementation((path) => Promise.resolve(path.startsWith('/admin/shop/class-duels') ? { success: true, duels: [DUEL] } : { success: true, classes: [] }));
  });

  it('teachers watch: no create form, no Huỷ trận (both were 403 for them)', async () => {
    role = 'teacher';
    render(<MemoryRouter><ClassDuelsTab /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('IELTS K1')).toBeInTheDocument());
    expect(screen.queryByText('⚔️ Tạo trận đấu lớp')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Huỷ trận' })).toBeNull();
  });

  it('admins get both', async () => {
    render(<MemoryRouter><ClassDuelsTab /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('IELTS K1')).toBeInTheDocument());
    expect(screen.getByText('⚔️ Tạo trận đấu lớp')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Huỷ trận' })).toBeInTheDocument();
  });
});
