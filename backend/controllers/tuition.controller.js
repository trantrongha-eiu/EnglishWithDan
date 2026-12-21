'use strict';

// Deliberately NOT using catchAsync here: catchAsync responds with the raw
// err.message, but every handler in the original routes/tuition.js caught
// errors manually and always responded with the generic 'Lỗi server' —
// switching to catchAsync would change the client-visible error message on
// every failure in this file. `guard()` below preserves that exact shape
// while still removing the repeated try/catch boilerplate.
const mongoose = require('mongoose');
const tuitionService = require('../services/tuitionService');
const User = require('../models/User');

function guard(logTag, handler) {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (e) {
      console.error(`[Tuition] ${logTag}`, e);
      res.status(500).json({ success: false, message: 'Lỗi server' });
    }
  };
}

exports.getSettings = guard('error:', async (req, res) => {
  const settings = await tuitionService.getSettings();
  res.json({ success: true, settings });
});

exports.updateSettings = guard('error:', async (req, res) => {
  const settings = await tuitionService.updateSettings(req.body);
  res.json({ success: true, settings });
});

exports.uploadQr = guard('error:', async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: 'Chưa có file' });
  const qrImageUrl = await tuitionService.uploadQr(req.file);
  res.json({ success: true, qrImageUrl });
});

exports.deleteQr = guard('error:', async (req, res) => {
  await tuitionService.deleteQr();
  res.json({ success: true });
});

exports.listFees = guard('error:', async (req, res) => {
  const { fees, total, stats } = await tuitionService.listFees(req.query);
  res.json({ success: true, fees, total, stats });
});

exports.getSummary = guard('error:', async (req, res) => {
  const { summary, courseSummary } = await tuitionService.getSummary(req.query.year);
  res.json({ success: true, summary, courseSummary });
});

exports.getUnpaidByStudent = guard('error:', async (req, res) => {
  const unpaidByStudent = await tuitionService.getUnpaidByStudent();
  res.json({ success: true, unpaidByStudent });
});

exports.getAdminSummary = guard('error:', async (req, res) => {
  const unpaidStudentCount = await tuitionService.getAdminSummary();
  res.json({ success: true, unpaidStudentCount });
});

exports.listStudents = guard('error:', async (req, res) => {
  const students = await tuitionService.listStudents();
  res.json({ success: true, students });
});

exports.getClassStudentsMissingTuition = guard('error:', async (req, res) => {
  const students = await tuitionService.getClassStudentsMissingTuition();
  res.json({ success: true, students });
});

// Mounted under /api/classes/:classId behind staffOnly + loadOwnedClass, so a
// teacher only ever sees the students of their own class.
exports.getClassTuition = guard('class tuition error:', async (req, res) => {
  const { period, students } = await tuitionService.getClassTuition(req.classGroup, req.query);
  res.json({ success: true, period, students });
});

// The fee form's "Lớp" choices for one student
exports.listStudentClasses = guard('student classes error:', async (req, res) => {
  const classes = await tuitionService.listStudentClasses(req.params.id);
  res.json({ success: true, classes });
});

exports.createFee = guard('POST / error:', async (req, res) => {
  const { studentId, feeType, month, year, courseName, amount, note, monthCount } = req.body;
  if (!studentId || !feeType || amount === undefined) {
    return res.status(400).json({ success: false, message: 'Thiếu thông tin bắt buộc' });
  }
  const fieldErr = tuitionService.feeFieldErrors({ feeType, month, year, courseName, amount });
  if (fieldErr) return res.status(400).json({ success: false, message: fieldErr });
  // A fee for a deleted / mistyped account was saved against nobody.
  if (!mongoose.isValidObjectId(studentId) || !(await User.exists({ _id: studentId }))) {
    return res.status(400).json({ success: false, message: 'Không tìm thấy học viên' });
  }
  // Học phí theo lớp: the class the money is for (auto when the student
  // studies in exactly one class; several → the form must say which)
  let classId;
  try {
    classId = await tuitionService.resolveFeeClass(studentId, req.body.classId);
  } catch (e) {
    if (e.status === 400) return res.status(400).json({ success: false, message: e.message });
    throw e;
  }
  if (feeType === 'monthly' && Number(monthCount) > 1) {
    const { fees, skipped } = await tuitionService.createMonthlyFees({ studentId, classId, month, year, monthCount, amount, note, createdBy: req.user._id });
    if (!fees.length) return res.status(400).json({ success: false, message: 'Tất cả các tháng này đã có học phí cho học viên này ở lớp này' });
    return res.status(201).json({ success: true, fees, skipped });
  }
  try {
    const fee = await tuitionService.createFee({ studentId, classId, feeType, month, year, courseName, amount, note, createdBy: req.user._id });
    res.status(201).json({ success: true, fee });
  } catch (e) {
    if (e.code === 11000) return res.status(400).json({ success: false, message: 'Học phí tháng này đã tồn tại cho học viên này ở lớp này' });
    throw e;
  }
});

exports.updateFee = guard('error:', async (req, res) => {
  let fee;
  try {
    fee = await tuitionService.updateFee(req.params.id, req.body, req.user);
  } catch (e) {
    if (e.status === 400) return res.status(400).json({ success: false, message: e.message });
    // Moved onto a month this student already has a fee for.
    if (e.code === 11000) return res.status(400).json({ success: false, message: 'Học viên này đã có học phí tháng đó ở lớp này' });
    throw e;
  }
  if (!fee) return res.status(404).json({ success: false, message: 'Không tìm thấy' });
  res.json({ success: true, fee });
});

exports.deleteFee = guard('error:', async (req, res) => {
  await tuitionService.deleteFee(req.params.id);
  res.json({ success: true });
});

exports.sendReminder = guard('error:', async (req, res) => {
  const sent = await tuitionService.sendReminder(req.params.id, req.body.customMessage, req.user);
  if (!sent) return res.status(404).json({ success: false, message: 'Không tìm thấy' });
  if (sent === 'paid') return res.status(400).json({ success: false, message: 'Khoản học phí này đã thu — không cần nhắc' });
  res.json({ success: true, message: 'Đã gửi nhắc nhở' });
});

exports.sendBulkReminders = guard('error:', async (req, res) => {
  const { month, year, customMessage } = req.body;
  if (!month || !year || isNaN(Number(month)) || isNaN(Number(year))) {
    return res.status(400).json({ success: false, message: 'Thiếu hoặc sai tháng/năm' });
  }
  const sent = await tuitionService.sendBulkReminders({ month, year, customMessage }, req.user);
  res.json({ success: true, sent });
});

exports.getMySummary = guard('error:', async (req, res) => {
  const summary = await tuitionService.getMySummary(req.user._id);
  res.json({ success: true, ...summary });
});

exports.getMyFees = guard('error:', async (req, res) => {
  const { fees, settings } = await tuitionService.getMyFees(req.user._id);
  res.json({ success: true, fees, settings });
});

exports.notifyPayment = guard('error:', async (req, res) => {
  const result = await tuitionService.notifyPayment(req.params.id, req.user);
  if (result.status === 'not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy' });
  if (result.status === 'already_paid') return res.json({ success: true, message: 'Học phí đã được xác nhận' });
  if (result.status === 'already_notified') return res.json({ success: true, message: 'Bạn đã báo chuyển khoản rồi — admin sẽ xác nhận sớm nhất!' });
  res.json({ success: true, message: 'Đã gửi thông báo đến admin' });
});
