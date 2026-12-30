import { FRONTEND_URL } from '../../utils/api';

// Student-site page an assigned internal resource opens on — the SAME deep
// links the student's homework card uses (student-src/src/utils/homework.js
// resourceHref); keep the two in sync. Lets the teacher click a resource
// name in the class's homework tab and see exactly what the class got.
// `r` = { resourceType, resourceId, resourceCode } (Assignment.resources[] or
// a catalog row picked in the editor, which has no resourceCode yet).
export function studentPathFor(r) {
  const id = r.resourceId || r._id;
  const code = r.resourceCode ? encodeURIComponent(r.resourceCode) : '';
  switch (r.resourceType) {
    case 'reading_test':           return `/app/reading?testId=${id}${partsQs(r.parts)}${examQs(r.examMode)}`;
    case 'reading_practice':       return `/app/reading?passageId=${id}${examQs(r.examMode)}`;
    case 'listening_test':         return `/app/listening?testId=${id}${partsQs(r.parts)}${examQs(r.examMode)}`;
    case 'listening_practice':     return `/app/listening?sectionId=${id}${examQs(r.examMode)}`;
    case 'listening_gapfill':      return `/app/listening?gapfillId=${id}`;
    case 'dictation':              return `/app/dictation?sectionId=${id}`;
    case 'dictation_drill':        return code ? `/app/dictation?drill=${code}` : '/app/dictation';
    case 'writing_exam':           return `/app/writing?examId=${id}${examQs(r.examMode)}`;
    case 'task1_practice':         return `/app/writing?taskType=1&taskId=${id}`;
    case 'task2_practice':         return `/app/writing?taskType=2&taskId=${id}`;
    case 'task1_lesson':           return code ? `/app/writing-task1?lesson=${code}` : '/app/writing-task1';
    case 'task2_course_lesson':    return code ? `/app/writing-task2-course?lesson=${code}` : '/app/writing-task2-course';
    case 'writing_course_lesson': {
      const bk = /^WR([123])-/.exec(code || '');
      return bk ? `/app/writing-${bk[1]}?lesson=${code}` : '/app/writing-1';
    }
    case 'speaking_course_lesson': {
      const bk = /^SP([123])-/.exec(code || '');
      return bk ? `/app/speaking-${bk[1]}?lesson=${code}` : '/app/speaking-1';
    }
    case 'mindset_course_lesson': {
      const lv = /^M(\d)-/.exec(code || '');
      return lv ? `/app/mindset-${lv[1]}?lesson=${code}` : '/app/mindset-0';
    }
    case 'mindset_exam_speaking':  return code ? `/app/speaking?mindsetExam=${code}&hw=1` : '/app/mindset-0';
    case 'task2':                  return code ? `/app/task2-practice?week=${code}&topicId=${id}` : '/app/task2-practice';
    case 'speaking':               return `/app/speaking?questionId=${id}`;
    case 'speaking_topic':         return `/app/speaking?topicSet=${id}`;
    case 'speaking_full_mock':     return '/app/speaking?tab=fullmock';
    case 'grammar':                return code ? `/app/essential-grammar?lesson=${code}` : '/app/essential-grammar';
    case 'vocabulary_lesson':      return `/app/dashboard/lesson/${id}`;
    case 'mock_test':              return '/app/mock-test';
    // resourceCode: shadowing = slug, tips = "lessonKey||category", vocab_unit
    // = unit number, task2_template = "typeId||level", writing_practice = topic key
    case 'shadowing':              return code ? `/app/shadowing?lesson=${code}` : '/app/shadowing';
    case 'listening_tip':          return `/app/listening?mode=tips${tipQs(r.resourceCode)}`;
    case 'reading_tip':            return `/app/reading?mode=tips${tipQs(r.resourceCode)}`;
    case 'writing_tip':            return `/app/writing?view=writing-tips${tipQs(r.resourceCode)}`;
    case 'speaking_tip':           return `/app/speaking?tab=speaking-tips${tipQs(r.resourceCode)}`;
    case 'vocab_unit':             return code ? `/app/dashboard/unit/${code}` : '/app/dashboard/topics';
    case 'task2_template': {
      const [type, level] = String(r.resourceCode || '').split('||');
      return type ? `/app/task2-template?type=${encodeURIComponent(type)}&level=${encodeURIComponent(level || 'band7')}` : '/app/task2-template';
    }
    case 'writing_practice':       return code ? `/app/writing-practice?topic=${code}` : '/app/writing-practice';
    case 'task1_skill':            return code ? `/app/task1-practice?skill=${code}` : '/app/task1-practice';
    case 'task1_grammar':          return `/app/task1-practice?skill=${code || 'all'}`;
    case 'task1_grammar_set2':     return `/app/task1-practice?skill=${code || 'all'}&set=set2`;
    case 'speaking_part2':         return code ? `/app/speaking-part2?story=${code}` : '/app/speaking-part2';
    default:                       return null;
  }
}

// Only some passages/sections given — the test page opens its "Chọn phần
// làm" with these picked (?parts=1,3), same as the student's homework link.
function partsQs(parts) {
  return Array.isArray(parts) && parts.length ? `&parts=${parts.join(',')}` : '';
}

// Required mode (Assignment resources[].examMode) — the page opens straight
// in it with no "Chọn chế độ khác", same as the student's homework link.
function examQs(mode) {
  return mode === 'practice' || mode === 'simulation' ? `&exam=${mode}&lock=1` : '';
}

function tipQs(resourceCode) {
  const [tip, cat] = String(resourceCode || '').split('||');
  return tip ? `&tip=${encodeURIComponent(tip)}${cat ? `&tcat=${encodeURIComponent(cat)}` : ''}` : '';
}

export function studentUrlFor(r) {
  const path = studentPathFor(r);
  return path ? `${FRONTEND_URL}${path}` : null;
}

// One fixed class mock bundle → a link per skill's test.
const MOCK_PARTS = [
  { key: 'listeningTestId', type: 'listening_test', partsKey: 'listeningParts' },
  { key: 'readingTestId', type: 'reading_test', partsKey: 'readingParts' },
  { key: 'writingExamId', type: 'writing_exam' },
  { key: 'speakingQuestionId', type: 'speaking' },
];
export function mockBundleUrls(bundle) {
  const out = {};
  if (!bundle) return out;
  for (const p of MOCK_PARTS) {
    if (bundle[p.key]) out[p.key] = studentUrlFor({ resourceType: p.type, resourceId: bundle[p.key], parts: p.partsKey ? bundle[p.partsKey] : null });
  }
  return out;
}
