import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, formatDate } from '../../utils/api';
import { useApi } from '../../hooks/useApi';
import { useToast } from '../../contexts/ToastContext';
import { useAuth } from '../../contexts/AuthContext';
import StatCard from '../../components/ui/StatCard';
import { ErrorState, EmptyState, TableBody } from '../../components/ui/States';

// Cửa hàng lửa → quản lý (routes/admin/shop.js, services/shopConfig.js):
//   EconomyTab      🔥 earned from studying vs spent in the shop / on rewards
//   SettingsTab     prices + on/off, 🎉 events, 🎁 rewards — one config doc,
//                   saved whole (PUT /admin/shop/config, admins only)
//   RedemptionsTab  the 🎁 Đổi quà queue: Duyệt / Từ chối (🔥 refunded)

const RANGES = [7, 30, 90];

export function EconomyTab() {
  const [days, setDays] = useState(30);
  const { data, error, loading, reload } = useApi(`/admin/shop/economy?days=${days}`);
  const [hover, setHover] = useState(null);
  const rows = data?.days || [];
  const max = Math.max(1, ...rows.map(r => Math.max(r.earned, r.spent + r.redeemed)));
  const W = 760, H = 240, L = 36, B = 22, T = 12, R = 8;
  const slot = (W - L - R) / Math.max(1, rows.length);
  const bw = Math.max(1.5, Math.min(12, slot * 0.36));
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const every = Math.max(1, Math.ceil(rows.length / 8));
  const t = data?.totals;
  const h = hover != null ? rows[hover] : null;
  return (
    <>
      {error && <ErrorState error={error} onRetry={reload} />}
      <div className="kpi-grid" style={{ marginBottom: 16 }}>
        <StatCard label={`🔥 kiếm từ học (${days} ngày)`} value={t?.earned} icon="📚" tone="green" loading={loading} />
        <StatCard label="🔥 tiêu ở cửa hàng" value={t?.spent} icon="🛒" tone="purple" loading={loading} sub={days > 30 ? 'lịch sử mua chỉ giữ 30 ngày' : null} />
        <StatCard label="🔥 đổi quà thật" value={t?.redeemed} icon="🎁" tone="yellow" loading={loading} />
        <StatCard label="Tổng ví lửa hiện tại" value={t?.wallet} icon="👛" tone="red" loading={loading} />
      </div>
      <div className="panel">
        <div className="panel-head" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div className="panel-title">🔥 vào / ra theo ngày</div>
          <span className="muted" style={{ fontSize: 12 }}>
            <span style={{ color: '#16a34a' }}>■</span> kiếm từ học &nbsp; <span style={{ color: '#ef4444' }}>■</span> tiêu (cửa hàng + đổi quà).
            Ra thấp hơn vào lâu ngày = ví phình to → cân nhắc thêm món / sự kiện.
          </span>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
            {RANGES.map(d => <button key={d} type="button" className={`btn btn-sm btn-ghost${d === days ? ' active' : ''}`} onClick={() => setDays(d)}>{d} ngày</button>)}
          </div>
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="Biểu đồ 🔥 vào ra theo ngày" onMouseLeave={() => setHover(null)}>
          {[0, 0.5, 1].map(f => (
            <g key={f}>
              <line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} stroke="currentColor" strokeOpacity=".12" />
              <text x={L - 6} y={y(max * f) + 4} textAnchor="end" fontSize="10" fill="currentColor" opacity=".6">{Math.round(max * f)}</text>
            </g>
          ))}
          {rows.map((r, i) => {
            const x = L + slot * i + slot / 2;
            const out = r.spent + r.redeemed;
            return (
              <g key={r.date} onMouseEnter={() => setHover(i)}>
                <rect x={L + slot * i} y={T} width={slot} height={H - T - B} fill="transparent" />
                <rect x={x - bw - 0.5} y={y(r.earned)} width={bw} height={Math.max(0, y(0) - y(r.earned))} rx="1.5" fill="#16a34a" opacity={hover === i ? 1 : 0.85} />
                <rect x={x + 0.5} y={y(out)} width={bw} height={Math.max(0, y(0) - y(out))} rx="1.5" fill="#ef4444" opacity={hover === i ? 1 : 0.85} />
                {i % every === 0 && <text x={x} y={H - 6} textAnchor="middle" fontSize="10" fill="currentColor" opacity=".6">{r.date.slice(8)}/{r.date.slice(5, 7)}</text>}
              </g>
            );
          })}
        </svg>
        <div className="muted" style={{ fontSize: 12, minHeight: 18, padding: '4px 4px 0' }}>
          {h ? `${h.date}: +${h.earned} 🔥 từ ${h.learners} người học · −${h.spent} 🔥 cửa hàng (${h.purchases} lượt) · −${h.redeemed} 🔥 đổi quà` : 'Rê chuột lên cột để xem chi tiết từng ngày.'}
        </div>
      </div>
    </>
  );
}

