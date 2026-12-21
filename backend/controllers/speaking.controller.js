const mongoose = require('mongoose');
const speakingService = require('../services/speakingService');
const speakingGradeQueue = require('../services/speakingGradeQueueService');
const speakingRecording = require('../services/speakingRecordingService');
const courseExamSpeaking = require('../services/courseExamSpeakingService');
const catchAsync = require('../middleware/catchAsync');

// ── GET /api/speaking/topics ─────────────────────────────────
// `groups` is only non-empty for part 2/3 — see SPEAKING_GROUPS.
exports.getTopics = catchAsync(async (req, res) => {
  const { topics, groups } = await speakingService.listTopics(req.query.part);
  res.json({ success: true, topics, groups });
});

// ── GET /api/speaking/random ─────────────────────────────────
exports.getRandom = catchAsync(async (req, res) => {
  const { topic, part } = req.query;
  const question = await speakingService.getRandomQuestion({ topic, part });
  if (!question) return res.json({ success: false, message: 'Không có câu hỏi' });
  res.json({ success: true, question });
});

// ── GET /api/speaking/questions ──────────────────────────────
// ?questionId=<id> → single question (used by the full mock test's Speaking
// step, which assigned one specific Part 2 cue card at start).
exports.getQuestions = catchAsync(async (req, res) => {
  const { topic, part, group, questionId } = req.query;
  if (questionId) {
    // A malformed id is just "not found", not a CastError 500.
    const question = mongoose.isValidObjectId(questionId) ? await speakingService.getQuestionById(questionId) : null;
    if (!question) return res.status(404).json({ success: false, message: 'Không tìm thấy câu hỏi' });
    return res.json({ success: true, questions: [question], question });
  }
  const questions = await speakingService.listQuestions({ topic, part, group, userId: req.user._id });
  res.json({ success: true, questions });
});

// ── GET /api/speaking/topic-set/:questionId ──────────────────
// Homework "Speaking (Theo topic)": the whole set the anchor question stands
// for — a Part 1 topic's questions, or a Part 2 card + its Part 3 — to be
// answered in one run.
exports.getTopicSet = catchAsync(async (req, res) => {
  const set = await speakingService.getTopicSet(req.params.questionId).catch(() => null);
  if (!set || !set.questions.length) return res.status(404).json({ success: false, message: 'Không tìm thấy chủ đề này' });
  res.json({ success: true, ...set });
});

