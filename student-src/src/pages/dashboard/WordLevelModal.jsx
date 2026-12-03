import { useEffect, useState } from 'react';
import Modal from '../../components/Modal';
import { LEVELS, dailyApi, levelName, whenText } from '../../utils/vocabDaily';

// A level-book word's memory level + its review history (the answers of the
// daily sessions in the last 3 months) — opened from the level pill in the
// word table (BookView).
const KIND = { meaning: 'Chọn nghĩa', word: 'Chọn từ', listen: 'Nghe chọn nghĩa', type: 'Gõ từ' };
const PHASE = { review: 'Ôn từ sai', due: 'Giờ vàng', test: 'Kiểm tra từ mới', retry: 'Làm lại' };

export default function WordLevelModal({ bookId, word, onClose }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    dailyApi.word(bookId, word._id).then(setData).catch(e => setErr(e.message || 'Không tải được'));
  }, [bookId, word._id]);

  return (
    <Modal title={`🧠 ${word.word}`} onClose={onClose} size="modal-md">
      {err && <p>{err}</p>}
      {!data && !err && <p>Đang tải…</p>}
      {data && (
        <div className="wl-modal">
          <p style={{ margin: '0 0 8px', color: 'var(--text2)' }}>{data.meaning}</p>
          <div className="wl-levels" style={{ display: 'flex', gap: 6, margin: '8px 0 12px' }}>
            {LEVELS.map(l => (
              <span key={l.n} title={`${l.name} · ôn sau ${l.wait}`} style={{
                flex: 1, textAlign: 'center', padding: '6px 2px', borderRadius: 8, fontSize: 12, fontWeight: 800,
                background: data.level >= l.n ? l.color : 'var(--surface2)', color: data.level >= l.n ? '#fff' : 'var(--text3)',
              }}>L{l.n}</span>
            ))}
          </div>
          <p style={{ margin: '0 0 4px' }}>
            Hiện tại: <b>{data.level ? `L${data.level} · ${levelName(data.level)}` : 'Chưa học'}</b>
            {' · '}đúng {data.correctCount} · sai {data.wrongCount}
          </p>
          {data.nextReviewAt && <p style={{ margin: '0 0 10px', color: 'var(--text3)', fontSize: 13 }}>Lượt ôn kế tiếp: {whenText(data.nextReviewAt)}</p>}
          {data.events.length ? (
            <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
              <thead><tr style={{ color: 'var(--text3)', textAlign: 'left' }}><th>Lúc</th><th>Bước</th><th>Dạng</th><th>Kết quả</th><th>Cấp</th></tr></thead>
              <tbody>
                {data.events.map((e, i) => (
                  <tr key={i} style={{ borderTop: '1px solid var(--border)' }}>
                    <td>{whenText(e.at)}</td>
                    <td>{PHASE[e.phase] || e.phase}</td>
                    <td>{KIND[e.kind] || e.kind}</td>
                    <td>{e.correct ? '✅' : '❌'}</td>
                    <td>{e.levelFrom === e.levelTo ? `L${e.levelTo}` : `L${e.levelFrom || 0} → L${e.levelTo}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p style={{ color: 'var(--text3)' }}>Chưa có lượt ôn nào trong 3 tháng gần đây.</p>}
        </div>
      )}
    </Modal>
  );
}
