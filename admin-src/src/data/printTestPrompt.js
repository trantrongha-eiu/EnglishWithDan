// "Prompt soạn đề in" on admin Khoá học (/wt1-course): admin/teacher copies one
// lesson's exercises, exactly as students see them on the site (passages,
// listening transcripts, questions, options, keys), wrapped in a prompt that asks
// an outside AI (ChatGPT / Gemini / Claude) to write a NEW, similar test to print
// on paper — or (mode "same") to lay out the site's own test for printing.
// Nothing is saved or sent anywhere by the site.

export const COURSE_TITLE = {
  'IELTS-W-T1': 'Task 1 Writing', 'IELTS-W-T2': 'Task 2 Writing', 
  'WRITING-1': 'Writing Quyển 1', 'WRITING-2': 'Writing Quyển 2', 'WRITING-3': 'Writing Quyển 3',
  'SPEAKING-1': 'Speaking Quyển 1', 'SPEAKING-2': 'Speaking Quyển 2', 'SPEAKING-3': 'Speaking Quyển 3',
  'MINDSET-0': 'Mindset Foundation', 'MINDSET-1': 'Mindset Level 1', 'MINDSET-2': 'Mindset Level 2',
};

export const PRINT_TEST_PROMPT = `You are an experienced English teacher and exam writer.

Below is one lesson / test from our English course, copied from our website exactly as students do it: section intros, instructions, reading passages, listening transcripts, questions, options, answer keys and the explanations of the keys.

Write a NEW paper version of it that the teacher will copy into Microsoft Word, print and give to the class.

# RULES

1. Keep the same structure: the same sections in the same order, the same exercise types, the same number of questions in each exercise, the same question numbering, the same points and time limits where they are given.
2. Keep the same level, grammar points, vocabulary topics and difficulty. Each new question must test the same thing as the original question it replaces (use the explanations of the keys to see what that is).
3. Write NEW content. Students have already done the original on the website, so do not copy its sentences, passages, names, numbers or answers. Make the new answers different from the original answers.
4. Reading: write new passages of a similar length (±10%), style and topic area. Keep paragraph letters (A, B, C…) if the original has them.
5. Listening: write a new transcript of a similar length for the teacher to read aloud or record, with speaker names. Answers come in the same order as the questions. Keep the kind of distractors the original uses (a speaker changes their mind, a number that is mentioned but is not the answer…).
6. Multiple choice: exactly one correct answer, the same number of options, plausible distractors, and mix up the position of the correct letter.
7. Gap fill: keep the word limit of the original. Every answer must be clearly supported by the text or the transcript. If the original has a word bank, give one with the same number of words.
8. Matching / categorising / ordering: shuffle the items on the student paper.
9. Writing and speaking: a new task of the same kind, the same word count and the same marking points.
10. The original uses pictures or charts only where it says "[picture]": describe a new picture in words or turn it into a table, because the paper will be printed in black and white.
11. All test content and instructions are in English. Explanations in the answer key are in Vietnamese.

# OUTPUT

Give three parts, in this order, as plain text that pastes cleanly into Word (simple tables are fine, no code blocks):

PART 1 — STUDENT PAPER
Test title, a "Name: ______  Class: ______  Date: ______" line, total time, then every section with its instructions and questions. Leave answer spaces (______ or boxes) the way the original does. No answers on this part.

PART 2 — LISTENING SCRIPT (teacher only)
Only if the test has listening. One script per recording.

PART 3 — ANSWER KEY (teacher only)
Question number → answer (with accepted alternatives), and a one-line Vietnamese explanation for each. For writing / speaking tasks: a model answer and the marking checklist.`;

