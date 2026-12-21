'use strict';

// 2026-12-21 — tuition per class. Run once per startup, idempotent:
//  1. drop the old "one monthly fee per student per month" unique index
//     (studentId_1_feeType_1_month_1_year_1): left in place it would still
//     refuse a second class's fee for the same month; the new per-class
//     index (uniq_monthly_per_class) comes from the schema.
//  2. give every fee that has no classId field yet its class, when exactly
//     one of the student's enrollments fits the fee's period; otherwise
//     classId: null (still counts for any of the student's classes). Only
//     docs WITHOUT the field are read, so after the first run this is one
//     empty query.
const TuitionFee = require('../models/TuitionFee');
const ClassEnrollment = require('../models/ClassEnrollment');
const logger = require('./logger');

const OLD_INDEX = 'studentId_1_feeType_1_month_1_year_1';
// same 60-day slack as tuitionService's course-fee rule: fees are often
// entered before the student is put on the class roster
const SLACK_MS = 60 * 864e5;

// The moment a fee is "for": the 15th of its month (monthly), or when it was
// entered (course).
function feeMoment(f) {
  if (f.feeType === 'monthly' && f.month && f.year) return Date.UTC(f.year, f.month - 1, 15);
  return new Date(f.createdAt || 0).getTime();
}

// The class ids whose enrollment window holds that moment.
function classesFor(f, enrollments) {
  const t = feeMoment(f);
  const ids = new Set();
  for (const e of enrollments) {
    const from = new Date(e.enrolledAt || e.createdAt || 0).getTime() - SLACK_MS;
    const to = e.removedAt ? new Date(e.removedAt).getTime() : Infinity;
    if (t >= from && t <= to) ids.add(String(e.classId));
  }
  return [...ids];
}

async function dropOldIndex() {
  try {
    const idx = await TuitionFee.collection.indexes();
    if (idx.some((i) => i.name === OLD_INDEX)) {
      await TuitionFee.collection.dropIndex(OLD_INDEX);
      logger.startup('TuitionFee: dropped old per-student monthly unique index');
    }
  } catch (e) {
    // no collection yet (fresh DB) → nothing to drop
    if (e.codeName !== 'NamespaceNotFound') throw e;
  }
  await TuitionFee.createIndexes();
}

async function backfillClassIds() {
  const fees = await TuitionFee.find({ classId: { $exists: false } })
    .select('studentId feeType month year createdAt').lean();
  if (!fees.length) return { tagged: 0, untagged: 0 };
  const studentIds = [...new Set(fees.map((f) => String(f.studentId)))];
  const enrollments = await ClassEnrollment.find({ studentId: { $in: studentIds } })
    .select('studentId classId enrolledAt createdAt removedAt').lean();
  const byStudent = new Map();
  for (const e of enrollments) {
    const k = String(e.studentId);
    if (!byStudent.has(k)) byStudent.set(k, []);
    byStudent.get(k).push(e);
  }
  const ops = fees.map((f) => {
    const ids = classesFor(f, byStudent.get(String(f.studentId)) || []);
    return {
      updateOne: {
        filter: { _id: f._id, classId: { $exists: false } },
        update: { $set: { classId: ids.length === 1 ? ids[0] : null } },
      },
    };
  });
  const tagged = ops.filter((o) => o.updateOne.update.$set.classId).length;
  // ordered:false — one fee clashing with the new unique index (cannot
  // happen with the old one in place, but cheap to tolerate) must not stop
  // the rest
  await TuitionFee.bulkWrite(ops, { ordered: false });
  return { tagged, untagged: ops.length - tagged };
}

async function run() {
  await dropOldIndex();
  const r = await backfillClassIds();
  if (r.tagged || r.untagged) logger.startup(`TuitionFee classId backfill: ${r.tagged} tagged, ${r.untagged} left without class`);
  return r;
}

module.exports = { run, backfillClassIds, dropOldIndex, classesFor, OLD_INDEX };