// ── Cài đặt ───────────────────────────────────────────────────────
const KIND_LABEL = { item: '⚔️ Vật phẩm', pet: '🐾 Linh thú', cosmetic: '🎨 Trang trí' };
const toLocal = (d) => { if (!d) return ''; const x = new Date(d); if (Number.isNaN(x.getTime())) return ''; return new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
// datetime-local → ISO; a cleared / half-typed field keeps the old value (new Date('').toISOString() threw a RangeError)
const fromLocal = (v, old) => { const x = new Date(v); return v && !Number.isNaN(x.getTime()) ? x.toISOString() : old; };

function PricesSection({ cfg, set }) {
  const [kind, setKind] = useState('item');
  const list = cfg.catalog[kind] || [];
  const off = new Set(cfg.disabled);
  const setPrice = (k, v) => set({ ...cfg, prices: { ...cfg.prices, [k]: v === '' ? undefined : v } });
  const toggle = (k) => set({ ...cfg, disabled: off.has(k) ? cfg.disabled.filter(x => x !== k) : [...cfg.disabled, k] });
  return (
    <>
      <div className="inner-tabs-nav" role="tablist" style={{ marginBottom: 10 }}>
        {Object.entries(KIND_LABEL).map(([k, l]) => <button key={k} type="button" className={`inner-tab${kind === k ? ' active' : ''}`} onClick={() => setKind(k)}>{l}</button>)}
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>MÓN</th><th>NHÓM</th><th>GIÁ GỐC</th><th>GIÁ MỚI 🔥</th><th>ĐANG BÁN</th></tr></thead>
          <tbody>
            {list.map(e => {
              const k = `${kind}:${e.key}`;
              return (
                <tr key={k} style={off.has(k) ? { opacity: 0.55 } : undefined}>
                  <td>{e.emoji} {e.name}{e.eventOnly && <span className="badge badge-yellow" style={{ marginLeft: 6 }}>chỉ trong sự kiện</span>}</td>
                  <td className="muted" style={{ fontSize: 12 }}>{e.tier || '—'}</td>
                  <td>{e.price}</td>
                  <td><input type="number" min="1" className="form-input" style={{ width: 100 }} placeholder={String(e.price)}
                    value={cfg.prices[k] ?? ''} onChange={ev => setPrice(k, ev.target.value === '' ? '' : Number(ev.target.value))} aria-label={`Giá ${e.name}`} /></td>
                  <td><label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
                    <input type="checkbox" checked={!off.has(k)} onChange={() => toggle(k)} /> {off.has(k) ? 'Tắt' : 'Bán'}
                  </label></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>Để trống = giá gốc. Món đã tắt biến khỏi cửa hàng nhưng học sinh đã mua vẫn dùng / bán lại bình thường.</p>
    </>
  );
}

function EventsSection({ cfg, set }) {
  const eventOnly = cfg.catalog.cosmetic.filter(c => c.eventOnly);
  const upd = (i, patch) => set({ ...cfg, events: cfg.events.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  const add = (tpl) => {
    const start = new Date(); start.setMinutes(0, 0, 0);
    const end = new Date(start.getTime() + (tpl?.days || 7) * 86400000);
    set({ ...cfg, events: [...cfg.events, { name: tpl?.name || 'Sự kiện mới', emoji: tpl?.emoji || '🎉', startAt: start.toISOString(), endAt: end.toISOString(), discountPct: tpl?.discountPct ?? 10, scope: tpl?.scope || 'all', featured: tpl?.featured || [], enabled: true }] });
  };
  const [now] = useState(() => Date.now());
  return (
    <>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => add()}>+ Sự kiện trống</button>
        {cfg.templates.map(t => <button key={t.name} type="button" className="btn btn-ghost btn-sm" onClick={() => add(t)}>{t.emoji} Mẫu {t.name}</button>)}
      </div>
      {!cfg.events.length && <EmptyState icon="🎉" title="Chưa có sự kiện nào" />}
      {cfg.events.map((e, i) => {
        const live = e.enabled !== false && new Date(e.startAt) <= now && new Date(e.endAt) > now;
        const over = new Date(e.endAt) <= now;
        return (
          <div className="panel" key={e._id || i} style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input className="form-input" style={{ width: 56 }} value={e.emoji} onChange={ev => upd(i, { emoji: ev.target.value })} aria-label="Biểu tượng" />
              <input className="form-input" style={{ flex: '1 1 180px' }} value={e.name} onChange={ev => upd(i, { name: ev.target.value })} aria-label="Tên sự kiện" />
              <span className={`badge ${live ? 'badge-green' : over ? 'badge-gray' : 'badge-blue'}`}>{live ? 'Đang chạy' : over ? 'Đã kết thúc' : e.enabled === false ? 'Đã tắt' : 'Sắp tới'}</span>
              <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={e.enabled !== false} onChange={ev => upd(i, { enabled: ev.target.checked })} /> Bật</label>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ ...cfg, events: cfg.events.filter((_, j) => j !== i) })}>Xoá</button>
            </div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 10, alignItems: 'center', fontSize: 13 }}>
              <label>Bắt đầu <input type="datetime-local" className="form-input" value={toLocal(e.startAt)} onChange={ev => upd(i, { startAt: fromLocal(ev.target.value, e.startAt) })} /></label>
              <label>Kết thúc <input type="datetime-local" className="form-input" value={toLocal(e.endAt)} onChange={ev => upd(i, { endAt: fromLocal(ev.target.value, e.endAt) })} /></label>
              <label>Giảm <input type="number" min="0" max={cfg.maxDiscount} className="form-input" style={{ width: 70 }} value={e.discountPct} onChange={ev => upd(i, { discountPct: Number(ev.target.value) })} />%</label>
              <label>Áp dụng cho <select className="form-input" value={e.scope} onChange={ev => upd(i, { scope: ev.target.value })}>
                <option value="all">Mọi món</option><option value="items">Vật phẩm</option><option value="pets">Linh thú</option><option value="cosmetics">Trang trí</option>
              </select></label>
            </div>
            {eventOnly.length > 0 && (
              <div style={{ marginTop: 10, fontSize: 13 }}>
                <span className="muted">Hàng chỉ bán trong sự kiện này: </span>
                {eventOnly.map(c => (
                  <label key={c.key} style={{ marginRight: 12, display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                    <input type="checkbox" checked={(e.featured || []).includes(c.key)}
                      onChange={ev => upd(i, { featured: ev.target.checked ? [...(e.featured || []), c.key] : (e.featured || []).filter(k => k !== c.key) })} />
                    {c.name}
                  </label>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <p className="muted" style={{ fontSize: 12 }}>Giảm tối đa {cfg.maxDiscount}% (đồ bán lại được nửa giá hiện tại, nên không ai lời nhờ mua lúc giảm rồi bán lại). Nhiều sự kiện cùng lúc → lấy mức giảm cao nhất.</p>
    </>
  );
}

function RewardsSection({ cfg, set }) {
  const upd = (i, patch) => set({ ...cfg, rewards: cfg.rewards.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const isDefault = (k) => cfg.defaults.rewards.some(r => r.key === k);
  return (
    <>
      <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>Quà thật tốn thời gian / tiền của trung tâm, nên mặc định đều <b>tắt</b>. Bật món nào, đặt giá 🔥 và giới hạn rồi bấm Lưu. Yêu cầu đổi vào tab <Link to="/shop?tab=shop-rewards">Đổi quà</Link>.</p>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>BẬT</th><th>QUÀ</th><th>GIÁ 🔥</th><th>MỖI 30 NGÀY</th><th>TỔNG SỐ LƯỢNG</th><th /></tr></thead>
          <tbody>
            {cfg.rewards.map((r, i) => (
              // by position: keyed by r.key, typing in "mã" remounted the row = focus lost every letter
              <tr key={i}>
                <td><input type="checkbox" checked={!!r.enabled} onChange={ev => upd(i, { enabled: ev.target.checked })} aria-label={`Bật ${r.name}`} /></td>
                <td style={{ minWidth: 260 }}>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input className="form-input" style={{ width: 50 }} value={r.emoji} onChange={ev => upd(i, { emoji: ev.target.value })} aria-label="Biểu tượng" />
                    <input className="form-input" value={r.name} onChange={ev => upd(i, { name: ev.target.value })} aria-label="Tên quà" />
                  </div>
                  <textarea className="form-input" rows={2} style={{ marginTop: 6, width: '100%' }} value={r.description} onChange={ev => upd(i, { description: ev.target.value })} aria-label="Mô tả" />
                  {!isDefault(r.key) && <input className="form-input" style={{ marginTop: 6 }} placeholder="mã (a-z, 0-9, _)" value={r.key} onChange={ev => upd(i, { key: ev.target.value })} aria-label="Mã quà" />}
                </td>
                <td><input type="number" min="1" className="form-input" style={{ width: 90 }} value={r.price} onChange={ev => upd(i, { price: Number(ev.target.value) })} aria-label="Giá" /></td>
                <td><input type="number" min="0" className="form-input" style={{ width: 70 }} value={r.perMonth} onChange={ev => upd(i, { perMonth: Number(ev.target.value) })} aria-label="Giới hạn mỗi 30 ngày" /><div className="muted" style={{ fontSize: 11 }}>0 = không giới hạn</div></td>
                <td><input type="number" min="0" className="form-input" style={{ width: 80 }} placeholder="∞" value={r.stock ?? ''} onChange={ev => upd(i, { stock: ev.target.value === '' ? null : Number(ev.target.value) })} aria-label="Tổng số lượng" /></td>
                <td>{!isDefault(r.key) && <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ ...cfg, rewards: cfg.rewards.filter((_, j) => j !== i) })}>Xoá</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 10 }}
        onClick={() => set({ ...cfg, rewards: [...cfg.rewards, { key: `qua_${cfg.rewards.length + 1}`, name: 'Phần quà mới', emoji: '🎁', description: '', price: 200, enabled: false, perMonth: 1, stock: null }] })}>
        + Thêm phần quà
      </button>
    </>
  );
}

const SECTIONS = { prices: PricesSection, events: EventsSection, rewards: RewardsSection };

// store = useShopConfig() (./useShopConfig.js), owned by the Shop page.
export function SettingsTab({ section, store }) {
  const toast = useToast();
  const { user } = useAuth() || {};
  const isAdmin = user?.role === 'admin'; // PUT /admin/shop/config is admins only
  const [saving, setSaving] = useState(false);
  const { cfg, error, loading, reload, dirty, set, replace, discard } = store;
  const Section = SECTIONS[section];
  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      const prices = Object.fromEntries(Object.entries(cfg.prices || {}).filter(([, v]) => v !== undefined && v !== ''));
      const d = await apiFetch('/admin/shop/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prices, disabled: cfg.disabled, events: cfg.events, rewards: cfg.rewards }) });
      replace(d.config);
      toast('Đã lưu cài đặt cửa hàng ✓ (học sinh thấy trong vòng 30 giây)', 'success');
    } catch (e) {
      toast(e.message || 'Không lưu được', 'error');
    } finally {
      setSaving(false);
    }
  }
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading || !cfg) return <div className="panel"><div className="muted">Đang tải cài đặt…</div></div>;
  return (
    <div className="panel">
      <Section cfg={cfg} set={set} />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 16, position: 'sticky', bottom: 0, padding: '10px 0', background: 'var(--surface)' }}>
        {isAdmin && <button type="button" className="btn btn-primary" disabled={!dirty || saving} onClick={save}>{saving ? 'Đang lưu…' : 'Lưu thay đổi'}</button>}
        {dirty && <button type="button" className="btn btn-ghost" onClick={discard}>Huỷ thay đổi</button>}
        <span className="muted" style={{ fontSize: 12 }}>
          {!isAdmin ? 'Chỉ quản trị viên lưu được cài đặt cửa hàng — giáo viên xem. ' : ''}
          {dirty ? 'Có thay đổi chưa lưu (giá, sự kiện và quà lưu chung một lần).' : cfg.updatedAt ? `Lưu lần cuối ${formatDate(cfg.updatedAt)}${cfg.updatedBy ? ` bởi ${cfg.updatedBy}` : ''}.` : 'Đang dùng cài đặt mặc định.'}
        </span>
      </div>
    </div>
  );
}

// ── 🎁 Đổi quà: queue ────────────────────────────────────────────
const ST = { pending: ['Chờ duyệt', 'badge-yellow'], done: ['Đã duyệt', 'badge-green'], rejected: ['Từ chối · đã hoàn 🔥', 'badge-gray'] };

export function RedemptionsTab({ onChange }) {
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const { data, error, loading, reload } = useApi(`/admin/shop/redemptions?status=${status}`);
  const [busy, setBusy] = useState(null);
  const rows = useMemo(() => data?.redemptions || [], [data]);
  async function resolve(r, action) {
    const note = window.prompt(action === 'done'
      ? `Duyệt "${r.rewardName}" cho ${r.name}? Ghi chú gửi kèm (tuỳ chọn, vd lịch hẹn):`
      : `Từ chối "${r.rewardName}" của ${r.name}? ${r.price} 🔥 sẽ được hoàn lại. Lý do (tuỳ chọn):`, '');
    if (note === null) return;
    setBusy(r._id);
    try {
      await apiFetch(`/admin/shop/redemptions/${r._id}/resolve`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, note }) });
      toast(action === 'done' ? 'Đã duyệt — học sinh nhận được thông báo ✓' : 'Đã từ chối và hoàn 🔥', 'success');
      reload();
      onChange?.();
    } catch (e) {
      toast(e.message || 'Không thực hiện được', 'error');
    } finally {
      setBusy(null);
    }
  }
  return (
    <>
      <div className="inner-tabs-nav" role="tablist" style={{ marginBottom: 12 }}>
        {[['pending', `⏳ Chờ duyệt${data?.pending ? ` (${data.pending})` : ''}`], ['done', '✅ Đã duyệt'], ['rejected', '↩️ Từ chối'], ['all', 'Tất cả']].map(([k, l]) => (
          <button key={k} type="button" className={`inner-tab${status === k ? ' active' : ''}`} onClick={() => setStatus(k)}>{l}</button>
        ))}
      </div>
      {error && <ErrorState error={error} onRetry={reload} />}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>THỜI GIAN</th><th>HỌC SINH</th><th>QUÀ</th><th>🔥</th><th>GHI CHÚ</th><th>TRẠNG THÁI</th><th /></tr></thead>
          <TableBody loading={loading} colSpan={7} empty={!loading && !rows.length ? <EmptyState icon="🎁" title={status === 'pending' ? 'Không có yêu cầu nào đang chờ' : 'Chưa có yêu cầu'} /> : null}>
            {rows.map(r => {
              const [label, cls] = ST[r.status] || [r.status, 'badge-gray'];
              return (
                <tr key={r._id}>
                  <td className="muted" style={{ fontSize: 12 }}>{formatDate(r.createdAt)}</td>
                  <td><Link to={`/students/${r.userId}`}>{r.name}</Link></td>
                  <td>{r.emoji} {r.rewardName}</td>
                  <td>{r.price}</td>
                  <td style={{ fontSize: 12, maxWidth: 260 }}>{r.note || <span className="muted">—</span>}{r.adminNote && <div className="muted">↳ {r.adminNote}{r.resolvedBy ? ` (${r.resolvedBy})` : ''}</div>}</td>
                  <td><span className={`badge ${cls}`}>{label}</span></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {r.status === 'pending' && <>
                      <button type="button" className="btn btn-primary btn-sm" disabled={busy === r._id} onClick={() => resolve(r, 'done')}>Duyệt</button>{' '}
                      <button type="button" className="btn btn-ghost btn-sm" disabled={busy === r._id} onClick={() => resolve(r, 'rejected')}>Từ chối</button>
                    </>}
                  </td>
                </tr>
              );
            })}
          </TableBody>
        </table>
      </div>
    </>
  );
}
