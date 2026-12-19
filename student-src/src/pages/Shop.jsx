import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { siteConfirm, siteToast, usePets } from '../utils/shell';
import { canBuyItem, fmtUntil, maxQty, shopApi, takeHopeResult } from '../utils/shop';
import { useAuth } from '../contexts/AuthContext';
import { CosmeticsPanel, LevelChip, Price, XpBar } from '../components/ShopCosmetics';
import { useDialogMark } from '../utils/dialogs';

// 🔥 Cửa hàng lửa — /app/shop (js/shop.js). GET /shop gives the wallet, the
// active effects, items and linh thú; this page only sells. Using, walking a
// pet and selling back stay in the Kho đồ tab of the profile page.

const KHO = '/app/profile?tab=inventory';
const html = (__html) => ({ __html });

function GridSkeleton() {
  return [0, 1, 2].map((i) => <div className="shop-card shop-skel" key={i} />);
}

// One error card for the whole page (was one per section = 9 copies);
// "Thử lại" reloads only the shop data, not the page.
function LoadError({ onRetry }) {
  const [retrying, setRetrying] = useState(false);
  return (
    <div className="shop-empty shop-load-error" id="shop-load-error" role="alert">
      <span aria-hidden="true">😿</span> Không tải được cửa hàng.{' '}
      <button type="button" className="btn btn-ghost btn-sm" disabled={retrying}
        onClick={() => { setRetrying(true); Promise.resolve(onRetry()).finally(() => setRetrying(false)); }}>
        {retrying ? 'Đang tải…' : 'Thử lại'}
      </button>
    </div>
  );
}

// Sticky chips to jump between the long page's sections; the one on
// screen is highlighted.
function SectionNav({ sections }) {
  const [current, setCurrent] = useState(sections[0]?.[0]);
  const bar = useRef(null);
  const ids = sections.map((s) => s[0]).join(',');
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const seen = new Map();
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => seen.set(e.target.id, e.isIntersecting));
      const first = ids.split(',').find((id) => seen.get(id));
      if (first) setCurrent(first);
    }, { rootMargin: '-35% 0px -55% 0px' });
    ids.split(',').forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el); });
    return () => io.disconnect();
  }, [ids]);
  // keep the highlighted chip in view inside the horizontally scrolling bar
  useEffect(() => {
    const chip = bar.current?.querySelector(`[data-sec="${current}"]`);
    const row = bar.current;
    if (chip && row && row.scrollWidth > row.clientWidth) {
      row.scrollTo({ left: chip.offsetLeft - row.clientWidth / 2 + chip.offsetWidth / 2, behavior: 'smooth' });
    }
  }, [current]);
  const go = (id) => {
    setCurrent(id);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  return (
    <nav className="shop-secnav" aria-label="Các mục trong cửa hàng" ref={bar}>
      {sections.map(([id, label]) => (
        <button type="button" key={id} data-sec={id} className={`shop-secnav-chip${current === id ? ' is-on' : ''}`}
          aria-current={current === id ? 'true' : undefined} onClick={() => go(id)}>{label}</button>
      ))}
    </nav>
  );
}

function ItemIcon({ item }) {
  return item.image
    ? <img className="shop-emoji shop-emoji-img" src={item.image} alt="" aria-hidden="true" />
    : <span className="shop-emoji" aria-hidden="true">{item.emoji}</span>;
}

function Skill({ skill }) {
  if (!skill) return null;
  return <div className="shop-skill"><b>{skill.icon} {skill.name}</b><span>{skill.text}</span></div>;
}

function PetArt({ pets, id, look }) {
  return <span style={{ display: 'contents' }} dangerouslySetInnerHTML={html(pets ? pets.svg(id, '', look) : '')} />;
}

function Effect({ emoji, tone, title, children }) {
  return (
    <div className={`shop-effect${tone ? ` shop-effect--${tone}` : ''}`}>
      <span className="shop-effect-emoji">{emoji}</span>
      <div className="shop-effect-body"><b>{title}</b>{children}</div>
    </div>
  );
}