// Mode "same" (Bài thi in đúng đề trên web): the teacher wants the paper to be
// the very test on the site — e.g. to play the site's listening audio to the
// class — so the AI only lays it out for printing and changes nothing.
export const PRINT_SAME_PROMPT = `You are an experienced English teacher and exam designer.

Below is one lesson / test from our English course, copied from our website exactly as students do it: section intros, instructions, reading passages, listening transcripts, questions, options, answer keys and the explanations of the keys.

Lay it out as a PAPER version of the SAME test that the teacher will copy into Microsoft Word, print and give to the class. The class will listen to the same audio recordings as on the website, so the paper must match the website exactly.

# RULES

1. Do NOT change any content: keep every passage, transcript, instruction, question, option, name, number, word bank and answer exactly as given, word for word. Do not correct, shorten, add or rewrite anything.
2. Keep the same sections in the same order, the same exercises, the same question numbering, the same option letters (A, B, C…) and the same points and time limits where they are given.
3. Matching / categorising / putting words in order: the original lists each item with its answer. On the student paper, show the items shuffled (the way the website shows them) and keep the answers for the answer key.
4. Where the original says "[picture]", there is a picture on the website that cannot be copied: keep the caption and leave a box with "[picture]" for the teacher to paste the picture in.
5. Remove the Markdown marks (**bold**, ==highlight==, ++underline++) and show them as normal formatting (bold, underline).
6. The answer key uses the given answers. Its explanations are the given explanations, in Vietnamese.

# OUTPUT

Give three parts, in this order, as plain text that pastes cleanly into Word (simple tables are fine, no code blocks):

PART 1 — STUDENT PAPER
Test title, a "Name: ______  Class: ______  Date: ______" line, total time, then every section with its instructions and questions. Leave answer spaces (______ or boxes) for every question. No answers on this part.

PART 2 — LISTENING SCRIPT (teacher only)
Only if the test has listening. The given transcripts, unchanged, one per recording.

PART 3 — ANSWER KEY (teacher only)
Question number → answer (with accepted alternatives), and the Vietnamese explanation for each. For writing / speaking tasks: the model answer and the marking checklist.`;

export const PRINT_MODES = {
  new: { label: 'Đề mới tương tự', prompt: PRINT_TEST_PROMPT },
  same: { label: 'In đúng đề trên web', prompt: PRINT_SAME_PROMPT },
};

const TYPE_LABEL = {
  mcq: 'multiple choice',
  gap_fill: 'gap fill',
  error_correction: 'error correction',
  sentence_transform: 'sentence transformation',
  word_form: 'word formation',
  categorize: 'categorise',
  matching: 'matching',
  ordering: 'put the words in order',
  sentence_writing: 'sentence writing',
  paragraph_writing: 'paragraph writing',
  full_task1: 'IELTS Writing Task 1',
  speaking_response: 'speaking',
};

const clean = (s) => String(s ?? '').replace(/\r\n/g, '\n').trim();
const indent = (s, pad = '   ') => clean(s).split('\n').map((l) => (l ? pad + l : l)).join('\n');
const list = (a) => (Array.isArray(a) ? a.map(clean).filter(Boolean) : []);

function stimulusText(st) {
  if (!st || !st.kind) return '';
  const out = [];
  if (st.caption) out.push(`Caption: ${clean(st.caption)}`);
  if (st.kind === 'passage' || st.text) out.push(clean(st.text));
  if (st.kind === 'table') {
    const headers = list(st.headers);
    if (headers.length) out.push(headers.join(' | '));
    for (const r of st.rows || []) out.push((r || []).map(clean).join(' | '));
  }
  if (st.kind === 'text') {
    for (const r of st.rows || []) {
      const [label, desc, img] = r || [];
      out.push(`${clean(label)}${desc ? ` — ${clean(desc)}` : ''}${img ? ' [picture]' : ''}`);
    }
  }
  if (st.kind === 'image') out.push('[picture]');
  for (const m of st.more || []) {
    if (m?.caption) out.push(`Caption: ${clean(m.caption)}`);
    if (m?.text) out.push(clean(m.text));
  }
  if (st.note) out.push(`Note: ${clean(st.note)}`);
  return out.filter(Boolean).join('\n');
}

function answerOf(v) {
  if (Array.isArray(v)) return v.map(clean).join(' ');
  return clean(v);
}

