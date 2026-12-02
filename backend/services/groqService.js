'use strict';

// Fallback grading/generation engine — used ONLY when Gemini is
// overloaded/out of quota (see speakingService.js's _withGroqFallback).
// Groq previously WAS this app's primary AI grader (writing essays, pre-
// Gemini migration — see git history "chuyển AI chấm bài từ Gemini sang
// Groq" then later "switch essay checker from Groq/Llama to Google
// Gemini"), so this reuses that same OpenAI-compatible chat-completions
// call shape.
//
// Every function here grades/generates against the EXACT SAME
// system/user prompts as its Gemini counterpart (imported from
// geminiService.js rather than copied) so a student can't tell which
// engine served their request from the result shape, and the two can
// never silently drift apart.
const logger = require('../utils/logger');
const {
  SPEAKING_SYSTEM, buildSpeakingGradingPrompt,
  SAMPLE_ANSWER_SYSTEM, buildSampleAnswerPrompt,
  IMPROVE_ANSWER_SYSTEM, buildImproveAnswerPrompt,
  T2_ESSAY_SYSTEM, buildTask2EssayPrompt, parseTask2EssayResponse,
  T2_BAND_SYSTEM, buildT2BandPrompt, parseT2Band,
  extractJson,
} = require('./geminiService');

const GROQ_MODEL = 'openai/gpt-oss-120b'; // llama-3.3-70b-versatile was deprecated/removed from Groq's catalog (404 model_not_found) — this silently broke every Gemini-overload fallback path until caught
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

// Shared low-level call — every function below hits the same OpenAI-
// compatible chat-completions endpoint with the same timeout/error
// shaping, differing only in system/user prompt, token budget, and
// whether the response is JSON or plain text.
async function _callGroq(system, userPrompt, { maxTokens = 768, json = true, label = 'groq', timeoutMs = 20000 } = {}) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error('GROQ_API_KEY chưa được cấu hình');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.3,
        max_tokens: maxTokens,
        // GROQ_MODEL (gpt-oss) is a reasoning model — without this it burns
        // hundreds of hidden reasoning tokens out of maxTokens before ever
        // writing the visible JSON, routinely truncating longer completions
        // (e.g. a Part 2 sample answer) even though maxTokens looks generous.
        // 'low' cut reasoning_tokens from ~965 to ~7 in testing with no
        // observed quality loss for this app's short grading/generation tasks.
        reasoning_effort: 'low',
        ...(json ? { response_format: { type: 'json_object' } } : {})
      }),
      signal: controller.signal
    });
  } catch (err) {
    logger.ai(`${label}: network/timeout error`, { errorMessage: err.message });
    throw new Error('Groq không phản hồi kịp thời.', { cause: err });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    logger.ai(`${label}: Groq API error`, { status: response.status, errorMessage: errText.slice(0, 500) });
    throw new Error(`Groq API lỗi (${response.status})`);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content || '';
}

// `_audio` is accepted (and ignored) only so this stays call-compatible
// with geminiService.checkSpeaking's (question, transcript, part, audio,
// durationSec, _attempt) signature via _withGroqFallback's shared args array
// — Groq (Llama) has no audio input, so it always grades transcript-only.
// `durationSec` is still used (not audio-dependent) — feeds the same
// MINIMUM BAND FLOOR rules as Gemini, see buildSpeakingGradingPrompt.
// Groq's free on-demand tier caps tokens-per-minute at 8k for this model
// and counts prompt + max_tokens against it in one request (a full
// speaking-v2 prompt with an 8k max_tokens was rejected with 413). So the
// prompt is the compact variant (no long analysis checklist — the scoring
// principles still ride in the system prompt) and max_tokens is whatever
// fits under the cap. Measured on a real Part 2 answer: the compact prompt
// is ~5.2k tokens at ~4.5 characters per token, and the compact speaking-v2
// answer ~1.9k tokens — 2.5k is the floor below which the JSON gets cut off
// (Groq then rejects it as json_validate_failed).
const GROQ_TPM_LIMIT = 8000;
function _groqSpeakingBudget(system, prompt) {
  const promptTokens = Math.ceil((system.length + prompt.length) / 4.5);
  return Math.max(2500, Math.min(6000, GROQ_TPM_LIMIT - promptTokens - 150));
}

