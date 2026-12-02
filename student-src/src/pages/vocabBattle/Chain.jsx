import { useEffect, useRef, useState } from 'react';
import { battleApi, battleFocus, chainUsedAs, shortName } from '../../utils/vocabBattle';
import { playSound } from '../../utils/vocab';
import Avatar from './Avatar';
import { siteToast } from '../../utils/shell';

// 🔗 Nối chữ: lobby (host starts), then turns. The server decides
// timeouts; the countdown here is the room's deadline on the server clock.
export default function Chain({ b, id, offset, busy, onAct, onBattle }) {
  const me = b.players.find((p) => p.me);
  const players = b.players.filter((p) => p.state === 'joined' || (b.status !== 'open' && p.state !== 'declined' && p.state !== 'invited'));

  if (b.status === 'open') {
    const ready = b.players.filter((p) => p.state === 'joined').length;
    return (
      <div className="vb-panel vb-lobby">
        <MovedToast players={b.players} />
        <h3 className="pf-head">Phòng chờ</h3>
        <LobbyClock until={b.expiresAt} offset={offset} />
        <div className="vb-lobby-list">
          {b.players.filter((p) => p.note === 'moved' || (p.state !== 'declined' && p.state !== 'left')).map((p) => (
            <div key={p.id} className={`vb-lobby-p${p.note === 'moved' ? ' vb-lobby-p--gone' : ''}`}>
              <Avatar p={p} online={p.online && p.note !== 'moved'} />
              <div>{p.name}{p.me && ' (bạn)'}</div>
              <span className={`vb-tag${p.state === 'joined' ? ' vb-tag--ok' : ''}${p.note === 'moved' ? ' vb-tag--off' : ''}`}>
                {p.note === 'moved' ? '🚪 đã vào phòng khác' : p.state === 'joined' ? (p.online ? 'đã vào · online' : 'đã vào') : 'đang chờ nhận lời'}
              </span>
            </div>
          ))}
        </div>
        {me?.state === 'invited' && (
          <div className="vb-row">
            <button className="vb-btn vb-btn--primary" disabled={busy} onClick={() => onAct('accept')}>Vào phòng{b.stake ? ` (${b.stake} 🔥)` : ''}</button>
            <button className="vb-btn vb-btn--ghost" disabled={busy} onClick={() => onAct('decline')}>Từ chối</button>
          </div>
        )}
        {b.isHost && (
          <>
            <p className="vb-muted">Khi các bạn đã vào và đang online, bấm bắt đầu. Ai chưa nhận lời sẽ không được chơi trận này.</p>
            <div className="vb-row">
              <button className="vb-btn vb-btn--primary vb-btn--big" disabled={busy || ready < 2} onClick={() => onAct('start')}>
                🚀 Bắt đầu ({ready} người)
              </button>
              <button className="vb-btn vb-btn--ghost" disabled={busy} onClick={() => onAct('cancel', 'Hủy phòng này? 🔥 cược sẽ được trả lại.')}>Hủy phòng</button>
            </div>
          </>
        )}
        {!b.isHost && me?.state === 'joined' && (
          <div className="vb-row">
            <span className="vb-muted">⏳ Đợi chủ phòng bắt đầu… giữ trang này mở nhé.</span>
            <button className="vb-btn vb-btn--ghost" disabled={busy} onClick={() => onAct('leave', 'Rời phòng? 🔥 cược sẽ được trả lại.')}>Rời phòng</button>
          </div>
        )}
      </div>
    );
  }

  return <ChainGame b={b} id={id} offset={offset} players={players} onBattle={onBattle} />;
}

// "Phòng tự hủy sau m:ss" — the server cancels the lobby at expiresAt
function LobbyClock({ until, offset }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const ms = Math.max(0, new Date(until).getTime() - (now + offset));
  const s = Math.ceil(ms / 1000);
  const txt = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return (
    <p className={`vb-lobby-clock${ms < 60000 ? ' low' : ''}`}>
      ⏱ Phòng chờ tự hủy sau <b>{txt}</b> nếu chưa bắt đầu.
    </p>
  );
}

