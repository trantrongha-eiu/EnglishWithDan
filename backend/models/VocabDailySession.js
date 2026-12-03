const mongoose = require('mongoose');

// One daily vocab session of one student on one level book
// (services/vocabDailyService.js). Steps: ① last session's mistakes +
// golden-time reviews → ② learn the new words → ③ test them → ④ redo every
// miss until right. Questions are built and graded HERE on the server:
// the client only ever sends which option it picked / what it typed.
//
// `counted` sessions are the ones of the student's band book that make up
// the daily requirement (sessionNumber 1..sessionsPerDay, one of each per
// VN day — unique index); extra sessions (other books, or past the
// requirement) have counted=false, sessionNumber 0.
//
// Kept 3 months like every practice history (data-retention policy); the
// words' levels live on VocabBook and stay.
const QuestionSchema = new mongoose.Schema({
  wordId:    { type: mongoose.Schema.Types.ObjectId, required: true },
  // review = a mistake carried from the last session, due = golden-time
  // review, test = a new word of this session, retry = redo of a miss
  phase:     { type: String, enum: ['review', 'due', 'test', 'retry'], required: true },
  // meaning: word → pick the Vietnamese meaning; word: meaning → pick the
  // English word; listen: hear the word → pick the meaning; type: meaning →
  // type the word
  kind:      { type: String, enum: ['meaning', 'word', 'listen', 'type'], required: true },
  options:   [{ type: String }],
  answerIdx: { type: Number, default: null },
  given:     { type: String, default: null },
  correct:   { type: Boolean, default: null },
  levelFrom: { type: Number, default: null },
  levelTo:   { type: Number, default: null },
  answeredAt:{ type: Date, default: null },
}, { _id: true });

const VocabDailySessionSchema = new mongoose.Schema({
  userId:        { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  bookId:        { type: mongoose.Schema.Types.ObjectId, ref: 'VocabBook', required: true },
  levelKey:      { type: String, required: true },          // ielts4 | ielts6 | ielts7
  studyDate:     { type: String, required: true },          // YYYY-MM-DD, Vietnam time
  counted:       { type: Boolean, default: false },
  sessionNumber: { type: Number, default: 0 },
  status:        { type: String, enum: ['active', 'completed', 'abandoned'], default: 'active' },
  reviewWordIds: [{ type: mongoose.Schema.Types.ObjectId }], // last session's mistakes
  dueWordIds:    [{ type: mongoose.Schema.Types.ObjectId }], // golden time
  newWordIds:    [{ type: mongoose.Schema.Types.ObjectId }],
  seenIds:       [{ type: mongoose.Schema.Types.ObjectId }], // new words opened in step ②
  questions:     [QuestionSchema],
  // set on completion: the words the NEXT session must review first —
  // every word missed here (even if redone right) + carried ones still wrong
  carryWordIds:  [{ type: mongoose.Schema.Types.ObjectId }],
  correctCount:  { type: Number, default: 0 },   // first answers only
  wrongCount:    { type: Number, default: 0 },
  startedAt:     { type: Date, default: Date.now },
  completedAt:   { type: Date, default: null },
}, { timestamps: true });

VocabDailySessionSchema.index({ userId: 1, studyDate: 1 });
VocabDailySessionSchema.index({ userId: 1, levelKey: 1, createdAt: -1 });
// a day's counted session N exists once — two tabs can't both become "phiên 1"
VocabDailySessionSchema.index(
  { userId: 1, levelKey: 1, studyDate: 1, sessionNumber: 1 },
  { unique: true, partialFilterExpression: { counted: true } }
);
VocabDailySessionSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 });

module.exports = mongoose.model('VocabDailySession', VocabDailySessionSchema);
