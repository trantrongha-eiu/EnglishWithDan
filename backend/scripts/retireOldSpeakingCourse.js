// scripts/retireOldSpeakingCourse.js
// Remove the content of the first Speaking course (IELTS-SPEAKING, SPK-P…
// lessons), replaced by SPEAKING-1|2|3 on 2026-12-29.
//
//   node scripts/retireOldSpeakingCourse.js                         # report only
//   node scripts/retireOldSpeakingCourse.js --apply --backup=<file> # back up, then remove
//
// Student data (WT1Submission / WT1Progress) is never touched. An exercise a
// student has submitted stays as an unpublished doc (so does its lesson), and
// their module and course stay too: history and the teacher review read their titles and answers.
// Run it again after those submissions expire (90 days) to drop the rest.
'use strict';

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const mongoose = require('mongoose');
const WT1Course = require('../models/WT1Course');
const WT1Module = require('../models/WT1Module');
const WT1Lesson = require('../models/WT1Lesson');
const WT1Exercise = require('../models/WT1Exercise');
const WT1Submission = require('../models/WT1Submission');
const Assignment = require('../models/Assignment');

const COURSE = 'IELTS-SPEAKING';

async function main() {
  const apply = process.argv.includes('--apply');
  const backup = (process.argv.find((a) => a.startsWith('--backup=')) || '').slice(9);
  if (apply && !backup) throw new Error('--apply cần --backup=<file>');
  await mongoose.connect(process.env.MONGO_URI);

  const course = await WT1Course.findOne({ code: COURSE }).lean();
  const modules = await WT1Module.find({ courseCode: COURSE }).lean();
  const lessons = await WT1Lesson.find({ moduleCode: { $in: modules.map((m) => m.code) } }).lean();
  const exercises = await WT1Exercise.find({ lessonCode: { $in: lessons.map((l) => l.code) } }).lean();
  const used = new Set(await WT1Submission.distinct('exerciseCode', { exerciseCode: { $in: exercises.map((e) => e.code) } }));
  const keepEx = exercises.filter((e) => used.has(e.code));
  const keepLes = new Set(keepEx.map((e) => e.lessonCode));
  const keepMod = new Set(lessons.filter((l) => keepLes.has(l.code)).map((l) => l.moduleCode));
  console.log(`Khóa cũ: ${course ? 1 : 0} khóa, ${modules.length} module, ${lessons.length} buổi, ${exercises.length} bài`);
  console.log(`Học sinh đã nộp ở ${keepEx.length} bài / ${keepLes.size} buổi → giữ lại dạng ẩn để xem lịch sử`);

  const hw = await Assignment.find({ status: 'active', 'resources.resourceType': 'speaking_course_lesson' })
    .select('title classId deadline resources').lean();
  const oldHw = hw.filter((a) => a.resources.some((r) => r.resourceType === 'speaking_course_lesson' && !/^SP[123]-/.test(r.resourceCode || '')));
  console.log(`Bài tập đang mở có buổi của khóa cũ: ${oldHw.length}`);
  oldHw.forEach((a) => console.log(`  - ${a.title} · hạn ${a.deadline ? a.deadline.toISOString().slice(0, 10) : 'không'} · ${a.resources.filter((r) => r.resourceType === 'speaking_course_lesson').map((r) => r.resourceCode).join(', ')}`));

  if (apply) {
    fs.writeFileSync(backup, JSON.stringify({ course, modules, lessons, exercises }), { flag: 'wx' });
    console.log(`Đã sao lưu: ${backup}`);
    const ids = (list) => ({ _id: { $in: list.map((d) => d._id) } });
    const hide = { $set: { published: false } };
    const ex = await WT1Exercise.deleteMany(ids(exercises.filter((e) => !used.has(e.code))));
    const le = await WT1Lesson.deleteMany(ids(lessons.filter((l) => !keepLes.has(l.code))));
    const mo = await WT1Module.deleteMany(ids(modules.filter((m) => !keepMod.has(m.code))));
    await WT1Exercise.updateMany(ids(keepEx), hide);
    await WT1Lesson.updateMany(ids(lessons.filter((l) => keepLes.has(l.code))), hide);
    if (!keepEx.length) await WT1Course.deleteOne({ code: COURSE });
    console.log(`Đã xóa ${mo.deletedCount} module, ${le.deletedCount} buổi, ${ex.deletedCount} bài`);
  } else console.log('Chỉ xem — chưa thay đổi gì. Thêm --apply --backup=<file> để xóa.');
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
