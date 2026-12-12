import { useState } from 'react';
import { DAY_LONG, DAY_SHORT, blocksTotal, byDay, fmtDM, minutesLabel, newBlockId } from '../../utils/roadmap';

// The week, 7 day columns (one column on phones).
//   view: this week's blocks with done / todo / missed, Bắt đầu, ✓ and
//         "this week only" moves; fixed blocks (homework, class vocab) on top
//   edit: the repeating timetable — change / add / delete / drag blocks

const STATUS = {
  done: { cls: 'is-done', text: '✓ Xong' },
  todo: { cls: 'is-todo', text: 'Chưa học' },
  missed: { cls: 'is-missed', text: 'Lỡ' },
};

function catOf(options, key) {
  return options.categories.find((c) => c.key === key) || { key, label: key, icon: '•', color: '#64748b' };
}

function FixedItem({ item }) {
  const st = STATUS[item.status] || STATUS.todo;
  return (
    <a className={`rm-fixed ${st.cls}`} href={item.href}
      title={item.homework ? `Bài tập lớp ${item.className || ''}` : 'Bắt buộc theo lớp — khoá các trang kỹ năng tới khi xong'}>
      <span className="rm-fixed-ico">{item.homework ? '📚' : '📅'}</span>
      <span className="rm-fixed-title">
        {item.homework ? <>{item.title}{item.total ? ` (${item.done || 0}/${item.total})` : ''}</> : item.title}
      </span>
      <span className={`rm-chip ${st.cls}`}>{item.homework && item.status === 'todo' ? 'Đến hạn' : st.text}</span>
    </a>
  );
}

function ViewBlock({ block, options, days, onAction, busy }) {
  const c = catOf(options, block.category);
  const st = STATUS[block.status] || STATUS.todo;
  const [menu, setMenu] = useState(false);
  const act = (type, arg) => { setMenu(false); onAction(block, type, arg); };
  return (
    <div className={`rm-block ${st.cls}`} style={{ '--rm-c': c.color }} data-block={block.id}>
      <div className="rm-block-top">
        <span className="rm-cat">{c.icon} {c.label}</span>
        <span className="rm-min">{minutesLabel(block.minutes)}</span>
      </div>
      {block.trackLabel && <div className="rm-track">{block.trackLabel}</div>}
      {block.suggestion && block.status !== 'done' && <div className="rm-suggest" title={block.reason || undefined}>💡 {block.suggestion}</div>}
      {block.note && <div className="rm-note">{block.note}</div>}
      {block.movedFrom && <div className="rm-moved">↪ dời từ {DAY_SHORT[block.movedFrom]}</div>}
      <div className="rm-block-foot">
        <span className={`rm-chip ${st.cls}`} title={block.status === 'done' && block.autoDone && block.manualDone == null ? 'Tự đánh dấu: hôm đó bạn đã luyện mục này' : undefined}>
          {st.text}
        </span>
        {block.href && block.status !== 'done' && <a className="rm-go" href={block.href}>Bắt đầu</a>}
        <button type="button" className={`rm-icon-btn${block.status === 'done' ? ' is-on' : ''}`} disabled={busy}
          title={block.status === 'done' ? 'Bỏ đánh dấu xong' : 'Đánh dấu đã học'}
          aria-label={block.status === 'done' ? 'Bỏ đánh dấu xong' : 'Đánh dấu đã học'}
          onClick={() => act('done', block.status !== 'done')}>✓</button>
        <button type="button" className="rm-icon-btn" aria-expanded={menu} aria-label="Thêm tuỳ chọn" disabled={busy}
          onClick={() => setMenu((m) => !m)}>⋯</button>
      </div>
      {menu && (
        <div className="rm-menu" role="menu">
          <div className="rm-menu-label">Dời sang (chỉ tuần này)</div>
          <div className="rm-menu-days">
            {days.filter((d) => d.day !== block.day).map((d) => (
              <button type="button" key={d.day} disabled={d.isPast} onClick={() => act('move', d.day)}>{DAY_SHORT[d.day]}</button>
            ))}
          </div>
          {block.movedFrom && <button type="button" className="rm-menu-item" onClick={() => act('move', null)}>↩ Về lại {DAY_LONG[block.movedFrom]}</button>}
          {block.manualDone != null && <button type="button" className="rm-menu-item" onClick={() => act('done', null)}>⟳ Để hệ thống tự đánh dấu</button>}
          <button type="button" className="rm-menu-item is-danger" onClick={() => act('skip')}>✕ Bỏ buổi này tuần này</button>
        </div>
      )}
    </div>
  );
}

