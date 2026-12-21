const mongoose = require('mongoose');

const TuitionFeeSchema = new mongoose.Schema({
  studentId:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  // The class this fee is for (2026-12-21: a student in 2 classes pays each
  // class separately). null = not tied to a class — fees from before the
  // field, or a student with no class; such a fee still counts for any of
  // the student's classes (tuitionService.feeCoversClass). The startup
  // migration (utils/tuitionFeeClassMigration.js) fills it in on old fees
  // whenever only one class fits.
  classId:     { type: mongoose.Schema.Types.ObjectId, ref: 'ClassGroup', default: null },
  feeType:     { type: String, enum: ['monthly', 'course'], required: true },
  // monthly
  month:       { type: Number, min: 1, max: 12 },
  year:        { type: Number },
  // course
  courseName:  { type: String, default: '' },
  // amount, in VND — integer, no decimal subunits
  amount:      { type: Number, required: true, default: 0 },
  // admin marks paid
  isPaid:      { type: Boolean, default: false },
  paidDate:    { type: Date },
  // Reads as "we notified the student" but means the OPPOSITE: true once the
  // STUDENT presses "Tôi đã chuyển khoản" (self-reporting a transfer) to
  // notify the ADMIN — a distinct, unverified signal from isPaid (which only
  // an admin can set, after actually confirming the money arrived). Flagged
  // as a naming trap in the 2026-07-25 admin panel audit (docs/
  // ADMIN_PANEL_AUDIT.md #1/#8) — not renamed here since it's a live
  // production field on real fee records; this comment is the fix.
  studentNotified:   { type: Boolean, default: false },
  studentNotifiedAt: { type: Date },
  // notes
  note:        { type: String, default: '' },
  createdBy:   { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

// Unique compound index — prevents duplicate monthly fees per student per
// class (one per class since 2026-12-21; the old per-student index
// studentId_1_feeType_1_month_1_year_1 is dropped at startup by
// utils/tuitionFeeClassMigration.js). partialFilterExpression scopes this to feeType:'monthly' only, so course fees
// (which always share studentId/feeType, only month/year differ as undefined)
// never collide with each other. `sparse` doesn't achieve this: it only skips a
// document when ALL indexed fields are missing, and studentId/feeType never are.
TuitionFeeSchema.index(
  { studentId: 1, classId: 1, feeType: 1, month: 1, year: 1 },
  { unique: true, partialFilterExpression: { feeType: 'monthly' }, name: 'uniq_monthly_per_class' }
);

// Serves the auto-reminder cron's `find({month,year,isPaid:false})` — that
// query doesn't start with studentId, so it can't use the index above.
TuitionFeeSchema.index({ month: 1, year: 1, isPaid: 1 });

// "My fees" / "my unpaid fees" (getMyFees, getMySummary — the latter rides the
// nav summary on every student page load). The unique index above is partial
// (monthly only), so these studentId queries couldn't use it and scanned the
// whole collection.
TuitionFeeSchema.index({ studentId: 1, isPaid: 1 });
// Admin sidebar badge: distinct('studentId', { isPaid: false }) every 60s.
TuitionFeeSchema.index({ isPaid: 1, studentId: 1 });

module.exports = mongoose.model('TuitionFee', TuitionFeeSchema);