function Effects({ data, hopeResult }) {
  const e = data.effects || {};
  const towels = data.items.find((i) => i.key === 'towel')?.owned || 0;
  const hopeDone = e.hope ? Math.min(e.hope.base, e.hope.quota) : 0;
  const hasAny = e.hope || hopeResult || e.crownUntil || e.invisibleUntil || e.cakedUntil;
  if (!hasAny) return null;
  return (
    <div className="shop-effects" id="shop-effects">
      {e.hope && (
        <Effect emoji="🔨" tone="hope" title="Búa Hi Vọng đang chạy — 🔥 hôm nay ×2!">
          <div className="shop-progress"><span style={{ width: `${Math.round(hopeDone / e.hope.quota * 100)}%` }} /></div>
          <small>{hopeDone >= e.hope.quota
            ? `Đã đạt chỉ tiêu ${e.hope.quota} 🔥 — an toàn rồi, học thêm để nhân đôi tiếp nhé!`
            : `Đã kiếm ${hopeDone}/${e.hope.quota} 🔥 sau khi đập búa. Chưa đủ trước nửa đêm sẽ bị trừ ${e.hope.penalty} 🔥!`}</small>
        </Effect>
      )}
      {hopeResult && (hopeResult.success
        ? <Effect emoji="🎉" tone="win" title="Búa Hi Vọng thắng cược!"><small>Bạn kiếm được {hopeResult.base} 🔥 gốc và đã nhận gấp đôi.</small></Effect>
        : <Effect emoji="💥" tone="lose" title="Búa Hi Vọng thua cược…"><small>Chỉ kiếm được {hopeResult.base} 🔥 — chuỗi bị trừ {hopeResult.penalty} 🔥. Lần sau cố lên nhé!</small></Effect>)}
      {e.crownUntil && <Effect emoji="👑" title="Vương Miện Lửa"><small>Tên bạn đang phát sáng trên BXH — {fmtUntil(e.crownUntil)}.</small></Effect>}
      {e.invisibleUntil && <Effect emoji="👻" title="Áo Tàng Hình"><small>Người khác chỉ thấy "???" — {fmtUntil(e.invisibleUntil)}.</small></Effect>}
      {e.cakedUntil && (
        <Effect emoji="🎂" tone="cake" title={`Bạn bị ${e.cakedBy || 'ai đó'} úp bánh kem!`}>
          <small>
            Kem dính trên ảnh đại diện — {fmtUntil(e.cakedUntil)}.{' '}
            {towels
              ? <>Bạn có {towels} 🧽 Khăn Lau Diệu Kì — <a href={KHO}>lau ngay</a>!</>
              : 'Mua 🧽 Khăn Lau Diệu Kì để lau sạch, hoặc mua bánh ném trả đũa 😆'}
          </small>
        </Effect>
      )}
    </div>
  );
}

