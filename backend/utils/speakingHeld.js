'use strict';

// A SpeakingAttempt whose AI grade is HELD for the teacher
// (SpeakingAttempt.awaitingTeacher — the Mindset exam Speaking part,
// 2026-12-21): the AI grades it as usual, but the student sees no band and
// no AI feedback until a teacher confirms it (teacherReviewService
// .submitReview sets teacherReview.reviewedAt). Same idea as
// WT1Submission.awaitingTeacher / wt1Service.heldForTeacher.
//
//   isHeld(a)       still waiting on the teacher?
//   HELD            Mongo match for those rows
//   NOT_HELD        Mongo match for every other row — add it to any
//                   student-facing query that reads aiFeedback bands
//   studentView(a)  the row as the student may see it (AI grade stripped
//                   while held, `heldForTeacher: true`)

const HELD = { awaitingTeacher: true, 'teacherReview.reviewedAt': null };
const NOT_HELD = { $nor: [HELD] };

function isHeld(a) {
  return !!(a && a.awaitingTeacher && !(a.teacherReview && a.teacherReview.reviewedAt));
}

function studentView(a) {
  if (!isHeld(a)) return a;
  const { aiFeedback, ...rest } = a;
  return {
    ...rest,
    // only "nothing was said" survives (the card shows the right note)
    aiFeedback: aiFeedback && aiFeedback.noGenuineAnswer ? { noGenuineAnswer: true } : undefined,
    heldForTeacher: true,
  };
}

module.exports = { HELD, NOT_HELD, isHeld, studentView };
