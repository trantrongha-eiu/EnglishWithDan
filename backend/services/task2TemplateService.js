'use strict';

const Task2TemplateAttempt = require('../models/Task2TemplateAttempt');
const { awardPracticeFlames, drillBonusForAccuracy } = require('./streakBonusService');

const ATTEMPT_MODES = Task2TemplateAttempt.schema.path('mode').enumValues;

async function saveAttempt({ userId, templateType, templateName, totalItems, correctItems, mode, isExam, timeTakenSec, level }) {
  // Whole counts, right ≤ total: a run sent as 12/10 was kept as 120% and
  // shown that way on the homework tick.
  const total = Math.max(0, Math.round(Number(totalItems) || 0));
  const correct = Math.min(total, Math.max(0, Math.round(Number(correctItems) || 0)));
  const secs = Number(timeTakenSec);
  await Task2TemplateAttempt.create({
    userId, templateType: String(templateType).slice(0, 40), templateName: String(templateName == null ? '' : templateName).slice(0, 200),
    totalItems: total,
    correctItems: correct,
    mode: ATTEMPT_MODES.includes(mode) ? mode : 'cloze',
    isExam: !!isExam,
    timeTakenSec: timeTakenSec != null && Number.isFinite(secs) && secs >= 0 ? Math.round(secs) : undefined,
    level: level === 'band6' ? 'band6' : 'band7',
  });
  // >=70% +1 🔥, >=90% +2 🔥 for a run of at least 5 items.
  await awardPracticeFlames(userId, `task2-template:${templateType}:${templateName}:${mode || 'cloze'}`,
    total >= 5 ? drillBonusForAccuracy(correct / total) : 0);
}

async function getHistory(userId, limit) {
  return Task2TemplateAttempt.find({ userId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .select('templateType templateName totalItems correctItems mode isExam timeTakenSec level createdAt')
    .lean();
}

// ── Admin: list attempts across all students (optionally filtered) ──────
async function listAttemptsForAdmin({ limit = 100, skip = 0, mode, isExam, templateType } = {}) {
  const filter = {};
  if (mode) filter.mode = mode;
  if (isExam !== undefined) filter.isExam = isExam === 'true' || isExam === true;
  if (templateType) filter.templateType = templateType;

  const [attempts, total] = await Promise.all([
    Task2TemplateAttempt.find(filter)
      .populate('userId', 'username firstName lastName email')
      .sort({ createdAt: -1 })
      .skip(+skip).limit(+limit)
      .lean(),
    Task2TemplateAttempt.countDocuments(filter),
  ]);
  return { attempts, total };
}

module.exports = { saveAttempt, getHistory, listAttemptsForAdmin, ATTEMPT_MODES };