// ── POST /api/speaking/analyze ───────────────────────────────
// The AI call and the attempt-save each have their own inner try/catch
// with deliberately different failure behavior (AI failure must fail the
// request; a save failure must NOT — the student still gets their
// feedback even if persisting the attempt fails) — catchAsync's outer
// wrapper only needs to catch anything neither of those two already
// handles.
exports.analyze = catchAsync(async (req, res) => {
  const { transcript, question, questionId, topic, part, duration } = req.body;
  // Whole-topic run only (see SpeakingAttempt.sessionQuestionIds).
  const { sessionQuestionIds, answeredQuestionIds } = req.body;
  // Multi-question run: the per-question recordings already uploaded via
  // POST /clip — only this student's own speaking-recordings files survive.
  const audioClips = speakingRecording.cleanClips(req.user._id, req.body.audioClips);

  // Multi-question session WITH its per-answer list → graded as a session
  // (one AI call: per-answer review + every recording). Answered right away
  // (202, grading: true) and graded in the background — up to ~15 answers +
  // recordings can take well over a minute, longer than a request should be
  // held open. The client polls GET /api/speaking/attempts/:id.
  if (Array.isArray(req.body.answers) && req.body.answers.length) {
    return analyzeSession(req, res, audioClips);
  }

  const clientTranscript = typeof transcript === 'string' ? transcript.trim() : '';
  // A recording with NO client speech-to-text (mobile Safari/iOS, in-app
  // webviews, a blocked recognition service) is valid — Gemini transcribes
  // the uploaded audio itself and grades from that. Only reject when there
  // is neither a transcript nor an audio file.
  if (!clientTranscript && !req.file) {
    return res.status(400).json({ success: false, message: 'Chưa có nội dung để phân tích — hãy ghi âm hoặc nhập lời thoại.' });
  }

  const partNum = part ? Number(part) : 1;
  // Anything else failed SpeakingAttempt's enum silently: no pending row, no
  // saved attempt — the student got feedback but nothing reached History
  // or homework.
  if (![1, 2, 3].includes(partNum)) {
    return res.status(400).json({ success: false, message: 'Part không hợp lệ' });
  }
  const questionText = (typeof question === 'string' && question.trim()) || 'General speaking practice';

  // Optional: the student's real recording (multipart 'audio' field) — lets
  // Gemini grade Pronunciation from what it actually hears instead of a
  // transcript-only estimate, and transcribe when the client had no STT.
  const audio = req.file
    ? speakingService.normalizeAudioForGemini(req.file.buffer, req.file.mimetype)
    : null;

  // Persisted BEFORE grading (status: 'pending') so the submission is
  // visible to the student/admin right away — Part 2/3's longer
  // transcripts are most likely to hit Gemini's JSON-truncation retry
  // (up to ~60s) or fail outright, and previously nothing was saved until
  // grading succeeded, so a slow/failed grade meant the attempt was
  // invisible or silently lost. May be null (never blocks grading below).
  const pendingId = await speakingService.createPendingAttempt(req.user._id, {
    questionId, topic, part: partNum, questionText, transcript: clientTranscript, duration,
    sessionQuestionIds, answeredQuestionIds, audioClips,
  });

  // Save the recording to the student's history (R2, kept 3 months) while
  // the AI grades — runs in parallel so it adds no wait. Never throws.
  const recordingSaved = pendingId && req.file
    ? speakingRecording.save(pendingId, req.file)
    : Promise.resolve('');

  const durationSec = Number(duration) || 0;
  let feedback;
  try {
    feedback = await speakingService.gradeSpeaking(questionText, clientTranscript, partNum, audio, durationSec);
  } catch (firstErr) {
    let aiErr = firstErr; // the retry's error replaces it when that fails too
    // If the audio part is what tripped grading up (unsupported container,
    // corrupt blob, size), don't lose the whole grade — retry once
    // transcript-only. Only possible when we actually HAVE a transcript;
    // an audio-only submission has nothing to fall back to.
    if (audio && clientTranscript && !aiErr.isOverloaded) {
      console.warn('[Speaking] audio grading failed, retrying transcript-only:', aiErr.message);
      try {
        feedback = await speakingService.gradeSpeaking(questionText, clientTranscript, partNum, null, durationSec);
      } catch (retryErr) {
        aiErr = retryErr;
      }
    }
    if (!feedback) {
      console.error('[Speaking] Gemini error:', aiErr.message);
      // AI overloaded / failed right now: don't make the student wait or
      // retry by hand — queue the saved attempt (recording included) for a
      // background re-grade and let them move on to another question. The
      // band arrives later in History + an inbox message
      // (speakingGradeQueueService).
      if (pendingId) {
        const queued = await speakingGradeQueue.enqueue(pendingId, {
          userId: req.user._id, questionText, transcript: clientTranscript,
          part: partNum, durationSec, audio: req.file || null,
        });
        if (queued) {
          const audioUrl = await recordingSaved;
          return res.status(202).json({
            success: true, queued: true, attemptId: pendingId, audioUrl,
            message: 'AI đang bận nên chưa chấm ngay được — bài nói của bạn đã được lưu. AI sẽ chấm và gửi điểm cho bạn sau (trong mục Lịch sử và hộp thư). Bạn cứ luyện câu khác nhé!',
          });
        }
      }
      if (pendingId) await speakingService.markAttemptError(pendingId);
      await recordingSaved; // the error'd attempt keeps its recording
      if (aiErr.isOverloaded) {
        return res.status(503).json({ success: false, message: aiErr.message, attemptId: pendingId || undefined });
      }
      return res.status(500).json({ success: false, message: 'AI không thể phân tích. Vui lòng thử lại.', attemptId: pendingId || undefined });
    }
  }

  // Audio path: prefer the student's own STT text, else the transcription
  // Gemini produced from the recording. This is what gets stored + shown.
  const resolvedTranscript = clientTranscript
    || (feedback && typeof feedback.transcript === 'string' ? feedback.transcript.trim() : '')
    || '';

  // No genuine answer detected (silent recording, mic issue, nothing
  // actually said) — don't finalize the pending attempt as a real graded
  // 0.0: that would persist a phantom score (polluting history, streak
  // credit, and any average-band views) for a recording that had nothing
  // to grade. Discard it and tell the client to let the student retry
  // instead of showing a score. Confirmed real incident: exactly this
  // path produced a demoralizing "Band 0.0" after a normal-looking
  // recording attempt.
  if (feedback.noGenuineAnswer) {
    if (pendingId) await speakingService.discardPendingAttempt(pendingId);
    // Nothing worth keeping — drop the recording too (save() also cleans up
    // itself if it finishes after the attempt is gone).
    const discardedUrl = await recordingSaved;
    if (discardedUrl) await speakingRecording.remove(discardedUrl);
    for (const c of audioClips) await speakingRecording.remove(c.url);
    return res.json({
      success: true, noGenuineAnswer: true, feedback,
      message: 'Không phát hiện được nội dung trả lời trong bản ghi — hãy kiểm tra micro và thử ghi âm lại.',
    });
  }

  const { attemptId, newlyUnlocked } = pendingId
    ? await speakingService.finalizeAttempt(pendingId, feedback, req.user, resolvedTranscript)
    : await speakingService.saveAttempt(req.user, { questionId, topic, part: partNum, questionText, transcript: resolvedTranscript, duration, feedback, sessionQuestionIds, answeredQuestionIds, audioClips });

  const audioUrl = await recordingSaved;

  // `transcript` lets a client that had no local speech-to-text show what
  // was actually said; `audioUrl` is the recording saved to History ('' when
  // none — the client then keeps its local IndexedDB copy, keyed by attemptId).
  res.json({ success: true, feedback, attemptId, newlyUnlocked, transcript: resolvedTranscript, audioUrl });
});

