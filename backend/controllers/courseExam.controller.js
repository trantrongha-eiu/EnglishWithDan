'use strict';

// /api/wt1/exam/:code/… — Mindset midterm / final tests (courseExamService).
const svc = require('../services/courseExamService');

const codeOf = (v) => (typeof v === 'string' ? v.trim().slice(0, 80) : '');
// teachers / admins try the test without the access code
const isStaff = (req) => ['teacher', 'admin'].includes(req.user && req.user.role);

function fail(res, err, where) {
  if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message, code: err.code });
  console.error(`[CourseExam] ${where}:`, err.message);
  return res.status(500).json({ success: false, message: 'Lỗi server' });
}

exports.info = async (req, res) => {
  try { res.json({ success: true, ...(await svc.info(req.user._id, codeOf(req.params.code), { staff: isStaff(req) })) }); } catch (err) { fail(res, err, 'info'); }
};

exports.start = async (req, res) => {
  try { res.json({ success: true, ...(await svc.start(req.user._id, codeOf(req.params.code), {
      accessCode: typeof (req.body || {}).accessCode === 'string' ? req.body.accessCode.slice(0, 40) : '',
      staff: isStaff(req),
    })) }); } catch (err) { fail(res, err, 'start'); }
};

exports.save = async (req, res) => {
  const b = req.body || {};
  try {
    res.json({ success: true, ...(await svc.save(req.user._id, codeOf(req.params.code), { sessionId: b.sessionId, answers: b.answers, plays: b.plays })) });
  } catch (err) { fail(res, err, 'save'); }
};

exports.submit = async (req, res) => {
  const b = req.body || {};
  try {
    res.json({ success: true, ...(await svc.submit(req.user._id, codeOf(req.params.code), {
      sessionId: b.sessionId, answers: b.answers, plays: b.plays, auto: !!b.auto,
    })) });
  } catch (err) { fail(res, err, 'submit'); }
};

exports.result = async (req, res) => {
  try {
    res.json({ success: true, ...(await svc.result(req.user._id, codeOf(req.params.code), req.params.sessionId)) });
  } catch (err) { fail(res, err, 'result'); }
};

// 🎤 GET /api/wt1/exam-speaking/history — the student's own tries, every exam
exports.speakingHistory = async (req, res) => {
  try {
    res.json({ success: true, attempts: await require('../services/courseExamSpeakingService').myHistory(req.user._id, { limit: req.query.limit }) });
  } catch (err) { fail(res, err, 'speakingHistory'); }
};

// 🎤 GET /api/wt1/exam/:code/speaking — the Speaking part's questions (no code needed)
exports.speaking = async (req, res) => {
  try {
    res.json({ success: true, ...(await require('../services/courseExamSpeakingService').queue(codeOf(req.params.code))) });
  } catch (err) { fail(res, err, 'speaking'); }
};