// Tell the room when someone has gone into another room (once each)
function MovedToast({ players }) {
  const seen = useRef(null);
  const moved = players.filter((p) => p.note === 'moved' && !p.me).map((p) => p.id + '|' + p.name);
  const key = moved.join(',');
  useEffect(() => {
    if (seen.current === null) { seen.current = new Set(moved); return; } // already gone when the page opened
    for (const m of moved) {
      if (seen.current.has(m)) continue;
      seen.current.add(m);
      siteToast(`🚪 ${m.split('|')[1]} đã vào phòng khác — bạn ấy không chơi phòng này nữa.`, 'info');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}

function ChainGame({ b, id, offset, players, onBattle }) {
  // The typed word + its error belong to one turn (turnKey below): a new
  // turn starts with an empty box
  const [box, setBox] = useState({ key: '', text: '', err: '' });
  const [sending, setSending] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [life, setLife] = useState(null); // 🎒 ❤️ Tim Dự Phòng { owned, used, max } (null = room without items)
  const input = useRef(null);
  const list = useRef(null);
  const c = b.chain;
  const myTurn = b.status === 'playing' && c.turnId && b.players.find((p) => p.me)?.id === c.turnId;
  const turnP = b.players.find((p) => p.id === c.turnId);
  const total = b.config.turnSeconds * 1000;
  const left = c.deadline ? Math.max(0, new Date(c.deadline).getTime() - (now + offset)) : 0;
  const words = c.words.filter((w) => w.w || w.timeout);
  const lastWord = [...c.words].reverse().find((w) => w.w);

  useEffect(() => {
    if (b.status !== 'playing') return undefined;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [b.status]);
  useEffect(() => { if (myTurn) input.current?.focus(); }, [myTurn, c.letter]);
  const turnKey = `${c.turnId}|${c.words.length}`;
  const text = box.key === turnKey ? box.text : '';
  const err = box.key === turnKey ? box.err : '';
  const setText = (v) => setBox({ key: turnKey, text: v, err: '' });
  const setErr = (m) => setBox((cur) => ({ key: turnKey, text: cur.key === turnKey ? cur.text : '', err: m }));
  const playing = b.status === 'playing';
  useEffect(() => (playing ? battleFocus(() => true) : undefined), [playing]);
  useEffect(() => {
    if (!playing || b.solo) return;
    battleApi('GET', `/${id}/items`).then((d) => { if (d.success && d.items?.on) setLife(d.items.bLife || null); });
  }, [playing, b.solo, id]);
  const meP = b.players.find((p) => p.me);

  async function addLife() {
    if (sending) return;
    setSending(true);
    const d = await battleApi('POST', `/${id}/item`, { key: 'bLife' });
    setSending(false);
    if (!d.success) { siteToast(d.message || 'Không dùng được Tim Dự Phòng', 'error'); return; }
    setLife(d.items?.bLife || null);
    onBattle(d.battle);
    siteToast('❤️ +1 mạng!', 'success');
  }
  useEffect(() => { list.current?.scrollTo?.({ left: 99999, behavior: 'smooth' }); }, [words.length]);

  async function send(e) {
    e.preventDefault();
    const w = text.trim().toLowerCase();
    if (!w || sending) return;
    const dup = chainUsedAs(c.words, w);
    if (dup) {
      playSound('wrong');
      setErr(`“${dup}” đã nối rồi — không dùng lại từ cũ (kể cả số nhiều) nhé!`);
      return;
    }
    setSending(true);
    const sentAt = Date.now();
    const d = await battleApi('POST', `/${id}/word`, { word: w });
    setSending(false);
    if (d.battle) onBattle(d.battle, sentAt);
    if (!d.success) {
      playSound('wrong');
      // Not your turn any more (the time ran out): the new turn already cleared the box
      if (d.code !== 'not_your_turn' && d.code !== 'not_playing') setErr(d.message || 'Từ không hợp lệ');
      return;
    }
    playSound('correct');
  }

  return (
    <div className="vb-chain">
      <div className="vb-chain-players">
        {players.map((p) => (
          <div key={p.id} className={`vb-chain-p${p.id === c.turnId ? ' turn' : ''}${p.out ? ' out' : ''}${b.winnerIds.includes(p.id) ? ' win' : ''}`}>
            <Avatar p={p} small online={p.online} />
            <div className="vb-chain-pname">{b.winnerIds.includes(p.id) && '👑 '}{p.name}{p.me && ' (bạn)'}</div>
            <div className="vb-chain-lives">{p.out ? '💀' : '❤️'.repeat(p.lives) + '🤍'.repeat(Math.max(0, b.config.lives - p.lives))}</div>
            <div className="vb-chain-score">{p.score}</div>
          </div>
        ))}
      </div>

      <div className="vb-chain-words" ref={list}>
        {words.map((w, i) => {
          const by = b.players.find((p) => p.id === w.by);
          if (w.timeout) return <span key={i} className="vb-cw timeout" title={`${by?.name} hết giờ`}>⏰ {by?.name}</span>;
          return (
            <span key={i} className={`vb-cw${w.by ? '' : ' start'}${w.bank ? ' bank' : ''}`}
              title={`${by ? `${by.name} +${w.pts}` : 'Từ mở đầu'}${w.vi ? ` · ${w.vi}` : ''}`}>
              {w.w}{w.bank && ' ⭐'}
              {by && <small>{shortName(by)}</small>}
            </span>
          );
        })}
      </div>

      {b.status === 'playing' && (
        <div className={`vb-chain-stage${myTurn ? ' mine' : ''}`}>
          <div className="vb-chain-letter">
            <small>{lastWord?.w ? `${lastWord.w} →` : 'Bắt đầu bằng'}</small>
            <b>{c.letter.toUpperCase()}</b>
          </div>
          {lastWord?.vi && <div className="vb-chain-vi">📖 {lastWord.w}: {lastWord.vi}</div>}
          <div className={`vb-timer${left < 4000 ? ' low' : ''}`}><i style={{ width: `${Math.min(100, (left / total) * 100)}%` }} /></div>
          <div className="vb-chain-turn">
            {myTurn ? `Lượt của bạn! Còn ${Math.ceil(left / 1000)}s` : `Lượt của ${turnP?.name || '…'} · ${Math.ceil(left / 1000)}s`}
          </div>
          {myTurn && (
            <form className="vb-typed" onSubmit={send}>
              <input ref={input} className="vb-input vb-input--big" value={text}
                onChange={(e) => { setText(e.target.value.replace(/[^A-Za-z-]/g, '')); }}
                placeholder={`Một từ bắt đầu bằng "${c.letter}"…`} autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={30} />
              <button className="vb-btn vb-btn--primary" disabled={sending || !text.trim()}>Gửi</button>
            </form>
          )}
          {err && <div className="vb-form-err">{err}</div>}
          {life && meP && !meP.out && (
            <div className="vb-items">
              <button type="button" className="vb-item" data-item="bLife" disabled={sending || life.owned < 1 || life.used >= life.max} onClick={addLife}
                title={life.owned < 1 ? 'Hết Tim Dự Phòng — mua ở Cửa hàng lửa' : `Tim Dự Phòng (còn ${life.owned}, dùng ${life.used}/${life.max} trận này)`}>
                ❤️ <span>+1 mạng</span> <small>×{life.owned}</small>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