// The pet out walking: its skill, today's 🎁, Hộ Thể blocks left
function MyPet({ data, pets, opening, onGift, onFeed }) {
  const p = data.pet;
  if (!p) {
    const ownsAny = data.pets.some((x) => x.owned);
    return (
      <div className="shop-mypet" id="shop-mypet">
        <div className="shop-mypet-body">
          <b>🐾 {ownsAny ? 'Chưa có linh thú nào đi dạo' : 'Rước một linh thú về nhà nhé!'}</b>
          <small>{ownsAny
            ? <>Dắt một bé đi dạo ở <a href={KHO}>Kho đồ</a> để dùng kỹ năng của bé và nhận 🎁 quà mỗi ngày.</>
            : 'Mỗi linh thú có một kỹ năng riêng và mang 🎁 quà 🔥 về mỗi ngày bạn học bài.'}</small>
        </div>
      </div>
    );
  }
  const treats = data.items.find((i) => i.key === 'petTreat')?.owned || 0;
  const ginseng = data.items.find((i) => i.key === 'petGinseng')?.owned || 0;
  return (
    <div className="shop-mypet" id="shop-mypet">
      <span className="shop-mypet-art" aria-hidden="true"><span className="ews-pet is-walking shop-pet-preview"><PetArt pets={pets} id={p.id} look={{ acc: p.acc, lv: p.lv?.level }} /></span></span>
      <div className="shop-mypet-body">
        <b>🐾 {p.name} đang đi dạo cùng bạn <LevelChip lv={p.lv} /></b>
        <Skill skill={p.skill} />
        <div className="cos-pet-lv">
          <XpBar lv={p.lv} />
          <div className="cos-pet-lv-row">
            <small>
              Bé nhận 1 XP cho mỗi 🔥 bạn học được. Quà mỗi ngày hiện là <b>{p.giftRange?.[0]}–{p.giftRange?.[1]} 🔥</b>
              {p.giftBonus ? ` (+${p.giftBonus} nhờ cấp)` : ''} · {Math.round((p.drop || 0) * 100)}% rơi vật phẩm.
            </small>
            {treats > 0
              ? <button type="button" className="btn btn-ghost btn-sm" data-feed onClick={() => onFeed('petTreat')}>🍪 Cho ăn (còn {treats})</button>
              : <a className="btn btn-ghost btn-sm" href="#shop-items">🍪 Mua Bánh Thưởng</a>}
            {ginseng > 0 && <button type="button" className="btn btn-ghost btn-sm" data-feed-ginseng onClick={() => onFeed('petGinseng')}>🌿 Nhân sâm (còn {ginseng})</button>}
          </div>
        </div>
        <div className="shop-mypet-status">
          {p.gift === 'ready' && <button type="button" className="btn btn-primary btn-sm shop-gift-btn" data-pet-gift disabled={opening} onClick={onGift}>🎁 Mở quà hôm nay</button>}
          {p.gift === 'claimed' && <span className="shop-gift-done">✓ Đã mở quà hôm nay — mai lại có nhé</span>}
          {p.gift !== 'ready' && p.gift !== 'claimed' && <span className="shop-gift-wait">🎁 Học 1 bài kiếm 🔥 đầu tiên hôm nay là bé mang quà về</span>}
          {p.guard && (
            <span className="shop-guard">
              {p.guard.reflect ? '⚡' : '🛡️'} Hộ thể hôm nay: còn <b>{Math.max(0, p.guard.max - p.guard.used)}/{p.guard.max}</b> lần chặn bánh
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function ItemCard({ item: i, wallet, onBuy }) {
  const full = i.maxOwned && i.owned >= i.maxOwned;
  return (
    <article className={`shop-card shop-card--${i.key}`}>
      <div className="shop-card-top">
        <ItemIcon item={i} />
        <div className="shop-card-head">
          <h3>{i.name}</h3>
          <span className={`shop-owned${i.owned ? ' has' : ''}`}>Đang có: <b>{i.owned}</b>{i.maxOwned ? `/${i.maxOwned}` : ''}</span>
        </div>
      </div>
      <p>{i.description}</p>
      <div className="shop-card-actions">
        <button type="button" className="btn btn-primary btn-sm" data-buy={i.key} disabled={!canBuyItem(i, wallet)} onClick={() => onBuy(i)}>
          {full ? 'Đã đầy' : <>Mua · <Price entry={i} /></>}
        </button>
        {i.owned > 0 && <a className="btn btn-ghost btn-sm" href={KHO}>🎒 Mở kho</a>}
      </div>
    </article>
  );
}

function PetCard({ pet: p, data, pets, onBuy }) {
  const active = data.activePet === p.id;
  const along = !active && (data.walkPets || []).includes(p.id);
  const resting = (active || along) && pets?.isResting?.();
  const cls = ['shop-card', 'shop-pet', p.tier && `shop-pet--${p.tier}`, p.legendary && 'shop-pet--legend', active && 'is-active', p.owned && 'is-owned'];
  return (
    <article className={cls.filter(Boolean).join(' ')}>
      {p.tails > 0 && <span className="shop-tails" title={`${p.tails} đuôi`}>{p.tails} đuôi</span>}
      <div className="shop-pet-stage"><div className="ews-pet is-walking shop-pet-preview"><PetArt pets={pets} id={p.id} /></div></div>
      <h3>
        {p.name}
        {p.legendary && <> <span className="shop-legend-tag">Huyền thoại</span></>}
        {p.owned && <> <span className="shop-tag">Của bạn</span></>}
        {p.owned && p.lv?.level > 1 && <> <LevelChip lv={p.lv} /></>}
      </h3>
      <p>{p.description}</p>
      <Skill skill={p.skill} />
      <div className="shop-card-actions">
        {!p.owned && (
          <button type="button" className="btn btn-primary btn-sm" data-buy-pet={p.id} disabled={data.wallet < p.price} onClick={() => onBuy(p)}>Mua · <Price entry={p} /></button>
        )}
        {p.owned && resting && <span className="shop-resting">💤 Đang nghỉ hôm nay</span>}
        {p.owned && active && !resting && <span className="shop-walking">👑 Dẫn đầu đi dạo</span>}
        {p.owned && along && !resting && <span className="shop-walking">✓ Đang đi dạo cùng</span>}
        {p.owned && <a className="btn btn-ghost btn-sm" href={KHO}>🎒 Trong kho</a>}
      </div>
    </article>
  );
}

function PetGrid({ id, list, data, pets, onBuy }) {
  return (
    <div className="shop-grid shop-grid--pets" id={id} aria-busy={data ? undefined : 'true'}>
      {!data && <GridSkeleton />}
      {data && list.filter((p) => p.owned || p.listed !== false).map((p) => <PetCard key={p.id} pet={p} data={data} pets={pets} onBuy={onBuy} />)}
    </div>
  );
}

// 🎉 The best running event: discount, what it covers, countdown, its event-only items
const SCOPE_LABEL = { all: 'mọi món', items: 'vật phẩm', pets: 'linh thú', cosmetics: 'đồ trang trí' };
function EventBanner({ events, cosmetics }) {
  if (!events?.length) return null;
  const e = events[0];
  const featured = (cosmetics || []).filter((c) => e.featured?.includes(c.key));
  return (
    <div className="shop-event" id="shop-event">
      <span className="shop-event-emoji" aria-hidden="true">{e.emoji}</span>
      <div className="shop-event-body">
        <b>Sự kiện {e.name}{e.discountPct ? ` — giảm ${e.discountPct}% ${SCOPE_LABEL[e.scope] || ''}` : ''}!</b>
        <small>
          Kết thúc {fmtUntil(e.endAt)}.
          {featured.length > 0 && <> Hàng giới hạn chỉ bán dịp này: {featured.map((c) => c.name).join(', ')} — xem ở mục <a href="#shop-cosmetics">Trang trí</a>.</>}
          {events.length > 1 && <> (+{events.length - 1} sự kiện khác đang chạy)</>}
        </small>
      </div>
    </div>
  );
}

function QtyDialog({ item, wallet, onClose, onConfirm }) {
  const [max] = useState(() => maxQty(item, wallet));
  const [text, setText] = useState('1');
  const input = useRef(null);
  const n = parseInt(text, 10);
  const qty = Math.min(max, Math.max(1, Number.isNaN(n) ? 1 : n));
  const presets = [5, 10].filter((v) => v < max);
  const confirm = () => { onClose(); onConfirm(qty); };
  useDialogMark();

  useEffect(() => {
    const trigger = document.activeElement;
    input.current?.focus();
    input.current?.select();
    return () => trigger?.focus?.();
  }, []);

  return (
    <div className="modal-overlay shop-qty-modal" data-ews-dialog=""
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="modal-box modal-sm" role="dialog" aria-modal="true" aria-labelledby="shop-qty-title">
        <div className="modal-body shop-qty-body">
          <ItemIcon item={item} />
          <h3 id="shop-qty-title">Mua {item.name}</h3>
          <div className="shop-qty" role="group" aria-label="Số lượng">
            <button type="button" className="shop-qty-btn" data-step="-1" aria-label="Bớt 1" disabled={qty <= 1} onClick={() => setText(String(qty - 1))}>−</button>
            <input ref={input} type="number" className="shop-qty-input" inputMode="numeric" min="1" max={max} value={text} aria-label="Số lượng"
              onChange={(e) => setText(e.target.value)}
              onBlur={() => setText(String(qty))}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); confirm(); } }} />
            <button type="button" className="shop-qty-btn" data-step="1" aria-label="Thêm 1" disabled={qty >= max} onClick={() => setText(String(qty + 1))}>+</button>
          </div>
          <div className="shop-qty-presets">
            {presets.map((v) => <button type="button" className="btn btn-ghost btn-sm" data-set={v} key={v} onClick={() => setText(String(v))}>{v}</button>)}
            {max > 1 && <button type="button" className="btn btn-ghost btn-sm" data-set={max} onClick={() => setText(String(max))}>Tối đa ({max})</button>}
          </div>
          <p className="shop-qty-total">{qty} × 🔥 {item.price} = <b>🔥 {qty * item.price}</b><span>Ví còn lại: 🔥 {wallet - qty * item.price}</span></p>
          <small className="shop-qty-note">Tối đa {max}{item.maxOwned ? ` (giữ tối đa ${item.maxOwned})` : ''} · chuỗi không bị trừ.</small>
        </div>
        <div className="modal-footer" style={{ justifyContent: 'center' }}>
          <button type="button" className="btn btn-ghost" data-cancel onClick={onClose}>Hủy</button>
          <button type="button" className="btn btn-primary" data-ok onClick={confirm}>Mua {qty} · 🔥 {qty * item.price}</button>
        </div>
      </div>
    </div>
  );
}

