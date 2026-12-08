'use strict';

const mongoose = require('mongoose');
const guardAgainstMassDelete = require('../utils/guardAgainstMassDelete');
const { CATEGORIES, DAYS } = require('../constants/roadmap');

// 🗺️ Lộ trình của tôi — one doc per student: the weekly timetable they built
// (suggested by services/roadmapService.js from their goal + weak spots,
// then edited by hand) and this week's one-off changes ("dời sang thứ 5",
// "bỏ tuần này", "đánh dấu xong"). Whether a block was DONE is mostly worked
// out live from the practice history (roadmapService.activityByDay) — only a
// student's own manual tick is stored here.
//
// A plan the student made is progress, not practice history: kept out of the
// 3-month TTL sweep on purpose (data-retention rule), like
// ExamTimetableProgress. Old week changes are trimmed to LIMITS.keepWeeks.
const BlockSchema = new mongoose.Schema({
  id:       { type: String, required: true },          // stable client-visible id
  day:      { type: String, enum: DAYS, required: true },
  category: { type: String, enum: CATEGORIES, required: true },
  minutes:  { type: Number, required: true, min: 5, max: 240 },
  track:    { type: String, default: null },           // constants/roadmap TRACKS key; null = category default
  note:     { type: String, default: '', trim: true, maxlength: 80 },
}, { _id: false });

const ChangeSchema = new mongoose.Schema({
  blockId: { type: String, required: true },
  moveTo:  { type: String, enum: [...DAYS, null], default: null }, // this week only
  removed: { type: Boolean, default: false },                       // skipped this week
  done:    { type: Boolean, default: null },                        // manual tick (null = automatic)
}, { _id: false });

const WeekSchema = new mongoose.Schema({
  weekStart: { type: String, required: true },         // Monday, YYYY-MM-DD (VN)
  changes:   { type: [ChangeSchema], default: [] },
}, { _id: false });

const weightFields = Object.fromEntries(CATEGORIES.map((c) => [c, { type: Number, min: 0, max: 100, default: null }]));
const trackFields = Object.fromEntries(CATEGORIES.map((c) => [c, { type: String, default: null }]));

const StudyRoadmapSchema = new mongoose.Schema({
  userId:    { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  // 0–100 per category; null = "tự động" (the suggestion's own priority)
  weights:   { type: weightFields, default: () => ({}) },
  // default track per category (a block may still pick another one)
  tracks:    { type: trackFields, default: () => ({}) },
  blocks:    { type: [BlockSchema], default: [] },
  weeks:     { type: [WeekSchema], default: [] },
  setupDone: { type: Boolean, default: false },
  // set when the saved timetable was started from the class's "lộ trình
  // mẫu" (ClassGroup.roadmapTemplate): the page offers that template again
  // only once the teacher changes it after appliedAt
  fromTemplate: {
    type: new mongoose.Schema({
      classId:   { type: mongoose.Schema.Types.ObjectId, ref: 'ClassGroup', default: null },
      appliedAt: { type: Date, default: null },
    }, { _id: false }),
    default: null,
  },
}, { timestamps: true });

StudyRoadmapSchema.plugin(guardAgainstMassDelete);

module.exports = mongoose.model('StudyRoadmap', StudyRoadmapSchema);
