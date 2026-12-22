import { useEffect, useRef, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../utils/api';
import { useToast } from '../../contexts/ToastContext';
import Modal from '../../components/Modal';
import { FEAT_INFO } from './featInfo';
import ClassInfoCard from './ClassInfoCard';
import HomeworkCard from './HomeworkCard';
import WeaknessCard from './WeaknessCard';
import TodaysLesson from './TodaysLesson';
import ArenaCard from './ArenaCard';
import LevelBooksCard from './LevelBooksCard';
import RoadmapTodayCard from './RoadmapTodayCard';
import PushPromptCard from './PushPromptCard';
import { hasPremiumAccess } from '../../utils/plan';
import { bindDict, openUpgrade } from '../../utils/shell';
import { useStreakFace } from '../../utils/streak';

const SKILL_CARDS = [
  { href: '/app/reading', icon: 'fa-book-open', label: 'Reading' },
  { href: '/app/listening', icon: 'fa-headphones', label: 'Listening' },
  { href: '/app/writing', icon: 'fa-pen-nib', label: 'Writing' },
  { href: '/app/speaking', icon: 'fa-microphone', label: 'Speaking' },
  { href: '/app/writing-practice', icon: 'fa-dumbbell', label: 'Luyện viết' },
];

const FEAT_CHIPS = [
  { icon: 'fa-file-import', label: 'Nhập hàng loạt', key: 'bulk-import' },
  { icon: 'fa-fire-alt', label: 'Cách tính lửa', key: 'streak' },
  { icon: 'fa-book-open', label: 'Paraphrase Cambridge', key: 'paraphrase' },
  { icon: 'fa-hammer', label: 'Búa Daniel', key: 'hammer' },
];

// Free-plan students only (staff + trial accounts have full access). Vocab,
// BXH, Lớp học stay free; the banner names what Premium unlocks.
function PremiumBanner() {
  if (hasPremiumAccess()) return null;
  return (
    <div id="dash-premium-banner" className="dash-callout is-premium">
      <span className="dash-callout-ic" aria-hidden="true">⭐</span>
      <div className="dash-callout-body">
        <b>Hết 3 ngày dùng thử — nâng cấp Premium để mở khóa Reading, Listening, Writing, Speaking & Full Mock Test</b>
        <span>Từ vựng, Bảng xếp hạng, Đấu trường, Lớp học vẫn miễn phí. Premium: full test Reading · Listening · chấm Writing/Speaking · khóa học · ngân hàng đề cập nhật thường xuyên</span>
      </div>
      <button type="button" className="dash-callout-go" onClick={() => openUpgrade()}>Upgrade Premium</button>
    </div>
  );
}

// Top of the home view: who and when, plus a one-line "today" summary that
// jumps to the card it names. Display name: lastName is the given name (Tên).
const WEEKDAY = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
function hello(h) {
  if (h < 11) return 'Chào buổi sáng';
  if (h < 14) return 'Chào buổi trưa';
  if (h < 18) return 'Chào buổi chiều';
  return 'Chào buổi tối';
}
function DashGreeting({ stats, homework }) {
  const [now] = useState(() => new Date());
  const user = window.AuthService?.getUser?.() || null;
  const name = (user && (user.lastName || user.firstName || user.username)) || '';
  const open = (homework?.data?.assignments || []).filter(a => a.status !== 'completed').length;
  const streak = stats?.streak ?? null;
  const jump = (id) => (e) => {
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  return (
    <div className="dash-greet">
      <div className="dash-greet-text">
        <div className="dash-greet-date">{WEEKDAY[now.getDay()]}, {now.getDate()}/{now.getMonth() + 1}/{now.getFullYear()}</div>
        <h1 className="dash-greet-title">{hello(now.getHours())}{name ? <>, <span className="dash-greet-name">{name}</span></> : null} 👋</h1>
        <p className="dash-greet-sub">Mỗi ngày một chút — học xong việc hôm nay rồi luyện thêm kỹ năng bên dưới.</p>
      </div>
      <div className="dash-greet-chips">
        {streak !== null && (
          <a className={`dash-greet-chip${streak > 0 ? ' is-fire' : ''}`} href="#dash-vocab" onClick={jump('dash-vocab')}>
            <i className="fas fa-fire" /> <b>{streak}</b> lửa chuỗi
          </a>
        )}
        {open > 0 && (
          <a className="dash-greet-chip is-hw" href="#homework-card" onClick={jump('homework-card')}>
            <i className="fas fa-list-check" /> <b>{open}</b> bài tập chưa xong
          </a>
        )}
      </div>
    </div>
  );
}

function WeeklyProgress({ days }) {
  return (
    <div className="dan-week">
      <div className="dan-week-title">Tiến độ 7 ngày qua</div>
      <div className="dan-week-row">
        {(days || []).map(d => (
          <div key={d.key} className={`dan-week-day${d.isToday ? ' today' : ''}`}>
            <div className="dan-week-dot" data-lvl={d.level} title={`${d.key}: ${d.count} bài`}>{d.count > 0 ? '✓' : ''}</div>
            <span>{d.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function StreakCard({ stats, weekDays, onUseHammer, hammerBusy, onFlameRules }) {
  const { streak = 0, streakHammers = 0, canUseHammer = false } = stats || {};
  const { state, mascot, fire, num } = useStreakFace(stats);
  return (
    <div className={`dan-streak-card${state.mood === 'angry' ? ' is-angry' : state.mood === 'sad' ? ' is-sad' : ''}`}>
      <div className="dan-streak-top">
        <div className="dan-mascot" ref={mascot}>🐼</div>
        <div className="dan-streak-info">
          <div className="dan-streak-badge">
            <span className="dan-fire" ref={fire}><i className="fas fa-fire" /></span>
            <span className="dan-streak-num" ref={num}>{stats ? streak : '–'}</span>
            <span className="dan-streak-label">lửa chuỗi</span>
            {streakHammers > 0 && (
              <span className="dan-hammer-badge" title="Búa Daniel">
                <img src="/img/buaDaniel.jpg" alt="Búa Daniel" className="dan-hammer-icon" />
                <span>{streakHammers}</span>
              </span>
            )}
          </div>
          <div className="dan-streak-msg">{stats ? state.msg : 'Đang tải...'}</div>
        </div>
      </div>
      <button type="button" className="dan-flame-rules-btn" onClick={onFlameRules}>
        <i className="fas fa-fire" /> Cách tính lửa <span className="dan-flame-rules-new">Mới</span>
      </button>
      {canUseHammer && (
        <button className="btn-use-hammer" style={{ display: 'inline-flex' }} onClick={onUseHammer} disabled={hammerBusy}>
          <img src="/img/buaDaniel.jpg" alt="" className="dan-hammer-icon" />
          Dùng búa Daniel — khôi phục streak vừa mất
        </button>
      )}
      <WeeklyProgress days={weekDays} />
    </div>
  );
}

export default function Welcome() {
  const { stats, loadStats, weekDays, loadWeek, homework, loadHomework, openGuide, lessons, books, loadBooks } = useOutletContext();
  // the IELTS 6+ / 7+ reminder shows today's counts — refresh them on coming back home
  // (first visit: Dashboard is loading them already)
  const booksLoaded = !!books;
  useEffect(() => { if (booksLoaded) loadBooks(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const toast = useToast();
  const [infoKey, setInfoKey] = useState(null);
  const [hammerBusy, setHammerBusy] = useState(false);
  const info = infoKey && FEAT_INFO[infoKey];

  useEffect(() => { bindDict('book-welcome', 'dashboard-home'); }, []);

  // 🎯 goal banner (js/learning-popups.js): in the home column while it is
  // shown, back on top of #view-mybook for the notebook screens after
  const goalSlot = useRef(null);
  useEffect(() => {
    const slot = goalSlot.current;
    const b = document.getElementById('lp-goal-banner');
    if (slot && b && b.parentNode !== slot) slot.appendChild(b);
    return () => {
      const banner = document.getElementById('lp-goal-banner') || slot?.querySelector('#lp-goal-banner');
      const view = document.getElementById('view-mybook');
      if (banner && view && banner.parentNode === slot) view.insertBefore(banner, view.firstChild);
    };
  }, []);

  // /dashboard?focus=homework-card (nav.js homework reminders): the card
  // appears once the homework has loaded
  const [params] = useSearchParams();
  const focus = params.get('focus');
  const hwReady = !!homework;
  useEffect(() => {
    if (!focus || !hwReady) return undefined;
    const t = setTimeout(() => document.getElementById(focus)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    return () => clearTimeout(t);
  }, [focus, hwReady]);

  // The colourful skill tiles come from playful.js, like on the static pages
  const [richSkills] = useState(() => !!window.Mascot?.renderSkillCards);
  useEffect(() => { if (richSkills) window.Mascot.renderSkillCards(); }, [richSkills]);

  async function useHammer() {
    setHammerBusy(true);
    try {
      const d = await apiFetch('/user/streak/use-hammer', { method: 'POST' });
      toast(`🔨 Đã khôi phục chuỗi ${d.streak} 🔥!`, 'success');
      await loadStats();
      loadWeek();
    } catch (err) {
      toast(err.message || 'Không thể dùng búa lúc này', 'error');
    } finally {
      setHammerBusy(false);
    }
  }

  return (
    <div id="book-welcome" className="dash-home">
      <div className="dash-home-inner">
        <DashGreeting stats={stats} homework={homework} />
        <PremiumBanner />
        {/* js/learning-popups.js puts the "Bạn chưa đặt mục tiêu" banner here */}
        <div id="dash-goal-slot" ref={goalSlot} />

        {/* ── Việc hôm nay: lộ trình, phiên từ vựng, lớp + bài tập ── */}
        <RoadmapTodayCard />
        <PushPromptCard />
        <LevelBooksCard books={books} />
        {/* 🏫 class + 📚 homework cards — render nothing for a student in no class */}
        <ClassInfoCard />
        <HomeworkCard homework={homework} reload={loadHomework} />

        {/* ── Từ vựng ── */}
        <section className="dash-vocab-hero" aria-labelledby="dash-vocab-title">
          <div className="dash-vocab-hero-head dash-sec-head" id="dash-vocab">
            <div className="dash-vocab-hero-text dash-sec-text">
              <h2 className="dash-vocab-hero-title dash-sec-title" id="dash-vocab-title"><span className="dash-sec-ic" aria-hidden="true"><i className="fas fa-book-bookmark" /></span>Sổ từ vựng thông minh</h2>
              <p className="dash-vocab-hero-sub dash-sec-sub">Chọn sổ ở cột bên trái để xem từ và luyện tập — hệ thống tự nhắc ôn đúng “giờ vàng”.</p>
              <p className="dash-vocab-hero-sub dash-sec-sub dash-mob-hint">
                <i className="fas fa-hand-pointer" /> Bấm <strong>Sổ từ</strong> bên dưới để chọn sổ, học Paraphrase hoặc Vocab Topics
              </p>
            </div>
            <a className="dash-vocab-hero-lb" href="/app/leaderboard">
              <i className="fas fa-ranking-star" /> Xem BXH vocab
            </a>
          </div>
          <div className="dash-vocab-hero-row">
            <StreakCard stats={stats} weekDays={weekDays} onUseHammer={useHammer} hammerBusy={hammerBusy} onFlameRules={() => setInfoKey('streak')} />
            <TodaysLesson lessons={lessons} />
            <ArenaCard />
          </div>
        </section>

        {/* ── Luyện kỹ năng: điểm yếu + 6 ô kỹ năng ── */}
        <section className="dash-skills" aria-labelledby="dash-skills-title">
          <div className="dash-sec-head">
            <div className="dash-sec-text">
              <h2 className="dash-sec-title" id="dash-skills-title"><span className="dash-sec-ic" aria-hidden="true"><i className="fas fa-bullseye" /></span>Luyện 4 kỹ năng</h2>
              <p className="dash-sec-sub">Bắt đầu từ điểm yếu nhất của bạn, hoặc chọn kỹ năng muốn luyện.</p>
            </div>
          </div>
          <WeaknessCard />
          {richSkills
            ? <div className="skill-cards" data-skill-cards />
            : (
              <div className="skills-explore-row">
                <span className="skills-explore-label">Khám phá:</span>
                {SKILL_CARDS.map(s => (
                  <a key={s.href} className="skills-explore-link" href={s.href}>
                    <i className={`fas ${s.icon}`} /> {s.label}
                  </a>
                ))}
              </div>
            )}
        </section>

        {/* ── Mẹo & hướng dẫn ── */}
        <footer className="dash-help">
          <span className="dash-help-label"><i className="fas fa-lightbulb" /> Mẹo dùng web:</span>
          <div className="feat-chip-row">
            {FEAT_CHIPS.map(c => (
              <button key={c.key} type="button" className="feat-chip" onClick={() => setInfoKey(c.key)}>
                <i className={`fas ${c.icon}`} /> {c.label}
              </button>
            ))}
          </div>
          <button className="btn btn-primary btn-sm dash-help-guide" onClick={openGuide}><i className="fas fa-book-open" /> Xem hướng dẫn chi tiết</button>
        </footer>
        {info && (
          <Modal
            title={<><i className={`fas ${info.icon}`} /> {info.title}</>}
            size={info.wide ? 'modal-md' : 'modal-sm'}
            onClose={() => setInfoKey(null)}
          >
            {info.body}
          </Modal>
        )}
      </div>
    </div>
  );
}