function itemText(type, it, n, ex) {
  const lines = [];
  const why = it.explanation ? `   Why: ${clean(it.explanation)}` : '';
  switch (type) {
    case 'mcq':
      lines.push(`${n}. ${clean(it.prompt)}`);
      for (const o of it.options || []) lines.push(`   ${clean(o.id)}. ${clean(o.text)}`);
      lines.push(`   Answer: ${answerOf(it.answer)}`);
      break;
    case 'gap_fill': {
      lines.push(`${n}. ${clean(it.prompt)}`);
      const blanks = (it.blanks || []).map((b) => list(b.accept).join(' / ')).filter(Boolean);
      if (blanks.length) lines.push(`   Answer: ${blanks.length > 1 ? blanks.map((b, i) => `(${i + 1}) ${b}`).join('; ') : blanks[0]}`);
      else if (it.answer) lines.push(`   Answer: ${answerOf(it.answer)}`);
      break;
    }
    case 'error_correction':
      lines.push(`${n}. ${clean(it.prompt)}`);
      if (it.errorSpan) lines.push(`   Error: ${clean(it.errorSpan)}`);
      lines.push(`   Correction: ${[answerOf(it.answer), ...list(it.accept)].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' / ')}`);
      break;
    case 'word_form':
      lines.push(`${n}. ${clean(it.prompt)}`);
      lines.push(`   Answer: ${[answerOf(it.answer), ...list(it.accept)].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' / ')}`);
      break;
    case 'sentence_transform':
      lines.push(`${n}. ${clean(it.prompt)}`);
      if (it.cue) lines.push(`   Use: ${clean(it.cue)}`);
      if (it.starter) lines.push(`   Start: ${clean(it.starter)}`);
      if (list(it.sampleAnswers).length) lines.push(`   Model answer: ${list(it.sampleAnswers).join(' / ')}`);
      break;
    case 'categorize': {
      const cat = (ex.categories || []).find((c) => c.id === it.category);
      lines.push(`${n}. ${clean(it.text)} → ${clean(cat?.label || it.category)}`);
      break;
    }
    case 'matching':
      lines.push(`${n}. ${clean(it.left)} ↔ ${clean(it.right)}`);
      break;
    case 'ordering':
      if (clean(it.prompt)) lines.push(`${n}. ${clean(it.prompt)}`);
      lines.push(`${clean(it.prompt) ? '   Words' : `${n}. Words`}: ${list(it.tokens).join(' / ')}`);
      lines.push(`   Answer: ${answerOf(it.answer)}`);
      break;
    case 'speaking_response':
      lines.push(`${n}. ${clean(it.prompt)}`);
      if (it.sampleAnswer) lines.push(`   Model answer:\n${indent(it.sampleAnswer, '      ')}`);
      break;
    default:
      lines.push(`${n}. ${clean(it.prompt || it.text || it.left)}`);
      if (it.answer) lines.push(`   Answer: ${answerOf(it.answer)}`);
      if (list(it.sampleAnswers).length) lines.push(`   Model answer: ${list(it.sampleAnswers).join(' / ')}`);
      if (it.sampleAnswer) lines.push(`   Model answer:\n${indent(it.sampleAnswer, '      ')}`);
  }
  if (why && type !== 'speaking_response') lines.push(why);
  return lines.join('\n');
}

function rubricText(r) {
  if (!r) return '';
  const out = [];
  if (r.minWords || r.maxWords) out.push(`Length: ${r.minWords || '?'}–${r.maxWords || '?'} words`);
  if (list(r.targetStructures).length) out.push(`Must use structures: ${list(r.targetStructures).join('; ')}`);
  if (list(r.targetVocab).length) out.push(`Target vocabulary: ${list(r.targetVocab).join(', ')}`);
  if (list(r.checklist).length) out.push(`Checklist:\n${list(r.checklist).map((c) => `   - ${c}`).join('\n')}`);
  if ((r.scoring || []).length) out.push(`Scoring: ${r.scoring.map((s) => `${clean(s.criterion)} (${s.points})`).join('; ')}`);
  if (list(r.commonErrors).length) out.push(`Common errors: ${list(r.commonErrors).join('; ')}`);
  if (r.sampleAnswer) out.push(`Model answer:\n${indent(r.sampleAnswer)}`);
  return out.join('\n');
}