async function checkSpeakingGroq(question, transcript, part = 1, _audio = null, durationSec = 0, _attempt = 0) {
  const prompt = buildSpeakingGradingPrompt(question, transcript, part, false, durationSec, { compact: true });
  const rawText = await _callGroq(
    SPEAKING_SYSTEM, prompt,
    { maxTokens: _groqSpeakingBudget(SPEAKING_SYSTEM, prompt), label: 'checkSpeakingGroq', timeoutMs: 45000 }
  );
  try {
    return extractJson(rawText);
  } catch (parseErr) {
    if (_attempt < 1) {
      logger.ai('checkSpeakingGroq: JSON parse failed, retrying', { errorMessage: parseErr.message });
      return checkSpeakingGroq(question, transcript, part, _audio, durationSec, _attempt + 1);
    }
    throw new Error('Groq không trả về JSON hợp lệ sau 2 lần thử', { cause: parseErr });
  }
}

async function generateSampleAnswerGroq(question, part = 1, cueCard = '', _attempt = 0) {
  const rawText = await _callGroq(
    SAMPLE_ANSWER_SYSTEM, buildSampleAnswerPrompt(question, part, cueCard),
    { maxTokens: 1024, label: 'generateSampleAnswerGroq' }
  );
  try {
    const parsed = extractJson(rawText);
    parsed.vocab = Array.isArray(parsed.vocab) ? parsed.vocab.slice(0, 8).map(String) : [];
    return parsed;
  } catch (parseErr) {
    if (_attempt < 1) {
      logger.ai('generateSampleAnswerGroq: JSON parse failed, retrying', { errorMessage: parseErr.message });
      return generateSampleAnswerGroq(question, part, cueCard, _attempt + 1);
    }
    throw new Error('Groq không trả về JSON hợp lệ sau 2 lần thử', { cause: parseErr });
  }
}

async function generateImprovedAnswerGroq(question, part = 1, transcript, _attempt = 0) {
  const rawText = await _callGroq(
    IMPROVE_ANSWER_SYSTEM, buildImproveAnswerPrompt(question, transcript),
    { maxTokens: 512, json: false, label: 'generateImprovedAnswerGroq' }
  );
  const improvedAnswer = (rawText || '').trim();
  if (!improvedAnswer) {
    if (_attempt < 1) {
      logger.ai('generateImprovedAnswerGroq: empty response, retrying', {});
      return generateImprovedAnswerGroq(question, part, transcript, _attempt + 1);
    }
    throw new Error('Groq không trả về nội dung sau 2 lần thử');
  }
  return { improvedAnswer };
}

// ── Task 2 "Bài mẫu từ Daniel" + "Phân tích đề" — Groq path ───────────
// Same prompts as geminiService.generateTask2Essay. Used by the offline
// seed script (scripts/seedWritingTask2Samples.js --engine groq) so a bulk
// backfill isn't capped by Gemini's ~20-req/day free tier.
async function generateTask2EssayGroq(prompt, essayTypeLabel, templateSkeleton, _attempt = 0) {
  const rawText = await _callGroq(
    T2_ESSAY_SYSTEM,
    buildTask2EssayPrompt(prompt, essayTypeLabel, templateSkeleton || '(no template skeleton available)'),
    { maxTokens: 3500, label: 'generateTask2EssayGroq' }
  );
  try {
    return parseTask2EssayResponse(rawText);
  } catch (parseErr) {
    if (_attempt < 1) {
      logger.ai('generateTask2EssayGroq: parse/shape failed, retrying', { errorMessage: parseErr.message });
      return generateTask2EssayGroq(prompt, essayTypeLabel, templateSkeleton, _attempt + 1);
    }
    throw new Error('Groq không trả về JSON hợp lệ sau 2 lần thử', { cause: parseErr });
  }
}

// Overall band for an essay — Groq path. Best-effort: null on any failure.
async function gradeTask2BandGroq(prompt, essay) {
  try {
    const rawText = await _callGroq(T2_BAND_SYSTEM, buildT2BandPrompt(prompt, essay), {
      maxTokens: 256, label: 'gradeTask2BandGroq'
    });
    return parseT2Band(rawText);
  } catch (e) {
    logger.ai('gradeTask2BandGroq: failed', { errorMessage: e.message });
    return null;
  }
}

