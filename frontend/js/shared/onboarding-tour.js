/* ══════════════════════════════════════════════════════════════════════
   onboarding-tour.js — first-visit feature tour, per page.

   Self-injecting component (same pattern as upgrade-modal.js /
   learning-popups.js): any page that loads this file gets window.EWSTour
   immediately, no per-page markup needed beyond the <script> tag. Each
   page below gets its OWN tour (own step list, own localStorage key —
   ews_onboarding_tour_v1_<page> — so finishing the dashboard tour doesn't
   silently skip the reading tour, etc.) and auto-starts once per browser
   for logged-in users on that specific page.

   Every step points at a REAL element already on that page — no invented
   feature — via a resolver function rather than a fixed selector, so a
   step whose target isn't currently visible (desktop-only sidebar on a
   phone, desktop nav row collapsed behind the mobile hamburger, a banner
   that's only shown conditionally) is skipped automatically instead of
   spotlighting nothing.
══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  // /app/ is the React version of dashboard.html: same tour, same "seen" key.
  function currentTourPage() {
    if (/^\/app\/essential-grammar(\/|$)/.test(location.pathname)) return 'essential-grammar.html';
    if (/^\/app\/writing-practice(\/|$)/.test(location.pathname)) return 'writing-practice.html';
    if (/^\/app\/task1-practice(\/|$)/.test(location.pathname)) return 'task1-practice.html';
    if (/^\/app\/task2-template(\/|$)/.test(location.pathname)) return 'task2-template.html';
    if (/^\/app\/task2-practice(\/|$)/.test(location.pathname)) return 'task2-practice.html';
    if (/^\/app\/reading-listening-strategy(\/|$)/.test(location.pathname)) return 'reading-listening-strategy.html'; // no tour
    var course = location.pathname.match(/^\/app\/(writing-task1|writing-task2-course|speaking-course|mindset-[012]|mock-test|task2-foundations)(\/|$)/);
    if (course) return course[1] + '.html'; // no tours
    if (/^\/app\/reading(\/|$)/.test(location.pathname)) return 'reading.html';
    if (/^\/app\/listening(\/|$)/.test(location.pathname)) return 'listening.html';
    if (/^\/app\/writing(\/|$)/.test(location.pathname)) return 'writing.html';
    if (/^\/app\/speaking(\/|$)/.test(location.pathname)) return 'speaking.html';
    if (/^\/app(\/|$)/.test(location.pathname)) return 'dashboard.html';
    return (location.pathname.replace(/\/+$/, '').split('/').pop() || 'dashboard.html').replace(/^[^.]+$/, '$&.html');
  }

  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && !!el.getClientRects().length;
  }

  // Shared resolver: desktop nav-links row, falling back to the mobile
  // hamburger when the row itself is collapsed away. Reused by every
  // page's first step below.
  function resolveNavMenu() {
    const links = document.querySelector('.top-nav .nav-links');
    if (isVisible(links)) return links;
    const ham = document.getElementById('globalHamburger');
    return isVisible(ham) ? ham : null;
  }

  function tourUser() {
    try { return window.AuthService && window.AuthService.getUser ? window.AuthService.getUser() : JSON.parse(localStorage.getItem('user') || 'null'); }
    catch (e) { return null; }
  }

  // A top-level nav dropdown by its own href (e.g. 'app/reading'), only
  // while the desktop nav row is showing.
  function navDropdown(href) {
    const a = document.querySelector('.top-nav .nav-links .nav-dropdown > a[href="/' + href + '"]');
    const dd = a && a.closest('.nav-dropdown');
    return isVisible(dd) ? dd : null;
  }

  // ── Per-page step definitions — resolver returns the element to
  // spotlight, 'center' for a centred card with no spotlight, or
  // null/undefined to skip that step entirely. Optional: bodyFn() for text
  // computed at show time, next: { label, href } to continue on another
  // page (that page's tour starts via ?tour=1). ─────────────────────────
  const PAGE_TOURS = {
    // "Show me around" — the whole-site tour. Auto-offered on a student's
    // first 3 logins (maybeOfferLoginTour below), replayable any time from
    // ⚙️ → Show me around. Ends by chaining into the Reading → Listening tours.
    'dashboard.html': [
      {
        icon: '👋',
        title: 'Chào mừng đến English With Dan!',
        body: 'Mình dẫn bạn đi một vòng khoảng 2 phút: các mục trên menu, cách dùng <b>Sổ từ vựng</b>, rồi tới trang <b>Reading</b> và <b>Listening</b>. Bấm "Bỏ qua" bất cứ lúc nào — xem lại bằng ⚙️ → <b>Show me around</b> trên thanh menu.',
        resolve: () => 'center'
      },
      {
        icon: '🎁',
        title: 'Gói của bạn',
        resolve() {
          const u = tourUser();
          if (!u || u.role !== 'student' || u.plan === 'premium') return null;
          return 'center';
        },
        bodyFn() {
          const trial = window.AuthService && window.AuthService.hasPremiumAccess && window.AuthService.hasPremiumAccess();
          return (trial
            ? 'Bạn đang có <b>3 ngày dùng thử Premium</b> — dùng thoải mái mọi tính năng. '
            : 'Bản dùng thử 3 ngày của bạn đã kết thúc. ')
            + 'Sau thời gian dùng thử, các mục có 🔒 — <b>Reading, Listening, Writing, Speaking và Full Mock Test</b> — cần Premium. '
            + '<b>Từ vựng, Test đầu vào, Bảng xếp hạng, Đấu trường, Lớp học</b> luôn miễn phí.';
        }
      },
      {
        icon: '☰',
        title: 'Menu chính',
        body: 'Trên điện thoại, bấm ☰ để mở menu: Reading, Listening, Writing, Speaking, Vocab, Mocktest, BXH và Lớp học. Mỗi kỹ năng có đề thi thật, bài luyện lẻ, Tips và khóa học.',
        resolve() {
          if (isVisible(document.querySelector('.top-nav .nav-links'))) return null;
          const ham = document.getElementById('globalHamburger');
          return isVisible(ham) ? ham : null;
        }
      },
      {
        icon: '📖',
        title: 'Reading',
        body: '<b>Full đề</b>: 3 passages, 60 phút, tính band như thi thật · <b>Bài lẻ</b>: luyện từng passage theo dạng câu hỏi · <b>Reading Tips</b>: chiến lược cho từng dạng · <b>Chiến lược luyện đề</b> · khóa <b>Mindset</b> Foundation → Level 2.',
        resolve: () => navDropdown('app/reading')
      },
      {
        icon: '🎧',
        title: 'Listening',
        body: '<b>Full đề</b>: 4 parts, 30 phút · <b>Bài lẻ</b> từng part, có <b>Gap-fill</b> (nghe điền từ) · <b>Listening Tips</b> · <b>Dictation</b>: nghe chép chính tả từng câu, kể cả bài số & đánh vần · khóa Mindset.',
        resolve: () => navDropdown('app/listening')
      },
      {
        icon: '✍️',
        title: 'Writing',
        body: '<b>Full đề / Task 1 / Task 2</b>: viết bài, AI chấm theo 4 tiêu chí rồi giáo viên xem lại · <b>Writing Tips</b> · khóa <b>Task 1</b> & <b>Task 2 Writing</b> · <b>Task 2 Luyện đề tuần</b> · <b>Task 2 Templates</b> (Band 6+/7+) · Ngữ pháp: <b>Essential Grammar</b>, <b>Task 1 Grammar</b>, <b>Viết câu giao tiếp</b>.',
        resolve: () => navDropdown('app/writing')
      },
      {
        icon: '🎙️',
        title: 'Speaking',
        body: '<b>Speaking forecast</b>: chọn câu hỏi, ghi âm, AI chấm kèm transcript · <b>Tài liệu</b> & <b>Speaking Tips</b> · <b>Khóa học Speaking</b> · <b>Part 2 · 7 câu chuyện gốc</b> dùng cho mọi đề · <b>Shadowing (Video)</b>: nhại theo video, chấm phát âm.',
        resolve: () => navDropdown('app/speaking')
      },
      {
        icon: '📚',
        title: 'Vocab',
        body: '<b>Sổ từ vựng</b> (trang chủ này) · <b>Học từ vựng mỗi ngày</b> theo cấp độ IELTS · <b>Học Paraphrase</b> · <b>Học Vocab Topics</b> theo chủ đề — tất cả đều miễn phí.',
        resolve: () => navDropdown('app/dashboard')
      },
      {
        icon: '🧪',
        title: 'Mocktest',
        body: '<b>Test đầu vào</b>: 70 phút xếp trình độ (miễn phí) · <b>Full Mock Test</b>: thi thử đủ 4 kỹ năng liên tục như phòng thi thật.',
        resolve: () => navDropdown('app/mock-test')
      },
      {
        icon: '🏆',
        title: 'BXH & Đấu trường',
        body: 'Học đều mỗi ngày để kiếm 🔥: leo <b>Bảng xếp hạng</b>, đổi 🔥 lấy thú cưng & vật phẩm ở <b>Cửa hàng lửa</b>, đấu 1-1 ở <b>Đấu trường từ vựng ⚔️</b>, và <b>Giới thiệu bạn bè</b> để nhận thưởng.',
        resolve: () => navDropdown('app/leaderboard')
      },
      {
        icon: '🏫',
        title: 'Lớp học',
        body: 'Bài tập giáo viên giao, hạn nộp và <b>đặt lịch thi Speaking</b> với giáo viên. Bài tập chưa làm cũng hiện trên trang chủ.',
        resolve() {
          const a = document.querySelector('.top-nav .nav-links a[href="/app/classroom"]');
          return isVisible(a) ? a : null;
        }
      },
      {
        icon: '📒',
        title: 'Sổ từ vựng của bạn',
        body: 'Cột này là các sổ của bạn: sổ <b>IELTS theo cấp độ</b> có sẵn từ, cùng sổ bạn tự tạo (tối đa 10 — nút <b>+</b> để thêm, kéo-thả để sắp xếp). Bấm một sổ để xem từ, nghe phát âm và ôn bằng các chế độ luyện tập; từ sai nhiều lần được gom vào <b>🔥 Từ khó</b>.',
        resolve() {
          const el = document.getElementById('vocabSidebar');
          if (isVisible(el)) return el;
          // Phone: the column opens from the "Sổ từ" button
          const btn = document.querySelector('.dash-mobile-books-btn');
          return isVisible(btn) ? btn : null;
        }
      },
      {
        icon: '📅',
        title: 'Học từ vựng mỗi ngày',
        body: 'Mỗi ngày học từ mới theo sổ cấp độ của bạn — chia làm các phiên ngắn trong ngày. Nếu lớp của bạn bật chế độ bắt buộc, hãy học xong phiên hôm nay trước khi làm bài khác.',
        resolve() {
          const el = document.getElementById('level-books-card');
          return isVisible(el) ? el : null;
        }
      },
      {
        icon: '🔎',
        title: 'Tra từ ở mọi trang',
        body: '<b>Nhấp đúp</b> vào một từ (hoặc <b>bôi đen</b> một cụm từ) ở bất kỳ bài nào để xem nghĩa, phát âm, ví dụ — và <b>lưu ngay vào Sổ từ vựng</b>. Đây là cách nhanh nhất để xây sổ từ của riêng bạn khi làm Reading/Listening.',
        resolve: () => 'center'
      },
      {
        icon: '🔔',
        title: 'Thanh công cụ',
        body: 'Tìm kiếm nhanh đề/bài học, Hộp thư, Học phí, và ⚙️ (âm thanh, giao diện tối/sáng, tiếng Việt/English, <b>Show me around</b>). Bấm avatar để vào <b>Hồ sơ</b>: streak, huy hiệu, mục tiêu band và lịch sử bài làm.',
        resolve() {
          const actions = document.querySelector('.top-nav .nav-actions');
          return isVisible(actions) ? actions : null;
        }
      },
      {
        icon: '➡️',
        title: 'Tiếp theo: trang Reading',
        body: 'Xong phần tổng quan! Giờ mình qua trang <b>Reading</b> để xem cách chọn đề, chọn chế độ làm bài và xem giải thích.',
        resolve: () => 'center',
        next: { label: 'Đi tới Reading →', href: '/app/reading?tour=1' }
      }
    ],

    'reading.html': [
      {
        icon: '📖',
        title: 'Ba chế độ Reading',
        body: '<b>Full đề</b>: 3 passages, 40 câu, 60 phút, tính band. <b>Bài lẻ</b>: luyện từng passage, lọc theo dạng câu hỏi/chủ đề — hợp để luyện dạng mình yếu. <b>Reading Tips</b>: chiến lược + bài tập cho từng dạng câu hỏi.',
        resolve() {
          const bar = document.querySelector('.rmode-tabs-bar');
          return isVisible(bar) ? bar : null;
        }
      },
      {
        icon: '🗂️',
        title: 'Chọn bộ đề',
        body: 'Chọn bộ đề ở cột này — Quýt (Cambridge), Actual Test, VOL…',
        resolve() {
          const el = document.getElementById('series-nav');
          return isVisible(el) && el.children.length ? el : null;
        }
      },
      {
        icon: '🔍',
        title: 'Tìm đề & Lịch sử',
        body: 'Gõ tên đề để tìm, lọc <b>Đã làm / Chưa làm</b>, và mở <b>Lịch sử</b> để xem lại mọi bài đã nộp kèm đáp án.',
        resolve() {
          const el = document.getElementById('list-filter-bar');
          return isVisible(el) ? el : null;
        }
      },
      {
        icon: '✏️',
        title: 'Luyện tập hay Thi thật',
        body: '<b>Luyện tập</b>: được tra từ điển & dịch, không giám sát — để học. <b>Thi thật</b> (Test Simulation): không tra từ, có giám sát chuyển tab, tính giờ và band như phòng thi. Đề có 🔒 cần Premium sau 3 ngày dùng thử.',
        resolve() {
          const el = document.querySelector('#tests-wrapper .tid-card-actions');
          return isVisible(el) ? el : null;
        }
      },
      {
        icon: '💡',
        title: 'Trong và sau khi làm bài',
        body: 'Khi làm bài: <b>nhấp đúp</b> vào từ để tra nghĩa và lưu vào Sổ từ vựng (chế độ Luyện tập). Sau khi nộp: xem band, đáp án đúng/sai, <b>giải thích từng câu</b> và vị trí đáp án trong bài đọc. Bài đang làm dở được lưu — quay lại là có nút <b>Tiếp tục làm</b>.',
        resolve: () => 'center'
      },
      {
        icon: '➡️',
        title: 'Tiếp theo: trang Listening',
        body: 'Listening dùng cùng cách chọn đề, thêm transcript chạy theo audio, Gap-fill và Dictation.',
        resolve: () => 'center',
        next: { label: 'Đi tới Listening →', href: '/app/listening?tour=1' }
      }
    ],

    'listening.html': [
      {
        icon: '🎧',
        title: 'Ba chế độ Listening',
        body: '<b>Full đề</b>: 4 parts, 40 câu, 30 phút, tính band. <b>Bài lẻ</b>: luyện từng part, nhiều bài có <b>Gap-fill</b> (nghe và điền từ còn thiếu vào transcript). <b>Listening Tips</b>: chiến lược theo từng dạng câu hỏi.',
        resolve() {
          const bar = document.querySelector('.rmode-tabs-bar');
          return isVisible(bar) ? bar : null;
        }
      },
      {
        icon: '🗂️',
        title: 'Chọn bộ đề',
        body: 'Chọn bộ đề ở cột này — Quýt (Cambridge), Actual Test, VOL…',
        resolve() {
          const el = document.getElementById('series-nav');
          return isVisible(el) && el.children.length ? el : null;
        }
      },
      {
        icon: '🔍',
        title: 'Tìm đề & Lịch sử',
        body: 'Tìm đề theo tên, lọc Đã làm / Chưa làm, mở <b>Lịch sử</b> để nghe lại và xem lại bài đã nộp.',
        resolve() {
          const el = document.getElementById('ls-filter-bar');
          return isVisible(el) ? el : null;
        }
      },
      {
        icon: '✏️',
        title: 'Luyện tập hay Thi thật',
        body: '<b>Luyện tập</b>: được tra từ & dịch, để học. <b>Thi thật</b>: audio chạy liên tục như phòng thi, có giám sát; hết audio bạn có <b>2 phút kiểm tra</b> rồi bài tự nộp.',
        resolve() {
          const el = document.querySelector('#tests-wrapper .tid-card-actions');
          return isVisible(el) ? el : null;
        }
      },
      {
        icon: '📝',
        title: 'Sau khi nộp bài',
        body: 'Xem band và đáp án, kèm <b>giải thích từng câu</b>: dịch, vị trí đáp án trong transcript và phân tích bẫy. <b>Transcript chạy theo audio</b> — câu đang nói được tô sáng để bạn dò theo.',
        resolve: () => 'center'
      },
      {
        icon: '⌨️',
        title: 'Dictation',
        body: 'Mục <b>Dictation</b> trong menu Listening: nghe và gõ lại từng câu, có bài luyện số & đánh vần tên riêng — cách tốt nhất để nghe chi tiết hơn.',
        resolve() {
          const link = document.querySelector('.top-nav a[href="/app/dictation"]');
          const dropdown = link && link.closest('.nav-dropdown');
          return isVisible(dropdown) ? dropdown : null;
        }
      },
      {
        icon: '🎉',
        title: 'Xong rồi!',
        body: 'Bạn đã đi hết một vòng. Bắt đầu bằng <b>Test đầu vào</b> (menu Mocktest) để biết trình độ, rồi học từ vựng mỗi ngày và luyện đề đều đặn. Xem lại hướng dẫn bất cứ lúc nào ở ⚙️ → <b>Show me around</b>.',
        resolve: () => 'center'
      }
    ],

    'speaking.html': [
      {
        icon: '🎙',
        title: 'Các lựa chọn luyện Speaking',
        body: 'Luyện tập: chọn đề Part 1, 2, 3 và ghi âm để nhận AI feedback ngay. Thi thử đầy đủ: mô phỏng bài thi hoàn chỉnh. Lịch sử, Tài liệu và Speaking Tips cũng nằm ở đây.',
        resolve() {
          const cards = document.querySelector('.sp-home-cards');
          return isVisible(cards) ? cards : null;
        }
      },
      {
        icon: '🎓',
        title: 'Thi thử đầy đủ',
        body: 'Mô phỏng bài thi Speaking hoàn chỉnh — Part 1, 2, 3 với đề ngẫu nhiên, AI chấm điểm toàn bài giống giám khảo thật.',
        resolve() {
          const el = document.getElementById('btn-full-mock');
          return isVisible(el) ? el : null;
        },
        isLast: true
      }
    ],

    'writing.html': [
      {
        icon: '⏱️',
        title: 'Thi thử Writing',
        body: 'Bấm để làm bài thi Writing đầy đủ — Task 1 + Task 2 với đề ngẫu nhiên, có tính giờ 60 phút, giống thi thật.',
        resolve() {
          const btn = document.getElementById('btn-start');
          return isVisible(btn) ? btn : null;
        }
      },
      {
        icon: '📋',
        title: 'Các lựa chọn khác',
        body: 'Luyện tập lẻ để làm từng Task riêng không tính giờ, xem lại Lịch sử các bài đã nộp, đọc Tài liệu mẫu, hoặc xem Writing Tips theo từng dạng đề.',
        resolve() {
          const el = document.querySelector('.key-card-actions');
          return isVisible(el) ? el : null;
        },
        isLast: true
      }
    ],

    'writing-practice.html': [
      {
        icon: '📝',
        title: 'Luyện tập hay Thi thử',
        body: 'Luyện tập: làm từng câu, có gợi ý và nhận phản hồi ngay sau mỗi câu — tích lũy XP và combo. Thi thử: làm một bộ đề ngẫu nhiên không có gợi ý, giống thi thật, xem đáp án sau khi nộp.',
        resolve() {
          const el = document.querySelector('.wp-mode-toggle');
          return isVisible(el) ? el : null;
        }
      },
      {
        icon: '🎯',
        title: 'Cấp độ & chủ đề',
        body: 'Chọn cấp độ (Beginner → Intermediate), chủ đề và dạng bài (dịch câu, sắp xếp từ, điền chỗ trống...) ở đây trước khi bắt đầu luyện tập.',
        resolve() {
          const el = document.getElementById('practice-filters');
          return isVisible(el) ? el : null;
        }
      },
      {
        icon: '🚀',
        title: 'Bắt đầu luyện tập',
        body: 'Sau khi chọn xong ở thanh bên, bấm đây để bắt đầu. Trả lời đúng liên tiếp 3–10 câu sẽ kích hoạt combo thưởng XP — duy trì học mỗi ngày để giữ streak.',
        resolve() {
          const el = document.querySelector('.wp-welcome-start');
          return isVisible(el) ? el : null;
        },
        isLast: true
      }
    ],

    'task1-practice.html': [
      {
        icon: '📝',
        title: 'Luyện tập hay Thi thử',
        body: 'Luyện tập: làm từng câu về ngữ pháp Task 1 (Noun Phrase, mô tả dữ liệu, so sánh, xu hướng...), có gợi ý và phản hồi ngay. Thi thử: làm một bộ đề ngẫu nhiên không gợi ý, giống thi thật.',
        resolve() {
          const el = document.querySelector('.wp-mode-toggle');
          return isVisible(el) ? el : null;
        }
      },
      {
        icon: '🎯',
        title: 'Kỹ năng & cấp độ',
        body: 'Chọn kỹ năng cụ thể muốn luyện (Noun Phrase, Data Description, Comparison...) hoặc "Tất cả" để luyện ngẫu nhiên.',
        resolve() {
          const el = document.getElementById('practice-filters');
          return isVisible(el) ? el : null;
        }
      },
      {
        icon: '🚀',
        title: 'Bắt đầu luyện tập',
        body: 'Sau khi chọn xong ở thanh bên, bấm đây để bắt đầu. Duy trì học mỗi ngày để giữ streak và tích lũy XP.',
        resolve() {
          const el = document.querySelector('.wp-welcome-start');
          return isVisible(el) ? el : null;
        },
        isLast: true
      }
    ],

    'task2-practice.html': [
      {
        icon: '📝',
        title: 'Chọn buổi học',
        body: 'Mỗi buổi là một đề Task 2, xếp theo chủ đề + dạng bài (Advantages/Disadvantages, Discuss Both, Cause & Solution...). Bấm vào một buổi để bắt đầu — Lulu đánh dấu buổi nên học tiếp, tiến độ được tự động lưu lại.',
        resolve() {
          const el = document.getElementById('t2w-grid');
          return isVisible(el) ? el : null;
        }
      },
      {
        icon: '📊',
        title: 'Lịch sử làm bài',
        body: 'Xem lại các buổi đã làm và kết quả luyện tập ở đây.',
        resolve() {
          const el = document.getElementById('t2w-hist-btn');
          return isVisible(el) ? el : null;
        },
        isLast: true
      }
    ],

    'task2-template.html': [
      {
        icon: '📚',
        title: 'Chọn dạng bài',
        body: '7 dạng bài Task 2 phổ biến (Discuss Both, Advantage/Disadvantage, Problem/Solution...). Mỗi dạng có sẵn mẫu câu (template) chuẩn giúp bạn viết nhanh và đúng cấu trúc hơn.',
        resolve() {
          const el = document.getElementById('tpl-type-tabs');
          return isVisible(el) ? el : null;
        }
      },
      {
        icon: '🎚️',
        title: 'Trình độ & lộ trình',
        body: 'Chọn Band 6+ hoặc Band 7+. Mỗi dạng bài có lộ trình 5 bước: khung bài → đọc & nghe → luyện từng đoạn → ghép cả bài → áp dụng đề thật. Bấm "Thi thử" để tự kiểm tra không có gợi ý.',
        resolve() {
          const el = document.getElementById('tpl-level-toggle');
          return isVisible(el) ? el : null;
        }
      },
      {
        icon: '📄',
        title: 'Xem đầy đủ mẫu câu',
        body: 'Bấm để đọc toàn bộ mẫu câu của dạng bài này (cả Band 6+ và Band 7+) — tiện tham khảo khi viết bài thật.',
        resolve() {
          const el = document.getElementById('tpl-full-btn');
          return isVisible(el) ? el : null;
        },
        isLast: true
      }
    ],

    'essential-grammar.html': [
      {
        icon: '📘',
        title: 'Danh sách bài học',
        body: 'Các bài ngữ pháp thiết yếu cho IELTS, chia theo chủ đề. Gõ vào ô tìm kiếm để tìm nhanh, hoặc bấm vào một bài để bắt đầu học. Trên điện thoại, bấm nút danh sách ở góc dưới màn hình.',
        resolve() {
          const sidebar = document.getElementById('eg-sidebar');
          if (isVisible(sidebar)) return sidebar;
          const fab = document.getElementById('eg-mob-fab');
          return isVisible(fab) ? fab : null;
        },
        isLast: true
      }
    ]
  };

  // Bump a page's version when its tour gains new content, so it auto-runs
  // once more for students who saw the old one.
  const TOUR_VERSIONS = { 'reading.html': 'v2', 'listening.html': 'v2' };
  function tourKeyFor(page) { return 'ews_onboarding_tour_' + (TOUR_VERSIONS[page] || 'v1') + '_' + page; }

  // ── Styles (shared across every page's tour) ───────────────────────────
  const css = document.createElement('style');
  css.textContent = `
    #ews-tour-tip{position:fixed;z-index:9601;background:#fff;color:#111;border-radius:16px;width:min(360px,calc(100vw - 32px));box-shadow:0 24px 64px rgba(0,0,0,.32);padding:18px 20px;font-family:inherit;}
    [data-theme="dark"] #ews-tour-tip{background:#1a1a1a;color:#f1f5f9;}
    #ews-tour-tip .ews-tour-step{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#9ca3af;margin-bottom:6px;}
    #ews-tour-tip .ews-tour-title{font-size:17px;font-weight:800;margin:0 0 8px;display:flex;align-items:center;gap:8px;}
    #ews-tour-tip .ews-tour-body{font-size:13.5px;line-height:1.55;color:var(--text2,#444);margin:0 0 16px;}
    [data-theme="dark"] #ews-tour-tip .ews-tour-body{color:#c3c9d3;}
    #ews-tour-tip .ews-tour-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;}
    #ews-tour-tip .ews-tour-next{background:linear-gradient(135deg,var(--brand,#e53935),var(--brand-dark,#c62828));color:#fff;border:none;border-radius:10px;padding:10px 18px;font-size:14px;font-weight:700;font-family:inherit;cursor:pointer;white-space:nowrap;}
    #ews-tour-tip .ews-tour-next:hover{filter:brightness(1.06);}
    #ews-tour-tip .ews-tour-skip{background:none;border:none;color:#9ca3af;font-size:13px;font-family:inherit;cursor:pointer;padding:8px 4px;}
    #ews-tour-tip .ews-tour-skip:hover{color:#6b7280;text-decoration:underline;}
    #ews-tour-hole{position:fixed;z-index:9598;pointer-events:none;border-radius:12px;box-shadow:0 0 0 4px #fbbf24,0 0 0 9999px rgba(15,23,42,.62),0 0 28px 6px rgba(251,191,36,.45);transition:top .2s ease,left .2s ease,width .2s ease,height .2s ease;}
  `;
  document.head.appendChild(css);

  let currentSteps = null;
  let currentPage = null;
  let currentTarget = null;
  let tipEl = null;
  let holeEl = null;

  function clearSpotlight() {
    currentTarget = null;
    if (holeEl) { holeEl.remove(); holeEl = null; }
  }

  // The dark "everything but the target" dimming used to be a giant
  // box-shadow on the target element itself — but that promotes the
  // target into its own stacking context, which drags its DOM siblings
  // (a card's title/banner sitting next to the button being spotlighted)
  // behind the shadow too, since they're no longer above it in the new
  // context. A separate overlay element, positioned to match the target's
  // rect but never touching the target's own styles, doesn't have that
  // problem — found by screenshotting writing.html's "Bắt đầu làm bài"
  // step in a real browser and seeing the whole card dim, not just the
  // area outside the button.
  function positionHole(target) {
    if (!holeEl) return;
    if (target === 'center') {
      Object.assign(holeEl.style, { top: '50%', left: '50%', width: '0px', height: '0px', boxShadow: '0 0 0 9999px rgba(15,23,42,.62)' });
      return;
    }
    holeEl.style.boxShadow = '';
    const r = target.getBoundingClientRect();
    const pad = 6;
    holeEl.style.top = (r.top - pad) + 'px';
    holeEl.style.left = (r.left - pad) + 'px';
    holeEl.style.width = (r.width + pad * 2) + 'px';
    holeEl.style.height = (r.height + pad * 2) + 'px';
  }

  function positionTip(target) {
    if (!tipEl) return;
    const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
    if (target === 'center') {
      tipEl.style.top = Math.max(14, (window.innerHeight - th) / 2) + 'px';
      tipEl.style.left = Math.max(14, (window.innerWidth - tw) / 2) + 'px';
      return;
    }
    const r = target.getBoundingClientRect();
    const margin = 14;
    const spaceBelow = window.innerHeight - r.bottom;
    const spaceAbove = r.top;
    const spaceRight = window.innerWidth - r.right;
    const spaceLeft = r.left;
    // A tall, narrow target (e.g. a sidebar) needs a side placement —
    // "below"/"above" would either run off-screen or land the tip on top
    // of the very thing being spotlighted, since the target's own height
    // can exceed the tip's. Wide targets (nav/toolbars) keep below/above.
    const tall = r.height > r.width * 1.3;
    const candidates = tall
      ? [['right', spaceRight >= tw + margin], ['left', spaceLeft >= tw + margin], ['below', spaceBelow >= th + margin], ['above', spaceAbove >= th + margin]]
      : [['below', spaceBelow >= th + margin], ['above', spaceAbove >= th + margin], ['right', spaceRight >= tw + margin], ['left', spaceLeft >= tw + margin]];
    const placement = (candidates.find(c => c[1]) || candidates[0])[0];

    let top, left;
    if (placement === 'below') { top = r.bottom + margin; left = r.left + r.width / 2 - tw / 2; }
    else if (placement === 'above') { top = r.top - th - margin; left = r.left + r.width / 2 - tw / 2; }
    else if (placement === 'right') { left = r.right + margin; top = r.top + r.height / 2 - th / 2; }
    else { left = r.left - tw - margin; top = r.top + r.height / 2 - th / 2; }

    top = Math.min(Math.max(top, margin), window.innerHeight - th - margin);
    left = Math.min(Math.max(left, margin), window.innerWidth - tw - margin);
    tipEl.style.top = top + 'px';
    tipEl.style.left = left + 'px';
  }

  function endTour() {
    clearSpotlight();
    if (tipEl) { tipEl.remove(); tipEl = null; }
    window.removeEventListener('resize', onReposition);
    window.removeEventListener('scroll', onReposition, true);
    if (currentPage) { try { localStorage.setItem(tourKeyFor(currentPage), '1'); } catch (e) {} }
    currentSteps = null;
    currentPage = null;
  }

  function onReposition() {
    if (currentTarget) { positionTip(currentTarget); positionHole(currentTarget); }
  }

  function renderStep(idx) {
    if (!currentSteps || idx >= currentSteps.length) { endTour(); return; }
    const step = currentSteps[idx];
    const target = step.resolve();
    if (!target) { renderStep(idx + 1); return; }

    clearSpotlight();
    currentTarget = target;
    if (target !== 'center') target.scrollIntoView({ block: 'center', behavior: 'smooth' });

    if (!holeEl) {
      holeEl = document.createElement('div');
      holeEl.id = 'ews-tour-hole';
      document.body.appendChild(holeEl);
    }
    positionHole(target);

    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.id = 'ews-tour-tip';
      document.body.appendChild(tipEl);
    }
    // Last = last of the steps that resolved when the tour started (a step
    // whose element isn't on screen is dropped, so numbering has no gaps).
    const isLast = idx === currentSteps.length - 1;
    const nextLabel = step.next ? step.next.label : (isLast ? 'Đã hiểu ✅' : 'Tiếp theo →');
    const skipLabel = step.next ? 'Kết thúc' : 'Bỏ qua';
    tipEl.innerHTML =
      '<div class="ews-tour-step">Show me around · ' + (idx + 1) + ' / ' + currentSteps.length + '</div>' +
      '<div class="ews-tour-title">' + step.icon + ' ' + step.title + '</div>' +
      '<div class="ews-tour-body">' + (step.bodyFn ? step.bodyFn() : step.body) + '</div>' +
      '<div class="ews-tour-foot">' +
        (idx > 0 ? '<button class="ews-tour-skip" id="ews-tour-back-btn">← Quay lại</button>' : '') +
        '<span style="flex:1"></span>' +
        (isLast && !step.next ? '' : '<button class="ews-tour-skip" id="ews-tour-skip-btn">' + skipLabel + '</button>') +
        '<button class="ews-tour-next" id="ews-tour-next-btn">' + nextLabel + '</button>' +
      '</div>';

    document.getElementById('ews-tour-next-btn').addEventListener('click', function () {
      if (step.next) { endTour(); location.assign(step.next.href); return; }
      if (isLast) endTour(); else renderStep(idx + 1);
    });
    const backBtn = document.getElementById('ews-tour-back-btn');
    if (backBtn) backBtn.addEventListener('click', function () { renderStep(idx - 1); });
    const skipBtn = document.getElementById('ews-tour-skip-btn');
    if (skipBtn) skipBtn.addEventListener('click', endTour);

    // Wait a frame so the tip has real dimensions before positioning.
    requestAnimationFrame(function () { positionTip(target); positionHole(target); });
  }

  // Starts the tour for the CURRENT page (or a given page override, mostly
  // useful for testing/replay from elsewhere). No-op if that page has no
  // tour defined.
  function start(pageOverride) {
    const page = pageOverride || currentTourPage();
    const steps = PAGE_TOURS[page];
    if (!steps) return;
    endTour(); // reset any stale state before a fresh run
    currentSteps = steps.filter(function (s) { try { return !!s.resolve(); } catch (e) { return false; } });
    if (!currentSteps.length) { currentSteps = null; return; }
    currentPage = page;
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    renderStep(0);
  }

  function reset(pageOverride) {
    const page = pageOverride || currentTourPage();
    try { localStorage.removeItem(tourKeyFor(page)); } catch (e) {}
  }

  // Whether a page has a tour — page-help.js offers "Xem hướng dẫn từng
  // bước" only then.
  function has(page) { return !!PAGE_TOURS[page]; }

  // Once per browser per page, logged-in users only. It goes first in the
  // shared login-popup queue (highest priority) so a brand-new student walks
  // the tour before any goal-setup / badge / review modal appears;
  // #ews-tour-tip is removed by endTour(), which releases the queue slot.
  // Content that loads after mount (test lists come from the API): wait for
  // it, up to 6 s, so the tour doesn't drop the steps that point at it.
  const PAGE_READY = {
    'dashboard.html': '#vocabSidebar',
    'reading.html': '#tests-wrapper .tid-card, .rd-load-error-title',
    'listening.html': '#tests-wrapper .tid-card, .rd-load-error-title',
  };
  function whenReady(page, cb) {
    const sel = PAGE_READY[page];
    const t0 = Date.now();
    (function poll() {
      if (!sel || document.querySelector(sel) || Date.now() - t0 > 6000) cb();
      else setTimeout(poll, 250);
    })();
  }

  // ?tour=1 (the previous page's "Đi tới …" button) starts it regardless.
  function takeTourParam() {
    const params = new URLSearchParams(location.search);
    if (params.get('tour') !== '1') return false;
    params.delete('tour');
    const qs = params.toString();
    try { history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '') + location.hash); } catch (e) {}
    return true;
  }

  function autoStart(page) {
    if (!PAGE_TOURS[page]) return;
    const chained = takeTourParam();
    let seen = false;
    try { seen = localStorage.getItem(tourKeyFor(page)) === '1'; } catch (e) {}
    const loggedIn = window.AuthService && window.AuthService.isLoggedIn && window.AuthService.isLoggedIn();
    if (!loggedIn || (seen && !chained)) return;
    setTimeout(function () {
      whenReady(page, function () {
        if (window.PopupQueue) {
          window.PopupQueue.enqueue({
            id: 'onboarding-tour', priority: 60, until: '#ews-tour-tip',
            show: function () { start(page); }
          });
        } else {
          start(page);
        }
      });
    }, 900);
  }

  // ── "Show me around" on a student's first 3 logins ─────────────────────
  // loginCount comes from the login response (backend authService
  // issueLoginToken). Offered once per login, on the home page; "Không hiện
  // lại" stops it for good on this browser.
  function loginTourState() {
    const u = tourUser();
    if (!u || u.role !== 'student') return null;
    const n = Number(u.loginCount) || 0;
    if (n < 1 || n > 3) return null;
    const uid = String(u.id || u._id || u.username || '');
    try {
      if (localStorage.getItem('ews_tour_optout_' + uid) === '1') return null;
      if (localStorage.getItem('ews_tour_login_' + uid) === String(n)) return null;
    } catch (e) { return null; }
    return { uid: uid, n: n };
  }

  function showLoginOffer(st) {
    try { localStorage.setItem('ews_tour_login_' + st.uid, String(st.n)); } catch (e) {}
    endTour();
    holeEl = document.createElement('div');
    holeEl.id = 'ews-tour-hole';
    document.body.appendChild(holeEl);
    positionHole('center');
    tipEl = document.createElement('div');
    tipEl.id = 'ews-tour-tip';
    tipEl.innerHTML =
      '<div class="ews-tour-step">Lần đăng nhập ' + st.n + ' / 3</div>' +
      '<div class="ews-tour-title">🧭 Show me around</div>' +
      '<div class="ews-tour-body">Làm quen với web trong 2 phút: các mục trên menu, cách dùng <b>Sổ từ vựng</b>, trang <b>Reading</b> và <b>Listening</b> — kể cả các tính năng mới.</div>' +
      '<div class="ews-tour-foot">' +
        '<button class="ews-tour-skip" id="ews-tour-never-btn">Không hiện lại</button>' +
        '<span style="flex:1"></span>' +
        '<button class="ews-tour-skip" id="ews-tour-later-btn">Để sau</button>' +
        '<button class="ews-tour-next" id="ews-tour-go-btn">Bắt đầu 🚀</button>' +
      '</div>';
    document.body.appendChild(tipEl);
    currentTarget = 'center';
    window.addEventListener('resize', onReposition);
    requestAnimationFrame(function () { positionTip('center'); });
    document.getElementById('ews-tour-go-btn').addEventListener('click', function () { whenReady('dashboard.html', function () { start('dashboard.html'); }); });
    document.getElementById('ews-tour-later-btn').addEventListener('click', endTour);
    document.getElementById('ews-tour-never-btn').addEventListener('click', function () {
      try { localStorage.setItem('ews_tour_optout_' + st.uid, '1'); } catch (e) {}
      endTour();
    });
  }

  function maybeOfferLoginTour() {
    const st = loginTourState();
    if (!st) return;
    setTimeout(function () {
      if (window.PopupQueue) {
        window.PopupQueue.enqueue({ id: 'onboarding-tour', priority: 60, until: '#ews-tour-tip', show: function () { showLoginOffer(st); } });
      } else {
        showLoginOffer(st);
      }
    }, 900);
  }

  // autoStart: for React app pages, which decide when their content is ready
  // pending: a tour is on screen or the login offer is due — other first-visit
  // popups (shell.js autoShowLearningPopup) hold back.
  function pending() { return !!document.getElementById('ews-tour-tip') || !!loginTourState(); }
  window.EWSTour = { start, reset, has, autoStart, pending, offerLoginTour: maybeOfferLoginTour };

  // ── Auto-start (once per browser per page, logged-in users only) + the
  // always-available "replay" button nav.js injects hidden by default —
  // revealed here only on pages that actually have a tour, independent of
  // whether this browser already auto-saw it once. ───────────────────────
  document.addEventListener('DOMContentLoaded', function () {
    const page = currentTourPage();
    const steps = PAGE_TOURS[page];

    // ⚙️ → Show me around: this page's tour, else the whole-site tour.
    const btn = document.getElementById('globalTourBtn');
    if (btn && window.AuthService && window.AuthService.isLoggedIn && window.AuthService.isLoggedIn()) {
      btn.style.display = '';
      // Read on click: inside the React app the page can have changed since
      btn.addEventListener('click', function () {
        const p = currentTourPage();
        start(PAGE_TOURS[p] ? p : 'dashboard.html');
      });
    }
    if (!steps) return;

    // Opened straight onto one test/section (homework card, shared link):
    // the student came to do that item — a tour of the list screen would
    // cover its "Chọn chế độ" popup. Not marked seen: it runs on the next
    // ordinary visit. route-params.js loads after this file but before
    // DOMContentLoaded, so it is there by now.
    if (window.RouteParams && window.RouteParams.openedOnItem && window.RouteParams.openedOnItem()) return;
    if (/^\/app(\/|$)/.test(location.pathname) && !/^\/app\/?(dashboard\/?)?$/.test(location.pathname)) return;
    // Home page: the whole-site tour is offered on the first 3 logins
    // (or chained back here with ?tour=1), not once per browser.
    if (page === 'dashboard.html') {
      if (takeTourParam()) setTimeout(function () { whenReady(page, function () { start(page); }); }, 900);
      else maybeOfferLoginTour();
      return;
    }
    autoStart(page);
  });
})();