async function analyzeSession(req, res, audioClips) {
  const { question, topic, part, duration, sessionQuestionIds, answeredQuestionIds } = req.body;
  const partNum = [1, 2, 3].includes(Number(part)) ? Number(part) : 1;
  const questionText = (typeof question === 'string' && question.trim()) || 'Speaking session';
  const durationSec = Number(duration) || 0;
  // Mock test step: the attempt must survive even when nothing was said
  // (the mock advances with its id; the teacher can still grade by ear).
  const isMock = req.body.mock === true || req.body.mock === '1';
  const answers = speakingService.buildSessionAnswers(req.body.answers, audioClips);
  if (!answers.length) {
    return res.status(400).json({ success: false, message: 'Chưa có câu trả lời nào để chấm.' });
  }
  const combined = speakingService.sessionTranscript(answers);
  // 🎤 Speaking part of a Mindset midterm / final test: tag the attempt with
  // that test so the teacher finds it on /admin/mindset-exams.
  // Its AI grade is HELD for the teacher (awaitingTeacher, 2026-12-21): the
  // AI grades it in the background like any run, a teacher confirms it on
  // the admin page, and only then does the student see band + feedback.
  const courseExam = typeof req.body.courseExam === 'string' && await courseExamSpeaking.isExamCode(req.body.courseExam)
    ? req.body.courseExam : '';

  const attemptId = await speakingService.createPendingAttempt(req.user._id, {
    topic, part: partNum, questionText, transcript: combined, duration: durationSec,
    sessionQuestionIds, answeredQuestionIds, audioClips, sessionAnswers: answers, courseExam,
    awaitingTeacher: !!courseExam,
  });
  if (!attemptId) {
    return res.status(500).json({ success: false, message: 'Không lưu được bài nói. Vui lòng thử lại.' });
  }
  res.status(202).json({ success: true, grading: true, attemptId, ...(courseExam ? { held: true } : {}) });

  const user = req.user;
  try {
    const fb = await speakingService.gradeSpeakingSession(questionText, answers, partNum, durationSec);
    if (fb.noGenuineAnswer) {
      // an exam try is kept too (as error): the teacher listens and decides
      if (isMock || courseExam) return void await speakingService.markAttemptError(attemptId);
      await speakingService.discardPendingAttempt(attemptId);
      for (const c of audioClips) await speakingRecording.remove(c.url);
      return;
    }
    await speakingService.finalizeAttempt(attemptId, fb, user, combined);
  } catch (err) {
    console.error('[Speaking] session grade failed, queueing:', err.message);
    const queued = await speakingGradeQueue.enqueue(attemptId, {
      userId: user._id, questionText, transcript: combined, part: partNum, durationSec, session: true,
    });
    if (!queued) await speakingService.markAttemptError(attemptId);
  }
}