// Speech-to-text for a Speaking recording, via Groq's free Whisper endpoint.
// Used only on the grading fallback path when Gemini (both models) failed
// AND the browser sent no transcript (Cốc Cốc / Edge / Firefox have no
// working SpeechRecognition): the text-only engines can then still grade
// the answer instead of the student being told the AI is busy. Whisper
// accepts webm, unlike Voxtral. `audio` is the { data: <base64>, mimeType }
// shape from speakingService.normalizeAudioForGemini. Returns plain text.
const GROQ_TRANSCRIBE_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const WHISPER_MODEL = 'whisper-large-v3';
const _WHISPER_EXT = { webm: 'webm', ogg: 'ogg', wav: 'wav', mp3: 'mp3', mpeg: 'mp3', mp4: 'mp4', m4a: 'm4a', flac: 'flac' };

async function transcribeSpeechGroq(audio, { timeoutMs = 30000 } = {}) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error('GROQ_API_KEY chưa được cấu hình');
  if (!audio || !audio.data) throw new Error('Không có bản ghi âm để chuyển thành chữ');

  const sub = String(audio.mimeType || '').split(';')[0].split('/')[1] || '';
  const ext = _WHISPER_EXT[sub] || 'webm';
  const form = new FormData();
  form.append('file', new Blob([Buffer.from(audio.data, 'base64')]), `answer.${ext}`);
  form.append('model', WHISPER_MODEL);
  form.append('language', 'en');
  form.append('response_format', 'json');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(GROQ_TRANSCRIBE_URL, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${apiKey}` },
      body: form,
      signal: controller.signal,
    });
  } catch (err) {
    logger.ai('transcribeSpeechGroq: network/timeout error', { errorMessage: err.message });
    throw new Error('Groq không phản hồi kịp thời khi chuyển giọng nói thành chữ.', { cause: err });
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    logger.ai('transcribeSpeechGroq: Groq API error', { status: res.status, errorMessage: errText.slice(0, 500) });
    throw new Error(`Groq transcription lỗi (${res.status})`);
  }
  const data = await res.json();
  return String(data.text || '').trim();
}

// Verbatim speech-to-text WITH per-word timings, for the multi-question
// Speaking review (karaoke transcript + pause metrics). The prompt is the
// documented trick that keeps Whisper from cleaning up hesitations — "uh",
// "um", repeats stay in, so Fluency is graded on what was really said.
// Returns { text, words: [{ word, start, end }] } (seconds) — callers align
// it with services/speechWordTiming.js.
const VERBATIM_PROMPT = 'Umm, let me think, like, hmm... Okay, uh, here is what I, I mean, what I think.';
async function transcribeSpeechGroqTimed(audio, { timeoutMs = 30000 } = {}) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error('GROQ_API_KEY chưa được cấu hình');
  if (!audio || !audio.data) throw new Error('Không có bản ghi âm để chuyển thành chữ');

  const sub = String(audio.mimeType || '').split(';')[0].split('/')[1] || '';
  const ext = _WHISPER_EXT[sub] || 'webm';
  const form = new FormData();
  form.append('file', new Blob([Buffer.from(audio.data, 'base64')]), `answer.${ext}`);
  form.append('model', WHISPER_MODEL);
  form.append('language', 'en');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  form.append('prompt', VERBATIM_PROMPT);

  let res;
  try {
    res = await fetch(GROQ_TRANSCRIBE_URL, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    logger.ai('transcribeSpeechGroqTimed: network/timeout error', { errorMessage: err.message });
    throw new Error('Groq không phản hồi kịp thời khi chuyển giọng nói thành chữ.', { cause: err });
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    logger.ai('transcribeSpeechGroqTimed: Groq API error', { status: res.status, errorMessage: errText.slice(0, 500) });
    throw new Error(`Groq transcription lỗi (${res.status})`);
  }
  const data = await res.json();
  return {
    text: String(data.text || '').trim(),
    words: Array.isArray(data.words) ? data.words : [],
  };
}

module.exports = {
  transcribeSpeechGroq, transcribeSpeechGroqTimed, VERBATIM_PROMPT,
  checkSpeakingGroq, generateSampleAnswerGroq, generateImprovedAnswerGroq,
  generateTask2EssayGroq, gradeTask2BandGroq,
};
