// js/shared/course-return.js — "Về khóa học" for exam pages opened from a course
// ══════════════════════════════════════════════════════════════════════
//  A course lesson (mindset-course.js practiceLinks) opens reading.html /
//  listening.html with &returnTo=<lesson page path>. Those pages rewrite
//  their URL right away (replaceState to the Bài lẻ list), so the value is
//  captured here at script load, before that happens.
//
//  While it is set, the practice screen's "Chọn bài khác" exit becomes
//  "Về khóa học" and closing the practice goes back to the lesson instead
//  of the section/passage list.
//
//  Only a same-origin path is accepted ("/x…", not "//host" or "/\host"),
//  so the parameter cannot be used as an open redirect.
// ══════════════════════════════════════════════════════════════════════
(function () {
  'use strict';
  var url = null;
  try {
    var raw = new URLSearchParams(location.search).get('returnTo');
    // The prefix test alone let "/\t/evil.com" through — browsers drop tabs
    // and newlines from a URL, leaving "//evil.com". Resolve it the way the
    // browser will and keep it only if it stays on this site.
    // eslint-disable-next-line no-control-regex -- rejects control characters in the return URL on purpose
  if (raw && /^\/(?![/\\])/.test(raw) && !/[\u0000-\u001f\u007f\s\\]/.test(raw)) {
      var u = new URL(raw, location.origin);
      if (u.origin === location.origin) url = u.pathname + u.search + u.hash;
    }
  } catch { /* no URLSearchParams — no return link */ }

  window.CourseReturn = {
    url: function () { return url; },
    // Label for the practice footer's exit button.
    // A Mindset lesson link carries &after= (continue with the book's next
    // step after this test) → on the result screen (done) the button reads
    // "Bài tiếp theo"; mid-test it stays "Về khóa học".
    exitLabel: function (fallback, done) {
      if (done && url && /[?&]after=/.test(url)) return 'Bài tiếp theo <i class="fas fa-arrow-right"></i>';
      return url ? '<i class="fas fa-graduation-cap"></i> Về khóa học'
        : '<i class="fas fa-arrow-left"></i> ' + (fallback || 'Chọn bài khác');
    },
    // true = navigating back to the course (caller should stop).
    go: function () {
      if (!url) return false;
      window.onbeforeunload = null;
      location.href = url;
      return true;
    },
  };
})();
