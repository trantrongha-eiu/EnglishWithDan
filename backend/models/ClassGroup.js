const mongoose = require('mongoose');
const { CATEGORIES, DAYS } = require('../constants/roadmap');

// Attendance policy for one class. Embedded (not a separate collection) —
// every read of a class already needs it, and it's edited only via the
// class's own PUT. Defaults encode the rules the owner asked for:
//   - "Vắng có phép hay không cũng tính là vắng" → excusedCountsAsAbsence: true
//   - "2 lần đi trễ = 1 buổi vắng"               → lateToAbsenceRatio: 2
//   - "Không hard-code 2 buổi" — warnThreshold is just the default, and the
//     fail limit (maxAbsencesAllowed) is a per-class number, not a constant.
const attendancePolicySchema = new mongoose.Schema({
  // Nghỉ (absence-equivalent) quá con số này → học viên bị chuyển "failed"
  // khi failOnExceed bật.
  maxAbsencesAllowed:     { type: Number, default: 3, min: 0 },
  // Nghỉ >= con số này → "warning" + banner cảnh báo khi học viên đăng nhập.
  // null/0 = một nửa maxAbsencesAllowed (xem utils/classPolicy.js).
  warnThreshold:          { type: Number, default: null, min: 0 },
  // Vắng có phép có tính vào giới hạn nghỉ không. Mặc định CÓ (theo yêu cầu).
  excusedCountsAsAbsence: { type: Boolean, default: true },
  // Mỗi lần "late" cộng 1/ratio vào absence-equivalent. 2 = 2 lần trễ ~ 1 buổi vắng.
  lateToAbsenceRatio:     { type: Number, default: 2, min: 1 },
  // Đến muộn quá số phút này thì tính "late" — chỉ để tham chiếu cho giáo viên,
  // hệ thống không tự suy ra trạng thái từ đây.
  lateThresholdMinutes:   { type: Number, default: 15, min: 0 },
  // Tự động chuyển "failed" khi vượt maxAbsencesAllowed.
  failOnExceed:           { type: Boolean, default: true },
  // Homework: số "buổi" (assignment) đã quá deadline mà học viên hoàn thành
  // < 100% — vượt con số này thì hiện cảnh báo homework + gửi 1 tin nhắn.
  // "4" chỉ là mặc định, không hard-code (xem assignmentService).
  homeworkMissThreshold: { type: Number, default: 4, min: 1 },
  // Ngưỡng đổi enrollment.status: cùng con số "bài tập đang quá hạn & chưa
  // đạt" ở trên, nhưng đây là ngưỡng làm đổi TRẠNG THÁI học viên (cảnh báo /
  // rớt khóa), tách khỏi homeworkMissThreshold (chỉ để nhắc nhở). Recomputed
  // sống mỗi lần refresh (xem classAttendanceService.refreshClass/
  // refreshEnrollment) — y hệt cách điểm danh tự "gỡ" rớt khóa khi sửa lại
  // bản ghi, nên giáo viên gia hạn/ẩn một bài tập cũng tự kéo học viên ra
  // khỏi cảnh báo/rớt khóa.
  homeworkWarnThreshold: { type: Number, default: 4, min: 1 },
  homeworkFailThreshold: { type: Number, default: 8, min: 1 },
  // Khoá bài mới: còn HƠN số này bài tập cũ (giao trước) đã quá hạn mà chưa
  // hoàn thành (bài còn hạn không tính) thì mọi bài mới hơn bị khoá cho tới khi học viên làm
  // bù bài cũ (xem assignmentService.applyHomeworkLocks).
  homeworkLockThreshold: { type: Number, default: 2, min: 0 },
}, { _id: false });

const ClassGroupSchema = new mongoose.Schema({
  name:       { type: String, required: true, trim: true, maxlength: 120 },
  // Optional link to the marketing Course catalog; courseName is the plain-text
  // fallback (same pattern as TuitionFee.courseName) so a class can name its
  // course without a catalog entry existing.
  courseId:   { type: mongoose.Schema.Types.ObjectId, ref: 'Course', default: null },
  courseName: { type: String, default: '', trim: true, maxlength: 160 },
  // Giáo viên phụ trách. Mọi thao tác trên lớp chỉ chính teacherId này (hoặc
  // admin) được phép — xem middleware loadOwnedClass trong controller.
  teacherId:  { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdBy:  { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

  startDate:       { type: Date },
  endDate:         { type: Date },
  durationMonths:  { type: Number, min: 0 },
  totalSessions:   { type: Number, min: 1 },
  sessionsPerWeek:  { type: Number, min: 0 },
  sessionsPerMonth: { type: Number, min: 0 },
  // Giờ vào học ("HH:mm", giờ Việt Nam). Tới giờ này mà buổi học hôm đó vẫn
  // chưa được điểm danh thì hệ thống tự điểm danh mọi học viên là có mặt
  // (services/classAutoAttendanceService.js) — giáo viên vẫn sửa lại được.
  // '' = chưa đặt → tự điểm danh lúc cuối ngày học.
  startTime: { type: String, default: '', match: /^(|([01]\d|2[0-3]):[0-5]\d)$/ },

  policy: { type: attendancePolicySchema, default: () => ({}) },

  // 📅 Học từ vựng bắt buộc: the level book (utils/levelVocabBooks.js) this
  // class's students must study in the daily session. '' = none, the class's
  // students aren't required (nor locked). Applies only while the class is
  // active and its endDate hasn't passed (vocabDailyService.classRequirement).
  vocabLevelKey: { type: String, enum: ['', 'ielts4', 'ielts6', 'ielts7'], default: '' },

  // 🗺️ Lộ trình mẫu của lớp: a weekly timetable the teacher drafts once for
  // the whole class. Students see it on /app/lo-trinh and may copy it into
  // their own roadmap (then edit freely) — it never overwrites a student's
  // plan by itself. Blocks follow StudyRoadmap's block shape, validated by
  // roadmapService.cleanBlocks. No blocks = no template.
  roadmapTemplate: {
    type: new mongoose.Schema({
      blocks: { type: [new mongoose.Schema({
        id:       { type: String, required: true },
        day:      { type: String, enum: DAYS, required: true },
        category: { type: String, enum: CATEGORIES, required: true },
        minutes:  { type: Number, required: true, min: 5, max: 240 },
        track:    { type: String, default: null },
        note:     { type: String, default: '', trim: true, maxlength: 80 },
      }, { _id: false })], default: [] },
      message:   { type: String, default: '', trim: true, maxlength: 300 },
      updatedAt: { type: Date, default: null },
      updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    }, { _id: false }),
    default: () => ({}),
  },

  status: { type: String, enum: ['active', 'archived'], default: 'active' },
}, { timestamps: true });

// GET /api/classes for a teacher filters { teacherId, status }.
ClassGroupSchema.index({ teacherId: 1, status: 1 });

module.exports = mongoose.model('ClassGroup', ClassGroupSchema);
