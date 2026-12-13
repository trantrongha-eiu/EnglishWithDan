'use strict';

const task2PracticeService = require('../services/task2PracticeService');

exports.listTemplates = async (req, res) => {
  try {
    const templates = await task2PracticeService.listTemplates(req.query.level);
    res.json({ success: true, templates });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.listTypeGuides = async (_req, res) => {
  try {
    const guides = await task2PracticeService.listTypeGuides();
    res.json({ success: true, guides });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.listWeeks = async (req, res) => {
  try {
    const weeks = await task2PracticeService.listWeeks();
    res.json({ success: true, weeks });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.listTopicsForWeek = async (req, res) => {
  try {
    const topics = await task2PracticeService.listTopicsForWeek(parseInt(req.params.week));
    res.json({ success: true, topics });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getTopicQuestions = async (req, res) => {
  try {
    const { level = 'all' } = req.query;
    const result = await task2PracticeService.getTopicQuestions(req.params.topicId, level);
    if (!result) return res.status(404).json({ success: false, message: 'Không tìm thấy topic' });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getTopicSample = async (req, res) => {
  try {
    const r = await task2PracticeService.getTopicSample(req.params.topicId);
    if (r.status === 'not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy topic' });
    res.json({ success: true, sample: r.sample });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getVocabulary = async (req, res) => {
  try {
    const result = await task2PracticeService.getVocabulary(req.params.topicId);
    if (!result) return res.status(404).json({ success: false, message: 'Không tìm thấy topic' });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.checkAnswer = async (req, res) => {
  const { topicId, questionId, userAnswer } = req.body || {};
  // MC answers come as an index (number); anything else must be text.
  if (!topicId || !questionId || !['string', 'number'].includes(typeof userAnswer))
    return res.status(400).json({ success: false, message: 'Thiếu thông tin' });

  try {
    const result = await task2PracticeService.checkAnswer(String(topicId), String(questionId), String(userAnswer), { skipAI: !!req.skipAIGrading });
    if (result.status === 'topic_not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy topic' });
    if (result.status === 'question_not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy câu hỏi' });
    res.json({
      success: true, isCorrect: result.isCorrect, score: result.score, feedbackVi: result.feedbackVi,
      modelAnswer: result.modelAnswer, explanationVi: result.explanationVi, explanationEn: result.explanationEn,
      aiGraded: result.aiGraded
    });
  } catch (err) {
    console.error('[Task2] check error:', err.message);
    res.status(500).json({ success: false, message: 'Lỗi chấm bài' });
  }
};

exports.getExam = async (req, res) => {
  try {
    const { week = 'all', level = 'all', count = 10 } = req.query;
    const { questions, total } = await task2PracticeService.getExam({ week, level, count });
    res.json({ success: true, questions, total });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.submitExam = async (req, res) => {
  const { answers } = req.body;
  if (!Array.isArray(answers) || !answers.length)
    return res.status(400).json({ success: false, message: 'Không có câu trả lời' });

  try {
    const result = await task2PracticeService.submitExam(answers);
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[Task2] exam/submit error:', err);
    res.status(500).json({ success: false, message: 'Lỗi chấm bài' });
  }
};

exports.saveAttempt = async (req, res) => {
  try {
    const qa = (req.body || {}).questionsAttempted;
    if (qa !== undefined && !Array.isArray(qa)) {
      return res.status(400).json({ success: false, message: 'questionsAttempted phải là một mảng' });
    }
    const attempt = await task2PracticeService.saveAttempt(req.user._id, req.body);
    res.json({ success: true, attempt });
  } catch (err) {
    console.error('[Task2] save-attempt error:', err);
    res.status(500).json({ success: false, message: 'Lỗi lưu kết quả' });
  }
};

exports.getHistory = async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 100, 500);
    const attempts = await task2PracticeService.getHistory(req.user._id, limit);
    res.json({ success: true, attempts });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getAttemptDetail = async (req, res) => {
  try {
    const attempt = await task2PracticeService.getAttemptDetail(req.user._id, req.params.attemptId);
    if (!attempt) return res.status(404).json({ success: false, message: 'Không tìm thấy lượt làm' });
    res.json({ success: true, attempt });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getProgress = async (req, res) => {
  try {
    const stats = await task2PracticeService.getProgress(req.user._id);
    res.json({ success: true, stats });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getWrongQuestions = async (req, res) => {
  try {
    const wrongIds = await task2PracticeService.getWrongQuestions(req.user._id, req.params.topicId);
    res.json({ success: true, wrongIds });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getTopicStats = async (req, res) => {
  try {
    const stats = await task2PracticeService.getTopicPracticeStats(req.user._id, req.params.topicId);
    res.json({ success: true, stats });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.saveDraft = async (req, res) => {
  try {
    // Validated before this ever reaches saveDraft() (audit finding
    // BUG-026). Two distinct failure modes, not just one:
    //  1) sessionAttempts/questionIds/questionStatus not being real arrays
    //     used to hit a raw Mongoose CastError deep in findOneAndUpdate,
    //     surfacing as a generic 500.
    //  2) WORSE (historical): a missing/malformed topicId used to reach an
    //     unscoped Task2Draft.deleteMany({userId, topicId:{$ne:topicId}}) —
    //     with topicId undefined the $ne matched everything and wiped every
    //     one of the student's drafts before the request still 500'd.
    //     saveDraft() no longer does that cross-topic delete at all (drafts
    //     are now capped, not mutually exclusive), but a real non-empty
    //     topicId is still required up front.
    const { topicId, questionIds, sessionAttempts, questionStatus } = req.body;
    if (typeof topicId !== 'string' || !topicId.trim()) {
      return res.status(400).json({ success: false, message: 'Thiếu topicId' });
    }
    for (const [field, value] of [['questionIds', questionIds], ['sessionAttempts', sessionAttempts], ['questionStatus', questionStatus]]) {
      if (value !== undefined && !Array.isArray(value)) {
        return res.status(400).json({ success: false, message: `${field} phải là một mảng` });
      }
    }
    await task2PracticeService.saveDraft(req.user._id, req.body);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi lưu tiến độ' });
  }
};

exports.getDraft = async (req, res) => {
  try {
    const draft = await task2PracticeService.getDraft(req.user._id, req.params.topicId);
    res.json({ success: true, draft: draft || null });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.deleteDraft = async (req, res) => {
  try {
    await task2PracticeService.deleteDraft(req.user._id, req.params.topicId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.listDrafts = async (req, res) => {
  try {
    const drafts = await task2PracticeService.listDrafts(req.user._id);
    res.json({ success: true, drafts });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── Lessons (one Buổi per topic) ─────────────────────────────────────────
exports.listSessions = async (req, res) => {
  try {
    const sessions = await task2PracticeService.listSessions();
    res.json({ success: true, sessions });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getLessonWork = async (req, res) => {
  try {
    const result = await task2PracticeService.getLessonWork(req.user._id, req.params.topicId);
    if (!result) return res.status(404).json({ success: false, message: 'Không tìm thấy buổi học' });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.saveLessonWork = async (req, res) => {
  try {
    const { brainstorm, sections } = req.body || {};
    if (brainstorm !== undefined && !Array.isArray(brainstorm)) {
      return res.status(400).json({ success: false, message: 'brainstorm phải là một mảng' });
    }
    if (sections !== undefined && (typeof sections !== 'object' || sections === null || Array.isArray(sections))) {
      return res.status(400).json({ success: false, message: 'sections không hợp lệ' });
    }
    const work = await task2PracticeService.saveLessonWork(req.user._id, req.params.topicId, req.body || {});
    if (!work) return res.status(404).json({ success: false, message: 'Không tìm thấy buổi học' });
    res.json({ success: true, work });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi lưu bài' });
  }
};

exports.syncVocabProgress = async (req, res) => {
  try {
    const items = (req.body || {}).items;
    if (items !== undefined && !Array.isArray(items)) {
      return res.status(400).json({ success: false, message: 'items phải là một mảng' });
    }
    const progress = await task2PracticeService.syncVocabProgress(req.user._id, items || []);
    res.json({ success: true, progress });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.listLessonProgress = async (req, res) => {
  try {
    const progress = await task2PracticeService.listLessonProgress(req.user._id);
    res.json({ success: true, progress });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};