// ── GET /api/speaking/attempts/:attemptId ─────────────────────
// One of the student's own attempts, in full (per-word timings included) —
// the session review screen polls it while grading runs, and opens it from
// History. 404 also covers a session discarded as "no genuine answer".
exports.getAttempt = catchAsync(async (req, res) => {
  const attempt = await speakingService.getAttempt(req.params.attemptId, req.user._id);
  if (!attempt) return res.status(404).json({ success: false, message: 'Không tìm thấy bài nói.' });
  res.json({ success: true, attempt });
});

// ── POST /api/speaking/clip ──────────────────────────────────
// One question's recording from a multi-question run (Part 1 topic, Part 2
// + 3, the full mock), uploaded as soon as the student moves on so the
// teacher can listen to every answer. /analyze then lists the returned URLs
// on the attempt (audioClips). transcribe=1: live speech-to-text gave no usable
// text for this answer (the device can't run it alongside the recorder, or it
// came back empty), so the text comes from Whisper here — '' when that fails;
// the recording is still kept.
//
// Every clip is also transcribed verbatim WITH per-word timings (Whisper via
// Groq, run in parallel with the upload) — `words` drives the karaoke
// transcript and the measured pause/filler metrics of the review screen, and
// that verbatim text is what the session is graded on (the browser's own
// speech-to-text drops "uh"/"um"/repeats, which inflated Fluency).
// `transcript` keeps its old meaning (only filled for transcribe=1).
exports.clip = catchAsync(async (req, res) => {
  if (!req.file || !req.file.buffer || !req.file.buffer.length) {
    return res.status(400).json({ success: false, message: 'Không có bản ghi âm.' });
  }
  const [url, timed] = await Promise.all([
    speakingRecording.upload(req.file, speakingRecording.clipTag(req.user._id, req.body.index)),
    speakingService.transcribeClipTimed(req.file),
  ]);
  const transcript = String(req.body.transcribe) === '1' && timed ? timed.text : '';
  res.json({ success: true, url, transcript, whisper: timed || null });
});

