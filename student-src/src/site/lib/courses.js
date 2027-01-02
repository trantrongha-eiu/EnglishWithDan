import { useEffect, useState } from 'react';
import { api } from './shell';

// Courses are admin-editable (GET /api/courses, admin Courses page); these
// lists are only what a page shows when the API is down or empty. The two
// pages always had their own (slightly different) fallbacks.
export const COURSES_FALLBACK = [
  { title: 'IELTS Mất Gốc → 6.0+', subtitle: 'Học viên chưa có nền tảng', description: 'Bắt đầu từ phát âm, ngữ pháp cơ bản đến 4 kỹ năng IELTS. Lộ trình 12–14 tháng để đạt band 6.0 từ con số 0.', price: '7.200.000đ / giai đoạn 3 tháng · ưu đãi ĐK sớm 6.480.000đ', imageUrl: '/img/courses/ielts-mat-goc.jpg', placeholder: '🌱', category: 'ielts', level: 'Mất gốc', levelColor: 'red', duration: '12–14 tháng', classSize: 'Nhóm ≤ 8 người', isActive: true },
  { title: 'IELTS 3.0 → 6.0+', subtitle: 'Band 3.0–4.5', description: 'Củng cố ngữ pháp, mở rộng từ vựng học thuật, luyện kỹ năng thi theo chuẩn IDP/BC. Mục tiêu band 6.0–6.5.', price: '7.200.000đ / giai đoạn 3 tháng · ưu đãi ĐK sớm 6.480.000đ', imageUrl: '/img/courses/ielts-3-6.jpg', placeholder: '📈', category: 'ielts', level: 'Cơ bản → Nâng cao', levelColor: 'blue', duration: '4–5 tháng', classSize: 'Nhóm ≤ 8 người', isActive: true },
  { title: 'IELTS 6.0 → 7.0+', subtitle: 'Band 5.5–6.5', description: 'Chuyên sâu Writing Task 2, Speaking Band 7, kỹ thuật Skimming/Scanning cho Reading và dự đoán Listening. Mục tiêu 7.0–7.5.', price: '9.000.000đ / giai đoạn 3 tháng · ưu đãi ĐK sớm 8.100.000đ', imageUrl: '/img/courses/ielts-6-7.jpg', placeholder: '🚀', category: 'ielts', level: 'Nâng cao', levelColor: 'green', duration: '3–4 tháng', classSize: '1–1 hoặc nhóm nhỏ', isActive: true },
  { title: 'IELTS Speaking Chuyên Sâu', subtitle: 'Học viên muốn đột phá Speaking', description: 'Phát âm chuẩn, fluency, từ vựng band 7+, chiến lược trả lời Part 1–3. Luyện mock test 1–1 với giáo viên.', price: '1 kèm 1: 4.800.000đ / 8 buổi · 7.200.000đ / 12 buổi mỗi tháng — 1 kèm 2: 5.300.000đ / 8 buổi · 7.700.000đ / 12 buổi mỗi tháng', imageUrl: '/img/courses/speaking-writing.jpg', placeholder: '🎤', category: 'speaking ielts', level: 'Speaking chuyên sâu', levelColor: 'purple', duration: '6–8 tuần', classSize: '1–1 hoặc 1–2', isActive: true },
  { title: 'Giao Tiếp Tiếng Anh Cơ Bản', subtitle: 'Người mất gốc hoặc mới bắt đầu', description: 'Phát âm, hội thoại thực tế hàng ngày, tự tin giao tiếp với người nước ngoài. Không cần nền tảng trước.', price: '990.000đ / tháng', imageUrl: '/img/courses/giao-tiep.jpg', placeholder: '💬', category: 'comm', level: 'Giao tiếp', levelColor: 'blue', duration: '3 tháng', classSize: 'Nhóm ≤ 10', isActive: true },
  { title: 'Tiếng Anh Giao Tiếp Văn Phòng', subtitle: 'Người đi làm, dân văn phòng', description: 'Email chuyên nghiệp, meeting, thuyết trình, đàm phán bằng tiếng Anh. Từ vựng Business English thực chiến.', price: 'Liên hệ tư vấn', imageUrl: '/img/courses/van-phong.jpg', placeholder: '💼', category: 'comm', level: 'Business', levelColor: 'green', duration: '2–3 tháng', classSize: 'Nhóm hoặc 1–1', isActive: true },
];