export default function Shop() {
  const pets = usePets();
  const { user } = useAuth() || {};
  const myName = user ? (`${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username) : '';
  const [{ data, hopeResult, failed }, setState] = useState({ data: null, hopeResult: null, failed: false });
  const [buying, setBuying] = useState(null);
  const [openingGift, setOpeningGift] = useState(false);
  const busy = useRef(false);

  const load = useCallback(() => shopApi('GET', '/shop').then((d) => {
    if (d?.success) setState({ data: d, hopeResult: takeHopeResult(d.effects), failed: false });
    else setState((s) => ({ ...s, failed: true }));
  }), []);

  useEffect(() => { load(); }, [load]);

  // Wiped from the cake popup, or the walking pet's 🎁 was opened / it
  // was fed a 🍪 by clicking it
  useEffect(() => {
    const reload = () => load();
    document.addEventListener('ews:cake-wiped', reload);
    document.addEventListener('ews:pet-gift', reload);
    document.addEventListener('ews:pet-fed', reload);
    return () => {
      document.removeEventListener('ews:cake-wiped', reload);
      document.removeEventListener('ews:pet-gift', reload);
      document.removeEventListener('ews:pet-fed', reload);
    };
  }, [load]);

  // The walking pet's "Thả bánh" button follows the 🍪 count here
  const treatsOwned = data?.items?.find((i) => i.key === 'petTreat')?.owned;
  useEffect(() => { if (treatsOwned != null) window.Pets?.setTreats?.(treatsOwned); }, [treatsOwned]);
  const ginsengOwned = data?.items?.find((i) => i.key === 'petGinseng')?.owned;
  useEffect(() => { if (ginsengOwned != null) window.Pets?.setGinseng?.(ginsengOwned); }, [ginsengOwned]);

  function after(d, okMsg) {
    busy.current = false;
    if (!d?.success) {
      siteToast(d?.message || 'Không thực hiện được, thử lại nhé.', 'error');
      return load();
    }
    if (okMsg) siteToast(okMsg, 'success');
    try { window.Mascot?.hop?.('cheer'); } catch { /* decoration only */ }
    return load();
  }

  function openBuyItem(item) {
    if (!busy.current) setBuying(item);
  }

  function buyItem(item, qty) {
    busy.current = true;
    shopApi('POST', '/shop/buy', { kind: 'item', key: item.key, qty }).then((d) => {
      after(d, `${item.emoji} Đã mua ${qty > 1 ? `${qty} ` : ''}${item.name} — cất trong Kho đồ (trang cá nhân).`);
    });
  }

  function buyPet(p) {
    if (busy.current) return;
    const note = p.legendary ? ' Cả hệ thống sẽ được thông báo khi bạn rước linh thú huyền thoại này 🔥' : '';
    siteConfirm(`Rước ${p.name} về?`, `Trừ ${p.price} 🔥 trong ví lửa (chuỗi không bị trừ).${note}`, 'Mua', () => {
      busy.current = true;
      shopApi('POST', '/shop/buy', { kind: 'pet', key: p.id }).then((d) => {
        if (d?.success) window.Pets?.setActive?.(d.activePet);
        // Everyone else gets it from the feed poll; the buyer sees it now
        if (d?.success && p.legendary) window.ShopFeed?.legend?.({ type: 'buy', self: true, petId: p.id });
        after(d, `🐾 ${p.name} đã về nhà với bạn!`);
      });
    });
  }

  // The button comes back after a failure, so the student can try again
  function openGift() {
    if (busy.current) return;
    busy.current = true;
    setOpeningGift(true);
    shopApi('POST', '/shop/pet-gift').then((d) => {
      if (d?.success) window.Pets?.giftOpened?.();
      return after(d, d?.success
        ? `🎁 ${d.petName} mang về +${d.flames} 🔥${d.item ? ` và ${d.item.emoji} ${d.item.name} (đã vào Kho đồ)` : ''}!`
        : '');
    }).finally(() => setOpeningGift(false));
  }

  function buyCosmetic(c) {
    if (busy.current) return;
    siteConfirm(`Mua ${c.name}?`, `Trừ ${c.price} 🔥 trong ví lửa. Đồ trang trí là của bạn mãi mãi (không bán lại được).`, 'Mua', () => {
      busy.current = true;
      shopApi('POST', '/shop/buy', { kind: 'cosmetic', key: c.key }).then((d) => {
        if (d?.success && c.slot === 'petAcc') window.Pets?.setLook?.({ acc: d.equipped?.petAcc, lv: data?.pet?.lv?.level });
        after(d, `${c.emoji} Đã mua ${c.name}!${d?.equipped?.[c.slot] === c.key ? ' Đang đeo luôn rồi nè.' : ' Bấm "Đeo" để dùng.'}`);
      });
    });
  }

  function equip(slot, key) {
    if (busy.current) return;
    busy.current = true;
    shopApi('POST', '/shop/equip', { slot, key }).then((d) => {
      if (d?.success && slot === 'petAcc') {
        window.Pets?.setLook?.({ acc: d.equipped?.petAcc, lv: data?.pet?.lv?.level });
        window.Pets?.refresh?.({ wake: false }); // a 🎀 taken off a companion
      }
      after(d, key ? '✨ Đã đeo — ra BXH xem thử nhé!' : 'Đã tháo.');
    });
  }

  function feed(key = 'petTreat') {
    if (busy.current) return;
    busy.current = true;
    const ginseng = key === 'petGinseng';
    shopApi('POST', '/shop/use', { key }).then((d) => {
      if (d?.success) window.Pets?.setLook?.({ acc: data?.pet?.acc, lv: d.lv?.level });
      after(d, d?.success
        ? (d.leveledUp ? `🎉 ${d.petName} ăn ${ginseng ? 'nhân sâm' : 'bánh'} xong lên cấp ${d.lv.level} luôn!`
          : ginseng ? `🌿 ${d.petName} ăn nhân sâm trăm năm — +${d.xpGain} XP!` : `🍪 ${d.petName} ăn ngon lành — +${d.xpGain} XP!`)
        : '');
    });
  }

  const allPets = data?.pets || [];
  const gridProps = { data, pets, onBuy: buyPet };
  const petTier = (tier) => allPets.filter((p) => (tier ? p.tier === tier : !p.tier) && (p.owned || p.listed !== false));
  // A tier with nothing on sale (and none owned) gets no section and no chip
  const tiers = [
    ['shop-sec-pets', '🐾 Linh thú', ''], ['shop-sec-trend', '🍊 Hot trend', 'trend'], ['shop-sec-than', '🐉 Thần thú', 'than'],
    ['shop-sec-vi', '🔥 Vĩ thú', 'vi'], ['shop-sec-su', '⚔️ Susano', 'susano'],
  ].filter(([, , tier]) => !data || petTier(tier).length);
  const sections = [
    ['shop-sec-items', '🧰 Vật phẩm'], ['shop-cosmetics', '🎨 Trang trí'],
    ...tiers.map(([id, label]) => [id, label]),
  ];
  const hasTier = (id) => tiers.some((t) => t[0] === id);
  const retry = () => load();

  return (
    <div className="et-shell shop-shell">
      <div className="et-hero shop-hero pf-hero pf-hero-orange" data-mascot="excited">
        <div className="pf-hero-body">
          <h1>Cửa hàng <span className="pf-tag">lửa 🔥</span></h1>
          <p className="pf-hero-sub">Mỗi 🔥 bạn kiếm được khi học được cộng vào cả <b>chuỗi</b> lẫn <b>ví lửa</b>. Mua sắm chỉ trừ ví — chuỗi và hạng trên BXH vẫn giữ nguyên.</p>
        </div>
      </div>

      <div className="shop-wallet" id="shop-wallet" aria-live="polite">
        <div className="shop-wallet-main">
          <span className="shop-wallet-label">Ví lửa của bạn</span>
          <span className="shop-wallet-value"><span className="shop-flame">🔥</span> <b id="shop-wallet-value">{data ? data.wallet : '…'}</b></span>
        </div>
        <div className="shop-wallet-side">
          <span>Chuỗi hiện tại: <b id="shop-streak">{data ? data.streak : '…'}</b> 🔥</span>
          <a className="btn btn-ghost btn-sm" href={KHO}>🎒 Kho đồ</a>
          <Link className="btn btn-ghost btn-sm" to="/leaderboard"><i className="fas fa-ranking-star" /> Xem BXH</Link>
        </div>
      </div>

      {failed && <LoadError onRetry={retry} />}
      {!data && failed ? null : (
        <>
          <SectionNav sections={sections} />

          {data && <EventBanner events={data.events} cosmetics={data.cosmetics} />}
          {data && <Effects data={data} hopeResult={hopeResult} />}
          {data && <MyPet data={data} pets={pets} opening={openingGift} onGift={openGift} onFeed={feed} />}

          <section className="shop-section" id="shop-sec-items">
            <h2 className="shop-h2"><span>🧰</span> Vật phẩm đua top</h2>
            <div className="shop-grid shop-grid--items" id="shop-items" aria-busy={data ? undefined : 'true'}>
              {!data && <GridSkeleton />}
              {data?.items.filter((i) => i.listed !== false).map((i) => <ItemCard key={i.key} item={i} wallet={data.wallet} onBuy={openBuyItem} />)}
            </div>
          </section>

          <section className="shop-section" id="shop-cosmetics">
            <h2 className="shop-h2"><span>🎨</span> Trang trí</h2>
            <p className="shop-sub">Khung avatar, hiệu ứng tên, danh hiệu hiện trên BXH và phụ kiện đội cho linh thú. Mua một lần là <b>của bạn mãi mãi</b>, mỗi loại đeo một món — đổi lúc nào cũng được.</p>
            {!data && <div className="shop-grid"><GridSkeleton /></div>}
            {data && <CosmeticsPanel data={data} pets={pets} name={myName} onBuy={buyCosmetic} onEquip={equip} />}
          </section>


          {hasTier('shop-sec-pets') && (
            <section className="shop-section" id="shop-sec-pets">
              <h2 className="shop-h2"><span>🐾</span> Linh thú</h2>
              <p className="shop-sub">Dắt tối đa 3 linh thú đi dạo quanh mọi trang học, kể cả lúc luyện đề (các bé tự trốn đi khi bạn thi ở chế độ Simulation); bé 👑 dẫn đầu ngồi cạnh tên bạn trên BXH. Mỗi bé có một <b>kỹ năng riêng</b> — chỉ bé dẫn đầu mới dùng kỹ năng — và mỗi ngày bé mang 🎁 quà về ngay khi bạn kiếm được 🔥 đầu tiên: bấm vào bé để mở!</p>
              <PetGrid id="shop-pets" list={petTier('')} {...gridProps} />
              <p className="shop-sub shop-sub--lv">⭐ <b>Lên cấp:</b> bé dẫn đầu nhận 1 XP cho mỗi 🔥 bạn học được (🍪 Bánh Thưởng cho bé nào đang đi dạo cũng được: +10 XP). Cứ 3 cấp quà mỗi ngày được cộng thêm 1 🔥. Cấp 5 bé <b>tiến hóa</b> lấp lánh, cấp 10 <b>thức tỉnh</b> với hào quang vàng.</p>
            </section>
          )}

          {hasTier('shop-sec-trend') && (
            <section className="shop-section shop-section--trend" id="shop-sec-trend">
              <h2 className="shop-h2"><span>🍊</span> Thú cưng hot trend</h2>
              <p className="shop-sub">Capybara chill, kỳ giông hồng, gấu trúc đỏ và vịt vàng may mắn — mỗi bé một kỹ năng mới toanh.</p>
              <PetGrid id="shop-trend" list={petTier('trend')} {...gridProps} />
            </section>
          )}

          {hasTier('shop-sec-than') && (
            <section className="shop-section shop-section--than" id="shop-sec-than">
              <h2 className="shop-h2"><span>🐉</span> Thần thú Việt — huyền thoại</h2>
              <p className="shop-sub">Rùa Thần Kim Quy, Ngựa Sắt Gióng, Phượng Hoàng Lửa và Kỳ Lân Sư Tử bước ra từ truyền thuyết. Tất cả đều <b>hộ thể</b> chặn bánh kem, và cả hệ thống được báo khi bạn rước một con về.</p>
              <PetGrid id="shop-than" list={petTier('than')} {...gridProps} />
            </section>
          )}

          {hasTier('shop-sec-vi') && (
            <section className="shop-section shop-section--vi" id="shop-sec-vi">
              <h2 className="shop-h2"><span>🔥</span> Vĩ thú — từ Nhất Vĩ đến Cửu Vĩ</h2>
              <p className="shop-sub">Chín linh thú huyền thoại, càng nhiều đuôi càng hiếm. Sưu tầm đủ chín con để thành cao thủ BXH!</p>
              <PetGrid id="shop-beasts" list={petTier('vi')} {...gridProps} />
            </section>
          )}

          {hasTier('shop-sec-su') && (
            <section className="shop-section shop-section--su" id="shop-sec-su">
              <h2 className="shop-h2"><span>⚔️</span> Susano — chiến thần huyền thoại</h2>
              <p className="shop-sub">Năm khổng lồ lửa với hào quang còn rực hơn Thập Vĩ. Susano <b>hộ thể</b>: tự chặn bánh kem ném vào bạn, từ Tử Lôi trở lên còn úp ngược bánh vào mặt người ném! Mỗi lần bạn mở trang, Susano trỗi dậy giữa màn hình — và cả hệ thống được báo khi bạn rước một con về.</p>
              <PetGrid id="shop-susano" list={petTier('susano')} {...gridProps} />
            </section>
          )}
        </>
      )}

      {buying && data && (
        <QtyDialog item={buying} wallet={data.wallet} onClose={() => setBuying(null)} onConfirm={(qty) => buyItem(buying, qty)} />
      )}
    </div>
  );
}