// ── POST /api/speaking/mock-submit ───────────────────────────
// The full mock test's Speaking step (step 4/4). Unlike /analyze this NEVER
// requires a transcript and never blocks on Gemini: a student whose browser
// has no SpeechRecognition (Firefox / Safari / iOS) or whose recognition
// service dropped out must still be able to finish the mock. We persist a
// pending SpeakingAttempt (audio, if any, is keyed to it client-side) and
// return its id immediately so shared/mock-test.js can advance(). If a
// transcript did come through, grading runs fire-and-forget so the AI band
// still fills in later via mockTestService.refreshGrades; otherwise the
// teacher enters the band by hand from the admin mock monitor.
exports.mockSubmit = catchAsync(async (req, res) => {
  const { transcript, question, questionId, topic, part, duration } = req.body || {};
  const partNum = [1, 2, 3].includes(Number(part)) ? Number(part) : 2;
  const questionText = (typeof question === 'string' && question.trim()) || 'IELTS Speaking mock';
  const cleanTranscript = typeof transcript === 'string' ? transcript.trim() : '';

  const attemptId = await speakingService.createPendingAttempt(req.user._id, {
    questionId: mongoose.isValidObjectId(questionId) ? questionId : null, topic, part: partNum, questionText,
    transcript: cleanTranscript, duration
  });
  // Optional recording (multipart 'audio') — saved to History like /analyze's.
  const audioUrl = attemptId && req.file ? await speakingRecording.save(attemptId, req.file) : '';

  // Best-effort async grade — don't await, don't let a failure touch the
  // response. mockTestService picks the band up on the next history read.
  // The recording goes to the AI too (as in /analyze): Pronunciation is then
  // really heard, and a browser with no speech-to-text (iOS / Firefox /
  // Cốc Cốc) still gets an AI band instead of always waiting for the teacher.
  // "No genuine answer" is left as 'error' for the teacher, never saved as
  // an analysed Band 0.
  const audio = req.file ? speakingService.normalizeAudioForGemini(req.file.buffer, req.file.mimetype) : null;
  const willGrade = !!(attemptId && (cleanTranscript || audio));
  if (willGrade) {
    const dur = Number(duration) || 0;
    speakingService.gradeSpeaking(questionText, cleanTranscript, partNum, audio, dur)
      .catch((err) => {
        if (!audio || !cleanTranscript || err.isOverloaded) throw err;
        return speakingService.gradeSpeaking(questionText, cleanTranscript, partNum, null, dur);
      })
      .then((fb) => {
        if (fb.noGenuineAnswer) return speakingService.markAttemptError(attemptId);
        const resolved = cleanTranscript || (typeof fb.transcript === 'string' ? fb.transcript.trim() : '');
        return speakingService.finalizeAttempt(attemptId, fb, req.user, resolved);
      })
      .catch(err => {
        console.error('[Speaking] mock-submit background grade failed:', err.message);
        return speakingService.markAttemptError(attemptId);
      });
  }

  res.json({ success: true, attemptId, audioUrl, graded: willGrade });
});

// ── POST /api/speaking/sample-answer ─────────────────────────
// Part 1/2/3 each get their own shape — see buildSampleAnswerPrompt()
// in geminiService.js. Part 2 additionally needs the cue card text.
// questionId (optional) enables the sample-answer cache in SpeakingQuestion
// — see speakingService.getSampleAnswer for the cache-aside logic.
exports.sampleAnswer = catchAsync(async (req, res) => {
  const { questionId, question, part, cueCard } = req.body;
  if (typeof question !== 'string' || !question.trim()) {
    return res.status(400).json({ success: false, message: 'Thiếu câu hỏi' });
  }

  const partNum = part ? Number(part) : 1;
  if (![1, 2, 3].includes(partNum)) {
    return res.status(400).json({ success: false, message: 'Part không hợp lệ' });
  }

  try {
    const data = await speakingService.getSampleAnswer(questionId || null, question.trim(), partNum, typeof cueCard === 'string' ? cueCard : '');
    res.json({ success: true, sampleAnswer: data.sampleAnswer });
  } catch (aiErr) {
    console.error('[Speaking] sampleAnswer Gemini error:', aiErr.message);
    if (aiErr.isOverloaded) {
      return res.status(503).json({ success: false, message: aiErr.message });
    }
    return res.status(500).json({ success: false, message: 'AI không thể tạo câu trả lời mẫu. Vui lòng thử lại.' });
  }
});

// ── POST /api/speaking/hints ──────────────────────────────────
// Vocab/idea hints derived from the sample answer — a lighter-touch nudge
// than the full "Sample Answer" reveal. Same request shape/validation as
// sampleAnswer above; see speakingService.getSpeakingHints for the
// cache-aside logic (never returns the sample-answer text itself).
exports.hints = catchAsync(async (req, res) => {
  const { questionId, question, part, cueCard } = req.body;
  if (typeof question !== 'string' || !question.trim()) {
    return res.status(400).json({ success: false, message: 'Thiếu câu hỏi' });
  }

  const partNum = part ? Number(part) : 1;
  if (![1, 2, 3].includes(partNum)) {
    return res.status(400).json({ success: false, message: 'Part không hợp lệ' });
  }

  try {
    const data = await speakingService.getSpeakingHints(questionId || null, question.trim(), partNum, typeof cueCard === 'string' ? cueCard : '');
    res.json({ success: true, hints: data.hints });
  } catch (aiErr) {
    console.error('[Speaking] hints Gemini error:', aiErr.message);
    if (aiErr.isOverloaded) {
      return res.status(503).json({ success: false, message: aiErr.message });
    }
    return res.status(500).json({ success: false, message: 'AI không thể tạo gợi ý. Vui lòng thử lại.' });
  }
});