// One exercise as readable text. `sameStimulusAs` = number of an earlier
// exercise that shows the very same passage (exam passages are split across
// several exercises), so the passage is written out only once.
export function exerciseToText(ex, n, { sameStimulusAs, partTitle, audioTitle } = {}) {
  const head = [`## Exercise ${n} — ${clean(ex.title || ex.titleEn || ex.code)}`];
  const meta = [`Type: ${TYPE_LABEL[ex.type] || ex.type}`];
  if (partTitle) meta.push(`Section: ${partTitle}`);
  if (audioTitle) meta.push(`Recording: ${audioTitle}`);
  if (ex.points) meta.push(`${ex.points} points`);
  if (ex.timerMinutes) meta.push(`${ex.timerMinutes} minutes`);
  head.push(meta.join(' · '));
  if (ex.instruction) head.push(`Instructions: ${clean(ex.instruction)}`);

  const stim = stimulusText(ex.stimulus);
  if (stim) head.push(sameStimulusAs ? `Text: (the same text as Exercise ${sameStimulusAs})` : `Text:\n${indent(stim)}`);
  if (list(ex.wordBank).length) head.push(`Word bank: ${list(ex.wordBank).join(', ')}`);
  if (ex.type === 'categorize' && (ex.categories || []).length) head.push(`Groups: ${ex.categories.map((c) => clean(c.label)).join(' | ')}`);
  if (ex.responseSlots) head.push(`Answer boxes: ${ex.responseSlots}`);

  const items = (ex.items || []).map((it, i) => itemText(ex.type, it, i + 1, ex));
  if (items.length) head.push(`Questions:\n${items.join('\n')}`);
  const rub = rubricText(ex.rubric);
  if (rub) head.push(`Task details:\n${indent(rub)}`);
  return head.join('\n');
}

// Prompt + the lesson's material, ready to paste into an AI in one message.
// `exercises` = full WT1Exercise docs in lesson order; `note` = the teacher's
// own extra wishes ("make it 30 minutes", "only 2 exercises"…).
// `mode` = 'new' (a new similar test, default) | 'same' (the site's test as is).
export function buildPrintTestPrompt({ courseTitle, lesson, exercises = [], note = '', mode = 'new' }) {
  const exam = lesson?.exam || null;
  const parts = new Map((exam?.parts || []).map((p) => [p.key, p]));
  const audio = new Map((exam?.audio || []).map((a) => [a.key, a]));

  const header = [`# THE ORIGINAL`];
  header.push(`Course: ${clean(courseTitle)}`);
  header.push(`Lesson: ${clean(lesson?.title || lesson?.code)}${lesson?.titleEn ? ` (${clean(lesson.titleEn)})` : ''}`);
  if (exam?.minutes || lesson?.durationMinutes) header.push(`Total time: ${exam?.minutes || lesson.durationMinutes} minutes`);
  if (list(lesson?.objectives).length) header.push(`Objectives:\n${list(lesson.objectives).map((o) => `- ${o}`).join('\n')}`);
  if (list(lesson?.keyLanguage).length) header.push(`Grammar / key language:\n${list(lesson.keyLanguage).map((o) => `- ${o}`).join('\n')}`);
  if (parts.size) {
    header.push(`Sections:\n${[...parts.values()].map((p) => `- ${clean(p.title)}${p.minutes ? ` (${p.minutes} minutes)` : ''}${p.intro ? `: ${clean(p.intro)}` : ''}`).join('\n')}`);
  }

  const usedAudio = new Set(exercises.map((e) => e.examAudio).filter(Boolean));
  const scripts = [...audio.values()].filter((a) => usedAudio.has(a.key) && clean(a.transcript));
  if (scripts.length) {
    header.push(`# LISTENING TRANSCRIPTS\n\n${scripts.map((a) => `## Recording ${clean(a.key)}${a.title ? ` — ${clean(a.title)}` : ''}${a.maxPlays ? ` (played ${a.maxPlays} times)` : ''}\n${clean(a.transcript)}`).join('\n\n')}`);
  }

  const seen = new Map();
  const blocks = exercises.map((ex, i) => {
    const stim = stimulusText(ex.stimulus);
    const sameStimulusAs = stim && seen.has(stim) ? seen.get(stim) : undefined;
    if (stim && !seen.has(stim)) seen.set(stim, i + 1);
    const a = audio.get(ex.examAudio);
    return exerciseToText(ex, i + 1, {
      sameStimulusAs,
      partTitle: parts.get(ex.examPart)?.title || ex.examPart,
      audioTitle: ex.examAudio ? `${ex.examAudio}${a?.title ? ` — ${clean(a.title)}` : ''}` : '',
    });
  });

  const extra = clean(note) ? `\n\n# TEACHER'S EXTRA REQUESTS (these override the rules above)\n\n${clean(note)}` : '';
  return `${(PRINT_MODES[mode] || PRINT_MODES.new).prompt}${extra}\n\n---\n\n${header.join('\n\n')}\n\n# EXERCISES\n\n${blocks.join('\n\n')}\n`;
}
