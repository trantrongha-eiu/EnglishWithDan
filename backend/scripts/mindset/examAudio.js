// scripts/mindset/examAudio.js — Listening audio for a Mindset midterm / final
//
//   node scripts/mindset/examAudio.js m0 midterm          # every recording not made yet
//   node scripts/mindset/examAudio.js m0 midterm S2 --force   # redo one
//
// Reads exams/<name>.js → audio[] { key, file, voices: { speaker: voice }, script:
// [[speaker, line]] } and asks Gemini TTS (gemini-2.5-flash-preview-tts,
// GEMINI_API_KEY from backend/.env) for each recording: 1 speaker = plain
// voice, 2 speakers = multi-speaker (the API's limit). PCM 24 kHz → MP3
// (64 kbps mono; `tempo: 0.9` slows a fast take without changing the pitch) with ffmpeg — FFMPEG env, else the imageio-ffmpeg binary
// that ships with the local Python, else `ffmpeg` on PATH.
// Output: scripts/data/<dir>/audio/<file> — then seedMindsetMedia.js uploads
// it to R2 like the book pictures (media.json), and seedCourse.js links it.
// Each run is a few TTS calls (one per recording) — keep it off loops: the
// free tier's TTS quota is small and shared with nothing else, but still.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });

const LEVELS = { m0: 'mindset0', m1: 'mindset1', m2: 'mindset2' };
const MODEL = 'gemini-2.5-flash-preview-tts';

function ffmpegPath() {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  try {
    const p = execFileSync('py', ['-c', 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())'], { encoding: 'utf8' }).trim();
    if (p && fs.existsSync(p)) return p;
  } catch (e) { /* no python / package */ }
  return 'ffmpeg';
}

// A plain-text prompt the TTS model reads as a script. Slower, clear
// delivery for A2 learners; the speaker labels pick the voices.
function promptOf(a) {
  const names = Object.keys(a.voices);
  const style = a.style || 'Read this for an English listening test for A2 learners. Speak clearly, at a slightly slow, natural pace, with short pauses between turns.';
  if (names.length === 1) return `${style}\n\n${a.script.map(([, line]) => line).join('\n\n')}`;
  return `${style} The conversation is between ${names.join(' and ')}.\n\n${a.script.map(([who, line]) => `${who}: ${line}`).join('\n')}`;
}

function speechConfig(a) {
  const entries = Object.entries(a.voices);
  if (entries.length === 1) return { voiceConfig: { prebuiltVoiceConfig: { voiceName: entries[0][1] } } };
  if (entries.length !== 2) throw new Error(`${a.key}: Gemini TTS nhận 1 hoặc 2 giọng, đang có ${entries.length}`);
  return {
    multiSpeakerVoiceConfig: {
      speakerVoiceConfigs: entries.map(([speaker, voiceName]) => ({ speaker, voiceConfig: { prebuiltVoiceConfig: { voiceName } } })),
    },
  };
}

async function tts(a) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('Thiếu GEMINI_API_KEY trong backend/.env');
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ parts: [{ text: promptOf(a) }] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: speechConfig(a) },
    }),
  });
  const j = await res.json().catch(() => ({}));
  const d = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts &&
    j.candidates[0].content.parts.find((p) => p.inlineData);
  if (!res.ok || !d) throw new Error(`${a.key}: TTS lỗi ${res.status} ${JSON.stringify(j).slice(0, 300)}`);
  const rate = Number((/rate=(\d+)/.exec(d.inlineData.mimeType) || [])[1]) || 24000;
  return { pcm: Buffer.from(d.inlineData.data, 'base64'), rate };
}

async function main() {
  const [lvKey, name, only] = process.argv.slice(2).filter((x) => !x.startsWith('--'));
  const force = process.argv.includes('--force');
  if (!LEVELS[lvKey] || !name) {
    console.error('Usage: node scripts/mindset/examAudio.js <m0|m1|m2> <exam file name> [audio key] [--force]');
    process.exit(1);
  }
  const exam = require(path.join(__dirname, lvKey, 'exams', name + '.js'));
  const outDir = path.join(__dirname, '..', 'data', LEVELS[lvKey], 'audio');
  fs.mkdirSync(outDir, { recursive: true });
  const ff = ffmpegPath();
  for (const a of exam.audio || []) {
    if (only && a.key !== only) continue;
    const out = path.join(outDir, a.file);
    if (fs.existsSync(out) && !force) { console.log(`  = ${a.file} (đã có — --force để tạo lại)`); continue; }
    console.log(`  … ${a.key}: ${a.script.length} lượt lời, giọng ${JSON.stringify(a.voices)}`);
    const { pcm, rate } = await tts(a);
    const raw = path.join(os.tmpdir(), `${a.key}-${Date.now()}.pcm`);
    fs.writeFileSync(raw, pcm);
    try {
      execFileSync(ff, ['-y', '-loglevel', 'error', '-f', 's16le', '-ar', String(rate), '-ac', '1', '-i', raw,
        '-af', 'adelay=800|800,apad=pad_dur=1.5' + (a.tempo ? `,atempo=${a.tempo}` : ''), '-codec:a', 'libmp3lame', '-b:a', '64k', out]);
    } finally {
      fs.rmSync(raw, { force: true });
    }
    const secs = pcm.length / 2 / rate / (a.tempo || 1);
    console.log(`  ✓ ${a.file} — ${Math.floor(secs / 60)}′${String(Math.round(secs % 60)).padStart(2, '0')}″, ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
  }
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