// ── POST /api/speaking/improve ────────────────────────────────
// Stage 2 of the analysis split — rewrites the student's OWN transcript at
// Band 7-8. Opt-in only (the "Improve my answer" button); never called from
// the automatic analyze flow, so it never adds latency/cost to every
// recording, only to the ones a student actually wants to see improved.
exports.improveAnswer = catchAsync(async (req, res) => {
  const { question, part, transcript } = req.body;
  if (typeof transcript !== 'string' || !transcript.trim()) {
    return res.status(400).json({ success: false, message: 'Transcript trống' });
  }

  const partNum = part ? Number(part) : 1;
  if (![1, 2, 3].includes(partNum)) {
    return res.status(400).json({ success: false, message: 'Part không hợp lệ' });
  }

  try {
    const data = await speakingService.getImprovedAnswer((typeof question === 'string' && question.trim()) || 'General speaking practice', partNum, transcript.trim());
    res.json({ success: true, improvedAnswer: data.improvedAnswer });
  } catch (aiErr) {
    console.error('[Speaking] improveAnswer Gemini error:', aiErr.message);
    if (aiErr.isOverloaded) {
      return res.status(503).json({ success: false, message: aiErr.message });
    }
    return res.status(500).json({ success: false, message: 'AI không thể cải thiện câu trả lời. Vui lòng thử lại.' });
  }
});

// ── POST /api/speaking/:attemptId/retry ──────────────────────
// Re-grades a stuck ('pending', normally already swept to 'error' by
// attemptTimeoutSweep.js) or failed ('error') attempt against its own
// stored transcript — no new recording needed. Refuses to touch an
// already-'analyzed' attempt.
exports.retry = catchAsync(async (req, res) => {
  try {
    const result = await speakingService.retryGrading(req.params.attemptId, req.user);
    if (result.status === 'not_found') {
      return res.status(404).json({ success: false, message: 'Không tìm thấy lượt làm bài' });
    }
    if (result.status === 'already_analyzed') {
      return res.status(409).json({ success: false, message: 'Bài này đã được chấm điểm' });
    }
    if (result.status === 'no_content') {
      return res.status(422).json({ success: false, message: 'Lượt này không có lời thoại hay bản ghi âm nào để chấm — hãy luyện lại câu này nhé.' });
    }
    if (result.status === 'no_answer') {
      return res.status(422).json({ success: false, message: 'AI không nghe thấy câu trả lời trong lượt này (có thể micro không thu được tiếng) — hãy kiểm tra micro và luyện lại câu này nhé.' });
    }
    res.json({ success: true, feedback: result.feedback, attemptId: result.attemptId, ...(result.held ? { held: true } : {}) });
  } catch (aiErr) {
    console.error('[Speaking] retry Gemini error:', aiErr.message);
    if (aiErr.isOverloaded) {
      return res.status(503).json({ success: false, message: aiErr.message });
    }
    return res.status(500).json({ success: false, message: 'AI không thể phân tích. Vui lòng thử lại.' });
  }
});

// ── GET /api/speaking/history ────────────────────────────────
exports.getHistory = catchAsync(async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 30, 1), 200);
  const { attempts, total } = await speakingService.getHistory(req.user._id, limit);
  res.json({ success: true, attempts, total, hasMore: attempts.length < total });
});

// ── GET /api/speaking/materials ──────────────────────────────
exports.getMaterials = catchAsync(async (req, res) => {
  const { quarter, topic } = req.query;
  const materials = await speakingService.listMaterials({ quarter, topic });
  res.json({ success: true, materials });
});

// ── GET /api/speaking/material-filters ──────────────────────
exports.getMaterialFilters = catchAsync(async (req, res) => {
  const { quarters, topics } = await speakingService.getMaterialFilters();
  res.json({ success: true, quarters, topics });
});
