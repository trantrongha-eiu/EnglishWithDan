import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

// Bài lẻ Listening editor (2026-12-06 debug pass): a section that didn't
// load can't be saved over, and saves run one after another — an older save
// finishing late doesn't mark a newer edit as saved.

const apiFetch = vi.fn();
const toast = vi.fn();
vi.mock('../utils/api', () => ({ apiFetch: (...a) => apiFetch(...a), API: '/api' }));
vi.mock('../contexts/ToastContext', () => ({ useToast: () => toast }));
vi.mock('../components/QuestionGroupBuilder', () => ({ default: () => null }));
vi.mock('../components/GapFillPanel', () => ({ default: () => null }));
vi.mock('../components/WarmUpPanel', () => ({ default: () => null }));
vi.mock('../components/CoverImageField', () => ({ default: () => null }));

import ListeningSectionEdit from './ListeningSectionEdit';

const SECTION = {
  _id: 's1', partNumber: 1, title: 'Cam 18 T1 P1', description: '', transcript: 'Hello', audioUrl: 'https://x/a.mp3',
  isActive: true, questionRange: { start: 1, end: 10 }, questionGroups: [{ groupType: 'plain', questions: [{ questionNumber: 1 }] }],
};

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/listening-sections/:id" element={<ListeningSectionEdit />} />
        <Route path="/listening-sections" element={<div>Danh sách</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

const writes = () => apiFetch.mock.calls.filter(([, o]) => o && (o.method === 'PUT' || o.method === 'POST'));

beforeEach(() => {
  apiFetch.mockReset();
  toast.mockReset();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => vi.useRealTimers());

describe('ListeningSectionEdit', () => {
  it('a section that failed to load shows a retry and is never saved over', async () => {
    apiFetch.mockRejectedValueOnce(new Error('HTTP 500'));
    renderAt('/listening-sections/s1');
    expect(await screen.findByText(/Không tải được section này/)).toBeTruthy();
    expect(screen.queryByText('💾 Lưu section')).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(writes()).toHaveLength(0);

    // Thử lại loads it and the form appears with the real content
    apiFetch.mockResolvedValueOnce({ success: true, section: SECTION });
    fireEvent.click(screen.getByText('Thử lại'));
    expect(await screen.findByDisplayValue('Cam 18 T1 P1')).toBeTruthy();
  });

  it('an older autosave finishing late keeps "● Chưa lưu"; the newer edit is saved after it', async () => {
    const put1 = deferred();
    const put2 = deferred();
    apiFetch.mockImplementation((path, opts) => {
      if (!opts) return Promise.resolve({ success: true, section: SECTION });
      return writes().length === 1 ? put1.promise : put2.promise;
    });
    renderAt('/listening-sections/s1');
    const title = await screen.findByDisplayValue('Cam 18 T1 P1');

    fireEvent.change(title, { target: { value: 'Cam 18 T1 P1 — A' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    expect(writes()).toHaveLength(1);

    fireEvent.change(title, { target: { value: 'Cam 18 T1 P1 — AB' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    // the second save waits for the first: never two PUTs in flight
    expect(writes()).toHaveLength(1);

    await act(async () => { put1.resolve({ success: true }); await vi.advanceTimersByTimeAsync(10); });
    expect(screen.getByText('● Chưa lưu')).toBeTruthy();
    expect(writes()).toHaveLength(2);
    expect(JSON.parse(writes()[1][1].body).title).toBe('Cam 18 T1 P1 — AB');

    await act(async () => { put2.resolve({ success: true }); await vi.advanceTimersByTimeAsync(10); });
    expect(screen.queryByText('● Chưa lưu')).toBeNull();
    expect(screen.getByText('Đã lưu ✓')).toBeTruthy();
  });

  it('"← Đóng" saves an edit still waiting for its autosave before leaving', async () => {
    apiFetch.mockImplementation((path, opts) => Promise.resolve(opts ? { success: true } : { success: true, section: SECTION }));
    renderAt('/listening-sections/s1');
    fireEvent.change(await screen.findByDisplayValue('Cam 18 T1 P1'), { target: { value: 'New name' } });
    fireEvent.click(screen.getByText('← Đóng'));
    expect(await screen.findByText('Danh sách')).toBeTruthy();
    expect(writes()).toHaveLength(1);
    expect(JSON.parse(writes()[0][1].body).title).toBe('New name');
  });
});