export const HOME_FALLBACK = [
  { title: 'IELTS Mất Gốc → 6.0+', subtitle: 'Học viên chưa có nền tảng', description: 'Bắt đầu từ phát âm, ngữ pháp cơ bản đến 4 kỹ năng IELTS. Lộ trình 12–14 tháng để đạt band 6.0 từ con số 0.', imageUrl: '/img/courses/ielts-mat-goc.jpg', placeholder: '🌱', level: 'Mất gốc', levelColor: 'red', duration: '12–14 tháng', classSize: 'Nhóm nhỏ ≤ 8 người', price: '7.200.000đ / giai đoạn 3 tháng · ưu đãi ĐK sớm 6.480.000đ' },
  { title: 'IELTS 3.0 → 6.0+', subtitle: 'Band 3.0–4.5', description: 'Củng cố ngữ pháp, mở rộng từ vựng học thuật, luyện kỹ năng thi theo chuẩn IDP/BC. Mục tiêu band 6.0–6.5.', imageUrl: '/img/courses/ielts-3-6.jpg', placeholder: '📈', level: 'Cơ bản → Nâng cao', levelColor: 'blue', duration: '4–5 tháng', classSize: 'Nhóm nhỏ ≤ 8 người', price: '7.200.000đ / giai đoạn 3 tháng · ưu đãi ĐK sớm 6.480.000đ' },
  { title: 'IELTS 6.0 → 7.0+', subtitle: 'Band 5.5–6.5', description: 'Chuyên sâu Writing Task 2, Speaking Band 7, kỹ thuật Skimming/Scanning cho Reading và dự đoán Listening. Mục tiêu 7.0–7.5.', imageUrl: '/img/courses/ielts-6-7.jpg', placeholder: '🚀', level: 'Nâng cao', levelColor: 'green', duration: '3–4 tháng', classSize: '1–1 hoặc nhóm nhỏ', price: '9.000.000đ / giai đoạn 3 tháng · ưu đãi ĐK sớm 8.100.000đ' },
  { title: 'IELTS Speaking Chuyên Sâu', subtitle: 'Học viên muốn đột phá Speaking', description: 'Phát âm chuẩn, fluency, từ vựng band 7+, chiến lược trả lời Part 1–3. Luyện mock test 1–1 với giáo viên.', imageUrl: '/img/courses/speaking-writing.jpg', placeholder: '🎤', level: 'Chuyên sâu', levelColor: 'purple', duration: '6–8 tuần', classSize: '1–1 hoặc 1–2', price: '1 kèm 1: 4.800.000đ / 8 buổi · 7.200.000đ / 12 buổi mỗi tháng — 1 kèm 2: 5.300.000đ / 8 buổi · 7.700.000đ / 12 buổi mỗi tháng' },
  { title: 'Giao Tiếp Tiếng Anh Cơ Bản', subtitle: 'Người mất gốc hoặc mới bắt đầu', description: 'Phát âm, hội thoại thực tế hàng ngày, tự tin giao tiếp với người nước ngoài. Không cần nền tảng trước.', imageUrl: '/img/courses/giao-tiep.jpg', placeholder: '💬', level: 'Giao tiếp', levelColor: 'blue', duration: '3 tháng', classSize: 'Nhóm nhỏ ≤ 10', price: '990.000đ / tháng' },
  { title: 'Tiếng Anh Giao Tiếp Văn Phòng', subtitle: 'Người đi làm, dân văn phòng', description: 'Email chuyên nghiệp, meeting, thuyết trình, đàm phán bằng tiếng Anh. Từ vựng Business English thực chiến.', imageUrl: '/img/courses/van-phong.jpg', placeholder: '💼', level: 'Business', levelColor: 'green', duration: '2–3 tháng', classSize: 'Nhóm hoặc 1–1', price: 'Liên hệ tư vấn' },
];

// null while loading, then the API list or the fallback
export function useCourses(fallback) {
  const [list, setList] = useState(null);
  useEffect(() => {
    let alive = true;
    fetch(api() + '/courses')
      .then((r) => r.json())
      .then((d) => (d.success && d.courses?.length ? d.courses : fallback))
      .catch(() => fallback)
      .then((l) => { if (alive) setList(l); });
    return () => { alive = false; };
  }, [fallback]);
  return list;
}
