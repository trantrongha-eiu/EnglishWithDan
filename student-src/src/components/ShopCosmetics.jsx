import { useState } from 'react';
import { petAccWearers } from '../utils/shop';

// 🎨 Đồ trang trí + linh thú lên cấp — shared by the Cửa hàng lửa (/app/shop)
// and Hồ sơ → Kho đồ. GET /shop carries `cosmetics` (catalog + owned),
// `cosmeticSlots`, `equipped`, and `lv` on every pet. Styles: css/cosmetics.css.

const html = (__html) => ({ __html });

// "🔥 15" — with the pre-sale price struck through during a 🎉 event
export function Price({ entry }) {
  return <>{entry.basePrice ? <s className="cos-was">{entry.basePrice}</s> : null}🔥 {entry.price}</>;
}

export function LevelChip({ lv }) {
  if (!lv) return null;
  const cls = lv.level >= 10 ? ' is-max' : lv.level >= 5 ? ' is-evo' : '';
  // Same steps as the walker's look (pets.js LV_TIERS)
  const label = lv.level >= 10 ? 'Thức tỉnh' : lv.level >= 7 ? 'Mọc cánh' : lv.level >= 5 ? 'Tiến hóa' : lv.level >= 3 ? 'Lấp lánh' : '';
  return <span className={`cos-lv${cls}`} title={label || undefined}>Lv {lv.level}{label ? ` · ${label}` : ''}</span>;
}

export function XpBar({ lv }) {
  if (!lv) return null;
  if (lv.next == null) return <div className="cos-xp is-max"><span style={{ width: '100%' }} /><small>Cấp tối đa · {lv.xp} XP</small></div>;
  const pct = Math.round(((lv.xp - lv.from) / Math.max(1, lv.next - lv.from)) * 100);
  return (
    <div className="cos-xp" title={`${lv.xp}/${lv.next} XP`}>
      <span style={{ width: `${Math.max(3, Math.min(100, pct))}%` }} />
      <small>{lv.xp}/{lv.next} XP — còn {lv.next - lv.xp} XP lên cấp {lv.level + 1}</small>
    </div>
  );
}

// What a cosmetic looks like, drawn with the same classes the BXH uses
export function CosmeticPreview({ c, pets, petId, name }) {
  if (c.slot === 'frame') {
    return (
      <span className="cos-prev cos-prev--frame">
        <span className="cos-prev-av">{(name || 'B')[0].toUpperCase()}<span className={`cos-frame cos-frame--${c.key}`} aria-hidden="true" /></span>
      </span>
    );
  }
  if (c.slot === 'nameFx') return <span className="cos-prev cos-prev--name"><span className={`cos-name cos-name--${c.key}`}>{name || 'Tên của bạn'}</span></span>;
  if (c.slot === 'title') return <span className="cos-prev cos-prev--title"><span className="cos-title">{c.text}</span></span>;
  const art = pets ? pets.svg(petId || 'meo', 'pt-static', { acc: c.key }) : '';
  return <span className="cos-prev cos-prev--pet" aria-hidden="true" dangerouslySetInnerHTML={html(art)} />;
}

function CosmeticCard({ c, equipped, wearer, wallet, pets, petId, name, onBuy, onEquip }) {
  const on = equipped[c.slot] === c.key;
  return (
    <article className={`cos-card${c.owned ? ' is-owned' : ''}${on ? ' is-on' : ''}`}>
      <CosmeticPreview c={c} pets={pets} petId={wearer?.id || petId} name={name} />
      <h3>
        {c.name}{on && <span className="shop-tag">Đang đeo</span>}
        {!on && wearer && <span className="shop-tag">{wearer.name} đang đeo</span>}
        {c.eventOnly && <span className="cos-event-tag">🎉 Sự kiện</span>}
      </h3>
      <p>{c.description}</p>
      <div className="shop-card-actions">
        {!c.owned && (
          <button type="button" className="btn btn-primary btn-sm" data-buy-cos={c.key} disabled={wallet < c.price} onClick={() => onBuy(c)}>
            Mua · <Price entry={c} />
          </button>
        )}
        {c.owned && !on && <button type="button" className="btn btn-primary btn-sm" data-equip={c.key} onClick={() => onEquip(c.slot, c.key)}>Đeo</button>}
        {c.owned && on && <button type="button" className="btn btn-ghost btn-sm" data-unequip={c.slot} onClick={() => onEquip(c.slot, '')}>Tháo</button>}
      </div>
    </article>
  );
}

// Slot tabs + the cards of the chosen slot. `onlyOwned` = the Kho đồ view.
export function CosmeticsPanel({ data, pets, name, onBuy, onEquip, onlyOwned = false }) {
  const slots = Object.entries(data.cosmeticSlots || {});
  const [slot, setSlot] = useState(slots[0]?.[0] || 'frame');
  const list = (data.cosmetics || []).filter((c) => c.slot === slot && (onlyOwned ? c.owned : c.owned || c.listed !== false));
  const petId = data.activePet || (data.pets || []).find((p) => p.owned)?.id || 'meo';
  const count = (s) => (data.cosmetics || []).filter((c) => c.slot === s && c.owned).length;
  // 🎀 worn by a pet that isn't the leader (Kho đồ → each pet's own picker)
  const wearers = slot === 'petAcc' ? petAccWearers(data) : {};
  return (
    <div className="cos-panel">
      <div className="cos-tabs" role="tablist">
        {slots.map(([key, s]) => (
          <button key={key} type="button" role="tab" aria-selected={slot === key} className={`cos-tab${slot === key ? ' is-on' : ''}`} onClick={() => setSlot(key)}>
            {s.emoji} {s.name}{onlyOwned ? ` (${count(key)})` : ''}
          </button>
        ))}
      </div>
      {list.length
        ? (
          <div className="cos-grid">
            {list.map((c) => (
              <CosmeticCard key={c.key} c={c} equipped={data.equipped || {}} wearer={wearers[c.key]?.id !== data.activePet ? wearers[c.key] : null} wallet={data.wallet} pets={pets} petId={petId} name={name} onBuy={onBuy} onEquip={onEquip} />
            ))}
          </div>
        )
        : <div className="cos-empty">Chưa có món nào ở mục này — ghé <a href="/app/shop#shop-cosmetics">Cửa hàng lửa</a> nhé!</div>}
    </div>
  );
}