export function WeekView({ week, options, homework, onAction, busy }) {
  return (
    <div className="rm-grid">
      {week.days.map((d) => {
        const fixed = [...(homework.byDate[d.date] || []), ...(d.fixed || [])];
        const empty = !d.blocks.length && !fixed.length;
        return (
          <section key={d.day} className={`rm-day${d.isToday ? ' is-today' : ''}${d.isPast ? ' is-past' : ''}`} aria-label={`${DAY_LONG[d.day]} ${fmtDM(d.date)}`}>
            <header className="rm-day-head">
              <b>{DAY_SHORT[d.day]}</b> <span>{fmtDM(d.date)}</span>
              {d.isToday && <span className="rm-today-tag">Hôm nay</span>}
              {!!d.plannedMinutes && <span className="rm-day-min">{minutesLabel(d.plannedMinutes)}</span>}
            </header>
            {fixed.map((f) => <FixedItem key={f.id} item={f} />)}
            {d.blocks.map((b) => <ViewBlock key={b.id} block={b} options={options} days={week.days} onAction={onAction} busy={busy} />)}
            {empty && <p className="rm-day-empty">Nghỉ</p>}
          </section>
        );
      })}
    </div>
  );
}

function EditBlock({ block, options, onChange, onRemove, dragProps }) {
  const c = catOf(options, block.category);
  const tracks = options.tracks[block.category] || [];
  return (
    <div className="rm-block rm-edit" style={{ '--rm-c': c.color }} data-block={block.id} draggable {...dragProps}>
      <div className="rm-edit-row">
        <span className="rm-drag" title="Kéo sang ngày khác" aria-hidden="true">⠿</span>
        <select aria-label="Mục" value={block.category}
          onChange={(e) => onChange({ category: e.target.value, track: null })}>
          {options.categories.map((x) => <option key={x.key} value={x.key}>{x.icon} {x.label}</option>)}
        </select>
        <button type="button" className="rm-icon-btn is-danger" aria-label="Xoá buổi" title="Xoá buổi" onClick={onRemove}>✕</button>
      </div>
      <select aria-label="Học bằng" value={block.track || tracks[0]?.key || ''}
        onChange={(e) => onChange({ track: e.target.value === tracks[0]?.key ? null : e.target.value })}>
        {tracks.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
      </select>
      <div className="rm-edit-row">
        <label className="rm-edit-min">
          <input type="number" min={options.limits.minBlockMinutes} max={options.limits.maxBlockMinutes} step="5"
            aria-label="Số phút" value={block.minutes} onChange={(e) => onChange({ minutes: e.target.value === '' ? '' : Number(e.target.value) })} /> phút
        </label>
        <select aria-label="Ngày" value={block.day} onChange={(e) => onChange({ day: e.target.value })}>
          {options.days.map((d) => <option key={d} value={d}>{DAY_SHORT[d]}</option>)}
        </select>
      </div>
      <input type="text" className="rm-edit-note" maxLength={options.limits.maxNote} placeholder="Ghi chú (không bắt buộc)"
        aria-label="Ghi chú" value={block.note || ''} onChange={(e) => onChange({ note: e.target.value })} />
    </div>
  );
}

export function WeekEdit({ blocks, setBlocks, options, sessionMinutes }) {
  const [drag, setDrag] = useState({ id: null, over: null });
  const grouped = byDay(blocks, options.days);
  const update = (id, patch) => setBlocks((bs) => bs.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  const remove = (id) => setBlocks((bs) => bs.filter((b) => b.id !== id));
  const add = (day) => {
    const used = new Set((grouped[day] || []).map((b) => b.category));
    const cat = options.categories.find((c) => !used.has(c.key))?.key || options.categories[0].key;
    setBlocks((bs) => [...bs, { id: newBlockId(), day, category: cat, minutes: 30, track: null, note: '' }]);
  };
  const dropOn = (day) => {
    if (drag.id) update(drag.id, { day });
    setDrag({ id: null, over: null });
  };

  return (
    <div className="rm-grid is-edit">
      {options.days.map((day) => {
        const list = grouped[day] || [];
        const total = blocksTotal(list);
        return (
          <section key={day} className={`rm-day${drag.over === day ? ' is-drop' : ''}`} aria-label={DAY_LONG[day]}
            onDragOver={(e) => { e.preventDefault(); if (drag.over !== day) setDrag((d) => ({ ...d, over: day })); }}
            onDrop={(e) => { e.preventDefault(); dropOn(day); }}>
            <header className="rm-day-head">
              <b>{DAY_LONG[day]}</b>
              {!!total && <span className={`rm-day-min${sessionMinutes && total > sessionMinutes ? ' is-warn' : ''}`}
                title={sessionMinutes && total > sessionMinutes ? `Dài hơn ${sessionMinutes} phút/buổi bạn đặt` : undefined}>{minutesLabel(total)}</span>}
            </header>
            {list.map((b) => (
              <EditBlock key={b.id} block={b} options={options}
                onChange={(p) => update(b.id, p)} onRemove={() => remove(b.id)}
                dragProps={{
                  onDragStart: (e) => { e.dataTransfer.effectAllowed = 'move'; setDrag({ id: b.id, over: null }); },
                  onDragEnd: () => setDrag({ id: null, over: null }),
                }} />
            ))}
            <button type="button" className="rm-add" onClick={() => add(day)}>+ Thêm buổi</button>
          </section>
        );
      })}
    </div>
  );
}
