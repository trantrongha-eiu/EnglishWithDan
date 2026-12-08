import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const apiFetch = vi.fn();
const toast = vi.fn();
const confirm = vi.fn((msg, ok) => ok());
vi.mock('../../utils/api', () => ({ apiFetch: (...a) => apiFetch(...a), formatDate: () => '' }));
vi.mock('../../contexts/ToastContext', () => ({ useToast: () => toast }));
vi.mock('../../components/ConfirmDialog', () => ({ useConfirm: () => confirm }));

import ClassRoadmapTab from './ClassRoadmapTab';
import StudentRoadmapTab from '../users/StudentRoadmapTab';

const CATS = [
  { key: 'reading', label: 'Reading', icon: '📖', color: '#2563eb' },
  { key: 'writing', label: 'Writing', icon: '✍️', color: '#ea580c' },
];
const OPTIONS = {
  categories: CATS,
  tracks: {
    reading: [{ key: 'practice', label: 'Luyện đề Reading' }, { key: 'mindset-1', label: 'Mindset Level 1' }],
    writing: [{ key: 'practice', label: 'Luyện đề Writing' }, { key: 'task2-course', label: 'Khóa Task 2 Writing' }],
  },
  days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
  limits: { maxBlocks: 60, minBlockMinutes: 5, maxBlockMinutes: 240, maxNote: 80 },
};
const cls = { _id: 'c1', name: 'IELTS 6.5' };

describe('Lớp › 🗺️ Lộ trình mẫu', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    toast.mockReset();
    apiFetch.mockImplementation((path, opts) => {
      if (path.endsWith('/template') && opts?.method === 'PUT') {
        const body = JSON.parse(opts.body);
        return Promise.resolve({ template: { ...body, updatedAt: '2026-12-08T03:00:00Z' }, options: OPTIONS });
      }
      if (path.endsWith('/template')) {
        return Promise.resolve({ template: { blocks: [{ id: 'a1', day: 'wed', category: 'writing', minutes: 45, track: 'task2-course', note: '' }], message: '', updatedAt: null }, options: OPTIONS });
      }
      return Promise.resolve({
        weekStart: '2026-12-07', weekEnd: '2026-12-13',
        students: [
          { studentId: 's1', name: 'Hoa Lê', username: 'hoa', setupDone: true, fromTemplate: true, weeklyMinutes: 90, summary: { doneSoFar: 1, dueSoFar: 2, missed: 1 } },
          { studentId: 's2', name: 'Nam', username: 'nam', setupDone: false, fromTemplate: false, weeklyMinutes: 0, summary: null },
        ],
      });
    });
  });

  it('edits the template, saves it sorted by day, and lists each student', async () => {
    render(<MemoryRouter><ClassRoadmapTab cls={cls} /></MemoryRouter>);
    expect(await screen.findByText('Hoa Lê')).toBeTruthy();
    expect(screen.getByText('📌 Theo lịch mẫu')).toBeTruthy();
    expect(screen.getByText('Chưa lập')).toBeTruthy();
    expect(screen.getByText('1/2 buổi tới hôm nay (50%)')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Hoa Lê' }).getAttribute('href')).toBe('/students/s1?tab=roadmap');

    const save = screen.getByText('💾 Lưu lịch mẫu');
    expect(save.disabled).toBe(true);
    fireEvent.click(screen.getByText('+ Thêm buổi'));
    const days = screen.getAllByLabelText('Ngày');
    fireEvent.change(days[1], { target: { value: 'mon' } });
    fireEvent.change(screen.getAllByLabelText('Phút')[1], { target: { value: '25' } });
    fireEvent.change(screen.getAllByLabelText('Bài học')[1], { target: { value: 'mindset-1' } });
    fireEvent.change(screen.getByLabelText(/Lời nhắn/), { target: { value: 'Theo lịch nhé' } });
    expect(screen.getByText(/Tổng 1h10\/tuần/)).toBeTruthy();
    fireEvent.click(save);

    await waitFor(() => expect(apiFetch.mock.calls.some(([, o]) => o?.method === 'PUT')).toBe(true));
    const [, put] = apiFetch.mock.calls.find(([, o]) => o?.method === 'PUT');
    const body = JSON.parse(put.body);
    expect(body.message).toBe('Theo lịch nhé');
    expect(body.blocks.map((b) => [b.day, b.category, b.minutes, b.track])).toEqual([
      ['mon', 'reading', 25, 'mindset-1'], ['wed', 'writing', 45, 'task2-course'],
    ]);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/Đã lưu lịch mẫu/), 'success'));
  });

  it('changing the category resets the track; "Xoá lịch mẫu" saves an empty template', async () => {
    render(<MemoryRouter><ClassRoadmapTab cls={cls} /></MemoryRouter>);
    await screen.findByText('Hoa Lê');
    fireEvent.change(screen.getAllByLabelText('Mục')[0], { target: { value: 'reading' } });
    expect(screen.getAllByLabelText('Bài học')[0].value).toBe('');
    fireEvent.click(screen.getByText('Xoá lịch mẫu'));
    await waitFor(() => expect(apiFetch.mock.calls.some(([, o]) => o?.method === 'PUT')).toBe(true));
    const [, put] = apiFetch.mock.calls.find(([, o]) => o?.method === 'PUT');
    expect(JSON.parse(put.body).blocks).toEqual([]);
  });
});

describe('Chi tiết học sinh › 🗺️ Lộ trình', () => {
  const day = (d, date, blocks = []) => ({ day: d, date, isToday: date === '2026-12-08', blocks, fixed: [] });
  const DATA = {
    roadmap: { setupDone: true, weights: { reading: null, writing: 0 }, blocks: [{ id: 'b1', day: 'tue', category: 'reading', minutes: 30 }], fromTemplate: { classId: 'c1' }, updatedAt: '2026-12-07T00:00:00Z' },
    goal: { targetBand: 6.5 },
    auto: { reading: { score: 62, reason: 'Yếu Matching' }, writing: { score: 40 } },
    options: OPTIONS,
    week: {
      weekStart: '2026-12-07', weekEnd: '2026-12-13', today: '2026-12-08',
      days: [day('mon', '2026-12-07'), day('tue', '2026-12-08', [{ id: 'b1', category: 'reading', minutes: 30, status: 'done', trackLabel: 'Luyện đề Reading', manualDone: null }])],
      skipped: [], summary: { blocks: 1, done: 1, missed: 0, plannedMinutes: 30, doneMinutes: 30 },
    },
    review: {
      weekStart: '2026-12-07', weekEnd: '2026-12-13', finished: false,
      summary: { blocks: 1, done: 1, dueSoFar: 1, doneSoFar: 1, plannedMinutes: 30, doneMinutes: 30 },
      byCategory: [{ ...CATS[0], plannedBlocks: 1, doneBlocks: 1, practiced: 2 }, { ...CATS[1], plannedBlocks: 0, doneBlocks: 0, practiced: 0 }],
      activeDays: 1, onlineMinutes: 45, prevOnlineMinutes: 0, lines: ['🏆 Xuất sắc!'],
    },
  };

  it('shows priorities, the week with statuses and the review; ‹ asks for the week before', async () => {
    apiFetch.mockReset();
    apiFetch.mockResolvedValue(DATA);
    render(<MemoryRouter><StudentRoadmapTab id="s1" /></MemoryRouter>);
    expect(await screen.findByText('📌 Từ lịch mẫu của lớp')).toBeTruthy();
    expect(screen.getByText('bỏ qua')).toBeTruthy(); // writing weight 0
    expect(screen.getByText('62')).toBeTruthy(); // automatic reading
    expect(screen.getByText('Xong')).toBeTruthy();
    expect(screen.getByText('🏆 Xuất sắc!')).toBeTruthy();
    expect(screen.getByText(/đang diễn ra/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Tuần trước'));
    await waitFor(() => expect(apiFetch.mock.calls.at(-1)[0]).toBe('/admin/users/s1/roadmap?week=2026-11-30'));
  });

  it('a student without a roadmap gets the empty state', async () => {
    apiFetch.mockReset();
    apiFetch.mockResolvedValue({ ...DATA, roadmap: { ...DATA.roadmap, setupDone: false } });
    render(<MemoryRouter><StudentRoadmapTab id="s2" /></MemoryRouter>);
    expect(await screen.findByText('Học sinh chưa lập lộ trình')).toBeTruthy();
  });
});
